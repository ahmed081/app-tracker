// Hand-written mirrors of the backend's com.apptracker.play.PlayModel records
// (Milestone 11.1: Google Play extras). Google Play apps only.
import type { AppCard } from './types';

/** Best current rank in a tracked Play chart; change7d > 0 = up. */
export interface RankNow {
  chart: string;
  rank: number;
  change7d: number | null;
}

export type PlayEventType = 'PREREGISTER_OPENED' | 'LAUNCHED' | 'INSTALLS_MILESTONE';

export interface PlayAppEvent {
  type: PlayEventType;
  day: string;
  from: string | null;
  to: string | null;
}

export interface InstallsDay {
  day: string;
  min: number | null;
  max: number | null;
  text: string | null;
}

export interface InstallsResponse {
  storeAppId: string;
  country: string | null;
  range: string;
  /** true when Google gives a count beyond the range's lower bound. */
  precise: boolean;
  days: InstallsDay[];
  milestones: PlayAppEvent[];
}

export interface PlayStatus {
  day: string;
  preregister: boolean | null;
  earlyAccess: boolean | null;
  released: string | null;
  playPass: boolean | null;
  offersIap: boolean | null;
  iapRange: string | null;
  iapMin: number | null;
  iapMax: number | null;
  currency: string | null;
  adSupported: boolean | null;
}

export interface StatusResponse {
  storeAppId: string;
  country: string | null;
  status: PlayStatus | null;
  upcomingSince: string | null;
  launchedOn: string | null;
  events: PlayAppEvent[];
}

export interface ListedApp {
  app: AppCard;
  position: number | null;
  rank: RankNow | null;
  released: string | null;
  installsMin: number | null;
  installsText: string | null;
  firstSeenAt: string;
}

export interface SimilarResponse {
  storeAppId: string;
  country: string | null;
  collectedAt: string | null;
  apps: ListedApp[];
}

export interface DeveloperAppsResponse {
  storeAppId: string;
  country: string | null;
  developerId: string | null;
  developer: string | null;
  collectedAt: string | null;
  apps: ListedApp[];
}

export interface ReviewDay {
  day: string;
  newReviews: number;
  avgScore: number | null;
  /** Count of 1★ … 5★. */
  scores: number[];
  devReplies: number;
}

export interface ReviewText {
  date: string;
  score: number | null;
  text: string | null;
  version: string | null;
  thumbsUp: number;
  replied: boolean;
}

export interface ReviewsResponse {
  storeAppId: string;
  country: string | null;
  range: string;
  /** The reviews are a sample in this language. */
  language: string;
  days: ReviewDay[];
  latest: ReviewText[];
}

export interface UpcomingApp {
  app: AppCard;
  status: PlayStatus;
  since: string | null;
  launchedOn: string | null;
  rank: RankNow | null;
  category: string | null;
}

export interface UpcomingResponse {
  country: string;
  category: string | null;
  preregistration: UpcomingApp[];
  launched: UpcomingApp[];
}

export interface SuggestResponse {
  term: string | null;
  country: string;
  days: { day: string; suggestions: string[] }[];
  terms: string[];
}

// ------------------------------------------------------------------ extras

export type ExtraId = 'preregistration' | 'installs' | 'similar' | 'developer' | 'reviews' | 'suggest' | 'business';
export type ParamType = 'HOURS' | 'DAYS' | 'INT' | 'SCOPES' | 'TERMS' | 'BOOL';
export type ExtrasScope = 'top25' | 'top100' | 'followed' | 'newcomers';
export type ExtraValue = number | boolean | string[];

export interface ParamSpec {
  name: string;
  type: ParamType;
  defaultValue: ExtraValue;
  min: number | null;
  max: number | null;
}

export interface ExtraDefinition {
  id: ExtraId;
  number: number;
  /** The collector job that serves it: details serves 1, 2 and 7. */
  job: 'details' | 'similar' | 'developer' | 'reviews' | 'suggest';
  params: ParamSpec[];
}

export type ExtraSettings = { enabled: boolean } & Record<string, ExtraValue>;

export interface ExtrasSettings {
  budgetPerHour: number;
  extras: Record<ExtraId, ExtraSettings>;
}

export interface ExtrasUsage {
  requestsLastHour: number;
  requestsLast24h: number;
  requests24h: Record<string, number>;
  errors24h: Record<string, number>;
  pausedUntil: Record<string, string>;
}

export interface ExtrasResponse {
  settings: ExtrasSettings;
  definitions: ExtraDefinition[];
  scopes: ExtrasScope[];
  usage: ExtrasUsage;
  updatedAt: string | null;
}
