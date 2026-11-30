package com.apptracker.metadata;

import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.HexFormat;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class PlayDetailsParserTest {

    private static String fixture(String name) throws IOException {
        try (var in = PlayDetailsParserTest.class.getResourceAsStream("/fixtures/" + name)) {
            if (in == null) throw new IOException("missing fixture " + name);
            return new String(in.readAllBytes(), StandardCharsets.UTF_8);
        }
    }

    @Test
    void parsesARealPlayAppPage() throws IOException {
        AppDetails d = PlayDetailsParser.parse(fixture("play-details-ph-sample.json"));
        assertEquals("com.tongitsgo.play", d.appleAppId());
        assertEquals("com.tongitsgo.play", d.bundleId());
        assertEquals("Tongits Go - Pusoy, Super Ace", d.name());
        assertEquals("Playjoy", d.developerName());
        assertNull(d.appleDeveloperId());
        assertEquals("9.11.01", d.version());
        assertEquals(Instant.ofEpochMilli(1794558277000L), d.versionReleasedAt());
        assertEquals(Instant.parse("2018-11-16T00:00:00Z"), d.releasedAt());
        assertEquals("Rated for 18+", d.ageRating());
        assertEquals("6.0", d.minimumOsVersion());
        assertEquals("Casino", d.primaryGenreName());
        assertEquals(List.of("GAME_CASINO"), d.genreIds());
        assertEquals("PHP", d.currency());
        assertEquals(0, d.price().compareTo(BigDecimal.ZERO));
        assertEquals(595157, d.ratingCount());
        assertEquals(0, d.rating().compareTo(new BigDecimal("4.578316")));
        assertEquals(10_000_000L, d.installsMin());
        assertEquals(3, d.screenshotUrls().size());
        assertTrue(d.storeUrl().contains("gl=ph"));
        // HTML release notes become plain text.
        assertTrue(d.releaseNotes().startsWith("New VIP card-game tournament"));
        assertTrue(d.releaseNotes().contains("\nNew TigerRun"));
        assertTrue(!d.releaseNotes().contains("<br>"));
    }

    @Test
    void missingFieldsBecomeNull() throws IOException {
        AppDetails d = PlayDetailsParser.parse("{\"appId\":\"com.example.game\",\"androidVersionText\":\"Varies with device\"}");
        assertEquals("", d.name());
        assertNull(d.version());
        assertNull(d.releasedAt());
        assertNull(d.installsMin());
        assertNull(d.minimumOsVersion());
        assertEquals(List.of(), d.screenshotUrls());
    }

    @Test
    void refusesBodiesWithoutAnApp() {
        assertThrows(IOException.class, () -> PlayDetailsParser.parse("[]"));
        assertThrows(IOException.class, () -> PlayDetailsParser.parse("{\"title\":\"x\"}"));
    }

    @Test
    void readsDatesAndHtml() {
        assertEquals(Instant.parse("2024-03-05T00:00:00Z"), PlayDetailsParser.releaseDate("Mar 5, 2024"));
        assertEquals(Instant.parse("2024-03-05T00:00:00Z"), PlayDetailsParser.releaseDate("March 5, 2024"));
        assertNull(PlayDetailsParser.releaseDate("5 mars 2024 (fr)"));
        assertEquals("Tom & Jerry's\n<b> 🎲", PlayDetailsParser.plainText("<p>Tom &amp; Jerry&#39;s</p>&lt;b&gt; &#x1F3B2;"));
        assertNull(PlayDetailsParser.plainText("<br>"));
    }

    /** The installs field must not change the hash of Apple's details, or every Apple app would get a new version row. */
    @Test
    void appleHashIsUnchanged() throws Exception {
        AppDetails apple = new AppDetails("123", "Game", "com.x", "Dev", "Seller", "9", "Desc", BigDecimal.ZERO, "PHP",
                "Free", "17+", "1.0", Instant.parse("2026-01-01T00:00:00Z"), "Notes", Instant.parse("2025-01-01T00:00:00Z"),
                1000L, "15.0", List.of("EN"), 6014, "Games", List.of("6014", "7006"), "icon", List.of("s1"), List.of(),
                "web", "store", new BigDecimal("4.5"), 10, null, null);
        // The hash exactly as computed before Milestone 11.
        String joined = String.join("\u0001", "Game", "com.x", "Dev", "Seller", "9", "Desc", "0", "PHP", "Free", "17+",
                "1.0", "2026-01-01T00:00:00Z", "Notes", "2025-01-01T00:00:00Z", "1000", "15.0", "EN", "6014", "Games",
                "6014,7006", "icon", "s1", "", "web", "store");
        String before = HexFormat.of().formatHex(
                MessageDigest.getInstance("SHA-256").digest(joined.getBytes(StandardCharsets.UTF_8)));
        assertEquals(before, apple.contentHash());

        AppDetails play = PlayDetailsParser.parse("{\"appId\":\"com.example.game\",\"minInstalls\":1000}");
        AppDetails morePlays = PlayDetailsParser.parse("{\"appId\":\"com.example.game\",\"minInstalls\":5000}");
        assertNotEquals(play.contentHash(), morePlays.contentHash());
    }
}
