# CineBase – Project & Engineering Handoff

> **Branch Status (checked 2026-12-31):** `all-ui-fixes` (`3003349`) and `redirect-fix` (`4a30d17`) are both contained in `main` (`d96b7e6`), which is one commit ahead of `all-ui-fixes`. Deployments run from `main`. The Android TV and phone apps live on `tv-and-android-app` (`93f5448`), which is not merged into `main`.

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
| `STREAM_API_URL` | Comma-separated Stremio-compatible addons (e.g. NuvioStreamsAddon, WebStreamr) used by `services/media-streams.js` |
| `ANIVEXA_URL` / `ANIME_API_URL` | Anime HLS API instances (`services/anivexa.js`) |
| `VIDSRC_DOMAINS` / `VIDSRC_SANDBOX` / `VIDY` | Fallback iframe player mirrors (`services/vidsrc.js`) |
| `API_TOKEN_SECRET` | Signs `/api/v1` app access tokens (falls back to `SESSION_SECRET`; set one in production or apps are signed out on every restart) |
| `API_PUBLIC_CATALOG` | `1` = `/api/v1` catalog endpoints work without sign-in and send `public, s-maxage` CDN headers. Default `0` = sign-in required (decided 2026-11-30) |

---

## 3. Database Schema (`db.js`)
- `users`: `id`, `name`, `username`, `email`, `password` (bcrypt), `role` (`admin`|`user`), `created_at`
- `titles`: Local CineBase catalog (`title`, `type`, `genre`, `language`, `release_year`, `director`, `cast_members`, `seasons`, `duration_min`, `rating`, `platform`, `status`, `synopsis`, `poster_url`, `backdrop_url`, `trailer_key`, `imdb_id`, `tmdb_id`, `anilist_id`, `plex_rating_key`, `tmdb_checked_at`)
- `sessions`: `sid`, `sess`, `expires`
- `profiles`: Per-account Netflix-style profiles (`user_id`, `name`, `avatar`, `is_kids`, `pin` bcrypt hash, `created_at`) — max 6 profiles, Kids mode lock requires ≥1 PIN-locked adult profile
- `watchlists`: Per-profile saved titles (`profile_id`, `user_id`, `media_type`, `media_id`, `title`, `poster_url`, `release_year`, `rating`, `href`)
- `watch_history`: Per-profile resume progress (`profile_id`, `media_type`, `media_id`, `season`, `episode`, `progress_seconds`, `duration_seconds`, `updated_at`)
- `followed_people`: Per-profile actor/staff follows (`profile_id`, `source` `'tmdb'|'anime'`, `person_id`, `name`, `photo`, `href`, `notify_enabled`, `last_known_work_id`, `last_known_work_title`, `last_known_work_date`, `last_checked_at`)
- `person_notifications`: New release alerts for followed cast/crew (`profile_id`, `source`, `person_id`, `person_name`, `media_type`, `media_id`, `work_title`, `poster_url`, `release_date`, `href`, `is_read`)
- `device_auth_codes`: TV pairing codes (`device_code_hash` sha256, `user_code` 6 chars stored without dash, `device_name`, `platform`, `status` `pending|approved|denied|consumed`, `user_id`, `expires_at` epoch ms (10 min), `last_polled_at`)
- `api_tokens`: One row per signed-in app/device (`user_id`, `active_profile_id`, `refresh_token_hash` sha256, `device_name`, `platform`, `expires_at` sliding 90 days, `last_used_at`, `revoked_at`)

---

## 4. Architecture & Key Routes / Services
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
- **Public Streaming & Catalog (`routes/site.js`, `views/site/*`):**
  - Home `/`, `/discover`, `/categories`, `/search`, `/suggest`, `/browse`, `/watchlist`, `/history`, `/preview/:media/:id`, `/episodes/:tvId/:season`, `/episodes/anime/:id/:chunk`.
  - Detail pages: `/m/:id` (TMDB movie), `/tv/:id` (TMDB series), `/a/:id` (AniList anime), `/t/:id` (local DB title).
  - Cast / VA / Staff pages: `/person/:id` (TMDB) & `/person/anime/:id` (AniList) with formatted bios, Known For, Frequent Collaborators, Filmography (`Acting`, `Production`, `Crew`, `Appearances`, sorting, expand-only `Show all`, `Upcoming` white pills), Films, TV Shows, Collections, and optimistic Follow button.
  - Direct stream endpoints: `GET /api/media/watch`, `GET /api/anime/watch/:anilistId/:ep`, and `GET /api/anime/proxy` (SSRF-hardened HLS/FlixCloud decrypt/VTT proxy with `isSafeProxyUrl`, manual redirect validation, and 50MB cap).
- **Shared services (Phase 1 refactor):**
  - `services/catalog.js`: all catalog data assembly (home rows, personal rows, discover, categories, search, suggest, title detail + normalized `playerOptions`, episodes, person pages, direct stream lookups). `routes/site.js` only renders it; `routes/api-v1.js` returns it as JSON. Upstream failures are re-thrown with `err.source = 'tmdb' | 'anilist'`.
  - `services/library.js`: profile switch PIN rules (`verifyProfileSwitch`), watchlist and history read/write with `safeInternalHref` / `safeMediaUrl` validation. Used by both `routes/profiles.js` and `/api/v1`.
  - `services/tokens.js`: access tokens (`v1.<payload>.<HMAC-SHA256>`, 15 min, `{ uid, pid, role, isKids, tid, exp }`), rotating refresh tokens (`<api_tokens.id>.<secret>`, reuse of an old token revokes the device), device codes.
  - `middleware/rate-limits.js`: `pinLimiter` (shared by web + app, keyed by account, IPv6-safe via `ipKeyGenerator`), `apiLoginLimiter`, `deviceCodeLimiter`, `pairLimiter`, `refreshLimiter`.
- **App API (`routes/api-v1.js`, mounted at `/api/v1` before the routers that redirect to `/login`):**
  - Auth: `attachApiAuth` accepts `Authorization: Bearer <accessToken>` or the web session cookie; `requireApiUser` returns JSON `401`; `requireApiProfile` returns `409 { error: 'profile_required' }` until a profile is picked and re-reads `is_kids` from the DB for Bearer clients.
  - `POST /auth/device-code`, `POST /auth/device-poll` (RFC 8628-style `authorization_pending` / `slow_down` / `expired_token` / `access_denied` / `invalid_grant`), `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`
  - `GET /profiles`, `POST /profiles/:id/switch` (returns a new `accessToken` carrying the profile), `GET /me/bootstrap`
  - Catalog (sign-in required, `private, max-age`): `GET /home`, `/home/personal`, `/discover`, `/categories`, `/search`, `/suggest`, `/title/:source/:id` (`movie|tv|anime|local`), `/episodes/:tvId/:season`, `/episodes/anime/:id/:chunk`, `/person/:source/:id` (`tmdb|anime`)
  - `GET /streams/media`, `GET /streams/anime/:id/:ep`; `GET/POST/DELETE /watchlist*` (POST is an idempotent add; `href` optional) and `/history*`
  - All errors are JSON; unknown paths return `404 { error: 'not_found' }`.
- **TV pairing page (`routes/pair.js`, `views/pair.ejs`):** `GET /pair?code=XXXXXX` (QR target) shows Approve/Deny for a signed-in browser; Kids profiles can't approve devices; code entry is rate-limited.
- **External API Services:**
  - `services/tmdb.js`: Cached TMDB calls + `personPage(id)` (excludes talk/reality/self from Known For, computes Frequent Collaborators & Collections, marks `upcoming`).
  - `services/anilist.js`: GraphQL client with `cached()` + `staleCache` fallback + in-flight dedupe + `429` `Retry-After` backoff; `staffPage(id)` batches collaborator `Media` lookups into **1** aliased GraphQL query and normalizes multi-line Markdown bio links.
  - `services/media-streams.js`: Races configured `STREAM_API_URL` Stremio addons via `Promise.any` + aborts losers + 5-min TTL cache & in-flight dedupe.
  - `services/anivexa.js`: Races `ANIME_API_URL` + top 4 Anivexa servers via `Promise.any` + 5-min TTL cache & in-flight dedupe + `wakeUp()`.

---

## 5. Recent UI, Performance & Security Decisions
- **Performance:**
  - `server.js` skips the 3 sequential user/profile DB queries on high-frequency media/stream/proxy endpoints (`LIGHT_ENDPOINTS_RE`), parallelizes `users` + `profiles` queries on page loads, and caches static assets (`7d` prod / `1h` dev).
  - `/browse` parallelizes `COUNT(*)`, genres, and languages queries; `/api/anime/proxy` caches buffered video segments (`private, max-age=300`); poster cards use `loading="lazy" decoding="async"`.
  - Avoided `content-visibility: auto` on `.row` / `.person-sect` so pill glows, hover pop-outs, and tab overshoot animations are never clipped.
- **Mobile UI:**
  - Who's Watching & PIN lock uses `interactive-widget=resizes-content`, frozen `.ww-container` (`lockPinContainer`), debounced `resize` (`>= 48px`), `preventScroll` focus, and post-PIN full-screen center completion animation.
  - Known For / Collaborators carousels hide left/right edge arrows dynamically (`at-start` / `at-end`).
- **Verification:** `scripts/verify-prod.js` runs 16 end-to-end HTTP/auth/DB/player/SSR assertions (`Passed: 16 Failed: 0`). `scripts/verify-api-v1.js` (`npm run test:api`, needs a running server; `BASE_URL` overrides `http://localhost:3000`) runs 27 checks covering token login, refresh rotation + reuse detection, profile/PIN switch, watchlist/history, QR pairing end to end, JSON errors, catalog and web regression spot checks (`Passed: 27 Failed: 0` on 2026-11-30). Note that `npm start` / both scripts expect `.env` loaded (`--env-file-if-exists=.env`).

---

## 6. Status & Next Steps
**Phase 1 — Backend `/api/v1` & Device Auth: DONE (2026-11-30).** See [plan.md](plan.md) §5. Delivered: `services/catalog.js` extraction (web routes unchanged in behaviour), `device_auth_codes` + `api_tokens` tables, token middleware, `/pair` flow, `routes/api-v1.js`, `ERR_ERL_KEY_GEN_IPV6` fix, `scripts/verify-api-v1.js`. Deviations from plan.md: catalog endpoints require sign-in by default (`API_PUBLIC_CATALOG=1` for the plan's public CDN mode); extra endpoints `/home/personal`, `/person/:source/:id`, `/auth/logout`.

**Phase 1 security review (2026-11-30), fixed:** refresh-token reuse detection now keeps `prev_refresh_token_hash` + `rotated_at` (a wrong secret no longer revokes a device; the previous token works for 30 s, older replays revoke); leaving Kids requires an *adult* profile's PIN (a Kids profile's own PIN no longer works, and no locked adult = refused); profile switch reads the current profile from `api_tokens`, not the token; password/role change revokes the account's app devices; upstream TMDB/AniList status codes are no longer passed through as API 401/403s; `/auth/logout` accepts the refresh token; one shared login limiter for web + API; `/auth/device-poll` rate-limited; CSRF token on the `/pair` confirm form; compare-and-swap / consume-once writes use `db.runOnce` (never auto-retried on Turso). `verify-api-v1.js` now has 29 checks.

Known limits: an access token keeps working for up to 15 minutes after its device signs out; there is no age-based content filtering for Kids profiles (web or API); no "signed-in devices" list yet; with `API_PUBLIC_CATALOG=1`, a catalog response can carry a `Set-Cookie` header (put the public catalog routes before the session middleware before enabling it behind a CDN).

**Phase 3 — Playback (code complete 2026-11-30):** `:core:player` + `:feature:player` in `apps/android/` (ExoPlayer with 15–50 s buffer; embed servers sniffed for 8 s into ExoPlayer, else shown in an ad-shielded WebView; Direct via the streams endpoints; automatic hand-over to the next server; D-pad OSD with subtitles/audio/server/speed; progress to Room every 5 s and `/api/v1/history` every 15 s / on pause / on exit; auto-next card and pre-resolve). Backend additions: `services/hls-proxy.js` (proxy shared by web `/api/anime/proxy` and app `/api/v1/streams/proxy`, Bearer-capable, upstream 401/403 → 502 for apps), `/api/v1/streams/*` responses rewritten to the app proxy, web watchlist `data-href` fix for TMDB series (`/tv/:id`). Fixed a Phase 2 bug: the TV now uses the website's exact `media_type`/`media_id` rules (`series`, local-vs-TMDB ids) for history and My List. **Verified:** every Kotlin module compiles with kotlinc against the real AndroidX/Media3 jars (0 errors, 0 warnings); 23 unit tests pass; `verify-api-v1.js` 31/31 and `verify-prod.js` 16/16; app stream proxy end to end against a fake addon. **Not verified:** Gradle build, emulator/Fire TV run, live Vidy/Server 1 sniffing. Not built: seek thumbnails, Baseline Profiles, Watch Next row. Note: `isSafeProxyUrl` checks hostnames only, so a public name that resolves to 127.0.0.1 (e.g. `localtest.me`) passes it (pre-existing; resolve and check the IP to fix).

**Phase 4 — V1.1 on TV (steps 1–2 code complete 2026-11-30):** backend `services/people.js` (follow/notification logic moved out of `routes/profiles.js`; web routes unchanged in behaviour) and new app endpoints `GET /api/v1/people/following`, `GET|PUT|DELETE /api/v1/people/follow/:source/:id` (PUT is an idempotent follow; the server looks up name/photo and snapshots the newest credit as the alert baseline), `PATCH /api/v1/people/follow/:source/:id/notify`, `GET /api/v1/notifications?sync=1`, `POST /api/v1/notifications/read`, `DELETE /api/v1/notifications/:id`. TV: `:feature:person` (person pages from the cast strip, Follow + alerts, Notifications tab with unread count) and the Android TV / Google TV home-screen Watch Next row (`app-tv/.../launcher/WatchNextPublisher.kt`, deep links `cinebase://title/{source}/{id}`; not shown on Fire TV, so since 2026-12-31 the app doesn't publish there). **Verified:** all Kotlin compiles (0 errors/warnings), 28 unit tests, `verify-api-v1.js` 33/33, `verify-prod.js` 16/16. **Step 3 — Android phone app (code complete 2026-12-01):** `apps/android/app-mobile` (Material 3 touch UI: sign-in, Who's Watching + PIN, Home, Search, My List, title page, full-screen landscape player with Media3 touch controls, Settings; signs in as `platform: android-phone`). The detail and player ViewModels moved to a new shared `:core:presentation` module used by both apps. Verified: the phone app compiles with only its own modules (0 errors/warnings), the TV app still compiles, 28 unit tests pass. Not on the phone yet: person pages, notifications, tablet layouts. **iOS app: not planned for now (decided 2026-12-01: Android phone only).**

**Android TV app — Gradle build, tvOS-style player, Fire TV review (2026-12-31, branch `tv-and-android-app`):**
- **Builds:** Gradle 9.5.1 (wrapper checked in), JDK 17, Android SDK 35. `:app-tv` builds in debug and release (R8 on); the release APK is unsigned (no `signingConfig`), and a release build now fails unless `cinebase.baseUrl` is https. On Windows, if Gradle fails with "Unable to establish loopback connection", set `JAVA_TOOL_OPTIONS=-Djdk.net.unixdomain.tmpdir=<a folder with a long path>` (the JDK can't use an 8.3 short TEMP path).
- **Player:** controls modelled on the Apple TV player: a thin progress bar, round glass buttons (Subtitles, Audio, Playback › Speed / Quality, Next; a Server button was added later the same day), frosted popover menus, Info / Episodes tabs (any episode can be played from the row), 10 s skip with hold-to-scrub, and an Up Next card. The glass blurs a small `PixelCopy` of the video on a worker thread. A debug-only `PlayerPlaygroundActivity` runs the same controls on a public sample stream with no server. Details and the remote table: `apps/android/README.md` § "TV player controls".
- **Fire TV fixes from a five-area review:**
  - Crashes and app kills:
    - Back to a title page no longer crashes.
    - A killed or missing WebView hands over to the next server instead of killing the app.
    - A broken Keystore falls back instead of crash-looping.
  - Playback:
    - Nothing starts playing behind the launcher.
    - Audio focus works, so Alexa ducks or pauses the film.
    - A Media3 MediaSession lets Alexa pause, resume and rewind, and handles HDMI-CEC media keys.
    - A 40 MB buffer cap applies on 1–1.5 GB sticks, and decoder fallback is on.
    - A stream gets one retry without broken side-loaded subtitles and one retry after a network error before the next server.
    - Progress and "ended" from embed-page ads are ignored.
  - Progress:
    - Nothing is saved without a duration.
    - A progress row the server rejects for good no longer blocks the queue.
    - Resume uses the newer of the local save and the server copy.
  - Sign-in:
    - A temporary refresh failure is a network error, not a sign-out.
    - A lost refresh reply is retried within the 30 s grace window.
    - Picking a profile no longer cancels its bootstrap.
    - A warm relaunch keeps the active profile.
    - Back on Who's Watching after "Switch profile" returns to that profile.
  - Remote and focus:
    - Back closes the PIN pad.
    - Focus returns to the last control on title, person and browse pages.
    - Home rows are keyed by name.
    - A double OK can't open a page twice.
    - Only one player exists at a time.
  - Also:
    - Voice search is hidden where there is no recognizer (Fire TV).
    - The API has an HTTP cache and a call timeout (stream lookups unchanged).
    - The image cache is smaller on low-RAM sticks.
- **Verified:**
  - 51 unit tests pass.
  - On an Android TV 13 emulator (1920×1080): every player scenario in the playground, and the app starting to the pairing screen against an unreachable server, with its error and retry state.
- **Not verified:** a real Fire TV (glass cost on a Stick Lite, PixelCopy on its video path), the signed-in app against a live server, and live Vidy / Server 1 sniffing.
- **Open:**
  - **Kari side** (handed to the Kari owner, not changed here):
    - ~~The app calls `GET /api/v1/subtitles`, which `routes/api-v1.js` doesn't have.~~ Added in `01e6483`.
    - The app sends `all`, `quality`, `audioLang` and `subLang` to `/api/v1/streams/*`. Since `01e6483` they reach Kari for movies and shows; the other sources still ignore them.
    - The app reads stream fields that `media-streams.js` / `anivexa.js` never send: `withHeaders`, `marks`, `label`, `language`, `audioLabel`, `preferredAudio`, and subtitle `code` / `label`.
  - **Server:** in `services/tokens.js`, a failed compare-and-swap during refresh returns 401, which the app must treat as "revoked". Re-read the row and apply the grace rule, or return a retryable 503.
  - **Not built:** seek-bar thumbnails, Baseline Profiles, display frame-rate matching, a release signing config.

**Android TV app — Server button, Direct (Auto) through Kari, 4K / 1080p / 720p (2026-12-31, branch `tv-and-android-app`, commits `4982d20` and `93f5448`):** the owner approved Kari work for this change only.
- **Server button:** the player has its own Server button (rack icon) between Audio and Playback. Its menu lists every server with a tick ("Kari" beside Direct (Auto) when Kari found the stream) and **Search All Sources** (Kari's full search, from the same point). Server is no longer under Playback.
- **Direct (Auto) asks Kari first**, like the website's player:
  - The order is a quick answer for the TMDB id, then search → episodes → stream with the same id-matching rules as `kariMatches`. If that finds nothing, it falls back to `/api/v1/streams/*` as before.
  - Each stream is tried through Kari's proxy first, as the website and `services/kari-tv.js` do, then from its own host with Kari's headers. Vidora goes last.
  - The CineBase token is never sent to Kari.
  - Code: `core/network/.../KariApi.kt` and `core/player/.../Streams.kt` (`DirectStreamResolver`).
  - The app learns Kari's address from `-Pcinebase.kariUrl` or from the new **`GET /api/v1/kari`** (`routes/api-v1.js`). That route returns the Kari that `services/kari-tv.js` uses (`KARI_API_URL`, else its built-in address), or null when `KARI_API_KEY` is set.
  - This sits on top of Absam8's commit `01e6483`, where `/api/v1/streams/media` itself asks Kari (quick answer, proxy tickets only) and `/api/v1/subtitles` exists. The app asking Kari directly adds anime, a minute's patience for a sleeping Kari, and the search fallback for titles Kari can't find by id.
  - It works without any setting: `kari-tv.js` has a built-in Kari address, so `/api/v1/kari` returns it even when `KARI_API_URL` is unset. Setting `KARI_API_KEY` turns the app's direct path off (the server path still works).
- **Quality** offers only **4K, 1080p and 720p** (`core/data/.../QualityTier.kt`):
  - Each option is a ceiling: adaptive streams still drop lower on a slow connection.
  - Sizes are judged by the frame, so a 1920×872 film is 1080p.
  - A per-size stream is switched to when the server sends one.
  - **Settings → Default resolution** sets the starting size (1080p unless changed), on the TV and on the phone.
- **Verified:**
  - 85 Android unit tests pass, including 18 for `KariApi`, 11 for the Kari resolver (all against MockWebServer) and 5 for the quality tiers. `node --test scripts/kari-tv.test.js` passes (3 tests, including `appUrl`).
  - Both apps build (`:app-tv:assembleDebug`, `:app-mobile:assembleDebug`).
  - On the emulator playground: the Server menu, the Quality menu with its "goes up to 1080p" note, and the 720p cap held during playback.
- **Not verified:** a live Kari (no real Kari host or production server was called), the signed-in app against a live server, and a real Fire TV. `scripts/verify-api-v1.js` has a new `/api/v1/kari` check but needs a running server, so it wasn't run.
- **Open:**
  - Kari proxy data isn't counted the way the website's `kari-data.js` counts it.
  - When Kari has nothing, the server's `/api/v1/streams/media` asks Kari once more (6.5 s) before its other sources.
  - With `KARI_API_KEY` set, the apps can't use Kari until the server forwards stream requests to Kari itself.

1. **Native TV App — Phase 2 (IN PROGRESS, 2026-11-30):** `apps/android/` written: `:core:model`, `:core:network`, `:core:data`, `:core:ui`, `:feature:auth|home|search|detail|settings`, `:app-tv` (pairing + QR, password login, Who's Watching + PIN pad, nav rail, home with debounced hero, Movies/Series/Anime grids, My List, search + voice, detail with seasons/episodes/cast, settings). See `apps/android/README.md`. **Verified:** all modules compile with kotlinc against the real libraries (see the Phase 3 note). **Update 2026-12-31:** the Gradle build and an emulator run are now done; a real Fire TV is still untested. See "Android TV app — Gradle build, tvOS-style player, Fire TV review" above. `minSdk` is 26 (Fire OS 7+) — kept on purpose (decided 2026-11-30); Fire OS 6 devices (API 25: Fire TV Stick 2nd gen, 2018 Fire TV Stick 4K) won't install it, and Vega OS devices (Fire TV Stick 4K Select) can't run Android apps at all.
2. **Phase 3:** Hybrid ExoPlayer / WebView playback engine, progress sync, auto-next.
3. **Notification Bell / Feed UI (Web):** Surface `GET /api/notifications` (`unreadCount`), follow list (`GET /api/people/following`), and read/mute controls in `_head.ejs` / `site.js`.
4. **Native Mobile App (Future):** Reuse the TV app's `:core:*` modules and the same `/api/v1` contracts.
