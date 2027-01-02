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
| `:core:player` | Playback engine: Media3 ExoPlayer setup (15–50 s buffer), server ordering, embed-URL building, the 8-second headless WebView stream sniffer (Stage A), the ad-shielded WebView fallback (Stage B), next-episode logic. Pure parts unit-tested. |
| `:core:presentation` | ViewModels shared by both apps: title detail (seasons, resume point, My List) and the hybrid player (stage machine, server hand-over, progress sync, auto-next). |
| `:feature:auth` | QR / 6-character pairing, username/password fallback, Who's Watching + PIN. |
| `:feature:home` | Home (debounced hero + rows, Continue Watching / My Watchlist first), Movies / Series / Anime browse grids with genre chips, My List. |
| `:feature:search` | Letters beside the results, searching as you type (`/api/v1/find`: ranked, typos fixed). The TV's own keyboard opens only when asked for: on Fire TV it covers the results, but it can listen and be used from a phone. |
| `:feature:detail` | Title page: Play/Resume, My List toggle, season tabs + episodes, cast, related, more like this. |
| `:feature:settings` | Switch profile, default server, auto-next, sign out. |
| `:feature:player` | Player screen in the style of the Apple TV (tvOS) player: thin progress bar, round glass buttons (Subtitles, Audio, Server, Playback, Next), frosted popover menus, Info / Episodes tabs, skip and scrub, "Up Next" card; glass menu for the WebView player. See "TV player controls". |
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
`cinebase.baseUrl` (gradle.properties, the same as the TV app); for a server on this computer add
`-Pcinebase.baseUrl=http://10.0.2.2:3000` (emulator) or `http://YOUR-PC-IP:3000` (phone).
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
  8 s. The first `.m3u8` / `.mp4` request it makes is captured with its `Referer` / `Origin` / `Cookie`
  headers and played in ExoPlayer, so the remote, subtitles and resume work natively.
- **Stage B:** if nothing was captured, or ExoPlayer can't play the captured stream, the embed page
  itself is shown full screen in a WebView that refuses pop-ups, blocks off-site redirects and answers
  known ad hosts with nothing. The remote's arrows go to the page; play/pause and fast-forward/rewind
  keys are mapped. **Back** opens a menu (server, reload, exit).
- **Direct (Auto) asks Kari first**, the way the website's player does (`KariApi`, `DirectStreamResolver`):
  a quick answer for the TMDB id (`/api/stream?startup=quick`; **Search All Sources** asks
  `startup=full&all=1`), else Kari's search → episodes → stream, trying up to 3 results that match the
  TMDB / AniList id (a different title or a missing episode never plays). Each Kari stream is tried
  through Kari's proxy first (as the website and the server do), then at its own host with the headers
  Kari names; Vidora sources go last. Kari's address comes from `-Pcinebase.kariUrl=https://…` or,
  when that is empty, from the CineBase server's `GET /api/v1/kari`: the Kari `services/kari-tv.js`
  uses (`KARI_API_URL`, else its built-in address), or nothing when `KARI_API_KEY` is set, since that
  key must stay on the server. The CineBase token is never sent to Kari. Kari is woken while a title page is open
  (it sleeps on a free host), gets up to 75 s (45 s for anime), and when it is unreachable it is skipped
  for 2 minutes.
- **Direct without Kari** (not configured, down, or nothing found): `/api/v1/streams/media` (which
  itself asks Kari for a quick answer before its other sources) or `/api/v1/streams/anime/:id/:ep`
  (Sub and Dub for anime).
  Streams that need a Referer, or whose playlist is encrypted, go through
  `/api/v1/streams/proxy` with the Bearer token; others are fetched straight from the host.
  The token is only ever sent to the CineBase server, never to stream hosts.
- A server that can't play the title hands over to the next untried server automatically. Before
  that, a stream gets one retry after a network error, and one retry without its side-loaded subtitle
  files if one of them broke it (a 404, or SRT served under a .vtt name).
- **Progress** is written to Room every 5 s and sent to `/api/v1/history` every 15 s, on pause, on
  episode change and on exit (it finishes even after the screen closes), using the same
  `media_type` / `media_id` keys as the website, so Continue Watching and resume points are shared
  between the TV and the web. Nothing is saved until the duration is known (leaving while it loads
  keeps the old resume point), and progress or "ended" from anything under 2 minutes on an embed
  page (an ad) is ignored.
- **Auto-next:** at 85 % (or 90 s left) the next Direct episode is resolved in the background; in
  the last 10 s a "Next episode in Ns" card appears, and the next episode starts at the end when
  Settings → auto-next is on.
- **Fire TV:** audio focus (Alexa ducks or pauses the film), a media session (Alexa "pause / resume /
  rewind", HDMI-CEC TV remotes, Now Playing), a 40 MB buffer cap on 1–1.5 GB sticks, decoder fallback,
  nothing starts playing while the app is behind the home screen (a stream that resolves after Home
  stays paused, and the embed page's video pauses), and a killed or missing WebView hands over to the
  next server instead of crashing the app.

## TV player controls

Modelled on the tvOS system player (`feature/player`: `TransportBar.kt`, `GlassMenu.kt`, `Glass.kt`,
`TvGlyphs.kt`, `TvStyle.kt`; wiring in `PlayerScreen.kt` → `TvPlayerControls`).

- **Layout:** title bottom-left with "S1 E3 · Episode name" above it; round glass buttons on the
  right; a thin progress bar with the elapsed time riding under the playhead and the remaining time
  at the right end; "Info" and "Episodes" tabs under the bar. Text is Inter (OFL, the closest free
  face to SF Pro; `INTER-LICENSE.txt`), sizes are tvOS points halved (1920×1080 = 960×540 dp).
- **Glass:** Android can't blur a video SurfaceView (RenderEffect needs API 31; Fire OS 8 is API 30).
  While glass is on screen, a 128×72 copy of the video frame is taken with `PixelCopy` every
  300 ms (800 ms when paused) on a worker thread (up to Android 13 the copy blocks its thread),
  box-blurred there and drawn behind each glass shape; a dark tint keeps text readable over bright
  scenes. If copying keeps failing (DRM), a plain tint is used and it retries every 5 s.
- **Remote:**

  | Where | Key | Does |
  | --- | --- | --- |
  | Controls hidden | OK | play / pause and show the controls |
  | | ◀ ▶, Rewind / Fast-forward | skip 10 s (round "10" indicator, presses add up) and show the controls; hold to scrub |
  | | ▲ / ▼ | show the controls / show them with the Info panel |
  | Progress bar | ◀ ▶ | skip 10 s while playing; while paused, or held, scrub (10 s → 30 s → 90 s steps) with a time bubble; release / OK jumps, Back cancels |
  | | ▲ / ▼ | buttons / tabs |
  | Buttons | ◀ ▶, OK | move, open the menu (Subtitles, Audio, Server, Playback › Speed / Quality) or play the next episode |
  | Tabs | ◀ ▶, ▼ / OK | switch Info / Episodes, enter the episode row (OK plays an episode) |
  | Anywhere | Menu ☰ / Captions | open or close the Subtitles menu |
  | Anywhere | Back | one level out: menu page → menu → panel → tabs → controls → exit |
  | Up Next card | OK / Back | its focused button / dismiss the card (one press) |

  Controls hide after 5 s while playing (12 s on the Info / Episodes panel) and stay up while paused;
  the screen may sleep (screensaver) while paused. Focus is tracked in state rather than with Compose
  focus, so it can't be lost while layers fade; TalkBack / VoiceView hear where it is through a live
  region. The release of any key the controls used is consumed too, so an OK that resumes playback can't
  click the Up Next card that appeared meanwhile. The layout stays left-to-right in every language.

- **Server button** (rack icon): every server for the title with a tick on the playing one ("Kari" next
  to Direct (Auto) when Kari found its stream), and **Search All Sources**, which asks Direct (Auto)
  for every source it knows and continues from the same point.
- **Quality** (Playback › Quality) offers **4K, 1080p and 720p**. Each is a ceiling: adaptive (HLS)
  streams play the best size at or below it and still drop lower when the connection can't keep up;
  when the server sends each size as a stream of its own, the player moves to the one of that size.
  Sizes go by the frame, so a 1920×800 scope film counts as 1080p. A note says when the video has
  nothing bigger ("This video goes up to 1080p."). Every video starts at **Settings → Default
  resolution** (1080p unless changed); a pick in the menu lasts for that video only.

- **Playground (debug builds only):** the same controls on a public sample stream, no server or sign-in:

  ```
  adb shell am start -n com.cinebase.tv/.debug.PlayerPlaygroundActivity
  adb shell am start -n com.cinebase.tv/.debug.PlayerPlaygroundActivity --es sample bipbop --el startMs 60000 --ez paused true
  ```

  The default sample is Tears of Steel; `bipbop` is Apple's test stream with subtitle tracks.
  `startMs` near the end (e.g. 724000) shows the Up Next card.

**Windows build note:** if Gradle fails with "Unable to establish loopback connection", the JDK's
Unix-socket pipe can't use a TEMP path with an 8.3 short name. Set
`JAVA_TOOL_OPTIONS=-Djdk.net.unixdomain.tmpdir=<a long-name folder>` for the build.

## What has and hasn't been verified

| Verified | How |
| --- | --- |
| All Kotlin in every module compiles (0 errors, 0 warnings) | `kotlinc` 2.1.0 with the Compose and serialization plugins against the real AndroidX / Media3 / tv-material jars and the Android 15 framework jar |
| 28 unit tests pass | model parsing (incl. person pages / notifications) + website-compatible media keys, token refresh rules, Bearer never sent to other hosts, embed URLs, next episode, server order, sniff rules, ad blocklist, bio clean-up, deep links |
| Server side of playback | `/api/v1/streams/media` → `/api/v1/streams/proxy` → rewritten playlist → segment, end to end against a fake addon/CDN |
| Gradle build of `:app-tv` (debug) and `:app-mobile` (Kotlin), 35 unit tests | Gradle 9.5.1, JDK 17, Android SDK 35 (2026-12-31) |
| TV player controls | Debug playground on an Android TV 13 emulator (1920×1080, xhdpi): controls, menus and sub-pages, Info / Episodes panels and playing an episode, skip, scrub, Up Next, glass over live video |

A release build (`:app-tv:assembleRelease`, R8 on) builds, is signed (see Releasing below), starts, and gets a
sign-in code from the live website (phone emulator, 1 January 2027).

**Not verified yet:** the signed-in app against a live server, a real Fire TV
(glass cost on a Stick Lite, PixelCopy on its video path), and real-world sniffing/WebView behaviour
against the live Vidy / Server 1 pages.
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

**Playback:** Direct first (`/api/v1/streams/…`), then the same servers as the website and the TV app (Settings → Default server).


## Releasing

Release builds talk to `cinebase.baseUrl` in `gradle.properties` (the live website) and are signed with the key named
in `apps/android/keystore.properties`: `storeFile`, `storePassword`, `keyAlias`, `keyPassword`. That file and the key
are not in git. Every update has to be signed with the same key, or TVs refuse it, so keep a backup of both.

1. Raise `versionCode` and `versionName` in `app-tv/build.gradle.kts`.
2. `./gradlew :app-tv:assembleRelease`
3. For the phone, the same in `app-mobile` with `:app-mobile:assembleRelease`.
4. Make the GitHub Release. The names have to stay the same, because the website's `/download` page links to them:
   - TV: `tv-v<version>` with **`cinebase-tv.apk`**, marked as the latest release (`/download` and the Downloader number
     go to the latest one).
   - Phone: `phone-v<version>` with **`cinebase-phone.apk`**, made with `--latest=false` so that it doesn't take the TV
     app's place.
5. In `routes/download.js`, put in the new address, version code, name, SHA-256 and notes of each app. The apps read
   these from `/api/v1/app-version` to offer the update, so publish the release first and push this after it.
