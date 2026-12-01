import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { Provider } from 'react-redux';
import { createStore } from '@/app/store';
import type { AppResponse } from '@/api/types';
import '@/i18n';
import { PlayAppPanels, PlayStatusLine } from './PlayAppPanels';

const app = (over: Partial<AppResponse>): AppResponse => ({
  appleAppId: '42', store: 'apple', storeAppId: '42', bundleId: null, developer: null, developerAppleId: null,
  releaseDate: null, firstSeenAt: null, lastSeenAt: null, listings: [], charts: [], ...over,
});

const requested = (store: ReturnType<typeof createStore>) =>
  Object.values(store.getState().remote.entries).map((e) => e.resource).sort();

describe('the Google Play extras on an app page', () => {
  beforeEach(() => { vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {}))); });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it('render nothing and ask for nothing on the App Store', () => {
    const store = createStore();
    const { container } = render(<Provider store={store}><PlayStatusLine app={app({})} /><PlayAppPanels app={app({})} /></Provider>);
    expect(container.innerHTML).toBe('');
    expect(requested(store)).toEqual([]);
  });

  it('show their panels for a Google Play app', () => {
    const store = createStore();
    const play = app({ appleAppId: null, store: 'play', storeAppId: 'com.example.game' });
    const { getByTestId } = render(<Provider store={store}><PlayStatusLine app={play} /><PlayAppPanels app={play} /></Provider>);
    expect(getByTestId('play-extras')).toBeTruthy();
    expect(requested(store)).toEqual(['playDeveloperApps', 'playInstalls', 'playReviews', 'playSimilar', 'playStatus']);
  });
});
