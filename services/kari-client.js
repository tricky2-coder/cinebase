// Adapter client for an externally hosted kari-api REST microservice (cmd/api/).
// Translates CineBase title lookups into kari-api's stateless flow:
//   GET /api/search -> GET /api/episodes -> GET /api/stream
// Configured via KARI_API_URL (and optional KARI_API_KEY).

const health = require('./provider-health');
const { rankSources } = require('./stream-ranker');

const KARI_ID = 'kari-api';
const CACHE_TTL = 5 * 60 * 1000;
const SKIP_TTL = 6 * 60 * 60 * 1000;
const MAX_MATCHES = 3;
const TIME_LIMIT = 23 * 1000; // for everything together: the apps give up after 25 seconds

const streamCache = new Map();
const skipCache = new Map();

function baseUrl() {
  return (process.env.KARI_API_URL || '').trim().replace(/\/+$/, '');
}

function enabled() {
  return Boolean(baseUrl());
}

// The page may call Kari itself (no serverless time limit), but only if that needs no key: a key must stay here
function browserUrl() {
  return (process.env.KARI_API_KEY || '').trim() ? '' : baseUrl();
}

let lastWakeAt = 0;
// Free hosts put Kari to sleep: ask for a sign of life while somebody is still choosing a title
function wakeUp() {
  if (!enabled() || Date.now() - lastWakeAt < 5 * 60 * 1000) return;
  lastWakeAt = Date.now();
  fetchJson('/api/health', {}, 5000).catch(() => {});
}

function authHeaders() {
  const headers = { Accept: 'application/json' };
  const key = (process.env.KARI_API_KEY || '').trim();
  if (key) headers.Authorization = `Bearer ${key}`;
  return headers;
}

function absolutizeProxyUrl(proxyUrl, base) {
  const raw = String(proxyUrl || '').trim();
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) return raw;
  return `${base}${raw.startsWith('/') ? '' : '/'}${raw}`;
}

async function fetchJson(path, query = {}, timeoutMs = 12000) {
  const base = baseUrl();
  if (!base) throw new Error('KARI_API_URL is not configured');
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
  }
  const url = `${base}${path}${qs.toString() ? `?${qs.toString()}` : ''}`;
  // serviceDown: Kari itself has a problem. A title it does not have, or one source that fails or is slow, is not that.
  const oneSource = path === '/api/stream';
  const down = message => Object.assign(new Error(message), { serviceDown: true });
  let res;
  try {
    res = await fetch(url, { headers: authHeaders(), signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    if (err.name !== 'TimeoutError') throw down(`${path}: ${err.cause?.code || err.message}`);
    const message = `${path}: no answer after ${Math.round(timeoutMs / 1000)} s`;
    throw oneSource ? new Error(message) : down(message);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const message = `${path}: HTTP ${res.status}${data?.error ? ` (${typeof data.error === 'string' ? data.error : JSON.stringify(data.error)})` : ''}`;
    throw [401, 429].includes(res.status) || (!oneSource && (res.status === 403 || res.status >= 500)) ? down(message) : new Error(message);
  }
  if (!data) throw down(`${path}: the answer is not JSON`);
  return data;
}

// The results worth trying, best first. Same rules as kariMatches in public/js/player.js.
function searchMatches(results, { tmdbId, anilistId, title, year }) {
  const plain = t => String(t || '').normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const known = (ours, theirs) => Number(ours) > 0 && Number(theirs) > 0;
  const score = r => {
    if (known(anilistId, r.anilistId)) return Number(r.anilistId) === Number(anilistId) ? 4 : -1; // another title
    if (known(tmdbId, r.tmdbId)) return Number(r.tmdbId) === Number(tmdbId) ? 4 : -1;
    if (plain(r.title) !== plain(title)) return 0;
    return !year || !r.year || String(r.year) === String(year) ? 3 : 1;
  };
  const rated = (Array.isArray(results) ? results : [])
    .filter(r => r && r.id && r.provider)
    .map(r => ({ r, s: score(r) }))
    .filter(x => x.s >= 0)
    .sort((a, b) => b.s - a.s);
  const best = rated.filter(x => x.s > 0);
  return (best.length ? best : rated.slice(0, 1)).slice(0, MAX_MATCHES).map(x => x.r);
}

function normalizeStreamPayload(data, { base, audio, isAnime, preferredQuality }) {
  const rawSources = Array.isArray(data?.sources) ? data.sources : [];
  const rawSubs = Array.isArray(data?.subtitles) ? data.subtitles : [];
  const collectedSubs = [];

  const pushSub = (sub) => {
    if (!sub) return;
    const proxied = absolutizeProxyUrl(sub.proxyUrl, base);
    const url = proxied || sub.url;
    if (!url) return;
    const lang = sub.label || sub.lang || 'English';
    if (!collectedSubs.some(s => s.url === url)) {
      collectedSubs.push({
        url,
        lang,
        default: Boolean(sub.default || /eng/i.test(lang))
      });
    }
  };
  rawSubs.forEach(pushSub);

  const playable = rawSources.filter(s =>
    s && (s.proxyUrl || s.url) &&
    s.type !== 'dash' &&
    !String(s.url || '').toLowerCase().includes('.mpd')
  );

  const sources = playable.map(s => {
    const hasHeaders = Boolean(s.headers && Object.keys(s.headers).length > 0);
    const referer = s.headers?.Referer || s.headers?.referer || '';
    // Without a proxy of Kari's own, a stream that wants a Referer has to go through ours
    const proxied = absolutizeProxyUrl(s.proxyUrl, base)
      || (referer ? `/api/anime/proxy?url=${encodeURIComponent(s.url)}&referer=${encodeURIComponent(referer)}` : '');
    const isM3U8 = Boolean(s.type === 'hls' || String(s.url || '').includes('.m3u8'));
    if (Array.isArray(s.subtitles)) s.subtitles.forEach(pushSub);
    return {
      url: proxied || s.url,
      directUrl: hasHeaders ? '' : (s.url || ''),
      hasReferer: hasHeaders,
      isM3U8,
      quality: s.quality || (s.height ? `${s.height}p` : 'Auto'),
      label: s.resolverDisplayName || s.resolver || s.quality || 'Kari',
      audio: `${s.audioLabel || ''} ${s.language || ''} ${s.preferredAudio || ''}`.trim()
    };
  });

  if (!sources.length) return null;

  const rankedSources = rankSources(sources, {
    preferredQuality,
    audio,
    isAnime,
    hasSubtitles: collectedSubs.length > 0,
    providerId: KARI_ID
  });

  const skipTimes = Array.isArray(data?.skipTimes)
    ? data.skipTimes
      .filter(seg => seg && Number.isFinite(Number(seg.start)) && Number.isFinite(Number(seg.end)) && Number(seg.end) > Number(seg.start))
      .map(seg => {
        const t = seg.type === 'outro' ? 'outro' : (seg.type === 'recap' ? 'recap' : 'intro');
        return {
          type: t,
          label: t === 'outro' ? 'Skip Outro' : (t === 'recap' ? 'Skip Recap' : 'Skip Intro'),
          start: Number(seg.start),
          end: Number(seg.end),
          source: 'kari'
        };
      })
    : [];

  return {
    engine: 'kari',
    provider: data?.sources?.[0]?.resolver || 'kari',
    providerLabel: data?.sources?.[0]?.resolverDisplayName || 'Kari (Artplayer)',
    audio: data?.audio || audio,
    sources: rankedSources,
    subtitles: collectedSubs,
    skipTimes
  };
}

function skipCacheKey({ mediaType, anilistId, tmdbId, title, season, episode }) {
  return `${mediaType}:${anilistId || tmdbId || title}:${season || 1}:${episode || 1}`;
}

const inflight = new Map();
/** Streams for one title, or null: then the reason is in the log. */
function resolveStreams(params = {}) {
  const key = JSON.stringify(params);
  if (!inflight.has(key)) inflight.set(key, findStreams(params).finally(() => inflight.delete(key)));
  return inflight.get(key);
}

async function findStreams({
  mode = 'movies',
  title = '',
  year = '',
  tmdbId = '',
  anilistId = '',
  season = 1,
  episode = 1,
  audio = 'sub',
  preferredQuality = ''
} = {}) {
  const base = baseUrl();
  if (!base || !title || health.isCoolingDown(KARI_ID)) return null;

  const isAnime = mode === 'anime';
  const isSeries = mode === 'tv' || mode === 'series' || isAnime;
  const cacheKey = `${mode}:${anilistId || tmdbId || title}:${season}:${episode}:${audio}:${preferredQuality}`;
  const hit = streamCache.get(cacheKey);
  if (hit && hit.exp > Date.now()) return hit.val;

  const startAt = Date.now();
  const ask = (path, query, limit) => {
    const left = startAt + TIME_LIMIT - Date.now();
    if (left < 1000) throw Object.assign(new Error(`${path}: no time left`), { outOfTime: true });
    return fetchJson(path, query, Math.min(limit, left));
  };

  const streamsOf = async (match, isLast) => {
    // Step 2: Episodes (always pass provider + mediaId so kari-api stays stateless)
    const epQuery = {
      id: match.id,
      provider: match.provider,
      mode,
      title: match.title || title,
      tmdbId: match.tmdbId || tmdbId,
      anilistId: match.anilistId || anilistId
    };
    if (isAnime && audio) epQuery.audio = audio;

    let epId = match.id;
    let epSeason = Number(season) || 1;
    let epNum = Number(episode) || 1;
    if (isSeries) {
      const epData = await ask('/api/episodes', epQuery, 12000);
      const list = Array.isArray(epData?.episodes) ? epData.episodes : [];
      if (list.length) {
        const picked = list.find(e =>
          Number(e.episode) === epNum &&
          (isAnime || !e.season || Number(e.season) === epSeason)
        );
        if (!picked?.id) throw new Error(`does not have episode ${epNum}${isAnime ? '' : ` of season ${epSeason}`}`);
        epId = picked.id;
        epSeason = Number(picked.season) || epSeason;
        epNum = Number(picked.episode) || epNum;
      }
    }

    // Step 3: Stream
    const streamQuery = {
      id: epId,
      mediaId: match.id,
      provider: match.provider,
      mode,
      title: match.title || title,
      season: isSeries ? epSeason : undefined,
      episode: isSeries ? epNum : undefined,
      tmdbId: match.tmdbId || tmdbId,
      anilistId: match.anilistId || anilistId,
      audio: isAnime ? audio : undefined
    };
    const streamData = await ask('/api/stream', streamQuery, isLast ? 20000 : 10000);
    const normalized = normalizeStreamPayload(streamData, { base, audio, isAnime, preferredQuality });
    if (!normalized) throw new Error('no playable HLS/MP4 sources');

    streamCache.set(cacheKey, { exp: Date.now() + CACHE_TTL, val: normalized });
    if (streamCache.size > 200) streamCache.delete(streamCache.keys().next().value);

    if (normalized.skipTimes.length) {
      const sk = skipCacheKey({
        mediaType: isAnime ? 'anime' : (isSeries ? 'series' : 'movie'),
        anilistId,
        tmdbId,
        title,
        season: epSeason,
        episode: epNum
      });
      skipCache.set(sk, { exp: Date.now() + SKIP_TTL, val: normalized.skipTimes });
      if (skipCache.size > 300) skipCache.delete(skipCache.keys().next().value);
    }

    return normalized;
  };

  try {
    // Step 1: Search
    const search = await ask('/api/search', { q: title, mode }, 15000);
    const matches = searchMatches(search?.results, { tmdbId, anilistId, title, year });
    if (!matches.length) console.error(`Kari error: nothing found for "${title}" (${mode})`);
    let result = null;
    for (const match of matches) {
      try { result = await streamsOf(match, match === matches.at(-1)); break; } catch (err) {
        console.error(`Kari error: ${match.provider}, "${title}" (${mode}):`, err.message);
        if (err.serviceDown) throw Object.assign(err, { logged: true });
        if (err.outOfTime) break;
      }
    }
    // Kari answered, even if it does not have this title: no reason to stop asking it for others
    health.recordSuccess(KARI_ID, Date.now() - startAt);
    return result;
  } catch (err) {
    if (!err.logged) console.error('Kari error:', err.message);
    health.recordFailure(KARI_ID, err);
    return null;
  }
}

function getCachedSkipMarkers(params) {
  const key = skipCacheKey(params || {});
  const hit = skipCache.get(key);
  if (hit && hit.exp > Date.now()) return hit.val;
  return null;
}

async function getHealth() {
  if (!enabled()) return null;
  try {
    return await fetchJson('/api/health', {}, 2500);
  } catch {
    return null;
  }
}

module.exports = {
  enabled,
  browserUrl,
  wakeUp,
  resolveStreams,
  getCachedSkipMarkers,
  getHealth
};
