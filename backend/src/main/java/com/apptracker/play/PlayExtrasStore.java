package com.apptracker.play;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Component;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;

/**
 * The Play extras' settings ({@code setting} key {@code play_extras}), like
 * manage/RulesStore: a missing row means every extra is off; cached 15 seconds.
 * The collector reads the same row every pass.
 */
@Component
public class PlayExtrasStore {

    private static final Duration CACHE_FOR = Duration.ofSeconds(15);
    private static final Logger log = LoggerFactory.getLogger(PlayExtrasStore.class);
    private static final ObjectMapper JSON = new ObjectMapper();

    public record Saved(Map<String, Object> settings, Instant updatedAt) {
    }

    private final NamedParameterJdbcTemplate jdbc;
    private final Clock clock;
    private Saved cached;
    private Instant cachedAt;

    public PlayExtrasStore(NamedParameterJdbcTemplate jdbc, Clock clock) {
        this.jdbc = jdbc;
        this.clock = clock;
    }

    /** The settings in force, always complete (defaults filled in). */
    public synchronized Saved current() {
        Instant now = clock.instant();
        if (cached == null || now.isAfter(cachedAt.plus(CACHE_FOR))) {
            cached = read();
            cachedAt = now;
        }
        return cached;
    }

    private Saved read() {
        try {
            return jdbc.query("SELECT value::text AS value, updated_at FROM setting WHERE key = :key",
                    Map.of("key", PlayExtras.SETTING_KEY), (rs, i) -> {
                        Timestamp t = rs.getTimestamp("updated_at");
                        return new Saved(PlayExtras.normalize(parse(rs.getString("value"))), t == null ? null : t.toInstant());
                    }).stream().findFirst().orElse(new Saved(PlayExtras.defaults(), null));
        } catch (RuntimeException e) {
            log.warn("play extras: using defaults, every extra off ({})", e.getMessage());
            return new Saved(PlayExtras.defaults(), null);
        }
    }

    /** Saves valid settings (call PlayExtras.validate first); stores the full normalized shape. */
    public synchronized Saved save(Map<String, Object> settings) {
        Map<String, Object> full = PlayExtras.normalize(settings);
        try {
            jdbc.update("""
                    INSERT INTO setting (key, value, updated_at) VALUES (:key, CAST(:value AS jsonb), now())
                    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()
                    """, new MapSqlParameterSource("key", PlayExtras.SETTING_KEY).addValue("value", JSON.writeValueAsString(full)));
        } catch (JsonProcessingException e) {
            throw new IllegalStateException(e);
        }
        cached = null;
        return current();
    }

    private static Map<String, Object> parse(String json) {
        try {
            return JSON.readValue(json, new TypeReference<Map<String, Object>>() { });
        } catch (JsonProcessingException e) {
            throw new IllegalArgumentException("Unreadable play_extras: " + e.getOriginalMessage());
        }
    }
}
