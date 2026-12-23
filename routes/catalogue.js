// Home, Movies, Series and Calendar pages, plus the row fragments they load as you scroll.
const express = require('express');
const db = require('../db');
const plex = require('../services/plex');
const tmdb = require('../services/tmdb');
const anilist = require('../services/anilist');
const providers = require('../services/provider-resolver');
const recommend = require('../services/recommend');

const router = express.Router();
const CARD_COLS = 'id,title,type,genre,release_year,rating,poster_url,backdrop_url,trailer_key,tmdb_id,anilist_id,plex_rating_key';
const DAY_MS = 24 * 60 * 60 * 1000;
const SKIP_GENRES = new Set(['TV Movie', 'News', 'Talk', 'Soap']);

// The promise's value, or null if it fails or takes longer than `ms`
const within = (ms, p) => Promise.race([
  Promise.resolve(p).catch(e => { console.error('Row failed:', e.message); return null; }),
  new Promise(r => setTimeout(r, ms, null))
]);
const render = (req, res, view, data) => new Promise((ok, fail) =>
  req.app.render(view, { ...req.app.locals, ...res.locals, ...data }, (e, html) => (e ? fail(e) : ok(html))));
const anime = opts => () => anilist.list(opts);
const themed = (media, slug, opts = {}) => async () => {
  const f = await tmdb.themeFilter(tmdb.themeOf(media, slug));
  return f ? tmdb.discover(media, { ...f, ...opts }) : { items: [] };
};

// ---------- Home rows ----------
const HOME_ROWS = {
  'movies': ['Trending Movies', '/movies', () => tmdb.trendingOf('movie')],
  'shows': ['Trending Shows', '/series', () => tmdb.trendingOf('tv')],
  'cinema': ['In Cinemas Now', '/movies?sort=now', () => tmdb.discover('movie', { sort: 'now' })],
  'anime': ['Trending Anime', '/anime', anime({ sort: 'trending', format: 'series' })],
  'hidden': ['Hidden Gems', '/movies?sort=hidden', () => tmdb.discover('movie', { sort: 'hidden' })],
  'top-movies': ['Top Rated Movies', '/movies?sort=rating', () => tmdb.topRated('movie')],
  'top-shows': ['Top Rated Shows', '/series?sort=rating', () => tmdb.topRated('tv')],
  'true-story': ['Based on a True Story', '/movies?theme=true-story', themed('movie', 'true-story')],
  'action': ['Action Movies', '/movies?genre=28', () => tmdb.discover('movie', { genre: 28 })],
  'hindi': ['Hindi Movies', '/movies?language=hi', () => tmdb.discover('movie', { language: 'hi' })],
  'whodunit': ['Whodunits', '/movies?theme=whodunit', themed('movie', 'whodunit')],
  'comedy': ['Comedy Movies', '/movies?genre=35', () => tmdb.discover('movie', { genre: 35 })],
  'scifi': ['Sci-Fi & Fantasy Shows', '/series?genre=10765', () => tmdb.discover('tv', { genre: 10765 })],
  'horror': ['Horror Movies', '/movies?genre=27', () => tmdb.discover('movie', { genre: 27 })],
  'korean': ['Korean Shows', '/series?language=ko', () => tmdb.discover('tv', { language: 'ko' })],
  'heist': ['Heist Movies', '/movies?theme=heist', themed('movie', 'heist')],
  'romance': ['Romance Movies', '/movies?genre=10749', () => tmdb.discover('movie', { genre: 10749 })],
  'crime': ['Crime Shows', '/series?genre=80', () => tmdb.discover('tv', { genre: 80 })],
  'time-travel': ['Time Travel', '/movies?theme=time-travel', themed('movie', 'time-travel')],
  'thriller': ['Thriller Movies', '/movies?genre=53', () => tmdb.discover('movie', { genre: 53 })],
  'anime-movies': ['Anime Movies', '/anime/browse?format=MOVIE', anime({ format: 'MOVIE' })],
  'documentaries': ['Documentaries', '/movies?genre=99', () => tmdb.discover('movie', { genre: 99 })],
  'family': ['Family Movies', '/movies?genre=10751', () => tmdb.discover('movie', { genre: 10751 })],
  // Not on Home by default: the Calendar page and the Christmas look use these
  'upcoming': ['Coming Soon to Cinemas', '/movies?sort=upcoming', () => tmdb.discover('movie', { sort: 'upcoming' })],
  'christmas': ['Christmas Movies', '/movies?theme=christmas', themed('movie', 'christmas')]
};
const HOME_ORDER = ['movies', 'shows', 'prov:movie', 'prov:tv', 'cinema', 'anime', 'hidden', 'top-movies', 'top-shows', 'true-story',
  'action', 'hindi', 'whodunit', 'comedy', 'scifi', 'horror', 'korean', 'heist', 'romance', 'crime', 'time-travel', 'thriller',
  'anime-movies', 'documentaries', 'family'];
const PROVIDER_ROW = ['8', '15', '337', '9', '1899', '350', '2303', '386'];

// What the "Movies on Netflix" switcher needs for one row
function providerRow(media, id = '8') {
  const list = PROVIDER_ROW.map(p => tmdb.STREAM_PROVIDERS.find(x => x.id === p));
  const current = list.find(p => p.id === id) || list[0];
  const base = media === 'tv' ? '/series' : '/movies';
  return {
    prefix: media === 'tv' ? 'Shows on' : 'Movies on',
    label: current.name,
    link: `${base}?provider=${current.id}`,
    options: list.map(p => ({ label: p.name, icon: p.logo, key: `items:prov:${media}:${p.id}`, href: `${base}?provider=${p.id}`, on: p === current })),
    load: () => tmdb.discover(media, { provider: current.id }).then(r => r.items)
  };
}

// Who the rows are for. A profile's history is read once per request, however many rows need it.
const viewer = ({ profileId, profileName, christmas }) => {
  let seeds;
  return { profileName, christmas, seeds: () => (seeds ||= recommend.seeds(profileId)) };
};
const viewerOf = (req, res) => (res.locals._viewer ||= viewer({
  profileId: req.session.activeProfileId, profileName: req.session.activeProfile?.name, christmas: res.locals.christmas
}));

// A row key -> its data, for the pages here and for the apps (routes/api-v1.js):
//   { row } a heading with cards · { cards } just the cards (a row's menu) · { tiles, base } themes · {} nothing to show · null unknown key
async function rowData(who, key) {
  const [kind, a] = key.split(':');
  const row = data => (data.items.length ? { row: data } : {});
  const cards = items => ({ cards: items });

  if (key.startsWith('items:')) {
    const [, what, media, id] = key.split(':');
    if (!/^\d+$/.test(id || '')) return null;
    if (what === 'prov' && ['movie', 'tv'].includes(media) && PROVIDER_ROW.includes(id)) {
      return cards(await providerRow(media, id).load());
    }
    if (what === 'because' && ['movie', 'tv', 'anime'].includes(media)) {
      const s = await who.seeds();
      return cards((await recommend.similarTo({ media, id: Number(id) })).filter(c => !s.known.has(recommend.cardKey(c))));
    }
    return null;
  }
  if (kind === 'home' && HOME_ROWS[a]) {
    const [name, link, load] = HOME_ROWS[a];
    return row({ name, link, items: (await load()).items });
  }
  if (kind === 'prov' && ['movie', 'tv'].includes(a)) {
    const p = providerRow(a);
    return row({ ...p, items: await p.load() });
  }
  if (kind === 'because') {
    const s = await who.seeds();
    // The latest title that has recommendations leads; the rest are in the menu
    for (const seed of s.list.slice(0, 3)) {
      const items = (await recommend.similarTo(seed)).filter(c => !s.known.has(recommend.cardKey(c)));
      if (items.length < 4) continue;
      return row({
        prefix: `Because you ${s.verb}`, label: seed.title, items,
        options: s.list.slice(0, 8).map(x => ({ label: x.title, key: `items:because:${x.media}:${x.id}`, on: x === seed }))
      });
    }
    return {};
  }
  if (kind === 'picks') {
    const items = await recommend.topPicks(await who.seeds());
    return items.length >= 6 ? row({ name: `Top Picks for ${who.profileName || 'You'}`, items }) : {};
  }
  if (kind === 'themes' && tmdb.THEMES[a]) {
    let tiles = await tmdb.themeTiles(a);
    if (!who.christmas) tiles = tiles.filter(t => t.slug !== 'christmas');
    return tiles.length ? { tiles, base: a === 'tv' ? '/series' : '/movies' } : {};
  }
  return null;
}

// The same as HTML ('' when there is nothing to show, null for an unknown key)
async function rowHtml(req, res, key) {
  const d = await rowData(viewerOf(req, res), key);
  if (!d) return null;
  if (d.cards) return render(req, res, 'site/_cards', { items: d.cards });
  if (d.tiles) return render(req, res, 'site/_themes', d);
  return d.row ? render(req, res, 'site/_row', { r: d.row }) : '';
}

// GET /rows?keys=home:action,home:hindi -> { "home:action": "<section…>", … }
router.get('/rows', async (req, res) => {
  const keys = [...new Set(String(req.query.keys || '').split(',').filter(Boolean))].slice(0, 12);
  const html = await Promise.allSettled(keys.map(k => rowHtml(req, res, k)));
  const out = {};
  let failed = false;
  keys.forEach((k, i) => {
    if (html[i].status === 'fulfilled') out[k] = html[i].value ?? '';
    else { failed = true; console.error(`Row "${k}" failed:`, html[i].reason?.message); } // left out: the page offers a retry
  });
  res.set('Cache-Control', failed ? 'no-store' : 'private, max-age=60');
  res.json(out);
});

// ---------- Home ----------
const historyCard = h => ({
  id: h.media_id, title: h.title, poster_url: h.poster_url, href: h.href, season: h.season, episode: h.episode,
  type: h.media_type === 'movie' ? 'Movie' : (h.media_type === 'anime' ? 'Anime' : 'Series'),
  progress_seconds: h.progress_seconds, duration_seconds: h.duration_seconds
});
const savedCard = w => ({
  id: w.media_id, title: w.title, poster_url: w.poster_url, href: w.href, rating: w.rating, release_year: w.release_year,
  type: w.media_type === 'movie' ? 'Movie' : (w.media_type === 'anime' ? 'Anime' : 'Series')
});

async function personalRows(profileId) {
  if (!profileId) return [];
  try {
    const [history, saved] = await Promise.all([
      db.all('SELECT * FROM watch_history WHERE profile_id = ? ORDER BY updated_at DESC LIMIT 20', profileId),
      db.all('SELECT * FROM watchlists WHERE profile_id = ? ORDER BY id DESC LIMIT 20', profileId)
    ]);
    return [
      { name: 'Continue Watching', link: '/history', items: history.map(historyCard) },
      { name: 'My List', link: '/watchlist', items: saved.map(savedCard) }
    ].filter(r => r.items.length);
  } catch (e) {
    console.error('Error fetching profile rows for home:', e.message);
    return [];
  }
}

const heroOf = async list => {
  const hero = list.filter(i => i.backdrop_url).slice(0, 7).map(i => ({ ...i }));
  await tmdb.attachLogos(hero, 900);
  return hero;
};

// The rows of Home from top to bottom
const homeKeys = christmas => [
  ...(christmas ? ['home:christmas'] : []), 'because', 'picks', ...HOME_ORDER.map(k => (k.startsWith('prov:') ? k : `home:${k}`))
];

router.get('/', async (req, res, next) => {
  providers.wakeUp();
  try {
    if (!tmdb.enabled()) return await localHome(req, res);
    const keys = homeKeys(res.locals.christmas);
    const [today, week, personal, ...early] = await Promise.all([
      tmdb.trendingToday().catch(() => null),
      tmdb.trending().catch(() => null),
      personalRows(req.session.activeProfileId),
      // Rows near the top come with the page when they're quick; anything else loads on scroll
      ...keys.slice(0, 5).map(k => within(450, rowHtml(req, res, k)))
    ]);
    const top = (today?.items || week?.items || []).slice(0, 10);
    const hero = await heroOf(today?.items || week?.items || []);
    res.render('site/home', {
      title: 'Home', hero, top10: top, providers: tmdb.PROVIDERS, personal,
      rows: keys.map((key, i) => ({ key, html: early[i] ?? null })),
      offline: !today && !week
    });
  } catch (e) { next(e); }
});

// No TMDB key: titles from the database plus AniList
async function localRows(profileId) {
  const cards = (where, order, ...a) => db.all(`SELECT ${CARD_COLS} FROM titles ${where} ORDER BY ${order} LIMIT 20`, ...a);
  const [personal, top, movies, series, plexed, trending, films] = await Promise.all([
    personalRows(profileId),
    db.all('SELECT * FROM titles ORDER BY rating DESC LIMIT 20'),
    cards("WHERE type='Movie'", 'release_year DESC'),
    cards("WHERE type='Series'", 'release_year DESC'),
    plex.enabled() ? cards('WHERE plex_rating_key IS NOT NULL', 'updated_at DESC') : [],
    within(4000, anilist.list({ sort: 'trending', format: 'series' })),
    within(4000, anilist.list({ format: 'MOVIE' }))
  ]);
  const rows = [
    { name: 'Movies', link: '/movies', items: movies },
    { name: 'Shows', link: '/series', items: series },
    { name: 'Trending Anime', link: '/anime', items: trending?.items || [] },
    { name: 'Anime Movies', link: '/anime/browse?format=MOVIE', items: films?.items || [] },
    { name: 'On Your Plex', link: '/browse?source=plex', items: plexed }
  ].filter(r => r.items.length);
  return { personal, rows, hero: top.slice(0, 5).map(t => ({ ...t, href: `/t/${t.id}` })), top10: top.slice(0, 10) };
}
async function localHome(req, res) {
  const { rows, ...data } = await localRows(req.session.activeProfileId);
  res.render('site/home', {
    title: 'Home', ...data, providers: [],
    rows: await Promise.all(rows.map(async r => ({ key: r.name, html: await render(req, res, 'site/_row', { r }) }))),
    offline: false
  });
}

// ---------- Movies / Series ----------
const SORTS = {
  movie: { popular: 'Popular', rating: 'Top Rated', hidden: 'Hidden Gems', newest: 'Newest', now: 'Now Playing', upcoming: 'Upcoming' },
  tv: { popular: 'Popular', rating: 'Top Rated', hidden: 'Hidden Gems', newest: 'Newest', now: 'Airing Now', upcoming: 'Upcoming' }
};
const LENGTHS = {
  movie: { short: ['Under 90 min', null, 90], medium: ['90–120 min', 90, 120], long: ['Over 2 hours', 120, null] },
  tv: { short: ['Under 30 min', null, 30], medium: ['30–50 min', 30, 50], long: ['Over 50 min', 50, null] }
};
const CERTS = ['G', 'PG', 'PG-13', 'R', 'NC-17'];
const MIN_YEAR = 1950;

// The filters in a request, checked: anything unknown is left out
async function filtersOf(media, q) {
  const maxYear = new Date().getFullYear() + 1;
  const yearOf = v => (/^\d{4}$/.test(v || '') && +v >= 1900 && +v <= maxYear + 5 ? +v : null);
  const genres = (await tmdb.genreList(media)).filter(g => !SKIP_GENRES.has(g.name));
  const f = {
    sort: SORTS[media][q.sort] ? q.sort : 'popular',
    genre: genres.find(g => String(g.id) === q.genre) || null,
    theme: tmdb.themeOf(media, q.theme),
    year: yearOf(q.year),
    from: yearOf(q.from), to: yearOf(q.to),
    rating: ['6', '7', '8'].includes(q.rating) ? q.rating : '',
    provider: tmdb.STREAM_PROVIDERS.find(p => p.id === q.provider) || null,
    language: tmdb.LANGS[q.language] ? q.language : '',
    cert: media === 'movie' && CERTS.includes(q.cert) ? q.cert : '',
    length: LENGTHS[media][q.length] ? q.length : ''
  };
  if (f.from && f.from <= MIN_YEAR) f.from = null; // the slider's ends mean "no limit"
  if (f.to && f.to >= maxYear) f.to = null;
  if (f.from && f.to && f.from > f.to) [f.from, f.to] = [f.to, f.from];
  if (f.year) { f.from = null; f.to = null; }
  return { f, genres, maxYear };
}

// One page of titles for those filters
async function findTitles(media, f, page) {
  const themeOpts = f.theme ? await tmdb.themeFilter(f.theme) : null;
  const [, runtimeMin, runtimeMax] = f.length ? LENGTHS[media][f.length] : [];
  return tmdb.discover(media, {
    ...themeOpts,
    genre: [themeOpts?.genre, f.genre?.id].filter(Boolean).join(',') || undefined,
    sort: f.sort, year: f.year, yearFrom: f.from, yearTo: f.to, language: f.language, provider: f.provider?.id,
    minRating: f.rating, cert: f.cert, runtimeMin, runtimeMax, page
  });
}
const pageOf = v => Math.min(Math.max(1, parseInt(v, 10) || 1), 500);

async function browse(req, res, media) {
  const q = req.query;
  const base = media === 'tv' ? '/series' : '/movies';
  const noun = media === 'tv' ? 'Shows' : 'Movies';
  if (!tmdb.enabled()) return localBrowse(req, res, media, noun);

  try {
    const { f, genres, maxYear } = await filtersOf(media, q);
    const params = {
      sort: f.sort === 'popular' ? '' : f.sort, theme: f.theme?.slug, genre: f.genre?.id, year: f.year, from: f.from, to: f.to,
      rating: f.rating, provider: f.provider?.id, language: f.language, cert: f.cert, length: f.length
    };
    const url = (over = {}) => {
      const s = new URLSearchParams(Object.entries({ ...params, ...over }).filter(([, v]) => v)).toString();
      return base + (s ? `?${s}` : '');
    };
    const partial = ['grid', 'page', 'count'].includes(q.partial) ? q.partial : '';
    const [result, trending] = await Promise.all([
      findTitles(media, f, pageOf(q.page)),
      partial ? null : tmdb.trendingOf(media).catch(() => null)
    ]);

    const chips = [
      f.theme && [f.theme.name, { theme: '' }],
      f.year && [f.year, { year: '' }],
      (f.from || f.to) && [`${f.from || 'Before'}${f.from && f.to ? '–' : ' '}${f.to || 'onwards'}`, { from: '', to: '' }],
      f.rating && [`${f.rating}+ rating`, { rating: '' }],
      f.provider && [f.provider.name, { provider: '' }],
      f.language && [tmdb.LANGS[f.language], { language: '' }],
      f.cert && [`Rated ${f.cert}`, { cert: '' }],
      f.length && [LENGTHS[media][f.length][0], { length: '' }],
      f.genre && [f.genre.name, { genre: '' }]
    ].filter(Boolean).map(([label, over]) => ({ label, href: url(over) }));

    const data = {
      title: `${SORTS[media][f.sort]} ${f.genre ? `${f.genre.name} ` : ''}${noun}`,
      media, base, noun, f, url, chips, genres, sorts: SORTS[media], lengths: LENGTHS[media], certs: media === 'movie' ? CERTS : [],
      languages: tmdb.LANGS, providers: tmdb.STREAM_PROVIDERS, minYear: MIN_YEAR, maxYear,
      items: result.items, total: result.total, page: result.page, pages: result.pages,
      next: result.page < result.pages ? url({ page: result.page + 1 }) : null
    };
    if (partial === 'count') return res.json({ total: result.total, more: result.pages >= 500 });
    if (partial === 'page') return res.render('site/_grid_page', data);
    if (partial === 'grid') return res.render('site/_browse_root', data);
    res.render('site/discover', { ...data, hero: await heroOf(trending?.items || result.items) });
  } catch (e) {
    console.error('TMDB request failed:', e.message);
    res.status(502).render('error', { title: 'Titles unavailable', message: 'Could not load titles right now. Please try again in a moment.' });
  }
}

const localTitles = media => db.all(`SELECT ${CARD_COLS} FROM titles WHERE type = ? ORDER BY rating DESC, id LIMIT 200`, media === 'tv' ? 'Series' : 'Movie');
async function localBrowse(req, res, media, noun) {
  const items = await localTitles(media);
  res.render('site/browse', { title: noun, heading: noun, items, total: items.length, emptyMsg: 'Nothing here yet.' });
}

router.get('/movies', (req, res) => browse(req, res, 'movie'));
router.get('/series', (req, res) => browse(req, res, 'tv'));

// ---------- Calendar: films, series and anime ----------
const isoDay = ms => new Date(ms).toISOString().slice(0, 10);
const parseDay = s => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) return null;
  const ms = Date.parse(`${s}T00:00:00Z`);
  return Number.isNaN(ms) || isoDay(ms) !== s || Math.abs(ms - Date.now()) > 400 * DAY_MS ? null : ms;
};
// The visitor's UTC offset in minutes (set by /js/boot.js), so "today" is their today
const tzOf = req => {
  const m = /(?:^|;\s*)cb_tz=(-?\d{1,3})(?:;|$)/.exec(req.headers.cookie || '');
  return m ? Math.min(840, Math.max(-840, Number(m[1]))) : 0;
};

// tz: the visitor's UTC offset in minutes
async function calendarDay(date, tz) {
  const start = parseDay(date);
  const mon = start - ((new Date(start).getUTCDay() + 6) % 7) * DAY_MS;
  const from = Math.floor((start - tz * 60000) / 1000);
  const on = tmdb.enabled();
  const [movies, shows, animeEps] = await Promise.allSettled([
    on ? tmdb.moviesBetween(isoDay(mon), isoDay(mon + 6 * DAY_MS)) : [],
    on ? tmdb.showsOn(date) : [],
    anilist.airingBetween(from, from + 86400)
  ]);
  const val = (r, what) => { if (r.status === 'fulfilled') return r.value; console.error(`Calendar ${what} failed:`, r.reason?.message); return null; };
  const m = val(movies, 'movies');
  return { date, movies: m && m.filter(x => x.date === date).slice(0, 18), shows: val(shows, 'shows'), anime: val(animeEps, 'anime') };
}

router.get('/calendar', async (req, res, next) => {
  try {
    const today = isoDay(Date.now() + tzOf(req) * 60000);
    const sel = parseDay(req.query.d) ?? parseDay(today);
    const mon = sel - ((new Date(sel).getUTCDay() + 6) % 7) * DAY_MS;
    const fmt = (ms, o) => new Date(ms).toLocaleDateString('en-GB', { timeZone: 'UTC', ...o });
    const days = Array.from({ length: 7 }, (_, i) => {
      const ms = mon + i * DAY_MS;
      return { date: isoDay(ms), dow: fmt(ms, { weekday: 'short' }), num: fmt(ms, { day: 'numeric' }), today: isoDay(ms) === today, on: ms === sel };
    });
    const end = mon + 6 * DAY_MS;
    const sameMonth = fmt(mon, { month: 'long' }) === fmt(end, { month: 'long' });
    const selected = isoDay(sel);
    res.render('site/calendar', {
      title: 'Calendar', days, selected, today,
      range: `${fmt(mon, sameMonth ? { day: 'numeric' } : { day: 'numeric', month: 'short' })} – ${fmt(end, { day: 'numeric', month: sameMonth ? 'long' : 'short', year: 'numeric' })}`,
      prev: isoDay(mon - 7 * DAY_MS), next: isoDay(mon + 7 * DAY_MS),
      day: await within(700, calendarDay(selected, tzOf(req)))
    });
  } catch (e) { next(e); }
});

router.get('/calendar/day/:date', async (req, res, next) => {
  if (!parseDay(req.params.date)) return res.status(404).send('');
  try {
    const day = await calendarDay(req.params.date, tzOf(req));
    res.set('Cache-Control', 'private, max-age=300');
    res.render('site/_calendar_day', { day });
  } catch (e) { next(e); }
});

module.exports = router;
// Shared with the app API (routes/api-v1.js), so the apps and the pages always show the same thing
module.exports.data = {
  within, viewer, rowData, homeKeys, personalRows, heroOf, localRows, localTitles,
  SORTS, LENGTHS, CERTS, MIN_YEAR, filtersOf, findTitles, pageOf, parseDay, calendarDay
};
