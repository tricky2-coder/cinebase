// AniList (https://anilist.co) — the anime catalogue. No key needed. Anime play through
// Vidy's /anime/{anilistId}/{episode} route, so anime titles use AniList ids end to end.
// AniList allows ~30 requests/minute per server, so everything is cached for hours.
const API = 'https://graphql.anilist.co';
const HOUR = 60 * 60 * 1000;
const EPISODE_CHUNK = 100; // long shows get episode tabs 1–100, 101–200, …

const GENRES = ['Action', 'Adventure', 'Comedy', 'Drama', 'Fantasy', 'Horror', 'Mahou Shoujo', 'Mecha', 'Music', 'Mystery', 'Psychological', 'Romance', 'Sci-Fi', 'Slice of Life', 'Sports', 'Supernatural', 'Thriller'];
const SORTS = { popular: 'POPULARITY_DESC', trending: 'TRENDING_DESC', rating: 'SCORE_DESC', newest: 'START_DATE_DESC' };
const SEASONS = ['WINTER', 'SPRING', 'SUMMER', 'FALL'];
const FORMATS = { TV: 'TV', TV_SHORT: 'TV Short', MOVIE: 'Movie', SPECIAL: 'Special', OVA: 'OVA', ONA: 'ONA', MUSIC: 'Music' };

const cache = new Map();
const staleCache = new Map();
const inflight = new Map();
const CACHE_MAX = 350;
async function cached(key, ttlMs, fn) {
  const hit = cache.get(key);
  if (hit && hit.exp > Date.now()) return hit.value;
  if (inflight.has(key)) return inflight.get(key);
  const p = (async () => {
    try {
      const value = await fn();
      cache.delete(key);
      cache.set(key, { exp: Date.now() + ttlMs, value });
      staleCache.delete(key);
      staleCache.set(key, value);
      if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
      if (staleCache.size > CACHE_MAX) staleCache.delete(staleCache.keys().next().value);
      return value;
    } catch (err) {
      // Serve slightly stale data instead of failing user navigation on transient 429 / 5xx bursts
      if ((err?.status === 429 || (err?.status >= 500 && err?.status < 600)) && staleCache.has(key)) {
        return staleCache.get(key);
      }
      throw err;
    } finally {
      inflight.delete(key);
    }
  })();
  inflight.set(key, p);
  return p;
}

async function gql(query, variables) {
  let res;
  let json = {};
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      res = await fetch(API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ query, variables }),
        signal: AbortSignal.timeout(12000)
      });
      json = await res.json().catch(() => ({}));
      if (res.status === 429 && attempt < 2) {
        const retryHdr = Number(res.headers.get('retry-after')) || 0;
        const waitMs = Math.min(2000, Math.max(400, retryHdr ? retryHdr * 1000 : 650 * (attempt + 1)));
        await new Promise(r => setTimeout(r, waitMs));
        continue;
      }
      break;
    } catch (e) {
      if (attempt === 2) throw e;
      await new Promise(r => setTimeout(r, 250 * (attempt + 1)));
    }
  }
  if (!res.ok || json.errors) {
    const status = res.status === 200 ? (json.errors?.[0]?.status || 500) : res.status;
    throw Object.assign(new Error(`AniList ${status}: ${json.errors?.[0]?.message || res.statusText}`), { status });
  }
  return json.data;
}

const CARD_FIELDS = `id title { romaji english } format episodes seasonYear averageScore status
  coverImage { large extraLarge color } bannerImage genres description(asHtml: false) trailer { id site }`;

const HUB_FIELDS = `id title { romaji english native } format episodes duration seasonYear startDate { year } averageScore status
  coverImage { large extraLarge color } bannerImage genres description(asHtml: false) trailer { id site }
  nextAiringEpisode { episode airingAt } isAdult`;

// AniList's own main colour for a cover: its image host doesn't let pages read pixels
const artColor = m => (/^#[0-9a-f]{6}$/i.test(m.coverImage?.color || '') ? m.coverImage.color : null);
const titleOf = m => m.title.english || m.title.romaji;
const stripHtml = s => (s || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/\n{3,}/g, '\n\n').trim();

const SHORT_FORMATS = { TV: 'TV', TV_SHORT: 'TV', MOVIE: 'MOVIE', SPECIAL: 'SPEC', OVA: 'OVA', ONA: 'ONA', MUSIC: 'MUSIC' };

function toHubCard(m) {
  const trailerKey = m.trailer?.site === 'youtube' && /^[\w-]{11}$/.test(m.trailer.id) ? m.trailer.id : null;
  const aired = availableEpisodes(m);
  const en = m.title?.english || m.title?.romaji || 'Untitled';
  const jp = m.title?.romaji || en;
  return {
    id: m.id,
    anilist_id: m.id,
    href: `/a/${m.id}`,
    title: en,
    title_en: en,
    title_jp: jp,
    type: m.format === 'MOVIE' ? 'Anime Movie' : 'Anime',
    format: m.format || 'TV',
    format_label: SHORT_FORMATS[m.format] || 'TV',
    duration: m.duration || (m.format === 'MOVIE' ? null : 24),
    status: m.status || 'FINISHED',
    is_airing: m.status === 'RELEASING',
    is_upcoming: m.status === 'NOT_YET_RELEASED',
    episodes_aired: aired,
    episodes_total: m.episodes || (m.format === 'MOVIE' ? 1 : null),
    next_ep: m.nextAiringEpisode?.episode || null,
    next_airing_at: m.nextAiringEpisode?.airingAt || null,
    genre: m.genres?.[0] || '',
    genres: m.genres || [],
    release_year: m.seasonYear || m.startDate?.year || '',
    rating: m.averageScore ? (Math.round(m.averageScore) / 10).toFixed(1) : null,
    language: 'Japanese',
    synopsis: stripHtml(m.description) || null,
    poster_url: m.coverImage?.large || m.coverImage?.extraLarge || null,
    poster_large: m.coverImage?.extraLarge || null,
    backdrop_url: m.bannerImage || m.coverImage?.extraLarge || m.coverImage?.large || null,
    has_banner: Boolean(m.bannerImage),
    art_color: artColor(m),
    trailer_key: trailerKey
  };
}

// Single batched AniList query for the Re:ANIME-style Anime Hub (minimizes rate-limit usage)
function hub() {
  return cached('anime:hub:v1', 2 * HOUR, async () => {
    const d = await gql(`query {
      trending: Page(page: 1, perPage: 16) {
        media(type: ANIME, isAdult: false, format_in: [TV, TV_SHORT, ONA], status_not: NOT_YET_RELEASED, genre_not_in: ["Hentai"], sort: [TRENDING_DESC, POPULARITY_DESC]) {
          ${HUB_FIELDS}
        }
      }
      airing: Page(page: 1, perPage: 24) {
        media(type: ANIME, isAdult: false, format_in: [TV, TV_SHORT, ONA], status: RELEASING, genre_not_in: ["Hentai"], sort: [TRENDING_DESC, POPULARITY_DESC]) {
          ${HUB_FIELDS}
        }
      }
      newest: Page(page: 1, perPage: 24) {
        media(type: ANIME, isAdult: false, format_in: [TV, TV_SHORT, ONA, OVA, SPECIAL], status_not: NOT_YET_RELEASED, popularity_greater: 1500, genre_not_in: ["Hentai"], sort: [START_DATE_DESC]) {
          ${HUB_FIELDS}
        }
      }
      upcoming: Page(page: 1, perPage: 24) {
        media(type: ANIME, isAdult: false, status: NOT_YET_RELEASED, genre_not_in: ["Hentai"], sort: [POPULARITY_DESC]) {
          ${HUB_FIELDS}
        }
      }
      topPopular: Page(page: 1, perPage: 10) {
        media(type: ANIME, isAdult: false, format_in: [TV, TV_SHORT, ONA, MOVIE], status_not: NOT_YET_RELEASED, genre_not_in: ["Hentai"], sort: [POPULARITY_DESC]) {
          ${HUB_FIELDS}
        }
      }
      topRated: Page(page: 1, perPage: 10) {
        media(type: ANIME, isAdult: false, format_in: [TV, TV_SHORT, ONA, MOVIE], status_not: NOT_YET_RELEASED, popularity_greater: 5000, genre_not_in: ["Hentai"], sort: [SCORE_DESC]) {
          ${HUB_FIELDS}
        }
      }
      movies: Page(page: 1, perPage: 12) {
        media(type: ANIME, isAdult: false, format: MOVIE, status_not: NOT_YET_RELEASED, genre_not_in: ["Hentai"], sort: [POPULARITY_DESC]) {
          ${HUB_FIELDS}
        }
      }
    }`);

    const mapList = p => (p?.media || []).map(toHubCard);
    const trending = mapList(d.trending);
    const withBanner = trending.filter(x => x.has_banner);
    const hero = (withBanner.length >= 5 ? withBanner : trending).slice(0, 10);

    return {
      hero,
      latest: mapList(d.airing),
      newest: mapList(d.newest),
      upcoming: mapList(d.upcoming),
      movies: mapList(d.movies),
      trending: {
        day: trending.slice(0, 10),
        week: mapList(d.topPopular),
        month: mapList(d.topRated)
      }
    };
  });
}

// Full current calendar week (MON–SUN) airing schedule in 1 batched AniList query
function weeklySchedule() {
  const now = new Date();
  const utcYear = now.getUTCFullYear();
  const utcMonth = now.getUTCMonth();
  const utcDate = now.getUTCDate();
  const utcDow = now.getUTCDay(); // 0=Sun..6=Sat
  const diffToMon = (utcDow + 6) % 7; // Mon=0..Sun=6
  const monStartSec = Math.floor(Date.UTC(utcYear, utcMonth, utcDate - diffToMon) / 1000);
  const todayIdx = diffToMon;
  const cacheKey = `anime:weekly:${monStartSec}`;

  return cached(cacheKey, 30 * 60 * 1000, async () => {
    const vars = {};
    const decl = [];
    const body = [];
    for (let i = 0; i < 7; i++) {
      vars[`s${i}`] = monStartSec + i * 86400;
      vars[`e${i}`] = monStartSec + (i + 1) * 86400 - 1;
      decl.push(`$s${i}: Int`, `$e${i}: Int`);
      body.push(`d${i}: Page(page: 1, perPage: 35) {
        airingSchedules(airingAt_greater: $s${i}, airingAt_lesser: $e${i}, sort: [TIME]) {
          airingAt
          episode
          media {
            id
            title { romaji english }
            format
            episodes
            isAdult
            popularity
            averageScore
            genres
            description(asHtml: false)
            coverImage { large extraLarge }
            bannerImage
          }
        }
      }`);
    }

    const d = await gql(`query (${decl.join(', ')}) { ${body.join('\n')} }`, vars);
    const days = Array.from({ length: 7 }, (_, i) => {
      const startSec = monStartSec + i * 86400;
      const dt = new Date(startSec * 1000);
      const dow = dt.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }).toUpperCase();
      const dayNum = String(dt.getUTCDate()).padStart(2, '0');
      const items = (d?.[`d${i}`]?.airingSchedules || [])
        .filter(x => x.media && !x.media.isAdult && !(x.media.genres || []).includes('Hentai'))
        .sort((a, b) => a.airingAt - b.airingAt)
        .map(x => {
          const m = x.media;
          const en = m.title?.english || m.title?.romaji || 'Untitled';
          const jp = m.title?.romaji || en;
          const syn = stripHtml(m.description);
          return {
            id: m.id,
            href: `/a/${m.id}`,
            title_en: en,
            title_jp: jp,
            format: m.format || 'TV',
            format_label: SHORT_FORMATS[m.format] || 'TV',
            episode: x.episode,
            total_episodes: m.episodes || null,
            airingAt: x.airingAt,
            rating: m.averageScore ? (Math.round(m.averageScore) / 10).toFixed(1) : null,
            genres: (m.genres || []).slice(0, 3),
            synopsis: syn ? syn.slice(0, 240) : '',
            poster_url: m.coverImage?.large || m.coverImage?.extraLarge || null,
            backdrop_url: m.bannerImage || m.coverImage?.extraLarge || null
          };
        });
      return { key: `d${i}`, index: i, dow, dayNum, startSec, isToday: i === todayIdx, items };
    });

    const heroBackdrop = days.flatMap(dy => dy.items).find(it => it.backdrop_url)?.backdrop_url || null;
    return { days, todayIndex: todayIdx, heroBackdrop };
  });
}

// Episodes airing between two moments (unix seconds), in time order
function airingBetween(from, to) {
  return cached(`anime:airing:${from}:${to}`, 30 * 60 * 1000, async () => {
    const d = await gql(`query ($from: Int, $to: Int) {
      Page(page: 1, perPage: 50) {
        airingSchedules(airingAt_greater: $from, airingAt_lesser: $to, sort: [TIME]) {
          airingAt episode
          media { id title { romaji english } format episodes isAdult popularity averageScore genres coverImage { large } bannerImage }
        }
      }
    }`, { from: from - 1, to });
    return (d.Page?.airingSchedules || [])
      .filter(x => x.media && !x.media.isAdult && !(x.media.genres || []).includes('Hentai'))
      .map(x => ({
        id: x.media.id,
        href: `/a/${x.media.id}`,
        title: titleOf(x.media) || 'Untitled',
        airingAt: x.airingAt,
        episode: `Episode ${x.episode}${x.media.episodes ? ` of ${x.media.episodes}` : ''}`,
        genre: x.media.genres?.[0] || '',
        rating: x.media.averageScore ? Math.round(x.media.averageScore) / 10 : null,
        popularity: x.media.popularity || 0,
        poster_url: x.media.coverImage?.large || null,
        backdrop_url: x.media.bannerImage || null
      }));
  });
}

// 5-day rolling airing schedule (kept for compatibility)
function schedule() {
  const nowSec = Math.floor(Date.now() / 1000);
  const utcDayStart = Math.floor(nowSec / 86400) * 86400;
  const cacheKey = `anime:sched:${utcDayStart}`;
  return cached(cacheKey, 30 * 60 * 1000, async () => {
    const offsets = [-1, 0, 1, 2, 3];
    const vars = {};
    const decl = [];
    const body = [];
    offsets.forEach((off, i) => {
      vars[`s${i}`] = utcDayStart + off * 86400;
      vars[`e${i}`] = utcDayStart + (off + 1) * 86400 - 1;
      decl.push(`$s${i}: Int`, `$e${i}: Int`);
      body.push(`d${i}: Page(page: 1, perPage: 30) {
        airingSchedules(airingAt_greater: $s${i}, airingAt_lesser: $e${i}, sort: [TIME]) {
          airingAt
          episode
          media {
            id
            title { romaji english }
            format
            isAdult
            popularity
            genres
            coverImage { large }
          }
        }
      }`);
    });
    const d = await gql(`query (${decl.join(', ')}) { ${body.join('\n')} }`, vars);
    const days = offsets.map((off, i) => {
      const startSec = utcDayStart + off * 86400;
      const dt = new Date(startSec * 1000);
      const dow = dt.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }).toUpperCase();
      const dayNum = String(dt.getUTCDate()).padStart(2, '0');
      const items = (d?.[`d${i}`]?.airingSchedules || [])
        .filter(x => x.media && !x.media.isAdult && !(x.media.genres || []).includes('Hentai'))
        .sort((a, b) => a.airingAt - b.airingAt)
        .map(x => ({
          id: x.media.id,
          href: `/a/${x.media.id}`,
          title_en: x.media.title?.english || x.media.title?.romaji || 'Untitled',
          title_jp: x.media.title?.romaji || x.media.title?.english || 'Untitled',
          format_label: SHORT_FORMATS[x.media.format] || 'TV',
          episode: x.episode,
          airingAt: x.airingAt,
          poster_url: x.media.coverImage?.large || null
        }));
      return { key: `d${i}`, offset: off, dow, dayNum, startSec, items };
    });
    return { days, defaultIndex: 1 }; // today
  });
}

// Re-export enhanced card list for browse/search in Re:ANIME style
async function browseHub({ sort = 'popular', genre, format, year, season, status, search, page = 1, perPage = 24 } = {}) {
  const filters = {
    genre: genre || null,
    format: format && FORMATS[format] ? format : null,
    formatIn: !format ? null : (format === 'series' ? ['TV', 'TV_SHORT', 'ONA'] : null),
    year: year ? Number(year) : null,
    season: SEASONS.includes(season) ? season : null,
    search: search || null,
    status: status && ['RELEASING', 'FINISHED', 'NOT_YET_RELEASED'].includes(status) ? status : null,
    statusNot: !status ? null : null,
    minPopularity: sort === 'rating' && !search ? 5000 : null
  };
  if (filters.format === 'series') filters.format = null;
  const used = Object.keys(filters).filter(k => filters[k] != null);
  const decl = ['$page: Int', '$perPage: Int', '$sort: [MediaSort]', ...used.map(k => `$${k}: ${k === 'status' ? 'MediaStatus' : FILTERS[k][0]}`)].join(', ');
  const args = ['type: ANIME', 'isAdult: false', 'sort: $sort', 'genre_not_in: ["Hentai"]', ...used.map(k => `${k === 'status' ? 'status' : FILTERS[k][1]}: $${k}`)].join(', ');
  const vars = { page, perPage, sort: search ? ['SEARCH_MATCH', 'POPULARITY_DESC'] : [SORTS[sort] || SORTS.popular] };
  for (const k of used) vars[k] = filters[k];
  return cached(`browsehub:${JSON.stringify(vars)}`, 2 * HOUR, async () => {
    const d = await gql(`query (${decl}) {
      Page(page: $page, perPage: $perPage) {
        pageInfo { total lastPage currentPage }
        media(${args}) { ${HUB_FIELDS} }
      }
    }`, vars);
    const p = d.Page;
    return { page: p.pageInfo.currentPage || page, pages: Math.max(1, Math.min(p.pageInfo.lastPage || 1, 500)), total: p.pageInfo.total || 0, items: (p.media || []).map(toHubCard) };
  });
}

// AniList media -> the card shape used by views/site/_card.ejs
function toCard(m) {
  const trailerKey = m.trailer?.site === 'youtube' && /^[\w-]{11}$/.test(m.trailer.id) ? m.trailer.id : null;
  return {
    id: m.id,
    anilist_id: m.id,
    href: `/a/${m.id}`,
    title: titleOf(m),
    type: m.format === 'MOVIE' ? 'Anime Movie' : 'Anime',
    genre: m.genres?.[0] || '',
    release_year: m.seasonYear || '',
    rating: m.averageScore ? Math.round(m.averageScore) / 10 : null,
    language: 'Japanese',
    synopsis: stripHtml(m.description) || null,
    poster_url: m.coverImage?.large || null,
    poster_large: m.coverImage?.extraLarge || null, // its name can differ, so it can't be made up from poster_url
    backdrop_url: m.bannerImage || m.coverImage?.extraLarge || null,
    art_color: artColor(m),
    trailer_key: trailerKey
  };
}

// One page of anime. opts: { sort, genre, format ('MOVIE' | 'series'), year, search, page }
// Only filters in use go into the query: AniList rejects some arguments when they are null.
const FILTERS = {
  genre: ['String', 'genre'],
  format: ['MediaFormat', 'format'],
  formatIn: ['[MediaFormat]', 'format_in'],
  year: ['Int', 'seasonYear'],
  season: ['MediaSeason', 'season'],
  search: ['String', 'search'],
  statusNot: ['MediaStatus', 'status_not'],
  minPopularity: ['Int', 'popularity_greater']
};
function list({ sort = 'popular', genre, format, year, search, page = 1, perPage = 20 } = {}) {
  const filters = {
    genre: genre || null,
    format: format === 'MOVIE' ? 'MOVIE' : null,
    formatIn: format === 'series' ? ['TV', 'TV_SHORT', 'ONA'] : null,
    year: year ? Number(year) : null,
    search: search || null,
    statusNot: 'NOT_YET_RELEASED',                        // upcoming titles can't be watched yet
    minPopularity: sort === 'rating' && !search ? 5000 : null // top rated needs enough votes to mean something
  };
  const used = Object.keys(filters).filter(k => filters[k] != null);
  const vars = { page, perPage, sort: search ? ['SEARCH_MATCH', 'POPULARITY_DESC'] : [SORTS[sort] || SORTS.popular] };
  for (const k of used) vars[k] = filters[k];
  const decl = ['$page: Int', '$perPage: Int', '$sort: [MediaSort]', ...used.map(k => `$${k}: ${FILTERS[k][0]}`)].join(', ');
  const args = ['type: ANIME', 'isAdult: false', 'sort: $sort', 'genre_not_in: ["Hentai"]', ...used.map(k => `${FILTERS[k][1]}: $${k}`)].join(', ');
  return cached(`list:${JSON.stringify(vars)}`, 3 * HOUR, async () => {
    const d = await gql(`query (${decl}) {
      Page(page: $page, perPage: $perPage) {
        pageInfo { total lastPage currentPage }
        media(${args}) { ${CARD_FIELDS} }
      }
    }`, vars);
    const p = d.Page;
    return { page: p.pageInfo.currentPage || page, pages: Math.max(1, Math.min(p.pageInfo.lastPage || 1, 500)), total: p.pageInfo.total || 0, items: p.media.map(toCard) };
  });
}

// Full anime record (title page, episode list, hover-preview trailer)
const media = id => cached(`media:${id}`, 6 * HOUR, async () => (await gql(`query ($id: Int) {
  Media(id: $id, type: ANIME) {
    ${CARD_FIELDS}
    title { romaji english native } status duration season
    startDate { year month day } endDate { year month day }
    studios(isMain: true) { nodes { name } }
    nextAiringEpisode { episode airingAt }
    streamingEpisodes { title thumbnail }
    staff(sort: [RELEVANCE], perPage: 10) { edges { role node { id name { full } image { large } } } }
    characters(sort: [ROLE, RELEVANCE], perPage: 12) {
      edges { role node { name { full } image { large } } voiceActors(language: JAPANESE) { id name { full } } }
    }
    relations { edges { relationType node { ${CARD_FIELDS} type } } }
    recommendations(perPage: 12, sort: RATING_DESC) { nodes { mediaRecommendation { ${CARD_FIELDS} } } }
  }
}`, { id: Number(id) })).Media);

// Episodes that can be watched now: aired so far for running shows, otherwise the total (null = unknown)
function availableEpisodes(m) {
  if (m.format === 'MOVIE') return 1;
  if (m.nextAiringEpisode?.episode) return m.nextAiringEpisode.episode - 1;
  if (m.episodes) return m.episodes;
  // Running show without a schedule (e.g. on break): fall back to the highest numbered streaming episode
  const nums = (m.streamingEpisodes || []).map(e => parseInt((e.title.match(/Episode\s+(\d+)/i) || [])[1], 10)).filter(Boolean);
  return nums.length ? Math.max(...nums) : null;
}

const RELATION_LABELS = { PREQUEL: 'Prequel', SEQUEL: 'Sequel', PARENT: 'Main story', SIDE_STORY: 'Side story', SPIN_OFF: 'Spin-off', ALTERNATIVE: 'Alternative', SUMMARY: 'Summary' };

// Everything the anime title page needs
async function titlePage(id) {
  const m = await media(id);
  if (!m) throw Object.assign(new Error('AniList 404'), { status: 404 });
  const count = availableEpisodes(m);
  const isMovie = m.format === 'MOVIE';
  const effectiveCount = count || (isMovie ? 1 : 24);
  const item = {
    ...toCard(m),
    type: isMovie ? 'Movie' : 'Series',          // drives the player (single video vs episodes)
    kind: FORMATS[m.format] ? `Anime · ${FORMATS[m.format]}` : 'Anime',
    seasons: null,
    duration_min: m.duration || null,
    status: { FINISHED: 'Ended', RELEASING: 'Ongoing', NOT_YET_RELEASED: 'Upcoming', CANCELLED: 'Ended', HIATUS: 'On hiatus' }[m.status] || 'Released',
    platform: m.studios?.nodes?.[0]?.name || '',
    director: null,
    cast_members: null,
    trailer_key: m.trailer?.site === 'youtube' && /^[\w-]{11}$/.test(m.trailer.id) ? m.trailer.id : null,
    native_title: m.title.native || null,
    episode_count: count
  };
  // Episode "seasons": one tab for short shows, 100-episode tabs for long ones
  const seasons = isMovie ? null : Array.from({ length: Math.ceil(effectiveCount / EPISODE_CHUNK) }, (_, i) => {
    const start = i * EPISODE_CHUNK + 1, end = Math.min(effectiveCount, start + EPISODE_CHUNK - 1);
    return { n: i + 1, name: effectiveCount <= EPISODE_CHUNK ? 'Episodes' : `${start}–${end}`, episodes: end - start + 1, start };
  });

  const named = new Map();
  for (const e of m.streamingEpisodes || []) {
    const [, num, name] = e.title.match(/Episode\s+(\d+)\s*-\s*(.*)/i) || [];
    if (num) named.set(Number(num), { name: name.trim(), still: e.thumbnail });
  }
  const day = d => (d?.year && d.month && d.day ? [d.year, String(d.month).padStart(2, '0'), String(d.day).padStart(2, '0')].join('-') : null);
  const facts = {
    genres: (m.genres || []).map(g => ({ name: g, href: `/anime/browse?genre=${encodeURIComponent(g)}` })),
    certificate: '',
    status: { FINISHED: 'Finished', RELEASING: 'Airing', NOT_YET_RELEASED: 'Not yet released', CANCELLED: 'Cancelled', HIATUS: 'On hiatus' }[m.status] || '',
    from: day(m.startDate), to: isMovie ? null : day(m.endDate), running: m.status === 'RELEASING',
    episodes: isMovie ? null : m.episodes || count,
    // AniList knows the exact moment (unix seconds) the next episode airs
    next: !isMovie && m.nextAiringEpisode?.episode && m.nextAiringEpisode.airingAt
      ? { e: m.nextAiringEpisode.episode, at: m.nextAiringEpisode.airingAt, date: new Date(m.nextAiringEpisode.airingAt * 1000).toISOString().slice(0, 10) } : null,
    networks: [],
    videos: item.trailer_key ? [{ key: item.trailer_key, name: 'Trailer', type: 'Trailer' }] : []
  };
  // Staff, one card per person: director, series composition, music, character design …
  const crew = new Map();
  for (const e of m.staff?.edges || []) {
    if (!e?.node?.id || !e.role) continue;
    const role = e.role.replace(/\s*\(.*\)\s*$/, '').trim(); // "Key Animation (ep 3)" -> "Key Animation"
    const photo = e.node.image?.large && !/\/default\.jpg$/.test(e.node.image.large) ? e.node.image.large : null;
    const cur = crew.get(e.node.id) || { vaId: e.node.id, name: e.node.name?.full || '', jobs: [], photo };
    if (role && !cur.jobs.includes(role)) cur.jobs.push(role);
    crew.set(e.node.id, cur);
  }
  const LEAD = [/^director$/i, /composition/i, /^original (creator|story|work)/i, /character design/i, /^music/i, /script|screenplay/i];
  const rankOf = p => Math.min(...p.jobs.map(j => { const i = LEAD.findIndex(r => r.test(j)); return i < 0 ? LEAD.length : i; }));
  const firstChunkCount = Math.min(effectiveCount, EPISODE_CHUNK);
  const initialEpisodes = isMovie ? null : Array.from({ length: firstChunkCount }, (_, i) => {
    const n = i + 1;
    return { n, name: named.get(n)?.name || `Episode ${n}`, still: named.get(n)?.still || null, runtime: m.duration || null, air_date: null, aired: true };
  });

  return {
    item,
    facts,
    seasons,
    initialEpisodes,
    cast: (m.characters?.edges || []).map(e => ({
      vaId: e.voiceActors?.[0]?.id || null,
      name: e.node.name.full,
      character: e.voiceActors?.[0]?.name.full ? `CV: ${e.voiceActors[0].name.full}` : (e.role === 'MAIN' ? 'Main' : ''),
      photo: e.node.image?.large || null
    })),
    crew: [...crew.values()].filter(p => p.name && p.jobs.length).sort((a, b) => rankOf(a) - rankOf(b)).slice(0, 10).map(p => ({ ...p, job: p.jobs.join(', ') })),
    related: (m.relations?.edges || [])
      .filter(e => e.node.type === 'ANIME' && RELATION_LABELS[e.relationType])
      .map(e => ({ ...toCard(e.node), type: RELATION_LABELS[e.relationType] })),
    similar: (m.recommendations?.nodes || []).map(n => n.mediaRecommendation).filter(Boolean).map(toCard)
  };
}

// Episodes in one tab (chunk) of an anime, with names/thumbnails where AniList has them
async function episodes(id, chunk) {
  const m = await media(id);
  if (!m) throw Object.assign(new Error('AniList 404'), { status: 404 });
  const count = availableEpisodes(m) || 24;
  const start = (chunk - 1) * EPISODE_CHUNK + 1;
  if (start > count && start > 1) throw Object.assign(new Error('No such episodes'), { status: 404 });
  const end = Math.min(count, start + EPISODE_CHUNK - 1);
  const named = new Map();
  for (const e of m.streamingEpisodes || []) {
    const [, num, name] = e.title.match(/Episode\s+(\d+)\s*-\s*(.*)/i) || [];
    if (num) named.set(Number(num), { name: name.trim(), still: e.thumbnail });
  }
  return Array.from({ length: Math.max(1, end - start + 1) }, (_, i) => {
    const n = start + i;
    return { n, name: named.get(n)?.name || `Episode ${n}`, still: named.get(n)?.still || null, runtime: m.duration || null, air_date: null, aired: true };
  });
}

// Best AniList match for a TMDB title (used to link TMDB anime pages to the anime player)
const match = (title, year) => cached(`match:${title}:${year}`, 24 * HOUR, async () => {
  const d = await gql(`query ($search: String) { Page(perPage: 5) { media(type: ANIME, search: $search, isAdult: false, sort: [SEARCH_MATCH]) { id seasonYear format } } }`, { search: title });
  const hits = d.Page.media;
  return (hits.find(h => year && h.seasonYear === Number(year)) || hits[0])?.id || null;
});

// Voice actors and staff, as search shows them. Their pages are /person/anime/:id.
const STAFF_FIELDS = `id name { full } image { large } primaryOccupations
  staffMedia(perPage: 2, sort: [POPULARITY_DESC], type: ANIME) { nodes { title { english romaji } } }
  characterMedia(perPage: 2, sort: [POPULARITY_DESC]) { nodes { title { english romaji } } }`;
const toPerson = s => ({
  id: s.id,
  name: s.name.full,
  href: `/person/anime/${s.id}`,
  role: s.primaryOccupations?.[0] || 'Anime staff',
  known: [...(s.characterMedia?.nodes || []), ...(s.staffMedia?.nodes || [])].map(n => n.title?.english || n.title?.romaji).filter(Boolean)
    .filter((t, i, all) => all.indexOf(t) === i).slice(0, 2),
  photo: s.image?.large && !/\/default\.jpg$/.test(s.image.large) ? s.image.large : null,
  source: 'AniList'
});
// Search: one page of anime (the same titles list() finds) and, on the first page, people with that name.
// One request for both: AniList allows only a few dozen a minute.
function find(search, { page = 1, perPage = 20 } = {}) {
  const withPeople = page === 1;
  const vars = { search, page, perPage, sort: ['SEARCH_MATCH', 'POPULARITY_DESC'] };
  return cached(`find:${JSON.stringify(vars)}`, 3 * HOUR, async () => {
    const d = await gql(`query ($search: String, $page: Int, $perPage: Int, $sort: [MediaSort]) {
      Page(page: $page, perPage: $perPage) {
        pageInfo { total lastPage currentPage }
        media(type: ANIME, isAdult: false, sort: $sort, genre_not_in: ["Hentai"], search: $search, status_not: NOT_YET_RELEASED) { ${CARD_FIELDS} }
      }
      ${withPeople ? `people: Page(perPage: 6) { staff(search: $search, sort: [SEARCH_MATCH, FAVOURITES_DESC]) { ${STAFF_FIELDS} } }` : ''}
    }`, vars);
    const p = d.Page;
    return {
      page: p.pageInfo.currentPage || page, pages: Math.max(1, Math.min(p.pageInfo.lastPage || 1, 500)), total: p.pageInfo.total || 0,
      items: (p.media || []).map(toCard),
      people: (d.people?.staff || []).filter(s => s.name?.full).map(toPerson)
    };
  });
}

// Full anime Voice Actor / Staff detail page mapped into person.ejs shape
async function staffPage(id) {
  const s = await cached(`staff:${id}`, 6 * HOUR, async () => (await gql(`query ($id: Int) {
    Staff(id: $id) {
      id
      name { full native }
      image { large }
      description(asHtml: false)
      dateOfBirth { year month day }
      dateOfDeath { year month day }
      age
      homeTown
      primaryOccupations
      siteUrl
      characterMedia(sort: [POPULARITY_DESC], perPage: 30) {
        edges {
          characterRole
          characters { name { full } }
          node { id type format status title { english romaji } coverImage { large } bannerImage startDate { year month day } averageScore popularity episodes genres }
        }
      }
      staffMedia(sort: [POPULARITY_DESC], perPage: 30) {
        edges {
          staffRole
          node { id type format status title { english romaji } coverImage { large } bannerImage startDate { year month day } averageScore popularity episodes genres }
        }
      }
    }
  }`, { id: Number(id) })).Staff);

  if (!s) throw Object.assign(new Error('AniList Staff 404'), { status: 404 });

  const fmtFuzzy = d => {
    if (!d?.year) return null;
    if (!d.month || !d.day) return String(d.year);
    const dt = new Date(Date.UTC(d.year, d.month - 1, d.day));
    return dt.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  };
  const isoFuzzy = d => d?.year ? `${d.year}-${String(d.month || 1).padStart(2, '0')}-${String(d.day || 1).padStart(2, '0')}` : '';

  const todayStr = new Date().toISOString().slice(0, 10);
  const mapEdge = (node, role) => {
    const isMovie = node.format === 'MOVIE';
    const releaseDate = isoFuzzy(node.startDate);
    const upcoming = node.status === 'NOT_YET_RELEASED' || Boolean((releaseDate && releaseDate > todayStr) || (!releaseDate && !node.averageScore));
    return {
      id: node.id,
      anilist_id: node.id,
      media: isMovie ? 'movie' : 'tv',
      type: isMovie ? 'Anime · Movie' : 'Anime · Series',
      href: `/a/${node.id}`,
      title: node.title?.english || node.title?.romaji || 'Untitled',
      role: role || '',
      genre: node.genres?.[0] || '',
      release_date: releaseDate,
      release_year: node.startDate?.year ? String(node.startDate.year) : '',
      upcoming,
      episode_count: !isMovie ? (node.episodes || null) : null,
      rating: node.averageScore ? Math.round(node.averageScore) / 10 : null,
      popularity: Number(node.popularity) || 0,
      vote_count: Number(node.popularity) || 0,
      poster_url: node.coverImage?.large || null,
      thumb_url: node.coverImage?.large || null,
      backdrop_url: node.bannerImage || node.coverImage?.large || null
    };
  };

  const actingMap = new Map();
  for (const e of s.characterMedia?.edges || []) {
    if (!e.node || e.node.type !== 'ANIME') continue;
    const charName = e.characters?.[0]?.name?.full || '';
    const prev = actingMap.get(e.node.id);
    if (prev) {
      if (charName && !prev.role.includes(charName)) prev.role = [prev.role, charName].filter(Boolean).join(', ');
    } else {
      actingMap.set(e.node.id, mapEdge(e.node, charName));
    }
  }
  const actingList = [...actingMap.values()];
  const staffList = [];
  for (const e of s.staffMedia?.edges || []) {
    if (e.node && e.node.type === 'ANIME') staffList.push(mapEdge(e.node, e.staffRole || 'Staff'));
  }

  const sortNewest = list => [...list].sort((a, b) => (b.release_date || '0').localeCompare(a.release_date || '0') || b.popularity - a.popularity);
  const allCombined = [...new Map([...actingList, ...staffList].map(x => [x.id, x])).values()];
  const knownFor = [...allCombined].sort((a, b) => b.popularity - a.popularity).slice(0, 12);

  // Frequent Collaborators across top 6 anime (1 batched aliased GraphQL query instead of 6 separate requests)
  const collabTargets = knownFor.slice(0, 6);
  const collabMediaMap = new Map();
  const uncachedCollab = [];
  for (const m of collabTargets) {
    const hit = cache.get(`anime_collab:${m.id}`);
    if (hit && hit.exp > Date.now()) collabMediaMap.set(m.id, hit.value);
    else uncachedCollab.push(m);
  }
  if (uncachedCollab.length) {
    const decl = uncachedCollab.map((_, i) => `$id${i}: Int`).join(', ');
    const vars = Object.fromEntries(uncachedCollab.map((m, i) => [`id${i}`, Number(m.id)]));
    const body = uncachedCollab.map((_, i) => `
      m${i}: Media(id: $id${i}) {
        characters(sort: [ROLE, RELEVANCE], perPage: 10) {
          edges { voiceActors(language: JAPANESE) { id name { full } image { large } } }
        }
        staff(perPage: 8) {
          edges { role node { id name { full } image { large } } }
        }
      }`).join('\n');
    try {
      const batchData = await gql(`query (${decl}) { ${body} }`, vars);
      uncachedCollab.forEach((m, i) => {
        const val = batchData?.[`m${i}`];
        if (val) {
          cache.delete(`anime_collab:${m.id}`);
          cache.set(`anime_collab:${m.id}`, { exp: Date.now() + 6 * HOUR, value: val });
          collabMediaMap.set(m.id, val);
        }
      });
    } catch {}
  }
  const collabMap = new Map();
  for (const m of collabTargets) {
    const mediaNode = collabMediaMap.get(m.id);
    if (!mediaNode) continue;
    const seenInShow = new Set();
    const pushPerson = (person, roleLabel) => {
      if (!person || Number(person.id) === Number(s.id) || seenInShow.has(person.id)) return;
      seenInShow.add(person.id);
      const cur = collabMap.get(person.id) || {
        id: person.id,
        href: `/person/anime/${person.id}`,
        name: person.name?.full || 'Unknown',
        photo: person.image?.large || null,
        role: roleLabel || '',
        count: 0
      };
      cur.count++;
      if (!cur.role && roleLabel) cur.role = roleLabel;
      collabMap.set(person.id, cur);
    };
    (mediaNode.staff?.edges || []).forEach(e => {
      if (/director|music|writer|composition|character design/i.test(e.role || '')) {
        pushPerson(e.node, e.role.split('(')[0].trim());
      }
    });
    (mediaNode.characters?.edges || []).forEach(e => {
      (e.voiceActors || []).slice(0, 1).forEach(va => pushPerson(va, ''));
    });
  }
  const collaborators = [...collabMap.values()]
    .filter(c => c.count >= 2)
    .sort((a, b) => b.count - a.count || (b.photo ? 1 : 0) - (a.photo ? 1 : 0))
    .slice(0, 14);

  // Format AniList Markdown description -> normalize multi-line/padded links before splitting into pills & bio
  const rawDesc = (s.description || '')
    .replace(/~!([\s\S]*?)!~/g, '$1')
    .replace(/\[([^\]]+)\]\(\s*(https?:\/\/[^)]+?)\s*\)/gi, (_, label, url) => `[${label.trim()}](${url.replace(/\s+/g, '')})`)
    .trim();
  const extraLinks = [];
  const seenUrls = new Set();
  const bioFacts = [];
  const bioBodyLines = [];
  const escapeHtml = str => String(str || '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

  for (const rawLine of rawDesc.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) { bioBodyLines.push(''); continue; }
    // Line composed purely of markdown links separated by "|" or spaces (e.g., [Profile](url) | [Twitter](url))
    const linkMatches = [...line.matchAll(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g)];
    const strippedLinks = line.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '').replace(/[|\s·•,]+/g, '');
    if (linkMatches.length && !strippedLinks) {
      linkMatches.forEach(m => {
        if (!seenUrls.has(m[2])) { seenUrls.add(m[2]); extraLinks.push({ label: m[1].trim(), url: m[2] }); }
      });
      continue;
    }
    // Key-value fact line like "__Height:__ 173 cm" or "**Agency:** Across"
    const factMatch = line.match(/^(?:__|[*]{2})\s*([^_*:\n]+?)\s*:?\s*(?:__|[*]{2})\s*:?\s*(.+)$/);
    if (factMatch && factMatch[2].trim() && !/roles?/i.test(factMatch[1])) {
      bioFacts.push({ label: factMatch[1].trim(), value: factMatch[2].replace(/[_*]/g, '').trim() });
      continue;
    }
    bioBodyLines.push(line);
  }

  const formatInline = txt => {
    const tokens = [];
    let clean = txt.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, label, url) => {
      const idx = tokens.push(`<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>`) - 1;
      return `\u0000L${idx}\u0000`;
    });
    clean = clean
      .replace(/^(?:__|[*]{2})([^_*\n]+?)(?:__|[*]{2}):?$/g, '\u0000H$1\u0000')
      .replace(/(?:^|\s)[*_]([^*_\n]{1,100})[*_]/g, (m, inner) => (m.startsWith(' ') ? ' ' : '') + `“${inner}”`);
    let html = escapeHtml(clean)
      .replace(/\u0000H([^\u0000]+)\u0000/g, '<strong>$1</strong>')
      .replace(/\u0000L(\d+)\u0000/g, (_, idx) => tokens[Number(idx)] || '');
    return html;
  };

  const blocks = [];
  let listItems = [];
  const flushList = () => {
    if (listItems.length) {
      blocks.push(`<ul class="person-bio-list">${listItems.map(li => `<li>${formatInline(li)}</li>`).join('')}</ul>`);
      listItems = [];
    }
  };
  for (const line of bioBodyLines) {
    if (!line) { flushList(); continue; }
    if (/^[-•*]\s+/.test(line)) {
      listItems.push(line.replace(/^[-•*]\s+/, ''));
    } else {
      flushList();
      blocks.push(`<p>${formatInline(line)}</p>`);
    }
  }
  flushList();

  return {
    person: {
      id: s.id,
      name: s.name?.full || 'Unknown',
      department: s.primaryOccupations?.[0] || 'Voice Actor',
      birthday: fmtFuzzy(s.dateOfBirth),
      deathday: fmtFuzzy(s.dateOfDeath),
      age: s.age || null,
      birthplace: s.homeTown || null,
      facts: bioFacts,
      extra_links: extraLinks,
      biography: rawDesc,
      biography_html: blocks.join(''),
      photo: s.image?.large || null,
      anilist_url: s.siteUrl || null
    },
    knownFor,
    collaborators,
    filmography: {
      acting: sortNewest(actingList),
      production: [],
      crew: sortNewest(staffList),
      appearances: []
    },
    films: sortNewest(allCombined.filter(c => c.media === 'movie')),
    tvShows: sortNewest(allCombined.filter(c => c.media === 'tv')),
    collections: []
  };
}

module.exports = { GENRES, SORTS, SEASONS, list, hub, schedule, weeklySchedule, airingBetween, browseHub, titlePage, staffPage, episodes, match, toCard, toHubCard, find };
