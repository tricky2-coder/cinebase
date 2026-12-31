# Schema proposal: profiles and personalization (draft, not implemented)

Status: proposal only. Nothing in this document has been applied to db.js, to any database or to the API.
Covers checklist D02, D03, D04, D05, B27, D10–D12, D14, D15/D16, D20, D21/D22.
Written against website/db.js at `SCHEMA_VERSION = 2026-12-22-party:<admin>`.

## Ground rules

- **Additive only.** New tables and nullable columns. No column is dropped, renamed or retyped, so the current code keeps working against an upgraded database and an older deployment keeps working against it too.
- **Per profile.** Every new row has `profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE` and `user_id ... REFERENCES users(id) ON DELETE CASCADE`, like `watchlists` and `watch_history`. Every query filters on the active profile id that server.js (web) or `requireApiProfile` (app API) has already checked belongs to the account. Deleting a profile or an account removes its rows.
- **One code path.** New reads and writes go in services/library.js (or a new services/preferences.js) and are called from both routes/profiles.js and routes/api-v1.js. Today the watchlist, history and notification logic exists twice (routes/profiles.js and services/library.js / services/people.js). New features should not add a third copy.
- **Same migration style as today.** `CREATE TABLE IF NOT EXISTS` inside `init()`, plus `PRAGMA table_info` checks and `ALTER TABLE ... ADD COLUMN` with `ignoreRace(/duplicate column/i)` for new columns, then a `SCHEMA_VERSION` bump. With the bump, every instance runs `init()` once and then skips it again.
- **Never against the original or production database during development.** Test on the temporary databases that `node preview.cjs --smoke` and the test files create.

## SCHEMA_VERSION plan

1. Land the tables in one bump, `2027-01-xx-profiles:<admin>`. A series of small bumps would make every cold start run `init()` once per bump.
2. Every statement must be safe to run twice and safe to race (`IF NOT EXISTS`, `ON CONFLICT DO NOTHING`, `ignoreRace`). Several instances can start against Turso at the same moment.
3. Release order: the schema bump and read paths first, then writes, then the UI. A database at the new version works with the old code because the old code never reads the new tables.

## Proposed tables

### D02 favorites, D03 statuses, D04 ratings, D05 likes and dislikes, B27 not interested: `title_marks`

One row per profile and title holds a profile's own marks for that title. A single table keeps the reads cheap: one indexed lookup per title page, and one query per row filter.

```sql
CREATE TABLE IF NOT EXISTS title_marks (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_id    INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  media_type    TEXT NOT NULL,                 -- same values as watchlists.media_type
  media_id      TEXT NOT NULL,
  href          TEXT NOT NULL,                 -- safeInternalHref, used to match older rows saved under other ids
  title         TEXT NOT NULL,
  poster_url    TEXT,
  favorite      INTEGER NOT NULL DEFAULT 0,    -- D02
  status        TEXT CHECK (status IN ('planned','watching','completed','dropped')), -- D03, NULL = none
  rating        INTEGER CHECK (rating BETWEEN 1 AND 10),                              -- D04, NULL = not rated
  reaction      INTEGER CHECK (reaction IN (-1, 1)),                                  -- D05, NULL = neither
  not_interested INTEGER NOT NULL DEFAULT 0,   -- B27
  updated_at    TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(profile_id, media_type, media_id)
);
CREATE INDEX IF NOT EXISTS idx_title_marks_profile ON title_marks(profile_id, updated_at);
```

- **Statuses (D03):** set by hand. "watching" and "completed" could also be suggested from `watch_history` (see profile-stats.js `completed()`), but a suggestion is never written without the user's action.
- **Recommendations:** `recommend.seeds()` would skip seeds with `reaction = -1`. `topPicks()` and the "because" rows would leave out titles with `not_interested = 1`. Liked and favorite titles get a higher seed weight. Leaving a title out never deletes the catalogue entry.
- **API (additive):** `GET /api/v1/title/:source/:id/state` gains `marks: { favorite, status, rating, reaction, notInterested }`. New `PUT /api/v1/marks/:mediaType/:mediaId` takes a partial body, and `DELETE` clears the marks. New `GET /api/v1/marks?favorite=1|status=...` returns lists. The web gets `/api/marks/...`, which calls the same library functions.
- **Privacy:** marks belong to the profile and never appear on another profile or in shared lists unless the profile adds them there. Private viewing (D13) does not block marks, because a mark is an explicit action.
- **Rollback:** the old code ignores the table. To remove the feature, stop writing to the table and leave it in place. Dropping it is a separate, deliberate step after a backup.

### D10–D12 per-profile playback preferences, D15/D16 home rows, D17 recommendation controls: `profile_settings`

These preferences now live in browser-wide localStorage (`cinebase.quality`, audio per title, anime sub/dub), so they are shared by every profile in one browser and lost on another device.

```sql
CREATE TABLE IF NOT EXISTS profile_settings (
  profile_id  INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key         TEXT NOT NULL,                   -- allow-listed in code, e.g. 'audio_lang', 'subtitle_lang', 'quality', 'home_rows', 'reco'
  value       TEXT NOT NULL,                   -- JSON, validated and size-capped (e.g. 4 KB) per key
  updated_at  TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (profile_id, key)
);
```

- **D10/D11/D12 values:** `audio_lang` and `subtitle_lang` are ISO 639-1 codes or `"off"`; `quality` is `"auto"` or a height such as `1080`; `anime_audio` is `"sub"` or `"dub"`.
- **The player is unchanged at first.** The server writes the profile's values into the page as defaults, and the player keeps reading localStorage as it does now. A later player change, made by the owner of player.js, would prefer the profile value and keep the per-title override. A server value replaces nothing that the player picked during the session.
- **D15/D16 `home_rows`:** `{ order: ['continue','because','picks','home:trending',...], hidden: ['prov'] }`. Only keys that routes/catalogue.js `rowData()` knows are accepted, and unknown keys are dropped when the setting is read. Continue Watching cannot be hidden from Kids profiles' parents (see D20).
- **D17 `reco`:** `{ seeds: 'history' | 'list' | 'both', excludeAnime: bool }`. Read by `recommend.seeds()`.
- **API:** `GET /api/v1/me/settings` and `PATCH /api/v1/me/settings` with the allow-listed keys. `/me/bootstrap` gains an optional `settings` object, an additive field.
- **Privacy:** these are not personal data beyond preference. They are still per profile and cleared with the profile.
- **Rollback:** the player keeps its localStorage path. If the table is ignored, everything behaves as it does today.

### D14 cross-device progress conflicts: columns on `watch_history`

The table keeps one row per title, and the last write wins. With two devices playing at once, the device that is further behind can move the saved place backwards.

```sql
ALTER TABLE watch_history ADD COLUMN device_id TEXT;        -- api_tokens.id for apps, a per-session random id for the web
ALTER TABLE watch_history ADD COLUMN client_updated_at TEXT; -- when the client recorded the position (ISO 8601)
ALTER TABLE watch_history ADD COLUMN revision INTEGER NOT NULL DEFAULT 0;
```

- **Rule in `saveProgress`:** accept the write when one of these is true: it is the same episode and further along, it is a later episode, or `client_updated_at` is newer than the stored one by more than a grace period. Otherwise keep the stored row and return `{ stored: false, conflict: { season, episode, progress_seconds, updated_at } }`, so the client can offer "Resume from 41:20 (other device)".
- **The API stays additive.** `POST /api/v1/history` keeps `{ success: true }` and adds `conflict` only when there is one. Clients that ignore it behave as today.
- **Rollback:** the columns are nullable. The old code never sets them, which means "no information", and the new rule then falls back to last-write-wins.

### D20 kids profiles and parental controls: columns on `profiles`

Today Kids is a flag. A Kids profile cannot manage profiles, a locked adult profile must exist, and leaving Kids needs an adult PIN. Private viewing is refused for Kids profiles in this draft.

```sql
ALTER TABLE profiles ADD COLUMN max_certificate TEXT;   -- e.g. 'U', 'PG', '12', 'TV-Y7'; NULL = the current Kids behaviour
ALTER TABLE profiles ADD COLUMN blocked_titles TEXT;    -- JSON array of hrefs, capped
ALTER TABLE profiles ADD COLUMN daily_minutes INTEGER;  -- NULL = no limit (needs D14's device id for a fair count)
```

- **Filtering:** catalogue and search rows filter on the certificate that tmdb.js already reads (`release_dates` and `content_ratings`). Titles without a certificate are hidden from a Kids profile when `max_certificate` is set. Anime certificates would need an AniList-to-certificate mapping, which has to be designed first.
- **Who may change it:** only an adult profile, after its PIN check. The rules are the same as `updateProfile()` today.
- **API:** `GET /api/v1/profiles` gains these fields on Kids profiles, which is additive. Apps that ignore them show the same catalogue as today, so app support must ship before the limits are presented as enforced.

### D21 new-episode reminders, D22 release reminders: `reminders`

People-based release alerts exist already (`followed_people` and `person_notifications`, with logic in both routes/profiles.js and services/people.js). Title-based reminders would sit next to them.

```sql
CREATE TABLE IF NOT EXISTS reminders (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_id    INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind          TEXT NOT NULL CHECK (kind IN ('episode','release')),
  media_type    TEXT NOT NULL,
  media_id      TEXT NOT NULL,
  href          TEXT NOT NULL,
  title         TEXT NOT NULL,
  last_known    TEXT,          -- last aired episode (S/E) or release date seen
  last_checked_at TEXT,
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(profile_id, kind, media_type, media_id)
);
```

- **Delivery:** reuse the in-app `person_notifications` list. A `source = 'title'` value, or a sibling `title_notifications` table with the same shape, avoids changing the meaning of existing rows. Checks run on page visits, like `syncNotificationsForProfile` (a few stale rows per visit). External delivery (email or push) is out of scope and stays separate, as ROADMAP step 5 says.
- **API:** `PUT` and `DELETE /api/v1/reminders/:kind/:mediaType/:mediaId` and `GET /api/v1/reminders`. Delivered reminders come back through `GET /api/v1/notifications`.
- **Rollback:** stop checking and leave the table in place.

## Already possible without a schema change (this draft)

| ID | What was done | Where |
|---|---|---|
| D13 | Private viewing for each sign-in and profile, stored in the server-side session, so it needs no database change | services/library.js `privateViewingOn` / `setPrivateViewing`, routes/profiles.js `/api/privacy` |
| D06–D09 | Statistics worked out from `watch_history` when requested, and never stored | services/profile-stats.js, `/profile/stats` |
| D17 (partial) | Shows which titles recommendations start from, and lets the user remove one, through the existing history removal and undo | views/site/_profile_privacy.ejs |
| D18 | A recommendation reset that asks first and can be undone for 30 seconds, through the existing clear and restore endpoints | public/js/profile-prefs.js |

## Open questions for the owner

1. Should private viewing follow the profile across devices? That would need a `profile_settings` row, which must expire.
2. Should Top Picks leave out the titles the user has disliked, or only rank them lower?
3. What certificate scale should D20 use for the region (IN, US, ...)? tmdb.js reads `watch/providers` for IN.
