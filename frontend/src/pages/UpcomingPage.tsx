// Google Play: games in pre-registration and games launched in the last 30 days
// (Milestone 11.1, extra 1). The App Store has no such data: there the page does not exist.
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { UpcomingApp } from '@/api/playTypes';
import { radarCountries } from '@/domain/radar';
import { daysBetween, showsPlayExtras, todayUtc } from '@/domain/play';
import { useResource } from '@/features/remote/useResource';
import { useInStore, useStore } from '@/features/store/useStore';
import { flag, useFormat } from '@/i18n/format';
import { AppLabel } from '@/components/app/AppLabel';
import { Notice } from '@/components/ui/Notice';
import { Panel } from '@/components/ui/Panel';
import { Select } from '@/components/ui/Select';
import { EmptyState, ErrorState, SkeletonRows } from '@/components/ui/States';
import { NotFoundPage } from './NotFoundPage';

export function UpcomingPage() {
  const store = useStore();
  return showsPlayExtras(store) ? <Upcoming /> : <NotFoundPage />;
}

function Upcoming() {
  const { t } = useTranslation();
  const f = useFormat();
  const inStore = useInStore();
  const charts = useResource('charts', inStore);
  const countries = radarCountries(charts.data ?? []);
  const [choice, setChoice] = useState<string | null>(null);
  const country = choice ?? (countries.includes('ph') || countries.length === 0 ? 'ph' : countries[0]!);
  const upcoming = useResource('playUpcoming', useMemo(() => ({ country }), [country]));
  const d = upcoming.data;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight text-ink">{t('play.upcoming.title')}</h1>
          <p className="mt-1 text-[13.5px] text-ink-3">{t('play.upcoming.subtitle')}</p>
        </div>
        <Select label={t('radar.country')} showLabel value={country} onChange={setChoice}
          options={(countries.length ? countries : [country]).map((c) => ({ value: c, label: `${flag(c)} ${f.country(c)}` }))} />
      </div>
      <Notice>{t('play.upcoming.note')}</Notice>
      {upcoming.error && !d ? <ErrorState error={upcoming.error} onRetry={upcoming.reload} /> : (
        <div className="grid gap-6 lg:grid-cols-2">
          <Panel title={t('play.upcoming.preregistration')} description={t('play.upcoming.preregistrationHint')}>
            <UpcomingList loading={!d} apps={d?.preregistration ?? []} empty={t('play.upcoming.noneUpcoming')} kind="upcoming" />
          </Panel>
          <Panel title={t('play.upcoming.launched')} description={t('play.upcoming.launchedHint')}>
            <UpcomingList loading={!d} apps={d?.launched ?? []} empty={t('play.upcoming.noneLaunched')} kind="launched" />
          </Panel>
        </div>
      )}
    </div>
  );
}

function UpcomingList({ apps, loading, empty, kind }: { apps: UpcomingApp[]; loading: boolean; empty: string; kind: 'upcoming' | 'launched' }) {
  const { t } = useTranslation();
  const f = useFormat();
  if (loading) return <SkeletonRows rows={4} />;
  if (apps.length === 0) return <EmptyState>{empty}</EmptyState>;
  const today = todayUtc();
  return (
    <ul className="divide-y divide-line">
      {apps.map((a) => {
        const day = kind === 'upcoming' ? a.since : a.launchedOn;
        return (
          <li key={a.app.storeAppId} className="flex items-center justify-between gap-3 py-2.5">
            <AppLabel app={a.app} chartKey={a.rank?.chart} size={36} />
            <span className="shrink-0 text-end text-[12px] text-ink-3">
              {day && (
                <span className="block">{t(kind === 'upcoming' ? 'play.status.upcomingSince' : 'play.status.launchedOn',
                  { date: f.date(day), count: daysBetween(day, today) })}</span>
              )}
              {a.rank ? <span className="tnum font-medium text-ink">{f.rank(a.rank.rank)}</span> : t('play.notCharted')}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
