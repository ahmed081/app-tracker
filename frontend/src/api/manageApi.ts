// The only module that knows the Settings API's URLs (/api/manage).
// Reads go through the shared cache (useResource); writes through useMutation.
import { getJson, sendJson } from './http';
import type {
  CategoryUpdate, CountryCreate, EventRules, ManagedCountry, ManagedGenre, MetadataRunSummary, RebuildState,
  RulesResponse, StatusResponse, Tracking,
} from './manageTypes';
import type { Store } from '@/domain/stores';

const BASE = '/api/manage';
type NoParams = Record<string, never>;
/** Every Settings list is one store's (Milestone 11). */
type InStore = { store: Store };
const q = (p: InStore) => `?store=${p.store}`;

export const manageReads = {
  manageCountries: (p: InStore, signal?: AbortSignal) => getJson<ManagedCountry[]>(`${BASE}/countries`, p, signal),
  manageGenres: (p: InStore, signal?: AbortSignal) => getJson<ManagedGenre[]>(`${BASE}/genres`, p, signal),
  manageTracking: (p: InStore, signal?: AbortSignal) => getJson<Tracking[]>(`${BASE}/tracking`, p, signal),
  manageRules: (p: InStore, signal?: AbortSignal) => getJson<RulesResponse>(`${BASE}/rules`, p, signal),
  manageStatus: (p: InStore, signal?: AbortSignal) => getJson<StatusResponse>(`${BASE}/status`, p, signal),
};

export const manageWrites = {
  addCountry: (p: InStore & CountryCreate) => {
    const { store, ...body } = p;
    return sendJson<ManagedCountry>('POST', `${BASE}/countries${q({ store })}`, body);
  },
  /** The name is shared by both stores; the switch is this store's only. */
  updateCountry: (p: InStore & { code: string; name?: string; enabled?: boolean }) =>
    sendJson<ManagedCountry>('PATCH', `${BASE}/countries/${encodeURIComponent(p.code)}${q(p)}`, { name: p.name, enabled: p.enabled }),
  saveCategory: (p: { genreId: number } & CategoryUpdate) => {
    const { genreId, ...body } = p;
    return sendJson<Tracking[]>('PUT', `${BASE}/categories/${genreId}`, body);
  },
  saveRules: (p: InStore & { rules: EventRules }) => sendJson<RulesResponse>('PUT', `${BASE}/rules${q(p)}`, p.rules),
  resetRules: (p: InStore) => sendJson<RulesResponse>('DELETE', `${BASE}/rules${q(p)}`),
  processEvents: (_p: NoParams) => sendJson<{ processedSnapshots: number }>('POST', `${BASE}/actions/process-events`),
  rebuildEvents: (p: InStore) => sendJson<RebuildState>('POST', `${BASE}/actions/rebuild-events${q(p)}`),
  refreshMetadata: (_p: NoParams) => sendJson<MetadataRunSummary>('POST', `${BASE}/actions/refresh-metadata`),
};

export type ManageReads = typeof manageReads;
export type ManageWrites = typeof manageWrites;
