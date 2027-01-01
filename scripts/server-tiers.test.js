// Server tiers (public/js/server-tiers.js, public/js/server-picks.js, services/server-ranking.js): the rules, the
// grouped server picker, what the player tries next, and the report and admin endpoints against an in-process server
// with its own temporary database. Run: node --test scripts/server-tiers.test.js
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const ejs = require('ejs');

for (const k of Object.keys(process.env)) if (/^(TURSO|ADMIN_|KARI_|PLEX_|TMDB_|STREAM_|JELLYFIN_|PROVIDER_|ANIVEXA_|VIDSRC_|API_|OMDB_|VIDY$)/i.test(k)) delete process.env[k];
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cb-tiers-test-'));
Object.assign(process.env, {
  VERCEL: '1', NODE_ENV: 'development', SESSION_SECRET: crypto.randomBytes(24).toString('hex'),
  ADMIN_USERNAME: 'admin', ADMIN_PASSWORD: 'admin123', DATA_DIR: dataDir, TMDB_API_KEY: '', KARI_API_URL: '',
  ANIVEXA_URL: 'http://127.0.0.1:9' // nothing answers there; it only makes the anime servers 2 to 11 appear
});

const T = require('../public/js/server-tiers');
const { player } = require('../services/vidsrc');
const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');

// ---------- The rules ----------
test('known servers start in their tier: vidsrc.cc not working, Vidora unreliable, Vidy and P-Stream reliable', () => {
  assert.equal(T.classify('vidsrc.cc').tier, 'not-working');
  assert.equal(T.classify('vidora').tier, 'unreliable');
  assert.equal(T.classify('www.2embed.cc').tier, 'unreliable');
  for (const id of ['www.vidy.st', 'vidy', 'embed.pstream.cfd', 'pstream', 'artplayer', 'auto', 'kari-api', 'vidrift']) {
    assert.equal(T.classify(id).tier, 'reliable', id);
  }
  assert.equal(T.classify('vidsrc.me').tier, 'working');
  assert.equal(T.classify('some-new-provider').tier, 'working');
  assert.equal(T.normalize('cinecat'), 'catflix');
  assert.equal(T.normalize('<script>'), '');
});

test('results move servers between tiers', () => {
  assert.equal(T.classify('vidsrc.me', { ok: 9, fail: 1 }).tier, 'reliable');
  assert.equal(T.classify('vidsrc.me', { ok: 2, fail: 3 }).tier, 'unreliable');
  assert.equal(T.classify('vidsrc.me', { ok: 0, fail: 3 }).tier, 'not-working');
  assert.equal(T.classify('vidsrc.me', { coolingDownSec: 30 }).tier, 'not-working');
  assert.equal(T.classify('www.vidy.st', { ok: 1, fail: 3 }).tier, 'unreliable');
  assert.equal(T.classify('vidsrc.cc', { ok: 3, fail: 1 }).tier, 'working', 'a dead server that plays again recovers');
  assert.equal(T.classify('www.vidy.st', { ok: 50 }, 'not-working').tier, 'not-working', 'an admin pin wins');
  assert.equal(T.classify('www.vidy.st', { ok: 50 }, 'not-working').override, true);
});

test('counts fade by half in a day, and a report weighs two failures here but one on the server', () => {
  const now = Date.now();
  const e = T.faded({ ok: 4, fail: 2, at: now - T.HALF_LIFE_MS }, now);
  assert.equal(e.ok, 2);
  assert.equal(e.fail, 1);
  assert.equal(T.record(null, 'report', 0, now).fail, 2);
  assert.equal(T.record(null, 'report', 0, now, 1).fail, 1);
});

test('ordering keeps the given order inside a tier', () => {
  const list = ['www.2embed.cc', 'vidsrc.me', 'vidsrc.cc', 'www.vidy.st', 'vidnest.fun', 'embed.pstream.cfd'];
  assert.deepEqual(T.order(list, id => T.classify(id).tier),
    ['www.vidy.st', 'embed.pstream.cfd', 'vidsrc.me', 'vidnest.fun', 'www.2embed.cc', 'vidsrc.cc']);
});

// ---------- The server picker ----------
test('the server picker is grouped by tier and still starts with Kari (Auto)', () => {
  const template = read('views/site/watch.ejs').replace(/^.*include.*$/gm, '');
  for (const item of [{ title: 'Movie', tmdb_id: 123, type: 'Movie' }, { title: 'Anime', anilist_id: 789, type: 'Series' }]) {
    const model = player(item);
    const ids = model.cfg.anime ? ['vidy', 'pstream'] : model.options.map(o => o.domain);
    const serverTiers = Object.fromEntries(ids.map(id => [id, T.classify(id).tier]));
    if (!model.cfg.anime) serverTiers['vidsrc.pm'] = 'not-working';
    const html = ejs.render(template, { player: model, icon: () => '', item, v: 1, back: '/', animeServers: [], serverTiers, serverStats: {} });
    const select = html.match(/<select id="(?:p-mirror|anime-server)"[^>]*>([\s\S]*?)<\/select>/)[1].trim();
    assert.match(select, /^<option value="(?:auto|artplayer)">Kari \(Auto\)<\/option><optgroup label="Reliable"/);
    const labels = [...select.matchAll(/<optgroup label="([^"]+)"/g)].map(m => m[1]);
    assert.deepEqual(labels, model.cfg.anime ? ['Reliable'] : ['Reliable', 'Working', 'Unreliable', 'Not working']);
    for (const o of model.options) if (!model.cfg.anime) assert.ok(select.includes(`value="${o.domain}"`), o.domain);
    assert.match(html, /data-server-stats="/);
    assert.match(html, /id="w-report"/);
  }
});

// ---------- What the player tries next (public/js/server-picks.js) ----------
function picks(stored = {}, sent = []) {
  const store = { 'cinebase.serverHealth': JSON.stringify(stored) };
  const window = { cbTiers: T };
  vm.runInNewContext(read('public/js/server-picks.js'), {
    window, fetch: (url, init) => { sent.push([url, JSON.parse(init.body)]); return Promise.resolve(); },
    document: {}, JSON, Date, Math, Set, Map, Object, Number, String,
    localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } }
  });
  return { p: window.cbServerPicks, store };
}
const select = (values, value = values[0]) => ({ value, options: values.map((v, index) => ({ value: v, index, disabled: false, textContent: v })) });

test('Try another goes to the best server not tried yet and leaves a dead one for last', () => {
  const { p } = picks();
  const sel = select(['artplayer', 'www.vidy.st', 'embed.pstream.cfd', 'vidsrc.me', 'www.2embed.cc', 'vidsrc.cc']);
  const tried = new Set(['artplayer']);
  const order = [];
  for (let i = 0; i < 5; i++) {
    const next = p.next(sel, tried);
    order.push(next.value);
    tried.add(next.value);
    sel.value = next.value;
  }
  assert.deepEqual(order, ['www.vidy.st', 'embed.pstream.cfd', 'vidsrc.me', 'www.2embed.cc', 'vidsrc.cc']);
});

test('what failed in this browser moves a server down, and is reported to the server', () => {
  const sent = [];
  const { p, store } = picks({}, sent);
  p.record('www.vidy.st', 'report');
  assert.equal(p.tierOf('www.vidy.st'), 'reliable', 'one report alone does not sink a reliable server');
  p.record('www.vidy.st', 'report');
  assert.equal(p.tierOf('www.vidy.st'), 'not-working', 'four failures and nothing that played');
  assert.ok(Math.abs(JSON.parse(store['cinebase.serverHealth'])['www.vidy.st'].fail - 4) < 0.001, 'four failures (fading a little by the millisecond)');
  assert.deepEqual(sent.map(([url, body]) => [url, body.id, body.outcome]), [
    ['/api/providers/report', 'www.vidy.st', 'report'], ['/api/providers/report', 'www.vidy.st', 'report']
  ]);
  p.record('vidsrc.me', 'fail');
  p.record('vidsrc.me', 'fail');
  assert.equal(sent.length, 3, 'plain results go to the server at most once a minute per server');
  p.setServerStats({ 'www.vidy.st': { pin: 'reliable' } });
  assert.equal(p.tierOf('www.vidy.st'), 'reliable', 'an admin pin from the server wins');
  p.reset();
  assert.equal(store['cinebase.serverHealth'], undefined);
});

// ---------- Endpoints ----------
let server, base, db;
before(async () => {
  db = require('../db');
  const app = require('../server');
  const bcrypt = require('bcryptjs');
  await db.ready;
  await db.run("INSERT INTO users (name, username, email, password, role) VALUES ('Viewer', 'viewer', 'viewer@local.invalid', ?, 'user')", bcrypt.hashSync('viewer-pass', 4));
  server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  await new Promise(resolve => server.close(resolve));
  db.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});
async function login(username, password) {
  const r = await fetch(`${base}/login`, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ username, password }).toString() });
  return r.headers.get('set-cookie').split(';')[0];
}
const call = async (cookie, method, url, body) => {
  const r = await fetch(base + url, { method, redirect: 'manual', headers: { ...(cookie && { Cookie: cookie }), ...(body && { 'Content-Type': 'application/json' }) }, body: body && JSON.stringify(body) });
  let json = null;
  try { json = await r.json(); } catch {}
  return { status: r.status, json };
};

test('reports need a sign-in, valid input, and count once per person', async () => {
  assert.equal((await call(null, 'POST', '/api/providers/report', { id: 'vidsrc.me', outcome: 'fail' })).status, 302);
  const viewer = await login('viewer', 'viewer-pass');
  assert.equal((await call(viewer, 'POST', '/api/providers/report', { id: '<b>', outcome: 'fail' })).status, 400);
  assert.equal((await call(viewer, 'POST', '/api/providers/report', { id: 'vidsrc.me', outcome: 'explode' })).status, 400);
  for (let i = 0; i < 4; i++) assert.equal((await call(viewer, 'POST', '/api/providers/report', { id: 'vidsrc.me', outcome: 'report' })).json.tier, 'working');
  const tiers = await call(viewer, 'GET', '/api/providers/tiers');
  assert.equal(tiers.json.admin, false);
  const me = tiers.json.servers.find(s => s.id === 'vidsrc.me');
  assert.equal(me.samples, 1, 'four presses from one person count once');
  assert.equal(tiers.json.servers.find(s => s.id === 'vidsrc.cc').tier, 'not-working');
  const anime = tiers.json.servers.find(s => s.id === 'anizone');
  assert.equal(anime?.name, 'Anime server 2', 'named as in the anime picker, not by its id');
});

test('only admins pin tiers or reset, and a pin is kept in app_settings', async () => {
  const viewer = await login('viewer', 'viewer-pass');
  assert.equal((await call(viewer, 'POST', '/api/admin/providers/tier', { id: 'vidsrc.pm', tier: 'reliable' })).status, 403);
  assert.equal((await call(viewer, 'POST', '/api/admin/providers/reset', {})).status, 403);
  const admin = await login('admin', 'admin123');
  assert.equal((await call(admin, 'POST', '/api/admin/providers/tier', { id: 'vidsrc.pm', tier: 'great' })).status, 400);
  const pinned = await call(admin, 'POST', '/api/admin/providers/tier', { id: 'vidsrc.pm', tier: 'not-working' });
  assert.equal(pinned.json.tier, 'not-working');
  assert.equal(pinned.json.override, true);
  const row = await db.get("SELECT value FROM app_settings WHERE key = 'provider_tier_overrides'");
  assert.deepEqual(JSON.parse(row.value), { 'vidsrc.pm': 'not-working' });
  assert.equal((await call(admin, 'POST', '/api/admin/providers/tier', { id: 'vidsrc.pm', tier: 'auto' })).json.tier, 'working');
  assert.equal((await call(admin, 'POST', '/api/admin/providers/reset', { overrides: true })).json.reset, true);
});
