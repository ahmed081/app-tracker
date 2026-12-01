// The two stores (Milestone 11). The site has one independent part per store:
// /app-store/... and /google-play/... Nothing links an app across stores.
// Pure rules only; the current store comes from features/store/useStore.

export type Store = 'apple' | 'play';
export const STORES: readonly Store[] = ['apple', 'play'];

const SLUGS: Record<Store, string> = { apple: 'app-store', play: 'google-play' };

/** URL segment of a store's part: "app-store" or "google-play". */
export const storeSlug = (store: Store): string => SLUGS[store];

export function storeFromSlug(slug: string | undefined): Store | null {
  const found = (Object.entries(SLUGS) as [Store, string][]).find(([, s]) => s === slug);
  return found ? found[0] : null;
}

export function isStore(value: unknown): value is Store {
  return value === 'apple' || value === 'play';
}

/** The store a pathname belongs to ("/google-play/radar" → play), null for paths outside both parts. */
export function storeOfPath(pathname: string): Store | null {
  return storeFromSlug(pathname.split('/')[1]);
}

const APPLE_ID = /^\d+$/;
const PACKAGE_NAME = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+$/;

/** Apple App IDs are digits; Google Play ids are package names. The two forms cannot collide. */
export function storeOfAppId(id: string): Store | null {
  if (APPLE_ID.test(id)) return 'apple';
  if (PACKAGE_NAME.test(id)) return 'play';
  return null;
}

/** Google Play category ids start at 900000 (collector/db/play.sql). */
export function storeOfGenre(genreId: number): Store {
  return genreId >= 900000 ? 'play' : 'apple';
}

/** "ph/900006/top-free" → play */
export function storeOfChartKey(key: string): Store {
  return storeOfGenre(Number(key.split('/')[1]));
}

/** An app's id in its store. Older responses have only appleAppId. */
export function appIdOf(app: { storeAppId?: string | null; appleAppId?: string | null }): string {
  return app.storeAppId ?? app.appleAppId ?? '';
}

/** "/charts/x" inside a store's part: "/google-play/charts/x". "/" is the part's home. */
export function storePath(store: Store, path: string): string {
  return `/${SLUGS[store]}${path === '/' ? '' : path}`;
}

/** Every page path of one part. Pages never write a path by hand. */
export function storePaths(store: Store) {
  const p = (path: string) => storePath(store, path);
  return {
    store,
    home: p('/'),
    chart: (key: string) => p(`/charts/${key}`),
    movers: (key: string) => p(`/charts/${key}/movers`),
    app: (id: string, chartKey?: string | null) =>
      p(`/apps/${encodeURIComponent(id)}${chartKey ? `?chart=${encodeURIComponent(chartKey)}` : ''}`),
    watchlist: p('/watchlist'),
    alerts: p('/alerts'),
    radar: p('/radar'),
    /** Google Play only (Milestone 11.1). */
    upcoming: p('/upcoming'),
    /** Google Play only (Milestone 11.2): a developer id or name. */
    developer: (id: string) => p(`/developers/${encodeURIComponent(id)}`),
    search: (q: string) => p(`/search?q=${encodeURIComponent(q)}`),
    settings: (tab?: string) => p(`/settings${tab ? `/${tab}` : ''}`),
  };
}

export type StorePaths = ReturnType<typeof storePaths>;

/**
 * Where an old address (before the two parts) goes: everything was the App Store,
 * except an app page given a package name, which is a Google Play app.
 */
export function legacyTarget(pathname: string, search = ''): string {
  const app = pathname.match(/^\/apps\/([^/]+)/);
  const store = app && storeOfAppId(decodeURIComponent(app[1]!)) === 'play' ? 'play' : 'apple';
  return `${storePath(store, pathname)}${search}`;
}

/**
 * The same page in the other part, for the store switch: list pages keep their
 * place; a chart or an app page goes to the other part's home (nothing links
 * a chart or an app across stores).
 */
export function switchTarget(pathname: string, to: Store): string {
  const rest = pathname.split('/').slice(2).join('/');
  const section = rest.split('/')[0] ?? '';
  if (['watchlist', 'radar', 'settings'].includes(section)) return storePath(to, `/${rest}`);
  return storePath(to, '/');
}
