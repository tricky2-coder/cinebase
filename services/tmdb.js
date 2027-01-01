// Optional TMDB integration (https://www.themoviedb.org) — posters, backdrops, cast, trailers,
// plus the live public catalogue (trending, popular, discover, search, title pages).
// Set TMDB_API_KEY to either a v3 API key or a v4 "API Read Access Token".
const BASE = process.env.TMDB_API_BASE || 'https://api.themoviedb.org/3';
const IMG = 'https://image.tmdb.org/t/p';
const HOUR = 60 * 60 * 1000;
const ANIME_KEYWORD = 210024; // TMDB keyword "anime"

const key = () => (process.env.TMDB_API_KEY || '').trim();
const enabled = () => !!key();

async function call(endpoint, params = {}) {
  if (!enabled()) throw new Error('TMDB_API_KEY is not set');
  const url = new URL(BASE + endpoint);
  const headers = { Accept: 'application/json' };
  // v4 read tokens are long JWTs; v3 keys are 32 hex chars
  if (key().length > 40) headers.Authorization = `Bearer ${key()}`;
  else url.searchParams.set('api_key', key());
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') url.searchParams.set(k, v);
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw Object.assign(new Error(`TMDB ${res.status}: ${res.statusText}`), { status: res.status });
  return res.json();
}

// In-memory cache (per server instance). Concurrent requests for the same thing share one call, and an
// expired entry is served straight away while a fresh copy loads, so nobody waits for a refresh.
const cache = new Map();
const inflight = new Map();
const CACHE_MAX = 1500;
const STALE_MS = 24 * HOUR;
function refresh(cacheKey, ttlMs, fn) {
  if (inflight.has(cacheKey)) return inflight.get(cacheKey);
  const p = (async () => {
    try {
      const value = await fn();
      cache.delete(cacheKey);
      cache.set(cacheKey, { exp: Date.now() + ttlMs, value });
      if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
      return value;
    } finally { inflight.delete(cacheKey); }
  })();
  inflight.set(cacheKey, p);
  return p;
}
async function cached(cacheKey, ttlMs, fn) {
  const hit = cache.get(cacheKey);
  if (hit && hit.exp > Date.now()) return hit.value;
  const fresh = refresh(cacheKey, ttlMs, fn);
  if (hit && hit.exp + STALE_MS > Date.now()) {
    fresh.catch(e => console.error('TMDB refresh failed:', cacheKey, e.message));
    return hit.value;
  }
  return fresh;
}

async function search(query, year) {
  const data = await call('/search/multi', { query, include_adult: 'false', year });
  return data.results
    .filter(r => r.media_type === 'movie' || r.media_type === 'tv')
    .slice(0, 10)
    .map(r => ({
      tmdb_id: r.id,
      media: r.media_type,
      title: r.title || r.name,
      year: (r.release_date || r.first_air_date || '').slice(0, 4),
      poster: r.poster_path ? `${IMG}/w185${r.poster_path}` : null
    }));
}

const LANGS = { en: 'English', hi: 'Hindi', mr: 'Marathi', ta: 'Tamil', te: 'Telugu', ml: 'Malayalam', kn: 'Kannada', bn: 'Bengali', ko: 'Korean', ja: 'Japanese', es: 'Spanish', fr: 'French', de: 'German', it: 'Italian', zh: 'Chinese' };
const GENRE_MAP = { 'Science Fiction': 'Sci-Fi', 'Sci-Fi & Fantasy': 'Sci-Fi', 'Action & Adventure': 'Action', 'War & Politics': 'Drama' };
// On cards: TMDB has one genre for both, and calling a fantasy show just Sci-Fi is wrong. The library keeps the short names.
const cardGenre = g => (g === 'Sci-Fi & Fantasy' ? g : GENRE_MAP[g] || g || '');

// Streaming services, each with its official app icon. `id` is TMDB's US watch-provider id.
// Services without an icon don't belong here: the UI has no text fallback.
const ICON = path => `https://is1-ssl.mzstatic.com/image/thumb/${path}/180x180bb.jpg`;
const PROVIDERS = [
  { id: '8', name: 'Netflix', logo: ICON('Purple221/v4/e0/ae/ba/e0aebafc-ce8d-c03a-24e2-4170b869db28/AppIcon-0-0-1x_U007epad-0-1-0-sRGB-0-85-220.png') },
  { id: '9', name: 'Prime Video', logo: ICON('Purple211/v4/72/40/2a/72402a2e-2d1c-3fdc-8df0-cf763901294a/AppIcon-0-0-1x_U007epad-0-1-0-0-85-220.png') },
  { id: '337', name: 'Disney+', logo: ICON('Purple221/v4/0f/82/9c/0f829cae-8083-b346-c954-33ccde053237/AppIcon-0-0-1x_U007emarketing-0-8-0-0-0-85-220.png') },
  { id: '350', name: 'Apple TV+', logo: ICON('Purple211/v4/a2/74/61/a274610a-1537-0429-df1b-afacfad5a478/tvCalistoga-0-0-1x_U007epad-0-1-0-sRGB-85-220.png') },
  { id: '15', name: 'Hulu', logo: ICON('Purple211/v4/a8/77/99/a87799ae-08bd-7e07-5fa8-9d85ee57a436/HuluAppIcon-0-0-1x_U007emarketing-0-8-0-85-220.png') },
  { id: '1899', name: 'HBO Max', logo: ICON('Purple211/v4/9f/06/36/9f0636f9-2a00-d362-c93b-7bd6429f32d5/AppIcon-0-0-1x_U007epad-0-1-85-220.png') },
  { id: '2303', name: 'Paramount+', logo: ICON('Purple211/v4/f9/55/54/f9555407-af3e-ee36-4be4-dee2100b3929/P_U002bAppIcon-0-0-1x_U007emarketing-0-8-0-0-85-220.png') },
  { id: '386', name: 'Peacock', logo: ICON('Purple211/v4/3d/3f/b8/3d3fb81a-4088-0d6e-6986-05ec11838a59/AppIcon-0-0-1x_U007epad-0-1-0-85-220.png') },
  { id: 'anime', name: 'Crunchyroll', logo: ICON('Purple211/v4/8c/1a/2c/8c1a2c0c-e2d3-b1f4-125d-9130f284825c/AppIcon-0-0-1x_U007epad-0-1-0-85-220.png'), href: '/anime' },
  { id: '43', name: 'Starz', logo: ICON('Purple221/v4/a7/f6/2a/a7f62aa5-8823-f6cd-a047-109aa168d2a8/AppIcon-0-0-1x_U007epad-0-1-0-85-220.png') },
  { id: '526', name: 'AMC+', logo: ICON('Purple211/v4/0d/44/95/0d449544-4773-d516-cd00-7b60d09adba3/AppIcon-0-0-1x_U007emarketing-0-11-0-85-220.png') },
  { id: '11', name: 'MUBI', logo: ICON('Purple211/v4/38/a5/41/38a54104-03c7-2fd5-153c-d9244933d71c/AppIcon-0-0-1x_U007epad-0-1-0-85-220.png') },
  { id: '99', name: 'Shudder', logo: ICON('Purple211/v4/1d/02/65/1d026565-8f7e-68a9-a708-1b2a7694f7af/AppIcon-0-0-1x_U007emarketing-0-11-0-85-220.png') },
  { id: '73', name: 'Tubi', logo: ICON('Purple211/v4/e7/75/43/e7754339-1e3e-f317-9e08-5a6a82bd8dac/AppIcon-0-0-1x_U007epad-0-1-85-220.png') },
  { id: '2336', name: 'JioHotstar', logo: ICON('Purple221/v4/ef/3d/a9/ef3da9f1-30ff-ef8c-5d5b-4e417ced0c6d/AppIcon-IN-0-0-1x_U007epad-0-1-0-85-220.png'), region: 'IN' },
  { id: '237', name: 'Sony LIV', logo: ICON('Purple211/v4/f9/ee/e1/f9eee14c-24ff-c74a-169b-e01c0a6e9a30/AppIcon-0-0-1x_U007emarketing-0-8-0-85-220.png'), region: 'IN' },
  { id: '232', name: 'ZEE5', logo: ICON('Purple211/v4/5b/ac/8e/5bac8eb7-7003-ce10-6a88-be3edca1bd9d/AppIcon-0-0-1x_U007emarketing-0-11-0-0-85-220.png'), region: 'IN' },
  { id: '34', name: 'MGM+', logo: ICON('Purple211/v4/2d/78/78/2d78787a-456a-f0ad-ff41-61612ea8473c/AppIcon-EPIX-NOW-0-0-1x_U007emarketing-0-8-0-85-220.png') },
  { id: '520', name: 'discovery+', logo: ICON('Purple211/v4/96/2e/e4/962ee487-8657-f3c2-2499-24aa04876cee/AppIcon-0-0-1x_U007epad-0-1-85-220.png') },
  { id: '151', name: 'BritBox', logo: ICON('Purple221/v4/44/19/56/44195664-be4f-f892-72c7-24a9be411154/AppIcon-0-0-1x_U007emarketing-0-8-0-85-220.png') },
  { id: '87', name: 'Acorn TV', logo: ICON('Purple221/v4/d6/41/a2/d641a295-8a32-c4d6-3e4d-adfe3c12da41/AppIcon-0-0-1x_U007epad-0-1-0-85-220.png') },
  { id: '258', name: 'Criterion', logo: ICON('Purple211/v4/7d/8b/fd/7d8bfdb6-bc2e-c92f-0c5b-508dd0d1c688/Criterion-0-0-1x_U007epad-0-1-0-85-220.png') },
  { id: '344', name: 'Viki', logo: ICON('Purple221/v4/68/16/35/68163581-8c2f-e856-031b-edb30259e4d8/AppIcon-0-0-1x_U007emarketing-0-8-0-0-85-220.png') },
  { id: '430', name: 'HIDIVE', logo: ICON('Purple221/v4/6c/fe/40/6cfe40d4-b389-24e3-79f0-25455cdb476d/AppIcon-0-0-1x_U007emarketing-0-11-0-85-220.png') },
  { id: '190', name: 'CuriosityStream', logo: ICON('Purple211/v4/d3/e6/a4/d3e6a4ec-53af-f43c-3c21-0c6d7a2085a4/AppIcon-0-0-1x_U007emarketing-0-11-0-85-220.png') },
  { id: '143', name: 'Sundance Now', logo: ICON('Purple211/v4/99/47/24/994724f1-a573-9469-301b-e6ffe375d8d7/AppIcon-0-0-1x_U007emarketing-0-7-0-85-220.png') },
  { id: '207', name: 'Roku Channel', logo: ICON('Purple211/v4/fe/6f/a3/fe6fa36c-032a-2637-184e-5c316f1b064c/Daisy-0-0-1x_U007epad-0-1-0-85-220.png') },
  { id: '300', name: 'Pluto TV', logo: ICON('Purple211/v4/08/4b/a1/084ba1c0-ea32-20e1-f8d0-df882107b8e4/PTVAppIcon-0-0-1x_U007epad-0-1-0-0-85-220.png') },
  { id: '191', name: 'Kanopy', logo: ICON('Purple221/v4/f8/57/61/f857612a-d677-b544-4599-1f9f38b6d11b/AppIcon-0-0-1x_U007emarketing-0-11-0-85-220.png') }
];
// The ones TMDB can filter by (Crunchyroll opens the Anime section instead)
const STREAM_PROVIDERS = PROVIDERS.filter(p => /^\d+$/.test(p.id));

// Full TMDB record, shared by the admin auto-fill, the enrich job and the public title pages
const raw = (media, id) => cached(`full:${media}:${id}`, 6 * HOUR, () =>
  call(`/${media === 'tv' ? 'tv' : 'movie'}/${id}`, { append_to_response: `credits,videos,watch/providers,external_ids,recommendations,${media === 'tv' ? 'content_ratings' : 'release_dates'}` }));

const originalLanguage = async (media, id) => (await raw(media, id)).original_language || '';

// Full details mapped to CineBase's title fields
function mapDetails(media, d) {
  const isTv = media === 'tv';
  const trailer = (d.videos?.results || []).find(v => v.site === 'YouTube' && v.type === 'Trailer')
    || (d.videos?.results || []).find(v => v.site === 'YouTube');
  const director = isTv
    ? (d.created_by || []).map(c => c.name).join(', ')
    : (d.credits?.crew || []).filter(c => c.job === 'Director').map(c => c.name).join(', ');
  const providers = d['watch/providers']?.results?.IN?.flatrate || [];
  const genre = d.genres?.[0]?.name;
  const year = (d.release_date || d.first_air_date || '').slice(0, 4);
  const status = isTv
    ? (d.status === 'Ended' || d.status === 'Canceled' ? 'Ended' : d.in_production ? 'Ongoing' : 'Released')
    : (d.status === 'Released' ? 'Released' : 'Upcoming');

  return {
    tmdb_id: d.id,
    imdb_id: d.external_ids?.imdb_id || d.imdb_id || '',
    title: d.title || d.name,
    type: isTv ? 'Series' : 'Movie',
    genre: GENRE_MAP[genre] || genre || '',
    language: LANGS[d.original_language] || d.original_language || '',
    release_year: year ? parseInt(year, 10) : '',
    director: director || '',
    cast_members: (d.credits?.cast || []).slice(0, 6).map(c => c.name).join(', '),
    seasons: isTv ? d.number_of_seasons : '',
    duration_min: isTv ? (d.episode_run_time?.[0] || '') : (d.runtime || ''),
    rating: d.vote_average ? Math.round(d.vote_average * 10) / 10 : '',
    platform: providers[0]?.provider_name || '',
    status,
    synopsis: d.overview || '',
    poster_url: d.poster_path ? `${IMG}/w500${d.poster_path}` : '',
    backdrop_url: d.backdrop_path ? `${IMG}/w1280${d.backdrop_path}` : '',
    trailer_key: trailer?.key || ''
  };
}

async function details(media, id) {
  return mapDetails(media, await raw(media, id));
}

// ---------- Live catalogue ----------

// Genre id -> name for movies and series (ids are shared where names match)
const genreList = media => cached(`genres:${media}`, 24 * HOUR, async () =>
  (await call(`/genre/${media}/list`)).genres);
async function genreNames() {
  const [m, t] = await Promise.all([genreList('movie'), genreList('tv')]);
  return Object.fromEntries([...m, ...t].map(g => [g.id, g.name]));
}

// A TMDB list result in the same shape as a CineBase card (views/site/_card.ejs)
function toCard(r, media, names) {
  const m = r.media_type || media;
  const isTv = m === 'tv';
  const g = names[r.genre_ids?.[0]];
  return {
    id: r.id,
    tmdb_id: r.id,
    href: `/${isTv ? 'tv' : 'm'}/${r.id}`,
    title: r.title || r.name,
    type: isTv ? 'Series' : 'Movie',
    genre: cardGenre(g),
    release_year: (r.release_date || r.first_air_date || '').slice(0, 4),
    rating: r.vote_count ? Math.round(r.vote_average * 10) / 10 : null,
    language: LANGS[r.original_language] || r.original_language || '',
    synopsis: r.overview || null,
    poster_url: r.poster_path ? `${IMG}/w342${r.poster_path}` : null,
    backdrop_url: r.backdrop_path ? `${IMG}/w1280${r.backdrop_path}` : null
  };
}

const isTitle = (r, media) => ['movie', 'tv'].includes(r.media_type || media);

function listPage(endpoint, params, media) {
  return cached(`list:${endpoint}?${new URLSearchParams(params)}`, 3 * HOUR, async () => {
    const [d, names] = await Promise.all([call(endpoint, { include_adult: 'false', ...params }), genreNames()]);
    return {
      page: d.page || 1,
      pages: Math.max(1, Math.min(d.total_pages || 1, 500)), // TMDB serves at most 500 pages
      total: d.total_results || 0,
      items: (d.results || []).filter(r => isTitle(r, media)).map(r => toCard(r, media, names))
    };
  });
}

const trending = () => listPage('/trending/all/week', {}, null);
const trendingToday = () => listPage('/trending/all/day', {}, null);
const trendingOf = media => listPage(`/trending/${media}/week`, {}, media);
const popular = media => listPage(`/${media}/popular`, {}, media);
const topRated = media => listPage(`/${media}/top_rated`, {}, media);
const searchAll = (query, page = 1) => listPage('/search/multi', { query, page }, null);
const recommendations = (media, id) => listPage(`/${media}/${id}/recommendations`, {}, media);

const day = (offset = 0, from = Date.now()) => new Date(from + offset * 24 * HOUR).toISOString().slice(0, 10);
const atLeast = (p, k, n) => { p[k] = Math.max(Number(p[k]) || 0, n); };

// opts: genre, year | yearFrom/yearTo, language, sort, page, keywords, withoutKeywords, provider, minRating,
//       cert (US movie certificate), runtimeMin/runtimeMax, minVotes
function discover(media, o = {}) {
  const isTv = media === 'tv';
  const date = isTv ? 'first_air_date' : 'primary_release_date';
  const p = { page: o.page || 1 };
  if (o.keywords) p.with_keywords = o.keywords;
  if (o.company) p.with_companies = o.company;
  if (o.provider && /^\d+$/.test(String(o.provider))) {
    p.with_watch_providers = String(o.provider);
    p.watch_region = PROVIDERS.find(x => x.id === String(o.provider))?.region || 'US';
  }
  if (o.minRating && !Number.isNaN(Number(o.minRating))) {
    p['vote_average.gte'] = Number(o.minRating);
    p['vote_count.gte'] = 40;
  }
  if (o.minVotes) atLeast(p, 'vote_count.gte', o.minVotes);
  if (o.genre) p.with_genres = o.genre;
  else if (isTv) p.without_genres = '10763,10767,10766'; // news, talk shows and soaps air daily and would fill every list
  if (o.language) p.with_original_language = o.language;
  if (o.country && /^[A-Z]{2}$/.test(String(o.country))) p.with_origin_country = String(o.country);
  if (o.cert && !isTv) { p.certification_country = 'US'; p.certification = o.cert; }
  if (o.runtimeMin) p['with_runtime.gte'] = o.runtimeMin;
  if (o.runtimeMax) p['with_runtime.lte'] = o.runtimeMax;
  if (o.year) p[isTv ? 'first_air_date_year' : 'primary_release_year'] = o.year;
  if (o.yearFrom) p[`${date}.gte`] = `${o.yearFrom}-01-01`;
  if (o.yearTo) p[`${date}.lte`] = `${o.yearTo}-12-31`;
  const later = (k, v) => { if (!p[k] || p[k] < v) p[k] = v; };
  const earlier = (k, v) => { if (!p[k] || p[k] > v) p[k] = v; };
  const narrow = Boolean(o.language || o.year || o.keywords || o.provider || o.company || o.country);

  switch (o.sort) {
    case 'oldest': // release order
      p.sort_by = `${date}.asc`;
      earlier(`${date}.lte`, day());
      break;
    case 'rating':
      p.sort_by = 'vote_average.desc';
      // Enough votes to be meaningful; regional/yearly slices have far fewer voters
      atLeast(p, 'vote_count.gte', narrow ? 40 : isTv ? 200 : 500);
      break;
    case 'hidden': // well liked, but few people have seen it
      p.sort_by = 'vote_average.desc';
      atLeast(p, 'vote_average.gte', 7);
      atLeast(p, 'vote_count.gte', narrow ? 20 : 60);
      p['vote_count.lte'] = narrow ? 400 : 600;
      break;
    case 'newest':
      p.sort_by = `${date}.desc`;
      earlier(`${date}.lte`, day());
      atLeast(p, 'vote_count.gte', 10);
      break;
    case 'now': // in cinemas / airing this week
      p.sort_by = 'popularity.desc';
      if (isTv) { p['air_date.gte'] = day(); p['air_date.lte'] = day(7); }
      else { later(`${date}.gte`, day(-45)); earlier(`${date}.lte`, day()); p.with_release_type = '2|3'; }
      break;
    case 'upcoming':
      p.sort_by = 'popularity.desc';
      later(`${date}.gte`, day(1));
      earlier(`${date}.lte`, day(270));
      break;
    default:
      p.sort_by = 'popularity.desc';
      if (o.keywords) atLeast(p, 'vote_count.gte', 50); // keeps obscure/adult-leaning titles out of themed lists
  }
  return listPage(`/discover/${media}`, p, media);
}

// ---------- Themes ("Heist", "Time travel", …) ----------
// Keyword names are looked up on TMDB, so there are no magic ids to keep in sync.
const THEMES = {
  movie: [
    { slug: 'christmas', name: 'Christmas', kw: 'christmas' },
    { slug: 'true-story', name: 'True story', kw: 'based on true story' },
    { slug: 'heist', name: 'Heist', kw: 'heist' },
    { slug: 'whodunit', name: 'Whodunit', kw: 'whodunit' },
    { slug: 'time-travel', name: 'Time travel', kw: 'time travel' },
    { slug: 'serial-killers', name: 'Serial killers', kw: 'serial killer' },
    { slug: 'spies', name: 'Spies', kw: 'spy' },
    { slug: 'survival', name: 'Survival', kw: 'survival' },
    { slug: 'dark-comedy', name: 'Dark comedy', kw: 'dark comedy' },
    { slug: 'coming-of-age', name: 'Coming of age', kw: 'coming of age' },
    { slug: 'superheroes', name: 'Superheroes', kw: 'superhero' },
    { slug: 'slasher', name: 'Slasher', kw: 'slasher' },
    { slug: 'romcom', name: 'Romcom', kw: 'romcom', genre: '10749,35' },
    { slug: 'space', name: 'Space', kw: 'outer space' },
    { slug: 'musical', name: 'Musical', kw: 'musical' }
  ],
  tv: [
    { slug: 'whodunit', name: 'Whodunit', kw: 'whodunit' },
    { slug: 'detectives', name: 'Detectives', kw: 'detective' },
    { slug: 'true-crime', name: 'True crime', kw: 'true crime' },
    { slug: 'sitcom', name: 'Sitcom', kw: 'sitcom' },
    { slug: 'superheroes', name: 'Superheroes', kw: 'superhero' },
    { slug: 'time-travel', name: 'Time travel', kw: 'time travel' },
    { slug: 'zombies', name: 'Zombies', kw: 'zombie' },
    { slug: 'spies', name: 'Spies', kw: 'spy' },
    { slug: 'vampires', name: 'Vampires', kw: 'vampire' },
    { slug: 'dystopia', name: 'Dystopia', kw: 'dystopia' },
    { slug: 'coming-of-age', name: 'Coming of age', kw: 'coming of age' },
    { slug: 'medical', name: 'Medical', kw: 'hospital' },
    { slug: 'space', name: 'Space', kw: 'outer space' },
    { slug: 'legal', name: 'Courtroom', kw: 'lawyer' }
  ]
};
const keywordId = name => cached(`keyword:${name}`, 7 * 24 * HOUR, async () => {
  const d = await call('/search/keyword', { query: name });
  const list = d.results || [];
  return (list.find(k => k.name.toLowerCase() === name) || list[0])?.id || null;
});
const themeOf = (media, slug) => (THEMES[media] || []).find(t => t.slug === slug) || null;
// Discover options for a theme: its keyword, or a genre pair when TMDB has no such keyword
async function themeFilter(theme) {
  if (theme.genre) return { genre: theme.genre };
  const id = await keywordId(theme.kw);
  return id ? { keywords: id } : null;
}
// Every theme with a picture from its own titles, no picture used twice
const themeTiles = media => cached(`themes:${media}`, 24 * HOUR, async () => {
  const lists = await Promise.allSettled(THEMES[media].map(async t => {
    const f = await themeFilter(t);
    return f ? (await discover(media, f)).items : [];
  }));
  const used = new Set();
  return THEMES[media].map((t, i) => {
    const items = lists[i].status === 'fulfilled' ? lists[i].value : [];
    const pick = items.find(x => x.backdrop_url && !used.has(x.id));
    if (!pick) return null;
    used.add(pick.id);
    return { slug: t.slug, name: t.name, image: pick.backdrop_url.replace('/w1280/', '/w500/') };
  }).filter(Boolean);
});

// ---------- Calendar ----------
// Films coming out between two dates (YYYY-MM-DD), best known first
const moviesBetween = (from, to) => cached(`cal:movie:${from}:${to}`, 6 * HOUR, async () => {
  const names = await genreNames();
  const q = { include_adult: 'false', sort_by: 'popularity.desc', 'primary_release_date.gte': from, 'primary_release_date.lte': to };
  const pages = await Promise.all([1, 2].map(page => call('/discover/movie', { ...q, page })));
  return pages.flatMap(d => d.results || []).filter(r => r.poster_path)
    .map(r => ({ ...toCard(r, 'movie', names), date: r.release_date }));
});
// Series with an episode on one day, with the episode number where TMDB knows it
const showsOn = date => cached(`cal:tv:${date}`, 6 * HOUR, async () => {
  const names = await genreNames();
  const d = await call('/discover/tv', {
    include_adult: 'false', sort_by: 'popularity.desc', 'air_date.gte': date, 'air_date.lte': date,
    without_genres: '10763,10767,10766,10764' // no news, talk, soaps or reality: they air daily and drown everything else
  });
  const list = (d.results || []).filter(r => r.poster_path && !(r.original_language === 'ja' && (r.genre_ids || []).includes(16))).slice(0, 14);
  const full = await Promise.allSettled(list.map(r => cached(`tvshort:${r.id}:${date}`, 6 * HOUR, () => call(`/tv/${r.id}`))));
  return list.map((r, i) => {
    const t = full[i].status === 'fulfilled' ? full[i].value : null;
    const ep = [t?.next_episode_to_air, t?.last_episode_to_air].find(e => e?.air_date === date);
    return {
      ...toCard(r, 'tv', names), date,
      network: t?.networks?.[0]?.name || '',
      episode: ep ? `S${ep.season_number} E${ep.episode_number}` : '',
      episode_name: ep?.name && !/^Episode \d+$/.test(ep.name) ? ep.name : ''
    };
  });
});

// Age rating: US first, then the countries most visitors know
function certificate(media, d) {
  const by = Object.fromEntries((d[media === 'tv' ? 'content_ratings' : 'release_dates']?.results || [])
    .map(r => [r.iso_3166_1, r.rating || (r.release_dates || []).map(x => x.certification).find(Boolean)]));
  return by.US || by.IN || by.GB || '';
}
const VIDEO_ORDER = ['Trailer', 'Teaser', 'Clip', 'Featurette', 'Behind the Scenes'];
// What a title page shows around the main fields (services/anilist.js fills the same shape)
function pageFacts(media, d) {
  const isTv = media === 'tv';
  return {
    genres: (d.genres || []).map(g => ({ name: g.name, href: `/${isTv ? 'series' : 'movies'}?genre=${g.id}` })),
    certificate: certificate(media, d),
    status: d.status || '',
    from: d.release_date || d.first_air_date || null,
    to: isTv ? d.last_air_date || null : null,
    running: isTv && !['Ended', 'Canceled'].includes(d.status),
    episodes: isTv ? d.number_of_episodes || null : null,
    latest: d.last_episode_to_air ? { s: d.last_episode_to_air.season_number, e: d.last_episode_to_air.episode_number } : null,
    // The next episode TMDB has a date for (a date only: TMDB gives no time of day)
    next: isTv && d.next_episode_to_air?.air_date ? {
      s: d.next_episode_to_air.season_number, e: d.next_episode_to_air.episode_number, date: d.next_episode_to_air.air_date,
      name: d.next_episode_to_air.name && !/^Episode \d+$/.test(d.next_episode_to_air.name) ? d.next_episode_to_air.name : ''
    } : null,
    networks: (isTv ? d.networks || [] : []).slice(0, 3).map(n => ({ name: n.name, logo: n.logo_path ? `${IMG}/w300${n.logo_path}` : null })),
    videos: (d.videos?.results || []).filter(v => v.site === 'YouTube' && VIDEO_ORDER.includes(v.type) && /^[\w-]{11}$/.test(v.key))
      .sort((a, b) => VIDEO_ORDER.indexOf(a.type) - VIDEO_ORDER.indexOf(b.type)).slice(0, 14)
      .map(v => ({ key: v.key, name: v.name || v.type, type: v.type }))
  };
}

// The people behind a title, most important job first, one card per person with all their jobs
const CREW_JOBS = ['Director', 'Creator', 'Screenplay', 'Writer', 'Story', 'Novel', 'Original Music Composer', 'Director of Photography', 'Editor', 'Producer'];
function crewOf(media, d) {
  const people = new Map();
  const add = (p, job) => {
    if (!p?.id || !job) return;
    const cur = people.get(p.id) || { id: p.id, name: p.name, jobs: [], photo: p.profile_path ? `${IMG}/w185${p.profile_path}` : null };
    if (!cur.jobs.includes(job)) cur.jobs.push(job);
    people.set(p.id, cur);
  };
  if (media === 'tv') (d.created_by || []).forEach(p => add(p, 'Creator'));
  (d.credits?.crew || []).filter(c => CREW_JOBS.includes(c.job)).forEach(c => add(c, c.job === 'Original Music Composer' ? 'Music' : c.job === 'Director of Photography' ? 'Cinematography' : c.job));
  const rank = p => Math.min(...p.jobs.map(j => { const i = CREW_JOBS.indexOf(j); return i < 0 ? (j === 'Music' ? 6 : 7) : i; }));
  return [...people.values()].sort((a, b) => rank(a) - rank(b)).slice(0, 12).map(p => ({ ...p, job: p.jobs.join(', ') }));
}

// People by name (actors, directors, writers), for search
const searchPeople = query => cached(`people:${query}`, 3 * HOUR, async () => {
  const d = await call('/search/person', { query, include_adult: 'false' });
  return (d.results || []).filter(p => p.name).slice(0, 12).map(p => ({
    id: p.id,
    name: p.name,
    href: `/person/${p.id}`,
    role: p.known_for_department === 'Acting' ? 'Actor' : p.known_for_department === 'Directing' ? 'Director' : p.known_for_department || '',
    known: (p.known_for || []).map(k => k.title || k.name).filter(Boolean).slice(0, 2),
    photo: p.profile_path ? `${IMG}/w185${p.profile_path}` : null,
    votes: (p.known_for || []).reduce((n, k) => n + (k.vote_count || 0), 0), // how known their best titles are
    source: 'TMDB'
  }));
});

// Everything a public title page needs
async function titlePage(media, id) {
  const [d, names] = await Promise.all([raw(media, id), genreNames()]);
  return {
    item: mapDetails(media, d),
    facts: pageFacts(media, d),
    // Japanese animation -> offer the AniList-based anime player
    isAnime: d.original_language === 'ja' && (d.genres || []).some(g => g.id === 16),
    similar: (d.recommendations?.results || []).filter(r => isTitle(r, media)).slice(0, 20).map(r => toCard(r, media, names)),
    cast: (d.credits?.cast || []).slice(0, 20).map(c => ({
      id: c.id,
      name: c.name,
      character: c.character || '',
      photo: c.profile_path ? `${IMG}/w185${c.profile_path}` : null
    })),
    crew: crewOf(media, d),
    // Regular seasons only (season 0 is "Specials")
    seasons: media === 'tv'
      ? (d.seasons || []).filter(s => s.season_number > 0 && s.episode_count > 0)
        .map(s => ({ n: s.season_number, name: s.name || `Season ${s.season_number}`, episodes: s.episode_count }))
      : null
  };
}

// Episodes of one season, for the player's episode picker
const season = (tvId, n) => cached(`season:${tvId}:${n}`, 6 * HOUR, async () => {
  const d = await call(`/tv/${tvId}/season/${n}`);
  const today = new Date().toISOString().slice(0, 10);
  return (d.episodes || []).map(e => ({
    n: e.episode_number,
    name: e.name || `Episode ${e.episode_number}`,
    still: e.still_path ? `${IMG}/w500${e.still_path}` : null,
    runtime: e.runtime || null,
    air_date: e.air_date || null,
    aired: !!e.air_date && e.air_date <= today,
    overview: e.overview || ''
  }));
});

// Title-treatment logo (the stylised title art Netflix / Apple TV put on their heroes).
// English first, then language-neutral; null when TMDB has none so views fall back to text.
// The same answer holds posters without any lettering, which the phone app puts behind that logo.
const titleArt = (media, id) => cached(`titleart:${media}:${id}`, 24 * HOUR, async () => {
  const d = await call(`/${media === 'tv' ? 'tv' : 'movie'}/${id}/images`, { include_image_language: 'en,null' });
  const logos = d.logos || [];
  const best = list => list.sort((a, b) => (b.vote_average || 0) - (a.vote_average || 0))[0];
  const pick = best(logos.filter(l => l.iso_639_1 === 'en')) || best(logos.filter(l => !l.iso_639_1));
  const clean = best((d.posters || []).filter(p => !p.iso_639_1));
  return { logo: pick ? `${IMG}/w500${pick.file_path}` : null, poster: clean ? `${IMG}/w780${clean.file_path}` : null };
});
const logo = async (media, id) => (await titleArt(media, id)).logo;

// Wide artwork and a title logo for an anime: AniList only has narrow banners.
// Matched on the exact name (without "Season 2" and the like), so a wrong show never supplies the picture.
const plain = s => String(s || '').toLowerCase().replace(/&/g, 'and').replace(/[^\p{L}\p{N}]+/gu, '');
const animeArt = (title, year, isMovie) => cached(`animeart:${title}:${year}`, 24 * HOUR, async () => {
  const base = title.replace(/[:\s-]*(season \d+|\d+(st|nd|rd|th) season|part \d+|cour \d+|final season).*$/i, '').trim() || title;
  const media = isMovie ? 'movie' : 'tv';
  const hits = ((await call(`/search/${media}`, { query: base, include_adult: 'false' })).results || [])
    .filter(r => r.backdrop_path && (r.genre_ids || []).includes(16) && [r.name, r.title, r.original_name, r.original_title].some(n => plain(n) === plain(base)));
  const yearOf = r => Number((r.first_air_date || r.release_date || '').slice(0, 4));
  const hit = hits.find(r => yearOf(r) === Number(year)) || hits[0];
  return hit ? { backdrop_url: `${IMG}/w1280${hit.backdrop_path}`, logo_url: await logo(media, hit.id).catch(() => null) } : null;
});

// ---------- Building blocks for the Discover lists (services/lists.js) ----------
// Film series and studios are looked up by name, so there are no ids to keep in sync.
// A series in release order; `every` takes all series with the name in them (Batman, Superman …) and
// leaves out films hardly anyone has rated.
const collection = (name, every = false) => cached(`collection:${name}:${every}`, 24 * HOUR, async () => {
  const hits = (await call('/search/collection', { query: name, include_adult: 'false' })).results || [];
  const use = every ? hits.filter(c => plain(c.name).includes(plain(name))).slice(0, 8) : [hits.find(c => plain(c.name) === plain(name)) || hits[0]].filter(Boolean);
  const [names, ...series] = await Promise.all([genreNames(), ...use.map(c => call(`/collection/${c.id}`))]);
  return series.flatMap(d => d.parts || [])
    .filter(p => p.poster_path && p.release_date && p.release_date <= day() && (!every || p.vote_count >= 200))
    .sort((a, b) => a.release_date.localeCompare(b.release_date))
    .map(p => ({ ...toCard(p, 'movie', names), date: p.release_date }));
});
// One film by its exact name
const film = name => cached(`film:${name}`, 24 * HOUR, async () => {
  const [d, names] = await Promise.all([call('/search/movie', { query: name, include_adult: 'false' }), genreNames()]);
  const hit = (d.results || []).find(r => plain(r.title) === plain(name) && r.poster_path);
  return hit ? [{ ...toCard(hit, 'movie', names), date: hit.release_date }] : [];
});
const companyId = name => cached(`company:${name}`, 7 * 24 * HOUR, async () => {
  const hits = (await call('/search/company', { query: name })).results || [];
  return (hits.find(c => plain(c.name) === plain(name)) || hits[0])?.id || null;
});

// Adds logo_url to TMDB cards in place. Never holds a page up for long: a slow lookup
// just leaves that title on its text heading.
async function attachLogos(items, ms = 2500) {
  if (!enabled() || !items?.length) return items;
  const timeout = new Promise(r => setTimeout(r, ms, null));
  await Promise.all(items.map(async it => {
    if (!it || !it.tmdb_id || it.anilist_id || it.logo_url) return;
    try {
      const art = await Promise.race([titleArt(it.type === 'Series' ? 'tv' : 'movie', it.tmdb_id), timeout]);
      it.logo_url = art?.logo || null;
      if (art?.poster) it.clean_poster_url = art.poster;
    }
    catch { /* keep the text title */ }
  }));
  return items;
}

// Full actor / crew detail page: bio, external IDs, Known For, frequent collaborators, filmography tabs, films & TV grids
async function personPage(id) {
  const [p, names] = await Promise.all([
    cached(`person:${id}`, 6 * HOUR, () => call(`/person/${id}`, { append_to_response: 'combined_credits,external_ids' })),
    genreNames()
  ]);

  const birthDate = p.birthday ? new Date(`${p.birthday}T00:00:00`) : null;
  const endDate = p.deathday ? new Date(`${p.deathday}T00:00:00`) : new Date();
  let age = null;
  if (birthDate && !Number.isNaN(birthDate.getTime())) {
    age = endDate.getFullYear() - birthDate.getFullYear();
    const m = endDate.getMonth() - birthDate.getMonth();
    if (m < 0 || (m === 0 && endDate.getDate() < birthDate.getDate())) age--;
  }
  const fmtDate = d => {
    if (!d) return null;
    const dt = new Date(`${d}T00:00:00`);
    return Number.isNaN(dt.getTime()) ? d : dt.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
  };

  const rawCast = Array.isArray(p.combined_credits?.cast) ? p.combined_credits.cast : [];
  const rawCrew = Array.isArray(p.combined_credits?.crew) ? p.combined_credits.crew : [];

  const todayStr = new Date().toISOString().slice(0, 10);
  const normCredit = (c, isCrew = false) => {
    const isTv = c.media_type === 'tv';
    const releaseDate = c.release_date || c.first_air_date || '';
    const year = releaseDate.slice(0, 4);
    const g = names[c.genre_ids?.[0]];
    const role = isCrew ? (c.job || c.department || '') : (c.character || '');
    const upcoming = Boolean((releaseDate && releaseDate > todayStr) || (!releaseDate && !c.vote_count));
    return {
      id: c.id,
      tmdb_id: c.id,
      media: isTv ? 'tv' : 'movie',
      type: isTv ? 'Series' : 'Movie',
      href: `/${isTv ? 'tv' : 'm'}/${c.id}`,
      title: c.title || c.name || 'Untitled',
      role,
      department: isCrew ? (c.department || 'Crew') : 'Acting',
      genre: cardGenre(g),
      genre_ids: c.genre_ids || [],
      release_date: releaseDate,
      release_year: year,
      upcoming,
      episode_count: isTv ? (c.episode_count || null) : null,
      rating: c.vote_count ? Math.round(c.vote_average * 10) / 10 : null,
      popularity: Number(c.popularity) || 0,
      vote_count: Number(c.vote_count) || 0,
      poster_url: c.poster_path ? `${IMG}/w342${c.poster_path}` : null,
      thumb_url: c.poster_path ? `${IMG}/w154${c.poster_path}` : null,
      backdrop_url: c.backdrop_path ? `${IMG}/w780${c.backdrop_path}` : null,
      language: LANGS[c.original_language] || c.original_language || ''
    };
  };

  const dedupeBest = (arr) => {
    const map = new Map();
    for (const item of arr) {
      const key = `${item.media}:${item.id}`;
      const prev = map.get(key);
      if (!prev) {
        map.set(key, item);
      } else {
        const mergedRole = [prev.role, item.role].filter(Boolean);
        prev.role = [...new Set(mergedRole)].join(', ');
        prev.popularity = Math.max(prev.popularity, item.popularity);
        if (!prev.backdrop_url && item.backdrop_url) prev.backdrop_url = item.backdrop_url;
        if (!prev.poster_url && item.poster_url) prev.poster_url = item.poster_url;
      }
    }
    return [...map.values()];
  };

  const isAppearanceCredit = c => /\b(self|himself|herself|themselves|guest|host)\b/i.test(c.role || '') ||
    (Array.isArray(c.genre_ids) && (c.genre_ids.includes(10767) || c.genre_ids.includes(10763) || c.genre_ids.includes(10764)));
  const isDocOrTalk = c => isAppearanceCredit(c) || (Array.isArray(c.genre_ids) && c.genre_ids.includes(99));

  const allCast = dedupeBest(rawCast.filter(c => c.media_type === 'movie' || c.media_type === 'tv').map(c => ({
    ...normCredit(c, false),
    billingOrder: typeof c.order === 'number' ? c.order : 99
  })));
  const actingList = allCast.filter(c => !isAppearanceCredit(c));
  const appearancesList = allCast.filter(c => isAppearanceCredit(c));
  const productionList = dedupeBest(rawCrew.filter(c => c.department === 'Production' && (c.media_type === 'movie' || c.media_type === 'tv')).map(c => normCredit(c, true)));
  const crewList = dedupeBest(rawCrew.filter(c => c.department !== 'Production' && (c.media_type === 'movie' || c.media_type === 'tv')).map(c => normCredit(c, true)));

  const sortNewest = list => [...list].sort((a, b) => (b.release_date || '0').localeCompare(a.release_date || '0') || b.popularity - a.popularity);
  const allCombined = dedupeBest([...allCast, ...productionList, ...crewList]);

  // Known For: iconic scripted work (exclude talk shows, news, reality & self appearances)
  const scriptedPool = allCombined.filter(c => !isDocOrTalk(c));
  const famePool = scriptedPool.length ? scriptedPool : allCombined;
  const fameScore = c => (Math.log10((c.vote_count || 0) + 1) * 38) + (c.popularity || 0) + (c.backdrop_url ? 12 : 0) - ((c.billingOrder || 0) > 10 ? 10 : 0);
  const knownFor = [...famePool]
    .sort((a, b) => fameScore(b) - fameScore(a))
    .slice(0, 12);

  // Frequent Collaborators: inspect top 12 narrative credits' cast & key crew in parallel
  const sampleCredits = knownFor.slice(0, 12);
  const creditResults = await Promise.allSettled(
    sampleCredits.map(c => cached(`credits:${c.media}:${c.id}`, 6 * HOUR, () => call(`/${c.media}/${c.id}/credits`)))
  );
  const collabMap = new Map();
  const KEEP_CREW = {
    Director: 'Director',
    'Original Music Composer': 'Composer',
    Composer: 'Composer',
    'Director of Photography': 'Cinematographer',
    Cinematography: 'Cinematographer',
    Editor: 'Editor',
    Writer: 'Writer',
    Screenplay: 'Writer',
    Producer: 'Producer'
  };
  creditResults.forEach(r => {
    if (r.status !== 'fulfilled' || !r.value) return;
    const seenInProject = new Set();
    const pushCollab = (person, roleLabel) => {
      if (!person || Number(person.id) === Number(p.id) || seenInProject.has(person.id)) return;
      seenInProject.add(person.id);
      const cur = collabMap.get(person.id) || {
        id: person.id,
        name: person.name,
        photo: person.profile_path ? `${IMG}/w185${person.profile_path}` : null,
        role: roleLabel || '',
        count: 0
      };
      cur.count++;
      if (!cur.role && roleLabel) cur.role = roleLabel;
      collabMap.set(person.id, cur);
    };
    (r.value.crew || []).filter(c => KEEP_CREW[c.job])
      .forEach(c => pushCollab(c, KEEP_CREW[c.job]));
    (r.value.cast || []).slice(0, 10).forEach(c => pushCollab(c, ''));
  });
  const collaborators = [...collabMap.values()]
    .filter(c => c.count >= 2)
    .sort((a, b) => b.count - a.count || (b.photo ? 1 : 0) - (a.photo ? 1 : 0))
    .slice(0, 14);

  const films = sortNewest(allCombined.filter(c => c.media === 'movie'));
  const tvShows = sortNewest(allCombined.filter(c => c.media === 'tv'));

  // Collections: inspect top 10 most-voted movies for belongs_to_collection, then fetch collections in parallel
  const topMovies = [...films].sort((a, b) => (b.vote_count || 0) - (a.vote_count || 0)).slice(0, 10);
  const movieDetails = await Promise.allSettled(
    topMovies.map(m => cached(`movie_col:${m.id}`, 24 * HOUR, async () => {
      const md = await call(`/movie/${m.id}`);
      return md.belongs_to_collection || null;
    }))
  );
  const colMetaMap = new Map();
  movieDetails.forEach(r => {
    if (r.status === 'fulfilled' && r.value?.id && !colMetaMap.has(r.value.id)) {
      colMetaMap.set(r.value.id, r.value);
    }
  });
  const colResults = await Promise.allSettled(
    [...colMetaMap.keys()].slice(0, 6).map(cid => cached(`collection:${cid}`, 24 * HOUR, () => call(`/collection/${cid}`)))
  );
  const collections = colResults
    .filter(r => r.status === 'fulfilled' && r.value?.parts?.length)
    .map(r => ({
      id: r.value.id,
      name: r.value.name,
      parts: [...r.value.parts]
        .sort((a, b) => (a.release_date || '9999').localeCompare(b.release_date || '9999'))
        .map(part => toCard(part, 'movie', names))
    }));

  const escapeHtml = str => String(str || '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const rawBio = (p.biography || '').replace(/\*([^*\n]{1,120})\*/g, '“$1”');
  const bioHtml = escapeHtml(rawBio).replace(/\n{2,}/g, '</p><p>').replace(/\n/g, '<br>');

  return {
    person: {
      id: p.id,
      name: p.name,
      department: p.known_for_department || 'Acting',
      birthday: fmtDate(p.birthday),
      deathday: fmtDate(p.deathday),
      age,
      birthplace: p.place_of_birth || null,
      biography: rawBio,
      biography_html: bioHtml ? `<p>${bioHtml}</p>` : '',
      photo: p.profile_path ? `${IMG}/w500${p.profile_path}` : null,
      imdb_id: p.external_ids?.imdb_id || p.imdb_id || null,
      instagram_id: p.external_ids?.instagram_id || null,
      twitter_id: p.external_ids?.twitter_id || null
    },
    knownFor,
    collaborators,
    filmography: {
      acting: sortNewest(actingList),
      production: sortNewest(productionList),
      crew: sortNewest(crewList),
      appearances: sortNewest(appearancesList)
    },
    films,
    tvShows,
    collections
  };
}

module.exports = { enabled, animeArt, collection, film, companyId, keywordId, search, details, LANGS, PROVIDERS, ANIME_KEYWORD, STREAM_PROVIDERS, THEMES, genreList, trending, trendingToday, trendingOf, popular, topRated, discover, searchAll, recommendations, themeOf, themeFilter, themeTiles, moviesBetween, showsOn, titlePage, originalLanguage, personPage, season, logo, attachLogos, searchPeople };
