// Adapter client for an externally hosted kari-api REST microservice (cmd/api/).
// Translates CineBase title lookups into kari-api's stateless flow:
//   GET /api/search -> GET /api/episodes -> GET /api/stream
// Configured via KARI_API_URL (and optional KARI_API_KEY).

const health = require('./provider-health');
const { rankSources } = require('./stream-ranker');

const KARI_ID = 'kari-api';
const CACHE_TTL = 5 * 60 * 1000;
const SKIP_TTL = 6 * 60 * 60 * 1000;

const streamCache = new Map();
const skipCache = new Map();

function baseUrl() {
  return (process.env.KARI_API_URL || '').trim().replace(/\/+$/, '');
}

function enabled() {
  return Boolean(baseUrl());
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
  const res = await fetch(url, {
    headers: authHeaders(),
    signal: AbortSignal.timeout(timeoutMs)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `kari-api HTTP ${res.status}`);
  }
  return data;
}

function pickBestSearchMatch(results, { tmdbId, anilistId, title, year }) {
  if (!Array.isArray(results) || !results.length) return null;
  if (anilistId) {
    const byAni = results.find(r => Number(r.anilistId) === Number(anilistId));
    if (byAni) return byAni;
  }
  if (tmdbId && /^\d+$/.test(String(tmdbId))) {
    const byTmdb = results.find(r => Number(r.tmdbId) === Number(tmdbId));
    if (byTmdb) return byTmdb;
  }
  const cleanTitle = String(title || '').trim().toLowerCase();
  const byTitleYear = results.find(r =>
    String(r.title || '').trim().toLowerCase() === cleanTitle &&
    (!year || !r.year || String(r.year) === String(year))
  );
  if (byTitleYear) return byTitleYear;
  const byTitle = results.find(r => String(r.title || '').trim().toLowerCase() === cleanTitle);
  return byTitle || results[0];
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
    const proxied = absolutizeProxyUrl(s.proxyUrl, base);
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

async function resolveStreams({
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
  try {
    // Step 1: Search
    const search = await fetchJson('/api/search', { q: title, mode }, 10000);
    const match = pickBestSearchMatch(search?.results, { tmdbId, anilistId, title, year });
    if (!match || !match.id || !match.provider) {
      throw new Error(`kari-api: no match for "${title}"`);
    }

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
      const epData = await fetchJson('/api/episodes', epQuery, 12000);
      const list = Array.isArray(epData?.episodes) ? epData.episodes : [];
      if (list.length) {
        const picked = list.find(e =>
          Number(e.episode) === epNum &&
          (isAnime || !e.season || Number(e.season) === epSeason)
        ) || list.find(e => Number(e.episode) === epNum) || list[0];
        if (picked?.id) {
          epId = picked.id;
          epSeason = Number(picked.season) || epSeason;
          epNum = Number(picked.episode) || epNum;
        }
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
    const streamData = await fetchJson('/api/stream', streamQuery, 20000);
    const normalized = normalizeStreamPayload(streamData, { base, audio, isAnime, preferredQuality });
    if (!normalized) throw new Error('kari-api: no playable HLS/MP4 sources');

    health.recordSuccess(KARI_ID, Date.now() - startAt);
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
  } catch (err) {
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
  resolveStreams,
  getCachedSkipMarkers,
  getHealth
};
