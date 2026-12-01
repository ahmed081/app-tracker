// Google Play extras (Milestone 11.1): pure rules for the Play part's panels,
// the Upcoming page and the Play extras settings. Google Play only: the App
// Store part never uses this module.
import type { Store } from './stores';
import type {
  ExtraDefinition, ExtraId, ExtrasSettings, ExtrasUsage, InstallsDay, ParamSpec, PlayStatus, ReviewDay,
} from '@/api/playTypes';

/** The extras' panels and pages exist only in the Google Play part. */
export const showsPlayExtras = (store: Store): boolean => store === 'play';

// ------------------------------------------------------------------ installs

export interface InstallsPoint {
  t: number;
  day: string;
  value: number;
}

/** One point per day: Google's precise count when known, else the range's lower bound. */
export function installsSeries(days: InstallsDay[], precise: boolean): InstallsPoint[] {
  return days
    .map((d) => ({ t: Date.parse(`${d.day}T00:00:00Z`), day: d.day, value: (precise ? d.max ?? d.min : d.min) ?? null }))
    .filter((p): p is InstallsPoint => p.value != null);
}

/** Growth in percent between the last point and the last one at least `days` earlier; null without data. */
export function installsGrowth(points: InstallsPoint[], days = 7): number | null {
  if (points.length < 2) return null;
  const last = points[points.length - 1]!;
  const cutoff = last.t - days * 86_400_000;
  const start = [...points].reverse().find((p) => p.t <= cutoff);
  if (!start || start.value <= 0) return null;
  return Math.round(((last.value - start.value) / start.value) * 1000) / 10;
}

// -------------------------------------------------------------------- status

export type StatusBadge = 'preregistration' | 'earlyAccess' | 'playPass' | 'ads' | 'iap';

/** Badges to show, in order. (Editors' Choice is not available from Google Play's data.) */
export function statusBadges(s: PlayStatus | null | undefined): StatusBadge[] {
  if (!s) return [];
  const out: StatusBadge[] = [];
  if (s.preregister) out.push('preregistration');
  if (s.earlyAccess) out.push('earlyAccess');
  if (s.playPass) out.push('playPass');
  if (s.adSupported) out.push('ads');
  if (s.offersIap) out.push('iap');
  return out;
}

/** Whole days from an ISO day ("2026-11-20") to `today` (same form). */
export function daysBetween(fromDay: string, today: string): number {
  return Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${fromDay}T00:00:00Z`)) / 86_400_000);
}

export const todayUtc = (now: number = Date.now()): string => new Date(now).toISOString().slice(0, 10);

// ------------------------------------------------------------------- reviews

/** Totals of a period: reviews, the 1★…5★ shares (percent), average score and reply share. */
export function reviewSummary(days: ReviewDay[]) {
  const scores = [0, 0, 0, 0, 0];
  let total = 0;
  let replies = 0;
  for (const d of days) {
    total += d.newReviews;
    replies += d.devReplies;
    d.scores.forEach((n, i) => { scores[i]! += n; });
  }
  const scored = scores.reduce((a, b) => a + b, 0);
  const average = scored === 0 ? null : Math.round((scores.reduce((a, n, i) => a + n * (i + 1), 0) / scored) * 100) / 100;
  return {
    total,
    average,
    shares: scores.map((n) => (scored === 0 ? 0 : Math.round((n * 100) / scored))),
    replyShare: total === 0 ? 0 : Math.round((replies * 100) / total),
  };
}

// -------------------------------------------------------------------- extras

/** Problems per field, with the backend's keys and limits ("extras.reviews.maxPages"). */
export function validateExtras(settings: ExtrasSettings, definitions: ExtraDefinition[]): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!Number.isInteger(settings.budgetPerHour) || settings.budgetPerHour < 0 || settings.budgetPerHour > 2000) {
    errors.budgetPerHour = 'range:0:2000';
  }
  for (const d of definitions) {
    const values = settings.extras[d.id];
    if (!values) continue;
    for (const p of d.params) {
      const problem = checkParam(p, values[p.name]);
      if (problem) errors[`extras.${d.id}.${p.name}`] = problem;
    }
  }
  return errors;
}

/** A problem code ("range:6:720", "scopes", "terms"), or null. */
export function checkParam(p: ParamSpec, v: unknown): string | null {
  switch (p.type) {
    case 'HOURS': case 'DAYS': case 'INT':
      return typeof v === 'number' && Number.isInteger(v) && v >= (p.min ?? 0) && v <= (p.max ?? Infinity)
        ? null : `range:${p.min}:${p.max}`;
    case 'SCOPES':
      return Array.isArray(v) && v.length > 0 ? null : 'scopes';
    case 'TERMS':
      return Array.isArray(v) && v.length <= (p.max ?? 50) && v.every((s) => typeof s === 'string' && s.trim().length >= 2 && s.trim().length <= 40)
        ? null : 'terms';
    case 'BOOL':
      return typeof v === 'boolean' ? null : 'bool';
  }
}

/** "a, b ,, c" → ["a", "b", "c"] (lower case, no duplicates). */
export function parseTerms(text: string): string[] {
  return [...new Set(text.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean))];
}

/** The extras an enabled job serves, e.g. details → preregistration, installs, business. */
export function extrasOfJob(definitions: ExtraDefinition[], job: string): ExtraId[] {
  return definitions.filter((d) => d.job === job).map((d) => d.id);
}

/** Paused jobs whose pause is still running, with their end time. */
export function pausedJobs(usage: ExtrasUsage, now: number = Date.now()): [string, string][] {
  return Object.entries(usage.pausedUntil).filter(([, until]) => Date.parse(until) > now);
}
