// The header's bell: unread alerts of the current part (store), refreshed with
// the shared 5-minute cycle and when the tab comes back.
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { NavLink } from 'react-router';
import { Bell } from 'lucide-react';
import { bellLabel } from '@/domain/alerts';
import { useResource } from '@/features/remote/useResource';
import { useStore, useStorePaths } from '@/features/store/useStore';
import { cn } from '@/components/ui/cn';

export function AlertBell() {
  const { t } = useTranslation();
  const store = useStore();
  const paths = useStorePaths();
  const count = useResource('alertCount', useMemo(() => ({ store }), [store]));
  const unread = count.data?.unread ?? 0;
  const label = bellLabel(unread);
  return (
    <NavLink to={paths.alerts} title={t('alerts.bell', { count: unread })} aria-label={t('alerts.bell', { count: unread })}
      className={({ isActive }) => cn('relative rounded-md p-2 hover:bg-surface-2 hover:text-ink', isActive ? 'text-felt' : 'text-ink-2')}>
      <Bell aria-hidden className="size-4" />
      {label && (
        <span aria-hidden dir="ltr"
          className="tnum absolute -end-0.5 -top-0.5 min-w-[1.1rem] rounded-full bg-down px-1 text-center text-[10.5px] font-semibold leading-[1.1rem] text-surface">
          {label}
        </span>
      )}
    </NavLink>
  );
}
