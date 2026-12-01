// Which apps an extra looks at (Milestone 11.1 §1 "scope"), from the data
// already collected. Every query is Google Play only.

import { pool } from '../../db.js';

/** Days an app counts as a newcomer after its first appearance in a Play chart (cf. the Radar). */
export const NEWCOMER_DAYS = 14;
/** As the Radar: apps seen within 48 h of a chart's first reading were already there. */
export const WARM_UP_HOURS = 48;

/**
 * Apps in any of `scopes` ('top25', 'top100', 'followed', 'newcomers'), one
 * row per (app, country): { app_id, store_app_id, country_code, best_rank }.
 * best_rank is the best current rank in an active Play chart (999 when not ranked).
 * The watchlist table (backend) is read only for 'followed'.
 */
export async function scopeApps(scopes, now) {
  if (!scopes?.length) return [];
  const { rows } = await pool.query(
    `WITH latest AS (
       SELECT DISTINCT ON (s.chart_id) s.id, c.country_code
       FROM snapshot s
       JOIN chart c ON c.id = s.chart_id
       JOIN genre g ON g.id = c.genre_id
       WHERE g.store = 'play' AND c.active AND s.status = 'VALID'
       ORDER BY s.chart_id, s.slot_start DESC
     ),
     ranked AS (
       SELECT r.app_id, l.country_code, min(r.rank) AS best_rank
       FROM latest l JOIN ranking r ON r.snapshot_id = l.id
       GROUP BY r.app_id, l.country_code
     ),
     play_countries AS (
       SELECT country_code FROM store_country WHERE store = 'play' AND enabled
     ),
     followed AS (${scopes.includes('followed') ? `
       SELECT DISTINCT w.app_id, pc.country_code
       FROM watch w
       JOIN app a ON a.id = w.app_id AND a.store = 'play'
       CROSS JOIN play_countries pc
       WHERE w.active AND w.kind = 'APP'` : `
       SELECT NULL::bigint AS app_id, NULL::varchar AS country_code WHERE false`}
     ),
     chart_start AS (
       SELECT s.chart_id, min(s.slot_start) AS first_valid
       FROM snapshot s JOIN chart c ON c.id = s.chart_id JOIN genre g ON g.id = c.genre_id
       WHERE g.store = 'play' AND s.status = 'VALID'
       GROUP BY s.chart_id
     ),
     newcomers AS (
       SELECT r.app_id, c.country_code
       FROM ranking r
       JOIN chart c ON c.id = r.chart_id
       JOIN chart_start cs ON cs.chart_id = r.chart_id
       WHERE 'newcomers' = ANY($1::text[])
       GROUP BY r.app_id, c.country_code
       HAVING min(r.slot_start) >= $2::timestamptz - make_interval(days => $3)
          AND min(r.slot_start) > min(cs.first_valid) + make_interval(hours => $4)
     ),
     picked AS (
       SELECT app_id, country_code FROM ranked
        WHERE (best_rank <= 25 AND 'top25' = ANY($1::text[])) OR (best_rank <= 100 AND 'top100' = ANY($1::text[]))
       UNION SELECT app_id, country_code FROM followed
       UNION SELECT app_id, country_code FROM newcomers
     )
     SELECT p.app_id, a.store_app_id, p.country_code, COALESCE(rk.best_rank, 999) AS best_rank
     FROM picked p
     JOIN app a ON a.id = p.app_id AND a.store = 'play'
     LEFT JOIN ranked rk ON rk.app_id = p.app_id AND rk.country_code = p.country_code
     ORDER BY best_rank, p.app_id, p.country_code`,
    [scopes, now, NEWCOMER_DAYS, WARM_UP_HOURS],
  );
  return rows;
}

/**
 * The pre-registration watch list: apps whose latest status is pre-registration
 * or early access (`upcoming`), and apps that left it within `afterLaunchDays`.
 */
export async function preregistrationWatchList(now, afterLaunchDays) {
  const { rows } = await pool.query(
    `WITH latest AS (
       SELECT DISTINCT ON (app_id, country_code) app_id, country_code, preregister, early_access
       FROM play_app_status_day
       ORDER BY app_id, country_code, day DESC
     )
     SELECT l.app_id, a.store_app_id, l.country_code,
            (l.preregister IS TRUE OR l.early_access IS TRUE) AS upcoming
     FROM latest l
     JOIN app a ON a.id = l.app_id
     WHERE l.preregister IS TRUE OR l.early_access IS TRUE
        OR EXISTS (SELECT 1 FROM play_app_status_day p
                   WHERE p.app_id = l.app_id AND p.country_code = l.country_code
                     AND (p.preregister OR p.early_access)
                     AND p.day >= ($1::timestamptz)::date - $2::int)`,
    [now, afterLaunchDays],
  );
  return rows;
}

/**
 * Apps found through similar() or developer() that were never checked with
 * app() in that country: the way pre-registration games are discovered.
 */
export async function discoveredApps(limit = 200) {
  const { rows } = await pool.query(
    `SELECT DISTINCT x.app_id, a.store_app_id, x.country_code
     FROM (SELECT similar_app_id AS app_id, country_code FROM play_similar
           UNION SELECT app_id, country_code FROM play_developer_app) x
     JOIN app a ON a.id = x.app_id AND a.store = 'play'
     WHERE NOT EXISTS (SELECT 1 FROM raw_play_details d
                       WHERE d.app_id = x.app_id AND d.country_code = x.country_code)
     ORDER BY x.app_id
     LIMIT $1`,
    [limit],
  );
  return rows;
}

/** Enabled Google Play countries. */
export async function playCountries() {
  const { rows } = await pool.query(
    `SELECT country_code FROM store_country WHERE store = 'play' AND enabled ORDER BY country_code`);
  return rows.map((r) => r.country_code);
}
