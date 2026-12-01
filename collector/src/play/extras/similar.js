// Extra 3: Google's "similar apps" for each app in scope (weekly by default).
// Similar apps get an app row (so links work) and may be checked for
// pre-registration by the details job.

import { stripAppCard } from '../privacy.js';
import { isDue } from './schedule.js';
import { scopeApps } from './scope.js';
import { ensurePlayApps, failedRecently, insertRawExtra, lastAttempts } from './store.js';

export async function similarQueue(settings, now) {
  const { scopes, periodHours } = settings.extras.similar;
  const apps = await scopeApps(scopes, now);
  if (apps.length === 0) return [];
  const attempts = await lastAttempts('similar', 'app_id');
  return apps.filter((a) => {
    const at = attempts.get(`${a.app_id}|${a.country_code}`);
    return isDue(at?.lastOk, now, periodHours) && !failedRecently(at, now);
  });
}

export async function runSimilar(item, client) {
  const response = await client.similar({ appId: item.store_app_id, countryCode: item.country_code });
  const cards = response.ok ? JSON.parse(response.body).map(stripAppCard) : null;
  if (cards) await ensurePlayApps(cards.map((c) => c.appId));
  await insertRawExtra({
    kind: 'similar', appId: item.app_id, countryCode: item.country_code, body: cards,
    error: response.ok ? null : response.error,
  });
  return response.ok;
}
