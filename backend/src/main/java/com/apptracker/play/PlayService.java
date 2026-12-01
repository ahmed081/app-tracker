package com.apptracker.play;

import com.apptracker.api.ApiModel.AppCard;
import com.apptracker.api.NotFoundException;
import com.apptracker.api.QueryRepository;
import com.apptracker.api.QueryRepository.AppRow;
import com.apptracker.api.TimeWindow;
import com.apptracker.config.Stores;
import com.apptracker.manage.ValidationException;
import com.apptracker.play.PlayAppEvents.InstallsPoint;
import com.apptracker.play.PlayAppEvents.StatusPoint;
import com.apptracker.play.PlayModel.DeveloperAppsResponse;
import com.apptracker.play.PlayModel.ExtrasResponse;
import com.apptracker.play.PlayModel.ExtrasUsage;
import com.apptracker.play.PlayModel.InstallsDay;
import com.apptracker.play.PlayModel.InstallsResponse;
import com.apptracker.play.PlayModel.ListedApp;
import com.apptracker.play.PlayModel.RankNow;
import com.apptracker.play.PlayModel.ReviewsResponse;
import com.apptracker.play.PlayModel.SimilarResponse;
import com.apptracker.play.PlayModel.Status;
import com.apptracker.play.PlayModel.StatusResponse;
import com.apptracker.play.PlayModel.SuggestResponse;
import com.apptracker.play.PlayModel.UpcomingApp;
import com.apptracker.play.PlayModel.UpcomingResponse;
import com.apptracker.play.PlayRepository.AppFacts;
import com.apptracker.play.PlayRepository.Listed;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;

/**
 * Read side of the Google Play extras (Milestone 11.1 §4). Every app endpoint is
 * for Google Play apps only: an Apple id (or unknown id) is a 404.
 */
@Service
public class PlayService {

    /** Reviews are fetched in the collector's language (PLAY_LANG, English by default). */
    public static final String REVIEWS_LANGUAGE = "en";
    public static final int LAUNCHED_WITHIN_DAYS = 30;
    private static final int LATEST_REVIEWS = 20;

    private final PlayRepository repo;
    private final QueryRepository query;
    private final PlayExtrasStore store;
    private final Clock clock;

    public PlayService(PlayRepository repo, QueryRepository query, PlayExtrasStore store, Clock clock) {
        this.repo = repo;
        this.query = query;
        this.store = store;
        this.clock = clock;
    }

    // -------------------------------------------------------------- app pages

    /** A Google Play app by package name; 404 for an Apple id or an unknown app. */
    public AppRow playApp(String packageName) {
        if (!Stores.PLAY.equals(Stores.ofAppId(packageName))) throw new NotFoundException("No Google Play app " + packageName);
        AppRow a = query.app(packageName).orElseThrow(() -> new NotFoundException("No Google Play app " + packageName));
        if (!Stores.PLAY.equals(a.store())) throw new NotFoundException("No Google Play app " + packageName);
        return a;
    }

    /** ?country=, else the country of the app's newest Play data. */
    String country(AppRow a, String country) {
        if (country != null && !country.isBlank()) return country.trim().toLowerCase(Locale.ROOT);
        return repo.latestCountry(a.id()).orElse(null);
    }

    private LocalDate from(String range, String fallback) {
        TimeWindow w = TimeWindow.parse(range, fallback);
        if (w.minutes() >= TimeWindow.ALL_MINUTES) return LocalDate.of(2000, 1, 1);
        return LocalDate.ofInstant(clock.instant().minus(Duration.ofMinutes(w.minutes())), ZoneOffset.UTC);
    }

    public InstallsResponse installs(String packageName, String range, String countryParam) {
        AppRow a = playApp(packageName);
        String country = country(a, countryParam);
        String label = TimeWindow.parse(range, "90d").label();
        if (country == null) return new InstallsResponse(a.storeAppId(), null, label, false, List.of(), List.of());
        List<InstallsDay> days = repo.installsDays(a.id(), country, from(range, "90d"));
        boolean precise = days.stream().anyMatch(d -> d.max() != null && d.min() != null && d.max() > d.min());
        List<PlayAppEvents.Event> milestones = PlayAppEvents.of(List.of(), days.stream()
                .map(d -> new InstallsPoint(d.day(), d.min(), d.text())).toList());
        return new InstallsResponse(a.storeAppId(), country, label, precise, days, milestones);
    }

    public StatusResponse status(String packageName, String countryParam) {
        AppRow a = playApp(packageName);
        String country = country(a, countryParam);
        if (country == null) return new StatusResponse(a.storeAppId(), null, null, null, null, List.of());
        List<Status> days = repo.statusDays(a.id(), country);
        List<StatusPoint> points = points(days);
        List<InstallsPoint> installs = repo.installsDays(a.id(), country, LocalDate.of(2000, 1, 1)).stream()
                .map(d -> new InstallsPoint(d.day(), d.min(), d.text())).toList();
        Status latest = days.isEmpty() ? null : days.get(days.size() - 1);
        return new StatusResponse(a.storeAppId(), country, latest, PlayAppEvents.upcomingSince(points),
                PlayAppEvents.launchedOn(points), PlayAppEvents.of(points, installs));
    }

    public SimilarResponse similar(String packageName, String countryParam) {
        AppRow a = playApp(packageName);
        String country = country(a, countryParam);
        if (country == null) return new SimilarResponse(a.storeAppId(), null, null, List.of());
        List<Listed> listed = repo.similar(a.id(), country);
        Instant at = listed.stream().map(Listed::lastSeenAt).max(Comparator.naturalOrder()).orElse(null);
        return new SimilarResponse(a.storeAppId(), country, at, listedApps(country, listed));
    }

    public DeveloperAppsResponse developerApps(String packageName, String countryParam) {
        AppRow a = playApp(packageName);
        String country = country(a, countryParam);
        if (country == null) return new DeveloperAppsResponse(a.storeAppId(), null, null, a.developer(), null, List.of());
        String devId = repo.developerId(a.id(), country).orElse(null);
        if (devId == null) return new DeveloperAppsResponse(a.storeAppId(), country, null, a.developer(), null, List.of());
        List<Listed> listed = repo.developerApps(devId, country);
        Instant at = listed.stream().map(Listed::lastSeenAt).max(Comparator.naturalOrder()).orElse(null);
        // Newest first: release date when known, else when the tracker first saw the app.
        List<ListedApp> apps = new ArrayList<>(listedApps(country, listed));
        apps.sort(Comparator.comparing((ListedApp x) -> x.released() != null ? x.released()
                        : LocalDate.ofInstant(x.firstSeenAt(), ZoneOffset.UTC), Comparator.reverseOrder())
                .thenComparing(x -> x.app().storeAppId()));
        return new DeveloperAppsResponse(a.storeAppId(), country, devId, a.developer(), at, apps);
    }

    public ReviewsResponse reviews(String packageName, String range, String countryParam) {
        AppRow a = playApp(packageName);
        String country = country(a, countryParam);
        String label = TimeWindow.parse(range, "30d").label();
        if (country == null) return new ReviewsResponse(a.storeAppId(), null, label, REVIEWS_LANGUAGE, List.of(), List.of());
        return new ReviewsResponse(a.storeAppId(), country, label, REVIEWS_LANGUAGE,
                repo.reviewDays(a.id(), country, from(range, "30d")), repo.latestReviews(a.id(), country, LATEST_REVIEWS));
    }

    /** List rows: card (with the listed title and icon for apps the tracker knows nothing else about), rank, facts. */
    private List<ListedApp> listedApps(String country, List<Listed> listed) {
        List<Long> ids = listed.stream().map(Listed::appId).toList();
        Map<Long, AppCard> cards = query.cards(country, ids);
        Map<Long, RankNow> ranks = repo.ranksNow(country, ids);
        Map<Long, AppFacts> facts = repo.facts(country, ids);
        List<ListedApp> out = new ArrayList<>();
        for (Listed l : listed) {
            AppCard c = cards.get(l.appId());
            if (c == null) continue;
            boolean unnamed = c.name() == null || c.name().equals(c.storeAppId());
            AppCard card = new AppCard(c.appleAppId(), unnamed && l.title() != null ? l.title() : c.name(), c.developer(),
                    c.iconUrl() != null ? c.iconUrl() : l.icon(), c.rating(), c.ratingCount(), c.store(), c.storeAppId());
            AppFacts f = facts.get(l.appId());
            out.add(new ListedApp(card, l.position(), ranks.get(l.appId()), f == null ? null : f.released(),
                    f == null ? null : f.installsMin(), f == null ? null : f.installsText(), l.firstSeenAt()));
        }
        return out;
    }

    // ---------------------------------------------------------------- upcoming

    /**
     * Pre-registration (and early access) games, and games launched in the last
     * 30 days, in one country; optionally one Play category (genre id, e.g. 900006).
     */
    public UpcomingResponse upcoming(String countryParam, Integer category) {
        String country = countryParam == null || countryParam.isBlank() ? "ph" : countryParam.trim().toLowerCase(Locale.ROOT);
        String code = null;
        if (category != null) {
            code = repo.categoryCode(category).orElseThrow(() -> new NotFoundException("No Google Play category " + category));
        }
        Map<Long, List<Status>> candidates = repo.upcomingCandidates(country);
        Map<Long, String> codes = repo.categoryCodes(country, candidates.keySet());
        LocalDate today = LocalDate.ofInstant(clock.instant(), ZoneOffset.UTC);
        record Row(long appId, Status latest, LocalDate since, LocalDate launchedOn) {
        }
        List<Row> upcoming = new ArrayList<>();
        List<Row> launched = new ArrayList<>();
        for (Map.Entry<Long, List<Status>> e : candidates.entrySet()) {
            String genres = codes.get(e.getKey());
            if (code != null && (genres == null || !List.of(genres.split(",")).contains(code))) continue;
            List<StatusPoint> points = points(e.getValue());
            Status latest = e.getValue().get(e.getValue().size() - 1);
            LocalDate since = PlayAppEvents.upcomingSince(points);
            LocalDate on = PlayAppEvents.launchedOn(points);
            if (since != null) upcoming.add(new Row(e.getKey(), latest, since, null));
            else if (on != null && !on.isBefore(today.minusDays(LAUNCHED_WITHIN_DAYS))) launched.add(new Row(e.getKey(), latest, null, on));
        }
        List<Long> ids = new ArrayList<>();
        upcoming.forEach(r -> ids.add(r.appId()));
        launched.forEach(r -> ids.add(r.appId()));
        Map<Long, AppCard> cards = query.cards(country, ids);
        Map<Long, RankNow> ranks = repo.ranksNow(country, ids);
        Map<Long, AppFacts> facts = repo.facts(country, ids);
        java.util.function.Function<Row, UpcomingApp> toApp = r -> new UpcomingApp(cards.get(r.appId()), r.latest(),
                r.since(), r.launchedOn(), ranks.get(r.appId()),
                facts.containsKey(r.appId()) ? facts.get(r.appId()).category() : null);
        List<UpcomingApp> pre = upcoming.stream().sorted(Comparator.comparing(Row::since).reversed()).map(toApp)
                .filter(x -> x.app() != null).toList();
        List<UpcomingApp> post = launched.stream().sorted(Comparator.comparing(Row::launchedOn).reversed()).map(toApp)
                .filter(x -> x.app() != null).toList();
        return new UpcomingResponse(country, category == null ? null : String.valueOf(category), pre, post);
    }

    // ----------------------------------------------------------------- suggest

    public SuggestResponse suggest(String term, String countryParam, String range) {
        String country = countryParam == null || countryParam.isBlank() ? "ph" : countryParam.trim().toLowerCase(Locale.ROOT);
        List<String> terms = repo.suggestTerms(country);
        if (term == null || term.isBlank()) return new SuggestResponse(null, country, List.of(), terms);
        String t = term.trim().toLowerCase(Locale.ROOT);
        return new SuggestResponse(t, country, repo.suggest(t, country, from(range, "30d")), terms);
    }

    // ------------------------------------------------------------------ extras

    public ExtrasResponse extras() {
        PlayExtrasStore.Saved saved = store.current();
        return new ExtrasResponse(saved.settings(), PlayExtras.DEFINITIONS, PlayExtras.SCOPES, usage(), saved.updatedAt());
    }

    public ExtrasResponse saveExtras(Map<String, Object> in) {
        Map<String, String> errors = PlayExtras.validate(in);
        if (!errors.isEmpty()) throw new ValidationException(errors);
        // A partial body changes only what it names.
        Map<String, Object> merged = deepMerge(store.current().settings(), in);
        store.save(merged);
        return extras();
    }

    ExtrasUsage usage() {
        Instant now = clock.instant();
        Map<String, Integer> hour = repo.requestsSince(now.minus(Duration.ofHours(1)));
        Map<String, Integer> day = repo.requestsSince(now.minus(Duration.ofHours(24)));
        Map<String, Instant> paused = new LinkedHashMap<>();
        repo.recentAttempts().forEach((job, attempts) -> {
            Instant until = pausedUntil(attempts, now);
            if (until != null) paused.put(job, until);
        });
        return new ExtrasUsage(hour.values().stream().mapToInt(Integer::intValue).sum(),
                day.values().stream().mapToInt(Integer::intValue).sum(), day,
                repo.errorsSince(now.minus(Duration.ofHours(24))), paused);
    }

    /** Same rule as the collector: the last 3 attempts failed and the newest is under 6 hours old. */
    static Instant pausedUntil(List<PlayRepository.Attempt> newestFirst, Instant now) {
        if (newestFirst.size() < 3) return null;
        if (newestFirst.subList(0, 3).stream().anyMatch(PlayRepository.Attempt::ok)) return null;
        Instant until = newestFirst.get(0).at().plus(Duration.ofHours(6));
        return until.isAfter(now) ? until : null;
    }

    @SuppressWarnings("unchecked")
    static Map<String, Object> deepMerge(Map<String, Object> base, Map<String, Object> patch) {
        Map<String, Object> out = new LinkedHashMap<>(base);
        patch.forEach((k, v) -> {
            if (v instanceof Map<?, ?> pm && out.get(k) instanceof Map<?, ?> bm) {
                out.put(k, deepMerge((Map<String, Object>) bm, (Map<String, Object>) pm));
            } else {
                out.put(k, v);
            }
        });
        return out;
    }

    private static List<StatusPoint> points(List<Status> days) {
        return days.stream().map(s -> new StatusPoint(s.day(), s.preregister(), s.earlyAccess()))
                .filter(Objects::nonNull).toList();
    }
}
