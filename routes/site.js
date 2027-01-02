// Public, read-only frontend: live TMDB catalogue (when TMDB_API_KEY is set) plus your own CineBase titles
const express = require('express');
const db = require('../db');
const plex = require('../services/plex');
const appSettings = require('../services/app-settings');
const tmdb = require('../services/tmdb');
const vidsrc = require('../services/vidsrc');
const anilist = require('../services/anilist');
const mediaStreams = require('../services/media-streams');
const jellyfin = require('../services/jellyfin');
const providerResolver = require('../services/provider-resolver');
const kariClient = require('../services/kari-client');
const kariData = require('../services/kari-data');
const party = require('../services/party');
const search = require('../services/search');
const ranking = require('../services/server-ranking');
const tiersCatalog = require('../public/js/server-tiers').BASELINE;
const { createProxyHandler } = require('../services/hls-proxy');
const { rateLimit } = require('express-rate-limit');
const { accountOrIp } = require('../middleware/rate-limits');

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
// Only catalogue pages can offer navigation when the remote feed is down.
function feedUnavailable(e) {
  return e.status === 429 || e.status >= 500 || e.name === 'TimeoutError' ||
    e.name === 'AbortError' || (e instanceof TypeError && e.message === 'fetch failed');
}
function animeFallback(res, e, animeNav) {
  if (!feedUnavailable(e)) return aniDown(res, e);
  res.set('Cache-Control', 'private, no-store');
  res.render('site/anime_offline', { title: 'Anime', animeNav });
}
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

// SETTINGS — Cinejoy-style Appearance & Themes page
router.get('/settings', (req, res) => {
  // Choices for Settings → Servers: the same servers the player offers, named as in public/js/server-tiers.js
  const name = id => tiersCatalog[id]?.name || id;
  const serverChoices = [['artplayer', 'Kari (Auto)'], ...vidsrc.domains().map(d => [d, name(d)])];
  const animeServerChoices = [['auto', 'Kari (Auto)'], ['vidy', 'Vidy'], ['pstream', 'P-Stream'], ...(req.app.locals.animeServers || []).filter(s => s.id !== 'pstream').map(s => [s.id, s.label])];
  res.render('site/settings', { title: 'Settings', serverChoices, animeServerChoices, spoilersKey: `cinebase.spoilers.${req.session.activeProfileId || 0}` });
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
async function surprise(asked) {
  const type = ['tv', 'anime'].includes(asked) ? asked : 'movie';
  let pool;
  // Without TMDB a film or show comes from the library itself; anime only when it has none of that kind
  if (type !== 'anime' && !tmdb.enabled()) {
    const own = await db.all(`SELECT ${CARD_COLS} FROM titles WHERE type = ?`, type === 'tv' ? 'Series' : 'Movie');
    const pick = own[Math.floor(Math.random() * own.length)];
    if (pick) return { ...pick, href: `/t/${pick.id}` };
  }
  if (type === 'anime' || !tmdb.enabled()) {
    const hub = await anilist.hub();
    pool = [...(hub.hero || []), ...(hub.trending?.week || []), ...(hub.movies || [])];
  } else pool = (await tmdb.popular(type)).items || [];
  return pool[Math.floor(Math.random() * pool.length)] || null;
}
router.get('/surprise', async (req, res) => {
  try {
    const pick = await surprise(req.query.type);
    res.redirect(pick?.href || (req.query.type === 'tv' ? '/series' : req.query.type === 'anime' ? '/anime' : '/movies'));
  } catch (e) {
    res.redirect('/');
  }
});

// ANIME HUB — Netflix-style Anime section integrated inside CineBase's own header/theme with Re:ANIME features
async function animeHome() {
  const [hubData, schedule] = await Promise.all([
    anilist.hub(),
    anilist.weeklySchedule().catch(e => {
      console.error('AniList weeklySchedule failed:', e.message);
      return { days: [], todayIndex: 0, heroBackdrop: null };
    })
  ]);
  // AniList's banners are too narrow for a full-height slide: use TMDB's picture and logo where the show is there too
  const art = await Promise.all(hubData.hero.map(h => (tmdb.enabled() ? within(1200, animeArt(h)) : null)));
  const hero = hubData.hero.map((h, i) => (art[i] ? { ...h, backdrop_url: art[i].backdrop_url, logo_url: art[i].logo_url } : h));
  return { hub: { ...hubData, hero }, schedule, todaySchedule: schedule?.days?.[schedule.todayIndex]?.items || [] };
}
router.get('/anime', async (req, res) => {
  try {
    res.render('site/anime_home', {
      title: 'Anime',
      ...await animeHome(),
      genres: anilist.GENRES,
      animeNav: 'home'
    });
  } catch (e) { animeFallback(res, e, 'home'); }
});

// ANIME WEEKLY SCHEDULE — Re:ANIME /schedule zig-zag timeline inside CineBase's own header/theme
router.get('/anime/schedule', async (req, res) => {
  try {
    const schedRes = await anilist.weeklySchedule();
    res.render('site/anime_schedule', {
      title: 'Anime Schedule',
      schedule: schedRes,
      animeNav: 'schedule'
    });
  } catch (e) { animeFallback(res, e, 'schedule'); }
});

// ANIME BROWSE / SEARCH — Re:ANIME-styled faceted filter grid
router.get(['/anime/browse', '/anime/search'], async (req, res) => {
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

// The filters of the anime catalogue in a request, checked
function animeFilters(query, type) {
  const genre = anilist.GENRES.includes(query.genre) ? query.genre : '';
  const year = /^\d{4}$/.test(query.year || '') ? query.year : '';
  const allowedFormats = ['TV', 'TV_SHORT', 'MOVIE', 'OVA', 'ONA', 'SPECIAL'];
  const rawFormat = typeof query.format === 'string' ? query.format.toUpperCase() : '';
  const format = allowedFormats.includes(rawFormat) ? rawFormat : (type === 'anime-movie' ? 'MOVIE' : '');
  const allowedStatuses = ['RELEASING', 'FINISHED', 'NOT_YET_RELEASED'];
  const rawStatus = typeof query.status === 'string' ? query.status.toUpperCase() : '';
  const status = allowedStatuses.includes(rawStatus) ? rawStatus : '';
  const rawSeason = String(query.season || '').toUpperCase();
  const season = anilist.SEASONS.includes(rawSeason) ? rawSeason : '';
  const sort = ANIME_SORTS[query.sort] ? query.sort : 'popular';
  const search = String(query.q || '').trim().slice(0, 120);
  return { sort, genre, format, year, season, status, search, page: pageParam(query.page) };
}
const findAnime = f => anilist.browseHub({ ...f, format: f.format || undefined, status: f.status || undefined, search: f.search || undefined, perPage: 24 });

async function renderAnimeBrowse(req, res, { type = 'anime', basePath = '/anime/browse' } = {}) {
  const f = animeFilters(req.query, type);
  const { sort, genre, format, year, season, status, search } = f;

  try {
    const result = await findAnime(f);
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
  } catch (e) { animeFallback(res, e, 'browse'); }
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
// Without TMDB: the library's own genres and languages (the same values its Movies / Shows filters use), and anime
async function localCategories() {
  const rows = await db.all('SELECT type, genre, language FROM titles');
  const of = (type, key) => [...new Set(rows.filter(r => r.type === type && r[key]).map(r => String(r[key]).trim()))].sort();
  const code = name => Object.keys(tmdb.LANGS).find(c => tmdb.LANGS[c].toLowerCase() === name.toLowerCase()) || name.toLowerCase().replace(/[^a-z]+/g, '-');
  const tiles = (list, href) => list.map((name, i) => ({ id: 11 * (i + 2), name, href: href(name) }));
  return [
    { name: 'Movies', all: '/movies', items: tiles(of('Movie', 'genre'), g => `/movies?${new URLSearchParams({ genre: g })}`) },
    { name: 'Shows', all: '/series', items: tiles(of('Series', 'genre'), g => `/series?${new URLSearchParams({ genre: g })}`) },
    { name: 'Anime', all: '/anime', items: [
      { id: 7, name: 'Anime Movies', href: '/anime/browse?format=MOVIE' },
      ...anilist.GENRES.map((g, i) => ({ id: 13 * (i + 3), name: g, href: `/anime/browse?genre=${encodeURIComponent(g)}` }))
    ] },
    { name: 'Movies by language', all: null, items: tiles(of('Movie', 'language'), l => `/movies?language=${code(l)}`) }
  ].filter(s => s.items.length);
}
router.get('/categories', async (req, res) => {
  if (!tmdb.enabled()) {
    try { return res.render('site/categories', { title: 'Categories', sections: await localCategories() }); }
    catch (e) { console.error('Library categories failed:', e.message); return res.redirect('/anime/browse'); }
  }
  try {
    const [movie, tv] = await Promise.all([tmdb.genreList('movie'), tmdb.genreList('tv')]);
    const keep = list => list.filter(g => !SKIP_GENRES.has(g.name));
    const sections = [
      { name: 'Movies', all: '/movies', items: keep(movie).map(g => ({ id: g.id, name: g.name, href: `/movies?genre=${g.id}` })) },
      { name: 'Shows', all: '/series', items: keep(tv).map(g => ({ id: g.id, name: g.name, href: `/series?genre=${g.id}` })) },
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
// { result, local, anime } as before, plus (first page) people, every title in one ranked list (all), and a spelling fix:
// corrected { from, to } when nothing matched and a close name did, or didYouMean when only a little matched.
// opts.exact: search for exactly these words.
async function findAll(q, page, opts = {}) {
  const none = { items: [], page: 1, pages: 1, total: 0 };
  const first = page === 1;
  let result = none, animeRes = null, local = [], tmdbPeople = null;
  if (!q) {
    try {
      result = tmdb.enabled() ? await tmdb.trendingToday() : { ...none, items: (await anilist.hub()).trending?.day || [] };
    } catch (e) {
      if (!feedUnavailable(e)) throw e;
      return { result: none, local, anime: [], people: [], all: [], offline: true };
    }
    return { result, local, anime: [], people: [], all: result.items };
  }
  if (tmdb.enabled()) {
    [result, animeRes, local, tmdbPeople] = await Promise.all([
      tmdb.searchAll(q, page).catch(e => {
        if (!feedUnavailable(e)) throw e;
        return null;
      }),
      first ? within(1500, anilist.find(q, { perPage: 12 })) : null,
      // Titles TMDB knows are in its results already; only add ones that exist nowhere else
      first ? search.libraryTitles(q, { skipLinked: true }) : [],
      first ? within(1500, tmdb.searchPeople(q)) : null
    ]);
  } else {
    [local, animeRes] = await Promise.all([
      search.libraryTitles(q),
      within(4000, anilist.find(q, { perPage: 24, page }))
    ]);
  }
  const offline = !result || (!tmdb.enabled() && !animeRes);
  if (!result) {
    result = none;
    if (first) local = await search.libraryTitles(q);
  }
  const anime = animeRes?.items || [];
  const out = { offline, result, local, anime, people: [], all: search.rank(q, { tmdb: result.items, anime, local }) };
  if (!first) return out;

  // People: TMDB first (they have pages), then AniList voice actors and staff, then names from the library
  const seen = new Set();
  out.people = [...(tmdbPeople || []), ...(animeRes?.people || []), ...await search.libraryPeople(q)]
    .filter(p => search.matchTier(q, p.name) > 0 && !seen.has(search.norm(p.name)) && seen.add(search.norm(p.name))).slice(0, 12);

  if (offline || opts.exact || q.length < 4) return out;
  const found = out.all.length;
  if (found >= 3 && out.all.some(c => search.matchTier(q, c.title, c.title_en) >= 3)) return out;
  // Only when nothing at all matched is it worth asking the catalogues for more names
  const to = search.correction(q, await spellings(q, out.all, !found && !out.people.length));
  if (!to) return out;
  if (!found && !out.people.length) {
    const fixed = await findAll(to, 1, { exact: true });
    if (fixed.all.length || fixed.people.length) return { ...fixed, corrected: { from: q, to } };
  }
  if (!out.all.some(c => search.norm(c.title) === search.norm(to))) out.didYouMean = to;
  return out;
}
// Names a misspelling could be meant as: the library and what is trending (both usually cached), and with `deep`
// titles that share a word with it ("breking bad" -> results for "breking" and "bad") or match it without one slip
async function spellings(q, have, deep) {
  const nq = search.norm(q);
  const longest = deep ? nq.split(' ').filter(w => w.length >= 3 && w !== nq).sort((a, b) => b.length - a.length).slice(0, 2) : [];
  const lists = await Promise.all([
    search.libraryNames(),
    within(800, anilist.hub()).then(h => (h ? [...h.hero, ...h.latest, ...(h.trending?.week || []), ...(h.trending?.month || [])] : [])),
    tmdb.enabled() ? within(800, tmdb.trendingToday()).then(r => r?.items || []) : [],
    ...[...longest, ...(deep ? search.nearMisses(q) : [])].map(w => (tmdb.enabled() ? within(1200, tmdb.searchAll(w, 1)).then(r => r?.items || []) : [])),
    longest[0] ? within(1500, anilist.find(longest[0], { perPage: 12 })).then(r => [...(r?.items || []), ...(r?.people || [])]) : []
  ]);
  return [...lists.flat(), ...have].flatMap(x => (typeof x === 'string' ? [x] : [x.title, x.title_en, x.title_jp, x.name])).filter(Boolean);
}

const SEARCH_KINDS = { all: 'All', movie: 'Movies', tv: 'Shows', anime: 'Anime', people: 'People' };
router.get('/search', async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 100);
  const page = pageParam(req.query.page);
  const type = q && SEARCH_KINDS[req.query.type] ? req.query.type : 'all';
  try {
    const found = await findAll(q, type === 'anime' || type === 'people' ? 1 : page, { exact: Boolean(req.query.exact) });
    const term = found.corrected?.to || q;
    const link = over => `/search?${new URLSearchParams(Object.entries({ q: term, type: type === 'all' ? '' : type, ...over }).filter(([, v]) => v))}`;
    let items = found.result.items, next = null, people = [];
    if (q && type === 'anime') {
      const a = await anilist.find(term, { page, perPage: 24 }).catch(e => {
        if (!feedUnavailable(e)) throw e;
        found.offline = true;
        return { items: page === 1 ? found.all.filter(c => c.kind === 'anime') : [], page, pages: page };
      });
      items = a.items;
      next = a.page < a.pages ? link({ page: a.page + 1 }) : null;
    } else if (q && type === 'people') {
      items = [];
      people = found.people;
    } else if (q) {
      items = type === 'all' ? found.all : found.all.filter(c => c.kind === type);
      next = found.result.page < found.result.pages ? link({ page: found.result.page + 1 }) : null;
      // Someone whose name matches what was typed leads the list
      if (type === 'all' && page === 1) people = items.length ? search.leadingPeople(term, found.people) : found.people.slice(0, 8);
    }
    const count = k => (k === 'people' ? found.people.length : k === 'anime' ? found.anime.length : k === 'all' ? found.all.length : found.all.filter(c => c.kind === k).length);
    const more = k => (k === 'anime' ? found.anime.length >= 12 : k !== 'people' && found.result.pages > 1);
    const tabs = q ? Object.entries(SEARCH_KINDS).map(([k, name]) => ({ k, name, n: count(k), more: more(k), on: k === type, href: link({ type: k === 'all' ? '' : k, page: '' }) }))
      .filter(t => t.k === 'all' || t.n || t.on) : [];
    if (found.offline) res.set('Cache-Control', 'private, no-store');
    const data = {
      feedOffline: found.offline,
      title: q ? `Search: ${q}` : 'Search', q, term, type, tabs, items, people, next,
      corrected: found.corrected || null, didYouMean: found.didYouMean || null,
      local: found.local, anime: found.anime, nothing: Boolean(q) && !found.all.length && !found.people.length
    };
    res.render({ page: 'site/_grid_page', 1: 'site/_search_results' }[req.query.partial] || 'site/search', data);
  } catch (e) { tmdbDown(res, e); }
});

// Suggestions under the search box while typing (JSON): the best few titles and people, from answers the
// search itself is about to ask for (so they share the cache), and the library, which answers at once
router.get('/search/suggest', async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 100);
  res.set('Cache-Control', 'private, max-age=120');
  if (q.length < 2) return res.json({ q, titles: [], people: [] });
  const on = tmdb.enabled();
  const [found, anime, local, tmdbPeople, libPeople] = await Promise.all([
    on ? within(900, tmdb.searchAll(q, 1)) : null,
    within(900, anilist.find(q, { perPage: on ? 12 : 24 })),
    search.libraryTitles(q, { skipLinked: on, limit: 6 }).catch(() => []),
    on ? within(900, tmdb.searchPeople(q)) : null,
    search.libraryPeople(q, 3).catch(() => [])
  ]);
  const titles = search.rank(q, { tmdb: found?.items || [], anime: anime?.items || [], local })
    .filter(c => search.matchTier(q, c.title, c.title_en, c.title_jp) > 0).slice(0, 7)
    .map(c => ({ title: c.title, href: c.href || `/t/${c.id}`, kind: c.kind, year: c.release_year || '', poster: c.poster_url ? c.poster_url.replace('/w342/', '/w92/') : null }));
  const people = [...(tmdbPeople || []), ...(anime?.people || []), ...libPeople]
    .filter(p => search.matchTier(q, p.name) >= 3).slice(0, 3)
    .map(p => ({ name: p.name, href: p.href, role: p.role, photo: p.photo }));
  res.json({ q, titles, people });
});

// Title suggestions while typing (JSON), used by "Add title" on Continue Watching and the lists
router.get('/suggest', async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 100);
  res.set('Cache-Control', 'private, max-age=300');
  if (q.length < 2) return res.json([]);
  const [found, anime] = await Promise.all([
    tmdb.enabled() ? tmdb.searchAll(q, 1).catch(e => { console.error('TMDB suggest failed:', e.message); return null; }) : null,
    within(1500, anilist.find(q, { perPage: 12 })) // the same query as the search page, so the two share a cached answer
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
async function widePicture(kind, id) {
  const item = (await loadTitle(kind, id))?.item;
  if (!item) return null;
  const art = kind === 'a' && tmdb.enabled() ? await within(1500, animeArt(item)) : null;
  return ((art || item).backdrop_url || '').replace('/t/p/w1280/', '/t/p/w780/') || null;
}
router.get('/preview/:media/:id', async (req, res) => {
  const kind = { movie: 'm', tv: 'tv', anime: 'a' }[req.params.media], { id } = req.params;
  if (!kind || !/^\d+$/.test(id) || (kind !== 'a' && !tmdb.enabled())) return res.status(404).json({ image: null });
  try {
    const image = await widePicture(kind, id);
    res.set('Cache-Control', 'private, max-age=21600');
    res.json({ image });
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
  const imdbId = typeof req.query.imdbId === 'string' && /^tt\d+$/i.test(req.query.imdbId.trim()) ? req.query.imdbId.trim() : '';
  const type = req.query.type === 'Series' || req.query.type === 'tv' ? 'Series' : 'Movie';
  const season = parseInt(req.query.season, 10) || 1;
  const episode = parseInt(req.query.episode, 10) || 1;
  const preferredQuality = typeof req.query.quality === 'string' ? req.query.quality.trim() : '';
  const audioLang = kariClient.cleanLangCode(req.query.audioLang);
  const subLang = kariClient.cleanLangCode(req.query.subLang);
  if (!title) return res.status(400).json({ error: 'Title is required' });
  try {
    const data = await providerResolver.getMediaStreams({
      title, year, tmdbId, imdbId, type, season, episode, preferredQuality,
      audioLang, subLang, all: req.query.all === '1'
    });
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
  const subLang = kariClient.cleanLangCode(req.query.subLang);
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
    const data = await providerResolver.getAnimeSources(anilistId, ep, audio, provider, { title, year, tmdbId, preferredQuality, subLang });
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

// External subtitles via Kari /api/subtitles (OpenSubtitles)
router.get('/api/subtitles', async (req, res) => {
  const rawMode = typeof req.query.mode === 'string' ? req.query.mode : (typeof req.query.type === 'string' ? req.query.type : '');
  const modeNorm = rawMode.trim().toLowerCase();
  const mode = modeNorm === 'anime' ? 'anime' : (modeNorm === 'tv' || modeNorm === 'series' ? 'tv' : 'movies');
  const title = typeof req.query.title === 'string' ? req.query.title.trim().slice(0, 180) : '';
  const tmdbId = typeof req.query.tmdbId === 'string' && /^\d+$/.test(req.query.tmdbId.trim()) ? req.query.tmdbId.trim() : '';
  const season = Math.max(1, parseInt(req.query.season, 10) || 1);
  const episode = Math.max(1, parseInt(req.query.episode, 10) || 1);
  const subLang = kariClient.cleanLangCode(req.query.subLang);
  const lang = kariClient.cleanLangCode(req.query.lang);
  const id = typeof req.query.id === 'string' ? req.query.id.trim().slice(0, 200) : '';
  const resolver = typeof req.query.resolver === 'string' ? req.query.resolver.trim().slice(0, 80) : '';
  try {
    const data = await providerResolver.getSubtitles({ mode, title, tmdbId, season, episode, lang, subLang, id, resolver });
    res.set('Cache-Control', 'private, max-age=300');
    res.json({
      configured: Boolean(data?.configured),
      lang: data?.lang || subLang || lang || 'en',
      subtitles: Array.isArray(data?.subtitles) ? data.subtitles : []
    });
  } catch (e) {
    console.error('Subtitles error:', e.message);
    res.json({ configured: false, lang: subLang || lang || 'en', subtitles: [] });
  }
});

// A player tells how much video it got through Kari, and hears whether it can go on like that
router.post('/api/kari/data', async (req, res) => {
  await kariData.add(req.body?.mb).catch(e => console.error('Kari data:', e.message));
  res.set('Cache-Control', 'no-store').json({ mode: await kariData.mode() });
});

// Admin-only provider health & circuit-breaker diagnostics
router.get('/api/providers/health', async (req, res) => {
  if (!req.session?.user || req.session.user.role !== 'admin') {
    return res.status(403).json({ error: 'Forbidden' });
  }
  try {
    const data = await providerResolver.getProviderHealth();
    await ranking.load();
    res.set('Cache-Control', 'no-store');
    res.json({ ...data, tiers: ranking.catalog(['artplayer', ...vidsrc.domains()]) });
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

// Lightweight HLS / subtitle proxy: adds Referer headers, decrypts FlixCloud manifests, works around CORS (services/hls-proxy.js)
router.get('/api/anime/proxy', createProxyHandler('/api/anime/proxy'));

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
        Object.assign(title, { seasons: x.seasons, cast: x.cast, crew: x.crew || [], facts: x.facts, initialEpisodes: x.initialEpisodes || null });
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
async function progressOf(profileId, path, t) {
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

// The parts of a title page around the title itself. Swaps in better pictures where there are any.
async function extrasOf(kind, path, t) {
  const { item } = t;
  const isAnime = Boolean(item.anilist_id);
  const [art, rank, animeId] = await Promise.all([
    !tmdb.enabled() ? null : within(1200, isAnime ? animeArt(item) : tmdb.attachLogos([item], 1100)),
    within(300, rankOf(kind, path)),
    t.isAnime ? within(2500, anilist.match(item.title, item.release_year)) : null
  ]);
  if (isAnime && art) Object.assign(item, { backdrop_url: art.backdrop_url, logo_url: art.logo_url || item.logo_url });
  return { rank, animeId };
}
const factsOf = t => t.facts || {
  genres: [{ name: t.item.genre }], status: t.item.status, networks: [],
  videos: t.item.trailer_key ? [{ key: t.item.trailer_key, name: 'Trailer', type: 'Trailer' }] : []
};
const isSaved = async (profileId, path, t) => Boolean(profileId && await db.get(
  'SELECT id FROM watchlists WHERE profile_id = ? AND ((media_type = ? AND media_id = ?) OR href = ?)',
  profileId, mediaTypeOf(t.item), String(t.item.anilist_id || (t.source ? t.item.tmdb_id : t.item.id)), path
));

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
  const [progress, { rank, animeId }, saved] = await Promise.all([
    progressOf(profileId, path, t).catch(() => null), extrasOf(kind, path, t), isSaved(profileId, path, t)
  ]);

  const player = playerFor(kind, t);
  const facts = factsOf(t);
  let eps = null;
  if (player?.isSeries) {
    const { key, epBase, anime, seasons } = player.cfg;
    const at = seasons.find(x => (isAnime ? progress?.e >= x.start && progress?.e < x.start + x.episodes : x.n === progress?.s)) || seasons[0];
    eps = {
      epBase, anime, seasons, season: at.n, watch: `/watch${path}`, art: item.backdrop_url || item.poster_url || '',
      key, watched: watchedKey(req, key),
      at: progress && { s: progress.s, e: progress.e, t: progress.t, d: progress.d },
      // Spoiler protection is one choice per profile, kept in the browser like the watched ticks
      spoilers: `cinebase.spoilers.${req.session.activeProfileId || 0}`,
      next: facts.next || null, runtime: item.duration_min || null,
      // Usually cached; when it isn't, the page comes first and the browser asks for the episodes itself
      list: anime ? await within(300, anilist.episodes(item.anilist_id, at.n)) : epBase ? await within(450, tmdb.season(item.tmdb_id, at.n)) : null
    };
  }
  const play = { href: vidsrc.watchHref(path, progress?.s, progress?.e), label: progress?.label || (item.type === 'Series' ? (isAnime ? 'Play episode 1' : 'Play S1 E1') : 'Play') };
  // Partway through: how long is left, and a way to start that film or episode again from the beginning.
  // The player resumes from the place this browser saved under posKey, so Start Over saves 0 there first (pages.js).
  if (player && progress?.t > 30) {
    if (progress.d > progress.t) play.left = Math.max(1, Math.round((progress.d - progress.t) / 60));
    const chunk = isAnime && player.cfg.seasons ? (player.cfg.seasons.find(x => progress.e >= x.start && progress.e < x.start + x.episodes) || player.cfg.seasons[0]).n : progress.s;
    play.restart = { href: play.href, posKey: `cinebase.pos.${player.cfg.key}${player.isSeries ? `.${chunk}.${progress.e}` : ''}`, d: progress.d || 0 };
  }
  // Library titles have names only: a director line and a cast line. Their cards search for the person.
  const names = s => String(s || '').split(',').map(x => x.trim()).filter(Boolean);
  const crew = t.crew?.length ? t.crew : names(item.director).map(name => ({ id: null, name, job: item.type === 'Series' ? 'Creator' : 'Director', photo: null }));
  const cast = t.cast?.length ? t.cast : names(item.cast_members).map(name => ({ id: null, name, character: '', photo: null, search: true }));
  res.render('site/detail', {
    title: item.title, item, eps, rank, mediaType: mediaTypeOf(item), saved, playable: Boolean(player),
    play, facts,
    // Where the score comes from: AniList, TMDB or what was entered for this library
    ratingSource: kind === 'a' ? 'AniList' : kind === 't' ? 'CineBase library' : 'TMDB',
    cast, castTitle: t.castTitle || 'Cast', crew, crewTitle: isAnime ? 'Staff' : 'Crew',
    related: t.related || [], similar: t.similar, source: t.source,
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
    progressOf(req.session.activeProfileId, path, t).catch(() => null),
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
      synopsis: String(t.item.synopsis || '').slice(0, 600), // the Apple TV look's Info panel
      runtime: Number(t.item.duration_min) || 0, // minutes (film, or the usual episode): short notice clips are refused
      start: asked ? { ...asked, ...(same && { t: progress.t, d: progress.d }) } : progress
    });
  }
  // Each server's tier and counts, so the picker is grouped from the start and the player knows what to try next
  let serverTiers = null, serverStats = null;
  if (player) {
    await ranking.load();
    const ids = ['artplayer', ...(isAnime ? ['vidy', 'pstream', ...(req.app.locals.animeServers || []).map(s => s.id)] : player.options.map(o => o.domain))];
    serverTiers = Object.fromEntries(ids.map(i => [i, ranking.tierOf(i)]));
    serverStats = ranking.statsFor(ids);
  }
  res.render('site/watch', { title: `Watch ${t.item.title}`, item: t.item, player, back: path, kariVideo: await kariData.mode(), serverTiers, serverStats });
});

// ---------- Server tiers (public/js/server-tiers.js, services/server-ranking.js) ----------
// Every server's tier, for Settings and the player
router.get('/api/providers/tiers', async (req, res) => {
  await ranking.load();
  // Anime servers are "Server 2" to "Server 11" in the player: "Anime server N" here, so they aren't taken for the film ones
  const anime = req.app.locals.animeServers || [];
  const names = Object.fromEntries(anime.map(s => [s.id, String(s.label || s.id).replace(/^Server\b/, 'Anime server')]));
  res.set('Cache-Control', 'private, no-store').json({
    admin: req.session.user?.role === 'admin',
    servers: ranking.catalog(['artplayer', ...vidsrc.domains(), ...anime.map(s => s.id)])
      .map(srv => (names[srv.id] && srv.name === srv.id ? { ...srv, name: names[srv.id] } : srv))
  });
});

// A viewer's player says whether a server played. 40 a quarter of an hour per account is plenty for real use.
const reportLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, limit: 40, standardHeaders: 'draft-8', legacyHeaders: false, keyGenerator: accountOrIp,
  handler: (req, res) => res.status(429).json({ error: 'Too many reports. Try again later.' })
});
router.post('/api/providers/report', reportLimiter, async (req, res) => {
  const id = typeof req.body?.id === 'string' ? req.body.id : '';
  const outcome = req.body?.outcome;
  if (!/^[a-z0-9._:-]{1,64}$/i.test(id) || !['ok', 'fail', 'report'].includes(outcome)) return res.status(400).json({ error: 'id and outcome (ok, fail or report) are needed' });
  try {
    const now = await ranking.report(id, outcome, Number(req.body.ms) || 0, accountOrIp(req));
    if (!now) return res.status(400).json({ error: 'Unknown server' });
    res.set('Cache-Control', 'no-store').json({ tier: now.tier });
  } catch (e) {
    console.error('Server report failed:', e.message);
    res.status(500).json({ error: 'Could not save the report' });
  }
});

// Admins pin a tier ('auto' removes the pin) or forget all reports
router.post('/api/admin/providers/tier', async (req, res) => {
  if (req.session.user?.role !== 'admin') return res.status(403).json({ error: 'Admins only' });
  try { res.json(await ranking.setOverride(req.body?.id, req.body?.tier)); }
  catch (e) { res.status(e.status || 500).json({ error: e.status ? e.message : 'Could not save the tier' }); }
});
router.post('/api/admin/providers/reset', async (req, res) => {
  if (req.session.user?.role !== 'admin') return res.status(403).json({ error: 'Admins only' });
  try {
    await ranking.reset({ overrides: req.body?.overrides === true });
    res.json({ reset: true });
  } catch (e) { res.status(500).json({ error: 'Could not reset' }); }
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
// Shared with the app API (routes/api-v1.js), so the apps and the pages always show the same thing
module.exports.data = {
  within, pageParam, loadTitle, playerFor, mediaTypeOf, progressOf, extrasOf, factsOf, isSaved, widePicture,
  animeHome, animeFilters, findAnime, ANIME_SORTS, findAll, surprise
};
