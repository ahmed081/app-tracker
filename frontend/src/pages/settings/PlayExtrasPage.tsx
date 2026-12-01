// Settings → Play extras (Milestone 11.1): switch each extra on or off, its
// period, scope and limits, and the hourly request budget. Generated from the
// server's definitions. Google Play part only.
import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { ExtraDefinition, ExtrasResponse, ExtrasSettings, ExtraValue, ParamSpec } from '@/api/playTypes';
import { parseTerms, pausedJobs, showsPlayExtras, validateExtras } from '@/domain/play';
import { useMutation } from '@/features/manage/useMutation';
import { useResource } from '@/features/remote/useResource';
import { useStore } from '@/features/store/useStore';
import { useFormat } from '@/i18n/format';
import { Button } from '@/components/ui/Button';
import { Field, TextInput, ToggleChip } from '@/components/ui/Field';
import { Notice } from '@/components/ui/Notice';
import { Panel } from '@/components/ui/Panel';
import { Switch } from '@/components/ui/Switch';
import { NotFoundPage } from '../NotFoundPage';
import { Loaded, NO_PARAMS, SaveError } from './shared';

export function PlayExtrasPage() {
  const store = useStore();
  return showsPlayExtras(store) ? <PlayExtrasSettings /> : <NotFoundPage />;
}

function PlayExtrasSettings() {
  const extras = useResource('playExtras', NO_PARAMS);
  return <Loaded resource={extras}>{(data) => <ExtrasForm data={data} />}</Loaded>;
}

const textOf = (v: ExtraValue): string => (Array.isArray(v) ? v.join(', ') : String(v));

function ExtrasForm({ data }: { data: ExtrasResponse }) {
  const { t } = useTranslation();
  const f = useFormat();
  const save = useMutation('savePlayExtras');
  const [settings, setSettings] = useState<ExtrasSettings>(data.settings);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const savedKey = `${JSON.stringify(data.settings)}|${data.updatedAt}`;
  useEffect(() => { setSettings(data.settings); setErrors({}); }, [savedKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const changed = JSON.stringify(settings) !== JSON.stringify(data.settings);
  const setParam = (id: string, name: string, value: ExtraValue) =>
    setSettings((s) => ({ ...s, extras: { ...s.extras, [id]: { ...s.extras[id as keyof typeof s.extras], [name]: value } } }));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const found = validateExtras(settings, data.definitions);
    setErrors(found);
    if (Object.keys(found).length === 0) save.run(settings);
  };
  const errorText = (key: string): string | undefined => {
    const code = errors[key];
    if (!code) return save.fieldErrors[key];
    const [kind, min, max] = code.split(':');
    return kind === 'range' ? t('manage.error.range', { min, max }) : t(`play.extras.error.${kind}`);
  };
  const paused = pausedJobs(data.usage);

  return (
    <form onSubmit={submit} noValidate className="space-y-6">
      <Notice>{t('play.extras.intro')}</Notice>
      {paused.length > 0 && (
        <Notice tone="warning" title={t('play.extras.pausedTitle')}>
          {paused.map(([job, until]) => t('play.extras.paused', { job: t(`play.extras.job.${job}`), until: f.dateTime(until) })).join(' · ')}
        </Notice>
      )}

      <Panel title={t('play.extras.budgetTitle')} description={t('play.extras.budgetHint')}>
        <div className="grid gap-4 sm:grid-cols-[minmax(0,14rem)_1fr] sm:items-end">
          <Field label={t('play.extras.budget')} error={errorText('budgetPerHour')}>
            {({ id, describedBy, invalid }) => (
              <TextInput id={id} describedBy={describedBy} invalid={invalid} type="number" inputMode="numeric" min={0} max={2000}
                className="tnum" value={String(settings.budgetPerHour)}
                onChange={(v) => setSettings((s) => ({ ...s, budgetPerHour: v.trim() === '' ? Number.NaN : Number(v) }))} />
            )}
          </Field>
          <p className="text-[12.5px] text-ink-3">
            {t('play.extras.usage', { hour: data.usage.requestsLastHour, day: data.usage.requestsLast24h, budget: data.settings.budgetPerHour })}
          </p>
        </div>
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        {data.definitions.map((d) => (
          <ExtraPanel key={d.id} def={d} values={settings.extras[d.id]} scopes={data.scopes} errorText={errorText}
            onChange={(name, value) => setParam(d.id, name, value)}
            requests={data.usage.requests24h[d.job] ?? 0} failures={data.usage.errors24h[d.job] ?? 0} />
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" variant="primary" busy={save.saving} disabled={!changed}>{t('manage.action.save')}</Button>
        {changed && <Button variant="ghost" onClick={() => { setSettings(data.settings); setErrors({}); }}>{t('manage.rules.discard')}</Button>}
        {save.status === 'success' && !changed && <span role="status" className="text-[12.5px] text-ink-2">{t('play.extras.saved')}</span>}
      </div>
      <SaveError error={save.error} />
    </form>
  );
}

function ExtraPanel({ def, values, scopes, onChange, errorText, requests, failures }: {
  def: ExtraDefinition; values: ExtrasSettings['extras'][keyof ExtrasSettings['extras']]; scopes: string[];
  onChange: (name: string, value: ExtraValue) => void; errorText: (key: string) => string | undefined; requests: number; failures: number;
}) {
  const { t } = useTranslation();
  const on = values.enabled === true;
  return (
    <Panel title={t(`play.extras.name.${def.id}`)} description={t(`play.extras.hint.${def.id}`)}
      action={<Switch checked={on} onChange={(v) => onChange('enabled', v)} label={t(`play.extras.name.${def.id}`)} />}>
      <div className="grid gap-3 sm:grid-cols-2">
        {def.params.map((p) => (
          <ParamField key={p.name} spec={p} value={values[p.name] ?? p.defaultValue} scopes={scopes}
            error={errorText(`extras.${def.id}.${p.name}`)} onChange={(v) => onChange(p.name, v)} />
        ))}
      </div>
      <p className="mt-3 text-[12px] text-ink-3">
        {t('play.extras.jobUsage', { job: t(`play.extras.job.${def.job}`), count: requests, failures })}
      </p>
    </Panel>
  );
}

function ParamField({ spec, value, scopes, error, onChange }: {
  spec: ParamSpec; value: ExtraValue; scopes: string[]; error: string | undefined; onChange: (v: ExtraValue) => void;
}) {
  const { t } = useTranslation();
  const label = t(`play.extras.param.${spec.name}`);
  const [text, setText] = useState(textOf(value));
  useEffect(() => setText(textOf(value)), [value]);
  if (spec.type === 'BOOL') {
    return (
      <label className="flex items-center gap-2 text-[12.5px] font-medium text-ink-2 sm:col-span-2">
        <Switch checked={value === true} onChange={onChange} label={label} />{label}
      </label>
    );
  }
  if (spec.type === 'SCOPES') {
    const chosen = Array.isArray(value) ? value : [];
    return (
      <div className="sm:col-span-2">
        <p className="mb-1 text-[12.5px] font-medium text-ink-2">{label}</p>
        <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
          {scopes.map((s) => (
            <ToggleChip key={s} selected={chosen.includes(s)}
              onChange={(sel) => onChange(sel ? [...chosen, s] : chosen.filter((x) => x !== s))}>{t(`play.extras.scope.${s}`)}</ToggleChip>
          ))}
        </div>
        {error && <p role="alert" className="mt-1 text-[12px] text-down">{error}</p>}
      </div>
    );
  }
  if (spec.type === 'TERMS') {
    return (
      <Field label={label} hint={t('play.extras.termsHint')} error={error} className="sm:col-span-2">
        {({ id, describedBy, invalid }) => (
          <TextInput id={id} describedBy={describedBy} invalid={invalid} dir="auto" value={text}
            onChange={(v) => { setText(v); onChange(parseTerms(v)); }} />
        )}
      </Field>
    );
  }
  return (
    <Field label={label} hint={t(`play.extras.unit.${spec.type}`, { min: spec.min, max: spec.max })} error={error}>
      {({ id, describedBy, invalid }) => (
        <TextInput id={id} describedBy={describedBy} invalid={invalid} type="number" inputMode="numeric" className="tnum"
          min={spec.min ?? undefined} max={spec.max ?? undefined} value={text}
          onChange={(v) => { setText(v); onChange(v.trim() === '' ? Number.NaN : Number(v)); }} />
      )}
    </Field>
  );
}
