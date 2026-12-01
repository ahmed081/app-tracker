package com.apptracker.watch;

import com.apptracker.watch.AlertMatcher.Alert;
import com.apptracker.watch.AlertMatcher.AlertEvent;
import com.apptracker.watch.AlertMatcher.Target;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class AlertMatcherTest {

    private static final Instant T = Instant.parse("2026-11-20T12:00:00Z");
    private static final String CHART = "ph/7006/top-free";
    private static final List<Integer> TIERS = List.of(10, 5);

    private static AlertEvent ev(String key, int minutes, String store, String chart, long app, Long dev, String type,
                                 Integer tier, Integer prev, Integer cur, boolean gap) {
        return new AlertEvent(key, 1, T.plusSeconds(minutes * 60L), store, chart, "ph", app, dev, type, tier, prev, cur,
                2, gap, null, null);
    }

    private static AlertEvent chartEv(String type, Integer tier, Integer prev, Integer cur) {
        return ev("e1", 0, "apple", CHART, 1, 7L, type, tier, prev, cur, false);
    }

    private static Target app(long id, String chart, AlertRule rule) {
        return new Target(id, WatchModel.APP, "apple", 1L, chart, null, rule);
    }

    private static AlertRule custom(List<String> types, Integer min, List<Integer> tiers) {
        return new AlertRule(AlertRule.CUSTOM, types, min, tiers);
    }

    private static boolean hit(AlertEvent e, Target w) {
        return AlertMatcher.match(e, w, TIERS).isPresent();
    }

    @Test
    void presets() {
        Target important = app(1, null, AlertRule.important());
        Target all = app(2, null, new AlertRule(AlertRule.ALL, null, null, null));
        assertTrue(hit(chartEv("REACHED_NUMBER_ONE", null, 3, 1), important));
        assertTrue(hit(chartEv("LEFT_TOP_N", 10, 9, 12), important));
        assertTrue(!hit(chartEv("BIG_MOVE", null, 40, 20), important));
        assertTrue(hit(chartEv("BIG_MOVE", null, 40, 20), all));
        assertTrue(hit(chartEv(AlertMatcher.NEW_VERSION, null, null, null), all));
        assertTrue(!hit(chartEv("MOVED_UP", null, 30, 25), all));
    }

    @Test
    void customMinimumMoveAndTiers() {
        Target moves = app(1, null, custom(List.of("MOVED_UP", "BIG_MOVE"), 10, null));
        assertTrue(!hit(chartEv("MOVED_UP", null, 30, 25), moves));
        assertTrue(hit(chartEv("MOVED_UP", null, 30, 20), moves));
        assertTrue(hit(chartEv("BIG_MOVE", null, 20, 31), moves));
        Target top5 = app(2, null, custom(List.of("ENTERED_TOP_N"), null, List.of(5)));
        assertTrue(hit(chartEv("ENTERED_TOP_N", 5, 6, 4), top5));
        assertTrue(!hit(chartEv("ENTERED_TOP_N", 10, 11, 9), top5));
        Target anyTier = app(3, null, custom(List.of("ENTERED_TOP_N"), null, null));
        assertTrue(hit(chartEv("ENTERED_TOP_N", 10, 11, 9), anyTier));
    }

    @Test
    void appWatchInOneChartOnly() {
        Target here = app(1, CHART, AlertRule.important());
        Target elsewhere = app(2, "ph/7005/top-free", AlertRule.important());
        assertTrue(hit(chartEv("REACHED_NUMBER_ONE", null, 2, 1), here));
        assertTrue(!hit(chartEv("REACHED_NUMBER_ONE", null, 2, 1), elsewhere));
        // An app-level event (no chart) reaches every watch of the app.
        AlertEvent version = ev("v1", 0, "apple", null, 1, null, AlertMatcher.NEW_VERSION, null, null, null, false);
        assertTrue(hit(version, app(3, "ph/7005/top-free", new AlertRule(AlertRule.ALL, null, null, null))));
    }

    @Test
    void chartBigMomentsFollowTheHighestTier() {
        Target chart = new Target(9, WatchModel.CHART, "apple", null, CHART, null, null);
        AlertEvent top10 = chartEv("ENTERED_TOP_N", 10, 11, 8);
        AlertEvent top20 = chartEv("ENTERED_TOP_N", 20, 21, 18);
        AlertEvent entry = chartEv("NEW_ENTRY", null, null, 15);
        assertTrue(AlertMatcher.match(top10, chart, TIERS).isPresent());
        assertTrue(AlertMatcher.match(entry, chart, TIERS).isEmpty());          // #15 is outside the Top 10
        // The rules now have a Top 20: it becomes the big moment, and #15 is inside it.
        List<Integer> withTop20 = List.of(20, 10, 5);
        assertTrue(AlertMatcher.match(top10, chart, withTop20).isEmpty());
        assertTrue(AlertMatcher.match(top20, chart, withTop20).isPresent());
        assertTrue(AlertMatcher.match(entry, chart, withTop20).isPresent());
        assertTrue(AlertMatcher.match(chartEv("LEFT_CHART", null, 3, null), chart, TIERS).isEmpty());
    }

    @Test
    void gapEventsAndOtherStoresNeverAlert() {
        Target all = app(1, null, new AlertRule(AlertRule.ALL, null, null, null));
        assertTrue(!hit(ev("e2", 0, "apple", CHART, 1, null, "REACHED_NUMBER_ONE", null, 2, 1, true), all));
        assertTrue(!hit(ev("e3", 0, "play", CHART, 1, null, "REACHED_NUMBER_ONE", null, 2, 1, false), all));
    }

    @Test
    void playTypesOnlyForGooglePlayApps() {
        AlertEvent launchedApple = ev("p1", 0, "apple", null, 1, null, "LAUNCHED", null, null, null, false);
        AlertEvent launchedPlay = ev("p2", 0, "play", null, 1, null, "LAUNCHED", null, null, null, false);
        AlertRule all = new AlertRule(AlertRule.ALL, null, null, null);
        assertTrue(!hit(launchedApple, app(1, null, all)));
        assertTrue(hit(launchedPlay, new Target(2, WatchModel.APP, "play", 1L, null, null, all)));
        assertTrue(!hit(launchedPlay, new Target(3, WatchModel.APP, "play", 1L, null, null, AlertRule.important())));
        // CUSTOM may pick them for a Play app only.
        AlertRule pick = custom(List.of("INSTALLS_MILESTONE"), null, null);
        assertTrue(pick.validate(TIERS, "apple").containsKey("eventTypes"));
        assertTrue(pick.validate(TIERS, "play").isEmpty());
    }

    @Test
    void developerAlerts() {
        Target dev = new Target(5, WatchModel.DEVELOPER, "apple", null, null, 7L, null);
        assertEquals(Optional.of(AlertMatcher.DEV_TOP_ENTRY), AlertMatcher.match(chartEv("ENTERED_TOP_N", 10, 12, 9), dev, TIERS));
        assertTrue(AlertMatcher.match(chartEv("ENTERED_TOP_N", 5, 6, 4), dev, TIERS).isEmpty());   // not the highest tier
        AlertEvent newApp = ev("n1", 0, "apple", CHART, 1, 7L, AlertMatcher.DEV_NEW_APP, null, null, 40, false);
        assertEquals(Optional.of(AlertMatcher.DEV_NEW_APP), AlertMatcher.match(newApp, dev, TIERS));
        assertTrue(AlertMatcher.match(newApp, new Target(6, WatchModel.DEVELOPER, "apple", null, null, 8L, null), TIERS).isEmpty());
        // An app watch never shows a developer's new app.
        assertTrue(!hit(newApp, app(1, null, new AlertRule(AlertRule.ALL, null, null, null))));
    }

    @Test
    void oneAlertPerEventWithTheMostPermissiveWatch() {
        Target inChart = app(1, CHART, AlertRule.important());
        Target allCharts = app(2, null, AlertRule.important());
        Target allTypes = app(3, null, new AlertRule(AlertRule.ALL, null, null, null));
        List<Alert> out = AlertMatcher.alerts(List.of(chartEv("REACHED_NUMBER_ONE", null, 2, 1)),
                List.of(inChart, allCharts, allTypes), Map.of("apple", TIERS));
        assertEquals(1, out.size());
        assertEquals(3, out.get(0).watch().watchId());
        out = AlertMatcher.alerts(List.of(chartEv("REACHED_NUMBER_ONE", null, 2, 1)), List.of(inChart, allCharts),
                Map.of("apple", TIERS));
        assertEquals(2, out.get(0).watch().watchId());            // "all charts" before one chart
    }

    @Test
    void cooldownKeepsTheFirstPerThreeHoursAndDoesNotMergeOppositeTypes() {
        Target w = app(1, null, AlertRule.important());
        List<AlertEvent> events = List.of(
                ev("a", 0, "apple", CHART, 1, null, "ENTERED_TOP_N", 10, 11, 9, false),
                ev("b", 60, "apple", CHART, 1, null, "LEFT_TOP_N", 10, 9, 11, false),
                ev("c", 120, "apple", CHART, 1, null, "ENTERED_TOP_N", 10, 11, 9, false),
                ev("d", 181, "apple", CHART, 1, null, "ENTERED_TOP_N", 10, 11, 9, false),
                ev("e", 150, "apple", "ph/7005/top-free", 1, null, "ENTERED_TOP_N", 10, 11, 9, false));
        List<Alert> visible = AlertMatcher.cooldown(AlertMatcher.alerts(events, List.of(w), Map.of("apple", TIERS)));
        assertEquals(List.of("a", "b", "e", "d"), visible.stream().map(a -> a.event().key()).toList());
    }
}
