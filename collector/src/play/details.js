// Play has no lookup API: app details (release date, version, installs,
// ratings...) come from one app() call per app. After VALID Play readings,
// apps without fresh details are queued and fetched a few per pass, capped
// per hour, so charts always come first. Results go to raw_play_details,
// without personal data (M11.1 §6, see privacy.js); the backend turns them
// into app details and ratings.

import { pool } from '../db.js';
import { config } from '../config.js';
import { SOURCE } from './client.js';
import { stripDetails } from './privacy.js';

/** The body to store: the library's JSON without personal fields. */
export function storableDetails(response) {
  return response.ok ? JSON.stringify(stripDetails(JSON.parse(response.body))) : null;
}

/**
 * How many details to fetch in this pass: at most `perPass`, and never more
 * than `perHour` within any hour. Pure function.
 */
export function detailsBudget(fetchedLastHour, { perHour, perPass }) {
  return Math.max(0, Math.min(perPass, perHour - fetchedLastHour));
}

/**
 * Apps ranked in the latest VALID reading of an active Play chart whose
 * details are missing, or older than 24 h (best rank in the top 25) or 7 days.
 * Apps whose last attempt failed are left alone for 6 hours.
 * Never-fetched apps first, then by best rank.
 */
export async function playDetailsQueue(now, limit) {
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
     )
     SELECT rk.app_id, a.store_app_id, rk.country_code, rk.best_rank, ok.last_ok
     FROM ranked rk
     JOIN app a ON a.id = rk.app_id
     LEFT JOIN LATERAL (
       SELECT max(collected_at) FILTER (WHERE error IS NULL)     AS last_ok,
              max(collected_at) FILTER (WHERE error IS NOT NULL) AS last_error
       FROM raw_play_details d
       WHERE d.app_id = rk.app_id AND d.country_code = rk.country_code
     ) ok ON true
     WHERE (ok.last_ok IS NULL
            OR ok.last_ok < $1::timestamptz - CASE WHEN rk.best_rank <= 25
                                                   THEN interval '24 hours' ELSE interval '7 days' END)
       AND (ok.last_error IS NULL OR ok.last_error < $1::timestamptz - interval '6 hours'
            OR ok.last_error < ok.last_ok)
     ORDER BY (ok.last_ok IS NOT NULL), rk.best_rank, rk.app_id
     LIMIT $2`,
    [now, limit],
  );
  return rows;
}

/**
 * Fetch the next details within the budget. `play` is a Play client, or a
 * function returning one (so no client is created when there is nothing to do).
 */
export async function collectPlayDetails({ play, now = new Date(), log = console.log, cfg = config }) {
  const { rows: [{ n }] } = await pool.query(
    // M11.1's extras have their own budget (requested_by = 'extras').
    `SELECT count(*)::int AS n FROM raw_play_details
     WHERE collected_at > $1::timestamptz - interval '1 hour' AND requested_by IS NULL`,
    [now],
  );
  const budget = detailsBudget(n, { perHour: cfg.play.detailsPerHour, perPass: cfg.play.detailsPerPass });
  if (budget === 0) return { fetched: 0, failed: 0 };

  const queue = await playDetailsQueue(now, budget);
  if (queue.length === 0) return { fetched: 0, failed: 0 };
  const client = typeof play === 'function' ? play() : play;

  let failed = 0;
  for (const item of queue) {
    const response = await client.details({ appId: item.store_app_id, countryCode: item.country_code });
    await pool.query(
      `INSERT INTO raw_play_details (app_id, country_code, collected_at, source, body, error)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [item.app_id, item.country_code, new Date(), SOURCE, storableDetails(response),
       response.ok ? null : response.error],
    );
    if (!response.ok) failed += 1;
  }
  log(`play details: ${queue.length - failed} fetched, ${failed} failed`);
  return { fetched: queue.length - failed, failed };
}
