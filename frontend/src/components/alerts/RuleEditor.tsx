// The alert rule of one app watch (Milestone 9): a preset, or CUSTOM event
// types, minimum move and tiers, with a live preview of the last 7 days.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BellRing } from 'lucide-react';
import type { AlertPreset, AlertRule } from '@/api/watchTypes';
import {
  customChoices, DEFAULT_MIN_PLACES, draftOf, IMPORTANT_TYPES, MAX_PLACES, MIN_PLACES, MOVE_TYPES, normalizedRule, PRESETS,
  presetTypes, previewParams, TIER_TYPES, validateRule,
} from '@/domain/alerts';
import type { Store } from '@/domain/stores';
import { useMutation } from '@/features/manage/useMutation';
import { useResource } from '@/features/remote/useResource';
import { Button } from '@/components/ui/Button';
import { Field, TextInput, ToggleChip } from '@/components/ui/Field';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { SkeletonRows } from '@/components/ui/States';
import { AlertList } from './AlertList';

/** The rule cell of a watchlist row: the preset's name, opening the editor. */
export function RuleButton({ watchId, rule, store, name }: { watchId: number; rule: AlertRule; store: Store; name: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} title={t('rules.edit', { app: name })}
        aria-label={t('rules.editLabel', { app: name, preset: t(`watchlist.preset.${rule.preset}`) })}
        className="inline-flex items-center gap-1 rounded border border-line px-1.5 py-0.5 text-[12px] text-ink-2 hover:border-line-strong hover:text-ink">
        <BellRing aria-hidden className="size-3" />{t(`watchlist.preset.${rule.preset}`)}
      </button>
      {open && <RuleEditor watchId={watchId} rule={rule} store={store} name={name} onClose={() => setOpen(false)} />}
    </>
  );
}

export function RuleEditor({ watchId, rule, store, name, onClose }: {
  watchId: number; rule: AlertRule; store: Store; name: string; onClose: () => void;
}) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState<AlertRule>(() => draftOf(rule));
  const rules = useResource('manageRules', useMemo(() => ({ store }), [store]));
  const tiers = rules.data?.rules.tiers ?? [10, 5];
  const errors = validateRule(draft, tiers, store);
  const valid = Object.keys(errors).length === 0;
  const save = useMutation('updateWatch', `rule:${watchId}`);

  // The preview follows the draft, a moment after the last change.
  const [previewOf, setPreviewOf] = useState(draft);
  useEffect(() => {
    const timer = setTimeout(() => setPreviewOf(draft), 350);
    return () => clearTimeout(timer);
  }, [draft]);
  const previewValid = Object.keys(validateRule(previewOf, tiers, store)).length === 0;
  const params = useMemo(() => (previewValid ? previewParams(watchId, previewOf) : null), [previewValid, watchId, previewOf]);
  const preview = useResource('alertPreview', params);

  useEffect(() => {
    save.reset();   // a previous save of this watch must not close the editor at once
    const d = ref.current;
    if (d && !d.open) d.showModal?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (save.status === 'success') onClose();
  }, [save.status, onClose]);

  const setPreset = (preset: AlertPreset) => setDraft(preset === 'CUSTOM'
    ? { preset, eventTypes: draft.eventTypes ?? IMPORTANT_TYPES, minPlaces: draft.minPlaces ?? DEFAULT_MIN_PLACES, tiers: draft.tiers }
    : { preset, eventTypes: null, minPlaces: null, tiers: null });
  const types = draft.eventTypes ?? [];
  const toggleType = (type: string, on: boolean) =>
    setDraft({ ...draft, eventTypes: on ? [...types, type] : types.filter((x) => x !== type) });
  const chosenTiers = draft.tiers ?? tiers;
  const toggleTier = (tier: number, on: boolean) => {
    const next = on ? [...chosenTiers, tier] : chosenTiers.filter((x) => x !== tier);
    setDraft({ ...draft, tiers: next.length === tiers.length && tiers.every((x) => next.includes(x)) ? null : next });
  };
  const usesMoves = draft.preset === 'CUSTOM' && types.some((x) => MOVE_TYPES.includes(x));
  const usesTiers = draft.preset === 'CUSTOM' && types.some((x) => TIER_TYPES.includes(x));

  return (
    <dialog ref={ref} aria-labelledby={`rule-${watchId}`} onCancel={onClose} onClose={onClose}
      className="m-auto w-[min(34rem,calc(100%-2rem))] rounded-xl border border-line bg-surface p-0 text-ink backdrop:bg-black/40">
      <form method="dialog" className="space-y-4 p-5" onSubmit={(e) => {
        e.preventDefault();
        if (valid) save.run({ id: watchId, rule: normalizedRule(draft) });
      }}>
        <div>
          <h2 id={`rule-${watchId}`} className="text-[15px] font-semibold">{t('rules.title')}</h2>
          <p dir="auto" className="mt-0.5 text-[13px] text-ink-2">{name}</p>
        </div>
        <SegmentedControl label={t('rules.preset')} value={draft.preset} onChange={setPreset}
          options={PRESETS.map((p) => ({ value: p, label: t(`watchlist.preset.${p}`) }))} />
        {draft.preset !== 'CUSTOM' ? (
          <p className="text-[13px] text-ink-2">
            {t(`rules.presetHint.${draft.preset}`)}{' '}
            <span className="text-ink-3">{presetTypes(draft.preset, store).map((x) => t(`rules.type.${x}`)).join(' · ')}</span>
          </p>
        ) : (
          <div className="space-y-3">
            <Field label={t('rules.types')} error={errors.eventTypes ? t('rules.error.pickOne') : undefined}>
              {() => (
                <div className="flex flex-wrap gap-1.5">
                  {customChoices(store).map((x) => (
                    <ToggleChip key={x} selected={types.includes(x)} onChange={(on) => toggleType(x, on)}>{t(`rules.type.${x}`)}</ToggleChip>
                  ))}
                </div>
              )}
            </Field>
            {usesMoves && (
              <Field label={t('rules.minPlaces')} hint={t('rules.minPlacesHint', { min: MIN_PLACES, max: MAX_PLACES })}
                error={errors.minPlaces ? t('rules.error.range', { min: MIN_PLACES, max: MAX_PLACES }) : undefined}>
                {({ id, describedBy }) => (
                  <TextInput id={id} describedBy={describedBy} type="number" inputMode="numeric" min={MIN_PLACES} max={MAX_PLACES}
                    className="w-28" invalid={!!errors.minPlaces} value={String(draft.minPlaces ?? '')}
                    onChange={(v) => setDraft({ ...draft, minPlaces: v === '' ? null : Number(v) })} />
                )}
              </Field>
            )}
            {usesTiers && (
              <Field label={t('rules.tiers')} error={errors.tiers ? t('rules.error.tiers') : undefined}>
                {() => (
                  <div className="flex flex-wrap gap-1.5">
                    {[...tiers].sort((a, b) => a - b).map((tier) => (
                      <ToggleChip key={tier} selected={chosenTiers.includes(tier)} onChange={(on) => toggleTier(tier, on)}>
                        {t('rules.tier', { n: tier })}
                      </ToggleChip>
                    ))}
                  </div>
                )}
              </Field>
            )}
          </div>
        )}

        <section aria-live="polite" className="rounded-lg border border-line bg-surface-2 p-3">
          {!params ? <p className="text-[13px] text-ink-3">{t('rules.previewInvalid')}</p>
            : preview.isLoading && !preview.data ? <SkeletonRows rows={2} />
              : preview.data ? (
                <>
                  <p className="text-[13px] font-medium text-ink">{t('rules.preview', { count: preview.data.count })}</p>
                  {preview.data.examples.length > 0 && <div className="mt-1"><AlertList alerts={preview.data.examples} grouped={false} /></div>}
                </>
              ) : <p className="text-[13px] text-ink-3">{t('rules.previewError')}</p>}
        </section>

        {save.status === 'error' && save.error?.status !== 401 && (
          <p role="alert" className="text-[13px] text-down">{t('rules.saveError')}</p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>{t('manage.action.cancel')}</Button>
          <Button type="submit" variant="primary" disabled={!valid} busy={save.saving}>{t('rules.save')}</Button>
        </div>
      </form>
    </dialog>
  );
}
