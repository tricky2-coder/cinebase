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

// Small in-memory cache (per server instance) so pages stay fast and well under TMDB's rate limits
const cache = new Map();
const CACHE_MAX = 500;
async function cached(cacheKey, ttlMs, fn) {
  const hit = cache.get(cacheKey);
  if (hit && hit.exp > Date.now()) return hit.value;
  const value = await fn();
  cache.delete(cacheKey);
  cache.set(cacheKey, { exp: Date.now() + ttlMs, value });
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
  return value;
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

// Streaming provider catalogue using the official 512px app icons from the TV app (Providers.kt)
const PROVIDERS = [
  { id: '8', name: 'Netflix', short: 'N', logo: 'https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/e0/ae/ba/e0aebafc-ce8d-c03a-24e2-4170b869db28/AppIcon-0-0-1x_U007epad-0-1-0-sRGB-0-85-220.png/512x512bb.jpg', bg: '#09090b', fg: '#e50914' },
  { id: '9', name: 'Prime Video', short: 'prime', logo: 'https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/72/40/2a/72402a2e-2d1c-3fdc-8df0-cf763901294a/AppIcon-0-0-1x_U007epad-0-1-0-0-85-220.png/512x512bb.jpg', bg: '#00a8e1', fg: '#ffffff' },
  { id: '337', name: 'Disney+', short: 'D+', logo: 'https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/0f/82/9c/0f829cae-8083-b346-c954-33ccde053237/AppIcon-0-0-1x_U007emarketing-0-8-0-0-0-85-220.png/512x512bb.jpg', bg: '#061a44', fg: '#68b5ff' },
  { id: '350', name: 'Apple TV+', short: 'tv+', logo: 'https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/a2/74/61/a274610a-1537-0429-df1b-afacfad5a478/tvCalistoga-0-0-1x_U007epad-0-1-0-sRGB-85-220.png/512x512bb.jpg', bg: '#111114', fg: '#ffffff' },
  { id: '15', name: 'Hulu', short: 'hulu', logo: 'https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/a8/77/99/a87799ae-08bd-7e07-5fa8-9d85ee57a436/HuluAppIcon-0-0-1x_U007emarketing-0-8-0-85-220.png/512x512bb.jpg', bg: '#0c1f16', fg: '#1ce783' },
  { id: '1899', name: 'HBO Max', short: 'MAX', logo: 'https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/9f/06/36/9f0636f9-2a00-d362-c93b-7bd6429f32d5/AppIcon-0-0-1x_U007epad-0-1-85-220.png/512x512bb.jpg', bg: '#0d1547', fg: '#818cf8' },
  { id: '531', name: 'Paramount+', short: 'P+', logo: 'https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/f9/55/54/f9555407-af3e-ee36-4be4-dee2100b3929/P_U002bAppIcon-0-0-1x_U007emarketing-0-8-0-0-85-220.png/512x512bb.jpg', bg: '#0064ff', fg: '#ffffff' },
  { id: '386', name: 'Peacock', short: 'peacock', logo: 'https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/3d/3f/b8/3d3fb81a-4088-0d6e-6986-05ec11838a59/AppIcon-0-0-1x_U007epad-0-1-0-85-220.png/512x512bb.jpg', bg: '#121216', fg: '#facc15' },
  { id: 'anime', name: 'Crunchyroll', short: 'CR', logo: 'https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/8c/1a/2c/8c1a2c0c-e2d3-b1f4-125d-9130f284825c/AppIcon-0-0-1x_U007epad-0-1-0-85-220.png/512x512bb.jpg', bg: '#f47521', fg: '#ffffff', href: '/anime' },
  { id: '43', name: 'Starz', short: 'STARZ', logo: 'https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/a7/f6/2a/a7f62aa5-8823-f6cd-a047-109aa168d2a8/AppIcon-0-0-1x_U007epad-0-1-0-85-220.png/512x512bb.jpg', bg: '#0b1014', fg: '#e4e4e7' },
  { id: '526', name: 'AMC+', short: 'AMC+', bg: '#18181b', fg: '#f97316' },
  { id: '11', name: 'MUBI', short: 'MUBI', bg: '#0a0a23', fg: '#ffffff' },
  { id: '99', name: 'Shudder', short: 'SHUD', bg: '#1a0505', fg: '#ef4444' },
  { id: '73', name: 'Tubi', short: 'tubi', bg: '#20083a', fg: '#e879f9' }
];

// Full TMDB record, shared by the admin auto-fill, the enrich job and the public title pages
const raw = (media, id) => cached(`full:${media}:${id}`, 6 * HOUR, () =>
  call(`/${media === 'tv' ? 'tv' : 'movie'}/${id}`, { append_to_response: 'credits,videos,watch/providers,external_ids,recommendations' }));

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
    genre: GENRE_MAP[g] || g || '',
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
const popular = media => listPage(`/${media}/popular`, {}, media);
const topRated = media => listPage(`/${media}/top_rated`, {}, media);
const searchAll = (query, page = 1) => listPage('/search/multi', { query, page }, null);

function discover(media, { genre, year, language, sort, page = 1, keywords, provider, minRating }) {
  const isTv = media === 'tv';
  const p = { page };
  if (keywords) p.with_keywords = keywords;
  if (provider && /^\d+$/.test(String(provider))) {
    p.with_watch_providers = String(provider);
    p.watch_region = 'US';
  }
  if (minRating && !Number.isNaN(Number(minRating))) {
    p['vote_average.gte'] = Number(minRating);
    p['vote_count.gte'] = 40;
  }
  if (sort === 'rating') {
    p.sort_by = 'vote_average.desc';
    // Enough votes to be meaningful; regional/yearly slices have far fewer voters
    p['vote_count.gte'] = Math.max(Number(p['vote_count.gte']) || 0, language || year ? 20 : isTv ? 100 : 300);
  } else if (sort === 'newest') {
    p.sort_by = isTv ? 'first_air_date.desc' : 'primary_release_date.desc';
    p[isTv ? 'first_air_date.lte' : 'primary_release_date.lte'] = new Date().toISOString().slice(0, 10);
    p['vote_count.gte'] = Math.max(Number(p['vote_count.gte']) || 0, 10);
  } else {
    p.sort_by = 'popularity.desc';
    if (keywords) p['vote_count.gte'] = Math.max(Number(p['vote_count.gte']) || 0, 50); // keeps obscure/adult-leaning titles out of anime lists
  }
  if (genre) p.with_genres = genre;
  if (year) p[isTv ? 'first_air_date_year' : 'primary_release_year'] = year;
  if (language) p.with_original_language = language;
  return listPage(`/discover/${media}`, p, media);
}

// Everything a public title page needs
async function titlePage(media, id) {
  const [d, names] = await Promise.all([raw(media, id), genreNames()]);
  return {
    item: mapDetails(media, d),
    // Japanese animation -> offer the AniList-based anime player
    isAnime: d.original_language === 'ja' && (d.genres || []).some(g => g.id === 16),
    similar: (d.recommendations?.results || []).filter(r => isTitle(r, media)).slice(0, 20).map(r => toCard(r, media, names)),
    cast: (d.credits?.cast || []).slice(0, 20).map(c => ({
      id: c.id,
      name: c.name,
      character: c.character || '',
      photo: c.profile_path ? `${IMG}/w185${c.profile_path}` : null
    })),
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
    still: e.still_path ? `${IMG}/w300${e.still_path}` : null,
    runtime: e.runtime || null,
    air_date: e.air_date || null,
    aired: !!e.air_date && e.air_date <= today,
    overview: e.overview || ''
  }));
});

// Lightweight trailer fetch for hover previews (only fetches videos, avoiding heavy full details)
const trailer = (media, id) => cached(`trailer:${media}:${id}`, 24 * HOUR, async () => {
  const d = await call(`/${media === 'tv' ? 'tv' : 'movie'}/${id}/videos`);
  const v = (d.results || []).find(v => v.site === 'YouTube' && v.type === 'Trailer')
    || (d.results || []).find(v => v.site === 'YouTube');
  return v?.key || null;
});

// Title-treatment logo (the stylised title art Netflix / Apple TV put on their heroes).
// English first, then language-neutral; null when TMDB has none so views fall back to text.
const logo = (media, id) => cached(`logo:${media}:${id}`, 24 * HOUR, async () => {
  const d = await call(`/${media === 'tv' ? 'tv' : 'movie'}/${id}/images`, { include_image_language: 'en,null' });
  const logos = d.logos || [];
  const best = list => list.sort((a, b) => (b.vote_average || 0) - (a.vote_average || 0))[0];
  const pick = best(logos.filter(l => l.iso_639_1 === 'en')) || best(logos.filter(l => !l.iso_639_1));
  return pick ? `${IMG}/w500${pick.file_path}` : null;
});

// Adds logo_url to TMDB cards in place. Never holds a page up for long: a slow lookup
// just leaves that title on its text heading.
async function attachLogos(items, ms = 2500) {
  if (!enabled() || !items?.length) return items;
  const timeout = new Promise(r => setTimeout(r, ms, null));
  await Promise.all(items.map(async it => {
    if (!it || !it.tmdb_id || it.anilist_id || it.logo_url) return;
    try { it.logo_url = await Promise.race([logo(it.type === 'Series' ? 'tv' : 'movie', it.tmdb_id), timeout]); }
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
      genre: GENRE_MAP[g] || g || '',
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

module.exports = { enabled, search, details, LANGS, PROVIDERS, ANIME_KEYWORD, genreList, trending, popular, topRated, discover, searchAll, titlePage, personPage, season, trailer, logo, attachLogos };
