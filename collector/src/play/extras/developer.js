// Extra 4: a developer's catalogue ("More from this developer"), weekly by
// default, for the developers of the apps in scope. Google's developer id
// comes from the latest app() details. Apps in the catalogue get an app row
// and may be checked for pre-registration by the details job.

import { pool } from '../../db.js';
import { stripAppCard } from '../privacy.js';
import { isDue } from './schedule.js';
import { scopeApps } from './scope.js';
import { ensurePlayApps, failedRecently, insertRawExtra, lastAttempts } from './store.js';

/** Google's developer id of each app, from its newest successful details. */
async function developerIds(appIds) {
  if (appIds.length === 0) return new Map();
  const { rows } = await pool.query(
    `SELECT DISTINCT ON (app_id, country_code) app_id, country_code, body::jsonb ->> 'developerId' AS dev
     FROM raw_play_details
     WHERE app_id = ANY($1::bigint[]) AND error IS NULL AND body IS NOT NULL
     ORDER BY app_id, country_code, collected_at DESC`,
    [appIds],
  );
  return new Map(rows.filter((r) => r.dev).map((r) => [`${r.app_id}|${r.country_code}`, r.dev]));
}

export async function developerQueue(settings, now) {
  const { scopes, periodHours } = settings.extras.developer;
  const apps = await scopeApps(scopes, now);
  if (apps.length === 0) return [];
  const devs = await developerIds(apps.map((a) => a.app_id));
  const attempts = await lastAttempts('developer', 'term');
  const seen = new Set();
  const out = [];
  for (const a of apps) {
    const dev = devs.get(`${a.app_id}|${a.country_code}`);
    const key = `${dev}|${a.country_code}`;
    if (!dev || seen.has(key)) continue;
    seen.add(key);
    const at = attempts.get(key);
    if (isDue(at?.lastOk, now, periodHours) && !failedRecently(at, now)) {
      out.push({ app_id: a.app_id, country_code: a.country_code, developer_id: dev });
    }
  }
  return out;
}

export async function runDeveloper(item, client) {
  const response = await client.developer({ devId: item.developer_id, countryCode: item.country_code });
  const cards = response.ok ? JSON.parse(response.body).map(stripAppCard) : null;
  if (cards) await ensurePlayApps(cards.map((c) => c.appId));
  await insertRawExtra({
    kind: 'developer', appId: item.app_id, term: item.developer_id, countryCode: item.country_code, body: cards,
    error: response.ok ? null : response.error,
  });
  return response.ok;
}
