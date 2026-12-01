// Item 5: this app next to up to 8 apps Google lists as similar.
import { useTranslation } from 'react-i18next';
import type { CompareResponse } from '@/api/playTypes';
import { daysAgo } from '@/domain/playAppPage';
import { useFormat } from '@/i18n/format';
import { AppLabel } from '@/components/app/AppLabel';
import { Panel } from '@/components/ui/Panel';
import { RankDelta } from '@/components/ui/RankDelta';
import { EmptyState } from '@/components/ui/States';
import { cn } from '@/components/ui/cn';
import { Growth } from './GlanceBar';
import { useChartName } from './useChartName';

export function CompareTable({ data }: { data: CompareResponse }) {
  const { t } = useTranslation();
  const f = useFormat();
  const chartName = useChartName();
  const others = data.rows.filter((r) => !r.current).length;
  return (
    <Panel title={t('playPage.compare.title')} bodyClassName="px-0 pb-3"
      description={data.chart ? t('playPage.compare.hint', { chart: chartName(data.chart) }) : t('playPage.compare.hintNoChart')}>
      {others === 0 ? <div className="px-5"><EmptyState>{t('playPage.compare.none')}</EmptyState></div> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[52rem] text-[13px]">
            <thead>
              <tr className="text-[12px] text-ink-3">
                <th scope="col" className="px-5 py-1.5 text-start font-medium">{t('playPage.compare.app')}</th>
                <th scope="col" className="px-3 py-1.5 text-end font-medium">{t('app.currentRank')}</th>
                <th scope="col" className="px-3 py-1.5 text-end font-medium">{t('app.change7d')}</th>
                <th scope="col" className="px-3 py-1.5 text-end font-medium">{t('play.installs.title')}</th>
                <th scope="col" className="px-3 py-1.5 text-end font-medium">{t('playPage.compare.rating')}</th>
                <th scope="col" className="px-3 py-1.5 text-end font-medium">{t('playPage.compare.updated')}</th>
                <th scope="col" className="px-5 py-1.5 text-start font-medium">{t('playPage.compare.business')}</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.app.storeAppId} aria-current={r.current || undefined}
                  className={cn('border-t border-line', r.current && 'bg-felt/5')}>
                  <td className="px-5 py-2">
                    <div className="flex items-center gap-2">
                      <AppLabel app={r.app} chartKey={data.chart ?? undefined} size={28} showDeveloper={false} className="max-w-60" />
                      {r.current && <span className="shrink-0 rounded-full bg-felt/10 px-1.5 text-[11px] font-medium text-felt">{t('playPage.thisApp')}</span>}
                    </div>
                  </td>
                  <td className="tnum px-3 py-2 text-end font-semibold text-ink">{r.rank != null ? f.rank(r.rank) : <span className="font-normal text-ink-3">{t('playPage.notRanked')}</span>}</td>
                  <td className="px-3 py-2 text-end">{r.rank != null ? <RankDelta change={r.change7d} /> : '—'}</td>
                  <td className="px-3 py-2 text-end">
                    <span className="tnum block text-ink">{r.installsText ?? '—'}</span>
                    {r.installsGrowth7d != null && <span className="block text-[12px]"><Growth value={r.installsGrowth7d} /></span>}
                  </td>
                  <td className="px-3 py-2 text-end">
                    <span className="tnum block text-ink">{r.rating != null ? `${f.decimal1(r.rating)}★` : '—'}</span>
                    {r.ratingCount != null && <span className="tnum block text-[12px] text-ink-3">{f.compact(r.ratingCount)}</span>}
                  </td>
                  <td className="tnum px-3 py-2 text-end text-ink-2">
                    {r.updatedAt ? t('playPage.daysAgo', { count: daysAgo(r.updatedAt) ?? 0 }) : '—'}
                  </td>
                  <td className="px-5 py-2 text-[12px] text-ink-2">
                    {[r.adSupported ? t('play.badge.ads') : null, r.iapRange].filter(Boolean).join(' · ') || '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}
