package com.apptracker.radar;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collections;
import java.util.EnumSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Reasons and score of a Radar candidate. Pure: the service gathers the facts,
 * this decides. Works in time, not in a number of readings, so it means the
 * same at any collection interval.
 */
public final class RadarScorer {

    private RadarScorer() {
    }

    static final int NEW_APP_DAYS = 90;
    static final int CLIMBING_PLACES = 10;
    static final int STEADY_PERCENT = 60;
    static final int STEADY_MIN_READINGS = 4;
    static final int RATINGS_PERCENT = 30;
    static final int RATINGS_MIN_GAIN = 20;
    static final int FAST_TOP_PERCENT = 10;
    static final int MULTI_COUNTRY_MIN = 2;
    /** Apps seen within this time of a chart's first reading were already there: not new. */
    public static final Duration WARM_UP = Duration.ofHours(48);
    /**
     * The body of a chart: its top 75%. Below it, Apple's 100-entry feeds churn: old apps
     * that hover around the last ranks drop in and out, which is neither "new" nor a climb.
     */
    static final int BODY_PERCENT = 75;

    /** One VALID reading of a chart in which the app is ranked. */
    public record Reading(Instant at, int rank) {
    }

    /**
     * Steps between consecutive readings of one chart. Steps longer than
     * gapFactor × interval follow an outage and are not counted.
     */
    public record Steps(int readings, int steps, int improved) {

        public static final Steps NONE = new Steps(0, 0, 0);

        public static Steps of(List<Reading> readings, int intervalMinutes, int gapFactor) {
            Duration gap = Duration.ofMinutes((long) intervalMinutes * gapFactor);
            int steps = 0;
            int improved = 0;
            for (int i = 1; i < readings.size(); i++) {
                Reading a = readings.get(i - 1);
                Reading b = readings.get(i);
                if (Duration.between(a.at(), b.at()).compareTo(gap) > 0) continue;
                steps++;
                if (b.rank() < a.rank()) improved++;
            }
            return new Steps(readings.size(), steps, improved);
        }

        public boolean steady() {
            return readings >= STEADY_MIN_READINGS && steps > 0 && improved * 100 >= STEADY_PERCENT * steps;
        }
    }

    /**
     * Where an app went in one chart over the period.
     *
     * @param startRank    rank in the chart's first reading of the period (null = not ranked)
     * @param currentRank  rank in the chart's latest reading (null = not ranked now)
     * @param placesGained first rank of the period minus the current rank; null when not ranked now
     * @param bottomToTop  in the bottom half at the start of the period, in the top half now
     * @param bestRank     best rank in the period; null when not ranked in it
     * @param depth        entries the chart really has
     */
    public record Move(Integer startRank, Integer currentRank, Integer placesGained, boolean bottomToTop, Steps steps,
                       Integer bestRank, int depth) {

        /**
         * @param readings  the app's readings in the period, oldest first
         * @param periodStartReading time of the chart's first reading in the period
         * @param latestReading      time of the chart's latest reading
         * @param depth     entries the chart really has (e.g. 100 when 200 are asked for)
         */
        public static Move of(List<Reading> readings, Instant periodStartReading, Instant latestReading, int depth,
                              int intervalMinutes, int gapFactor) {
            if (readings.isEmpty()) return new Move(null, null, null, false, Steps.NONE, null, depth);
            Reading first = readings.get(0);
            Reading last = readings.get(readings.size() - 1);
            Integer start = first.at().equals(periodStartReading) ? first.rank() : null;
            Integer current = last.at().equals(latestReading) ? last.rank() : null;
            Integer gained = current == null ? null : first.rank() - current;
            int half = depth / 2;
            boolean bottomToTop = start != null && current != null && start > half && current <= half;
            int best = readings.stream().mapToInt(Reading::rank).min().orElseThrow();
            return new Move(start, current, gained, bottomToTop, Steps.of(readings, intervalMinutes, gapFactor), best, depth);
        }

        /** Reached the body of the chart (its top 75%) at least once in the period. */
        public boolean reachedBody() {
            return bestRank != null && inBody(bestRank, depth);
        }

        /** In the body of the chart now. */
        public boolean inBodyNow() {
            return currentRank != null && inBody(currentRank, depth);
        }
    }

    static boolean inBody(int rank, int depth) {
        return rank * 100L <= (long) depth * BODY_PERCENT;
    }

    /**
     * What the scorer needs to know about an app.
     *
     * @param ratingsStart rating count at the start of the 7 days; null when fewer than 2 daily rows
     * @param ratingsFast  in the top 10% of rating growth (see {@link #fastest})
     * @param countries    enabled countries the app ranks in now
     */
    public record Facts(
            LocalDate releaseDate,
            boolean newInCharts,
            Move move,
            Integer ratingsStart,
            Integer ratingsEnd,
            boolean ratingsFast,
            boolean unknownTheme,
            boolean hasFollowers,
            int countries,
            boolean newDeveloper,
            PlayFacts play) {

        /** An App Store app (or a Play app without extras data): no Play reasons. */
        public Facts(LocalDate releaseDate, boolean newInCharts, Move move, Integer ratingsStart, Integer ratingsEnd,
                     boolean ratingsFast, boolean unknownTheme, boolean hasFollowers, int countries, boolean newDeveloper) {
            this(releaseDate, newInCharts, move, ratingsStart, ratingsEnd, ratingsFast, unknownTheme, hasFollowers,
                    countries, newDeveloper, null);
        }
    }

    static final int INSTALLS_PERCENT = 20;
    static final int SIMILAR_TO_HITS_MIN = 2;
    static final int REVIEWS_SURGE_MIN = 5;

    /**
     * Google Play extras' facts (Milestone 11.1). Null for App Store apps, so their
     * reasons and scores are exactly those of before.
     *
     * @param launchedInPeriod pre-registration or early access ended within the period
     * @param installsStart    installs 7 days ago (precise when known, else the range's lower bound)
     * @param similarToTop25   Top 25 apps whose Google "similar apps" list this app
     * @param reviews7d        new reviews over the last 7 days; reviewsPrev7d over the 7 days before
     */
    public record PlayFacts(boolean launchedInPeriod, Long installsStart, Long installsEnd, int similarToTop25,
                            int reviews7d, int reviewsPrev7d) {
    }

    /** The reasons that apply, in chip order. Play reasons only when {@code f.play()} is set. */
    public static List<Reason> reasons(Facts f, LocalDate today) {
        Set<Reason> r = EnumSet.noneOf(Reason.class);
        if (f.releaseDate() != null && !f.releaseDate().isBefore(today.minusDays(NEW_APP_DAYS))) r.add(Reason.NEW_APP);
        if (f.newInCharts()) r.add(Reason.NEW_IN_CHARTS);
        Move m = f.move();
        // A climb at the very bottom of the chart (99 → 89) is churn, not a climb: it must end in the body.
        if (m != null && ((m.placesGained() != null && m.placesGained() >= CLIMBING_PLACES && m.inBodyNow())
                || m.bottomToTop())) {
            r.add(Reason.CLIMBING);
        }
        if (m != null && m.steps().steady()) r.add(Reason.STEADY);
        if (ratingsGrowing(f.ratingsStart(), f.ratingsEnd())) r.add(Reason.RATINGS_GROWING);
        if (f.ratingsFast()) r.add(Reason.RATINGS_FAST);
        if (f.unknownTheme()) r.add(Reason.UNKNOWN_THEME);
        if (f.hasFollowers()) r.add(Reason.HAS_FOLLOWERS);
        if (f.countries() >= MULTI_COUNTRY_MIN) r.add(Reason.MULTI_COUNTRY);
        if (f.newDeveloper()) r.add(Reason.NEW_DEVELOPER);
        PlayFacts p = f.play();
        if (p != null) {
            if (p.launchedInPeriod()) r.add(Reason.JUST_LAUNCHED);
            if (installsGrowing(p.installsStart(), p.installsEnd())) r.add(Reason.INSTALLS_GROWING);
            if (p.similarToTop25() >= SIMILAR_TO_HITS_MIN) r.add(Reason.SIMILAR_TO_HITS);
            if (p.reviews7d() >= REVIEWS_SURGE_MIN && p.reviews7d() >= 2 * p.reviewsPrev7d()) r.add(Reason.REVIEWS_SURGE);
        }
        return List.copyOf(r);
    }

    /** +20% or more over 7 days, from a known positive start. */
    public static boolean installsGrowing(Long start, Long end) {
        return start != null && end != null && start > 0 && (end - start) * 100 >= INSTALLS_PERCENT * start;
    }

    public static int score(List<Reason> reasons) {
        return reasons.stream().mapToInt(r -> r.points).sum();
    }

    /** +30% and +20 ratings or more. A start of 0 needs only the +20. */
    public static boolean ratingsGrowing(Integer start, Integer end) {
        if (start == null || end == null) return false;
        int gain = end - start;
        return gain >= RATINGS_MIN_GAIN && gain * 100L >= (long) RATINGS_PERCENT * start;
    }

    /** Growth in percent; null without data or from 0. */
    public static Double growthPercent(Integer start, Integer end) {
        if (start == null || end == null || start == 0) return null;
        return Math.round((end - start) * 1000.0 / start) / 10.0;
    }

    /** The apps whose rating gain (ratings over 7 days) is in the top 10%; a gain of 0 never counts. */
    public static <K> Set<K> fastest(Map<K, Integer> gains) {
        if (gains.isEmpty()) return Set.of();
        List<Integer> sorted = new ArrayList<>(gains.values());
        sorted.sort(Collections.reverseOrder());
        int k = Math.max(1, (int) Math.ceil(sorted.size() * FAST_TOP_PERCENT / 100.0));
        int threshold = Math.max(1, sorted.get(k - 1));
        return gains.entrySet().stream().filter(e -> e.getValue() >= threshold)
                .map(Map.Entry::getKey).collect(Collectors.toSet());
    }

    /**
     * New = first seen within the period, and more than the warm-up after the
     * first reading of the data it was seen in (a chart, or the whole tracker).
     * Without that, every app would look new until the history is long enough.
     */
    public static boolean isNew(Instant firstSeen, Instant dataStart, Instant periodStart) {
        return firstSeen != null && dataStart != null
                && !firstSeen.isBefore(periodStart) && firstSeen.isAfter(dataStart.plus(WARM_UP));
    }
}
