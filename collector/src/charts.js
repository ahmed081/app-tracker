// Turns the tracking configuration into `chart` rows, and finds charts due
// for collection. Switching something off only deactivates charts.

import { pool, withTransaction } from './db.js';
import { slotStart } from './slot.js';
import { config } from './config.js';

/** Make `chart` match v_tracking_target. Returns { activated, deactivated }. */
export async function syncCharts() {
  return withTransaction(async (db) => {
    const { rowCount: activated } = await db.query(
      `INSERT INTO chart (country_code, genre_id, chart_type, depth, interval_minutes, active)
       SELECT country_code, genre_id, chart_type, depth, interval_minutes, true
       FROM v_tracking_target
       ON CONFLICT (country_code, genre_id, chart_type) DO UPDATE
          SET depth = EXCLUDED.depth,
              interval_minutes = EXCLUDED.interval_minutes,
              active = true,
              updated_at = now()
          WHERE chart.active IS DISTINCT FROM true
             OR chart.depth <> EXCLUDED.depth
             OR chart.interval_minutes <> EXCLUDED.interval_minutes`,
    );
    const { rowCount: deactivated } = await db.query(
      `UPDATE chart c SET active = false, updated_at = now()
       WHERE c.active
         AND NOT EXISTS (
           SELECT 1 FROM v_tracking_target t
           WHERE t.country_code = c.country_code
             AND t.genre_id = c.genre_id
             AND t.chart_type = c.chart_type)`,
    );
    return { activated, deactivated };
  });
}

/** Number of FAILED snapshots at the start of `statuses` (newest first). */
export function failedInARow(statuses) {
  let n = 0;
  while (n < statuses.length && statuses[n] === 'FAILED') n += 1;
  return n;
}

/**
 * Minutes to wait after a chart's last attempt before trying again.
 * Apple: the scheduler's retry delay (5 min). Play: its own delay (15 min),
 * and one full interval once its last `backoffAfterFailedSlots` slots all failed.
 */
export function retryWaitMinutes({ store, failedSlots, intervalMinutes }, cfg = config) {
  if (store !== 'play') return cfg.scheduler.retryAfterMinutes;
  if (failedSlots >= cfg.play.backoffAfterFailedSlots) return Math.max(intervalMinutes, cfg.play.retryAfterMinutes);
  return cfg.play.retryAfterMinutes;
}

/**
 * Active charts whose current slot has no successful reading yet and whose
 * last attempt is older than their store's retry wait. Apple charts come
 * first, so a slow or failing Play never delays Apple. `store` filters.
 */
export async function dueCharts(now, { store = null, cfg = config } = {}) {
  const { rows } = await pool.query(
    `SELECT c.*, vc.chart_key, vc.store, g.code AS genre_code,
            ARRAY(SELECT s.status FROM snapshot s WHERE s.chart_id = c.id
                  ORDER BY s.slot_start DESC LIMIT 20) AS recent_statuses
     FROM chart c
     JOIN v_chart vc ON vc.id = c.id
     JOIN genre g ON g.id = c.genre_id
     WHERE c.active
       AND ($1::text IS NULL OR vc.store = $1)
     ORDER BY (vc.store <> 'apple'), c.id`,
    [store],
  );
  const due = [];
  for (const chart of rows) {
    const wait = retryWaitMinutes({
      store: chart.store,
      failedSlots: failedInARow(chart.recent_statuses),
      intervalMinutes: chart.interval_minutes,
    }, cfg);
    // Same rule as before for Apple: due only if last_attempt_at < now - wait.
    if (chart.last_attempt_at && chart.last_attempt_at.getTime() >= now.getTime() - wait * 60_000) continue;
    const slot = slotStart(now, chart.interval_minutes);
    const { rows: done } = await pool.query(
      `SELECT 1 FROM raw_reading WHERE chart_id = $1 AND slot_start = $2 AND error IS NULL`,
      [chart.id, slot],
    );
    if (done.length === 0) due.push({ ...chart, slot });
  }
  return due;
}

/** Find a chart by "country:genreId:chartType", e.g. "ph:7006:TOP_FREE". */
export async function findChartBySpec(spec) {
  const [countryCode, genreId, chartType] = String(spec).split(':');
  const { rows } = await pool.query(
    `SELECT c.*, vc.chart_key, vc.store, g.code AS genre_code
     FROM chart c JOIN v_chart vc ON vc.id = c.id JOIN genre g ON g.id = c.genre_id
     WHERE c.country_code = $1 AND c.genre_id = $2 AND c.chart_type = $3`,
    [countryCode?.toLowerCase(), Number(genreId), chartType?.toUpperCase()],
  );
  return rows[0] ?? null;
}
