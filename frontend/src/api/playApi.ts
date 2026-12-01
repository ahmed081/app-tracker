// The only module that knows the Google Play extras' URLs (/api/play, Milestone 11.1).
// Google Play part only: the App Store part never calls these.
// Reads go through the shared cache (useResource); writes through useMutation.
import { getJson, sendJson } from './http';
import type {
  CompareResponse, DeveloperRanksResponse, DeveloperResponse, Glance, ListingChangesResponse, PortfolioFilter,
  PortfolioSort, RanksResponse, ReviewInsights,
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

  // ------------------------------------------------ app page (Milestone 11.2)
  playGlance: (p: { appId: string }, signal?: AbortSignal) => getJson<Glance>(`${appPath(p.appId)}/glance`, {}, signal),
  playRanks: (p: { appId: string }, signal?: AbortSignal) => getJson<RanksResponse>(`${appPath(p.appId)}/ranks`, {}, signal),
  playListingChanges: (p: { appId: string; range: string }, signal?: AbortSignal) =>
    getJson<ListingChangesResponse>(`${appPath(p.appId)}/listing-changes`, { range: p.range }, signal),
  playCompare: (p: { appId: string }, signal?: AbortSignal) => getJson<CompareResponse>(`${appPath(p.appId)}/compare`, {}, signal),
  playReviewInsights: (p: { appId: string; range: string }, signal?: AbortSignal) =>
    getJson<ReviewInsights>(`${appPath(p.appId)}/review-insights`, { range: p.range }, signal),
  /** developer: Google's developer id, or the developer's name. app: the game whose page asks (listed first). */
  playDeveloper: (p: { developer: string; country?: string; sort?: PortfolioSort; filter?: PortfolioFilter; limit?: number; app?: string },
    signal?: AbortSignal) => getJson<DeveloperResponse>(`${BASE}/developers/${encodeURIComponent(p.developer)}`,
    { country: p.country, sort: p.sort, filter: p.filter, limit: p.limit, app: p.app }, signal),
  playDeveloperRanks: (p: { developer: string; country?: string; range: string }, signal?: AbortSignal) =>
    getJson<DeveloperRanksResponse>(`${BASE}/developers/${encodeURIComponent(p.developer)}/ranks`,
      { country: p.country, range: p.range }, signal),
};

export const playWrites = {
  /** A partial body changes only what it names. */
  savePlayExtras: (p: Partial<ExtrasSettings> | { extras: Partial<Record<string, Record<string, unknown>>> }) =>
    sendJson<ExtrasResponse>('PUT', `${BASE}/extras`, p),
};
