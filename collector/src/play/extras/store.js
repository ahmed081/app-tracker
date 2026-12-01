// Storage shared by the Play extras' jobs: raw rows, app rows for apps found
// in lists, and the last attempts used for due times and pauses.

import { pool } from '../../db.js';
import { SOURCE } from '../client.js';

/** One raw_play_extra row. `body` is an object (already stripped) or null. */
export async function insertRawExtra({ kind, appId = null, term = null, countryCode, requests = 1, body, error }) {
  await pool.query(
    `INSERT INTO raw_play_extra (kind, app_id, term, country_code, collected_at, source, requests, body, error)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [kind, appId, term, countryCode, new Date(), SOURCE, requests,
     body == null ? null : JSON.stringify(body), error ?? null],
  );
}

/**
 * App rows for Play apps seen in a list (similar, developer), so links can
 * point at them. Existing rows are left as they are. Returns package → app id.
 */
export async function ensurePlayApps(packageNames, now = new Date()) {
  const ids = [...new Set(packageNames.filter((p) => typeof p === 'string' && p.length > 0))];
  if (ids.length === 0) return new Map();
  await pool.query(
    `INSERT INTO app (store, store_app_id, apple_app_id, first_seen_at, last_seen_at)
     SELECT 'play', p, NULL, $2, $2 FROM unnest($1::text[]) AS p
     ON CONFLICT (store, store_app_id) DO NOTHING`,
    [ids, now],
  );
  const { rows } = await pool.query(
    `SELECT id, store_app_id FROM app WHERE store = 'play' AND store_app_id = ANY($1::text[])`, [ids]);
  return new Map(rows.map((r) => [r.store_app_id, Number(r.id)]));
}

/**
 * Last success and last failure per key of one extra kind, for due times.
 * `keyColumn` is 'app_id' or 'term'. Returns Map "key|country" → { lastOk, lastError }.
 */
export async function lastAttempts(kind, keyColumn) {
  const { rows } = await pool.query(
    `SELECT ${keyColumn === 'term' ? 'term' : 'app_id'}::text AS key, country_code,
            max(collected_at) FILTER (WHERE error IS NULL)     AS last_ok,
            max(collected_at) FILTER (WHERE error IS NOT NULL) AS last_error
     FROM raw_play_extra WHERE kind = $1
     GROUP BY 1, 2`,
    [kind],
  );
  return new Map(rows.map((r) => [`${r.key}|${r.country_code}`, { lastOk: r.last_ok, lastError: r.last_error }]));
}

/** Last details attempts (any requester) per "appId|country". */
export async function lastDetailsAttempts() {
  const { rows } = await pool.query(
    `SELECT app_id::text AS key, country_code,
            max(collected_at) FILTER (WHERE error IS NULL)     AS last_ok,
            max(collected_at) FILTER (WHERE error IS NOT NULL) AS last_error
     FROM raw_play_details GROUP BY 1, 2`);
  return new Map(rows.map((r) => [`${r.key}|${r.country_code}`, { lastOk: r.last_ok, lastError: r.last_error }]));
}

/** An item whose last attempt failed is left alone for this long (like M11's details). */
export const RETRY_ERROR_AFTER_HOURS = 6;

/** True when the last attempt failed less than RETRY_ERROR_AFTER_HOURS ago. Pure. */
export function failedRecently(attempt, now) {
  if (!attempt?.lastError) return false;
  const lastError = new Date(attempt.lastError).getTime();
  if (attempt.lastOk && new Date(attempt.lastOk).getTime() > lastError) return false;
  return lastError > now.getTime() - RETRY_ERROR_AFTER_HOURS * 3_600_000;
}

/** Requests the extras made in the hour before `now`. */
export async function extrasRequestsLastHour(now) {
  const { rows: [r] } = await pool.query(
    `SELECT (SELECT COALESCE(sum(requests), 0) FROM raw_play_extra
              WHERE collected_at > $1::timestamptz - interval '1 hour')
          + (SELECT count(*) FROM raw_play_details
              WHERE requested_by = 'extras' AND collected_at > $1::timestamptz - interval '1 hour') AS n`,
    [now],
  );
  return Number(r.n);
}

/** The newest attempts of each extra group, newest first: { details: [...], similar: [...], ... }. */
export async function recentAttempts(limit = 3) {
  const { rows } = await pool.query(
    `SELECT grp, collected_at, ok FROM (
       SELECT kind AS grp, collected_at, error IS NULL AS ok,
              row_number() OVER (PARTITION BY kind ORDER BY collected_at DESC, id DESC) AS n
       FROM raw_play_extra
       UNION ALL
       SELECT 'details', collected_at, error IS NULL,
              row_number() OVER (ORDER BY collected_at DESC, id DESC)
       FROM raw_play_details WHERE requested_by = 'extras'
     ) x WHERE n <= $1
     ORDER BY grp, collected_at DESC`,
    [limit],
  );
  const out = {};
  for (const r of rows) (out[r.grp] ??= []).push({ at: r.collected_at, ok: r.ok });
  return out;
}
