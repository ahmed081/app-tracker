// play:check --details (Milestone 11.1, step 0): try the extra
// google-play-scraper calls on live data and print what came back.
// Writes nothing to the database. With --save <dir> it also writes each
// response to <dir> as JSON (fixtures; they may contain personal data, so
// keep them out of the repository until stripped), and compares installs
// with the newest earlier save in that directory.

import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/** Fields M11.1 cares about in app(). */
export const DETAIL_FIELDS = [
  'preregister', 'earlyAccessEnabled', 'released', 'updated', 'version',
  'minInstalls', 'maxInstalls', 'installs',
  'offersIAP', 'IAPRange', 'adSupported', 'editorsChoice', 'isAvailableInPlayPass',
  'free', 'price', 'currency', 'score', 'ratings', 'reviews', 'developerId',
];

/** Personal or legal fields that must never be stored (spec §6). Printed as present/absent only. */
export const PERSONAL_DETAIL_FIELDS = [
  'developerEmail', 'developerAddress', 'developerLegalName', 'developerLegalEmail',
  'developerLegalAddress', 'developerLegalPhoneNumber', 'privacyPolicy',
];
export const PERSONAL_REVIEW_FIELDS = ['userName', 'userImage', 'url'];

const show = (v) => (v === undefined ? 'undefined' : JSON.stringify(v));
const presence = (obj, fields) =>
  fields.map((f) => `${f}=${obj?.[f] == null || obj[f] === '' ? '-' : 'present'}`).join(' ');

/** Shape of a value: keys and their types, one level deep (for "differently shaped" checks). */
export function shapeOf(value) {
  if (Array.isArray(value)) return `array(${value.length})${value.length ? ` of ${shapeOf(value[0])}` : ''}`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((k) => `${k}:${Array.isArray(value[k]) ? 'array' : value[k] === null ? 'null' : typeof value[k]}`).join(', ')}}`;
  }
  return value === null ? 'null' : typeof value;
}

function parse(response) {
  return response.ok ? JSON.parse(response.body) : null;
}

export async function playDetailsCheck({ client, entries, countryCode, extraApps = [], term = 'tongits', saveDir = null, log }) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const saved = {};
  async function timed(label, fn) {
    const started = Date.now();
    const response = await fn();
    const ms = Date.now() - started;
    log(`${label}: ${response.ok ? 'ok' : `FAILED (${response.error})`} in ${ms} ms`);
    return response;
  }

  // 1. app() on the top 5 of the chart, plus any apps given with --app.
  const targets = [
    ...entries.slice(0, 5).map((e) => ({ appId: e.storeAppId, rank: e.rank, name: e.name })),
    ...extraApps.map((appId) => ({ appId, rank: null, name: '(given)' })),
  ];
  const apps = [];
  for (const t of targets) {
    const r = await timed(`app(${t.appId})${t.rank ? ` #${t.rank}` : ''}`, () => client.details({ appId: t.appId, countryCode }));
    const body = parse(r);
    if (!body) continue;
    apps.push(body);
    saved[`app-${t.appId}`] = body;
    for (const f of DETAIL_FIELDS) console.log(`    ${f.padEnd(22)} ${show(body[f])}`);
    console.log(`    personal: ${presence(body, PERSONAL_DETAIL_FIELDS)}`);
    const precise = Number.isFinite(body.maxInstalls) && body.maxInstalls !== body.minInstalls;
    console.log(`    → maxInstalls ${precise ? 'PRECISE' : 'same as minInstalls / missing'}`);
  }

  const first = apps[0];
  if (first) {
    // 2. similar()
    const sim = parse(await timed(`similar(${first.appId})`, () => client.similar({ appId: first.appId, countryCode })));
    if (sim) {
      saved.similar = sim;
      console.log(`    ${sim.length} apps; item shape ${shapeOf(sim[0])}`);
      for (const a of sim.slice(0, 5)) console.log(`    - ${a.appId} "${a.title}" by ${a.developer}`);
    }

    // 3. developer()
    if (first.developerId) {
      const dev = parse(await timed(`developer(${first.developerId})`, () => client.developer({ devId: first.developerId, countryCode })));
      if (dev) {
        saved.developer = dev;
        console.log(`    ${dev.length} apps; item shape ${shapeOf(dev[0])}`);
        for (const a of dev.slice(0, 5)) console.log(`    - ${a.appId} "${a.title}"`);
      }
    } else {
      log('developer(): skipped, first app has no developerId');
    }

    // 4. reviews(), newest, one page, on the first app that has reviews
    const reviewed = apps.find((a) => a.reviews > 0) ?? first;
    const rev = parse(await timed(`reviews(${reviewed.appId}) newest, 1 page`, () => client.reviews({ appId: reviewed.appId, countryCode })));
    if (rev) {
      saved.reviews = rev;
      const list = rev.data ?? [];
      console.log(`    ${list.length} reviews, nextPaginationToken ${rev.nextPaginationToken ? 'present' : '-'}`);
      console.log(`    item shape ${shapeOf(list[0])}`);
      if (list.length) {
        console.log(`    dates ${list.at(-1).date} … ${list[0].date}`);
        console.log(`    personal: ${presence(list[0], PERSONAL_REVIEW_FIELDS)}`);
        const replies = list.filter((x) => x.replyText).length;
        const versions = list.filter((x) => x.version).length;
        console.log(`    with developer reply ${replies}, with version ${versions}`);
      }
    }
  }

  // 5. suggest()
  const sug = parse(await timed(`suggest('${term}')`, () => client.suggest({ term, countryCode })));
  if (sug) {
    saved.suggest = sug;
    console.log(`    ${show(sug)}`);
  }

  // Summary of the step 0 questions.
  console.log('\nSummary');
  for (const a of apps) {
    console.log(`  ${a.appId}: installs "${a.installs}" min ${a.minInstalls} max ${a.maxInstalls}` +
      ` | preregister ${show(a.preregister)} released ${show(a.released)} earlyAccess ${show(a.earlyAccessEnabled)}`);
  }

  if (saveDir) await saveAndCompare(saveDir, stamp, saved, apps);
}

async function saveAndCompare(saveDir, stamp, saved, apps) {
  await mkdir(saveDir, { recursive: true });
  // Compare installs with the newest earlier save of the same app.
  const files = (await readdir(saveDir)).sort();
  for (const a of apps) {
    const earlier = files.filter((f) => f.endsWith(`_app-${a.appId}.json`) && f < `${stamp}_`).at(-1);
    if (!earlier) continue;
    const old = JSON.parse(await readFile(join(saveDir, earlier), 'utf8'));
    console.log(`  ${a.appId}: maxInstalls ${old.maxInstalls} (${earlier.slice(0, 19)}) → ${a.maxInstalls}, change ${a.maxInstalls - old.maxInstalls}`);
  }
  for (const [name, body] of Object.entries(saved)) {
    await writeFile(join(saveDir, `${stamp}_${name}.json`), JSON.stringify(body, null, 2));
  }
  console.log(`  saved ${Object.keys(saved).length} files to ${saveDir}`);
}
