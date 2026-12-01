package com.apptracker.play;

import com.apptracker.metadata.PlayDetailsParser;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * The only place that knows the shape of the Google Play extras stored by the
 * collector (Milestone 11.1): app() details (status, installs, business model),
 * similar() and developer() app cards, reviews() and suggest(). Pure.
 * Missing or odd fields become null, never an error.
 */
public final class PlayParsers {

    private static final ObjectMapper MAPPER = new ObjectMapper();
    private static final Pattern AMOUNT = Pattern.compile("(\\d[\\d,]*(?:\\.\\d+)?)");

    private PlayParsers() {
    }

    // ------------------------------------------------------------------ details

    /** Status and business model of one app() result (extras 1 and 7). */
    public record Status(Boolean preregister, Boolean earlyAccess, LocalDate released, Boolean playPass,
                         Boolean offersIap, String iapRange, BigDecimal iapMin, BigDecimal iapMax, String currency,
                         Boolean adSupported) {
    }

    /** Installs of one app() result (extra 2). */
    public record Installs(Long min, Long max, String text) {
    }

    public record Details(String appId, Status status, Installs installs) {
    }

    public static Details details(String body) throws IOException {
        JsonNode r = body == null ? null : MAPPER.readTree(body);
        if (r == null || !r.isObject() || text(r, "appId") == null) throw new IOException("not an app() result");
        String iapRange = text(r, "IAPRange");
        BigDecimal[] range = iapRange(iapRange);
        Instant released = PlayDetailsParser.releaseDate(text(r, "released"));
        Status status = new Status(bool(r, "preregister"), bool(r, "earlyAccessEnabled"),
                released == null ? null : LocalDate.ofInstant(released, ZoneOffset.UTC),
                bool(r, "isAvailableInPlayPass"), bool(r, "offersIAP"), iapRange, range[0], range[1],
                text(r, "currency"), bool(r, "adSupported"));
        Long min = longValue(r, "minInstalls");
        Long max = longValue(r, "maxInstalls");
        Installs installs = min == null && max == null && text(r, "installs") == null ? null
                : new Installs(min, max, text(r, "installs"));
        return new Details(text(r, "appId"), status, installs);
    }

    /** "₱3.00 - ₱9,999.00 per item" → [3.00, 9999.00]; one amount → [x, x]; none → [null, null]. */
    public static BigDecimal[] iapRange(String text) {
        BigDecimal[] out = {null, null};
        if (text == null) return out;
        Matcher m = AMOUNT.matcher(text);
        List<BigDecimal> found = new ArrayList<>();
        while (m.find() && found.size() < 2) {
            try {
                found.add(new BigDecimal(m.group(1).replace(",", "")));
            } catch (NumberFormatException ignored) {
                // not an amount
            }
        }
        if (found.isEmpty()) return out;
        out[0] = found.get(0);
        out[1] = found.size() > 1 ? found.get(1) : found.get(0);
        return out;
    }

    // ------------------------------------------------------------- app cards

    /** One app of a similar() or developer() list. */
    public record Card(String appId, String title, String developer, String icon, int position) {
    }

    public static List<Card> cards(String body) throws IOException {
        JsonNode r = body == null ? null : MAPPER.readTree(body);
        if (r == null || !r.isArray()) throw new IOException("not a list");
        List<Card> out = new ArrayList<>();
        int position = 0;
        for (JsonNode n : r) {
            String appId = text(n, "appId");
            position++;
            if (appId == null) continue;
            out.add(new Card(appId, text(n, "title"), text(n, "developer"), text(n, "icon"), position));
        }
        return out;
    }

    // ---------------------------------------------------------------- reviews

    /** One review as stored by the collector: no user data. replyAt: when the developer replied (M11.2), if known. */
    public record Review(String id, Instant date, Integer score, String text, String version, int thumbsUp,
                         boolean replied, Instant replyAt) {
        public Review(String id, Instant date, Integer score, String text, String version, int thumbsUp, boolean replied) {
            this(id, date, score, text, version, thumbsUp, replied, null);
        }
    }

    public static List<Review> reviews(String body) throws IOException {
        JsonNode r = body == null ? null : MAPPER.readTree(body);
        if (r == null || !r.isObject() || !r.path("reviews").isArray()) throw new IOException("not a reviews body");
        List<Review> out = new ArrayList<>();
        for (JsonNode n : r.get("reviews")) {
            String id = text(n, "id");
            Instant date = instant(text(n, "date"));
            if (id == null || date == null) continue;
            Integer score = n.path("score").isInt() ? n.get("score").intValue() : null;
            if (score != null && (score < 1 || score > 5)) score = null;
            out.add(new Review(id, date, score, text(n, "text"), text(n, "version"),
                    n.path("thumbsUp").isNumber() ? n.get("thumbsUp").intValue() : 0,
                    n.path("replied").asBoolean(false), instant(text(n, "replyDate"))));
        }
        return out;
    }

    /** Daily review activity of one app (extra 5): counts only. */
    public record ReviewDay(LocalDate day, int newReviews, BigDecimal avgScore, int[] scores, int devReplies) {
    }

    /** Groups reviews by UTC day: count, average score, score mix (1★…5★) and developer replies. Oldest day first. */
    public static List<ReviewDay> reviewDays(List<Review> reviews) {
        Map<LocalDate, List<Review>> byDay = new TreeMap<>();
        for (Review r : reviews) {
            byDay.computeIfAbsent(LocalDate.ofInstant(r.date(), ZoneOffset.UTC), d -> new ArrayList<>()).add(r);
        }
        List<ReviewDay> out = new ArrayList<>();
        byDay.forEach((day, list) -> {
            int[] scores = new int[5];
            int scored = 0;
            int sum = 0;
            int replies = 0;
            for (Review r : list) {
                if (r.score() != null) {
                    scores[r.score() - 1]++;
                    scored++;
                    sum += r.score();
                }
                if (r.replied()) replies++;
            }
            BigDecimal avg = scored == 0 ? null
                    : BigDecimal.valueOf(sum).divide(BigDecimal.valueOf(scored), 2, java.math.RoundingMode.HALF_UP);
            out.add(new ReviewDay(day, list.size(), avg, scores, replies));
        });
        out.sort(Comparator.comparing(ReviewDay::day));
        return out;
    }

    // ---------------------------------------------------------------- suggest

    public static List<String> suggestions(String body) throws IOException {
        JsonNode r = body == null ? null : MAPPER.readTree(body);
        if (r == null || !r.isArray()) throw new IOException("not a list");
        List<String> out = new ArrayList<>();
        r.forEach(n -> {
            if (n.isTextual() && !n.asText().isBlank()) out.add(n.asText().trim());
        });
        return out;
    }

    // ---------------------------------------------------------------- helpers

    private static String text(JsonNode n, String field) {
        JsonNode v = n.get(field);
        if (v == null || v.isNull() || v.isContainerNode()) return null;
        String s = v.asText();
        return s.isBlank() ? null : s;
    }

    private static Boolean bool(JsonNode n, String field) {
        JsonNode v = n.get(field);
        return v == null || v.isNull() || !v.isBoolean() ? null : v.booleanValue();
    }

    private static Long longValue(JsonNode n, String field) {
        JsonNode v = n.get(field);
        return v != null && v.isNumber() && v.canConvertToLong() ? v.longValue() : null;
    }

    private static Instant instant(String s) {
        if (s == null) return null;
        try {
            return Instant.parse(s);
        } catch (DateTimeParseException e) {
            return null;
        }
    }
}
