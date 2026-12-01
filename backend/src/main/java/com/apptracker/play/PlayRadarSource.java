package com.apptracker.play;

import com.apptracker.radar.RadarScorer.PlayFacts;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Component;

import java.time.LocalDate;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * The Google Play extras' facts the Radar needs (Milestone 11.1 §5): launches,
 * installs growth, similarity to the Top 25 and review surges, plus Google's
 * similar-app links for clusters. Used only for the Google Play Radar.
 */
@Component
public class PlayRadarSource {

    /** Similar links older than this are ignored (the lists are refreshed weekly by default). */
    static final int LINK_DAYS = 14;

    private final NamedParameterJdbcTemplate jdbc;
    private final PlayRepository repo;

    public PlayRadarSource(NamedParameterJdbcTemplate jdbc, PlayRepository repo) {
        this.jdbc = jdbc;
        this.repo = repo;
    }

    /** Play facts per app (apps without any extras data are left out: they get no Play reasons). */
    public Map<Long, PlayFacts> facts(String country, Collection<Long> appIds, Set<Long> top25, LocalDate periodStart,
                                      LocalDate today) {
        Map<Long, PlayFacts> out = new HashMap<>();
        if (appIds.isEmpty()) return out;
        MapSqlParameterSource p = new MapSqlParameterSource("country", country).addValue("apps", appIds)
                .addValue("weekAgo", today.minusDays(7)).addValue("twoWeeksAgo", today.minusDays(14))
                .addValue("top", top25.isEmpty() ? List.of(-1L) : top25).addValue("linkFrom", today.minusDays(LINK_DAYS));

        // Launches: from the daily status (pre-registration or early access ending).
        Set<Long> launched = new HashSet<>();
        repo.upcomingCandidates(country).forEach((app, days) -> {
            if (!appIds.contains(app)) return;
            LocalDate on = PlayAppEvents.launchedOn(days.stream()
                    .map(s -> new PlayAppEvents.StatusPoint(s.day(), s.preregister(), s.earlyAccess())).toList());
            if (on != null && !on.isBefore(periodStart)) launched.add(app);
        });

        Map<Long, Long[]> installs = new HashMap<>();
        jdbc.query("""
                SELECT app_id,
                       (array_agg(COALESCE(max_installs, min_installs) ORDER BY day DESC))[1] AS end_v,
                       (array_agg(COALESCE(max_installs, min_installs) ORDER BY day DESC) FILTER (WHERE day <= :weekAgo))[1] AS start_v
                FROM play_installs_day
                WHERE country_code = :country AND app_id IN (:apps) AND day >= :twoWeeksAgo
                GROUP BY app_id
                """, p, rs -> {
            installs.put(rs.getLong("app_id"), new Long[]{(Long) rs.getObject("start_v"), (Long) rs.getObject("end_v")});
        });

        Map<Long, Integer> similar = new HashMap<>();
        jdbc.query("""
                SELECT similar_app_id, count(DISTINCT app_id)::int AS n FROM play_similar
                WHERE country_code = :country AND similar_app_id IN (:apps) AND app_id IN (:top)
                  AND last_seen_at >= :linkFrom
                GROUP BY similar_app_id
                """, p, rs -> {
            similar.put(rs.getLong("similar_app_id"), rs.getInt("n"));
        });

        Map<Long, int[]> reviews = new HashMap<>();
        jdbc.query("""
                SELECT app_id,
                       COALESCE(sum(new_reviews) FILTER (WHERE day > :weekAgo), 0)::int AS last7,
                       COALESCE(sum(new_reviews) FILTER (WHERE day <= :weekAgo), 0)::int AS prev7
                FROM play_review_day
                WHERE country_code = :country AND app_id IN (:apps) AND day > :twoWeeksAgo
                GROUP BY app_id
                """, p, rs -> {
            reviews.put(rs.getLong("app_id"), new int[]{rs.getInt("last7"), rs.getInt("prev7")});
        });

        Set<Long> any = new HashSet<>(launched);
        any.addAll(installs.keySet());
        any.addAll(similar.keySet());
        any.addAll(reviews.keySet());
        for (long app : any) {
            Long[] i = installs.getOrDefault(app, new Long[]{null, null});
            int[] r = reviews.getOrDefault(app, new int[]{0, 0});
            out.put(app, new PlayFacts(launched.contains(app), i[0], i[1], similar.getOrDefault(app, 0), r[0], r[1]));
        }
        return out;
    }

    /** Google's similar-app links between the given apps, as "a|b" (either direction counts). */
    public Set<String> links(String country, Collection<Long> appIds, LocalDate today) {
        Set<String> out = new HashSet<>();
        if (appIds.isEmpty()) return out;
        jdbc.query("""
                SELECT app_id, similar_app_id FROM play_similar
                WHERE country_code = :country AND app_id IN (:apps) AND similar_app_id IN (:apps) AND last_seen_at >= :from
                """, new MapSqlParameterSource("country", country).addValue("apps", appIds)
                .addValue("from", today.minusDays(LINK_DAYS)), rs -> {
            out.add(rs.getLong("app_id") + "|" + rs.getLong("similar_app_id"));
        });
        return out;
    }
}
