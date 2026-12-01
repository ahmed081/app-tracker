package com.apptracker.metadata;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * The only place that knows the shape of a Google Play app page, as returned by
 * the collector's google-play-scraper {@code app()} call and stored in
 * {@code raw_play_details.body}. Unofficial: missing or odd fields become null,
 * never an error. Dates are English text ("Nov 16, 2018") because the
 * collector asks for {@code lang: 'en'}.
 */
public final class PlayDetailsParser {

    private static final ObjectMapper MAPPER = new ObjectMapper();
    private static final List<DateTimeFormatter> DATE_FORMATS = List.of(
            DateTimeFormatter.ofPattern("MMM d, yyyy", Locale.ENGLISH),
            DateTimeFormatter.ofPattern("MMMM d, yyyy", Locale.ENGLISH),
            DateTimeFormatter.ofPattern("d MMM yyyy", Locale.ENGLISH),
            DateTimeFormatter.ISO_LOCAL_DATE);
    private static final Map<String, String> ENTITIES = Map.of(
            "amp", "&", "lt", "<", "gt", ">", "quot", "\"", "apos", "'", "nbsp", " ");
    private static final Pattern ENTITY = Pattern.compile("&(#x[0-9a-fA-F]+|#\\d+|[a-zA-Z]+);");

    private PlayDetailsParser() {
    }

    /** One app's details. Throws only when the body is not a JSON object with an appId. */
    public static AppDetails parse(String body) throws IOException {
        JsonNode r = body == null ? null : MAPPER.readTree(body);
        if (r == null || !r.isObject()) throw new IOException("not a JSON object");
        String appId = text(r, "appId");
        if (appId == null) throw new IOException("no appId");

        String description = text(r, "description");
        if (description == null) description = plainText(text(r, "descriptionHTML"));
        String minimumOs = text(r, "androidVersionText");
        if (minimumOs != null && (minimumOs.equalsIgnoreCase("VARY") || minimumOs.startsWith("Varies"))) minimumOs = null;
        String genreId = text(r, "genreId");

        return new AppDetails(
                appId,
                text(r, "title") == null ? "" : text(r, "title"),
                appId,                                   // the package name is the bundle id
                text(r, "developer"),
                null,                                    // no legal name: the collector strips it (M11.1 §6)
                null,                                    // Play's developer id is not an Apple id
                description,
                decimal(r, "price"),
                text(r, "currency"),
                text(r, "priceText"),
                text(r, "contentRating"),
                text(r, "version"),
                epochMillis(r, "updated"),
                plainText(text(r, "recentChanges")),
                releaseDate(text(r, "released")),
                null,                                    // no size on Play pages
                minimumOs,
                List.of(),
                null,
                text(r, "genre"),
                genreId == null ? List.of() : List.of(genreId),
                text(r, "icon"),
                list(r, "screenshots"),
                List.of(),
                text(r, "developerWebsite"),
                text(r, "url"),
                decimal(r, "score"),
                intValue(r, "ratings"),
                null,
                null,
                longValue(r, "minInstalls"),
                longValue(r, "maxInstalls"));
    }

    /** "Nov 16, 2018" → that day at 00:00 UTC; null when missing or unreadable. */
    public static Instant releaseDate(String text) {
        if (text == null || text.isBlank()) return null;
        String s = text.trim();
        for (DateTimeFormatter f : DATE_FORMATS) {
            try {
                return LocalDate.parse(s, f).atStartOfDay(ZoneOffset.UTC).toInstant();
            } catch (DateTimeParseException ignored) {
                // try the next format
            }
        }
        return null;
    }

    /** Play text is HTML ("<br>", "&amp;", "&#39;"): turn it into plain text. */
    static String plainText(String html) {
        if (html == null) return null;
        String s = html.replaceAll("(?i)<br\\s*/?>", "\n").replaceAll("(?i)</p>\\s*", "\n").replaceAll("<[^>]*>", "");
        Matcher m = ENTITY.matcher(s);
        StringBuilder out = new StringBuilder();
        while (m.find()) {
            String e = m.group(1);
            String rep;
            if (e.startsWith("#x") || e.startsWith("#X")) rep = new String(Character.toChars(Integer.parseInt(e.substring(2), 16)));
            else if (e.startsWith("#")) rep = new String(Character.toChars(Integer.parseInt(e.substring(1))));
            else rep = ENTITIES.getOrDefault(e.toLowerCase(Locale.ROOT), m.group());
            m.appendReplacement(out, Matcher.quoteReplacement(rep));
        }
        m.appendTail(out);
        String text = out.toString().replaceAll("[ \\t]+\\n", "\n").trim();
        return text.isEmpty() ? null : text;
    }

    private static String text(JsonNode n, String field) {
        JsonNode v = n.get(field);
        if (v == null || v.isNull() || v.isContainerNode()) return null;
        String s = v.asText();
        return s.isBlank() ? null : s;
    }

    private static BigDecimal decimal(JsonNode n, String field) {
        JsonNode v = n.get(field);
        return v != null && v.isNumber() ? v.decimalValue() : null;
    }

    private static Integer intValue(JsonNode n, String field) {
        JsonNode v = n.get(field);
        return v != null && v.canConvertToInt() && v.isNumber() ? v.intValue() : null;
    }

    private static Long longValue(JsonNode n, String field) {
        JsonNode v = n.get(field);
        return v != null && v.isNumber() && v.canConvertToLong() ? v.longValue() : null;
    }

    private static Instant epochMillis(JsonNode n, String field) {
        Long ms = longValue(n, field);
        return ms == null || ms <= 0 ? null : Instant.ofEpochMilli(ms);
    }

    private static List<String> list(JsonNode n, String field) {
        JsonNode v = n.get(field);
        List<String> out = new ArrayList<>();
        if (v != null && v.isArray()) v.forEach(x -> {
            if (x.isTextual()) out.add(x.asText());
        });
        return out;
    }
}
