# Change log

## Inherited work before this draft

The included website snapshot has unpushed changes from the prior session. The recovery patch captures the exact pre-handoff delta on the specified base. No cloud deployment occurred.

| Area | Existing changes | Files |
|---|---|---|
| Presentation | 68% hero, snow dimming, mobile sheet and inline header cleanup | public/css/cinejoy.css, christmas.css, site.css |
| Catalog | Played quality labels, optional verified HDR field and recommendation ranking | public/js/cards.js, views/site/_card.ejs, services/recommend.js |
| Startup | Kari option first, no unsolicited mirror on fresh profile, numeric quick request | views/site/watch.ejs, public/js/player-init.js, public/js/stream-language.js |
| Playback | Quality controls, recovery, source and caption menus, history threshold, background discovery | public/js/player.js |
| Website adapter | Full discovery requests, compatible MP4 handling and episode labels | routes/site.js, services/kari-client.js |
| Tests | Eight quick-query and default-player regression checks | scripts/playback.test.js |

## First draft (2026-12-30, uncommitted)

### P00 — Environment and baseline
- Packet verified (686/0), Node 22.24.0 installed, dependencies from the lock file. Baseline 8/8 playback and 32/32 smoke. Baseline screenshots and lab timings in `evidence/baseline` (outside website/). Tooling added outside website/: `tools/shoot.cjs` (headless Edge evidence), `tools/diff-baseline.cjs` (diff against the untouched packet copy), `tools/side-preview.cjs` (localhost proxy for the in-app browser).

### A01–A10, A19, A21–A30, E04, E22, F01, F02, F07, F19 — Hero, header and seasonal effects
- Before: hero 68% on desktop; no logo fallback; no pause control or slide labels; no header shade on bright art; snow at fixed 0.52 opacity, unaffected by the in-app Reduce motion switch until reload, and running in background tabs.
- Changed: desktop hero 74% (phones keep 68svh/520px with a stronger shade); stronger text shade (phone title contrast 2.16→4.17:1); failed title logos fall back to text; optional `focal_point` crop; first-slide `<link rel=preload>` (no measurable gain); header shade on artwork pages; top safe-area padding; slideshow labels ("1 of 5"), current dot, pause/play button, arrow keys and swipe; snow default 0.45 with a 10–100% intensity slider saved per device; flakes fade near text and controls; Reduce motion applies live; snow and slideshow pause in hidden tabs and while a trailer is open; lighter motion on slow devices.
- Files: `views/site/_hero.ejs`, `views/site/_head.ejs`, `public/js/boot.js`, `public/js/christmas.js`, `public/css/christmas.css`; regions of `public/css/cinejoy.css`, `public/js/cards.js`, `public/js/cinejoy.js`, `views/site/settings.ejs`.
- Preserved: Christmas look and admin switch, player exclusion, hero data shape (`heroOf`), CSP (no inline scripts).
- Tests: playback 8/8, smoke 32/32, `node --check` and EJS compile; screenshots and metrics in `evidence/agent-hero/` (all 200, CLS 0, no console errors). Seen in the side browser: hero 74%, pause button, slide labels, snow slider.
- Limitations: header shade needs `:has()`; first row sits about 54px lower on desktop; each dot is still its own tab stop; logo dimensions and focal points need data from `services/tmdb.js`.
- Rollback: restore the listed files from the untouched packet copy.

### D, B18, B19 — Profiles and personalization
- Before: history always saved after 30 s; no statistics; recommendation reset was a bare "clear history"; Because/Top Picks could place near-identical titles next to each other.
- Added: Settings → Profile & privacy (`_profile_privacy.ejs`, `public/js/profile-prefs.js`, `public/css/profile-prefs.css`) with Private viewing (D13), a viewing summary and `/profile/stats` page (D06–D09, `services/profile-stats.js`), the titles recommendations start from with Remove and undo (D17 partial), and a confirmed reset with 30 s undo (D18).
- Changed: `services/library.js` `saveProgress` takes a `privateViewing` option and returns `{stored}`; `routes/profiles.js` `POST /api/history` now goes through `library.saveProgress` (one duplicate removed; empty body now 400 instead of 500), new `GET/POST /api/privacy`, `GET /api/profile/stats`, `GET /profile/stats`, and a `/settings` pre-handler; `routes/api-v1.js` `POST /history` passes the session's private-viewing state (response shape unchanged); `services/recommend.js` adds `spread`, `franchiseKey`, `basis` with unchanged signatures and output (B19).
- Preserved: schema (no migration), profile isolation, kids/PIN rules, API response shapes, every title in each row.
- Tests: new `scripts/recommend.test.js` 6/6 and `scripts/profile-privacy.test.js` 10/10; `verify-api-v1.js` against a throwaway server 44/0 (43/1 before, the one failure was an upstream `/anime` 503); smoke 32/32; playback 8/8.
- Proposal only: `docs/SCHEMA_PROPOSAL.md` for D02–D05, B27, D10–D12, D14–D16, D20–D22.
- Limitations: private viewing is per sign-in and browser; the player still keeps its own browser-local resume point; stats page first load can take up to about 3.5 s when TMDB/AniList are slow.
- Rollback: restore the listed files from the untouched packet copy; no data migration to undo.

### A11–A38, E05–E30, F03–F12 — Rows, cards, images and front-end robustness
- Before: CSS-only hover with no expanded card or touch equivalent; Continue Watching fetched /preview for every card up front; My List status fetched separately by two scripts; up to 40 prefetches per page including /watch; no scroll restoration; broken posters left an empty box.
- Changed: one reused desktop pop-up (520 ms rest, stays on screen, rating/year/genre/runtime, Play, My List, More info, Shift+F10 and Escape) and a long-press bottom sheet on touch; layered Top 10 numerals; resume-card hierarchy; provider-tile focus and fallback; skeletons the same size as rows; title-tile fallback for broken art; one My List status request per title shared across scripts; wide pictures at w780 (w300 on Data Saver) loaded only near the screen; prefetch capped at 12 and never /watch; rails restore position after Back; arrow keys between cards and labelled rails; failed rows retry once, then Try again, with a 6 s server cut-off per row; `/rows` adds `stale-while-revalidate=300` and failures are no-store; opt-in perf readout (`localStorage cb_perf=1`).
- Files: `views/site/_card.ejs`, `_poster.ejs`, `_top10.ejs`, `_track.ejs`, `_row.ejs`, `_continue.ejs`, `_themes.ejs`, `home.ejs`, `_cw_cards.ejs`, `_lazy_row.ejs`, `_list_cards.ejs`; `public/js/site.js`; regions of `public/js/cinejoy.js`, `public/js/cards.js`, `public/css/cinejoy.css`, `public/css/pages.css`; home region of `routes/catalogue.js`. Tooling outside website/: `tools/cards-check.cjs`, extended `tools/shoot.cjs`.
- Preserved: every row, category and provider; `rowData`/`homeKeys`/`heroOf`/`localRows` shapes; `/rows` stays `private`; player libraries still load only on /watch.
- Tests: cards-check 30/30 (with and without bfcache), smoke 32/32, playback 8/8.
- Measured: home DOM 1991→1659 desktop; CLS 0; cold LCP too noisy to claim a gain; same-site CSS/JS about +84 KB (about +13 KB gzipped) across this draft's features.
- Not done: E07 (needs an image proxy), E18 (unused CSS/JS still on every page), A37/A38 trailer previews (investigated only).
- Limitations: long press blocks the Android link menu on cards; content-visibility can leave blank rails in full-page screenshots or print.
- Rollback: restore the listed files from the untouched packet copy.

### Coordinator fixes across areas
- `views/site/_hero.ejs`: hero My List button starts with `aria-pressed="false"` so the existing `setSaved` keeps it in step (A19).
- `public/js/pages.js` (Continue Watching add): says "Private viewing is on, so … was not added" when the server answers `stored:false` (D13).
- `public/js/boot.js`: page-transition promises on `pageswap` and `pagereveal` are handled quietly. Reduces, but does not remove, a pre-existing browser console message on some page changes.
- `package.json`: new `test:unit` script for the three node:test files. No dependency change; package-lock.json untouched.
- Tooling outside website/: `tools/api-check.cjs` runs verify-api-v1.js against a throwaway server.

### P00-11/12, B, C — Discovery and title pages
- Before: search returned separate groups and dropped people; no typo tolerance; suggestions only in the anime header; recent searches shared by every profile; with no TMDB key, Movies/Shows ignored every filter and the home page had no provider tiles; title pages had no rating source, crew, next-episode date, start over or spoiler protection.
- Added: `services/search.js` (ranking, fuzzy matching, "Did you mean"); `GET /search/suggest` with an ARIA combobox; tabs with counts (All, Movies, Series, Anime, People) and scroll paging; per-profile recent searches and remembered filters; new filter keys `quick` (under 30/60/90 min), `hide` (hide watched or started), `country` (live only) and `sort=oldest`; "In the mood for" chips; local SQL for genre, year, rating, language, length, service and sort; local provider tiles from the library's platform column; local /categories and Surprise Me. Title pages: rating source badge, Crew/Staff row, Resume with time left, Start over, next aired episode with date and countdown, Hide spoilers, season and series time remaining, clearer unaired messaging.
- Files: `routes/site.js`, `routes/catalogue.js` (browse/calendar region and `localHome.providers`), `services/tmdb.js`, `services/anilist.js`, `public/js/browse.js`, `public/js/pages.js` (title/episode region), `public/css/site.css`, `public/css/pages.css`, `views/site/search.ejs`, `_search_results.ejs`, `_browse_root.ejs`, `discover.ejs`, `detail.ejs`; new `services/search.js`.
- Preserved: every category and provider, `findAll` shape `{result, local, anime}` (fields added), `filtersOf`, `LENGTHS` and `SORTS` (additive), `progressOf` shape, live TMDB behaviour.
- Tests: smoke 32/32, playback 8/8, `verify-api-v1.js` against an isolated server 44/44, `node --check` and EJS compile on every touched file. Seen in the side browser after restart: "breking bad" finds Breaking Bad, local Movies shows filters and moods, /t/2 shows Hide spoilers and Crew.
- Code-read only (needs a TMDB key): TMDB people search, country filter, TMDB crew and next episode, deep TMDB correction, live hide-watched.
- Limitations: library search cache delays new titles by up to 60 s; in live mode hide-watched leaves the total count unchanged; the AniList query is heavier (staff and next airing episode, cached); Start over depends on the player's resume-key format.
- Rollback: restore the listed files from the untouched packet copy and delete `services/search.js`.

## Accessibility fixes after review (2026-12-31)

Found in the audit of the restored `cinebase-website-upgrade` branch and approved by the owner.

| Fix | Before | After | Files |
|---|---|---|---|
| Title pages get a main landmark | No `<main>` (already in the original) | `<div role="main">` around the hero and body. A wrapper rather than `<main>`, so cinejoy.js keeps picking the page colour as before (`main [data-ambient]`) | views/site/detail.ejs |
| Hero slide dots | 14 px wide targets (18 px on touch) | 24 px wide. The visible dot is unchanged, and the dots sit 8 px further apart | public/css/cinejoy.css |
| "See all" links with a mouse | 21 px tall | At least 24 px. Row headers unchanged; touch already had a larger area | public/css/cinejoy.css |
| Settings › Recommendations title link | 22 px tall (added in the draft) | 24 px. List rows unchanged; long titles still end in "…" | public/css/profile-prefs.css |

- Checked:
  - Layout before and after at 1440×900 and 390×844: only these sizes moved. The title page's position, height and colour are unchanged.
  - No control under 24 px, and one main landmark, on 8 pages.
  - Unit tests 24/24, smoke test 32/32, card checks 30/30.
- Rollback: revert this commit.

## New work template

Copy for every stage. Include dates and stable IDs. Keep unverified items open.

- Date and feature ID
- Before and after
- Added, changed, fixed and preserved behavior
- Files modified
- Tests and measurements with environment
- Performance impact
- Limitations, rollback and next task
