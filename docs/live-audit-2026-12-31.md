# Live check of cinebase-ui.vercel.app, 31 December 2026

What was wrong on the deployed `all-ui-fixes` site, why, what was changed, and what is still open.
Two of the commit messages say "1 Jan 2027"; the date was 31 December 2026.

**How it was checked.** The real site, signed in, in the Browser pane behind a small local proxy. The proxy kept history, watchlist and report writes on this laptop, so the account's data didn't change. It also forwarded the page's direct Kari calls with the site's own origin, so the browser path worked as it does for real viewers. Streaming and embed hosts were only opened in the browser, never with curl: the organisation's network flags curl to those hosts. Kari was not run locally; Go is blocked on this laptop.

**Commits** (all on `all-ui-fixes`):
- `c52fd7c`: first round.
- `4d97664`: the main fixes.
- `3d0a245`: sign-in and slow start.
- `0075eee`: Kari's master link.
- `3e35a7a`: this file.
- `5f334a6` to `673fab1`: faults 16–22, found in the signed-in check (section "Signed-in check").

Kari: pull request [tricky2-coder/kari-api#1](https://github.com/tricky2-coder/kari-api/pull/1) (branch `cinebase/manifest-proxy-url`), CI green, merged into `main` as `04653f1` on 1 Jan 2027; not deployed yet.

## Faults found and fixed

| # | Area | What a viewer got | Cause | Fix | Commit | Checked |
|---|------|-------------------|-------|-----|--------|---------|
| 1 | Sound | Goosebumps S1E1 and E2 (and other Bingr streams) played with no sound, on the website's server route and in the apps | Kari splits Bingr's HLS master into video-only variants for its own mpv player and names the master in `manifestUrl`. CineBase played the variant. | Kari sources play from their master. `withMaster` in `stream-language.js` is used by the player and by `kari-client.js`; the variants of one master count as one source. It uses Kari's own `manifestProxyUrl` when given. It never rewrites a sealed ticket link. | `4d97664`, `0075eee` | Live: the Bingr master through Kari's proxy decoded 189 KB of sound in 11 s (47 min, 720p and 1080p, one sound track); the variant has a video buffer only. |
| 2 | Sound | Nothing noticed a silent stream | — | The player sees a video-only buffer with no sound track or codec. It goes on with another source, or says "This stream has no sound. Try another server." | `4d97664` | On a local copy: "no sound in this stream, going on with another". |
| 3 | Wrong stream | Kari sources sometimes give a notice or a bumper instead of the title. Cno gave a 5-minute `/assets/notice-1229/` notice. Vyla gave a 15-second `bumper.m3u8` as an episode. | Providers return a short placeholder playlist. | A finished playlist much shorter than the title's runtime is refused like one that doesn't play. Runtime comes from the episode, else `cfg.runtime`. | `4d97664` | Live: Vyla's bumper is 15 s against 47 min. Cno's master gave the full episode (2,840 s) on the second check, so the notice comes and goes. |
| 4 | Wrong stream | Avengers: Doomsday came as a copy filmed in a cinema | Its sound tracks are named "DKS CAM" and "1xbet CAM" | Marked CAM in Stream source, with one notice (see fault 20) | `4d97664` | Live, signed in: Stream source reads "Cinejoy CAM · 1080p · en" |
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
| 16 | Delay | Resuming Cars at 64 min took about 16 s | Cinejoy's piece at 64 min never comes (Kari's proxy answers, the body doesn't follow). The player left after 6.5 s, then tried the same stream again under its master's address, because its first piece passes the check. | A stream that never showed a picture goes last for that title under all its addresses (`streamFamily`: the host and the path up to the stream's name) | `5f334a6` | Live: 11.5 s, Cinejoy once, then Bingr. The one 6.5 s wait on Cinejoy remains. |
| 17 | Subtitles | Avengers: Doomsday picked "English (Movy.sx)" and showed "Captions unavailable" | Movy.sx sends `Good.Boys.2019.srt` (another film; it also returns 400) and a `video.m3u8` as English subtitles. In the browser the address is wrapped twice (Kari's proxy, then `/sub?url=`). | `foreignSubtitle`: a video playlist, or a file named for another film and year, is left out. Proxy addresses are unwrapped up to three levels. The server drops the playlists too. | `5f334a6`, `673fab1` | Live: no request for either file |
| 18 | Subtitles | Avengers: Doomsday showed subtitles for 1:41, then nothing | Catflix's and VidGold's "English" (23 lines, 0:02–1:41) are a trailer's | A subtitle whose last line ends before a quarter of the runtime (at most 15 min; titles of 20 min or more) counts as not loading, so the next one in that language comes on. A file the viewer loads is kept. | `42470f1` | Unit test; live as part of fault 19 |
| 19 | Subtitles | English came on only 24.6 s in | Three tries per language, all used up by junk tracks | Five tries | `673fab1` | Live: English (Cno), 1,474 lines to 2:24:29, on by 4.6 s; no "Captions unavailable" |
| 20 | Notices | The CAM notice was never seen | ArtPlayer empties its notice on every resize and resizes on `video:loadedmetadata`. The CAM notice comes before that, when hls.js reads the sound tracks. Checked live: a notice followed by a resize is gone. | `noticeAfterSize` waits for the video's size; used for the CAM notice and "This stream has no sound" | `b2d4d21` | The wipe was checked live. The notice itself wasn't caught on screen: the check starts about 4.6 s after a page opens. |
| 21 | Delay | The player page started its scripts only at 3.5 s | Google's Inter stylesheet took 2.1 s, and every script after a stylesheet waits for it. It would block on a network that blocks Google. | The font sheets load as print-only; `site.js` switches them on once they arrive. Text swaps to Inter, as it already did when the font files were late. | `88ac906` | Live: the sheet switched itself on, Inter in use, page ready at 1.1 s |
| 22 | Subtitles | A stream's own track read "chi" (Cars) | The stream names it by its code | A name that is only a language code shows the language: Chinese | `5f334a6` | Unit level |

## Speed (measured live)

- **Start to first picture:**
  - Goosebumps: 1.5 s (browser-direct Kari).
  - Anime: 6.4 s, of which Kari's stream answer was 3.1 s.
  - Bingr master starting at 30 min: first piece buffered in 0.6 s.
- **Seek and next:** seek to 10:00 in 0.42 s; next episode in 3.1 s.
- **Home:** TTFB 312 ms, LCP 508 ms, CLS 0.001, no long tasks.
- **Other pages:** every main page returns 200 in 150–630 ms.

## Not faults, or left as they are

- **"Aspect Ratio: Default" notices.** ArtPlayer sets the ratio on every resize and source switch, then clears the notice in the same moment. Nobody sees it (checked live: `display: none`). The clearing did hide our own early notices (fault 20).
- **Chrome's "Allow attribute will take precedence over allowfullscreen" warning.** Harmless. `allowfullscreen` stays for older Safari.
- **hls.js `data:,WEBVTT` CSP errors.** Known. `refreshCueTimeline` puts the cues back.
- **A ViewTransition "aborted" console error** ("opt-in disabled"). Seen twice, on a scripted navigation while the test browser was in the background. Every page opts in and `boot.js` quiets the promises. Console only; nothing on screen.
- **Cinejoy's "Dune: Part Three"** is a different film with a 1XBET watermark. Nothing in the stream gives that away, so it stays a case for Report.
- **a11 returns `https://st.111477.xyz/slowdown`**, a rate-limit page, as a source. It fails at once (not a playlist). Kari should drop it (handoff section 6, item 1).
- **P-Stream, 2Embed and vidsrc.cc gave no answer to curl from this laptop.** That was most likely the organisation's block, so they are not counted as down.
- **Mirror redirects seen:**
  - vidsrc.me → vidsrc.sh
  - vidfast → vidfast.vc
  - vidnest → vidnest.org
  - vidsrc.pm → vidprime.top

## Signed-in check

The first test sign-in ran out (fault 14). After the owner signed in again, the full player was checked on cinebase-ui up to `673fab1a`:

1. **Goosebumps S1E1 has sound.** It started on VidRift, then moved to Cinejoy: 266 KB of sound, 47 min, resumed at 15:24. Bingr, picked from Stream source (one entry for both of its sizes), loaded the master, the 720p picture and `audio/en-1`: 178 KB of sound in 12 s, same place kept.
2. **Frieren E1 starts with English subtitles on screen**, with sound. The panel shows English · Miruro 1/2/3, then "All languages (47)".
3. **Cars' panel shows the English tracks**, the stream's own tracks (English, Chinese, Indonesian, Thai, Malay), then "All languages (150)". "chi" was fixed (fault 22).
4. **Avengers: Doomsday is marked CAM** in Stream source. Its notice was being wiped (fault 20, fixed). Its subtitles were wrong twice over (faults 17–19, fixed).
5. **Server picker with the ad shield on:** Reliable has Vidy and Server 1. Working has Servers 3, 6 and 7. Unreliable has Servers 2, 4, 5 and 8 (VidRock, VidLink, VidFast, 2Embed).
6. **Deep resume:** Cars at 64 min dropped from about 16 s to 11.5 s (fault 16).
7. **Rolling sign-in:** checked with express-session; the cookie can't be read from the page. It shows itself after 8 hours of use.

## Kari (kari-api)

- **Branch:** `cinebase/manifest-proxy-url` (`ba5b887`, then `cb9ed12` for gofmt), in pull request #1; `main` not touched. It adds `manifestProxyUrl` to every source split from an HLS master: the master through the same proxy and headers, or its own ticket when `TicketProxy` is on. mpv clients are unchanged.
- **Tests:** `cmd/api/manifest_proxy_test.go` has two tests. They passed in CI on 1 Jan 2027, with the rest of the suite, vet/build/lint and the vulnerability scan. The first run failed only gofmt: a doc comment inside the struct split its alignment; fixed in `cb9ed12`. Merged as `04653f1`; next, deploy to Oracle. Until then CineBase builds the master link itself (rows 1 and 2), so nothing waits on Kari.
- **Still for Kari:**
  - Drop `/slowdown` URLs and short bumper playlists, such as Vyla's `bumper.m3u8`, before they reach clients.
  - One anime episode came with 279 subtitle tracks, many the same file twice. Avengers: Doomsday came with 1,820 subtitle entries, 760 from Vyla. Deduping by URL in Kari would shrink every answer.
  - Movy.sx's subtitles for Avengers: Doomsday are another film's (`Good.Boys.2019.srt`) and a video playlist. Catflix and VidGold send a trailer's (`cache.vdrk.site/…/English.vtt`, 23 lines).
  - Cinejoy's pieces deep in a film stall behind Kari's proxy: headers come, the body doesn't (Cars at 64 min, twice).

## Tests

`node --test` passes 58 of 58 tests in six files: `playback`, `recommend`, `profile-privacy`, `server-tiers`, `settings-prefs` and `live-fixes` (7). That includes a teammate's Vidora test from `9d87613`. The `node --check` syntax check passes on every changed file. A server-tiers test failed 3 runs in 12, because stored counts fade by the millisecond; it now allows for that (0 failures in 15 runs).
