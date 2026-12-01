package com.apptracker.play;

import com.apptracker.play.PlayParsers.Review;
import com.apptracker.radar.Words;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;

/**
 * Pure rules of the Google Play app page (Milestone 11.2): listing-change
 * detection, the rating mix before and after an update, developer reply
 * statistics, complaint and praise terms, and the developer portfolio's status
 * and sorting. Unit tested; no database, no clock.
 */
public final class PlayAppPage {

    private static final ObjectMapper MAPPER = new ObjectMapper();
    /** The description is compared on a hash of the whole text, and kept as its first 300 characters. */
    public static final int DESCRIPTION_KEPT = 300;
    public static final List<String> LISTING_FIELDS =
            List.of("title", "summary", "icon", "headerImage", "screenshots", "video", "description");

    private PlayAppPage() {
    }

    // ------------------------------------------------------- listing changes

    public record ListingChange(String field, String oldValue, String newValue) {
    }

    /**
     * Changes between two consecutive app() results of one app (bodies as stored).
     * A field missing on either side is not a change: the library sometimes leaves
     * one out. Images are compared by address; screenshots as their list of addresses.
     */
    public static List<ListingChange> listingChanges(String previousBody, String nextBody) throws IOException {
        JsonNode a = MAPPER.readTree(previousBody);
        JsonNode b = MAPPER.readTree(nextBody);
        List<ListingChange> out = new ArrayList<>();
        for (String field : LISTING_FIELDS) {
            String before = value(a, field);
            String after = value(b, field);
            if (before == null || after == null) continue;
            if (field.equals("description")) {
                if (!sha256(before).equals(sha256(after))) out.add(new ListingChange(field, head(before), head(after)));
            } else if (!before.equals(after)) {
                out.add(new ListingChange(field, before, after));
            }
        }
        return out;
    }

    private static String value(JsonNode n, String field) {
        JsonNode v = n == null ? null : n.get(field);
        if (v == null || v.isNull()) return null;
        if (v.isArray()) {
            List<String> items = new ArrayList<>();
            v.forEach(x -> {
                if (x.isTextual()) items.add(x.asText());
            });
            try {
                return MAPPER.writeValueAsString(items);
            } catch (IOException e) {
                return null;
            }
        }
        if (!v.isValueNode()) return null;
        String s = v.asText().strip();
        return s.isEmpty() ? null : s;
    }

    private static String head(String s) {
        return s.length() <= DESCRIPTION_KEPT ? s : s.substring(0, DESCRIPTION_KEPT);
    }

    static String sha256(String s) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(s.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    // ------------------------------------------------------- rating mix

    /** Counts of 1★…5★ before and after an update (reviews in the period only). */
    public record RatingMix(String version, Instant since, List<Integer> before, List<Integer> after) {
    }

    /** Splits the scored reviews at {@code since} (the last update); null when there is no update. */
    public static RatingMix mix(List<Review> reviews, String version, Instant since) {
        if (since == null) return null;
        int[] before = new int[5];
        int[] after = new int[5];
        for (Review r : reviews) {
            if (r.score() == null) continue;
            (r.date().isBefore(since) ? before : after)[r.score() - 1]++;
        }
        return new RatingMix(version, since, toList(before), toList(after));
    }

    private static List<Integer> toList(int[] a) {
        List<Integer> out = new ArrayList<>();
        for (int x : a) out.add(x);
        return out;
    }

    // ------------------------------------------------------- replies

    /** replyPercent: share of reviews answered; medianHours: median time to answer, null when no reply time is known. */
    public record ReplyStats(int reviews, int replied, int replyPercent, Double medianHours) {
    }

    public static ReplyStats replies(List<Review> reviews) {
        int replied = (int) reviews.stream().filter(Review::replied).count();
        List<Long> minutes = reviews.stream()
                .filter(r -> r.replied() && r.replyAt() != null && !r.replyAt().isBefore(r.date()))
                .map(r -> Duration.between(r.date(), r.replyAt()).toMinutes()).sorted().toList();
        Double median = null;
        if (!minutes.isEmpty()) {
            int n = minutes.size();
            double m = n % 2 == 1 ? minutes.get(n / 2) : (minutes.get(n / 2 - 1) + minutes.get(n / 2)) / 2.0;
            median = Math.round(m / 6.0) / 10.0;   // hours, one decimal
        }
        return new ReplyStats(reviews.size(), replied, reviews.isEmpty() ? 0 : Math.round(replied * 100f / reviews.size()), median);
    }

    // ------------------------------------------------------- terms

    /** A word or two-word phrase, how many reviews use it, and up to 3 of them (newest first). */
    public record Term(String term, int count, List<Review> examples) {
    }

    /** Words that say nothing about the game in a review, on top of the Radar's stop words. */
    static final List<String> REVIEW_STOP_WORDS = List.of(
            "game", "games", "app", "play", "playing", "played", "please", "very", "really", "just", "much", "lot",
            "can", "cant", "can't", "dont", "don't", "it's", "its", "im", "i'm", "get", "got", "even", "also", "still",
            "one", "time", "now", "like", "good", "nice", "will", "would", "could", "this", "that", "they", "them", "too",
            "laro", "naman", "lang", "talaga", "yung", "ang", "mga", "pero", "kasi", "sana", "nga", "din", "rin");

    private static final Words WORDS = new Words(REVIEW_STOP_WORDS);

    /**
     * The most frequent words and two-word phrases in the given reviews (each review
     * counts once per term), most used first, then alphabetical. A phrase is kept
     * only when it is used by at least 2 reviews.
     */
    public static List<Term> terms(List<Review> reviews, int limit) {
        Map<String, List<Review>> uses = new LinkedHashMap<>();
        List<Review> newestFirst = reviews.stream().sorted(Comparator.comparing(Review::date).reversed()).toList();
        for (Review r : newestFirst) {
            List<String> kept = Words.tokens(r.text()).stream().filter(t -> !WORDS.words(t).isEmpty()).toList();
            java.util.Set<String> seen = new java.util.LinkedHashSet<>(kept);
            for (int i = 0; i + 1 < kept.size(); i++) {
                if (!kept.get(i).equals(kept.get(i + 1))) seen.add(kept.get(i) + " " + kept.get(i + 1));
            }
            for (String t : seen) uses.computeIfAbsent(t, k -> new ArrayList<>()).add(r);
        }
        return uses.entrySet().stream()
                .filter(e -> !e.getKey().contains(" ") || e.getValue().size() >= 2)
                .sorted(Comparator.comparing((Map.Entry<String, List<Review>> e) -> -e.getValue().size())
                        .thenComparing(Map.Entry::getKey))
                .limit(limit)
                .map(e -> new Term(e.getKey(), e.getValue().size(), e.getValue().stream().limit(3).toList()))
                .toList();
    }

    /** 1–2★ reviews (complaints) or 4–5★ reviews (praise). */
    public static List<Review> byStars(List<Review> reviews, boolean low) {
        return reviews.stream().filter(r -> r.score() != null && (low ? r.score() <= 2 : r.score() >= 4)).toList();
    }

    // ------------------------------------------------------- portfolio

    public static final int NEW_DAYS = 30;

    /** NEW (released ≤ 30 days ago), PREREGISTRATION, NOT_IN_CHARTS, or null (charted, not new). */
    public static String gameStatus(LocalDate released, boolean upcoming, boolean ranked, LocalDate today) {
        if (upcoming) return "PREREGISTRATION";
        if (released != null && !released.isAfter(today) && !released.isBefore(today.minusDays(NEW_DAYS))) return "NEW";
        if (!ranked) return "NOT_IN_CHARTS";
        return null;
    }

    public enum Sort { NEWEST, BEST_RANK, MOST_INSTALLS }

    /** A game as the portfolio sorts it. */
    public record Game(String storeAppId, LocalDate released, Instant firstSeenAt, Integer rank, Long installs) {
        LocalDate newestDay() {
            return released != null ? released : firstSeenAt == null ? LocalDate.MIN : LocalDate.ofInstant(firstSeenAt, java.time.ZoneOffset.UTC);
        }
    }

    /** The current app first, then by the chosen order; ties by package name. */
    public static Comparator<Game> order(Sort sort, String currentApp) {
        Comparator<Game> current = Comparator.comparing(g -> !Objects.equals(g.storeAppId(), currentApp));
        Comparator<Game> by = switch (sort) {
            case NEWEST -> Comparator.comparing(Game::newestDay, Comparator.reverseOrder());
            case BEST_RANK -> Comparator.comparing(Game::rank, Comparator.nullsLast(Comparator.naturalOrder()));
            case MOST_INSTALLS -> Comparator.comparing(Game::installs, Comparator.nullsLast(Comparator.reverseOrder()));
        };
        return current.thenComparing(by).thenComparing(Game::storeAppId);
    }

    public static Sort sort(String s) {
        if (s == null) return Sort.NEWEST;
        return switch (s.trim().toLowerCase(java.util.Locale.ROOT)) {
            case "rank", "best_rank", "bestrank" -> Sort.BEST_RANK;
            case "installs", "most_installs", "mostinstalls" -> Sort.MOST_INSTALLS;
            default -> Sort.NEWEST;
        };
    }

    /** Growth in percent from {@code from} to {@code to}, one decimal; null when unknown or from 0. */
    public static Double growth(Number from, Number to) {
        if (from == null || to == null || from.doubleValue() <= 0) return null;
        return Math.round((to.doubleValue() - from.doubleValue()) * 1000.0 / from.doubleValue()) / 10.0;
    }
}
