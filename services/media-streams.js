// Direct HLS/MP4 stream extraction for Movies & TV Series via external Stremio-compatible
// stream addons (e.g., NuvioStreamsAddon, WebStreamr) configured via STREAM_API_URL.

const streamCache = new Map();
const streamInflight = new Map();
const STREAM_TTL = 5 * 60 * 1000;

function wrapProxy(url, referer = '') {
  return `/api/anime/proxy?url=${encodeURIComponent(url)}${referer ? `&referer=${encodeURIComponent(referer)}` : ''}`;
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
      quality
    });
  }
  if (!sources.length) throw new Error('Stremio addon: no playable streams');
  return {
    engine: 'stremio',
    providerLabel: 'Stream Addon (Artplayer)',
    sources,
    subtitles: []
  };
}

async function getMediaStreams({ title, year = '', tmdbId = '', type = 'Movie', season = 1, episode = 1 }) {
  if (!title) throw new Error('Title is required');
  const isSeries = type === 'Series' || type === 'tv';
  const ctx = { title, year, tmdbId, isSeries, season, episode };

  const addonUrls = (process.env.STREAM_API_URL || '').split(',').map(s => s.trim()).filter(Boolean);
  if (!addonUrls.length) {
    throw new Error('Artplayer stream addon is not configured (set STREAM_API_URL).');
  }

  const cacheKey = `${isSeries ? 'tv' : 'm'}:${tmdbId || title}:${season}:${episode}`;
  const hit = streamCache.get(cacheKey);
  if (hit && hit.exp > Date.now()) return hit.val;
  if (streamInflight.has(cacheKey)) return streamInflight.get(cacheKey);

  const ac = new AbortController();
  const p = Promise.any(addonUrls.map(addonUrl => tryStremioAddon(addonUrl, ctx, ac.signal)))
    .then(result => {
      ac.abort();
      streamCache.delete(cacheKey);
      streamCache.set(cacheKey, { exp: Date.now() + STREAM_TTL, val: result });
      if (streamCache.size > 200) streamCache.delete(streamCache.keys().next().value);
      return result;
    })
    .catch(aggErr => {
      const errors = Array.isArray(aggErr?.errors) ? aggErr.errors.map(e => e.message) : [aggErr?.message || 'All stream addons failed'];
      console.error('Direct media streams failed:', errors);
      throw new Error('This server is unavailable right now.');
    })
    .finally(() => streamInflight.delete(cacheKey));

  streamInflight.set(cacheKey, p);
  return p;
}

module.exports = { getMediaStreams };
