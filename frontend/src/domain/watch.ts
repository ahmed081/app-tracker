// Watchlist rules shared by the Follow buttons and the watchlist page.
import type { FollowRequest, Watch, WatchedApp, WatchlistResponse } from '@/api/watchTypes';
import { appIdOf, type Store } from './stores';

/**
 * What a Follow button follows: an app in one chart, an app in all its charts (no chartKey), or a chart.
 * storeAppId: the app's id in its store (Apple App ID or Google Play package name).
 */
export type FollowTarget =
  | { kind: 'APP'; storeAppId: string; chartKey?: string | null }
  | { kind: 'CHART'; chartKey: string }
  /** developerId: Apple's developer id, or the developer's name on Google Play. */
  | { kind: 'DEVELOPER'; developerId: string; store: Store };

export function followRequest(target: FollowTarget): FollowRequest {
  if (target.kind === 'CHART') return { kind: 'CHART', chartKey: target.chartKey };
  if (target.kind === 'DEVELOPER') return { kind: 'DEVELOPER', developerId: target.developerId, store: target.store };
  return target.chartKey ? { kind: 'APP', storeAppId: target.storeAppId, chartKey: target.chartKey }
    : { kind: 'APP', storeAppId: target.storeAppId };
}

/** Stable id of a target, for its saving state. */
export function targetId(target: FollowTarget): string {
  if (target.kind === 'DEVELOPER') return `DEVELOPER:${target.store}:${target.developerId}`;
  return target.kind === 'CHART' ? `CHART:${target.chartKey}` : `APP:${target.storeAppId}:${target.chartKey ?? '*'}`;
}

/** The active watch of exactly this target, if any. */
export function ownWatch(watches: readonly Watch[], target: FollowTarget): Watch | undefined {
  if (target.kind === 'DEVELOPER') {
    return watches.find((w) => w.active && w.kind === 'DEVELOPER' && w.store === target.store
      && (w.developerId === target.developerId || w.developer === target.developerId));
  }
  return watches.find((w) => w.active && w.kind === target.kind
    && (target.kind === 'CHART' || appIdOf(w) === target.storeAppId)
    && w.chartKey === (target.chartKey ?? null));
}

/**
 * True when an app in a chart is followed only through "all charts": the
 * chart's button shows it followed, but unfollowing is done on that watch.
 */
export function coveredByAllCharts(watches: readonly Watch[], target: FollowTarget): boolean {
  if (target.kind !== 'APP' || !target.chartKey || ownWatch(watches, target)) return false;
  return ownWatch(watches, { kind: 'APP', storeAppId: target.storeAppId }) !== undefined;
}

/** The target a watchlist line unfollows: its own watch, in one chart or in all charts. */
export function lineTarget(line: WatchedApp): FollowTarget | null {
  if (!line.app) return null;
  return { kind: 'APP', storeAppId: appIdOf(line.app), chartKey: line.allCharts ? null : line.chart };
}

/** Charts the watchlist can be filtered by: every chart with a line or a card, in first-seen order. */
export function watchlistCharts(data: WatchlistResponse): string[] {
  const keys = [...data.apps.map((a) => a.chart), ...data.charts.map((c) => c.chart.key)];
  return [...new Set(keys.filter((k): k is string => k !== null))];
}

/** Lines and cards of one chart ('all' = everything; app lines ranked nowhere stay under 'all' only). */
export function filterWatchlist(data: WatchlistResponse, chartKey: string): WatchlistResponse {
  if (chartKey === 'all') return data;
  return { ...data, apps: data.apps.filter((a) => a.chart === chartKey), charts: data.charts.filter((c) => c.chart.key === chartKey) };
}
