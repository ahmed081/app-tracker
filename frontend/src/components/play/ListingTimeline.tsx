// Item 4: store listing changes (ASO history), newest first. Images are shown
// small, straight from Google's addresses; nothing is stored but the address.
import { useTranslation } from 'react-i18next';
import type { ListingChange, ListingChangesResponse } from '@/api/playTypes';
import { IMAGE_FIELDS, imageList, safeImage } from '@/domain/playAppPage';
import { useFormat } from '@/i18n/format';
import { Panel } from '@/components/ui/Panel';
import { EmptyState } from '@/components/ui/States';

export function ListingTimeline({ data }: { data: ListingChangesResponse }) {
  const { t } = useTranslation();
  const f = useFormat();
  return (
    <Panel title={t('playPage.listing.title')} description={t('playPage.listing.hint')}>
      {data.changes.length === 0 ? <EmptyState>{t('playPage.listing.none')}</EmptyState> : (
        <ol className="space-y-3">
          {data.changes.slice(0, 30).map((c, i) => (
            <li key={`${c.changedAt}-${c.field}-${i}`} className="grid gap-1 border-s-2 border-line ps-3 sm:grid-cols-[9rem_minmax(0,1fr)]">
              <div className="text-[12px] text-ink-3">
                <p>{f.date(c.changedAt)}</p>
                <p className="font-medium text-ink-2">{t(`playPage.listing.field.${c.field}`)}</p>
              </div>
              <Change change={c} />
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}

function Change({ change }: { change: ListingChange }) {
  const { t } = useTranslation();
  if (IMAGE_FIELDS.has(change.field)) {
    const before = imageList(change.oldValue).filter(safeImage).slice(0, 4);
    const after = imageList(change.newValue).filter(safeImage).slice(0, 4);
    return (
      <div className="flex flex-wrap items-center gap-2" dir="ltr">
        <Thumbs urls={before} label={t('playPage.listing.before')} />
        <span aria-hidden className="text-ink-3">→</span>
        <Thumbs urls={after} label={t('playPage.listing.after')} />
      </div>
    );
  }
  return (
    <div className="space-y-0.5 text-[13px]">
      <p className="text-ink-3 line-through decoration-ink-3/50"><span dir="auto">{change.oldValue ?? '—'}</span></p>
      <p className="text-ink"><span dir="auto">{change.newValue ?? '—'}</span></p>
      {change.field === 'description' && change.oldValue === change.newValue && (
        <p className="text-[12px] text-ink-3">{t('playPage.listing.descriptionLater')}</p>
      )}
    </div>
  );
}

function Thumbs({ urls, label }: { urls: string[]; label: string }) {
  if (urls.length === 0) return <span className="text-[12px] text-ink-3">—</span>;
  return (
    <span className="flex gap-1" role="img" aria-label={label}>
      {urls.map((u) => (
        <img key={u} src={u} alt="" loading="lazy" referrerPolicy="no-referrer"
          className="size-10 rounded-md border border-line bg-surface-2 object-cover" />
      ))}
    </span>
  );
}
