# Rankline: web app

The dashboard and app pages of the App Store ranking tracker. It reads only from the backend API and is deployed on its own.

**Stack:** React 19 · TypeScript · Vite · Redux Toolkit + Redux Saga · React Router · i18next (English, Arabic) · Tailwind CSS · Recharts.

## Screens

The site has **two independent parts**, one per store (Milestone 11): `/app-store/...` and `/google-play/...`. Both have the same screens; a switch in the header moves between them. Nothing links an app or a chart across stores. `/` opens the part last visited, and addresses from before the two parts (`/charts/...`, `/apps/...`, `/watchlist`, `/radar`, `/search`, `/settings/...`) redirect to the App Store part (an `/apps/{package name}` address to Google Play). The routes below are relative to a part.

| Route | Screen |
|---|---|
| `/` | Overview of the selected chart: since your last visit, #1, biggest climber and drop, new in the Top 10, latest important moves, rising apps |
| `/charts/ph/7006/top-free` | Current ranking: Top 25 (or 100) with change since the previous reading and over the period, badges, 7-day trend, rating; noise filter; "over time" bump chart; apps that just left |
| `/charts/ph/7006/top-free/movers` | Climbers, fallers, new entries, left the chart, rising, tier changes |
| `/apps/{appId}?chart=…&range=7d` | App details (`appId` = Apple App ID or Google Play package name): identity, store, context, current rank, ranking history graph, key changes, time at the top, ratings, versions, about; Google Play apps also show their installs range, status badges (pre-registration, Play Pass, ads, in-app purchases) and launch date, and (M11.2) an at-a-glance bar, rank in every tracked chart, release notes and title/icon changes on the graph, launch status, installs over time, reviews, comparison with similar apps, the developer's games, review insights (complaint and praise terms) and the store listing changes |
| `/search?q=…` | The part's apps by name, developer, store id or bundle ID |
| `/watchlist` | My watchlist (shared by everyone): followed apps, a line per chart (rank, change over the period, 7-day trend, last key move, alert rule with its editor and a 7-day preview), followed charts (current #1, latest big moment) and followed developers; chart filter and period |
| `/alerts` | Alerts of the part's follows, newest first, grouped by hour; unread ones highlighted; filters chart, type, period (24H / 7D / 30D); "Load more"; "Mark all as seen". The bell in the header shows the unread count ("99+" above 99) |
| `/radar` | Radar: newcomers, rising from the bottom, emerging words (save as theme), possible new niches, seen abroad; each app with its reason chips, Follow and Dismiss. Country, categories, period (4D / 14D / last month, or a custom number of days from 1 to 90), hide known themes, show dismissed. A Themes tab manages the known themes |
| `/developers/{id}` | Google Play only: a developer's games (filters, sort, first seen), a rank chart of the charted games and releases by month |
| `/upcoming` | Google Play only: games in pre-registration and games launched in the last 30 days, per country |
| `/settings/tracking` · `countries` · `rules` · `status` | Settings of the part: what is tracked and how often, the store's country switches (names are shared), categories, event rules, and collection health with a one-line summary of the other store (asks for the admin key when the server requires one). Google Play adds `extras`: each extra's switch, period, scope and limits, and the hourly request budget; Status shows the extras' request usage and paused jobs |

The store, each part's chart and period (1H / 24H / 7D / 30D), the noise filter, the language and the theme are remembered in the browser. Every API read and write sends `?store=` (or a store id); only `src/api/*` builds the URLs.

## Develop

```bash
npm install
npm run dev:mock     # http://localhost:5173 with a fake API (mock/fixtures): no backend needed
npm run dev          # http://localhost:5173, /api proxied to http://localhost:8081 (API_PROXY_TARGET to change)
npm test             # unit tests
npm run build        # type-check and build to dist/
```

The fake API serves recorded responses in exactly the backend's shapes (10 days of simulated hourly data for Casino Top Free, Philippines). The Settings API, the watchlist and the Radar are faked in memory (`mock/mock-manage-api.ts`, `mock/mock-watch-api.ts`, `mock/mock-radar-api.ts`; the fake watchlist starts with a few watches, the fake Radar has one country so "abroad" shows its empty state): changes last until the dev server restarts. The Google Play part is a mirror of the same fixtures (`mock/mock-stores.ts`: package names `com.rankline.mock.app<id>`, categories 900004–900006), with its own settings, watches and dismissals.

`dev:mock` sets an environment variable the Unix way: on Windows, run it from Git Bash.

## Deploy

The image serves the built app with Nginx. The API address is set when the container starts, so the same image works with any backend.

```bash
docker build -t rankline-web .

# Option 1: Nginx forwards /api to the backend (same origin, no CORS setup)
docker run -p 3000:80 -e API_UPSTREAM=http://backend-host:8080 rankline-web

# Option 2: the browser calls the backend directly
docker run -p 3000:80 -e API_BASE_URL=https://api.example.com rankline-web
#   then allow this site in the backend: CORS_ORIGINS=https://your-site.example.com
```

`docker-compose.yml` in this folder does the same; the root `docker-compose.yml` runs it next to the backend (option 1).

Static hosting (S3, Netlify, any web server) also works: upload `dist/`, edit `dist/config.js` to set `apiBaseUrl`, and serve `index.html` for unknown paths.

## Structure

```
src/
├── api/            the only code that knows backend URLs: types (mirror of the API), fetch client, one function per endpoint
│                   (trackerApi.ts for reads, manageApi.ts for Settings reads and writes, watchApi.ts for the watchlist, radarApi.ts for the Radar);
│                   resources.ts lists every cached read and every write
├── app/            store (Redux Toolkit + saga middleware), typed hooks, routes
├── config/         runtime configuration (config.js)
├── domain/         pure rules: rank changes, tiers, chart keys, history summaries, which events matter,
│                   manage.ts (which charts get collected, previews, validation, collector health) and
│                   watch.ts (which watch a Follow button controls, watchlist filters) and
│                   radar.ts (reason chips, "not enough history", sorting, theme validation) and
│                   stores.ts (the two parts: slugs, path builders, store of an id / chart key, old-address redirects) (unit tested)
├── features/
│   ├── remote/       one cache for every API resource: slice + saga (fetching, de-duplication,
│   │                 refresh every 5 min and when the tab comes back) + useResource() hook
│   ├── manage/       saving (Settings, watchlist, Radar): slice + saga (call the API, then mark affected data stale) +
│   │                 useMutation() hook; a 401 opens the admin-key prompt on any page (key kept in sessionStorage)
│   ├── preferences/  language, theme, store, chart and period per store, noise filter, last visit; saga applies and saves them
│   ├── store/        useStore() (from the URL, else the part last visited), useStorePaths(), usePartPreferences(), useInStore()
│   └── charts/       which chart is selected in the part (URL → remembered → first with data)
├── i18n/           i18next setup, en/ar translations, locale-aware formatting
├── components/
│   ├── ui/           generic pieces: Panel, SegmentedControl, Select, Switch, Button, Field/TextInput/ToggleChip,
│   │                 Notice, RankDelta, RankTransition, badges, states
│   ├── app/          domain pieces: AppLabel, EventList, MoverList, Freshness, FollowButton / FollowMenu, StoreMark
│   ├── charts/       RankHistoryChart, BumpChart, Sparkline
│   └── layout/       AppShell, StoreSwitch, StorePart (part routes and redirects), ChartToolbar, AdminKeyDialog
└── pages/          one file per screen, composing the pieces above; settings/ holds the Settings menu
```

**Data flow:** a page calls `useResource('ranking', params)` → the hook dispatches `fetchRequested` → the remote saga calls `trackerApi.ranking(params)` unless a fresh copy is cached → the slice stores the result → the page re-renders. Adding an endpoint means adding one function to `api/trackerApi.ts`; it is then available to every page with full typing.

## Languages

- **Both from the start:** every visible text comes from `src/i18n/locales/en.json` and `ar.json`.
- **Completeness:** a test checks that both files have the same keys, that Arabic has all six plural forms, and that every key used in the code exists.
- **Right-to-left:** Arabic switches the page to right-to-left. Layout uses logical properties (start/end), so it mirrors automatically.
- **Charts stay left-to-right:** time still runs left to right in Arabic, the usual convention for data.
- **Numbers:** Arabic uses Western digits, so ranks read the same and line up in tables. Dates, relative times and country names come from the browser's built-in formatting in each language.
- **Adding a language:** add a locale file, add it to `i18n/index.ts`, and add a switch option.

## The App page's ranking graph

It is designed to be read in a few seconds:

- **The line:** one line in one colour, with #1 at the top.
- **The axis:** zoomed on the app's actual range; an app moving between #2 and #8 isn't flattened against a 1–100 scale.
- **Guides:** only Top 10 and Top 25.
- **Markers:** at most 8, for the moves that change the story (reached #1, entered or left the Top 10/5, entered or left the chart). Green means up, red means down.
- **Releases:** shown as faint vertical lines labelled with the version.
- **Breaks in the line:** mean there is no ranking for that period.
- **Summary:** a sentence above the graph states the trend ("Climbed from #82 to #2 over the last 7 days").
- **Table view:** the data is also available as a table, for screen readers.
