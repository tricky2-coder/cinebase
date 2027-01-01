# CineBase – Project & Engineering Handoff

> **1 January 2027, TV app:** `tv-and-android-app` is merged into `main`. The website and server are `main`'s; the TV branch's own server copies were dropped. New: `GET /api/v1/kari` (where the Android apps ask Kari), a public `/download` page and `/download/tv` (redirects to the newest TV APK on GitHub Releases), the CB icon, and release signing for both Android apps (`apps/android/README.md`, Releasing).

> **Status on 29 December 2026:** `all-ui-fixes` (**`9494c6d`**), `kari-api` `main` (**`4120a5c`**), `android-app` (**`a436fa4`**), `tv-and-android-app` (**`945103b`**), and `ios-ipad-and-apple-tv` (**`abf6506`**) all include the 1080p/4K ranking & height fixes, Kari `/api/subtitles` + Artplayer Subtitles UI, backend-driven audio language switching, and quality pickers. `main` and `redirect-fix` remain at `4a30d17` until release after previewing `https://cinebase-ui.vercel.app`.
>
> **Workflow:** Website changes go to `all-ui-fixes`. When the owner asks for a release, fast-forward/merge `all-ui-fixes` into `main` and `redirect-fix` and push all three.

---

## 0. Start Here

### Where things stand
| Part | Branch | State |
| --- | --- | --- |
| Website, being worked on | `all-ui-fixes` → https://cinebase-ui.vercel.app | 31 Dec, evening: a check of the deployed site found 22 faults, all fixed (`c52fd7c` to `673fab1`). Among them: Bingr streams without sound, notice and bumper clips, anime without subtitles, another film's and a trailer's subtitles, slow deep resumes, a sign-in that ran out mid-film. Checked signed in, in the full player. See `docs/live-audit-2026-12-31.md`. Earlier on 31 Dec: Netflix-style subtitles, Netflix and Apple TV player looks, four server tiers, full Settings (section 4b, last entry). Before that `9494c6d`: 1080p/4K ranking fixes, `autoLevelCapping` reset, Artplayer Subtitles UI (CC button + tracks + online search + local `.vtt`/`.srt` + persisted style/delay), `/api/subtitles` + `/api/v1/subtitles`, backend `marks`/`audioTracks` preservation, per-language subtitle trim. |
| Website, released | `main` / `redirect-fix` → https://cinebase-tau.vercel.app | At `4a30d17` (Kari v8.9.6 sync). Ready to fast-forward from `all-ui-fixes` after previewing `cinebase-ui.vercel.app`. |
| Kari Go REST API | `kari-api` `main` | `4120a5c`: v8.9.6 (28 providers) + `effectiveSourceHeight` sorting/JSON fix, `audio_manifest.go` / `source_enrichment.go` / `catflix` / `source_aggregator.go` height fixes. Local `kari-api.exe` rebuilt & verified (`0` missing heights on 1080p/1440p/4K HLS). |
| iPhone, iPad, Apple TV | `ios-ipad-and-apple-tv` | `abf6506`: server audio language switching, tvOS anime Sub/Dub Audio menu, `quality`/`audioLang`/`subLang` pass-through, `"Auto"` quality option, `/api/v1/subtitles` lookup. Static Swift checks passed; needs Xcode compile/test on Mac. |
| Android phone | `android-app` | `a436fa4`: audio language switching (embedded + server + `audioLang`), Quality picker (`Auto` + video tracks + server qualities), `/api/v1/subtitles` lookup, `"preview"` skip label. Gradle `89/89` tests + compile passed. |
| Android TV | `tv-and-android-app` | `945103b`: audio language switching (embedded + server + anime Sub/Dub in `Audio & subtitles` + preferred audio persistence + P-Stream `audio=en` fix), Quality picker, `/api/v1/subtitles` lookup, `isPreviewSubtitle` parity. Gradle `41/41` tests + compile passed. |

The iPhone/iPad and Android phone apps talk to cinebase-ui unless told otherwise. Their server code is therefore the one on **`all-ui-fixes`**. The copies of `routes/` and `services/` on the app branches are older and not what the apps get.

### Open
1. **Deploy `kari-api` (`4120a5c`, v8.9.6 + 1080p/4K height fixes) to Oracle Cloud:** set `PUBLIC_BASE_URL`, `CORS_ALLOWED_ORIGINS` (keep `*` or fix `proxy.go` credential header conflict), `ENABLE_DOWNLOAD_ENDPOINT=false`, `ENABLE_YTDLP_ENDPOINT=false`, optional `ENABLE_EXTERNAL_SKIP_FALLBACK=true` / `SKIP_PROVIDER=hybrid` / `SKIPDB_API_KEY` / `INTRODB_API_KEY` / `DISABLED_PROVIDERS`. For `/api/subtitles` OpenSubtitles search, set all 3 together: `OPENSUBTITLES_API_KEY`, `OPENSUBTITLES_USERNAME`, `OPENSUBTITLES_PASSWORD` (provider subtitles from `/api/stream` work without them). Update `KARI_API_URL` and add **`KARI_DATA_LIMIT_MB=0`** on Vercel so the 5 GB Render cap (`>45%` → `<=720p`) is turned off.
2. **Optional Kari warning-clip hardening:** CineBase's `80 KB` read cap is now done; in `kari-api`, `ShortWarningVideoMaxDuration` (`internal/player/mpv.go:49`) is still `60.0s` (raise to `90–120s` and optionally filter HTML `/slowdown` URLs like `st.111477.xyz/slowdown`).
3. **Real-device testing:** test `cinebase-ui.vercel.app` (`9494c6d`: 1080p/4K switching, Artplayer CC button/styles/local `.vtt`/`.srt` upload, audio menu), run `android-app` (`a436fa4`) and `tv-and-android-app` (`945103b`) on devices/emulators, and compile/test `ios-ipad-and-apple-tv` (`abf6506`) in Xcode on a Mac.
4. **Release timing:** Once `cinebase-ui.vercel.app` looks good, fast-forward `main` and `redirect-fix` from `all-ui-fixes` and push all three. Keep native app branches separate until UI & playback are verified on real devices.
5. **Two 31 Dec fixes not yet seen working:**
   - The CAM notice on screen (Avengers: Doomsday, fault 20).
   - A sign-in lasting past 8 hours of use (fault 14).

   Everything else in `docs/live-audit-2026-12-31.md` was checked signed in.
6. **`kari-api` pull request [#1](https://github.com/tricky2-coder/kari-api/pull/1)** (branch `cinebase/manifest-proxy-url`, `cb9ed12`) adds `manifestProxyUrl` so non-mpv players get Bingr's sound. CI passed and it was merged into kari-api `main` on 1 Jan 2027 as `04653f1`. Next: deploy to Oracle (by hand; Kari's release workflow runs only on `v*` tags). CineBase works without it.
7. Everything else is in section 6.

What was built and fixed in the player and the server, and why: section 4b.

### What the owner wants
- Show updates on the hosted site, not on localhost.
- Ask before building when something about the look is unclear.
- The look follows the Apple TV app first and cinejoy.pk second. Don't copy their logos or artwork.
- Title pages have no player; the player has its own page.
- The pop-up while hovering is only for Continue Watching.
- Discover shows ready-made lists and people's own lists.
- The "My CineBase" row, link and page were removed on request. The titles stay in the database.
- An admin switches Christmas mode on for everybody; each viewer can turn the effects off.
- Vercel belongs to a teammate. For variables or logs, ask for that person; never write addresses or keys into this public repository.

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
| `KARI_API_URL` | **The stream source in use.** Address of the hosted Kari API for films, shows and anime (`services/kari-client.js`). In Vercel it has to be on for Preview (cinebase-ui) and Production (cinebase-tau) |
| `KARI_API_KEY` | Only if Kari asks for a key. With a key the browser no longer calls Kari itself, only the server does |
| `STREAM_API_URL` | Optional, not needed with Kari. Comma-separated Stremio-compatible addons used by `services/media-streams.js` |
| `ANIVEXA_URL` / `ANIME_API_URL` | Optional, not needed with Kari. Anime HLS APIs (`services/anivexa.js`). Anime servers 2 to 11 are only offered with `ANIVEXA_URL` |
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
- **Native App API & Pairing (`2d9e430`):** Server support for iPhone, iPad, and Apple TV apps: `routes/api-v1.js`, `routes/pair.js`, `views/pair.ejs`, `middleware/rate-limits.js`, `services/catalog.js`, `services/library.js`, `services/people.js`, `services/hls-proxy.js`, `services/tokens.js`, and verification suite `scripts/verify-api-v1.js`.
- **Auth & Middleware (`middleware/auth.js`, `routes/auth.js`):**
  - `requireUser`, `requireAdmin`, `safeNext` (blocks open redirects), `loginLimiter` (10 failed logins / 15m; safe non-string JSON coercion → `401`, `try/catch` handler, async `bcrypt.compare`).
  - Session regeneration on login + `?whosWatching=1` prompt.
  - `renderLogin()` sets `Cache-Control: no-store`, queries strictly public `titles` rows (`TRIM()` URL check, 10-min cache, 30s error backoff, in-flight dedupe) for up to 5 franchise/genre-diversified spotlight items (`truncateText` ≤126 chars, abbreviation-safe), and picks one of 8 primary-source-verified cinephile quotes (`CINE_QUOTES`).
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
  - `services/provider-resolver.js`: Decides who is asked for a direct stream: Kari, then the optional sidecar (`PROVIDER_SERVICE_URL`), then the built-in services below. The website and `/api/v1/streams/*` both use it.
  - `services/kari-client.js`: Asks the hosted Kari API, see section 4a.
  - `services/media-streams.js`: Races configured `STREAM_API_URL` Stremio addons via `Promise.any` + aborts losers + 5-min TTL cache & in-flight dedupe.
  - `services/anivexa.js`: Races `ANIME_API_URL` + top 4 Anivexa servers via `Promise.any` + 5-min TTL cache & in-flight dedupe + `wakeUp()`.

### 4a. Direct streams through Kari
Kari is a separate service that is not in this repository.

- **Its API, as CineBase uses it:**
  - `GET /api/search?q=&mode=movies|tv|anime` → `results[]` with `id`, `provider`, `title`, `year`, `tmdbId`, `anilistId`
  - `GET /api/episodes?id=&provider=&mode=…` → `episodes[]` with `id`, `season`, `episode`
  - `GET /api/stream?id=&mediaId=&provider=&mode=…` → `sources[]`, `subtitles[]`, `skipTimes[]`
  - `GET /api/health`
- **Fast start for films and shows:** a normal question takes 20 to 50 seconds, because Kari waits for all 14 sources. One of them, VidRift, answers alone in 1 to 3 seconds and says what language most of its streams are in. It is asked alone by writing the title's number as text: `id=155?` for a film, `id=1399/3/9?` for an episode, with `provider=vidrift` and without `tmdbId` (`quickQuery` in `public/js/stream-language.js`). The other sources can't read that, so Kari leaves them out. This is not a promise of Kari's: **if films suddenly take half a minute again, look here first.** The clean way would be an option in Kari to ask one source only, or to answer with the first few streams.
  - VidRift allows only so many questions: after too many in a row Kari waits 5 seconds and tries again.
  - On the website the full search only runs when the quick answer has nothing that is right and plays, when the viewer picks "Find more languages" or "Find more qualities" in the player's settings, or in the background when the stream that plays is below 720p or in an unknown language (then the player changes to a better one by itself). The film goes on playing meanwhile: 40 to 50 Mbit/s were left during a search.
  - VidRift sometimes fails by chance and has the title a moment later, so it is asked twice before the full search starts.
  - The server uses the quick way for films and shows. When it finds nothing it says so at once, and the apps open their web player. Newer apps then ask again with `?all=1`: all sources, up to 50 seconds, while the web player is already running (`allStreams`). Anime is fast anyway and is searched in full.
  - Links run out after about two hours. The player then asks VidRift for new ones and goes on at the same second.
  - All of this is in `openFilm` in `player.js` and `quickStreams` in `kari-client.js`. The next episode is asked for when the current one is nearly over.
- **Where the video comes from.** Kari can pass video on (`/api/proxy`), but a film is 2 to 5 GB, and Kari's host sends only 5 GB a month (see below). So each stream is tried straight from its own host first, then with the headers Kari names, and only then through Kari: `open` in `kari-client.js`, `straighten` in `player.js`.
  | VidRift's name | Size | Straight to a browser | Straight to the iPad |
  | --- | --- | --- | --- |
  | Titan | 720p | yes | yes |
  | BigBang | 1080p to 4K, often several languages | no, it refuses browsers | yes |
  | Atlas | not stated | no, its pieces hide behind a picture | yes |
  | Lyra | says 1080p, sends 720p | yes | with headers |
  | Orion | 360p to 480p | no | with headers |
  - The apps get `directUrl`, or `withHeaders: { url, headers }` for a stream whose host wants a Referer. `url` is always there and works without headers, through Kari if need be: older apps use that one. The Android app doesn't read `withHeaders` yet.
  - Anime comes from one source that wants headers: straight in the iPad app, on the website only through Kari.
  - On the website most films therefore start in 720p from their own host. 1080p is in the player's settings, and goes through Kari.
  - Some hosts promise 1080p and send 720p. The player measures the picture, shows the real size and remembers it for that host (`cinebase.realSizes`).
  - A few sources have a clip of one minute standing in for a film. A playlist with an end and less than two minutes is no film (`isClip`).
- **Kari's host is Render's free plan**, and that has limits (https://render.com/docs/free, read on 24 December 2026):
  - 5 GB of outgoing data a month. After that Render switches Kari off until the next month, or charges $0.15 per GB if there is a card. An episode of anime in 1080p has 850 MB, in 480p 140 MB; the answers with the links are tiny.
  - Render writes an e-mail to the owner of the account when a limit comes near. It may also stop a free service that itself fetches uncommonly much from the internet, and that is what passing on films means.
  - So the players report what they got through Kari, and `services/kari-data.js` adds it up for the month (`app_settings`, `kari_mb_2026-12`). From 45 % such video comes in 720p or less, unless the viewer has chosen a size. At 85 % it stops: a film goes on with a stream from its own host if there is one, otherwise the viewer is told why. Both also happen in the middle of a film. Streams straight from their own host never stop. The count is in `/api/providers/health`. Only the website counts: the newest iPad app takes everything straight from its host, but older builds and the Android app still get anime and a few films through Kari, unseen. `KARI_DATA_LIMIT_MB` changes the limit, `0` switches this off.
  - It sleeps after 15 minutes without a question and needs 12 to 16 seconds to get up. Every request of somebody who is signed in wakes it, at most every 5 minutes (`wakeUp`, called in `server.js`), so it is usually up before anybody presses Play. The call has to stay open until Kari answers: one that was given up after a second did not wake it. If it is still asleep, the player says so.
  - **Better:** a host that never sleeps and sends more. Whoever runs Kari would have to move it; here only `KARI_API_URL` changes, and `KARI_DATA_LIMIT_MB=0`. Oracle Cloud's "Always Free" server sends 10 TB a month, but Oracle may take back one that is nearly idle for a week, and Kari often is (https://docs.oracle.com/en-us/iaas/Content/FreeTier/resourceref.htm). Render's paid plans don't sleep either.
- **Two ways in:** the browser asks Kari itself (`fetchKariDirect` in `player.js`, up to 70 s, up to 3 matches). If that fails, or if there is a key, the server asks (`/api/media/watch`, `/api/anime/watch/:id/:ep`, for the apps `/api/v1/streams/*`; 23 s in total, because the iPhone/iPad app gives up after 25 s). With a key the website has no "Find more" either.
- **The rules for choosing a result exist twice** and have to stay the same: `searchMatches` in `kari-client.js` and `kariMatches` in `player.js`. A result with another TMDB or AniList number is never used, and a missing episode is never replaced by another one.
- **Language of a film or show:** first streams in the title's own language (from TMDB), then English, then those nobody knows, last those in another language. The rules are in `public/js/stream-language.js`, used by the player and by the server.
  - Kari marks few streams. What the others are in is often written in the video itself (`soundLanguage` reads it from the first piece), and that also shows whether they play at all: many open their playlist but refuse the video.
  - Streams that hide behind the first bytes of a picture (VidGold's "Gilt", VidRift's "Atlas" in a browser) start and then stop, because some of their pieces can't be read. `look` leaves them out: every reliable stream began with clean video.
  - "Original" counts as English: these files are tagged as English inside, for Korean and French films too.
  - Many streams have several languages. The player can choose among them at once; the apps get the one it starts in.
  - A stream only goes first with 720p or more (or in the smaller quality somebody chose): most marked "Auto" streams gave a 404. Vidora refused everything (429) on 24 December 2026.
  - A language chosen in the player's settings is remembered for that title (`cinebase.audio.<key>` in the browser). Anime is left alone, it has its own sub/dub choice.
- **Only a real outage pauses Kari.** A title it doesn't have, or one source that fails, must not count as one (`serviceDown`), and neither must a question that our own time limit cut short: it pauses films, shows and anime alike.
- **Fixed in `a7ff59a`:** wrong titles could play; the anime servers 2 to 11 failed without Kari being asked; two unknown titles in a row paused Kari for every title; Retry kept opening the same broken stream; streams that need a Referer did not play.
- **Looking for a fault:** `Kari error` in the Vercel logs, `Kari:` in the browser's console, and `/api/providers/health` signed in as an admin (`kariConfigured`, `kari`).
- **Refused streams:** hls.js asks for a refused piece of video again and again, for a minute. Before a film plays, the player now goes on with the next stream at the first refusal (`broken` in `player.js`).
- **Tested** against a small stand-in for Kari (not in the repository): films, shows and anime, wrong key, unknown titles, broken streams, changing language and quality, the next episode, watch parties, a sleeping Kari, and the limits of its data in the middle of a film. With the real Kari in the night of 24 December 2026, 50 popular films and shows in nine languages:
  - 49 had a checked stream after 1.2 to 8 seconds, half of them within 2.7, The Godfather, The Matrix and Avatar among them. In the iPad app all of these play without Kari's data. (An hour earlier it had been 47: VidRift's answers vary.)
  - The other one, an episode of The Simpsons, is not in VidRift. All sources together had it after 36 seconds.
  - On the website films started 1.6 to 6.1 seconds after opening the page. Eight of eleven came straight from their host in 720p; The Godfather, The Matrix and Squid Game came through Kari in 1080p, because only those streams say their language.

### 4b. What was done to the player and the server, and why
How streams work today is in 4a. This is the list of changes behind it, so that nobody undoes one by accident. "Later" says what has changed since.

**The player on the website**

| Done | Why | Commit |
| --- | --- | --- |
| The player has its own page (`/watch/...`, `views/site/watch.ejs`). Title pages only show information, episodes and cast | The owner's wish | `10c46dd` |
| Its code is a file of its own (`public/js/player.js`), loaded on the player page only | Every page loaded about 2,700 lines it did not need | `46d168b` |
| Watch parties. `window.cbPlayer` is the only connection between the player and `party.js` | Only Server 1 and Artplayer take commands from the page, so joining moves the viewer to Server 1 | `bb70db0`; later `3862e08`: no jump back when a stream ends |
| Server 1 (P-Stream) only learns the site's name, not the page's address | The address can hold the code of a party | `bb70db0` |
| The loading messages of Server 1 no longer reset the saved position | People lost their place | `bb70db0` |

**Direct streams (Artplayer and the apps), `a7ff59a`**

| What people saw | Cause | Now |
| --- | --- | --- |
| Anime servers 2 to 11 always failed | They need `ANIVEXA_URL`, which is not set, and never asked Kari | Only offered when it is set (`available()` in `anivexa.js`). A saved choice becomes "Artplayer (Auto)", and the server treats an old choice from an app the same way |
| Another film or show played | Without a clear match, the first search result was taken | Results with another TMDB or AniList number are left out, the best three are tried |
| Another episode played | A missing episode was replaced by the first in the list | "does not have episode", then the next source |
| Nothing played for a while, for everybody | Two titles in a row that Kari doesn't have counted as an outage, and `provider-health.js` paused Kari for 30 seconds to 5 minutes | Only a real outage counts (`serviceDown`) |
| Retry opened the same broken stream | A source was remembered before it had a stream | Remembered once it has one. `failed()` marks a stream that doesn't play, and Retry goes on with the next source. Later: films and shows change by themselves (`openFilm`) |
| Some streams never started | They need a Referer, and it was dropped | They go through `/api/anime/proxy`. Later: straight from their host first, see 4a |
| Endless waiting | The browser's question to Kari had no time limit | 45 seconds. Later: 70, because Kari may have to wake up |
| With `KARI_API_KEY` set, the browser was refused | It has no key, and must not get one | Then only the server asks (`browserUrl()`) |
| Nobody could tell why something failed | Errors were swallowed | `Kari error` in the server's log, `Kari:` in the browser's console |

On the server, the same change also brought:
- **23 seconds for everything together** (`TIME_LIMIT`), because the iPhone/iPad app gives up after 25. Vercel may take 60 (`maxDuration` in `vercel.json`).
- **One question for several people:** whoever asks for the same stream at the same time waits for the same answer (`inflight`).
- **Waking Kari** while somebody is still choosing a title. Later: every request of somebody signed in does it (`server.js`).

**The server for the apps, `2d9e430`** (iPhone, iPad and Apple TV; the Android phone app uses it too)
- **Address and code:** everything is under `/api/v1` in `routes/api-v1.js`: sign-in, profiles with PIN, Home, filters, search, title pages, episodes, lists, history, following, notifications, calendar, watch parties and streams. Sign-in is needed for all of it unless `API_PUBLIC_CATALOG=1`.
- **Website and apps share their code** (`services/catalog.js`, `library.js`, `people.js`, `hls-proxy.js`). A change there changes both.
- **Signing in** (`services/tokens.js`): an access token lasts 15 minutes, a refresh token 90 days. Each refresh token works once; only its hash is stored. If an old one is used again after 30 seconds, that device is signed out, because the token has probably leaked. A new password or role signs out all of a person's devices.
- **Apple TV** shows a code, valid for 10 minutes, and a phone or computer approves it on `/pair`.
- **Streams for AVPlayer:** it can't send a sign-in with every piece of video. So the addresses carry a ticket (`?st=`, 6 hours) that is good for `/api/v1/streams/proxy` and nothing else.
- **The stream proxy refuses internal addresses**, also after a redirect and also when written as `::ffff:127.0.0.1` (`isSafeProxyUrl`). The website had that gap as well.
- **Wrong passwords count together** for website and apps: 10 in 15 minutes. Wrong PINs: 15 in 10 minutes (`middleware/rate-limits.js`).
- **New accounts** get their first profile "Me" through the apps too, as on the website. Without one, nothing can be added either.
- **Database:** two new tables, `device_auth_codes` and `api_tokens`. Existing tables were not changed.

**The player in the iPad app** has its own notes in `apps/apple/LOG.md` on `ios-ipad-and-apple-tv`: a menu button above the system's player, dark instead of glass, that comes and goes with the system's buttons.

**Server parity, proxy-first & ad-shield fixes (25 December 2026)**
- **Web + `/api/v1` (`all-ui-fixes` / `main` / `redirect-fix`, `61a6af2`):**
  - **Proxy-first restored on browsers** (`public/js/player.js`): playing straight from upstream hosts triggered *"turn off WARP to view"* (WARP IP exposed) and *"go to the original site"* (browsers can't spoof `Referer` / `Sec-Fetch-Site: same-origin`). `buildCandidateUrls`, `pickPreferredSource`, `others()`, and `change()` now prefer Kari's proxy (`s.url`) while `kariVideo !== 'none'`; `straighten()` skips probing while `kariVideo !== 'none'`; straight links remain as fallback if Kari fails or hits `85%` (`kari-data.js` 45%/85% guard kept intact). Native apps keep `withHeaders` first + proxy fallback to save Kari egress.
  - **Mirrors (`services/vidsrc.js`, `services/catalog.js`):** removed dead **`vidsrc.cc`** (timeout / HTTP 522) from `DEFAULT_DOMAINS`; kept `vidsrc.pm` (`/embed/movie/550` redirects `301` → `vidprime.top`); verified `embed.pstream.cfd` (`301` → `e.pee.st`), `vidsrc.me` (`301` → `vidsrc.sh`), `vidfast.pro` (`301` → `vidfast.vc`), and `2embed.cc` `&s=&e=` format. Added anime `embed.pstream.cfd` (`Server 1`, `startParam: 't'`, no literal `{audio}` placeholder) + anime Vidy `startParam: 'progress'` so `/api/v1/title/anime/:id` exposes both to all native apps; added `VIDSRC_DOMAINS` `!`/`-` exclusions & `VIDSRC_REPLACE_DEFAULTS=1`; fixed `vidsrc.me` IMDb-in-`?tmdb=` fallback and avoided duplicate `direct` in `catalog.playerOptions()`.
  - **Proxy & Kari client (`services/hls-proxy.js`, `services/kari-client.js`, `public/js/stream-language.js`):** stopped synthesizing `Origin` when `suppressOrigin=1`, whitelisted `secFetchSite` & `ua`, rejected CR/LF/NUL before trim, preserved params in `rewritePlaylist()`; fixed `withoutKari()` emitting duplicate dead headerless URLs alongside `withHeaders`; added `onlyFilter` auto-detection from `/api/health` (uses `?only=vidrift` once Kari `5f263ab` is deployed, falls back to legacy `id=155?` otherwise); added a `1.8s` `look()` clip probe on unchecked `sure` streams in `openFilm.quick()`.
  - **Ad-shield & PiP (`public/js/player.js`, `public/js/player-init.js`):** scoped `#btn-allow-ads-retry` per mirror/tab in `sessionStorage['cinebase.allowAdsHosts']` instead of disabling ads globally in `localStorage`; installed `window.open` / `navigation` shield inside `pipWin` and early in `player-init.js`; recomputed `referrerPolicy` in `popOut()`; merged sandbox/`referrerPolicy`/`src` into a single iframe clone; replaced naive `vidy` substring checks with strict `vidy.st` / `*.vidy.st` matching. *(Vidy itself stays unsandboxed in browsers because it halts playback under HTML `sandbox`, so cross-origin `window.open()` popups can only be blocked completely via extensions or native WebView `AdBlocklist`.)*
- **Kari Go API (`kari-api` `main`, `5f263ab`):** added native `ResolveOptions.Only` (`?only=<csv>`, returns `404` on unknown provider, skips live-mode mirror fallback), `"onlyFilter": true` on `/api/health`, unit tests verifying `Sec-Fetch-Site` forwarding & no synthesized `Origin`, and rebuilt `kari-api.exe` (`go test` passed). Pre-wake exists **only** in `cinebase` (`server.js` / `kari-client.js`, 5-min throttle, 30s timeout via Vercel `waitUntil()`, 1-min error retry, browser `no-cors` ping on watch page) — not inside `kari-api`.
- **`Bokshi` (`tmdbId: 718833`) / `flaxfer.lol` finding (25 December 2026):** Vercel logs showed VidRift returned `HTTP 502`; Kari fell back to `cinecat` (`totallyacdn.fun`), which returned an 8-segment × 8s = **64s** fake VOD playlist (`#EXT-X-ENDLIST`, `17,411` bytes locally) stamped `# Brand: 2a09:bac1:36e0:18::2a7:38` (Cloudflare WARP IPv6) — the *"PLEASE VISIT OUR MAIN SITE — `flaxfer.lol`"* placeholder clip. `vidora` returned `429` and `a11` returned HTML (`st.111477.xyz/slowdown`). Because `look()` in `stream-language.js` stops at `bytes.length > 20000`, rewritten Render-prefixed 64s playlists can cross `20 KB` before `#EXT-X-ENDLIST` arrives, and Kari's `ShortWarningVideoMaxDuration` (`internal/player/mpv.go:46`) is only `60.0`s.
- **Native app server parity:**
  - **Android TV (`tv-and-android-app`, `16e769e`):** `withHeaders` (direct-to-host before proxy), `?all=1` auto-fallback, `imdbId`-only Direct, `preferredServerKey` for all servers, anime P-Stream `audio=en|ja`, `Referer` parity on `embed.pstream.cfd`, apex↔`www.` mirror redirects, `8s` sniffer timeout, shared `isPreviewSubtitle`. All Gradle unit tests passed + `app-tv-debug.apk` built & verified live on `Television_4K`.
  - **Android Phone (`android-app`, `f9747a8`):** upgraded `:app-mobile` from Direct-only to full website parity (`Direct`, `Vidy`, `Server 1 / P-Stream`, `Servers 2–9`, 53-domain `AdBlocklist`, Stage A `MediaSniffer` + Stage B `ShieldedWebPlayer` with tappable top bar, `Panel.SERVERS`, `Default server` setting, `UserAgents.browser`, `withHeaders`, `?all=1`). All Gradle unit tests passed + `app-mobile-debug.apk` built (`apps/android/app-mobile/build/outputs/apk/debug/app-mobile-debug.apk`).
  - **Apple iOS/iPadOS & tvOS (`ios-ipad-and-apple-tv`, `e1f50d6`):** added 53-domain `WKContentRuleList` (`^https?://([a-z0-9-]+\.)*domain[:/?]`, WebKit-safe without inline `$`), non-Vidy `sandbox`, per-host `referrerpolicy` (`strict-origin` for P-Stream, `strict-origin-when-cross-origin` for `youtube-nocookie.com` trailers, `no-referrer` otherwise), strict Vidy/P-Stream `postMessage` filtering, `withoutKari` duplicate fix, `"Try all sources"` + active source label + anime Sub/Dub, and tvOS `?all=1` + `Sound`/`Quality` menus + title prefetch. *(Apple prohibits `WKWebView` on tvOS, so iframe embeds cannot run natively on Apple TV.)*

**Kari API v8.9.6 sync & clip-cap fix (29 December 2026)**
- Synced CineBase to `kari-api` `7cedf4b` (upstream v8.9.6: 28 providers, `catflix` replacing `cinecat`, `dramahq`/`flystream`/`kissbae`/`animetsu`/`anivault`/`aphrodite`, `vidora` host-matching Referer fix, and new REST endpoints):
  - **`services/kari-client.js`:** reads `providerRenames` from `/api/health` (`{"cinecat":"catflix","sweetfox":"vidgold"}`) and applies `resolveProviderAlias()`; adds shared `normalizeSkipTimes()` supporting `"preview"` (`Skip Preview`); passes `externalSkip=1` and validated `imdbId` on `/api/stream`; adds `getSkipMarkers()` (`GET /api/skip`, disables cleanly on 404), `getSubtitles()` (`GET /api/subtitles`), and `getProviders()` (`GET /api/providers`). Never sends CineBase `Authorization` tokens to `/api/proxy` or `?headers=`.
  - **`services/provider-resolver.js`, `routes/site.js`, `services/catalog.js`:** forwards validated `imdbId` (`^tt\d+$`) into Kari stream lookups; queries Kari's `GET /api/skip` before sidecar/Node fallback; exposes `kariProviders` inside admin `/api/providers/health`. Intentionally kept multi-profile Turso/SQLite history, watchlists, lists, and admin auth in CineBase (not replaced by Kari's single-user `/api/history`, `/api/scrobble`, `/api/download`, or `/api/stremio/addons`).
  - **`public/js/player.js`:** supports `'preview'` skip segment (`Skip Preview`) and sends `externalSkip=1` on browser-direct Kari `/api/stream` requests.
  - **`public/js/stream-language.js`:** raised HLS short-playlist read cap from `20000` → `80000` bytes so rewritten 64s–119s warning clips (like `flaxfer.lol`) always read to `#EXT-X-ENDLIST` and get rejected by `isClip`.
  - **`kari-api` local binary:** `go test ./cmd/api/...` passed (`2.249s`) and `kari-api.exe` rebuilt from `7cedf4b`.

**1080p/4K fixes, Subtitles UI & cross-platform Audio/Quality pickers (29 December 2026)**
- **Root causes fixed for "only 720p":**
  - `kari-api` `4120a5c`: `cmd/api/dto.go` sorted solely by raw `src.Height` (putting `Height: 0` `4K`/`1440p`/`1080p` streams below `264p`!), `audio_manifest.go` relabeled `"Auto"` → `"1080p"`/`"4K"` without setting `src.Height`, `catflix/direct.go` never set `Height`, `source_enrichment.go` could drop a known `Height` in `dropShadowedTiers`, and `source_aggregator.go` omitted `before.Height != dst.Height`. Added `effectiveSourceHeight` (guarded against bare `"Auto"`/`"master"`/`"live"`), fixed all 4 sites, added unit tests (`go test` passed), and rebuilt `kari-api.exe`.
  - `cinebase` `9494c6d`: `services/kari-data.js` defaults `KARI_DATA_LIMIT_MB=5000` (above 45% = 2.25 GB triggers `kariVideo='small'` `<=720p` cap, amplified by proxy-first); `player.js` never reset `hls.autoLevelCapping = -1` when switching back to `Auto` or picking `1080p`; `stream-ranker.js`, `provider-sidecar/main.go`, and `player.js` scored `4K`/`1440p` below `720p` (now `1080p > 4K > 1440p > 720p`); `kari-client.js` `byWorth()` flattened `720p`/`1080p`/`4K` (added `qualityTier`, playlist height upgrade, `6`/`6`/`24` probe slices, kept tail past 24); `/api/media/watch` now forwards `all=1`; `openFilm.quick()`/`improve()`/`moreItem()`/`qualityItems()` fixed (`serverWatchUrl(true)`, `realSizes` full hostname, `FRAG_CHANGED` guard, anime `cb-quality` + proxy-first URL fix).
- **Subtitles & audio across website + backend (`9494c6d`):**
  - Backend: added `GET /api/subtitles` (`routes/site.js`) and `GET /api/v1/subtitles` (`routes/api-v1.js`), added both to `LIGHT_ENDPOINTS_RE` (`server.js`), forwarded `audioLang`/`subLang`/`openSubtitles` across `catalog.js` / `provider-resolver.js` / `kari-client.js`, preserved `marks` (`preferredAudio`, `language`, `audioLabel`, `audio`) and `audioTracks` in `normalizeStreamPayload`, fixed single-default + added per-language subtitle trim (`3` for English/default, `2` for others — trimmed Matrix `1015` → ~160 across all 84 languages) in `kari-client.js`, `anivexa.js`, and `player.js`, and added SRT→VTT conversion + MIME types in `services/hls-proxy.js`.
  - Website Artplayer UI (`public/js/player.js`, `public/css/site.css`): unified Subtitles controller for movies/series and anime (bottom-bar CC button, frosted submenu with API + embedded HLS + on-demand online search + local `.vtt`/`.srt` upload, persisted size/color/background/delay, `escape: true`, removed dead `.art-settings` anime subtitle block), `AUDIO_TRACK_SWITCHED` live refresh, multi-audio `audioItems()`, anime embedded `hls.audioTracks`, honest Vidy audio toast, and proxy-first preserved throughout.
- **Native apps:**
  - `android-app` `a436fa4`: server audio language switching + `audioLang`, Quality picker (`Auto` + video tracks + server qualities), `/api/v1/subtitles` lookup, `"preview"` → `"Skip preview"`. Gradle `89/89` tests + `:app-mobile:compileDebugKotlin` passed.
  - `tv-and-android-app` `945103b`: audio language switching + preferred audio persistence + anime Sub/Dub in `Audio & subtitles` + P-Stream `audio=en|ja` fix, Quality picker, `/api/v1/subtitles` lookup, `isPreviewSubtitle` parity. Gradle `41/41` tests + compile passed.
  - `ios-ipad-and-apple-tv` `abf6506`: server audio language switching, tvOS anime Sub/Dub menu, `quality`/`audioLang`/`subLang` pass-through, `"Auto"` quality option, `/api/v1/subtitles` lookup, tvOS toast overlay. Static Swift lexer/bracket/signature checks passed (Xcode compile pending on Mac).

**Subtitles, player looks, server tiers and Settings (31 December 2026, `all-ui-fixes`)**
- **Subtitles look like Netflix's** (`33be749`): bold Consolas-first monospace, normal line spacing, doubled soft glow, sized to the player (5.7% of a 16:9 frame for Normal), 8% up the frame. HLS stream subtitles are drawn in the same box from hls.js's text track (`bridgeHlsCues` in `player.js`); our CSP blocks hls.js's `data:` track source, so Chrome loses a re-enabled track's cues and the player adds them again (`refreshCueTimeline`).
- **Screenshot fixes** (`0a13357`, `1cc8fb0`): outlined CC button; subtitles panel regrouped (tracks, Find online, Load file, timing stepper, Style page with a sample); the season summary's bar inset like its header; row arrows stay visible and clickable while a hover pop-up is open (`roomBeside` / `.has-pv` in `cards.js`).
- **Four server tiers** (`dd07c10`): Reliable, Working, Unreliable, Not working for every server and Kari source. Rules and seeded known cases in `public/js/server-tiers.js` (shared by server and browser); `services/server-ranking.js` adds the circuit breaker, viewers' reports (app_settings `provider_reports`, fading by half a day, one count per person per half hour) and admin pins (`provider_tier_overrides`). The picker is grouped by tier with Kari (Auto) first; Try another / Report a broken stream go to the best server not tried; Kari failing moves on by itself. Kari's own sources: only unreliable/not-working ones move down, language and quality still decide among the rest. Endpoints: `GET /api/providers/tiers`, `POST /api/providers/report` (rate-limited), `POST /api/admin/providers/tier`, `POST /api/admin/providers/reset`.
- **Settings** (`6ab475b`): `public/js/prefs.js` holds every device setting (key, default, limits), loaded first on every page. New sections Player, Playback, Subtitles (live sample), Servers (tier list, admin pins) and more in Display, with Reset this device. New keys: `cinebase.playerStyle`, `seekStep`, `playbackRate`, `volume`, `controlsHideMs`, `doubleTapSeek`, `hotkeys`, `autoNextCountdown`, `preferredAudioLang`, `resumeEnabled`, `sub.bottomPct`, `serverAutoPick`, `serverAutoFallback`, `hideNotWorkingServers`, `defaultServer`, `defaultAnimeServer`, `hoverPreviews`, `serverHealth` (results kept in this browser).
- **Player looks** (`3345606`): Original (unchanged), Netflix and Apple TV, switched live from Settings, the player's menu, the page's More menu or Shift+S (`html[data-player-style]`, `public/js/player-skins.js`, `public/css/player-skins.css`). `player.js` hands each player over (`cb:art`, `art.cbUI`), the episodes (`window.cbEpisodes`, `cb:episode`) and the end of an episode (`window.cbUpNext`, the Up Next countdown). Embedded servers keep their own controls.
- **Tested** on a local copy without Kari: a fake Stremio addon serving Apple's public bipbop HLS stream (real WebVTT and CEA-608 tracks), so the site's own player played real video. `node --test` 50/50 (`playback`, `recommend`, `profile-privacy`, new `server-tiers` 9, new `settings-prefs` 4), `verify-prod.js` 32/32, `verify-api-v1.js` 44/44. Not tested: a real Kari stream, Safari/iPhone (native fullscreen keeps the browser's own captions), episode stills (no TMDB key locally).

**Check of the deployed site (31 December 2026, evening, `all-ui-fixes`)**
- Full catalogue with causes and checks: `docs/live-audit-2026-12-31.md`.
- **Sound** (`4d97664`, `0075eee`):
  - Kari splits Bingr's masters into video-only variants for mpv. CineBase now plays the master (`withMaster` in `stream-language.js`, used by the player and by `kari-client.js`, so the apps get it too). It uses Kari's `manifestProxyUrl` when given and leaves sealed ticket links alone.
  - The player also catches any stream with no sound and moves on.
- **Wrong streams** (`4d97664`):
  - Playlists far shorter than the runtime are refused: Cno's notice, Vyla's 15-second bumper (`expectedSeconds`, `cfg.runtime`).
  - Cinema copies are named CAM (from sound track names).
- **Subtitles** (`4d97664`):
  - ASS recognised by content (Miruro sends it as octet-stream).
  - With no language chosen: the browser's language, then English.
  - Late tracks are picked too.
  - Long lists fold behind "All languages".
- **Servers and proxy** (`4d97664`, `c52fd7c`):
  - Sandbox-sensitive mirrors rank Unreliable while the ad shield is on.
  - Report targets the Kari source.
  - "Anime server N" names.
  - `/api/anime/proxy` passes byte ranges.
- **Sign-in and start** (`3d0a245`):
  - Sessions roll (8 h from the last visit, not from signing in).
  - The startup guard waits 4 s more, once, for a first piece that is still arriving.
- **Found in the signed-in check** (`5f334a6` to `673fab1`):
  - A stream that never showed a picture goes last under all its addresses (`streamFamily`). Cars at 64 min: about 16 s → 11.5 s.
  - Subtitles for another film or a trailer, and video playlists sent as subtitles, are passed over (`foreignSubtitle`, the trailer check in `prepareCaption`). Five tries per language.
  - Early notices wait for the video's size (`noticeAfterSize`), because ArtPlayer's resize wiped them.
  - Google's font sheets no longer hold up the page.
  - Code-only track names show the language.

**Checks:**
- `a7ff59a` (23 December 2026): `npm test` (32) and `npm run test:api` (44) passed.
- `61a6af2` (25 December 2026): `node --check` 7/7, targeted unit checks 15/15, `verify-api-v1.js` **44/44**, `verify-prod.js` **30/32** (all app/player/watch/party/DB routes passed; `/search` 502 and `/anime` 503 failed only without `.env` keys against live TMDB/AniList). `kari-api` `5f263ab` `go test` passed + `onlyFilter: true` verified live. Android TV `16e769e` and Phone `f9747a8` Gradle tests & APK builds passed. iOS `e1f50d6` static + 53-domain JSON/regex checks passed (Xcode compile pending on Mac).
- **29 December 2026 (Kari v8.9.6 sync):** `node --check` 6/6, preview skip + 80 KB `isClip` assertions **PASS**, live `kari-api.exe` (`7cedf4b`) ↔ `kari-client.js` contract **PASS** (`onlyFilter=true`, `28` providers, `catflix` present, `providerRenames` verified, live `/api/skip` returned 1 marker), `verify-api-v1.js` **44/44**, `verify-prod.js` **32/32**.
- **29 December 2026 (1080p, Subtitles UI & native Audio/Quality):** `kari-api` `4120a5c` `go test` 3/3 packages + live probe (`0` missing `height` values on 1080p/1440p/4K HLS; `?only=vidrift` puts `1080p` first). `cinebase` `9494c6d` `verify-api-v1.js` **44/44**, `verify-prod.js` **32/32**, live `/api/media/watch?all=1` (`79` sources topped by `1080p, 1080p, 4K (2160p)`, `marks: true`), `/api/subtitles` + `/api/v1/subtitles` (`200` / `401` unauth), `SUB_TRIM_OK`. `android-app` `a436fa4` Gradle **89/89**, `tv-and-android-app` `945103b` Gradle **41/41**, `ios-ipad-and-apple-tv` `abf6506` Python Swift checks **PASS**.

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
  - **Scripts:** `boot.js` applies the saved theme, login preferences (`cb_login_layout`, `cb_login_gradient`), session random theme (`cb_session_theme`), and `<meta name="theme-color">` before first paint; `login.js` runs the `/login` interactive card deck & password UX; `cinejoy.js` runs the artwork background, header, Settings controls, and theme/session lifecycle; `cards.js` the slideshow and Continue Watching pop-up; `browse.js` the filters; `pages.js` title pages, player page, lists and history editing; `party.js` watch parties; `site.js` shared logic + Who's Watching; `player.js` the player engines (player page only).
  - **Sign-in (`/login`) & Settings Appearance (`views/login.ejs`, `public/css/login.css`, `public/js/login.js`, `views/site/settings.ejs`):**
    - Calm editorial split stage aligned to `--pad`: left showcase with restored `99416c5` right-fanned 3-card poster deck + right-anchored hollow `Oswald` numeral (`1`–`5`), typographic metadata row (no bordered genre pill), 2-line clamped title/synopsis, and auto-flowing `5200ms` progress bars (no eyebrow pill, no prev/next arrows, no top-right theme pill).
    - Right `424px` Liquid Glass monolith (`blur(38px) saturate(190%)`, `145°` masked specular bezel, `:-webkit-autofill` override, whisper-soft `.lg-card-tint`, brightening hover CTA) with minimal `Sign in` form and feathered hairline footer (`Movies · TV Shows · Anime` + rotating verified cinephile quote).
    - Interactive 60/120/144Hz `rAF` card deck physics: continuous exponential damping, closed-form damped harmonic spring, C¹-continuous ballistic throw (`z-index: 6`), `.is-leaving` outgoing peel, `parkCardSilently()`, rolling 90ms velocity buffer with `getCoalescedEvents()`, hover tilt + sheen on untransformed `.lg-stack`, `touch-action: none` on `.is-active`, `abortSpring()` on slide switch, and full `prefers-reduced-motion` cleanup.
    - **Settings → Sign-in screen** (`localStorage`, synced cross-tab & bfcache):
      - `cb_login_layout`: `stack` *(default — interactive poster cards with subtle backdrop whisper)* | `backdrop` *(full-bleed widescreen hero when all spotlight items have `backdrop_url`)*.
      - `cb_login_gradient`: `blend` *(default — dual counter-phase 5-zone arc aurora + 35mm SVG film grain on `/login` and Who's Watching; main site keeps `cb_cj_theme`)* | `random` *(rolls non-repeating `sessionStorage.cb_session_theme` on fresh `GET /login`, preserves on `401`/`429` via `data-lg-retry="1"`, applies across Who's Watching and the entire site after login without overwriting `localStorage.cb_cj_theme`; picking `Random` in Settings previews live; manual theme pick, mode switch, or logout clears `cb_session_theme`)* | `theme` *(matches `cb_cj_theme`)*.
    - Strictly Helmet CSP-compliant: zero inline `<script>`, zero inline `on*=` handlers, `boot.js` checks `/^\/login\/?$/i` and allowlists `cb_cj_theme`.
  - **Continue Watching Hover Pop-up (`public/css/cinejoy.css` `.pv-*`):**
    - `.pv-inner` uses an opaque dark velvet base (`rgb(var(--glass))` → `7%` `--cj-accent` mix) so underlying card titles and falling snow never bleed through. `.pv-tint` blends softly via `mix-blend-mode: screen` (`opacity: .48`, `blur(48px) saturate(1.4) brightness(.55)`, vertical mask), `.pv-media` melts down via a multi-stop mask (`48% → 68% → 86% → 100%`) into `.pv-body` (`margin-top: -14px`), and `More Info` / `+` retain frosted `backdrop-filter: blur(16px) saturate(170%)` glass.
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
- **Mobile UI & Who's Watching:**
  - Who's Watching (`views/site/_whos_watching.ejs`, `views/site/whos_watching_page.ejs`, `public/css/site.css`, `public/js/site.js`) is fully synced to the 5-theme CineJoy tokens (`--cj-bg`, `--hue`, `--cj-accent`, `--cj-cta-*`) with zero legacy hardcoded gold/slate values.
  - `.ww-ambient` (`position: fixed; inset: 0; z-index: -1;`) + `.ww-ambient-grain` renders the 5-zone arc aurora in `blend` mode and matches `random`/`theme` gradients without bleeding onto the main site (`html[data-ww-grad="blend"]` scoped). Keep `.ww-overlay` strictly free of `transform`, `filter`, `backdrop-filter`, `perspective`, and `contain` so `#ww-pin-prompt` stays viewport-anchored, and keep `wwViewSlideIn`/`wwEnter` ending at `transform: none` so `.selected-hero` (`z-index: 9999`) stays above `.ww-top-bar` (`z-index: 10`).
  - Uses Liquid Glass `.ww-btn-outline`, `.ww-btn-cancel`, `.ww-pin-digit`, `.ww-add-wrap`, `.ww-active-badge`, `.ww-lock-badge`, and `.ww-form-main` (`145°` bezel, unclipped `.ww-form-layout` so flying avatar creation preview works).
  - Security & UX fixes: escaped `<`/`\u2028`/`\u2029` inside `#ww-init-data` JSON (prevents `</script>` breakout XSS), removed duplicate `Escape` handler in `site.js`, cleared `body.ww-active` & `data-ww-open` on close, guarded arrow keys behind PIN prompt, restored focus on Cancel/Escape, fixed double focus rings vs `cinejoy.css`, added `.ww-switch` focus ring, and compacted mobile `CURRENT`/`KIDS` badges at `<=480px`.
  - Who's Watching & PIN lock uses `interactive-widget=resizes-content`, frozen `.ww-container` (`lockPinContainer`), debounced `resize` (`>= 48px`), `preventScroll` focus, and post-PIN full-screen center completion animation.
  - Known For / Collaborators carousels hide left/right edge arrows dynamically (`at-start` / `at-end`).
- **Verification:** `scripts/verify-prod.js` runs 32 end-to-end HTTP/auth/DB/player/SSR assertions (`Passed: 32 Failed: 0`). Note that `npm start` / `verify-prod.js` expects `.env` loaded (`--env-file-if-exists=.env`).

---

## 6. Next Steps
First the open points in section 0.

1. **Deploy `kari-api` (`7cedf4b`, v8.9.6) to Oracle Cloud** and switch Vercel `KARI_API_URL` + add `KARI_DATA_LIMIT_MB=0`. Optionally raise `ShortWarningVideoMaxDuration` (`60.0` → `90.0–120.0s`) and filter HTML `/slowdown` URLs (`st.111477.xyz/slowdown`) in `kari-api`.
2. **Notification Bell / Feed UI (Web):** Surface `GET /api/notifications` (`unreadCount`), follow list (`GET /api/people/following`), and read/mute controls in `_head.ejs` / `site.js`.
3. **Native Apps & Backend Verification:** Run `scripts/verify-api-v1.js` alongside `scripts/verify-prod.js` when evolving the Apple/Android clients (`ios-ipad-and-apple-tv`, `tv-and-android-app`, `android-app`) against `routes/api-v1.js`. Verify `ios-ipad-and-apple-tv` (`e1f50d6`) in Xcode on a Mac (especially `TrailerView` and tvOS Sound/Quality menus). Minor follow-up on `android-app`: handle `"preview" -> "Skip preview"` in `SkipMarker.label`.
4. **Optional Future Polish:** Player UI redesign (after backend stability on Oracle), check live `cinebase-ui.vercel.app` `/login` in Backdrop mode with mixed catalogues and confirm admin `/logout` UX; add server-side persistence for `cb_login_layout` / `cb_login_gradient` only if cross-device sync is ever wanted.
