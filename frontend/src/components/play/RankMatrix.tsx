// Item 2: the app's current rank in every tracked Google Play chart.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { ChartRank, RanksResponse } from '@/api/playTypes';
import { sortRanks } from '@/domain/playAppPage';
import { useStorePaths } from '@/features/store/useStore';
import { useFormat } from '@/i18n/format';
import { Panel } from '@/components/ui/Panel';
import { RankDelta } from '@/components/ui/RankDelta';
import { EmptyState } from '@/components/ui/States';
import { useChartName } from './useChartName';

export function RankMatrix({ data }: { data: RanksResponse }) {
  const { t } = useTranslation();
  const [showAll, setShowAll] = useState(false);
  const rows = showAll ? [...sortRanks(data.ranked), ...sortRanks(data.notRanked)] : sortRanks(data.ranked);
  return (
    <Panel title={t('playPage.ranks.title')} description={t('playPage.ranks.hint')} bodyClassName="px-0 pb-3"
      action={data.notRanked.length > 0 ? (
        <button type="button" onClick={() => setShowAll((v) => !v)} className="text-[12.5px] font-medium text-felt hover:underline">
          {showAll ? t('playPage.ranks.hideUnranked') : t('playPage.ranks.showUnranked', { count: data.notRanked.length })}
        </button>
      ) : undefined}>
      {rows.length === 0 ? <div className="px-5"><EmptyState>{t('playPage.ranks.none')}</EmptyState></div> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[30rem] text-[13px]">
            <thead>
              <tr className="text-[12px] text-ink-3">
                <th scope="col" className="px-5 py-1.5 text-start font-medium">{t('playPage.ranks.chart')}</th>
                <th scope="col" className="px-3 py-1.5 text-end font-medium">{t('app.currentRank')}</th>
                <th scope="col" className="px-3 py-1.5 text-end font-medium">{t('app.change7d')}</th>
                <th scope="col" className="px-5 py-1.5 text-end font-medium">{t('playPage.ranks.best30d')}</th>
              </tr>
            </thead>
            <tbody>{rows.map((r) => <RankRow key={r.chart} row={r} />)}</tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

function RankRow({ row }: { row: ChartRank }) {
  const f = useFormat();
  const paths = useStorePaths();
  const name = useChartName();
  return (
    <tr className="border-t border-line">
      <td className="px-5 py-2"><Link to={paths.chart(row.chart)} className="font-medium text-ink hover:text-felt hover:underline">{name(row.chart)}</Link></td>
      <td className="tnum px-3 py-2 text-end font-semibold text-ink">{f.rank(row.rank)}</td>
      <td className="px-3 py-2 text-end">{row.rank != null ? <RankDelta change={row.change7d} /> : '—'}</td>
      <td className="tnum px-5 py-2 text-end text-ink-2">{f.rank(row.best30d)}</td>
    </tr>
  );
}
