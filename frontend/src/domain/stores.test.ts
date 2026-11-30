import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  appIdOf, legacyTarget, storeFromSlug, storeOfAppId, storeOfChartKey, storeOfPath, storePaths, switchTarget,
} from './stores';
import { loadPreferences, STORAGE_KEY } from '@/features/preferences/preferencesSlice';

describe('stores', () => {
  it('tell the store from an app id, a chart key and a path', () => {
    expect(storeOfAppId('1234567890')).toBe('apple');
    expect(storeOfAppId('com.example.casino')).toBe('play');
    expect(storeOfAppId('not an id')).toBeNull();
    expect(storeOfChartKey('ph/7006/top-free')).toBe('apple');
    expect(storeOfChartKey('ph/900006/top-free')).toBe('play');
    expect(storeOfPath('/google-play/radar')).toBe('play');
    expect(storeOfPath('/app-store')).toBe('apple');
    expect(storeOfPath('/radar')).toBeNull();
    expect(storeFromSlug('app-store')).toBe('apple');
    expect(appIdOf({ appleAppId: '42', storeAppId: '42' })).toBe('42');
    expect(appIdOf({ appleAppId: null, storeAppId: 'com.x.y' })).toBe('com.x.y');
  });

  it('build every link inside the part', () => {
    const play = storePaths('play');
    expect(play.home).toBe('/google-play');
    expect(play.chart('ph/900006/top-free')).toBe('/google-play/charts/ph/900006/top-free');
    expect(play.movers('ph/900006/top-free')).toBe('/google-play/charts/ph/900006/top-free/movers');
    expect(play.app('com.x.y', 'ph/900006/top-free')).toBe('/google-play/apps/com.x.y?chart=ph%2F900006%2Ftop-free');
    expect(play.search('lucky 7')).toBe('/google-play/search?q=lucky%207');
    expect(storePaths('apple').settings('rules')).toBe('/app-store/settings/rules');
  });

  it('send old addresses to the App Store, except Play app ids', () => {
    expect(legacyTarget('/charts/ph/7006/top-free', '?x=1')).toBe('/app-store/charts/ph/7006/top-free?x=1');
    expect(legacyTarget('/apps/123', '?chart=a')).toBe('/app-store/apps/123?chart=a');
    expect(legacyTarget('/apps/com.x.y')).toBe('/google-play/apps/com.x.y');
    expect(legacyTarget('/settings/status')).toBe('/app-store/settings/status');
  });

  it('are never written by hand in pages and components (an absolute path leaves the Google Play part)', () => {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) walk(p);
        else if (name.endsWith('.tsx')) files.push(p);
      }
    };
    walk(join(__dirname, '..', 'pages'));
    walk(join(__dirname, '..', 'components'));
    // to="/x", to={`/x`}, href="/x", navigate('/x'): an absolute path written by hand.
    const handWritten = /\b(to|href)=(\{\s*)?["'`]\/(?!\/)|navigate\(\s*["'`]\//;
    const offenders = files.flatMap((f) => readFileSync(f, 'utf8').split('\n')
      .map((line, i) => (handWritten.test(line) ? `${f}:${i + 1}` : null)).filter(Boolean));
    expect(offenders).toEqual([]);
  });

  it('switch parts: lists keep their place, charts and apps go home', () => {
    expect(switchTarget('/app-store/settings/rules', 'play')).toBe('/google-play/settings/rules');
    expect(switchTarget('/app-store/watchlist', 'play')).toBe('/google-play/watchlist');
    expect(switchTarget('/app-store/apps/123', 'play')).toBe('/google-play');
    expect(switchTarget('/google-play/charts/ph/900006/top-free', 'apple')).toBe('/app-store');
  });
});

describe('preferences', () => {
  afterEach(() => vi.unstubAllGlobals());
  const stubStorage = (value: unknown) => vi.stubGlobal('localStorage', {
    getItem: (k: string) => (k === STORAGE_KEY ? JSON.stringify(value) : null), setItem: () => {}, removeItem: () => {},
  });

  it('keep a chart and window saved before the two parts as the App Store\'s', () => {
    stubStorage({ language: 'ar', chartKey: 'ph/7006/top-free', window: '7d' });
    const p = loadPreferences();
    expect(p.language).toBe('ar');
    expect(p.store).toBe('apple');
    expect(p.parts.apple).toEqual({ chartKey: 'ph/7006/top-free', window: '7d' });
    expect(p.parts.play).toEqual({ chartKey: null, window: '24h' });
  });

  it('read each part on its own and ignore bad values', () => {
    stubStorage({ store: 'play', parts: { apple: { chartKey: 'a', window: '1h' }, play: { chartKey: 'b', window: 'nope' } } });
    const p = loadPreferences();
    expect(p.store).toBe('play');
    expect(p.parts.apple).toEqual({ chartKey: 'a', window: '1h' });
    expect(p.parts.play).toEqual({ chartKey: 'b', window: '24h' });
  });
});
