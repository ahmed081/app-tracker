import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router';
import { STORES, switchTarget } from '@/domain/stores';
import { useStore } from '@/features/store/useStore';
import { StoreMark } from '@/components/app/StoreMark';
import { cn } from '@/components/ui/cn';

/**
 * Switches between the two parts of the site. List pages (watchlist, Radar,
 * Settings) keep their place; chart and app pages go to the other part's
 * overview, since nothing links a chart or an app across stores.
 */
export function StoreSwitch() {
  const { t } = useTranslation();
  const store = useStore();
  const { pathname } = useLocation();
  return (
    <nav aria-label={t('store.switch')} className="inline-flex rounded-lg border border-line bg-surface-2 p-0.5">
      {STORES.map((s) => (
        <Link key={s} to={switchTarget(pathname, s)} aria-current={s === store ? 'page' : undefined}
          className={cn('rounded-md px-2.5 py-1 text-[12.5px] font-medium',
            s === store ? 'bg-surface text-ink shadow-sm' : 'text-ink-2 hover:text-ink')}>
          <StoreMark store={s} />
        </Link>
      ))}
    </nav>
  );
}
