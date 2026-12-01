package com.apptracker.watch;

import com.apptracker.play.PlayAppEvents;
import com.apptracker.watch.AlertMatcher.AlertEvent;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * Where alerts come from (Milestone 9): chart events, version changes, Google
 * Play app events and developers' new apps, for the watched apps, charts and
 * developers of one store. Read only, except the per-store "last seen" time.
 */
@Repository
public class AlertRepository {

    /** A developer's app is "new" only after the warm-up of the chart where it first appeared. */
    static final Duration WARM_UP = Duration.ofHours(48);

    private final NamedParameterJdbcTemplate jdbc;

    public AlertRepository(NamedParameterJdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /** IN (...) needs at least one value; -1 matches nothing. */
    private static Collection<Long> ids(Collection<Long> ids) {
        return ids.isEmpty() ? List.of(-1L) : ids;
    }

    private static OffsetDateTime odt(Instant t) {
        return t.atOffset(ZoneOffset.UTC);
    }

    private static Instant instant(ResultSet rs, String column) throws SQLException {
        OffsetDateTime t = rs.getObject(column, OffsetDateTime.class);
        return t == null ? null : t.toInstant();
    }

    /**
     * Chart events of the store in (from, to] about the watched apps, in the watched
     * charts, or about the watched developers' apps. Gap events and importance 0 are left out.
     */
    public List<AlertEvent> chartEvents(String store, Instant from, Instant to, Collection<Long> apps,
                                        Collection<Long> charts, Collection<Long> developers) {
        return jdbc.query("""
                SELECT e.id, e.occurred_at, vc.chart_key, vc.country_code, e.app_id, a.developer_id, e.event_type, e.tier,
                       e.previous_rank, e.current_rank, e.importance, e.gap
                FROM chart_event e
                JOIN v_chart vc ON vc.id = e.chart_id
                JOIN app a ON a.id = e.app_id
                WHERE vc.store = :store AND e.occurred_at > :from AND e.occurred_at <= :to
                  AND NOT e.gap AND e.importance >= 1
                  AND (e.app_id IN (:apps) OR e.chart_id IN (:charts) OR a.developer_id IN (:devs))
                """, new MapSqlParameterSource("store", store).addValue("from", odt(from)).addValue("to", odt(to))
                .addValue("apps", ids(apps)).addValue("charts", ids(charts)).addValue("devs", ids(developers)),
                (rs, i) -> new AlertEvent("e" + rs.getLong("id"), rs.getLong("id"), instant(rs, "occurred_at"), store,
                        rs.getString("chart_key"), rs.getString("country_code"), rs.getLong("app_id"),
                        (Long) rs.getObject("developer_id"), rs.getString("event_type"), (Integer) rs.getObject("tier"),
                        (Integer) rs.getObject("previous_rank"), (Integer) rs.getObject("current_rank"),
                        rs.getInt("importance"), rs.getBoolean("gap"), null, null));
    }

    /**
     * NEW_VERSION: a details row whose version differs from the previous row of the same
     * app and country; once per app and version (the first country it was seen in).
     */
    public List<AlertEvent> versionChanges(String store, Instant from, Instant to, Collection<Long> apps) {
        if (apps.isEmpty()) return List.of();
        return jdbc.query("""
                SELECT DISTINCT ON (x.app_id, x.version) x.id, x.app_id, x.developer_id, x.country_code, x.version,
                       x.previous, x.first_seen_at
                FROM (
                    SELECT v.id, v.app_id, a.developer_id, v.country_code, v.version, v.first_seen_at,
                           LAG(v.version) OVER (PARTITION BY v.app_id, v.country_code ORDER BY v.first_seen_at, v.id) AS previous
                    FROM app_metadata_version v JOIN app a ON a.id = v.app_id
                    WHERE a.store = :store AND v.app_id IN (:apps)
                ) x
                WHERE x.previous IS NOT NULL AND x.version IS NOT NULL AND x.version IS DISTINCT FROM x.previous
                  AND x.first_seen_at > :from AND x.first_seen_at <= :to
                ORDER BY x.app_id, x.version, x.first_seen_at, x.id
                """, new MapSqlParameterSource("store", store).addValue("apps", apps)
                .addValue("from", odt(from)).addValue("to", odt(to)),
                (rs, i) -> new AlertEvent("v" + rs.getLong("id"), -2L * rs.getLong("id"), instant(rs, "first_seen_at"),
                        store, null, rs.getString("country_code"), rs.getLong("app_id"), (Long) rs.getObject("developer_id"),
                        AlertMatcher.NEW_VERSION, null, null, null, 2, false, rs.getString("previous"), rs.getString("version")));
    }

    /**
     * Google Play app events (LAUNCHED, PREREGISTER_OPENED, INSTALLS_MILESTONE) of the
     * given apps and of the watched developers' apps, dated at the start of their day;
     * once per app, type and day.
     */
    public List<AlertEvent> playEvents(Instant from, Instant to, Collection<Long> apps, Collection<Long> developers) {
        if (apps.isEmpty() && developers.isEmpty()) return List.of();
        MapSqlParameterSource p = new MapSqlParameterSource("apps", ids(apps)).addValue("devs", ids(developers))
                .addValue("since", LocalDate.ofInstant(from, ZoneOffset.UTC).minusDays(120));
        record Row(long app, Long dev, String country, LocalDate day, Boolean pre, Boolean early, Long installs, String text) {
        }
        String scope = "SELECT id FROM app WHERE store = 'play' AND (id IN (:apps) OR developer_id IN (:devs))";
        List<Row> status = jdbc.query("""
                SELECT s.app_id, a.developer_id, s.country_code, s.day, s.preregister, s.early_access
                FROM play_app_status_day s JOIN app a ON a.id = s.app_id
                WHERE s.app_id IN (%s) ORDER BY s.app_id, s.country_code, s.day
                """.formatted(scope), p, (rs, i) -> new Row(rs.getLong(1), (Long) rs.getObject(2), rs.getString(3),
                rs.getDate(4).toLocalDate(), (Boolean) rs.getObject(5), (Boolean) rs.getObject(6), null, null));
        List<Row> installs = jdbc.query("""
                SELECT i.app_id, a.developer_id, i.country_code, i.day, i.min_installs, i.installs_text
                FROM play_installs_day i JOIN app a ON a.id = i.app_id
                WHERE i.app_id IN (%s) AND i.day >= :since ORDER BY i.app_id, i.country_code, i.day
                """.formatted(scope), p, (rs, i) -> new Row(rs.getLong(1), (Long) rs.getObject(2), rs.getString(3),
                rs.getDate(4).toLocalDate(), null, null, (Long) rs.getObject(5), rs.getString(6)));

        Map<String, List<Row>> statusBy = new LinkedHashMap<>();
        status.forEach(r -> statusBy.computeIfAbsent(r.app() + "|" + r.country(), k -> new ArrayList<>()).add(r));
        Map<String, List<Row>> installsBy = new LinkedHashMap<>();
        installs.forEach(r -> installsBy.computeIfAbsent(r.app() + "|" + r.country(), k -> new ArrayList<>()).add(r));
        java.util.Set<String> keys = new java.util.LinkedHashSet<>(statusBy.keySet());
        keys.addAll(installsBy.keySet());

        Map<String, AlertEvent> out = new LinkedHashMap<>();
        for (String k : keys) {
            List<Row> st = statusBy.getOrDefault(k, List.of());
            List<Row> in = installsBy.getOrDefault(k, List.of());
            Row any = !st.isEmpty() ? st.get(0) : in.get(0);
            List<PlayAppEvents.Event> events = PlayAppEvents.of(
                    st.stream().map(r -> new PlayAppEvents.StatusPoint(r.day(), r.pre(), r.early())).toList(),
                    in.stream().map(r -> new PlayAppEvents.InstallsPoint(r.day(), r.installs(), r.text())).toList());
            for (PlayAppEvents.Event e : events) {
                Instant at = e.day().atStartOfDay(ZoneOffset.UTC).toInstant();
                if (!at.isAfter(from) || at.isAfter(to)) continue;
                String key = "p" + e.type() + "|" + any.app() + "|" + e.day();
                long id = -(2L * (Math.abs((long) key.hashCode()) + 1) + 1);   // negative and odd: never a version's id
                out.putIfAbsent(key, new AlertEvent(key, id, at, "play", null, any.country(), any.app(), any.dev(),
                        e.type(), null, null, null, 2, false, e.from(), e.to()));
            }
        }
        return new ArrayList<>(out.values());
    }

    /**
     * DEV_NEW_APP: a watched developer's app first appears in (from, to]: in any tracked
     * chart of the store (after that chart's warm-up), or, on Google Play, in the
     * developer's catalogue (not in its first collected list). Once per app, earliest source.
     */
    public List<AlertEvent> developerNewApps(String store, Instant from, Instant to, Collection<Long> developers) {
        if (developers.isEmpty()) return List.of();
        MapSqlParameterSource p = new MapSqlParameterSource("store", store).addValue("devs", developers)
                .addValue("from", odt(from)).addValue("to", odt(to)).addValue("warmUp", (int) WARM_UP.toHours());
        List<AlertEvent> charted = jdbc.query("""
                WITH firsts AS (
                    SELECT DISTINCT ON (r.app_id) r.app_id, a.developer_id, s.slot_start, s.chart_id, r.rank
                    FROM ranking r
                    JOIN snapshot s ON s.id = r.snapshot_id AND s.status = 'VALID'
                    JOIN app a ON a.id = r.app_id
                    JOIN v_chart vc ON vc.id = s.chart_id
                    WHERE a.developer_id IN (:devs) AND vc.store = :store
                    ORDER BY r.app_id, s.slot_start, r.rank
                )
                SELECT f.app_id, f.developer_id, f.slot_start, f.rank, vc.chart_key, vc.country_code
                FROM firsts f JOIN v_chart vc ON vc.id = f.chart_id
                WHERE f.slot_start > :from AND f.slot_start <= :to
                  AND f.slot_start > (SELECT min(s2.slot_start) FROM snapshot s2 WHERE s2.chart_id = f.chart_id
                                      AND s2.status = 'VALID') + CAST(:warmUp AS integer) * interval '1 hour'
                """, p, (rs, i) -> new AlertEvent("n" + rs.getLong("app_id"), -(4L * rs.getLong("app_id") + 1),
                instant(rs, "slot_start"), store, rs.getString("chart_key"), rs.getString("country_code"), rs.getLong("app_id"),
                rs.getLong("developer_id"), AlertMatcher.DEV_NEW_APP, null, null, rs.getInt("rank"), 2, false,
                null, null));
        if (!"play".equals(store)) return charted;
        List<AlertEvent> catalogue = jdbc.query("""
                WITH ids AS (
                    SELECT DISTINCT pda.developer_id AS google_id, a.developer_id
                    FROM play_developer_app pda JOIN app a ON a.id = pda.app_id
                    WHERE a.developer_id IN (:devs)
                ), firsts AS (
                    SELECT DISTINCT ON (pda.app_id) pda.app_id, ids.developer_id, pda.country_code, pda.first_seen_at,
                           (SELECT min(x.first_seen_at) FROM play_developer_app x WHERE x.developer_id = pda.developer_id) AS listed_from
                    FROM play_developer_app pda JOIN ids ON ids.google_id = pda.developer_id
                    ORDER BY pda.app_id, pda.first_seen_at
                )
                SELECT app_id, developer_id, country_code, first_seen_at FROM firsts
                WHERE first_seen_at > :from AND first_seen_at <= :to AND first_seen_at > listed_from + interval '1 hour'
                """, p, (rs, i) -> new AlertEvent("n" + rs.getLong("app_id"), -(4L * rs.getLong("app_id") + 1),
                instant(rs, "first_seen_at"), store, null, rs.getString("country_code"), rs.getLong("app_id"),
                rs.getLong("developer_id"), AlertMatcher.DEV_NEW_APP, null, null, null, 2, false, null, null));
        Map<String, AlertEvent> earliest = new LinkedHashMap<>();
        for (AlertEvent e : concat(charted, catalogue)) {
            earliest.merge(e.key(), e, (a, b) -> a.at().isAfter(b.at()) ? b : a);
        }
        return new ArrayList<>(earliest.values());
    }

    private static <T> List<T> concat(List<T> a, List<T> b) {
        List<T> out = new ArrayList<>(a);
        out.addAll(b);
        return out;
    }

    // ------------------------------------------------------- last seen, per store

    static String seenKey(String store) {
        return "alerts_seen_at." + store;
    }

    public Optional<Instant> seenAt(String store) {
        return jdbc.query("SELECT value ->> 'at' FROM setting WHERE key = :key", Map.of("key", seenKey(store)),
                (rs, i) -> rs.getString(1)).stream().filter(s -> s != null && !s.isBlank()).findFirst().map(Instant::parse);
    }

    public void markSeen(String store, Instant at) {
        jdbc.update("""
                INSERT INTO setting (key, value, updated_at) VALUES (:key, jsonb_build_object('at', CAST(:at AS text)), now())
                ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()
                """, new MapSqlParameterSource("key", seenKey(store)).addValue("at", at.toString()));
    }
}
