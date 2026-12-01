// Alerts grouped by the hour they happened in, newest first, in the event list's
// style. Unread alerts (newer than "last seen") are highlighted.
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { ArrowDownRight, ArrowUpRight, Dot } from 'lucide-react';
import type { AlertRow } from '@/api/watchTypes';
import { groupByHour } from '@/domain/alerts';
import { eventMessage, eventTone, type EventTone } from '@/domain/events';
import { useStorePaths } from '@/features/store/useStore';
import { useFormat } from '@/i18n/format';
import { AppIcon } from '@/components/ui/AppIcon';
import { cn } from '@/components/ui/cn';

const TONE_ICON: Record<EventTone, typeof Dot> = { up: ArrowUpRight, down: ArrowDownRight, neutral: Dot };
const TONE_CLASS: Record<EventTone, string> = { up: 'bg-up/10 text-up', down: 'bg-down/10 text-down', neutral: 'bg-surface-2 text-ink-2' };

export function AlertList({ alerts, grouped = true }: { alerts: AlertRow[]; grouped?: boolean }) {
  const { t } = useTranslation();
  const f = useFormat();
  if (!grouped) return <ol className="divide-y divide-line">{alerts.map((a) => <AlertItem key={a.key} alert={a} />)}</ol>;
  return (
    <div className="space-y-4">
      {groupByHour(alerts).map((g) => (
        <section key={g.hour} aria-label={hourLabel(g.hour, g.daysAgo)}>
          <h3 className="mb-1 text-[12px] font-medium uppercase tracking-wide text-ink-3">{hourLabel(g.hour, g.daysAgo)}</h3>
          <ol className="divide-y divide-line">{g.alerts.map((a) => <AlertItem key={a.key} alert={a} />)}</ol>
        </section>
      ))}
    </div>
  );

  function hourLabel(hour: number, daysAgo: number) {
    const time = f.time(hour);
    if (daysAgo === 0) return t('alerts.today', { time });
    if (daysAgo === 1) return t('alerts.yesterday', { time });
    return t('alerts.onDay', { date: f.date(new Date(hour).toISOString()), time });
  }
}

function AlertItem({ alert }: { alert: AlertRow }) {
  const { t } = useTranslation();
  const f = useFormat();
  const paths = useStorePaths();
  const e = alert.event;
  const tone = eventTone(e);
  const Icon = TONE_ICON[tone];
  const { key, values } = eventMessage(e, { from: alert.from, to: alert.to });
  const sentence = t(key, values);
  const to = e.app ? paths.app(e.app.storeAppId, e.chart) : null;
  return (
    <li className={cn('flex items-start gap-3 py-2.5', alert.isNew && '-mx-2 rounded-md bg-felt-soft/60 px-2')}>
      <span className={cn('mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full', TONE_CLASS[tone])}>
        <Icon aria-hidden className="size-3.5" />
      </span>
      {e.app && to && (
        <Link to={to} className="shrink-0" tabIndex={-1} aria-hidden>
          <AppIcon name={e.app.name} url={e.app.iconUrl} seed={e.app.storeAppId} size={24} />
        </Link>
      )}
      <div className="min-w-0 flex-1">
        <p className="text-[13.5px] leading-snug text-ink">
          {to ? <Link to={to} className="hover:text-felt hover:underline"><span dir="auto">{sentence}</span></Link> : sentence}
          {alert.isNew && <span className="ms-2 rounded-full bg-felt px-1.5 text-[10.5px] font-semibold text-surface">{t('alerts.new')}</span>}
        </p>
        <p className="mt-0.5 text-[12px] text-ink-3">
          <time dateTime={e.at} title={f.dateTime(e.at)}>{f.relative(e.at)}</time>
          {' · '}{t(`alerts.via.${alert.watchKind}`, { developer: alert.developer ?? '' })}
        </p>
      </div>
    </li>
  );
}
