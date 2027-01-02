// Versioned JSON API for the TV / mobile apps (and the browser). Mounted at /api/v1.
//
// Auth: "Authorization: Bearer <accessToken>" or the web session cookie (see middleware/auth.js).
// Errors are always JSON ({ error: '<code or message>' }), never HTML or redirects.
//
// Catalog endpoints require sign-in by default. Set API_PUBLIC_CATALOG=1 to serve them without
// auth and with CDN-cacheable headers (public, s-maxage) as described in plan.md.
const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../db');
const catalog = require('../services/catalog');
const library = require('../services/library');
const people = require('../services/people');
const tokens = require('../services/tokens');
const anilist = require('../services/anilist');
const tmdb = require('../services/tmdb');
const { leadingPeople } = require('../services/search');
const appSettings = require('../services/app-settings');
const providers = require('../services/provider-resolver');
// The website's own page data, so the apps show exactly what the pages show
const pages = { ...require('./catalogue').data, ...require('./site').data };
const listRoutes = require('./lists').json;
const partyRoutes = require('./party').json;
const { getAppVersions } = require('./download');
const { createProxyHandler } = require('../services/hls-proxy');
const { attachApiAuth, requireApiUser, requireApiProfile } = require('../middleware/auth');
const { pinLimiter, loginLimiter, deviceCodeLimiter, devicePollLimiter, refreshLimiter } = require('../middleware/rate-limits');

const router = express.Router();
const PUBLIC_CATALOG = process.env.API_PUBLIC_CATALOG === '1';
const DUMMY_HASH = bcrypt.hashSync('cinebase-dummy-password', 10);

// Public release metadata for TV and Android phone update checks (no sign-in required)
router.get('/app-version', (req, res) => {
  res.set('Cache-Control', 'no-store').json(getAppVersions());
});

router.use(attachApiAuth);

const noStore = (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); };
const privateNoStore = (req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); };
const catalogCache = (sMaxAge, swr = 0) => [
  PUBLIC_CATALOG ? (req, res, next) => next() : requireApiUser,
  (req, res, next) => {
    res.set('Cache-Control', PUBLIC_CATALOG
      ? `public, s-maxage=${sMaxAge}${swr ? `, stale-while-revalidate=${swr}` : ''}`
      : `private, max-age=${sMaxAge}`);
    next();
  }
];

// Catalog/stream errors carry `source` and are checked first: TMDB/AniList put their own HTTP
// status on the error, and passing e.g. TMDB's 401 through would look like an expired app token.
// Only errors without a source (library validation, bad input) expose their 4xx status.
function sendError(res, e) {
  if (e.source) {
    console.error(`[api/v1] ${e.source} failed:`, e.message);
    return res.status(e.status === 429 ? 503 : 502).json({ error: 'upstream_unavailable', source: e.source });
  }
  if (e.status && e.status < 500) return res.status(e.status).json({ error: e.message, ...(e.extra || {}) });
  console.error('[api/v1] error:', e);
  return res.status(500).json({ error: 'server_error' });
}
// Wraps an async handler so every failure becomes a JSON error
const h = fn => async (req, res) => {
  try { await fn(req, res); }
  catch (e) { if (!res.headersSent) sendError(res, e); }
};

const publicUser = u => ({ id: u.id, name: u.name, username: u.username, role: u.role });

// The profile this device is on right now. Read from the server, not from the (up to 15 minutes old)
// access token: a token from before somebody switched to Kids must not count as an adult profile.
async function profileNow({ userId, via, tokenId, profile }) {
  if (via !== 'bearer') return profile;
  const session = await tokens.getTokenSession(tokenId);
  if (!session || session.revoked_at || session.user_id !== userId) throw library.fail(401, 'invalid_token');
  return session.active_profile_id ? library.getProfile(userId, session.active_profile_id) : null;
}

// Signs in a device: new api_tokens row + first access token (no profile yet; the app shows Who's Watching)
async function issueSession(user, { deviceName, platform }) {
  const { tokenId, refreshToken } = await tokens.createTokenSession(user.id, { deviceName, platform });
  const { accessToken, expiresIn } = tokens.signAccessToken({ userId: user.id, profileId: null, role: user.role, isKids: false, tokenId });
  return {
    accessToken, expiresIn, refreshToken, tokenType: 'Bearer',
    user: publicUser(user),
    profiles: await library.profilesOf(user.id)
  };
}

// ================================================================ AUTH

// TV asks for a pairing code; shows userCode + a QR of verificationUriComplete
router.post('/auth/device-code', noStore, deviceCodeLimiter, h(async (req, res) => {
  const { deviceCode, userCode, expiresIn, interval } = await tokens.createDeviceCode({
    deviceName: req.body?.device_name, platform: req.body?.platform
  });
  const origin = `${req.protocol}://${req.get('host')}`;
  res.json({
    deviceCode,
    userCode: tokens.formatUserCode(userCode),
    verificationUri: `${origin}/pair`,
    verificationUriComplete: `${origin}/pair?code=${userCode}`,
    expiresIn,
    interval
  });
}));

// TV polls every `interval` seconds until the code is approved on /pair (RFC 8628-style error codes)
router.post('/auth/device-poll', noStore, devicePollLimiter, h(async (req, res) => {
  const r = await tokens.pollDeviceCode(req.body?.device_code);
  if (r.status === 'approved') {
    const user = await db.get('SELECT id, name, username, role FROM users WHERE id = ?', r.userId);
    if (!user) return res.status(400).json({ error: 'access_denied' });
    return res.json(await issueSession(user, { deviceName: r.deviceName, platform: r.platform }));
  }
  const code = { pending: 'authorization_pending', slow_down: 'slow_down', expired: 'expired_token', denied: 'access_denied' }[r.status] || 'invalid_grant';
  res.status(400).json({ error: code });
}));

// Username / password fallback form on the TV
router.post('/auth/login', noStore, loginLimiter, h(async (req, res) => {
  const username = String(req.body?.username || '').trim();
  const password = String(req.body?.password || '');
  const row = await db.get('SELECT * FROM users WHERE username = ? COLLATE NOCASE', username);
  // Always run bcrypt so response time doesn't reveal which usernames exist
  const ok = await bcrypt.compare(password, row ? row.password : DUMMY_HASH);
  if (!row || !ok) return res.status(401).json({ error: 'invalid_credentials' });
  res.json(await issueSession(row, { deviceName: req.body?.device_name, platform: req.body?.platform }));
}));

// Rotate the refresh token and get a fresh access token (keeps the device's active profile)
router.post('/auth/refresh', noStore, refreshLimiter, h(async (req, res) => {
  const session = await tokens.rotateRefreshToken(req.body?.refresh_token);
  if (!session) return res.status(401).json({ error: 'invalid_grant' });
  const user = await db.get('SELECT id, name, username, role FROM users WHERE id = ?', session.user_id);
  if (!user) {
    await tokens.revokeTokenSession(session.id);
    return res.status(401).json({ error: 'invalid_grant' });
  }
  const profile = session.active_profile_id ? await library.getProfile(user.id, session.active_profile_id) : null;
  const { accessToken, expiresIn } = tokens.signAccessToken({
    userId: user.id, profileId: profile?.id || null, role: user.role, isKids: profile?.is_kids, tokenId: session.id
  });
  res.json({ accessToken, expiresIn, refreshToken: session.refreshToken, tokenType: 'Bearer', activeProfileId: profile?.id || null });
}));

// Sign this device out (its refresh token stops working; the current access token expires within 15 min).
// Accepts the refresh token in the body, so a TV whose access token expired while idle can still sign out.
router.post('/auth/logout', noStore, refreshLimiter, h(async (req, res) => {
  if (req.apiAuth?.via === 'bearer') {
    await tokens.revokeTokenSession(req.apiAuth.tokenId);
    return res.json({ success: true });
  }
  if (req.body?.refresh_token && await tokens.revokeByRefreshToken(req.body.refresh_token)) {
    return res.json({ success: true });
  }
  res.set('WWW-Authenticate', 'Bearer');
  res.status(401).json({ error: 'unauthorized' });
}));

// ================================================================ PROFILES / BOOTSTRAP

router.get('/profiles', privateNoStore, requireApiUser, h(async (req, res) => {
  res.json({ profiles: await library.profilesOf(req.apiAuth.userId), activeProfileId: req.apiAuth.profileId, avatars: library.AVATAR_PRESETS });
}));

// Creating, editing and deleting profiles: { name, avatar, is_kids, pin, old_pin, remove_pin }
router.post('/profiles', noStore, requireApiProfile, pinLimiter, h(async (req, res) => {
  res.status(201).json(await library.createProfile(req.apiAuth.userId, await profileNow(req.apiAuth), req.body));
}));
router.put('/profiles/:id', noStore, requireApiProfile, pinLimiter, h(async (req, res) => {
  res.json(await library.updateProfile(req.apiAuth.userId, await profileNow(req.apiAuth), req.params.id, req.body));
}));
router.delete('/profiles/:id', noStore, requireApiProfile, h(async (req, res) => {
  await library.deleteProfile(req.apiAuth.userId, await profileNow(req.apiAuth), req.params.id);
  res.json({ success: true });
}));

// Who's Watching: verify PIN rules, then re-issue the access token for the chosen profile
router.post('/profiles/:id/switch', noStore, requireApiUser, pinLimiter, h(async (req, res) => {
  const { userId, via, tokenId } = req.apiAuth;
  // The "current" profile decides whether leaving Kids needs an adult PIN, so read it from the
  // server side, not from the (up to 15-minute-old) access token: an older token that predates
  // picking the Kids profile must not skip the check.
  let session = null;
  let currentId;
  if (via === 'bearer') {
    session = await tokens.getTokenSession(tokenId);
    if (!session || session.revoked_at || session.user_id !== userId) {
      res.set('WWW-Authenticate', 'Bearer error="invalid_token"');
      return res.status(401).json({ error: 'invalid_token' });
    }
    currentId = session.active_profile_id;
  } else {
    currentId = req.session.activeProfileId;
  }
  const currentProfile = currentId ? await library.getProfile(userId, currentId) : null;
  const profile = await library.verifyProfileSwitch({
    userId, currentProfile, targetId: req.params.id, pin: req.body?.pin, authProfileId: req.body?.auth_profile_id
  });

  if (via === 'session') {
    req.session.activeProfileId = profile.id;
    req.session.activeProfile = profile;
    await new Promise((resolve, reject) => req.session.save(err => (err ? reject(err) : resolve())));
    return res.json({ success: true, profile });
  }
  await tokens.setTokenProfile(tokenId, profile.id);
  const user = await db.get('SELECT id, role FROM users WHERE id = ?', userId);
  if (!user) {
    res.set('WWW-Authenticate', 'Bearer error="invalid_token"');
    return res.status(401).json({ error: 'invalid_token' });
  }
  const { accessToken, expiresIn } = tokens.signAccessToken({ userId, profileId: profile.id, role: user.role, isKids: profile.is_kids, tokenId });
  res.json({ success: true, profile, accessToken, expiresIn });
}));

// One round trip on app start
router.get('/me/bootstrap', privateNoStore, requireApiUser, h(async (req, res) => {
  const { userId, profileId } = req.apiAuth;
  const user = await db.get('SELECT id, name, username, role FROM users WHERE id = ?', userId);
  if (!user) return res.status(401).json({ error: 'unauthorized' });
  const profiles = await library.profilesOf(userId);
  const activeProfile = profiles.find(p => p.id === Number(profileId)) || null;
  let continueWatching = [], watchlistIds = [], watchlistHrefs = [], unreadNotificationCount = 0;
  if (activeProfile) {
    const [history, watchlist, unread] = await Promise.all([
      library.listHistory(activeProfile.id, 20),
      db.all('SELECT media_type, media_id, href FROM watchlists WHERE profile_id = ? ORDER BY id DESC', activeProfile.id),
      library.unreadNotificationCount(activeProfile.id)
    ]);
    continueWatching = history.map(catalog.historyCard);
    watchlistIds = watchlist.map(w => `${w.media_type}:${w.media_id}`);
    watchlistHrefs = watchlist.map(w => w.href);
    unreadNotificationCount = unread;
  }
  res.json({
    user: publicUser(user), profiles, activeProfile, continueWatching, watchlistIds, watchlistHrefs, unreadNotificationCount,
    christmas: await appSettings.christmas(), tmdb: tmdb.enabled()
  });
}));

// The Christmas look for everybody: admins only, checked in the database
router.post('/admin/christmas', noStore, requireApiUser, h(async (req, res) => {
  const user = await db.get('SELECT role FROM users WHERE id = ?', req.apiAuth.userId);
  if (user?.role !== 'admin') throw library.fail(403, 'Admins only');
  if (typeof req.body?.enabled !== 'boolean') throw library.fail(400, 'enabled must be true or false');
  await appSettings.set('christmas', req.body.enabled ? '1' : '0');
  res.json({ enabled: req.body.enabled });
}));

// ================================================================ SCREENS
// The website's pages as data. All of them can depend on the profile, so nothing here is shared between accounts.

const KIND = { movie: 'm', tv: 'tv', anime: 'a', local: 't' };
const forViewer = [requireApiProfile, (req, res, next) => { res.set('Cache-Control', 'private, max-age=60'); next(); }];
const listOf = o => Object.entries(o).map(([id, name]) => ({ id, name: Array.isArray(name) ? name[0] : name }));
// Errors from the catalogues get a source, so sendError never passes their status on as the app's own
const from = (source, p) => p.catch(e => { if (!e.source && !e.extra) e.source = source; throw e; });
const viewerOf = async req => pages.viewer({ profileId: req.apiAuth.profileId, profileName: req.apiAuth.profile?.name, christmas: await appSettings.christmas() });

// A row's data -> what an app draws. null: nothing to show.
function rowJson(key, d) {
  if (d?.cards) return { key, items: d.cards };
  if (d?.tiles) return { key, title: 'Browse by theme', base: d.base, tiles: d.tiles, items: [] };
  if (!d?.row) return null;
  const { name, prefix, label, link, items, options } = d.row;
  return { key, title: name || `${prefix} ${label}`, prefix: prefix || null, label: label || null, link: link || null, items, options: options || [] };
}

// Continue Watching rows only keep the poster; the apps draw them wide
async function withArt(items) {
  await Promise.all(items.slice(0, 20).map(async i => {
    const [, kind, id] = /^\/(m|tv|a|t)\/(\d+)$/.exec(i.href || '') || [];
    if (kind) i.backdrop_url = await pages.within(900, pages.widePicture(kind, id));
  }));
  return items;
}
async function personal(profileId) {
  const [cw, saved] = await Promise.all([library.listHistory(profileId, 20), library.listWatchlist(profileId)]);
  return { continueWatching: await withArt(cw.map(catalog.historyCard)), myList: saved.slice(0, 20).map(catalog.watchlistCard) };
}

// Home: the slides, Top 10, services, this profile's own rows, and the rows below in order. Rows with
// `items: null` were not ready in time: ask /rows for them when they come near the screen.
router.get('/feed', ...forViewer, h(async (req, res) => {
  const who = await viewerOf(req);
  if (!tmdb.enabled()) {
    const [{ rows, hero, top10 }, mine] = await Promise.all([pages.localRows(null), personal(req.apiAuth.profileId)]);
    const href = c => ({ ...c, href: c.href || `/t/${c.id}` });
    return res.json({
      christmas: who.christmas, hero: hero.map(href), top10: top10.map(href), providers: [], ...mine,
      rows: rows.map(r => ({ key: r.name, title: r.name, link: r.link, items: r.items.map(href), options: [] }))
    });
  }
  const keys = pages.homeKeys(who.christmas);
  const [today, week, mine, ...early] = await Promise.all([
    tmdb.trendingToday().catch(() => null), tmdb.trending().catch(() => null), personal(req.apiAuth.profileId),
    ...keys.slice(0, 6).map(k => pages.within(600, pages.rowData(who, k)))
  ]);
  const top = (today || week)?.items;
  if (!top) return res.status(503).json({ error: 'catalog_unavailable' });
  res.json({
    christmas: who.christmas, hero: await pages.heroOf(top), top10: top.slice(0, 10),
    providers: tmdb.PROVIDERS.map(({ id, name, logo, href }) => ({ id, name, logo, href: href || `/movies?provider=${id}` })), ...mine,
    // null from the race: too slow. Otherwise the row, or left out when it has nothing to show.
    rows: keys.map((key, i) => (early[i] ? rowJson(key, early[i]) : { key, items: null, options: [] })).filter(Boolean)
  });
}));

// GET /rows?keys=home:action,because -> { rows: { "home:action": {…} | null } }. A key that is missing failed: try it again.
router.get('/rows', ...forViewer, h(async (req, res) => {
  const keys = [...new Set(String(req.query.keys || '').split(',').filter(Boolean))].slice(0, 12);
  const who = await viewerOf(req);
  const got = await Promise.allSettled(keys.map(k => pages.rowData(who, k)));
  const rows = {};
  keys.forEach((k, i) => {
    if (got[i].status === 'fulfilled') rows[k] = rowJson(k, got[i].value);
    else { res.set('Cache-Control', 'no-store'); console.error(`[api/v1] row "${k}" failed:`, got[i].reason?.message); }
  });
  res.json({ rows });
}));

// Movies and Shows: ?sort&genre&theme&year&from&to&rating&provider&language&cert&length&page (values from /filters)
const mediaParam = (req, res, next) => (['movie', 'tv'].includes(req.params.media) ? next() : res.status(404).json({ error: 'not_found' }));
router.get('/browse/:media', mediaParam, ...forViewer, h(async (req, res) => {
  const { media } = req.params, noun = media === 'tv' ? 'Shows' : 'Movies';
  if (!tmdb.enabled()) {
    const items = (await pages.localTitles(media)).map(t => ({ ...t, href: `/t/${t.id}` }));
    return res.json({ title: noun, items, total: items.length, page: 1, pages: 1 });
  }
  const { f } = await from('tmdb', pages.filtersOf(media, req.query));
  const { items, total, page, pages: last } = await from('tmdb', pages.findTitles(media, f, pages.pageOf(req.query.page)));
  res.json({ title: `${pages.SORTS[media][f.sort]} ${f.genre ? `${f.genre.name} ` : ''}${noun}`, items, total, page, pages: last });
}));
router.get('/browse/:media/filters', mediaParam, ...forViewer, h(async (req, res) => {
  const { media } = req.params, who = await viewerOf(req);
  if (!tmdb.enabled()) return res.json({ sorts: [], genres: [], themes: [], lengths: [], certs: [], ratings: [], languages: [], providers: [], minYear: pages.MIN_YEAR, maxYear: new Date().getFullYear() + 1 });
  const [{ genres, maxYear }, themes] = await Promise.all([
    from('tmdb', pages.filtersOf(media, {})), pages.within(2500, pages.rowData(who, `themes:${media}`))
  ]);
  res.set('Cache-Control', 'private, max-age=600').json({
    sorts: listOf(pages.SORTS[media]), genres: genres.map(g => ({ id: String(g.id), name: g.name })),
    themes: (themes?.tiles || []).map(t => ({ id: t.slug, name: t.name, image: t.image })), lengths: listOf(pages.LENGTHS[media]),
    certs: media === 'movie' ? pages.CERTS.map(id => ({ id, name: id })) : [], ratings: ['6', '7', '8'].map(id => ({ id, name: `${id}+` })),
    languages: listOf(tmdb.LANGS), providers: tmdb.STREAM_PROVIDERS.map(({ id, name, logo }) => ({ id, name, logo })), minYear: pages.MIN_YEAR, maxYear
  });
}));

// Anime: the hub, the week's schedule and the catalogue
const animeLink = q => `/anime/browse?${q}`;
router.get('/anime/home', ...forViewer, h(async (req, res) => {
  const { hub, todaySchedule } = await from('anilist', pages.animeHome());
  res.json({
    hero: hub.hero, top10: hub.trending?.day || [], today: todaySchedule, genres: anilist.GENRES,
    rows: [
      ['Currently Airing', 'status=RELEASING', hub.latest], ['New Releases', 'sort=newest', hub.newest], ['Anime Movies', 'format=MOVIE', hub.movies],
      ['Most Popular', 'sort=popular', hub.trending?.week], ['Top Rated All-Time', 'sort=rating', hub.trending?.month], ['Upcoming Anime', 'status=NOT_YET_RELEASED', hub.upcoming]
    ].filter(([, , items]) => items?.length).map(([title, q, items]) => ({ key: `anime:${title}`, title, link: animeLink(q), items, options: [] }))
  });
}));
router.get('/anime/schedule', ...forViewer, h(async (req, res) => {
  const { days, todayIndex } = await from('anilist', anilist.weeklySchedule());
  res.json({ days, todayIndex });
}));
router.get('/anime/browse', ...forViewer, h(async (req, res) => {
  const f = pages.animeFilters(req.query);
  const { items, total, page, pages: last } = await from('anilist', pages.findAnime(f));
  res.json({ title: f.search ? `Results for "${f.search}"` : [f.genre, f.format === 'MOVIE' ? 'Anime Movies' : 'Anime'].filter(Boolean).join(' '), items, total, page, pages: last });
}));
router.get('/anime/filters', ...forViewer, (req, res) => {
  const year = new Date().getFullYear() + 1;
  res.set('Cache-Control', 'private, max-age=3600').json({
    sorts: listOf(pages.ANIME_SORTS), genres: anilist.GENRES.map(g => ({ id: g, name: g })),
    formats: listOf({ TV: 'TV', MOVIE: 'Movie', OVA: 'OVA', ONA: 'ONA', SPECIAL: 'Special' }),
    statuses: listOf({ RELEASING: 'Airing', FINISHED: 'Finished', NOT_YET_RELEASED: 'Upcoming' }),
    seasons: listOf({ WINTER: 'Winter', SPRING: 'Spring', SUMMER: 'Summer', FALL: 'Fall' }), minYear: 1960, maxYear: year
  });
});

// One day of films, series and anime. ?tz= minutes ahead of UTC, so "today" is the viewer's today
router.get('/calendar/:date', ...forViewer, h(async (req, res) => {
  if (!pages.parseDay(req.params.date)) return res.status(404).json({ error: 'not_found' });
  const tz = Math.min(840, Math.max(-840, parseInt(req.query.tz, 10) || 0));
  res.set('Cache-Control', 'private, max-age=300').json(await pages.calendarDay(req.params.date, tz));
}));

// Wide picture of a title
router.get('/art/:source/:id', ...forViewer, h(async (req, res) => {
  const kind = KIND[req.params.source];
  if (!kind || !/^\d+$/.test(req.params.id)) return res.status(404).json({ image: null });
  const image = await pages.widePicture(kind, req.params.id).catch(e => { if (e.status === 404) return null; throw Object.assign(e, { source: 'catalog' }); });
  res.set('Cache-Control', 'private, max-age=21600').json({ image });
}));

// Search as the website does it: ?q&page. Without words: what is trending today.
// `all` is every title in one list, best match first. First page: `people` worth showing above them, and a spelling fix
// (`corrected` { from, to } when these are results for another spelling, `didYouMean` when it is only a guess).
router.get('/find', ...forViewer, h(async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 100);
  const { result, anime, local, all, people: found, corrected, didYouMean } = await from('tmdb', pages.findAll(q, pages.pageParam(req.query.page)));
  res.json({
    items: result.items, page: result.page, pages: result.pages, anime, local: local.map(c => ({ ...c, href: `/t/${c.id}` })),
    all: all.map(c => (c.href ? c : { ...c, href: `/t/${c.id}` })),
    people: leadingPeople(corrected?.to || q, found || []), corrected: corrected || null, didYouMean: didYouMean || null
  });
}));

// Something to watch, picked at random: ?type=movie|tv|anime
router.get('/surprise', requireApiProfile, noStore, h(async (req, res) => {
  const pick = await from('catalog', pages.surprise(req.query.type));
  if (!pick) return res.status(404).json({ error: 'not_found' });
  res.json(pick);
}));

// Intro, recap and credits: ?type=movie|series|anime & anilistId | tmdbId & season & episode & duration
router.get('/skip', requireApiUser, h(async (req, res) => {
  const q = req.query, num = v => (/^\d+$/.test(v || '') ? v : ''), at = v => Math.max(1, parseInt(v, 10) || 1);
  const data = await providers.getSkipMarkers({
    mediaType: ['movie', 'series', 'anime'].includes(q.type) ? q.type : 'anime', anilistId: num(q.anilistId), malId: '', tmdbId: num(q.tmdbId),
    imdbId: /^tt\d+$/.test(q.imdbId || '') ? q.imdbId : '', title: String(q.title || '').trim().slice(0, 140),
    season: at(q.season), episode: at(q.episode), duration: Number(q.duration) || 0
  }).catch(e => { console.error('[api/v1] skip markers failed:', e.message); return { markers: [] }; });
  res.set('Cache-Control', 'private, max-age=3600').json({ markers: data.markers || [] });
}));

// Ready-made lists and lists people make; watch parties
router.use('/lists', requireApiProfile, listRoutes);
router.use('/party', requireApiProfile, partyRoutes);

// ================================================================ CATALOG

router.get('/home', ...catalogCache(300, 600), h(async (req, res) => {
  const { hero, rows } = await catalog.getPublicHomeRows();
  res.json({ hero, rows: rows.filter(r => r.items.length) });
}));

// Personal rows are separate so /home stays cacheable for everyone
router.get('/home/personal', privateNoStore, requireApiProfile, h(async (req, res) => {
  res.json({ rows: await catalog.getPersonalProfileRows(req.apiAuth.profileId, { detailed: true }) });
}));

router.get('/discover', ...catalogCache(300, 600), h(async (req, res) => {
  const data = await catalog.getDiscoverCatalog(req.query);
  if (!data) return res.status(503).json({ error: 'catalog_unavailable' });
  const { qs, chipQs, ...rest } = data;
  res.json(rest);
}));

router.get('/categories', ...catalogCache(300, 600), h(async (req, res) => {
  const sections = await catalog.getCategories();
  if (!sections) return res.status(503).json({ error: 'catalog_unavailable' });
  res.json({ sections });
}));

router.get('/search', ...catalogCache(120, 300), h(async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (!q) return res.status(400).json({ error: 'q is required' });
  const { qs, ...data } = await catalog.searchCatalog(q.slice(0, 200), req.query.page);
  res.json(data);
}));

router.get('/suggest', ...catalogCache(120, 300), h(async (req, res) => {
  res.json(await catalog.suggest(req.query.q));
}));

// source: movie | tv | anime | local
async function loadTitle(req) {
  const { source, id } = req.params, kind = KIND[source];
  if (!kind || !/^\d+$/.test(id) || (['movie', 'tv'].includes(source) && !tmdb.enabled())) return null;
  try {
    const t = await pages.loadTitle(kind, id);
    return t && { kind, path: `/${kind}/${id}`, t };
  } catch (e) {
    if (e.status === 404) return null;
    throw Object.assign(e, { source: source === 'anime' ? 'anilist' : 'tmdb' });
  }
}
router.get('/title/:source/:id', ...catalogCache(300, 600), h(async (req, res) => {
  const found = await loadTitle(req);
  if (!found) return res.status(404).json({ error: 'not_found' });
  const { kind, path, t } = found, { rank, animeId } = await pages.extrasOf(kind, path, t);
  const player = pages.playerFor(kind, t);
  res.json({
    href: path, mediaType: pages.mediaTypeOf(t.item), item: t.item, facts: pages.factsOf(t), rank,
    cast: t.cast, castTitle: t.castTitle || 'Cast', related: t.related || [], similar: (t.similar || []).map(c => ({ ...c, href: c.href || `/t/${c.id}` })),
    animeHref: animeId ? `/a/${animeId}` : null, source: t.source,
    seasons: player?.seasons || null,
    initialEpisodes: t.initialEpisodes || null,
    // Where the other episodes come from: "anime/<id>" or "<tmdb id>", then "/<season>"
    episodesFrom: player?.isSeries ? player.cfg.epBase?.replace(/^\/episodes\/|\/$/g, '') || null : null,
    playerOptions: catalog.playerOptions(player)
  });
}));

// Where this profile is in a title ({ s, e, t, d, label } or null) and whether it is on My List
router.get('/title/:source/:id/state', privateNoStore, requireApiProfile, h(async (req, res) => {
  const found = await loadTitle(req);
  if (!found) return res.status(404).json({ error: 'not_found' });
  const { path, t } = found, { profileId } = req.apiAuth;
  const [progress, saved] = await Promise.all([pages.progressOf(profileId, path, t), pages.isSaved(profileId, path, t)]);
  res.json({ progress, saved });
}));

router.get('/episodes/anime/:id/:chunk', ...catalogCache(3600), h(async (req, res) => {
  const eps = await catalog.getAnimeEpisodes(req.params.id, req.params.chunk);
  if (!eps) return res.status(404).json({ error: 'not_found' });
  res.json(eps);
}));

router.get('/episodes/:tvId/:season', ...catalogCache(3600), h(async (req, res) => {
  const eps = await catalog.getSeasonEpisodes(req.params.tvId, req.params.season);
  if (!eps) return res.status(404).json({ error: 'not_found' });
  res.json(eps);
}));

// source: tmdb | anime
router.get('/person/:source/:id', ...catalogCache(3600, 3600), h(async (req, res) => {
  const data = await catalog.getPersonDetail(req.params.source, req.params.id);
  if (!data) return res.status(404).json({ error: 'not_found' });
  res.json(data);
}));

// ================================================================ STREAMS (signed in, profile picked)

// The stream services hand out web proxy URLs (/api/anime/proxy, session cookie only). Apps get the
// same URLs pointed at /api/v1/streams/proxy with a ticket, because AVPlayer and AirPlay can't send an
// Authorization header with every segment. New objects are built: the services cache their results and
// the web must keep seeing its own URLs. Jellyfin streams only work with the site's session cookie.
const WEB_PROXY = '/api/anime/proxy';
const APP_PROXY = '/api/v1/streams/proxy';
const appProxyRewriter = userId => {
  const st = tokens.signStreamTicket(userId);
  return u => (typeof u === 'string' && u.startsWith(`${WEB_PROXY}?`) ? `${APP_PROXY}${u.slice(WEB_PROXY.length)}&st=${st}` : u);
};
const forApps = (data, userId) => {
  const app = appProxyRewriter(userId);
  return {
    ...data,
    sources: (data?.sources || []).filter(s => !String(s.url).startsWith('/api/jellyfin/')).map(s => ({
      ...s,
      url: app(s.url),
      ...(Array.isArray(s.audioTracks) && { audioTracks: s.audioTracks.map(tr => ({ ...tr, url: app(tr.url) })) })
    })),
    subtitles: (data?.subtitles || []).map(t => ({ ...t, url: app(t.url) }))
  };
};
const asStreamError = e => {
  if (e.status === 400) throw e;
  throw Object.assign(e, { source: 'streams' });
};

router.get('/subtitles', requireApiUser, h(async (req, res) => {
  const data = await catalog.getSubtitles(req.query).catch(e => {
    console.error('[api/v1] subtitles failed:', e.message);
    return { configured: false, lang: 'en', subtitles: [] };
  });
  const app = appProxyRewriter(req.apiAuth.userId);
  res.set('Cache-Control', 'private, max-age=300');
  res.json({
    configured: Boolean(data?.configured),
    lang: data?.lang || 'en',
    subtitles: (data?.subtitles || []).map(t => ({ ...t, url: app(t.url) }))
  });
}));

router.get('/streams/media', requireApiProfile, h(async (req, res) => {
  const data = await catalog.getMediaStreams(req.query).catch(asStreamError);
  res.set('Cache-Control', 'private, max-age=300');
  res.json(forApps(data, req.apiAuth.userId));
}));

router.get('/streams/anime/:id/:ep', requireApiProfile, h(async (req, res) => {
  const data = await catalog.getAnimeStreams(req.params.id, req.params.ep, req.query).catch(asStreamError);
  res.set('Cache-Control', 'private, max-age=300');
  res.json(forApps(data, req.apiAuth.userId));
}));

// Playlists, segments and subtitles for the players: a ticket (?st=) or a normal sign-in. Not requireApiProfile:
// segments arrive every few seconds and the profile was already checked when the stream was resolved.
const ticketOrUser = (req, res, next) => (tokens.verifyStreamTicket(req.query.st) ? next() : requireApiUser(req, res, next));
router.get('/streams/proxy', ticketOrUser, createProxyHandler(APP_PROXY, { hideUpstreamAuthErrors: true, ticket: true }));

// Where the Android apps ask Kari themselves, as the website's player does: { url }, or { url: null } when
// Kari is not set up or needs a key (the key stays here; /streams/* asks Kari for them then).
router.get('/kari', privateNoStore, requireApiUser, (req, res) => {
  res.json({ url: require('../services/kari-client').browserUrl() || null });
});

// ================================================================ WATCHLIST / HISTORY

const pid = req => req.apiAuth.profileId;
const uid = req => req.apiAuth.userId;

router.get('/watchlist', privateNoStore, requireApiProfile, h(async (req, res) => {
  res.json({ items: (await library.listWatchlist(pid(req))).map(catalog.watchlistCard) });
}));

router.get('/watchlist/status/:mediaType/:mediaId', privateNoStore, requireApiProfile, h(async (req, res) => {
  res.json({ inWatchlist: await library.watchlistStatus(pid(req), req.params.mediaType, req.params.mediaId) });
}));

// Idempotent add (unlike the web button, which toggles). href is optional for apps.
router.post('/watchlist', privateNoStore, requireApiProfile, h(async (req, res) => {
  const item = library.cleanWatchlistItem(req.body, { allowDefaultHref: true });
  await library.addWatchlist(uid(req), pid(req), item);
  res.status(201).json({ inWatchlist: true });
}));

router.delete('/watchlist/:mediaType/:mediaId', privateNoStore, requireApiProfile, h(async (req, res) => {
  await library.removeWatchlist(pid(req), req.params.mediaType, req.params.mediaId);
  res.json({ inWatchlist: false });
}));

router.get('/history', privateNoStore, requireApiProfile, h(async (req, res) => {
  res.json({ items: (await library.listHistory(pid(req), 50)).map(catalog.historyCard) });
}));

router.get('/history/progress/:mediaType/:mediaId', privateNoStore, requireApiProfile, h(async (req, res) => {
  res.json({ progress: await library.getProgress(pid(req), req.params.mediaType, req.params.mediaId) });
}));

router.post('/history', privateNoStore, requireApiProfile, h(async (req, res) => {
  // Private viewing: the web session's switch, or `private_viewing: true` in the body (checked in library.saveProgress)
  const privateViewing = req.apiAuth.via === 'session' && library.privateViewingOn(req.session, uid(req), req.apiAuth.profile);
  await library.saveProgress(uid(req), pid(req), req.body, { allowDefaultHref: true, privateViewing });
  res.json({ success: true });
}));

// Takes one title (?href=/tv/123) or everything (?all=1) off Continue Watching; /restore undoes it with what came back
router.delete('/history', privateNoStore, requireApiProfile, h(async (req, res) => {
  const href = library.safeInternalHref(req.query.href);
  if (!href && req.query.all !== '1') throw library.fail(400, 'Nothing to remove');
  res.json({ removed: await library.clearHistory(pid(req), href) });
}));
router.post('/history/restore', privateNoStore, requireApiProfile, h(async (req, res) => {
  res.json({ restored: await library.restoreHistory(uid(req), pid(req), req.body?.items) });
}));

router.delete('/history/:mediaType/:mediaId', privateNoStore, requireApiProfile, h(async (req, res) => {
  await library.removeHistory(pid(req), req.params.mediaType, req.params.mediaId);
  res.json({ success: true });
}));

// ================================================================ FOLLOWED PEOPLE / NOTIFICATIONS

const personParams = req => {
  const source = people.cleanSource(req.params.source);
  const id = String(req.params.id || '');
  return source && /^\d+$/.test(id) ? { source, id } : null;
};

router.get('/people/following', privateNoStore, requireApiProfile, h(async (req, res) => {
  res.json({ items: await people.listFollowing(pid(req)) });
}));

// Follow state for one person (kept out of /person/:source/:id so that stays cacheable)
router.get('/people/follow/:source/:id', privateNoStore, requireApiProfile, h(async (req, res) => {
  const p = personParams(req);
  if (!p) return res.status(400).json({ error: 'invalid_person' });
  const row = await people.getFollow(pid(req), p.source, p.id);
  res.json({ following: Boolean(row), notifyEnabled: Boolean(row?.notify_enabled) });
}));

// Idempotent follow. Unlike the website, the app only sends ids: the server looks up the name and
// photo and snapshots the person's newest credit as the baseline for future release alerts.
router.put('/people/follow/:source/:id', privateNoStore, requireApiProfile, h(async (req, res) => {
  const p = personParams(req);
  if (!p) return res.status(400).json({ error: 'invalid_person' });
  const detail = await catalog.getPersonDetail(p.source, p.id);
  if (!detail?.person?.name) return res.status(404).json({ error: 'not_found' });
  let newest = null;
  try { newest = (await people.fetchNewestCreditsForPerson(p.source, p.id))[0] || null; } catch { /* no baseline: first sync sets it */ }
  await people.addFollow(pid(req), uid(req), {
    source: p.source,
    personId: p.id,
    name: detail.person.name,
    photo: library.safeMediaUrl(detail.person.photo),
    href: people.personHref(p.source, p.id),
    latestId: newest ? String(newest.id) : null,
    latestTitle: newest?.title || null,
    latestDate: newest?.release_date || (newest?.release_year ? String(newest.release_year) : null)
  });
  const row = await people.getFollow(pid(req), p.source, p.id);
  res.json({ following: true, notifyEnabled: Boolean(row?.notify_enabled) });
}));

router.delete('/people/follow/:source/:id', privateNoStore, requireApiProfile, h(async (req, res) => {
  const p = personParams(req);
  if (!p) return res.status(400).json({ error: 'invalid_person' });
  await people.removeFollow(pid(req), p.source, p.id);
  res.json({ following: false, notifyEnabled: false });
}));

router.patch('/people/follow/:source/:id/notify', privateNoStore, requireApiProfile, h(async (req, res) => {
  const p = personParams(req);
  if (!p) return res.status(400).json({ error: 'invalid_person' });
  const enabled = Boolean(req.body?.notify_enabled);
  if (!(await people.setNotify(pid(req), p.source, p.id, enabled))) return res.status(404).json({ error: 'not_following' });
  res.json({ following: true, notifyEnabled: enabled });
}));

// ?sync=1 first checks up to 5 followed people whose credits haven't been checked for 6 hours
router.get('/notifications', privateNoStore, requireApiProfile, h(async (req, res) => {
  if (req.query.sync === '1') {
    try { await people.syncNotificationsForProfile(pid(req), uid(req), false); } catch (e) { console.error('[api/v1] notification sync failed:', e.message); }
  }
  res.json(await people.listNotifications(pid(req)));
}));

router.post('/notifications/read', privateNoStore, requireApiProfile, h(async (req, res) => {
  const unreadCount = await people.markRead(pid(req), { all: Boolean(req.body?.all), id: req.body?.id || null });
  res.json({ unreadCount });
}));

router.delete('/notifications/:id', privateNoStore, requireApiProfile, h(async (req, res) => {
  if (!/^\d+$/.test(req.params.id)) return res.status(400).json({ error: 'invalid_id' });
  await people.deleteNotification(pid(req), req.params.id);
  res.json({ success: true });
}));

// ================================================================ FALLBACKS

router.use((req, res) => res.status(404).json({ error: 'not_found' }));
// Malformed JSON bodies and anything thrown outside h()
router.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'invalid_json' });
  sendError(res, err);
});

module.exports = router;
