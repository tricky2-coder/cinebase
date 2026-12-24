// How much video goes through Kari. The free host it runs on sends 5 GB a month. Then it switches Kari off until the
// next month, and with it the questions about films that the apps live on: those are tiny, but an episode of anime in
// 1080p has 850 MB. So the website counts, saves when it gets tight, and stops video through Kari in time. Streams that
// come straight from their own host don't count, and go on.
const db = require('../db');

// 0: Kari has a host without a limit
const asked = Number(process.env.KARI_DATA_LIMIT_MB || 5000);
const LIMIT_MB = asked >= 0 ? asked : 5000;
const CACHE_MS = 30 * 1000;
const key = () => `kari_mb_${new Date().toISOString().slice(0, 7)}`;
let cache = null;

async function used() {
  if (cache?.key !== key() || cache.exp < Date.now()) {
    const row = await db.get('SELECT value FROM app_settings WHERE key = ?', key());
    cache = { key: key(), exp: Date.now() + CACHE_MS, mb: Number(row?.value) || 0 };
  }
  return cache.mb;
}

// What a player reports: whole megabytes, a few at a time
async function add(mb) {
  mb = Math.min(200, Math.floor(Number(mb)));
  if (!(mb > 0)) return;
  await db.run(`INSERT INTO app_settings (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = CAST(app_settings.value AS INTEGER) + ?`, key(), String(mb), mb);
  if (cache) cache.mb += mb;
}

// 'full': no need to save. 'small': a smaller picture, unless the viewer wants a large one. 'none': no video through Kari
async function mode() {
  if (!LIMIT_MB) return 'full';
  try {
    const mb = await Promise.race([used(), new Promise((_, no) => setTimeout(no, 1500, new Error('no answer')).unref())]);
    return mb > LIMIT_MB * 0.85 ? 'none' : mb > LIMIT_MB * 0.45 ? 'small' : 'full';
  } catch { return 'full'; }
}

module.exports = { add, used, mode, LIMIT_MB };
