// The ONLY place that calls google-play-scraper. Unofficial: it reads Google
// Play's public pages, so it can break whenever Google changes them.
// Every call returns a response object and never throws, like the Apple
// HTTP client: { ok, status, contentType, body, error, attempts }.
// Calls are spaced by their own throttle (default 1 every 2 s + jitter).

import gplay from 'google-play-scraper';
import { config } from '../config.js';
import { sleep } from '../apple/http.js';

/** Exact library version. Must match package.json (a test checks it). */
export const PLAY_SCRAPER_VERSION = '10.1.4';
export const SOURCE = `google-play-scraper@${PLAY_SCRAPER_VERSION}`;

/** Our chart types → the library's collections. */
export const PLAY_COLLECTIONS = {
  TOP_FREE: 'TOP_FREE',
  TOP_PAID: 'TOP_PAID',
  TOP_GROSSING: 'GROSSING',
};

/** A readable description of a list request, stored as raw_reading.url. */
export function describeList({ chartType, category, countryCode, depth }) {
  const collection = PLAY_COLLECTIONS[chartType];
  if (!collection) throw new Error(`Unknown chart type: ${chartType}`);
  const num = Math.min(Math.max(Number(depth) || 200, 1), 200);
  return { collection, num, url: `play:list?collection=${collection}&category=${category}&country=${countryCode}&num=${num}` };
}

export function createPlayClient({
  lib = gplay,
  sleepImpl = sleep,
  minIntervalMs = config.play.minIntervalMs,
  jitterMaxMs = config.play.jitterMaxMs,
  timeoutMs = config.play.timeoutMs,
  userAgent = config.userAgent,
  lang = config.play.lang,
  random = Math.random,
} = {}) {
  let lastRequestAt = 0;

  async function throttle() {
    const wait = lastRequestAt + minIntervalMs + random() * jitterMaxMs - Date.now();
    if (wait > 0) await sleepImpl(wait);
    lastRequestAt = Date.now();
  }

  async function call(fn) {
    await throttle();
    try {
      const result = await Promise.race([
        fn(),
        new Promise((_, reject) => setTimeout(() => reject(new Error(`timeout after ${timeoutMs} ms`)), timeoutMs).unref()),
      ]);
      return { ok: true, status: null, contentType: 'application/json', body: JSON.stringify(result), error: null, attempts: 1 };
    } catch (err) {
      // The library throws on HTTP errors, on shape changes and on an empty chart.
      const status = Number.isInteger(err?.status) ? err.status : null;
      const message = String(err?.message || err).slice(0, 500);
      return { ok: false, status, contentType: null, body: null, error: `play: ${message}`, attempts: 1 };
    }
  }

  /** One chart. `category` is the Play code, e.g. GAME_CASINO. */
  function list({ chartType, category, countryCode, depth }) {
    const { collection, num } = describeList({ chartType, category, countryCode, depth });
    return call(() => lib.list({
      collection, category, country: countryCode, lang, num,
      // list() sends its own Content-Type; requestOptions replaces the whole headers object.
      requestOptions: { headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8', 'User-Agent': userAgent } },
    }));
  }

  /** Details of one app (package name) as shown in one country. */
  function details({ appId, countryCode }) {
    return call(() => lib.app({
      appId, country: countryCode, lang,
      requestOptions: { headers: { 'User-Agent': userAgent } },
    }));
  }

  const headers = () => ({ headers: { 'User-Agent': userAgent } });
  // reviews() and suggest() POST a form, like list(): keep their Content-Type.
  const postHeaders = () => ({ headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8', 'User-Agent': userAgent } });

  /** Google's "similar apps" for one app (M11.1, extra 3). */
  function similar({ appId, countryCode }) {
    return call(() => lib.similar({ appId, country: countryCode, lang, requestOptions: headers() }));
  }

  /** A developer's catalogue (M11.1, extra 4). `devId` comes from app().developerId. */
  function developer({ devId, countryCode, num = 60 }) {
    return call(() => lib.developer({ devId, country: countryCode, lang, num, requestOptions: headers() }));
  }

  /** One page of reviews, newest first (M11.1, extra 5). */
  function reviews({ appId, countryCode, num = 100, nextPaginationToken = null }) {
    return call(() => lib.reviews({
      appId, country: countryCode, lang, num, paginate: true, nextPaginationToken,
      sort: lib.sort?.NEWEST ?? 2, requestOptions: postHeaders(),
    }));
  }

  /** Search suggestions for a term (M11.1, extra 6). */
  function suggest({ term, countryCode }) {
    return call(() => lib.suggest({ term, country: countryCode, lang, requestOptions: postHeaders() }));
  }

  return { list, details, similar, developer, reviews, suggest };
}
