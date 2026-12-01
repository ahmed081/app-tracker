import { describe, expect, it } from 'vitest';
import type { ExtraDefinition, ExtrasSettings, InstallsDay, PlayStatus } from '@/api/playTypes';
import {
  checkParam, daysBetween, extrasOfJob, installsGrowth, installsSeries, parseTerms, pausedJobs, reviewSummary,
  showsPlayExtras, statusBadges, validateExtras,
} from './play';

const day = (d: string, min: number | null, max: number | null): InstallsDay => ({ day: d, min, max, text: null });

describe('the Google Play extras exist only in the Google Play part', () => {
  it('never for the App Store', () => {
    expect(showsPlayExtras('apple')).toBe(false);
    expect(showsPlayExtras('play')).toBe(true);
  });
});

describe('installs', () => {
  const days = [day('2026-11-20', 100000, 150000), day('2026-11-25', 100000, 170000), day('2026-11-27', 100000, 180000)];
  it('use the precise count when there is one, else the lower bound', () => {
    expect(installsSeries(days, true).map((p) => p.value)).toEqual([150000, 170000, 180000]);
    expect(installsSeries(days, false).map((p) => p.value)).toEqual([100000, 100000, 100000]);
    expect(installsSeries([day('2026-11-20', null, null)], true)).toEqual([]);
  });
  it('grow over 7 days from the last point at least a week older', () => {
    expect(installsGrowth(installsSeries(days, true))).toBe(20);
    expect(installsGrowth(installsSeries(days.slice(1), true))).toBeNull();
  });
});

describe('status badges', () => {
  const s: PlayStatus = {
    day: '2026-11-30', preregister: true, earlyAccess: false, released: null, playPass: true, offersIap: true,
    iapRange: '₱3 - ₱9', iapMin: 3, iapMax: 9, currency: 'PHP', adSupported: false,
  };
  it('in a fixed order, without Editors\u2019 Choice', () => {
    expect(statusBadges(s)).toEqual(['preregistration', 'playPass', 'iap']);
    expect(statusBadges(null)).toEqual([]);
  });
  it('count days between two days', () => {
    expect(daysBetween('2026-10-12', '2026-12-01')).toBe(50);
  });
});

describe('reviews', () => {
  it('sum the period into shares, an average and the reply share', () => {
    const r = reviewSummary([
      { day: '2026-11-29', newReviews: 3, avgScore: null, scores: [1, 0, 0, 0, 2], devReplies: 1 },
      { day: '2026-11-30', newReviews: 1, avgScore: null, scores: [0, 0, 0, 1, 0], devReplies: 0 },
    ]);
    expect(r).toEqual({ total: 4, average: 3.75, shares: [25, 0, 0, 25, 50], replyShare: 25 });
    expect(reviewSummary([]).average).toBeNull();
  });
});

describe('Play extras settings', () => {
  const defs: ExtraDefinition[] = [
    { id: 'reviews', number: 5, job: 'reviews', params: [
      { name: 'periodHours', type: 'HOURS', defaultValue: 24, min: 6, max: 720 },
      { name: 'scopes', type: 'SCOPES', defaultValue: ['top25'], min: null, max: null },
      { name: 'maxPages', type: 'INT', defaultValue: 2, min: 1, max: 10 }] },
    { id: 'suggest', number: 6, job: 'suggest', params: [
      { name: 'terms', type: 'TERMS', defaultValue: [], min: 0, max: 50 },
      { name: 'useRadarThemes', type: 'BOOL', defaultValue: true, min: null, max: null }] },
    { id: 'installs', number: 2, job: 'details', params: [] },
    { id: 'business', number: 7, job: 'details', params: [] },
  ];
  it('mirror the backend limits, with its field keys', () => {
    const s = {
      budgetPerHour: 5000,
      extras: {
        reviews: { enabled: true, periodHours: 2, scopes: [], maxPages: 3 },
        suggest: { enabled: false, terms: ['ok', 'x'], useRadarThemes: true },
      },
    } as unknown as ExtrasSettings;
    expect(validateExtras(s, defs)).toEqual({
      budgetPerHour: 'range:0:2000',
      'extras.reviews.periodHours': 'range:6:720',
      'extras.reviews.scopes': 'scopes',
      'extras.suggest.terms': 'terms',
    });
    expect(checkParam(defs[0]!.params[2]!, 10)).toBeNull();
  });
  it('read terms, jobs and pauses', () => {
    expect(parseTerms(' Tongits, pusoy ,, tongits')).toEqual(['tongits', 'pusoy']);
    expect(extrasOfJob(defs, 'details')).toEqual(['installs', 'business']);
    const now = Date.parse('2026-12-01T12:00:00Z');
    expect(pausedJobs({ requestsLastHour: 0, requestsLast24h: 0, requests24h: {}, errors24h: {},
      pausedUntil: { similar: '2026-12-01T15:00:00Z', suggest: '2026-12-01T11:00:00Z' } }, now)).toEqual([['similar', '2026-12-01T15:00:00Z']]);
  });
});
