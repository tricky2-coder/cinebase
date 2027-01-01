// Anime streaming aggregator: P-Stream (Server 1 iframe), Anivexa-API (Servers 2-11), + optional ANIME_API_URL
// Uses parallel fan-out with a ~1s grace window + health circuit breaker + quality/language/subtitle ranking.

const health = require('./provider-health');
const { fanOutWithGrace, mergeRankedResults } = require('./stream-ranker');
const { languageCode } = require('../public/js/stream-language');

function finalizeSubtitles(rawSubs) {
  if (!Array.isArray(rawSubs)) return [];
  const seenUrls = new Set();
  const items = [];
  for (const t of rawSubs) {
    if (!t || !t.url || seenUrls.has(t.url)) continue;
    seenUrls.add(t.url);
    const rawLang = String(t.srclang || t.lang || t.label || '').trim();
    const code = rawLang ? (languageCode(rawLang) || rawLang.toLowerCase()) : '';
    const label = String(t.label || t.lang || t.srclang || 'English').trim() || 'English';
    items.push({
      url: t.url,
      code,
      label,
      lang: label,
      explicitDefault: Boolean(t.default)
    });
  }
  let defaultIdx = items.findIndex(item => item.explicitDefault);
  if (defaultIdx < 0) {
    defaultIdx = items.findIndex(item => /^(en|eng|english)\b/i.test(item.code) || /^(en|eng|english)\b/i.test(item.label));
  }
  return items.map((item, i) => ({
    url: item.url,
    code: item.code,
    label: item.label,
    lang: item.lang,
    default: i === defaultIdx
  }));
}

const DEFAULT_PROVIDERS = [
  { id: 'pstream', label: 'Server 1', local: true },
  { id: 'anizone', label: 'Server 2' },
  { id: 'anikoto', label: 'Server 3' },
  { id: 'anipm', label: 'Server 4' },
  { id: 'animegg', label: 'Server 5' },
  { id: 'animedunya', label: 'Server 6' },
  { id: 'aniwaves', label: 'Server 7' },
  { id: 'pahenime', label: 'Server 8' },
  { id: 'animenosub', label: 'Server 9' },
  { id: 'anihq', label: 'Server 10' },
  { id: 'reanime', label: 'Server 11' }
];

// Servers 2-11 only exist with ANIVEXA_URL. Without it nothing may offer them.
function available() {
  return DEFAULT_PROVIDERS.filter(p => p.local || enabled()).map(({ id, label }) => ({ id, label }));
}

let lastWakeAt = 0;

function baseUrl() {
  return (process.env.ANIVEXA_URL || '').trim().replace(/\/+$/, '');
}

function enabled() {
  return Boolean(baseUrl());
}

function wakeUp() {
  const base = baseUrl();
  if (!base) return;
  const now = Date.now();
  if (now - lastWakeAt < 5 * 60 * 1000) return;
  lastWakeAt = now;
  fetch(base, { signal: AbortSignal.timeout(5000) }).catch(() => {});
}

async function fetchProviderWatch(base, prov, anilistId, cleanAudio, ep, signal) {
  const url = `${base}/watch/${encodeURIComponent(prov.id)}/${encodeURIComponent(anilistId)}/${cleanAudio}/${encodeURIComponent(prov.id)}-${encodeURIComponent(ep)}`;
  const timeoutSig = AbortSignal.timeout(8500);
  const sig = signal ? AbortSignal.any([signal, timeoutSig]) : timeoutSig;
  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal: sig
  });

  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch {}

  if (!res.ok) {
    const upstreamMsg = data?.error ? `: ${data.error}` : '';
    throw new Error(`${prov.label} HTTP ${res.status}${upstreamMsg}`);
  }
  if (!data) {
    throw new Error(`${prov.label} returned non-JSON response`);
  }

  const rawList = Array.isArray(data.streams) ? data.streams
    : Array.isArray(data.sources) ? data.sources
    : Array.isArray(data.data?.sources) ? data.data.sources
    : (data.url ? [{ url: data.url, isM3U8: String(data.url).includes('.m3u8'), quality: data.quality || 'auto' }] : []);

  const playable = rawList.filter(s =>
    s && s.url &&
    s.type !== 'embed' &&
    s.type !== 'dash' &&
    !String(s.url).toLowerCase().includes('.mpd')
  );
  if (!playable.length) {
    throw new Error(`${prov.label} returned no HLS/MP4 streams`);
  }

  const topHeaders = data.headers || data.data?.headers || {};
  const collectedSubs = [];

  const sources = playable.map(s => {
    const referer = s.referer || topHeaders.Referer || topHeaders.referer || '';
    const playlistKey = s.playlist_key || s.key || data.playlist_key || data.key || '';
    const isM3U8 = Boolean(s.type === 'hls' || s.isM3U8 || String(s.url).includes('.m3u8') || playlistKey);
    const proxiedUrl = `/api/anime/proxy?url=${encodeURIComponent(s.url)}${referer ? `&referer=${encodeURIComponent(referer)}` : ''}${playlistKey ? `&key=${encodeURIComponent(playlistKey)}` : ''}`;

    if (Array.isArray(s.subtitles)) {
      for (const t of s.subtitles) {
        if (t && t.url) {
          collectedSubs.push({
            ...t,
            url: `/api/anime/proxy?url=${encodeURIComponent(t.url)}${referer ? `&referer=${encodeURIComponent(referer)}` : ''}`
          });
        }
      }
    }

    return {
      url: proxiedUrl,
      directUrl: s.url,
      hasReferer: Boolean(referer || playlistKey),
      isM3U8,
      quality: s.quality || s.server || 'Auto'
    };
  });

  const topSubs = Array.isArray(data.subtitles) ? data.subtitles
    : Array.isArray(data.tracks) ? data.tracks
    : Array.isArray(data.data?.subtitles) ? data.data.subtitles
    : [];
  const fallbackRef = topHeaders.Referer || topHeaders.referer || '';
  for (const t of topSubs) {
    if (t && t.url) {
      collectedSubs.push({
        ...t,
        url: `/api/anime/proxy?url=${encodeURIComponent(t.url)}${fallbackRef ? `&referer=${encodeURIComponent(fallbackRef)}` : ''}`
      });
    }
  }

  return {
    provider: prov.id,
    providerLabel: prov.label,
    providers: available(),
    audio: cleanAudio,
    sources,
    subtitles: finalizeSubtitles(collectedSubs)
  };
}

async function fetchExternalAnimeApi(baseUrl, anilistId, ep, cleanAudio, signal) {
  const base = String(baseUrl || '').trim().replace(/\/+$/, '');
  if (!base) throw new Error('External anime API not configured');
  const endpoint = `${base}/watch/${encodeURIComponent(anilistId)}/${encodeURIComponent(ep)}?audio=${cleanAudio}`;
  const timeoutSig = AbortSignal.timeout(8500);
  const sig = signal ? AbortSignal.any([signal, timeoutSig]) : timeoutSig;
  const res = await fetch(endpoint, { headers: { Accept: 'application/json' }, signal: sig });
  if (!res.ok) throw new Error(`External anime API HTTP ${res.status}`);
  const data = await res.json();
  const rawList = Array.isArray(data?.sources) ? data.sources : (Array.isArray(data?.streams) ? data.streams : []);
  const referer = data?.headers?.Referer || data?.headers?.referer || '';
  const sources = rawList.filter(s => s && s.url).map(s => ({
    url: `/api/anime/proxy?url=${encodeURIComponent(s.url)}${referer ? `&referer=${encodeURIComponent(referer)}` : ''}`,
    directUrl: s.url,
    hasReferer: Boolean(referer),
    isM3U8: Boolean(s.isM3U8 || String(s.url).includes('.m3u8')),
    quality: s.quality || 'Auto'
  }));
  if (!sources.length) throw new Error('External anime API: no streams');
  return {
    provider: 'auto',
    providerLabel: 'Artplayer (Auto)',
    providers: available(),
    audio: cleanAudio,
    sources,
    subtitles: []
  };
}

const watchCache = new Map();
const watchInflight = new Map();
const WATCH_TTL = 5 * 60 * 1000;

/**
 * Fetch stream sources for an anime episode.
 * Server 1 = P-Stream iframe, Servers 2-11 = Anivexa-API (+ optional ANIME_API_URL).
 */
async function getWatchSources(anilistId, ep, audio = 'sub', preferredProvider = null, meta = {}) {
  const base = baseUrl();
  const cleanAudio = audio === 'dub' ? 'dub' : 'sub';
  const cacheKey = `${anilistId}:${ep}:${cleanAudio}:${preferredProvider || 'auto'}`;
  const hit = watchCache.get(cacheKey);
  if (hit && hit.exp > Date.now()) return hit.val;
  if (watchInflight.has(cacheKey)) return watchInflight.get(cacheKey);

  const run = (async () => {
    if (preferredProvider && preferredProvider !== 'auto' && preferredProvider !== 'vidy') {
      const picked = DEFAULT_PROVIDERS.find(p => p.id === preferredProvider && !p.local);
      if (picked) {
        if (!base) throw new Error('Anime streaming server is not configured (set ANIVEXA_URL).');
        const startAt = Date.now();
        try {
          const out = await fetchProviderWatch(base, picked, anilistId, cleanAudio, ep);
          health.recordSuccess(`anivexa:${picked.id}`, Date.now() - startAt);
          return out;
        } catch (err) {
          health.recordFailure(`anivexa:${picked.id}`, err);
          throw err;
        }
      }
    }

    // Auto mode (Artplayer): parallel fan-out with grace window across optional ANIME_API_URL + top Anivexa servers
    const tasks = [];
    const extAnimeUrl = (process.env.ANIME_API_URL || '').trim();
    if (extAnimeUrl) {
      tasks.push({
        id: 'anime-api',
        run: signal => fetchExternalAnimeApi(extAnimeUrl, anilistId, ep, cleanAudio, signal)
      });
    }
    if (base) {
      const anivexaTop = DEFAULT_PROVIDERS.filter(p => !p.local).slice(0, 6);
      tasks.push(...anivexaTop.map(p => ({
        id: `anivexa:${p.id}`,
        run: signal => fetchProviderWatch(base, p, anilistId, cleanAudio, ep, signal)
      })));
    }
    if (!tasks.length) {
      throw new Error('No anime Artplayer server configured (set ANIVEXA_URL or ANIME_API_URL).');
    }

    try {
      const entries = await fanOutWithGrace(tasks, { graceMs: 1000, overallTimeoutMs: 9500 });
      const merged = mergeRankedResults(entries, {
        preferredQuality: meta.preferredQuality || '',
        audio: cleanAudio,
        isAnime: true
      });
      if (!merged || !merged.sources?.length) throw new Error('No playable anime streams found');
      return merged;
    } catch (err) {
      const errors = Array.isArray(err?.errors) ? err.errors : [err?.message || 'All servers failed'];
      console.error('All anime providers failed:', errors);
      throw new Error('This server is unavailable right now.');
    }
  })()
    .then(result => {
      watchCache.delete(cacheKey);
      watchCache.set(cacheKey, { exp: Date.now() + WATCH_TTL, val: result });
      if (watchCache.size > 200) watchCache.delete(watchCache.keys().next().value);
      return result;
    })
    .finally(() => watchInflight.delete(cacheKey));

  watchInflight.set(cacheKey, run);
  return run;
}

module.exports = {
  available,
  enabled,
  wakeUp,
  finalizeSubtitles,
  getWatchSources
};
