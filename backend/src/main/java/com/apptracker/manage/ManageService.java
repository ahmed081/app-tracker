package com.apptracker.manage;

import com.apptracker.api.NotFoundException;
import com.apptracker.config.AppProperties;
import com.apptracker.config.Stores;
import com.apptracker.manage.ManageModel.CategoryUpdate;
import com.apptracker.manage.ManageModel.Country;
import com.apptracker.manage.ManageModel.CountryCreate;
import com.apptracker.manage.ManageModel.CountryUpdate;
import com.apptracker.manage.ManageModel.Genre;
import com.apptracker.manage.ManageModel.Rules;
import com.apptracker.manage.ManageModel.Status;
import com.apptracker.manage.ManageModel.Tracking;
import com.apptracker.manage.ManageModel.TrackingCountry;
import com.apptracker.manage.ManageModel.TrackingCreate;
import com.apptracker.manage.ManageModel.TrackingUpdate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * The Settings menu: validates every change before it reaches the database.
 * The collector re-reads the configuration every minute, so changes apply
 * within a minute without a restart. Countries, categories, tracking, rules
 * and status are per store (Milestone 11); {@code store} is "apple" or "play".
 */
@Service
public class ManageService {

    static final List<String> CHART_TYPES = List.of("TOP_FREE", "TOP_PAID", "TOP_GROSSING");
    private static final Pattern COUNTRY_CODE = Pattern.compile("[a-z]{2}");

    private final ManageRepository repo;
    private final RulesStore rules;
    private final RebuildJob rebuild;
    private final Clock clock;
    private final boolean adminKeyRequired;

    public ManageService(ManageRepository repo, RulesStore rules, RebuildJob rebuild, Clock clock, AppProperties props) {
        this.repo = repo;
        this.rules = rules;
        this.rebuild = rebuild;
        this.clock = clock;
        this.adminKeyRequired = props.adminKey() != null && !props.adminKey().isEmpty();
    }

    // ------------------------------------------------------------- countries

    public List<Country> countries(String store) {
        return repo.countries(store);
    }

    /** Country codes of the shared list. */
    private Set<String> knownCountries() {
        return Set.copyOf(repo.countries(Stores.APPLE).stream().map(Country::code).toList());
    }

    public Country addCountry(String store, CountryCreate in) {
        Map<String, String> errors = new LinkedHashMap<>();
        String code = in.code() == null ? "" : in.code().trim().toLowerCase();
        if (!COUNTRY_CODE.matcher(code).matches()) errors.put("code", "Two letters, e.g. ph");
        String name = checkName(in.name(), errors);
        if (!errors.isEmpty()) throw new ValidationException(errors);
        if (!repo.insertCountry(store, code, name, Boolean.TRUE.equals(in.enabled()))) {
            throw new ConflictException("Country " + code + " already exists");
        }
        return repo.country(store, code).orElseThrow();
    }

    public Country updateCountry(String store, String code, CountryUpdate in) {
        Map<String, String> errors = new LinkedHashMap<>();
        String name = in.name() == null ? null : checkName(in.name(), errors);
        if (!errors.isEmpty()) throw new ValidationException(errors);
        if (!repo.updateCountry(store, code, name, in.enabled())) throw new NotFoundException("No country " + code);
        return repo.country(store, code).orElseThrow();
    }

    private static String checkName(String raw, Map<String, String> errors) {
        String name = raw == null ? "" : raw.trim();
        if (name.isEmpty() || name.length() > 80) errors.put("name", "Between 1 and 80 characters");
        return name;
    }

    // ---------------------------------------------------------------- genres

    public List<Genre> genres(String store) {
        return repo.genres(store);
    }

    public Genre updateGenre(int id, Boolean enabled) {
        if (enabled == null) throw new ValidationException("enabled", "Required");
        if (!repo.updateGenre(id, enabled)) throw new NotFoundException("No genre " + id);
        return repo.genre(id).orElseThrow();
    }

    // -------------------------------------------------------------- tracking

    public List<Tracking> trackings(String store) {
        return repo.trackings(store);
    }

    @Transactional
    public Tracking addTracking(TrackingCreate in) {
        Map<String, String> errors = new LinkedHashMap<>();
        if (in.genreId() == null) {
            errors.put("genreId", "Required");
        } else if (repo.genre(in.genreId()).isEmpty()) {
            errors.put("genreId", "Unknown category " + in.genreId());
        }
        if (in.chartType() == null || !CHART_TYPES.contains(in.chartType())) {
            errors.put("chartType", "One of " + CHART_TYPES);
        }
        int depth = in.depth() == null ? 200 : in.depth();
        int interval = in.intervalMinutes() == null ? 720 : in.intervalMinutes();
        checkTuning(depth, interval, errors);
        List<String> countries = in.countries() == null ? List.of() : in.countries();
        Set<String> known = knownCountries();
        List<String> unknown = countries.stream().filter(c -> !known.contains(c)).toList();
        if (!unknown.isEmpty()) errors.put("countries", "Unknown countries " + unknown);
        if (!errors.isEmpty()) throw new ValidationException(errors);

        long id = repo.insertTracking(in.genreId(), in.chartType(), depth, interval,
                        Boolean.TRUE.equals(in.allCountries()), in.active() == null || in.active())
                .orElseThrow(() -> new ConflictException("This category and chart type are already tracked"));
        for (String country : countries) repo.setTrackingCountry(id, country, true);
        return repo.tracking(id).orElseThrow();
    }

    public Tracking updateTracking(long id, TrackingUpdate in) {
        Map<String, String> errors = new LinkedHashMap<>();
        checkTuning(in.depth() == null ? 1 : in.depth(), in.intervalMinutes() == null ? 60 : in.intervalMinutes(), errors);
        if (!errors.isEmpty()) throw new ValidationException(errors);
        if (!repo.updateTracking(id, in.depth(), in.intervalMinutes(), in.allCountries(), in.active())) {
            throw new NotFoundException("No tracking " + id);
        }
        return repo.tracking(id).orElseThrow();
    }

    public Tracking setTrackingCountry(long id, String country, Boolean active) {
        if (active == null) throw new ValidationException("active", "Required");
        if (repo.tracking(id).isEmpty()) throw new NotFoundException("No tracking " + id);
        if (!knownCountries().contains(country)) throw new NotFoundException("No country " + country);
        repo.setTrackingCountry(id, country, active);
        return repo.tracking(id).orElseThrow();
    }

    // ------------------------------------------------------------ categories

    /**
     * Adds or changes a category in one transaction. Chart types left out of
     * {@code chartTypes} and countries left out of {@code countries} are
     * switched off, never deleted. New rows take the category's shared settings.
     */
    @Transactional
    public List<Tracking> saveCategory(int genreId, CategoryUpdate in) {
        Genre genre = repo.genre(genreId).orElseThrow(() -> new NotFoundException("No category " + genreId));
        List<Tracking> rows = categoryRows(genre);
        Map<String, String> errors = new LinkedHashMap<>();
        List<String> types = in.chartTypes();
        if (types != null && !CHART_TYPES.containsAll(types)) errors.put("chartTypes", "Among " + CHART_TYPES);
        if (rows.isEmpty() && (types == null || types.isEmpty())) errors.put("chartTypes", "Pick at least one chart");
        if (rows.isEmpty() && !genre.availableOnApple()) errors.put("genreId", "Apple no longer lists this category");
        Tracking first = rows.isEmpty() ? null : rows.get(0);
        int depth = in.depth() != null ? in.depth() : first != null ? first.depth() : 200;
        int interval = in.intervalMinutes() != null ? in.intervalMinutes() : first != null ? first.intervalMinutes() : 720;
        checkTuning(depth, interval, errors);
        boolean allCountries = in.allCountries() != null ? in.allCountries() : first != null && first.allCountries();
        if (in.countries() != null) {
            Set<String> known = knownCountries();
            List<String> unknown = in.countries().stream().filter(c -> !known.contains(c)).toList();
            if (!unknown.isEmpty()) errors.put("countries", "Unknown countries " + unknown);
        }
        if (!errors.isEmpty()) throw new ValidationException(errors);

        if (in.enabled() != null) repo.updateGenre(genreId, in.enabled());

        // New rows get the given countries, or those the category already has.
        Set<String> countries = new LinkedHashSet<>();
        if (in.countries() != null) countries.addAll(in.countries());
        else rows.forEach(r -> r.countries().stream().filter(TrackingCountry::active).forEach(c -> countries.add(c.code())));

        if (types != null) {
            for (String type : CHART_TYPES) {
                Optional<Tracking> row = rows.stream().filter(r -> r.chartType().equals(type)).findFirst();
                boolean wanted = types.contains(type);
                if (row.isEmpty() && wanted) {
                    long id = repo.insertTracking(genreId, type, depth, interval, allCountries, true)
                            .orElseThrow(() -> new ConflictException("This category and chart type are already tracked"));
                    for (String country : countries) repo.setTrackingCountry(id, country, true);
                } else if (row.isPresent() && row.get().active() != wanted) {
                    repo.updateTracking(row.get().id(), null, null, null, wanted);
                }
            }
        }
        for (Tracking row : rows) {
            if (in.depth() != null || in.intervalMinutes() != null || in.allCountries() != null) {
                repo.updateTracking(row.id(), in.depth(), in.intervalMinutes(), in.allCountries(), null);
            }
            if (in.countries() != null) {
                for (String country : countries) repo.setTrackingCountry(row.id(), country, true);
                for (TrackingCountry tc : row.countries()) {
                    if (tc.active() && !countries.contains(tc.code())) repo.setTrackingCountry(row.id(), tc.code(), false);
                }
            }
        }
        return categoryRows(genre);
    }

    private List<Tracking> categoryRows(Genre genre) {
        return repo.trackings(genre.store()).stream().filter(t -> t.genreId() == genre.id()).toList();
    }

    /** Same limits as the database CHECKs. */
    private static void checkTuning(int depth, int intervalMinutes, Map<String, String> errors) {
        if (depth < 1 || depth > 200) errors.put("depth", "Must be between 1 and 200");
        if (intervalMinutes < 5 || intervalMinutes > 1440) errors.put("intervalMinutes", "Must be between 5 and 1440");
    }

    // ----------------------------------------------------------------- rules

    public Rules rules(String store) {
        EventRules defaults = EventRules.of(rules.defaults());
        return rules.saved(store)
                .map(s -> new Rules(s.rules(), defaults, true, s.updatedAt(), EventRules.TIER_CHOICES))
                .orElse(new Rules(defaults, defaults, false, null, EventRules.TIER_CHOICES));
    }

    /** New rules apply to the next snapshots; recompute to apply them to the past. */
    public Rules saveRules(String store, EventRules in) {
        if (in == null) throw new ValidationException("rules", "Required");
        Map<String, String> errors = in.validate();
        if (!errors.isEmpty()) throw new ValidationException(errors);
        rules.save(store, in);
        return rules(store);
    }

    public Rules resetRules(String store) {
        rules.reset(store);
        return rules(store);
    }

    // ---------------------------------------------------------------- status

    public Status status(String store) {
        String other = Stores.APPLE.equals(store) ? Stores.PLAY : Stores.APPLE;
        return new Status(clock.instant(), adminKeyRequired, repo.collector(store), repo.events(store), rebuild.state(),
                repo.chartStatuses(store), store, repo.health(other));
    }
}
