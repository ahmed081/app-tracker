// Extras 1, 2 and 7 (pre-registration and launches, precise installs,
// business model): all three come from app(). One app() call serves every
// extra that wants the app; it goes to M11's raw_play_details, marked
// requested_by = 'extras', and the backend reads status, installs and
// business model from every details row (M11's included).

import { pool } from '../../db.js';
import { SOURCE } from '../client.js';
import { storableDetails } from '../details.js';
import { isDue } from './schedule.js';
import { discoveredApps, preregistrationWatchList, scopeApps } from './scope.js';
import { failedRecently, lastDetailsAttempts } from './store.js';

/**
 * Wanted app() calls, given each candidate's reasons and last attempts. Pure.
 * candidates: [{ app_id, store_app_id, country_code, periodHours, priority }]
 * (several per app when several extras want it: the shortest period wins).
 */
export function dueDetails(candidates, attempts, now) {
  const byKey = new Map();
  for (const c of candidates) {
    const key = `${c.app_id}|${c.country_code}`;
    const prev = byKey.get(key);
    if (!prev || c.periodHours < prev.periodHours
        || (c.periodHours === prev.periodHours && c.priority < prev.priority)) byKey.set(key, c);
  }
  return [...byKey.entries()]
    .filter(([key, c]) => {
      const a = attempts.get(key);
      return isDue(a?.lastOk, now, c.periodHours) && !failedRecently(a, now);
    })
    .map(([, c]) => c)
    .sort((x, y) => x.priority - y.priority || x.app_id - y.app_id);
}

/** The queue of app() calls for the enabled details extras. */
export async function detailsQueue(settings, now) {
  const { preregistration, installs, business } = settings.extras;
  const candidates = [];
  const add = (rows, periodHours, priority) => rows.forEach((r) => candidates.push({
    app_id: Number(r.app_id), store_app_id: r.store_app_id, country_code: r.country_code, periodHours,
    priority: priority + (r.best_rank ?? 999) / 1000,
  }));
  if (preregistration.enabled) {
    // Discovered apps are checked once (period 0 = now); the watch list daily, recent launches weekly.
    add(await discoveredApps(), 0, 0);
    for (const r of await preregistrationWatchList(now, preregistration.afterLaunchDays)) {
      add([r], r.upcoming ? preregistration.periodHours : preregistration.afterLaunchPeriodHours, 1);
    }
  }
  if (installs.enabled) add(await scopeApps(installs.scopes, now), installs.periodHours, 2);
  if (business.enabled) add(await scopeApps(business.scopes, now), business.periodHours, 3);
  if (candidates.length === 0) return [];
  // A discovered app (period 0) is due at once; isDue treats period 0 as "due when never fetched".
  return dueDetails(candidates, await lastDetailsAttempts(), now);
}

/** One app() call for the extras. Returns true on success. */
export async function runDetails(item, client) {
  const response = await client.details({ appId: item.store_app_id, countryCode: item.country_code });
  await pool.query(
    `INSERT INTO raw_play_details (app_id, country_code, collected_at, source, body, error, requested_by)
     VALUES ($1, $2, $3, $4, $5, $6, 'extras')`,
    [item.app_id, item.country_code, new Date(), SOURCE, storableDetails(response), response.ok ? null : response.error],
  );
  return response.ok;
}
