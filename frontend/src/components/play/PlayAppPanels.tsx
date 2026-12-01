// Google Play extras on an app page (Milestone 11.1): status, installs, reviews,
// similar apps and the developer's other games. Google Play part only: for an
// App Store app this renders nothing and asks the server for nothing.
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { AppResponse } from '@/api/types';
import type { ListedApp } from '@/api/playTypes';
import { daysBetween, installsGrowth, installsSeries, reviewSummary, showsPlayExtras, statusBadges, todayUtc } from '@/domain/play';
import { useResource } from '@/features/remote/useResource';
import { useFormat } from '@/i18n/format';
import { AppLabel } from '@/components/app/AppLabel';
import { Panel } from '@/components/ui/Panel';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { EmptyState, SkeletonRows } from '@/components/ui/States';
import { ValueLine } from './ValueLine';

export function PlayAppPanels({ app }: { app: AppResponse }) {
  if (!showsPlayExtras(app.store)) return null;
  return (
    <div className="space-y-6" data-testid="play-extras">
      <div className="grid gap-6 lg:grid-cols-2">
        <InstallsPanel appId={app.storeAppId} />
        <ReviewsPanel appId={app.storeAppId} />
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <SimilarPanel appId={app.storeAppId} />
        <DeveloperPanel appId={app.storeAppId} />
      </div>
    </div>
  );
}

/** Launch status and business-model badges, under the app's name. Nothing for the App Store. */
export function PlayStatusLine({ app }: { app: AppResponse }) {
  if (!showsPlayExtras(app.store)) return null;
  return <StatusLine appId={app.storeAppId} />;
}

function StatusLine({ appId }: { appId: string }) {
  const { t } = useTranslation();
  const f = useFormat();
  const status = useResource('playStatus', { appId });
  const s = status.data;
  if (!s?.status) return null;
  const today = todayUtc();
  const badges = statusBadges(s.status);
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-[12.5px]">
      {badges.map((b) => (
        <span key={b} className="rounded-full border border-line bg-surface-2 px-2 py-0.5 font-medium text-ink-2"
          title={b === 'iap' && s.status!.iapRange ? s.status!.iapRange : undefined}>
          {t(`play.badge.${b}`)}
        </span>
      ))}
      {s.upcomingSince && (
        <span className="text-ink-3">{t('play.status.upcomingSince', { date: f.date(s.upcomingSince), count: daysBetween(s.upcomingSince, today) })}</span>
      )}
      {s.launchedOn && (
        <span className="text-ink-3">{t('play.status.launchedOn', { date: f.date(s.launchedOn), count: daysBetween(s.launchedOn, today) })}</span>
      )}
    </div>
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

function SimilarPanel({ appId }: { appId: string }) {
  const { t } = useTranslation();
  const similar = useResource('playSimilar', { appId });
  return (
    <Panel title={t('play.similar.title')} description={t('play.similar.hint')}>
      <ListedApps loading={similar.isLoading && !similar.data} apps={similar.data?.apps ?? []} empty={t('play.similar.none')} />
    </Panel>
  );
}

function DeveloperPanel({ appId }: { appId: string }) {
  const { t } = useTranslation();
  const dev = useResource('playDeveloperApps', { appId });
  const others = (dev.data?.apps ?? []).filter((a) => a.app.storeAppId !== appId);
  return (
    <Panel title={t('play.developer.title')} description={dev.data?.developer ?? undefined}>
      <ListedApps loading={dev.isLoading && !dev.data} apps={others} empty={t('play.developer.none')} />
    </Panel>
  );
}

/** Apps of a Google list, with their best current rank when they chart. */
export function ListedApps({ apps, loading, empty, limit = 8 }: { apps: ListedApp[]; loading: boolean; empty: string; limit?: number }) {
  const { t } = useTranslation();
  const f = useFormat();
  if (loading) return <SkeletonRows rows={4} />;
  if (apps.length === 0) return <EmptyState>{empty}</EmptyState>;
  return (
    <ul className="divide-y divide-line">
      {apps.slice(0, limit).map((a) => (
        <li key={a.app.storeAppId} className="flex items-center justify-between gap-3 py-2">
          <AppLabel app={a.app} chartKey={a.rank?.chart} size={32} />
          <span className="shrink-0 text-end text-[12px] text-ink-3">
            {a.rank ? <span className="tnum font-medium text-ink">{f.rank(a.rank.rank)}</span> : t('play.notCharted')}
            {a.installsText && <span className="block tnum">{a.installsText}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}
