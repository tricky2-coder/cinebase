// Site-wide switches an admin can flip (stored in the database, shared by every server instance).
// Reads are cached for a few seconds: these are needed on every page and hardly ever change.
const db = require('../db');

const TTL_MS = 15 * 1000;
let cache = null;
let loading = null;

async function all() {
  if (cache && cache.exp > Date.now()) return cache.values;
  loading ||= db.all('SELECT key, value FROM app_settings')
    .then(rows => {
      cache = { exp: Date.now() + TTL_MS, values: Object.fromEntries(rows.map(r => [r.key, r.value])) };
      return cache.values;
    })
    .finally(() => { loading = null; });
  return loading;
}

async function set(key, value) {
  await db.run(`INSERT INTO app_settings (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value`, key, String(value));
  cache = null;
}

// Christmas look (snow, lights, Santa hat, Christmas films). Off unless an admin turns it on.
const christmas = async () => {
  try { return (await all()).christmas === '1'; } catch { return false; }
};

module.exports = { all, set, christmas };
