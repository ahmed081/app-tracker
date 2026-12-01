// Item 8: a developer's games, as a panel on the app page and as the table of
// the developer page. Google Play only.
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { DeveloperGame, DeveloperResponse, PortfolioSort } from '@/api/playTypes';
import { daysAgo, highlighted, PORTFOLIO_SORTS } from '@/domain/playAppPage';
import { useStorePaths } from '@/features/store/useStore';
import { useFormat } from '@/i18n/format';
import { AppLabel } from '@/components/app/AppLabel';
import { RankDelta } from '@/components/ui/RankDelta';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { EmptyState } from '@/components/ui/States';
import { cn } from '@/components/ui/cn';
import { useGenreName } from './useChartName';

export const PANEL_GAMES = 8;

/** "12 games · 3 in tracked charts · newest: Name (5 days ago)" */
export function DeveloperSummary({ data }: { data: DeveloperResponse }) {
  const { t } = useTranslation();
  const n = data.newest;
  const day = n ? n.released ?? n.firstSeenAt : null;
  return (
    <p className="text-[13px] text-ink-2">
      {t('playPage.developer.games', { count: data.games })} · {t('playPage.developer.inCharts', { count: data.inCharts })}
      {n && (
        <> · {t('playPage.developer.newest')} <span dir="auto" className="font-medium text-ink">{n.app.name}</span>
          {day && <> ({t('playPage.daysAgo', { count: daysAgo(day) ?? 0 })})</>}</>
      )}
    </p>
  );
}

export function SortControl({ value, onChange }: { value: PortfolioSort; onChange: (s: PortfolioSort) => void }) {
  const { t } = useTranslation();
  return (
    <SegmentedControl size="sm" label={t('playPage.developer.sort')} value={value} onChange={onChange}
      options={PORTFOLIO_SORTS.map((s) => ({ value: s, label: t(`playPage.developer.sortBy.${s}`) }))} />
  );
}

/** The portfolio table; firstSeen adds the tracker's first sighting (developer page). */
export function GamesTable({ games, firstSeen = false }: { games: DeveloperGame[]; firstSeen?: boolean }) {
  const { t } = useTranslation();
  const f = useFormat();
  const genre = useGenreName();
  if (games.length === 0) return <div className="px-5"><EmptyState>{t('playPage.developer.none')}</EmptyState></div>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[46rem] text-[13px]">
        <thead>
          <tr className="text-[12px] text-ink-3">
            <th scope="col" className="px-5 py-1.5 text-start font-medium">{t('playPage.compare.app')}</th>
            <th scope="col" className="px-3 py-1.5 text-start font-medium">{t('playPage.developer.released')}</th>
            <th scope="col" className="px-3 py-1.5 text-start font-medium">{t('playPage.developer.status')}</th>
            <th scope="col" className="px-3 py-1.5 text-end font-medium">{t('app.currentRank')}</th>
            <th scope="col" className="px-3 py-1.5 text-end font-medium">{t('play.installs.title')}</th>
            <th scope="col" className={cn('py-1.5 text-end font-medium', firstSeen ? 'px-3' : 'pe-5 ps-3')}>{t('playPage.compare.rating')}</th>
            {firstSeen && <th scope="col" className="pe-5 ps-3 py-1.5 text-end font-medium">{t('playPage.developer.firstSeen')}</th>}
          </tr>
        </thead>
        <tbody>
          {games.map((g) => (
            <tr key={g.app.storeAppId} aria-current={g.current || undefined}
              className={cn('border-t border-line', g.current ? 'bg-felt/5' : highlighted(g) && 'bg-amber-500/5')}>
              <td className="px-5 py-2">
                <div className="flex items-center gap-2">
                  <AppLabel app={g.app} chartKey={g.rank?.chart} size={28} showDeveloper={false} className="max-w-60" />
                  {g.current && <span className="shrink-0 rounded-full bg-felt/10 px-1.5 text-[11px] font-medium text-felt">{t('playPage.thisApp')}</span>}
                </div>
                {g.category && <p className="ms-9 text-[12px] text-ink-3">{g.category}</p>}
              </td>
              <td className="tnum px-3 py-2 text-ink-2">{g.released ? f.date(g.released) : '—'}</td>
              <td className="px-3 py-2">
                {g.status ? (
                  <span className={cn('rounded-full px-2 py-0.5 text-[12px] font-medium',
                    highlighted(g) ? 'bg-amber-500/15 text-ink' : 'bg-surface-2 text-ink-3')}>
                    {t(`playPage.developer.statusOf.${g.status}`)}
                  </span>
                ) : '—'}
              </td>
              <td className="px-3 py-2 text-end">
                {g.rank ? (
                  <span className="inline-flex flex-col items-end">
                    <span className="tnum font-semibold text-ink">{f.rank(g.rank.rank)} <RankDelta change={g.rank.change7d} showNone={false} /></span>
                    <span className="text-[11.5px] text-ink-3">{genre(g.rank.chart)}</span>
                  </span>
                ) : '—'}
              </td>
              <td className="tnum px-3 py-2 text-end text-ink">{g.installsText ?? '—'}</td>
              <td className={cn('tnum py-2 text-end text-ink-2', firstSeen ? 'px-3' : 'pe-5 ps-3')}>{g.app.rating != null ? `${f.decimal1(g.app.rating)}★` : '—'}</td>
              {firstSeen && <td className="tnum pe-5 ps-3 py-2 text-end text-ink-2">{f.date(g.firstSeenAt)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function SeeAllLink({ developerId }: { developerId: string }) {
  const { t } = useTranslation();
  const paths = useStorePaths();
  return <Link to={paths.developer(developerId)} className="text-[12.5px] font-medium text-felt hover:underline">{t('playPage.developer.seeAll')}</Link>;
}
