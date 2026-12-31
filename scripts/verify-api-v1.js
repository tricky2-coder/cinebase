// End-to-end checks for the /api/v1 app API. Run against a server that is already running:
//   npm start            (in one terminal)
//   npm run test:api     (in another)
// Env: BASE_URL (default http://localhost:3000), ADMIN_USERNAME / ADMIN_PASSWORD (default admin / admin123).
// Creates a "verify-kids" style test profile only if needed and removes everything it adds.

const base = process.env.BASE_URL || 'http://localhost:3000';
const USER = process.env.ADMIN_USERNAME || 'admin';
const PASS = process.env.ADMIN_PASSWORD || 'admin123';

let passed = 0, failed = 0;
async function check(name, fn) {
  try {
    await fn();
    console.log('PASS:', name);
    passed++;
  } catch (e) {
    console.error('FAIL:', name, '-', e.message);
    failed++;
  }
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }

async function api(path, { method = 'GET', token, cookie, body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const r = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' });
  let json = null;
  const text = await r.text();
  try { json = JSON.parse(text); } catch {}
  return { status: r.status, json, text, headers: r.headers };
}

async function webLogin() {
  const r = await fetch(base + '/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ username: USER, password: PASS }).toString(),
    redirect: 'manual'
  });
  const c = r.headers.get('set-cookie');
  if (!c) throw new Error('web login failed');
  return c.split(';')[0];
}

async function verify() {
  let access = '', refresh = '', profiles = [], cookie = '';

  // ---------------------------------------------------------- auth basics
  await check('Unauthenticated /api/v1/me/bootstrap returns JSON 401 (no redirect)', async () => {
    const r = await api('/api/v1/me/bootstrap');
    assert(r.status === 401, `status ${r.status}`);
    assert(r.json && r.json.error === 'unauthorized', `body ${r.text.slice(0, 80)}`);
  });

  await check('Forged Bearer token is rejected with invalid_token', async () => {
    const r = await api('/api/v1/me/bootstrap', { token: 'v1.eyJ1aWQiOjF9.AAAA' });
    assert(r.status === 401 && r.json?.error === 'invalid_token', `status ${r.status} ${r.text.slice(0, 80)}`);
  });

  await check('Unknown /api/v1 path returns JSON 404', async () => {
    const r = await api('/api/v1/does-not-exist');
    assert(r.status === 404 && r.json?.error === 'not_found', `status ${r.status}`);
  });

  await check('Malformed JSON body returns JSON 400', async () => {
    const r = await fetch(base + '/api/v1/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad' });
    const j = await r.json().catch(() => null);
    assert(r.status === 400 && j?.error === 'invalid_json', `status ${r.status}`);
  });

  await check('POST /api/v1/auth/login rejects wrong password', async () => {
    const r = await api('/api/v1/auth/login', { method: 'POST', body: { username: USER, password: PASS + '-wrong' } });
    assert(r.status === 401 && r.json?.error === 'invalid_credentials', `status ${r.status}`);
  });

  await check('POST /api/v1/auth/login issues access + refresh tokens', async () => {
    const r = await api('/api/v1/auth/login', { method: 'POST', body: { username: USER, password: PASS, device_name: 'Verify Script', platform: 'test' } });
    assert(r.status === 200, `status ${r.status} ${r.text.slice(0, 120)}`);
    assert(r.json.accessToken && r.json.refreshToken, 'missing tokens');
    assert(Array.isArray(r.json.profiles), 'missing profiles');
    assert(r.headers.get('cache-control') === 'no-store', 'auth responses must be no-store');
    access = r.json.accessToken; refresh = r.json.refreshToken; profiles = r.json.profiles;
  });

  await check('Bootstrap works with Bearer token (no profile picked yet)', async () => {
    const r = await api('/api/v1/me/bootstrap', { token: access });
    assert(r.status === 200, `status ${r.status}`);
    assert(r.json.user?.username?.toLowerCase() === USER.toLowerCase(), 'wrong user');
    assert(r.json.activeProfile === null, 'expected no active profile');
  });

  await check('Profile-scoped endpoint returns 409 profile_required before switching', async () => {
    const r = await api('/api/v1/watchlist', { token: access });
    assert(r.status === 409 && r.json?.error === 'profile_required', `status ${r.status}`);
  });

  // ---------------------------------------------------------- profile switch
  // Use (or create) an unlocked adult profile so the check doesn't need a PIN
  let profile = profiles.find(p => !p.has_pin && !p.is_kids);
  let createdProfileId = null;
  if (!profile) {
    cookie = cookie || await webLogin();
    const r = await api('/api/profiles', { method: 'POST', cookie, body: { name: 'Verify API' } });
    if (r.status === 201) { profile = r.json; createdProfileId = r.json.id; }
  }

  await check('Profile switch re-issues a token carrying the profile', async () => {
    assert(profile, 'no unlocked adult profile available');
    const r = await api(`/api/v1/profiles/${profile.id}/switch`, { method: 'POST', token: access, body: {} });
    assert(r.status === 200 && r.json.accessToken, `status ${r.status} ${r.text.slice(0, 120)}`);
    access = r.json.accessToken;
    const b = await api('/api/v1/me/bootstrap', { token: access });
    assert(b.json.activeProfile?.id === profile.id, 'bootstrap did not pick up the new profile');
  });

  await check('Switching to another account\'s / missing profile returns 404', async () => {
    const r = await api('/api/v1/profiles/99999999/switch', { method: 'POST', token: access, body: {} });
    assert(r.status === 404, `status ${r.status}`);
  });

  const locked = profiles.find(p => p.has_pin);
  if (locked) {
    await check('PIN-locked profile requires its PIN', async () => {
      const r = await api(`/api/v1/profiles/${locked.id}/switch`, { method: 'POST', token: access, body: {} });
      assert(r.status === 403 && r.json?.pinRequired, `status ${r.status}`);
    });
  }

  // ---------------------------------------------------------- watchlist + history
  const media = { media_type: 'movie', media_id: '27205', title: 'Inception (verify-api)' };
  await check('Watchlist add / status / list / remove', async () => {
    let r = await api('/api/v1/watchlist', { method: 'POST', token: access, body: media });
    assert(r.status === 201, `add status ${r.status} ${r.text.slice(0, 120)}`);
    r = await api('/api/v1/watchlist', { method: 'POST', token: access, body: media });
    assert(r.status === 201, 'add must be idempotent');
    r = await api('/api/v1/watchlist/status/movie/27205', { token: access });
    assert(r.json?.inWatchlist === true, 'status should be true');
    r = await api('/api/v1/watchlist', { token: access });
    assert(r.json.items.some(i => i.id === '27205' && i.href === '/m/27205'), 'item missing or default href wrong');
    r = await api('/api/v1/watchlist/movie/27205', { method: 'DELETE', token: access });
    assert(r.json?.inWatchlist === false, 'remove failed');
  });

  await check('Watchlist rejects unsafe href', async () => {
    const r = await api('/api/v1/watchlist', { method: 'POST', token: access, body: { ...media, href: '//evil.example' } });
    // An invalid explicit href falls back to the default page for known media types
    if (r.status === 201) {
      const l = await api('/api/v1/watchlist', { token: access });
      assert(!l.json.items.some(i => String(i.href).startsWith('//')), 'stored an off-site href');
      await api('/api/v1/watchlist/movie/27205', { method: 'DELETE', token: access });
    } else {
      assert(r.status === 400, `status ${r.status}`);
    }
  });

  await check('History save / progress / delete', async () => {
    let r = await api('/api/v1/history', { method: 'POST', token: access, body: { ...media, progress_seconds: 120, duration_seconds: 8880 } });
    assert(r.status === 200, `save status ${r.status} ${r.text.slice(0, 120)}`);
    r = await api('/api/v1/history/progress/movie/27205', { token: access });
    assert(r.json?.progress?.progress_seconds === 120, `progress ${JSON.stringify(r.json)}`);
    r = await api('/api/v1/me/bootstrap', { token: access });
    assert(r.json.continueWatching.some(i => i.id === '27205'), 'not in continueWatching');
    r = await api('/api/v1/history/movie/27205', { method: 'DELETE', token: access });
    assert(r.status === 200, 'delete failed');
  });

  // ---------------------------------------------------------- followed people / notifications
  await check('Follow a person, toggle alerts, list, unfollow (needs AniList reachable)', async () => {
    const person = '/api/v1/people/follow/anime/95991';
    let r = await api(person, { method: 'PUT', token: access });
    if (r.status === 502 || r.status === 503) { console.log('  (skipped: AniList unreachable)'); return; }
    assert(r.status === 200 && r.json.following === true && r.json.notifyEnabled === true, `follow ${r.status} ${r.text.slice(0, 120)}`);
    r = await api(person, { method: 'PUT', token: access });
    assert(r.status === 200, 'follow must be idempotent');
    r = await api(person, { token: access });
    assert(r.json.following === true, 'state should be following');
    r = await api(person + '/notify', { method: 'PATCH', token: access, body: { notify_enabled: false } });
    assert(r.json.notifyEnabled === false, 'alerts off');
    r = await api('/api/v1/people/following', { token: access });
    const row = r.json.items.find(i => i.person_id === '95991');
    assert(row && row.name && row.href === '/person/anime/95991' && row.notify_enabled === 0, `following row ${JSON.stringify(row)}`);
    r = await api('/api/v1/notifications', { token: access });
    assert(r.status === 200 && typeof r.json.unreadCount === 'number' && Array.isArray(r.json.notifications), 'notifications list');
    r = await api(person, { method: 'DELETE', token: access });
    assert(r.json.following === false, 'unfollow');
    r = await api(person, { token: access });
    assert(r.json.following === false, 'state after unfollow');
  });

  await check('People endpoints validate input and need a profile', async () => {
    let r = await api('/api/v1/people/follow/imdb/1', { token: access });
    assert(r.status === 400, `bad source ${r.status}`);
    r = await api('/api/v1/notifications/abc', { method: 'DELETE', token: access });
    assert(r.status === 400, `bad id ${r.status}`);
    r = await api('/api/v1/notifications');
    assert(r.status === 401, `anonymous ${r.status}`);
  });

  // ---------------------------------------------------------- refresh rotation
  let oldRefresh = refresh;
  await check('Refresh rotates the token and keeps the active profile', async () => {
    const r = await api('/api/v1/auth/refresh', { method: 'POST', body: { refresh_token: refresh } });
    assert(r.status === 200, `status ${r.status}`);
    assert(r.json.refreshToken && r.json.refreshToken !== refresh, 'refresh token not rotated');
    assert(r.json.activeProfileId === profile?.id, 'active profile lost on refresh');
    refresh = r.json.refreshToken; access = r.json.accessToken;
  });

  await check('A guessed secret for a real token id is rejected but does NOT sign that device out', async () => {
    const id = refresh.split('.')[0];
    let r = await api('/api/v1/auth/refresh', { method: 'POST', body: { refresh_token: `${id}.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA` } });
    assert(r.status === 401, `guess status ${r.status}`);
    r = await api('/api/v1/auth/refresh', { method: 'POST', body: { refresh_token: refresh } });
    assert(r.status === 200, `real device was signed out by a stranger (status ${r.status})`);
    oldRefresh = refresh;
    refresh = r.json.refreshToken; access = r.json.accessToken;
  });

  await check('The previous refresh token still works within the 30 s grace window (lost response / race)', async () => {
    const r = await api('/api/v1/auth/refresh', { method: 'POST', body: { refresh_token: oldRefresh } });
    assert(r.status === 200, `grace status ${r.status}`);
    refresh = r.json.refreshToken; access = r.json.accessToken;
  });

  await check('Logout works with only the refresh token, and revokes it', async () => {
    let r = await api('/api/v1/auth/logout', { method: 'POST', body: { refresh_token: refresh } });
    assert(r.status === 200, `logout status ${r.status}`);
    r = await api('/api/v1/auth/refresh', { method: 'POST', body: { refresh_token: refresh } });
    assert(r.status === 401, 'refresh token should be revoked after logout');
  });

  // ---------------------------------------------------------- device pairing
  let device = null;
  await check('Device code is issued with a 6-character user code', async () => {
    const r = await api('/api/v1/auth/device-code', { method: 'POST', body: { device_name: 'Verify TV', platform: 'android-tv' } });
    assert(r.status === 200, `status ${r.status}`);
    assert(/^[A-Z0-9]{3}-[A-Z0-9]{3}$/.test(r.json.userCode), `userCode ${r.json.userCode}`);
    assert(r.json.verificationUriComplete.includes('/pair?code='), 'missing QR url');
    device = r.json;
  });

  await check('Polling before approval returns authorization_pending', async () => {
    const r = await api('/api/v1/auth/device-poll', { method: 'POST', body: { device_code: device.deviceCode } });
    assert(r.status === 400 && r.json?.error === 'authorization_pending', `got ${r.json?.error}`);
  });

  await check('Polling again immediately returns slow_down', async () => {
    const r = await api('/api/v1/auth/device-poll', { method: 'POST', body: { device_code: device.deviceCode } });
    assert(r.status === 400 && r.json?.error === 'slow_down', `got ${r.json?.error}`);
  });

  await check('/pair requires a signed-in browser', async () => {
    const r = await fetch(`${base}/pair?code=${device.userCode}`, { redirect: 'manual' });
    assert(r.status === 302 && (r.headers.get('location') || '').startsWith('/login'), `status ${r.status}`);
  });

  await check('Approving on /pair lets the device poll once for tokens', async () => {
    cookie = cookie || await webLogin();
    const page = await fetch(`${base}/pair?code=${device.userCode.replace('-', '')}`, { headers: { Cookie: cookie } });
    const html = await page.text();
    const id = (html.match(/name="device_id" value="(\d+)"/) || [])[1];
    const csrf = (html.match(/name="csrf" value="([^"]+)"/) || [])[1];
    assert(page.status === 200 && id && csrf, `confirm page status ${page.status}`);
    const forged = await fetch(`${base}/pair`, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ code: device.userCode, device_id: id, action: 'approve' }).toString()
    });
    assert(forged.status === 403, `approve without CSRF token should be refused (status ${forged.status})`);
    const post = await fetch(`${base}/pair`, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ code: device.userCode, device_id: id, csrf, action: 'approve' }).toString()
    });
    assert(post.status === 200 && /Device signed in/.test(await post.text()), `approve status ${post.status}`);
    await new Promise(r => setTimeout(r, (device.interval || 5) * 1000));
    let r = await api('/api/v1/auth/device-poll', { method: 'POST', body: { device_code: device.deviceCode } });
    assert(r.status === 200 && r.json.accessToken && r.json.refreshToken, `poll status ${r.status} ${r.text.slice(0, 120)}`);
    const tvAccess = r.json.accessToken;
    r = await api('/api/v1/auth/device-poll', { method: 'POST', body: { device_code: device.deviceCode } });
    assert(r.status === 400 && r.json?.error === 'invalid_grant', 'device code must only work once');
    r = await api('/api/v1/auth/logout', { method: 'POST', token: tvAccess });
    assert(r.status === 200, 'logout failed');
  });

  await check('Invalid pairing code shows an error', async () => {
    cookie = cookie || await webLogin();
    const r = await fetch(`${base}/pair?code=ZZZZZZ`, { headers: { Cookie: cookie } });
    assert(r.status === 400, `status ${r.status}`);
  });

  // ---------------------------------------------------------- catalog + session cookie access
  await check('Browser session cookie can call /api/v1 too', async () => {
    cookie = cookie || await webLogin();
    const r = await api('/api/v1/me/bootstrap', { cookie });
    assert(r.status === 200 && r.json.user, `status ${r.status}`);
  });

  await check('GET /api/v1/home returns rows with cache headers', async () => {
    const r = await api('/api/v1/home', { cookie });
    assert(r.status === 200 && Array.isArray(r.json.rows), `status ${r.status} ${r.text.slice(0, 120)}`);
    const cc = r.headers.get('cache-control') || '';
    assert(/max-age=300/.test(cc), `cache-control ${cc}`);
  });

  await check('GET /api/v1/title/local/:id returns detail + playerOptions', async () => {
    const l = await api('/api/v1/search?q=Inception', { cookie });
    const localId = l.json?.local?.[0]?.id;
    assert(localId, 'seed title "Inception" not found');
    const r = await api(`/api/v1/title/local/${localId}`, { cookie });
    assert(r.status === 200 && r.json.item?.title, `status ${r.status}`);
    assert(Array.isArray(r.json.playerOptions) && r.json.playerOptions.length > 0, 'no playerOptions');
  });

  await check('Unknown title returns 404 JSON', async () => {
    const r = await api('/api/v1/title/local/99999999', { cookie });
    assert(r.status === 404 && r.json?.error === 'not_found', `status ${r.status}`);
  });

  await check('Stream endpoint validates input', async () => {
    const r = await api('/api/v1/streams/anime/abc/1', { cookie });
    assert(r.status === 400, `status ${r.status}`);
  });

  await check('App stream proxy needs sign-in and refuses internal addresses', async () => {
    let r = await api('/api/v1/streams/proxy?url=' + encodeURIComponent('https://example.com/a.m3u8'));
    assert(r.status === 401, `anonymous status ${r.status}`);
    r = await api('/api/v1/streams/proxy?url=' + encodeURIComponent('http://127.0.0.1:3000/'), { cookie });
    assert(r.status === 400, `SSRF guard status ${r.status}`);
  });

  await check('Kari address for the apps needs sign-in and is a URL or null, never with a key', async () => {
    let r = await api('/api/v1/kari');
    assert(r.status === 401, `anonymous status ${r.status}`);
    r = await api('/api/v1/kari', { cookie });
    assert(r.status === 200 && r.json && 'url' in r.json, `status ${r.status} ${r.text.slice(0, 80)}`);
    assert(r.json.url === null || /^https?:\/\/[^/]+/.test(r.json.url), `url ${r.json.url}`);
    assert(!(r.json.url || '').endsWith('/'), 'trailing slash');
    if ((process.env.KARI_API_KEY || '').trim()) assert(r.json.url === null, 'a Kari key must keep the address on the server');
    assert(/no-store/.test(r.headers.get('cache-control') || ''), 'cacheable');
  });

  await check('Web proxy route still works after moving it to services/hls-proxy.js', async () => {
    const r = await fetch(`${base}/api/anime/proxy?url=${encodeURIComponent('http://localhost/x')}`, { headers: { Cookie: cookie }, redirect: 'manual' });
    assert(r.status === 400, `status ${r.status}`);
  });

  // ---------------------------------------------------------- web regression spot checks
  await check('Web pages still render after the catalog refactor', async () => {
    cookie = cookie || await webLogin();
    for (const p of ['/', '/browse', '/search?q=Inception', '/discover?type=anime', '/watchlist', '/history']) {
      const r = await fetch(base + p, { headers: { Cookie: cookie }, redirect: 'manual' });
      assert(r.status === 200, `${p} -> ${r.status}`);
    }
  });

  if (createdProfileId) {
    await api(`/api/profiles/${createdProfileId}`, { method: 'DELETE', cookie });
  }

  console.log(`\nPassed: ${passed} Failed: ${failed}`);
  process.exit(failed ? 1 : 0);
}

verify().catch(e => { console.error(e); process.exit(1); });
