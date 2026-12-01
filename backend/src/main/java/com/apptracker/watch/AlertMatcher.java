package com.apptracker.watch;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;

/**
 * Which events become alerts (Milestone 9). Pure: events and watches in,
 * alerts out. Alerts are computed at read time and never stored, so a rule
 * change applies at once, also to past alerts.
 */
public final class AlertMatcher {

    private AlertMatcher() {
    }

    public static final Duration COOLDOWN = Duration.ofHours(3);

    /** A developer's app appears for the first time (in a tracked chart, or in its Google Play catalogue). */
    public static final String DEV_NEW_APP = "DEV_NEW_APP";
    /** A developer's app enters the highest configured tier of a tracked chart. */
    public static final String DEV_TOP_ENTRY = "DEV_TOP_ENTRY";
    public static final String NEW_VERSION = "NEW_VERSION";

    /** Events about the app, not one chart: shown once, chart null. */
    static final Set<String> APP_LEVEL = Set.of(NEW_VERSION, DEV_NEW_APP, "LAUNCHED", "PREREGISTER_OPENED", "INSTALLS_MILESTONE");
    /** What a developer watch reports (fixed in v1), besides its top-tier entries. */
    static final Set<String> DEVELOPER_TYPES = Set.of(DEV_NEW_APP, "PREREGISTER_OPENED", "LAUNCHED");
    static final Set<String> MOVES = Set.of("BIG_MOVE", "MOVED_UP", "MOVED_DOWN");
    static final Set<String> TIER_TYPES = Set.of("ENTERED_TOP_N", "LEFT_TOP_N");

    /**
     * Something that can become an alert: a chart event, a version change, a Google
     * Play app event or a developer's new app.
     *
     * @param key         unique per source event (de-duplication and paging)
     * @param id          the chart event's id; a negative id for the other sources
     * @param chartKey    null for app-level events
     * @param country     where the app's name is looked up
     * @param developerId the app's developer (internal id), null when unknown
     * @param from        before/after values: versions, installs texts; null otherwise
     */
    public record AlertEvent(String key, long id, Instant at, String store, String chartKey, String country, long appId,
                             Long developerId, String type, Integer tier, Integer previousRank, Integer currentRank,
                             int importance, boolean gap, String from, String to) {
    }

    /** An active watch, as the matcher needs it. rule: APP watches only. */
    public record Target(long watchId, String kind, String store, Long appId, String chartKey, Long developerId,
                         AlertRule rule) {
    }

    /** An alert: the event, the type shown (DEV_TOP_ENTRY for a developer's top-tier entry), and the watch. */
    public record Alert(AlertEvent event, String type, Target watch) {
    }

    /**
     * The type this watch shows for the event, or empty when the watch does not alert on it.
     *
     * @param configuredTiers the tiers of the event rules of the watch's store
     */
    public static Optional<String> match(AlertEvent e, Target w, List<Integer> configuredTiers) {
        if (e.gap() || !Objects.equals(e.store(), w.store())) return Optional.empty();
        if (AlertRule.PLAY_TYPES.contains(e.type()) && !"play".equals(w.store())) return Optional.empty();
        int highest = BigMoments.highestTier(configuredTiers);
        return switch (w.kind()) {
            case WatchModel.CHART -> e.chartKey() != null && e.chartKey().equals(w.chartKey())
                    && BigMoments.matches(e.type(), e.tier(), e.currentRank(), highest) ? Optional.of(e.type()) : Optional.empty();
            case WatchModel.DEVELOPER -> {
                if (w.developerId() == null || !w.developerId().equals(e.developerId())) yield Optional.empty();
                if (DEVELOPER_TYPES.contains(e.type())) yield Optional.of(e.type());
                yield "ENTERED_TOP_N".equals(e.type()) && e.tier() != null && e.tier() == highest
                        ? Optional.of(DEV_TOP_ENTRY) : Optional.empty();
            }
            case WatchModel.APP -> {
                if (w.appId() == null || w.appId() != e.appId() || DEV_NEW_APP.equals(e.type())) yield Optional.empty();
                if (e.chartKey() != null && w.chartKey() != null && !e.chartKey().equals(w.chartKey())) yield Optional.empty();
                yield ruleMatches(e, w.rule() == null ? AlertRule.important() : w.rule(), w.store(), configuredTiers)
                        ? Optional.of(e.type()) : Optional.empty();
            }
            default -> Optional.empty();
        };
    }

    static boolean ruleMatches(AlertEvent e, AlertRule rule, String store, List<Integer> configuredTiers) {
        return switch (rule.preset()) {
            case AlertRule.IMPORTANT -> AlertRule.IMPORTANT_TYPES.contains(e.type());
            case AlertRule.ALL -> AlertRule.allTypes(store).contains(e.type());
            case AlertRule.CUSTOM -> {
                if (rule.eventTypes() == null || !rule.eventTypes().contains(e.type())) yield false;
                if (MOVES.contains(e.type())) {
                    int min = rule.minPlaces() == null ? AlertRule.DEFAULT_MIN_PLACES : rule.minPlaces();
                    yield e.previousRank() != null && e.currentRank() != null
                            && Math.abs(e.previousRank() - e.currentRank()) >= min;
                }
                if (TIER_TYPES.contains(e.type())) {
                    List<Integer> tiers = rule.tiers() == null ? configuredTiers : rule.tiers();
                    yield e.tier() != null && tiers.contains(e.tier());
                }
                yield true;
            }
            default -> false;
        };
    }

    /** How much a watch lets through, to keep the most permissive one when several match one event. */
    static int permissiveness(Target w) {
        if (!WatchModel.APP.equals(w.kind())) return WatchModel.DEVELOPER.equals(w.kind()) ? 1 : 0;
        String preset = w.rule() == null ? AlertRule.IMPORTANT : w.rule().preset();
        return switch (preset) {
            case AlertRule.ALL -> 4;
            case AlertRule.CUSTOM -> 3;
            default -> 2;
        };
    }

    private static final Comparator<Target> MOST_PERMISSIVE = Comparator
            .comparingInt((Target w) -> -permissiveness(w))
            .thenComparing(w -> w.chartKey() != null)       // "all charts" before one chart
            .thenComparingLong(Target::watchId);

    /**
     * Every event that some watch alerts on, once (by event key), with the most
     * permissive matching watch; oldest first.
     */
    public static List<Alert> alerts(List<AlertEvent> events, List<Target> watches, Map<String, List<Integer>> tiersByStore) {
        Map<String, Alert> byKey = new LinkedHashMap<>();
        for (AlertEvent e : events) {
            List<Integer> tiers = tiersByStore.getOrDefault(e.store(), List.of(10));
            for (Target w : watches) {
                Optional<String> type = match(e, w, tiers);
                if (type.isEmpty()) continue;
                Alert candidate = new Alert(e, type.get(), w);
                byKey.merge(e.key(), candidate, (a, b) -> MOST_PERMISSIVE.compare(a.watch(), b.watch()) <= 0 ? a : b);
            }
        }
        List<Alert> out = new ArrayList<>(byKey.values());
        out.sort(OLDEST_FIRST);
        return out;
    }

    public static final Comparator<Alert> OLDEST_FIRST = Comparator.comparing((Alert a) -> a.event().at())
            .thenComparing(a -> a.event().key());

    /**
     * The quieter feed: the same watch, app, chart and type at most once per 3 hours
     * (the first is kept). Opposite types are not merged. Input and output oldest first.
     */
    public static List<Alert> cooldown(List<Alert> oldestFirst) {
        Map<String, Instant> lastShown = new HashMap<>();
        List<Alert> out = new ArrayList<>();
        for (Alert a : oldestFirst) {
            String k = a.watch().watchId() + "|" + a.event().appId() + "|" + a.event().chartKey() + "|" + a.type();
            Instant last = lastShown.get(k);
            if (last != null && a.event().at().isBefore(last.plus(COOLDOWN))) continue;
            lastShown.put(k, a.event().at());
            out.add(a);
        }
        return out;
    }
}
