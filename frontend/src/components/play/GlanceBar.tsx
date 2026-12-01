// Item 1: one line of facts under the header of a Google Play app page.
import { useTranslation } from 'react-i18next';
import { Star } from 'lucide-react';
import type { Glance } from '@/api/playTypes';
import { daysAgo, glanceBadges } from '@/domain/playAppPage';
import { useFormat } from '@/i18n/format';

export function GlanceBar({ glance }: { glance: Glance }) {
  const { t } = useTranslation();
  const f = useFormat();
  const g = glance;
  const updated = daysAgo(g.updatedAt);
  const items: { key: string; node: React.ReactNode }[] = [];
  if (g.installsText) {
    items.push({ key: 'installs', node: (
      <>
        <span className="tnum font-medium text-ink">{t('playPage.glance.installs', { value: g.installsText })}</span>
        {g.installsGrowth7d != null && <Growth value={g.installsGrowth7d} />}
      </>
    ) });
  }
  if (g.rating != null) {
    items.push({ key: 'rating', node: (
      <>
        <Star aria-hidden className="size-3.5 fill-current text-ink-3" />
        <span className="tnum font-medium text-ink">{f.decimal1(g.rating)}</span>
        {g.ratingCount != null && <span className="tnum">{t('app.ratingsCount', { count: g.ratingCount, value: f.compact(g.ratingCount) })}</span>}
        {g.ratingCountGrowth7d != null && g.ratingCountGrowth7d !== 0 && <Growth value={g.ratingCountGrowth7d} />}
      </>
    ) });
  }
  if (updated != null) {
    items.push({ key: 'updated', node: (
      <span>{t('playPage.glance.updated', { count: updated })}{g.version ? ` · ${t('app.version', { version: g.version })}` : ''}</span>
    ) });
  }
  if (g.adSupported) items.push({ key: 'ads', node: <span>{t('play.badge.ads')}</span> });
  if (g.offersIap) {
    items.push({ key: 'iap', node: <span>{t('play.badge.iap')}{g.iapRange ? <span className="tnum"> ({g.iapRange})</span> : null}</span> });
  }
  if (g.contentRating) items.push({ key: 'content', node: <span className="rounded border border-line px-1.5 text-[12px]">{g.contentRating}</span> });

  const badges = glanceBadges(g);
  if (items.length === 0 && badges.length === 0) return null;
  return (
    <div aria-label={t('playPage.glance.label')} role="group"
      className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-line bg-surface px-4 py-2.5 text-[13px] text-ink-2">
      {badges.map((b) => (
        <span key={b} className="rounded-full bg-felt/10 px-2 py-0.5 text-[12px] font-medium text-felt">{t(`play.badge.${b}`)}</span>
      ))}
      {items.map((i) => <span key={i.key} className="inline-flex items-center gap-1.5">{i.node}</span>)}
    </div>
  );
}

/** "▲ 4.9% in 7 days": an arrow with every colour, never colour alone. */
export function Growth({ value }: { value: number }) {
  const { t } = useTranslation();
  const f = useFormat();
  const up = value > 0;
  return (
    <span className={up ? 'tnum text-up' : value < 0 ? 'tnum text-down' : 'tnum text-ink-3'}>
      {up ? '▲ ' : value < 0 ? '▼ ' : ''}{t('playPage.growth7d', { percent: f.decimal1(Math.abs(value)) })}
    </span>
  );
}
