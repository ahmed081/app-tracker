// Google Play panels on an app page (Milestones 11.1 and 11.2): at-a-glance bar,
// ranks in every chart, installs, reviews, comparison with similar apps, the
// developer's games, review insights and listing changes. Google Play part only: for an
// App Store app this renders nothing and asks the server for nothing.
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { AppResponse } from '@/api/types';
import { Link } from 'react-router';
import type { PortfolioSort } from '@/api/playTypes';
import { installsGrowth, installsSeries, reviewSummary, showsPlayExtras } from '@/domain/play';
import { listingMarkers } from '@/domain/playAppPage';
import { useStorePaths } from '@/features/store/useStore';
import type { ListingMark } from '@/components/charts/RankHistoryChart';
import { CompareTable } from './CompareTable';
import { DeveloperSummary, GamesTable, PANEL_GAMES, SeeAllLink, SortControl } from './DeveloperGames';
import { GlanceBar } from './GlanceBar';
import { LaunchStatus } from './LaunchStatus';
import { ListingTimeline } from './ListingTimeline';
import { RankMatrix } from './RankMatrix';
import { ReviewInsights } from './ReviewInsights';
import { useResource } from '@/features/remote/useResource';
import { useFormat } from '@/i18n/format';
import { Panel } from '@/components/ui/Panel';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { EmptyState, SkeletonRows } from '@/components/ui/States';
import { ValueLine } from './ValueLine';

export function PlayAppPanels({ app }: { app: AppResponse }) {
  if (!showsPlayExtras(app.store)) return null;
  return <Panels appId={app.storeAppId} />;
}

/** Spec order (M11.2 §2): launch, installs and reviews, compare, developer's games, review insights, listing changes. */
function Panels({ appId }: { appId: string }) {
  const glance = useResource('playGlance', { appId });
  return (
    <div className="space-y-6" data-testid="play-extras">
      {glance.data && <LaunchStatus glance={glance.data} />}
      <div className="grid gap-6 lg:grid-cols-2">
        <InstallsPanel appId={appId} />
        <ReviewsPanel appId={appId} />
      </div>
      <CompareSlot appId={appId} />
      <DeveloperGamesPanel appId={appId} developer={glance.data ? glance.data.developerId ?? glance.data.developer : null} />
      <ReviewInsightsSlot appId={appId} />
      <ListingSlot appId={appId} />
    </div>
  );
}

/** Item 1: the at-a-glance bar under the app's name. Nothing for the App Store. */
export function PlayStatusLine({ app }: { app: AppResponse }) {
  if (!showsPlayExtras(app.store)) return null;
  return <GlanceSlot appId={app.storeAppId} />;
}

function GlanceSlot({ appId }: { appId: string }) {
  const glance = useResource('playGlance', { appId });
  return glance.data ? <GlanceBar glance={glance.data} /> : null;
}

/** Item 2: where the app ranks. Nothing for the App Store. */
export function PlayRanks({ app }: { app: AppResponse }) {
  if (!showsPlayExtras(app.store)) return null;
  return <RanksSlot appId={app.storeAppId} />;
}

function RanksSlot({ appId }: { appId: string }) {
  const ranks = useResource('playRanks', { appId });
  return ranks.data ? <RankMatrix data={ranks.data} /> : null;
}

/** The developer's name in the header: a link to the developer page on Google Play, plain text otherwise. */
export function DeveloperName({ app, name }: { app: AppResponse; name: string | null }) {
  if (!showsPlayExtras(app.store) || !name) return <span>{name}</span>;
  return <DeveloperLink appId={app.storeAppId} name={name} />;
}

function DeveloperLink({ appId, name }: { appId: string; name: string }) {
  const paths = useStorePaths();
  const glance = useResource('playGlance', { appId });
  return (
    <Link to={paths.developer(glance.data?.developerId ?? name)} dir="auto" className="font-medium text-felt hover:underline">{name}</Link>
  );
}

/** Items 3 and 4 on the ranking graph: title and icon changes (Google Play only; none and no request otherwise). */
export function usePlayListingMarkers(app: AppResponse): ListingMark[] {
  const play = showsPlayExtras(app.store);
  const changes = useResource('playListingChanges', play ? { appId: app.storeAppId, range: '1y' } : null);
  return useMemo(() => (play ? listingMarkers(changes.data?.changes ?? []) : []), [play, changes.data]);
}

function CompareSlot({ appId }: { appId: string }) {
  const compare = useResource('playCompare', { appId });
  return compare.data ? <CompareTable data={compare.data} /> : null;
}

function ReviewInsightsSlot({ appId }: { appId: string }) {
  const insights = useResource('playReviewInsights', { appId, range: '30d' });
  return insights.data ? <ReviewInsights data={insights.data} /> : null;
}

function ListingSlot({ appId }: { appId: string }) {
  const changes = useResource('playListingChanges', { appId, range: '1y' });
  return changes.data ? <ListingTimeline data={changes.data} /> : null;
}

function DeveloperGamesPanel({ appId, developer }: { appId: string; developer: string | null }) {
  const { t } = useTranslation();
  const [sort, setSort] = useState<PortfolioSort>('newest');
  const dev = useResource('playDeveloper', developer ? { developer, sort, limit: PANEL_GAMES, app: appId } : null);
  if (!developer || (dev.error && !dev.data)) return null;
  return (
    <Panel title={t('playPage.developer.title')} bodyClassName="px-0 pb-3"
      description={dev.data ? <DeveloperSummary data={dev.data} /> : undefined}
      action={<div className="flex flex-wrap items-center gap-3"><SortControl value={sort} onChange={setSort} /><SeeAllLink developerId={developer} /></div>}>
      {dev.isLoading && !dev.data ? <div className="px-5"><SkeletonRows rows={4} /></div> : <GamesTable games={dev.data?.listed ?? []} />}
    </Panel>
  );
}

const RANGES = ['30d', '90d', '1y'] as const;

function InstallsPanel({ appId }: { appId: string }) {
  const { t } = useTranslation();
  const f = useFormat();
  const [range, setRange] = useState<(typeof RANGES)[number]>('30d');
  const installs = useResource('playInstalls', { appId, range });
  const d = installs.data;
  const points = useMemo(() => (d ? installsSeries(d.days, d.precise) : []), [d]);
  const growth = installsGrowth(points);
  const last = d?.days[d.days.length - 1];
  return (
    <Panel title={t('play.installs.title')} description={t('play.installs.hint')}
      action={<SegmentedControl label={t('play.installs.title')} value={range} onChange={setRange}
        options={RANGES.map((r) => ({ value: r, label: t(`play.installs.range.${r}`) }))} />}>
      {installs.isLoading && !d ? <SkeletonRows rows={3} /> : !last ? <EmptyState>{t('play.installs.none')}</EmptyState> : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <span className="tnum text-[22px] font-semibold text-ink">{last.text ?? f.compact(last.min)}</span>
            {d!.precise && last.max != null && (
              <span className="tnum text-[13px] text-ink-2">{t('play.installs.precise', { value: f.number(last.max) })}</span>
            )}
            {growth != null && (
              <span className={growth > 0 ? 'tnum text-[13px] font-medium text-up' : 'tnum text-[13px] text-ink-3'}>
                {growth > 0 ? '▲ ' : ''}{t('play.installs.growth', { percent: f.number(growth) })}
              </span>
            )}
          </div>
          <ValueLine points={points} />
          {d!.milestones.length > 0 && (
            <ul className="space-y-1 text-[12.5px] text-ink-2">
              {d!.milestones.slice(-3).reverse().map((m) => (
                <li key={m.day}>{t('play.installs.milestone', { date: f.date(m.day), from: m.from ?? '—', to: m.to ?? '—' })}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Panel>
  );
}

function ReviewsPanel({ appId }: { appId: string }) {
  const { t } = useTranslation();
  const f = useFormat();
  const reviews = useResource('playReviews', { appId, range: '7d' });
  const d = reviews.data;
  const sum = useMemo(() => reviewSummary(d?.days ?? []), [d]);
  return (
    <Panel title={t('play.reviews.title')} description={t('play.reviews.sample', { language: f.language(d?.language ?? 'en') })}>
      {reviews.isLoading && !d ? <SkeletonRows rows={4} /> : sum.total === 0 ? <EmptyState>{t('play.reviews.none')}</EmptyState> : (
        <div className="space-y-4">
          <p className="text-[13px] text-ink-2">
            {t('play.reviews.summary', { count: sum.total, average: f.number(sum.average), replies: sum.replyShare })}
          </p>
          <ol className="space-y-1" aria-label={t('play.reviews.stars')}>
            {[5, 4, 3, 2, 1].map((star) => (
              <li key={star} className="flex items-center gap-2 text-[12px] text-ink-2">
                <span className="tnum w-6 shrink-0">{star}★</span>
                <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2" dir="ltr">
                  <span className="block h-full rounded-full bg-felt" style={{ width: `${sum.shares[star - 1]}%` }} />
                </span>
                <span className="tnum w-9 shrink-0 text-end">{sum.shares[star - 1]}%</span>
              </li>
            ))}
          </ol>
          <ul className="divide-y divide-line">
            {d!.latest.slice(0, 4).map((r, i) => (
              <li key={`${r.date}-${i}`} className="py-2 text-[13px]">
                <p className="text-[12px] text-ink-3">
                  {r.score != null ? `${r.score}★ · ` : ''}{f.date(r.date)}{r.version ? ` · ${r.version}` : ''}
                  {r.replied ? ` · ${t('play.reviews.replied')}` : ''}
                </p>
                {r.text && <p dir="auto" className="mt-0.5 line-clamp-3 text-ink">{r.text}</p>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Panel>
  );
}
