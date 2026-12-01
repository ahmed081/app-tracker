// Milestone 11.1, Play extras: privacy stripping, scheduling (budget,
// priority, pause after failures), review paging and settings. No live
// Google calls: the fixture was saved with play:check --details on
// 2026-12-01, with the personal fields replaced by fake values.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DETAIL_FIELDS_REMOVED, stripAppCard, stripDetails, stripReviews } from '../src/play/privacy.js';
import { storableDetails } from '../src/play/details.js';
import { extrasBudget, fetchNewReviews, interleave, isDue, pausedUntil } from '../src/play/extras/schedule.js';
import { dueDetails } from '../src/play/extras/details.js';
import { failedRecently } from '../src/play/extras/store.js';
import { DEFAULTS, EXTRA_IDS, mergeSettings } from '../src/play/extras/settings.js';
import { suggestTerms } from '../src/play/extras/suggest.js';

const fx = JSON.parse(readFileSync(new URL('./fixtures/play-extras.json', import.meta.url), 'utf8'));
const now = new Date('2026-12-01T12:00:00Z');
const hoursAgo = (h) => new Date(now.getTime() - h * 3_600_000);

// ---------- privacy (§6) ----------

test('app details lose every personal and legal field, and keep what the extras use', () => {
  for (const f of DETAIL_FIELDS_REMOVED) assert.ok(f in fx.app, `fixture has ${f}`);
  const out = stripDetails(fx.app);
  for (const f of DETAIL_FIELDS_REMOVED) assert.equal(out[f], undefined, f);
  assert.equal(Object.keys(out).some((k) => k.startsWith('developerLegal')), false);
  const text = JSON.stringify(out);
  assert.doesNotMatch(text, /example\.com|Example Street|Example Legal|\+00 000/);
  // Kept: the developer's name, id and website, and the extras' fields.
  assert.equal(out.developer, 'Playjoy');
  assert.equal(out.developerId, 'Playjoy');
  assert.ok(out.developerWebsite);
  for (const f of ['preregister', 'earlyAccessEnabled', 'minInstalls', 'maxInstalls', 'installs', 'offersIAP',
    'IAPRange', 'adSupported', 'isAvailableInPlayPass']) assert.ok(f in out, f);
  assert.equal(out.maxInstalls, 44991488);
});

test('the stored details body is the stripped one; a failure stores nothing', () => {
  const stored = storableDetails({ ok: true, body: JSON.stringify(fx.app) });
  assert.doesNotMatch(stored, /developerEmail|developerLegal|someone@example\.com|Example comment/);
  assert.equal(storableDetails({ ok: false, body: null, error: 'play: x' }), null);
});

test('reviews keep text, score, date, version, thumbs-up and replied, and nothing about the author', () => {
  const out = stripReviews(fx.reviews);
  assert.equal(out.length, 5);
  const text = JSON.stringify(out);
  assert.doesNotMatch(text, /Example User|userName|userImage|example\.com\/u|reviewId=|"url"|Thanks/);
  assert.deepEqual(Object.keys(out[0]).sort(), ['date', 'id', 'replied', 'replyDate', 'score', 'text', 'thumbsUp', 'version']);
  assert.equal(out[0].replied, true);
  assert.equal(out[1].replied, false);
  assert.equal(out[0].text, 'Example review text 1');
});

test('similar and developer cards keep the app card fields only', () => {
  const card = stripAppCard({ ...fx.similar[0], url: 'https://x', extra: 'y' });
  assert.deepEqual(Object.keys(card).sort(),
    ['appId', 'currency', 'developer', 'developerId', 'free', 'icon', 'price', 'score', 'title']);
});

// ---------- scheduling (§1) ----------

test('budget: the rest of the hour, capped per pass; 0 waits for the next hour', () => {
  assert.equal(extrasBudget(0, { perHour: 200, perPass: 10 }), 10);
  assert.equal(extrasBudget(195, { perHour: 200, perPass: 10 }), 5);
  assert.equal(extrasBudget(200, { perHour: 200, perPass: 10 }), 0);
  assert.equal(extrasBudget(250, { perHour: 200, perPass: 10 }), 0);
});

test('an extra pauses 6 hours after 3 failures in a row', () => {
  const fail = (h) => ({ at: hoursAgo(h), ok: false });
  const ok = (h) => ({ at: hoursAgo(h), ok: true });
  assert.equal(pausedUntil([fail(1), fail(2)], now), null);                       // only 2
  assert.equal(pausedUntil([fail(1), ok(2), fail(3)], now), null);                // not in a row
  assert.deepEqual(pausedUntil([fail(1), fail(2), fail(3)], now), new Date(hoursAgo(1).getTime() + 6 * 3_600_000));
  assert.equal(pausedUntil([fail(7), fail(8), fail(9)], now), null);              // pause over
  assert.equal(pausedUntil([ok(0.1), fail(1), fail(2), fail(3)], now), null);     // recovered
});

test('extras take turns within the budget; reviews cost their pages', () => {
  const plan = interleave({ details: [1, 2, 3], similar: ['a', 'b'], suggest: ['x'] }, 5);
  assert.deepEqual(plan, [['details', 1], ['similar', 'a'], ['suggest', 'x'], ['details', 2], ['similar', 'b']]);
  const withPages = interleave({ reviews: ['r1', 'r2'], similar: ['a', 'b'] }, 5, (n) => (n === 'reviews' ? 2 : 1));
  assert.deepEqual(withPages, [['reviews', 'r1'], ['similar', 'a'], ['reviews', 'r2']]);   // 2 + 1 + 2 = 5
  assert.deepEqual(interleave({ details: [1] }, 0), []);
});

test('due times: never fetched, or the last success older than the period; recent failures wait', () => {
  assert.equal(isDue(null, now, 24), true);
  assert.equal(isDue(hoursAgo(23), now, 24), false);
  assert.equal(isDue(hoursAgo(24), now, 24), true);
  assert.equal(failedRecently({ lastOk: hoursAgo(30), lastError: hoursAgo(1) }, now), true);
  assert.equal(failedRecently({ lastOk: hoursAgo(30), lastError: hoursAgo(7) }, now), false);
  assert.equal(failedRecently({ lastOk: hoursAgo(1), lastError: hoursAgo(2) }, now), false);
});

test('details: one call per app, the shortest period wins, discovered apps first', () => {
  const c = (app_id, periodHours, priority) => ({ app_id, store_app_id: `p${app_id}`, country_code: 'ph', periodHours, priority });
  const attempts = new Map([
    ['1|ph', { lastOk: hoursAgo(30), lastError: null }],     // installs (24 h) due; business (168 h) not
    ['2|ph', { lastOk: hoursAgo(2), lastError: null }],      // fresh
    ['4|ph', { lastOk: hoursAgo(48), lastError: hoursAgo(1) }], // failed an hour ago: waits
  ]);
  const due = dueDetails([c(1, 168, 3.001), c(1, 24, 2.001), c(2, 24, 2.002), c(3, 0, 0), c(4, 24, 2.003)], attempts, now);
  assert.deepEqual(due.map((d) => [d.app_id, d.periodHours]), [[3, 0], [1, 24]]);
});

// ---------- review paging (§3) ----------

test('review paging stops at a known review, at the last page, or at the cap', async () => {
  const page = (ids, next) => ({ ok: true, body: JSON.stringify({ data: ids.map((id) => ({ id })), nextPaginationToken: next }) });
  const pages = { null: page(['r9', 'r8'], 't1'), t1: page(['r7', 'r6'], 't2'), t2: page(['r5'], null) };
  const calls = [];
  const fetchPage = async (token) => { calls.push(token); return pages[String(token)]; };

  let r = await fetchNewReviews(fetchPage, new Set(['r6']), 5);
  assert.deepEqual(r.reviews.map((x) => x.id), ['r9', 'r8', 'r7']);
  assert.equal(r.pages, 2);

  calls.length = 0;
  r = await fetchNewReviews(fetchPage, new Set(), 2);
  assert.deepEqual(calls, [null, 't1']);
  assert.equal(r.reviews.length, 4);

  r = await fetchNewReviews(fetchPage, new Set(), 9);
  assert.equal(r.pages, 3);
  assert.equal(r.reviews.length, 5);

  const failing = async () => ({ ok: false, error: 'play: 400' });
  r = await fetchNewReviews(failing, new Set(), 3);
  assert.deepEqual([r.ok, r.pages, r.error], [false, 1, 'play: 400']);
});

// ---------- settings ----------

test('settings: a missing row means everything off; saved values override defaults', () => {
  const off = mergeSettings(null);
  assert.deepEqual(EXTRA_IDS.filter((id) => off.extras[id].enabled), []);
  assert.equal(off.budgetPerHour, 200);
  const s = mergeSettings({ budgetPerHour: 50, extras: { reviews: { enabled: true, maxPages: 3, scopes: ['top100', 'bogus'] }, x: {} } });
  assert.equal(s.budgetPerHour, 50);
  assert.equal(s.extras.reviews.enabled, true);
  assert.equal(s.extras.reviews.maxPages, 3);
  assert.deepEqual(s.extras.reviews.scopes, ['top100']);
  assert.equal(s.extras.reviews.periodHours, DEFAULTS.extras.reviews.periodHours);
  assert.equal(s.extras.x, undefined);
});

test('suggest terms: settings terms plus theme names, lower case, no duplicates', () => {
  assert.deepEqual(suggestTerms(['Tongits', 'pusoy', ' '], ['Tongits', 'Color Game']), ['tongits', 'pusoy', 'color game']);
});
