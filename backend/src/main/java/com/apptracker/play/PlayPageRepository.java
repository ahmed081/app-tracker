package com.apptracker.play;

import com.apptracker.api.ApiModel.Point;
import com.apptracker.play.PlayModel.ChartRank;
import com.apptracker.play.PlayModel.ListingChangeRow;
import com.apptracker.play.PlayModel.RankNow;
import com.apptracker.play.PlayParsers.Review;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;

import java.math.BigDecimal;
import java.sql.Date;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * Reads and writes of the Google Play app page (Milestone 11.2): listing changes,
 * the facts of many apps at once, ranks per chart, review texts and developer
 * catalogues. Google Play tables only.
 */
@Repository
public class PlayPageRepository {

    private final NamedParameterJdbcTemplate jdbc;

    public PlayPageRepository(NamedParameterJdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    private static OffsetDateTime odt(Instant i) {
        return i == null ? null : i.atOffset(ZoneOffset.UTC);
    }

    private static Instant instant(ResultSet rs, String col) throws SQLException {
        Timestamp t = rs.getTimestamp(col);
        return t == null ? null : t.toInstant();
    }

    private static LocalDate day(ResultSet rs, String col) throws SQLException {
        Date d = rs.getDate(col);
        return d == null ? null : d.toLocalDate();
    }

    private static Boolean bool(ResultSet rs, String col) throws SQLException {
        boolean b = rs.getBoolean(col);
        return rs.wasNull() ? null : b;
    }

    // ------------------------------------------------------- listing changes

    /** The newest readable details body of an app collected before {@code before}. */
    public Optional<String> previousDetails(long appId, String country, Instant before) {
        return jdbc.query("""
                SELECT body FROM raw_play_details
                WHERE app_id = :app AND country_code = :country AND collected_at < :before
                  AND error IS NULL AND body IS NOT NULL
                ORDER BY collected_at DESC LIMIT 1
                """, new MapSqlParameterSource("app", appId).addValue("country", country).addValue("before", odt(before)),
                (rs, i) -> rs.getString(1)).stream().findFirst();
    }

    public void saveListingChange(long appId, String country, Instant at, PlayAppPage.ListingChange c) {
        jdbc.update("""
                INSERT INTO play_listing_change (app_id, country_code, changed_at, field, old_value, new_value)
                VALUES (:app, :country, :at, :field, :old, :new)
                ON CONFLICT (app_id, country_code, changed_at, field) DO NOTHING
                """, new MapSqlParameterSource("app", appId).addValue("country", country).addValue("at", odt(at))
                .addValue("field", c.field()).addValue("old", c.oldValue()).addValue("new", c.newValue()));
    }

    public List<ListingChangeRow> listingChanges(long appId, String country, Instant from) {
        return jdbc.query("""
                SELECT changed_at, field, old_value, new_value FROM play_listing_change
                WHERE app_id = :app AND country_code = :country AND changed_at >= :from
                ORDER BY changed_at DESC, field
                """, new MapSqlParameterSource("app", appId).addValue("country", country).addValue("from", odt(from)),
                (rs, i) -> new ListingChangeRow(instant(rs, "changed_at"), rs.getString("field"),
                        rs.getString("old_value"), rs.getString("new_value")));
    }

    // ------------------------------------------------------- facts

    /** What the app page shows about any Play app, from its newest data in a country. */
    public record Facts(long appId, Long installsMin, Long installsMax, String installsText, Long installsWeekAgo,
                        BigDecimal rating, Integer ratingCount, Integer ratingCountWeekAgo, String version,
                        Instant updatedAt, String contentRating, String category, LocalDate released,
                        Boolean adSupported, Boolean offersIap, String iapRange, Boolean playPass, Boolean earlyAccess,
                        Boolean preregister, String developerId, String developer, String developerWebsite) {
        /** Installs as precisely as known: Google's count, else the range's lower bound. */
        public Long installs() {
            return installsMax != null ? installsMax : installsMin;
        }
    }

    public Map<Long, Facts> facts(String country, Collection<Long> appIds, LocalDate today) {
        Map<Long, Facts> out = new HashMap<>();
        if (appIds.isEmpty()) return out;
        jdbc.query("""
                SELECT a.id,
                       i.min_installs, i.max_installs, i.installs_text,
                       COALESCE(iw.max_installs, iw.min_installs) AS installs_week_ago,
                       rt.rating, rt.rating_count, rw.rating_count AS rating_count_week_ago,
                       m.version, COALESCE(m.version_released_at, m.first_seen_at) AS updated_at, m.age_rating,
                       m.primary_genre_name,
                       COALESCE(s.released, (m.released_at AT TIME ZONE 'UTC')::date, a.release_date) AS released,
                       s.ad_supported, s.offers_iap, s.iap_range, s.play_pass, s.early_access, s.preregister,
                       d.developer_id, d.developer, d.website
                FROM app a
                LEFT JOIN LATERAL (SELECT min_installs, max_installs, installs_text FROM play_installs_day
                                   WHERE app_id = a.id AND country_code = :country ORDER BY day DESC LIMIT 1) i ON true
                LEFT JOIN LATERAL (SELECT min_installs, max_installs FROM play_installs_day
                                   WHERE app_id = a.id AND country_code = :country AND day <= :weekAgo
                                   ORDER BY day DESC LIMIT 1) iw ON true
                LEFT JOIN LATERAL (SELECT rating, rating_count FROM app_rating_daily
                                   WHERE app_id = a.id AND country_code = :country ORDER BY day DESC LIMIT 1) rt ON true
                LEFT JOIN LATERAL (SELECT rating_count FROM app_rating_daily
                                   WHERE app_id = a.id AND country_code = :country AND day <= :weekAgo
                                   ORDER BY day DESC LIMIT 1) rw ON true
                LEFT JOIN v_app_metadata_latest m ON m.app_id = a.id AND m.country_code = :country
                LEFT JOIN LATERAL (SELECT * FROM play_app_status_day
                                   WHERE app_id = a.id AND country_code = :country ORDER BY day DESC LIMIT 1) s ON true
                LEFT JOIN LATERAL (SELECT body::jsonb ->> 'developerId' AS developer_id,
                                          body::jsonb ->> 'developer' AS developer,
                                          body::jsonb ->> 'developerWebsite' AS website
                                   FROM raw_play_details
                                   WHERE app_id = a.id AND country_code = :country AND error IS NULL AND body IS NOT NULL
                                   ORDER BY collected_at DESC LIMIT 1) d ON true
                WHERE a.id IN (:apps) AND a.store = 'play'
                """, new MapSqlParameterSource("country", country).addValue("apps", appIds)
                .addValue("weekAgo", today.minusDays(7)), rs -> {
            long id = rs.getLong("id");
            out.put(id, new Facts(id, (Long) rs.getObject("min_installs"), (Long) rs.getObject("max_installs"),
                    rs.getString("installs_text"), (Long) rs.getObject("installs_week_ago"), rs.getBigDecimal("rating"),
                    (Integer) rs.getObject("rating_count"), (Integer) rs.getObject("rating_count_week_ago"),
                    rs.getString("version"), instant(rs, "updated_at"), rs.getString("age_rating"),
                    rs.getString("primary_genre_name"), day(rs, "released"), bool(rs, "ad_supported"),
                    bool(rs, "offers_iap"), rs.getString("iap_range"), bool(rs, "play_pass"), bool(rs, "early_access"),
                    bool(rs, "preregister"), blank(rs.getString("developer_id")), blank(rs.getString("developer")),
                    blank(rs.getString("website"))));
        });
        return out;
    }

    private static String blank(String s) {
        return s == null || s.isBlank() ? null : s;
    }

    // ------------------------------------------------------- ranks

    /** The app's rank in every active Play chart (all countries): now, 7 days earlier, best in 30 days. */
    public List<ChartRank> ranks(long appId, Instant since30d) {
        return jdbc.query("""
                WITH charts AS (
                    SELECT id, chart_key, country_code, genre_id, chart_type FROM v_chart WHERE store = 'play' AND active
                ),
                latest AS (
                    SELECT DISTINCT ON (s.chart_id) s.chart_id, s.id, s.slot_start
                    FROM snapshot s JOIN charts c ON c.id = s.chart_id
                    WHERE s.status = 'VALID'
                    ORDER BY s.chart_id, s.slot_start DESC
                ),
                week AS (
                    SELECT DISTINCT ON (l.chart_id) l.chart_id, s.id
                    FROM latest l JOIN snapshot s ON s.chart_id = l.chart_id AND s.status = 'VALID'
                                               AND s.slot_start <= l.slot_start - interval '7 days'
                    ORDER BY l.chart_id, s.slot_start DESC
                ),
                best AS (
                    SELECT s.chart_id, min(r.rank) AS best
                    FROM snapshot s JOIN charts c ON c.id = s.chart_id
                    JOIN ranking r ON r.snapshot_id = s.id AND r.app_id = :app
                    WHERE s.status = 'VALID' AND s.slot_start >= :since
                    GROUP BY s.chart_id
                )
                SELECT c.chart_key, c.country_code, c.genre_id, c.chart_type, r.rank, old.rank AS old_rank, b.best
                FROM charts c
                LEFT JOIN latest l ON l.chart_id = c.id
                LEFT JOIN ranking r ON r.snapshot_id = l.id AND r.app_id = :app
                LEFT JOIN week w ON w.chart_id = c.id
                LEFT JOIN ranking old ON old.snapshot_id = w.id AND old.app_id = :app
                LEFT JOIN best b ON b.chart_id = c.id
                ORDER BY r.rank NULLS LAST, c.chart_key
                """, new MapSqlParameterSource("app", appId).addValue("since", odt(since30d)), (rs, i) -> {
            Integer rank = (Integer) rs.getObject("rank");
            Integer old = (Integer) rs.getObject("old_rank");
            return new ChartRank(rs.getString("chart_key"), rs.getString("country_code"), rs.getInt("genre_id"),
                    rs.getString("chart_type"), rank, rank != null && old != null ? old - rank : null,
                    (Integer) rs.getObject("best"));
        });
    }

    /** Current rank and 7-day change of apps in one chart. */
    public Map<Long, RankNow> ranksIn(String chartKey, Collection<Long> appIds) {
        Map<Long, RankNow> out = new HashMap<>();
        if (appIds.isEmpty() || chartKey == null) return out;
        jdbc.query("""
                WITH c AS (SELECT id FROM v_chart WHERE chart_key = :chart AND store = 'play'),
                latest AS (
                    SELECT s.id, s.chart_id, s.slot_start FROM snapshot s JOIN c ON c.id = s.chart_id
                    WHERE s.status = 'VALID' ORDER BY s.slot_start DESC LIMIT 1
                ),
                week AS (
                    SELECT s.id FROM latest l JOIN snapshot s ON s.chart_id = l.chart_id AND s.status = 'VALID'
                                                           AND s.slot_start <= l.slot_start - interval '7 days'
                    ORDER BY s.slot_start DESC LIMIT 1
                )
                SELECT r.app_id, r.rank, old.rank AS old_rank
                FROM latest l JOIN ranking r ON r.snapshot_id = l.id
                LEFT JOIN week w ON true
                LEFT JOIN ranking old ON old.snapshot_id = w.id AND old.app_id = r.app_id
                WHERE r.app_id IN (:apps)
                """, new MapSqlParameterSource("chart", chartKey).addValue("apps", appIds), rs -> {
            Integer old = (Integer) rs.getObject("old_rank");
            int rank = rs.getInt("rank");
            out.put(rs.getLong("app_id"), new RankNow(chartKey, rank, old == null ? null : old - rank));
        });
        return out;
    }

    /** The app's best rank on one UTC day in the country's Play charts, with its chart. */
    public Optional<RankNow> bestRankOn(long appId, String country, LocalDate day) {
        return jdbc.query("""
                SELECT c.chart_key, min(r.rank) AS rank
                FROM snapshot s
                JOIN v_chart c ON c.id = s.chart_id
                JOIN ranking r ON r.snapshot_id = s.id AND r.app_id = :app
                WHERE c.store = 'play' AND c.country_code = :country AND s.status = 'VALID'
                  AND s.slot_start >= :from AND s.slot_start < :to
                GROUP BY c.chart_key ORDER BY rank, c.chart_key LIMIT 1
                """, new MapSqlParameterSource("app", appId).addValue("country", country)
                .addValue("from", odt(day.atStartOfDay(ZoneOffset.UTC).toInstant()))
                .addValue("to", odt(day.plusDays(1).atStartOfDay(ZoneOffset.UTC).toInstant())),
                (rs, i) -> new RankNow(rs.getString("chart_key"), rs.getInt("rank"), null)).stream().findFirst();
    }

    // ------------------------------------------------------- reviews

    public List<Review> reviewsSince(long appId, String country, Instant from) {
        return jdbc.query("""
                SELECT review_id, date, score, text, version, thumbs_up, replied, reply_at FROM play_review_text
                WHERE app_id = :app AND country_code = :country AND date >= :from ORDER BY date DESC, review_id
                """, new MapSqlParameterSource("app", appId).addValue("country", country).addValue("from", odt(from)),
                (rs, i) -> new Review(rs.getString("review_id"), instant(rs, "date"), (Integer) rs.getObject("score"),
                        rs.getString("text"), rs.getString("version"), rs.getInt("thumbs_up"), rs.getBoolean("replied"),
                        instant(rs, "reply_at")));
    }

    /** The app's newest version in a country and when it came out (or was first seen). */
    public record LatestVersion(String version, Instant since) {
    }

    public Optional<LatestVersion> latestVersion(long appId, String country) {
        return jdbc.query("""
                SELECT version, COALESCE(version_released_at, first_seen_at) AS since FROM v_app_metadata_latest
                WHERE app_id = :app AND country_code = :country
                """, new MapSqlParameterSource("app", appId).addValue("country", country),
                (rs, i) -> new LatestVersion(rs.getString("version"), instant(rs, "since"))).stream().findFirst();
    }

    // ------------------------------------------------------- developers

    /** A game of a developer: from its catalogue page, or from the game's own details. */
    public record DevGame(long appId, String title, String icon, Instant firstSeenAt) {
    }

    /**
     * Every game of a developer in a country. The id is Google's developer id;
     * a name works too (chart lists carry only the name).
     */
    public List<DevGame> developerGames(String developer, String country) {
        Map<Long, DevGame> out = new LinkedHashMap<>();
        jdbc.query("""
                WITH details AS (
                    SELECT DISTINCT ON (d.app_id) d.app_id, d.body::jsonb ->> 'developerId' AS dev_id,
                           d.body::jsonb ->> 'developer' AS dev_name
                    FROM raw_play_details d
                    WHERE d.country_code = :country AND d.error IS NULL AND d.body IS NOT NULL
                    ORDER BY d.app_id, d.collected_at DESC
                ),
                ids AS (
                    SELECT DISTINCT dev_id FROM details WHERE dev_id = :dev OR dev_name = :dev
                    UNION SELECT :dev
                )
                SELECT p.app_id, p.title, p.icon, p.first_seen_at
                FROM play_developer_app p WHERE p.country_code = :country AND p.developer_id IN (SELECT dev_id FROM ids)
                UNION ALL
                SELECT x.app_id, NULL, NULL, a.first_seen_at
                FROM details x JOIN app a ON a.id = x.app_id
                WHERE x.dev_id IN (SELECT dev_id FROM ids) OR x.dev_name = :dev
                ORDER BY 1, 4
                """, new MapSqlParameterSource("dev", developer).addValue("country", country), rs -> {
            long id = rs.getLong("app_id");
            DevGame prev = out.get(id);
            Instant first = instant(rs, "first_seen_at");
            if (prev == null) {
                out.put(id, new DevGame(id, rs.getString("title"), rs.getString("icon"), first));
            } else if (prev.title() == null && rs.getString("title") != null) {
                out.put(id, new DevGame(id, rs.getString("title"), rs.getString("icon"),
                        min(prev.firstSeenAt(), first)));
            }
        });
        return new ArrayList<>(out.values());
    }

    private static Instant min(Instant a, Instant b) {
        if (a == null) return b;
        if (b == null) return a;
        return a.isBefore(b) ? a : b;
    }

    /** The developer's id, name and website, from the newest details of any of its games. */
    public record DeveloperInfo(String id, String name, String website) {
    }

    public Optional<DeveloperInfo> developerInfo(String developer, String country) {
        return jdbc.query("""
                SELECT body::jsonb ->> 'developerId' AS id, body::jsonb ->> 'developer' AS name,
                       body::jsonb ->> 'developerWebsite' AS website
                FROM raw_play_details
                WHERE country_code = :country AND error IS NULL AND body IS NOT NULL
                  AND (body::jsonb ->> 'developerId' = :dev OR body::jsonb ->> 'developer' = :dev)
                ORDER BY collected_at DESC LIMIT 1
                """, new MapSqlParameterSource("dev", developer).addValue("country", country),
                (rs, i) -> new DeveloperInfo(blank(rs.getString("id")), blank(rs.getString("name")),
                        blank(rs.getString("website")))).stream().findFirst();
    }

    /** Best rank per UTC day of each app, in the active Play charts of a country, since a day. */
    public Map<Long, List<Point>> bestRankPerDay(String country, Collection<Long> appIds, LocalDate from) {
        Map<Long, List<Point>> out = new LinkedHashMap<>();
        if (appIds.isEmpty()) return out;
        jdbc.query("""
                SELECT r.app_id, (s.slot_start AT TIME ZONE 'UTC')::date AS day, min(r.rank) AS rank
                FROM snapshot s
                JOIN v_chart c ON c.id = s.chart_id
                JOIN ranking r ON r.snapshot_id = s.id
                WHERE c.store = 'play' AND c.active AND c.country_code = :country AND s.status = 'VALID'
                  AND s.slot_start >= :from AND r.app_id IN (:apps)
                GROUP BY r.app_id, day
                ORDER BY r.app_id, day
                """, new MapSqlParameterSource("country", country).addValue("apps", appIds)
                .addValue("from", odt(from.atStartOfDay(ZoneOffset.UTC).toInstant())), rs -> {
            out.computeIfAbsent(rs.getLong("app_id"), k -> new ArrayList<>()).add(
                    new Point(rs.getDate("day").toLocalDate().atStartOfDay(ZoneOffset.UTC).toInstant(), rs.getInt("rank")));
        });
        return out;
    }
}
