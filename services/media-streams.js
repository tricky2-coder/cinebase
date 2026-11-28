// Direct HLS/MP4 stream extraction for Movies & TV Series via:
//   1. @movie-web/providers (P-Stream provider engine)
//   2. @consumet/extensions (FlixHQ, DramaCool, SFlix, Goku, HiMovies)
// Races both engines in parallel so Artplayer gets whichever working stream responds first.

const { makeProviders, makeStandardFetcher, makeSimpleProxyFetcher, targets } = require('@movie-web/providers');
const { MOVIES, ANIME, SubOrSub } = require('@consumet/extensions');

let mwProviders = null;
function getMwProviders() {
  if (!mwProviders) {
    const proxyUrl = (process.env.PSTREAM_PROXY_URL || '').trim().replace(/\/+$/, '');
    const cfg = {
      fetcher: makeStandardFetcher(fetch),
      target: targets.ANY
    };
    if (proxyUrl) {
      cfg.proxiedFetcher = makeSimpleProxyFetcher(proxyUrl, fetch);
    }
    mwProviders = makeProviders(cfg);
  }
  return mwProviders;
}

function normTitle(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/['’`:!?.,()\-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function wrapProxy(url, referer = '') {
  return `/api/anime/proxy?url=${encodeURIComponent(url)}${referer ? `&referer=${encodeURIComponent(referer)}` : ''}`;
}

function mapCaptions(captions = [], referer = '') {
  return (Array.isArray(captions) ? captions : [])
    .filter(c => c && c.url)
    .map(c => ({
      url: wrapProxy(c.url, referer),
      lang: c.language || c.lang || c.label || 'English',
      default: /eng|^en\b/i.test(c.language || c.lang || c.label || '')
    }));
}

async function tryPStream({ title, year, tmdbId, isSeries, season, episode }) {
  const providers = getMwProviders();
  const media = isSeries
    ? {
        type: 'show',
        title,
        releaseYear: Number(year) || new Date().getFullYear(),
        tmdbId: String(tmdbId || ''),
        season: { number: Number(season) || 1, tmdbId: '' },
        episode: { number: Number(episode) || 1, tmdbId: '' }
      }
    : {
        type: 'movie',
        title,
        releaseYear: Number(year) || new Date().getFullYear(),
        tmdbId: String(tmdbId || '')
      };

  const out = await Promise.race([
    providers.runAll({ media }),
    new Promise((_, rej) => setTimeout(() => rej(new Error('P-Stream timeout')), 8500))
  ]);

  if (!out || !out.stream) throw new Error('P-Stream: no stream found');
  const st = out.stream;
  const referer = st.headers?.Referer || st.headers?.referer || st.preferredHeaders?.Referer || '';
  const sources = [];

  if (st.type === 'hls' && st.playlist) {
    sources.push({
      url: wrapProxy(st.playlist, referer),
      directUrl: st.playlist,
      hasReferer: Boolean(referer),
      isM3U8: true,
      quality: 'Auto'
    });
  } else if (st.type === 'file' && st.qualities) {
    for (const [q, info] of Object.entries(st.qualities)) {
      if (info && info.url) {
        sources.push({
          url: wrapProxy(info.url, referer),
          directUrl: info.url,
          hasReferer: Boolean(referer),
          isM3U8: String(info.url).includes('.m3u8'),
          quality: `${q}p`
        });
      }
    }
  }

  if (!sources.length) throw new Error('P-Stream: empty stream sources');
  return {
    engine: 'pstream',
    providerLabel: `P-Stream (${out.sourceId || 'auto'})`,
    sources,
    subtitles: mapCaptions(st.captions, referer)
  };
}

function pickConsumetMatch(results, title, year, isSeries) {
  if (!Array.isArray(results) || !results.length) return null;
  const target = normTitle(title);
  const scored = results.map(r => {
    const rt = normTitle(r.title);
    let score = 0;
    if (rt === target) score += 100;
    else if (rt.includes(target) || target.includes(rt)) score += 60;
    if (year && String(r.releaseDate || '').includes(String(year))) score += 25;
    if (r.type) {
      const wantTv = isSeries;
      const gotTv = /tv|series|drama/i.test(String(r.type));
      if (wantTv === gotTv) score += 15;
    }
    return { r, score };
  }).sort((a, b) => b.score - a.score);
  return scored[0]?.score >= 50 ? scored[0].r : scored[0]?.r || null;
}

async function tryConsumetProvider(ProviderClass, name, { title, year, isSeries, season, episode }) {
  const inst = new ProviderClass();
  const search = await Promise.race([
    inst.search(title),
    new Promise((_, rej) => setTimeout(() => rej(new Error(`${name} search timeout`)), 5500))
  ]);
  const match = pickConsumetMatch(search?.results, title, year, isSeries);
  if (!match || !match.id) throw new Error(`${name}: no match`);

  const info = await Promise.race([
    inst.fetchMediaInfo(match.id),
    new Promise((_, rej) => setTimeout(() => rej(new Error(`${name} info timeout`)), 5500))
  ]);
  const eps = Array.isArray(info?.episodes) ? info.episodes : [];
  if (!eps.length) throw new Error(`${name}: no episodes`);

  let epObj = eps[0];
  if (isSeries) {
    const sNum = Number(season) || 1;
    const eNum = Number(episode) || 1;
    epObj = eps.find(e => (Number(e.season) || 1) === sNum && Number(e.number) === eNum)
      || eps.find(e => Number(e.number) === eNum)
      || null;
    if (!epObj) throw new Error(`${name}: S${sNum}E${eNum} not found`);
  }

  const data = await Promise.race([
    inst.fetchEpisodeSources(epObj.id, info.id || match.id),
    new Promise((_, rej) => setTimeout(() => rej(new Error(`${name} sources timeout`)), 6500))
  ]);

  const rawSources = Array.isArray(data?.sources) ? data.sources : [];
  const referer = data?.headers?.Referer || data?.headers?.referer || '';
  const sources = rawSources
    .filter(s => s && s.url)
    .map(s => ({
      url: wrapProxy(s.url, referer),
      directUrl: s.url,
      hasReferer: Boolean(referer),
      isM3U8: Boolean(s.isM3U8 || String(s.url).includes('.m3u8')),
      quality: s.quality || 'Auto'
    }));

  if (!sources.length) throw new Error(`${name}: no playable sources`);

  return {
    engine: 'consumet',
    providerLabel: `Consumet (${name})`,
    sources,
    subtitles: mapCaptions(data?.subtitles, referer)
  };
}

async function tryStremioAddon(baseUrl, { tmdbId, isSeries, season, episode }) {
  const base = String(baseUrl || '').trim().replace(/\/+$/, '');
  if (!base || !tmdbId) throw new Error('Stremio addon: missing URL or TMDB ID');

  const stremioType = isSeries ? 'series' : 'movie';
  const idPart = String(tmdbId).startsWith('tt') ? String(tmdbId) : `tmdb:${tmdbId}`;
  const streamId = isSeries ? `${idPart}:${Number(season) || 1}:${Number(episode) || 1}` : idPart;
  const endpoint = `${base}/stream/${stremioType}/${encodeURIComponent(streamId)}.json`;

  const res = await fetch(endpoint, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(8500)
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

  const tasks = [
    tryPStream(ctx),
    tryConsumetProvider(MOVIES.FlixHQ, 'FlixHQ', ctx),
    tryConsumetProvider(MOVIES.SFlix, 'SFlix', ctx),
    tryConsumetProvider(MOVIES.HiMovies, 'HiMovies', ctx)
  ];
  if (isSeries) {
    tasks.push(tryConsumetProvider(MOVIES.DramaCool, 'DramaCool', ctx));
  }
  const addonUrls = (process.env.STREAM_API_URL || '').split(',').map(s => s.trim()).filter(Boolean);
  for (const addonUrl of addonUrls) {
    tasks.push(tryStremioAddon(addonUrl, ctx));
  }

  try {
    return await Promise.any(tasks);
  } catch (aggErr) {
    const errors = Array.isArray(aggErr?.errors) ? aggErr.errors.map(e => e.message) : [aggErr?.message || 'All extractors failed'];
    console.error('Direct media streams failed:', errors);
    throw new Error('This server is unavailable right now.');
  }
}

async function tryConsumetAnimeProvider(ProviderClass, name, { title, episode, audio }) {
  const inst = new ProviderClass();
  const search = await Promise.race([
    inst.search(title),
    new Promise((_, rej) => setTimeout(() => rej(new Error(`${name} search timeout`)), 5500))
  ]);
  const match = pickConsumetMatch(search?.results, title, '', true);
  if (!match || !match.id) throw new Error(`${name}: no match`);

  const info = await Promise.race([
    inst.fetchAnimeInfo(match.id),
    new Promise((_, rej) => setTimeout(() => rej(new Error(`${name} info timeout`)), 5500))
  ]);
  const eps = Array.isArray(info?.episodes) ? info.episodes : [];
  const eNum = Number(episode) || 1;
  const epObj = eps.find(e => Number(e.number) === eNum) || eps[eNum - 1] || null;
  if (!epObj || !epObj.id) throw new Error(`${name}: episode ${eNum} not found`);

  const subOrDub = audio === 'dub' ? SubOrSub?.DUB : SubOrSub?.SUB;
  const data = await Promise.race([
    inst.fetchEpisodeSources(epObj.id, undefined, subOrDub),
    new Promise((_, rej) => setTimeout(() => rej(new Error(`${name} sources timeout`)), 6500))
  ]);

  const rawSources = Array.isArray(data?.sources) ? data.sources : [];
  const referer = data?.headers?.Referer || data?.headers?.referer || '';
  const sources = rawSources
    .filter(s => s && s.url)
    .map(s => ({
      url: wrapProxy(s.url, referer),
      directUrl: s.url,
      hasReferer: Boolean(referer),
      isM3U8: Boolean(s.isM3U8 || String(s.url).includes('.m3u8')),
      quality: s.quality || 'Auto'
    }));

  if (!sources.length) throw new Error(`${name}: no playable sources`);

  return {
    engine: 'consumet',
    providerLabel: `Consumet (${name})`,
    sources,
    subtitles: mapCaptions(data?.subtitles, referer)
  };
}

async function getAnimeStreams({ title, year = '', tmdbId = '', episode = 1, audio = 'sub', engine = 'auto' }) {
  if (!title) throw new Error('Anime title is required');
  const ctx = { title, year, tmdbId, isSeries: true, season: 1, episode, audio };

  if (engine === 'pstream') {
    return tryPStream(ctx);
  }

  const consumetTasks = [
    tryConsumetAnimeProvider(ANIME.Hianime, 'Hianime', ctx),
    tryConsumetAnimeProvider(ANIME.KickAssAnime, 'KickAssAnime', ctx),
    tryConsumetAnimeProvider(ANIME.AnimePahe, 'AnimePahe', ctx),
    tryConsumetAnimeProvider(ANIME.AnimeKai, 'AnimeKai', ctx)
  ];

  const tasks = engine === 'consumet' ? consumetTasks : [...consumetTasks, tryPStream(ctx)];
  try {
    return await Promise.any(tasks);
  } catch (aggErr) {
    const errors = Array.isArray(aggErr?.errors) ? aggErr.errors.map(e => e.message) : [aggErr?.message || 'No anime stream found'];
    throw new Error(errors.join(' | '));
  }
}

module.exports = { getMediaStreams, getAnimeStreams };
