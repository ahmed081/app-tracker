package com.apptracker.play;

import com.apptracker.api.ApiModel.AppCard;
import com.apptracker.api.ApiModel.Point;
import com.apptracker.api.NotFoundException;
import com.apptracker.api.QueryRepository;
import com.apptracker.api.QueryRepository.AppRow;
import com.apptracker.api.TimeWindow;
import com.apptracker.play.PlayModel.ChartRank;
import com.apptracker.play.PlayModel.CompareResponse;
import com.apptracker.play.PlayModel.CompareRow;
import com.apptracker.play.PlayModel.DeveloperGame;
import com.apptracker.play.PlayModel.DeveloperRankSeries;
import com.apptracker.play.PlayModel.DeveloperRanksResponse;
import com.apptracker.play.PlayModel.DeveloperResponse;
import com.apptracker.play.PlayModel.Glance;
import com.apptracker.play.PlayModel.ListingChangesResponse;
import com.apptracker.play.PlayModel.RankNow;
import com.apptracker.play.PlayModel.RanksResponse;
import com.apptracker.play.PlayModel.ReviewInsights;
import com.apptracker.play.PlayModel.ReviewText;
import com.apptracker.play.PlayModel.TermRow;
import com.apptracker.play.PlayPageRepository.DevGame;
import com.apptracker.play.PlayPageRepository.DeveloperInfo;
import com.apptracker.play.PlayPageRepository.Facts;
import com.apptracker.play.PlayParsers.Review;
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
import java.util.Optional;

/**
 * The Google Play app page (Milestone 11.2): at-a-glance facts, ranks in every
 * chart, listing changes, comparison with similar apps, review insights and
 * the developer's games. Google Play only; App Store data is never read here.
 */
@Service
public class PlayPageService {

    public static final int COMPARE_SIMILAR = 8;
    public static final int TERMS = 8;
    public static final int RANK_SERIES = 8;
    public static final List<String> FILTERS = List.of("all", "charted", "new", "preregistration");

    private final PlayService play;
    private final PlayRepository playRepo;
    private final PlayPageRepository repo;
    private final QueryRepository query;
    private final Clock clock;

    public PlayPageService(PlayService play, PlayRepository playRepo, PlayPageRepository repo, QueryRepository query,
                           Clock clock) {
        this.play = play;
        this.playRepo = playRepo;
        this.repo = repo;
        this.query = query;
        this.clock = clock;
    }

    private LocalDate today() {
        return LocalDate.ofInstant(clock.instant(), ZoneOffset.UTC);
    }

    private Instant since(String range, String fallback) {
        TimeWindow w = TimeWindow.parse(range, fallback);
        if (w.minutes() >= TimeWindow.ALL_MINUTES) return Instant.parse("2000-01-01T00:00:00Z");
        return clock.instant().minus(Duration.ofMinutes(w.minutes()));
    }

    // ------------------------------------------------------------- 1. glance

    public Glance glance(String packageName, String countryParam) {
        AppRow a = play.playApp(packageName);
        String country = play.country(a, countryParam);
        Facts f = country == null ? null : repo.facts(country, List.of(a.id()), today()).get(a.id());
        if (f == null) {
            return new Glance(a.storeAppId(), country, null, a.developer(), null, null, null, null, null, null, null,
                    null, null, null, null, null, null, null, null, null, null, null, null, null, null);
        }
        List<PlayAppEvents.StatusPoint> status = playRepo.statusDays(a.id(), country).stream()
                .map(s -> new PlayAppEvents.StatusPoint(s.day(), s.preregister(), s.earlyAccess())).toList();
        LocalDate launchedOn = PlayAppEvents.launchedOn(status);
        RankNow launchRank = launchedOn == null ? null : repo.bestRankOn(a.id(), country, launchedOn).orElse(null);
        // Growth only from Google's precise count: the range's lower bound moves in big steps.
        Double installsGrowth = f.installsMax() != null ? PlayAppPage.growth(f.installsWeekAgo(), f.installsMax()) : null;
        return new Glance(a.storeAppId(), country, f.developerId(), f.developer() != null ? f.developer() : a.developer(),
                f.developerWebsite(), f.installsText(), f.installsMin(), f.installsMax(), installsGrowth, f.rating(),
                f.ratingCount(), PlayAppPage.growth(f.ratingCountWeekAgo(), f.ratingCount()), f.version(), f.updatedAt(),
                f.contentRating(), f.category(), f.adSupported(), f.offersIap(), f.iapRange(), f.playPass(),
                f.earlyAccess(), f.preregister(), PlayAppEvents.upcomingSince(status), launchedOn, launchRank);
    }

    // ------------------------------------------------------------- 2. ranks

    public RanksResponse ranks(String packageName) {
        AppRow a = play.playApp(packageName);
        List<ChartRank> all = repo.ranks(a.id(), clock.instant().minus(Duration.ofDays(30)));
        return new RanksResponse(a.storeAppId(), all.stream().filter(r -> r.rank() != null).toList(),
                all.stream().filter(r -> r.rank() == null).toList());
    }

    // ------------------------------------------------------------- 4. listing changes

    public ListingChangesResponse listingChanges(String packageName, String range, String countryParam) {
        AppRow a = play.playApp(packageName);
        String country = play.country(a, countryParam);
        String label = TimeWindow.parse(range, "1y").label();
        if (country == null) return new ListingChangesResponse(a.storeAppId(), null, label, List.of());
        return new ListingChangesResponse(a.storeAppId(), country, label,
                repo.listingChanges(a.id(), country, since(range, "1y")));
    }

    // ------------------------------------------------------------- 5. compare

    public CompareResponse compare(String packageName, String countryParam) {
        AppRow a = play.playApp(packageName);
        String country = play.country(a, countryParam);
        if (country == null) return new CompareResponse(a.storeAppId(), null, null, List.of());
        List<Long> ids = new ArrayList<>();
        ids.add(a.id());
        playRepo.similar(a.id(), country).stream().map(PlayRepository.Listed::appId)
                .filter(id -> id != a.id()).limit(COMPARE_SIMILAR).forEach(ids::add);
        RankNow best = playRepo.ranksNow(country, List.of(a.id())).get(a.id());
        String chart = best == null ? null : best.chart();
        Map<Long, RankNow> ranks = repo.ranksIn(chart, ids);
        Map<Long, AppCard> cards = query.cards(country, ids);
        Map<Long, Facts> facts = repo.facts(country, ids, today());
        return new CompareResponse(a.storeAppId(), country, chart, compareRows(ids, a.id(), cards, facts, ranks));
    }

    /** One row per app that has a card, in the given order (this app first). */
    static List<CompareRow> compareRows(List<Long> ids, long current, Map<Long, AppCard> cards, Map<Long, Facts> facts,
                                        Map<Long, RankNow> ranks) {
        List<CompareRow> out = new ArrayList<>();
        for (Long id : ids) {
            AppCard c = cards.get(id);
            if (c == null) continue;
            Facts f = facts.get(id);
            RankNow r = ranks.get(id);
            out.add(new CompareRow(c, id == current, r == null ? null : r.rank(), r == null ? null : r.change7d(),
                    f == null ? null : f.installsText(), f == null ? null : f.installsMin(),
                    f == null || f.installsMax() == null ? null : PlayAppPage.growth(f.installsWeekAgo(), f.installsMax()),
                    f == null || f.rating() == null ? c.rating() : f.rating(),
                    f == null || f.ratingCount() == null ? c.ratingCount() : f.ratingCount(),
                    f == null ? null : PlayAppPage.growth(f.ratingCountWeekAgo(), f.ratingCount()),
                    f == null ? null : f.updatedAt(), f == null ? null : f.adSupported(), f == null ? null : f.iapRange()));
        }
        return out;
    }

    // ------------------------------------------------------------- 6. review insights

    public ReviewInsights reviewInsights(String packageName, String range, String countryParam) {
        AppRow a = play.playApp(packageName);
        String country = play.country(a, countryParam);
        String label = TimeWindow.parse(range, "30d").label();
        if (country == null) {
            return new ReviewInsights(a.storeAppId(), null, label, PlayService.REVIEWS_LANGUAGE, List.of(), null,
                    PlayAppPage.replies(List.of()), List.of(), List.of());
        }
        Instant from = since(range, "30d");
        List<Review> reviews = repo.reviewsSince(a.id(), country, from);
        Optional<PlayPageRepository.LatestVersion> latest = repo.latestVersion(a.id(), country);
        PlayAppPage.RatingMix mix = latest.filter(v -> v.since() != null && v.since().isAfter(from))
                .map(v -> PlayAppPage.mix(reviews, v.version(), v.since())).orElse(null);
        return new ReviewInsights(a.storeAppId(), country, label, PlayService.REVIEWS_LANGUAGE,
                playRepo.reviewDays(a.id(), country, LocalDate.ofInstant(from, ZoneOffset.UTC)), mix,
                PlayAppPage.replies(reviews), termRows(PlayAppPage.byStars(reviews, true)),
                termRows(PlayAppPage.byStars(reviews, false)));
    }

    private static List<TermRow> termRows(List<Review> reviews) {
        return PlayAppPage.terms(reviews, TERMS).stream().map(t -> new TermRow(t.term(), t.count(),
                t.examples().stream().map(r -> new ReviewText(r.date(), r.score(), r.text(), r.version(), r.thumbsUp(),
                        r.replied())).toList())).toList();
    }

    // ------------------------------------------------------------- 8. developers

    /**
     * A developer's games in a country. {@code app}: the game whose page asks
     * (listed first, marked current). Sort: newest, rank or installs; filter:
     * all, charted, new or preregistration.
     */
    public DeveloperResponse developer(String developerId, String countryParam, String sortParam, String filterParam,
                                       Integer limit, String app) {
        String country = countryParam == null || countryParam.isBlank() ? "ph" : countryParam.trim().toLowerCase(Locale.ROOT);
        String dev = developerId == null ? "" : developerId.trim();
        List<DevGame> games = repo.developerGames(dev, country);
        if (games.isEmpty()) throw new NotFoundException("No Google Play developer " + developerId);
        DeveloperInfo info = repo.developerInfo(dev, country).orElse(new DeveloperInfo(dev, null, null));
        List<Long> ids = games.stream().map(DevGame::appId).toList();
        Map<Long, AppCard> cards = query.cards(country, ids);
        Map<Long, RankNow> ranks = playRepo.ranksNow(country, ids);
        Map<Long, Facts> facts = repo.facts(country, ids, today());
        LocalDate today = today();

        List<DeveloperGame> all = new ArrayList<>();
        for (DevGame g : games) {
            AppCard c = cards.get(g.appId());
            if (c == null) continue;
            boolean unnamed = c.name() == null || c.name().equals(c.storeAppId());
            AppCard card = new AppCard(c.appleAppId(), unnamed && g.title() != null ? g.title() : c.name(), c.developer(),
                    c.iconUrl() != null ? c.iconUrl() : g.icon(), c.rating(), c.ratingCount(), c.store(), c.storeAppId());
            Facts f = facts.get(g.appId());
            boolean upcoming = f != null && (Boolean.TRUE.equals(f.preregister()) || Boolean.TRUE.equals(f.earlyAccess()));
            RankNow r = ranks.get(g.appId());
            LocalDate released = f == null ? null : f.released();
            all.add(new DeveloperGame(card, f == null ? null : f.category(), released,
                    PlayAppPage.gameStatus(released, upcoming, r != null, today), r,
                    f == null ? null : f.installsText(), f == null ? null : f.installs(), g.firstSeenAt(),
                    Objects.equals(c.storeAppId(), app)));
        }
        PlayAppPage.Sort sort = PlayAppPage.sort(sortParam);
        all.sort(Comparator.comparing((DeveloperGame d) -> new PlayAppPage.Game(d.app().storeAppId(), d.released(),
                d.firstSeenAt(), d.rank() == null ? null : d.rank().rank(), d.installsMin()), PlayAppPage.order(sort, app)));

        String filter = FILTERS.contains(String.valueOf(filterParam).toLowerCase(Locale.ROOT))
                ? filterParam.toLowerCase(Locale.ROOT) : "all";
        List<DeveloperGame> listed = all.stream().filter(d -> switch (filter) {
            case "charted" -> d.rank() != null;
            case "new" -> "NEW".equals(d.status());
            case "preregistration" -> "PREREGISTRATION".equals(d.status());
            default -> true;
        }).limit(limit == null || limit <= 0 ? Integer.MAX_VALUE : limit).toList();

        DeveloperGame newest = all.stream()
                .max(Comparator.comparing((DeveloperGame d) -> d.released() != null ? d.released()
                        : d.firstSeenAt() == null ? LocalDate.MIN : LocalDate.ofInstant(d.firstSeenAt(), ZoneOffset.UTC)))
                .orElse(null);
        Instant firstSeen = all.stream().map(DeveloperGame::firstSeenAt).filter(Objects::nonNull)
                .min(Comparator.naturalOrder()).orElse(null);
        String name = info.name() != null ? info.name()
                : all.stream().map(d -> d.app().developer()).filter(Objects::nonNull).findFirst().orElse(dev);
        return new DeveloperResponse(info.id() != null ? info.id() : dev, name, info.website(), country, all.size(),
                (int) all.stream().filter(d -> d.rank() != null).count(), firstSeen, newest,
                sort.name().toLowerCase(Locale.ROOT), filter, listed);
    }

    public DeveloperRanksResponse developerRanks(String developerId, String countryParam, String range) {
        String country = countryParam == null || countryParam.isBlank() ? "ph" : countryParam.trim().toLowerCase(Locale.ROOT);
        String dev = developerId == null ? "" : developerId.trim();
        List<DevGame> games = repo.developerGames(dev, country);
        if (games.isEmpty()) throw new NotFoundException("No Google Play developer " + developerId);
        LocalDate from = LocalDate.ofInstant(since(range, "30d"), ZoneOffset.UTC);
        Map<Long, List<Point>> perDay = repo.bestRankPerDay(country, games.stream().map(DevGame::appId).toList(), from);
        List<Long> top = topSeries(perDay, RANK_SERIES);
        Map<Long, AppCard> cards = query.cards(country, top);
        Map<Long, String> titles = new LinkedHashMap<>();
        games.forEach(g -> titles.put(g.appId(), g.title()));
        List<DeveloperRankSeries> series = new ArrayList<>();
        for (Long id : top) {
            AppCard c = cards.get(id);
            if (c == null) continue;
            boolean unnamed = c.name() == null || c.name().equals(c.storeAppId());
            AppCard card = unnamed && titles.get(id) != null ? new AppCard(c.appleAppId(), titles.get(id), c.developer(),
                    c.iconUrl(), c.rating(), c.ratingCount(), c.store(), c.storeAppId()) : c;
            series.add(new DeveloperRankSeries(card, perDay.get(id)));
        }
        return new DeveloperRanksResponse(dev, country, TimeWindow.parse(range, "30d").label(), series);
    }

    /** The apps with the best ranks: by best rank on their latest day, then best rank ever in the period. */
    static List<Long> topSeries(Map<Long, List<Point>> perDay, int limit) {
        return perDay.entrySet().stream().filter(e -> !e.getValue().isEmpty())
                .sorted(Comparator.comparing((Map.Entry<Long, List<Point>> e) -> e.getValue().get(e.getValue().size() - 1).rank())
                        .thenComparing(e -> e.getValue().stream().mapToInt(Point::rank).min().orElse(Integer.MAX_VALUE))
                        .thenComparing(Map.Entry::getKey))
                .limit(limit).map(Map.Entry::getKey).toList();
    }
}
