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
const anivexa = require('../services/anivexa');
const { createProxyHandler } = require('../services/hls-proxy');
const { attachApiAuth, requireApiUser, requireApiProfile } = require('../middleware/auth');
const { pinLimiter, loginLimiter, deviceCodeLimiter, devicePollLimiter, refreshLimiter } = require('../middleware/rate-limits');

const router = express.Router();
const PUBLIC_CATALOG = process.env.API_PUBLIC_CATALOG === '1';
const DUMMY_HASH = bcrypt.hashSync('cinebase-dummy-password', 10);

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

// Signs in a device: new api_tokens row + first access token (no profile yet; the app shows Who's Watching)
async function issueSession(user, { deviceName, platform }) {
  const { tokenId, refreshToken } = await tokens.createTokenSession(user.id, { deviceName, platform });
  const { accessToken, expiresIn } = tokens.signAccessToken({ userId: user.id, profileId: null, role: user.role, isKids: false, tokenId });
  return {
    accessToken, expiresIn, refreshToken, tokenType: 'Bearer',
    user: publicUser(user),
    profiles: await library.listProfiles(user.id)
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
  res.json({ profiles: await library.listProfiles(req.apiAuth.userId), activeProfileId: req.apiAuth.profileId });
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
  const profiles = await library.listProfiles(userId);
  const activeProfile = profiles.find(p => p.id === Number(profileId)) || null;
  let continueWatching = [], watchlistIds = [], unreadNotificationCount = 0;
  if (activeProfile) {
    const [history, watchlist, unread] = await Promise.all([
      library.listHistory(activeProfile.id, 20),
      db.all('SELECT media_type, media_id FROM watchlists WHERE profile_id = ? ORDER BY id DESC', activeProfile.id),
      library.unreadNotificationCount(activeProfile.id)
    ]);
    continueWatching = history.map(catalog.historyCard);
    watchlistIds = watchlist.map(w => `${w.media_type}:${w.media_id}`);
    unreadNotificationCount = unread;
  }
  res.json({ user: publicUser(user), profiles, activeProfile, continueWatching, watchlistIds, unreadNotificationCount });
}));

// ================================================================ CATALOG

router.get('/home', ...catalogCache(300, 600), h(async (req, res) => {
  anivexa.wakeUp();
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
router.get('/title/:source/:id', ...catalogCache(300, 600), h(async (req, res) => {
  const data = await catalog.getTitleDetail(req.params.source, req.params.id);
  if (!data) return res.status(404).json({ error: 'not_found' });
  const { player, ...rest } = data;
  res.json({
    ...rest,
    seasons: player?.seasons || null,
    initialEpisodes: player?.cfg?.initialEpisodes || null,
    playerOptions: catalog.playerOptions(player)
  });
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
// same URLs pointed at /api/v1/streams/proxy, which also accepts the Bearer token. New objects are
// built: the services cache their results and the web must keep seeing its own URLs.
const WEB_PROXY = '/api/anime/proxy';
const APP_PROXY = '/api/v1/streams/proxy';
const toAppProxy = u => (typeof u === 'string' && u.startsWith(`${WEB_PROXY}?`) ? APP_PROXY + u.slice(WEB_PROXY.length) : u);
const forApps = data => ({
  ...data,
  sources: (data?.sources || []).map(s => ({ ...s, url: toAppProxy(s.url) })),
  subtitles: (data?.subtitles || []).map(t => ({ ...t, url: toAppProxy(t.url) }))
});
const asStreamError = e => {
  if (e.status === 400) throw e;
  throw Object.assign(e, { source: 'streams' });
};

router.get('/subtitles', requireApiProfile, h(async (req, res) => {
  const result = await require('../services/kari-tv').subtitles(req.query).catch(asStreamError);
  res.set('Cache-Control', 'private, no-store');
  res.json(result);
}));

router.get('/streams/media', requireApiProfile, h(async (req, res) => {
  const data = await catalog.getMediaStreams(req.query).catch(asStreamError);
  res.set('Cache-Control', 'private, max-age=300');
  res.json(forApps(data));
}));

router.get('/streams/anime/:id/:ep', requireApiProfile, h(async (req, res) => {
  const data = await catalog.getAnimeStreams(req.params.id, req.params.ep, req.query).catch(asStreamError);
  res.set('Cache-Control', 'private, max-age=300');
  res.json(forApps(data));
}));

// Playlists, segments and subtitles for the TV player. requireApiUser (not requireApiProfile):
// segments arrive every few seconds and the profile was already checked when the stream was resolved.
router.get('/streams/proxy', requireApiUser, createProxyHandler(APP_PROXY, { hideUpstreamAuthErrors: true }));

// Where the apps ask Kari (kari-api) for streams themselves, as the website's player does: { url } or
// { url: null }. Null as well when Kari needs a key (KARI_API_KEY): that key stays on the server.
function kariUrlForApps(env = process.env) {
  const url = String(env.KARI_API_URL || '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\/[^/\s]+/i.test(url) || String(env.KARI_API_KEY || '').trim()) return null;
  return url;
}

router.get('/kari', privateNoStore, requireApiUser, (req, res) => {
  res.json({ url: kariUrlForApps() });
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
  await library.saveProgress(uid(req), pid(req), req.body, { allowDefaultHref: true });
  res.json({ success: true });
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
