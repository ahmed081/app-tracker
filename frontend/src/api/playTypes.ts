// Hand-written mirrors of the backend's com.apptracker.play.PlayModel records
// (Milestone 11.1: Google Play extras). Google Play apps only.
import type { AppCard, Point } from './types';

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

// ============================================== app page (Milestone 11.2)

/** Items 1 and 7: the at-a-glance bar and the launch status. Growths in percent over 7 days. */
export interface Glance {
  storeAppId: string;
  country: string | null;
  developerId: string | null;
  developer: string | null;
  developerWebsite: string | null;
  installsText: string | null;
  installsMin: number | null;
  installsMax: number | null;
  installsGrowth7d: number | null;
  rating: number | null;
  ratingCount: number | null;
  ratingCountGrowth7d: number | null;
  version: string | null;
  updatedAt: string | null;
  contentRating: string | null;
  category: string | null;
  adSupported: boolean | null;
  offersIap: boolean | null;
  iapRange: string | null;
  playPass: boolean | null;
  earlyAccess: boolean | null;
  preregister: boolean | null;
  upcomingSince: string | null;
  launchedOn: string | null;
  /** Best rank on the launch day. */
  launchRank: RankNow | null;
}

/** Item 2: rank in one tracked Play chart; rank null = not ranked now. */
export interface ChartRank {
  chart: string;
  country: string;
  genreId: number;
  chartType: string;
  rank: number | null;
  change7d: number | null;
  best30d: number | null;
}

export interface RanksResponse {
  storeAppId: string;
  ranked: ChartRank[];
  notRanked: ChartRank[];
}

export type ListingField = 'title' | 'summary' | 'icon' | 'headerImage' | 'screenshots' | 'video' | 'description';

/** Item 4. Images are addresses; screenshots a JSON list of addresses; description its first 300 characters. */
export interface ListingChange {
  changedAt: string;
  field: ListingField;
  oldValue: string | null;
  newValue: string | null;
}

export interface ListingChangesResponse {
  storeAppId: string;
  country: string | null;
  range: string;
  changes: ListingChange[];
}

/** Item 5: rank and change7d are in the shared chart. */
export interface CompareRow {
  app: AppCard;
  current: boolean;
  rank: number | null;
  change7d: number | null;
  installsText: string | null;
  installsMin: number | null;
  installsGrowth7d: number | null;
  rating: number | null;
  ratingCount: number | null;
  ratingCountGrowth7d: number | null;
  updatedAt: string | null;
  adSupported: boolean | null;
  iapRange: string | null;
}

export interface CompareResponse {
  storeAppId: string;
  country: string | null;
  chart: string | null;
  rows: CompareRow[];
}

/** Counts of 1★…5★ before and after the last update. */
export interface RatingMix {
  version: string | null;
  since: string;
  before: number[];
  after: number[];
}

export interface ReplyStats {
  reviews: number;
  replied: number;
  replyPercent: number;
  medianHours: number | null;
}

export interface TermRow {
  term: string;
  count: number;
  examples: ReviewText[];
}

export interface ReviewInsights {
  storeAppId: string;
  country: string | null;
  range: string;
  language: string;
  days: ReviewDay[];
  mix: RatingMix | null;
  replies: ReplyStats;
  complaints: TermRow[];
  praise: TermRow[];
}

export type GameStatus = 'NEW' | 'PREREGISTRATION' | 'NOT_IN_CHARTS';

export interface DeveloperGame {
  app: AppCard;
  category: string | null;
  released: string | null;
  status: GameStatus | null;
  rank: RankNow | null;
  installsText: string | null;
  installsMin: number | null;
  firstSeenAt: string | null;
  current: boolean;
}

export type PortfolioSort = 'newest' | 'rank' | 'installs';
export type PortfolioFilter = 'all' | 'charted' | 'new' | 'preregistration';

export interface DeveloperResponse {
  developerId: string;
  developer: string;
  website: string | null;
  country: string;
  games: number;
  inCharts: number;
  firstSeenAt: string | null;
  newest: DeveloperGame | null;
  sort: string;
  filter: PortfolioFilter;
  listed: DeveloperGame[];
}

export interface DeveloperRanksResponse {
  developerId: string;
  country: string;
  range: string;
  series: { app: AppCard; points: Point[] }[];
}
