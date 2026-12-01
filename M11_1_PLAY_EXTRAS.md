# Milestone 11.1: Google Play extras

The owner requested this on 2026-12-01. Read `CLAUDE.md` and `docs/M11_PLAY_STORE.md` first.

**Prerequisite:** Milestone 11, steps 2–4 (Play charts collected; the Google Play part of the site working).

**Google Play only.** Everything here exists only for Play apps and only in the **Google Play part** of the website. **The App Store side stays exactly as it is:**
- no new App Store fields, jobs, pages, Radar signals or API changes;
- every Apple response, screen and test is unchanged.

Use the extra data `google-play-scraper` offers beyond charts and basic app details:

| # | Extra | Source in the library | Why it matters |
|---|---|---|---|
| 1 | **Pre-registration** (upcoming games) and launches | `app().preregister`, `earlyAccessEnabled` (`released` only displayed, see §0) | Upcoming launches, which Apple doesn't offer |
| 2 | **Precise installs** | `app().maxInstalls` (plus `minInstalls`, `installs`) | A real growth curve instead of ranges, if the field holds up |
| 3 | **Similar apps** | `similar()` | Google's own niche grouping: input for Radar clusters |
| 4 | **More from this developer** | `developer()` | A developer's new releases before they reach a chart |
| 5 | **Review activity** | `reviews()` | Daily review volume and rating mix: demand signals |
| 6 | **Search suggestions** | `suggest()` | What people search for: input for Radar words |
| 7 | **Business model & promotion** | `app()`: `offersIAP`, `IAPRange`, `adSupported`, `isAvailableInPlayPass` | How a niche makes money |

## 0. Verify before building (first step, then stop)

Extend `play:check` with `--details`:
- run `app()` on 5 apps from a live `ph` / `GAME_CASINO` chart;
- run `similar()`, `developer()`, `reviews()` (newest, 1 page) and `suggest('tongits')` once each;
- print the relevant fields and timings, and write nothing.

Report to the owner:
- Is `maxInstalls` a precise number (not equal to `minInstalls`), and does it change from day to day? If not, §2 stores ranges only.
- Is `preregister` set on known pre-registration games? Is `released` empty for them?
- Do any fields come back empty or differently shaped?

Then wait for the owner's go-ahead.

### Step 0 results (2026-12-01) and owner decisions

Run on the live `ph` / `GAME_CASINO` / `TOP_FREE` chart (`play:check --details --save play-check`; saves in the git-ignored `collector/play-check/`). Every call took 0.2–1.3 s.

| Finding | Decision |
|---|---|
| `maxInstalls` is precise on all 5 apps (e.g. "10,000,000+" → max 44,991,488). Unchanged over a few minutes; day-to-day change still to check (rerun with the same `--save`). | Build §2 installs as planned: it comes from the `app()` call M11 already makes, at no extra request. |
| `editorsChoice` is in the library's README but `google-play-scraper@10.1.4` never sets it. | **Dropped**: no column, no `EDITORS_CHOICE` event, no badge. Re-add only if a later library version provides it. |
| `released` is empty for some live, installable apps (version "VARY", e.g. soft launches with 900k installs). | `released` is stored and shown, but never used to detect a launch. |
| No `preregister: true` found in ~180 apps (search results and 12 big publishers' catalogues); Play search seems to leave pre-registration games out. | Built in step 2, marked **unverified** until checked with `--app` on package names the owner provides. The Upcoming page may stay empty if `similar()`/`developer()` don't surface such games. |
| `reviews()` is filtered by language: with `lang=en`, Tongits Go's newest 100 reviews span 16 days although it has 211k reviews. | Reviews are an **English sample**, labelled as such on screen; signals compare an app with itself. At the start of step 5, one `lang=tl` test call decides whether Tagalog becomes an on/off option in `play_extras`. |
| `IAPRange` is a text ("₱3.00 - ₱9,999.00 per item"), missing without IAP. `similar()` ~9 items and `developer()` ~10, basic shape. `suggest()` 5 terms. Personal fields (developer email/legal fields; reviewer `userName`, `userImage`, `url`) are present. | As specified; the parser reads `IAPRange` into min/max when it can and keeps the text. §6 stripping is required. |
| `reviews()` and `suggest()` POST a form: the client must send the form Content-Type with the User-Agent (fixed in `src/play/client.js`). | Done. |

## 1. Switches and request budget (dynamic, no code change to tune)

- **One stored setting, `play_extras` (JSON in `setting`),** read through a store like `RulesStore`:
  - an **on/off switch per extra** (1–7), **all off by default**;
  - each extra's refresh period;
  - its scope (which apps: Top 25 / Top 100 of tracked Play charts, followed apps, Radar candidates);
  - an **overall budget** of requests per hour (default 200).
- **Shown and edited in Settings, only in the Google Play part:** a new tab, "Play extras". It has a switch, scope and period per extra, the budget, and the current usage over the last 24 h.
  - The form is generated from the backend's list of extras: their parameters, defaults and limits, as in M10's rules editor.
  - Validation: 400 with field errors.
- **Priority in the collector: charts > app details (M11) > extras.**
  - Extras never delay a chart slot.
  - When the budget is used up, extras wait for the next hour.
- **On repeated failures for one extra** (3 in a row), that extra pauses for 6 h and shows a warning on the Status page. Charts are unaffected.

## 2. Data model: `collector/db/play_extras.sql`

Plain SQL, **safe to run again**, no Flyway, **no DELETE grants**.
- Test it on a copy, and back up before running it on the real database.
- Add it to `DEPLOY.md` and `CLAUDE.md` section 8.

**Raw responses:** one collector-owned, append-only table:
- `raw_play_extra(id, kind, app_id NULL, term NULL, country_code, collected_at, source, body, error, processed_at)`;
- `kind` ∈ `similar`, `developer`, `reviews`, `suggest`. Details (§1, 2, 7) keep using M11's `raw_play_details`.
- **Before storing, the collector strips personal data** (see §6). Storing a stripped body is the accepted exception to "exactly as received".

**Derived tables** (backend-owned, rebuilt from raw):

| Table | Holds |
|---|---|
| `play_app_status_day(app_id, country, day, preregister, early_access, released, play_pass, offers_iap, iap_range, ad_supported)` | Daily status, so launches and promotions can be dated |
| `play_installs_day(app_id, country, day, min_installs, max_installs, installs_text)` | Install history |
| `play_similar(app_id, similar_app_id, country, first_seen_at, last_seen_at)` | Google's similarity links; app rows are created for unknown similar apps |
| `play_developer_app(developer_id, app_id, country, first_seen_at, last_seen_at)` | A developer's catalogue, including apps never charted |
| `play_review_day(app_id, country, day, new_reviews, avg_score, score_1…score_5, dev_replies)` | Daily review activity (counts only) |
| `play_review_text(review_id, app_id, country, date, score, text, version, thumbs_up)` | Review text **without any user data**, kept 90 days. It is the one table where old rows may be pruned by the admin script (not by `app_backend`) |
| `play_suggest(term, country, day, suggestions text[])` | Search suggestions per term |

- `app_metadata_version` already gets `installs_min` (M11). Add `installs_max` here.
- **Grants:**
  - `app_collector` writes the raw table;
  - `app_backend` reads it and writes the derived tables, plus `UPDATE(processed_at)` on raw.
  - **No DELETE for either role.**

**Play-only app events** (not chart events: **the event engine stays untouched**). They are derived from the tables above and computed at read time, like M9's `NEW_VERSION`:
- `LAUNCHED`: `preregister` true → false, or `earlyAccessEnabled` true → false (never from `released`, see §0);
- `PREREGISTER_OPENED`: first seen with `preregister` true;
- `INSTALLS_MILESTONE`: `installs_text` crosses to a higher bucket ("100,000+" → "500,000+").

If M9 is built, these three join its alert rules **for Play apps only** ("All moves" preset + Custom).

## 3. Collector

- **One job per extra** in `src/play/extras/`, each:
  - picks its apps or terms from its scope;
  - respects its refresh period and the shared budget;
  - calls the library;
  - strips personal data;
  - stores the raw row.
- **Discovering pre-registration games** (there is no Play "pre-registration chart"):
  - apps found through `similar()` and `developer()` that are new are checked with `app()`;
  - apps with `preregister: true` are kept on a **watch list**, re-checked daily until launch, then weekly for 30 days.
- **`suggest()` terms:** active Radar themes and recent emerging words (if M10 exists), plus a configurable term list in `play_extras`.
- **Reviews:** per app in scope, fetch the newest page(s) since the last stored review date (stop at known review ids). Cap the number of pages per app per run.
- All failures end in the raw row's `error`, never in a crash.

## 4. Backend (package `com.apptracker.play`, Play only)

- **Pure parsers, unit tested:** details → status/installs; similar; developer; reviews → daily counts; suggest.
- **Processing:** each parser processes unprocessed raw rows on a schedule (every 5 min, like metadata) and sets `processed_at`.
- **Endpoints** (Play apps only; for an Apple app they return 404, and they're never called from the App Store part):

| Endpoint | Returns |
|---|---|
| `GET /api/play/apps/{packageName}/installs?range=` | Installs history (precise when available, else ranges) |
| `GET /api/play/apps/{packageName}/status` | Pre-registration, early access, launch date, Play Pass, IAP/ads |
| `GET /api/play/apps/{packageName}/similar` | Similar apps with their current ranks in tracked Play charts |
| `GET /api/play/apps/{packageName}/developer-apps` | The developer's other apps, newest first, with ranks if charted |
| `GET /api/play/apps/{packageName}/reviews?range=` | Daily review counts and rating mix; the latest review texts (no user data) |
| `GET /api/play/upcoming?country=&category=` | Pre-registration games, and games launched in the last 30 days |
| `GET /api/play/suggest?term=&country=` | Stored suggestions over time |
| `GET /api/play/extras` · `PUT` | The `play_extras` settings, plus the list of extras with parameter schemas and budget usage |

- **Protection:** writes like Settings (admin key when set); GETs open.
- **No change to any existing endpoint's shape or behaviour for Apple apps.**

## 5. Frontend (Google Play part only)

**Everything below renders only when the current part is Google Play** (`useStore() === 'play'`). App Store pages and components are not changed.

- **App page (Play apps), new panels:**
  - **Installs:** a line of precise installs, or a step chart of ranges, with milestone markers.
  - **Status badges:** Pre-registration, Early access, Play Pass, "Contains ads", "In-app purchases (₱x–₱y)".
  - **Similar apps:** with rank and change; links stay inside the Google Play part.
  - **More from this developer:** newest first; uncharted apps marked "Not in charts".
  - **Reviews:** daily new-review count, rating mix over time, the latest texts, labelled as a sample in the reviews' language (English).
- **New page "Upcoming"** in the Google Play part's menu:
  - pre-registration games and recent launches, filterable by country and category;
  - each row shows status, days since pre-registration opened or since launch, and current rank if charted.
- **Settings → "Play extras"** tab (§1), Google Play part only.
- **Status page (Google Play part):** extras budget usage and paused extras.
- **Radar (if M10 is built), Play signals only:**
  - Register these as signals that declare `stores: ['play']`:
    - `JUST_LAUNCHED`: launched within the period;
    - `INSTALLS_GROWING`: installs up by at least X% over 7 days;
    - `SIMILAR_TO_HITS`: listed as similar to at least 2 apps in the Top 25;
    - `REVIEWS_SURGE`: new reviews over 7 days ≥ 2× the previous 7 days.
  - **The App Store part's Radar must show exactly the same results as before.** Add a test for this.
  - `similar()` links also feed Play clusters, as an extra way to group followers.
- **i18n:** every text in `en.json` and `ar.json` with full Arabic plurals; installs and amounts are formatted per language.
- **Fake API:** extend `mock/` so every new panel, page and tab shows data in the Google Play part.

## 6. Privacy (must)

- **Never store** a developer's email, address, phone or legal name, or the legal fields `developerLegal*`. Keep the developer name, id and website only.
- **Reviews:** never store `userName`, `userImage`, the review `url`, or anything identifying the author. Keep the text, score, date, version, thumbs-up and whether the developer replied.
- **The collector strips these before storage,** so they never reach the database or the raw archive. A unit test checks the stripping on a fixture that contains them.

## 7. Tests (owner's rule: light; unit tests + SQL migration test; no live Google calls)

- **Collector:**
  - per-extra scheduling (budget, priority, pause after failures);
  - stripping of personal data;
  - review paging stopping at known ids.
  - Use fixtures saved with `play:check --details`.
- **Backend:**
  - each parser;
  - the three app events (`LAUNCHED`, `PREREGISTER_OPENED`, `INSTALLS_MILESTONE`);
  - `play_extras` validation;
  - the Radar's Play signals, and **the Apple Radar returning identical results**.
- **SQL:** `play_extras.sql` runs twice; the roles have no DELETE.
- **Frontend:**
  - domain tests for the new panels' logic;
  - a test that the App Store part renders none of the new panels;
  - the i18n key test.

## 8. Build order (stop for the owner's review after each)

1. **Verify (§0):** report and wait.
2. **Schema + collector:** `play_extras.sql`, the switches and budget, the jobs for **1, 2 and 7** (details-based: pre-registration, installs, business model).
3. **Backend + frontend for 1, 2, 7:** status and installs panels, the Upcoming page, the Play extras settings tab, the three app events.
4. **Similar + developer (3, 4):** jobs, parsers, panels.
5. **Reviews + suggest (5, 6):** jobs, parsers, the reviews panel.
6. **Radar Play signals** (if M10 is built), and M9 alert types (if M9 is built).

When done, update the READMEs, `DEPLOY.md` and `CLAUDE.md` (sections 3, 5, 6, 7, 8 and 10).
