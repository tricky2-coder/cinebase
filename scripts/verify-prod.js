// Production Route & API Verification Suite

async function verify() {
  const base = 'http://localhost:3000';
  let passed = 0, failed = 0;

  async function check(name, fn) {
    try {
      await fn();
      console.log('PASS:', name);
      passed++;
    } catch (e) {
      console.error('FAIL:', name, e.message);
      failed++;
    }
  }

  // 1. Unauthenticated checks
  await check('GET /login returns 200', async () => {
    const r = await fetch(base + '/login');
    if (r.status !== 200) throw new Error('Status ' + r.status);
  });

  // 2. Authentication
  let cookie = '';
  await check('POST /login authenticates admin', async () => {
    const r = await fetch(base + '/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'username=admin&password=admin123',
      redirect: 'manual'
    });
    cookie = r.headers.get('set-cookie');
    if (!cookie) throw new Error('No cookie set');
  });

  const authHeaders = { 'Cookie': cookie, 'Content-Type': 'application/json' };

  // 3. Core Pages
  await check('GET / returns 200', async () => {
    const r = await fetch(base + '/', { headers: authHeaders });
    if (r.status !== 200) throw new Error('Status ' + r.status);
  });

  await check('GET /watchlist returns 200', async () => {
    const r = await fetch(base + '/watchlist', { headers: authHeaders });
    if (r.status !== 200) throw new Error('Status ' + r.status);
  });

  await check('GET /history returns 200', async () => {
    const r = await fetch(base + '/history', { headers: authHeaders });
    if (r.status !== 200) throw new Error('Status ' + r.status);
  });

  for (const path of ['/movies', '/series', '/calendar', '/search', '/settings', '/lists', '/anime', '/anime/browse', '/anime/schedule']) {
    await check(`GET ${path} returns 200`, async () => {
      const r = await fetch(base + path, { headers: authHeaders });
      if (r.status !== 200) throw new Error('Status ' + r.status);
    });
  }

  await check('GET /browse (removed page) redirects to /movies', async () => {
    const r = await fetch(base + '/browse', { headers: authHeaders, redirect: 'manual' });
    if (r.status !== 301 || r.headers.get('location') !== '/movies') throw new Error(`${r.status} ${r.headers.get('location')}`);
  });

  await check('POST /api/admin/christmas rejects a bad value', async () => {
    const r = await fetch(base + '/api/admin/christmas', { method: 'POST', headers: authHeaders, body: JSON.stringify({ enabled: 'yes' }) });
    if (r.status !== 400) throw new Error('Status ' + r.status);
  });

  // Title pages show information only; the player has its own page
  for (const id of [1, 2]) {
    await check(`GET /t/${id} (title page) links to the player`, async () => {
      const r = await fetch(`${base}/t/${id}`, { headers: authHeaders });
      if (r.status !== 200) throw new Error('Status ' + r.status);
      const html = await r.text();
      if (html.includes('id="player"')) throw new Error('Player is on the title page');
      if (!html.includes(`/watch/t/${id}`)) throw new Error('No link to the player');
    });
  }

  await check('GET /watch/t/1 (film) has the player and no sandbox', async () => {
    const r = await fetch(base + '/watch/t/1', { headers: authHeaders });
    if (r.status !== 200) throw new Error('Status ' + r.status);
    const html = await r.text();
    if (!html.includes('id="player"')) throw new Error('Player element missing');
    if (!html.includes('p-fullscreen')) throw new Error('Full screen button missing');
    if (html.includes('sandbox=')) throw new Error('Unexpected sandbox attribute found');
  });

  await check('GET /watch/t/2 (series) has episode controls', async () => {
    const r = await fetch(base + '/watch/t/2', { headers: authHeaders });
    if (r.status !== 200) throw new Error('Status ' + r.status);
    const html = await r.text();
    if (!html.includes('id="player"')) throw new Error('Player element missing');
    if (!html.includes('p-quick-nav')) throw new Error('Quick nav missing');
  });

  await check('GET /watch/t/99999999 (unknown title) is not found', async () => {
    const r = await fetch(base + '/watch/t/99999999', { headers: authHeaders, redirect: 'manual' });
    if (r.status === 200) throw new Error('Status 200');
  });

  // 4. API Endpoints
  let profiles = [];
  await check('GET /api/profiles returns list', async () => {
    const r = await fetch(base + '/api/profiles', { headers: authHeaders });
    if (r.status !== 200) throw new Error('Status ' + r.status);
    const data = await r.json();
    if (!Array.isArray(data.profiles) || !data.profiles.length) throw new Error('No profiles array');
    profiles = data.profiles;
  });

  // Two viewers in one watch party: a pause by one reaches the other, and the invite link leads to the player
  let party = '';
  const sync = async body => {
    const r = await fetch(`${base}/api/party/${party}/sync`, { method: 'POST', headers: authHeaders, body: JSON.stringify({ follow: true, ...body }) });
    return { status: r.status, ...(await r.json()) };
  };
  await check('POST /api/party starts a watch party and its link opens the player', async () => {
    const r = await fetch(base + '/api/party', { method: 'POST', headers: authHeaders, body: JSON.stringify({ path: '/t/2', s: 1, e: 2, pos: 60, playing: true }) });
    party = (await r.json()).code;
    if (!party) throw new Error('Status ' + r.status);
    const to = (await fetch(`${base}/party/${party}`, { headers: authHeaders, redirect: 'manual' })).headers.get('location');
    if (!to?.startsWith(`/watch/t/2/1/2?party=${party}`)) throw new Error('Leads to ' + to);
  });

  await check('POST /api/party/:code/sync keeps two viewers together', async () => {
    await sync({ id: 'viewer-one' });
    await sync({ id: 'viewer-two' });
    await sync({ id: 'viewer-one', ready: 1 });
    const started = await sync({ id: 'viewer-two', ready: 1 });
    if (started.waiting || !started.playing || started.people.length !== 2) throw new Error('Did not start together');
    await sync({ id: 'viewer-two', act: { type: 'pause', s: 1, e: 2, pos: 75, playing: false } });
    const seen = await sync({ id: 'viewer-one', ready: 1 });
    if (seen.playing || seen.pos !== 75 || seen.act !== 'pause') throw new Error('The pause did not arrive');
  });

  await check('DELETE /api/party/:code ends it for everyone', async () => {
    await fetch(`${base}/api/party/${party}`, { method: 'DELETE', headers: authHeaders });
    const { status } = await sync({ id: 'viewer-one' });
    if (status !== 404) throw new Error('Status ' + status);
  });

  await check('POST /api/history logs progress', async () => {
    const r = await fetch(base + '/api/history', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        media_type: 'movie',
        media_id: '1',
        title: 'Inception',
        poster_url: '',
        href: '/t/1',
        progress_seconds: 120,
        duration_seconds: 8880
      })
    });
    if (r.status !== 200) throw new Error('Status ' + r.status);
  });

  await check('POST /api/watchlist toggles item', async () => {
    const r = await fetch(base + '/api/watchlist', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        media_type: 'movie',
        media_id: '1',
        title: 'Inception',
        poster_url: '',
        release_year: '2010',
        rating: 8.8,
        href: '/t/1'
      })
    });
    if (r.status !== 200) throw new Error('Status ' + r.status);
  });

  // 5. Admin Pages
  await check('GET /dashboard returns 200', async () => {
    const r = await fetch(base + '/dashboard', { headers: authHeaders });
    if (r.status !== 200) throw new Error('Status ' + r.status);
  });

  await check('GET /users returns 200', async () => {
    const r = await fetch(base + '/users', { headers: authHeaders });
    if (r.status !== 200) throw new Error('Status ' + r.status);
  });

  await check('GET /titles returns 200', async () => {
    const r = await fetch(base + '/titles', { headers: authHeaders });
    if (r.status !== 200) throw new Error('Status ' + r.status);
  });

  await check('GET /plex returns 200', async () => {
    const r = await fetch(base + '/plex', { headers: authHeaders });
    if (r.status !== 200) throw new Error('Status ' + r.status);
  });

  // 6. 404 handler
  await check('GET /unknown-route returns 404', async () => {
    const r = await fetch(base + '/unknown-route', { headers: authHeaders });
    if (r.status !== 404) throw new Error('Status was not 404: ' + r.status);
  });

  console.log('\n--- VERIFICATION SUMMARY ---');
  console.log('Passed:', passed, 'Failed:', failed);
  if (failed > 0) process.exit(1);
}

verify().catch(err => {
  console.error('Test execution failed:', err);
  process.exit(1);
});
