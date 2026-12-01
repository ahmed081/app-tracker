// Shapes of the watchlist API (mirror of backend watch/WatchModel.java and AlertRule.java).
import type { Store } from '@/domain/stores';
import type { AppCard, Chart, EventRow, Point, RankStatus } from './types';

export type WatchKind = 'APP' | 'CHART' | 'DEVELOPER';
export type AlertPreset = 'IMPORTANT' | 'ALL' | 'CUSTOM';

/** eventTypes, minPlaces and tiers are set for CUSTOM only; tiers null = every configured tier. */
export interface AlertRule {
  preset: AlertPreset;
  eventTypes: string[] | null;
  minPlaces: number | null;
  tiers: number[] | null;
}

export interface Watch {
  id: number;
  kind: WatchKind;
  appleAppId: string | null;
  /** The followed app in its store (APP only). */
  storeAppId: string | null;
  store: Store;
  /** null for an app followed in all its charts. */
  chartKey: string | null;
  active: boolean;
  /** null for a chart or developer watch (fixed alerts). */
  rule: AlertRule | null;
  createdAt: string;
  updatedAt: string;
  /** The followed developer (DEVELOPER only): its id in its store (Apple's id, or its name on Google Play). */
  developerId: string | null;
  developer: string | null;
}

export interface FollowRequest {
  kind: WatchKind;
  storeAppId?: string;
  chartKey?: string;
  /** DEVELOPER: with its store. */
  developerId?: string;
  store?: Store;
}

export interface WatchUpdate {
  active?: boolean;
  rule?: AlertRule;
}

/** A followed app in one chart. chart is null for an app followed in all charts that ranks nowhere now. */
export interface WatchedApp {
  watchId: number;
  allCharts: boolean;
  rule: AlertRule;
  chart: string | null;
  app: AppCard | null;
  currentRank: number | null;
  windowChange: number | null;
  /** OUT = not ranked in the latest reading. */
  windowStatus: RankStatus | 'OUT';
  trend: Point[];
  lastEvent: EventRow | null;
}

export interface WatchedChart {
  watchId: number;
  chart: Chart;
  numberOne: { app: AppCard; since: string | null } | null;
  lastKeyMove: EventRow | null;
}

export interface WatchedDeveloper {
  watchId: number;
  developerId: string;
  developer: string;
  store: Store;
  games: number;
  inCharts: number;
  best: { chart: string; rank: number; app: AppCard | null } | null;
  newest: { app: AppCard | null; firstSeenAt: string | null } | null;
}

export interface WatchlistResponse {
  window: string;
  asOf: string | null;
  apps: WatchedApp[];
  charts: WatchedChart[];
  developers: WatchedDeveloper[];
}

// ------------------------------------------------------------- alerts

/** One alert: the event (chart null for app-level alerts), the watch it is shown for, and whether it is unread. */
export interface AlertRow {
  key: string;
  /** chart is null for app-level alerts (new version, Google Play events). */
  event: Omit<EventRow, 'chart'> & { chart: string | null };
  watchId: number;
  watchKind: WatchKind;
  developer: string | null;
  isNew: boolean;
  /** Before/after: versions (NEW_VERSION), installs texts (INSTALLS_MILESTONE). */
  from: string | null;
  to: string | null;
}

export interface AlertsResponse {
  store: Store;
  window: string;
  seenAt: string | null;
  alerts: AlertRow[];
  /** Cursor of the next page; null on the last one. */
  next: string | null;
}

export interface AlertCount {
  store: Store;
  unread: number;
  seenAt: string | null;
}

export interface AlertPreview {
  watchId: number;
  window: string;
  count: number;
  examples: AlertRow[];
}
