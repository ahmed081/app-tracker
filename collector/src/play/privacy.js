// Milestone 11.1 §6: personal data never reaches the database, not even the
// raw archive. These functions run on every Google Play response before it
// is stored. Storing a stripped body is the accepted exception to "exactly
// as received". Pure functions.

/**
 * app() fields that identify a person or a company's legal contact. The
 * developer's name, id and website are kept. `comments` (review snippets) go
 * too: reviews come only through reviews(), stripped below.
 */
export const DETAIL_FIELDS_REMOVED = [
  'developerEmail', 'developerAddress', 'developerLegalName', 'developerLegalEmail',
  'developerLegalAddress', 'developerLegalPhoneNumber', 'comments',
];

/** A copy of an app() result without the personal fields (and any other developerLegal* field). */
export function stripDetails(details) {
  if (!details || typeof details !== 'object') return details;
  const out = {};
  for (const [key, value] of Object.entries(details)) {
    if (DETAIL_FIELDS_REMOVED.includes(key) || key.startsWith('developerLegal')) continue;
    out[key] = value;
  }
  return out;
}

/**
 * One review, reduced to what M11.1 keeps: text, score, date, version,
 * thumbs-up and whether the developer replied. Never the author's name,
 * image or the review's link (it identifies the author); not the reply's
 * text either (it often names the author).
 */
export function stripReview(r) {
  return {
    id: r?.id ?? null,
    date: r?.date ?? null,
    score: Number.isFinite(r?.score) ? r.score : null,
    text: typeof r?.text === 'string' ? r.text : null,
    version: r?.version ?? null,
    thumbsUp: Number.isFinite(r?.thumbsUp) ? r.thumbsUp : 0,
    replied: Boolean(r?.replyText || r?.replyDate),
    replyDate: r?.replyDate ?? null,
  };
}

/** A reviews() page ({ data, nextPaginationToken }) or a list, stripped. */
export function stripReviews(reviews) {
  const list = Array.isArray(reviews) ? reviews : reviews?.data ?? [];
  return list.map(stripReview);
}

/**
 * similar() and developer() list items: app cards (id, title, developer
 * name, icon, url of the app page). Nothing personal; keep the fields used.
 */
export function stripAppCard(a) {
  return {
    appId: a?.appId ?? null,
    title: a?.title ?? null,
    developer: a?.developer ?? null,
    developerId: a?.developerId ?? null,
    icon: a?.icon ?? null,
    free: a?.free ?? null,
    price: a?.price ?? null,
    currency: a?.currency ?? null,
    score: a?.score ?? null,
  };
}
