# CineBase – Project & Engineering Handoff

> **Branch Status:** `main`, `all-ui-fixes`, and `redirect-fix` are fully merged and synchronized at the same commit on `origin`. Deployments run from `main`.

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
- **Verification:** `scripts/verify-prod.js` runs 16 end-to-end HTTP/auth/DB/player/SSR assertions (`Passed: 16 Failed: 0`). Note that `npm start` / `verify-prod.js` expects `.env` loaded (`--env-file-if-exists=.env`).

---

## 6. Next Steps
1. **Notification Bell / Feed UI (Web):** Surface `GET /api/notifications` (`unreadCount`), follow list (`GET /api/people/following`), and read/mute controls in `_head.ejs` / `site.js`.
2. **Native TV App (Current Priority):** Design & build a dedicated 10-foot D-pad native TV client backed by CineBase's existing auth, profile/PIN, catalog, progress sync, and direct stream APIs (`STREAM_API_URL` / `ANIVEXA_URL` / HLS).
3. **Native Mobile App (Future):** Share backend API contracts (token/cookie auth + JSON catalog/stream endpoints) with the TV client so both apps stay lightweight and synced with the same Turso database.
