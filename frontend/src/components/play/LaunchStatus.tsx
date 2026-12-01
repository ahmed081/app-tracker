// Item 7: pre-registration and launch, for games the tracker saw before launch.
import { useTranslation } from 'react-i18next';
import { Rocket } from 'lucide-react';
import type { Glance } from '@/api/playTypes';
import { daysAgo } from '@/domain/playAppPage';
import { useFormat } from '@/i18n/format';
import { Panel } from '@/components/ui/Panel';
import { useGenreName } from './useChartName';

/** Nothing for a game that was already live when the tracker first saw it. */
export function LaunchStatus({ glance }: { glance: Glance }) {
  const { t } = useTranslation();
  const f = useFormat();
  const genre = useGenreName();
  if (!glance.upcomingSince && !glance.launchedOn) return null;
  return (
    <Panel title={t('playPage.launch.title')}>
      <p className="flex items-start gap-2 text-[14px] text-ink">
        <Rocket aria-hidden className="mt-0.5 size-4 shrink-0 text-felt" />
        {glance.upcomingSince ? (
          <span>{t('playPage.launch.upcoming', { date: f.date(glance.upcomingSince), count: daysAgo(glance.upcomingSince) ?? 0 })}</span>
        ) : (
          <span>
            {t('playPage.launch.launched', { count: daysAgo(glance.launchedOn) ?? 0, date: f.date(glance.launchedOn) })}
            {glance.launchRank && (
              <> · {t('playPage.launch.dayOne', { rank: f.rank(glance.launchRank.rank), category: genre(glance.launchRank.chart) })}</>
            )}
          </span>
        )}
      </p>
    </Panel>
  );
}
