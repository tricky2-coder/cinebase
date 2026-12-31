# Live check of cinebase-ui.vercel.app, 31 December 2026

What was wrong on the deployed `all-ui-fixes` site, why, what was changed, and what is still open.
Two of the commit messages say "1 Jan 2027"; the date was 31 December 2026.

**How it was checked.** The real site, signed in, in the Browser pane behind a small local proxy. The proxy kept history, watchlist and report writes on this laptop, so the account's data didn't change. It also forwarded the page's direct Kari calls with the site's own origin, so the browser path worked as it does for real viewers. Streaming and embed hosts were only opened in the browser, never with curl: the organisation's network flags curl to those hosts. Kari was not run locally; Go is blocked on this laptop.

**Commits** (all on `all-ui-fixes`):
- `c52fd7c`: first round.
- `4d97664`: the main fixes.
- `3d0a245`: sign-in and slow start.
- `0075eee`: Kari's master link.
- The commit adding this file.

Kari: branch `cinebase/manifest-proxy-url` (`ba5b887`), not merged.

## Faults found and fixed

| # | Area | What a viewer got | Cause | Fix | Commit | Checked |
|---|------|-------------------|-------|-----|--------|---------|
| 1 | Sound | Goosebumps S1E1 and E2 (and other Bingr streams) played with no sound, on the website's server route and in the apps | Kari splits Bingr's HLS master into video-only variants for its own mpv player and names the master in `manifestUrl`. CineBase played the variant. | Kari sources play from their master. `withMaster` in `stream-language.js` is used by the player and by `kari-client.js`; the variants of one master count as one source. It uses Kari's own `manifestProxyUrl` when given. It never rewrites a sealed ticket link. | `4d97664`, `0075eee` | Live: the Bingr master through Kari's proxy decoded 189 KB of sound in 11 s (47 min, 720p and 1080p, one sound track); the variant has a video buffer only. |
| 2 | Sound | Nothing noticed a silent stream | — | The player sees a video-only buffer with no sound track or codec. It goes on with another source, or says "This stream has no sound. Try another server." | `4d97664` | On a local copy: "no sound in this stream, going on with another". |
| 3 | Wrong stream | Kari sources sometimes give a notice or a bumper instead of the title. Cno gave a 5-minute `/assets/notice-1229/` notice. Vyla gave a 15-second `bumper.m3u8` as an episode. | Providers return a short placeholder playlist. | A finished playlist much shorter than the title's runtime is refused like one that doesn't play. Runtime comes from the episode, else `cfg.runtime`. | `4d97664` | Live: Vyla's bumper is 15 s against 47 min. Cno's master gave the full episode (2,840 s) on the second check, so the notice comes and goes. |
| 4 | Wrong stream | Avengers: Doomsday came as a copy filmed in a cinema | Its sound tracks are named "DKS CAM" and "1xbet CAM" | Marked CAM in Stream source, with one notice | `4d97664` | Unit-level only; live playback needed sign-in |
| 5 | Subtitles | Anime had no subtitles ("Captions unavailable") | Miruro sends ASS with no `.ass` and as `application/octet-stream` | Recognised by content (`[Script Info]` / `[Events]`) | `4d97664` | Live: Frieren E1's English track is 35.9 KB ASS, octet-stream. ArtPlayer 5.4.0 turned it into 320 English cues. |
| 6 | Subtitles | Chinese chosen by default on anime | The provider marks Chinese as default | With no language chosen: the browser's language, then English, then the provider's default | `4d97664` | Unit test |
| 7 | Subtitles | Tracks that arrived after the start were never switched on | Auto-pick ran only once | Late tracks are picked the same way | `4d97664` | Unit test and local copy |
| 8 | Subtitles | Lists of 194 tracks (Cars), 95 (Avengers), 279 in 49 languages (Frieren E1) | Every provider's every copy | The viewer's languages first, the rest behind "All languages (N)". "English (Miruro) (2)" reads "English · Miruro 2". | `4d97664` | Live data for the counts; the panel itself needed sign-in |
| 9 | Servers | "Try another" landed on VidRock, VidLink, VidFast or 2Embed, which can't play in the ad shield's sandbox | They were ranked Working | While the shield is on they rank Unreliable in this browser, unless pinned | `4d97664` | Unit test |
| 10 | Servers | Report a broken stream marked all of Kari | The report took the server, not the source | Reports the Kari source; falls back to Try another if switching fails | `c52fd7c` | Live, earlier round |
| 11 | Servers | Anime servers listed by raw id | — | "Anime server N" | `c52fd7c` | Live, earlier round |
| 12 | Proxy | fMP4 playlists with byte ranges got 413 or whole files from `/api/anime/proxy` | `Range` wasn't passed on | Valid `Range` passed on; 206 passed back with `Content-Range` | `4d97664` | Unit level |
| 13 | Delay | Resuming Cars at 63 min took 8.9 s | The 4.5 s startup guard cut a first piece that was still arriving, twice | If bytes are arriving it waits 4 s more, once; a stalled host is still left at 4.5 s | `3d0a245` | hls.js 1.7.5 reports bytes on `frag.loader.stats.loaded` while loading (checked live); the change itself needed sign-in |
| 14 | Account | The sign-in ran out in the middle of use, 8 hours after signing in. The player's saves of your place then went to the sign-in page and were lost. | The session cookie had a fixed 8 h life (`rolling` off) | 8 hours from the last visit (`rolling: true`); the store writes the new expiry at most every 15 min | `3d0a245` | express-session 1.19: the cookie's expiry moves forward on each request. Found because the test sign-in ran out during this check. |
| 15 | Info | Films had no synopsis in Info | — | `cfg.synopsis` shown | `c52fd7c` | Live, earlier round |

## Speed (measured live)

- **Start to first picture:**
  - Goosebumps: 1.5 s (browser-direct Kari).
  - Anime: 6.4 s, of which Kari's stream answer was 3.1 s.
  - Bingr master starting at 30 min: first piece buffered in 0.6 s.
- **Seek and next:** seek to 10:00 in 0.42 s; next episode in 3.1 s.
- **Home:** TTFB 312 ms, LCP 508 ms, CLS 0.001, no long tasks.
- **Other pages:** every main page returns 200 in 150–630 ms.

## Not faults, or left as they are

- **"Aspect Ratio: Default" notices.** ArtPlayer sets the ratio on every resize and source switch, then clears the notice in the same moment. Nobody sees it.
- **Chrome's "Allow attribute will take precedence over allowfullscreen" warning.** Harmless. `allowfullscreen` stays for older Safari.
- **hls.js `data:,WEBVTT` CSP errors.** Known. `refreshCueTimeline` puts the cues back.
- **A ViewTransition "aborted" console error.** Seen once and not reproducible.
- **Cinejoy's "Dune: Part Three"** is a different film with a 1XBET watermark. Nothing in the stream gives that away, so it stays a case for Report.
- **a11 returns `https://st.111477.xyz/slowdown`**, a rate-limit page, as a source. It fails at once (not a playlist). Kari should drop it (handoff section 6, item 1).
- **P-Stream, 2Embed and vidsrc.cc gave no answer to curl from this laptop.** That was most likely the organisation's block, so they are not counted as down.
- **Mirror redirects seen:**
  - vidsrc.me → vidsrc.sh
  - vidfast → vidfast.vc
  - vidnest → vidnest.org
  - vidsrc.pm → vidprime.top

## Still to check, signed in on cinebase-ui

The test sign-in ran out before the last deploy (fault 14), and every page needs one. These were therefore checked piece by piece, not in the full player:
- The deployed scripts (`?v=4d976642`) contain every fix.
- Kari's answers came through the browser path, with the deployed `stream-language.js`.
- Sound on the Bingr master, Miruro ASS conversion and the short clips were checked as described in the table.

To check in the full player:
1. `/watch/tv/157004/1/1`: Goosebumps plays with sound.
2. An anime episode (Frieren, `/watch/a/154587`) starts with English subtitles.
3. `/watch/m/920`: Cars' subtitle panel shows a few languages and "All languages".
4. `/watch/m/1003596`: Avengers: Doomsday shows the CAM notice.
5. The server picker with the ad shield on: VidRock, VidLink, VidFast and 2Embed under Unreliable.
6. Resume a film deep in: it starts without going through two sources.
7. Stay signed in past 8 hours of use (fault 14).

## Kari (kari-api)

- **Branch:** `cinebase/manifest-proxy-url` (`ba5b887`), pushed; `main` not touched. It adds `manifestProxyUrl` to every source split from an HLS master: the master through the same proxy and headers, or its own ticket when `TicketProxy` is on. mpv clients are unchanged.
- **Tests:** `cmd/api/manifest_proxy_test.go` has two tests. They have not run: Go is blocked on this laptop, and kari-api's CI runs only on main and on pull requests to main. Next: run `go test ./cmd/api`, merge, deploy to Oracle. Until then CineBase builds the master link itself (rows 1 and 2), so nothing waits on Kari.
- **Still for Kari:**
  - Drop `/slowdown` URLs and short bumper playlists, such as Vyla's `bumper.m3u8`, before they reach clients.
  - One anime episode came with 279 subtitle tracks, many the same file twice. Deduping by URL in Kari would shrink every answer.

## Tests

`node --test` passes 55 of 55 tests in six files: `playback`, `recommend`, `profile-privacy`, `server-tiers`, `settings-prefs` and `live-fixes` (5). The `node --check` syntax check passes on every changed file.
