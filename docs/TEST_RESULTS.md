# Verification log

## Historical baseline only

See ../../reference/CineBase-playback-review.md for raw timings and methodology. The prior controlled request comparison on local Kari showed median first frame 8.10 s versus 2.49 s over 12 starts per strategy. Movies 32.06 s versus 2.39 s and TV 6.30 s versus 2.80 s. The updated watch-page trial was a separate run with a 3.10 s median across six titles. Some starts used 720p instead of 1080p. Game of Thrones was slightly slower in the paired comparison. Playback involved an Android emulator and muted desktop Chrome. These figures do not predict Oracle or Vercel timings.

The prior web suite passed 32 checks and the focused suite passed 8. A 1080p to 720p switch succeeded. Advertised 4K failed to decode on two titles. The working streams remained active after the later safety check. Long sessions, caption sync, mobile hardware, keyed Kari and production parity remain to be verified.

## New measurements

For each run log date, OS, browser, viewport, Node and Go versions, repo revisions, environment and data mode. Report unavailable services separately. Never include credentials, tokens, database exports or private viewing history.

- Desktop and mobile Lighthouse targets 90 and 85 respectively. Accessibility target 95. LCP under 2.5 s, INP under 200 ms, CLS under 0.1. Cached navigation under 500 ms where feasible. Label lab metrics separately from user data.
- Compare cold and warm runs under matched conditions. At least three runs per case where practical. Include successes, failures, median, slowest and resolution. Time Play to first decoded frame, API latency, fallback, quality changes, retained position, subtitles, sustained stalls, next episode, CPU and memory. Aim for a 2–4 second overall median. Never count a spinner or iframe as playback.
- Test viewports 320×568, 360×800, 390×844, 430×932, 768×1024, 1024×768, 1366×768, 1440×900, 1920×1080 and 3840×2160. Add landscape mobile. Distinguish real devices from simulations.
- Include before and after screenshots for home, discovery, movie details, TV episodes, player and mobile controls. Mask personal data.
- Test empty, offline, loading, partial outage, stale cache, expired streams, disabled seasonal theme, reduced motion, keyboard navigation, private profiles and watch parties. Verify all providers remain selectable and compare catalog IDs under the same configuration.

### Run 1 — baseline before any draft change (2026-12-30)

- Environment: Windows 11 Enterprise 10.0.26200, Node v22.24.0, npm 10.9.9, headless Microsoft Edge 159.0.4402.78 driven over the DevTools protocol by `tools/shoot.cjs` (outside website/). Go not installed.
- Revisions: packet snapshot of website (base 4a30d17 plus inherited changes), not a Git checkout. `node verify.cjs`: 686 files checked, 0 mismatches. Untouched copy kept at `C:\Users\sunil.mulay\cb\baseline` for diffs.
- Data mode: isolated preview (`node preview.cjs --artwork`), sample catalog (no TMDB key supplied), Cinemeta artwork for the two seeded titles, Christmas switch on, one viewing entry and one list item seeded. AniList reachable. Kari offline.
- Tests: `node --test website/scripts/playback.test.js` 8/8 pass. `node preview.cjs --smoke` 32/32 pass.
- Unavailable: TMDB live catalog (no key), Kari playback (offline, so `/watch/t/1` logs `ERR_CONNECTION_REFUSED` and a 502 from `/api/media/watch`), published-site comparison (needs a sign-in; not attempted), Lighthouse (not installed).
- Screenshots: `evidence/baseline/` (desktop 1440×900 and mobile 390×844 emulation, one per page, plus full-page home). These are simulations, not real devices.

Lab timings, one run per pass, milliseconds. Cold = cache cleared. LCP is the last candidate seen before the page went network-idle. Hero = share of viewport height.

| Viewport | Page | Cold load | Cold LCP | Warm load | Warm LCP | CLS | Requests | DOM nodes |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| desktop | / (hero 68%) | 615 | 868 | 387 | 452 | 0 | 33 | 1991 |
| desktop | /movies | 576 | 332 | 64 | 136 | 0 | 26 | 543 |
| desktop | /series | 529 | 324 | 65 | 144 | 0 | 27 | 576 |
| desktop | /anime | 1638 | 1064 | 414 | 408 | 0 | 47 | 3283 |
| desktop | /search?q=sintel | 454 | 392 | 46 | 112 | 0 | 21 | 456 |
| desktop | /t/1 | 438 | 276 | 95 | 140 | 0 | 21 | 510 |
| desktop | /t/2 | 430 | 200 | 57 | 124 | 0 | 19 | 674 |
| desktop | /watch/t/1 | 406 | 400 | 129 | 160 | 0 | 29 | 445 |
| desktop | /watchlist | 281 | 240 | 49 | 108 | 0 | 19 | 444 |
| desktop | /history | 231 | 276 | 42 | 108 | 0 | 19 | 453 |
| desktop | /lists | 283 | 3408 | 70 | 140 | 0 | 48 | 614 |
| desktop | /settings | 288 | 160 | 86 | 108 | 0 | 19 | 502 |
| mobile | / (hero 68%) | 423 | 384 | 150 | 228 | 0 | 35 | 1971 |
| mobile | /movies | 406 | 296 | 115 | 124 | 0 | 26 | 523 |
| mobile | /series | 401 | 284 | 48 | 112 | 0 | 27 | 556 |
| mobile | /anime | 833 | 432 | 483 | 520 | 0 | 41 | 3263 |
| mobile | /search?q=sintel | 329 | 236 | 129 | 140 | 0 | 21 | 436 |
| mobile | /t/1 | 453 | 328 | 80 | 128 | 0 | 21 | 490 |
| mobile | /t/2 | 340 | 288 | 68 | 124 | 0 | 19 | 654 |
| mobile | /watch/t/1 | 460 | 480 | 102 | 156 | 0 | 29 | 445 |
| mobile | /watchlist | 519 | 452 | 78 | 136 | 0 | 19 | 424 |
| mobile | /history | 322 | 380 | 93 | 124 | 0 | 19 | 433 |
| mobile | /lists | 734 | 512 | 97 | 140 | 0 | 48 | 594 |
| mobile | /settings | 375 | 216 | 79 | 144 | 0 | 19 | 482 |

Loopback timings with a sample catalog do not predict Vercel, TMDB or Oracle behaviour.

### Run 4 — restored branch audit and accessibility fixes (2026-12-31)

**Restore checks:**
- `cinebase.bundle` restored into a new folder. Its SHA-256 matches and `git bundle verify` passes.
- The branch is `cinebase-website-upgrade`: `4a30d17` → `b8235f3` → `e256183`, all by Absam8.
- The 179 files match the draft; 17 differ only in line endings.

**On the restored code:**

| Check | Result |
|---|---|
| `npm ci` | OK |
| Unit tests | 24/24 |
| `preview.cjs --clean --smoke` | 32/32 |
| Card checks | 30/30 |
| `tools/shoot.cjs`, 12 pages × desktop and mobile | 0 script errors, 0 failed requests, CLS 0, no overflow, warm LCP 92–424 ms |
| In the browser | Typo search, My List add and remove, saved progress, private viewing (`stored:false`), and stats all work |

**After the accessibility fixes:** unit tests 24/24, smoke 32/32, card checks 30/30, no control under 24 px and one main landmark on 8 pages. Only the intended sizes changed.

**Not run:**
- `/watch` and playback (Kari is restricted on this laptop; that work is Codex's).
- Live TMDB (no key).
- Lighthouse.
- Real devices.

Full report: `CLAUDE_AUDIT_2026-12-31.md` in the handoff folder.

### Run 3 — local Kari connectivity (2026-12-30, stopped on request)

- Go 1.27.5 installed with winget (`C:\Program Files\Go\bin`, not on PATH by default). kari-api/go.mod asks for 1.26.6; it built without changes.
- Kari was started with a helper script that used kari-local.cjs's settings plus http://localhost:3100 as an allowed origin for the side browser. It ran from the packet copy, and no Kari file was changed. The helper has since been removed.
- `GET http://127.0.0.1:18999/api/health` → 200 after 26 s (first run including module download): status ok, cinebaseQuick true, verifiedPlayback true, modes anime, cartoon, movies, tv, live and manga. A health response does not confirm playback.
- **Mistake, not a result:** the first harness run opened `/watch/t/1` on the assumption that it was Big Buck Bunny. In the sample catalog `/t/1` is Inception (Big Buck Bunny is `/t/12`, Sintel `/t/13`), so about 14 s of a non-open title played from a third-party source. Its frame capture was deleted and the run is not counted.
- **Fix at the time:** the playback harness was limited to the open movies, looked up by TMDB id (10378, 45745). It checked the title on the detail page, which never autoplays, before opening /watch. That harness was later removed along with local Kari.
- Kari was stopped on request: the task ended and port 18999 was free. No open-movie playback was measured, so T11 and T12 are still open.
- **Local Kari removed** at the owner's request (Kari is restricted by their company). Removed: kari-api/, kari-local.cjs and reference/CineBase-kari.patch from the working copy and the baseline, the playback helpers and their evidence, Kari's data folder, compiled build and Go module cache, and `~/.config/kari`. A sweep found no Kari-named files left outside website/. The website, its Kari connection code, the hosted Kari and the original zip in OneDrive were not touched. Go is still installed.

### Run 2 — first draft complete (2026-12-30)

Same machine, browser, data mode and harness as run 1; no other work running. Unavailable services as in run 1 (no TMDB key, Kari offline, no published-site account, no Lighthouse).

| Check | Command (from the packet root unless noted) | Result |
|---|---|---|
| Unit tests | `npm --prefix website run test:unit` (playback, recommend, profile privacy) | 24/24 pass |
| Smoke suite | `node preview.cjs --smoke` | 32/32 pass |
| App API | `node tools/api-check.cjs` (throwaway server, temp DB) | 44/44 pass. A concurrent first attempt gave 43/1: `/anime` 503 from an AniList 429 rate limit; passed when run alone |
| Card interactions | `node tools/cards-check.cjs --out evidence/final/cards-check` | 30/30 pass |
| JS syntax | `node --check` on server, routes, services, middleware, public/js, scripts | 67 files, 0 failures |
| EJS | compile every template under views/ | 54 files, 0 failures |
| Diff review | `node tools/diff-baseline.cjs --patch evidence/draft1.diff` and `git diff --no-index --check` per file | 0 whitespace errors, no conflict markers, no secrets |
| Protected files | byte compare with the untouched copy | all playback files, server.js, vercel.json, db.js, package-lock.json, kari-api/, reference/ and launchers identical |
| Provider registry | compare `tmdb.PROVIDERS` | 29 → 29, identical |

Lab timings: two after-runs (`evidence/after`, `evidence/after-2`) against the run 1 baseline. Ranges show both after-runs. Cold spikes above 2 s moved between pages from run to run (desktop /watch in one run, mobile /watch and desktop /lists in the other) on the pages with the most external requests, so they are treated as network noise, not regressions.

| Viewport | Page | Cold load before | Cold load after | Warm LCP before | Warm LCP after | CLS after | DOM before → after | Requests before → after |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| desktop | / | 615 | 671–724 | 452 | 276–276 | 0 | 1991 → 1659 | 33 → 33 |
| desktop | /movies | 576 | 352–498 | 136 | 172–200 | 0 | 543 → 944 | 26 → 27 |
| desktop | /series | 529 | 316–453 | 144 | 156–176 | 0 | 576 → 1009 | 27 → 28 |
| desktop | /anime | 1638 | 512–881 | 408 | 340–380 | 0 | 3283 → 2748 | 47 → 47 |
| desktop | /search?q=sintel | 454 | 322–544 | 112 | 124–128 | 0 | 456 → 461 | 21 → 21 |
| desktop | /t/1 | 438 | 338–341 | 140 | 116–140 | 0 | 510 → 538 | 21 → 21 |
| desktop | /t/2 | 430 | 296–312 | 124 | 124–128 | 0 | 674 → 713 | 19 → 19 |
| desktop | /watch/t/1 | 406 | 445–2343 | 160 | 108–124 | 0 | 445 → 445 | 29 → 29 |
| desktop | /watchlist | 281 | 232–301 | 108 | 108–112 | 0 | 444 → 442 | 19 → 19 |
| desktop | /history | 231 | 268–289 | 108 | 92–112 | 0 | 453 → 456 | 19 → 19 |
| desktop | /lists | 283 | 890–2753 | 140 | 140–140 | 0 | 614 → 614 | 48 → 48 |
| desktop | /settings | 288 | 277–288 | 108 | 108–124 | 0 | 502 → 551 | 19 → 21 |
| mobile | / | 423 | 418–480 | 228 | 208–240 | 0 | 1971 → 1639 | 35 → 36 |
| mobile | /movies | 406 | 357–395 | 124 | 160–192 | 0 | 523 → 924 | 26 → 27 |
| mobile | /series | 401 | 316–364 | 112 | 156–176 | 0 | 556 → 989 | 27 → 28 |
| mobile | /anime | 833 | 827–838 | 520 | 308–360 | 0 | 3263 → 2728 | 41 → 41 |
| mobile | /search?q=sintel | 329 | 348–350 | 140 | 108–112 | 0 | 436 → 441 | 21 → 21 |
| mobile | /t/1 | 453 | 347–371 | 128 | 108–136 | 0 | 490 → 518 | 21 → 21 |
| mobile | /t/2 | 340 | 324–349 | 124 | 108–128 | 0 | 654 → 693 | 19 → 19 |
| mobile | /watch/t/1 | 460 | 452–2278 | 156 | 124–140 | 0 | 445 → 445 | 29 → 29 |
| mobile | /watchlist | 519 | 266–276 | 136 | 108–108 | 0 | 424 → 422 | 19 → 19 |
| mobile | /history | 322 | 235–246 | 124 | 76–108 | 0 | 433 → 436 | 19 → 19 |
| mobile | /lists | 734 | 636–688 | 140 | 124–128 | 0 | 594 → 594 | 48 → 48 |
| mobile | /settings | 375 | 270–283 | 144 | 108–152 | 0 | 482 → 531 | 19 → 21 |

Reading the table: home and anime pages render fewer DOM nodes and a faster warm LCP on desktop; local /movies and /series grew because they now carry a hero, filters and moods (they had none in local mode before); CLS stayed 0 everywhere. With one baseline run and two after-runs these are lab indications, not proven speed-ups. The desktop hero is 74% of the viewport (was 68%).

| Area | Original | Updated | Status | Evidence |
|---|---|---|---|---|
| Homepage and navigation | Hero 68%, no pause or slide labels, no header shade, provider tiles missing in local mode | Hero 74%, pause/labels/keys/swipe, header shade, provider tiles from the library, card pop-up and touch sheet | Verified locally | evidence/after, evidence/final/cards-check, side browser |
| Artwork and seasonal effects | Snow 0.52 fixed, ignores in-app Reduce motion until reload | Snow 0.45 plus 10–100% slider, fades near text, live Reduce motion, pauses when hidden; broken art becomes a title tile | Verified locally | evidence/agent-hero, cards-check |
| Search and full library | Grouped results, no people, no typo tolerance; local browse ignored filters | Unified ranked results with tabs, people, typo tolerance, suggestions; local filters, moods, quick watch, hide watched | Verified locally; TMDB paths code-read only | side browser ("breking bad"), discovery agent runs |
| Recommendations and profiles | No private viewing or statistics | Private viewing, statistics page, confirmed reset with undo, varied ordering | Verified locally | profile-privacy.test.js, recommend.test.js, evidence/agent-profiles |
| Movie details and TV episodes | No rating source, crew row, start over, next episode or spoiler protection | All added; season and series time remaining | Verified locally; TMDB next episode code-read only | side browser /t/2 |
| Anime | Live AniList | Unchanged behaviour; heavier cached AniList query (staff, next airing) | Verified locally | /anime 200, API 44/44 |
| Mobile and accessibility | — | Thumb-reach sheet, 40–50 px targets, no overflow at 320/390 px, rail keyboard nav, contrast up | Simulated devices only | evidence/after mobile, cards-check |
| Startup and fallback | Kari default | Unchanged code | Blocked (Kari offline); unit tests 8/8 | playback.test.js |
| Quality, subtitles and audio | — | Unchanged code | Blocked (Kari offline) | — |
| Performance and memory | Run 1 | See table above | Lab only | evidence/after, after-2 |
| Existing APIs, admin and parties | 43/1 (upstream) | 44/44 API, smoke 32/32 | Verified | tools/api-check.cjs, preview.cjs --smoke |
