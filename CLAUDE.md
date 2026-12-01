# App Store ranking tracker: context for coding agents

Read this file first. It describes what exists, why it is built this way, what has and has not been verified, and what is left. The READMEs (root, `collector/`, `backend/`, `frontend/`) cover usage and the API in detail.

## 1. What the product does

The tracker records Apple App Store chart rankings **every 12 hours** by default (00:00 and 12:00 UTC; the interval is set per tracking row in Settings) and keeps the **full history** from the first run. It turns rank changes into **movement events**, for example "entered the Top 10", "reached #1" or "rising". It shows everything in a web dashboard (**Rankline**) in English and Arabic.

The current target is the **Philippines (`ph`)**, chart type Top Free, in three categories:

| Category | Genre ID |
|---|---|
| Board | 7004 |
| Card | 7005 |
| Casino | 7006 |

Countries, categories and chart types are configurable at runtime from the web app's **Settings** menu.

The product's most important screen is the **App Details page**, and its ranking history graph in particular. A user must understand an app's trend within a few seconds.

## 2. Architecture

```
Apple RSS feed ──► collector (Node 22) ──► PostgreSQL 16 ◄── backend (Spring Boot 3.5, Java 17) ◄── frontend (React 19, Nginx)
Apple Lookup API ─────────────────────────────────────────────►  (app details, ratings)
```

| Part | Folder | Milestones | Role |
|---|---|---|---|
| Collector | `collector/` | 1–3 | Configuration → charts; fetches each chart once per slot; stores the raw response; validates it; writes the history |
| Backend | `backend/` | 4–6 | App details (Lookup API); event engine; read API `/api/...`; Settings API `/api/manage/...` |
| Frontend | `frontend/` | 7–8 + Settings | Dashboard, ranking, movers, app page, search, Settings. Deployed separately; talks only to the API |
| Root | `docker-compose.yml`, `.env.example`, `DEPLOY.md` | | Three containers (collector, backend, frontend); the database runs outside Docker |

The **database is the only link between the collector and the backend.** They never call each other.

The collector re-reads its configuration every minute. That is why Settings changes apply within a minute and need no restart.

### Data sources (Apple, no scraping)

- **Charts.** URL pattern:
  `https://itunes.apple.com/{country}/rss/{topfreeapplications|toppaidapplications|topgrossingapplications}/limit=200/genre={id}/json`
    - Category feeds return about 100 entries, whatever limit you ask for.
    - `feed.entry` can be an array, a single object, or missing.
    - The content type is `text/javascript`.
    - `feed.updated.label` has a non-UTC offset.
- **App details.** `https://itunes.apple.com/lookup?id=a,b&country=ph&entity=software`
- **Genre tree.** `https://itunes.apple.com/WebObjects/MZStoreServices.woa/ws/genres?id=36`
    - Games is 6014.
    - New genres arrive **disabled**.
- Do **not** use `rss.marketingtools.apple.com`: it has no genre filter.

## 3. Database (PostgreSQL)

The schema is in `collector/db/schema.sql` and the starting data is in `collector/db/seed.sql`. The backend adds its tables with plain SQL run by the admin (**no Flyway**; the app never changes the schema): `backend/db/schema.sql` (backend tables and `app_backend`'s base rights) and `backend/db/management.sql` (the `setting` table and the Settings rights; safe to run again). `backend/db/watchlist.sql`, `backend/db/radar.sql` (Radar themes and dismissals), `collector/db/play.sql`, `collector/db/play_extras.sql` (Google Play extras, M11.1) and `collector/db/play_app_page.sql` (Play app page, M11.2) follow the same rule. The real database has a single owner login and no `app_backend` role, so new scripts grant to `app_backend` only `IF EXISTS`. Docker runs both on a new database; an existing database needs them run once by hand. A schema change means a new or edited SQL file, applied by hand.

### Configuration tables

- `country(code, name, enabled)`
- `genre(id, name, parent_id, enabled, available_on_apple)`
    - `available_on_apple` is set only by the genre sync.
- `tracking(genre_id, chart_type, depth ≤200, interval_minutes, all_countries, active)`
    - Unique on `(genre_id, chart_type)`.
- `tracking_country(tracking_id, country_code, active)`
- `chart`
    - Generated from the configuration. Never edit it by hand.
    - Unique on `(country, genre, type)`.

**A chart is collected only if every switch is on.** The view `v_tracking_target` applies this rule, and the frontend repeats it in `domain/manage.ts`:

```
country.enabled AND genre.enabled AND genre.available_on_apple AND tracking.active
AND (tracking.all_countries OR tracking_country.active)
```

### History (append-only)

- `raw_reading` is the permanent archive: Apple's response, exactly as received.
    - Key: `(chart_id, slot_start)`.
    - The only allowed update: a FAILED attempt replaced by a later successful one.
- `snapshot`: one per reading.
    - Status is VALID, INCOMPLETE or FAILED. INCOMPLETE means fewer than 25 entries or bad entries.
    - `reasons` is text, e.g. `below_min_entries:12` or `fetch_error:HTTP 503`.
    - `processed_at` is set by the backend.
- `developer` and `app`: the **Apple ID is the identity**.
- `app_listing_version`: versions are content-hashed.
- `ranking(snapshot_id, rank, app_id, ...)`.
- Slot: the UTC time truncated to the chart's interval. One reading per chart per slot.

### Backend tables (derived; everything can be rebuilt from snapshots)

- `raw_lookup`, `app_metadata_check`, `app_metadata_version`, `app_rating_daily`
- `app_chart_state`, `chart_event`, `tier_interval`
- Google Play extras (M11.1, `collector/db/play_extras.sql`): the collector writes `raw_play_extra` (similar, developer, reviews, suggest) and `raw_play_details` rows with `requested_by = 'extras'`; the backend derives `play_app_status_day`, `play_installs_day`, `play_similar`, `play_developer_app`, `play_review_day`, `play_review_text`, `play_suggest`, and `app_metadata_version.installs_max`. Settings in `setting.play_extras`. No personal data is stored (developer contact and legal fields, reviewer name/avatar/link are stripped by the collector). `prune-play-reviews.sql` (owner only) is the one script that deletes: review texts older than 90 days.
- Google Play app page (M11.2, `collector/db/play_app_page.sql`): `play_listing_change` (written by the backend's `PlayExtrasJob` when an app's details change: title, summary, images, video, description) and `play_review_text.reply_at`.
- `radar_theme` (name, keywords, active; 14 seed themes) and `radar_dismissal` (app hidden from the Radar while active). Switched off, never deleted.
- `setting`: runtime-editable values. Key `event_rules` holds JSON. A missing row means the application.yml defaults apply.

### Views

`v_chart` (adds `chart_key` like `ph/7006/top-free`), `v_ranking_history`, `v_rank_change_24h`, `v_app_listing_latest`, `v_app_metadata_latest`, `v_app_rating_latest`.

### Database roles (least privilege; keep it this way)

| Role | Used by | Rights |
|---|---|---|
| `apptracker` | Admin and owner; runs the SQL scripts | Everything |
| `app_collector` | Collector | Read all; insert/update history. **No** configuration writes, no delete, no DDL |
| `app_backend` | Backend | Read all; write only its own tables, plus `UPDATE(processed_at)` on snapshot |

With `backend/db/management.sql`, `app_backend` can also:
- insert into `country`, `tracking` and `tracking_country`;
- update only these columns: country name and enabled, genre enabled, tracking depth/interval/all_countries/active, and tracking_country active.

`app_backend` still **cannot delete**. "Remove" means "switch off". New tables must be granted explicitly.

## 4. Event engine (backend, `events/`)

`EventEngine` is a **pure function**. It compares two consecutive VALID snapshots of a chart, plus each app's state, and returns events, new states and tier changes. `EventProcessor` feeds it pending snapshots in slot order.

- If an older snapshot arrives after newer ones were processed, the chart is rebuilt.
- A rebuild replays all snapshots and marks events `notified = true`, so a rebuild never sends alerts.

**Event types:**
- FIRST_OBSERVED, NEW_ENTRY, RE_ENTRY, LEFT_CHART
- ENTERED_TOP_N / LEFT_TOP_N (tiers 10 and 5)
- REACHED_NUMBER_ONE / LOST_NUMBER_ONE
- NEW_BEST (low importance; suppressed for 7 days after the chart's first snapshot)
- BIG_MOVE (5 or more places in one step)
- RISING_STARTED / RISING_ENDED: over the last 24 hours (`rising-hours`, measured on the readings' real times, so it holds when the interval changes), at least 50% of the steps are gains (`rising-gain-percent`) and at least 10 places net
- MOVED_UP / MOVED_DOWN

**Rules:**
- The primary event per app and step is the most important one, then the first in enum order.
- Display depth is 25.
- Tier intervals are kept for 1, the configured tiers, and 25.
- A step longer than 3× the interval is flagged as a gap.
- Graphs (`/history`, `/bump`) never use a step shorter than the chart's interval, so the frontend's gap rule (a hole of more than 3 steps breaks the line) never mistakes the time between readings for the app leaving the chart. Lone points between two breaks are drawn as dots.

**Where the rules come from:**
- Defaults are in `application.yml → apptracker.events`.
- The Settings menu can override tiers, big move, rising and new-best days. These are stored in `setting.event_rules` and read through `manage/RulesStore`, cached for 15 seconds.
- Allowed tier choices are 3, 5, 10 and 20, because app pages show time spent in the Top 5 and Top 10.

## 5. Backend (`backend/`)

**Stack:**
- Spring Boot 3.5.6, Java 17.
- **NamedParameterJdbcTemplate, no JPA.** No Flyway (see section 3).
- Listens on `PORT`, default 8081; docker-compose sets 8080 inside the container (host side `BACKEND_BIND`, default 127.0.0.1:8084).
- Database login from `JDBC_URL`, `DATABASE_USER`, `DATABASE_PASSWORD`. Locally, real values go in `backend/config/application.yml` (git-ignored; Spring reads it when started from `backend/`).
- `ShallowEtagHeaderFilter` (ETag / 304 on `/api/*`).
- springdoc at `/swagger-ui.html`.
- Scheduler pool size 2.

**Packages:**
- `config`: AppProperties record, WebConfig (CORS, admin-key interceptor), ClockConfig.
- `metadata`: Lookup client, parser, scheduled refresh every 5 minutes (Apple apps only). `PlayDetailsJob` + `PlayDetailsParser` (M11): turn the collector's `raw_play_details` into details versions (with `installs_min`) and daily ratings; the backend never calls Google.
- `config/Stores`: the store of a request (`?store=`, Apple when missing; anything else is a 400), of an app id (digits = Apple, package name = Play) and of the rules key.
- `events`: the engine, the processor (runs every minute) and its repository.
- `api`: the public read API. Charts: `/api/charts/{country}/{genreId}/{type}/{ranking|headlines|movers|events|bump}`. Apps: `/api/apps/{id}[/history|/events|/versions|/ratings]`, `/api/search`, `/api/admin/...`.
- `manage`: the Settings API, `/api/manage/{countries,genres,tracking,categories/{genreId},rules,status,actions/*}`: `ManageController`, `ManageService` (validation), `ManageRepository`, `RulesStore`, `EventRules`, `RebuildJob`.
    - Validation errors return 400 with `{"errors": {field: message}}`.
    - Conflicts return 409.
    - `PUT /categories/{genreId}` saves a whole category in one transaction: its switch (`genre.enabled`), its chart types (missing rows created, the others switched off) and the depth, interval and countries shared by its chart types. The Tracking page uses only this write.
    - Rebuilding all events runs on a background thread; its progress appears in `/status`.
- `play` (M11.1): `/api/play/apps/{package}/{installs|status|similar|developer-apps|reviews}`, `/api/play/upcoming`, `/api/play/suggest`, `GET`/`PUT /api/play/extras`. `PlayExtrasJob` (every 5 minutes, with the metadata switch) builds the daily tables; `PlayParsers` is the only class that knows the extras' shapes; `PlayAppEvents` derives PREREGISTER_OPENED / LAUNCHED (never from `released`) / INSTALLS_MILESTONE at read time; `PlayExtras` holds definitions, defaults and validation. `PlayRadarSource` feeds the Play-only Radar reasons (JUST_LAUNCHED, INSTALLS_GROWING, SIMILAR_TO_HITS, REVIEWS_SURGE) and similar-app links into `Clusters`; Apple results are unchanged.
- `play` app page (M11.2): `PlayPageController` / `PlayPageService` / `PlayPageRepository`, `/api/play/apps/{package}/{glance|ranks|listing-changes|compare|review-insights}` and `/api/play/developers/{id}[/ranks]`. `PlayAppPage` holds the pure rules (listing-change detection, rating mix, replies, review terms, portfolio status and sort). Versions and release notes come from the existing `/api/apps/{id}/versions`.
- `radar`: the Radar, `/api/radar` (read), `/api/radar/themes` (GET, POST, PUT `/{id}`) and `/api/radar/dismiss`. Computed at read time and cached 10 minutes per parameter set. Pure, unit-tested helpers: `Words` (stop words in `resources/radar/stopwords.txt`), `KnownThemes`, `RadarScorer` (points in the `Reason` enum; "new" means more than 48 h after the chart's first VALID reading, and only for apps that reached the chart's top 75%: the last ranks of the 100-entry feeds churn with old apps; a climb must also end there), `EmergingWords`, `Clusters`, `AbroadNotHere`. Words come from the name plus the first sentence of the listing summary (Apple's feed has no subtitle).

**Access:**
- `/api/manage/**` and `/api/admin/**` are **open when `ADMIN_KEY` is empty**. This is the owner's explicit choice for now.
- When `ADMIN_KEY` is set, requests need the header `X-Admin-Key`.
- Writes to `/api/watch/**`, `/api/alerts/**` and `/api/radar/**` need the key as well; their GETs stay open.
- `.env.example` ships with the key empty. Before the VPS is public, the owner should set it.

**Tests:**
- `EventEngineTest`, `LookupParserTest`, `PlayDetailsParserTest`, `StoresTest`, `ApiHelpersTest`, `EventRulesTest`, the Radar, watch, alert (`AlertMatcherTest`), Play extras and Play app page tests: 116 tests (`mvn test`). The two migration tests run only with `TEST_JDBC_URL`.
- The owner's rule: **keep tests light. Unit tests and migration tests only.** H2 is only an option for migration tests; the app itself uses PostgreSQL.

## 6. Collector (`collector/`)

- Node 22, ES modules. Dependencies: `pg`, and `google-play-scraper` (exact version) for Google Play (M11).
- `.env` is loaded through `process.loadEnvFile`; real environment variables take precedence.
- **Requests to Apple:** 1 request per second; timeouts and retries at 10, 30 and 60 seconds; Retry-After is respected; up to 60 seconds of jitter.
- **Schedule:** a 60-second tick; failed charts retry after 5 minutes; genre sync every 7 days.
- `MIN_ENTRIES` is 25.
- **CLI** (`src/cli.js`): `db:schema`, `db:seed`, `db:play`, `sync-genres`, `sync-charts`, `collect [--store apple|play]`, `ingest`, `import <file> ph:7006:TOP_FREE <slot>`, `play:check [country] [category] [chartType]` (canary, writes nothing), `run`. `run` takes advisory lock 4242001, so only one collector runs at a time.
- **Google Play (M11):** `src/play/` (client, parser, details queue). The chart's store (from its genre) picks the adapter; validation and ingest are shared. Apple charts are collected first in each pass. Play: 1 request / 2 s + jitter, retry after 15 min, one full interval after 3 failed slots; details at most 10 per pass, 100 per hour, into `raw_play_details`. See `collector/README.md`.
- **Google Play extras (M11.1):** `src/play/extras/` (settings, schedule, scope, store, one file per job) and `src/play/privacy.js`. After charts and M11 details; hourly budget from `setting.play_extras` (default 200, all extras off), `PLAY_EXTRAS_PER_PASS` (default 10); jobs take turns; 3 failures in a row pause a job 6 hours. See `collector/README.md`.
- **Tests:** `npm test`, 43 tests (10 in `test/play.test.js`, 12 in `test/play_extras.test.js`; the Play end-to-end test and the `play.sql` and `play_app_page.sql` migration tests are in `db.test.js`). Database tests need `TEST_DATABASE_URL`. On Windows `npm test` fails to expand `test/*.test.js`; run `node --test test/*.test.js` from Git Bash.
- **Example configuration scripts:** `collector/db/activate-us.sql` turns on every category in the US.

## 7. Frontend (`frontend/`)

**The owner's requirements:**
- Latest stable React and TypeScript.
- Functional components and hooks.
- **Redux Toolkit** for global state and **Redux Saga** for side effects.
- Modular and strongly typed.
- Reusable UI components, rather than page-specific copies.
- Presentation, state, the API layer and domain logic kept separate.
- No unnecessary dependencies and no overengineering.
- An **independent deployment**, with the backend behind a clean API layer.
- **English and Arabic from the start**, including right-to-left layout.

**Stack:** React 19.3, TypeScript 7, Vite 8, React Router 8 (`createBrowserRouter`, lazy routes), RTK 2.13, redux-saga 1.5, i18next 26 / react-i18next 17, Tailwind 4, Recharts 3, lucide-react, Readex Pro (self-hosted, covers Arabic), vitest.

**Structure (`src/`):**
- `api/`
    - `trackerApi.ts` (reads) and `manageApi.ts` (Settings reads and writes) are the **only modules that know URLs**.
    - `types.ts` and `manageTypes.ts` mirror the backend records **by hand**.
- `features/remote/`: one cache for every GET resource.
    - Use it as `useResource('ranking', params)`.
    - The saga handles fetching, de-duplication, a 60-second freshness window, refresh every 5 minutes and when the tab comes back, and invalidation.
- `features/manage/`: saving.
    - Use it as `useMutation(op, id).run(params)`.
    - The saga calls the API, then invalidates the affected resources.
    - A 401 response triggers the admin-key prompt. The key is kept in sessionStorage only.
- `features/preferences/`: language, theme, period, noise filter, chart and last visit, persisted in localStorage.
- `domain/`: pure, unit-tested rules: ranks, history gaps and markers, event messages, and `manage.ts`, which holds the target-chart rule, previews, validation, collector health and reason codes.
- `i18n/`: `locales/en.json` and `ar.json`.
    - A test enforces that both files have the same keys, that Arabic has all six plural forms, and that every literal `t('...')` key used in the code exists.
    - Arabic uses Western digits (`ar-u-nu-latn`).
- `components/`:
    - `ui/`: Panel, SegmentedControl, Select, Switch, Button, Field/TextInput/ToggleChip, Notice, States, RankDelta, badges.
    - `app/`, `charts/` and `layout/`.
- `pages/`: Overview, Ranking, Movers, App, Search, Watchlist, Alerts (M9: `components/alerts/` AlertBell, AlertList, RuleEditor; rules in `domain/alerts.ts`), Radar (tabs Radar and Themes; components in `components/radar/`, rules in `domain/radar.ts`), NotFound, and `settings/` (Countries, Tracking, Rules, Status, plus the layout).
    - Settings → Tracking lists each category once (`domain/manage.ts → groupCategories`), with search, an on/off filter and an "Add category" form that searches Apple's genre list.

**Conventions:**
- Use logical CSS properties (start/end) so the layout mirrors in right-to-left.
- **Charts stay left-to-right** (`dir="ltr"`).
- Put `dir="auto"` on app names.
- Up and down colours are always paired with arrows.
- Colours are tokens in `styles.css`. The bump chart's series palette is `--cat-1..8`, maximum 8 series.

**Runtime configuration:**
- The API address comes from `/config.js` (`window.__APP_CONFIG__`).
- The Nginx entrypoint writes that file from `API_UPSTREAM` (Nginx proxies `/api`) or `API_BASE_URL` (the browser calls the API directly), and regenerates the CSP `connect-src` on every start.

**Development:**
- `npm run dev:mock` serves a fake API from `mock/` (recorded fixtures plus an in-memory fake of `/api/manage` in `mock/mock-manage-api.ts`). It sets the variable the Unix way: on Windows, run it from Git Bash.
- `npm run dev` proxies `/api` to `localhost:8081`.

**Two stores (M11):** the site has two independent parts, `/app-store/...` and `/google-play/...` (`domain/stores.ts`, `features/store/useStore.ts`, `components/layout/StorePart.tsx`). Pages never hard-code a store or a path: they use `useStore()` / `useStorePaths()`, and resources take `{ store }`. Apps are identified by `storeAppId` (Apple App ID or Play package name; `appleAppId` is null for Play). Preferences keep the chart and period per store. Old addresses redirect to the App Store part. The fake API mirrors the Apple fixtures as a Play part (`mock/mock-stores.ts`).

**Google Play extras (M11.1):** `api/playApi.ts` + `playTypes.ts`, `domain/play.ts`, `components/play/` (app page panels, rendered only in the Google Play part), `pages/UpcomingPage.tsx` (`/google-play/upcoming`), `pages/settings/PlayExtrasPage.tsx` (Settings → Play extras, generated from the server's definitions); Status shows the extras' usage. The App Store part shows none of it (tested).

**Google Play app page (M11.2):** `domain/playAppPage.ts`; in `components/play/`: `GlanceBar`, `RankMatrix`, `LaunchStatus`, `CompareTable`, `ReviewInsights`, `ListingTimeline`, `DeveloperGames`; `pages/DeveloperPage.tsx` (`/google-play/developers/:developerId`). `PlayAppPanels.tsx` is the only place the app page branches: `PlayStatusLine` (glance bar), `PlayRanks`, `DeveloperName` (link to the developer page), `usePlayListingMarkers` (title and icon changes on the ranking graph, which also shows release notes on Play). The App Store app page renders and requests none of it (tested).

**Tests:** 85 tests (`npm test`); type-check and build with `npm run build`.

## 8. Run it

```bash
cp .env.example .env              # database logins (COLLECTOR_DATABASE_URL, BACKEND_JDBC_URL/USER/PASSWORD), ADMIN_KEY, USER_AGENT
docker compose up -d --build      # collector, backend (BACKEND_BIND, default 127.0.0.1:8084), frontend (FRONTEND_BIND, default 127.0.0.1:3003)
docker compose logs -f collector backend
```

The containers use the database named in `.env` (today the existing `app_tracker_db`, one owner login `app_tracker_user`). `DEPLOY.md` is the server guide: Docker install, copying the project, Caddy for HTTPS, firewall, backups (`docker compose --profile tools run --rm -T backup`). Never run a local collector or backend against the same database as the server: the collector's advisory lock makes the second one exit, and two backends would both create events.

There is no database container. A new database is set up by hand with the SQL scripts (DEPLOY.md section 8): the collector's schema and seed, `create-user.sql` / `create-backend-user.sql` for `app_collector` and `app_backend`, then `backend/db/schema.sql`, `backend/db/management.sql`, `backend/db/watchlist.sql`, `backend/db/radar.sql`, then `collector/db/play.sql` (Google Play; it also adds a column to a backend table), `collector/db/play_extras.sql` (Google Play extras), and last `collector/db/play_app_page.sql` (Google Play app page). On an existing database, run the missing ones once as the admin (all are safe to run again).

Secrets live only in `.env`. It is git-ignored; set it to `chmod 600`. Use only letters, digits, `-` and `_` in passwords.

## 9. Verification status: read this before trusting anything

The earlier work was done in a sandbox that could not reach Apple or Maven Central.

**Verified:**
- The collector's logic, against a sample PH Casino feed and a fake Apple server.
- Every SQL statement, on PostgreSQL 16.
- Both roles' permissions, including that deletes are refused.
- The event engine, on 10 days of simulated hourly data, including failures and a 5-hour outage.
- The backend's Java, compiled against stand-ins for Spring classes; its unit tests run.
- The frontend's tests, type-check and build.
- The frontend screens, viewed in a headless browser against the fake API.

**Never verified:**
1. **The backend starting under real Spring Boot against PostgreSQL.** It now compiles and its unit tests pass with real Maven, but it has never been started. Expect startup or SQL errors: bean wiring, Jackson records, `ProblemDetail`, `@ConfigurationProperties` binding.
    - The **Settings feature** (backend `manage` package, `management.sql`, frontend `pages/settings`) was written after the original sandbox work. It compiles, its unit tests pass, and its screens were viewed against the fake API in English and Arabic. It has **not** run against PostgreSQL: check the column-level grants (an UPDATE that touches an ungranted column fails), the `COALESCE(CAST(:x AS ...))` updates, and the `setting` jsonb round trip.
2. **The collector against live Apple.** Confirm the PH feeds respond, how many entries they return (100 or 200), and the genre sync.
3. **The frontend against the real backend.** The hand-written TypeScript types may not match the JSON the backend actually returns.
4. **An end-to-end run on real data** (Docker Compose, all four services).

## 10. What is left (in priority order)

1. **Make it run for real.**
    - Run `mvn verify` and fix any errors (done: it builds; 26 tests pass).
    - Run `docker compose up -d --build`.
    - Check the logs of all services.
    - Hit the API (`curl /api/charts`, `/ranking`, `/api/manage/status`).
    - Open the web app and click through every page, including Settings in both languages.
    - Fix any mismatch between `frontend/src/api/*Types.ts` and the real JSON.
2. **Collector live check.**
    - Run `sync-genres`.
    - Run one `collect`.
    - Confirm `snapshot` status counts and `entry_count`.
    - Adjust the depth defaults if the PH feeds cap at 100.
3. **VPS deployment.** `DEPLOY.md` is a manual guide: Docker install, Caddy for HTTPS, a firewall allowing only ports 22, 80 and 443, and a daily `pg_dump` with rotation.
    - Not done yet: the images have never been built or run (Docker wasn't running when this was written), and there is no automated `deploy.sh` and no health-check alerting.
    - The owner hasn't yet given the VPS's Linux version, domain or memory. **Ask the owner** for them; never ask for passwords or SSH keys in chat.
4. **Monitoring.** Alert when collection stops, for example when the last reading is older than 2 hours or there are delayed charts. Add a daily canary check of one feed. The Status page shows this today, but nothing notifies anyone.
5. **Snapshot validation.**
    - The original design had extra "partial" and "suspicious" statuses: for example a sudden drop in entry count, or a chart identical to the previous hour's for many hours.
    - Today only VALID, INCOMPLETE and FAILED exist, so a strange but complete-looking reading could create false events.
6. **Rule tuning** after 1–2 weeks of real data: rising, big move, noise in the event feed. This is done in Settings; recompute if needed.
7. **Smaller items:**
    - Regenerate the fake-API fixtures from real data. Fixtures have no app icons; real icons come from Lookup.
    - Consider generating the frontend types from the OpenAPI spec (`/v3/api-docs`).
    - Decide how long to keep `raw_reading` bodies.
    - Update the functional and architecture documents to match the implementation. They predate the Node collector, the three statuses, the in-backend Lookup and Redux.
8. **Milestone 9: Watchlist and Alert rules.** Built (step 1 earlier, step 2 on 2026-12-01). The spec is the section **"Milestone 9"** at the end of this file.
    - Step 2 added: `AlertMatcher` (pure: presets, CUSTOM, chart big moments, developer watches, de-duplication, 3-hour cooldown), `/api/alerts` (list, count, seen, preview), `NEW_VERSION`, the Google Play app events as alert types (Play apps only), and a **DEVELOPER** watch kind (owner's request, M11.2 follow-up): `watchlist.sql` re-run adds `watch.developer_id`. "Last seen" is per store (`setting` keys `alerts_seen_at.apple` / `.play`). Frontend: bell, Alerts page, rule editor with live preview, developer Follow buttons (app page, developer page) and cards, both languages, fake API. Checked on a throwaway PostgreSQL 16 with the new jar; backend 116 tests, frontend 85. **Not yet run on the real database.** Deploy: re-run `watchlist.sql`, then backend and frontend together.
    - In scope: a shared watchlist, alert rules, and alerts shown in the app.
    - Out of scope: accounts, email, Telegram.
    - The M9 section mentions "Migration `V4__watchlist.sql` (Flyway)". There is no Flyway (section 3): write that schema as `backend/db/watchlist.sql`, applied by hand like `management.sql`.
9. **Milestone 10: Radar (spotting new niches).** The spec is the section **"Milestone 10"** at the end of this file.
    - **v1 is built and deployed** (2026-10-23): fixed rules, five sections, Themes tab, period of 1 to 90 days (default 4). Checked against real data: bottom-of-chart churn no longer counts as new, words seen abroad need 3 apps, "in the Top 25 since" is null when it only means "since tracking began". Clusters and emerging words are still empty: collection started 2026-10-19, and only apps first appearing after the 48-hour warm-up count as new.
    - **v2 redesign requested** (2026-10-23): features / signals / views layers, rules in `setting.radar_rules` with presets, evidence on every reason, keyed cache, stored features and words tables, feedback with reasons, score history, signal report, saved views. Spec §2–§12. Status: spec written, awaiting the owner's approval; build steps 2–4 not started.
    - Not done yet: `RadarMigrationTest` was not re-run on the final v1 script; rule tuning once there are 2+ weeks of data.
10. **Milestone 11: Google Play Store.** The spec is `M11_PLAY_STORE.md` (requested 2026-11-26).
    - A second, **independent** part of the site: no links between the two stores' apps; countries' on/off switches and event rules are per store (owner decisions, 2026-11-30).
    - Step 0 (live check of `google-play-scraper@10.1.4`) passed its first run: 200 entries per PH category chart. Step 2 is built (2026-11-30): `collector/db/play.sql` and the collector's Play adapter, tested on a throwaway PostgreSQL 16 (27 collector tests; one live Play chart collected VALID with 200 entries). **Not yet run on the real database.**
    - Step 3 (backend) is built (2026-11-30): `?store=` on every list (Apple when missing), `store`/`storeAppId` on app shapes, `/api/apps/{id}` takes either id form, Settings and event rules per store (`event_rules_play`), rebuild per store, watch and Radar per store, `PlayDetailsJob`. Checked on a throwaway PostgreSQL 16 with 6 days of synthetic Apple and Play history: the new jar started under real Spring Boot, created events for both stores and processed Play details; the old and new jars, read-only on the same database, gave identical Apple JSON on 24 endpoints apart from the new fields (the old jar also leaked Play rows into Apple lists). The new backend needs `play.sql` applied first. Step 4 (frontend) is built (2026-11-30): two parts with a store switch, prefixed routes and redirects of old addresses, per-store preferences, `storeAppId` everywhere, store badge, installs and "Open in Google Play" on the app page, Settings per store with the other store's health line on Status, both languages, fake API mirror; 60 tests, type-check and build pass, screens checked against the fake API. Not yet run against the real backend. Deploy `play.sql`, then collector, backend and frontend together, before switching on a Play chart.
11. **Milestone 11.1: Google Play extras.** The spec is `M11_1_PLAY_EXTRAS.md` (requested 2026-12-01). Google Play part only; the App Store side stays unchanged.
    - Step 0 (verify) done 2026-12-01: `play:check --details` (saves raw responses to the git-ignored `collector/play-check/`; they contain personal data). Results and owner decisions are in the spec's §0: Editors' Choice dropped (not in the library), launches never detected from `released`, reviews are an English sample.
    - Steps 2–5 built (2026-12-01), all extras at once on the owner's request: `collector/db/play_extras.sql`, the collector's extras jobs, the backend `play` package (endpoints, job, Play events, four Play Radar reasons), and the Google Play part's frontend (app page panels, Upcoming page, Settings → Play extras, Status usage, both languages, fake API). Checked on a throwaway PostgreSQL 16: 9 simulated days collected through the real collector with a fake library, the new jar started under real Spring Boot and processed every raw row without error, every `/api/play` endpoint answered, a pre-registration → launch was detected. Collector 42 tests, backend 97, frontend 71; screens viewed against the fake API. **Not yet run on the real database or against live Google Play with the extras on.** Deploy: `play_extras.sql` first, then collector, backend and frontend together (DEPLOY.md section 8); every extra starts off.
    - Still open: pre-registration package names from the owner (to verify `preregister` live), and a second `--save play-check` run on another day (does `maxInstalls` change daily). One `lang=tl` reviews call decides whether Tagalog becomes an option. Play events are alert types since M9 step 2.
12. **Milestone 11.2: Google Play app page.** The spec is `M11_2_PLAY_APP_PAGE.md`. Built (2026-12-01), all steps at once on the owner's request: `collector/db/play_app_page.sql`, the backend app page and developer endpoints (listing changes detected while processing details), and the Google Play part's app page panels and developer page in both languages, with the fake API. Checked on a throwaway PostgreSQL 16 (every new endpoint answered; a title and icon change and a launch day rank were detected) and against the fake API in a headless browser. Collector 43 tests, backend 107, frontend 78. **Not yet run on the real database.** Deploy: `play_app_page.sql` first, then backend and frontend together (DEPLOY.md section 8).
    - Editors' Choice is left out (not in Google Play's data).
    - Follow-ups: developer-name links to the developer page from search, Radar and watchlist rows (they use the shared `AppLabel`; needs a Play-only variant); following a developer is built (M9 step 2).

## 11. Working agreements with the owner

- Propose a plan and get approval before large features; the owner likes to approve first.
- Keep tests light (unit and migration tests); avoid heavy integration suites.
- Never delete history. Switching off is the only form of removal.
- Every visible text goes in **both** `en.json` and `ar.json`, with full Arabic plurals.
- Keep the API and service layer clean: only `src/api/*` knows URLs, and pages never call `fetch`.
- Prefer few, maintained dependencies.
- Don't put secrets in code, commits or chat.

# Milestone 9: Watchlist and Alert rules (approved scope)

The owner approved this scope on 2026-10-21. Read `CLAUDE.md` first for project context and working agreements.

**In scope:**
- a watchlist;
- alert rules;
- alerts shown **inside the web app** (the bell and the Alerts page).

**Out of scope, do not build:**
- user accounts or sign-in;
- email, Telegram or any other outside channel;
- a background notifier job;
- notification rows stored per alert.

## Owner decisions

| Question | Decision |
|---|---|
| Whose watchlist? | **One shared watchlist, stored on the server.** It is the same on every device, for everyone who can reach the site. |
| Protection | **Same as Settings.** If `ADMIN_KEY` is empty, everything is open. If it is set, *writes* (follow, unfollow, rule changes, "mark as seen") need `X-Admin-Key`. *Reads* (watchlist, alerts, unread count) stay open. |

## 1. Functional

### Watchlist
- **Follow buttons** (☆ / ★, toggle):
    - on the app page header (choice: this chart, or all charts of the app);
    - on each ranking row;
    - on movers lists;
    - on search results;
    - on the chart toolbar ("Follow this chart").
- **Two kinds of follow:**
    - **App:** in one chart (`chart_id` set) or in every chart the app appears in (`chart_id` empty).
    - **Chart:** its big moments only, not every app in it. Big moments are:
        - a new #1 (`REACHED_NUMBER_ONE`);
        - an app entering the chart's highest configured tier (`ENTERED_TOP_N` where tier = the largest tier in the event rules);
        - an app entering the chart (`NEW_ENTRY`) **only if its rank is within that tier**.
- **My watchlist page** (`/watchlist`, a new menu item):
    - One row per followed app and chart: current rank, change over the selected period, 7-day sparkline, last important event, and the rule preset name.
    - An app followed in "all charts" shows one line per chart it currently ranks in.
    - Followed charts appear as cards: current #1 and the latest key move.
    - Period switch (1H / 24H / 7D / 30D) and a chart filter, reusing `ChartToolbar` / `SegmentedControl`.
    - Empty state: explain how to follow, with a link to the Ranking page.
- **Unfollowing switches the watch off** (`active = false`); nothing is deleted. Following again reactivates the same row and keeps its rule.

### Alert rules
- **Each watch has exactly one rule.** There are three presets:
    - **IMPORTANT** (default): `REACHED_NUMBER_ONE`, `LOST_NUMBER_ONE`, `ENTERED_TOP_N`, `LEFT_TOP_N`, `LEFT_CHART`.
    - **ALL**: IMPORTANT plus `BIG_MOVE`, `RISING_STARTED`, `NEW_ENTRY`, `RE_ENTRY`, and `NEW_VERSION` (see below).
    - **CUSTOM**, with three settings:
        - which event types (checkboxes from the list above);
        - a minimum move in places for `BIG_MOVE`, `MOVED_UP` and `MOVED_DOWN` (default 10; allows `MOVED_UP`/`MOVED_DOWN` to be included);
        - which tiers count for `ENTERED_TOP_N` / `LEFT_TOP_N` (subset of the configured tiers; default all).
- Chart watches use their fixed "big moments" set; their rule is not editable in v1.
- **The rule editor** is a small panel, opened from the watchlist row or the Follow button's menu.
    - It shows a **live preview**: "With this rule you would have had N alerts in the last 7 days", plus the 3 most recent examples.
- **`NEW_VERSION`** is not a chart event. It comes from `app_metadata_version`: a row whose `version` differs from the previous row for the same app and country.
    - It is an app-level alert: it appears once, not per chart.
    - It applies only to app watches.

### Alerts
- **🔔 bell** in the header, next to the language switch.
    - It shows the count of alerts newer than "last seen", and shows "99+" above 99.
    - It refreshes on the existing 5-minute remote cycle and when the tab comes back.
- **Alerts page** (`/alerts`):
    - Matching alerts, newest first, **grouped by collection hour** ("Today 14:00", "Yesterday 09:00").
    - Uses the existing event sentences (`domain/events.ts` / `EventList` styling) and links to the app page with `?chart=`.
    - Alerts newer than "last seen" are highlighted.
    - Filters: app, chart, event type, period (24H / 7D / 30D).
    - Older alerts are paged with a "Load more" button.
    - A **"Mark all as seen"** button sets "last seen" to now.
- **Quieter feed (cooldown):**
    - The same watch, the same app, the same chart and the same event type is shown at most once per **3 hours**. The first occurrence is shown, later ones are hidden.
    - The cooldown is applied at read time, so it is not stored.
    - Opposite events are not merged: `ENTERED_TOP_N` and `LEFT_TOP_N` are different types.
- **Gap events stay out of alerts:** events with `gap = true`, which follow a collection outage, are excluded from alerts. They are still shown on app pages.
- **Duplicates:** an app followed both "in one chart" and "in all charts" must not produce the same alert twice. De-duplicate by `chart_event.id`, keeping the most permissive matching watch.

## 2. Technical design

### Key principle: alerts are computed at read time, never stored
- An alert is "a `chart_event` (or version change) that matches an active watch's rule".
- The query joins events with watches and rules.
- Consequences:
    - Rule changes apply immediately, including to past alerts.
    - Recomputing events from Settings, which deletes and recreates `chart_event` rows, cannot break anything.
    - There is no notifier job.
- **"Unread"** = alerts with `occurred_at > setting['alerts_seen_at']`.
- Do not use `chart_event.notified`; it is reserved for a future outside notifier.

### Migration `V4__watchlist.sql` (Flyway, runs as `apptracker`)

```
watch
  id           bigint identity PK
  user_id      bigint NULL            -- always NULL for now; room for future accounts
  kind         text   CHECK (kind IN ('APP','CHART'))
  app_id       bigint NULL REFERENCES app(id)
  chart_id     bigint NULL REFERENCES chart(id)   -- APP: NULL = all charts of the app
  active       boolean NOT NULL DEFAULT true
  created_at, updated_at timestamptz
  CHECK ((kind='APP' AND app_id IS NOT NULL) OR (kind='CHART' AND app_id IS NULL AND chart_id IS NOT NULL))
  UNIQUE NULLS NOT DISTINCT (user_id, kind, app_id, chart_id)    -- PostgreSQL 15+

alert_rule
  watch_id      bigint PK REFERENCES watch(id)
  preset        text CHECK (preset IN ('IMPORTANT','ALL','CUSTOM')) DEFAULT 'IMPORTANT'
  event_types   text[]  NULL          -- CUSTOM only
  min_places    integer NULL          -- CUSTOM only, 1..200
  tiers         integer[] NULL        -- CUSTOM only, subset of configured tiers
  updated_at    timestamptz
```

- **Settings row:** `setting` key `alerts_seen_at` holds `{"at": "<iso>"}`. A missing row means "never seen" (count from the last 7 days only).
- **Grants:**
    - `app_backend` gets `SELECT, INSERT, UPDATE` on `watch` and `alert_rule`, and `USAGE` on the new sequence.
    - **No `DELETE`.**
    - The collector gets `SELECT` only (or nothing).
- **Indexes:**
    - `watch (active, kind)`;
    - `watch (app_id) WHERE active`;
    - the existing `chart_event (app_id, occurred_at)` and `(chart_id, occurred_at)` indexes cover the joins.

### Backend (package `com.apptracker.watch`)
- **`AlertRule` record + `AlertMatcher`:** a **pure** function `(event, watch, rule, configuredTiers) → boolean`, plus a cooldown function `(ordered alerts) → visible alerts`. Unit-test both like `EventEngineTest`.
- **`WatchRepository`:** NamedParameterJdbcTemplate, as in the rest of the backend.
    - Candidate events come from SQL:
        - events within the period;
        - joined to active watches by app (and by chart when set) or by chart;
        - with `gap = false` and `importance >= 1`.
    - The matcher then applies the rule in Java. Keep it simple: the volume is small (hundreds of events per day).
- **`WatchService`, `WatchController`:**

| Endpoint | Does |
|---|---|
| `GET /api/watch` | Watches with rule, plus per app/chart: current rank, change over `?window=`, 7-day trend, last important event (reuse `QueryRepository` helpers) |
| `POST /api/watch` | Follow `{kind, appleAppId?, chartKey?}`; reactivates an existing row; returns the watch |
| `PUT /api/watch/{id}` | `{active?, rule?: {preset, eventTypes?, minPlaces?, tiers?}}`; 400 with field errors, as in `/api/manage` |
| `GET /api/watch/status?appleAppId=&chartKey=` | Is this app/chart followed (for Follow buttons) |
| `GET /api/alerts?window=7d&app=&chart=&type=&before=&limit=50` | Matching alerts after cooldown, newest first, as `EventRow` plus `watchId` and `isNew`; paging by `before` (occurred_at, id) |
| `GET /api/alerts/count` | `{unread, seenAt}` |
| `POST /api/alerts/seen` | Sets `alerts_seen_at` = now |
| `GET /api/alerts/preview` | Same filters, with a draft rule in the query (or `POST` with a body): count over 7 days + 3 examples, for the rule editor |

- **Protection:** add `/api/watch/**` and `/api/alerts/**` to the admin-key interceptor **for non-GET methods only**. `GET` stays open. The existing `OPTIONS` pass-through stays.
- **`NEW_VERSION` alerts:** a small SQL over `app_metadata_version` using `LAG(version)` per (app, country), mapped to the same `EventRow` shape with type `NEW_VERSION` and the chart set to null. Add the type to the frontend event messages.

### Frontend
- **API layer:** add `watchApi.ts` (reads merged into `trackerApi`; writes like `manageApi`) and `watchTypes.ts`. Only `src/api/*` knows URLs.
- **State:**
    - Reads go through `useResource('watchlist' | 'watchStatus' | 'alerts' | 'alertCount' | 'alertPreview', …)`.
    - Writes reuse the existing mutation mechanism: extend `useMutation` / `manageSaga` with the new ops, and map them in `INVALIDATES` so that following refreshes `watchlist`, `watchStatus` and `alertCount`, and rule changes refresh `alerts` and `alertCount`. Don't create a second, parallel mutation system.
    - A 401 on a write must show the existing admin-key prompt. Make the prompt reachable outside `/settings`: a small modal triggered by `manage.keyRequired`.
- **Domain:** `domain/alerts.ts` holds the preset definitions and validation (mirroring the backend limits), plus hour grouping for the Alerts page. Unit-test it.
- **Components:**
    - `FollowButton`: one reusable component, compact (icon) and labelled variants, with an optimistic toggle and a pending state.
    - `RuleEditor`, `AlertBell`, `AlertList` (reusing the `EventList` row style).
- **Pages:** `pages/WatchlistPage.tsx` and `pages/AlertsPage.tsx`, as lazy routes; menu items "Watchlist" and the bell.
- **i18n:**
    - Every text goes in `en.json` **and** `ar.json`, with all six Arabic plural forms.
    - Arabic needs: alert counts, "N alerts in the last 7 days", hour group labels via `Intl`.
    - The bell count uses Western digits.
- **Fake API:** extend `mock/` with an in-memory fake of `/api/watch` and `/api/alerts`, so `npm run dev:mock` covers the new screens.

### Tests (owner's rule: light, unit tests and migration tests only)
- **Backend unit tests** (`AlertMatcherTest`):
    - each preset;
    - CUSTOM with `minPlaces` and tiers;
    - chart big moments with a tier change in the rules;
    - cooldown (3 h window, different types not merged);
    - de-duplication across overlapping watches;
    - gap events excluded.
- **Migration test** for V4:
    - tables, the CHECK constraint, the unique constraint;
    - the backend role can insert and update but **not delete**.
- **Frontend:**
    - `domain/alerts.test.ts` (presets, validation, grouping);
    - one saga test (a follow invalidates the watchlist and the count);
    - the i18n key test must still pass.

## 3. Build order (stop for review after each)

1. **Watchlist:** V4 migration, the watch endpoints, FollowButton everywhere, My watchlist page, the fake API, tests.
2. **Alert rules + Alerts:** matcher, alert endpoints, rule editor with preview, bell, Alerts page, tests.

Update the READMEs (endpoint tables, screens) and `CLAUDE.md` (sections 5, 7 and 10) when done.

# Milestone 10: Radar (spotting new niches)

The owner requested this on 2026-10-23. A first version (v1: fixed rules, one service class, 10-minute cache) was built and deployed the same day. The owner then asked for the **redesign below (v2): dynamic, efficient and maintainable**. This section is the v2 spec; where v1 code still fits, it is kept (see §9).

**Keep everything else as it is.** Do not change existing screens, rules, the collector or Milestone 9's scope. The Radar is an **addition**: one page, one SQL file, one backend package (`com.apptracker.radar`).

## 1. Goal

A new niche has no name, no group of similar apps, often no category of its own, and no history. The Radar finds **things that don't fit yet** in data the tracker already collects:

| Data | Where it is |
|---|---|
| Ranks | `ranking`, `snapshot` |
| First appearance in a scope's charts | `ranking` (not `app.first_seen_at`) |
| Release date | `app.release_date` |
| Names and descriptions | `app_listing_version` (name, summary), `app_metadata_version` (description) |
| Developers | `developer` |
| Daily rating counts | `app_rating_daily` |
| Several countries and categories | `chart` |

It shows **why** each item is flagged (reasons with their numbers), not just a score.

No new external data source: no Google Trends, no social media, no Apple search API.

**Collection interval:** the default is 12 hours (section 1), so the Radar reasons in **time** (days), not in a fixed number of readings. Where a rule needs readings, it counts the VALID readings actually present in the period, whatever the interval. Only VALID snapshots are used; readings after a gap are ignored for steps.

## 2. Owner decisions (keep them)

- **"New in charts" is decided per scope**, from the app's first appearance in `ranking`. An app is new only if it first appeared **more than 48 hours after that chart's first VALID reading** (the warm-up). The response says when there is not enough history yet (`notes[]`).
- **Bottom churn:** the 100-entry feeds churn old apps at the last ranks. "New", "new developer", "follower" and "climbing" need the app to have reached the chart's **top 75%** (`bodyPercent`).
- **Words seen abroad** go in `abroadWords[]`, next to `abroad[]`; a word needs 3 apps.
- **"In the Top 25 since"** is null when it would only mean "since tracking began".
- **Period:** any number of days from 1 to 90, default 4 days; the page offers 4D, 14D, last month and a custom number.
- **Real database:** before running SQL on it, take a backup, follow `management.sql`'s grant pattern (grant to `app_backend` only if the role exists; the real database has a single owner login), and check the grants afterwards. Switch off any test rows written.
- **Checking against the real database:** run the normal backend locally with `EVENTS_ENABLED=false`, `METADATA_ENABLED=false` and `RADAR_INDEX_ENABLED=false` on another port, GET only. No custom launcher, no local collector.

## 3. Design: three layers

### Measurements (features)
Per **app × country × scope** (scope = one category, or all tracked categories of the country), computed once per request or stored per day:
- age (days since release), first appearance in the scope (and whether it is after the warm-up), whether it reached the top `bodyPercent`;
- rank at period start and end, best rank, chart of the best current rank;
- share of steps up and the number of VALID readings in the period;
- rating count at start and end of the ratings window, and the growth (absolute and %);
- number of enabled countries the app ranks in;
- whether it is the developer's first app (per scope, same warm-up);
- the normalised words of name + first sentence of the summary.

`FeatureBuilder` is **pure** (rows in, `AppFeatures` out). A `FeatureSource` interface hides where the rows come from:
- `LiveFeatureSource`: set-based SQL at read time (today's `RadarRepository` queries);
- `StoredFeatureSource`: reads `radar_app_feature_day` (§6).

Config `apptracker.radar.features: live|stored` (`RADAR_FEATURES`), default `live`. Both give the same results (tested).

### Signals
One class per signal:

```java
interface RadarSignal {
  String id();                         // e.g. "RATINGS_GROWING"
  int defaultPoints();
  List<ParamSpec> params();            // name, type (INT | PERCENT | DAYS | RATIO), default, min, max
  Optional<Hit> evaluate(AppFeatures f, SignalContext ctx, Map<String, Number> params);
}
record Hit(Map<String, Number> evidence) // numbers only, e.g. {percent: 42, ratings: 130, days: 7}
```

- Spring beans collected into a `SignalRegistry` (a `List<RadarSignal>`), ordered by id.
- `SignalContext` carries what needs the whole scope: the ratings-growth percentile, cluster originators, known themes.
- Points come from the rules (§4), not from the class; the class only gives the default.
- **Adding a signal = one class + its i18n keys** (`radar.signal.<ID>.label`, `.hint`, `.evidence`, and one key per param). No other change: the rules editor, the report and the chips are generated from the registry.

| Signal | Hit when (BALANCED defaults) | Params | Points | Evidence |
|---|---|---|---|---|
| `NEW_APP` | released ≤ 90 days ago | `maxAgeDays` 90 | 2 | `days` |
| `NEW_IN_CHARTS` | first appearance in the scope within the period, after the warm-up, reached the body | — | 2 | `days` (since first appearance) |
| `CLIMBING` | gained ≥ 10 places, or bottom half → top half; ends in the body | `minPlaces` 10 | 2 | `places`, `from`, `to` |
| `STEADY` | rank improved in ≥ 60% of the steps, ≥ 4 readings | `minUpPercent` 60, `minReadings` 4 | 1 | `percent`, `readings` |
| `RATINGS_GROWING` | ratings +≥ 30% and +≥ 20 over 7 days (needs 2 daily rows) | `minPercent` 30, `minRatings` 20, `days` 7 | 2 | `percent`, `ratings`, `days` |
| `RATINGS_FAST` | rating growth in the top 10% of ranked apps in the scope | `topPercent` 10 | 1 | `percentile` |
| `UNKNOWN_THEME` | name/summary matches no active theme | — | 2 | — |
| `HAS_FOLLOWERS` | originator of a cluster with ≥ 2 followers | `minFollowers` 2 | 3 | `followers` |
| `MULTI_COUNTRY` | ranks in ≥ 2 enabled countries | `minCountries` 2 | 1 | `countries` |
| `NEW_DEVELOPER` | the developer's first app in the scope, after the warm-up | — | 1 | — |

### Views (the page sections)
`RadarViews` defines, in one place, each section as a filter + sort over the scored results:

| View | Filter | Sort |
|---|---|---|
| `newcomers` | `NEW_IN_CHARTS` or `NEW_APP` hit, ranked now | score, places gained, best rank |
| `risingFromBottom` | bottom half at period start, top half now, `STEADY` hit | score, places gained |
| `emergingWords` | `EmergingWords` over the words of new apps vs the baseline | new apps, developers |
| `clusters` | `Clusters` (originator + followers, `HAS_FOLLOWERS`' `minFollowers`) | followers, places gained |
| `abroad` / `abroadWords` | `AbroadNotHere` | best rank abroad |

Apps below `minScore` are left out of app sections (`hiddenByScore` counts them; "Show all" = `minScore=0`).

## 4. Dynamic rules

Stored in `setting`, key **`radar_rules`** (JSON), read through `RadarRulesStore` (like `manage/RulesStore`, cached 15 s). A missing row means the BALANCED defaults in code.

```json
{
  "preset": "BALANCED",
  "minScore": 4,
  "signals": { "RATINGS_GROWING": { "enabled": true, "points": 2, "params": { "minPercent": 30, "minRatings": 20, "days": 7 } } },
  "general":  { "warmUpHours": 48, "bodyPercent": 75, "newAppDays": 90 },
  "words":    { "baselineDays": 60, "minApps": 3, "minDevelopers": 2, "baselineMax": 1,
                "stopWords": { "en": [...], "tl": [...], "generic": [...] } },
  "clusters": { "rareMaxApps": 2, "nameSimilarity": 0.9, "followerExtraDays": 30 },
  "abroad":   { "topN": 25, "wordMinApps": 3 }
}
```

- **Defaults in code**; stop-word defaults come from `resources/radar/stopwords.txt` (sections per language). A missing key falls back to its default.
- **Validation** against each signal's `ParamSpec` and fixed limits for the other blocks (points 0–10, `minScore` 0–30, percents 0–100, `nameSimilarity` 0.5–1, word lists ≤ 2000 words): 400 with `{"errors": {"signals.CLIMBING.params.minPlaces": "..."}}`.
- **Presets** (defined in code; choosing one replaces the signals and thresholds, stop words kept):

| | STRICT | BALANCED (default) | SENSITIVE |
|---|---|---|---|
| `minScore` | 5 | 4 | 3 |
| `CLIMBING.minPlaces` | 15 | 10 | 5 |
| `STEADY.minUpPercent` | 70 | 60 | 50 |
| `RATINGS_GROWING` | 50% / 50 | 30% / 20 | 20% / 10 |
| `HAS_FOLLOWERS.minFollowers` | 3 | 2 | 1 |
| `words.minApps` / `minDevelopers` | 4 / 3 | 3 / 2 | 2 / 2 |

  Any edit away from a preset's values saves as **CUSTOM**. **"Reset to defaults"** writes BALANCED.
- `GET /api/radar?preset=SENSITIVE` previews a preset without saving it.
- **Themes, stop words and similarity thresholds are data, not code** (themes in `radar_theme`, the rest in `radar_rules`).
- **`rulesVersion`**: the first 12 hex characters of the SHA-256 of the canonical rules JSON plus the active themes. Every response includes it.
- Scoring **always runs at read time**, so rule changes apply immediately, also to stored measurements.

## 5. Explainability

- Every app row has `score` and `reasons[] = {id, points, evidence{...}}`, sorted by points then id.
- The backend **never sends sentences**. The frontend phrases evidence in English and Arabic from `radar.signal.<ID>.evidence` (e.g. "+42% ratings in 7 days"), with Arabic plurals.
- Each row shows the chips; a tooltip/popover gives the breakdown (points per reason, total, `minScore`).

## 6. Efficiency

- **Cache** keyed on (parameters + the latest VALID snapshot id in the scope + `rulesVersion` + feedback version). One cheap query gets the snapshot id; a new reading, a rule change or a feedback change gives a new key. This replaces the fixed 10-minute cache. Bounded size (oldest entries dropped).
- **`radar_app_words`**: an app's words, recomputed only when its listing version (or the stop words) changes.
- **`radar_word_day(word, country, day, new_apps, developers)`**: daily counts of apps first appearing that day, updated incrementally. Emerging words = sums over two date ranges (period vs baseline). Developer counts per range come from `radar_app_words` joined with first appearances (a sum of daily distinct counts would over-count).
- **`radar_app_feature_day`**: measurements per app × country × scope × day, written for the charts that have newly processed snapshots.
- **`RadarIndexJob`** (in the radar package; `EventProcessor` is not changed): runs every minute after the event processor, finds snapshots processed since its cursor (`setting` key `radar_index_cursor`), and updates the three tables for those charts only, then records the daily scores (§7). Switch: `apptracker.radar.index-enabled` (`RADAR_INDEX_ENABLED`, default true). The tables can be rebuilt from snapshots; `POST /api/radar/actions/reindex` (admin) rebuilds them.

## 7. Feedback and history

- **Feedback** on an app, a word or a cluster (keyed by its originator):
    - **Dismiss** with a reason: `NOT_A_NICHE`, `ALREADY_KNOWN`, `AD_SPIKE`, `DUPLICATE`, `OTHER` (optional note). Hidden from the Radar; reversible from "Show dismissed".
    - **Confirm as niche**; on a word or cluster it can also save a theme (`saveTheme: true`).
    - One row per target; changing it updates the row; undoing switches it off. Never deleted.
- **`radar_score_day`**: the daily score and reasons (with evidence) of each flagged app, per country and scope "all categories", default period, rules in force (`rules_version` stored). It gives:
    - "first flagged on";
    - a score sparkline (`GET /api/radar/history`);
    - "new on the Radar since your last visit": the frontend keeps the last visit per country in localStorage (like other preferences) and compares it with `firstFlaggedAt`.
- **Signal report** (`GET /api/radar/report?window=30d|90d`): per signal, apps hit (distinct, from `radar_score_day`), confirmed, and dismissed by reason. Shown in the **Signals** tab.

## 8. Saved views

- `radar_view`: name, filters (country, genre, window, hideKnown, showDismissed, minScore), preset, active.
- One click opens a view (`?view=<id>` on the page and the API). Switched off, never deleted.
- Kept ready for future Radar alerts (M9), but **no alerts are built**.

## 9. Technical design

### Schema: `backend/db/radar.sql` (plain SQL run by the admin; no Flyway; safe to re-run)

```
radar_theme            id, name UNIQUE, keywords text[], active, created_at, updated_at      (v1, kept; 14 seeds)
radar_feedback         id, target_kind APP|WORD|CLUSTER, app_id NULL REFERENCES app, word NULL,
                       action DISMISS|CONFIRM, reason NULL (DISMISS only), note NULL, active,
                       created_at, updated_at;  UNIQUE NULLS NOT DISTINCT (target_kind, app_id, word)
radar_app_words        app_id PK, listing_version_id, words text[], updated_at
radar_word_day         word, country, day, new_apps, developers;  PK (word, country, day)
radar_app_feature_day  app_id, country, genre_id (0 = all), day, features jsonb, updated_at;
                       PK (app_id, country, genre_id, day)
radar_score_day        app_id, country, day, score, reasons jsonb, rules_version;  PK (app_id, country, day)
radar_view             id, name UNIQUE, filters jsonb, preset, active, created_at, updated_at
```
- **`radar_dismissal`** (v1) is kept, not dropped; its active rows are copied once into `radar_feedback` as `DISMISS` / `OTHER` (`ON CONFLICT DO NOTHING`). The code stops using it.
- **Grants:** if `app_backend` exists: `SELECT, INSERT, UPDATE` on all radar tables and `USAGE` on their sequences. **No `DELETE`.** If `app_collector` exists: `SELECT`.
- Listed in `DEPLOY.md` (section 8) and section 8 of this file, after `management.sql` and `watchlist.sql`.

### Backend (package `com.apptracker.radar`)
- Features: `AppFeatures`, `FeatureBuilder` (pure), `FeatureSource`, `LiveFeatureSource`, `StoredFeatureSource`.
- Signals: `RadarSignal`, `ParamSpec`, `SignalContext`, `SignalRegistry`, one class per signal in `radar.signal`.
- Rules: `RadarRules`, `RadarPresets`, `RadarRulesStore`, validation in `RadarRulesValidator`.
- Pure helpers (v1, kept, now taking their thresholds from the rules): `Words`, `KnownThemes`, `EmergingWords`, `Clusters`, `AbroadNotHere`.
- `RadarViews`, `RadarService` (assembles, caches), `RadarIndexJob`, `RadarRepository`, `RadarController`.

| Endpoint | Does |
|---|---|
| `GET /api/radar?country=ph&genre=&window=4d&hideKnown=true&showDismissed=false&minScore=&view=&preset=` | `{newcomers[], risingFromBottom[], emergingWords[], clusters[], abroad[], abroadWords[], dataSince, notes[], rulesVersion, preset, hiddenByScore}`. App rows: `AppCard`, numbers, `score`, `reasons[]`, `feedback`, `firstFlaggedAt` |
| `GET /api/radar/signals` | The registry: ids, default points, param specs |
| `GET` / `PUT /api/radar/rules` | Rules in force; save (400 on errors); `PUT {preset: "BALANCED"}` resets |
| `GET` · `POST` · `PUT /api/radar/themes/{id}` | Themes (v1) |
| `POST /api/radar/feedback` | `{appleAppId? \| word? \| clusterOf?, action, reason?, note?, active, saveTheme?}` |
| `GET /api/radar/history?appleAppId=&country=` | Daily score and reasons, first flagged date |
| `GET /api/radar/report?country=&window=30d` | Per signal: hits, confirmed, dismissed by reason |
| `GET` · `POST` · `PUT /api/radar/views/{id}` | Saved views |
| `POST /api/radar/actions/reindex` | Rebuild the words, features and score tables |

- `POST /api/radar/dismiss` (v1) stays as an alias of a `DISMISS`/`OTHER` feedback, for the deployed v1 frontend.
- **Protection:** `/api/radar/**` non-GET need `X-Admin-Key` when `ADMIN_KEY` is set (already in WebConfig). GET stays open.
- **Validation:** 400 with field errors, as in `/api/manage`; 404 unknown ids; 409 duplicate names.

### Frontend
- `/radar` with tabs **Radar**, **Themes**, **Rules**, **Signals** (`?tab=`).
- **Rules tab:** generated from `/api/radar/signals` + `/api/radar/rules`: preset picker, per signal on/off, points and params (limits from the spec), the other blocks, stop words per language as chips, "Reset to defaults". A new signal needs only translations.
- **Radar tab:** v1 sections, plus a score breakdown on every row (chips + popover), "new since last visit" badge, "first flagged" date, history sparkline, dismiss with reason (small menu), confirm, saved views (select + "Save view").
- **Signals tab:** the report table, 30D / 90D.
- Patterns: reads via `useResource`; writes via `useMutation` / `manageSaga` with `INVALIDATES`; URLs only in `src/api/radarApi.ts`; pure logic in `domain/radar.ts` (evidence formatting, rules form validation mirroring the backend, preset diffing, "new since last visit"); reuse `Panel`, `SegmentedControl`, `Switch`, `Field`, `Notice`, `Sparkline`, `RankDelta`.
- Every text in `en.json` and `ar.json`, full Arabic plurals; `dir="auto"` on words and app names.
- `mock/` extended so `npm run dev:mock` fills every tab.

### Tests (owner's rule: light, unit tests + migration tests only)
- Backend: each signal (params, evidence, off by params), `FeatureBuilder`, `Words`, `EmergingWords`, `Clusters`, `AbroadNotHere`, presets and rules validation; live and stored sources giving the same scores on one fixture.
- Migration: `radar.sql` runs twice; seeds present; the `radar_dismissal` copy; the backend role can insert and update, not delete.
- Frontend: `domain/radar.test.ts`; the i18n key test passes.

## 10. What changes from v1

- **Kept:** `radar_theme`, the Themes tab, `Words`, `KnownThemes`, `EmergingWords`, `Clusters`, `AbroadNotHere`, the warm-up and body rules, the SQL of `RadarRepository` (moves into `LiveFeatureSource`), the period picker, the section components.
- **Replaced:** `RadarScorer` + `Reason` enum → signal classes + registry; reasons as strings → `{id, points, evidence}`; fixed constants → `radar_rules`; 10-minute cache → keyed cache; `radar_dismissal` → `radar_feedback`; dismiss button → dismiss with reason + confirm.
- **New:** features layer, stored features, words tables, score history, report, saved views, Rules and Signals tabs.
- **Deploy together:** the v2 response changes `reasons[]`, so deploy backend and frontend together (after step 3), after running the new `radar.sql`.

## 11. Build order (stop for review after each)

1. **Spec update + plan.**
2. **Backend core:** features layer, registry and signals, rules store + presets + validation, live source, keyed cache, endpoints for radar / signals / rules / themes / feedback; `radar.sql`. Check against the real database (sensible numbers, under 1 s).
3. **Frontend:** Radar, Themes and Rules tabs, score breakdown, feedback, both languages, mock.
4. **Efficiency + history:** words tables, stored features (live by default), index job, score history, signal report + Signals tab, saved views.

When done, update the READMEs, `DEPLOY.md` and this file (sections 3, 5, 7, 8, 10).

## 12. Out of scope

Do not build these; they are noted here for later:
- external signals (Google Trends, social, ad libraries);
- Apple keyword search to measure supply;
- review-text analysis;
- Radar alerts (saved views are ready for M9's alert rules later).
