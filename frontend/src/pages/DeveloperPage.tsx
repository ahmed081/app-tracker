// A Google Play developer's games (Milestone 11.2, item 8): header, portfolio
// table with filters, a rank chart of the charted games and a release timeline.
// The App Store has no such page.
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import { ExternalLink } from 'lucide-react';
import type { PortfolioFilter, PortfolioSort } from '@/api/playTypes';
import { showsPlayExtras } from '@/domain/play';
import { PORTFOLIO_FILTERS, releasesByMonth } from '@/domain/playAppPage';
import { useResource } from '@/features/remote/useResource';
import { useStore } from '@/features/store/useStore';
import { useFormat } from '@/i18n/format';
import { BumpChart } from '@/components/charts/BumpChart';
import { DeveloperSummary, GamesTable, SortControl } from '@/components/play/DeveloperGames';
import { FollowButton } from '@/components/app/FollowButton';
import { Panel } from '@/components/ui/Panel';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { EmptyState, ErrorState, Skeleton, SkeletonRows } from '@/components/ui/States';
import { NotFoundPage } from './NotFoundPage';

export function DeveloperPage() {
  const store = useStore();
  return showsPlayExtras(store) ? <Developer /> : <NotFoundPage />;
}

function Developer() {
  const { t } = useTranslation();
  const f = useFormat();
  const { developerId = '' } = useParams();
  const [sort, setSort] = useState<PortfolioSort>('newest');
  const [filter, setFilter] = useState<PortfolioFilter>('all');
  const all = useResource('playDeveloper', useMemo(() => ({ developer: developerId, sort }), [developerId, sort]));
  const listed = useResource('playDeveloper', useMemo(() => ({ developer: developerId, sort, filter }), [developerId, sort, filter]));
  const ranks = useResource('playDeveloperRanks', useMemo(() => ({ developer: developerId, range: '30d' }), [developerId]));
  const months = useMemo(() => releasesByMonth(all.data?.listed ?? []), [all.data]);

  if (all.isLoading && !all.data) return <SkeletonRows rows={8} />;
  if (all.error && !all.data) {
    return all.error.status === 404 ? <EmptyState>{t('playPage.developer.notFound')}</EmptyState>
      : <ErrorState error={all.error} onRetry={all.reload} />;
  }
  const d = all.data!;
  const maxMonth = Math.max(1, ...months.map((m) => m.released + m.preregistration));
  return (
    <div className="space-y-6">
      <header className="space-y-1.5">
        <p className="text-[12.5px] font-medium uppercase tracking-wide text-ink-3">{t('playPage.developer.page')}</p>
        <div className="flex flex-wrap items-center gap-3">
          <h1 dir="auto" className="text-[24px] font-semibold leading-tight tracking-tight text-ink">{d.developer}</h1>
          <FollowButton variant="label" target={{ kind: 'DEVELOPER', developerId: d.developer, store: 'play' }} name={d.developer} />
        </div>
        <DeveloperSummary data={d} />
        <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-ink-2">
          {d.firstSeenAt && <span>{t('playPage.developer.trackedSince', { date: f.date(d.firstSeenAt) })}</span>}
          {d.website && /^https?:\/\//.test(d.website) && (
            <a href={d.website} target="_blank" rel="noreferrer nofollow" className="inline-flex items-center gap-1 font-medium text-felt hover:underline">
              {t('playPage.developer.website')}<ExternalLink aria-hidden className="size-3.5" />
            </a>
          )}
        </p>
      </header>

      <Panel title={t('playPage.developer.portfolio')} bodyClassName="px-0 pb-3"
        action={<SortControl value={sort} onChange={setSort} />}>
        <div className="px-5 pb-3">
          <SegmentedControl size="sm" label={t('playPage.developer.filter')} value={filter} onChange={setFilter}
            options={PORTFOLIO_FILTERS.map((x) => ({ value: x, label: t(`playPage.developer.filterBy.${x}`) }))} />
        </div>
        {listed.isLoading && !listed.data ? <div className="px-5"><SkeletonRows rows={5} /></div>
          : <GamesTable games={listed.data?.listed ?? []} firstSeen />}
      </Panel>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Panel title={t('playPage.developer.rankChart')} description={t('playPage.developer.rankChartHint')}>
          {ranks.isLoading && !ranks.data ? <Skeleton className="h-[260px]" />
            : (ranks.data?.series.length ?? 0) === 0 ? <EmptyState>{t('playPage.developer.noRanks')}</EmptyState>
              : <BumpChart series={ranks.data!.series} height={260} />}
        </Panel>
        <Panel title={t('playPage.developer.timeline')}>
          {months.length === 0 ? <EmptyState>{t('playPage.developer.none')}</EmptyState> : (
            <ul className="space-y-1.5 text-[12.5px]">
              {months.map((m) => (
                <li key={m.month} className="grid grid-cols-[5.5rem_minmax(0,1fr)_auto] items-center gap-2">
                  <span className="text-ink-2">{f.monthYear(`${m.month}-01`)}</span>
                  <span dir="ltr" className="flex h-3 overflow-hidden rounded-sm bg-surface-2" aria-hidden>
                    <span className="bg-felt" style={{ width: `${(m.released * 100) / maxMonth}%` }} />
                    <span className="bg-amber-500" style={{ width: `${(m.preregistration * 100) / maxMonth}%` }} />
                  </span>
                  <span className="tnum text-ink-2">
                    {t('playPage.developer.released_n', { count: m.released })}
                    {m.preregistration > 0 && ` · ${t('playPage.developer.prereg_n', { count: m.preregistration })}`}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
