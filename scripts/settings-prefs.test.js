// Device settings (public/js/prefs.js) and the Settings page that edits them (views/site/settings.ejs).
// Run: node --test scripts/settings-prefs.test.js
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

for (const k of Object.keys(process.env)) if (/^(TURSO|ADMIN_|KARI_|PLEX_|TMDB_|STREAM_|JELLYFIN_|PROVIDER_|ANIVEXA_|VIDSRC_|API_|OMDB_|VIDY$)/i.test(k)) delete process.env[k];
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cb-settings-test-'));
Object.assign(process.env, {
  VERCEL: '1', NODE_ENV: 'development', SESSION_SECRET: crypto.randomBytes(24).toString('hex'),
  ADMIN_USERNAME: 'admin', ADMIN_PASSWORD: 'admin123', DATA_DIR: dataDir, TMDB_API_KEY: '', KARI_API_URL: ''
});
const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');

function prefs(stored = {}) {
  const store = { ...stored };
  const events = [];
  const document = { documentElement: { dataset: {} }, dispatchEvent: e => events.push(e.detail), addEventListener: () => {} };
  const window = {};
  vm.runInNewContext(read('public/js/prefs.js'), {
    window, document, CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init.detail; } },
    addEventListener: () => {},
    localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } }
  });
  return { P: window.cbPrefs, store, events, root: document.documentElement };
}

test('defaults, and stored values outside what is allowed fall back to them', () => {
  const { P, root } = prefs({ 'cinebase.seekStep': '7', 'cinebase.volume': '250', 'cinebase.playerStyle': 'apple', 'cinebase.sub.delay': '1.3' });
  assert.equal(P.get('playerStyle'), 'apple');
  assert.equal(root.dataset.playerStyle, 'apple', 'known before the first paint');
  assert.equal(P.get('seekStep'), 10);
  assert.equal(P.get('volume'), 100);
  assert.equal(P.get('subDelay'), 1.5);
  assert.equal(P.get('controlsHideMs'), 3000);
  assert.equal(P.get('hoverPreviews'), true);
  assert.equal(P.get('hideNotWorkingServers'), false);
  assert.equal(P.get('defaultServer'), 'artplayer');
});

test('older keys keep their old values', () => {
  const { P, store } = prefs({ 'cinebase.autonext': 'false', 'cinebase.sub.enabled': '0' });
  assert.equal(P.get('autoNext'), false);
  assert.equal(P.get('subEnabled'), false);
  P.set('autoNext', true);
  P.set('subEnabled', true);
  P.set('autoSkip', true);
  assert.equal(store['cinebase.autonext'], 'true');
  assert.equal(store['cinebase.sub.enabled'], '1');
  assert.equal(store['cinebase.autoSkip'], 'true');
});

test('a change is announced, and reset clears only settings', () => {
  const keep = { 'cinebase.pos.42': '{"t":300}', 'cinebase.player.42': 'www.vidy.st', 'cinebase.serverHealth': '{}', cb_cj_theme: 'gold' };
  const { P, store, events } = prefs({ ...keep, 'cinebase.playerStyle': 'netflix', 'cinebase.sub.size': 'large' });
  P.set('seekStep', 30);
  assert.equal(events.at(-1).name, 'seekStep');
  assert.equal(events.at(-1).value, 30);
  P.reset();
  assert.equal(store['cinebase.playerStyle'], undefined);
  assert.equal(store['cinebase.sub.size'], undefined);
  assert.equal(store['cinebase.seekStep'], undefined);
  assert.equal(store.cb_cj_theme, undefined, 'the theme is a setting too');
  for (const k of ['cinebase.pos.42', 'cinebase.player.42', 'cinebase.serverHealth']) assert.equal(store[k], keep[k], k);
});

// ---------- The Settings page ----------
let server, base, db;
before(async () => {
  db = require('../db');
  const app = require('../server');
  await db.ready;
  server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  await new Promise(resolve => server.close(resolve));
  db.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('Settings has a control for every setting and no inline script', async () => {
  const login = await fetch(`${base}/login`, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'username=admin&password=admin123' });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const r = await fetch(`${base}/settings`, { headers: { Cookie: cookie } });
  assert.equal(r.status, 200);
  const html = await r.text();
  const { P } = prefs();
  for (const name of Object.keys(P.DEFS)) assert.match(html, new RegExp(`data-pref="${name}"`), name);
  for (const id of ['player-look', 'playback', 'subtitles', 'servers', 'login-appearance', 'christmas', 'prefs-reset-dialog', 'srv-reset-all']) assert.match(html, new RegExp(`id="${id}"`), id);
  assert.equal([...html.matchAll(/<script(?![^>]*\s(?:src=|type="application\/json"))[^>]*>/g)].length, 0, 'scripts come from files (CSP); JSON data blocks are not run');
  assert.match(html, /\/js\/prefs\.js\?v=/);
  assert.match(html, /\/js\/settings-prefs\.js\?v=/);
  assert.doesNotMatch(html, /\b(body|html):has\(/);
});
