// Item 6: what players say: new reviews per day, the one-star share around the
// last update, developer replies, and the top complaint and praise terms.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ReviewInsights as Insights, TermRow } from '@/api/playTypes';
import { oneStarShift } from '@/domain/playAppPage';
import { useFormat } from '@/i18n/format';
import { Panel } from '@/components/ui/Panel';
import { EmptyState } from '@/components/ui/States';
import { cn } from '@/components/ui/cn';

export function ReviewInsights({ data }: { data: Insights }) {
  const { t } = useTranslation();
  const f = useFormat();
  const total = data.days.reduce((s, d) => s + d.newReviews, 0);
  const shift = oneStarShift(data.mix);
  return (
    <Panel title={t('playPage.reviews.title')} description={t('play.reviews.sample', { language: f.language(data.language) })}>
      {total === 0 ? <EmptyState>{t('playPage.reviews.none')}</EmptyState> : (
        <div className="space-y-5">
          <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <div>
              <p className="text-[12.5px] font-medium text-ink-2">{t('playPage.reviews.perDay', { count: total })}</p>
              <DailyBars days={data.days.map((d) => ({ day: d.day, n: d.newReviews }))} />
            </div>
            <dl className="space-y-2 text-[13px]">
              {shift && (
                <div>
                  <dt className="text-ink-3">{t('playPage.reviews.sinceUpdate', { version: shift.version ?? '—' })}</dt>
                  <dd className="text-ink">
                    {t('playPage.reviews.oneStar', { after: shift.after, before: shift.before })}{' '}
                    {shift.after !== shift.before && (
                      <span className={shift.after > shift.before ? 'text-down' : 'text-up'}>{shift.after > shift.before ? '▲' : '▼'}</span>
                    )}
                  </dd>
                </div>
              )}
              <div>
                <dt className="text-ink-3">{t('playPage.reviews.replies')}</dt>
                <dd className="text-ink">
                  {t('playPage.reviews.replyShare', { percent: data.replies.replyPercent })}
                  {data.replies.medianHours != null && ` · ${t('playPage.reviews.medianReply', { time: f.hours(data.replies.medianHours) })}`}
                </dd>
              </div>
            </dl>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <TermList title={t('playPage.reviews.complaints')} terms={data.complaints} tone="down" />
            <TermList title={t('playPage.reviews.praise')} terms={data.praise} tone="up" />
          </div>
        </div>
      )}
    </Panel>
  );
}

function DailyBars({ days }: { days: { day: string; n: number }[] }) {
  const f = useFormat();
  const max = Math.max(1, ...days.map((d) => d.n));
  return (
    <div dir="ltr" className="mt-2 flex h-16 items-end gap-px" aria-hidden>
      {days.map((d) => (
        <span key={d.day} title={`${f.date(d.day)}: ${f.number(d.n)}`} className="min-w-0 flex-1 rounded-t-sm bg-felt/60"
          style={{ height: `${Math.max(4, (d.n * 100) / max)}%` }} />
      ))}
    </div>
  );
}

function TermList({ title, terms, tone }: { title: string; terms: TermRow[]; tone: 'up' | 'down' }) {
  const { t } = useTranslation();
  const f = useFormat();
  const [open, setOpen] = useState<string | null>(null);
  const chosen = terms.find((x) => x.term === open);
  return (
    <div>
      <p className="mb-1.5 text-[12.5px] font-medium text-ink-2">{title}</p>
      {terms.length === 0 ? <p className="text-[12.5px] text-ink-3">{t('playPage.reviews.noTerms')}</p> : (
        <ul className="flex flex-wrap gap-1.5">
          {terms.map((x) => (
            <li key={x.term}>
              <button type="button" aria-pressed={open === x.term} onClick={() => setOpen(open === x.term ? null : x.term)}
                className={cn('rounded-full border px-2 py-0.5 text-[12.5px]',
                  open === x.term ? 'border-felt bg-felt/10 text-felt' : 'border-line text-ink hover:border-line-strong')}>
                <span dir="auto">{x.term}</span> <span className={cn('tnum', tone === 'down' ? 'text-down' : 'text-up')}>{f.number(x.count)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {chosen && (
        <ul className="mt-2 space-y-1.5 border-s-2 border-line ps-3">
          {chosen.examples.map((r, i) => (
            <li key={i} className="text-[12.5px]">
              <span className="text-ink-3">{r.score != null ? `${r.score}★ · ` : ''}{f.date(r.date)}</span>
              {r.text && <p dir="auto" className="line-clamp-3 text-ink">{r.text}</p>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
