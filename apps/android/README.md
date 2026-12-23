# CineBase for Android TV and Android phones

Native Android TV / Google TV / Fire TV client for CineBase, built with Kotlin, Jetpack Compose
for TV (`androidx.tv:tv-material`), OkHttp + kotlinx.serialization, Room and Coil. It talks to the
existing server's `/api/v1` JSON API (see `../../handoff.md` §4).

**Status: Phase 4 TV features code complete (sign-in, profiles, browsing, playback, person pages, follows + release notifications, Watch Next).** Every Kotlin module compiles
against the real libraries and the unit tests pass, but the app has not yet been built with Gradle
or run on an emulator / TV (see "What has and hasn't been verified" below).

## Modules

| Module | What it holds |
| --- | --- |
| `:core:model` | Pure-Kotlin DTOs for `/api/v1` with lenient parsing (the server mixes numbers, strings and `""` for the same field). Unit-tested. |
| `:core:network` | `ApiClient` (Bearer auth, single-flight token refresh on 401, session-expiry callback) and typed `CineApi`. Pure JVM, unit-tested with MockWebServer. |
| `:core:data` | Encrypted token store, Room snapshot cache (instant cold start), `SessionRepository`, `CatalogRepository`, `LibraryRepository`, `AppPreferences`. |
| `:core:ui` | TV theme, poster cards/rows (GPU-only focus scale, focus restoration), PIN pad, loading/error views, TMDB image sizing. |
| `:core:player` | Playback engine: Media3 ExoPlayer setup (15–50 s buffer), server ordering, embed-URL building, the 5-second headless WebView stream sniffer (Stage A), the ad-shielded WebView fallback (Stage B), next-episode logic. Pure parts unit-tested. |
| `:core:presentation` | ViewModels shared by both apps: title detail (seasons, resume point, My List) and the hybrid player (stage machine, server hand-over, progress sync, auto-next). |
| `:feature:auth` | QR / 6-character pairing, username/password fallback, Who's Watching + PIN. |
| `:feature:home` | Home (debounced hero + rows, Continue Watching / My Watchlist first), Movies / Series / Anime browse grids with genre chips, My List. |
| `:feature:search` | Search-as-you-type + Android TV voice search. |
| `:feature:detail` | Title page: Play/Resume, My List toggle, season tabs + episodes, cast, related, more like this. |
| `:feature:settings` | Switch profile, default server, auto-next, sign out. |
| `:feature:player` | Player screen: D-pad OSD (seek bar, ±10 s / 30 s when held, subtitles, audio, server, speed, next), WebView menu on Back, "Next episode in Ns" card, progress sync. |
| `:feature:person` | Person / voice-actor pages (bio, Known For, filmography), Follow + release-alert toggle, Notifications list. |
| `:app-tv` | Application, manual dependency wiring, navigation, left navigation rail (with unread count), launcher banner, Watch Next publisher, `cinebase://title/...` deep links. |
| `:app-mobile` | **Phone / tablet app** (Material 3, touch): the website's pages in five tabs, its own player for the server's direct streams, and everything behind the profile picture. Uses `:core:*` only, no TV UI. See [Phone app](#phone-app). |

The `:core:*` modules have no TV UI in them; `:app-mobile` reuses them as-is.

## Build and run

Requirements: Android Studio (Ladybug or newer) or JDK 17 + Android SDK 35.

1. Open `apps/android` in Android Studio. It generates the Gradle wrapper and `local.properties`
   on first sync (the wrapper isn't checked in yet; on the command line run `gradle wrapper --gradle-version 8.11.1` once).
2. Point the app at your server. Default is `http://10.0.2.2:3000`, the host machine as seen from
   the Android emulator. Override per build:
   ```
   ./gradlew :app-tv:installDebug -Pcinebase.baseUrl=https://your-cinebase.example
   ```
   Debug builds allow plain `http://` (for a LAN dev server); release builds require HTTPS.
3. Run on an **Android TV (API 33/34) emulator** or a real device with ADB debugging on.
4. Unit tests: `./gradlew :core:model:test :core:network:test :core:player:test :feature:person:test :app-tv:testDebugUnitTest`

**Phone app:** `./gradlew :app-mobile:installRelease` on a phone with USB debugging (`installDebug` works too, but scrolls less smoothly). It talks to the site in
`cinebase.mobileBaseUrl` (gradle.properties); for a server on this computer add
`-Pcinebase.mobileBaseUrl=http://10.0.2.2:3000` (emulator) or `http://YOUR-PC-IP:3000` (phone).
Tests: `./gradlew :core:model:test :app-mobile:testDebugUnitTest`. What was built, decided and tested is in [LOG.md](LOG.md).

## Sign-in flow

1. The TV calls `POST /api/v1/auth/device-code` and shows the code plus a QR to `/pair?code=…`.
2. On a phone or laptop that is signed in to CineBase, scan the QR (or open `/pair` and type the
   code), then tap **Approve**. Kids profiles can't approve.
3. The TV, polling `POST /api/v1/auth/device-poll`, receives its tokens and shows Who's Watching.
4. Picking a profile calls `POST /api/v1/profiles/:id/switch` (PIN pad when needed) and opens Home.

Tokens are kept in `EncryptedSharedPreferences`. Access tokens last 15 minutes; `ApiClient`
refreshes them on a 401 that carries `WWW-Authenticate: Bearer`, sending each refresh token only
once (the server signs out a device that replays an old refresh token after a 30-second grace window).

## Playback (Phase 3)

Pressing Play (or an episode) opens the player with the user's default server first
(Settings → Default server), then the website's order: **Vidy → Server 1 → Direct → other mirrors**.

- **Embed servers (Vidy, Server 1, …), Stage A:** the embed page loads in a hidden WebView for up to
  5 s. The first `.m3u8` / `.mp4` request it makes is captured with its `Referer` / `Origin` / `Cookie`
  headers and played in ExoPlayer, so the remote, subtitles and resume work natively.
- **Stage B:** if nothing was captured, or ExoPlayer can't play the captured stream, the embed page
  itself is shown full screen in a WebView that refuses pop-ups, blocks off-site redirects and answers
  known ad hosts with nothing. The remote's arrows go to the page; play/pause and fast-forward/rewind
  keys are mapped. **Back** opens a menu (server, reload, exit).
- **Direct:** `/api/v1/streams/media` or `/api/v1/streams/anime/:id/:ep` (Sub and Dub for anime).
  Streams that need a Referer, or whose playlist is encrypted, go through
  `/api/v1/streams/proxy` with the Bearer token; others are fetched straight from the host.
  The token is only ever sent to the CineBase server, never to stream hosts.
- A server that can't play the title hands over to the next untried server automatically.
- **Progress** is written to Room every 5 s and sent to `/api/v1/history` every 15 s, on pause, on
  episode change and on exit (it finishes even after the screen closes), using the same
  `media_type` / `media_id` keys as the website, so Continue Watching and resume points are shared
  between the TV and the web.
- **Auto-next:** at 85 % (or 90 s left) the next Direct episode is resolved in the background; in
  the last 10 s a "Next episode in Ns" card appears, and the next episode starts at the end when
  Settings → auto-next is on.

Remote: OK = play/pause (controls hidden) · Left/Right = −/+10 s (30 s steps when held) ·
Up/Down/Menu = show controls · Back = hide controls, then exit.

## What has and hasn't been verified

| Verified | How |
| --- | --- |
| All Kotlin in every module compiles (0 errors, 0 warnings) | `kotlinc` 2.1.0 with the Compose and serialization plugins against the real AndroidX / Media3 / tv-material jars and the Android 15 framework jar |
| 28 unit tests pass | model parsing (incl. person pages / notifications) + website-compatible media keys, token refresh rules, Bearer never sent to other hosts, embed URLs, next episode, server order, sniff rules, ad blocklist, bio clean-up, deep links |
| Server side of playback | `/api/v1/streams/media` → `/api/v1/streams/proxy` → rewritten playlist → segment, end to end against a fake addon/CDN |

**Not verified yet:** a Gradle build (manifest, resources, Room's generated code, R8), running on an
emulator or Fire TV, and real-world sniffing/WebView behaviour against the live Vidy / Server 1 pages.
The sniffer depends on those sites' current code; when it finds nothing, the WebView fallback takes over.

**Not built yet (from plan.md):** seek-bar thumbnails, Baseline Profiles (need a connected device to
generate), the phone app and the iOS app (plan.md Phase 4 step 3).

## People, notifications and Watch Next (Phase 4)

- **Person pages:** pick anyone in a title's cast (for anime, the character's voice actor) to see
  their bio, Known For and filmography. **Follow** saves them to the profile; **Alerts on/off**
  controls release notifications (same data as the website's follow button).
- **Notifications** (nav rail, with the unread count): opening the tab asks the server to check
  followed people for new releases; picking one marks it read and opens the title.
- **Watch Next** (Android TV / Google TV home screen): the active profile's Continue Watching
  (up to 10, 2–95 % watched) is mirrored into the system "Watch Next" row and refreshed after every
  pause / exit. Cards open `cinebase://title/{source}/{id}`. Switching profile replaces the cards;
  signing out removes them; a card the user removes from the row isn't put back.
  **Fire TV doesn't have this row** for third-party apps (its launcher integration needs an Amazon
  partnership), so there the publisher does nothing.

## Phone app

`:app-mobile` is the website for a touchscreen. It needs a server with the website's newest `/api/v1` (`feed`, `browse`, `calendar`, `party` …).

| Package | What it holds |
| --- | --- |
| `mobile` | App start, session, navigation and the bottom bar. `Navigator` turns the website's addresses (`/m/603`) into pages, also for `cinebase://` links. `AppEnv` is what every page can reach: navigation, short messages, My List, the long-press menu. |
| `mobile.ui` | Colours of the website's themes, sizes per screen width, cards, rows, buttons. |
| `mobile.home` | Home: slideshow and rows, opened from the last saved copy. |
| `mobile.browse` | Movies, Shows, Anime, catalogue pages with filters, Search, the anime schedule. |
| `mobile.title` | Title and person pages. |
| `mobile.player` | The player, picture-in-picture, watch parties. |
| `mobile.account` | Sign-in, profiles and PINs, My List, lists, Continue Watching, calendar, notifications, settings. |

**Playback:** the phone app plays only the server's own direct streams (`/api/v1/streams/…`). It has no third-party
mirror pages, so a title without a direct stream says "No stream for this title yet".
