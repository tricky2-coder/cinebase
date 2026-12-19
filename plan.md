# CineBase Native TV App & Multi-Client Platform Plan

> **Current Repo State:** `main`, `all-ui-fixes`, and `redirect-fix` are synchronized at `f1adad9` with [handoff.md](file:///C:/Users/ashut/Downloads/cinebase/handoff.md) committed, and `scripts/verify-prod.js` verified (`Passed: 16 Failed: 0`).

---

## 1. Locked Architectural Decisions

1. **Client Platforms & Tech Stacks**
   - **TV App (V1 Priority):** Native **Android TV / Google TV / Fire TV** built in **Kotlin + Jetpack Compose for TV (`androidx.tv:tv-material`) + Media3 (`ExoPlayer`)**. Structured into clean multi-module Gradle layers (`:core:network`, `:core:data`, `:core:player`, `:feature:*`) so a future **Android Phone/Tablet** app reuses ~75–85% of networking, caching, auth, and playback code.
   - **Future iOS App:** Separate native **SwiftUI + AVPlayer** client sharing the exact same platform-agnostic backend JSON contracts.
2. **Authentication & Multi-Profile Flow**
   - **QR / 6-Digit Device Pairing** (approve in 1 tap from an already-signed-in phone/web browser) + **Username/Password TV form fallback**.
   - **Stateless Bearer Access Tokens + Rotating Refresh Tokens** alongside existing web session cookies, preserving full **Who's Watching Profile + 4-digit PIN + Kids Mode** parity across Web, TV, and Mobile.
3. **Hybrid Playback Priority (`Vidy` -> `Server 1` -> `Direct Auto`)**
   - Preserve user server priority: **Vidy (`www.vidy.st`)** and **Server 1 (`embed.pstream.cfd`)** first, followed by server-side direct streams (`STREAM_API_URL` via [media-streams.js](file:///C:/Users/ashut/Downloads/cinebase/services/media-streams.js) & `ANIVEXA_URL` via [anivexa.js](file:///C:/Users/ashut/Downloads/cinebase/services/anivexa.js)).
   - **Option A (Headless WebView Extractor -> Media3 ExoPlayer, 5s timeout):** Sniff `.m3u8` / `.mp4` / `.vtt` + client-IP-bound `Referer`, `User-Agent`, and `Cookie` on-device and play in hardware-accelerated native **ExoPlayer**.
   - **Option B (Automatic Ad-Shielded WebView Fallback):** If extraction times out or uses encrypted MSE blobs, automatically promote an ad-blocked, popup-locked WebView with D-pad/media-key controls.
4. **Single Backend & Monorepo Layout**
   - Extend the existing Express/Vercel backend ([server.js](file:///C:/Users/ashut/Downloads/cinebase/server.js), [api/index.js](file:///C:/Users/ashut/Downloads/cinebase/api/index.js)) with versioned JSON endpoints under `/api/v1/*` and Turso storage ([db.js](file:///C:/Users/ashut/Downloads/cinebase/db.js)).
   - House the Android TV project cleanly in `apps/tv-android/` inside this repository.
5. **Phased Delivery**
   - **V1 Core:** Left Navigation Rail (`Search`, `Home`, `Movies`, `Series`, `Anime`, `My List`), `Who's Watching` + PIN Lock + QR Pairing, `Title Detail` + Episodes + Cast preview, and the **Hybrid ExoPlayer/WebView Player** with Resume Sync & Auto-Next Episode.
   - **V1.1:** Person/VA Detail screens, Cast Follow + Release Notification Feed, and Android TV Launcher **Watch Next / Continue Watching** channel integration.

---

## 2. Backend Changes (`Express + Turso`)

Currently, catalog routes in [routes/site.js](file:///C:/Users/ashut/Downloads/cinebase/routes/site.js) (`GET /`, `/discover`, `/search`, `/m/:id`, `/tv/:id`, `/a/:id`, `/t/:id`, `/person/:id`) return server-rendered EJS HTML, and [middleware/auth.js](file:///C:/Users/ashut/Downloads/cinebase/middleware/auth.js) redirects unauthenticated requests to `/login`. We will keep 100% backward compatibility with the web app while exposing a fast, cacheable JSON API.

### 2.1 Shared Data Services Refactor
- Extract pure data assembly functions out of [routes/site.js](file:///C:/Users/ashut/Downloads/cinebase/routes/site.js) into a shared catalog helper module (`services/catalog.js`):
  - `getPublicHomeRows()` & `getPersonalProfileRows(profileId)` (so public catalog JSON can be edge-cached independently of per-profile Continue Watching / Watchlist!)
  - `getDiscoverCatalog(query)`
  - `searchCatalog(query)`
  - `getTitleDetail(source, id)` (`movie`, `tv`, `anime`, `local`)
  - `getPersonDetail(source, id)` (`tmdb`, `anime`)
- Update [routes/site.js](file:///C:/Users/ashut/Downloads/cinebase/routes/site.js) EJS routes to consume `services/catalog.js` with zero duplicated logic.

### 2.2 Database Additions ([db.js](file:///C:/Users/ashut/Downloads/cinebase/db.js))
Add two lightweight tables alongside `users`, `profiles`, `watchlists`, and `watch_history`:
- `device_auth_codes`: `id`, `device_code_hash`, `user_code` (6-char uppercase e.g. `K7M-9XP`), `device_name`, `platform`, `status` (`pending` | `approved` | `consumed`), `user_id`, `expires_at`, `created_at`.
- `api_tokens`: `id`, `user_id`, `active_profile_id`, `refresh_token_hash`, `device_name`, `platform`, `expires_at` (90 days), `last_used_at`, `created_at`, `revoked_at`.

### 2.3 Dual Auth & Token Middleware ([middleware/auth.js](file:///C:/Users/ashut/Downloads/cinebase/middleware/auth.js))
- Introduce HMAC-SHA256 signed short-lived **Access Tokens** (15-min TTL, payload: `{ uid, pid, role, isKids, tid, exp }`) using `process.env.API_TOKEN_SECRET || process.env.SESSION_SECRET`.
- Add `attachApiAuth` & `requireApiUser` for `/api/v1/*`:
  - Accepts `Authorization: Bearer <accessToken>` OR valid Express session cookie.
  - Strictly returns `401 { error: 'unauthorized' }` JSON (never HTML redirects!).
  - Enforces Kids Mode restrictions server-side when `isKids` is active in the token/session.

### 2.4 Versioned `/api/v1/*` Endpoints (`routes/api-v1.js`)

| Endpoint | Cache Policy | Purpose |
| --- | --- | --- |
| `POST /api/v1/auth/device-code` | `no-store` | TV requests QR URL (`https://<host>/pair?code=...`) + 6-char `user_code` + `device_code` + 5s `interval` |
| `POST /api/v1/auth/device-poll` | `no-store` | TV polls until user approves on `/pair`; returns `accessToken`, `refreshToken`, `user`, `profiles` |
| `GET` & `POST /pair` | `no-store` | Web pairing page (uses `requireUser` on browser) to enter/confirm 6-char TV code in 1 tap |
| `POST /api/v1/auth/login` | `no-store` | Fallback username/password JSON login (rate-limited via `loginLimiter`) |
| `POST /api/v1/auth/refresh` | `no-store` | Rotates refresh token (`api_tokens`), re-issues 15m `accessToken` |
| `POST /api/v1/profiles/:id/switch` | `no-store` | Validates PIN (`pinLimiter`), updates `api_tokens.active_profile_id`, returns fresh `accessToken` with new `pid` |
| `GET /api/v1/me/bootstrap` | `private, no-store` | Single round-trip startup payload: user, profiles, active profile, `continueWatching`, `watchlistIds`, `unreadNotificationCount` |
| `GET /api/v1/home` | `public, s-maxage=300, stale-while-revalidate=600` | Hero items + public rows cached on Vercel Edge |
| `GET /api/v1/discover` & `/categories` | `public, s-maxage=300, stale-while-revalidate=600` | Filtered/paginated browse rows for Movies, Series, Anime |
| `GET /api/v1/search` & `/suggest` | `public, s-maxage=120, stale-while-revalidate=300` | Unified multi-source search |
| `GET /api/v1/title/:source/:id` | `public, s-maxage=300, stale-while-revalidate=600` | Full metadata, seasons/initial episodes, cast, similar, and normalized `playerOptions` (`vidy`, `embed.pstream.cfd`, direct servers) |
| `GET /api/v1/episodes/:tvId/:season` & `/anime/:id/:chunk` | `public, s-maxage=3600` | Season / anime chunk episode lists |
| `GET /api/v1/streams/media` & `/anime/:id/:ep` | `private, max-age=300` | Wraps `mediaStreams.getMediaStreams` & `anivexa.getWatchSources` cleanly for Bearer clients |
| `GET/POST/DELETE /api/v1/watchlist*` & `/history*` | `private, no-store` | Reuses validated logic from [routes/profiles.js](file:///C:/Users/ashut/Downloads/cinebase/routes/profiles.js) under `requireApiUser` |

> **Important Security Note:** Revisit the `ERR_ERL_KEY_GEN_IPV6` startup warning observed in [routes/profiles.js](file:///C:/Users/ashut/Downloads/cinebase/routes/profiles.js#L20) (`pinLimiter` `keyGenerator`) using `ipKeyGenerator(req.ip)` from `express-rate-limit` so IPv6 rate-limiting stays clean on `/api/v1/profiles/:id/switch` as well.

---

## 3. Achieving Netflix / Crunchyroll 60fps Smoothness on Android TV

Streaming TV sticks (Google TV / Fire TV / Android TV boxes) typically have slower CPUs, 1.5–2 GB RAM, and strict compositor budgets. To feel indistinguishable from Netflix/Crunchyroll:

### 3.1 Instant Launch & Zero Network Wait
1. **Local Disk Snapshot (Room DB):** Cache the last Home rows, Hero metadata, and Continue Watching locally. Cold-starting the TV app renders a complete scrollable screen in **<100ms**, then reconciles quietly against `GET /api/v1/home` + `/api/v1/me/bootstrap`.
2. **R8 Full Mode + Baseline Profiles:** Generate a Jetpack Compose **Baseline Profile** covering app launch, D-pad rail switching, fast horizontal row scrolling, and Player initialization so ART pre-compiles hot UI paths into native code inside the APK.
3. **Edge-Split Payloads:** Keep `/api/v1/home` completely unauthenticated so **Vercel Edge CDN (`s-maxage=300`)** serves catalog JSON in ~30–60ms without waiting for a serverless Node cold start or Turso query, while `/api/v1/me/bootstrap` merges Continue Watching asynchronously.

### 3.2 60fps D-Pad Focus Engine & Rendering (`androidx.tv:tv-material`)
1. **GPU-Only Focus Animations:** On card focus (`onFocusChanged`), animate *only* `graphicsLayer { scaleX; scaleY; alpha }` (e.g., `1.0f -> 1.07f`, `120ms` `FastOutSlowInEasing`) and a crisp border highlight. **Never** animate layout bounds (`Modifier.size` / `padding` / elevation shadows on low-end GPUs), preventing per-frame re-measure spikes.
2. **Focus Restoration (`FocusRequester` + `focusRestorer()`):** Navigating `Home -> Detail -> Back` restores focus to the **exact episode/poster card** you opened rather than resetting to top-left. Navigating left from card index 0 opens the expanding **Left Navigation Rail** seamlessly without losing vertical scroll context.
3. **250ms Hero Backdrop Debounce:** Rapidly tapping Right across 8 cards cancels pending Hero backdrop switches and detail/stream pre-fetches until focus rests for `250ms`, preventing decoded-bitmap thrashing.
4. **Strict Image Sizing & Coil Lookahead Cache:**
   - Map TMDB image URLs strictly to device pixel needs (`w342` for poster cards, `w780`/`w1280` for Hero/Episode backdrops — never `original`).
   - Enable `Bitmap.Config.HARDWARE`, `25%` memory cache, `250 MB` disk cache, and a **+2 item horizontal/vertical lookahead prefetcher** inside `LazyRow` / `LazyColumn`.

### 3.3 Native Hybrid Playback Engine (`:core:player`)
1. **Detail / Focus Pre-Warming:** When opening a Title Detail screen (or dwelling >600ms on Continue Watching), silently pre-fetch:
   - Exact resume `progress_seconds` from `/api/v1/history/progress/...`
   - Background `/api/v1/streams/media` or `/api/v1/streams/anime` candidate list (ready before the user clicks **Play**!).
2. **Stage A — Direct / Extracted Native Media3 ExoPlayer:**
   - If the selected/priority source is `vidy` (`www.vidy.st`) or `embed.pstream.cfd` (**Server 1**):
     - Launch an invisible, hardware-stripped `WebView` (`1x1`, off-screen, images blocked except required scripts) with `shouldInterceptRequest` + a tiny JS `fetch`/`XHR`/`video.src` hook.
     - Capture the first valid `.m3u8` / `.mp4` / `.vtt` subtitle response along with its exact `Referer`, `Origin`, `User-Agent`, and `CookieManager` cookie header within a **5.0s budget**.
     - Immediately destroy the extractor `WebView` and hand the stream + headers to `ExoPlayer` backed by a custom `OkHttpDataSource.Factory`.
   - If the user picks `Auto (Direct)` / `Anivexa Servers 2–11`, feed the backend `directUrl` (+ `referer`) or `/api/anime/proxy` (for FlixCloud XOR-unwrapped manifests) directly into **ExoPlayer** with zero WebView overhead (~0.5s startup).
   - **ExoPlayer Tuning:**
     - Render onto **`SurfaceView`** (hardware overlay plane; lower power & zero compositor texture copy for crisp 1080p/4K HDR).
     - Tuned `DefaultLoadControl`: `minBufferMs = 15_000`, `maxBufferMs = 50_000`, `bufferForPlaybackMs = 1_500`, `bufferForPlaybackAfterRebufferMs = 3_000`.
     - **Binge-Ready Pre-Buffering:** At `85%` episode progress (or `90s` remaining), resolve the **next episode's stream URL** in the background and show a Netflix-style `"Next Episode in 10s"` countdown overlay — D-pad `Enter` starts the next episode instantaneously!
     - **Subtitle, Audio & Seek Thumbnails:** Full native D-pad OSD (`DPAD_LEFT/RIGHT` 10s/30s progressive seek, subtitle style/track chooser, server switcher `Vidy -> Server 1 -> Direct Auto`, speed control, audio selector Sub/Dub).
3. **Stage B — Automatic Ad-Shielded WebView Fallback:**
   - If `Vidy` or `Server 1` fails extraction after 5s (anti-bot challenge, opaque MSE blob, etc.), smoothly switch to an in-player **Ad-Shielded WebView** (`shouldInterceptRequest` ad/tracker domain filter + `shouldOverrideUrlLoading` blocking all external popups/redirects + JS injection mapping TV remote `KEYCODE_MEDIA_PLAY_PAUSE` / `DPAD_LEFT` / `DPAD_RIGHT` cleanly to player controls + fallback virtual cursor toggle).
4. **Reliable Progress Sync (`watch_history`):**
   - Persist resume position locally in Room every `5s`, and batch-sync to `POST /api/v1/history` every `15s`, on Pause, on Episode transition, and on Player exit (using `NonCancellable` coroutine scope so pressing Back never drops the final save).

---

## 4. Android TV Module Structure (`apps/tv-android/`)

```text
apps/tv-android/
├── core/
│   ├── model/        # Kotlinx-serialized DTOs shared by TV & future Android mobile
│   ├── network/      # Ktor/OkHttp, Bearer + Refresh Authenticator, /api/v1 client
│   ├── data/         # Room offline cache, Encrypted DataStore, Repositories (SWR)
│   └── player/       # Media3 ExoPlayer controller, Headless WebView Sniffer, Ad-Shielded WebView
├── feature/
│   ├── auth/         # QR / 6-digit pairing screen + Profile & PIN grid
│   ├── home/         # Hero carousel + staggered LazyRow showcase + Left Rail
│   ├── search/       # Android TV SpeechRecognizer voice search + grid results
│   ├── detail/       # Title hero, Play/Resume CTA, Season/Episode list, Cast strip
│   └── settings/     # Preferred default server (Vidy/Server 1/Direct), Auto-next, Sign out
└── app-tv/           # Leanback Android TV Application, Compose TV Navigation, Baseline Profile
```

> **Future Android & iOS Readiness:** Because `:core:model`, `:core:network`, `:core:data`, and `/api/v1/*` have zero TV-UI assumptions, adding `:app-mobile` (Android phone Compose) requires only touch-friendly UI screens, and building the **SwiftUI + AVPlayer** iOS app consumes the exact same `/api/v1/*` OpenAPI-style JSON schema and `WKWebView` `WKContentRuleList` + `WKURLSchemeHandler` / JS stream hook + `AVURLAsset` header injection.

---

## 5. Phased Execution Roadmap

### Phase 1 — Backend `/api/v1/*` & Device Auth Foundation (Node.js / Express)
1. Extract shared data loaders into `services/catalog.js` and verify zero regression in existing web EJS routes.
2. Add `device_auth_codes` & `api_tokens` tables to [db.js](file:///C:/Users/ashut/Downloads/cinebase/db.js) (both Turso and `node:sqlite`).
3. Implement token auth middleware + `/pair` web flow + `routes/api-v1.js` + fix `ERR_ERL_KEY_GEN_IPV6` in [routes/profiles.js](file:///C:/Users/ashut/Downloads/cinebase/routes/profiles.js).
4. Write automated `scripts/verify-api-v1.js` alongside `scripts/verify-prod.js`.

### Phase 2 — Android TV Skeleton, Auth & 60fps Browse UX (`apps/tv-android/`)
1. Scaffold multi-module Gradle project (`minSdk 26`, `targetSdk 35`, Jetpack Compose for TV `tv-material`, Media3, Coil, Room, Ktor/OkHttp).
2. Implement QR / 6-digit Pairing screen + Username/Password fallback + Netflix-style Profile & PIN picker.
3. Implement Left Navigation Rail + Cached Home Hero/Rows + Discover Tabs (`Movies`, `Series`, `Anime`, `My List`) + Voice/D-pad Search + Title Detail & Episode picker with full focus restoration.

### Phase 3 — Hybrid Playback Engine & Auto-Next
1. Implement Media3 `ExoPlayer` screen with custom D-pad OSD, subtitle/track switcher, and `watch_history` sync.
2. Build the 5s Headless WebView Stream Sniffer for `Vidy` & `Server 1` (`embed.pstream.cfd`) with automatic Ad-Shielded WebView fallback and pre-buffered Auto-Next Episode countdown.
3. Tune **Baseline Profiles**, Coil sizing/prefetching, and R8 release build profiling.

### Phase 4 — V1.1 & Multi-Device Expansion
1. Port Person/VA detail pages, Cast Follow toggle, and Notification Feed (`/api/v1/people/*`, `/api/v1/notifications`) to TV.
2. Publish `Watch Next` / `Continue Watching` cards directly onto the Android TV OS Home Launcher.
3. Add `:app-mobile` (Android phone) & begin SwiftUI + `AVPlayer` iOS app against the locked `/api/v1/*` API.

---

## 6. Verification Plan

1. **Backend Automated Checks:**
   - Run existing `scripts/verify-prod.js` (`16/16` pass) to ensure zero web regressions.
   - Add & run `scripts/verify-api-v1.js` covering: QR pairing (`device-code` -> `/pair` approve -> `device-poll`), Bearer access + refresh rotation, Kids Mode enforcement, Profile/PIN switch token updates, Edge cache headers on `/api/v1/home`, Watchlist/History persistence, and Stream endpoints (`/api/v1/streams/media`, `/api/v1/streams/anime`).
2. **Android TV Build & Playback Checks:**
   - Gradle unit tests (`./gradlew testDebugUnitTest`) for token refresh, SWR cache invalidation, and URL/Referer sniffer parsing rules.
   - Instrumented Compose UI / Macrobenchmark test on Android TV Emulator (`API 33/34 Google TV`) measuring frame timings (`P95 < 16.6ms` during fast D-pad row scrolling) and verifying focus restoration across `Home -> Detail -> Back`.
   - End-to-end playback test verifying: (a) Direct Anivexa/Stremio `.m3u8` in `ExoPlayer`, (b) `Vidy` / `Server 1` headless extraction into `ExoPlayer`, (c) forced extraction timeout triggering seamless Ad-Shielded WebView fallback, and (d) `watch_history` persistence across TV + Web browser.

---

*Please review this plan and confirm if you'd like me to proceed with **Phase 1 (Backend `/api/v1/*` + QR Auth)** first, or if you'd like any adjustments to the architecture or scope.*

---

## 7. Hybrid Provider Resolver, Skip Markers & `movy.sx`-Style Player UI (Web + TV/Mobile Ready)

Inspired by the clean, MIT-licensed architecture patterns in `Dhairya3391/kari` (excluding any anti-bot/CAPTCHA bypass scrapers), CineBase uses a **hybrid resolver**: Option A runs directly inside Node.js/Express (zero extra hosting, works on Vercel/local dev), and Option B is an **optional, always-on Go sidecar** (`services/provider-sidecar/`) sharing the exact same JSON contract.

### 7.1 Locked Decisions
1. **Default Player (Web):** Keep **`Vidy (Default)`** as the fallback-safe default for now while upgrading **`Artplayer (Auto)`** and **Anime Servers 2–11** with the `movy.sx`-style UI, Skip Intro/Outro/Recap, and ranked direct streams. Designed so switching the default to `Artplayer (Auto)` later is a single-line config toggle.
2. **Skip Intro / Outro / Recap UX:** Floating **"Skip Intro / Skip Outro / Skip Recap"** pill + seekbar colored segment markers, plus an optional **Auto-skip** toggle (`localStorage`, **OFF** by default).
3. **Stream Ranking & Grace Window:** Replace `Promise.any` with parallel fan-out + a short grace window (`~1000ms` after the first healthy response). Rank streams by:
   - Saved quality (`cinebase.quality`) or **`1080p -> 720p -> 4K -> highest`**
   - Audio language preference (anime `sub` keeps original Japanese audio; `dub` prefers English)
   - Soft-subtitle availability bonus
   - Provider health score (EWMA latency + failure rate + cooldown circuit breaker)
4. **Scope & Placement:** All 3 phases live in this repo on `redirect-fix`:
   - **Option A (Node.js):** `services/provider-health.js`, `services/stream-ranker.js`, `services/skip-markers.js`, `services/jellyfin.js`, `services/provider-resolver.js` + upgraded `services/media-streams.js` & `services/anivexa.js`
   - **Player UI:** `movy.sx`-style `Artplayer` overlay (floating center Play/Pause + `-10s` / `+10s`, Skip Intro pill & seekbar markers, zero sticky mobile tap highlight, preserving the `de0e6ce` mobile fullscreen auto-hide fix)
   - **Option B (Optional Go Sidecar):** `services/provider-sidecar/` (stdlib Go HTTP server exposing `/v1/streams`, `/v1/skip`, `/v1/health`, protected by `X-CineBase-Key`, with `Dockerfile` + Render config), wired with automatic timeout fallback to Option A when `PROVIDER_SERVICE_URL` is configured.

### 7.2 Shared Sidecar / Node API Contract
| Endpoint | Purpose |
| --- | --- |
| `GET /api/media/watch` | Movies/Series ranked direct streams (Go sidecar if `PROVIDER_SERVICE_URL` healthy -> Node Stremio + optional Jellyfin fallback) |
| `GET /api/anime/watch/:anilistId/:ep` | Anime ranked direct streams (Go sidecar if configured -> Node Anivexa + `ANIME_API_URL` fallback) |
| `GET /api/skip` | Intro/outro/recap timestamps from **AniSkip**, **AnimeSkip** (optional key), and **IntroDB**, TTL-cached |
| `GET /api/providers/health` | Per-provider latency, success/failure counts, and circuit-breaker cooldown status |

### 7.3 New Optional Environment Variables
| Variable | Purpose |
| --- | --- |
| `STREAM_API_URL` | Comma-separated Stremio-compatible addons (existing) |
| `ANIVEXA_URL` / `ANIME_API_URL` | Anime HLS API instances (existing) |
| `JELLYFIN_URL` / `JELLYFIN_API_KEY` | Optional self-hosted Jellyfin direct stream provider |
| `PROVIDER_SERVICE_URL` / `PROVIDER_SERVICE_KEY` | Optional always-on Go sidecar base URL & shared `X-CineBase-Key` secret |
| `ANIME_SKIP_CLIENT_ID` | Optional AnimeSkip GraphQL client ID (AniSkip & IntroDB require no key) |

> **Security Scope:** Both Option A and Option B strictly integrate legitimate, configured, self-hosted, or public community APIs (Stremio addons, Jellyfin, Plex, Anivexa, AniSkip, AnimeSkip, IntroDB). No CAPTCHA/anti-bot bypass or sealed-gate scrapers are included.
