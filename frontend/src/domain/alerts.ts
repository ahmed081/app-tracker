// Alert rules and the Alerts page (Milestone 9): pure rules, mirroring the
// backend's AlertRule (presets, CUSTOM choices and limits).
import type { AlertPreset, AlertRow, AlertRule } from '@/api/watchTypes';
import type { Store } from './stores';

export const PRESETS: readonly AlertPreset[] = ['IMPORTANT', 'ALL', 'CUSTOM'];

export const IMPORTANT_TYPES = ['REACHED_NUMBER_ONE', 'LOST_NUMBER_ONE', 'ENTERED_TOP_N', 'LEFT_TOP_N', 'LEFT_CHART'];
const ALL_TYPES = [...IMPORTANT_TYPES, 'BIG_MOVE', 'RISING_STARTED', 'NEW_ENTRY', 'RE_ENTRY', 'NEW_VERSION'];
const SMALL_MOVES = ['MOVED_UP', 'MOVED_DOWN'];
/** Google Play only: never offered or matched for App Store apps. */
export const PLAY_TYPES = ['LAUNCHED', 'PREREGISTER_OPENED', 'INSTALLS_MILESTONE'];

export const DEFAULT_MIN_PLACES = 10;
export const MIN_PLACES = 1;
export const MAX_PLACES = 200;

/** The event types a preset alerts on, for an app of this store. */
export function presetTypes(preset: Exclude<AlertPreset, 'CUSTOM'>, store: Store): string[] {
  if (preset === 'IMPORTANT') return IMPORTANT_TYPES;
  return store === 'play' ? [...ALL_TYPES, ...PLAY_TYPES] : ALL_TYPES;
}

/** What CUSTOM can pick from, for an app of this store. */
export function customChoices(store: Store): string[] {
  return store === 'play' ? [...ALL_TYPES, ...SMALL_MOVES, ...PLAY_TYPES] : [...ALL_TYPES, ...SMALL_MOVES];
}

/** Moves whose size the minimum applies to. */
export const MOVE_TYPES = ['BIG_MOVE', 'MOVED_UP', 'MOVED_DOWN'];
export const TIER_TYPES = ['ENTERED_TOP_N', 'LEFT_TOP_N'];

/** A rule as the editor starts it: CUSTOM begins from the IMPORTANT types. */
export function draftOf(rule: AlertRule | null): AlertRule {
  return rule ?? { preset: 'IMPORTANT', eventTypes: null, minPlaces: null, tiers: null };
}

/** What is saved: presets keep no settings (like the backend's normalized()). */
export function normalizedRule(rule: AlertRule): AlertRule {
  if (rule.preset !== 'CUSTOM') return { preset: rule.preset, eventTypes: null, minPlaces: null, tiers: null };
  return {
    preset: 'CUSTOM',
    eventTypes: [...new Set(rule.eventTypes ?? [])],
    minPlaces: rule.minPlaces ?? DEFAULT_MIN_PLACES,
    tiers: rule.tiers == null ? null : [...new Set(rule.tiers)].sort((a, b) => a - b),
  };
}

export type RuleErrors = Partial<Record<'eventTypes' | 'minPlaces' | 'tiers', 'pickOne' | 'range' | 'tiers'>>;

/** Same limits as the backend; error codes are translated by the editor. */
export function validateRule(rule: AlertRule, configuredTiers: number[], store: Store): RuleErrors {
  const errors: RuleErrors = {};
  if (rule.preset !== 'CUSTOM') return errors;
  const types = rule.eventTypes ?? [];
  if (types.length === 0 || !types.every((x) => customChoices(store).includes(x))) errors.eventTypes = 'pickOne';
  if (rule.minPlaces != null && (!Number.isInteger(rule.minPlaces) || rule.minPlaces < MIN_PLACES || rule.minPlaces > MAX_PLACES)) {
    errors.minPlaces = 'range';
  }
  if (rule.tiers != null && (rule.tiers.length === 0 || !rule.tiers.every((x) => configuredTiers.includes(x)))) {
    errors.tiers = 'tiers';
  }
  return errors;
}

/** Query values of a rule for the preview endpoint (lists comma-separated). */
export function previewParams(watchId: number, rule: AlertRule) {
  const r = normalizedRule(rule);
  return {
    watchId,
    preset: r.preset,
    ...(r.preset === 'CUSTOM' ? {
      eventTypes: (r.eventTypes ?? []).join(','),
      minPlaces: r.minPlaces ?? DEFAULT_MIN_PLACES,
      ...(r.tiers ? { tiers: r.tiers.join(',') } : {}),
    } : {}),
  };
}

// ------------------------------------------------------------- Alerts page

export interface HourGroup {
  /** Start of the hour (UTC milliseconds). */
  hour: number;
  /** 0 = today, 1 = yesterday, more = an older day (local time). */
  daysAgo: number;
  alerts: AlertRow[];
}

/** Alerts (newest first) grouped by the local hour they happened in. */
export function groupByHour(alerts: AlertRow[], now: number = Date.now()): HourGroup[] {
  const groups: HourGroup[] = [];
  const startOfDay = (t: number) => {
    const d = new Date(t);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  };
  const today = startOfDay(now);
  for (const a of alerts) {
    const t = Date.parse(a.event.at);
    const d = new Date(t);
    d.setMinutes(0, 0, 0);
    const hour = d.getTime();
    const last = groups[groups.length - 1];
    if (last && last.hour === hour) {
      last.alerts.push(a);
    } else {
      groups.push({ hour, daysAgo: Math.max(0, Math.round((today - startOfDay(t)) / 86_400_000)), alerts: [a] });
    }
  }
  return groups;
}

/** The bell's count: "99+" above 99, nothing at 0. Western digits in both languages. */
export function bellLabel(unread: number | null | undefined): string | null {
  if (!unread || unread <= 0) return null;
  return unread > 99 ? '99+' : String(unread);
}

/** Alert types a page's type filter offers (the store decides the Google Play ones). */
export function filterTypes(store: Store): string[] {
  const base = [...ALL_TYPES, ...SMALL_MOVES, 'DEV_NEW_APP', 'DEV_TOP_ENTRY'];
  return store === 'play' ? [...base, ...PLAY_TYPES] : base;
}
