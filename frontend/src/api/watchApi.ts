// The only module that knows the watchlist API's URLs (/api/watch).
// Reads go through the shared cache (useResource); writes through useMutation.
import { getJson, sendJson } from './http';
import type {
  AlertCount, AlertPreview, AlertPreset, AlertsResponse, FollowRequest, Watch, WatchlistResponse, WatchUpdate,
} from './watchTypes';
import type { Store } from '@/domain/stores';

const BASE = '/api/watch';
const ALERTS = '/api/alerts';

export const watchReads = {
  /** One store's watchlist. */
  watchlist: (p: { window: string; store: Store }, signal?: AbortSignal) =>
    getJson<WatchlistResponse>(BASE, { window: p.window, store: p.store }, signal),
  /** Every active watch of one store: one small list that all Follow buttons on a page share. */
  watchStatus: (p: { store: Store }, signal?: AbortSignal) => getJson<Watch[]>(`${BASE}/status`, { store: p.store }, signal),
  /** One page of a store's alerts, newest first; before = the previous page's next. */
  alerts: (p: { store: Store; window: string; chart?: string; type?: string; app?: string; developer?: string; before?: string },
    signal?: AbortSignal) => getJson<AlertsResponse>(ALERTS, {
    store: p.store, window: p.window, chart: p.chart, type: p.type, app: p.app, developer: p.developer, before: p.before,
  }, signal),
  alertCount: (p: { store: Store }, signal?: AbortSignal) => getJson<AlertCount>(`${ALERTS}/count`, { store: p.store }, signal),
  /** A draft rule's alerts over the last 7 days, for the rule editor. */
  alertPreview: (p: { watchId: number; preset: AlertPreset; eventTypes?: string; minPlaces?: number; tiers?: string },
    signal?: AbortSignal) => getJson<AlertPreview>(`${ALERTS}/preview`, {
    watchId: p.watchId, preset: p.preset, eventTypes: p.eventTypes, minPlaces: p.minPlaces, tiers: p.tiers,
  }, signal),
};

export const watchWrites = {
  follow: (p: FollowRequest) => sendJson<Watch>('POST', BASE, p),
  updateWatch: (p: { id: number } & WatchUpdate) => {
    const { id, ...body } = p;
    return sendJson<Watch>('PUT', `${BASE}/${id}`, body);
  },
  /** Sets the store's "last seen" to now. */
  markAlertsSeen: (p: { store: Store }) => sendJson<AlertCount>('POST', `${ALERTS}/seen`, p),
};

export type WatchWrites = typeof watchWrites;
