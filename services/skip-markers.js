// Skip Intro / Outro / Recap marker resolver backed by public community APIs:
// - AniSkip (api.aniskip.com) for anime OP/ED/recap (keyed by MAL ID, resolved lazily from AniList)
// - AnimeSkip (api.anime-skip.com/graphql) when ANIME_SKIP_CLIENT_ID is configured
// - IntroDB (api.introdb.app) for movies/series intro/recap/outro timestamps

const skipCache = new Map();
const skipInflight = new Map();
const malCache = new Map();

const SKIP_TTL = 6 * 60 * 60 * 1000;
const MAL_TTL = 24 * 60 * 60 * 1000;

function normalizeInterval(type, start, end, source) {
  const s = Number(start);
  const e = Number(end);
  if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s || s < 0) return null;
  const cleanType = type === 'outro' ? 'outro' : (type === 'recap' ? 'recap' : 'intro');
  const label = cleanType === 'outro' ? 'Skip Outro' : (cleanType === 'recap' ? 'Skip Recap' : 'Skip Intro');
  return {
    type: cleanType,
    label,
    start: Math.round(s * 100) / 100,
    end: Math.round(e * 100) / 100,
    source
  };
}

function dedupeAndSort(markers) {
  const sorted = markers.filter(Boolean).sort((a, b) => a.start - b.start || a.end - b.end);
  const out = [];
  for (const m of sorted) {
    const dup = out.find(x => x.type === m.type && Math.abs(x.start - m.start) <= 4 && Math.abs(x.end - m.end) <= 6);
    if (!dup) out.push(m);
  }
  return out;
}

async function resolveMalIdFromAniList(anilistId) {
  const id = String(anilistId || '').trim();
  if (!/^\d+$/.test(id)) return null;
  const hit = malCache.get(id);
  if (hit && hit.exp > Date.now()) return hit.val;

  try {
    const res = await fetch('https://graphql.anilist.co', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        query: 'query ($id: Int) { Media(id: $id, type: ANIME) { idMal } }',
        variables: { id: Number(id) }
      }),
      signal: AbortSignal.timeout(4000)
    });
    if (!res.ok) return null;
    const data = await res.json();
    const malId = data?.data?.Media?.idMal ? String(data.data.Media.idMal) : null;
    malCache.set(id, { exp: Date.now() + MAL_TTL, val: malId });
    if (malCache.size > 500) malCache.delete(malCache.keys().next().value);
    return malId;
  } catch {
    return null;
  }
}

async function fetchAniSkip({ malId, anilistId, episode, duration }) {
  let id = malId && /^\d+$/.test(String(malId)) ? String(malId) : null;
  if (!id && anilistId) id = await resolveMalIdFromAniList(anilistId);
  if (!id) return [];

  const ep = Math.max(1, parseInt(episode, 10) || 1);
  const qs = new URLSearchParams();
  for (const t of ['op', 'mixed-op', 'ed', 'mixed-ed', 'recap']) qs.append('types[]', t);
  if (Number.isFinite(duration) && duration > 0) qs.set('episodeLength', String(Math.floor(duration)));

  const res = await fetch(`https://api.aniskip.com/v2/skip-times/${encodeURIComponent(id)}/${ep}?${qs.toString()}`, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(4500)
  });
  if (!res.ok) return [];
  const data = await res.json();
  if (!data?.found || !Array.isArray(data.results)) return [];

  return data.results.map(r => {
    const raw = String(r.skipType || '').toLowerCase();
    const type = raw.includes('ed') ? 'outro' : (raw.includes('recap') ? 'recap' : 'intro');
    return normalizeInterval(type, r.interval?.startTime, r.interval?.endTime, 'aniskip');
  }).filter(Boolean);
}

async function fetchAnimeSkip({ title, episode, duration }) {
  const clientId = (process.env.ANIME_SKIP_CLIENT_ID || '').trim();
  if (!clientId || !title) return [];
  const epNum = String(Math.max(1, parseInt(episode, 10) || 1));

  try {
    const searchRes = await fetch('https://api.anime-skip.com/graphql', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Client-ID': clientId
      },
      body: JSON.stringify({
        query: 'query ($search: String!) { searchShows(search: $search, limit: 1) { id episodes { number timestamps { at type { name } } } } }',
        variables: { search: title }
      }),
      signal: AbortSignal.timeout(4500)
    });
    if (!searchRes.ok) return [];
    const data = await searchRes.json();
    const show = data?.data?.searchShows?.[0];
    const ep = show?.episodes?.find(e => String(e.number) === epNum);
    const stamps = Array.isArray(ep?.timestamps) ? [...ep.timestamps].sort((a, b) => a.at - b.at) : [];
    if (!stamps.length) return [];

    const out = [];
    for (let i = 0; i < stamps.length; i++) {
      const name = String(stamps[i].type?.name || '').toLowerCase();
      const start = Number(stamps[i].at);
      const nextAt = i + 1 < stamps.length ? Number(stamps[i + 1].at) : (Number.isFinite(duration) && duration > start ? duration : start + 90);
      if (/intro|opening/.test(name)) out.push(normalizeInterval('intro', start, nextAt, 'animeskip'));
      else if (/credits|outro|ending/.test(name)) out.push(normalizeInterval('outro', start, nextAt, 'animeskip'));
      else if (/recap/.test(name)) out.push(normalizeInterval('recap', start, nextAt, 'animeskip'));
    }
    return out.filter(Boolean);
  } catch {
    return [];
  }
}

async function fetchIntroDb({ tmdbId, imdbId, type, season, episode }) {
  const isSeries = type === 'Series' || type === 'tv' || type === 'series';
  if (!isSeries || (!tmdbId && !imdbId)) return [];

  const qs = new URLSearchParams();
  if (imdbId && /^tt\d+$/i.test(String(imdbId))) qs.set('imdb_id', String(imdbId));
  else if (tmdbId && /^\d+$/.test(String(tmdbId))) qs.set('tmdb_id', String(tmdbId));
  else return [];
  qs.set('season', String(Math.max(1, parseInt(season, 10) || 1)));
  qs.set('episode', String(Math.max(1, parseInt(episode, 10) || 1)));

  try {
    const res = await fetch(`https://api.introdb.app/segments?${qs.toString()}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(4000)
    });
    if (!res.ok) return [];
    const data = await res.json();
    const out = [];
    const mapOne = (seg, kind) => {
      if (!seg) return;
      const start = seg.start_sec ?? seg.start ?? (seg.start_ms != null ? seg.start_ms / 1000 : NaN);
      const end = seg.end_sec ?? seg.end ?? (seg.end_ms != null ? seg.end_ms / 1000 : NaN);
      const m = normalizeInterval(kind, start, end, 'introdb');
      if (m) out.push(m);
    };
    mapOne(data?.intro, 'intro');
    mapOne(data?.recap, 'recap');
    mapOne(data?.outro, 'outro');
    return out;
  } catch {
    return [];
  }
}

async function getSkipMarkers({
  mediaType = 'anime',
  anilistId = '',
  malId = '',
  tmdbId = '',
  imdbId = '',
  title = '',
  season = 1,
  episode = 1,
  duration = 0
} = {}) {
  const isAnime = mediaType === 'anime' || Boolean(anilistId) || Boolean(malId);
  const key = `${isAnime ? 'a' : 't'}:${anilistId || malId || imdbId || tmdbId || title}:${season}:${episode}`;
  const hit = skipCache.get(key);
  if (hit && hit.exp > Date.now()) return hit.val;
  if (skipInflight.has(key)) return skipInflight.get(key);

  const p = (async () => {
    const tasks = [];
    if (isAnime) {
      tasks.push(fetchAniSkip({ malId, anilistId, episode, duration }));
      tasks.push(fetchAnimeSkip({ title, episode, duration }));
    }
    if (tmdbId || imdbId) {
      tasks.push(fetchIntroDb({ tmdbId, imdbId, type: isAnime ? 'Series' : mediaType, season, episode }));
    }
    const settled = await Promise.allSettled(tasks);
    const collected = [];
    for (const r of settled) {
      if (r.status === 'fulfilled' && Array.isArray(r.value)) collected.push(...r.value);
    }
    const markers = dedupeAndSort(collected);
    const result = { markers };
    skipCache.set(key, { exp: Date.now() + SKIP_TTL, val: result });
    if (skipCache.size > 400) skipCache.delete(skipCache.keys().next().value);
    return result;
  })().finally(() => skipInflight.delete(key));

  skipInflight.set(key, p);
  return p;
}

module.exports = { getSkipMarkers, dedupeAndSort, normalizeInterval };
