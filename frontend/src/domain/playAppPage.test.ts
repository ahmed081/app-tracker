import { describe, expect, it } from 'vitest';
import type { ChartRank, DeveloperGame, Glance, ListingChange } from '@/api/playTypes';
import {
  daysAgo, glanceBadges, highlighted, imageList, listingMarkers, MAX_LISTING_MARKERS, oneStarShift, releasesByMonth,
  safeImage, sortRanks,
} from './playAppPage';

const glance = (over: Partial<Glance>): Glance => ({
  storeAppId: 'a', country: 'ph', developerId: null, developer: null, developerWebsite: null, installsText: null,
  installsMin: null, installsMax: null, installsGrowth7d: null, rating: null, ratingCount: null, ratingCountGrowth7d: null,
  version: null, updatedAt: null, contentRating: null, category: null, adSupported: null, offersIap: null, iapRange: null,
  playPass: null, earlyAccess: null, preregister: null, upcomingSince: null, launchedOn: null, launchRank: null, ...over,
});

const game = (id: string, over: Partial<DeveloperGame>): DeveloperGame => ({
  app: { appleAppId: null, name: id, developer: 'Dev', iconUrl: null, rating: null, ratingCount: null, store: 'play', storeAppId: id },
  category: null, released: null, status: null, rank: null, installsText: null, installsMin: null, firstSeenAt: null,
  current: false, ...over,
});

describe('Google Play app page rules', () => {
  it('badges, without Editors\' Choice', () => {
    expect(glanceBadges(glance({ preregister: true, playPass: true }))).toEqual(['preregistration', 'playPass']);
    expect(glanceBadges(null)).toEqual([]);
  });

  it('days ago, never negative', () => {
    const now = Date.parse('2026-12-01T12:00:00Z');
    expect(daysAgo('2026-11-28', now)).toBe(3);
    expect(daysAgo('2026-12-05T00:00:00Z', now)).toBe(0);
    expect(daysAgo(null, now)).toBeNull();
  });

  it('ranks sorted best first, unranked last', () => {
    const r = (chart: string, rank: number | null): ChartRank =>
      ({ chart, country: 'ph', genreId: 1, chartType: 'TOP_FREE', rank, change7d: null, best30d: null });
    expect(sortRanks([r('b', null), r('c', 9), r('a', 2)]).map((x) => x.chart)).toEqual(['a', 'c', 'b']);
  });

  it('graph markers: title and icon only, the 6 newest, oldest first', () => {
    const c = (day: number, field: ListingChange['field']): ListingChange =>
      ({ changedAt: `2026-11-${String(day).padStart(2, '0')}T00:00:00Z`, field, oldValue: 'x', newValue: 'y' });
    const changes = [c(1, 'summary'), ...[2, 3, 4, 5, 6, 7, 8].map((d) => c(d, d % 2 ? 'icon' : 'title'))];
    const m = listingMarkers(changes);
    expect(m).toHaveLength(MAX_LISTING_MARKERS);
    expect(m[0]!.t).toBe(Date.parse('2026-11-03T00:00:00Z'));
    expect(m.every((x) => x.field === 'title' || x.field === 'icon')).toBe(true);
  });

  it('images: screenshots lists, single images, https only', () => {
    expect(imageList('["https://a","https://b"]')).toEqual(['https://a', 'https://b']);
    expect(imageList('https://a')).toEqual(['https://a']);
    expect(imageList('[broken')).toEqual([]);
    expect(imageList(null)).toEqual([]);
    expect(safeImage('javascript:alert(1)')).toBe(false);
  });

  it('one-star share before and after the update, only with enough reviews', () => {
    expect(oneStarShift({ version: '2', since: 'x', before: [1, 0, 0, 1, 8], after: [6, 0, 0, 0, 4] }))
      .toEqual({ version: '2', before: 10, after: 60 });
    expect(oneStarShift({ version: '2', since: 'x', before: [1, 0, 0, 0, 0], after: [6, 0, 0, 0, 4] })).toBeNull();
    expect(oneStarShift(null)).toBeNull();
  });

  it('highlights and releases by month', () => {
    const games = [
      game('a', { released: '2026-11-03', status: 'NEW' }),
      game('b', { released: '2026-10-20' }),
      game('c', { status: 'PREREGISTRATION', firstSeenAt: '2026-11-10T00:00:00Z' }),
      game('d', {}),
    ];
    expect(games.filter(highlighted).map((g) => g.app.storeAppId)).toEqual(['a', 'c']);
    expect(releasesByMonth(games)).toEqual([
      { month: '2026-10', released: 1, preregistration: 0 },
      { month: '2026-11', released: 1, preregistration: 1 },
    ]);
  });
});
