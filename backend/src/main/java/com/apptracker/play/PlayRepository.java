package com.apptracker.play;

import com.apptracker.play.PlayModel.InstallsDay;
import com.apptracker.play.PlayModel.RankNow;
import com.apptracker.play.PlayModel.ReviewDay;
import com.apptracker.play.PlayModel.ReviewText;
import com.apptracker.play.PlayModel.Status;
import com.apptracker.play.PlayModel.SuggestDay;
import com.apptracker.play.PlayParsers.Review;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;

import java.sql.Array;
import java.sql.Date;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/** Google Play extras' tables (Milestone 11.1, collector/db/play_extras.sql). */
@Repository
public class PlayRepository {

    private final NamedParameterJdbcTemplate jdbc;

    public PlayRepository(NamedParameterJdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    // =================================================================== writes

    public void saveStatusDay(long appId, String country, LocalDate day, PlayParsers.Status s) {
        jdbc.update("""
                INSERT INTO play_app_status_day (app_id, country_code, day, preregister, early_access, released,
                    play_pass, offers_iap, iap_range, iap_min, iap_max, currency, ad_supported, updated_at)
                VALUES (:app, :country, :day, :preregister, :early, :released, :pass, :iap, :range, :min, :max,
                        :currency, :ads, now())
                ON CONFLICT (app_id, country_code, day) DO UPDATE SET
                    preregister = EXCLUDED.preregister, early_access = EXCLUDED.early_access,
                    released = EXCLUDED.released, play_pass = EXCLUDED.play_pass, offers_iap = EXCLUDED.offers_iap,
                    iap_range = EXCLUDED.iap_range, iap_min = EXCLUDED.iap_min, iap_max = EXCLUDED.iap_max,
                    currency = EXCLUDED.currency, ad_supported = EXCLUDED.ad_supported, updated_at = now()
                """, new MapSqlParameterSource("app", appId).addValue("country", country).addValue("day", day)
                .addValue("preregister", s.preregister()).addValue("early", s.earlyAccess())
                .addValue("released", s.released()).addValue("pass", s.playPass()).addValue("iap", s.offersIap())
                .addValue("range", s.iapRange()).addValue("min", s.iapMin()).addValue("max", s.iapMax())
                .addValue("currency", s.currency()).addValue("ads", s.adSupported()));
    }

    public void saveInstallsDay(long appId, String country, LocalDate day, PlayParsers.Installs i) {
        jdbc.update("""
                INSERT INTO play_installs_day (app_id, country_code, day, min_installs, max_installs, installs_text, updated_at)
                VALUES (:app, :country, :day, :min, :max, :text, now())
                ON CONFLICT (app_id, country_code, day) DO UPDATE SET
                    min_installs = EXCLUDED.min_installs, max_installs = EXCLUDED.max_installs,
                    installs_text = EXCLUDED.installs_text, updated_at = now()
                """, new MapSqlParameterSource("app", appId).addValue("country", country).addValue("day", day)
                .addValue("min", i.min()).addValue("max", i.max()).addValue("text", i.text()));
    }

    public record RawExtra(long id, String kind, Long appId, String term, String country, Instant collectedAt,
                           String body, String error) {
    }

    public List<RawExtra> pendingExtras(int limit) {
        return jdbc.query("""
                SELECT id, kind, app_id, term, country_code, collected_at, body, error
                FROM raw_play_extra WHERE processed_at IS NULL ORDER BY id LIMIT :limit
                """, Map.of("limit", limit), (rs, i) -> new RawExtra(rs.getLong("id"), rs.getString("kind"),
                (Long) rs.getObject("app_id"), rs.getString("term"), rs.getString("country_code"),
                rs.getTimestamp("collected_at").toInstant(), rs.getString("body"), rs.getString("error")));
    }

    public void markExtraProcessed(long id, Instant at) {
        jdbc.update("UPDATE raw_play_extra SET processed_at = :at WHERE id = :id",
                new MapSqlParameterSource("id", id).addValue("at", odt(at)));
    }

    /** Play app ids by package name (the collector created rows for listed apps). */
    public Map<String, Long> appIds(Collection<String> packages) {
        Map<String, Long> out = new HashMap<>();
        if (packages.isEmpty()) return out;
        jdbc.query("SELECT id, store_app_id FROM app WHERE store = 'play' AND store_app_id IN (:p)",
                Map.of("p", packages), rs -> {
                    out.put(rs.getString("store_app_id"), rs.getLong("id"));
                });
        return out;
    }

    public void saveSimilar(long appId, long similarId, String country, PlayParsers.Card c, Instant at) {
        jdbc.update("""
                INSERT INTO play_similar (app_id, similar_app_id, country_code, position, title, icon, first_seen_at, last_seen_at)
                VALUES (:app, :sim, :country, :pos, :title, :icon, :at, :at)
                ON CONFLICT (app_id, similar_app_id, country_code) DO UPDATE SET
                    position = EXCLUDED.position, title = COALESCE(EXCLUDED.title, play_similar.title),
                    icon = COALESCE(EXCLUDED.icon, play_similar.icon),
                    first_seen_at = LEAST(play_similar.first_seen_at, EXCLUDED.first_seen_at),
                    last_seen_at = GREATEST(play_similar.last_seen_at, EXCLUDED.last_seen_at)
                """, new MapSqlParameterSource("app", appId).addValue("sim", similarId).addValue("country", country)
                .addValue("pos", c.position()).addValue("title", c.title()).addValue("icon", c.icon()).addValue("at", odt(at)));
    }

    public void saveDeveloperApp(String developerId, long appId, String country, PlayParsers.Card c, Instant at) {
        jdbc.update("""
                INSERT INTO play_developer_app (developer_id, app_id, country_code, title, icon, first_seen_at, last_seen_at)
                VALUES (:dev, :app, :country, :title, :icon, :at, :at)
                ON CONFLICT (developer_id, app_id, country_code) DO UPDATE SET
                    title = COALESCE(EXCLUDED.title, play_developer_app.title),
                    icon = COALESCE(EXCLUDED.icon, play_developer_app.icon),
                    first_seen_at = LEAST(play_developer_app.first_seen_at, EXCLUDED.first_seen_at),
                    last_seen_at = GREATEST(play_developer_app.last_seen_at, EXCLUDED.last_seen_at)
                """, new MapSqlParameterSource("dev", developerId).addValue("app", appId).addValue("country", country)
                .addValue("title", c.title()).addValue("icon", c.icon()).addValue("at", odt(at)));
    }

    public void saveReviews(long appId, String country, List<Review> reviews) {
        for (Review r : reviews) {
            jdbc.update("""
                    INSERT INTO play_review_text (review_id, app_id, country_code, date, score, text, version, thumbs_up, replied, reply_at)
                    VALUES (:id, :app, :country, :date, :score, :text, :version, :thumbs, :replied, :replyAt)
                    ON CONFLICT (review_id) DO UPDATE SET thumbs_up = EXCLUDED.thumbs_up,
                        replied = play_review_text.replied OR EXCLUDED.replied,
                        reply_at = COALESCE(EXCLUDED.reply_at, play_review_text.reply_at)
                    """, new MapSqlParameterSource("id", r.id()).addValue("app", appId).addValue("country", country)
                    .addValue("date", odt(r.date())).addValue("score", r.score()).addValue("text", r.text())
                    .addValue("version", r.version()).addValue("thumbs", r.thumbsUp()).addValue("replied", r.replied())
                    .addValue("replyAt", r.replyAt() == null ? null : odt(r.replyAt())));
        }
    }

    /** Every stored review of an app on the given UTC days (to recount those days). */
    public List<Review> reviewsOnDays(long appId, String country, Collection<LocalDate> days) {
        if (days.isEmpty()) return List.of();
        return jdbc.query("""
                SELECT review_id, date, score, text, version, thumbs_up, replied FROM play_review_text
                WHERE app_id = :app AND country_code = :country AND (date AT TIME ZONE 'UTC')::date IN (:days)
                """, new MapSqlParameterSource("app", appId).addValue("country", country).addValue("days", days),
                (rs, i) -> new Review(rs.getString("review_id"), rs.getTimestamp("date").toInstant(),
                        (Integer) rs.getObject("score"), rs.getString("text"), rs.getString("version"),
                        rs.getInt("thumbs_up"), rs.getBoolean("replied")));
    }

    public void saveReviewDay(long appId, String country, PlayParsers.ReviewDay d) {
        int[] s = d.scores();
        jdbc.update("""
                INSERT INTO play_review_day (app_id, country_code, day, new_reviews, avg_score,
                    score_1, score_2, score_3, score_4, score_5, dev_replies, updated_at)
                VALUES (:app, :country, :day, :n, :avg, :s1, :s2, :s3, :s4, :s5, :replies, now())
                ON CONFLICT (app_id, country_code, day) DO UPDATE SET
                    new_reviews = EXCLUDED.new_reviews, avg_score = EXCLUDED.avg_score,
                    score_1 = EXCLUDED.score_1, score_2 = EXCLUDED.score_2, score_3 = EXCLUDED.score_3,
                    score_4 = EXCLUDED.score_4, score_5 = EXCLUDED.score_5, dev_replies = EXCLUDED.dev_replies,
                    updated_at = now()
                """, new MapSqlParameterSource("app", appId).addValue("country", country).addValue("day", d.day())
                .addValue("n", d.newReviews()).addValue("avg", d.avgScore()).addValue("s1", s[0]).addValue("s2", s[1])
                .addValue("s3", s[2]).addValue("s4", s[3]).addValue("s5", s[4]).addValue("replies", d.devReplies()));
    }

    public void saveSuggest(String term, String country, LocalDate day, List<String> suggestions) {
        jdbc.update("""
                INSERT INTO play_suggest (term, country_code, day, suggestions, updated_at)
                VALUES (:term, :country, :day, CAST(:list AS text[]), now())
                ON CONFLICT (term, country_code, day) DO UPDATE SET suggestions = EXCLUDED.suggestions, updated_at = now()
                """, new MapSqlParameterSource("term", term).addValue("country", country).addValue("day", day)
                .addValue("list", pgArray(suggestions)));
    }

    // ==================================================================== reads

    /** The country with the newest Play details or status of an app (default for app endpoints). */
    public Optional<String> latestCountry(long appId) {
        return jdbc.query("""
                SELECT country_code FROM (
                    SELECT country_code, collected_at AS at FROM raw_play_details WHERE app_id = :app AND error IS NULL
                    UNION ALL
                    SELECT country_code, last_seen_at FROM app_listing_version WHERE app_id = :app
                ) x ORDER BY at DESC LIMIT 1
                """, Map.of("app", appId), (rs, i) -> rs.getString(1)).stream().findFirst();
    }

    public List<Status> statusDays(long appId, String country) {
        return jdbc.query("""
                SELECT * FROM play_app_status_day WHERE app_id = :app AND country_code = :country ORDER BY day
                """, new MapSqlParameterSource("app", appId).addValue("country", country), (rs, i) -> status(rs));
    }

    public List<InstallsDay> installsDays(long appId, String country, LocalDate from) {
        return jdbc.query("""
                SELECT day, min_installs, max_installs, installs_text FROM play_installs_day
                WHERE app_id = :app AND country_code = :country AND day >= :from ORDER BY day
                """, new MapSqlParameterSource("app", appId).addValue("country", country).addValue("from", from),
                (rs, i) -> new InstallsDay(rs.getDate("day").toLocalDate(), (Long) rs.getObject("min_installs"),
                        (Long) rs.getObject("max_installs"), rs.getString("installs_text")));
    }

    /** A listed app (similar or developer catalogue) as stored. */
    public record Listed(long appId, Integer position, String title, String icon, Instant firstSeenAt, Instant lastSeenAt) {
    }

    /** The latest similar() list of an app: links seen at the newest collection. */
    public List<Listed> similar(long appId, String country) {
        return jdbc.query("""
                SELECT similar_app_id, position, title, icon, first_seen_at, last_seen_at FROM play_similar
                WHERE app_id = :app AND country_code = :country
                  AND last_seen_at = (SELECT max(last_seen_at) FROM play_similar WHERE app_id = :app AND country_code = :country)
                ORDER BY position NULLS LAST, similar_app_id
                """, new MapSqlParameterSource("app", appId).addValue("country", country),
                (rs, i) -> new Listed(rs.getLong("similar_app_id"), (Integer) rs.getObject("position"), rs.getString("title"),
                        rs.getString("icon"), rs.getTimestamp("first_seen_at").toInstant(), rs.getTimestamp("last_seen_at").toInstant()));
    }

    /** Google's developer id of an app, from its newest details. */
    public Optional<String> developerId(long appId, String country) {
        return jdbc.query("""
                SELECT body::jsonb ->> 'developerId' FROM raw_play_details
                WHERE app_id = :app AND country_code = :country AND error IS NULL AND body IS NOT NULL
                ORDER BY collected_at DESC LIMIT 1
                """, new MapSqlParameterSource("app", appId).addValue("country", country), (rs, i) -> rs.getString(1))
                .stream().filter(s -> s != null && !s.isBlank()).findFirst();
    }

    public List<Listed> developerApps(String developerId, String country) {
        return jdbc.query("""
                SELECT app_id, title, icon, first_seen_at, last_seen_at FROM play_developer_app
                WHERE developer_id = :dev AND country_code = :country ORDER BY first_seen_at DESC, app_id
                """, new MapSqlParameterSource("dev", developerId).addValue("country", country),
                (rs, i) -> new Listed(rs.getLong("app_id"), null, rs.getString("title"), rs.getString("icon"),
                        rs.getTimestamp("first_seen_at").toInstant(), rs.getTimestamp("last_seen_at").toInstant()));
    }

    /** Release date and latest installs of apps, for list rows. */
    public record AppFacts(LocalDate released, Long installsMin, String installsText, String category) {
    }

    public Map<Long, AppFacts> facts(String country, Collection<Long> appIds) {
        Map<Long, AppFacts> out = new HashMap<>();
        if (appIds.isEmpty()) return out;
        jdbc.query("""
                SELECT a.id,
                       COALESCE(s.released, (m.released_at AT TIME ZONE 'UTC')::date, a.release_date) AS released,
                       i.min_installs, i.installs_text, m.primary_genre_name
                FROM app a
                LEFT JOIN LATERAL (SELECT released FROM play_app_status_day
                                   WHERE app_id = a.id AND country_code = :country AND released IS NOT NULL
                                   ORDER BY day DESC LIMIT 1) s ON true
                LEFT JOIN LATERAL (SELECT min_installs, installs_text FROM play_installs_day
                                   WHERE app_id = a.id AND country_code = :country ORDER BY day DESC LIMIT 1) i ON true
                LEFT JOIN v_app_metadata_latest m ON m.app_id = a.id AND m.country_code = :country
                WHERE a.id IN (:apps)
                """, new MapSqlParameterSource("country", country).addValue("apps", appIds), rs -> {
            Date released = rs.getDate("released");
            out.put(rs.getLong("id"), new AppFacts(released == null ? null : released.toLocalDate(),
                    (Long) rs.getObject("min_installs"), rs.getString("installs_text"), rs.getString("primary_genre_name")));
        });
        return out;
    }

    /**
     * Best current rank of each app in the active Play charts of a country, and its change
     * over 7 days (positive = up; null when not ranked 7 days earlier).
     */
    public Map<Long, RankNow> ranksNow(String country, Collection<Long> appIds) {
        Map<Long, RankNow> out = new HashMap<>();
        if (appIds.isEmpty()) return out;
        jdbc.query("""
                WITH latest AS (
                    SELECT DISTINCT ON (s.chart_id) s.id, s.chart_id, s.slot_start
                    FROM snapshot s JOIN v_chart c ON c.id = s.chart_id
                    WHERE c.store = 'play' AND c.active AND c.country_code = :country AND s.status = 'VALID'
                    ORDER BY s.chart_id, s.slot_start DESC
                ),
                week AS (
                    SELECT DISTINCT ON (l.chart_id) l.chart_id, s.id
                    FROM latest l JOIN snapshot s ON s.chart_id = l.chart_id AND s.status = 'VALID'
                                               AND s.slot_start <= l.slot_start - interval '7 days'
                    ORDER BY l.chart_id, s.slot_start DESC
                )
                SELECT DISTINCT ON (r.app_id) r.app_id, c.chart_key, r.rank, old.rank AS old_rank
                FROM latest l
                JOIN ranking r ON r.snapshot_id = l.id
                JOIN v_chart c ON c.id = l.chart_id
                LEFT JOIN week w ON w.chart_id = l.chart_id
                LEFT JOIN ranking old ON old.snapshot_id = w.id AND old.app_id = r.app_id
                WHERE r.app_id IN (:apps)
                ORDER BY r.app_id, r.rank, c.chart_key
                """, new MapSqlParameterSource("country", country).addValue("apps", appIds), rs -> {
            Integer old = (Integer) rs.getObject("old_rank");
            int rank = rs.getInt("rank");
            out.put(rs.getLong("app_id"), new RankNow(rs.getString("chart_key"), rank, old == null ? null : old - rank));
        });
        return out;
    }

    public List<ReviewDay> reviewDays(long appId, String country, LocalDate from) {
        return jdbc.query("""
                SELECT * FROM play_review_day WHERE app_id = :app AND country_code = :country AND day >= :from ORDER BY day
                """, new MapSqlParameterSource("app", appId).addValue("country", country).addValue("from", from),
                (rs, i) -> new ReviewDay(rs.getDate("day").toLocalDate(), rs.getInt("new_reviews"),
                        rs.getBigDecimal("avg_score"), List.of(rs.getInt("score_1"), rs.getInt("score_2"),
                        rs.getInt("score_3"), rs.getInt("score_4"), rs.getInt("score_5")), rs.getInt("dev_replies")));
    }

    public List<ReviewText> latestReviews(long appId, String country, int limit) {
        return jdbc.query("""
                SELECT date, score, text, version, thumbs_up, replied FROM play_review_text
                WHERE app_id = :app AND country_code = :country ORDER BY date DESC, review_id LIMIT :limit
                """, new MapSqlParameterSource("app", appId).addValue("country", country).addValue("limit", limit),
                (rs, i) -> new ReviewText(rs.getTimestamp("date").toInstant(), (Integer) rs.getObject("score"),
                        rs.getString("text"), rs.getString("version"), rs.getInt("thumbs_up"), rs.getBoolean("replied")));
    }

    /** Status days of every app that was ever upcoming in a country, per app, oldest first. */
    public Map<Long, List<Status>> upcomingCandidates(String country) {
        Map<Long, List<Status>> out = new LinkedHashMap<>();
        jdbc.query("""
                SELECT * FROM play_app_status_day
                WHERE country_code = :country
                  AND app_id IN (SELECT DISTINCT app_id FROM play_app_status_day
                                 WHERE country_code = :country AND (preregister OR early_access))
                ORDER BY app_id, day
                """, Map.of("country", country), rs -> {
            out.computeIfAbsent(rs.getLong("app_id"), k -> new ArrayList<>()).add(status(rs));
        });
        return out;
    }

    /** Play category code (GAME_CASINO) of a Play genre id; empty for unknown ids. */
    public Optional<String> categoryCode(int genreId) {
        return jdbc.query("SELECT code FROM genre WHERE id = :id AND store = 'play'", Map.of("id", genreId),
                (rs, i) -> rs.getString(1)).stream().findFirst();
    }

    /** Play category code of each app's latest details (genre_ids holds it for Play). */
    public Map<Long, String> categoryCodes(String country, Collection<Long> appIds) {
        Map<Long, String> out = new HashMap<>();
        if (appIds.isEmpty()) return out;
        jdbc.query("""
                SELECT app_id, genre_ids FROM v_app_metadata_latest WHERE country_code = :country AND app_id IN (:apps)
                """, new MapSqlParameterSource("country", country).addValue("apps", appIds), rs -> {
            out.put(rs.getLong("app_id"), rs.getString("genre_ids"));
        });
        return out;
    }

    public List<SuggestDay> suggest(String term, String country, LocalDate from) {
        return jdbc.query("""
                SELECT day, suggestions FROM play_suggest WHERE term = :term AND country_code = :country AND day >= :from
                ORDER BY day DESC
                """, new MapSqlParameterSource("term", term).addValue("country", country).addValue("from", from),
                (rs, i) -> new SuggestDay(rs.getDate("day").toLocalDate(), list(rs.getArray("suggestions"))));
    }

    public List<String> suggestTerms(String country) {
        return jdbc.query("SELECT DISTINCT term FROM play_suggest WHERE country_code = :country ORDER BY term",
                Map.of("country", country), (rs, i) -> rs.getString(1));
    }

    // ============================================================ extras usage

    /** Requests per job (details, similar, developer, reviews, suggest) since a time. */
    public Map<String, Integer> requestsSince(Instant since) {
        Map<String, Integer> out = new LinkedHashMap<>();
        jdbc.query("""
                SELECT kind AS job, sum(requests)::int AS n FROM raw_play_extra WHERE collected_at > :since GROUP BY kind
                UNION ALL
                SELECT 'details', count(*)::int FROM raw_play_details WHERE requested_by = 'extras' AND collected_at > :since
                """, Map.of("since", odt(since)), rs -> {
            out.merge(rs.getString("job"), rs.getInt("n"), Integer::sum);
        });
        return out;
    }

    public Map<String, Integer> errorsSince(Instant since) {
        Map<String, Integer> out = new LinkedHashMap<>();
        jdbc.query("""
                SELECT kind AS job, count(*)::int AS n FROM raw_play_extra
                WHERE collected_at > :since AND error IS NOT NULL GROUP BY kind
                UNION ALL
                SELECT 'details', count(*)::int FROM raw_play_details
                WHERE requested_by = 'extras' AND collected_at > :since AND error IS NOT NULL
                """, Map.of("since", odt(since)), rs -> {
            out.merge(rs.getString("job"), rs.getInt("n"), Integer::sum);
        });
        return out;
    }

    public record Attempt(Instant at, boolean ok) {
    }

    /** The newest 3 attempts of each job, newest first. */
    public Map<String, List<Attempt>> recentAttempts() {
        Map<String, List<Attempt>> out = new LinkedHashMap<>();
        jdbc.query("""
                SELECT job, collected_at, ok FROM (
                    SELECT kind AS job, collected_at, error IS NULL AS ok,
                           row_number() OVER (PARTITION BY kind ORDER BY collected_at DESC, id DESC) AS n
                    FROM raw_play_extra
                    UNION ALL
                    SELECT 'details', collected_at, error IS NULL,
                           row_number() OVER (ORDER BY collected_at DESC, id DESC)
                    FROM raw_play_details WHERE requested_by = 'extras'
                ) x WHERE n <= 3 ORDER BY job, collected_at DESC
                """, Map.of(), rs -> {
            out.computeIfAbsent(rs.getString("job"), k -> new ArrayList<>())
                    .add(new Attempt(rs.getTimestamp("collected_at").toInstant(), rs.getBoolean("ok")));
        });
        return out;
    }

    // ================================================================= helpers

    private static Status status(ResultSet rs) throws SQLException {
        Date released = rs.getDate("released");
        return new Status(rs.getDate("day").toLocalDate(), (Boolean) rs.getObject("preregister"),
                (Boolean) rs.getObject("early_access"), released == null ? null : released.toLocalDate(),
                (Boolean) rs.getObject("play_pass"), (Boolean) rs.getObject("offers_iap"), rs.getString("iap_range"),
                rs.getBigDecimal("iap_min"), rs.getBigDecimal("iap_max"), rs.getString("currency"),
                (Boolean) rs.getObject("ad_supported"));
    }

    private static List<String> list(Array a) throws SQLException {
        if (a == null) return List.of();
        return Arrays.stream((Object[]) a.getArray()).map(String::valueOf).toList();
    }

    /** A PostgreSQL text[] literal: {"a","b"} with quotes and backslashes escaped. */
    static String pgArray(List<String> items) {
        StringBuilder sb = new StringBuilder("{");
        for (int i = 0; i < items.size(); i++) {
            if (i > 0) sb.append(',');
            sb.append('"').append(items.get(i).replace("\\", "\\\\").replace("\"", "\\\"")).append('"');
        }
        return sb.append('}').toString();
    }

    private static OffsetDateTime odt(Instant t) {
        return t == null ? null : t.atOffset(ZoneOffset.UTC);
    }
}
