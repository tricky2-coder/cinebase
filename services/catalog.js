// Catalog data assembly shared by the web pages (routes/site.js renders it with EJS)
// and the JSON API (routes/api-v1.js). Nothing here touches req/res.
//
// Errors from TMDB / AniList are re-thrown with `err.source = 'tmdb' | 'anilist'` so callers
// can pick the right "service unavailable" message. Functions return null for "not found".
const db = require('../db');
const tmdb = require('./tmdb');
const anilist = require('./anilist');
const vidsrc = require('./vidsrc');
const anivexa = require('./anivexa');
const mediaStreams = require('./media-streams');

const CARD_COLS = 'id,title,type,genre,release_year,rating,poster_url,backdrop_url,trailer_key,tmdb_id,anilist_id,plex_rating_key';
const DISCOVER_SORTS = { popular: 'Most popular', rating: 'Top rated', newest: 'Newest' };
const ANIME_SORTS = { popular: 'Most popular', trending: 'Trending now', rating: 'Top rated', newest: 'Newest' };
// What /discover?type= can show. Anime comes from AniList (played via Vidy's /anime/{anilistId}/{episode}).
const DISCOVER_TYPES = {
  movie: { media: 'movie', label: 'Movies' },
  tv: { media: 'tv', label: 'Series' },
  anime: { anilist: 'series', label: 'Anime' },
  'anime-movie': { anilist: 'MOVIE', label: 'Anime Movies' }
};
// Genres that don't make useful categories
const SKIP_GENRES = new Set(['TV Movie', 'News', 'Talk', 'Reality', 'Soap']);

const pageParam = (v, max = 500) => Math.min(Math.max(1, parseInt(v, 10) || 1), max);
const withHref = rows => rows.map(r => ({ ...r, href: `/t/${r.id}` }));
const localCards = (sql, ...args) => db.all(sql, ...args);
const tag = source => e => { if (e && !e.source) e.source = source; throw e; };
const typeLabel = mediaType => (mediaType === 'movie' ? 'Movie' : mediaType === 'anime' ? 'Anime' : 'Series');

// ---------------------------------------------------------------- HOME

// Hero + catalogue rows that are the same for every viewer (safe to edge-cache)
async function getPublicHomeRows() {
  let hero = [];
  let rows = [];
  if (tmdb.enabled()) {
    const specs = [
      ['Trending This Week', null, () => tmdb.trending()],
      ['Popular Movies', '/discover?type=movie', () => tmdb.popular('movie')],
      ['Popular Series', '/discover?type=tv', () => tmdb.popular('tv')],
      ['Trending Anime', '/discover?type=anime&sort=trending', () => anilist.list({ sort: 'trending', format: 'series' })],
      ['Top Rated Movies', '/discover?type=movie&sort=rating', () => tmdb.topRated('movie')],
      ['Top Rated Series', '/discover?type=tv&sort=rating', () => tmdb.topRated('tv')],
      ['Action Movies', '/discover?type=movie&genre=28', () => tmdb.discover('movie', { genre: 28 })],
      ['Hindi Movies', '/discover?type=movie&language=hi', () => tmdb.discover('movie', { language: 'hi' })],
      ['Comedy Movies', '/discover?type=movie&genre=35', () => tmdb.discover('movie', { genre: 35 })],
      ['Anime Movies', '/discover?type=anime-movie', () => anilist.list({ format: 'MOVIE' })],
      ['Horror Movies', '/discover?type=movie&genre=27', () => tmdb.discover('movie', { genre: 27 })],
      ['Sci-Fi & Fantasy Series', '/discover?type=tv&genre=10765', () => tmdb.discover('tv', { genre: 10765 })],
      ['Romance Movies', '/discover?type=movie&genre=10749', () => tmdb.discover('movie', { genre: 10749 })],
      ['Crime Series', '/discover?type=tv&genre=80', () => tmdb.discover('tv', { genre: 80 })],
      ['Thriller Movies', '/discover?type=movie&genre=53', () => tmdb.discover('movie', { genre: 53 })],
      ['Korean Series', '/discover?type=tv&language=ko', () => tmdb.discover('tv', { language: 'ko' })],
      ['Documentaries', '/discover?type=movie&genre=99', () => tmdb.discover('movie', { genre: 99 })],
      ['Family Movies', '/discover?type=movie&genre=10751', () => tmdb.discover('movie', { genre: 10751 })]
    ];
    // One failing row shouldn't empty the whole home page
    const results = await Promise.allSettled(specs.map(([, , load]) => load()));
    results.forEach((r, i) => {
      if (r.status === 'fulfilled') rows.push({ name: specs[i][0], link: specs[i][1], items: r.value.items });
      else console.error(`TMDB row "${specs[i][0]}" failed:`, r.reason?.message);
    });
    if (results[0].status === 'fulfilled') hero = results[0].value.items.filter(i => i.backdrop_url).slice(0, 5);
  }

  if (rows.length) {
    // TMDB covers the big rows; show what's specific to this CineBase
    rows.push(
      { name: 'Your CineBase', link: '/browse?sort=new', items: await localCards(`SELECT ${CARD_COLS} FROM titles ORDER BY id DESC LIMIT 20`) },
      { name: 'On Your Plex', link: '/browse?source=plex', items: await localCards(`SELECT ${CARD_COLS} FROM titles WHERE plex_rating_key IS NOT NULL ORDER BY updated_at DESC LIMIT 20`) }
    );
  } else {
    const localHero = (await db.all('SELECT * FROM titles WHERE backdrop_url IS NOT NULL AND rating IS NOT NULL ORDER BY rating DESC LIMIT 5'));
    hero = withHref(localHero.length ? localHero : (await db.all('SELECT * FROM titles ORDER BY rating DESC LIMIT 5')));
    rows = [
      { name: 'Recently Added', link: '/browse?sort=new', items: await localCards(`SELECT ${CARD_COLS} FROM titles ORDER BY id DESC LIMIT 20`) },
      { name: 'Top Rated', link: '/browse?sort=rating', items: await localCards(`SELECT ${CARD_COLS} FROM titles WHERE rating IS NOT NULL ORDER BY rating DESC LIMIT 20`) },
      { name: 'On Your Plex', link: '/browse?source=plex', items: await localCards(`SELECT ${CARD_COLS} FROM titles WHERE plex_rating_key IS NOT NULL ORDER BY updated_at DESC LIMIT 20`) },
      { name: 'Movies', link: '/browse?type=Movie', items: await localCards(`SELECT ${CARD_COLS} FROM titles WHERE type='Movie' ORDER BY release_year DESC LIMIT 20`) },
      { name: 'Series', link: '/browse?type=Series', items: await localCards(`SELECT ${CARD_COLS} FROM titles WHERE type='Series' ORDER BY release_year DESC LIMIT 20`) }
    ];
    // Include live Anime from AniList (free public GraphQL, no API key required) for local anime browsing & testing
    try {
      const [trendingAnime, animeMovies] = await Promise.allSettled([
        anilist.list({ sort: 'trending', format: 'series' }),
        anilist.list({ format: 'MOVIE' })
      ]);
      if (trendingAnime.status === 'fulfilled' && trendingAnime.value?.items?.length) {
        rows.splice(1, 0, { name: 'Trending Anime', link: '/discover?type=anime&sort=trending', items: trendingAnime.value.items });
      }
      if (animeMovies.status === 'fulfilled' && animeMovies.value?.items?.length) {
        rows.push({ name: 'Anime Movies', link: '/discover?type=anime-movie', items: animeMovies.value.items });
      }
    } catch (e) {
      console.error('AniList local rows failed:', e.message);
    }
    const genres = (await db.all('SELECT genre, COUNT(*) c FROM titles GROUP BY genre HAVING c >= 2 ORDER BY c DESC LIMIT 6'));
    for (const g of genres) {
      rows.push({ name: g.genre, link: `/browse?genre=${encodeURIComponent(g.genre)}`, items: await localCards(`SELECT ${CARD_COLS} FROM titles WHERE genre = ? ORDER BY rating DESC LIMIT 20`, g.genre) });
    }
  }
  return { hero, rows };
}

function historyCard(h) {
  return {
    id: h.media_id,
    media_type: h.media_type,
    title: h.title,
    poster_url: h.poster_url,
    href: h.href,
    type: typeLabel(h.media_type),
    season: h.season,
    episode: h.episode,
    progress_seconds: h.progress_seconds,
    duration_seconds: h.duration_seconds,
    updated_at: h.updated_at
  };
}

function watchlistCard(w) {
  return {
    id: w.media_id,
    media_type: w.media_type,
    title: w.title,
    poster_url: w.poster_url,
    href: w.href,
    type: typeLabel(w.media_type),
    rating: w.rating,
    release_year: w.release_year
  };
}

// Per-profile rows shown above the public rows: Continue Watching, then My Watchlist.
// The web home cards don't show season/episode, so those are only included for API clients ({ detailed: true }).
async function getPersonalProfileRows(profileId, { detailed = false } = {}) {
  if (!profileId) return [];
  const [historyRows, watchlistRows] = await Promise.all([
    db.all('SELECT * FROM watch_history WHERE profile_id = ? ORDER BY updated_at DESC LIMIT 20', profileId),
    db.all('SELECT * FROM watchlists WHERE profile_id = ? ORDER BY id DESC LIMIT 20', profileId)
  ]);
  const toHistory = detailed ? historyCard : h => {
    const { season, episode, updated_at, ...card } = historyCard(h);
    return card;
  };
  const rows = [];
  if (historyRows.length) rows.push({ name: 'Continue Watching', link: '/history', items: historyRows.map(toHistory) });
  if (watchlistRows.length) rows.push({ name: 'My Watchlist', link: '/watchlist', items: watchlistRows.map(watchlistCard) });
  return rows;
}

// ---------------------------------------------------------------- DISCOVER / CATEGORIES

// Returns the discover view model, or null when the TMDB catalogue is unavailable (web falls back to /browse)
async function getDiscoverCatalog(query = {}) {
  const type = DISCOVER_TYPES[query.type] ? query.type : 'movie';
  const { media, label, keywords, anilist: aniFormat } = DISCOVER_TYPES[type];
  if (aniFormat) return animeDiscover(query, type, label, aniFormat);
  if (!tmdb.enabled()) return null;
  try {
    const genres = (await tmdb.genreList(media)).filter(g => !SKIP_GENRES.has(g.name));
    const genre = genres.find(g => String(g.id) === query.genre);
    const year = /^\d{4}$/.test(query.year || '') ? query.year : '';
    const language = tmdb.LANGS[query.language] ? query.language : '';
    const sort = DISCOVER_SORTS[query.sort] ? query.sort : 'popular';
    const result = await tmdb.discover(media, { genre: genre?.id, year, language, sort, keywords, page: pageParam(query.page) });

    const heading = [genre?.name, language && tmdb.LANGS[language], label].filter(Boolean).join(' ') + (year ? ` (${year})` : '');
    const qs = new URLSearchParams({ type, ...(genre && { genre: genre.id }), ...(language && { language }), ...(year && { year }), sort });
    // Category chips keep the other filters and start again at page 1
    const chipQs = new URLSearchParams({ type, ...(language && { language }), ...(year && { year }), ...(sort !== 'popular' && { sort }) }).toString();
    return {
      heading, isSearch: false, local: [], anime: [], ...result,
      type, types: DISCOVER_TYPES, media, genres, genre: genre ? String(genre.id) : '', year, language, sort,
      sorts: DISCOVER_SORTS, languages: tmdb.LANGS, qs: qs.toString(), chipQs
    };
  } catch (e) { return tag('tmdb')(e); }
}

async function animeDiscover(query, type, label, format) {
  const genre = anilist.GENRES.includes(query.genre) ? query.genre : '';
  const year = /^\d{4}$/.test(query.year || '') ? query.year : '';
  const sort = ANIME_SORTS[query.sort] ? query.sort : 'popular';
  try {
    const result = await anilist.list({ sort, genre, format, year, page: pageParam(query.page) });
    const heading = [genre, label].filter(Boolean).join(' ') + (year ? ` (${year})` : '');
    const qs = new URLSearchParams({ type, ...(genre && { genre }), ...(year && { year }), sort });
    const chipQs = new URLSearchParams({ type, ...(year && { year }), ...(sort !== 'popular' && { sort }) }).toString();
    return {
      heading, isSearch: false, local: [], anime: [], ...result,
      type, types: DISCOVER_TYPES, media: 'anime', genres: anilist.GENRES.map(g => ({ id: g, name: g })), genre, year,
      language: '', languages: null, sort, sorts: ANIME_SORTS, qs: qs.toString(), chipQs
    };
  } catch (e) { return tag('anilist')(e); }
}

// Every genre for movies, series and anime, plus languages. null when TMDB is off.
async function getCategories() {
  if (!tmdb.enabled()) return null;
  try {
    const [movie, tv] = await Promise.all([tmdb.genreList('movie'), tmdb.genreList('tv')]);
    const keep = list => list.filter(g => !SKIP_GENRES.has(g.name));
    return [
      { name: 'Movies', all: '/discover?type=movie', items: keep(movie).map(g => ({ id: g.id, name: g.name, href: `/discover?type=movie&genre=${g.id}` })) },
      { name: 'Series', all: '/discover?type=tv', items: keep(tv).map(g => ({ id: g.id, name: g.name, href: `/discover?type=tv&genre=${g.id}` })) },
      { name: 'Anime', all: '/discover?type=anime', items: [
        { id: 7, name: 'Anime Movies', href: '/discover?type=anime-movie' },
        ...anilist.GENRES.map((g, i) => ({ id: 13 * (i + 3), name: g, href: `/discover?type=anime&genre=${encodeURIComponent(g)}` }))
      ] },
      { name: 'Movies by language', all: null, items: Object.entries(tmdb.LANGS).map(([code, name], i) => ({ id: 31 * (i + 1), name, href: `/discover?type=movie&language=${code}` })) }
    ];
  } catch (e) { return tag('tmdb')(e); }
}

// ---------------------------------------------------------------- SEARCH

// Your CineBase titles first, then all of TMDB and AniList
async function searchCatalog(q, rawPage) {
  q = String(q || '').trim();
  const page = pageParam(rawPage);
  const like = `%${q}%`;
  const searchLocal = () => (page === 1
    ? localCards(`SELECT ${CARD_COLS} FROM titles WHERE title LIKE ? OR director LIKE ? OR cast_members LIKE ? ORDER BY rating DESC LIMIT 24`, like, like, like)
    : Promise.resolve([]));
  const base = { heading: `Results for "${q}"`, isSearch: true, q, qs: new URLSearchParams({ q }).toString() };

  if (!tmdb.enabled()) {
    // When TMDB is not enabled (local development without TMDB key), search local titles + live AniList
    const local = await searchLocal();
    const animeRes = await anilist.list({ search: q, perPage: 24, page }).catch(() => ({ items: [], page: 1, pages: 1, total: 0 }));
    return {
      ...base, local, anime: animeRes.items || [],
      items: [], page: animeRes.page || 1, pages: animeRes.pages || 1, total: (local.length + (animeRes.total || 0))
    };
  }
  try {
    const animePromise = page === 1
      ? Promise.race([
          anilist.list({ search: q, perPage: 12 }),
          new Promise(resolve => setTimeout(() => resolve({ items: [] }), 2000))
        ]).catch(() => ({ items: [] }))
      : Promise.resolve({ items: [] });
    const [result, animeRes] = await Promise.all([tmdb.searchAll(q, page), animePromise]);
    const local = await searchLocal();
    return { ...base, local, anime: animeRes.items, ...result };
  } catch (e) { return tag('tmdb')(e); }
}

// Live search suggestions. Throws (source 'tmdb') when TMDB fails.
async function suggest(q) {
  q = String(q || '').trim();
  if (q.length < 2) return [];
  if (!tmdb.enabled()) {
    try {
      const list = await anilist.list({ search: q, perPage: 6 });
      return (list.items || []).map(i => ({ title: i.title, year: i.release_year, type: i.type, poster: i.poster_url, href: `${i.href}#watch` }));
    } catch { return []; }
  }
  try {
    const { items } = await tmdb.searchAll(q.slice(0, 100), 1);
    return items.slice(0, 8).map(i => ({
      title: i.title,
      year: i.release_year,
      type: i.type,
      poster: i.poster_url ? i.poster_url.replace('/w342/', '/w92/') : null,
      href: `${i.href}#watch`
    }));
  } catch (e) { return tag('tmdb')(e); }
}

// ---------------------------------------------------------------- TITLE DETAIL

// source: 'movie' | 'tv' (TMDB id), 'anime' (AniList id), 'local' (CineBase titles.id).
// Returns { item, player, similar, cast, castTitle?, related?, animeHref?, source } or null if not found.
async function getTitleDetail(source, id) {
  id = String(id || '');
  if (source === 'anime') {
    if (!/^\d+$/.test(id)) return null;
    let data;
    try { data = await anilist.titlePage(id); }
    catch (e) { if (e.status === 404) return null; return tag('anilist')(e); }
    const player = vidsrc.player(data.item, { seasons: data.seasons, initialEpisodes: data.initialEpisodes });
    return {
      item: data.item, player, similar: data.similar, cast: data.cast, castTitle: 'Characters',
      related: data.related, source: { media: 'anime', localId: null }
    };
  }

  if (source === 'local') {
    const item = (await db.get('SELECT * FROM titles WHERE id = ?', id));
    if (!item) return null;
    const similar = (await db.all(`SELECT ${CARD_COLS} FROM titles WHERE genre = ? AND id != ? ORDER BY rating DESC LIMIT 12`, item.genre, item.id));
    // Titles linked to AniList or TMDB get the cast row and, for series, the full season/episode picker
    let seasons = null, cast = [], initialEpisodes = null;
    if (item.anilist_id) {
      try {
        const extra = await anilist.titlePage(item.anilist_id);
        seasons = extra.seasons;
        cast = extra.cast;
        initialEpisodes = extra.initialEpisodes;
        if (!item.poster_url && extra.item.poster_url) item.poster_url = extra.item.poster_url;
        if (!item.backdrop_url && extra.item.backdrop_url) item.backdrop_url = extra.item.backdrop_url;
        if (!item.episode_count && extra.item.episode_count) item.episode_count = extra.item.episode_count;
      } catch (e) { console.error('AniList extras failed:', e.message); }
    } else if (item.tmdb_id && tmdb.enabled()) {
      try {
        const extra = await tmdb.titlePage(item.type === 'Series' ? 'tv' : 'movie', item.tmdb_id);
        seasons = extra.seasons;
        cast = extra.cast;
      } catch (e) { console.error('TMDB extras failed:', e.message); }
    }
    const player = vidsrc.player(item, { seasons, tvId: item.anilist_id ? null : (seasons ? item.tmdb_id : null), initialEpisodes });
    return { item, player, similar, cast, source: null };
  }

  if (source === 'movie' || source === 'tv') {
    const media = source;
    if (!tmdb.enabled() || !/^\d+$/.test(id)) return null;
    let data;
    try { data = await tmdb.titlePage(media, id); }
    catch (e) { if (e.status === 404) return null; return tag('tmdb')(e); }
    const t = data.item;
    // Same title already in CineBase? Link it (Plex button, admin shortcut)
    const local = (await db.get('SELECT id, plex_rating_key FROM titles WHERE tmdb_id = ? AND type = ?', t.tmdb_id, t.type))
      || (t.imdb_id ? (await db.get('SELECT id, plex_rating_key FROM titles WHERE imdb_id = ?', t.imdb_id)) : null);
    const blank = v => (v === '' ? null : v);
    const item = {
      ...t,
      id: local?.id ?? t.tmdb_id,
      imdb_id: blank(t.imdb_id),
      rating: blank(t.rating),
      seasons: blank(t.seasons),
      duration_min: blank(t.duration_min),
      plex_rating_key: local?.plex_rating_key || null
    };
    const player = vidsrc.player(item, { seasons: data.seasons, tvId: media === 'tv' ? t.tmdb_id : null });
    let animeHref = null;
    if (data.isAnime) {
      try { const aid = await anilist.match(t.title, t.release_year); if (aid) animeHref = `/a/${aid}#watch`; }
      catch (e) { console.error('AniList match failed:', e.message); }
    }
    return {
      item, player, similar: data.similar, cast: data.cast, animeHref,
      source: { media, tmdbId: t.tmdb_id, localId: local?.id || null }
    };
  }
  return null;
}

// Flat, client-agnostic list of playback choices in priority order (Vidy -> Server 1 -> Direct Auto -> others).
// 'embed' options are iframe/WebView players; 'direct' means "ask /api/v1/streams/* for an HLS/MP4 URL".
function playerOptions(player) {
  if (!player) return [];
  const fill = (tpl, id) => tpl.replace('{id}', encodeURIComponent(id));
  return (player.options || []).map(o => {
    if (o.domain === 'artplayer') return { key: 'direct', label: 'Direct (Auto)', kind: 'direct', id: o.id };
    return {
      key: o.domain,
      label: o.label,
      kind: 'embed',
      id: o.id,
      // {s} season, {e} episode placeholders stay for the client to fill in
      urlTemplate: `https://${o.domain}${fill(o.path || '', o.id)}`,
      startParam: o.startParam || null
    };
  }).concat(player.isAnime ? [{ key: 'direct', label: 'Direct (Auto)', kind: 'direct', id: player.cfg?.id || null }] : []);
}

// ---------------------------------------------------------------- EPISODES / PEOPLE

async function getSeasonEpisodes(tvId, season) {
  if (!tmdb.enabled() || !/^\d+$/.test(String(tvId)) || !/^\d+$/.test(String(season))) return null;
  try { return await tmdb.season(tvId, season); }
  catch (e) { if (e.status === 404) return null; return tag('tmdb')(e); }
}

async function getAnimeEpisodes(id, chunk) {
  if (!/^\d+$/.test(String(id)) || !/^\d+$/.test(String(chunk)) || String(chunk) === '0') return null;
  try { return await anilist.episodes(id, Number(chunk)); }
  catch (e) { if (e.status === 404) return null; return tag('anilist')(e); }
}

// source: 'tmdb' | 'anime'. Returns the person page data or null if not found.
async function getPersonDetail(source, id) {
  id = String(id || '');
  if (!/^\d+$/.test(id)) return null;
  if (source === 'anime') {
    try { return await anilist.staffPage(id); }
    catch (e) { if (e.status === 404) return null; return tag('anilist')(e); }
  }
  if (source === 'tmdb') {
    if (!tmdb.enabled()) return null;
    try { return await tmdb.personPage(id); }
    catch (e) { if (e.status === 404) return null; return tag('tmdb')(e); }
  }
  return null;
}

// ---------------------------------------------------------------- DIRECT STREAMS

const str = v => (typeof v === 'string' ? v.trim() : '');
const badRequest = msg => Object.assign(new Error(msg), { status: 400 });

// Movie/series direct sources (Stremio-compatible addons). Throws status 400 on bad input.
async function getMediaStreams(query = {}) {
  const title = str(query.title);
  if (!title) throw badRequest('Title is required');
  const type = query.type === 'Series' || query.type === 'tv' ? 'Series' : 'Movie';
  const season = parseInt(query.season, 10) || 1;
  const episode = parseInt(query.episode, 10) || 1;
  const params = { title, year: str(query.year), tmdbId: str(query.tmdbId), type, season, episode };
  const kari = await require('./kari-tv').media(params, query).catch(() => null);
  return kari || mediaStreams.getMediaStreams(params);
}

// Anime direct sources (Anivexa servers). Throws status 400 on bad input.
async function getAnimeStreams(anilistId, ep, query = {}) {
  anilistId = String(anilistId || '');
  ep = String(ep || '');
  if (!/^\d+$/.test(anilistId) || !/^\d+$/.test(ep)) throw badRequest('Invalid anime ID or episode number');
  const audio = query.audio === 'dub' ? 'dub' : 'sub';
  const provider = typeof query.provider === 'string' ? query.provider : null;
  let title = str(query.title);
  let year = str(query.year);
  if (!title) {
    try {
      const info = await anilist.titlePage(anilistId);
      title = info?.item?.title || '';
      year = year || String(info?.item?.release_year || '');
    } catch {}
  }
  return anivexa.getWatchSources(anilistId, ep, audio, provider, { title, year, tmdbId: str(query.tmdbId) });
}

async function isPersonFollowed(profileId, source, id) {
  if (!profileId) return false;
  try {
    const row = await db.get('SELECT id FROM followed_people WHERE profile_id = ? AND source = ? AND person_id = ?', profileId, source, String(id));
    return Boolean(row);
  } catch { return false; }
}

module.exports = {
  CARD_COLS, DISCOVER_TYPES, DISCOVER_SORTS, ANIME_SORTS, SKIP_GENRES,
  pageParam, withHref, historyCard, watchlistCard,
  getPublicHomeRows, getPersonalProfileRows,
  getDiscoverCatalog, getCategories,
  searchCatalog, suggest,
  getTitleDetail, playerOptions,
  getSeasonEpisodes, getAnimeEpisodes,
  getPersonDetail, isPersonFollowed,
  getMediaStreams, getAnimeStreams
};
