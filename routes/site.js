// Public, read-only frontend: live TMDB catalogue (when TMDB_API_KEY is set) plus your own CineBase titles.
// Data assembly lives in services/catalog.js (shared with the /api/v1 JSON API); this file renders it.
const express = require('express');
const db = require('../db');
const plex = require('../services/plex');
const tmdb = require('../services/tmdb');
const anilist = require('../services/anilist');
const anivexa = require('../services/anivexa');
const catalog = require('../services/catalog');
const { createProxyHandler } = require('../services/hls-proxy');

const router = express.Router();
const { CARD_COLS } = catalog;
const BROWSE_PAGE_SIZE = 24;

router.use((req, res, next) => {
  res.locals.plexEnabled = plex.enabled();
  res.locals.tmdbEnabled = tmdb.enabled();
  res.locals.q = '';
  res.locals.query = req.query;
  next();
});

const aniDown = (res, e) => {
  console.error('AniList request failed:', e.message);
  const busy = e.status === 429;
  res.status(busy ? 503 : 502).render('error', {
    title: 'Anime unavailable',
    message: busy ? 'The anime catalogue is busy right now. Please try again in a minute.' : 'Could not load anime from AniList right now. Please try again.'
  });
};
const tmdbDown = (res, e) => {
  console.error('TMDB request failed:', e.message);
  res.status(502).render('error', { title: 'TMDB unavailable', message: 'Could not load titles from TMDB right now. Please try again.' });
};
// Errors from services/catalog.js carry e.source; anything untagged (e.g. a DB error) goes to the 500 handler
const sourceDown = (res, next, e) => (e.source === 'anilist' ? aniDown(res, e) : e.source === 'tmdb' ? tmdbDown(res, e) : next(e));

// HOME
router.get('/', async (req, res) => {
  anivexa.wakeUp();
  const { hero, rows } = await catalog.getPublicHomeRows();

  // Prepend personal profile rows: Continue Watching above My Watchlist
  if (req.session.user && req.session.activeProfileId) {
    try {
      const personalRows = await catalog.getPersonalProfileRows(req.session.activeProfileId);
      if (personalRows.length) rows.unshift(...personalRows);
    } catch (err) {
      console.error('Error fetching profile rows for home:', err.message);
    }
  }

  res.render('site/home', { title: 'Home', hero, rows: rows.filter(r => r.items.length) });
});

// DISCOVER — the full TMDB catalogue with filters
router.get('/discover', async (req, res, next) => {
  if (catalog.DISCOVER_TYPES[req.query.type]?.anilist) anivexa.wakeUp();
  try {
    const data = await catalog.getDiscoverCatalog(req.query);
    if (!data) return res.redirect('/browse');
    res.render('site/discover', { title: data.heading, ...data });
  } catch (e) { sourceDown(res, next, e); }
});

// CATEGORIES — every genre for movies, series and anime, plus languages
router.get('/categories', async (req, res, next) => {
  try {
    const sections = await catalog.getCategories();
    if (!sections) return res.redirect('/browse');
    res.render('site/categories', { title: 'Categories', sections });
  } catch (e) { sourceDown(res, next, e); }
});

// SEARCH — your CineBase titles first, then all of TMDB and AniList
router.get('/search', async (req, res, next) => {
  const q = (req.query.q || '').trim();
  if (!q) return res.redirect('/');
  try {
    const data = await catalog.searchCatalog(q, req.query.page);
    res.render('site/discover', { title: `Search: ${q}`, ...data });
  } catch (e) { sourceDown(res, next, e); }
});

// Live search suggestions for the header search box (JSON). Links open the title page at its player.
router.get('/suggest', async (req, res) => {
  res.set('Cache-Control', 'private, max-age=300');
  try {
    res.json(await catalog.suggest(req.query.q));
  } catch (e) {
    console.error('TMDB suggest failed:', e.message);
    res.status(502).json([]);
  }
});

// BROWSE — your own CineBase catalogue
router.get('/browse', async (req, res) => {
  const where = [];
  const p = {};
  const q = (req.query.q || '').trim();
  if (q) { where.push('(title LIKE @q OR director LIKE @q OR cast_members LIKE @q)'); p.q = `%${q}%`; }
  if (['Movie', 'Series'].includes(req.query.type)) { where.push('type = @type'); p.type = req.query.type; }
  if (req.query.genre) { where.push('genre = @genre'); p.genre = req.query.genre; }
  if (req.query.language) { where.push('language = @language'); p.language = req.query.language; }
  if (req.query.source === 'plex') where.push('plex_rating_key IS NOT NULL');
  const sorts = { rating: 'rating DESC', new: 'id DESC', year: 'release_year DESC', title: 'title COLLATE NOCASE' };
  const sort = sorts[req.query.sort] ? req.query.sort : 'rating';
  const clause = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const [totalRow, genreRows, langRows] = await Promise.all([
    db.get(`SELECT COUNT(*) c FROM titles ${clause}`, p),
    db.all('SELECT DISTINCT genre FROM titles ORDER BY genre'),
    db.all('SELECT DISTINCT language FROM titles ORDER BY language')
  ]);
  const total = totalRow.c;
  const pages = Math.max(1, Math.ceil(total / BROWSE_PAGE_SIZE));
  const page = Math.min(Math.max(1, parseInt(req.query.page, 10) || 1), pages);
  const items = await db.all(`SELECT ${CARD_COLS} FROM titles ${clause} ORDER BY ${sorts[sort]}, id LIMIT @lim OFFSET @off`, { ...p, lim: BROWSE_PAGE_SIZE, off: (page - 1) * BROWSE_PAGE_SIZE });
  const genres = genreRows.map(r => r.genre);
  const languages = langRows.map(r => r.language);
  const heading = q ? `Results for "${q}"` : req.query.type === 'Movie' ? 'Movies' : req.query.type === 'Series' ? 'Series' : req.query.genre || (req.query.source === 'plex' ? 'On Your Plex' : 'Your CineBase');
  const qs = new URLSearchParams(req.query);
  qs.delete('page');
  res.render('site/browse', { title: heading, heading, items, total, page, pages, qs: qs.toString(), genres, languages, query: req.query, sort, q });
});

// WATCHLIST — active profile's saved titles
router.get('/watchlist', async (req, res) => {
  const profileId = req.session.activeProfileId;
  const items = profileId
    ? await db.all('SELECT * FROM watchlists WHERE profile_id = ? ORDER BY id DESC', profileId)
    : [];

  const mapped = items.map(w => ({
    id: w.media_id,
    title: w.title,
    poster_url: w.poster_url,
    href: w.href,
    release_year: w.release_year,
    rating: w.rating,
    type: w.media_type === 'movie' ? 'Movie' : (w.media_type === 'anime' ? 'Anime' : 'Series')
  }));

  res.render('site/browse', {
    title: 'My Watchlist',
    heading: 'My Watchlist',
    items: mapped,
    total: mapped.length,
    page: 1,
    pages: 1,
    qs: '',
    genres: [],
    languages: [],
    query: {},
    sort: 'new',
    q: '',
    showFilterbar: false,
    emptyMsg: 'Your watchlist is empty. Add titles to watch them later!'
  });
});

// WATCH HISTORY — active profile's playback progress
router.get('/history', async (req, res) => {
  const profileId = req.session.activeProfileId;
  const items = profileId
    ? await db.all('SELECT * FROM watch_history WHERE profile_id = ? ORDER BY updated_at DESC', profileId)
    : [];

  const mapped = items.map(h => ({
    id: h.media_id,
    title: h.title,
    poster_url: h.poster_url,
    href: h.href,
    season: h.season,
    episode: h.episode,
    progress_seconds: h.progress_seconds,
    duration_seconds: h.duration_seconds,
    type: h.media_type === 'movie' ? 'Movie' : (h.media_type === 'anime' ? 'Anime' : 'Series')
  }));

  res.render('site/browse', {
    title: 'Watch History',
    heading: 'Continue Watching',
    items: mapped,
    total: mapped.length,
    page: 1,
    pages: 1,
    qs: '',
    genres: [],
    languages: [],
    query: {},
    sort: 'new',
    q: '',
    showFilterbar: false,
    emptyMsg: 'Your watch history is empty. Start streaming to track your progress!'
  });
});

// Trailer for the hover preview on poster cards (JSON)
router.get('/preview/:media/:id', async (req, res) => {
  const { media, id } = req.params;
  if (!['movie', 'tv', 'anime'].includes(media) || !/^\d+$/.test(id) || (media !== 'anime' && !tmdb.enabled())) return res.status(404).json({ trailer: null });
  res.set('Cache-Control', 'private, max-age=21600');
  try {
    const trailer_key = media === 'anime' ? await anilist.trailer(id) : await tmdb.trailer(media, id);
    res.json({ trailer: /^[\w-]{11}$/.test(trailer_key) ? trailer_key : null });
  } catch (e) {
    res.status(e.status === 404 ? 404 : 502).json({ trailer: null });
  }
});

// Episodes of an anime, 100 per tab (JSON)
router.get('/episodes/anime/:id/:chunk', async (req, res) => {
  const { id, chunk } = req.params;
  if (!/^\d+$/.test(id) || !/^\d+$/.test(chunk) || chunk === '0') return res.status(404).json([]);
  res.set('Cache-Control', 'private, max-age=3600');
  try { res.json(await anilist.episodes(id, Number(chunk))); }
  catch (e) { res.status(e.status === 404 ? 404 : 502).json([]); }
});

// Direct Movie/Series stream sources via P-Stream + Consumet auto-switching
// Stream lookups are shared with /api/v1/streams/* via services/catalog.js
const sendStreams = (label, load) => async (req, res) => {
  try {
    const data = await load(req);
    res.set('Cache-Control', 'private, max-age=300');
    res.json(data);
  } catch (e) {
    if (e.status === 400) return res.status(400).json({ error: e.message });
    console.error(`${label} error:`, e.message);
    res.status(502).json({ error: 'This server is unavailable right now. Please try another server.' });
  }
};
router.get('/api/media/watch', sendStreams('Media watch', req => catalog.getMediaStreams({ ...req.query, webCaptions: true })));

// Anime stream sources: Consumet (Server 1), P-Stream (Server 2), & Anivexa-API (Servers 3-12)
router.get('/api/anime/watch/:anilistId/:ep', sendStreams('Anime watch', req => catalog.getAnimeStreams(req.params.anilistId, req.params.ep, req.query)));

// Lightweight HLS / subtitle proxy to attach Referer headers, decrypt FlixCloud manifests, and bypass CORS
router.get('/api/anime/proxy', createProxyHandler('/api/anime/proxy'));

// DETAIL — an anime from AniList; plays via Vidy /anime/{anilistId}/{episode}
router.get('/a/:id', async (req, res, next) => {
  let data;
  try { data = await catalog.getTitleDetail('anime', req.params.id); }
  catch (e) { return sourceDown(res, next, e); }
  if (!data) return next();
  res.render('site/detail', { title: data.item.title, ...data });
});

// Episodes of a season (JSON) for the series player
router.get('/episodes/:tvId/:season', async (req, res) => {
  const { tvId, season } = req.params;
  if (!tmdb.enabled() || !/^\d+$/.test(tvId) || !/^\d+$/.test(season)) return res.status(404).json([]);
  res.set('Cache-Control', 'private, max-age=3600');
  try {
    res.json(await tmdb.season(tvId, season));
  } catch (e) {
    res.status(e.status === 404 ? 404 : 502).json([]);
  }
});


// DETAIL — a title in your CineBase (/t/:id), or any TMDB title (/m/:id for movies, /tv/:id for series)
const titleRoute = source => async (req, res, next) => {
  let data;
  try { data = await catalog.getTitleDetail(source, req.params.id); }
  catch (e) { return sourceDown(res, next, e); }
  if (!data) return next();
  res.render('site/detail', { title: data.item.title, ...data });
};
router.get('/t/:id', titleRoute('local'));
router.get('/m/:id', titleRoute('movie'));
router.get('/tv/:id', titleRoute('tv'));

// PERSON — actor / crew detail page (AniList voice actor/staff or TMDB person)
const personRoute = (source, hrefBase) => async (req, res, next) => {
  const id = req.params.id;
  let data, isFollowed;
  try {
    [data, isFollowed] = await Promise.all([
      catalog.getPersonDetail(source, id),
      catalog.isPersonFollowed(req.session?.activeProfileId, source, id)
    ]);
  } catch (e) { return sourceDown(res, next, e); }
  if (!data) return next();
  res.render('site/person', {
    title: data.person.name, ...data,
    personSource: source, personId: id, personHref: `${hrefBase}${id}`, isFollowed
  });
};
router.get('/person/anime/:id', personRoute('anime', '/person/anime/'));
router.get('/person/:id', personRoute('tmdb', '/person/'));

// Open on Plex
router.get('/t/:id/plex', async (req, res, next) => {
  const item = (await db.get('SELECT plex_rating_key FROM titles WHERE id = ?', req.params.id));
  if (!item?.plex_rating_key || !plex.enabled()) return next();
  try { res.redirect(await plex.watchUrl(item.plex_rating_key)); }
  catch (e) { res.status(502).render('error', { title: 'Plex unavailable', message: 'Could not reach the Plex server right now.' }); }
});

// Plex artwork proxy (keeps PLEX_TOKEN server-side)
router.get('/media/plex-art', async (req, res) => {
  if (!plex.enabled()) return res.sendStatus(404);
  try {
    const r = await plex.art(String(req.query.path || ''));
    if (!r.ok) return res.sendStatus(r.status);
    res.set('Content-Type', r.headers.get('content-type') || 'image/jpeg');
    res.set('Cache-Control', 'public, max-age=86400');
    res.send(Buffer.from(await r.arrayBuffer()));
  } catch {
    res.sendStatus(404);
  }
});

module.exports = router;
