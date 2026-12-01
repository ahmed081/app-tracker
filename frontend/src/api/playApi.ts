// The only module that knows the Google Play extras' URLs (/api/play, Milestone 11.1).
// Google Play part only: the App Store part never calls these.
// Reads go through the shared cache (useResource); writes through useMutation.
import { getJson, sendJson } from './http';
import type {
  DeveloperAppsResponse, ExtrasResponse, ExtrasSettings, InstallsResponse, ReviewsResponse, SimilarResponse,
  StatusResponse, SuggestResponse, UpcomingResponse,
} from './playTypes';

const BASE = '/api/play';
const appPath = (appId: string) => `${BASE}/apps/${encodeURIComponent(appId)}`;
type NoParams = Record<string, never>;

export const playReads = {
  playInstalls: (p: { appId: string; range: string }, signal?: AbortSignal) =>
    getJson<InstallsResponse>(`${appPath(p.appId)}/installs`, { range: p.range }, signal),
  playStatus: (p: { appId: string }, signal?: AbortSignal) => getJson<StatusResponse>(`${appPath(p.appId)}/status`, {}, signal),
  playSimilar: (p: { appId: string }, signal?: AbortSignal) => getJson<SimilarResponse>(`${appPath(p.appId)}/similar`, {}, signal),
  playDeveloperApps: (p: { appId: string }, signal?: AbortSignal) =>
    getJson<DeveloperAppsResponse>(`${appPath(p.appId)}/developer-apps`, {}, signal),
  playReviews: (p: { appId: string; range: string }, signal?: AbortSignal) =>
    getJson<ReviewsResponse>(`${appPath(p.appId)}/reviews`, { range: p.range }, signal),
  /** category: a Play genre id (e.g. 900006), or none for every category. */
  playUpcoming: (p: { country: string; category?: number }, signal?: AbortSignal) =>
    getJson<UpcomingResponse>(`${BASE}/upcoming`, { country: p.country, category: p.category }, signal),
  playSuggest: (p: { term?: string; country: string }, signal?: AbortSignal) =>
    getJson<SuggestResponse>(`${BASE}/suggest`, { term: p.term, country: p.country }, signal),
  playExtras: (_p: NoParams, signal?: AbortSignal) => getJson<ExtrasResponse>(`${BASE}/extras`, {}, signal),
};

export const playWrites = {
  /** A partial body changes only what it names. */
  savePlayExtras: (p: Partial<ExtrasSettings> | { extras: Partial<Record<string, Record<string, unknown>>> }) =>
    sendJson<ExtrasResponse>('PUT', `${BASE}/extras`, p),
};
