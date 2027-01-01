// Direct HLS/MP4 stream extraction for Movies & TV Series via Stremio-compatible
// stream addons (STREAM_API_URL) + optional self-hosted Jellyfin (JELLYFIN_URL/JELLYFIN_API_KEY).
// Uses parallel fan-out with a ~1s grace window + health circuit breaker + quality/language ranking.

const jellyfin = require('./jellyfin');
const { fanOutWithGrace, mergeRankedResults, rankSources } = require('./stream-ranker');

const streamCache = new Map();
const streamInflight = new Map();
const STREAM_TTL = 5 * 60 * 1000;

function wrapProxy(url, referer = '') {
  return `/api/anime/proxy?url=${encodeURIComponent(url)}${referer ? `&referer=${encodeURIComponent(referer)}` : ''}`;
}

function addonId(baseUrl, idx) {
  try {
    return `stremio:${new URL(baseUrl).hostname}`;
  } catch {
    return `stremio:${idx}`;
  }
}

async function tryStremioAddon(baseUrl, { tmdbId, isSeries, season, episode }, signal) {
  const base = String(baseUrl || '').trim().replace(/\/+$/, '');
  if (!base || !tmdbId) throw new Error('Stremio addon: missing URL or TMDB ID');

  const stremioType = isSeries ? 'series' : 'movie';
  const idPart = String(tmdbId).startsWith('tt') ? String(tmdbId) : `tmdb:${tmdbId}`;
  const streamId = isSeries ? `${idPart}:${Number(season) || 1}:${Number(episode) || 1}` : idPart;
  const endpoint = `${base}/stream/${stremioType}/${encodeURIComponent(streamId)}.json`;

  const timeoutSig = AbortSignal.timeout(8500);
  const sig = signal ? AbortSignal.any([signal, timeoutSig]) : timeoutSig;
  const res = await fetch(endpoint, {
    headers: { Accept: 'application/json' },
    signal: sig
  });
  if (!res.ok) throw new Error(`Stremio addon HTTP ${res.status}`);
  const data = await res.json();
  const list = Array.isArray(data?.streams) ? data.streams : [];

  const sources = [];
  for (const s of list) {
    if (!s || !s.url || !/^https?:\/\//i.test(s.url)) continue;
    const reqHeaders = s.behaviorHints?.proxyHeaders?.request || s.headers || {};
    const referer = reqHeaders.Referer || reqHeaders.referer || '';
    const titleText = `${s.name || ''} ${s.title || ''} ${s.description || ''}`;
    const qMatch = titleText.match(/(2160p|4k|1080p|720p|480p|360p)/i);
    const quality = qMatch ? qMatch[1].toUpperCase().replace('P', 'p') : 'Auto';
    sources.push({
      url: wrapProxy(s.url, referer),
      directUrl: s.url,
      hasReferer: Boolean(referer),
      isM3U8: s.url.includes('.m3u8') || /hls|m3u8/i.test(titleText),
      quality,
      label: s.name || s.title || quality,
      audio: titleText
    });
  }
  if (!sources.length) throw new Error('Stremio addon: no playable streams');
  return {
    engine: 'stremio',
    provider: addonId(base, 0),
    providerLabel: 'Stream Addon (Artplayer)',
    sources,
    subtitles: []
  };
}

async function getMediaStreams({ title, year = '', tmdbId = '', type = 'Movie', season = 1, episode = 1, preferredQuality = '' }) {
  if (!title) throw new Error('Title is required');
  const isSeries = type === 'Series' || type === 'tv';
  const ctx = { title, year, tmdbId, type, isSeries, season, episode };

  const addonUrls = (process.env.STREAM_API_URL || '').split(',').map(s => s.trim()).filter(Boolean);
  const hasJellyfin = jellyfin.enabled();
  if (!addonUrls.length && !hasJellyfin) {
    throw new Error('Artplayer stream addon is not configured (set STREAM_API_URL or JELLYFIN_URL).');
  }

  const cacheKey = `${isSeries ? 'tv' : 'm'}:${tmdbId || title}:${season}:${episode}:${preferredQuality || 'default'}`;
  const hit = streamCache.get(cacheKey);
  if (hit && hit.exp > Date.now()) return hit.val;
  if (streamInflight.has(cacheKey)) return streamInflight.get(cacheKey);

  const tasks = addonUrls.map((addonUrl, i) => ({
    id: addonId(addonUrl, i),
    run: signal => tryStremioAddon(addonUrl, ctx, signal)
  }));
  if (hasJellyfin) {
    tasks.push({
      id: 'jellyfin',
      run: signal => jellyfin.getMediaStreams(ctx, signal)
    });
  }

  const p = fanOutWithGrace(tasks, { graceMs: 1000, overallTimeoutMs: 9500 })
    .then(entries => {
      const merged = mergeRankedResults(entries, {
        preferredQuality,
        isAnime: false,
        audio: 'sub'
      });
      if (!merged || !merged.sources.length) {
        throw new Error('No playable streams found');
      }
      // Guarantee sources are sorted best-first
      merged.sources = rankSources(merged.sources, { preferredQuality, isAnime: false });
      streamCache.delete(cacheKey);
      streamCache.set(cacheKey, { exp: Date.now() + STREAM_TTL, val: merged });
      if (streamCache.size > 200) streamCache.delete(streamCache.keys().next().value);
      return merged;
    })
    .catch(err => {
      const errors = Array.isArray(err?.errors) ? err.errors : [err?.message || 'All stream addons failed'];
      console.error('Direct media streams failed:', errors);
      throw new Error('This server is unavailable right now.');
    })
    .finally(() => streamInflight.delete(cacheKey));

  streamInflight.set(cacheKey, p);
  return p;
}

module.exports = { getMediaStreams };
