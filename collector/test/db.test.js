// Integration test against a real PostgreSQL. Runs only when TEST_DATABASE_URL
// is set; the database is wiped. A local HTTP server plays the role of Apple.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { writeFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { feedBody, range } from './helpers.js';

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : 'set TEST_DATABASE_URL to run database tests';

// Mutable "Apple": path → { status, body }
const routes = new Map();
let server;
let m; // loaded modules

before(async () => {
  if (skip) return;
  server = createServer((req, res) => {
    const r = routes.get(req.url) ?? { status: 404, body: 'not found' };
    res.writeHead(r.status, { 'content-type': 'text/javascript; charset=utf-8' });
    res.end(r.body);
  });
  await new Promise((resolve) => server.listen(0, resolve));

  Object.assign(process.env, {
    DATABASE_URL: url,
    APPLE_BASE_URL: `http://127.0.0.1:${server.address().port}`,
    HTTP_RETRY_DELAYS_MS: '',
    HTTP_MIN_INTERVAL_MS: '0',
    JITTER_MAX_SECONDS: '0',
    RETRY_AFTER_MINUTES: '0',
    PLAY_RETRY_AFTER_MINUTES: '0',
    MIN_ENTRIES: '25',
  });
  const { readFile } = await import('node:fs/promises');
  m = {
    db: await import('../src/db.js'),
    collect: await import('../src/collect.js'),
    charts: await import('../src/charts.js'),
    genres: await import('../src/genres.js'),
    http: await import('../src/apple/http.js'),
    play: await import('../src/play/client.js'),
    extras: await import('../src/play/extras/index.js'),
    extrasSettings: await import('../src/play/extras/settings.js'),
  };
  const sql = (f) => readFile(new URL(`../db/${f}`, import.meta.url), 'utf8');
  await m.db.pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await m.db.pool.query(await sql('schema.sql'));
  await m.db.pool.query(await sql('seed.sql'));
  // The seed collects every 12 hours; these tests reason in hourly slots.
  await m.db.pool.query('UPDATE tracking SET interval_minutes = 60');
  // Milestone 11: every test below runs on the schema with the store dimension.
  await m.db.pool.query(await sql('play.sql'));
  // Milestone 11.1: the extras' tables (raw_play_details.requested_by is used by M11's details queue).
  await m.db.pool.query(await sql('play_extras.sql'));
  await m.db.pool.query(await sql('play_app_page.sql'));
});

after(async () => {
  if (skip) return;
  await m.db.closePool();
  server.close();
});

const q = async (text, params) => (await m.db.pool.query(text, params)).rows;
const feedPath = (genre) => `/ph/rss/topfreeapplications/limit=200/genre=${genre}/json`;
const silent = () => {};

test('configuration turns into charts, with every switch respected', { skip }, async () => {
  await m.charts.syncCharts();
  let charts = await q(`SELECT chart_key, active FROM v_chart ORDER BY chart_key`);
  assert.deepEqual(charts, [
    { chart_key: 'ph/7004/top-free', active: true },
    { chart_key: 'ph/7005/top-free', active: true },
    { chart_key: 'ph/7006/top-free', active: true },
  ]);

  // Disable a genre → its chart deactivates; re-enable → same chart, active again.
  await q(`UPDATE genre SET enabled = false WHERE id = 7004`);
  await m.charts.syncCharts();
  charts = await q(`SELECT chart_key, active FROM v_chart WHERE genre_id = 7004`);
  assert.deepEqual(charts, [{ chart_key: 'ph/7004/top-free', active: false }]);
  await q(`UPDATE genre SET enabled = true WHERE id = 7004`);
  await m.charts.syncCharts();
  assert.equal((await q(`SELECT count(*)::int AS n FROM chart`))[0].n, 3);

  // all_countries: enabling a country starts tracking there.
  await q(`UPDATE tracking SET all_countries = true WHERE genre_id = 7005`);
  await q(`UPDATE country SET enabled = true WHERE code = 'us'`);
  await m.charts.syncCharts();
  assert.deepEqual(await q(`SELECT chart_key FROM v_chart WHERE active AND genre_id = 7005 ORDER BY 1`),
    [{ chart_key: 'ph/7005/top-free' }, { chart_key: 'us/7005/top-free' }]);

  // Disabling the country stops it everywhere; nothing is deleted.
  await q(`UPDATE country SET enabled = false WHERE code = 'us'`);
  await m.charts.syncCharts();
  assert.deepEqual(await q(`SELECT chart_key, active FROM v_chart WHERE country_code = 'us'`),
    [{ chart_key: 'us/7005/top-free', active: false }]);
  await q(`UPDATE tracking SET all_countries = false WHERE genre_id = 7005`);
});

test('genre sync adds new genres disabled and keeps your switches', { skip }, async () => {
  const tree = JSON.stringify({ 36: { id: '36', name: 'App Store', subgenres: {
    6014: { id: '6014', name: 'Games', subgenres: {
      7004: { id: '7004', name: 'Board' }, 7005: { id: '7005', name: 'Card' },
      7006: { id: '7006', name: 'Casino' }, 7019: { id: '7019', name: 'Word' },
    } } } } });
  const r = await m.genres.syncGenresFromBody(tree);
  assert.equal(r.added, 1);
  const rows = await q(`SELECT id, enabled, available_on_apple FROM genre WHERE id IN (7006, 7019) ORDER BY id`);
  assert.deepEqual(rows, [
    { id: 7006, enabled: true, available_on_apple: true },
    { id: 7019, enabled: false, available_on_apple: true },
  ]);
  // Apple's sync never touches Google Play's categories.
  assert.equal((await q(`SELECT count(*)::int AS n FROM genre WHERE store = 'play' AND NOT available_on_apple`))[0].n, 0);
});

test('hourly collection builds history and rank changes', { skip }, async () => {
  const http = m.http.createHttpClient({ minIntervalMs: 0, retryDelaysMs: [] });
  routes.set(feedPath(7004), { status: 200, body: feedBody(range(201, 230)) });
  routes.set(feedPath(7005), { status: 200, body: feedBody(range(301, 330)) });

  // Yesterday 10:00: apps 1..100, app 5 at #5.
  const day1 = new Date('2026-10-18T10:05:00Z');
  routes.set(feedPath(7006), { status: 200, body: feedBody(range(1, 100)) });
  await m.collect.collectDue({ http, now: day1, jitter: false, log: silent });

  // Collecting again in the same slot stores nothing new.
  await m.collect.collectDue({ http, now: new Date('2026-10-18T10:20:00Z'), jitter: false, log: silent });
  assert.equal((await q(`SELECT count(*)::int AS n FROM raw_reading`))[0].n, 3);

  // Today 10:00: app 5 climbs to #2, app 101 is new at #1, app 100 left, app 7 renamed.
  const today = [101, 1, 5, ...range(2, 4), ...range(6, 99)];
  routes.set(feedPath(7006), {
    status: 200,
    body: feedBody(today, { updated: '2026-10-19T03:05:00-07:00', names: { 7: 'Renamed App' } }),
  });
  await m.collect.collectDue({ http, now: new Date('2026-10-19T10:05:00Z'), jitter: false, log: silent });

  const snaps = await q(`SELECT slot_start, status, entry_count, is_baseline, feed_updated_at
                         FROM snapshot s JOIN v_chart c ON c.id = s.chart_id
                         WHERE c.chart_key = 'ph/7006/top-free' ORDER BY slot_start`);
  assert.equal(snaps.length, 2);
  assert.deepEqual(snaps.map((s) => [s.status, s.entry_count, s.is_baseline]),
    [['VALID', 100, true], ['VALID', 100, false]]);
  assert.equal(snaps[1].feed_updated_at.toISOString(), '2026-10-19T10:05:00.000Z');

  const change = await q(`SELECT apple_app_id, current_rank, previous_rank, change
                          FROM v_rank_change_24h WHERE chart_key = 'ph/7006/top-free'
                          AND apple_app_id IN ('900000005', '900000101') ORDER BY current_rank`);
  assert.deepEqual(change, [
    { apple_app_id: '900000101', current_rank: 1, previous_rank: null, change: null },
    { apple_app_id: '900000005', current_rank: 3, previous_rank: 5, change: 2 },
  ]);

  // App tracked since its first appearance; listing history captured the rename.
  const [app7] = await q(`SELECT a.first_seen_at, a.last_seen_at,
                                 (SELECT array_agg(name ORDER BY first_seen_at) FROM app_listing_version v WHERE v.app_id = a.id) AS names
                          FROM app a WHERE apple_app_id = '900000007'`);
  assert.equal(app7.first_seen_at.toISOString(), '2026-10-18T10:00:00.000Z');
  assert.equal(app7.last_seen_at.toISOString(), '2026-10-19T10:00:00.000Z');
  assert.deepEqual(app7.names, ['Test App 7', 'Renamed App']);

  // Unchanged apps keep one listing version.
  const [{ n }] = await q(`SELECT count(*)::int AS n FROM app_listing_version v JOIN app a ON a.id = v.app_id
                           WHERE a.apple_app_id = '900000005'`);
  assert.equal(n, 1);

  const history = await q(`SELECT slot_start, rank FROM v_ranking_history
                           WHERE apple_app_id = '900000005' AND chart_key = 'ph/7006/top-free' ORDER BY slot_start`);
  assert.deepEqual(history.map((h) => h.rank), [5, 3]);
});

test('a failed slot is recorded, then replaced by a successful retry', { skip }, async () => {
  const http = m.http.createHttpClient({ minIntervalMs: 0, retryDelaysMs: [] });
  const now = new Date('2026-10-19T11:02:00Z');
  routes.set(feedPath(7006), { status: 503, body: 'down' });
  await m.collect.collectDue({ http, now, jitter: false, log: silent });

  let [snap] = await q(`SELECT s.status, s.reasons FROM snapshot s JOIN v_chart c ON c.id = s.chart_id
                        WHERE c.chart_key = 'ph/7006/top-free' AND slot_start = '2026-10-19T11:00:00Z'`);
  assert.equal(snap.status, 'FAILED');
  assert.match(snap.reasons, /HTTP 503/);

  routes.set(feedPath(7006), { status: 200, body: feedBody(range(1, 100)) });
  await m.collect.collectDue({ http, now: new Date('2026-10-19T11:30:00Z'), jitter: false, log: silent });
  [snap] = await q(`SELECT s.status, s.entry_count, r.attempt_count FROM snapshot s
                    JOIN raw_reading r ON r.id = s.raw_reading_id JOIN v_chart c ON c.id = s.chart_id
                    WHERE c.chart_key = 'ph/7006/top-free' AND s.slot_start = '2026-10-19T11:00:00Z'`);
  assert.deepEqual(snap, { status: 'VALID', entry_count: 100, attempt_count: 2 });
});

test('importing a saved JSON file, and a short reading marked INCOMPLETE', { skip }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'feed-'));
  const file = join(dir, 'feed.json');
  await writeFile(file, feedBody(range(1, 12)));
  const r = await m.collect.importFile(file, 'ph:7006:TOP_FREE', '2026-10-19T12:00:00Z', { log: silent });
  assert.equal(r.status, 'INCOMPLETE');
  assert.equal(r.entries, 12);
  // Rankings are still stored for a short but well-formed reading.
  const [{ n }] = await q(`SELECT count(*)::int AS n FROM ranking WHERE snapshot_id = $1`, [r.snapshotId]);
  assert.equal(n, 12);
  // Importing the same slot again is a no-op.
  assert.equal(await m.collect.importFile(file, 'ph:7006:TOP_FREE', '2026-10-19T12:00:00Z', { log: silent }), null);
});

test('a Play chart: its own country switch, collection, history and details', { skip }, async () => {
  const fixture = await (await import('node:fs/promises')).readFile(new URL('./fixtures/play-ph-casino-list.json', import.meta.url), 'utf8');
  let listResult = () => JSON.parse(fixture);
  const detailCalls = [];
  const lib = {
    list: async () => listResult(),
    app: async ({ appId, country }) => { detailCalls.push([appId, country]); return { appId, title: appId, released: 'Nov 16, 2018' }; },
  };
  const play = m.play.createPlayClient({ lib, sleepImpl: async () => {}, minIntervalMs: 0, jitterMaxMs: 0 });
  const http = m.http.createHttpClient({ minIntervalMs: 0, retryDelaysMs: [] });

  await q(`UPDATE genre SET enabled = true WHERE id = 900006`);
  await q(`INSERT INTO tracking (genre_id, chart_type, interval_minutes) VALUES (900006, 'TOP_FREE', 60)`);
  await q(`INSERT INTO tracking_country (tracking_id, country_code) SELECT id, 'ph' FROM tracking WHERE genre_id = 900006`);

  // Apple's PH switch is on, but Play's is not: no Play chart yet.
  await m.charts.syncCharts();
  assert.equal((await q(`SELECT count(*)::int AS n FROM v_chart WHERE store = 'play'`))[0].n, 0);
  await q(`UPDATE store_country SET enabled = true WHERE store = 'play' AND country_code = 'ph'`);

  const now = new Date('2026-10-20T10:05:00Z');
  await m.collect.collectDue({ http, play, store: 'play', now, jitter: false, log: silent });

  const [snap] = await q(`SELECT s.status, s.entry_count, s.is_baseline, r.source, r.url FROM snapshot s
                          JOIN raw_reading r ON r.id = s.raw_reading_id JOIN v_chart c ON c.id = s.chart_id
                          WHERE c.chart_key = 'ph/900006/top-free'`);
  assert.deepEqual(snap, {
    status: 'VALID', entry_count: 30, is_baseline: true, source: 'google-play-scraper@10.1.4',
    url: 'play:list?collection=TOP_FREE&category=GAME_CASINO&country=ph&num=200',
  });
  // --store play collected no Apple chart in that pass.
  assert.equal((await q(`SELECT count(*)::int AS n FROM raw_reading r JOIN v_chart c ON c.id = r.chart_id
                         WHERE c.store = 'apple' AND r.slot_start = '2026-10-20T10:00:00Z'`))[0].n, 0);

  const [app] = await q(`SELECT a.store, a.store_app_id, a.apple_app_id, a.bundle_id, d.store AS dev_store,
                                d.store_developer_id, d.apple_developer_id, lv.store_url
                         FROM app a JOIN developer d ON d.id = a.developer_id
                         JOIN app_listing_version lv ON lv.app_id = a.id
                         WHERE a.store_app_id = 'com.tongitsgo.play'`);
  assert.deepEqual(app, {
    store: 'play', store_app_id: 'com.tongitsgo.play', apple_app_id: null, bundle_id: 'com.tongitsgo.play',
    dev_store: 'play', store_developer_id: 'Playjoy', apple_developer_id: null,
    store_url: 'https://play.google.com/store/apps/details?id=com.tongitsgo.play&gl=ph',
  });
  const history = await q(`SELECT rank FROM v_ranking_history WHERE store_app_id = 'com.tongitsgo.play'`);
  assert.deepEqual(history, [{ rank: 1 }]);

  // The same pass fetched the first details, best ranks first, within the per-pass cap.
  assert.equal(detailCalls.length, 10);
  assert.deepEqual(detailCalls[0], ['com.tongitsgo.play', 'ph']);
  const details = await q(`SELECT count(*)::int AS n, count(*) FILTER (WHERE error IS NULL)::int AS ok FROM raw_play_details`);
  assert.deepEqual(details[0], { n: 10, ok: 10 });

  // Google changes its page: the next slot is FAILED, nothing crashes.
  listResult = () => { throw new TypeError("Cannot read properties of undefined (reading 'fantasy-land/map')"); };
  await m.collect.collectDue({ http, play, store: 'play', now: new Date('2026-10-20T11:05:00Z'), jitter: false, log: silent });
  const [failed] = await q(`SELECT s.status, s.reasons FROM snapshot s JOIN v_chart c ON c.id = s.chart_id
                            WHERE c.chart_key = 'ph/900006/top-free' AND s.slot_start = '2026-10-20T11:00:00Z'`);
  assert.equal(failed.status, 'FAILED');
  assert.match(failed.reasons, /^fetch_error:play: Cannot read properties/);
});

test('play.sql: safe to re-run, Apple targets unchanged, older Apple inserts still work', { skip }, async () => {
  const { readFile } = await import('node:fs/promises');
  const targets = `SELECT tracking_id, country_code, genre_id, chart_type, depth, interval_minutes
                   FROM v_tracking_target WHERE store = 'apple' ORDER BY 1, 2`;
  const before = await q(targets);
  const play = await readFile(new URL('../db/play.sql', import.meta.url), 'utf8');
  await m.db.pool.query(play);
  await m.db.pool.query(play);
  assert.deepEqual(await q(targets), before);

  // Code written before Milestone 11 inserts Apple rows with the Apple id only.
  const [dev] = await q(`INSERT INTO developer (apple_developer_id, name, first_seen_at)
                         VALUES ('m11-dev', 'Old dev', now()) RETURNING store, store_developer_id`);
  assert.deepEqual(dev, { store: 'apple', store_developer_id: 'm11-dev' });
  const [app] = await q(`INSERT INTO app (apple_app_id, first_seen_at, last_seen_at)
                         VALUES ('m11-app', now(), now()) RETURNING store, store_app_id`);
  assert.deepEqual(app, { store: 'apple', store_app_id: 'm11-app' });

  // A Play app never carries an Apple id, and Play categories stay in their range.
  await assert.rejects(q(`INSERT INTO app (store, store_app_id, apple_app_id, first_seen_at, last_seen_at)
                          VALUES ('play', 'com.m11.x', '1', now(), now())`), /app_store_check/);
  await assert.rejects(q(`INSERT INTO genre (id, name) VALUES (900500, 'Not Apple')`), /genre_play_range_check/);
});

test('play_extras.sql: safe to re-run, and neither role can delete', { skip }, async () => {
  const { readFile } = await import('node:fs/promises');
  for (const role of ['app_collector', 'app_backend']) {
    await q(`DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${role}') THEN CREATE ROLE ${role} NOLOGIN; END IF; END $$`);
  }
  const extras = await readFile(new URL('../db/play_extras.sql', import.meta.url), 'utf8');
  await m.db.pool.query(extras);
  await m.db.pool.query(extras);
  const tables = ['raw_play_extra', 'play_app_status_day', 'play_installs_day', 'play_similar', 'play_developer_app',
    'play_review_day', 'play_review_text', 'play_suggest'];
  for (const t of tables) {
    for (const role of ['app_collector', 'app_backend']) {
      const [r] = await q(`SELECT has_table_privilege($1, $2, 'DELETE') AS del, has_table_privilege($1, $2, 'TRUNCATE') AS tr`, [role, t]);
      assert.deepEqual(r, { del: false, tr: false }, `${role} on ${t}`);
    }
  }
  const [p] = await q(`SELECT has_table_privilege('app_collector', 'raw_play_extra', 'INSERT') AS c_ins,
                              has_table_privilege('app_backend', 'raw_play_extra', 'INSERT') AS b_ins,
                              has_column_privilege('app_backend', 'raw_play_extra', 'processed_at', 'UPDATE') AS b_upd,
                              has_table_privilege('app_backend', 'play_similar', 'INSERT') AS b_derived,
                              has_table_privilege('app_collector', 'play_similar', 'INSERT') AS c_derived`);
  assert.deepEqual(p, { c_ins: true, b_ins: false, b_upd: true, b_derived: true, c_derived: false });
  assert.equal((await q(`SELECT count(*)::int AS n FROM information_schema.columns
                         WHERE table_name = 'raw_play_details' AND column_name = 'requested_by'`))[0].n, 1);
});

test('play_app_page.sql: safe to re-run, and neither role can delete', { skip }, async () => {
  const { readFile } = await import('node:fs/promises');
  for (const role of ['app_collector', 'app_backend']) {
    await q(`DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${role}') THEN CREATE ROLE ${role} NOLOGIN; END IF; END $$`);
  }
  const page = await readFile(new URL('../db/play_app_page.sql', import.meta.url), 'utf8');
  await m.db.pool.query(page);
  await m.db.pool.query(page);
  for (const role of ['app_collector', 'app_backend']) {
    const [r] = await q(`SELECT has_table_privilege($1, 'play_listing_change', 'DELETE') AS del,
                                has_table_privilege($1, 'play_listing_change', 'TRUNCATE') AS tr`, [role]);
    assert.deepEqual(r, { del: false, tr: false }, role);
  }
  const [p] = await q(`SELECT has_table_privilege('app_backend', 'play_listing_change', 'INSERT') AS b_ins,
                              has_table_privilege('app_collector', 'play_listing_change', 'INSERT') AS c_ins`);
  assert.deepEqual(p, { b_ins: true, c_ins: false });
  assert.equal((await q(`SELECT count(*)::int AS n FROM information_schema.columns
                         WHERE table_name = 'play_review_text' AND column_name = 'reply_at'`))[0].n, 1);
});

test('Play extras: jobs within the budget, personal data stripped, pause after failures', { skip }, async () => {
  const { readFile } = await import('node:fs/promises');
  const fx = JSON.parse(await readFile(new URL('./fixtures/play-extras.json', import.meta.url), 'utf8'));
  const calls = { app: 0, similar: 0, developer: 0, reviews: 0, suggest: 0 };
  const lib = {
    app: async ({ appId }) => { calls.app++; return { ...fx.app, appId }; },
    similar: async () => { calls.similar++; return fx.similar; },
    developer: async () => { calls.developer++; return fx.developer; },
    reviews: async () => { calls.reviews++; return { data: fx.reviews.data, nextPaginationToken: null }; },
    suggest: async () => { calls.suggest++; return fx.suggest; },
  };
  const play = m.play.createPlayClient({ lib, sleepImpl: async () => {}, minIntervalMs: 0, jitterMaxMs: 0 });
  const on = (extra) => ({ ...extra, enabled: true });
  const base = m.extrasSettings.mergeSettings(null);
  const settings = {
    budgetPerHour: 200,
    extras: Object.fromEntries(Object.entries(base.extras).map(([id, e]) => [id, on(e)])),
  };
  settings.extras.suggest.terms = ['tongits'];
  settings.extras.suggest.useRadarThemes = false;
  const cfg = { play: { extrasPerPass: 40 } };
  // Two days later: the details fetched by the Play chart test are due again.
  const now = new Date(Date.now() + 2 * 86_400_000);

  // All off: nothing happens.
  assert.deepEqual(await m.extras.collectPlayExtras({ play, now, log: silent, cfg, settings: base }), { requests: 0, ok: 0, failed: 0 });

  const first = await m.extras.collectPlayExtras({ play, now, log: silent, cfg, settings });
  assert.equal(first.failed, 0);
  const [used] = await q(`SELECT (SELECT COALESCE(sum(requests), 0)::int FROM raw_play_extra) AS extra,
                                 (SELECT count(*)::int FROM raw_play_details WHERE requested_by = 'extras') AS details`);
  assert.ok(used.extra + used.details <= 40, `per-pass cap: ${JSON.stringify(used)}`);
  assert.ok(calls.app > 0 && calls.similar > 0 && calls.reviews > 0 && calls.suggest === 1, JSON.stringify(calls));

  // Nothing personal reached the database.
  const bodies = (await q(`SELECT body FROM raw_play_extra WHERE body IS NOT NULL
                           UNION ALL SELECT body FROM raw_play_details WHERE body IS NOT NULL`)).map((r) => r.body).join('\n');
  assert.doesNotMatch(bodies, /Example User|userName|userImage|reviewId=|developerEmail|developerLegal|someone@example\.com|Example comment/);
  const [rev] = await q(`SELECT body::jsonb -> 'reviews' -> 0 AS r, requests FROM raw_play_extra WHERE kind = 'reviews' LIMIT 1`);
  assert.equal(rev.r.text, 'Example review text 1');
  assert.equal(rev.r.replied, true);

  // Similar apps got app rows, so links can point at them.
  const simIds = fx.similar.map((a) => a.appId);
  assert.equal((await q(`SELECT count(*)::int AS n FROM app WHERE store = 'play' AND store_app_id = ANY($1)`, [simIds]))[0].n, simIds.length);

  // Next pass: the developer ids are now known from the new details, so the developer job runs.
  await m.extras.collectPlayExtras({ play, now: new Date(now.getTime() + 60_000), log: silent, cfg, settings });
  assert.ok(calls.developer >= 1, 'developer() called');
  const [dev] = await q(`SELECT term, body::jsonb -> 0 ->> 'appId' AS first FROM raw_play_extra WHERE kind = 'developer' LIMIT 1`);
  assert.equal(dev.term, 'Playjoy');
  assert.equal(dev.first, fx.developer[0].appId);

  // Budget used up (rows are stamped with the real time): the extras wait for the next hour.
  const tight = { ...settings, budgetPerHour: 1 };
  assert.equal((await m.extras.collectPlayExtras({ play, now: new Date(), log: silent, cfg, settings: tight })).requests, 0);

  // Three failures in a row pause an extra for 6 hours; the others carry on.
  const later = new Date(now.getTime() + 3 * 86_400_000);
  for (let i = 0; i < 3; i++) {
    await q(`INSERT INTO raw_play_extra (kind, term, country_code, collected_at, source, error)
             VALUES ('suggest', 'x${i}', 'ph', $1, 'test', 'play: 503')`, [new Date(later.getTime() - 3_600_000 + i)]);
  }
  const before = calls.suggest;
  const logs = [];
  await m.extras.collectPlayExtras({ play, now: later, log: (l) => logs.push(l), cfg, settings });
  assert.equal(calls.suggest, before, 'suggest paused');
  assert.ok(logs.some((l) => /suggest paused until/.test(l)), logs.join('\n'));
});
