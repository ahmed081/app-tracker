// Development-only fake of the watchlist API (/api/watch), kept in memory:
// changes last until the dev server restarts. Same shapes, rules and status
// codes as the backend (400 with {"errors": {...}}, 404), no admin key.
// Ranks, trends and events come from the recorded chart fixtures.
type Json = Record<string, any>;
type Load = (path: string) => Json | null;

const PRESETS = ['IMPORTANT', 'ALL', 'CUSTOM'];
const CUSTOM_CHOICES = ['REACHED_NUMBER_ONE', 'LOST_NUMBER_ONE', 'ENTERED_TOP_N', 'LEFT_TOP_N', 'LEFT_CHART', 'BIG_MOVE',
  'RISING_STARTED', 'NEW_ENTRY', 'RE_ENTRY', 'NEW_VERSION', 'MOVED_UP', 'MOVED_DOWN'];
const TIERS = [10, 5];
const HIGHEST_TIER = Math.max(...TIERS);
const WINDOWS = ['1h', '24h', '7d', '30d'];

type Store = 'apple' | 'play';
// Play watches are numbered from 1000, so a watch id tells its store (see mock-stores.ts).
const nextIds: Record<Store, number> = { apple: 1, play: 1000 };
let nextId = 1;
const now = () => new Date().toISOString();
const important = () => ({ preset: 'IMPORTANT', eventTypes: null, minPlaces: null, tiers: null });

function newWatch(kind: string, appleAppId: string | null, chartKey: string | null, developer: string | null = null): Json {
  return { id: nextId++, kind, appleAppId, chartKey, active: true, rule: kind === 'APP' ? important() : null, createdAt: now(),
    updatedAt: now(), developerId: developer, developer };
}

// A few watches to start with, so the screens have something to show. Each store
// has its own list (ids are in the Apple fixtures' terms, see mock-stores.ts).
function seed(store: Store): Json[] {
  nextId = nextIds[store];
  const list = [
    newWatch('APP', store === 'apple' ? '900000011' : '900000028', 'ph/7006/top-free'),
    newWatch('APP', '900000002', null),
    newWatch('CHART', null, 'ph/7006/top-free'),
    newWatch('DEVELOPER', null, null, 'Pearl Coast Studio'),
  ];
  nextIds[store] = nextId;
  return list;
}
const WATCHES: Record<Store, Json[]> = { apple: seed('apple'), play: seed('play') };
const SEEN: Record<Store, string | null> = { apple: null, play: null };
let watches = WATCHES.apple;

const invalid = (errors: Json) => ({ status: 400, body: { status: 400, detail: `Invalid fields: [${Object.keys(errors).join(', ')}]`, errors } });

export function handleWatch(p: string, method: string, body: Json, qs: URLSearchParams, load: Load, store: Store = 'apple'):
  { status: number; body: unknown } {
  watches = WATCHES[store];
  const charts = (load('charts.json') ?? []) as unknown as Json[];
  const index = (load('search-index.json') ?? []) as unknown as Json[];

  if (p === '/api/watch/status' && method === 'GET') return { status: 200, body: watches.filter((w) => w.active) };
  if (p.startsWith('/api/alerts')) return handleAlerts(p, method, body, qs, load, store);

  if (p === '/api/watch' && method === 'GET') {
    const list = watchlist(qs.get('window') ?? '24h', charts, index, load);
    return { status: 200, body: { ...list, developers: list.developers.map((d) => ({ ...d, store })) } };
  }

  if (p === '/api/watch' && method === 'POST') {
    const errors: Json = {};
    const kind = body.kind;
    if (kind !== 'APP' && kind !== 'CHART' && kind !== 'DEVELOPER') errors.kind = 'APP, CHART or DEVELOPER';
    if (kind === 'DEVELOPER' && !body.developerId) errors.developerId = 'Required';
    if (kind === 'APP' && !index.some((r) => r.app.appleAppId === body.appleAppId)) errors.appleAppId = `Unknown app ${body.appleAppId}`;
    if (kind === 'CHART' && body.appleAppId) errors.appleAppId = 'A chart watch follows no app';
    if (kind === 'CHART' && !body.chartKey) errors.chartKey = 'Required';
    if (body.chartKey && !charts.some((c) => c.key === body.chartKey)) errors.chartKey = `Unknown chart ${body.chartKey}`;
    if (Object.keys(errors).length) return invalid(errors);
    const appleAppId = kind === 'APP' ? body.appleAppId : null;
    const chartKey = kind === 'DEVELOPER' ? null : body.chartKey ?? null;
    const developer = kind === 'DEVELOPER' ? developerName(String(body.developerId), index) : null;
    let w = watches.find((x) => x.kind === kind && x.appleAppId === appleAppId && x.chartKey === chartKey && x.developer === developer);
    if (w) Object.assign(w, { active: true, updatedAt: now() });     // following again keeps the rule
    else {
      nextId = nextIds[store];
      watches.push(w = newWatch(kind, appleAppId, chartKey, developer));
      nextIds[store] = nextId;
    }
    return { status: 200, body: w };
  }

  const m = p.match(/^\/api\/watch\/(\d+)$/);
  if (m && method === 'PUT') {
    const w = watches.find((x) => x.id === Number(m[1]));
    if (!w) return { status: 404, body: { status: 404, detail: `No watch ${m[1]}` } };
    if (body.rule) {
      if (w.kind !== 'APP') return invalid({ rule: 'Only an app watch has an editable rule' });
      const r = body.rule;
      const errors: Json = {};
      if (!PRESETS.includes(r.preset)) errors.preset = `One of ${PRESETS}`;
      if (r.preset === 'CUSTOM') {
        if (!r.eventTypes?.length) errors.eventTypes = 'Pick at least one event type';
        else if (!r.eventTypes.every((t: string) => CUSTOM_CHOICES.includes(t))) errors.eventTypes = `Among ${CUSTOM_CHOICES}`;
        if (r.minPlaces != null && (r.minPlaces < 1 || r.minPlaces > 200)) errors.minPlaces = 'Must be between 1 and 200';
        if (r.tiers != null && (!r.tiers.length || !r.tiers.every((t: number) => TIERS.includes(t)))) errors.tiers = `Among the configured tiers ${TIERS}`;
      }
      if (Object.keys(errors).length) return invalid(errors);
      w.rule = r.preset === 'CUSTOM'
        ? { preset: 'CUSTOM', eventTypes: [...new Set(r.eventTypes)], minPlaces: r.minPlaces ?? 10, tiers: r.tiers ?? null }
        : { preset: r.preset, eventTypes: null, minPlaces: null, tiers: null };
    }
    if (typeof body.active === 'boolean') w.active = body.active;
    w.updatedAt = now();
    return { status: 200, body: w };
  }

  return { status: 404, body: { status: 404, detail: `Unknown endpoint ${method} ${p}` } };
}

function watchlist(window: string, charts: Json[], index: Json[], load: Load) {
  const w = WINDOWS.includes(window) ? window : '24h';
  const ranking = (key: string) => load(`chart/${key}/ranking.${w}.json`);
  const events = (key: string) => ((load(`chart/${key}/events.json`)?.events ?? []) as Json[]);
  const card = (appleAppId: string) => index.find((r) => r.app.appleAppId === appleAppId)?.app ?? null;

  const line = (watch: Json, appleAppId: string, key: string) => {
    const data = ranking(key);
    const row = (data?.rows as Json[] | undefined)?.find((r) => r.app.appleAppId === appleAppId);
    const last = events(key).find((e) => e.app?.appleAppId === appleAppId && e.importance >= 2 && e.primary) ?? null;
    return {
      watchId: watch.id, allCharts: watch.chartKey === null, rule: watch.rule, chart: key, app: row?.app ?? card(appleAppId),
      currentRank: row?.rank ?? null, windowChange: row?.windowChange ?? null,
      windowStatus: !data ? 'NO_DATA' : row ? row.windowStatus : 'OUT', trend: row?.trend ?? [], lastEvent: last,
    };
  };

  const apps: Json[] = [];
  const watchedCharts: Json[] = [];
  const developers: Json[] = [];
  for (const watch of watches.filter((x) => x.active)) {
    if (watch.kind === 'DEVELOPER') {
      const games = index.filter((r) => r.app.developer === watch.developer);
      const ranked = games.flatMap((r) => ((r.charts ?? []) as Json[]).map((c) => ({ chart: c.chart, rank: c.rank, app: r.app })))
        .filter((x) => x.rank != null).sort((a, b) => a.rank - b.rank);
      developers.push({ watchId: watch.id, developerId: watch.developerId, developer: watch.developer, store: 'apple',
        games: games.length, inCharts: games.filter((r) => (r.charts ?? []).length > 0).length, best: ranked[0] ?? null,
        newest: games[0] ? { app: games[0].app, firstSeenAt: new Date(Date.now() - 3 * 86_400_000).toISOString() } : null });
      continue;
    }
    if (watch.kind === 'CHART') {
      const chart = charts.find((c) => c.key === watch.chartKey);
      const rows = (ranking(watch.chartKey)?.rows ?? []) as Json[];
      const top = rows.find((r) => r.rank === 1);
      const since = load(`chart/${watch.chartKey}/headlines.24h.json`)?.numberOne?.since ?? null;
      const lastKeyMove = events(watch.chartKey).find((e) => !e.gap && (e.type === 'REACHED_NUMBER_ONE'
        || (e.type === 'ENTERED_TOP_N' && e.tier === HIGHEST_TIER) || (e.type === 'NEW_ENTRY' && e.currentRank <= HIGHEST_TIER))) ?? null;
      if (chart) watchedCharts.push({ watchId: watch.id, chart, numberOne: top ? { app: top.app, since } : null, lastKeyMove });
      continue;
    }
    const keys: string[] = watch.chartKey ? [watch.chartKey]
      : ((index.find((r) => r.app.appleAppId === watch.appleAppId)?.charts ?? []) as Json[]).map((c) => c.chart);
    if (keys.length === 0) {
      apps.push({ watchId: watch.id, allCharts: true, rule: watch.rule, chart: null, app: card(watch.appleAppId),
        currentRank: null, windowChange: null, windowStatus: 'OUT', trend: [], lastEvent: null });
    }
    for (const key of keys) apps.push(line(watch, watch.appleAppId, key));
  }
  apps.sort((a, b) => (a.currentRank ?? Infinity) - (b.currentRank ?? Infinity));
  const asOf = charts.map((c) => c.asOf).filter(Boolean).sort().at(-1) ?? null;
  return { window: w, asOf, apps, charts: watchedCharts, developers };
}

/** Apple developer ids are numbers: the mock maps them to the index's developer names. */
function developerName(id: string, index: Json[]): string {
  return index.find((r) => r.app.developerAppleId === id || r.app.developer === id)?.app.developer ?? id;
}

// ---------------------------------------------------------------- alerts

const IMPORTANT = ['REACHED_NUMBER_ONE', 'LOST_NUMBER_ONE', 'ENTERED_TOP_N', 'LEFT_TOP_N', 'LEFT_CHART'];
const ALL = [...IMPORTANT, 'BIG_MOVE', 'RISING_STARTED', 'NEW_ENTRY', 'RE_ENTRY', 'NEW_VERSION'];
const DAY = 86_400_000;

function ruleMatches(rule: Json, e: Json): boolean {
  if (rule.preset === 'IMPORTANT') return IMPORTANT.includes(e.type);
  if (rule.preset === 'ALL') return ALL.includes(e.type);
  if (!(rule.eventTypes ?? []).includes(e.type)) return false;
  if (['BIG_MOVE', 'MOVED_UP', 'MOVED_DOWN'].includes(e.type)) {
    const moved = Math.abs((e.previousRank ?? 0) - (e.currentRank ?? 0));
    if (moved < (rule.minPlaces ?? 10)) return false;
  }
  if (['ENTERED_TOP_N', 'LEFT_TOP_N'].includes(e.type) && rule.tiers) return rule.tiers.includes(e.tier);
  return true;
}

/** The fixtures' events of every chart, shifted so the newest happened 20 minutes ago. */
function allEvents(load: Load): Json[] {
  const charts = (load('charts.json') ?? []) as unknown as Json[];
  const events = charts.flatMap((c) => ((load(`chart/${c.key}/events.json`)?.events ?? []) as Json[]).map((e): Json => ({ ...e, chart: c.key })));
  const newest = Math.max(...events.map((e) => Date.parse(e.at)));
  const shift = Date.now() - 20 * 60_000 - newest;
  return events.filter((e) => !e.gap && e.importance >= 1)
    .map((e): Json => ({ ...e, at: new Date(Date.parse(e.at) + shift).toISOString() }))
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || b.id - a.id);
}

function matchAlerts(list: Json[], load: Load): Json[] {
  const out: Json[] = [];
  for (const e of allEvents(load)) {
    for (const w of list.filter((x) => x.active)) {
      const id = e.app?.appleAppId;
      let type: string | null = null;
      if (w.kind === 'APP' && id === w.appleAppId && (w.chartKey === null || w.chartKey === e.chart) && ruleMatches(w.rule, e)) type = e.type;
      if (w.kind === 'CHART' && w.chartKey === e.chart && (e.type === 'REACHED_NUMBER_ONE'
        || (e.type === 'ENTERED_TOP_N' && e.tier === HIGHEST_TIER) || (e.type === 'NEW_ENTRY' && e.currentRank <= HIGHEST_TIER))) type = e.type;
      if (w.kind === 'DEVELOPER' && e.app?.developer === w.developer && e.type === 'ENTERED_TOP_N' && e.tier === HIGHEST_TIER) {
        type = 'DEV_TOP_ENTRY';
      }
      if (type) {
        out.push({ key: `e${e.id}`, event: { ...e, type }, watchId: w.id, watchKind: w.kind, developer: w.developer ?? null,
          isNew: false, from: null, to: null });
        break;   // one alert per event (the backend keeps the most permissive watch)
      }
    }
  }
  return out;
}

function handleAlerts(p: string, method: string, body: Json, qs: URLSearchParams, load: Load, store: Store) {
  const seen = (s: Store) => SEEN[s];
  const unread = (rows: Json[], s: Store) => {
    const since = seen(s) ? Date.parse(seen(s)!) : Date.now() - 7 * DAY;
    return rows.filter((a) => Date.parse(a.event.at) > since);
  };
  const withNew = (rows: Json[], s: Store) => {
    const since = seen(s) ? Date.parse(seen(s)!) : Date.now() - 7 * DAY;
    return rows.map((a) => ({ ...a, isNew: Date.parse(a.event.at) > since }));
  };

  if (p === '/api/alerts/count' && method === 'GET') {
    return { status: 200, body: { store, unread: unread(matchAlerts(watches, load), store).length, seenAt: seen(store) } };
  }
  if (p === '/api/alerts/seen' && method === 'POST') {
    SEEN[store] = now();
    return { status: 200, body: { store, unread: 0, seenAt: SEEN[store] } };
  }
  if (p === '/api/alerts/preview' && method === 'GET') {
    const w = watches.find((x) => x.id === Number(qs.get('watchId')));
    if (!w) return { status: 404, body: { status: 404, detail: `No watch ${qs.get('watchId')}` } };
    const csv = (k: string) => (qs.get(k) ? qs.get(k)!.split(',') : null);
    const rule = { preset: qs.get('preset') ?? 'IMPORTANT', eventTypes: csv('eventTypes'),
      minPlaces: qs.get('minPlaces') ? Number(qs.get('minPlaces')) : null, tiers: csv('tiers')?.map(Number) ?? null };
    if (rule.preset === 'CUSTOM' && !(rule.eventTypes ?? []).length) return invalid({ eventTypes: 'Pick at least one event type' });
    const rows = matchAlerts([{ ...w, rule, active: true }], load).filter((a) => Date.parse(a.event.at) > Date.now() - 7 * DAY);
    return { status: 200, body: { watchId: w.id, window: '7d', count: rows.length, examples: withNew(rows.slice(0, 3), store) } };
  }
  if (p === '/api/alerts' && method === 'GET') {
    const window = qs.get('window') ?? '7d';
    const span = window === '24h' ? DAY : window === '30d' ? 30 * DAY : 7 * DAY;
    let rows = matchAlerts(watches, load).filter((a) => Date.parse(a.event.at) > Date.now() - span)
      .filter((a) => !qs.get('chart') || a.event.chart === qs.get('chart'))
      .filter((a) => !qs.get('type') || a.event.type === qs.get('type'));
    const before = qs.get('before');
    if (before) {
      const [at, key] = before.split('~');
      rows = rows.filter((a) => Date.parse(a.event.at) < Number(at) || (Date.parse(a.event.at) === Number(at) && a.key < key!));
    }
    const limit = Number(qs.get('limit') ?? 50);
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    const next = rows.length > limit && last ? `${Date.parse(last.event.at)}~${last.key}` : null;
    return { status: 200, body: { store, window, seenAt: seen(store), alerts: withNew(page, store), next } };
  }
  return { status: 404, body: { status: 404, detail: `Unknown endpoint ${method} ${p}` } };
}
