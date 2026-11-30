import { useMemo } from 'react';
import { useLocation } from 'react-router';
import { useAppDispatch, useAppSelector } from '@/app/hooks';
import { storeOfPath, storePaths, type Store } from '@/domain/stores';
import { preferencesActions, type TimeWindow } from '@/features/preferences/preferencesSlice';

/**
 * The current store: from the URL inside a part (/app-store/..., /google-play/...),
 * otherwise the part last visited. Every page, resource and link uses this:
 * never hard-code a store in a page.
 */
export function useStore(): Store {
  const { pathname } = useLocation();
  const remembered = useAppSelector((s) => s.preferences.store);
  return storeOfPath(pathname) ?? remembered;
}

/** Path builders of the current part. */
export function useStorePaths() {
  const store = useStore();
  return useMemo(() => storePaths(store), [store]);
}

/** The current part's remembered chart and time window, and their setters. */
export function usePartPreferences() {
  const store = useStore();
  const dispatch = useAppDispatch();
  const part = useAppSelector((s) => s.preferences.parts[store]);
  return useMemo(() => ({
    store,
    chartKey: part.chartKey,
    window: part.window,
    setWindow: (window: TimeWindow) => dispatch(preferencesActions.windowChanged({ store, window })),
    setChart: (chartKey: string) => dispatch(preferencesActions.chartSelected({ store, chartKey })),
  }), [store, part.chartKey, part.window, dispatch]);
}

/** `{ store }` for one store's resources and writes (stable between renders). */
export function useInStore() {
  const store = useStore();
  return useMemo(() => ({ store }), [store]);
}
