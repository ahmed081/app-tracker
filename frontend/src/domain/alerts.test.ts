import { describe, expect, it } from 'vitest';
import type { AlertRow } from '@/api/watchTypes';
import {
  bellLabel, customChoices, filterTypes, groupByHour, normalizedRule, presetTypes, previewParams, validateRule,
} from './alerts';

const alert = (at: string, key: string): AlertRow => ({
  key, watchId: 1, watchKind: 'APP', developer: null, isNew: false, from: null, to: null,
  event: { id: 1, at, chart: null, app: null, type: 'NEW_ENTRY', tier: null, previousRank: null, currentRank: 3, importance: 2,
    primary: true, coveredMinutes: null, gap: false, text: '' },
});

describe('alert rules', () => {
  it('presets per store; Google Play types only for Play apps', () => {
    expect(presetTypes('IMPORTANT', 'play')).not.toContain('LAUNCHED');
    expect(presetTypes('ALL', 'apple')).not.toContain('LAUNCHED');
    expect(presetTypes('ALL', 'play')).toContain('LAUNCHED');
    expect(customChoices('apple')).toContain('MOVED_UP');
    expect(customChoices('apple')).not.toContain('INSTALLS_MILESTONE');
    expect(filterTypes('apple')).not.toContain('PREREGISTER_OPENED');
  });

  it('validation mirrors the backend', () => {
    const tiers = [10, 5];
    expect(validateRule({ preset: 'ALL', eventTypes: null, minPlaces: null, tiers: null }, tiers, 'apple')).toEqual({});
    expect(validateRule({ preset: 'CUSTOM', eventTypes: [], minPlaces: null, tiers: null }, tiers, 'apple'))
      .toEqual({ eventTypes: 'pickOne' });
    expect(validateRule({ preset: 'CUSTOM', eventTypes: ['LAUNCHED'], minPlaces: null, tiers: null }, tiers, 'apple'))
      .toEqual({ eventTypes: 'pickOne' });
    expect(validateRule({ preset: 'CUSTOM', eventTypes: ['BIG_MOVE'], minPlaces: 0, tiers: [20] }, tiers, 'apple'))
      .toEqual({ minPlaces: 'range', tiers: 'tiers' });
  });

  it('normalizes and builds preview queries', () => {
    expect(normalizedRule({ preset: 'ALL', eventTypes: ['X'], minPlaces: 3, tiers: [5] }))
      .toEqual({ preset: 'ALL', eventTypes: null, minPlaces: null, tiers: null });
    expect(previewParams(7, { preset: 'CUSTOM', eventTypes: ['BIG_MOVE', 'BIG_MOVE', 'LEFT_TOP_N'], minPlaces: null, tiers: [10, 5] }))
      .toEqual({ watchId: 7, preset: 'CUSTOM', eventTypes: 'BIG_MOVE,LEFT_TOP_N', minPlaces: 10, tiers: '5,10' });
    expect(previewParams(7, { preset: 'IMPORTANT', eventTypes: null, minPlaces: null, tiers: null }))
      .toEqual({ watchId: 7, preset: 'IMPORTANT' });
  });
});

describe('the Alerts page', () => {
  it('groups by hour, with today and yesterday', () => {
    const now = new Date(2026, 11, 1, 15, 30).getTime();
    const at = (d: number, h: number, m: number) => new Date(2026, 11, d, h, m).toISOString();
    const groups = groupByHour([alert(at(1, 14, 50), 'a'), alert(at(1, 14, 5), 'b'), alert(at(30 - 29, 9, 0), 'c'),
      alert(at(0, 23, 0), 'd')], now);
    expect(groups.map((g) => [g.daysAgo, g.alerts.map((a) => a.key).join('')])).toEqual([[0, 'ab'], [0, 'c'], [1, 'd']]);
  });

  it('bell label', () => {
    expect(bellLabel(0)).toBeNull();
    expect(bellLabel(7)).toBe('7');
    expect(bellLabel(140)).toBe('99+');
  });
});
