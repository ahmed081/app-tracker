// The only module that knows the watchlist API's URLs (/api/watch).
// Reads go through the shared cache (useResource); writes through useMutation.
import { getJson, sendJson } from './http';
import type { FollowRequest, Watch, WatchlistResponse, WatchUpdate } from './watchTypes';
import type { Store } from '@/domain/stores';

const BASE = '/api/watch';

export const watchReads = {
  /** One store's watchlist. */
  watchlist: (p: { window: string; store: Store }, signal?: AbortSignal) =>
    getJson<WatchlistResponse>(BASE, { window: p.window, store: p.store }, signal),
  /** Every active watch of one store: one small list that all Follow buttons on a page share. */
  watchStatus: (p: { store: Store }, signal?: AbortSignal) => getJson<Watch[]>(`${BASE}/status`, { store: p.store }, signal),
};

export const watchWrites = {
  follow: (p: FollowRequest) => sendJson<Watch>('POST', BASE, p),
  updateWatch: (p: { id: number } & WatchUpdate) => {
    const { id, ...body } = p;
    return sendJson<Watch>('PUT', `${BASE}/${id}`, body);
  },
};

export type WatchWrites = typeof watchWrites;
