import { createBrowserRouter, Navigate, type RouteObject } from 'react-router';
import { AppShell } from '@/components/layout/AppShell';
import { LegacyRedirect, StorePart, StoreHome } from '@/components/layout/StorePart';
import { OverviewPage } from '@/pages/OverviewPage';
import { NotFoundPage } from '@/pages/NotFoundPage';
import { STORES, storeSlug } from '@/domain/stores';

// The pages of one part. Both parts share them; useStore() tells a page which store it shows.
// Pages load on demand, so the charting library is fetched only when a page needs it.
const partPages = (): RouteObject[] => [
  { index: true, element: <OverviewPage /> },
  { path: 'charts/:country/:genreId/:type', lazy: async () => ({ Component: (await import('@/pages/RankingPage')).RankingPage }) },
  { path: 'charts/:country/:genreId/:type/movers', lazy: async () => ({ Component: (await import('@/pages/MoversPage')).MoversPage }) },
  { path: 'apps/:appId', lazy: async () => ({ Component: (await import('@/pages/AppPage')).AppPage }) },
  { path: 'alerts', lazy: async () => ({ Component: (await import('@/pages/AlertsPage')).AlertsPage }) },
  { path: 'watchlist', lazy: async () => ({ Component: (await import('@/pages/WatchlistPage')).WatchlistPage }) },
  { path: 'radar', lazy: async () => ({ Component: (await import('@/pages/RadarPage')).RadarPage }) },
  { path: 'developers/:developerId', lazy: async () => ({ Component: (await import('@/pages/DeveloperPage')).DeveloperPage }) },
  { path: 'upcoming', lazy: async () => ({ Component: (await import('@/pages/UpcomingPage')).UpcomingPage }) },
  { path: 'search', lazy: async () => ({ Component: (await import('@/pages/SearchPage')).SearchPage }) },
  {
    path: 'settings',
    lazy: async () => ({ Component: (await import('@/pages/settings/SettingsLayout')).SettingsLayout }),
    children: [
      { index: true, element: <Navigate to="tracking" replace /> },
      { path: 'tracking', lazy: async () => ({ Component: (await import('@/pages/settings/TrackingPage')).TrackingPage }) },
      { path: 'countries', lazy: async () => ({ Component: (await import('@/pages/settings/CountriesPage')).CountriesPage }) },
      { path: 'rules', lazy: async () => ({ Component: (await import('@/pages/settings/RulesPage')).RulesPage }) },
      { path: 'extras', lazy: async () => ({ Component: (await import('@/pages/settings/PlayExtrasPage')).PlayExtrasPage }) },
      { path: 'status', lazy: async () => ({ Component: (await import('@/pages/settings/StatusPage')).StatusPage }) },
    ],
  },
  { path: '*', element: <NotFoundPage /> },
];

// Addresses from before the two parts: they were all the App Store's.
const LEGACY = ['charts/*', 'apps/*', 'watchlist', 'alerts', 'radar', 'search', 'settings', 'settings/*'];

export const router = createBrowserRouter([
  {
    element: <AppShell />,
    children: [
      { path: '/', element: <StoreHome /> },
      ...STORES.map((store) => ({ path: `/${storeSlug(store)}`, element: <StorePart store={store} />, children: partPages() })),
      ...LEGACY.map((path) => ({ path: `/${path}`, element: <LegacyRedirect /> })),
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]);
