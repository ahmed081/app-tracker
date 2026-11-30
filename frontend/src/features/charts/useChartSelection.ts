import { useEffect, useMemo } from 'react';
import { useParams } from 'react-router';
import type { Chart } from '@/api/types';
import { chartKey, chartTypeFromSlug, pickDefaultChart } from '@/domain/charts';
import { useResource } from '@/features/remote/useResource';
import { usePartPreferences } from '@/features/store/useStore';

/**
 * The chart the user is looking at, in the current store's part: from the URL on
 * chart pages, otherwise the part's remembered one, otherwise the first chart with
 * data. Remembers URL choices (per store).
 */
export function useChartSelection() {
  const params = useParams();
  const { store, chartKey: remembered, setChart } = usePartPreferences();
  const charts = useResource('charts', useMemo(() => ({ store }), [store]));

  const urlKey = useMemo(() => {
    const type = params.type ? chartTypeFromSlug(params.type) : null;
    const genreId = Number(params.genreId);
    return params.country && type && Number.isInteger(genreId)
      ? chartKey({ country: params.country, genreId, type })
      : null;
  }, [params.country, params.genreId, params.type]);

  const list: Chart[] = charts.data ?? [];
  const chart = urlKey ? list.find((c) => c.key === urlKey) : pickDefaultChart(list, remembered);

  useEffect(() => {
    if (urlKey && urlKey !== remembered && list.some((c) => c.key === urlKey)) {
      setChart(urlKey);
    }
  }, [setChart, urlKey, remembered, list]);

  return {
    charts: list,
    chart,
    /** The requested key even if it does not exist (to show "not found"). */
    requestedKey: urlKey ?? chart?.key ?? null,
    status: charts.status,
    isLoading: charts.isLoading,
    error: charts.error,
    reload: charts.reload,
  };
}
