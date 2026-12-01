package com.apptracker.play;

import com.apptracker.api.ApiModel.AppCard;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;

/** Response shapes of /api/play/** (Milestone 11.1). Google Play apps only. */
public final class PlayModel {

    private PlayModel() {
    }

    /** Current rank in a tracked Play chart, and its change over 7 days (positive = up). */
    public record RankNow(String chart, int rank, Integer change7d) {
    }

    // ----------------------------------------------------------------- installs

    public record InstallsDay(LocalDate day, Long min, Long max, String text) {
    }

    /**
     * @param precise true when Google gives a count beyond the range's lower bound (maxInstalls)
     */
    public record InstallsResponse(String storeAppId, String country, String range, boolean precise,
                                   List<InstallsDay> days, List<PlayAppEvents.Event> milestones) {
    }

    // ------------------------------------------------------------------- status

    public record Status(LocalDate day, Boolean preregister, Boolean earlyAccess, LocalDate released, Boolean playPass,
                         Boolean offersIap, String iapRange, BigDecimal iapMin, BigDecimal iapMax, String currency,
                         Boolean adSupported) {
    }

    /**
     * @param status          latest daily status; null before the first details
     * @param upcomingSince   day pre-registration (or early access) opened, while it is still open
     * @param launchedOn      day of the latest launch seen by the tracker (pre-registration ended)
     */
    public record StatusResponse(String storeAppId, String country, Status status, LocalDate upcomingSince,
                                 LocalDate launchedOn, List<PlayAppEvents.Event> events) {
    }

    // ---------------------------------------------------------------- similar

    /** An app in a list (similar, developer, upcoming), with its best current rank when charted. */
    public record ListedApp(AppCard app, Integer position, RankNow rank, LocalDate released, Long installsMin,
                            String installsText, Instant firstSeenAt) {
    }

    public record SimilarResponse(String storeAppId, String country, Instant collectedAt, List<ListedApp> apps) {
    }

    public record DeveloperAppsResponse(String storeAppId, String country, String developerId, String developer,
                                        Instant collectedAt, List<ListedApp> apps) {
    }

    // ---------------------------------------------------------------- reviews

    /** scores: count of 1★ … 5★. */
    public record ReviewDay(LocalDate day, int newReviews, BigDecimal avgScore, List<Integer> scores, int devReplies) {
    }

    public record ReviewText(Instant date, Integer score, String text, String version, int thumbsUp, boolean replied) {
    }

    /** language: the reviews are a sample in this language (the collector's PLAY_LANG). */
    public record ReviewsResponse(String storeAppId, String country, String range, String language,
                                  List<ReviewDay> days, List<ReviewText> latest) {
    }

    // --------------------------------------------------------------- upcoming

    public record UpcomingApp(AppCard app, Status status, LocalDate since, LocalDate launchedOn, RankNow rank,
                              String category) {
    }

    public record UpcomingResponse(String country, String category, List<UpcomingApp> preregistration,
                                   List<UpcomingApp> launched) {
    }

    // ---------------------------------------------------------------- suggest

    public record SuggestDay(LocalDate day, List<String> suggestions) {
    }

    public record SuggestResponse(String term, String country, List<SuggestDay> days, List<String> terms) {
    }

    // ----------------------------------------------------------------- extras

    /**
     * @param requestsLastHour requests made by the extras in the last hour
     * @param requests24h      in the last 24 hours, per collector job (details, similar, ...)
     * @param pausedUntil      per job: end of the pause after 3 failures in a row
     * @param errors24h        failed attempts in the last 24 hours, per job
     */
    public record ExtrasUsage(int requestsLastHour, int requestsLast24h, Map<String, Integer> requests24h,
                              Map<String, Integer> errors24h, Map<String, Instant> pausedUntil) {
    }

    public record ExtrasResponse(Map<String, Object> settings, List<PlayExtras.Definition> definitions,
                                 List<String> scopes, ExtrasUsage usage, Instant updatedAt) {
    }

    // ============================================== app page (Milestone 11.2)

    /**
     * Items 1 and 7: everything of the at-a-glance bar, and the launch status; each field null when
     * unknown. Growths in percent over 7 days. launchRank: best rank on the launch day (chart, rank).
     */
    public record Glance(String storeAppId, String country, String developerId, String developer, String developerWebsite,
                         String installsText, Long installsMin, Long installsMax, Double installsGrowth7d,
                         BigDecimal rating, Integer ratingCount, Double ratingCountGrowth7d, String version,
                         Instant updatedAt, String contentRating, String category, Boolean adSupported, Boolean offersIap,
                         String iapRange, Boolean playPass, Boolean earlyAccess, Boolean preregister,
                         LocalDate upcomingSince, LocalDate launchedOn, RankNow launchRank) {
    }

    /** Item 2: rank in one tracked Play chart (null when not ranked now). change7d > 0 = up. */
    public record ChartRank(String chart, String country, int genreId, String chartType, Integer rank, Integer change7d,
                            Integer best30d) {
    }

    public record RanksResponse(String storeAppId, List<ChartRank> ranked, List<ChartRank> notRanked) {
    }

    /** Item 4: one store listing change. Images are addresses; screenshots a JSON list of addresses. */
    public record ListingChangeRow(Instant changedAt, String field, String oldValue, String newValue) {
    }

    public record ListingChangesResponse(String storeAppId, String country, String range, List<ListingChangeRow> changes) {
    }

    /** Item 5: one row of the comparison table. rank and change7d are in the shared chart. */
    public record CompareRow(AppCard app, boolean current, Integer rank, Integer change7d, String installsText,
                             Long installsMin, Double installsGrowth7d, BigDecimal rating, Integer ratingCount,
                             Double ratingCountGrowth7d, Instant updatedAt, Boolean adSupported, String iapRange) {
    }

    /** chart: the chart where this app ranks best now (null when it is not ranked). */
    public record CompareResponse(String storeAppId, String country, String chart, List<CompareRow> rows) {
    }

    /** Item 6: a complaint or praise term, with how many reviews use it and up to 3 of them. */
    public record TermRow(String term, int count, List<ReviewText> examples) {
    }

    public record ReviewInsights(String storeAppId, String country, String range, String language, List<ReviewDay> days,
                                 PlayAppPage.RatingMix mix, PlayAppPage.ReplyStats replies, List<TermRow> complaints,
                                 List<TermRow> praise) {
    }

    /**
     * Item 8: one of a developer's games. status: NEW, PREREGISTRATION, NOT_IN_CHARTS or null.
     * current: the app whose page asked for the list.
     */
    public record DeveloperGame(AppCard app, String category, LocalDate released, String status, RankNow rank,
                                String installsText, Long installsMin, Instant firstSeenAt, boolean current) {
    }

    /** games: total in the catalogue; listed: after the filter and limit. */
    public record DeveloperResponse(String developerId, String developer, String website, String country, int games,
                                    int inCharts, Instant firstSeenAt, DeveloperGame newest, String sort, String filter,
                                    List<DeveloperGame> listed) {
    }

    public record DeveloperRankSeries(AppCard app, List<com.apptracker.api.ApiModel.Point> points) {
    }

    /** Best rank per day of the developer's charted games (top 8), in the country's tracked Play charts. */
    public record DeveloperRanksResponse(String developerId, String country, String range, List<DeveloperRankSeries> series) {
    }
}
