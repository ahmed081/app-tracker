package com.apptracker.play;

import com.apptracker.api.ApiModel.AppCard;
import com.apptracker.api.ApiModel.Point;
import com.apptracker.play.PlayModel.CompareRow;
import com.apptracker.play.PlayModel.RankNow;
import com.apptracker.play.PlayPageRepository.Facts;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

class PlayPageServiceTest {

    private static AppCard card(String id, String rating, Integer count) {
        return new AppCard(null, "App " + id, "Dev", null, rating == null ? null : new BigDecimal(rating), count, "play", id);
    }

    private static Facts facts(long id, Long min, Long max, Long weekAgo, Integer count, Integer countWeekAgo) {
        return new Facts(id, min, max, min == null ? null : min + "+", weekAgo, new BigDecimal("4.2"), count, countWeekAgo,
                "2.4", Instant.parse("2026-11-28T00:00:00Z"), "Teen", "Casino", null, true, true, "₱49 - ₱4,990 per item",
                false, false, false, "Dev", "Dev", null);
    }

    @Test
    void compareRowsKeepOrderMarkTheAppAndUseDetailsForUnchartedApps() {
        Map<Long, AppCard> cards = Map.of(1L, card("a", "4.5", 900), 2L, card("b", "3.9", 100), 3L, card("c", "4.0", 50));
        Map<Long, Facts> facts = Map.of(1L, facts(1, 100_000L, 150_000L, 120_000L, 1_100, 1_000),
                2L, facts(2, 10_000L, null, null, 120, 100));
        Map<Long, RankNow> ranks = Map.of(1L, new RankNow("ph/900006/top-free", 4, 2));
        List<CompareRow> rows = PlayPageService.compareRows(List.of(1L, 2L, 3L, 4L), 1L, cards, facts, ranks);

        assertEquals(List.of("a", "b", "c"), rows.stream().map(r -> r.app().storeAppId()).toList());   // 4 has no card
        CompareRow me = rows.get(0);
        assertEquals(true, me.current());
        assertEquals(4, me.rank());
        assertEquals(25.0, me.installsGrowth7d());          // precise counts only
        assertEquals(10.0, me.ratingCountGrowth7d());
        CompareRow uncharted = rows.get(1);
        assertEquals(false, uncharted.current());
        assertNull(uncharted.rank());
        assertEquals("10000+", uncharted.installsText());   // still shown from details
        assertNull(uncharted.installsGrowth7d());           // a range only: no growth
        CompareRow noDetails = rows.get(2);
        assertEquals(new BigDecimal("4.0"), noDetails.rating());   // from the card
        assertEquals(50, noDetails.ratingCount());
    }

    @Test
    void developerRankSeriesPickTheBestRankedGames() {
        Instant d1 = Instant.parse("2026-11-29T00:00:00Z");
        Instant d2 = Instant.parse("2026-11-30T00:00:00Z");
        Map<Long, List<Point>> perDay = new LinkedHashMap<>();
        perDay.put(1L, List.of(new Point(d1, 30), new Point(d2, 12)));
        perDay.put(2L, List.of(new Point(d1, 3), new Point(d2, 5)));
        perDay.put(3L, List.of(new Point(d1, 1), new Point(d2, 12)));
        perDay.put(4L, List.of());
        assertEquals(List.of(2L, 3L), PlayPageService.topSeries(perDay, 2));
        assertEquals(List.of(2L, 3L, 1L), PlayPageService.topSeries(perDay, 8));
    }
}
