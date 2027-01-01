// Hybrid provider resolver:
// 1. If KARI_API_URL is set, Kari is asked first, for films, series and anime.
// 2. Then PROVIDER_SERVICE_URL (optional always-on Go sidecar), if it is set and healthy.
// 3. Otherwise (or on timeout/error) the built-in Node services: STREAM_API_URL, Jellyfin, ANIVEXA_URL, ANIME_API_URL.

const health = require('./provider-health');
const ranking = require('./server-ranking');
const kariClient = require('./kari-client');
const kariData = require('./kari-data');
const mediaStreams = require('./media-streams');
const anivexa = require('./anivexa');
const skipMarkers = require('./skip-markers');
const tmdb = require('./tmdb');

const SIDECAR_ID = 'go-sidecar';
const ONLY_KARI = 'Kari gave no stream (see "Kari error"), and no other stream service is set up';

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

/** Called when somebody looks around: sleeping stream services are up again by the time a title is played. */
function wakeUp() {
  kariClient.wakeUp();
  anivexa.wakeUp();
}

// The language a title was made in, or '' when that isn't known quickly: finding a stream matters more
async function languageOf(isSeries, tmdbId) {
  if (!/^\d+$/.test(tmdbId) || !tmdb.enabled()) return '';
  let timer;
  const tooLong = new Promise(resolve => { timer = setTimeout(resolve, 1500, ''); });
  const language = tmdb.originalLanguage(isSeries ? 'tv' : 'movie', tmdbId).catch(() => '');
  return Promise.race([language, tooLong]).finally(() => clearTimeout(timer));
}

async function getMediaStreams(params) {
  await ranking.load(); // admins' pins and viewers' reports order the sources (services/server-ranking.js)
  if (kariClient.enabled()) {
    const isSeries = params.type === 'Series' || params.type === 'tv';
    const explicitAudioLang = kariClient.cleanLangCode(params.audioLang);
    const subLang = kariClient.cleanLangCode(params.subLang);
    const language = explicitAudioLang || await languageOf(isSeries, params.tmdbId);
    const data = await kariClient.resolveStreams({
      mode: isSeries ? 'tv' : 'movies',
      title: params.title,
      year: params.year,
      tmdbId: params.tmdbId,
      imdbId: params.imdbId,
      season: params.season,
      episode: params.episode,
      preferredQuality: params.preferredQuality,
      language,
      audioLang: explicitAudioLang,
      subLang,
      openSubtitles: params.openSubtitles,
      all: Boolean(params.all)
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
      imdbId: params.imdbId,
      season: params.season,
      episode: params.episode,
      quality: params.preferredQuality
    });
    if (data && Array.isArray(data.sources) && data.sources.length) {
      return { ...data, via: 'go-sidecar' };
    }
  }
  if (kariClient.enabled() && !process.env.STREAM_API_URL && !process.env.JELLYFIN_URL) throw new Error(ONLY_KARI);
  const local = await mediaStreams.getMediaStreams(params);
  return { ...local, via: 'node' };
}

async function getAnimeSources(anilistId, ep, audio = 'sub', preferredProvider = null, meta = {}) {
  await ranking.load();
  // One of the servers 2-11 was picked (by an app, or on a page that is still open), but they are not set up
  if (preferredProvider && !anivexa.enabled()) preferredProvider = 'auto';
  if (kariClient.enabled() && (!preferredProvider || preferredProvider === 'auto')) {
    const data = await kariClient.resolveStreams({
      mode: 'anime',
      title: meta.title,
      year: meta.year,
      tmdbId: meta.tmdbId,
      anilistId,
      episode: ep,
      audio,
      preferredQuality: meta.preferredQuality,
      subLang: kariClient.cleanLangCode(meta.subLang)
    });
    if (data && Array.isArray(data.sources) && data.sources.length) {
      return {
        ...data,
        providers: anivexa.available(),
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
        providers: data.providers || anivexa.available(),
        via: 'go-sidecar'
      };
    }
  }
  if (kariClient.enabled() && !anivexa.enabled() && !process.env.ANIME_API_URL) throw new Error(ONLY_KARI);
  const local = await anivexa.getWatchSources(anilistId, ep, audio, preferredProvider, meta);
  return { ...local, via: 'node' };
}

async function getSkipMarkers(params) {
  const kariCached = kariClient.getCachedSkipMarkers(params);
  if (kariCached && kariCached.length) {
    return { markers: kariCached, via: 'kari-api' };
  }
  if (kariClient.enabled()) {
    const kariMarkers = await kariClient.getSkipMarkers(params);
    if (kariMarkers && kariMarkers.length) {
      return { markers: kariMarkers, via: 'kari-api' };
    }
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

async function getSubtitles(params = {}) {
  if (!kariClient.enabled()) {
    return { configured: false, lang: kariClient.cleanLangCode(params.subLang || params.lang) || 'en', subtitles: [] };
  }
  return kariClient.getSubtitles(params);
}

async function getProviderHealth() {
  const local = health.snapshot();
  let sidecar = null;
  let kari = null;
  let kariProviders = null;
  if (kariClient.enabled()) {
    [kari, kariProviders] = await Promise.all([kariClient.getHealth(), kariClient.getProviders()]);
  }
  if (sidecarUrl()) {
    sidecar = await fetchSidecar('/v1/health', {}, 1500);
  }
  return {
    kariConfigured: kariClient.enabled(),
    kari,
    kariProviders,
    kariVideo: { mbThisMonth: await kariData.used().catch(() => null), limitMb: kariData.LIMIT_MB, mode: await kariData.mode() },
    sidecarConfigured: Boolean(sidecarUrl()),
    sidecar,
    providers: local
  };
}

module.exports = {
  wakeUp,
  getMediaStreams,
  getAnimeSources,
  getSkipMarkers,
  getSubtitles,
  getProviderHealth
};
