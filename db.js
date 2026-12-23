// Database layer. Two backends behind one async API:
//   - Turso (hosted SQLite) when TURSO_DATABASE_URL is set — shared by every server instance,
//     so accounts, sessions and titles survive deploys and work on Vercel.
//   - A local SQLite file (node:sqlite, built into Node 22.13+) otherwise.
// API: db.get / db.all / db.run (sql, ...params | {named}), db.exec(sql), db.transaction(async tx => …),
//      db.ready (resolves once the schema is in place), db.close().
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcryptjs');

const TURSO_URL = (process.env.TURSO_DATABASE_URL || '').trim();

// "@name" placeholders -> "?" with an ordered argument list (outside string literals only),
// so both backends see plain positional parameters.
function bind(sql, args) {
  if (args.length === 1 && args[0] && typeof args[0] === 'object' && !Array.isArray(args[0])) {
    const named = args[0];
    const values = [];
    const out = sql.split("'").map((part, i) => (i % 2 ? part : part.replace(/@([A-Za-z_]\w*)/g, (_, k) => {
      if (!(k in named)) throw new Error(`Missing SQL parameter @${k}`);
      values.push(named[k]);
      return '?';
    }))).join("'");
    return { sql: out, args: values.map(clean) };
  }
  const flat = args.length === 1 && Array.isArray(args[0]) ? args[0] : args;
  return { sql, args: flat.map(clean) };
}
const clean = v => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v);

function localBackend() {
  const { DatabaseSync } = require('node:sqlite');
  const dataDir = process.env.DATA_DIR || (process.env.VERCEL ? '/tmp/cinebase-data' : path.join(__dirname, 'data'));
  fs.mkdirSync(dataDir, { recursive: true });
  const conn = new DatabaseSync(path.join(dataDir, 'cinebase.db'));
  conn.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  const stmts = new Map();
  const stmt = sql => { if (!stmts.has(sql)) stmts.set(sql, conn.prepare(sql)); return stmts.get(sql); };
  const api = {
    async get(sql, ...a) { const b = bind(sql, a); return stmt(b.sql).get(...b.args); },
    async all(sql, ...a) { const b = bind(sql, a); return stmt(b.sql).all(...b.args); },
    async run(sql, ...a) {
      const b = bind(sql, a);
      const r = stmt(b.sql).run(...b.args);
      return { changes: Number(r.changes), lastInsertRowid: Number(r.lastInsertRowid) };
    },
    async exec(sql) { conn.exec(sql); }
  };
  api.runOnce = api.run; // local file: no network, nothing to retry
  return {
    ...api,
    kind: 'local',
    async transaction(fn) {
      conn.exec('BEGIN');
      try { const r = await fn(api); conn.exec('COMMIT'); return r; }
      catch (e) { conn.exec('ROLLBACK'); throw e; }
    },
    close() { conn.close(); }
  };
}

function isTransientFetchError(err) {
  const msg = String(err?.message || '') + ' ' + String(err?.cause?.code || '');
  return /fetch failed|ECONNRESET|ETIMEDOUT|EAI_AGAIN|UND_ERR_SOCKET|socket/i.test(msg);
}

async function withTursoRetry(fn) {
  try {
    return await fn();
  } catch (err) {
    if (!isTransientFetchError(err)) throw err;
    await new Promise(r => setTimeout(r, 150));
    return fn();
  }
}

function tursoBackend() {
  const { createClient } = require('@libsql/client/web'); // HTTP client, no native module
  const client = createClient({ url: TURSO_URL, authToken: (process.env.TURSO_AUTH_TOKEN || '').trim() || undefined });
  const rows = rs => rs.rows.map(r => Object.fromEntries(rs.columns.map((c, i) => [c, r[i]])));
  const on = target => ({
    async get(sql, ...a) { return withTursoRetry(async () => rows(await target.execute(bind(sql, a)))[0]); },
    async all(sql, ...a) { return withTursoRetry(async () => rows(await target.execute(bind(sql, a)))); },
    async run(sql, ...a) {
      return withTursoRetry(async () => {
        const rs = await target.execute(bind(sql, a));
        return { changes: rs.rowsAffected, lastInsertRowid: rs.lastInsertRowid == null ? null : Number(rs.lastInsertRowid) };
      });
    },
    // Writes whose effect must happen exactly once (compare-and-swap, consume-once). Not retried:
    // a connection reset can arrive after the server already committed, and a blind retry would
    // then match 0 rows and report failure for a write that succeeded.
    async runOnce(sql, ...a) {
      const rs = await target.execute(bind(sql, a));
      return { changes: rs.rowsAffected, lastInsertRowid: rs.lastInsertRowid == null ? null : Number(rs.lastInsertRowid) };
    },
    async exec(sql) { return withTursoRetry(() => target.executeMultiple(sql)); }
  });
  return {
    ...on(client),
    kind: 'turso',
    async transaction(fn) {
      const tx = await client.transaction('write');
      try { const r = await fn(on(tx)); await tx.commit(); return r; }
      catch (e) { await tx.rollback().catch(() => {}); throw e; }
      finally { tx.close(); }
    },
    close() { client.close(); }
  };
}

const db = TURSO_URL ? tursoBackend() : localBackend();

// Several server instances can start at once against the same Turso database:
// schema steps and seeds must tolerate another instance having just done the same.
const ignoreRace = re => e => { if (!re.test(e.message)) throw e; };

// Bump when anything in init() changes. A database that is already at this version skips the ~25
// round trips below, which is most of a serverless cold start.
const SCHEMA_VERSION = `2026-12-22-party:${process.env.ADMIN_USERNAME || 'admin'}`;

async function init() {
  const at = await db.get("SELECT value FROM app_settings WHERE key = 'schema_version'").catch(e => {
    if (/no such table/i.test(e.message)) return null; // first run
    throw e;
  });
  if (at?.value === SCHEMA_VERSION) return;

  await db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      name        TEXT NOT NULL,
      username    TEXT NOT NULL UNIQUE,
      email       TEXT NOT NULL UNIQUE,
      password    TEXT NOT NULL,
      role        TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('admin','user')),
      created_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS titles (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      title        TEXT NOT NULL,
      type         TEXT NOT NULL CHECK (type IN ('Movie','Series')),
      genre        TEXT NOT NULL,
      language     TEXT NOT NULL,
      release_year INTEGER NOT NULL,
      director     TEXT,
      cast_members TEXT,
      seasons      INTEGER,
      duration_min INTEGER,
      rating       REAL CHECK (rating BETWEEN 0 AND 10),
      platform     TEXT,
      status       TEXT NOT NULL DEFAULT 'Released' CHECK (status IN ('Released','Ongoing','Upcoming','Ended')),
      synopsis     TEXT,
      created_at   TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at   TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key   TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      sid     TEXT PRIMARY KEY,
      sess    TEXT NOT NULL,
      expires INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS profiles (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name       TEXT NOT NULL,
      avatar     TEXT NOT NULL DEFAULT '/profiles/avatars/purple-superhero.svg',
      is_kids    INTEGER NOT NULL DEFAULT 0,
      pin        TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS watchlists (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      profile_id   INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      media_type   TEXT NOT NULL,
      media_id     TEXT NOT NULL,
      title        TEXT NOT NULL,
      poster_url   TEXT,
      release_year TEXT,
      rating       REAL,
      href         TEXT NOT NULL,
      created_at   TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(profile_id, media_type, media_id)
    );

    CREATE TABLE IF NOT EXISTS watch_history (
      id               INTEGER PRIMARY KEY AUTOINCREMENT,
      profile_id       INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      user_id          INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      media_type       TEXT NOT NULL,
      media_id         TEXT NOT NULL,
      title            TEXT NOT NULL,
      poster_url       TEXT,
      href             TEXT NOT NULL,
      season           INTEGER,
      episode          INTEGER,
      progress_seconds REAL DEFAULT 0,
      duration_seconds REAL DEFAULT 0,
      updated_at       TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(profile_id, media_type, media_id)
    );

    CREATE TABLE IF NOT EXISTS followed_people (
      id                    INTEGER PRIMARY KEY AUTOINCREMENT,
      profile_id            INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      user_id               INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      source                TEXT NOT NULL CHECK (source IN ('tmdb','anime')),
      person_id             TEXT NOT NULL,
      name                  TEXT NOT NULL,
      photo                 TEXT,
      href                  TEXT NOT NULL,
      notify_enabled        INTEGER NOT NULL DEFAULT 1,
      last_known_work_id    TEXT,
      last_known_work_title TEXT,
      last_known_work_date  TEXT,
      last_checked_at       TEXT,
      created_at            TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(profile_id, source, person_id)
    );

    CREATE TABLE IF NOT EXISTS person_notifications (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      profile_id   INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      source       TEXT NOT NULL CHECK (source IN ('tmdb','anime')),
      person_id    TEXT NOT NULL,
      person_name  TEXT NOT NULL,
      person_photo TEXT,
      media_type   TEXT NOT NULL,
      media_id     TEXT NOT NULL,
      work_title   TEXT NOT NULL,
      poster_url   TEXT,
      release_date TEXT,
      href         TEXT NOT NULL,
      is_read      INTEGER NOT NULL DEFAULT 0,
      created_at   TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(profile_id, source, person_id, media_id)
    );

    -- TV / app sign-in by code: the device shows user_code (and a QR), a signed-in browser approves it at /pair
    CREATE TABLE IF NOT EXISTS device_auth_codes (
      id               INTEGER PRIMARY KEY AUTOINCREMENT,
      device_code_hash TEXT NOT NULL UNIQUE,          -- sha256 of the secret the device polls with
      user_code        TEXT NOT NULL,                  -- 6 chars, stored without the dash (e.g. K7M9XP)
      device_name      TEXT,
      platform         TEXT,
      status           TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','denied','consumed')),
      user_id          INTEGER REFERENCES users(id) ON DELETE CASCADE,
      expires_at       INTEGER NOT NULL,               -- epoch ms
      last_polled_at   INTEGER,                        -- epoch ms, enforces the poll interval
      created_at       TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- One row per signed-in app/device. Holds the (hashed) rotating refresh token.
    CREATE TABLE IF NOT EXISTS api_tokens (
      id                 INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id            INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      active_profile_id  INTEGER REFERENCES profiles(id) ON DELETE SET NULL,
      refresh_token_hash TEXT NOT NULL,
      prev_refresh_token_hash TEXT,                    -- the token before the last rotation (reuse detection)
      rotated_at         INTEGER,                      -- epoch ms of the last rotation
      device_name        TEXT,
      platform           TEXT,
      expires_at         INTEGER NOT NULL,             -- epoch ms (sliding 90 days)
      last_used_at       INTEGER,
      created_at         TEXT NOT NULL DEFAULT (datetime('now')),
      revoked_at         INTEGER
    );
  `);

  // Media / integration columns — added via migration so existing databases upgrade in place
  const existingCols = (await db.all('PRAGMA table_info(titles)')).map(c => c.name);
  const newCols = {
    poster_url: 'TEXT',
    backdrop_url: 'TEXT',
    trailer_key: 'TEXT',          // YouTube video id
    imdb_id: 'TEXT',              // IMDb ID (e.g. tt1375666) for VidSrc playback
    tmdb_id: 'INTEGER',           // TMDB ID for VidSrc playback
    anilist_id: 'INTEGER',        // AniList ID for Vidy anime playback
    plex_rating_key: 'TEXT',      // links the record to an item on your Plex server
    tmdb_checked_at: 'TEXT'       // last TMDB enrich attempt, so unmatched titles aren't retried every run
  };
  for (const [col, type] of Object.entries(newCols)) {
    if (!existingCols.includes(col)) await db.exec(`ALTER TABLE titles ADD COLUMN ${col} ${type}`).catch(ignoreRace(/duplicate column/i));
  }
  const profileCols = (await db.all(`PRAGMA table_info(profiles)`)).map(c => c.name);
  if (!profileCols.includes('pin')) {
    await db.exec(`ALTER TABLE profiles ADD COLUMN pin TEXT DEFAULT NULL`).catch(ignoreRace(/duplicate column/i));
  }
  const followCols = (await db.all(`PRAGMA table_info(followed_people)`)).map(c => c.name);
  const followMigrations = {
    notify_enabled: 'INTEGER NOT NULL DEFAULT 1',
    last_known_work_id: 'TEXT',
    last_known_work_title: 'TEXT',
    last_known_work_date: 'TEXT',
    last_checked_at: 'TEXT'
  };
  for (const [col, type] of Object.entries(followMigrations)) {
    if (!followCols.includes(col)) {
      await db.exec(`ALTER TABLE followed_people ADD COLUMN ${col} ${type}`).catch(ignoreRace(/duplicate column/i));
    }
  }
  const tokenCols = (await db.all('PRAGMA table_info(api_tokens)')).map(c => c.name);
  for (const [col, type] of Object.entries({ prev_refresh_token_hash: 'TEXT', rotated_at: 'INTEGER' })) {
    if (!tokenCols.includes(col)) {
      await db.exec(`ALTER TABLE api_tokens ADD COLUMN ${col} ${type}`).catch(ignoreRace(/duplicate column/i));
    }
  }
  await db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_titles_plex ON titles(plex_rating_key) WHERE plex_rating_key IS NOT NULL;
    CREATE TABLE IF NOT EXISTS lists (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      profile_id  INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name        TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      is_public   INTEGER NOT NULL DEFAULT 0,
      created_at  TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS list_items (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      list_id    INTEGER NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
      media_type TEXT NOT NULL,
      media_id   TEXT NOT NULL,
      title      TEXT NOT NULL,
      poster_url TEXT,
      href       TEXT NOT NULL,
      year       TEXT,
      rating     REAL,
      position   INTEGER NOT NULL DEFAULT 0,
      UNIQUE(list_id, media_type, media_id)
    );
    -- Watch parties (services/party.js). Times are milliseconds; "at" is empty while waiting for players to load
    CREATE TABLE IF NOT EXISTS parties (
      code    TEXT PRIMARY KEY,
      path    TEXT NOT NULL,
      host_id INTEGER NOT NULL,
      host    TEXT NOT NULL,
      season  INTEGER NOT NULL DEFAULT 0,
      episode INTEGER NOT NULL DEFAULT 0,
      pos     REAL NOT NULL DEFAULT 0,
      playing INTEGER NOT NULL DEFAULT 1,
      at      INTEGER,
      rev     INTEGER NOT NULL DEFAULT 1,
      act     TEXT NOT NULL DEFAULT '',
      by_id   TEXT NOT NULL DEFAULT '',
      by_name TEXT NOT NULL DEFAULT '',
      changed INTEGER NOT NULL,
      used    INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS party_members (
      code       TEXT NOT NULL,
      id         TEXT NOT NULL,
      profile_id INTEGER NOT NULL,
      name       TEXT NOT NULL,
      avatar     TEXT NOT NULL DEFAULT '',
      follow     INTEGER NOT NULL DEFAULT 0,
      ready      INTEGER NOT NULL DEFAULT -1,
      joined     INTEGER NOT NULL,
      seen       INTEGER NOT NULL,
      PRIMARY KEY (code, id)
    );
    -- What the ready-made lists held when they were last put together (services/lists.js)
    CREATE TABLE IF NOT EXISTS ready_lists (
      slug       TEXT PRIMARY KEY,
      count      INTEGER NOT NULL,
      posters    TEXT NOT NULL,
      titles     TEXT NOT NULL,
      items      TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_lists_profile ON lists(profile_id, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_lists_public ON lists(is_public, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_list_items_list ON list_items(list_id, position);
    CREATE INDEX IF NOT EXISTS idx_titles_genre ON titles(genre);
    CREATE INDEX IF NOT EXISTS idx_titles_type ON titles(type);
    CREATE INDEX IF NOT EXISTS idx_titles_rating ON titles(rating);
    CREATE INDEX IF NOT EXISTS idx_titles_anilist ON titles(anilist_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires);
    CREATE INDEX IF NOT EXISTS idx_watch_history_profile_updated ON watch_history(profile_id, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_watchlists_profile_id ON watchlists(profile_id, id DESC);
    CREATE INDEX IF NOT EXISTS idx_followed_people_profile ON followed_people(profile_id, id DESC);
    CREATE INDEX IF NOT EXISTS idx_person_notif_profile ON person_notifications(profile_id, is_read, id DESC);
    CREATE INDEX IF NOT EXISTS idx_device_codes_user_code ON device_auth_codes(user_code, status);
    CREATE INDEX IF NOT EXISTS idx_device_codes_expires ON device_auth_codes(expires_at);
    CREATE INDEX IF NOT EXISTS idx_api_tokens_user ON api_tokens(user_id);
  `);

  // One record per IMDb ID. Existing duplicates must be merged by hand before the index can be created.
  const imdbDupes = await db.all(`SELECT imdb_id, GROUP_CONCAT(id) ids FROM titles
    WHERE imdb_id IS NOT NULL GROUP BY imdb_id HAVING COUNT(*) > 1`);
  if (imdbDupes.length) {
    console.warn('Warning: duplicate imdb_id values, unique index not created:');
    imdbDupes.forEach(d => console.warn(`  ${d.imdb_id} -> title ids ${d.ids}`));
  } else {
    await db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_titles_imdb ON titles(imdb_id) WHERE imdb_id IS NOT NULL');
  }

  // Seed default admin
  const adminUser = process.env.ADMIN_USERNAME || 'admin';
  const adminPass = process.env.ADMIN_PASSWORD || 'admin123';
  if (!(await db.get('SELECT id FROM users WHERE username = ?', adminUser))) {
    if (process.env.NODE_ENV === 'production' && adminPass === 'admin123') {
      console.warn('SECURITY WARNING: Using default admin password in production. Please set ADMIN_PASSWORD in your environment variables.');
    }
    await db.run('INSERT INTO users (name, username, email, password, role) VALUES (?, ?, ?, ?, ?)',
      'Administrator', adminUser, 'admin@cinebase.local', bcrypt.hashSync(adminPass, 10), 'admin')
      .then(() => console.log(`Seeded admin account -> username: ${adminUser}`))
      .catch(ignoreRace(/UNIQUE constraint/i));
  }

  // Seed sample titles
  if ((await db.get('SELECT COUNT(*) AS c FROM titles')).c === 0) {
    const samples = [
      { title: 'Inception', type: 'Movie', genre: 'Sci-Fi', language: 'English', release_year: 2010, director: 'Christopher Nolan', cast_members: 'Leonardo DiCaprio, Joseph Gordon-Levitt', seasons: null, duration_min: 148, rating: 8.8, platform: 'Netflix', status: 'Released', synopsis: 'A thief who steals secrets through dream-sharing is given a chance at redemption.', imdb_id: 'tt1375666', tmdb_id: 27205 },
      { title: 'Breaking Bad', type: 'Series', genre: 'Crime', language: 'English', release_year: 2008, director: 'Vince Gilligan', cast_members: 'Bryan Cranston, Aaron Paul', seasons: 5, duration_min: 47, rating: 9.5, platform: 'Netflix', status: 'Ended', synopsis: 'A chemistry teacher turns to manufacturing drugs to secure his family\'s future.', imdb_id: 'tt0903747', tmdb_id: 1396 },
      { title: '3 Idiots', type: 'Movie', genre: 'Comedy', language: 'Hindi', release_year: 2009, director: 'Rajkumar Hirani', cast_members: 'Aamir Khan, R. Madhavan, Sharman Joshi', seasons: null, duration_min: 170, rating: 8.4, platform: 'Prime Video', status: 'Released', synopsis: 'Two friends search for their long-lost college companion.', imdb_id: 'tt1187043', tmdb_id: 20453 },
      { title: 'Sacred Games', type: 'Series', genre: 'Thriller', language: 'Hindi', release_year: 2018, director: 'Anurag Kashyap', cast_members: 'Saif Ali Khan, Nawazuddin Siddiqui', seasons: 2, duration_min: 50, rating: 8.5, platform: 'Netflix', status: 'Ended', synopsis: 'A Mumbai police officer receives a cryptic call from a notorious gangster.', imdb_id: 'tt6077448', tmdb_id: 79813 },
      { title: 'Interstellar', type: 'Movie', genre: 'Sci-Fi', language: 'English', release_year: 2014, director: 'Christopher Nolan', cast_members: 'Matthew McConaughey, Anne Hathaway', seasons: null, duration_min: 169, rating: 8.7, platform: 'Prime Video', status: 'Released', synopsis: 'Explorers travel through a wormhole in search of a new home for humanity.', imdb_id: 'tt0816692', tmdb_id: 157336 },
      { title: 'Panchayat', type: 'Series', genre: 'Comedy', language: 'Hindi', release_year: 2020, director: 'Deepak Kumar Mishra', cast_members: 'Jitendra Kumar, Neena Gupta', seasons: 4, duration_min: 32, rating: 9.0, platform: 'Prime Video', status: 'Ongoing', synopsis: 'An engineering graduate becomes secretary of a remote village panchayat.', imdb_id: 'tt12004706', tmdb_id: 101188 },
      { title: 'Stranger Things', type: 'Series', genre: 'Horror', language: 'English', release_year: 2016, director: 'The Duffer Brothers', cast_members: 'Millie Bobby Brown, Finn Wolfhard', seasons: 5, duration_min: 51, rating: 8.7, platform: 'Netflix', status: 'Ended', synopsis: 'Kids in a small town uncover supernatural experiments and a parallel world.', imdb_id: 'tt4574334', tmdb_id: 66732 },
      { title: 'RRR', type: 'Movie', genre: 'Action', language: 'Telugu', release_year: 2022, director: 'S. S. Rajamouli', cast_members: 'N. T. Rama Rao Jr., Ram Charan', seasons: null, duration_min: 187, rating: 7.8, platform: 'Netflix', status: 'Released', synopsis: 'A fictional story of two revolutionaries in 1920s India.', imdb_id: 'tt8178634', tmdb_id: 579974 }
    ];
    // A concurrent instance seeding at the same time trips the imdb_id unique index; its copy wins
    await db.transaction(async tx => {
      for (const r of samples) {
        await tx.run(`INSERT INTO titles
          (title, type, genre, language, release_year, director, cast_members, seasons, duration_min, rating, platform, status, synopsis, imdb_id, tmdb_id)
          VALUES (@title,@type,@genre,@language,@release_year,@director,@cast_members,@seasons,@duration_min,@rating,@platform,@status,@synopsis,@imdb_id,@tmdb_id)`, r);
      }
    }).then(() => console.log(`Seeded ${samples.length} sample titles`)).catch(ignoreRace(/UNIQUE constraint/i));
  }

  // Ensure anime sample titles exist in the local catalogue for offline/local testing
  const animeSamples = [
    { title: 'Attack on Titan', type: 'Series', genre: 'Anime', language: 'Japanese', release_year: 2013, director: 'Tetsuro Araki', cast_members: 'Yuki Kaji, Yui Ishikawa', seasons: 4, duration_min: 24, rating: 9.1, platform: 'Crunchyroll', status: 'Ended', synopsis: 'Humanity fights against giant humanoid Titans.', anilist_id: 16498, imdb_id: 'tt2560140', tmdb_id: 1429 },
    { title: 'Death Note', type: 'Series', genre: 'Anime', language: 'Japanese', release_year: 2006, director: 'Tetsuro Araki', cast_members: 'Mamoru Miyano, Kappei Yamaguchi', seasons: 1, duration_min: 23, rating: 9.0, platform: 'Netflix', status: 'Ended', synopsis: 'A high school student discovers a supernatural notebook.', anilist_id: 1535, imdb_id: 'tt0877057', tmdb_id: 13916 },
    { title: 'One Piece', type: 'Series', genre: 'Anime', language: 'Japanese', release_year: 1999, director: 'Konosuke Uda', cast_members: 'Mayumi Tanaka, Kazuya Nakai', seasons: 1, duration_min: 24, rating: 9.0, platform: 'Crunchyroll', status: 'Ongoing', synopsis: 'Monkey D. Luffy searches for the legendary treasure.', anilist_id: 21, imdb_id: 'tt0388629', tmdb_id: 37854 }
  ];
  for (const a of animeSamples) {
    const exists = await db.get('SELECT id FROM titles WHERE anilist_id = ? OR imdb_id = ?', a.anilist_id, a.imdb_id);
    if (!exists) {
      await db.run(`INSERT INTO titles
        (title, type, genre, language, release_year, director, cast_members, seasons, duration_min, rating, platform, status, synopsis, anilist_id, imdb_id, tmdb_id)
        VALUES (@title,@type,@genre,@language,@release_year,@director,@cast_members,@seasons,@duration_min,@rating,@platform,@status,@synopsis,@anilist_id,@imdb_id,@tmdb_id)`, a)
        .catch(ignoreRace(/UNIQUE constraint/i));
    }
  }

  await db.run(`INSERT INTO app_settings (key, value) VALUES ('schema_version', ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value`, SCHEMA_VERSION);
}

let readyPromise = null;
function ensureReady() {
  if (!readyPromise) {
    readyPromise = init().catch(err => {
      readyPromise = null; // allow next request to retry on transient serverless cold-start failure
      throw err;
    });
  }
  return readyPromise;
}

db.ready = ensureReady();
db.ensureReady = ensureReady;
db.ready.catch(() => {}); // surfaced by whoever awaits it (server start-up / request middleware)
if (db.kind === 'turso') console.log('Database: Turso', TURSO_URL.replace(/^libsql:\/\//, ''));

module.exports = db;
