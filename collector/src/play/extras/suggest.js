// Extra 6: search suggestions for a list of terms (from Settings), plus the
// names of the active Radar themes, in every enabled Play country.

import { pool } from '../../db.js';
import { isDue } from './schedule.js';
import { playCountries } from './scope.js';
import { failedRecently, insertRawExtra, lastAttempts } from './store.js';

/** Settings terms, plus active Radar theme names when asked. Lower case, no duplicates. Pure. */
export function suggestTerms(configured, themeNames = []) {
  const all = [...configured, ...themeNames].map((t) => String(t).trim().toLowerCase()).filter((t) => t.length >= 2);
  return [...new Set(all)];
}

async function radarThemeNames() {
  try {
    const { rows } = await pool.query(`SELECT name FROM radar_theme WHERE active ORDER BY name`);
    return rows.map((r) => r.name);
  } catch {
    return [];   // no Radar tables
  }
}

export async function suggestQueue(settings, now) {
  const { terms, useRadarThemes, periodHours } = settings.extras.suggest;
  const all = suggestTerms(terms, useRadarThemes ? await radarThemeNames() : []);
  const countries = await playCountries();
  if (all.length === 0 || countries.length === 0) return [];
  const attempts = await lastAttempts('suggest', 'term');
  const out = [];
  for (const country of countries) {
    for (const term of all) {
      const at = attempts.get(`${term}|${country}`);
      if (isDue(at?.lastOk, now, periodHours) && !failedRecently(at, now)) out.push({ term, country_code: country });
    }
  }
  return out;
}

export async function runSuggest(item, client) {
  const response = await client.suggest({ term: item.term, countryCode: item.country_code });
  const list = response.ok ? JSON.parse(response.body) : null;
  await insertRawExtra({
    kind: 'suggest', term: item.term, countryCode: item.country_code,
    body: Array.isArray(list) ? list.filter((s) => typeof s === 'string') : null,
    error: response.ok ? null : response.error,
  });
  return response.ok;
}
