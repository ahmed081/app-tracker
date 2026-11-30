// Google Play adapter: parsing, validation, store routing, client, retry and
// back-off. No live Google calls: the fixture is a real list() output saved
// on 2026-11-30 (PH, Top Free, GAME_CASINO, first 30 entries).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parsePlayList, textFromHtml } from '../src/play/parse.js';
import { createPlayClient, describeList, PLAY_SCRAPER_VERSION, SOURCE } from '../src/play/client.js';
import { detailsBudget } from '../src/play/details.js';
import { failedInARow, retryWaitMinutes } from '../src/charts.js';
import { parseBody, validate } from '../src/ingest.js';
import { sampleBody } from './helpers.js';

const fixture = readFileSync(new URL('./fixtures/play-ph-casino-list.json', import.meta.url), 'utf8');
const items = JSON.parse(fixture);
const body = (list) => JSON.stringify(list);

// ---------- parsing ----------

test('parses a real Play chart into the shared entry shape', () => {
  const r = parsePlayList(fixture, { countryCode: 'ph' });
  assert.equal(r.ok, true);
  assert.equal(r.feedUpdatedAt, null);
  assert.equal(r.entries.length, 30);

  const [first] = r.entries;
  assert.equal(first.rank, 1);
  assert.equal(first.storeAppId, 'com.tongitsgo.play');
  assert.equal(first.appleAppId, null);
  assert.equal(first.bundleId, 'com.tongitsgo.play');
  assert.equal(first.name, 'Tongits Go - Pusoy, Super Ace');
  assert.equal(first.priceAmount, 0);
  assert.equal(first.currency, 'PHP');
  assert.equal(first.storeUrl, 'https://play.google.com/store/apps/details?id=com.tongitsgo.play&gl=ph');
  assert.match(first.iconUrl, /^https:\/\/play-lh\.googleusercontent\.com\//);
  assert.deepEqual(first.developer, { storeDeveloperId: 'Playjoy', appleDeveloperId: null, name: 'Playjoy', url: null });
  assert.equal(r.entries[29].rank, 30);

  for (const e of r.entries) {
    assert.doesNotMatch(e.summary ?? '', /<br>|&amp;|&#39;/, `summary of ${e.storeAppId} is plain text`);
  }
});

test('HTML in Play text becomes plain text', () => {
  assert.equal(textFromHtml('Spin &amp; win<br>it&#39;s <b>free</b>&#x21;'), "Spin & win\nit's free!");
  assert.equal(textFromHtml('  '), null);
  assert.equal(textFromHtml(undefined), null);
  assert.equal(textFromHtml('&unknown; stays'), '&unknown; stays');
});

test('shape changes and empty results end as FAILED', () => {
  const v = (b) => validate(parsePlayList(b), { store: 'play', minEntries: 25 });
  assert.deepEqual(v('{"results":[]}').reasons, ['unexpected_shape:not_a_list']);
  assert.deepEqual(v('[1, 2]').reasons, ['unexpected_shape:entry_not_an_object']);
  assert.deepEqual(v('[]').reasons, ['zero_entries']);
  assert.equal(v('<html>captcha</html>').status, 'FAILED');
  assert.equal(v('').status, 'FAILED');
  // The library throws on an empty chart: the client turns it into a fetch error.
  assert.equal(validate(parsePlayList(null), { store: 'play', fetchError: 'play: boom' }).status, 'FAILED');
});

test('Play validation: VALID, duplicates, missing ids and titles', () => {
  const v = (list) => validate(parsePlayList(body(list)), { store: 'play', minEntries: 25 });
  assert.equal(v(items).status, 'VALID');

  const dup = v([...items, items[3]]);
  assert.equal(dup.status, 'INCOMPLETE');
  assert.equal(dup.writeRankings, false);
  assert.deepEqual(dup.reasons, [`duplicate_app_id:${items[3].appId}`]);

  const broken = items.map((e, i) => (i === 0 ? { ...e, appId: null } : i === 1 ? { ...e, title: '' } : i === 2 ? { ...e, appId: 'not a package' } : e));
  assert.deepEqual(v(broken).reasons, ['invalid_app_id:rank_1', 'missing_name:rank_2', 'invalid_app_id:rank_3']);

  const few = v(items.slice(0, 12));
  assert.deepEqual([few.status, few.writeRankings], ['INCOMPLETE', true]);
});

test('store routing: each store parses and validates its own ids', () => {
  const apple = parseBody('apple', sampleBody);
  assert.equal(apple.entries[0].storeAppId, '6738949114');
  assert.equal(apple.entries[0].developer.storeDeveloperId, '1783089640');
  assert.equal(validate(apple, { store: 'apple', minEntries: 1 }).status, 'VALID');
  // An Apple id is not a package name, and the reverse.
  assert.equal(validate(apple, { store: 'play', minEntries: 1 }).status, 'INCOMPLETE');
  const play = parseBody('play', fixture, { countryCode: 'ph' });
  assert.equal(play.entries[0].storeAppId, 'com.tongitsgo.play');
  assert.equal(validate(play, { store: 'apple', minEntries: 1 }).status, 'INCOMPLETE');
  assert.throws(() => validate(play, { store: 'amazon' }), /Unknown store/);
});

// ---------- client ----------

test('list request description and chart types', () => {
  assert.deepEqual(describeList({ chartType: 'TOP_GROSSING', category: 'GAME_CASINO', countryCode: 'ph', depth: 500 }), {
    collection: 'GROSSING', num: 200,
    url: 'play:list?collection=GROSSING&category=GAME_CASINO&country=ph&num=200',
  });
  assert.equal(describeList({ chartType: 'TOP_FREE', category: 'GAME_CARD', countryCode: 'us', depth: 100 }).collection, 'TOP_FREE');
  assert.throws(() => describeList({ chartType: 'NEW', category: 'GAME', countryCode: 'ph' }), /Unknown chart type/);
});

test('client: never throws, keeps the body, sends our User-Agent, spaces calls', async () => {
  const calls = [];
  const sleeps = [];
  const lib = {
    list: async (opts) => { calls.push(opts); if (opts.category === 'GAME_BOARD') throw Object.assign(new Error('Error requesting Google Play:Response code 429'), { status: 429 }); return items.slice(0, 2); },
    app: async (opts) => { calls.push(opts); throw new TypeError("Cannot read properties of undefined (reading 'fantasy-land/map')"); },
  };
  const play = createPlayClient({ lib, sleepImpl: async (ms) => { sleeps.push(ms); }, minIntervalMs: 2000, jitterMaxMs: 1000, random: () => 0.5, userAgent: 'ua-test' });

  const ok = await play.list({ chartType: 'TOP_FREE', category: 'GAME_CASINO', countryCode: 'ph', depth: 200 });
  assert.equal(ok.ok, true);
  assert.deepEqual(JSON.parse(ok.body), items.slice(0, 2));
  assert.equal(calls[0].collection, 'TOP_FREE');
  assert.equal(calls[0].country, 'ph');
  assert.equal(calls[0].num, 200);
  assert.equal(calls[0].requestOptions.headers['User-Agent'], 'ua-test');
  assert.match(calls[0].requestOptions.headers['Content-Type'], /x-www-form-urlencoded/);

  const blocked = await play.list({ chartType: 'TOP_FREE', category: 'GAME_BOARD', countryCode: 'ph', depth: 200 });
  assert.deepEqual([blocked.ok, blocked.status, blocked.body], [false, 429, null]);
  assert.match(blocked.error, /^play: .*429/);

  const details = await play.details({ appId: 'com.x.y', countryCode: 'ph' });
  assert.equal(details.ok, false);
  assert.match(details.error, /fantasy-land/);

  // The second and third calls waited about 2 s + half the jitter.
  assert.equal(sleeps.length, 2);
  for (const ms of sleeps) assert.ok(ms > 2000 && ms <= 2500, `waited ${ms} ms`);
});

test('the library version is pinned exactly, and matches the source label', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.dependencies['google-play-scraper'], PLAY_SCRAPER_VERSION);
  assert.equal(SOURCE, `google-play-scraper@${PLAY_SCRAPER_VERSION}`);
});

// ---------- retry, back-off, details budget ----------

test('retry waits: Apple 5 min; Play 15 min, one interval after 3 failed slots', () => {
  const cfg = { scheduler: { retryAfterMinutes: 5 }, play: { retryAfterMinutes: 15, backoffAfterFailedSlots: 3 } };
  assert.equal(retryWaitMinutes({ store: 'apple', failedSlots: 10, intervalMinutes: 720 }, cfg), 5);
  assert.equal(retryWaitMinutes({ store: 'play', failedSlots: 0, intervalMinutes: 720 }, cfg), 15);
  assert.equal(retryWaitMinutes({ store: 'play', failedSlots: 2, intervalMinutes: 720 }, cfg), 15);
  assert.equal(retryWaitMinutes({ store: 'play', failedSlots: 3, intervalMinutes: 720 }, cfg), 720);
  assert.equal(retryWaitMinutes({ store: 'play', failedSlots: 3, intervalMinutes: 5 }, cfg), 15);

  assert.equal(failedInARow(['FAILED', 'FAILED', 'VALID', 'FAILED']), 2);
  assert.equal(failedInARow(['VALID', 'FAILED']), 0);
  assert.equal(failedInARow([]), 0);
});

test('details budget: per pass, and never more than the hourly cap', () => {
  assert.equal(detailsBudget(0, { perHour: 100, perPass: 10 }), 10);
  assert.equal(detailsBudget(95, { perHour: 100, perPass: 10 }), 5);
  assert.equal(detailsBudget(100, { perHour: 100, perPass: 10 }), 0);
  assert.equal(detailsBudget(130, { perHour: 100, perPass: 10 }), 0);
});
