// Development-only: an in-memory fake of /api/play (Milestone 11.1, Google Play
// extras), in the backend's shapes. Numbers are made up but stable per app, so
// every panel, the Upcoming page and Settings → Play extras have something to show.
import { asStore, appleIdOf } from './mock-stores.ts';

type Json = Record<string, any>;
type Loader = (path: string) => Json | null;

const DAY = 86_400_000;
const isoDay = (t: number) => new Date(t).toISOString().slice(0, 10);
const today = () => Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate());

/** A stable number from a string (0 … 1). */
function seed(s: string): number {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return ((h >>> 0) % 10_000) / 10_000;
}

const SCOPES = ['top25', 'top100', 'followed', 'newcomers'];
const hours = (name: string, def: number, min: number, max: number) => ({ name, type: 'HOURS', defaultValue: def, min, max });
const scopes = (...def: string[]) => ({ name: 'scopes', type: 'SCOPES', defaultValue: def, min: null, max: null });
const DEFINITIONS = [
  { id: 'preregistration', number: 1, job: 'details', params: [hours('periodHours', 24, 6, 168),
    { name: 'afterLaunchDays', type: 'DAYS', defaultValue: 30, min: 1, max: 90 }, hours('afterLaunchPeriodHours', 168, 24, 720)] },
  { id: 'installs', number: 2, job: 'details', params: [hours('periodHours', 24, 6, 720), scopes('top25')] },
  { id: 'similar', number: 3, job: 'similar', params: [hours('periodHours', 168, 24, 720), scopes('top25')] },
  { id: 'developer', number: 4, job: 'developer', params: [hours('periodHours', 168, 24, 720), scopes('top25')] },
  { id: 'reviews', number: 5, job: 'reviews', params: [hours('periodHours', 24, 6, 720), scopes('top25'),
    { name: 'maxPages', type: 'INT', defaultValue: 2, min: 1, max: 10 }] },
  { id: 'suggest', number: 6, job: 'suggest', params: [hours('periodHours', 24, 6, 720),
    { name: 'terms', type: 'TERMS', defaultValue: ['tongits', 'pusoy', 'sabong', 'color game'], min: 0, max: 50 },
    { name: 'useRadarThemes', type: 'BOOL', defaultValue: true, min: null, max: null }] },
  { id: 'business', number: 7, job: 'details', params: [hours('periodHours', 168, 24, 720), scopes('top100')] },
];

function defaults(): Json {
  const extras: Json = {};
  for (const d of DEFINITIONS) {
    extras[d.id] = { enabled: false, ...Object.fromEntries(d.params.map((p) => [p.name, p.defaultValue])) };
  }
  // The fake shows a few extras on, so the panels have data.
  for (const id of ['preregistration', 'installs', 'similar', 'reviews']) extras[id].enabled = true;
  return { budgetPerHour: 200, extras };
}

let settings = defaults();
let updatedAt: string | null = null;

function validate(body: Json): Record<string, string> {
  const errors: Record<string, string> = {};
  const b = body.budgetPerHour;
  if (b !== undefined && !(Number.isInteger(b) && b >= 0 && b <= 2000)) errors.budgetPerHour = 'Must be a whole number between 0 and 2000';
  for (const [id, values] of Object.entries((body.extras ?? {}) as Json)) {
    const def = DEFINITIONS.find((d) => d.id === id);
    if (!def) { errors[`extras.${id}`] = 'Unknown extra'; continue; }
    for (const p of def.params) {
      const v = values[p.name];
      if (v === undefined) continue;
      const key = `extras.${id}.${p.name}`;
      if (['HOURS', 'DAYS', 'INT'].includes(p.type) && !(Number.isInteger(v) && v >= p.min! && v <= p.max!)) {
        errors[key] = `Must be a whole number between ${p.min} and ${p.max}`;
      }
      if (p.type === 'SCOPES' && !(Array.isArray(v) && v.length > 0 && v.every((s) => SCOPES.includes(s)))) errors[key] = 'Pick at least one';
    }
  }
  return errors;
}

/** Every Play app card of the fixtures, with its best current rank. */
function catalogue(load: Loader): { app: Json; rank: Json | null }[] {
  const index = (load('search-index.json') ?? []) as unknown as Json[];
  return index.map((r) => {
    const best = (r.charts as Json[]).slice().sort((a, b) => a.rank - b.rank)[0];
    return {
      app: asStore({ ...r.app }, 'play') as Json,
      rank: best ? { chart: asStore(best.chart, 'play'), rank: best.rank, change7d: Math.round((seed(r.app.appleAppId) - 0.4) * 12) } : null,
    };
  });
}

function listed(entry: { app: Json; rank: Json | null }, position: number | null): Json {
  const s = seed(entry.app.storeAppId);
  const floor = [10_000, 100_000, 1_000_000, 5_000_000][Math.floor(s * 4)]!;
  return {
    app: entry.app, position, rank: entry.rank, released: isoDay(today() - Math.round(s * 900) * DAY),
    installsMin: floor, installsText: `${floor.toLocaleString('en')}+`, firstSeenAt: new Date(today() - 20 * DAY).toISOString(),
  };
}

function statusOf(appId: string): Json {
  const s = seed(appId);
  return {
    day: isoDay(today()), preregister: s > 0.93, earlyAccess: false, released: s > 0.93 ? null : isoDay(today() - Math.round(s * 900) * DAY),
    playPass: s > 0.85, offersIap: s > 0.2, iapRange: s > 0.2 ? '₱49.00 - ₱4,990.00 per item' : null,
    iapMin: s > 0.2 ? 49 : null, iapMax: s > 0.2 ? 4990 : null, currency: 'PHP', adSupported: s < 0.7,
  };
}

export function handlePlay(path: string, method: string, body: Json, qs: URLSearchParams, load: Loader): { status: number; body: unknown } {
  const notFound = (detail: string) => ({ status: 404, body: { status: 404, detail } });
  const all = catalogue(load);

  if (path === '/api/play/extras') {
    if (method === 'PUT') {
      const errors = validate(body);
      if (Object.keys(errors).length) return { status: 400, body: { status: 400, detail: 'Invalid extras', errors } };
      const next = structuredClone(settings);
      if (body.budgetPerHour !== undefined) next.budgetPerHour = body.budgetPerHour;
      for (const [id, values] of Object.entries((body.extras ?? {}) as Json)) Object.assign(next.extras[id], values);
      settings = next;
      updatedAt = new Date().toISOString();
    }
    return {
      status: 200,
      body: {
        settings, definitions: DEFINITIONS, scopes: SCOPES, updatedAt,
        usage: { requestsLastHour: 37, requestsLast24h: 612, requests24h: { details: 340, similar: 96, reviews: 176 },
          errors24h: { reviews: 2 }, pausedUntil: {} },
      },
    };
  }

  if (path === '/api/play/upcoming') {
    const upcoming = (e: { app: Json; rank: Json | null }, since: number | null, launched: number | null) => ({
      app: e.app, status: { ...statusOf(e.app.storeAppId), preregister: launched == null }, since: since == null ? null : isoDay(since),
      launchedOn: launched == null ? null : isoDay(launched), rank: launched == null ? null : e.rank, category: 'GAME_CASINO',
    });
    return {
      status: 200,
      body: {
        country: qs.get('country') ?? 'ph', category: null,
        preregistration: all.slice(40, 43).map((e, i) => upcoming(e, today() - (30 - i * 9) * DAY, null)),
        launched: all.slice(3, 5).map((e, i) => upcoming(e, today() - (40 + i) * DAY, today() - (4 + i * 6) * DAY)),
      },
    };
  }

  if (path === '/api/play/suggest') {
    const term = qs.get('term') ?? 'tongits';
    return {
      status: 200,
      body: { term, country: qs.get('country') ?? 'ph', terms: ['color game', 'pusoy', 'sabong', 'tongits'],
        days: [0, 1, 2].map((d) => ({ day: isoDay(today() - d * DAY), suggestions: [term, `${term} online`, `${term} gcash`] })) },
    };
  }

  const m = path.match(/^\/api\/play\/apps\/([^/]+)\/(installs|status|similar|developer-apps|reviews)$/);
  if (!m) return notFound(`Unknown endpoint ${path}`);
  const appId = decodeURIComponent(m[1]!);
  if (/^\d+$/.test(appId)) return notFound(`No Google Play app ${appId}`);
  const s = seed(appId);
  const base = { storeAppId: appId, country: 'ph' };

  switch (m[2]) {
    case 'installs': {
      const range = qs.get('range') ?? '30d';
      const n = range === '1y' ? 365 : range === '90d' ? 90 : 30;
      const start = 400_000 + Math.round(s * 4_000_000);
      const days = Array.from({ length: n }, (_, i) => {
        const max = Math.round(start * (1 + (i / n) * (0.1 + s * 0.6)));
        const min = max >= 1_000_000 ? 1_000_000 : 100_000;
        return { day: isoDay(today() - (n - 1 - i) * DAY), min, max, text: `${min.toLocaleString('en')}+` };
      });
      const milestones = days.flatMap((d, i) => (i > 0 && d.min > days[i - 1]!.min
        ? [{ type: 'INSTALLS_MILESTONE', day: d.day, from: days[i - 1]!.text, to: d.text }] : []));
      return { status: 200, body: { ...base, range, precise: true, days, milestones } };
    }
    case 'status': {
      const status = statusOf(appId);
      const opened = status.preregister ? isoDay(today() - 12 * DAY) : null;
      return { status: 200, body: { ...base, status, upcomingSince: opened, launchedOn: null,
        events: opened ? [{ type: 'PREREGISTER_OPENED', day: opened, from: null, to: null }] : [] } };
    }
    case 'similar': {
      const at = Math.floor(s * (all.length - 8));
      return { status: 200, body: { ...base, collectedAt: new Date(today()).toISOString(),
        apps: all.slice(at, at + 8).filter((e) => e.app.storeAppId !== appId).map((e, i) => listed(e, i + 1)) } };
    }
    case 'developer-apps': {
      const me = all.find((e) => e.app.storeAppId === appId);
      const dev = me?.app.developer ?? 'Dev';
      return { status: 200, body: { ...base, developerId: dev, developer: dev, collectedAt: new Date(today()).toISOString(),
        apps: all.filter((e) => e.app.developer === dev && appleIdOf(e.app.storeAppId) !== appleIdOf(appId)).slice(0, 5).map((e) => listed(e, null)) } };
    }
    default: {
      const range = qs.get('range') ?? '7d';
      const days = Array.from({ length: 7 }, (_, i) => {
        const n = 3 + Math.round(seed(`${appId}${i}`) * 9);
        const scores = [0, 0, 0, 0, 0].map((_, k) => Math.round(n * [0.12, 0.05, 0.08, 0.2, 0.55][k]!));
        return { day: isoDay(today() - (6 - i) * DAY), newReviews: n, avgScore: 4.0, scores, devReplies: Math.round(n * 0.3) };
      });
      const texts = ['Fun game, but too many ads lately.', 'Lost my coins after the update. Please fix!', 'Best tongits app, smooth and fast.',
        'Good but the matchmaking is slow at night.'];
      return { status: 200, body: { ...base, range, language: 'en', days,
        latest: texts.map((text, i) => ({ date: new Date(today() - i * 7 * 3_600_000).toISOString(), score: [3, 1, 5, 4][i], text,
          version: '2.4.1', thumbsUp: i * 3, replied: i === 1 })) } };
    }
  }
}
