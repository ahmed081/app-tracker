// Extra 5: review activity. Per app in scope, the newest review pages until
// a review already stored (capped per app and run). Reviews are stripped of
// every user detail before storage (privacy.js). The library is asked in the
// collector's language (PLAY_LANG, English): a sample, not every review.

import { pool } from '../../db.js';
import { stripReviews } from '../privacy.js';
import { fetchNewReviews, isDue } from './schedule.js';
import { scopeApps } from './scope.js';
import { failedRecently, insertRawExtra, lastAttempts } from './store.js';

export async function reviewsQueue(settings, now) {
  const { scopes, periodHours } = settings.extras.reviews;
  const apps = await scopeApps(scopes, now);
  if (apps.length === 0) return [];
  const attempts = await lastAttempts('reviews', 'app_id');
  return apps.filter((a) => {
    const at = attempts.get(`${a.app_id}|${a.country_code}`);
    return isDue(at?.lastOk, now, periodHours) && !failedRecently(at, now);
  });
}

/** Review ids already stored for an app: processed texts, plus the newest raw rows not processed yet. */
export async function knownReviewIds(appId, countryCode) {
  const { rows } = await pool.query(
    `SELECT review_id AS id FROM (
       SELECT review_id FROM play_review_text
       WHERE app_id = $1 AND country_code = $2 ORDER BY date DESC LIMIT 1000) t
     UNION
     SELECT jsonb_array_elements(body::jsonb -> 'reviews') ->> 'id'
     FROM raw_play_extra
     WHERE kind = 'reviews' AND app_id = $1 AND country_code = $2 AND error IS NULL AND processed_at IS NULL`,
    [appId, countryCode],
  );
  return new Set(rows.map((r) => r.id).filter(Boolean));
}

export async function runReviews(item, client, settings) {
  const known = await knownReviewIds(item.app_id, item.country_code);
  const result = await fetchNewReviews(
    (token) => client.reviews({ appId: item.store_app_id, countryCode: item.country_code, nextPaginationToken: token }),
    known, settings.extras.reviews.maxPages);
  await insertRawExtra({
    kind: 'reviews', appId: item.app_id, countryCode: item.country_code, requests: result.pages,
    body: result.ok ? { reviews: stripReviews(result.reviews), pages: result.pages } : null,
    error: result.ok ? null : result.error,
  });
  return result.ok;
}
