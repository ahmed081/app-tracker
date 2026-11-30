package com.apptracker.manage;

import com.apptracker.config.Stores;
import com.apptracker.manage.ManageModel.ChartStatus;
import com.apptracker.manage.ManageModel.Collector;
import com.apptracker.manage.ManageModel.Country;
import com.apptracker.manage.ManageModel.Events;
import com.apptracker.manage.ManageModel.Genre;
import com.apptracker.manage.ManageModel.StoreHealth;
import com.apptracker.manage.ManageModel.Tracking;
import com.apptracker.manage.ManageModel.TrackingCountry;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * SQL behind the Settings menu. Writes only what app_backend is granted
 * (db/management.sql, collector/db/play.sql): it adds rows and flips switches,
 * never deletes. Every read is for one store (Milestone 11): Apple's country
 * switch is country.enabled, Google Play's is store_country.enabled.
 */
@Repository
public class ManageRepository {

    private final NamedParameterJdbcTemplate jdbc;

    public ManageRepository(NamedParameterJdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    // ------------------------------------------------------------- countries

    /** The shared list of countries, with the store's own on/off switch. */
    public List<Country> countries(String store) {
        return jdbc.query("""
                SELECT c.code, c.name,
                       CASE WHEN :store = 'apple' THEN c.enabled ELSE COALESCE(sc.enabled, false) END AS enabled,
                       (SELECT count(*) FROM v_chart ch
                         WHERE ch.country_code = c.code AND ch.active AND ch.store = :store) AS active_charts
                FROM country c
                LEFT JOIN store_country sc ON sc.country_code = c.code AND sc.store = :store
                ORDER BY c.name
                """, Map.of("store", store), (rs, i) -> new Country(rs.getString("code"), rs.getString("name"),
                rs.getBoolean("enabled"), rs.getInt("active_charts")));
    }

    public Optional<Country> country(String store, String code) {
        return countries(store).stream().filter(c -> c.code().equals(code)).findFirst();
    }

    /** False when the code already exists. Adds it to the shared list, switched off in the other store. */
    public boolean insertCountry(String store, String code, String name, boolean enabled) {
        boolean apple = Stores.APPLE.equals(store);
        boolean added = jdbc.update("""
                INSERT INTO country (code, name, enabled) VALUES (:code, :name, :enabled)
                ON CONFLICT (code) DO NOTHING
                """, new MapSqlParameterSource("code", code).addValue("name", name)
                .addValue("enabled", apple && enabled)) == 1;
        if (added && !apple) setStoreCountry(store, code, enabled);
        return added;
    }

    /** False when there is no such country. The name is shared; the switch is the store's. */
    public boolean updateCountry(String store, String code, String name, Boolean enabled) {
        boolean apple = Stores.APPLE.equals(store);
        boolean found = jdbc.update("""
                UPDATE country
                SET name = COALESCE(CAST(:name AS text), name),
                    enabled = COALESCE(CAST(:enabled AS boolean), enabled),
                    updated_at = now()
                WHERE code = :code
                """, new MapSqlParameterSource("code", code).addValue("name", name)
                .addValue("enabled", apple ? enabled : null)) == 1;
        if (found && !apple && enabled != null) setStoreCountry(store, code, enabled);
        return found;
    }

    private void setStoreCountry(String store, String code, boolean enabled) {
        jdbc.update("""
                INSERT INTO store_country (store, country_code, enabled) VALUES (:store, :code, :enabled)
                ON CONFLICT (store, country_code) DO UPDATE SET enabled = EXCLUDED.enabled, updated_at = now()
                """, new MapSqlParameterSource("store", store).addValue("code", code).addValue("enabled", enabled));
    }

    // ---------------------------------------------------------------- genres

    private static final String GENRE_SQL = """
            SELECT id, name, parent_id, enabled, available_on_apple, store, code FROM genre
            """;

    private static Genre mapGenre(ResultSet rs) throws SQLException {
        return new Genre(rs.getInt("id"), rs.getString("name"), (Integer) rs.getObject("parent_id"),
                rs.getBoolean("enabled"), rs.getBoolean("available_on_apple"), rs.getString("store"), rs.getString("code"));
    }

    public List<Genre> genres(String store) {
        return jdbc.query(GENRE_SQL + " WHERE store = :store ORDER BY name", Map.of("store", store),
                (rs, i) -> mapGenre(rs));
    }

    public Optional<Genre> genre(int id) {
        return jdbc.query(GENRE_SQL + " WHERE id = :id", Map.of("id", id), (rs, i) -> mapGenre(rs)).stream().findFirst();
    }

    public boolean updateGenre(int id, boolean enabled) {
        return jdbc.update("UPDATE genre SET enabled = :enabled, updated_at = now() WHERE id = :id",
                new MapSqlParameterSource("id", id).addValue("enabled", enabled)) == 1;
    }

    // -------------------------------------------------------------- tracking

    /** Tracking rows of one store's categories; {@code store} null = every store. */
    public List<Tracking> trackings(String store) {
        Map<Long, List<TrackingCountry>> countries = new HashMap<>();
        jdbc.query("SELECT tracking_id, country_code, active FROM tracking_country ORDER BY country_code", Map.of(), rs -> {
            countries.computeIfAbsent(rs.getLong("tracking_id"), k -> new ArrayList<>())
                    .add(new TrackingCountry(rs.getString("country_code"), rs.getBoolean("active")));
        });
        return jdbc.query("""
                SELECT t.id, t.genre_id, g.name AS genre_name, t.chart_type, t.depth, t.interval_minutes,
                       t.all_countries, t.active,
                       (SELECT count(*) FROM v_tracking_target vt WHERE vt.tracking_id = t.id) AS target_charts
                FROM tracking t
                JOIN genre g ON g.id = t.genre_id
                WHERE CAST(:store AS text) IS NULL OR g.store = CAST(:store AS text)
                ORDER BY g.name, t.chart_type
                """, new MapSqlParameterSource("store", store), (rs, i) -> new Tracking(
                rs.getLong("id"),
                rs.getInt("genre_id"),
                rs.getString("genre_name"),
                rs.getString("chart_type"),
                rs.getInt("depth"),
                rs.getInt("interval_minutes"),
                rs.getBoolean("all_countries"),
                rs.getBoolean("active"),
                countries.getOrDefault(rs.getLong("id"), List.of()),
                rs.getInt("target_charts")));
    }

    public Optional<Tracking> tracking(long id) {
        return trackings(null).stream().filter(t -> t.id() == id).findFirst();
    }

    /** The new id, or empty when this category + chart type is already tracked. */
    public Optional<Long> insertTracking(int genreId, String chartType, int depth, int intervalMinutes,
                                         boolean allCountries, boolean active) {
        return jdbc.query("""
                INSERT INTO tracking (genre_id, chart_type, depth, interval_minutes, all_countries, active)
                VALUES (:genre, :type, :depth, :interval, :all, :active)
                ON CONFLICT (genre_id, chart_type) DO NOTHING
                RETURNING id
                """, new MapSqlParameterSource("genre", genreId).addValue("type", chartType).addValue("depth", depth)
                .addValue("interval", intervalMinutes).addValue("all", allCountries).addValue("active", active),
                (rs, i) -> rs.getLong("id")).stream().findFirst();
    }

    public boolean updateTracking(long id, Integer depth, Integer intervalMinutes, Boolean allCountries, Boolean active) {
        return jdbc.update("""
                UPDATE tracking
                SET depth = COALESCE(CAST(:depth AS integer), depth),
                    interval_minutes = COALESCE(CAST(:interval AS integer), interval_minutes),
                    all_countries = COALESCE(CAST(:all AS boolean), all_countries),
                    active = COALESCE(CAST(:active AS boolean), active),
                    updated_at = now()
                WHERE id = :id
                """, new MapSqlParameterSource("id", id).addValue("depth", depth).addValue("interval", intervalMinutes)
                .addValue("all", allCountries).addValue("active", active)) == 1;
    }

    /** Adds the country to the tracking row, or switches it on/off. */
    public void setTrackingCountry(long trackingId, String countryCode, boolean active) {
        jdbc.update("""
                INSERT INTO tracking_country (tracking_id, country_code, active) VALUES (:tracking, :country, :active)
                ON CONFLICT (tracking_id, country_code) DO UPDATE SET active = EXCLUDED.active
                """, new MapSqlParameterSource("tracking", trackingId).addValue("country", countryCode)
                .addValue("active", active));
    }

    // ---------------------------------------------------------------- status

    public List<ChartStatus> chartStatuses(String store) {
        return jdbc.query("""
                SELECT vc.chart_key, vc.country_code, vc.country_name, vc.genre_id, vc.genre_name, vc.chart_type,
                       vc.active, vc.interval_minutes, vc.last_attempt_at, vc.last_valid_snapshot_at,
                       ls.slot_start AS last_slot, ls.status AS last_status, ls.reasons AS last_reasons,
                       ls.entry_count AS last_entry_count,
                       (vc.active AND (vc.last_valid_snapshot_at IS NULL
                        OR vc.last_valid_snapshot_at < now() - make_interval(mins => 2 * vc.interval_minutes))) AS delayed,
                       (SELECT count(*) FROM snapshot s
                         WHERE s.chart_id = vc.id AND s.status = 'VALID' AND s.processed_at IS NULL) AS pending
                FROM v_chart vc
                LEFT JOIN LATERAL (
                    SELECT slot_start, status, reasons, entry_count FROM snapshot s
                    WHERE s.chart_id = vc.id ORDER BY slot_start DESC LIMIT 1
                ) ls ON true
                WHERE vc.store = :store
                ORDER BY vc.active DESC, vc.country_name, vc.genre_name, vc.chart_type
                """, Map.of("store", store), (rs, i) -> new ChartStatus(
                rs.getString("chart_key"),
                rs.getString("country_code"),
                rs.getString("country_name"),
                rs.getInt("genre_id"),
                rs.getString("genre_name"),
                rs.getString("chart_type"),
                rs.getBoolean("active"),
                rs.getInt("interval_minutes"),
                instant(rs, "last_attempt_at"),
                instant(rs, "last_valid_snapshot_at"),
                instant(rs, "last_slot"),
                rs.getString("last_status"),
                rs.getString("last_reasons"),
                (Integer) rs.getObject("last_entry_count"),
                rs.getBoolean("delayed"),
                rs.getInt("pending")));
    }

    public Collector collector(String store) {
        return jdbc.queryForObject("""
                SELECT (SELECT count(*) FROM v_tracking_target WHERE store = :store) AS target_charts,
                       (SELECT max(last_attempt_at) FROM v_chart WHERE store = :store) AS last_attempt_at,
                       (SELECT max(last_valid_snapshot_at) FROM v_chart WHERE store = :store) AS last_valid
                """, Map.of("store", store), (rs, i) -> new Collector(rs.getInt("target_charts"),
                instant(rs, "last_attempt_at"), instant(rs, "last_valid")));
    }

    public Events events(String store) {
        return jdbc.queryForObject("""
                SELECT (SELECT count(*) FROM snapshot s JOIN v_chart vc ON vc.id = s.chart_id
                         WHERE vc.store = :store AND s.status = 'VALID' AND s.processed_at IS NULL) AS pending,
                       (SELECT max(s.processed_at) FROM snapshot s JOIN v_chart vc ON vc.id = s.chart_id
                         WHERE vc.store = :store) AS last_processed
                """, Map.of("store", store), (rs, i) -> new Events(rs.getInt("pending"), instant(rs, "last_processed")));
    }

    /** A one-line health summary of a store, shown on the other store's Status page. */
    public StoreHealth health(String store) {
        return jdbc.queryForObject("""
                SELECT count(*) FILTER (WHERE vc.active) AS active_charts,
                       count(*) FILTER (WHERE vc.active AND (vc.last_valid_snapshot_at IS NULL
                           OR vc.last_valid_snapshot_at < now() - make_interval(mins => 2 * vc.interval_minutes))) AS delayed,
                       (SELECT count(*) FROM snapshot s JOIN v_chart c2 ON c2.id = s.chart_id
                         WHERE c2.store = :store AND s.status = 'FAILED'
                           AND s.collected_at > now() - interval '24 hours') AS failed_24h,
                       max(vc.last_valid_snapshot_at) AS last_valid
                FROM v_chart vc
                WHERE vc.store = :store
                """, Map.of("store", store), (rs, i) -> new StoreHealth(store, rs.getInt("active_charts"),
                rs.getInt("delayed"), rs.getInt("failed_24h"), instant(rs, "last_valid")));
    }

    private static Instant instant(ResultSet rs, String col) throws SQLException {
        Timestamp t = rs.getTimestamp(col);
        return t == null ? null : t.toInstant();
    }
}
