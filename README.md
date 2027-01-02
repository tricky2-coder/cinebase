# 🎬 CineBase — Movie / Series Database System

A web application that replaces Excel-sheet record keeping for a movie & series catalogue. It runs in the browser, so the admin can work from any laptop, desktop or mobile once it is deployed to the internet.

**Stack:** Node.js · Express 5 · EJS (server-rendered views) · SQLite (built-in `node:sqlite`, no native build) · bcrypt password hashing · session-based auth

---

## 📺 Get the apps

Download page: **https://cinebase-tau.vercel.app/download** (no sign-in needed to download)

| App | Works on | How to install |
|---|---|---|
| **TV app** | Android TV, Google TV, Nvidia Shield and Fire TV (Android 8 or newer). Not Samsung or LG TVs. | Open the **Downloader** app on the TV and type **8913513** |
| **Phone app** | Android phones and tablets (Android 8 or newer) | Open the download page on the phone and tap **Download phone app** |

You need a CineBase account to use the apps. From TV 0.3.2 and phone 0.2.1 on, they tell you about new versions and can download them for you. All versions and their notes are on the [Releases page](https://github.com/tricky2-coder/cinebase/releases).

---

## ✨ Features

### Authentication (roles: admin, user)
- Everyone signs in with username + password; the whole site (including the movie pages) requires an account.
- **Wrong credentials →** stays on the login page with the message **"Wrong credentials"**.
- **Correct credentials →** admins go to the **Dashboard**, users go to the movie site (or the page they were trying to open).
- Every page except login is protected; un-authenticated visits are redirected to `/login`.
- **user** accounts can only watch and browse; the dashboard and all admin pages are **admin**-only.
- Accounts are created by an admin on the *Users* page (no public sign-up). Deleting a user or changing their role takes effect immediately.
- Passwords are stored as bcrypt hashes; sessions are HTTP-only cookies.

### Movies & Series — full CRUDL
| Operation | How |
|---|---|
| **C**reate | *+ Add Title* — title, type (Movie/Series), genre, language, year, rating, director, cast, seasons, duration, platform, status, synopsis |
| **R**ead | Click any title to open its detail page |
| **U**pdate | *Edit* button on list or detail page |
| **D**elete | *Delete* button (with confirmation) |
| **L**ist | Paginated table, 10 per page |
| **Search** | Free-text search across title, director, cast and synopsis + filters for type, genre, language, status, year range, minimum rating + sorting |
| **Export** | *Export CSV* downloads the current search result — opens directly in Excel |

### Users — full CRUDL
- Admin sees the **users list** and can add, edit, delete and search users (by name / username / email, filter by role).
- Safety rules: you can't delete yourself, and the last admin can't be deleted or demoted.
- Give friends and family the `user` role so they can watch without access to the admin panel.

### Public site (streaming-style frontend)
- **Every movie & series (with `TMDB_API_KEY`):** the public site reads the live TMDB catalogue.
  - **Home:** Top 10, streaming services, "Because you watched …" and "Top Picks" from each profile's history, "Movies on [service]" with a service menu, and themed rows that load as you scroll.
  - **Movies / Shows:** the whole catalogue with sorting (popular, top rated, hidden gems, newest, now playing, upcoming), genre, year, rating, service, age rating, length and language filters, and Browse by theme.
  - **Watch party:** start one from a title or the player and send the link. Playing, pausing, jumping and changing episodes happens for everyone who joined. It works on Server 1 and Artplayer; the other servers cannot be controlled from outside.
  - **Calendar:** what comes out each day across movies, shows and anime. The Anime section keeps its own anime-only schedule.
  - **Anime:** powered by [AniList](https://anilist.co) (no key needed) and played through Vidy's `/anime/{anilistId}/{episode}` route. Genre chips, trending / popular / top-rated sorting, anime movies, character & voice-actor cast, "Seasons & related", and an episode picker that splits long shows into tabs of 100 with a jump-to-episode box. TMDB pages for Japanese animation get a **Watch as anime** button. AniList allows ~30 requests/minute, so responses are cached for hours.
  - **Categories:** genre chips on every Movies / Series / Anime page, a Categories page (genres for movies, series and anime, plus languages), and category rows on the home page (Action, Hindi, Comedy, Horror, Korean Series, ...).
  - **Search:** finds any title on TMDB; matches from your own CineBase are listed first.
  - **Title pages** (`/m/:id`, `/tv/:id`): backdrop, cast, trailer, episodes and recommendations for any TMDB title. Play or an episode opens a separate full-screen player page.
  - Logged-in admins get **+ Add to CineBase** on any title page to save it into the catalogue in one click.
  - TMDB responses are cached in memory for a few hours.
- **Discover** (`/lists`): ready-made lists (watch orders, franchises, genres) and lists people make, private or public.
- **Continue Watching:** edit the row to remove titles, clear it, undo, or add a title and episode.
- **Themes and Christmas mode** (`/settings`): five colour themes per device. Admins can switch Christmas mode on for everyone, and each viewer can turn the effects off for themselves.
- **Title page:** backdrop, poster, cast, trailer (YouTube, privacy mode), "More like this", a **▶ Play on Plex** button for titles on your server, and an embedded player with a **Player** menu: [Vidy](https://www.vidy.st) by default, or a VidSrc mirror (choice remembered per browser). With Vidy, playback resumes where you stopped and series continue to the next episode automatically. Series get season tabs and episode cards from TMDB (thumbnail, title, runtime; unaired episodes greyed out), Prev/Next across seasons, and resume where each viewer left off.
- Signing in is required to browse; editing stays admin-only.
### Plex Media Server integration
- Admin → **Plex** shows connection status and your movie and TV libraries.
- **Sync library** imports every item with its poster, backdrop, cast, runtime and rating. Re-syncing refreshes items without duplicating them, and existing CineBase titles with the same name and year get linked instead of copied.
- Linked titles open in Plex Web on any device signed into your Plex account.
- Your `PLEX_TOKEN` never reaches the browser. Artwork is proxied through the CineBase server.

### TMDB integration (optional)
- **Auto-fill** on the add/edit form: search TMDB, pick a result, and title, poster, backdrop, cast, director, runtime, rating, trailer and Indian streaming provider are filled in.
- **Fetch posters (TMDB)** on the titles list fills missing artwork and trailers for the whole catalogue.

### Dashboard
Totals (titles, movies, series, users, average rating), top-rated titles, genre breakdown and recently updated records.

### Responsive
Works on mobile — collapsible navigation, and tables turn into stacked cards on small screens.

---

## 🚀 Run locally

**Requirements:** Node.js 22.13 or newer.

```bash
git clone https://github.com/<your-username>/cinebase.git
cd cinebase
npm install
npm start
```

Public site: **http://localhost:3000** · Admin: **http://localhost:3000/admin**

### Default login
| Username | Password |
|---|---|
| `admin` | `admin123` |

> Change these with the `ADMIN_USERNAME` / `ADMIN_PASSWORD` environment variables **before the first run** (the admin is created only when the database is first set up). After that, change the password from the *Users* page.

On first start the app creates `data/cinebase.db` and seeds 8 sample titles.

### Import titles from OMDb
Set `OMDB_API_KEY` in `.env`, then:
```bash
npm run import:omdb                                   # curated list of popular titles
npm run import:omdb -- --ids tt0133093 tt0110912      # specific IMDb IDs
npm run import:omdb -- --search Batman "Star Wars"    # search results
```
Existing titles (same IMDb ID, or same title/type/year) are updated in place: missing fields are filled and the rating refreshed; Plex links, trailers and manual edits are kept.

---

## ⚙️ Environment variables

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | Port to listen on |
| `SESSION_SECRET` | random per start | Secret for signing session cookies — **set this in production** |
| `ADMIN_USERNAME` | `admin` | Initial admin username |
| `ADMIN_PASSWORD` | `admin123` | Initial admin password |
| `TURSO_DATABASE_URL` | — | Turso database (`libsql://…turso.io`). When set, all data, accounts and sessions live in Turso and are shared by every server instance |
| `TURSO_AUTH_TOKEN` | — | Turso auth token (Read & Write) |
| `DATA_DIR` | `./data` | Folder for the local SQLite file, used when `TURSO_DATABASE_URL` is empty |
| `NODE_ENV` | — | Set to `production` to enable secure (HTTPS-only) cookies |
| `PLEX_URL` | — | Plex server address, e.g. `http://192.168.1.50:32400` |
| `PLEX_TOKEN` | — | Your X-Plex-Token |
| `TMDB_API_KEY` | — | TMDB v3 API key or v4 read token |
| `OMDB_API_KEY` | — | OMDb key, used by `npm run import:omdb` |
| `VIDSRC_DOMAINS` | `vidsrc.pm,vidsrc.cc` | Player mirrors, comma-separated; the first is the default |
| `VIDY` | `1` | Vidy is the default player; `0` hides it |
| `VIDSRC_SANDBOX` | `0` | `1` sandboxes the player iframe (blocks popups/redirects; some mirrors won't play) |

In production (`NODE_ENV=production`) the server refuses to start without `SESSION_SECRET`, and refuses to create the first admin with the default `admin123` password.

Copy `.env.example` to `.env` and edit it. `npm start` loads it automatically.

---

## 🏠 Running on a home server with Plex

1. Install Node.js 22 LTS on the machine that runs Plex (or any machine on the same network).
2. `npm install`, then copy `.env.example` to `.env`.
3. Set `PLEX_URL=http://127.0.0.1:32400` if CineBase runs on the Plex machine; otherwise use that machine's LAN IP.
4. Get your token: in Plex Web open any item → ⋯ → **Get Info** → **View XML**. Copy the `X-Plex-Token=` value from the URL into `PLEX_TOKEN`.
5. `npm start`, open `http://<server-ip>:3000` from any device on your Wi-Fi, log in, go to **Plex → Sync library**.
6. **Away from home:** install [Tailscale](https://tailscale.com) on the server and your phone/laptop and open `http://<tailscale-ip>:3000`. Don't port-forward the admin panel to the open internet.
7. **Keep it running** after reboots: `npm i -g pm2 && pm2 start npm --name cinebase -- start && pm2 save`. On Linux also run `pm2 startup`. On Windows use `pm2-windows-startup`.

---

## 🌐 Deploy to the internet (Render)

1. Push this repo to GitHub.
2. On [render.com](https://render.com) → **New → Web Service** → connect the repo (or use **New → Blueprint**, which reads `render.yaml`).
3. Build command: `npm install` · Start command: `npm start`
4. Add environment variables: `NODE_ENV=production`, `SESSION_SECRET=<long random string>`, `ADMIN_PASSWORD=<your password>`.
5. Deploy — you get a public URL like `https://cinebase.onrender.com`.

> **Data persistence:** serverless hosts (Vercel) and Render's free tier wipe local files, so set `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` to a free [Turso](https://turso.tech) database. Titles, accounts and logins then survive deploys and are shared across instances. Without Turso, a local SQLite file in `DATA_DIR` is used.

---

## 📁 Project structure

```
cinebase/
├── server.js              # App setup, sessions, dashboard route
├── db.js                  # SQLite schema + seed data
├── middleware/
│   └── auth.js            # Login guard + flash helper
├── routes/
│   ├── auth.js            # /login (rate-limited), /logout
│   ├── dashboard.js       # Admin dashboard
│   ├── titles.js          # Movies & series CRUDL, search, CSV export
│   ├── users.js           # Users CRUDL + search
│   ├── plex.js            # Plex status + library sync (admin)
│   └── site.js            # Public frontend + Plex play/artwork proxy
├── services/
│   ├── plex.js            # Plex Media Server API client
│   ├── tmdb.js            # TMDB API client
│   ├── vidsrc.js          # VidSrc player config (mirrors, embed URLs)
│   └── session-store.js   # SQLite session store (sessions survive restarts)
├── scripts/
│   └── import-omdb.js     # OMDb catalogue importer
├── views/                 # EJS templates
│   ├── partials/          # header / footer
│   ├── titles/            # index, form, show
│   ├── users/             # index, form
│   ├── site/              # public home, browse, detail
│   ├── plex.ejs
│   ├── login.ejs
│   ├── dashboard.ejs
│   └── error.ejs
├── public/css/            # style.css (admin), site.css (public)
├── public/js/             # admin.js, title-form.js, site.js, player.js, stream-language.js (also used by the server; no inline scripts, for the CSP)
├── render.yaml            # One-click Render deployment
└── package.json
```

## 🗄️ Database schema

**users** — `id, name, username (unique), email (unique), password (bcrypt), role (admin|user), created_at`

**titles** — `id, title, type (Movie|Series), genre, language, release_year, director, cast_members, seasons, duration_min, rating (0–10), platform, status (Released|Ongoing|Upcoming|Ended), synopsis, poster_url, backdrop_url, trailer_key, tmdb_id, plex_rating_key, created_at, updated_at`

Existing databases are upgraded automatically on start (new columns are added in place).

---

## 🔒 Security notes
- Parameterised SQL queries everywhere (no SQL injection).
- EJS escapes all output (no stored XSS).
- Session ID is regenerated on login; cookies are `httpOnly` + `sameSite=lax`.
- Server-side validation on every form, not just browser checks.
- Login is rate-limited (10 failed attempts per 15 minutes per IP) and doesn't leak which usernames exist.
- Security headers via `helmet`, including a Content Security Policy that only allows the site's own scripts.
- Sessions are stored in SQLite, so they survive restarts.



## 📄 License
MIT
