# CineBase – Project & Engineering Handoff

> **Status on 24 December 2026:** This is `ios-ipad-and-apple-tv`, the branch of the iPhone, iPad and Apple TV app. **Work on the app is paused until the owner asks**; it will be built by hand on a Mac. The Android apps are on `android-app` and `tv-and-android-app`. The app branches are kept separate on purpose.
>
> **Read `handoff.md` on `all-ui-fixes` first** (section 0: where everything stands, what is open, what the owner wants). The app talks to https://cinebase-ui.vercel.app, which runs from `all-ui-fixes`. The copies of `routes/` and `services/` on this branch are older and not what the app gets.
>
> **Not merged:** `all-ui-fixes` has more than ten commits that this branch lacks. They only change the website and server. A trial merge conflicts in `handoff.md`, `middleware/rate-limits.js`, `routes/api-v1.js` and `routes/auth.js`.

---

## 1. Tech Stack & Runtime
- **Backend:** Node.js (`22.x`), Express `^5.3.0`, EJS `^7.0.2`, Helmet `^8.3.0`, `express-session` + custom SQL session store ([services/session-store.js](services/session-store.js)), `bcryptjs`, `express-rate-limit`.
- **Database ([db.js](db.js)):** Dual backend:
  - **Turso (`@libsql/client/web`)** in serverless/Vercel when `TURSO_DATABASE_URL` + `TURSO_AUTH_TOKEN` are set (with transient fetch retry).
  - **Node built-in `node:sqlite` (`DatabaseSync`)** locally in `DATA_DIR=./data/cinebase.db` (`WAL`, foreign keys enabled).
- **Frontend:** Server-rendered EJS views (`views/site/*`, `views/*.ejs`) + vanilla JS ([public/js/site.js](public/js/site.js)) + custom CSS ([public/css/site.css](public/css/site.css)) + Artplayer / HLS.js for direct stream playback + iframe mirror fallback.
- **Hosting:** Vercel (`vercel.json`) & standard Node (`render.yaml`, `npm start`).

---

## 2. Environment Variables (`.env.example` + active additions)
| Variable | Purpose |
| --- | --- |
| `PORT` | Server port (default `3000`) |
| `NODE_ENV` | `development` / `production` (controls secure cookies & `7d` static `maxAge`) |
| `SESSION_SECRET` | Express session signing secret |
| `ADMIN_USERNAME` / `ADMIN_PASSWORD` | Initial admin seed credentials (`admin` / `admin123` default) |
| `TURSO_DATABASE_URL` / `TURSO_AUTH_TOKEN` | Hosted libSQL/Turso DB (falls back to `DATA_DIR`) |
| `TMDB_API_KEY` | Enables TMDB home rows, discover, search, trailers, cast & `/person/:id` |
| `OMDB_API_KEY` | Used by `scripts/import-omdb.js` |
| `PLEX_URL` / `PLEX_TOKEN` | Optional Plex server integration + `/media/plex-art` proxy |
| `KARI_API_URL` | **The stream source in use** for films, shows and anime. The working version of its code is on `all-ui-fixes` |
| `STREAM_API_URL` | Optional, not needed with Kari. Comma-separated Stremio-compatible addons used by `services/media-streams.js` |
| `ANIVEXA_URL` / `ANIME_API_URL` | Optional, not needed with Kari. Anime HLS APIs (`services/anivexa.js`) |
| `VIDSRC_DOMAINS` / `VIDSRC_SANDBOX` / `VIDY` | Fallback iframe player mirrors (`services/vidsrc.js`) |

---

## 3. Database Schema (`db.js`)
- `users`: `id`, `name`, `username`, `email`, `password` (bcrypt), `role` (`admin`|`user`), `created_at`
- `titles`: Local CineBase catalog (`title`, `type`, `genre`, `language`, `release_year`, `director`, `cast_members`, `seasons`, `duration_min`, `rating`, `platform`, `status`, `synopsis`, `poster_url`, `backdrop_url`, `trailer_key`, `imdb_id`, `tmdb_id`, `anilist_id`, `plex_rating_key`, `tmdb_checked_at`)
- `sessions`: `sid`, `sess`, `expires`
- `profiles`: Per-account Netflix-style profiles (`user_id`, `name`, `avatar`, `is_kids`, `pin` bcrypt hash, `created_at`) — max 6 profiles, Kids mode lock requires ≥1 PIN-locked adult profile
- `watchlists`: Per-profile saved titles (`profile_id`, `user_id`, `media_type`, `media_id`, `title`, `poster_url`, `release_year`, `rating`, `href`)
- `watch_history`: Per-profile resume progress (`profile_id`, `media_type`, `media_id`, `season`, `episode`, `progress_seconds`, `duration_seconds`, `updated_at`)
- `lists` / `list_items`: Lists people make on Discover (`profile_id`, `name`, `description`, `is_public`; items hold `media_type`, `media_id`, `title`, `poster_url`, `href`, `position`)
- `ready_lists`: What each ready-made list held when it was last put together (cache for `services/lists.js`)
- `parties` / `party_members`: Watch parties: where each one is, and who is in it (`code`, `path`, `season`, `episode`, `pos`, `playing`, `at`, `rev`; times in milliseconds)
- `followed_people`: Per-profile actor/staff follows (`profile_id`, `source` `'tmdb'|'anime'`, `person_id`, `name`, `photo`, `href`, `notify_enabled`, `last_known_work_id`, `last_known_work_title`, `last_known_work_date`, `last_checked_at`)
- `person_notifications`: New release alerts for followed cast/crew (`profile_id`, `source`, `person_id`, `person_name`, `media_type`, `media_id`, `work_title`, `poster_url`, `release_date`, `href`, `is_read`)

---

## 4. Architecture & Key Routes / Services
- **Native App API & Pairing:** `routes/api-v1.js` (`/api/v1`), `routes/pair.js`, `services/catalog.js`, `services/library.js`, `services/people.js`, `services/tokens.js`, `services/hls-proxy.js`, `middleware/rate-limits.js`. Check it with `scripts/verify-api-v1.js` (44 checks).
- **Auth & Middleware (`middleware/auth.js`, `routes/auth.js`):**
  - `requireUser`, `requireAdmin`, `safeNext` (blocks open redirects), `loginLimiter` (10 failed logins / 15m).
  - Session regeneration on login + `?whosWatching=1` prompt.
- **Profiles, Watchlist, History, Follows & Notifications (`routes/profiles.js`):**
  - Profile CRUD + PIN switch (`POST /api/profiles/:id/switch`, protected by `pinLimiter` 15 failures / 10m).
  - Watchlist & History APIs (`/api/watchlist*`, `/api/history*`) with `safeInternalHref` & `safeMediaUrl` URL validation.
  - Follow & Release Notification backend (UI bell/feed planned next):
    - `GET /api/people/following`
    - `POST /api/people/follow` (snapshots newest credit baseline)
    - `PATCH /api/people/follow/:source/:personId/notify`
    - `GET /api/notifications` (`?sync=1`), `POST /api/notifications/sync`, `POST /api/notifications/read`, `DELETE /api/notifications/:id`
- **Browsing (`routes/catalogue.js`, mounted before `site.js`):**
  - Home `/`, Movies `/movies`, Shows `/series` (`?partial=grid|page|count`), Calendar `/calendar` + `/calendar/day/:date` (movies, shows and anime; `/anime/schedule` stays anime-only).
  - `/rows?keys=` returns the rows that load on scroll: `home:*`, `prov:movie|tv`, `because`, `picks`, `themes:movie|tv`, `items:prov:<media>:<id>`, `items:because:<media>:<id>`. "Because you watched" and "Top Picks" come from `services/recommend.js` (history, then My List).
  - `/discover` and `/browse` redirect to the pages above. `/browse?source=plex` still lists Plex titles.
- **Discover (`routes/lists.js`, `services/lists.js`):** `/lists`, `/lists/:id`, `/lists/cards?ids=` and the JSON API `/api/lists*`. Ready-made lists are defined in `services/lists.js`; private lists answer 404 to other profiles, and kids profiles see only children's lists and their own.
- **Continue Watching:** `DELETE /api/history?href=|all=1` and `POST /api/history/restore` (undo). Editing lives in `pages.js`; the row is `_continue.ejs`.
- **Public Streaming & Catalog (`routes/site.js`, `views/site/*`):**
  - `/categories`, `/search`, `/suggest`, `/watchlist`, `/history`, `/preview/:media/:id`, `/episodes/:tvId/:season`, `/episodes/anime/:id/:chunk`.
  - Title pages (`detail.ejs`): `/m/:id` (TMDB movie), `/tv/:id` (TMDB series), `/a/:id` (AniList anime), `/t/:id` (local DB title). Information, episodes and cast only; no player.
  - Player page (`watch.ejs`): `/watch/m/:id`, `/watch/tv/:id/:season/:episode`, `/watch/a/:id/:episode`, `/watch/t/:id`. Old `#watch` links redirect there.
  - `/preview/:media/:id` returns a title's wide picture for the Continue Watching pop-up.
  - Cast / VA / Staff pages: `/person/:id` (TMDB) & `/person/anime/:id` (AniList) with formatted bios, Known For, Frequent Collaborators, Filmography (`Acting`, `Production`, `Crew`, `Appearances`, sorting, expand-only `Show all`, `Upcoming` white pills), Films, TV Shows, Collections, and optimistic Follow button.
  - Direct stream endpoints: `GET /api/media/watch`, `GET /api/anime/watch/:anilistId/:ep`, and `GET /api/anime/proxy` (SSRF-hardened HLS/FlixCloud decrypt/VTT proxy with `isSafeProxyUrl`, manual redirect validation, and 50MB cap).
- **External API Services:**
  - `services/tmdb.js`: Cached TMDB calls + `personPage(id)` (excludes talk/reality/self from Known For, computes Frequent Collaborators & Collections, marks `upcoming`).
  - `services/anilist.js`: GraphQL client with `cached()` + `staleCache` fallback + in-flight dedupe + `429` `Retry-After` backoff; `staffPage(id)` batches collaborator `Media` lookups into **1** aliased GraphQL query and normalizes multi-line Markdown bio links.
  - `services/media-streams.js`: Races configured `STREAM_API_URL` Stremio addons via `Promise.any` + aborts losers + 5-min TTL cache & in-flight dedupe.
  - `services/anivexa.js`: Races `ANIME_API_URL` + top 4 Anivexa servers via `Promise.any` + 5-min TTL cache & in-flight dedupe + `wakeUp()`.

---

## 5. Recent UI, Performance & Security Decisions
- **Performance:**
  - `server.js` skips the 3 sequential user/profile DB queries on high-frequency media/stream/proxy endpoints (`LIGHT_ENDPOINTS_RE`), parallelizes `users` + `profiles` queries on page loads, and caches static assets (`7d` prod / `1h` dev).
  - TMDB calls use stale-while-revalidate with in-flight dedupe. Home sends the first rows and the rest load from `/rows` on scroll. CSS/JS carry `?v=<asset version>` (`services/asset-version.js`) and are cached for a year.
  - `db.js` skips table creation when `SCHEMA_VERSION` matches: **raise it whenever `init()` changes**.
  - `/api/anime/proxy` caches buffered video segments (`private, max-age=300`); poster cards use `loading="lazy" decoding="async"`.
  - Avoided `content-visibility: auto` on `.row` / `.person-sect` so pill glows, hover pop-outs, and tab overshoot animations are never clipped. Tried again for rows far below the screen: 0.1 s less at the start on a slow phone, more work while scrolling, so left out.
  - Never write `body:has(...)` or `html:has(...)`: browsers then restyle the whole page after every small change. The player page is marked with `body.is-watch` instead (`bodyClass` in `_head.ejs`).
  - Endless animations only move or fade things (`transform`, `opacity`). The slideshow's bar used `clip-path` and alone kept a slow phone about 30% busy.
  - Posters: phones with a 3x screen get twice the shown size (`sizes` in `_poster.ejs`). Slideshow and title pictures go by the screen's height on upright screens, because they are cropped there.
- **Screen sizes:**
  - Phones up to 600px, tablets up to 860px (menu at the bottom), desktop above. Section 14 of `cinejoy.css` holds the shared rules, `pages.css` those of its own pages.
  - A phone on its side (`max-height: 500px` and landscape): the menu moves into the header and the slideshow and title page become compact.
  - From 2300px everything grows with `zoom: var(--z)` (1.2, from 3000px 1.75). Something placed with `position: fixed` from script has to divide by `--z`, as the pop-up in `cards.js` does.
  - `pointer: coarse` gives small links a larger tap area and fields 16px text (iPhones zoom in below that).
- **Look:**
  - Styles load in this order: `site.css`, `anime.css`, `cinejoy.css` (tokens, themes, header, slideshow, cards), `pages.css` (title, player, lists), `christmas.css` (only while Christmas mode is on).
  - Scripts: `boot.js` applies the saved theme before first paint, `cinejoy.js` runs the artwork background and header, `cards.js` the slideshow and the Continue Watching pop-up, `browse.js` the filters, `pages.js` title pages, player page, lists and history editing, `party.js` watch parties, `site.js` what every page shares, `player.js` the player engines (player page only).
  - Page changes cross-fade and the menu pill glides to the new item (`@view-transition`). The browser takes its picture at the first paint, so `_head.ejs` holds that back until `#cj-menu-end` is there (`rel="expect"`) and `boot.js` places the pill on `pagereveal`. Anything wider than the screen makes phones cancel the animation.
  - A theme sets `--hue`, `--cj-accent` and `--cj-bg`. Midnight shows the artwork's own colours; the other four recolour it.
  - Christmas mode: admins switch it for the whole site in `/settings` (`app_settings` table); each viewer can turn the effects off for their device.
- **Watch party (`routes/party.js`, `services/party.js`, `public/js/party.js`):**
  - Serverless hosting has no lasting connections, so a party is one row in `parties` that every viewer reads every 2 seconds through `POST /api/party/:code/sync`. The same call carries what the viewer did. An action holds the whole state (position, playing), so the last one wins.
  - `/party/:code` is the invite link; `/watch/...?party=<code>` joins and `?party=new` starts one. Unused parties are deleted after a day.
  - Only two players take commands: P-Stream (`postMessage` with `{ type: 'pstream', command, value }`, see e.pee.st/docs) and our Artplayer. Vidy and the others do not, so joining moves the viewer to Server 1 for that visit. `window.cbPlayer` in `player.js` is the only connection between the player and `party.js`.
  - `engaged` in `party.js` means the player has caught up with the party. Only then does a change in it count as the viewer's doing; players start, pause and jump by themselves while loading.
  - After an episode change the clock waits (`at` is empty) until everyone has loaded, at most 12 seconds once somebody has.
  - P-Stream checks that a person is watching and sometimes refuses to start. Never retry that automatically: the viewer gets "Try again" and "Use Artplayer".
- **Mobile UI:**
  - Who's Watching & PIN lock uses `interactive-widget=resizes-content`, frozen `.ww-container` (`lockPinContainer`), debounced `resize` (`>= 48px`), `preventScroll` focus, and post-PIN full-screen center completion animation.
  - Known For / Collaborators carousels hide left/right edge arrows dynamically (`at-start` / `at-end`).
- **Verification:** `scripts/verify-prod.js` runs 32 end-to-end HTTP/auth/DB/player/SSR assertions (`Passed: 32 Failed: 0`). Note that `npm start` / `verify-prod.js` expects `.env` loaded (`--env-file-if-exists=.env`).

---

## 6. Apple App (`apps/apple`)
SwiftUI, iOS/iPadOS/tvOS 18 or newer. Priority: iPad first, then iPhone; Apple TV only has to keep building. How to open, test and install it: [README](apps/apple/README.md). Every decision, fixed bug and test result: [LOG](apps/apple/LOG.md).

- **Tests:** for the app code of 24 December 2026, on iOS 27.3 simulators all 48 iPad tests passed, and on the iPhone 37 of 47 (the other ten, decoding and the watch party's own test, were not run there). All 11 screen tests also passed on a real iPad. `ScreenTests` walks through the screens, `PosterTests` covers what a poster can do. They run against `ci/server.sh`, which needs no keys.
- **GitHub Actions** tests on iOS 26. Jobs that find no free Mac are cancelled after 15 minutes and turn the run red; read which job failed before looking for a bug. iPhone and iPad last got a Mac there for `9453739`.
- **How a film starts** (24 December 2026; LOG, "How a film starts and keeps going"): the title's page asks for the links before Play is pressed (`Shared/Player/Ahead.swift`), the film starts in its own language, dead links are replaced at the same moment, and the player's menu has Sound and Quality. On the real iPad with the real Kari: 1.5 to 5 seconds. **That needs the server's quick source** from `all-ui-fixes` (commits `aba222b`, `3862e08`). It is live on cinebase-ui, which the app uses, since 24 December 2026. `main` and this branch's own server code do not have it.
- **Titles without a quick link:** the web player opens at once, and behind it the app asks all of Kari's sources (`?all=1`, half a minute) and loads a link. Then "App player is ready" appears. Streams whose host wants a Referer play straight from that host too (`withHeaders`), anime included. Both need the server code of `all-ui-fixes` from the night of 24 December 2026; with an older server the app behaves as before.
- **Look at changes with Reduce Transparency on as well.** The test iPad has it on: iPadOS then draws solid bands where simulators show soft edges.
- **Rows are built in steps** (`Turns`, `InTurns` in `iOS/UI/Cards.swift`): still pictures first, then two posters per frame. On an iPad Pro 11-inch (2nd generation) 1 to 4 of about 300 frames were late at 120 Hz; before, 7 to 44.
- **Lists keep their place** (`Grid.start` in `Shared/Core/Session.swift`): a page that reappears must not load again, or the scroll position is lost.
- **Download for friends:** branch `ipad-download` holds an unsigned `CineBase-ipad.ipa`, built from `551830b`. It has to be replaced by hand after app changes.

---

## 7. Known Problems on the Live Site
- **Solved on cinebase-ui: Anime Servers 2 to 11 and Artplayer failed.** `ANIVEXA_URL` and `STREAM_API_URL` are not missing: Kari replaces them. The website's Kari code had faults, fixed in `a7ff59a` on `all-ui-fixes` (section 4a of the `handoff.md` there). The owner has since played a title on cinebase-ui with Artplayer. The same works in this app since then.
- **`vidsrc.cc` is down** (error 522). It is in `DEFAULT_DOMAINS` in `services/vidsrc.js` and in `.env.example`.
- **2Embed may refuse to play** inside the sandbox the site puts around players. From reading its page, not tested.

---

## 8. Next Steps
1. **Real iPad:** listen to a film with sound for a while, also over AirPlay and in picture in picture. Every screen, the player and its menu were tested there on 24 December 2026, with a sample film; real films only for their first seconds.
2. **iOS 26:** test the newest app code on iPhone and iPad.
3. **If films stop playing in the app:** look for "Kari error" in the Vercel logs (a teammate has access), and at `/api/providers/health` signed in as an admin. Kari's free host sends 5 GB a month and is switched off after that: section 4a of the website's `handoff.md`.
4. **Merge `all-ui-fixes` into this branch** when wanted, and run both the API checks and the app's tests afterwards.
5. **Notification Bell / Feed UI (Web):** Surface `GET /api/notifications` (`unreadCount`), follow list (`GET /api/people/following`), and read/mute controls in `_head.ejs` / `site.js`.
