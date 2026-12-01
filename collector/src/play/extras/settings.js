// The Play extras' switches (Milestone 11.1 §1), read from setting
// 'play_extras' (written by the backend's Settings → Play extras tab).
// A missing row means every extra is off. The defaults below mirror the
// backend's com.apptracker.play.PlayExtras; the backend validates and
// always stores the full shape, so these only fill gaps.

import { pool } from '../../db.js';

export const EXTRA_IDS = ['preregistration', 'installs', 'similar', 'developer', 'reviews', 'suggest', 'business'];
export const SCOPES = ['top25', 'top100', 'followed', 'newcomers'];

export const DEFAULTS = Object.freeze({
  budgetPerHour: 200,
  extras: {
    preregistration: { enabled: false, periodHours: 24, afterLaunchDays: 30, afterLaunchPeriodHours: 168 },
    installs: { enabled: false, periodHours: 24, scopes: ['top25'] },
    similar: { enabled: false, periodHours: 168, scopes: ['top25'] },
    developer: { enabled: false, periodHours: 168, scopes: ['top25'] },
    reviews: { enabled: false, periodHours: 24, scopes: ['top25'], maxPages: 2 },
    suggest: { enabled: false, periodHours: 24, terms: ['tongits', 'pusoy', 'sabong', 'color game'], useRadarThemes: true },
    business: { enabled: false, periodHours: 168, scopes: ['top100'] },
  },
});

/** Saved JSON (or null) merged over the defaults. Unknown extras and keys are ignored. Pure. */
export function mergeSettings(saved) {
  const out = { budgetPerHour: DEFAULTS.budgetPerHour, extras: {} };
  if (saved && Number.isFinite(saved.budgetPerHour) && saved.budgetPerHour >= 0) out.budgetPerHour = saved.budgetPerHour;
  for (const id of EXTRA_IDS) {
    const base = DEFAULTS.extras[id];
    const given = saved?.extras?.[id] ?? {};
    const merged = { ...base };
    for (const key of Object.keys(base)) {
      if (given[key] !== undefined && typeof given[key] === typeof base[key]) merged[key] = given[key];
    }
    if (merged.scopes) merged.scopes = merged.scopes.filter((s) => SCOPES.includes(s));
    merged.enabled = given.enabled === true;
    out.extras[id] = merged;
  }
  return out;
}

/** The settings in force. A missing table or row means every extra is off. */
export async function loadExtrasSettings() {
  try {
    const { rows } = await pool.query(`SELECT value FROM setting WHERE key = 'play_extras'`);
    return mergeSettings(rows[0]?.value ?? null);
  } catch {
    return mergeSettings(null);
  }
}
