# App Store ranking collector

Collects Apple App Store chart rankings every 12 hours (00:00 and 12:00 UTC) into PostgreSQL and keeps the full history: which app was at which rank, when every app was first seen, and how each app's store listing changed.

## How it works

1. **Configuration tables** say what to collect: `country`, `genre`, `tracking`, `tracking_country`. Each has an on/off switch.
2. Every minute, the collector turns that configuration into `chart` rows (country + genre + chart type) and fetches every chart whose current slot (by default the current 12-hour UTC slot) hasn't been collected yet:
   `https://itunes.apple.com/{country}/rss/topfreeapplications/limit=200/genre={genre}/json`
3. Apple's response is stored untouched in `raw_reading` (the permanent archive).
4. It is then turned into history: `snapshot` (one reading, with a status), `app`, `developer`, `app_listing_version` and `ranking`.

## Tables

| Table | One row per | Notes |
|---|---|---|
| `country` | storefront | `enabled` switch |
| `genre` | Apple category | `enabled` (yours) + `available_on_apple` (set by sync) |
| `tracking` | category + chart type | depth, interval, `all_countries`, `active` |
| `tracking_country` | category + country | `active` |
| `chart` | real chart, e.g. ph/7006/top-free | generated, never edit by hand |
| `raw_reading` | chart + hour | Apple's response as received |
| `snapshot` | chart + hour | status VALID / INCOMPLETE / FAILED |
| `developer` | developer | |
| `app` | app, ever | `first_seen_at` = tracked since |
| `app_listing_version` | app + country + listing change | name, description, price, icon… |
| `ranking` | app in a snapshot | the history |

A chart is collected only when **all** switches are on: `country.enabled`, `genre.enabled`, `genre.available_on_apple`, `tracking.active`, and `tracking_country.active` (or `tracking.all_countries`). Switching off never deletes anything; the chart becomes inactive and resumes on the same history when switched back on.

Snapshot statuses: **FAILED** (fetch error, unreadable body, no entries), **INCOMPLETE** (fewer than `MIN_ENTRIES` entries, or duplicate/invalid app IDs; duplicates get no rankings), **VALID** (everything else). Only VALID snapshots are used by `v_rank_change_24h`.

## Run with Docker (VPS or local)

```bash
cp .env.example .env        # set POSTGRES_PASSWORD and USER_AGENT
docker compose up -d --build
docker compose logs -f collector
```

The database is created with the schema and starting configuration (Board 7004, Card 7005, Casino 7006, Top Free, Philippines) on the first start.

## Run with Node directly

Requires Node 20+ and a PostgreSQL database.

```bash
npm install
export DATABASE_URL=postgres://user:pass@localhost:5432/apptracker
npm run db:schema      # create tables (once, on an empty database)
npm run db:seed        # starting configuration (safe to repeat)
npm run sync-genres    # load all Apple genres (new ones arrive disabled)
npm start              # run forever: collects every 12 hours
```

Other commands:

```bash
npm run collect                    # one collection pass now
npm run collect -- --store play    # one pass, Google Play charts only (or --store apple)
node src/cli.js play:check ph GAME_CASINO TOP_FREE   # canary: fetch one Play chart, print it, write nothing
node src/cli.js play:check ph GAME_CASINO TOP_FREE --details --save play-check   # M11.1: also app() on the top 5, similar(), developer(), reviews(), suggest(); --app a,b adds apps, --term sets the suggest term. --save writes the raw responses to the git-ignored play-check/ (they contain personal data) and compares installs with the previous save
npm run sync-charts                # apply configuration changes now
npm run ingest                     # (re)process unprocessed raw readings
node src/cli.js import feed.json ph:7006:TOP_FREE 2026-10-19T10:00:00Z   # import a saved response
```

## Google Play (milestone 11)

Google Play charts are collected next to Apple's, after `db/play.sql` has been run once (`node src/cli.js db:play`, as the owner).

- **Source:** the open-source library [`google-play-scraper`](https://github.com/facundoolano/google-play-scraper), pinned to an exact version in `package.json` (and in `PLAY_SCRAPER_VERSION` in `src/play/client.js`, which a test compares). It is **unofficial**: it reads Google Play's public pages, so Google can change or block them at any time. Every failure (an exception, an empty chart, a changed shape) ends as a FAILED reading, never as a crash, and never delays Apple, whose charts are collected first.
- **Categories** are seeded with ids from 900000 up (`ph/900006/top-free` is Play's Casino chart), switched off. **Countries** have their own Play switch in `store_country`; Apple keeps `country.enabled`.
- **Politeness:** one request every 2 s plus up to 1 s of jitter (`PLAY_MIN_INTERVAL_MS`, `PLAY_JITTER_MAX_MS`); a failed chart retries after 15 minutes (`PLAY_RETRY_AFTER_MINUTES`); after 3 failed slots in a row it waits one full interval (`PLAY_BACKOFF_AFTER_FAILED_SLOTS`). Requests carry `USER_AGENT`.
- **App details** (release date, version, installs, ratings): Play has no lookup API, so after VALID readings the collector fetches `app()` for apps with no details yet, or none for 24 h (top 25) or 7 days (the rest): at most 10 per pass and 100 per hour (`PLAY_DETAILS_PER_PASS`, `PLAY_DETAILS_PER_HOUR`). They are stored in `raw_play_details` as received, minus personal data (see below); the backend turns them into app details.
- **Identity:** an app is its package name (`app.store_app_id`, `apple_app_id` is NULL); a developer is its name, because chart lists carry no developer id.

**When Google changes something** (Play readings turn FAILED with `unexpected_shape` or library errors):
1. Run `node src/cli.js play:check` to see the error.
2. Look for a newer library release, update the exact version in `package.json` and `PLAY_SCRAPER_VERSION`, run `npm install`, run `play:check` again, then `npm test`.
3. Rebuild the collector image. Failed slots are retried on their next due time; the past ones stay FAILED (history is never rewritten).

## Google Play extras (milestone 11.1)

Extra Google Play data, after `db/play_extras.sql` has been run once as the owner. The spec is `M11_1_PLAY_EXTRAS.md`. **Every extra is off** until it is switched on in the web app (Settings → Play extras, stored in `setting.play_extras`; the collector re-reads it every pass).

| Extra | Library call | Stored in |
|---|---|---|
| 1. Pre-registration and launches, 2. installs, 7. business model | `app()`: one call serves all three | `raw_play_details` (`requested_by = 'extras'`) |
| 3. Similar apps | `similar()` | `raw_play_extra` (kind `similar`) |
| 4. Developer's games | `developer()` | `raw_play_extra` (kind `developer`) |
| 5. Reviews (newest, English sample) | `reviews()`, up to `maxPages` pages, stopping at the first known review | `raw_play_extra` (kind `reviews`) |
| 6. Search suggestions | `suggest()` per term (and Radar theme keywords if chosen) | `raw_play_extra` (kind `suggest`) |

- **Order and budget:** charts first, then M11's app details, then the extras, taking turns (one job after another). The extras share an hourly budget (`budgetPerHour`, default 200; a reviews check costs one request per page) and make at most `PLAY_EXTRAS_PER_PASS` (default 10) requests per pass.
- **Which apps:** each extra has a period and a scope: Top 25, the whole chart, followed apps, or apps new in the last 7 days. Apps found through similar apps or developer pages get one `app()` call, so games in pre-registration are discovered; then they are checked daily while upcoming, and weekly for `afterLaunchDays` after launch.
- **Failures:** an item that failed is skipped for 6 hours; 3 failures in a row pause the whole job for 6 hours. Nothing is retried in a loop.
- **Personal data is never stored** (`src/play/privacy.js`): app pages lose the developer's email, address, phone and legal fields; reviews keep only id, date, score, text, version, thumbs up and whether the developer replied (no user name, avatar or link). `db/prune-play-reviews.sql` (owner only) deletes review texts older than 90 days.
- The backend turns the raw rows into daily tables (`play_app_status_day`, `play_installs_day`, `play_similar`, `play_developer_app`, `play_review_day`, `play_review_text`, `play_suggest`); the collector only reads them, to discover apps and skip known reviews.
- `node src/cli.js play:check --details [--app <package>] [--term <word>] [--save <dir>]` checks every extra live without writing to the database.

## Change what is collected

The easiest way is the web app's **Settings** menu. The same changes in SQL, run as the admin (the collector's own user cannot change configuration). `db/activate-us.sql` is a complete example that tracks every Games category in the US.

```sql
-- Track Card in another country
INSERT INTO tracking_country (tracking_id, country_code)
SELECT id, 'id' FROM tracking WHERE genre_id = 7005 AND chart_type = 'TOP_FREE';
UPDATE country SET enabled = true WHERE code = 'id';

-- Add a new category (Puzzle), Top Free, in every enabled country
UPDATE genre SET enabled = true WHERE id = 7012;
INSERT INTO tracking (genre_id, chart_type, all_countries) VALUES (7012, 'TOP_FREE', true);

-- Stop a category everywhere / a whole country
UPDATE genre   SET enabled = false WHERE id = 7004;
UPDATE country SET enabled = false WHERE code = 'ph';
```

Changes apply within one minute.

## Useful queries

```sql
-- Where each app is now vs 24 hours ago (change > 0 = moved up, NULL previous = new)
SELECT * FROM v_rank_change_24h WHERE chart_key = 'ph/7006/top-free' ORDER BY current_rank;

-- One app's rank history
SELECT slot_start, rank FROM v_ranking_history
WHERE apple_app_id = '6738949114' AND chart_key = 'ph/7006/top-free' ORDER BY slot_start;
-- The same for a Google Play app
SELECT slot_start, rank FROM v_ranking_history
WHERE store = 'play' AND store_app_id = 'com.tongitsgo.play' AND chart_key = 'ph/900006/top-free' ORDER BY slot_start;

-- Collection health
SELECT c.chart_key, s.slot_start, s.status, s.entry_count, s.reasons
FROM snapshot s JOIN v_chart c ON c.id = s.chart_id ORDER BY s.slot_start DESC LIMIT 20;
```

## Tests

```bash
npm test                                                     # unit tests
TEST_DATABASE_URL=postgres://...test_db npm test             # also database tests (WIPES that database)
```

42 tests, 12 of them for the Google Play extras (`test/play_extras.test.js`: settings, budget and turns, pauses, review paging, personal data stripped) plus their database tests in `db.test.js`. On Windows run `node --test test/*.test.js` from Git Bash.

## Backups

History cannot be recollected. Back up daily and copy the file off the server:

```bash
docker compose exec -T postgres pg_dump -U apptracker apptracker | gzip > backup-$(date +%F).sql.gz
```
