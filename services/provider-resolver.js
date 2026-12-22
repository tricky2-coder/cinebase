// Hybrid provider resolver:
// 1. If PROVIDER_SERVICE_URL (optional always-on Go sidecar) is set and healthy, query it first.
// 2. Otherwise (or on timeout/error), transparently fall back to Option A built-in Node services.

const health = require('./provider-health');
const kariClient = require('./kari-client');
const mediaStreams = require('./media-streams');
const anivexa = require('./anivexa');
const skipMarkers = require('./skip-markers');

const SIDECAR_ID = 'go-sidecar';

function sidecarUrl() {
  return (process.env.PROVIDER_SERVICE_URL || '').trim().replace(/\/+$/, '');
}

function sidecarHeaders() {
  const headers = { Accept: 'application/json' };
  const key = (process.env.PROVIDER_SERVICE_KEY || '').trim();
  if (key) headers['X-CineBase-Key'] = key;
  return headers;
}

async function fetchSidecar(path, query, timeoutMs = 2800) {
  const base = sidecarUrl();
  if (!base || health.isCoolingDown(SIDECAR_ID)) return null;
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(query || {})) {
    if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
  }
  const url = `${base}${path}${qs.toString() ? `?${qs.toString()}` : ''}`;
  const startAt = Date.now();
  try {
    const res = await fetch(url, {
      headers: sidecarHeaders(),
      signal: AbortSignal.timeout(timeoutMs)
    });
    if (!res.ok) throw new Error(`Sidecar HTTP ${res.status}`);
    const data = await res.json();
    health.recordSuccess(SIDECAR_ID, Date.now() - startAt);
    return data;
  } catch (err) {
    health.recordFailure(SIDECAR_ID, err);
    return null;
  }
}

async function getMediaStreams(params) {
  if (kariClient.enabled()) {
    const isSeries = params.type === 'Series' || params.type === 'tv';
    const data = await kariClient.resolveStreams({
      mode: isSeries ? 'tv' : 'movies',
      title: params.title,
      year: params.year,
      tmdbId: params.tmdbId,
      season: params.season,
      episode: params.episode,
      preferredQuality: params.preferredQuality
    });
    if (data && Array.isArray(data.sources) && data.sources.length) {
      return { ...data, via: 'kari-api' };
    }
  }
  if (sidecarUrl()) {
    const data = await fetchSidecar('/v1/streams', {
      mode: params.type === 'Series' || params.type === 'tv' ? 'series' : 'movie',
      title: params.title,
      year: params.year,
      tmdbId: params.tmdbId,
      season: params.season,
      episode: params.episode,
      quality: params.preferredQuality
    });
    if (data && Array.isArray(data.sources) && data.sources.length) {
      return { ...data, via: 'go-sidecar' };
    }
  }
  const local = await mediaStreams.getMediaStreams(params);
  return { ...local, via: 'node' };
}

async function getAnimeSources(anilistId, ep, audio = 'sub', preferredProvider = null, meta = {}) {
  if (kariClient.enabled() && (!preferredProvider || preferredProvider === 'auto')) {
    const data = await kariClient.resolveStreams({
      mode: 'anime',
      title: meta.title,
      year: meta.year,
      tmdbId: meta.tmdbId,
      anilistId,
      episode: ep,
      audio,
      preferredQuality: meta.preferredQuality
    });
    if (data && Array.isArray(data.sources) && data.sources.length) {
      return {
        ...data,
        providers: anivexa.DEFAULT_PROVIDERS,
        via: 'kari-api'
      };
    }
  }
  if (sidecarUrl() && (!preferredProvider || preferredProvider === 'auto')) {
    const data = await fetchSidecar('/v1/streams', {
      mode: 'anime',
      anilistId,
      episode: ep,
      audio,
      title: meta.title,
      year: meta.year,
      tmdbId: meta.tmdbId,
      quality: meta.preferredQuality
    });
    if (data && Array.isArray(data.sources) && data.sources.length) {
      return {
        ...data,
        providers: data.providers || anivexa.DEFAULT_PROVIDERS,
        via: 'go-sidecar'
      };
    }
  }
  const local = await anivexa.getWatchSources(anilistId, ep, audio, preferredProvider, meta);
  return { ...local, via: 'node' };
}

async function getSkipMarkers(params) {
  const kariCached = kariClient.getCachedSkipMarkers(params);
  if (kariCached && kariCached.length) {
    return { markers: kariCached, via: 'kari-api' };
  }
  if (sidecarUrl()) {
    const data = await fetchSidecar('/v1/skip', params, 2200);
    if (data && Array.isArray(data.markers)) {
      return { markers: data.markers, via: 'go-sidecar' };
    }
  }
  const local = await skipMarkers.getSkipMarkers(params);
  return { ...local, via: 'node' };
}

async function getProviderHealth() {
  const local = health.snapshot();
  let sidecar = null;
  let kari = null;
  if (kariClient.enabled()) {
    kari = await kariClient.getHealth();
  }
  if (sidecarUrl()) {
    sidecar = await fetchSidecar('/v1/health', {}, 1500);
  }
  return {
    kariConfigured: kariClient.enabled(),
    kari,
    sidecarConfigured: Boolean(sidecarUrl()),
    sidecar,
    providers: local
  };
}

module.exports = {
  getMediaStreams,
  getAnimeSources,
  getSkipMarkers,
  getProviderHealth
};
