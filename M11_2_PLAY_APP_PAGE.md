# Milestone 11.2: Google Play app page

The owner requested this on 2026-12-01. Read `CLAUDE.md`, `docs/M11_PLAY_STORE.md` and `docs/M11_1_PLAY_EXTRAS.md` first.

**Google Play only.** This changes the app page **only for Play apps, in the Google Play part** of the site. **The App Store app page and everything on the App Store side stay exactly as they are,** and a test proves it.

**Prerequisites:**
- **Milestone 11** (Play charts and details) for items 1–4 and 8.
- **Milestone 11.1** for the rest: status and installs history; similar apps (item 5); review text (item 6); pre-registration (item 7); developer catalogues (item 8).
- **When an extra is switched off or has no data yet,** its panel shows a short empty state ("Turn on Similar apps in Settings → Play extras") instead of disappearing silently.

**The ranking graph stays the centre of the page**, as agreed for the App Details page. New panels go below it, and the graph's markers stay few and faint.

## 1. Items

### 1. At-a-glance bar (under the header)
One line of facts, each shown only when known:
- installs (bucket, plus 7-day growth when installs are precise, M11.1 §0);
- ★ rating, rating count, and its 7-day growth;
- updated N days ago, version;
- Contains ads, In-app purchases (price range);
- content rating;
- badges: Editors' Choice, Play Pass, Early access, Pre-registration.

### 2. Where it ranks
- **A table of the app's current rank in every tracked Play chart:** category × chart type × country, with the 7-day change and the best rank in 30 days.
- **Sorting:** best rank first. Rows link to that chart.
- **Not ranked:** charts where the app isn't ranked are hidden; a link shows them.
- **Data:** existing rankings (no new collection).

### 3. Versions and "What's new" on the ranking graph
- **A version line:** each version change is a faint vertical line, labelled with the version.
- **Hover/tap** shows the date and `recentChanges` (release notes).
- **Storage:** store `recentChanges` with each new version in the Play details processing (the M11 parser), if it isn't already kept.

### 4. Store listing changes (ASO history)
- **What is detected:** changes in title, summary (short description), icon, header image, screenshots (count or addresses), video and description (a hash only, with a short diff of the first 300 characters).
- **How:** compared between consecutive processed Play details.
- **Storage:** a backend-owned table `play_listing_change(app_id, country, changed_at, field, old_value, new_value)`. For images, store **addresses only**, never the images.
- **Timeline panel:** newest first. Icon and screenshot changes show small before/after thumbnails, loaded from Google's image addresses.
- **On the ranking graph:** a small marker for title and icon changes only (they're the ones that move ranks), at most 6 visible.

### 5. Compare with similar apps
- **The table:** this app plus up to 8 similar apps (M11.1 `play_similar`).
- **Columns:** rank in the shared chart and its 7-day change; installs and growth; rating and rating growth; last update; ads; in-app purchase range.
- **This app's row** is highlighted. Each row links to that app's page (inside the Google Play part).
- **Similar apps never charted** still show their installs and rating from details, if fetched.

### 6. What players say (review insights)
- **New reviews per day:** a small bar chart over 30 days.
- **Rating mix since the last update vs before it,** e.g. "since v2.4: 18% one-star, up from 9%".
- **Developer replies:** the share of reviews answered, and the median time to reply.
- **Top complaints and top praise:** the most frequent words and two-word phrases in 1–2★ and 4–5★ reviews over the last 30 days, with counts. Clicking one shows 3 example reviews.
  - Reuse M10's `Words` helper if it exists (tokenising, stop words, English and Filipino); otherwise add a small pure helper.
  - No AI, no external service.
- **Data:** M11.1 `play_review_day` and `play_review_text` (no reviewer identity).

### 7. Launch status (pre-registration games)
- **Before launch:** "Pre-registration open since 12 Oct (50 days)".
- **After launch:** "Launched 3 days ago · #18 in Casino on day 1".
- **Data:** M11.1 `play_app_status_day`, plus rankings.

### 8. Developer's games (owner's request)
- **On the app page,** a "Developer's games" panel:
  - **Summary line:** "12 games · 3 in tracked charts · newest: *Name* (5 days ago)".
  - **One row per game:** icon, name, category, release date; status (New ≤ 30 days, Pre-registration, Not in charts); best current rank in tracked charts and its 7-day change; installs; rating.
  - **Sort:** Newest (default), Best rank, Most installs.
  - **Highlights** for new releases and pre-registrations.
  - **The current app** is marked and listed first.
  - The first 8 games are shown, with "See all" linking to the developer page.
- **A developer page** (`/google-play/developers/{developerId}`), new:
  - **Header:** developer name, website (no contact or legal details, per M11.1 §6), number of games, and when first seen by the tracker.
  - **Portfolio table:** the panel's columns plus `first_seen_at`, with filters (In charts / New / Pre-registration).
  - **A small rank chart** of the developer's games currently in tracked charts (best rank per day, top 8 games, reusing the bump chart style). It shows how the developer's portfolio performs over time.
  - **Release timeline:** releases and pre-registrations by month.
- **Links to the developer page:** the developer's name on the app page, search results, and Radar/watchlist rows (Google Play part only) link to it.
- **Data:**
  - M11.1 `play_developer_app` (the full catalogue, including uncharted games);
  - details for games without any: queued through M11.1's existing jobs and budget, Top-priority for developers of apps in the Top 25;
  - rankings.
- **If M9 is built:** a follow button on the developer page is **out of scope here.** Note it in `CLAUDE.md` as a possible later addition ("follow a developer").

## 2. Page order (Google Play app page)

```
Header: icon · name · developer (link → developer page) · "Google Play" mark · "Open in Google Play"
1  At-a-glance bar
   Current rank + ranking graph (as today, plus version lines 3 and listing markers 4)
2  Where it ranks
   Key changes (as today) · Installs (M11.1) · 7 Launch status (when relevant)
5  Compare with similar apps
8  Developer's games
6  What players say
4  Listing changes timeline
   About (as today)
```

On mobile, keep the same order; the tables scroll sideways inside their panels.

## 3. Backend (package `com.apptracker.play`, additive only)

| Endpoint | Returns |
|---|---|
| `GET /api/play/apps/{packageName}/glance` | Everything for item 1 in one call |
| `GET /api/play/apps/{packageName}/ranks` | Item 2: current rank in every tracked Play chart, 7-day change, best in 30 days |
| `GET /api/play/apps/{packageName}/versions?range=` | Item 3: versions with dates and release notes |
| `GET /api/play/apps/{packageName}/listing-changes?range=` | Item 4 |
| `GET /api/play/apps/{packageName}/compare` | Item 5: this app + similar apps with the columns above |
| `GET /api/play/apps/{packageName}/review-insights?range=30d` | Item 6: daily counts, mix before/after the last update, reply stats, top complaint/praise terms with example review ids |
| `GET /api/play/developers/{developerId}` | Item 8: developer header + portfolio (filters, sort) |
| `GET /api/play/developers/{developerId}/ranks?range=` | Item 8: best rank per day for the developer's charted games |

- **Item 7** uses M11.1's `/status`, and the developer panel on the app page reuses `/developers/{id}` with `limit=8`.
- **Pure helpers, unit tested:**
  - listing-change detection;
  - mix before/after an update;
  - reply statistics;
  - term counting;
  - portfolio sorting and status rules (New / Pre-registration / Not in charts).
- **Storage:** `play_listing_change` goes in `collector/db/play_app_page.sql`.
  - Plain SQL, safe to re-run, **no DELETE grants**.
  - Test it on a copy, and back up before the real database.
  - Add it to `DEPLOY.md` and `CLAUDE.md` section 8.
- **No change** to existing endpoints, or to any Apple data or response.

## 4. Frontend (Google Play part only)

- **Branching:** the app page renders the new panels **only when `useStore() === 'play'`**. Branch at the page level (e.g. `PlayAppPanels`); never add Play checks inside shared App Store components.
- **New reusable components:**
  - `GlanceBar`, `RankMatrix`, `CompareTable`, `ReviewInsights`, `ListingTimeline`, `LaunchStatus`;
  - `DeveloperGames` (panel), plus `DeveloperPage` (lazy route `/google-play/developers/:developerId`).
- **The ranking graph** gets optional `versions` and `listingMarkers` props, used only by the Play page, with the same marker limits and styling rules.
- **Reads** go through `useResource` with new resources; URLs only in `src/api/*`; pure logic in `domain/playAppPage.ts`.
- **i18n:**
  - every text in `en.json` and `ar.json`, with full Arabic plurals ("N games", "N days", "N reviews");
  - review text and terms get `dir="auto"`;
  - numbers and money are formatted per language.
- **Fake API:** extend `mock/` with Play data for every new panel and the developer page.

## 5. Tests (owner's rule: light; unit tests + SQL test; no live Google calls)

- **Backend:** each pure helper above; the `/compare` and developer portfolio assembly on fixtures.
- **SQL:** `play_app_page.sql` runs twice; there is no DELETE grant.
- **Frontend:**
  - `domain/playAppPage.test.ts`;
  - **a test that the App Store app page renders none of the new panels**;
  - the i18n key test.

## 6. Build order (stop for the owner's review after each)

1. **Plan:** a short plan; add a Milestone 11.2 item in `CLAUDE.md` section 10 pointing to this file. Wait for approval.
2. **Items 1, 2, 3:** at-a-glance, where it ranks, versions on the graph.
3. **Item 8:** the developer's games panel and developer page.
4. **Items 4 and 7:** listing changes, launch status.
5. **Items 5 and 6:** compare with similar apps, review insights.

When done, update the READMEs and `CLAUDE.md` (sections 3, 5, 7, 8 and 10).
