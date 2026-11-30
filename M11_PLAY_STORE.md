# Milestone 11: Google Play Store

The owner requested this on 2026-11-26. Read `CLAUDE.md` first (context, working agreements). Then read Milestones 9 and 10 as they stand in the repository: they may already be built.

**Goal:** track Google Play charts as a **second, separate part of the website**, next to the App Store part (§0).
- **What it reuses:** the same history, the same events, the same API, the same screens and the same Radar.
- **What it adds:** a second source in the collector and a "store" dimension in the data.
- **What must not change:**
  - **Apple tracking must keep working exactly as today.** Apple chart keys, URLs, API shapes and history stay valid.
  - **The event engine** is untouched: it works on ranks, whatever the store.

## 0. The site has two parts: App Store and Google Play

The owner decided this on 2026-11-26. The website is split into **two parts**, and the stores are **never mixed on a page**.

- **Store switch:**
  - A switch at the top of every page, **App Store | Google Play**, in the header next to the logo.
  - The chosen part is remembered in preferences. The default is App Store.
  - The accent colour or a label makes it clear which part you are in. Keep the existing palette; only a small store mark changes.
- **Every page exists in both parts and shows only that store's data:**
  - Overview, Ranking, Movers, App page and Search.
  - Watchlist and Alerts (M9), and the Radar (M10), if built.
  - Settings → Tracking and Settings → Status.
- **URLs carry the part as a prefix:**
  - `/app-store/...`, e.g. `/app-store/charts/ph/7006/top-free` and `/app-store/apps/123456789`;
  - `/google-play/...`, e.g. `/google-play/charts/ph/900006/top-free` and `/google-play/apps/com.example.game`.
  - **All existing URLs keep working:** `/charts/...`, `/apps/...`, `/search`, `/radar`… redirect to the `/app-store/...` equivalent.
- **Inside a part, everything works as today:** chart selection, periods, filters.
  - The chart menus only list that store's charts.
  - Switching parts keeps the page type (Ranking stays Ranking) and picks that store's remembered chart, or its first chart with data.
- **The two parts are independent** (owner decision, 2026-11-30). Nothing links an App Store app to a Google Play app, and no page shows the other store's data.
- **Shared between the parts:**
  - The list of country codes and names (not the on/off switch).
  - Radar themes.
  - Language and theme.
- **Per part:**
  - The country on/off switches (Settings → Countries): switching a country off in one part does not affect the other;
  - The event rules (Settings → Rules): tiers, big move, rising, new-best days;
  - The categories and tracking in Settings → Tracking (each part shows only its store's categories);
  - Settings → Status health;
  - Watchlist, alerts and their bell count;
  - Radar results and saved views.

## Decisions (owner can change them at plan review)

| Question | Decision |
|---|---|
| Data source | The open-source Node library **`google-play-scraper`** (facundoolano), self-hosted in the collector, **pinned to an exact version**. No paid service (Apify etc.). |
| Charts | Top Free, Top Paid, Top Grossing, by Play category and country. Depth up to 200. |
| Countries | The same `country` list (Play uses the same two-letter codes), with a **separate on/off switch per store** (`store_country`, §2). |
| Event rules | **Separate per store**: `setting.event_rules` stays Apple's, `setting.event_rules_play` is Play's (§5). |
| Categories | Play's game categories, **seeded switched off**. The owner switches on the ones wanted, e.g. `GAME_CASINO`, `GAME_CARD`, `GAME_BOARD` for `ph`. |
| Interval | The same per-tracking interval as Apple. |
| Same game on both stores | **Not built.** The stores stay independent (removed 2026-11-30). |

## Step 0 results (live check, 2026-11-30, `google-play-scraper@10.1.4`, from a desktop connection)

| Chart (`ph`) | Entries | Duplicates | Time |
|---|---|---|---|
| Top Free · Casino / Card / Board | 200 / 198 / 200 | 0 | 0.4–0.7 s |
| Grossing · Casino | 199 | 0 | 0.5 s |
| Top Paid · Casino / Card / Board | 1 / 19 / 40 | 0 | — |

- Charts are full (up to 200, unlike Apple's 100) and look like real PH charts (local Tongits/Pusoy titles, prices in PHP).
- **An empty chart makes the library throw** (seen on `us` Top Paid Casino), so an exception must end as FAILED.
- **Top Paid is nearly empty** for these categories; Top Free and Grossing are the useful charts.
- **List entries have no developer id**, only the developer's name; `summary` in the list is the full description in HTML. `app()` gives the developer id (sometimes a number, sometimes a name), a short summary (with HTML entities), release date as text ("Nov 16, 2018"), `updated` as epoch ms, version, installs range and `minInstalls`, score and exact ratings count.
- Still to check: 24-hour stability, and one call from the VPS (data-centre IPs are treated more harshly).

## 1. Risks to design for

- **Unofficial source.** The library reads Google Play's public pages, so Google can change them at any time.
  - Every failure must end as a FAILED reading: an exception, an empty list or a shape change.
  - It must never crash the collector or stop Apple collection.
  - Make shape changes obvious: validate the entries (see §3), and show per-store health on the Status page.
- **Rate limits and blocking.**
  - Play has its own throttle, separate from Apple: default 1 request every 2 s, plus jitter.
  - A failed Play chart retries after 15 minutes (Apple's 5 stays).
  - After repeated failures, Play backs off: after 3 consecutive failed slots for a chart, wait one full interval before trying again.
- **Terms of use.**
  - Keep the volume modest: the configured charts only, no crawling.
  - Send `USER_AGENT` where the library allows it.
  - Document in the README that this is unofficial and may be blocked.
- **Installs are ranges** ("1,000,000+"), not counts. Rating counts are exact.

## 2. Data model: `collector/db/play.sql`

Plain SQL run by the admin, **safe to run again**: `IF NOT EXISTS`, `ON CONFLICT DO NOTHING`, backfills that only touch rows still empty.
- Add it to the script list in `DEPLOY.md` and `CLAUDE.md` section 8.
- No Flyway.
- Test it on a copy first, and take a backup before running it on the real database.

### Store dimension
- `genre`:
  - add `store text NOT NULL DEFAULT 'apple' CHECK (store IN ('apple','play'))`;
  - add `code text` (Play's category code, e.g. `GAME_CASINO`; NULL for Apple).
  - **Play categories get integer IDs in a reserved range (900000+)**, so `genre.id`, every foreign key, `genreId` in the API and **chart keys keep their current form**. For example, `ph/900006/top-free` is a Play chart and `ph/7006/top-free` stays the Apple one.
  - `available_on_apple` keeps its meaning for Apple rows; for Play rows it is simply true.
  - Seed the Play game categories and `GAME` (all games), switched off. Map them in a `play_category` seed list in the same file:
    - GAME_ACTION, GAME_ADVENTURE, GAME_ARCADE, GAME_BOARD, GAME_CARD, GAME_CASINO, GAME_CASUAL, GAME_EDUCATIONAL, GAME_MUSIC, GAME_PUZZLE, GAME_RACING, GAME_ROLE_PLAYING, GAME_SIMULATION, GAME_SPORTS, GAME_STRATEGY, GAME_TRIVIA, GAME_WORD.
    - Add the non-game categories only if cheap.
- The Apple genre sync only marks **Apple** genres as gone from Apple; it never touches Play rows.
- **Countries per store:** a new table `store_country(store, country_code, enabled)` holds the switch of every store except Apple.
  - **Apple keeps using `country.enabled`**, exactly as today, so Apple collection and the deployed Settings page keep working unchanged.
  - Play rows are seeded switched off for every known country; a missing row means off.
  - `v_tracking_target` uses `country.enabled` for Apple genres and `store_country.enabled` for the others, and exposes `store`.
- `chart`: no new column. The store comes from its genre. Expose `store` in `v_chart`.
- `app`:
  - add `store text NOT NULL DEFAULT 'apple'` and `store_app_id text`;
  - backfill `store_app_id = apple_app_id` for existing rows;
  - make it `NOT NULL` with `UNIQUE (store, store_app_id)`.
  - `apple_app_id` stays for compatibility, filled for Apple apps and NULL for Play apps. Drop its NOT NULL; keep its UNIQUE.
  - Play's identity is the **package name** (`com.example.game`).
- `developer`: same pattern, `store` + `store_developer_id`; `apple_developer_id` stays for Apple.
  - Play chart lists give only the developer's **name**, so a Play developer's identity is its name. The id from `app()` is kept with the app details (step 3), not used as identity.
- `raw_reading.source`: `google-play-scraper@<version>` for Play.
  - `url`: a readable description of the request, e.g. `play:list?collection=TOP_FREE&category=GAME_CASINO&country=ph&num=200`.
  - `body`: the library's JSON output, as received.
- **Play app details:**
  - a new collector-owned, append-only table `raw_play_details(id, app_id, country_code, collected_at, source, body, error, processed_at)`;
  - the backend turns it into the existing `app_metadata_version` / `app_rating_daily` (see §5).
  - Add a nullable `installs_min bigint` to `app_metadata_version` (Play only).
- **Grants:**
  - `app_collector`: INSERT/UPDATE on the new columns and table, as for its existing history tables.
  - `app_backend`: SELECT, plus `UPDATE(processed_at)` on `raw_play_details`.
  - **No DELETE anywhere.**
  - Re-check the column-level grants that `management.sql` gives `app_backend` on `genre` (enabled).
- Update every view that exposes `apple_app_id` to also expose `store` and `store_app_id`.

## 3. Collector

- **New adapter `src/play/`:**
  - `list.js` calls the library (`collection`: TOP_FREE / TOP_PAID / GROSSING; `category` = genre code; `country`; `lang: 'en'`; `num` = depth) and returns the raw result.
  - `parse.js` normalises it into **the same entry shape the Apple parser produces**:
    - rank = position, 1-based;
    - store id = `appId`;
    - name, developer, developer id, icon, price/free, summary, store URL (`https://play.google.com/store/apps/details?id=…&gl=…`).
  - `details.js` calls `app()` for one package and returns the raw result.
- **The chart loop chooses the adapter by the chart's store.** Everything after parsing is shared: validation, `ingest`, listing versions, rankings.
- **Validation:** the same statuses.
  - INCOMPLETE if fewer than `MIN_ENTRIES` entries, or if entries miss an id or a title.
  - FAILED on an exception, with the error text saved.
  - Add one Play check: duplicate package names make the reading INCOMPLETE.
- **App details for Play (no lookup API):**
  - After a VALID Play reading, queue details for apps that have none yet, or none for 24 h if in the Top 25, or 7 days otherwise.
  - Fetch at the Play throttle and store them in `raw_play_details`.
  - Cap it, e.g. 100 detail requests per hour, so the charts always come first.
- **Health:** each store's failures are separate. A Play outage must never delay Apple slots.
- **Dependency:** add `google-play-scraper` with an exact version.
  - Note it in `collector/README.md`, with how to update it when Google changes something.
  - This is the first dependency besides `pg`, and it is justified.
- **CLI:**
  - `collect --store play` and `collect --store apple`;
  - `play:check`: fetch one chart, print entry count and the first 5 entries, write nothing. Use it as a canary.

## 4. Configuration and Settings

- **The rule for when a chart is collected is unchanged:** switches on country, genre, tracking and tracking_country.
- **Settings → Tracking:**
  - shows only the current part's categories;
  - "Add category" searches that store's list;
  - same save endpoint.
- **Settings → Status:**
  - shows the current part's health tiles (last reading, delayed charts, failures over 24 h) and charts;
  - a small line gives the other store's health, so a Play outage is visible from the App Store part.
- **Settings → Countries:** each part switches its own countries (Apple: `country.enabled`; Play: `store_country`). Adding a country adds it to the shared list; it starts switched off in Play.

## 5. Backend

- **Metadata:** add a Play path next to the Apple Lookup path.
  - A `PlayDetailsParser` (pure, unit tested) reads unprocessed `raw_play_details` rows.
  - It writes `app_metadata_version` (name, developer, description, version, updated date, released date, price, `installs_min`, icon) and `app_rating_daily` (score, ratings count).
  - It then sets `processed_at`.
  - Apple's Lookup is never called for Play apps.
  - Play's dates are text ("Jan 5, 2024", English because of `lang: 'en'`): parse them leniently; unparseable means null, not an error.
- **API (additive only):**
  - `Chart` gets `store`.
  - `AppCard` / app responses get `store`, `storeAppId` and `storeUrl`. `appleAppId` stays for Apple apps.
  - `GET /api/apps/{id}` accepts either an Apple numeric id or a Play package name. Package names contain dots and Apple ids are digits, so the two can't collide. Keep the existing path.
  - **A `store` parameter on every list-type endpoint:** `/api/charts?store=`, `/api/search?store=`, the Settings lists and status, the watchlist and alerts (M9), and the Radar (M10).
    - **The frontend always sends it.**
    - When it is missing, the default is `apple`, so old clients and URLs behave as today.
  - Chart-scoped and app-scoped endpoints need no parameter: the chart key or app id already implies the store.
- **Event rules per store:** `setting.event_rules` stays Apple's; `setting.event_rules_play` holds Play's (missing = the `application.yml` defaults). `RulesStore` reads by store; the event processor uses the rules of the chart's store. `EventEngine` is untouched (it already takes its rules as input). "Recompute events" runs per store, and M9's chart "big moments" use the largest tier of that store's rules.
- **Settings validation:** no change.
- **M9 watchlist / M10 Radar, if built:**
  - They work per chart, so Play works automatically.
  - Add `store` to their scope filters only where a filter exists.
  - Radar words and themes are store-independent.
  - "Seen abroad" stays within one store.

## 6. Frontend

- **API types:** add `store`, `storeAppId`, `storeUrl`.
  - Wherever the app page, links or `useResource` keys use `appleAppId`, switch to `storeAppId`. For Apple apps it is the same value.
- **The two parts (§0):**
  - a `store` value in preferences;
  - a `StoreSwitch` component in `AppShell`'s header;
  - routes nested under `/:store(app-store|google-play)/...`;
  - redirects from the old paths.
  - One hook, `useStore()`, gives the current store (from the URL, otherwise preferences) to every page, `useResource` call and link builder. **Never hard-code a store in a page.**
- **Per-part memory:** the remembered chart and period are kept **per store**.
- **Store mark:** a small reusable label "App Store" / "Google Play" with a neutral icon, used in the switch and the page titles.
  - **Do not use Apple's or Google's logos** (trademarks).
  - Rows inside a part don't need a badge, because everything there is from the same store.
- **App page:**
  - the store badge and an "Open in Google Play" / "Open in the App Store" link;
  - installs as a range ("1M+ installs") for Play apps;
  - the ratings chart works as is.
- **Settings:** per-part pages from §4. Countries and Rules are per part too, each with its own switches and values.
- **i18n:** every new text in `en.json` and `ar.json`, with full Arabic plurals. Store names stay in Latin script.
- **Fake API:** add Play charts, apps and Settings rows to `mock/` so every screen shows both stores.

## 7. Same game on both stores: removed

The owner decided on 2026-11-30 that the two stores stay independent. No `app_link` table, no suggestions, no "Also on Google Play" line.

## 8. Tests (owner's rule: light, unit tests + migration tests only; no live Google calls in tests)

- **Collector:**
  - `parse.js` on saved fixtures (a normal chart, an empty result, a shape change, duplicates);
  - the store routing;
  - Play's retry and back-off timing.
  - Save a real `list()` output once with `play:check` and keep it as a fixture.
- **Backend:**
  - `PlayDetailsParserTest` (dates, installs ranges, missing fields);
  - the `/api/apps/{id}` resolution for both id forms;
  - the event rules read per store.
- **`play.sql`:**
  - it runs twice;
  - existing Apple rows are backfilled and unchanged, and `v_tracking_target` returns the same Apple rows as before;
  - the unique constraints hold;
  - the collector can insert, the backend cannot delete.
- **Frontend:** the domain tests for store selection and badges; the i18n key test passes.

## 9. Build order (stop for review after each)

1. **Plan + spec update:** a short plan; add an item for this milestone in `CLAUDE.md` section 10 pointing to this file. Wait for approval.
2. **Schema + collector:**
   - write `play.sql`;
   - build the adapter, validation and details queue;
   - add `play:check`.
   - Run `play:check` for `ph` / `GAME_CASINO` live and report the entry count and timing.
   - Then enable one Play chart and show the first VALID snapshot.
3. **Backend:** the Play metadata path and the API additions; check that existing Apple responses are unchanged.
4. **Frontend:** the two parts (switch, prefixed routes, redirects, per-part memory), the app page, Settings and the mock, in both languages. Check that every old URL redirects correctly.

**Deploying:** run `play.sql`, then deploy the new collector and the new backend (the new backend reads the store columns, so `play.sql` comes first). A trigger in `play.sql` fills `store_app_id` / `store_developer_id` for Apple rows inserted with the Apple id only, so the old collector keeps working in between; stopping it during `play.sql` is still the safe order. Do not switch on a Play chart on the real database before the new backend is deployed: the old one would list Play categories among Apple's.

**Status (2026-11-30):** steps 0–4 built. Steps 0–3 checked on a throwaway database (see `CLAUDE.md` §10). Step 4 (frontend) checked with unit tests, type-check, build and the fake API (both parts, English and Arabic); not yet run against the real backend. Left for the owner: back up and run `play.sql` on the real database, deploy collector, backend and frontend together, then switch on a Play chart.

When done, update the READMEs, `DEPLOY.md` and `CLAUDE.md` (sections 2, 3, 5, 6, 7, 8, 9 and 10).
