// Development-only: the Google Play part of the fake API is a mirror of the
// recorded App Store fixtures. A Play request is translated to the Apple
// fixtures (package name → Apple id, category 9000xx → 70xx), and the answer is
// translated back, with the fields of Milestone 11 (store, storeAppId,
// installsMin). The two parts stay independent: different ids, chart keys,
// settings, watches and dismissals.
type Json = Record<string, any>;
export type Store = 'apple' | 'play';

const PLAY_PREFIX = 'com.rankline.mock.app';
const PLAY_GENRE_OFFSET = 900000 - 7000;   // 7006 Casino ↔ 900006 GAME_CASINO

export const playId = (appleId: string) => `${PLAY_PREFIX}${appleId}`;
export const appleIdOf = (id: string) => (id.startsWith(PLAY_PREFIX) ? id.slice(PLAY_PREFIX.length) : id);
export const storeOfAppId = (id: string): Store => (/^\d+$/.test(id) ? 'apple' : 'play');

const APPLE_KEY = /^([a-z]{2})\/(70\d\d)\/(top-[a-z]+)$/;
const PLAY_KEY = /^([a-z]{2})\/(900\d\d\d)\/(top-[a-z]+)$/;

/** "ph/900006/top-free" → "ph/7006/top-free"; anything else unchanged. */
export function toAppleKey(key: string): string {
  const m = key.match(PLAY_KEY);
  return m ? `${m[1]}/${Number(m[2]) - PLAY_GENRE_OFFSET}/${m[3]}` : key;
}

function toPlayKey(key: string): string {
  const m = key.match(APPLE_KEY);
  return m ? `${m[1]}/${Number(m[2]) + PLAY_GENRE_OFFSET}/${m[3]}` : key;
}

/** The store of a request, as the backend decides it. */
export function requestStore(path: string, qs: URLSearchParams, body: Json): Store {
  const app = path.match(/^\/api\/apps\/([^/]+)/);
  if (app) return storeOfAppId(decodeURIComponent(app[1]!));
  const chart = path.match(/^\/api\/charts\/[a-z]{2}\/(\d+)\//);
  if (chart) return Number(chart[1]) >= 900000 ? 'play' : 'apple';
  const watch = path.match(/^\/api\/watch\/(\d+)$/);
  if (watch) return Number(watch[1]) >= 1000 ? 'play' : 'apple';   // the watch mock numbers Play watches from 1000
  if (typeof body.storeAppId === 'string') return storeOfAppId(body.storeAppId);
  return qs.get('store') === 'play' ? 'play' : 'apple';
}

/** A Play request in the Apple fixtures' terms. */
export function toAppleRequest(path: string, qs: URLSearchParams, body: Json): { path: string; qs: URLSearchParams; body: Json } {
  const p = path
    .replace(/^\/api\/apps\/([^/]+)/, (_, id: string) => `/api/apps/${appleIdOf(decodeURIComponent(id))}`)
    .replace(/\/(900\d\d\d)(?=\/|$)/, (_, g: string) => `/${Number(g) - PLAY_GENRE_OFFSET}`);
  const q = new URLSearchParams(qs);
  for (const k of ['chart', 'chartKey']) if (q.get(k)) q.set(k, toAppleKey(q.get(k)!));
  if (q.get('genre') && Number(q.get('genre')) >= 900000) q.set('genre', String(Number(q.get('genre')) - PLAY_GENRE_OFFSET));
  if (q.get('q')) q.set('q', appleIdOf(q.get('q')!));
  const b: Json = { ...body };
  if (typeof b.chartKey === 'string') b.chartKey = toAppleKey(b.chartKey);
  if (typeof b.storeAppId === 'string') b.appleAppId = appleIdOf(b.storeAppId);
  return { path: p, qs: q, body: b };
}

/** Rough installs floor from the rating count, on Google Play's steps (1K+, 5K+, 10K+ ...). */
function installsFloor(ratings: number | null | undefined): number | null {
  if (ratings == null) return null;
  const guess = ratings * 40;
  let floor = 1000;
  for (const step of [5e3, 1e4, 5e4, 1e5, 5e5, 1e6, 5e6, 1e7, 5e7]) if (guess >= step) floor = step;
  return floor;
}

/**
 * Adds the fields of Milestone 11 to an Apple-shaped answer, and for Google Play
 * also swaps ids, chart keys, category ids and store links.
 */
export function asStore(value: unknown, store: Store, appId: string | null = null): unknown {
  const play = store === 'play';
  if (typeof value === 'string') return play ? toPlayKey(value) : value;
  if (Array.isArray(value)) return value.map((v) => asStore(v, store, appId));
  if (!value || typeof value !== 'object') return value;
  const o = value as Json;
  const own = 'appleAppId' in o ? (o.appleAppId as string | null) : appId;
  const out: Json = {};
  for (const [k, v] of Object.entries(o)) {
    if (k === 'genreId' && play && typeof v === 'number' && v >= 7000 && v < 7100) out[k] = v + PLAY_GENRE_OFFSET;
    else out[k] = asStore(v, store, own);
  }
  if ('appleAppId' in o) {
    const id = o.appleAppId as string | null;
    out.store = store;
    out.storeAppId = id == null ? null : play ? playId(id) : id;
    if (play) out.appleAppId = null;
    if (play && 'bundleId' in o) out.bundleId = out.storeAppId;
  }
  if ('chartType' in o && 'key' in o) out.store = store;
  if ('storeUrl' in o) {
    out.installsMin = play ? installsFloor(o.ratingCount) : null;
    if (play && own) out.storeUrl = `https://play.google.com/store/apps/details?id=${playId(own)}`;
  }
  return out;
}
