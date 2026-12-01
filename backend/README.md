# App Store ranking tracker: backend

Spring Boot 3 application (Java 17) that works on the database filled by the collector. It does three jobs:

| Milestone | What it does | When |
|---|---|---|
| **4. App details** | Looks up every app that charted recently with Apple's Lookup API: rating, rating count, version, release notes, size, languages, screenshots. Keeps every change (`app_metadata_version`) and one rating row per day (`app_rating_daily`). Raw responses are archived in `raw_lookup`. | every 5 minutes, each app refreshed daily per country |
| **5. Ranking events** | Compares each new VALID snapshot with the previous one: new entries, exits, Top 10 / Top 5 / #1 crossings, big moves, new best ranks, rising apps; keeps each app's state per chart and the time it spent in each tier. | every minute |
| **6. API** | Read API for the web app, the Settings API behind the web app's Settings menu, and admin actions (below). | always |

Everything the backend writes in milestone 5 is derived from snapshots and can be rebuilt at any time (`POST /api/manage/actions/rebuild-events`, or one chart with `POST /api/admin/charts/{country}/{genre}/{type}/rebuild`), for example after changing a rule.

## Run

With Docker, from the project root: `docker compose up -d --build` (see the root README).

Without Docker (Java 17, Maven 3.6+ and a PostgreSQL that already has the collector's schema):

```bash
# once, as the database admin: the backend's login
psql "postgres://apptracker:ADMIN_PASS@localhost:5432/apptracker" -v backend_password='BACKEND_PASS' -f db/create-backend-user.sql
psql "postgres://apptracker:ADMIN_PASS@localhost:5432/apptracker" -f db/schema.sql
psql "postgres://apptracker:ADMIN_PASS@localhost:5432/apptracker" -f db/management.sql
psql "postgres://apptracker:ADMIN_PASS@localhost:5432/apptracker" -f db/watchlist.sql
psql "postgres://apptracker:ADMIN_PASS@localhost:5432/apptracker" -f db/radar.sql

export JDBC_URL=jdbc:postgresql://localhost:5432/apptracker
export DATABASE_USER=app_backend DATABASE_PASSWORD=BACKEND_PASS     # the app runs as app_backend
export ADMIN_KEY=some-secret
mvn spring-boot:run
```

API documentation (Swagger UI): http://localhost:8081/swagger-ui.html (port 8081 by default, `PORT` to change; Docker uses 8080)

## API

Charts are addressed as `{country}/{genreId}/{type}`, e.g. `ph/7006/top-free` (Apple) or `ph/900006/top-free` (Google Play: category ids from 900000). Apps by their store id: an Apple App ID (`6738949114`) or a Google Play package name (`com.tongitsgo.play`). Windows and ranges: `1h`, `24h`, `7d`, `30d`, `3m`, `1y`, `all`.

**Two stores (milestone 11).** The App Store and Google Play are independent parts of the site. Every list takes `?store=apple|play`; **without it the store is Apple**, so older clients see exactly what they saw before. App cards and app responses add `store` and `storeAppId` (`appleAppId` stays, null for Play apps); charts add `store`; a country's listing adds `installsMin` (Play's "1,000,000+"). An unknown store is a 400.

| Endpoint | Returns |
|---|---|
| `GET /api/charts?store=apple` | One store's charts with `asOf` (latest reading shown), `delayed` and `store` |
| `GET /api/charts/ph/7006/top-free/ranking?window=24h&limit=25` | Current Top 25: change vs previous reading and vs 24h ago, status (NEW/UP/DOWN/SAME), badges (NUMBER_ONE, TOP_10, TOP_5, NEW_ENTRY…), rising flag, 7-day trend; plus apps that just left the chart |
| `GET /api/charts/ph/7006/top-free/headlines?window=24h` | Current #1 and since when, new #1s, entries into the Top 10, biggest climber and drop, new entries, `quiet` |
| `GET /api/charts/ph/7006/top-free/movers?window=7d&minPlaces=3` | Climbers, fallers, new entries, exits, rising apps, tier crossings |
| `GET /api/charts/ph/7006/top-free/events?minImportance=2` | Event feed with a readable sentence per event (default: last 7 days, medium+, one line per app) |
| `GET /api/charts/ph/7006/top-free/bump?window=7d&top=10` | Rank lines of the current top apps (bump chart) |
| `GET /api/apps/{appleAppId}` | Listing and details per country, and per chart: current rank, 24h/7d change, best/worst/30-day average rank, hours at #1 / Top 5 / Top 10 / Top 25 |
| `GET /api/apps/{appleAppId}/history?chart=ph/7006/top-free&range=30d` | Rank over time (best rank per step) |
| `GET /api/apps/{appleAppId}/events` · `/versions` · `/ratings` | App timeline, listing and version changes, daily ratings |
| `GET /api/search?q=tongits&store=apple` | One store's apps by name, developer, store id or bundle id, with current ranks |
| `POST /api/admin/events/run` | Process pending snapshots now |
| `POST /api/admin/charts/ph/7006/top-free/rebuild` | Recompute a chart's events from its snapshots |
| `POST /api/admin/metadata/run` | Run app lookups now |

### Settings API (`/api/manage`)

Used by the web app's Settings menu. Nothing is ever deleted: "remove" means "switch off".

| Endpoint | Does |
|---|---|
| `GET /api/manage/countries?store=` · `POST` · `PATCH /countries/{code}?store=` | The shared country list with the store's own switch (Apple: `country.enabled`; Play: `store_country`) and its charts collected; add one, rename (shared) or switch on/off (that store only) |
| `GET /api/manage/genres?store=` · `PATCH /genres/{id}` | One store's categories (Play ones carry `code`, e.g. `GAME_CASINO`), switch one on/off |
| `GET /api/manage/tracking?store=` · `POST` · `PATCH /tracking/{id}` | What is tracked in one store (with the charts it produces); add a category + chart type; change depth, interval, all countries, on/off |
| `PUT /api/manage/tracking/{id}/countries/{code}` | Add a country to a tracking row, or switch it on/off there |
| `GET /api/manage/rules?store=` · `PUT` · `DELETE` | One store's event rules in force (`setting` key `event_rules` for Apple, `event_rules_play` for Play) and the defaults; save; back to the defaults |
| `GET /api/manage/status?store=` | One store's collector health per chart (latest reading, reasons, delays), pending events, the rebuild job, and `otherStore`: a one-line summary of the other store |
| `POST /api/manage/actions/{process-events,rebuild-events?store=,refresh-metadata}` | Process pending readings now; recompute one store's events in the background (progress in `/status`); look up Apple app details now |

A rejected change returns `400` with `{"errors": {"depth": "Must be between 1 and 200"}}`; a duplicate or a rebuild already running returns `409`.

### Watchlist API (`/api/watch`)

One shared watchlist, stored on the server. An app is followed in one chart, or in every chart it appears in (no `chartKey`); a chart is followed for its big moments (a new #1, an app entering the highest tier, an app entering the chart straight into that tier). Unfollowing switches the watch off; following again switches the same row back on and keeps its alert rule. Nothing is deleted.

| Endpoint | Does |
|---|---|
| `GET /api/watch?window=24h&store=apple` | Followed apps, one line per chart (current rank, change over the window, 7-day trend, last important event, alert rule), followed charts (current #1 and since when, latest big moment) and followed developers (games, how many rank now, best rank, newest app) |
| `GET /api/watch/status?storeAppId=&chartKey=&store=` | Active watches of one store, optionally only those covering an app and/or a chart (for Follow buttons); `appleAppId=` still works |
| `POST /api/watch` | Follow `{kind: "APP", storeAppId (or appleAppId), chartKey?}`, `{kind: "CHART", chartKey}` or `{kind: "DEVELOPER", developerId, store}` (Apple's developer id, or the developer's name or Google id on Google Play); an app is followed only in its own store's charts (400 otherwise); returns the watch with `store` and `storeAppId` |
| `PUT /api/watch/{id}` | `{active?, rule?: {preset, eventTypes?, minPlaces?, tiers?}}`: unfollow, or change an app watch's alert rule (presets IMPORTANT, ALL, CUSTOM); 400 with `{"errors": {field: message}}` |

### Alerts API (`/api/alerts`)

Alerts are computed at read time (package `watch`: `AlertMatcher` is pure and unit-tested; `AlertRepository`, `AlertService`, `AlertController`): the chart events, version changes (`NEW_VERSION`), Google Play app events (`LAUNCHED`, `PREREGISTER_OPENED`, `INSTALLS_MILESTONE`, Play apps only) and developers' new apps (`DEV_NEW_APP`, after the chart's 48-hour warm-up) that match an active watch's rule. Gap events are left out; an event matched by several watches is shown once (the most permissive watch); the same watch, app, chart and type is shown at most once per 3 hours. A developer watch alerts on new apps, an app entering the highest configured tier (`DEV_TOP_ENTRY`) and Play launches. Each store has its own "last seen".

| Endpoint | Returns |
|---|---|
| `GET /api/alerts?store=&window=7d&chart=&type=&app=&developer=&before=&limit=50` | `{store, window, seenAt, alerts[], next}`, newest first; each alert is an `EventRow` (chart null for app-level alerts) with `watchId`, `watchKind`, `developer`, `isNew`, `from`/`to` (versions, installs); `before` = the previous page's `next`; window at most 90 days |
| `GET /api/alerts/count?store=` | `{store, unread, seenAt}`: alerts since "last seen" (at most 30 days back), or the last 7 days when never seen |
| `POST /api/alerts/seen` | `{store}`: sets "last seen" to now |
| `GET /api/alerts/preview?watchId=&preset=&eventTypes=a,b&minPlaces=&tiers=5,10` | A draft rule of an app watch over the last 7 days: `{count, examples[3]}`; 400 on an invalid rule |

### Radar API (`/api/radar`)

Computed at read time from the existing history (VALID readings only) and cached for 10 minutes per parameter set. Themes are switched off, never deleted.

| Endpoint | Returns / does |
|---|---|
| `GET /api/radar?store=apple&country=ph&genre=&window=4d&hideKnown=true&showDismissed=false&minScore=4` | `{newcomers, risingFromBottom, emergingWords, clusters, abroad, abroadWords, dataSince, hiddenByScore, notes}`; app rows carry `reasons[]`, `score` and a trend. `window` is a number of days from 1 to 90 (default `4d`; the page offers 4d, 14d, last month and custom); `minScore=0` shows every app |
| `GET /api/radar/themes` | Every theme, switched-off ones included |
| `POST /api/radar/themes` | Create `{name, keywords}`; 400 with field errors, 409 on a duplicate name |
| `PUT /api/radar/themes/{id}` | Change `{name?, keywords?, active?}` |
| `POST /api/radar/dismiss` | `{storeAppId (or appleAppId), active}`: true hides the app from the Radar, false shows it again |

The Radar of a store uses that store's charts and its own country switches; themes are shared by both stores.

### Google Play app details

Google Play has no lookup API: the collector stores each app page in `raw_play_details` and the backend's `PlayDetailsJob` (every minute, with `METADATA_ENABLED`) turns it into the same details versions and daily ratings as Apple's Lookup. The backend never calls Google. `PlayDetailsParser` is the only class that knows the page's shape.

### Google Play extras API (`/api/play`, milestone 11.1)

Google Play apps only (an Apple id is a 404). Everything is read from the daily tables that `PlayExtrasJob` (every 5 minutes, with `METADATA_ENABLED`) builds from the collector's `raw_play_extra` and from every `raw_play_details` row. The backend never calls Google.

| Endpoint | Returns |
|---|---|
| `GET /api/play/apps/{package}/installs?range=30d` | Daily installs (range lower bound and Google's precise count), `precise`, and install milestones |
| `GET /api/play/apps/{package}/status` | Latest status (pre-registration, early access, released, Play Pass, in-app purchase range, ads), `upcomingSince`, `launchedOn`, and the events PREREGISTER_OPENED / LAUNCHED / INSTALLS_MILESTONE |
| `GET /api/play/apps/{package}/similar` | Google's similar apps, with their best current rank |
| `GET /api/play/apps/{package}/developer-apps` | The developer's games, with their best current rank |
| `GET /api/play/apps/{package}/reviews?range=7d` | Daily review counts, score mix and developer replies, plus the latest texts; `language` says which sample it is |
| `GET /api/play/upcoming?country=ph&category=` | Games in pre-registration, and games launched in the last 30 days |
| `GET /api/play/suggest?country=ph&term=` | Search suggestions per day for a term, and the terms collected |
| `GET /api/play/apps/{package}/glance?country=` | At-a-glance facts (installs and their 7-day growth, rating and rating-count growth, version and update date, content rating, ads, in-app purchase range, badges) and the launch status (`upcomingSince`, `launchedOn`, best rank on launch day) |
| `GET /api/play/apps/{package}/ranks` | Current rank in every tracked Play chart (all countries), 7-day change, best in 30 days; `ranked` and `notRanked` |
| `GET /api/play/apps/{package}/listing-changes?range=1y` | Store listing changes (title, summary, icon, feature graphic, screenshots, video, description's first 300 characters), newest first |
| `GET /api/play/apps/{package}/compare` | This app and up to 8 similar apps: rank in this app's best chart, installs and growth, rating, update date, ads and purchases |
| `GET /api/play/apps/{package}/review-insights?range=30d` | Daily reviews, one-star mix before and after the last update, reply share and median reply time, top complaint and praise terms with up to 3 example reviews |
| `GET /api/play/developers/{id}?sort=newest\|rank\|installs&filter=all\|charted\|new\|preregistration&limit=&app=` | A developer's games (by Google developer id or name): summary, website only (no contact or legal details), status, rank, installs, first seen |
| `GET /api/play/developers/{id}/ranks?range=30d` | Best rank per day of the developer's top 8 charted games |
| `GET` / `PUT /api/play/extras` | The extras' settings with their definitions and limits, and the request usage (last hour, last 24 h per job, failures, paused jobs). `PUT` takes a partial body; 400 with field errors (`extras.reviews.maxPages`) |

The Play events are computed at read time; the event engine and chart events are unchanged. On Google Play the Radar adds four reasons from these tables: JUST_LAUNCHED, INSTALLS_GROWING, SIMILAR_TO_HITS, REVIEWS_SURGE; Google's similar-app links also join Radar clusters. App Store results are unchanged.

### Access

`/api/manage/**` and `/api/admin/**` need the header `X-Admin-Key: <ADMIN_KEY>` when `ADMIN_KEY` is set. So do writes to `/api/watch/**`, `/api/radar/**`, `/api/play/**` `/api/alerts/**`; their `GET`s stay open. **With no `ADMIN_KEY` they are open** to anyone who can reach the API: set it before the server is public. Responses carry an `ETag`, so repeated requests between readings get `304 Not Modified`.

Event importance: 3 high (#1, Top 10/Top 5 crossings), 2 medium (entries, exits, big moves, rising), 1 low (ordinary moves, new best rank), 0 none (first observed).

## Rules (application.yml → `apptracker.events`, editable in Settings)

The defaults come from `application.yml`. The Settings menu can override the tiers (3, 5, 10, 20), big move, the rising rule and the new-best delay; they are stored in the `setting` table (`event_rules`) and apply within 15 seconds, without a restart.

| Setting | Default | Meaning |
|---|---|---|
| `display-depth` | 25 | Chart size shown; entering/leaving it = NEW_ENTRY / LEFT_CHART |
| `tiers` | 10, 5 | Lines that produce "entered/left the Top N" |
| `big-move-places` | 5 | One-step move that counts as a big move |
| `rising-hours` / `rising-gain-percent` / `rising-min-net-places` | 24 / 50 / 10 | Rising = over the last 24 hours, at least half of the readings are gains and 10 places net. Measured on the readings' real times, so it means the same at any interval, including right after the interval changes: 24 readings when hourly, 6 when every 4 hours |
| `new-best-after-days` | 7 | No "new best" during the first week of a chart |
| `gap-factor` | 3 | A step longer than 3 intervals is flagged as a gap |

New rules apply to new readings. To apply them to the past too, recompute (Settings → Event rules, or `POST /api/manage/actions/rebuild-events`).

## Database user

The backend runs as `app_backend`: it reads everything and writes only its own tables (details, ratings, events, app states, tier intervals, `snapshot.processed_at`). It cannot change the rankings or the collector's history, and cannot create or drop tables. For the Settings menu it can also add countries, tracking rows and tracking countries, and flip their switches (`db/management.sql`), but never delete them. For the watchlist it can add and change watches and alert rules, never delete them (`db/watchlist.sql`). Its tables are created separately by the admin (`db/schema.sql`, `db/management.sql`, `db/watchlist.sql`).

## Tests

```bash
mvn verify
```

Unit tests cover the event engine (baseline, the functional spec's worked example, #12 → #1, new entry vs re-entry, exits with and without a new rank, gaps, rising, new best, tier intervals), the Lookup parser, the Google Play details parser (and that Apple's content hashes are unchanged), the store helpers, the API helpers, and the editable event rules (validation, defaults, merging a saved row), and the Google Play extras (parsers, the Play events, settings validation, pauses, the four Play Radar reasons and that App Store Radar results are unchanged).

The migration tests (`*MigrationTest`) run only with `TEST_JDBC_URL` set (e.g. `jdbc:postgresql://localhost:5432/apptracker_test?user=...&password=...`) on a database with every script applied, `collector/db/play.sql` included; they roll back.
