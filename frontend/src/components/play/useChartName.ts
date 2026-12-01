import { useMemo } from 'react';
import { parseChartKey } from '@/domain/charts';
import { useResource } from '@/features/remote/useResource';
import { flag, useFormat } from '@/i18n/format';

/** "🇵🇭 Philippines · Casino · Top Free" for a Google Play chart key; the key itself when unknown. */
export function useChartName() {
  const f = useFormat();
  const charts = useResource('charts', useMemo(() => ({ store: 'play' as const }), []));
  return (key: string | null | undefined, withCountry = true): string => {
    if (!key) return '—';
    const ref = parseChartKey(key);
    if (!ref) return key;
    const chart = charts.data?.find((c) => c.key === key);
    const genre = f.genre(ref.genreId, chart?.genreName ?? String(ref.genreId));
    const label = `${genre} · ${f.chartType(ref.type)}`;
    return withCountry ? `${flag(ref.country)} ${f.country(ref.country)} · ${label}` : label;
  };
}

/** Category name of a chart key ("Casino"). */
export function useGenreName() {
  const f = useFormat();
  const charts = useResource('charts', useMemo(() => ({ store: 'play' as const }), []));
  return (key: string | null | undefined): string => {
    const ref = key ? parseChartKey(key) : null;
    if (!ref) return '—';
    return f.genre(ref.genreId, charts.data?.find((c) => c.key === key)?.genreName ?? String(ref.genreId));
  };
}
