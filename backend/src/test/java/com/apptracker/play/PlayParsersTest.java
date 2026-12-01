package com.apptracker.play;

import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class PlayParsersTest {

    private static String fixture(String name) throws IOException {
        try (var in = PlayParsersTest.class.getResourceAsStream("/fixtures/" + name)) {
            if (in == null) throw new IOException("missing fixture " + name);
            return new String(in.readAllBytes(), StandardCharsets.UTF_8);
        }
    }

    @Test
    void readsStatusInstallsAndBusinessModelFromARealAppPage() throws IOException {
        PlayParsers.Details d = PlayParsers.details(fixture("play-details-ph-sample.json"));
        assertEquals("com.tongitsgo.play", d.appId());
        PlayParsers.Status s = d.status();
        assertEquals(false, s.preregister());
        assertEquals(false, s.earlyAccess());
        assertEquals(LocalDate.of(2018, 11, 16), s.released());
        assertEquals(false, s.playPass());
        assertEquals(true, s.offersIap());
        assertEquals("₱3.00 - ₱9,999.00 per item", s.iapRange());
        assertEquals(new BigDecimal("3.00"), s.iapMin());
        assertEquals(new BigDecimal("9999.00"), s.iapMax());
        assertEquals("PHP", s.currency());
        assertEquals(true, s.adSupported());
        assertEquals(new PlayParsers.Installs(10_000_000L, 44_982_183L, "10,000,000+"), d.installs());
    }

    @Test
    void missingFieldsBecomeNullNeverAnError() throws IOException {
        PlayParsers.Details d = PlayParsers.details("{\"appId\":\"com.x.y\",\"released\":\"\",\"preregister\":true}");
        assertEquals(true, d.status().preregister());
        assertNull(d.status().released());
        assertNull(d.status().iapMin());
        assertNull(d.installs());
        assertThrows(IOException.class, () -> PlayParsers.details("[]"));
        assertThrows(IOException.class, () -> PlayParsers.details("{\"title\":\"no id\"}"));
    }

    @Test
    void inAppPurchaseRanges() {
        assertArrayEquals(new BigDecimal[]{new BigDecimal("16.99"), new BigDecimal("23450.00")},
                PlayParsers.iapRange("₱16.99 - ₱23,450.00 per item"));
        assertArrayEquals(new BigDecimal[]{new BigDecimal("49"), new BigDecimal("49")}, PlayParsers.iapRange("₱49 per item"));
        assertArrayEquals(new BigDecimal[]{null, null}, PlayParsers.iapRange(null));
        assertArrayEquals(new BigDecimal[]{null, null}, PlayParsers.iapRange("per item"));
    }

    @Test
    void appCardsKeepTheirPositionAndSkipItemsWithoutAnId() throws IOException {
        List<PlayParsers.Card> cards = PlayParsers.cards("""
                [{"appId":"com.a.b","title":"A","developer":"Dev","icon":"https://i/a"},
                 {"title":"no id"},
                 {"appId":"com.c.d","title":"C"}]""");
        assertEquals(List.of(new PlayParsers.Card("com.a.b", "A", "Dev", "https://i/a", 1),
                new PlayParsers.Card("com.c.d", "C", null, null, 3)), cards);
    }

    @Test
    void reviewsAndTheirDailyCounts() throws IOException {
        List<PlayParsers.Review> reviews = PlayParsers.reviews("""
                {"reviews":[
                  {"id":"r1","date":"2026-11-30T09:30:48.424Z","score":5,"text":"Great","version":"9.11.01","thumbsUp":2,"replied":true},
                  {"id":"r2","date":"2026-11-30T01:00:00Z","score":1,"text":"Bad","version":null,"thumbsUp":0,"replied":false},
                  {"id":"r3","date":"2026-11-29T23:59:59Z","score":4,"text":"Ok","thumbsUp":0,"replied":false},
                  {"id":"r4","date":"not a date","score":3},
                  {"id":"r5","date":"2026-11-29T10:00:00Z","score":9}
                ],"pages":1}""");
        assertEquals(4, reviews.size());
        assertEquals(new PlayParsers.Review("r1", Instant.parse("2026-11-30T09:30:48.424Z"), 5, "Great", "9.11.01", 2, true),
                reviews.get(0));
        assertNull(reviews.get(3).score());

        List<PlayParsers.ReviewDay> days = PlayParsers.reviewDays(reviews);
        assertEquals(2, days.size());
        PlayParsers.ReviewDay d29 = days.get(0);
        assertEquals(LocalDate.of(2026, 11, 29), d29.day());
        assertEquals(2, d29.newReviews());
        assertEquals(new BigDecimal("4.00"), d29.avgScore());           // the unscored review is counted, not averaged
        PlayParsers.ReviewDay d30 = days.get(1);
        assertEquals(2, d30.newReviews());
        assertEquals(new BigDecimal("3.00"), d30.avgScore());
        assertArrayEquals(new int[]{1, 0, 0, 0, 1}, d30.scores());
        assertEquals(1, d30.devReplies());
        assertThrows(IOException.class, () -> PlayParsers.reviews("{\"data\":[]}"));
    }

    @Test
    void suggestions() throws IOException {
        assertEquals(List.of("tongits", "tongits zingplay"), PlayParsers.suggestions("[\"tongits\",\" \",\"tongits zingplay\",3]"));
        assertThrows(IOException.class, () -> PlayParsers.suggestions("{}"));
    }

    @Test
    void noUserFieldIsEverRead() throws IOException {
        // Even if a body slipped through with user fields, the parser keeps none of them.
        List<PlayParsers.Review> r = PlayParsers.reviews(
                "{\"reviews\":[{\"id\":\"x\",\"date\":\"2026-11-30T00:00:00Z\",\"userName\":\"Someone\",\"userImage\":\"u\",\"url\":\"l\"}]}");
        assertFalse(r.get(0).toString().contains("Someone"));
        assertTrue(r.get(0).toString().contains("x"));
    }
}
