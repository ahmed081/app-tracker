// The ONLY place that knows the shape of google-play-scraper's list() output.
// It returns the same normalized entries as the Apple parser (apple/feed.js),
// so validation and ingest are shared.

/** Package names: letters, digits and _, in at least two dot-separated parts. */
export const PACKAGE_NAME = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+$/;

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/** Play text comes as HTML ("<br>", "&amp;", "&#39;"): turn it into plain text. */
export function textFromHtml(value) {
  if (typeof value !== 'string') return null;
  const text = value
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>\s*/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&([a-z]+);/gi, (m, name) => ENTITIES[name.toLowerCase()] ?? m)
    .replace(/[ \t]+\n/g, '\n')
    .trim();
  return text === '' ? null : text;
}

const str = (v) => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);

/** The store page in the chart's country. */
function storeUrlFor(appId, url, countryCode) {
  const base = str(url) ?? (appId ? `https://play.google.com/store/apps/details?id=${appId}` : null);
  if (!base || !countryCode || /[?&]gl=/.test(base)) return base;
  return `${base}${base.includes('?') ? '&' : '?'}gl=${countryCode}`;
}

function normalizeEntry(item, index, countryCode) {
  const appId = str(item?.appId);
  const developerName = str(item?.developer);
  const price = Number(item?.price);
  return {
    rank: index + 1,
    storeAppId: appId,
    appleAppId: null,
    bundleId: appId,                       // the package name is the bundle id
    name: str(item?.title),
    title: str(item?.title),
    summary: textFromHtml(item?.summary),
    priceAmount: Number.isFinite(price) ? price : null,
    currency: str(item?.currency),
    categoryId: null,                      // not in the list; comes with the details
    categoryName: null,
    rights: null,
    iconUrl: str(item?.icon),
    previewUrl: null,
    storeUrl: storeUrlFor(appId, item?.url, countryCode),
    releaseDate: null,                     // not in the list; comes with the details
    // The list has no developer id, only the name: the name is the identity.
    developer: developerName
      ? { storeDeveloperId: developerName, appleDeveloperId: null, name: developerName, url: null }
      : null,
  };
}

/**
 * Parse a stored list() body (JSON text). Never throws.
 * Returns { ok, error, feedUpdatedAt, entries } like parseFeed().
 */
export function parsePlayList(body, { countryCode = null } = {}) {
  if (body === null || body === undefined || body === '') {
    return { ok: false, error: 'empty body', feedUpdatedAt: null, entries: [] };
  }
  let json;
  try {
    json = JSON.parse(body);
  } catch (err) {
    return { ok: false, error: `unparsable body: ${err.message}`, feedUpdatedAt: null, entries: [] };
  }
  if (!Array.isArray(json)) {
    return { ok: false, error: 'unexpected_shape:not_a_list', feedUpdatedAt: null, entries: [] };
  }
  if (json.some((item) => !item || typeof item !== 'object')) {
    return { ok: false, error: 'unexpected_shape:entry_not_an_object', feedUpdatedAt: null, entries: [] };
  }
  // Play gives no "updated" time for a chart.
  return { ok: true, error: null, feedUpdatedAt: null, entries: json.map((item, i) => normalizeEntry(item, i, countryCode)) };
}
