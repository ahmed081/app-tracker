package com.apptracker.play;

import com.apptracker.play.PlayAppPage.Game;
import com.apptracker.play.PlayAppPage.ListingChange;
import com.apptracker.play.PlayParsers.Review;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

class PlayAppPageTest {

    private static final Instant T = Instant.parse("2026-11-20T10:00:00Z");

    private static Review review(String id, int hoursAfterT, Integer score, String text, Integer replyAfterHours) {
        Instant date = T.plusSeconds(hoursAfterT * 3600L);
        return new Review(id, date, score, text, "2.4", 0, replyAfterHours != null,
                replyAfterHours == null ? null : date.plusSeconds(replyAfterHours * 3600L));
    }

    @Test
    void listingChangesFieldByField() throws IOException {
        String before = """
                {"appId":"a","title":"Tongits Go","summary":"Play cards","icon":"https://i/1","headerImage":"https://h/1",
                 "screenshots":["https://s/1","https://s/2"],"video":"https://v/1","description":"Long text one","score":4.1}""";
        String after = """
                {"appId":"a","title":"Tongits Go: Pusoy","summary":"Play cards","icon":"https://i/2","headerImage":"https://h/1",
                 "screenshots":["https://s/1","https://s/3"],"description":"Long text two","score":4.3}""";
        assertEquals(List.of(
                new ListingChange("title", "Tongits Go", "Tongits Go: Pusoy"),
                new ListingChange("icon", "https://i/1", "https://i/2"),
                new ListingChange("screenshots", "[\"https://s/1\",\"https://s/2\"]", "[\"https://s/1\",\"https://s/3\"]"),
                new ListingChange("description", "Long text one", "Long text two")),   // video missing after: not a change
                PlayAppPage.listingChanges(before, after));
        assertEquals(List.of(), PlayAppPage.listingChanges(before, before));
    }

    @Test
    void aLongDescriptionKeepsOnlyItsStart() throws IOException {
        String a = "x".repeat(400);
        String b = "x".repeat(399) + "y";
        List<ListingChange> c = PlayAppPage.listingChanges("{\"description\":\"" + a + "\"}", "{\"description\":\"" + b + "\"}");
        assertEquals(1, c.size());
        assertEquals(300, c.get(0).oldValue().length());
        assertEquals(c.get(0).oldValue(), c.get(0).newValue());   // the change is past the kept start
    }

    @Test
    void ratingMixBeforeAndAfterTheLastUpdate() {
        List<Review> r = List.of(review("1", 0, 1, "", null), review("2", 1, 5, "", null), review("3", 30, 1, "", null),
                review("4", 31, 1, "", null), review("5", 32, null, "", null));
        PlayAppPage.RatingMix mix = PlayAppPage.mix(r, "2.4", T.plusSeconds(24 * 3600));
        assertEquals(List.of(1, 0, 0, 0, 1), mix.before());
        assertEquals(List.of(2, 0, 0, 0, 0), mix.after());
        assertNull(PlayAppPage.mix(r, "2.4", null));
    }

    @Test
    void replyShareAndMedianTime() {
        List<Review> r = List.of(review("1", 0, 1, "", 2), review("2", 0, 1, "", 10), review("3", 0, 1, "", 4),
                review("4", 0, 5, "", null));
        PlayAppPage.ReplyStats s = PlayAppPage.replies(r);
        assertEquals(new PlayAppPage.ReplyStats(4, 3, 75, 4.0), s);
        assertEquals(new PlayAppPage.ReplyStats(0, 0, 0, null), PlayAppPage.replies(List.of()));
        // Replied, but no reply time known: counted in the share, not in the median.
        Review noTime = new Review("x", T, 2, "", null, 0, true, null);
        assertEquals(new PlayAppPage.ReplyStats(1, 1, 100, null), PlayAppPage.replies(List.of(noTime)));
    }

    @Test
    void complaintTermsWithPhrasesAndExamples() {
        List<Review> low = new ArrayList<>(List.of(
                review("1", 0, 1, "Too many ads, and the ads are long", null),
                review("2", 1, 2, "Lost coins after update. Too many ads!", null),
                review("3", 2, 1, "lost coins again", null),
                review("4", 3, 5, "great game", null)));
        List<PlayAppPage.Term> terms = PlayAppPage.terms(PlayAppPage.byStars(low, true), 4);
        assertEquals(List.of("ads", "coin", "lost", "lost coin"), terms.stream().map(PlayAppPage.Term::term).toList());
        assertEquals(2, terms.get(0).count());                     // each review counts once
        assertEquals(List.of("2", "1"), terms.get(0).examples().stream().map(Review::id).toList());   // newest first
        assertTrue(PlayAppPage.byStars(low, false).stream().allMatch(r -> r.score() >= 4));
    }

    @Test
    void portfolioStatus() {
        LocalDate today = LocalDate.of(2026, 12, 1);
        assertEquals("PREREGISTRATION", PlayAppPage.gameStatus(null, true, false, today));
        assertEquals("NEW", PlayAppPage.gameStatus(today.minusDays(30), false, true, today));
        assertEquals("NOT_IN_CHARTS", PlayAppPage.gameStatus(today.minusDays(31), false, false, today));
        assertNull(PlayAppPage.gameStatus(today.minusDays(31), false, true, today));
        assertEquals("NOT_IN_CHARTS", PlayAppPage.gameStatus(today.plusDays(3), false, false, today));   // a future date is not "new"
    }

    @Test
    void portfolioSortsWithTheCurrentAppFirst() {
        Game a = new Game("a", LocalDate.of(2026, 1, 1), null, 5, 1_000L);
        Game b = new Game("b", LocalDate.of(2026, 11, 1), null, null, 50_000L);
        Game c = new Game("c", null, Instant.parse("2026-06-01T00:00:00Z"), 2, null);
        List<Game> games = new ArrayList<>(List.of(a, b, c));
        games.sort(PlayAppPage.order(PlayAppPage.Sort.NEWEST, "a"));
        assertEquals(List.of(a, b, c), games);
        games.sort(PlayAppPage.order(PlayAppPage.Sort.BEST_RANK, null));
        assertEquals(List.of(c, a, b), games);
        games.sort(PlayAppPage.order(PlayAppPage.Sort.MOST_INSTALLS, null));
        assertEquals(List.of(b, a, c), games);
        assertEquals(PlayAppPage.Sort.BEST_RANK, PlayAppPage.sort("rank"));
        assertEquals(PlayAppPage.Sort.NEWEST, PlayAppPage.sort("anything"));
    }

    @Test
    void growth() {
        assertEquals(20.0, PlayAppPage.growth(100, 120));
        assertNull(PlayAppPage.growth(0, 120));
        assertNull(PlayAppPage.growth(null, 120));
    }
}
