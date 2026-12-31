# Implementation checklist

All boxes start empty for fresh verification. K marks inherited behavior, including items that need further testing. Check a box only with evidence. For open items add In progress, Blocked or Deferred and a reason. Keep the IDs stable. See ROADMAP.md for sequencing.

## K — Preserve and independently verify prior work

Draft-one note: every playback file is byte-identical to the packet (player.js, player-init.js, stream-language.js, watch.ejs, kari-client.js, provider-resolver.js, vidsrc.js, hls-proxy.js, media-streams.js, stream-ranker.js, skip-markers.js), and kari-api/ was not edited. Kari was offline here, so items below that need real playback stay open. The local Kari copy was later removed at the owner's request (company restriction); see CLAUDE_HANDOFF.

- [x] K01 — Default Kari for movies — playback.test.js "Movie defaults to Kari and retains mirrors" (8/8 run 2)
- [x] K02 — Default Kari for TV — "Show defaults to Kari and retains mirrors"
- [x] K03 — Default Kari for supported anime — "Anime defaults to Kari and retains mirrors"
- [x] K04 — No unsolicited external iframe — "Movie/Show/Anime never starts an unsolicited iframe"
- [x] K05 — Explicit startup=quick — "movies/tv requests a verified snapshot without pinning one source"
- [ ] K06 — Multi-provider discovery — Blocked: needs Kari running
- [ ] K07 — Recovery on stalled startup
- [ ] K08 — Background full discovery
- [ ] K09 — Prefer 1080p with timely 720p fallback
- [ ] K10 — Auto, 4K and every available resolution
- [ ] K11 — Browser quality preference
- [ ] K12 — Manual stream picker
- [ ] K13 — CC and subtitle selection
- [ ] K14 — Audio language selection
- [ ] K15 — Mobile bottom sheet
- [ ] K16 — Unique sorted resolutions
- [ ] K17 — Verify alternate streams before switching
- [ ] K18 — Keep working picture after failed selection
- [ ] K19 — Retain position across sources
- [ ] K20 — Next episode preloading
- [ ] K21 — Skip intro and credits with reliable timestamps
- [ ] K22 — Thirty-second history threshold and completion edge cases
- [ ] K23 — Verified resolution badges
- [x] K24 — Manual external backups retained — "…retains mirrors" tests; vidsrc.js unchanged
- [x] K25 — Party synchronization — smoke "POST /api/party/:code/sync keeps two viewers together" and party start/end pass
- [x] K26 — Existing proxy and bandwidth limits — verify-api-v1 "App stream proxy needs sign-in and refuses internal addresses" and ticket proxy checks pass (44/44); hls-proxy.js unchanged

K07–K23 remain Blocked: they need real playback through Kari, which was offline (Go not installed). Their code is unchanged.

## P00 — Environment and baseline

- [ ] P00-01 — Inspect published UI read-only — Blocked: the published site needs a sign-in and no test account was supplied; not attempted in run 1
- [x] P00-02 — Inspect local site — 12 pages × 2 viewports captured, all 200 (TEST_RESULTS run 1)
- [ ] P00-03 — Compare remote and packet revisions — Deferred: no Git checkout or GitHub access in this environment; working from the verified packet snapshot
- [x] P00-04 — Preserve dirty files — `verify.cjs` 686/0; untouched copy kept outside the working tree for diffs
- [x] P00-05 — Isolate development environment — loopback preview, preview-only SQLite under website/data, no .env, no production keys
- [ ] P00-06 — Use authorized TMDB key if available — Blocked: no key supplied; sample catalog in use
- [x] P00-07 — Check AniList — /anime renders live AniList hero, Top 10 and rows (evidence/baseline/desktop_anime.png)
- [x] P00-08 — Check Kari connectivity — Go 1.27.5 installed; local Kari (go.mod 1.26.6) built and answered /api/health 200 in 26 s, status ok, cinebaseQuick and verifiedPlayback true, 6 modes. Connectivity only: open-movie playback not measured. Kari was stopped on request, then the local copy was removed (TEST_RESULTS run 3)
- [x] P00-09 — Full discovery or representative fixture mode — representative local mode: sample library plus live AniList, with local filters, moods, provider tiles and categories now working (B section)
- [ ] P00-10 — Restore original title artwork — In progress: library posters and backdrops show (Cinemeta pass for seeded titles); title logos need TMDB
- [x] P00-11 — Browse by Provider — local home tiles now come from the library's platform column (no hardcoded count); live path unchanged
- [x] P00-12 — All platform collections — local /movies?provider=ID filters the library; a service with no titles explains so and offers "Show all services" (tested with Disney+)
- [ ] P00-13 — Trending movies and shows — Blocked: needs a TMDB key
- [ ] P00-14 — Personalized recommendations — Blocked for live rows (needs TMDB); ordering covered by recommend.test.js 6/6
- [x] P00-15 — Representative history and saved titles — seeded viewing entry and list item appear in Continue Watching and My List on home (side browser and evidence/after)
- [x] P00-16 — Enable local seasonal theme for comparison — seeded by preview.cjs
- [x] P00-17 — Verify snow, lights and hat — visible on desktop and mobile home (evidence/baseline)
- [x] P00-18 — Verify movie, series and anime navigation — /movies, /series, /anime, /t/1, /t/2 render 200; smoke suite 32/32
- [x] P00-19 — Baseline screenshots and measurements — evidence/baseline, TEST_RESULTS run 1

## A — Visual polish

- [x] A01 — Desktop hero around 72–75% of viewport — 74% on / and /anime at 1440×900, 1366×768 and tablet (was 68%); 74% also measured in the side browser
- [x] A02 — Responsive mobile hero — phones keep 68svh with 520px minimum and a stronger bottom shade; 320px and landscape checked by screenshot
- [x] A03 — Gradients and contrast — phone title 2.16→4.17:1, meta 3.27→5.82, lede 5.17→7.91 (median pixel, text hidden); desktop lede p95 2.97→3.69
- [ ] A04 — Ambient artwork color — In progress: next slide's colour copy is fetched ahead; only runs for TMDB images, not exercised without a key
- [x] A05 — Smooth slide transitions — 1.2 s cross-fade kept (0.6 s on slow devices)
- [ ] A06 — Authentic title logos with readable fallback — In progress: failed logo now falls back to the text title (tested by injecting a broken logo); logo dimensions need tmdb.js to keep width/height
- [ ] A07 — Backdrop focal points — In progress: slides accept `focal_point`; no data supplies it yet
- [x] A08 — Play, save and info actions — verified working, unchanged
- [x] A09 — Navigation contrast on bright artwork — soft shade behind the header on artwork pages; brightness behind the phone logo 0.184→0.072. Uses :has(); older browsers show no shade
- [x] A10 — Scroll-aware navigation opacity — solid at 24px kept; shade drops to 60% when scrolled
- [ ] A11 — Row spacing — In progress: skeletons now match real row height (desktop 422=422 px, phone 330=330); spacing values not retuned
- [x] A12 — Resume-card hierarchy — play mark, kind · time left with emphasis, focus ring; wide picture loads only near the screen
- [x] A13 — Layered Top 10 presentation — gradient numerals, poster shadow, hover nudge; seen in side browser
- [x] A14 — Provider tile polish — focus ring, press state, initials tile when a logo fails
- [x] A15 — Skeleton states — same size as cards; shimmer off for reduced motion and lite mode; "Loading" for screen readers
- [x] A16 — Broken art fallback and stable dimensions — broken poster becomes a title tile in the same box (cards-check); also resume cards, provider and theme tiles, list posters
- [ ] A17 — Useful empty states — In progress: row switcher empty state and failed-row Try again tested; other pages not audited
- [x] A18 — Responsive hover cards — one reused pop-up on desktop, bottom sheet on touch (cards-check 30/30)
- [x] A19 — Keyboard focus and accessibility — hero (pause, labels, arrows) and rails (arrow keys between cards, labelled groups, disabled end arrows); Shift+F10 opens the card pop-up, Escape returns focus; hero My List button now reports aria-pressed
- [ ] A20 — Consistent design across screens — In progress: same star, play mark and facts on every card template; no full cross-screen audit
- [x] A21 — Optional Christmas snowfall — canvas present; per-device switch kept
- [x] A22 — 40–50% default snow visual intensity — default 0.45 (was 0.52)
- [x] A23 — User-adjustable snow intensity — Settings → Display slider 10–100%, live, also scales flake count; saved on the device (`cb_snow`), applied before first paint, synced across tabs; seen in side browser at 45%
- [x] A24 — Christmas lights — present
- [x] A25 — Santa hat — present
- [x] A26 — Keep overlays clear of text and controls — flakes fade near text: hero text box 3–27 flake pixels vs 647–916 in an empty box; /t/1 0 vs 2343; settings 16 vs 2130
- [x] A27 — No decorations during playback — unchanged on the player; snow now also freezes while a trailer is open
- [x] A28 — Reduced motion — in-app switch now applies without reload (snow removed, twinkle stops, slideshow stays on slide 1); OS setting gives the same result
- [x] A29 — Pause effects in background tabs — snow and slideshow pause on visibilitychange (simulated hidden tab)
- [x] A30 — Admin seasonal availability switch — route and UI exist; smoke "POST /api/admin/christmas rejects a bad value" passes; not flipped on the shared preview
- [x] A31 — Improve expanded card layout — pop-up opens after a 520 ms rest (evidence/final/cards-check)
- [x] A32 — Card rating, genre, year and runtime — shown in the pop-up and sheet
- [x] A33 — Quick Play and My List on cards — Play, My List and More info in the pop-up and sheet
- [x] A34 — Keep popovers on screen — stays inside the window, including the right-most card
- [x] A35 — Avoid accidental hover while scrolling — nothing opens while the page scrolls
- [x] A36 — Touch equivalents — long press opens a bottom sheet with 44 px+ targets; a swipe opens nothing
- [ ] A37 — Investigate optional muted official trailer after 1.5 s hover — Investigated, not built: list cards carry no trailer key, so each title needs an extra request. If wanted: opt-in, fine pointer only, ≥1.5 s rest, muted youtube-nocookie, off on Data Saver, iframe removed on leave
- [ ] A38 — Avoid premature trailer loads and autoplay sound — Investigated with A37; nothing loads today

## E — Performance

- [ ] E01 — Lighthouse baseline — Blocked: Lighthouse not installed; lab timings from tools/shoot.cjs instead (TEST_RESULTS runs 1–2)
- [x] E02 — Measure initial load — cold and warm load, LCP, CLS, requests, DOM per page and viewport (TEST_RESULTS)
- [ ] E03 — Identify and improve LCP — In progress: LCP elements identified (hero/poster IMG, H1 on title pages); warm home LCP 452→276 ms desktop over two after-runs, cold LCP too noisy to claim a gain
- [x] E04 — Prioritize first hero image — `<link rel=preload>` matching the first slide's src/srcset/sizes on /, discover and /anime, fetched once; 8-run A/B: request start 190 vs 197 ms, LCP 460 vs 496 ms (medians, overlapping ranges) — no measurable change
- [x] E05 — Lazy load offscreen images — wide pictures load only for opened or near cards
- [x] E06 — Responsive image sizes — wide pictures rewritten from w1280/original to w780 (w300 on Data Saver)
- [ ] E07 — WebP or AVIF when supported — Not done: needs an image proxy (cost on Vercel)
- [x] E08 — Avoid duplicate image requests — resume cards no longer fetch every /preview up front
- [x] E09 — Deduplicate simultaneous API calls — My List status asked once per title, shared by hero, pop-up, sheet and resume cards (5 calls for 5 titles)
- [ ] E10 — Cache public metadata safely — In progress: /rows `private, max-age=60, stale-while-revalidate=300`, failures no-store; /preview unchanged
- [ ] E11 — Stale-while-revalidate for suitable responses — In progress: as E10
- [x] E12 — Bounded prefetch on intent — capped at 12 pages, never /watch; off on Data Saver, 2G and hidden tabs
- [x] E13 — Restore scroll position — rails return to their position after Back with and without bfcache (432→432)
- [x] E14 — Reduce unnecessary DOM nodes — home DOM 1991→1659 desktop, 1971→1639 mobile (two after-runs); /movies and /series grew (543→944) because local mode now has a hero, filters and moods
- [x] E15 — Optimize long rails without losing keyboard access — arrow keys between cards, labelled groups, offscreen rails skip layout
- [ ] E16 — Profile JS cost — Measured only: home script 18–24 ms, long tasks 215–418 ms
- [x] E17 — Load player dependencies only where required — K: HLS.js and Artplayer load only on /watch; verified unchanged
- [ ] E18 — Reduce unused CSS and JS — Not done: Artplayer skin, anime loader and Who's Watching markup (~36 KB) still on every page; same-site CSS/JS grew about 84 KB (about 13 KB gzipped) from this draft's features
- [ ] E19 — Prevent duplicate listeners — In progress: one handler per job per page; not audited site-wide
- [ ] E20 — Check memory after repeated navigation — In progress: hovering 6 cards adds no pop-up nodes (DOM 1681→1688); repeated navigation not measured
- [ ] E21 — Suspend idle background work — In progress: prefetch, pop-ups, snow and slideshow stop in hidden tabs
- [x] E22 — Adapt motion to slow devices — ≤2 cores, ≤2 GB or Save-Data: 0.6 s plain fade, 60% of flakes, slower step; flakes halve once on sustained late frames; 2-core emulation gave about 58% of snow pixels
- [x] E23 — Respect Data Saver and slow networks — smaller pictures, no prefetch, lite motion
- [x] E24 — Recover from failed APIs — failed row retries once quietly, then Try again loads it in place; retries when back online
- [x] E25 — Isolate individual row failures — other rows unaffected; server cuts any one row off at 6 s (cards-check)
- [ ] E26 — Measure Vercel function costs — Blocked: no Vercel access
- [ ] E27 — Reduce external requests — Measured only: unchanged (17 / 10 / 4 / 32 per page)
- [ ] E28 — Measure query performance before optimization — Not started
- [ ] E29 — Cache versioned assets correctly — Finding: in development `?v=` is computed once at start while files are served immutable, so a running preview serves old JS/CSS after edits until restarted; production uses the commit SHA and is fine. server.js unchanged
- [x] E30 — Lightweight local performance instrumentation — opt-in readout with localStorage `cb_perf=1`

## B — Discovery

- [x] B01 — Unified movie, show and anime results — one ranked list across TMDB, library and AniList with All/Movies/Series/Anime/People tabs; `findAll` shape kept, fields added
- [x] B02 — Actor and director search — library cast/director and AniList staff verified ("nolan"); TMDB /search/person code-read only
- [x] B03 — Typo tolerance — `services/search.js`; "intersteller", "breking bad" (seen in side browser), "atack on titan", "christopher nolen"; deep TMDB correction code-read only
- [x] B04 — Suggestions — new `GET /search/suggest` and ARIA combobox (120 ms debounce, arrows, Enter, Escape)
- [x] B05 — Debounce input — K: inherited 260 ms, kept
- [x] B06 — Cancel stale results — K: inherited AbortController, kept
- [x] B07 — Recent searches per profile — key now scoped to the active profile
- [x] B08 — Year filter — now also works on the local library (SQL)
- [x] B09 — Language filter — now also works locally
- [x] B10 — Genre filter — now also works locally
- [x] B11 — Rating filter — now also works locally
- [x] B12 — Runtime filter — now also works locally
- [x] B13 — Platform filter — local mode uses the platform column; live unchanged
- [ ] B14 — Country filter — In progress: live `with_origin_country` added, code-read only (needs TMDB key); hidden in local mode
- [x] B15 — Sort options — local sorts added, plus "Oldest"
- [x] B16 — Restore filter state — remembered per profile; clean visit shows "Your last filters … Use them again / Forget"
- [x] B17 — Optional hide watched — "Hide what I've watched or started"; local SQL tested, live path code-read only
- [ ] B18 — Improve diversity — In progress: variety from ordering only (B19); title selection unchanged on purpose; not checked against live TMDB
- [x] B19 — Reduce adjacent repetition without removing titles — services/recommend.js spread(): neighbours differ by franchise, source and genre; same titles and card objects; recommend.test.js 6/6
- [ ] B20 — Franchise collections — K: ready-made lists exist (services/lists.js); no change
- [x] B21 — Release and chronological order — "Oldest" sort added; in-universe chronological order not attempted (no reliable data)
- [ ] B22 — Upcoming releases — K: existing Upcoming sort and calendar kept; not re-verified live
- [x] B23 — Quick Watch under 30, 60 and 90 minutes — new `quick` filter key
- [ ] B24 — Trending presentation — Not started in draft one (live data needed)
- [x] B25 — Mood collections — "In the mood for" chips on unfiltered Movies/Shows; local mode shows a mood only when the library has matches; mobile scrolls sideways without page overflow
- [x] B26 — Surprise Me — local mode now picks a library title
- [ ] B27 — Not interested — Deferred: needs storage (SCHEMA_PROPOSAL.md)
- [ ] B28 — Calendar usability — Not started in draft one
- [ ] B29 — Regional discovery — Not started; depends on B14 live verification
- [x] B30 — Retain all current categories — every category kept; /categories now works locally instead of redirecting

## C — Title and episode pages

- [ ] C01 — Backdrop blending — Not started in draft one (existing behaviour kept)
- [ ] C02 — Logo scaling — Not started in draft one
- [ ] C03 — Readable synopsis — Not started in draft one (existing read-more kept)
- [ ] C04 — Metadata hierarchy — Not started in draft one
- [x] C05 — Authorized rating sources with attribution — source badge (Library, AniList or TMDB) with screen-reader text
- [x] C06 — Cast and crew cards — new Crew/Staff row (TMDB creators and key crew, AniList staff, library director); seen on /t/2
- [x] C07 — Actor profiles — K: person pages exist; library cast and crew now link to search
- [ ] C08 — Official trailer browsing — K: inherited, unchanged
- [ ] C09 — Similar titles — K: inherited, unchanged
- [x] C10 — Intelligent Resume — Resume button adds time left ("Resume S1 E3 | 32m left"); progressOf shape kept
- [x] C11 — Start Over — writes {t:0} to the player's own resume key, no player file changed. Risk: depends on the player's key format; a `?start=0` in player-init.js would be cleaner
- [x] C12 — Next aired episode — date, time and countdown; AniList verified live, TMDB code-read only
- [x] C13 — Season selectors — K: inherited, kept
- [x] C14 — Episode progress — K: inherited, kept
- [x] C15 — Watched indicators — K: inherited (browser-local), kept
- [x] C16 — Spoiler protection toggle — "Hide spoilers", saved per profile; seen on /t/2
- [x] C17 — Blur future images and descriptions — unwatched episodes blurred, descriptions hidden while on
- [x] C18 — Season completion — "N of M watched", shown only with real episode data
- [x] C19 — Remaining season runtime — "about Xh left in this season"
- [x] C20 — Series time remaining — "about Yh in the series"
- [x] C21 — Episode search and jump — K: inherited, kept
- [ ] C22 — Verified language and caption availability — Not done: needs verified stream data (Kari offline)
- [ ] C23 — Verified resolution badges — Not done: as C22
- [x] C24 — Unreleased episode messaging — "Airs …" or "Date not announced" with "Not out yet"
- [ ] C25 — Anime numbering, sub and dub compatibility — In progress: 100-episode tabs kept; sub/dub belongs to the player

## F — Mobile and accessibility

- [x] F01 — Floating bottom navigation — K: fixed dock 16px plus safe area, verified
- [x] F02 — Swipe featured slides — left/right swipe changes slides; short and vertical swipes ignored (synthetic touch)
- [x] F03 — Horizontal rail scrolling — rails scroll and restore position; no page overflow
- [x] F04 — Bottom sheets — card sheet on touch; K: existing mobile player sheet untouched
- [x] F05 — Long press with tap alternative — long press opens the sheet, tap still opens the title. Risk: blocks the Android link menu on cards
- [x] F06 — Thumb reach — sheet actions sit at the bottom
- [ ] F07 — iOS safe areas — In progress: header padding includes the top safe area and side notches; not tested on a notched device
- [ ] F08 — Landscape video — Blocked: needs playback (Kari offline); phone-landscape hero layout checked by screenshot
- [ ] F09 — Tablet layouts — In progress: hero 74% at tablet size; full tablet pass not done
- [x] F10 — Touch target sizes — 40–50 px targets in the sheet and rails
- [x] F11 — Avoid scroll-triggered clicks — a scroll never triggers a click (cards-check)
- [x] F12 — No page overflow — no sideways overflow at 390 and 320 px; shoot.cjs overflow check clean on all 24 page runs
- [x] F13 — Keyboard and search — search suggestions are an ARIA combobox (arrows, Enter, Escape); rails and hero keyboard support (A19)
- [ ] F14 — Orientation changes — Not tested on a real device
- [ ] F15 — Fullscreen — Blocked: player, needs Kari
- [ ] F16 — Quality changes — Blocked: player, needs Kari
- [ ] F17 — Subtitle selection — Blocked: player, needs Kari
- [x] F18 — Watch parties — smoke party start, sync and end pass; party.js unchanged
- [ ] F19 — Contrast and assistive technology — In progress: hero/header contrast improved (A03, A09) and hero has slide labels, current dot, pause control and arrow keys; phone titles over very bright art still about 4:1. 2026-12-31: title pages have a main landmark, and the hero dots, "See all" links and Settings recommendation links are now 24 px targets (no control under 24 px on 8 audited pages). Not checked with a real screen reader
- [ ] F20 — Evaluate installable PWA — Deferred to G11

## D — Profiles and personalization

- [ ] D01 — Custom lists — K: inherited (services/lists.js, routes/lists.js); left untouched, smoke /lists 200
- [ ] D02 — Favorites — Deferred: needs storage; proposal in SCHEMA_PROPOSAL.md
- [ ] D03 — Watching, completed, dropped and planned statuses — Deferred: proposal only
- [ ] D04 — Personal ratings — Deferred: proposal only
- [ ] D05 — Likes and dislikes — Deferred: proposal only
- [x] D06 — Viewing statistics — /profile/stats and Settings summary, read-only from the active profile's watch_history; profile-privacy.test.js; seen in preview (1 title, at least 1 min, 0 films finished)
- [x] D07 — Total viewing time — shown as a minimum because only the latest episode per series is stored
- [x] D08 — Favorite genres — local catalogue, AniList and TMDB genres; without a TMDB key only local and AniList titles resolve
- [x] D09 — Completed series — ended series whose last episode reached 90%; checks the 30 newest titles within 3.5 s, others shown as "not determined"
- [ ] D10 — Preferred audio — Blocked: preference lives in player.js localStorage (K-protected); per-profile storage proposed
- [ ] D11 — Preferred subtitles — Blocked: as D10
- [ ] D12 — Preferred quality — Blocked: as D10
- [x] D13 — Private viewing without history or recommendation writes — session-scoped per account and profile; website /api/history and session-cookie /api/v1/history accept but do not store; token clients can send private_viewing:true; kids profiles refused; profile-privacy.test.js 10/10. Limitation: the player still keeps its own browser-local resume point
- [ ] D14 — Cross-device progress conflicts — Deferred: proposal only (local position overrides server in player-init.js)
- [ ] D15 — Home customization — Deferred: needs storage and home.ejs/homeKeys hooks; proposal only
- [ ] D16 — Reorder or hide rows — Deferred: as D15
- [ ] D17 — Recommendation controls — In progress: Settings lists the titles recommendations start from with Remove and undo; seed-source choices need storage (proposal)
- [x] D18 — Confirmed recommendation reset — confirmation dialog states what is cleared and kept; existing DELETE /api/history?all=1 and restore with 30 s undo; verified in headless browser (7 removed, 7 restored)
- [ ] D19 — Profile customization — K: name, avatar, PIN and kids already exist; untouched
- [ ] D20 — Kids profiles and parental controls design — Deferred: design in SCHEMA_PROPOSAL.md
- [ ] D21 — New episode reminders — Deferred: proposal only (external notification work kept separate)
- [ ] D22 — Release reminders — Deferred: proposal only

## T — Release review

- [x] T01 — Run existing tests and new regression tests — `npm run test:unit` 24/24 (playback 8, recommend 6, privacy 10), smoke 32/32, `tools/api-check.cjs` 44/44, `tools/cards-check.cjs` 30/30 (TEST_RESULTS run 2)
- [x] T02 — Check JS syntax and EJS rendering — 67 JS files `node --check`, 54 EJS templates compile, 0 failures
- [x] T03 — Inspect browser console and failed network requests — 48 page runs: only /watch logs the expected Kari-offline errors (same as baseline). Known pre-existing message: "Transition was aborted … ViewTransition opt-in disabled" on some in-browser page changes (e.g. into /anime); guards added in boot.js reduce it but it is browser-generated
- [x] T04 — Responsive screenshots — evidence/after and after-2 (desktop and mobile, 12 pages), plus agent tablet, laptop, 320px and landscape shots
- [x] T05 — Authentication and profile isolation — profile-privacy.test.js 10/10 (other profile, second sign-in, other account), API auth and profile checks 44/44
- [x] T06 — History and watchlist — smoke history and watchlist, API watchlist/history, reset and undo in headless browser
- [x] T07 — Navigation, filters and search — smoke pages, discovery agent checks, side-browser checks
- [ ] T08 — Movie, series, anime and episode flows — In progress: pages, episode lists and links verified; actual playback blocked (Kari offline)
- [x] T09 — Parties and admin compatibility — smoke party and admin (/dashboard, /users, /titles, /plex, Christmas switch validation)
- [x] T10 — Compare provider registry and catalog coverage — tmdb.PROVIDERS 29 → 29 identical; vidsrc.js unchanged; library and AniList rows all present
- [ ] T11 — Cold and warm playback timings and failures — Blocked: local Kari removed at the owner's request (company restriction); needs the hosted Kari, where allowed
- [ ] T12 — Quality, subtitle and language controls — Blocked: as T11
- [x] T13 — Audit privacy and secret exposure — added lines scanned: no keys or tokens; only packet test fixtures (admin123) in test files; new logs print error messages only, no stream URLs, tickets or headers
- [x] T14 — Review every diff and run git diff --check when in Git — no Git checkout; `git diff --no-index --check` per file against the untouched copy: 0 whitespace errors, no conflict markers; full patch `evidence/draft1.diff`
- [x] T15 — Update logs and note pending items — checklist, CHANGELOG, TEST_RESULTS, CLAUDE_HANDOFF, SCHEMA_PROPOSAL
- [x] T16 — Leave local preview available for owner — http://127.0.0.1:3099 (preview / preview), also in the app's side browser
- [x] T17 — Confirm no publication — no Git repository, no commit, push, merge, tag, PR or deployment
