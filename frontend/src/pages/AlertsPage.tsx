// Alerts of the current part (Milestone 9): the events that match a followed
// app's, chart's or developer's rule, newest first, grouped by hour, with
// filters, "Load more" and "Mark all as seen".
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { BellOff, CheckCheck } from 'lucide-react';
import type { AlertsResponse } from '@/api/watchTypes';
import { filterTypes } from '@/domain/alerts';
import { parseChartKey } from '@/domain/charts';
import { useMutation } from '@/features/manage/useMutation';
import { useResource } from '@/features/remote/useResource';
import { useStore, useStorePaths } from '@/features/store/useStore';
import { flag, useFormat } from '@/i18n/format';
import { AlertList } from '@/components/alerts/AlertList';
import { Button } from '@/components/ui/Button';
import { Panel } from '@/components/ui/Panel';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Select } from '@/components/ui/Select';
import { EmptyState, ErrorState, SkeletonRows } from '@/components/ui/States';

const WINDOWS = ['24h', '7d', '30d'] as const;
type Window = (typeof WINDOWS)[number];

export function AlertsPage() {
  const { t } = useTranslation();
  const f = useFormat();
  const store = useStore();
  const [window, setWindow] = useState<Window>('7d');
  const [chart, setChart] = useState('all');
  const [type, setType] = useState('all');
  const [pages, setPages] = useState<string[]>([]);
  const filters = useMemo(() => ({
    store, window, ...(chart !== 'all' ? { chart } : {}), ...(type !== 'all' ? { type } : {}),
  }), [store, window, chart, type]);
  const first = useResource('alerts', filters);
  const count = useResource('alertCount', useMemo(() => ({ store }), [store]));
  const charts = useResource('charts', useMemo(() => ({ store }), [store]));
  const seen = useMutation('markAlertsSeen');
  const reset = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setPages([]);
  };

  const chartLabel = (key: string) => {
    const ref = parseChartKey(key);
    if (!ref) return key;
    const name = charts.data?.find((c) => c.key === key)?.genreName ?? String(ref.genreId);
    return `${flag(ref.country)} ${f.country(ref.country)} · ${f.genre(ref.genreId, name)} · ${f.chartType(ref.type)}`;
  };
  const last = pages.length === 0 ? first.data : undefined;
  const unread = count.data?.unread ?? 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight text-ink">{t('alerts.title')}</h1>
          <p className="mt-1 text-[13.5px] text-ink-3">
            {t('alerts.subtitle')}{' '}
            {count.data && (count.data.seenAt ? t('alerts.seenAt', { when: f.relative(count.data.seenAt) }) : t('alerts.neverSeen'))}
          </p>
        </div>
        <Button icon={<CheckCheck aria-hidden className="size-4" />} disabled={unread === 0} busy={seen.saving}
          onClick={() => seen.run({ store })}>
          {t('alerts.markSeen', { count: unread })}
        </Button>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <Select label={t('alerts.chart')} showLabel value={chart} onChange={reset(setChart)} className="w-72 max-w-full"
          options={[{ value: 'all', label: t('watchlist.allCharts') },
            ...(charts.data ?? []).map((c) => ({ value: c.key, label: chartLabel(c.key) }))]} />
        <Select label={t('alerts.type')} showLabel value={type} onChange={reset(setType)} className="w-60 max-w-full"
          options={[{ value: 'all', label: t('alerts.allTypes') }, ...filterTypes(store).map((x) => ({ value: x, label: t(`rules.type.${x}`) }))]} />
        <div className="flex flex-col gap-1">
          <span aria-hidden className="text-[12px] text-ink-3">{t('window.label')}</span>
          <SegmentedControl label={t('window.label')} value={window} onChange={reset(setWindow)}
            options={WINDOWS.map((w) => ({ value: w, label: t(`window.short.${w}`) }))} />
        </div>
      </div>

      <Panel>
        {first.isLoading && !first.data ? <SkeletonRows rows={6} />
          : first.error && !first.data ? <ErrorState error={first.error} onRetry={first.reload} />
            : first.data && first.data.alerts.length === 0 ? <NoAlerts />
              : (
                <div className="space-y-4">
                  {first.data && <AlertList alerts={first.data.alerts} />}
                  {pages.map((before, i) => (
                    <MorePage key={before} filters={filters} before={before}
                      onNext={i === pages.length - 1 ? (next) => setPages([...pages, next]) : undefined} />
                  ))}
                  {last?.next && (
                    <div className="flex justify-center">
                      <Button onClick={() => setPages([last.next!])}>{t('alerts.loadMore')}</Button>
                    </div>
                  )}
                </div>
              )}
      </Panel>
    </div>
  );
}

/** One more page; the last one offers "Load more" again. */
function MorePage({ filters, before, onNext }: {
  filters: { store: AlertsResponse['store']; window: string; chart?: string; type?: string }; before: string;
  onNext?: (next: string) => void;
}) {
  const { t } = useTranslation();
  const page = useResource('alerts', useMemo(() => ({ ...filters, before }), [filters, before]));
  if (page.isLoading && !page.data) return <SkeletonRows rows={3} />;
  if (page.error && !page.data) return <ErrorState error={page.error} onRetry={page.reload} />;
  return (
    <>
      <AlertList alerts={page.data?.alerts ?? []} />
      {onNext && page.data?.next && (
        <div className="flex justify-center"><Button onClick={() => onNext(page.data!.next!)}>{t('alerts.loadMore')}</Button></div>
      )}
    </>
  );
}

function NoAlerts() {
  const { t } = useTranslation();
  const paths = useStorePaths();
  return (
    <EmptyState>
      <span className="flex flex-col items-center gap-2">
        <BellOff aria-hidden className="size-5 text-ink-3" />
        <span>{t('alerts.empty')}</span>
        <Link to={paths.watchlist} className="font-medium text-felt hover:underline">{t('alerts.toWatchlist')}</Link>
      </span>
    </EmptyState>
  );
}
