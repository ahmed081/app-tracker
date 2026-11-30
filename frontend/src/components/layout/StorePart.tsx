import { useEffect } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router';
import { useAppDispatch, useAppSelector } from '@/app/hooks';
import { legacyTarget, storePath, type Store } from '@/domain/stores';
import { preferencesActions } from '@/features/preferences/preferencesSlice';

/** One store's part of the site. Remembers it, so "/" opens it next time. */
export function StorePart({ store }: { store: Store }) {
  const dispatch = useAppDispatch();
  const remembered = useAppSelector((s) => s.preferences.store);
  useEffect(() => {
    if (remembered !== store) dispatch(preferencesActions.storeChanged(store));
  }, [dispatch, remembered, store]);
  return <Outlet />;
}

/** "/" opens the part last visited (the App Store the first time). */
export function StoreHome() {
  const store = useAppSelector((s) => s.preferences.store);
  return <Navigate to={storePath(store, '/')} replace />;
}

/** An address from before the two parts: the same page in the App Store's part. */
export function LegacyRedirect() {
  const { pathname, search } = useLocation();
  return <Navigate to={legacyTarget(pathname, search)} replace />;
}
