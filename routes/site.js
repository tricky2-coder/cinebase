// Public, read-only frontend: live TMDB catalogue (when TMDB_API_KEY is set) plus your own CineBase titles
const express = require('express');
const db = require('../db');
const plex = require('../services/plex');
const appSettings = require('../services/app-settings');
const tmdb = require('../services/tmdb');
const vidsrc = require('../services/vidsrc');
const anilist = require('../services/anilist');
const anivexa = require('../services/anivexa');
const mediaStreams = require('../services/media-streams');
const jellyfin = require('../services/jellyfin');
const providerResolver = require('../services/provider-resolver');
const party = require('../services/party');

const router = express.Router();
const CARD_COLS = 'id,title,type,genre,release_year,rating,poster_url,backdrop_url,trailer_key,tmdb_id,anilist_id,plex_rating_key';
const ANIME_SORTS = { popular: 'Most popular', trending: 'Trending now', rating: 'Top rated', newest: 'Newest' };
// Genres that don't make useful categories
const SKIP_GENRES = new Set(['TV Movie', 'News', 'Talk', 'Reality', 'Soap']);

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
// The promise's value, or null if it fails or takes longer than `ms`
const within = (ms, p) => Promise.race([
  Promise.resolve(p).catch(e => { console.error('Page extra failed:', e.message); return null; }),
  new Promise(r => setTimeout(r, ms, null))
]);
const animeArt = item => tmdb.animeArt(item.title_en || item.title, item.release_year, /Movie$/.test(item.type));
const pageParam = (v, max = 500) => Math.min(Math.max(1, parseInt(v, 10) || 1), max);
const localCards = (sql, ...args) => db.all(sql, ...args);

// SETTINGS — Cinejoy-style Appearance & Themes page
router.get('/settings', (req, res) => {
  res.render('site/settings', { title: 'Settings' });
});

// Christmas look for the whole site: admins only
router.post('/api/admin/christmas', async (req, res) => {
  if (req.session.user?.role !== 'admin') return res.status(403).json({ error: 'Admins only' });
  if (typeof req.body?.enabled !== 'boolean') return res.status(400).json({ error: 'enabled must be true or false' });
  try {
    await appSettings.set('christmas', req.body.enabled ? '1' : '0');
    res.json({ enabled: req.body.enabled });
  } catch (e) {
    console.error('Christmas switch failed:', e.message);
    res.status(500).json({ error: 'Could not save. Please try again.' });
  }
});

// SURPRISE ME — random movie/series/anime pick matching Cinejoy
router.get('/surprise', async (req, res) => {
  try {
    const type = req.query.type === 'tv' ? 'tv' : (req.query.type === 'anime' ? 'anime' : 'movie');
    if (type === 'anime' || !tmdb.enabled()) {
      const hubData = await anilist.hub();
      const pool = [...(hubData.hero || []), ...(hubData.trending?.week || []), ...(hubData.movies || [])];
      const pick = pool[Math.floor(Math.random() * pool.length)];
      if (pick?.href) return res.redirect(pick.href);
      return res.redirect('/anime');
    }
    const list = await tmdb.popular(type);
    const pool = list.items || [];
    const pick = pool[Math.floor(Math.random() * pool.length)];
    if (pick?.href) return res.redirect(pick.href);
    res.redirect(type === 'tv' ? '/series' : '/movies');
  } catch (e) {
    res.redirect('/');
  }
});

// ANIME HUB — Netflix-style Anime section integrated inside CineBase's own header/theme with Re:ANIME features
router.get('/anime', async (req, res) => {
  anivexa.wakeUp();
  try {
    const [hubData, schedRes] = await Promise.all([
      anilist.hub(),
      anilist.weeklySchedule().catch(e => {
        console.error('AniList weeklySchedule failed:', e.message);
        return { days: [], todayIndex: 0, heroBackdrop: null };
      })
    ]);
    const todayItems = schedRes?.days?.[schedRes.todayIndex]?.items || [];
    // AniList's banners are too narrow for a full-height slide: use TMDB's picture and logo where the show is there too
    const art = await Promise.all(hubData.hero.map(h => (tmdb.enabled() ? within(1200, animeArt(h)) : null)));
    const hero = hubData.hero.map((h, i) => (art[i] ? { ...h, backdrop_url: art[i].backdrop_url, logo_url: art[i].logo_url } : h));
    res.render('site/anime_home', {
      title: 'Anime',
      hub: { ...hubData, hero },
      todaySchedule: todayItems,
      schedule: schedRes,
      genres: anilist.GENRES,
      animeNav: 'home'
    });
  } catch (e) { aniDown(res, e); }
});

// ANIME WEEKLY SCHEDULE — Re:ANIME /schedule zig-zag timeline inside CineBase's own header/theme
router.get('/anime/schedule', async (req, res) => {
  anivexa.wakeUp();
  try {
    const schedRes = await anilist.weeklySchedule();
    res.render('site/anime_schedule', {
      title: 'Anime Schedule',
      schedule: schedRes,
      animeNav: 'schedule'
    });
  } catch (e) { aniDown(res, e); }
});

// ANIME BROWSE / SEARCH — Re:ANIME-styled faceted filter grid
router.get(['/anime/browse', '/anime/search'], async (req, res) => {
  anivexa.wakeUp();
  return renderAnimeBrowse(req, res, {
    type: req.query.type === 'anime-movie' ? 'anime-movie' : 'anime',
    basePath: req.path
  });
});

// ANIME RANDOM — jumps to a random popular anime from the cached pool
router.get('/anime/random', async (req, res) => {
  try {
    const hubData = await anilist.hub();
    const pool = [...(hubData.hero || []), ...(hubData.latest || []), ...(hubData.trending?.week || []), ...(hubData.movies || [])];
    const pick = pool[Math.floor(Math.random() * pool.length)];
    if (pick?.href) return res.redirect(pick.href);
    res.redirect('/anime');
  } catch (e) { aniDown(res, e); }
});

// ANIME SUGGEST — fast JSON autocomplete for the anime header search
router.get('/api/anime/suggest', async (req, res) => {
  const q = (req.query.q || '').trim();
  res.set('Cache-Control', 'private, max-age=300');
  if (q.length < 2) return res.json([]);
  try {
    const list = await anilist.browseHub({ search: q.slice(0, 100), perPage: 8 });
    res.json((list.items || []).map(i => ({
      id: i.id,
      title_en: i.title_en,
      title_jp: i.title_jp,
      year: i.release_year,
      format: i.format_label,
      rating: i.rating,
      episodes: i.episodes_total || i.episodes_aired || null,
      poster: i.poster_url,
      href: i.href
    })));
  } catch (e) {
    console.error('Anime suggest failed:', e.message);
    res.status(502).json([]);
  }
});

async function renderAnimeBrowse(req, res, { type = 'anime', basePath = '/anime/browse' } = {}) {
  const genre = anilist.GENRES.includes(req.query.genre) ? req.query.genre : '';
  const year = /^\d{4}$/.test(req.query.year || '') ? req.query.year : '';
  const allowedFormats = ['TV', 'TV_SHORT', 'MOVIE', 'OVA', 'ONA', 'SPECIAL'];
  const rawFormat = typeof req.query.format === 'string' ? req.query.format.toUpperCase() : '';
  const format = allowedFormats.includes(rawFormat) ? rawFormat : (type === 'anime-movie' ? 'MOVIE' : '');
  const allowedStatuses = ['RELEASING', 'FINISHED', 'NOT_YET_RELEASED'];
  const rawStatus = typeof req.query.status === 'string' ? req.query.status.toUpperCase() : '';
  const status = allowedStatuses.includes(rawStatus) ? rawStatus : '';
  const rawSeason = String(req.query.season || '').toUpperCase();
  const season = anilist.SEASONS.includes(rawSeason) ? rawSeason : '';
  const sort = ANIME_SORTS[req.query.sort] ? req.query.sort : 'popular';
  const search = (req.query.q || '').trim().slice(0, 120);
  const page = pageParam(req.query.page);

  try {
    const result = await anilist.browseHub({ sort, genre, format: format || undefined, year, season, status: status || undefined, search: search || undefined, page, perPage: 24 });
    const heading = search ? `Results for "${search}"` : season
      ? [season[0] + season.slice(1).toLowerCase(), year, genre, format === 'MOVIE' ? 'Anime Movies' : 'Anime'].filter(Boolean).join(' ')
      : [genre, format === 'MOVIE' ? 'Anime Movies' : 'Anime Catalogue'].filter(Boolean).join(' ') + (year ? ` (${year})` : '');
    const qsObj = {
      ...(search && { q: search }),
      ...(genre && { genre }),
      ...(format && { format }),
      ...(status && { status }),
      ...(season && { season }),
      ...(year && { year }),
      ...(sort !== 'popular' && { sort })
    };
    const qs = new URLSearchParams(qsObj).toString();
    res.render('site/anime_browse', {
      title: heading,
      heading,
      ...result,
      genres: anilist.GENRES,
      genre,
      year,
      season,
      format,
      status,
      sort,
      sorts: ANIME_SORTS,
      q: search,
      qs,
      basePath,
      animeNav: 'browse'
    });
  } catch (e) { aniDown(res, e); }
}

// Old /discover links -> /movies, /series and the anime catalogue
router.get('/discover', (req, res) => {
  const q = new URLSearchParams(Object.entries(req.query).filter(([k, v]) => v && k !== 'type'));
  if (q.get('sort') === 'popular') q.delete('sort');
  let to = { tv: '/series', anime: '/anime/browse', 'anime-movie': '/anime/browse' }[req.query.type] || '/movies';
  if (req.query.type === 'anime-movie') q.set('format', 'MOVIE');
  if (req.query.type === 'anime' && !q.size) to = '/anime';
  res.redirect(301, to + (q.size ? `?${q}` : ''));
});

// CATEGORIES — every genre for movies, series and anime, plus languages
router.get('/categories', async (req, res) => {
  if (!tmdb.enabled()) return res.redirect('/anime/browse');
  try {
    const [movie, tv] = await Promise.all([tmdb.genreList('movie'), tmdb.genreList('tv')]);
    const keep = list => list.filter(g => !SKIP_GENRES.has(g.name));
    const sections = [
      { name: 'Movies', all: '/movies', items: keep(movie).map(g => ({ id: g.id, name: g.name, href: `/movies?genre=${g.id}` })) },
      { name: 'Series', all: '/series', items: keep(tv).map(g => ({ id: g.id, name: g.name, href: `/series?genre=${g.id}` })) },
      { name: 'Anime', all: '/anime', items: [
        { id: 7, name: 'Anime Movies', href: '/anime/browse?format=MOVIE' },
        ...anilist.GENRES.map((g, i) => ({ id: 13 * (i + 3), name: g, href: `/anime/browse?genre=${encodeURIComponent(g)}` }))
      ] },
      { name: 'Movies by language', all: null, items: Object.entries(tmdb.LANGS).map(([code, name], i) => ({ id: 31 * (i + 1), name, href: `/movies?language=${code}` })) }
    ];
    res.render('site/categories', { title: 'Categories', sections });
  } catch (e) { tmdbDown(res, e); }
});

// SEARCH — trending titles until you type, then results as you go.
// ?partial=1 returns just the results, ?partial=page just the next page of cards.
router.get('/search', async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 100);
  const page = pageParam(req.query.page);
  const none = { items: [], page: 1, pages: 1, total: 0 };
  const like = `%${q}%`;
  try {
    let result = none, anime = [], local = [];
    if (!q) {
      result = tmdb.enabled() ? await tmdb.trendingToday() : { ...none, items: (await anilist.hub()).trending?.day || [] };
    } else if (tmdb.enabled()) {
      const first = page === 1;
      let animeRes;
      [result, animeRes, local] = await Promise.all([
        tmdb.searchAll(q, page),
        first ? within(1500, anilist.list({ search: q, perPage: 12 })) : null,
        // Titles TMDB knows are in its results already; only add ones that exist nowhere else
        first ? localCards(`SELECT ${CARD_COLS} FROM titles WHERE tmdb_id IS NULL AND anilist_id IS NULL AND (title LIKE ? OR director LIKE ? OR cast_members LIKE ?) ORDER BY rating DESC LIMIT 24`, like, like, like) : []
      ]);
      anime = animeRes?.items || [];
    } else {
      let animeRes;
      [local, animeRes] = await Promise.all([
        localCards(`SELECT ${CARD_COLS} FROM titles WHERE title LIKE ? OR director LIKE ? OR cast_members LIKE ? ORDER BY rating DESC LIMIT 24`, like, like, like),
        within(4000, anilist.list({ search: q, perPage: 24, page }))
      ]);
      anime = animeRes?.items || [];
    }
    const data = {
      title: q ? `Search: ${q}` : 'Search', q, local, anime, items: result.items,
      // With more sections underneath, further pages load on a click, not by scrolling past
      next: q && result.page < result.pages
        ? `/search?${new URLSearchParams({ q, page: result.page + 1, ...((anime.length || local.length || req.query.click) && { click: 1 }) })}`
        : null
    };
    res.render({ page: 'site/_grid_page', 1: 'site/_search_results' }[req.query.partial] || 'site/search', data);
  } catch (e) { tmdbDown(res, e); }
});

// Title suggestions while typing (JSON), used by "Add title" on Continue Watching and the lists
router.get('/suggest', async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 100);
  res.set('Cache-Control', 'private, max-age=300');
  if (q.length < 2) return res.json([]);
  const [found, anime] = await Promise.all([
    tmdb.enabled() ? tmdb.searchAll(q, 1).catch(e => { console.error('TMDB suggest failed:', e.message); return null; }) : null,
    within(1500, anilist.list({ search: q, perPage: 12 })) // the same query as the search page, so the two share a cached answer
  ]);
  if (!found && !anime) return res.status(502).json([]);
  const map = type => i => ({
    title: i.title, year: i.release_year || '', type: i.type, rating: i.rating,
    poster: i.poster_url ? i.poster_url.replace('/w342/', '/w185/') : null, poster_url: i.poster_url || '',
    href: i.href, media_type: type || (i.type === 'Series' ? 'series' : 'movie'), media_id: String(i.id)
  });
  res.json([...(found?.items || []).slice(0, 8).map(map()), ...(anime?.items || []).slice(0, found ? 4 : 10).map(map('anime'))]);
});

// ON YOUR PLEX — the only part of the old catalogue page that is left
router.get('/browse', async (req, res) => {
  if (req.query.source !== 'plex' || !plex.enabled()) return res.redirect(301, req.query.type === 'Series' ? '/series' : '/movies');
  const items = await db.all(`SELECT ${CARD_COLS} FROM titles WHERE plex_rating_key IS NOT NULL ORDER BY updated_at DESC LIMIT 200`);
  res.render('site/browse', { title: 'On Your Plex', heading: 'On Your Plex', items, total: items.length, emptyMsg: 'Nothing from your Plex server yet.' });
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
    title: 'My List',
    heading: 'My List',
    items: mapped,
    total: mapped.length,
    emptyMsg: 'Nothing saved yet. Use + on any title to keep it here.'
  });
});

// CONTINUE WATCHING — everything the active profile has started, with editing.
// ?partial=1 returns just the cards.
router.get('/history', async (req, res) => {
  const profileId = req.session.activeProfileId;
  const rows = profileId ? await db.all('SELECT * FROM watch_history WHERE profile_id = ? ORDER BY updated_at DESC', profileId) : [];
  const items = rows.map(h => ({
    id: h.media_id, title: h.title, poster_url: h.poster_url, href: h.href, season: h.season, episode: h.episode,
    progress_seconds: h.progress_seconds, duration_seconds: h.duration_seconds,
    type: h.media_type === 'movie' ? 'Movie' : (h.media_type === 'anime' ? 'Anime' : 'Series')
  }));
  if (req.query.partial) return res.set('Cache-Control', 'no-store').render('site/_cw_cards', { items });
  res.render('site/history', { title: 'Continue Watching', items });
});

// Wide picture of a title for the Continue Watching pop-up (JSON): the row itself only stores the poster
router.get('/preview/:media/:id', async (req, res) => {
  const kind = { movie: 'm', tv: 'tv', anime: 'a' }[req.params.media], { id } = req.params;
  if (!kind || !/^\d+$/.test(id) || (kind !== 'a' && !tmdb.enabled())) return res.status(404).json({ image: null });
  try {
    const { item } = await loadTitle(kind, id);
    const art = kind === 'a' && tmdb.enabled() ? await within(1500, animeArt(item)) : null;
    res.set('Cache-Control', 'private, max-age=21600');
    res.json({ image: ((art || item).backdrop_url || '').replace('/t/p/w1280/', '/t/p/w780/') || null });
  } catch (e) {
    res.status(e.status === 404 ? 404 : 502).json({ image: null });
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

// Direct Movie/Series stream sources via hybrid resolver (optional Go sidecar -> Node Stremio + Jellyfin)
router.get('/api/media/watch', async (req, res) => {
  const title = typeof req.query.title === 'string' ? req.query.title.trim() : '';
  const year = typeof req.query.year === 'string' ? req.query.year.trim() : '';
  const tmdbId = typeof req.query.tmdbId === 'string' ? req.query.tmdbId.trim() : '';
  const type = req.query.type === 'Series' || req.query.type === 'tv' ? 'Series' : 'Movie';
  const season = parseInt(req.query.season, 10) || 1;
  const episode = parseInt(req.query.episode, 10) || 1;
  const preferredQuality = typeof req.query.quality === 'string' ? req.query.quality.trim() : '';
  if (!title) return res.status(400).json({ error: 'Title is required' });
  try {
    const data = await providerResolver.getMediaStreams({ title, year, tmdbId, type, season, episode, preferredQuality });
    res.set('Cache-Control', 'private, max-age=300');
    res.json(data);
  } catch (e) {
    console.error('Media watch error:', e.message);
    res.status(502).json({ error: 'This server is unavailable right now. Please try another server.' });
  }
});

// Anime stream sources via hybrid resolver (optional Go sidecar -> Node Anivexa + ANIME_API_URL)
router.get('/api/anime/watch/:anilistId/:ep', async (req, res) => {
  const { anilistId, ep } = req.params;
  if (!/^\d+$/.test(anilistId) || !/^\d+$/.test(ep)) {
    return res.status(400).json({ error: 'Invalid anime ID or episode number' });
  }
  const audio = req.query.audio === 'dub' ? 'dub' : 'sub';
  const provider = typeof req.query.provider === 'string' ? req.query.provider : null;
  const preferredQuality = typeof req.query.quality === 'string' ? req.query.quality.trim() : '';
  let title = typeof req.query.title === 'string' ? req.query.title.trim() : '';
  let year = typeof req.query.year === 'string' ? req.query.year.trim() : '';
  const tmdbId = typeof req.query.tmdbId === 'string' ? req.query.tmdbId.trim() : '';
  if (!title) {
    try {
      const info = await anilist.titlePage(anilistId);
      title = info?.item?.title || '';
      year = year || String(info?.item?.release_year || '');
    } catch {}
  }
  try {
    const data = await providerResolver.getAnimeSources(anilistId, ep, audio, provider, { title, year, tmdbId, preferredQuality });
    res.set('Cache-Control', 'private, max-age=300');
    res.json(data);
  } catch (e) {
    console.error('Anime watch error:', e.message);
    res.status(502).json({ error: 'This server is unavailable right now. Please try another server.' });
  }
});

// Skip Intro / Outro / Recap timestamps (AniSkip, AnimeSkip, IntroDB — or optional Go sidecar)
router.get('/api/skip', async (req, res) => {
  const mediaType = typeof req.query.type === 'string' ? req.query.type.trim().toLowerCase() : 'anime';
  const anilistId = typeof req.query.anilistId === 'string' && /^\d+$/.test(req.query.anilistId) ? req.query.anilistId : '';
  const malId = typeof req.query.malId === 'string' && /^\d+$/.test(req.query.malId) ? req.query.malId : '';
  const tmdbId = typeof req.query.tmdbId === 'string' && /^\d+$/.test(req.query.tmdbId) ? req.query.tmdbId : '';
  const imdbId = typeof req.query.imdbId === 'string' && /^tt\d+$/i.test(req.query.imdbId) ? req.query.imdbId : '';
  const title = typeof req.query.title === 'string' ? req.query.title.trim().slice(0, 140) : '';
  const season = Math.max(1, parseInt(req.query.season, 10) || 1);
  const episode = Math.max(1, parseInt(req.query.episode, 10) || 1);
  const duration = Number(req.query.duration) || 0;
  try {
    const data = await providerResolver.getSkipMarkers({ mediaType, anilistId, malId, tmdbId, imdbId, title, season, episode, duration });
    res.set('Cache-Control', 'public, max-age=3600');
    res.json(data);
  } catch (e) {
    console.error('Skip markers error:', e.message);
    res.json({ markers: [] });
  }
});

// Admin-only provider health & circuit-breaker diagnostics
router.get('/api/providers/health', async (req, res) => {
  if (!req.session?.user || req.session.user.role !== 'admin') {
    return res.status(403).json({ error: 'Forbidden' });
  }
  try {
    const data = await providerResolver.getProviderHealth();
    res.set('Cache-Control', 'no-store');
    res.json(data);
  } catch (e) {
    res.status(502).json({ error: e.message || 'Health check failed' });
  }
});

// Dedicated server-side Jellyfin HLS proxy so JELLYFIN_API_KEY never leaves the server
router.get('/api/jellyfin/stream/:itemId', async (req, res) => {
  if (!jellyfin.enabled()) return res.status(404).send('Jellyfin not configured');
  const itemId = String(req.params.itemId || '').trim();
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(itemId)) return res.status(400).send('Invalid item ID');
  const target = jellyfin.streamUrl(itemId);
  if (!target) return res.status(404).send('Stream unavailable');
  try {
    const up = await fetch(target, { headers: jellyfin.headers(), signal: AbortSignal.timeout(8500) });
    if (!up.ok) return res.status(up.status).send('Upstream error');
    const text = await up.text();
    const baseDir = target.slice(0, target.lastIndexOf('/') + 1);
    const jfBase = jellyfin.baseUrl();
    const rewritten = text.split('\n').map(line => {
      const t = line.trim();
      if (!t || t.startsWith('#')) return line;
      try {
        const abs = new URL(t, baseDir);
        if (!abs.href.startsWith(jfBase)) return line;
        const rel = abs.href.slice(jfBase.length);
        return `/api/jellyfin/asset?p=${encodeURIComponent(rel)}`;
      } catch { return line; }
    }).join('\n');
    res.set('Content-Type', 'application/vnd.apple.mpegurl');
    res.set('Cache-Control', 'private, no-store');
    res.send(rewritten);
  } catch (e) {
    res.status(502).send('Jellyfin stream error');
  }
});

router.get('/api/jellyfin/asset', async (req, res) => {
  if (!jellyfin.enabled()) return res.status(404).send('Jellyfin not configured');
  const rel = typeof req.query.p === 'string' ? req.query.p : '';
  if (!rel.startsWith('/') || rel.includes('..') || rel.startsWith('//')) return res.status(400).send('Invalid path');
  const jfBase = jellyfin.baseUrl();
  let target;
  try {
    const u = new URL(jfBase + rel);
    if (u.origin !== new URL(jfBase).origin) return res.status(400).send('Invalid origin');
    target = u.href;
  } catch { return res.status(400).send('Invalid URL'); }
  try {
    const up = await fetch(target, { headers: jellyfin.headers(), redirect: 'manual', signal: AbortSignal.timeout(15000) });
    if (up.status >= 300 && up.status < 400) return res.status(400).send('Unexpected redirect');
    if (!up.ok) return res.status(up.status).send('Upstream error');
    const cl = Number(up.headers.get('content-length') || 0);
    if (cl > 50 * 1024 * 1024) return res.status(413).send('Asset too large');
    const ct = up.headers.get('content-type') || 'application/octet-stream';
    if (ct.includes('mpegurl') || target.includes('.m3u8')) {
      const text = await up.text();
      const baseDir = target.slice(0, target.lastIndexOf('/') + 1);
      const rewritten = text.split('\n').map(line => {
        const t = line.trim();
        if (!t || t.startsWith('#')) return line;
        try {
          const abs = new URL(t, baseDir);
          if (!abs.href.startsWith(jfBase)) return line;
          return `/api/jellyfin/asset?p=${encodeURIComponent(abs.href.slice(jfBase.length))}`;
        } catch { return line; }
      }).join('\n');
      res.set('Content-Type', 'application/vnd.apple.mpegurl');
      return res.send(rewritten);
    }
    const buf = Buffer.from(await up.arrayBuffer());
    res.set('Content-Type', ct);
    res.set('Cache-Control', 'private, max-age=300');
    res.send(buf);
  } catch {
    res.status(502).send('Jellyfin asset error');
  }
});

const FLIX_SEG_XOR = Uint8Array.from([157, 42, 241, 71, 179, 142, 92, 112, 166, 25, 228, 59, 216, 98, 15, 197]);

function decryptFlixManifest(buf, playlistKey) {
  const trimmed = buf.toString('utf8').trim();
  if (trimmed.startsWith('#EXTM3U')) return trimmed;
  if (!playlistKey) return null;
  const key = Buffer.from(playlistKey, 'base64');
  const payload = Buffer.from(trimmed, 'base64');
  const out = Buffer.alloc(payload.length);
  for (let i = 0; i < payload.length; i++) out[i] = payload[i] ^ key[i % key.length];
  const text = out.toString('utf8').trim();
  return text.startsWith('#EXTM3U') ? text : null;
}

function unwrapFlixSegment(body) {
  let offset = 0;
  let needsXor = false;
  if (body.length > 12 && body[0] === 0x52 && body[1] === 0x49 && body[2] === 0x46 && body[3] === 0x46 &&
      body[8] === 0x57 && body[9] === 0x45 && body[10] === 0x42 && body[11] === 0x50) {
    offset = 12;
    needsXor = body[offset] !== 0x47;
  } else if (body.length > 8 && body[0] === 0x89 && body[1] === 0x50 && body[2] === 0x4e && body[3] === 0x47 &&
             body[4] === 0x0d && body[5] === 0x0a && body[6] === 0x1a && body[7] === 0x0a) {
    offset = 8;
    needsXor = body[offset] !== 0x47;
  }
  if (!offset) return { body, unwrapped: false };
  const out = Buffer.from(body.subarray(offset));
  if (needsXor) {
    for (let i = 0; i < out.length; i++) out[i] ^= FLIX_SEG_XOR[i % FLIX_SEG_XOR.length];
  }
  return { body: out, unwrapped: true };
}

function isSafeProxyUrl(raw) {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (!h || h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return false;
    if (/^(127\.|10\.|0\.|169\.254\.|192\.168\.)/.test(h)) return false;
    const m172 = h.match(/^172\.(\d+)\./);
    if (m172 && Number(m172[1]) >= 16 && Number(m172[1]) <= 31) return false;
    const m100 = h.match(/^100\.(\d+)\./);
    if (m100 && Number(m100[1]) >= 64 && Number(m100[1]) <= 127) return false;
    if (h === '::1' || /^(fe80:|fc00:|fd)/i.test(h)) return false;
    return true;
  } catch { return false; }
}

// Lightweight HLS / subtitle proxy to attach Referer headers, decrypt FlixCloud manifests, and bypass CORS
router.get('/api/anime/proxy', async (req, res) => {
  const targetUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
  const referer = typeof req.query.referer === 'string' ? req.query.referer.trim() : '';
  const playlistKey = typeof req.query.key === 'string' ? req.query.key.trim() : '';
  if (!isSafeProxyUrl(targetUrl)) {
    return res.status(400).send('Invalid URL');
  }

  try {
    const headers = {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
    };
    if (referer) {
      headers['Referer'] = referer;
      try { headers['Origin'] = new URL(referer).origin; } catch {}
    }

    let curUrl = targetUrl;
    let upstream = null;
    for (let hop = 0; hop < 4; hop++) {
      upstream = await fetch(curUrl, { headers, redirect: 'manual', signal: AbortSignal.timeout(15000) });
      if (upstream.status >= 300 && upstream.status < 400) {
        const loc = upstream.headers.get('location');
        if (!loc) break;
        const nextUrl = new URL(loc, curUrl).href;
        if (!isSafeProxyUrl(nextUrl)) return res.status(403).send('Blocked redirect target');
        curUrl = nextUrl;
        continue;
      }
      break;
    }
    if (!upstream || !upstream.ok) {
      return res.status(upstream ? upstream.status : 502).send(`Upstream error ${upstream ? upstream.status : 502}`);
    }
    const contentLen = Number(upstream.headers.get('content-length') || 0);
    if (contentLen > 50 * 1024 * 1024) {
      return res.status(413).send('Payload too large');
    }

    const contentType = upstream.headers.get('content-type') || 'application/octet-stream';
    res.set('Access-Control-Allow-Origin', '*');

    const buf = Buffer.from(await upstream.arrayBuffer());
    const looksM3u8 = targetUrl.includes('.m3u8') || /mpegurl/i.test(contentType) || buf.subarray(0, 16).toString('utf8').trimStart().startsWith('#EXTM3U');
    const decryptedText = (looksM3u8 || playlistKey) ? decryptFlixManifest(buf, playlistKey) : null;

    if (decryptedText) {
      const base = new URL(targetUrl);
      const wrap = u => {
        const abs = new URL(u, base).href;
        return `/api/anime/proxy?url=${encodeURIComponent(abs)}${referer ? `&referer=${encodeURIComponent(referer)}` : ''}${playlistKey ? `&key=${encodeURIComponent(playlistKey)}` : ''}`;
      };
      const rewritten = decryptedText
        .split(/\r?\n/)
        .map(line => {
          const trimmed = line.trim();
          if (!trimmed) return line;
          if (trimmed.startsWith('#')) {
            return line.replace(/URI="([^"]+)"/g, (_, uri) => `URI="${wrap(uri)}"`);
          }
          return wrap(trimmed);
        })
        .join('\n');
      res.set('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
      return res.send(rewritten);
    }

    if (looksM3u8) {
      return res.status(502).send('Upstream did not return a valid M3U8 playlist');
    }

    const seg = unwrapFlixSegment(buf);
    res.set('Cache-Control', 'private, max-age=300');
    res.set('Content-Type', seg.unwrapped ? 'video/mp2t' : contentType);
    return res.send(seg.body);
  } catch (e) {
    console.error('Anime proxy error:', e.message);
    return res.status(502).send('Proxy error');
  }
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

// ---------- Title pages and the player page ----------
// /a/:id AniList anime · /m/:id TMDB film · /tv/:id TMDB series · /t/:id a title from this site's own library
const downFor = kind => (kind === 'a' ? aniDown : tmdbDown);

// One title from any source, in the shape both pages use; null when there is no such title
async function loadTitle(kind, id) {
  if (kind === 'a') {
    return { ...await anilist.titlePage(id), castTitle: 'Characters', source: { media: 'anime', localId: null } };
  }
  if (kind === 't') {
    const item = await db.get('SELECT * FROM titles WHERE id = ?', id);
    if (!item) return null;
    const title = { item, seasons: null, initialEpisodes: null, cast: [], source: null };
    title.similar = await db.all(`SELECT ${CARD_COLS} FROM titles WHERE genre = ? AND id != ? ORDER BY rating DESC LIMIT 12`, item.genre, item.id);
    // Titles linked to AniList or TMDB get the cast, the facts and the full episode list from there
    try {
      const x = item.anilist_id ? await anilist.titlePage(item.anilist_id)
        : item.tmdb_id && tmdb.enabled() ? await tmdb.titlePage(item.type === 'Series' ? 'tv' : 'movie', item.tmdb_id) : null;
      if (x) {
        Object.assign(title, { seasons: x.seasons, cast: x.cast, facts: x.facts, initialEpisodes: x.initialEpisodes || null });
        for (const k of ['poster_url', 'backdrop_url', 'trailer_key', 'episode_count', 'art_color']) item[k] ||= x.item[k];
      }
    } catch (e) { console.error('Title extras failed:', e.message); }
    return title;
  }
  const media = kind === 'tv' ? 'tv' : 'movie';
  const d = await tmdb.titlePage(media, id);
  const t = d.item;
  // Same title already in the library? Link it (Plex button, admin shortcut)
  const local = await db.get('SELECT id, plex_rating_key FROM titles WHERE (tmdb_id = ? AND type = ?) OR (imdb_id = ? AND imdb_id IS NOT NULL) LIMIT 1', t.tmdb_id, t.type, t.imdb_id || null);
  const blank = v => (v === '' ? null : v);
  const item = {
    ...t, id: local?.id ?? t.tmdb_id, plex_rating_key: local?.plex_rating_key || null,
    imdb_id: blank(t.imdb_id), rating: blank(t.rating), seasons: blank(t.seasons), duration_min: blank(t.duration_min)
  };
  return { ...d, item, source: { media, tmdbId: t.tmdb_id, localId: local?.id || null } };
}

const mediaTypeOf = item => (item.anilist_id ? 'anime' : item.type === 'Series' ? 'series' : 'movie');
const playerFor = (kind, t) => vidsrc.player(t.item, {
  seasons: t.seasons,
  tvId: kind === 'tv' || (t.seasons && !t.item.anilist_id) ? t.item.tmdb_id : null,
  initialEpisodes: t.initialEpisodes
});

// Where this profile is in a title: { s, e, t, d, label }, or null when it was never started.
// A finished episode moves on to the next one.
async function progressOf(req, path, t) {
  const profileId = req.session.activeProfileId;
  if (!profileId) return null;
  const { item } = t;
  const row = await db.get(
    `SELECT season, episode, progress_seconds AS t, duration_seconds AS d FROM watch_history
     WHERE profile_id = ? AND (href = ? OR (media_type = ? AND media_id = ?)) ORDER BY updated_at DESC LIMIT 1`,
    profileId, path, mediaTypeOf(item), String(item.anilist_id || item.tmdb_id || item.imdb_id || item.id)
  );
  if (!row) return null;
  const done = row.d > 0 && row.t / row.d >= 0.9;
  if (item.type !== 'Series') return { t: done ? 0 : row.t, d: row.d, label: !done && row.t > 30 ? 'Resume' : 'Play' };
  let s = row.season || 1, e = row.episode || 1, verb = 'Resume';
  if (done) {
    const list = t.seasons || [], latest = t.facts?.latest;
    // Anime episodes are numbered straight through, so the number alone says which range it is in
    const i = list.findIndex(x => (item.anilist_id ? e >= x.start && e < x.start + x.episodes : x.n === s));
    const last = i >= 0 && list[i].episodes ? (list[i].start || 1) + list[i].episodes - 1 : Infinity;
    const next = e < last ? { s, e: e + 1 } : list[i + 1] ? { s: list[i + 1].n, e: list[i + 1].start || 1 } : null;
    const out = next && (!latest || next.s < latest.s || (next.s === latest.s && next.e <= latest.e)); // already aired
    verb = out ? 'Play' : 'Watch again';
    if (out) ({ s, e } = next);
  }
  return { s, e, t: done ? 0 : row.t, d: done ? 0 : row.d, label: `${verb} ${item.anilist_id ? `episode ${e}` : `S${s} E${e}`}` };
}

async function rankOf(kind, path) {
  const top = kind === 'a' ? (await anilist.hub()).trending?.day : tmdb.enabled() ? (await tmdb.trendingToday()).items : [];
  const i = (top || []).slice(0, 10).findIndex(x => x.href === path);
  return i < 0 ? null : i + 1;
}

async function titlePage(kind, req, res, next) {
  const { id } = req.params;
  if (!/^\d+$/.test(id) || (['m', 'tv'].includes(kind) && !tmdb.enabled())) return next();
  let t;
  try { t = await loadTitle(kind, id); }
  catch (e) { return e.status === 404 ? next() : downFor(kind)(res, e); }
  // My List used to save TMDB series as /t/<tmdb id>; send those old links to the right page
  if (!t) return tmdb.enabled() ? res.redirect(`/tv/${id}`) : next();

  const path = `/${kind}/${id}`;
  const { item } = t;
  const isAnime = Boolean(item.anilist_id);
  const profileId = req.session.activeProfileId;
  const [progress, art, rank, animeId, saved] = await Promise.all([
    progressOf(req, path, t).catch(() => null),
    !tmdb.enabled() ? null : within(1200, isAnime ? animeArt(item) : tmdb.attachLogos([item], 1100)),
    within(300, rankOf(kind, path)),
    t.isAnime ? within(2500, anilist.match(item.title, item.release_year)) : null,
    profileId ? db.get('SELECT id FROM watchlists WHERE profile_id = ? AND ((media_type = ? AND media_id = ?) OR href = ?)',
      profileId, mediaTypeOf(item), String(item.anilist_id || (t.source ? item.tmdb_id : item.id)), path) : null
  ]);
  if (isAnime && art) Object.assign(item, { backdrop_url: art.backdrop_url, logo_url: art.logo_url || item.logo_url });

  const player = playerFor(kind, t);
  let eps = null;
  if (player?.isSeries) {
    const { key, epBase, anime, seasons } = player.cfg;
    const at = seasons.find(x => (isAnime ? progress?.e >= x.start && progress?.e < x.start + x.episodes : x.n === progress?.s)) || seasons[0];
    eps = {
      epBase, anime, seasons, season: at.n, watch: `/watch${path}`, art: item.backdrop_url || item.poster_url || '',
      key, watched: watchedKey(req, key),
      at: progress && { s: progress.s, e: progress.e, t: progress.t, d: progress.d },
      // Usually cached; when it isn't, the page comes first and the browser asks for the episodes itself
      list: anime ? await within(300, anilist.episodes(item.anilist_id, at.n)) : epBase ? await within(450, tmdb.season(item.tmdb_id, at.n)) : null
    };
  }
  res.render('site/detail', {
    title: item.title, item, eps, rank, mediaType: mediaTypeOf(item), saved: Boolean(saved), playable: Boolean(player),
    play: { href: vidsrc.watchHref(path, progress?.s, progress?.e), label: progress?.label || 'Play' },
    facts: t.facts || { genres: [{ name: item.genre }], status: item.status, networks: [], videos: item.trailer_key ? [{ key: item.trailer_key, name: 'Trailer', type: 'Trailer' }] : [] },
    cast: t.cast, castTitle: t.castTitle || 'Cast', related: t.related || [], similar: t.similar, source: t.source,
    animeHref: animeId ? `/a/${animeId}` : null
  });
}
for (const kind of ['a', 'm', 'tv', 't']) router.get(`/${kind}/:id`, (req, res, next) => titlePage(kind, req, res, next));

// Episodes a profile has seen are remembered in the browser under this name
const watchedKey = (req, key) => `cinebase.watched.${req.session.activeProfileId || 0}.${key}`;

// PLAYER — /watch/m/:id · /watch/tv/:id/:season/:episode · /watch/a/:id/:episode · /watch/t/:id/:season/:episode
// Without an episode it opens where this profile left off.
router.get(['/watch/:kind/:id', '/watch/:kind/:id/:x', '/watch/:kind/:id/:x/:y'], async (req, res, next) => {
  const { kind, id, x, y } = req.params;
  const num = v => (/^[1-9]\d{0,4}$/.test(v) ? Number(v) : null);
  if (!['a', 'm', 'tv', 't'].includes(kind) || !/^\d+$/.test(id) || (['m', 'tv'].includes(kind) && !tmdb.enabled())) return next();
  if ((x && !num(x)) || (y && !num(y)) || (kind === 'a' ? y : x && !y)) return next();
  let t;
  try { t = await loadTitle(kind, id); }
  catch (e) { return e.status === 404 ? next() : downFor(kind)(res, e); }
  if (!t || (x && t.item.type !== 'Series')) return next();
  const player = playerFor(kind, t);
  const isAnime = Boolean(t.item.anilist_id);
  const asked = x ? { s: kind === 'a' ? 1 : num(x), e: num(kind === 'a' ? x : y) } : null;
  if (asked && !isAnime && player && !player.cfg.seasons.some(s => s.n === asked.s)) return next();

  const path = `/${kind}/${id}`;
  const [progress, invited] = await Promise.all([
    progressOf(req, path, t).catch(() => null),
    party.find(req.query.party).catch(() => null)
  ]);
  if (player) {
    // ?party=new starts a watch party, ?party=<code> joins one
    if (req.query.party === 'new') player.cfg.party = 'new';
    else if (req.query.party) {
      player.cfg.party = invited?.path !== path ? 'over'
        : { code: invited.code, host: invited.host, people: (await party.people(invited.code)).map(p => ({ name: p.name, avatar: p.avatar })) };
    }
    // The saved time only counts for the episode it belongs to
    const same = asked && progress && progress.e === asked.e && (isAnime || progress.s === asked.s);
    Object.assign(player.cfg, {
      href: path, watch: `/watch${path}`, poster: t.item.poster_url || '', watched: watchedKey(req, player.cfg.key),
      start: asked ? { ...asked, ...(same && { t: progress.t, d: progress.d }) } : progress
    });
  }
  res.render('site/watch', { title: `Watch ${t.item.title}`, item: t.item, player, back: path });
});

// Seasons of a series (JSON), for picking an episode in "Add title"
router.get('/api/seasons/:kind/:id', async (req, res) => {
  const { kind, id } = req.params;
  if (!['a', 'tv', 't'].includes(kind) || !/^\d+$/.test(id) || (kind === 'tv' && !tmdb.enabled())) return res.status(404).json([]);
  try {
    const t = await loadTitle(kind, id);
    res.set('Cache-Control', 'private, max-age=3600').json(t?.seasons || []);
  } catch (e) { res.status(e.status === 404 ? 404 : 502).json([]); }
});

// PERSON — actor / crew detail page (AniList voice actor/staff or TMDB person)
async function isPersonFollowed(req, source, id) {
  const pid = req.session?.activeProfileId;
  if (!pid) return false;
  try {
    const row = await db.get(
      'SELECT id FROM followed_people WHERE profile_id = ? AND source = ? AND person_id = ?',
      pid, source, String(id)
    );
    return Boolean(row);
  } catch { return false; }
}

router.get('/person/anime/:id', async (req, res, next) => {
  if (!/^\d+$/.test(req.params.id)) return next();
  try {
    const [data, isFollowed] = await Promise.all([
      anilist.staffPage(req.params.id),
      isPersonFollowed(req, 'anime', req.params.id)
    ]);
    res.render('site/person', {
      title: data.person.name, ...data,
      personSource: 'anime', personId: req.params.id, personHref: `/person/anime/${req.params.id}`, isFollowed
    });
  } catch (e) {
    return e.status === 404 ? next() : aniDown(res, e);
  }
});

router.get('/person/:id', async (req, res, next) => {
  if (!tmdb.enabled() || !/^\d+$/.test(req.params.id)) return next();
  try {
    const [data, isFollowed] = await Promise.all([
      tmdb.personPage(req.params.id),
      isPersonFollowed(req, 'tmdb', req.params.id)
    ]);
    res.render('site/person', {
      title: data.person.name, ...data,
      personSource: 'tmdb', personId: req.params.id, personHref: `/person/${req.params.id}`, isFollowed
    });
  } catch (e) {
    return e.status === 404 ? next() : tmdbDown(res, e);
  }
});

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
