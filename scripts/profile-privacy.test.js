// Private viewing (checklist D13) and per-profile statistics (D06–D09), end to end against an in-process server
// with its own temporary database. Run: node --test website/scripts/profile-privacy.test.js
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// Never a shared or hosted database: drop Turso and service settings, use a throwaway local one
for (const k of Object.keys(process.env)) if (/^(TURSO|ADMIN_|KARI_|PLEX_|TMDB_|STREAM_|JELLYFIN_|PROVIDER_|ANIVEXA_|VIDSRC_|API_|OMDB_|VIDY$)/i.test(k)) delete process.env[k];
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cb-privacy-test-'));
Object.assign(process.env, {
  VERCEL: '1', NODE_ENV: 'development', SESSION_SECRET: crypto.randomBytes(24).toString('hex'),
  ADMIN_USERNAME: 'admin', ADMIN_PASSWORD: 'admin123', DATA_DIR: dataDir, TMDB_API_KEY: '', KARI_API_URL: ''
});

const db = require('../db');
const app = require('../server');
const bcrypt = require('bcryptjs');
const library = require('../services/library');

let server, base;
before(async () => {
  await db.ready;
  await db.run("INSERT INTO users (name, username, email, password, role) VALUES ('Other', 'other', 'other@local.invalid', ?, 'user')", bcrypt.hashSync('other-pass', 4));
  server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  await new Promise(resolve => server.close(resolve));
  db.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

async function login(username, password) {
  const r = await fetch(`${base}/login`, {
    method: 'POST', redirect: 'manual',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ username, password }).toString()
  });
  const c = r.headers.get('set-cookie');
  assert.ok(c, `sign-in as ${username} failed (${r.status})`);
  return c.split(';')[0];
}
async function call(who, method, url, body) {
  const headers = {};
  if (who?.cookie) headers.Cookie = who.cookie;
  if (who?.token) headers.Authorization = `Bearer ${who.token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const r = await fetch(base + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: r.status, json, text };
}
const film = (id, extra = {}) => ({ media_type: 'movie', media_id: String(id), title: `Film ${id}`, href: `/m/${id}`, progress_seconds: 120, duration_seconds: 6000, ...extra });
const rowsOf = profileId => db.all('SELECT media_id, progress_seconds, updated_at FROM watch_history WHERE profile_id = ? ORDER BY media_id', profileId);

let a, b, kid, other, adminId;
const s1 = {}, s2 = {}, s3 = {};

test('setup: two sign-ins on one account, profiles A, B and Kids, and a second account', async () => {
  s1.cookie = await login('admin', 'admin123');
  const list = await call(s1, 'GET', '/api/profiles');
  assert.equal(list.status, 200);
  a = list.json.profiles[0];
  adminId = a.user_id;
  assert.equal((await call(s1, 'PUT', `/api/profiles/${a.id}`, { name: a.name, pin: '1234' })).status, 200);
  b = (await call(s1, 'POST', '/api/profiles', { name: 'B' })).json;
  kid = (await call(s1, 'POST', '/api/profiles', { name: 'Kid', is_kids: true })).json;
  assert.ok(b?.id && kid?.id && kid.is_kids);
  s2.cookie = await login('admin', 'admin123');
  s3.cookie = await login('other', 'other-pass');
});

test('off by default: history is saved as before', async () => {
  const st = await call(s1, 'GET', '/api/privacy');
  assert.equal(st.status, 200);
  assert.equal(st.json.privateViewing, false);
  assert.equal(st.json.available, true);
  const r = await call(s1, 'POST', '/api/history', film(101));
  assert.deepEqual(r.json, { success: true, stored: true });
  assert.equal((await rowsOf(a.id)).length, 1);
});

test('on: website and session app API writes are accepted but not stored', async () => {
  const on = await call(s1, 'POST', '/api/privacy', { privateViewing: true });
  assert.equal(on.status, 200);
  assert.equal(on.json.privateViewing, true);
  const before = await rowsOf(a.id);

  const upd = await call(s1, 'POST', '/api/history', film(101, { progress_seconds: 3000 }));
  assert.deepEqual(upd.json, { success: true, stored: false });
  assert.equal((await call(s1, 'POST', '/api/history', film(102))).json.stored, false);
  const v1 = await call(s1, 'POST', '/api/v1/history', film(103));
  assert.equal(v1.status, 200);
  assert.deepEqual(v1.json, { success: true }, 'app API response shape unchanged');

  assert.deepEqual(await rowsOf(a.id), before, 'no new rows and the saved place did not move');
  const hist = await call(s1, 'GET', '/api/history');
  assert.deepEqual(hist.json.map(r => r.media_id), ['101']);
  // Recommendation inputs are the history rows, so they did not change either
  const recommend = require('../services/recommend');
  assert.deepEqual((await recommend.basis(a.id)).items.map(i => i.href), ['/m/101']);
  // Bad payloads are still refused the same way
  const bad = await call(s1, 'POST', '/api/history', {});
  assert.equal(bad.status, 400);
  assert.equal(bad.json.error, 'Missing or invalid media fields');
});

test('does not carry over to another profile, sign-in or account', async () => {
  // Same sign-in, profile B: normal
  assert.equal((await call(s1, 'POST', `/api/profiles/${b.id}/switch`, {})).status, 200);
  assert.equal((await call(s1, 'GET', '/api/privacy')).json.privateViewing, false);
  assert.equal((await call(s1, 'POST', '/api/history', film(201))).json.stored, true);
  assert.equal((await rowsOf(b.id)).length, 1);
  // Back on A in the same sign-in: still private
  assert.equal((await call(s1, 'POST', `/api/profiles/${a.id}/switch`, { pin: '1234' })).status, 200);
  assert.equal((await call(s1, 'GET', '/api/privacy')).json.privateViewing, true);
  assert.equal((await call(s1, 'POST', '/api/history', film(104))).json.stored, false);
  // Another sign-in of the same account on profile A: normal
  const p2 = await call(s2, 'GET', '/api/privacy');
  assert.equal(p2.json.profile.id, a.id);
  assert.equal(p2.json.privateViewing, false);
  assert.equal((await call(s2, 'POST', '/api/history', film(105))).json.stored, true);
  // Another account: normal
  const p3 = await call(s3, 'GET', '/api/privacy');
  const otherProfile = (await call(s3, 'GET', '/api/profiles')).json.profiles[0];
  assert.notEqual(otherProfile.user_id, adminId);
  assert.equal(p3.json.profile.id, otherProfile.id);
  assert.equal(p3.json.privateViewing, false);
  assert.equal((await call(s3, 'POST', '/api/history', film(301))).json.stored, true);
  // A session value recorded for one account never applies to another account's profile
  assert.equal(library.privateViewingOn({ privateViewing: { userId: adminId, profiles: [otherProfile.id] } }, otherProfile.user_id, otherProfile), false);
  assert.equal(library.privateViewingOn({ privateViewing: { userId: adminId, profiles: [a.id] } }, adminId + 1000, a), false);
  assert.equal(library.privateViewingOn({ privateViewing: { userId: adminId, profiles: [a.id] } }, adminId, a), true);
});

test('app clients without a web session can ask per request', async () => {
  const login = await call(null, 'POST', '/api/v1/auth/login', { username: 'admin', password: 'admin123', device_name: 'test' });
  assert.equal(login.status, 200);
  const sw = await call({ token: login.json.accessToken }, 'POST', `/api/v1/profiles/${b.id}/switch`, {});
  assert.equal(sw.status, 200);
  const app = { token: sw.json.accessToken };
  const before = (await rowsOf(b.id)).length;
  assert.equal((await call(app, 'POST', '/api/v1/history', film(202, { private_viewing: true }))).status, 200);
  assert.equal((await rowsOf(b.id)).length, before, 'private_viewing: true is not stored');
  assert.equal((await call(app, 'POST', '/api/v1/history', film(203))).status, 200);
  assert.equal((await rowsOf(b.id)).length, before + 1, 'without it the app saves as before');
});

test('kids profiles cannot turn it on', async () => {
  assert.equal((await call(s2, 'POST', `/api/profiles/${kid.id}/switch`, {})).status, 200);
  const st = await call(s2, 'GET', '/api/privacy');
  assert.equal(st.json.available, false);
  const r = await call(s2, 'POST', '/api/privacy', { privateViewing: true });
  assert.equal(r.status, 403);
  assert.equal((await call(s2, 'POST', '/api/history', film(401))).json.stored, true);
  assert.equal((await call(s2, 'POST', '/api/privacy', { privateViewing: 'yes' })).status, 400);
  const page = await call(s2, 'GET', '/settings');
  assert.match(page.text, /id="pp-private"[^>]*disabled/);
});

test('turning it off restores normal saving', async () => {
  assert.equal((await call(s1, 'GET', '/api/privacy')).json.privateViewing, true);
  const off = await call(s1, 'POST', '/api/privacy', { privateViewing: false });
  assert.equal(off.json.privateViewing, false);
  assert.equal((await call(s1, 'POST', '/api/history', film(101, { progress_seconds: 5900 }))).json.stored, true);
  const row = (await rowsOf(a.id)).find(r => r.media_id === '101');
  assert.equal(row.progress_seconds, 5900);
});

test('statistics read only the active profile and change nothing', async () => {
  const count = async () => (await db.get('SELECT COUNT(*) AS c FROM watch_history')).c;
  const total = await count();
  const sa = await call(s1, 'GET', '/api/profile/stats');
  assert.equal(sa.status, 200);
  assert.equal(sa.json.titles.total, (await rowsOf(a.id)).length);
  assert.equal(sa.json.finishedFilms.count, 1, 'Film 101 at 5900 of 6000 seconds');
  assert.ok(sa.json.time.seconds >= 5900);
  const full = await call(s1, 'GET', '/api/profile/stats?full=1');
  assert.equal(full.json.looked, true);
  assert.ok(Array.isArray(full.json.genres.top));
  assert.equal(await count(), total, 'reading statistics wrote nothing');
  // A new profile with no history
  const c = (await call(s1, 'POST', '/api/profiles', { name: 'C' })).json;
  assert.equal((await call(s1, 'POST', `/api/profiles/${c.id}/switch`, {})).status, 200);
  const empty = await call(s1, 'GET', '/api/profile/stats');
  assert.equal(empty.json.empty, true);
  assert.equal(empty.json.titles.total, 0);
  assert.match((await call(s1, 'GET', '/profile/stats')).text, /Nothing watched yet/);
  assert.match((await call(s1, 'GET', '/settings')).text, /Nothing watched on this profile yet/);
});

test('settings and statistics pages render the new section', async () => {
  assert.equal((await call(s1, 'POST', `/api/profiles/${a.id}/switch`, { pin: '1234' })).status, 200);
  const settings = await call(s1, 'GET', '/settings');
  assert.equal(settings.status, 200);
  assert.match(settings.text, /Profile &amp; privacy/);
  assert.match(settings.text, /data-pp-forget="\/m\/101"/);
  assert.match(settings.text, /<script defer src="\/js\/profile-prefs\.js/);
  assert.doesNotMatch(settings.text, /id="pp-private"[^>]*checked/);
  await call(s1, 'POST', '/api/privacy', { privateViewing: true });
  assert.match((await call(s1, 'GET', '/settings')).text, /id="pp-private"[^>]*checked/);
  const stats = await call(s1, 'GET', '/profile/stats');
  assert.equal(stats.status, 200);
  assert.match(stats.text, /Viewing statistics/);
  assert.match(stats.text, /Private viewing is on/);
  await call(s1, 'POST', '/api/privacy', { privateViewing: false });
});

test('reset with undo uses the existing clear and restore endpoints', async () => {
  const before = await rowsOf(a.id);
  const cut = await call(s1, 'DELETE', '/api/history?all=1');
  assert.equal(cut.json.removed.length, before.length);
  assert.equal((await rowsOf(a.id)).length, 0);
  const back = await call(s1, 'POST', '/api/history/restore', { items: cut.json.removed });
  assert.equal(back.json.restored, before.length);
  assert.deepEqual(await rowsOf(a.id), before);
});
