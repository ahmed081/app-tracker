import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { Provider } from 'react-redux';
import { createStore } from '@/app/store';
import type { AppResponse } from '@/api/types';
import '@/i18n';
import { MemoryRouter } from 'react-router';
import { DeveloperName, PlayAppPanels, PlayRanks, PlayStatusLine, usePlayListingMarkers } from './PlayAppPanels';

function Markers({ app }: { app: AppResponse }) {
  const marks = usePlayListingMarkers(app);
  return marks.length ? <i>{marks.length}</i> : null;
}

const all = (a: AppResponse) => (
  <MemoryRouter>
    <PlayStatusLine app={a} /><PlayRanks app={a} /><Markers app={a} /><PlayAppPanels app={a} />
  </MemoryRouter>
);

const app = (over: Partial<AppResponse>): AppResponse => ({
  appleAppId: '42', store: 'apple', storeAppId: '42', bundleId: null, developer: null, developerAppleId: null,
  releaseDate: null, firstSeenAt: null, lastSeenAt: null, listings: [], charts: [], ...over,
});

const requested = (store: ReturnType<typeof createStore>) =>
  Object.values(store.getState().remote.entries).map((e) => e.resource).sort();

describe('the Google Play panels on an app page', () => {
  beforeEach(() => { vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {}))); });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it('render nothing and ask for nothing on the App Store', () => {
    const store = createStore();
    const { container } = render(<Provider store={store}>{all(app({}))}</Provider>);
    expect(container.innerHTML).toBe('');
    expect(requested(store)).toEqual([]);
    // The developer's name stays plain text: no link to a developer page.
    const name = render(<Provider store={store}><MemoryRouter><DeveloperName app={app({})} name="Dev" /></MemoryRouter></Provider>);
    expect(name.container.innerHTML).toBe('<span>Dev</span>');
    expect(requested(store)).toEqual([]);
  });

  it('show their panels for a Google Play app', () => {
    const store = createStore();
    const play = app({ appleAppId: null, store: 'play', storeAppId: 'com.example.game' });
    const { getByTestId } = render(<Provider store={store}>{all(play)}</Provider>);
    expect(getByTestId('play-extras')).toBeTruthy();
    expect(requested(store)).toEqual(['playCompare', 'playGlance', 'playInstalls', 'playListingChanges', 'playRanks',
      'playReviewInsights', 'playReviews']);
  });
});
