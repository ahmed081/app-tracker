// The Google Play app page and developer page (Milestone 11.2): pure rules.
// Google Play only: the App Store part never uses this module.
import type {
  ChartRank, DeveloperGame, Glance, ListingChange, ListingField, PortfolioFilter, PortfolioSort, RatingMix,
} from '@/api/playTypes';

// --------------------------------------------------------------- 1. glance

export type GlanceBadge = 'preregistration' | 'earlyAccess' | 'playPass';

/** Badges of the at-a-glance bar, in order. (Editors' Choice is not in Google Play's data.) */
export function glanceBadges(g: Glance | null | undefined): GlanceBadge[] {
  if (!g) return [];
  const out: GlanceBadge[] = [];
  if (g.preregister) out.push('preregistration');
  if (g.earlyAccess) out.push('earlyAccess');
  if (g.playPass) out.push('playPass');
  return out;
}

/** Whole days between an ISO time or day and now (0 for today, never negative). */
export function daysAgo(iso: string | null | undefined, now: number = Date.now()): number | null {
  if (!iso) return null;
  const t = Date.parse(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
  return Number.isNaN(t) ? null : Math.max(0, Math.floor((now - t) / 86_400_000));
}

// --------------------------------------------------------------- 2. ranks

/** Ranked charts, best rank first (then by chart). */
export function sortRanks(rows: ChartRank[]): ChartRank[] {
  return [...rows].sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity) || a.chart.localeCompare(b.chart));
}

// --------------------------------------------------------------- 4. graph marks

export const MAX_LISTING_MARKERS = 6;

export interface ListingMarker {
  t: number;
  field: 'title' | 'icon';
  value: string | null;
}

/** Title and icon changes only (they are the ones that move ranks), the 6 newest, oldest first. */
export function listingMarkers(changes: ListingChange[]): ListingMarker[] {
  return changes
    .filter((c): c is ListingChange & { field: 'title' | 'icon' } => c.field === 'title' || c.field === 'icon')
    .map((c) => ({ t: Date.parse(c.changedAt), field: c.field, value: c.newValue }))
    .sort((a, b) => b.t - a.t)
    .slice(0, MAX_LISTING_MARKERS)
    .reverse();
}

// --------------------------------------------------------------- 4. listing timeline

export const IMAGE_FIELDS: ReadonlySet<ListingField> = new Set(['icon', 'headerImage', 'screenshots']);

/** A screenshots value (JSON list of addresses) as a list; a single image as a one-item list. */
export function imageList(value: string | null): string[] {
  if (!value) return [];
  if (value.startsWith('[')) {
    try {
      const list: unknown = JSON.parse(value);
      return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
    } catch {
      return [];
    }
  }
  return [value];
}

/** Only addresses served by Google (or https in general) are shown as thumbnails. */
export const safeImage = (url: string): boolean => /^https:\/\//.test(url);

// --------------------------------------------------------------- 6. reviews

/** Share (percent, whole) of one-star reviews before and after the last update; null without enough reviews. */
export function oneStarShift(mix: RatingMix | null | undefined, minReviews = 5) {
  if (!mix) return null;
  const total = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  const before = total(mix.before);
  const after = total(mix.after);
  if (before < minReviews || after < minReviews) return null;
  return {
    version: mix.version,
    before: Math.round((mix.before[0]! * 100) / before),
    after: Math.round((mix.after[0]! * 100) / after),
  };
}

// --------------------------------------------------------------- 8. developer

export const PORTFOLIO_SORTS: readonly PortfolioSort[] = ['newest', 'rank', 'installs'];
export const PORTFOLIO_FILTERS: readonly PortfolioFilter[] = ['all', 'charted', 'new', 'preregistration'];

/** Rows to highlight: new releases and pre-registrations. */
export const highlighted = (g: DeveloperGame): boolean => g.status === 'NEW' || g.status === 'PREREGISTRATION';

export interface MonthCount {
  month: string;      // "2026-11"
  released: number;
  preregistration: number;
}

/**
 * Releases per month (from the release date, or the tracker's first sighting
 * when unknown) and pre-registrations (counted in the month first seen), oldest first.
 */
export function releasesByMonth(games: DeveloperGame[]): MonthCount[] {
  const months = new Map<string, MonthCount>();
  for (const g of games) {
    const pre = g.status === 'PREREGISTRATION';
    const day = pre ? g.firstSeenAt : g.released ?? g.firstSeenAt;
    if (!day) continue;
    const month = day.slice(0, 7);
    const m = months.get(month) ?? { month, released: 0, preregistration: 0 };
    if (pre) m.preregistration++;
    else m.released++;
    months.set(month, m);
  }
  return [...months.values()].sort((a, b) => a.month.localeCompare(b.month));
}
