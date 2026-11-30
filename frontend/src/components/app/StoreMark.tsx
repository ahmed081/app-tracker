import { useTranslation } from 'react-i18next';
import { Store as StoreIcon } from 'lucide-react';
import type { Store } from '@/domain/stores';
import { cn } from '@/components/ui/cn';

/**
 * "App Store" / "Google Play" with a neutral icon (never the stores' logos:
 * they are trademarks). Store names stay in Latin script in every language.
 */
export function StoreMark({ store, className, iconOnly = false }: { store: Store; className?: string; iconOnly?: boolean }) {
  const { t } = useTranslation();
  const name = t(`store.name.${store}`);
  return (
    <span className={cn('inline-flex items-center gap-1.5', className)} title={iconOnly ? name : undefined}>
      <StoreIcon aria-hidden className="size-3.5 shrink-0" />
      {iconOnly ? <span className="sr-only">{name}</span> : <span lang="en" dir="ltr">{name}</span>}
    </span>
  );
}
