package com.apptracker.play;

import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

class PlayExtrasTest {

    @Test
    @SuppressWarnings("unchecked")
    void everyExtraIsOffByDefault() {
        Map<String, Object> d = PlayExtras.defaults();
        assertEquals(200, d.get("budgetPerHour"));
        assertEquals(List.of(), PlayExtras.enabled(d));
        Map<String, Object> reviews = (Map<String, Object>) ((Map<String, Object>) d.get("extras")).get("reviews");
        assertEquals(Map.of("enabled", false, "periodHours", 24, "scopes", List.of("top25"), "maxPages", 2), reviews);
        assertEquals(List.of(1, 2, 3, 4, 5, 6, 7), PlayExtras.DEFINITIONS.stream().map(PlayExtras.Definition::number).sorted().toList());
    }

    @Test
    void validationNamesEachBadField() {
        Map<String, String> errors = PlayExtras.validate(Map.of(
                "budgetPerHour", 5000,
                "extras", Map.of(
                        "reviews", Map.of("enabled", "yes", "maxPages", 11, "scopes", List.of("top25", "everyone")),
                        "suggest", Map.of("terms", List.of("ok", "x")),
                        "installs", Map.of("periodHours", 1.5),
                        "nope", Map.of())));
        assertEquals(Map.of(
                "budgetPerHour", "Must be a whole number between 0 and 2000",
                "extras.reviews.enabled", "Must be true or false",
                "extras.reviews.maxPages", "Must be a whole number between 1 and 10",
                "extras.reviews.scopes", "Pick at least one of [top25, top100, followed, newcomers]",
                "extras.suggest.terms", "Each term needs 2 to 40 characters",
                "extras.installs.periodHours", "Must be a whole number between 6 and 720",
                "extras.nope", "Unknown extra"), errors);
        assertTrue(PlayExtras.validate(Map.of("extras", Map.of("similar", Map.of("enabled", true)))).isEmpty());
    }

    @Test
    @SuppressWarnings("unchecked")
    void normalizeKeepsValidValuesOnly() {
        Map<String, Object> n = PlayExtras.normalize(Map.of(
                "budgetPerHour", 50,
                "extras", Map.of(
                        "similar", Map.of("enabled", true, "periodHours", 48, "scopes", List.of("top100", "top100")),
                        "suggest", Map.of("terms", List.of(" Tongits ", "tongits", "Color Game")),
                        "reviews", Map.of("maxPages", 99))));
        Map<String, Object> extras = (Map<String, Object>) n.get("extras");
        assertEquals(50, n.get("budgetPerHour"));
        assertEquals(Map.of("enabled", true, "periodHours", 48, "scopes", List.of("top100")), extras.get("similar"));
        assertEquals(List.of("tongits", "color game"), ((Map<String, Object>) extras.get("suggest")).get("terms"));
        assertEquals(2, ((Map<String, Object>) extras.get("reviews")).get("maxPages"));   // invalid: default kept
        assertEquals(List.of("similar"), PlayExtras.enabled(n));
    }

    @Test
    void pauseAfterThreeFailuresInARow() {
        Instant now = Instant.parse("2026-12-01T12:00:00Z");
        PlayRepository.Attempt fail1 = new PlayRepository.Attempt(now.minusSeconds(3600), false);
        PlayRepository.Attempt fail2 = new PlayRepository.Attempt(now.minusSeconds(7200), false);
        PlayRepository.Attempt fail3 = new PlayRepository.Attempt(now.minusSeconds(9000), false);
        assertEquals(now.plusSeconds(5 * 3600), PlayService.pausedUntil(List.of(fail1, fail2, fail3), now));
        assertNull(PlayService.pausedUntil(List.of(fail1, new PlayRepository.Attempt(now.minusSeconds(7200), true), fail3), now));
        assertNull(PlayService.pausedUntil(List.of(fail1, fail2), now));
    }

    @Test
    @SuppressWarnings("unchecked")
    void aPartialSaveChangesOnlyWhatItNames() {
        Map<String, Object> merged = PlayService.deepMerge(PlayExtras.defaults(),
                Map.of("extras", Map.of("reviews", Map.of("enabled", true))));
        Map<String, Object> reviews = (Map<String, Object>) ((Map<String, Object>) merged.get("extras")).get("reviews");
        assertEquals(true, reviews.get("enabled"));
        assertEquals(2, reviews.get("maxPages"));
        assertEquals(200, merged.get("budgetPerHour"));
    }

    @Test
    void textArraysAreEscaped() {
        assertEquals("{\"a\",\"b \\\"c\\\"\",\"d\\\\e\"}", PlayRepository.pgArray(List.of("a", "b \"c\"", "d\\e")));
    }
}
