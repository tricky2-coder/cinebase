// Adapter client for an externally hosted kari-api REST microservice (cmd/api/).
// Translates CineBase title lookups into kari-api's stateless flow:
//   GET /api/search -> GET /api/episodes -> GET /api/stream
// Configured via KARI_API_URL (and optional KARI_API_KEY).

const health = require('./provider-health');
const kariData = require('./kari-data');
const { rankSources, parseQualityHeight } = require('./stream-ranker');
const { isSafeProxyUrl, ALLOWED_SEC_FETCH_SITE } = require('./hls-proxy');
const { providerOrder, providerTier, languageCode, languageRank, quickQuery, look, withMaster, foreignSubtitle } = require('../public/js/stream-language');
const ranking = require('./server-ranking');

const KARI_ID = 'kari-api';
// Sources of an unreliable or not working provider (services/server-ranking.js) go after the others. Among good
// ones language and quality still decide, as before; with no reports or pins this changes nothing.
const tierOrder = (a, b) => ranking.badness(a?.resolver) - ranking.badness(b?.resolver);
const CACHE_TTL = 5 * 60 * 1000;
const SKIP_TTL = 6 * 60 * 60 * 1000;
const MAX_MATCHES = 3;
const TIME_LIMIT = 23 * 1000; // for everything together: the apps give up after 25 seconds
const QUICK_LIMIT = 18 * 1000; // a sleeping Kari needs 12 to 16 seconds to get up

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
let supportsSkipEndpoint = true;
let providerRenames = Object.create(null);

function updateCapabilities(data) {
  if (!data || typeof data !== 'object') return;
  if (data.providerRenames && typeof data.providerRenames === 'object') {
    const next = Object.create(null);
    for (const [k, v] of Object.entries(data.providerRenames)) {
      if (typeof k === 'string' && typeof v === 'string' && k.trim() && v.trim()) {
        next[k.trim().toLowerCase()] = v.trim().toLowerCase();
      }
    }
    providerRenames = next;
  }
}

function resolveProviderAlias(name) {
  const key = String(name || '').trim().toLowerCase();
  if (!key) return '';
  return providerRenames[key] || key;
}

function cleanLangCode(raw) {
  const value = String(raw || '').trim().toLowerCase();
  if (!value || value.length > 12 || !/^[a-z]{2,3}(?:-[a-z0-9]{2,4})?$/.test(value)) return '';
  return value;
}

function buildQuickQuery({ mode, tmdbId, imdbId, season, episode, audioLang, subLang, openSubtitles }) {
  const prov = resolveProviderAlias('vidrift') || 'vidrift';
  const cleanAudioLang = cleanLangCode(audioLang);
  const cleanSubLang = cleanLangCode(subLang);
  const extra = {
    externalSkip: '1',
    ...(imdbId && /^tt\d+$/i.test(imdbId) && { imdbId }),
    ...(mode !== 'anime' && { openSubtitles: openSubtitles === false ? '0' : '1' }),
    ...(cleanAudioLang && { audioLang: cleanAudioLang }),
    ...(cleanSubLang && { subLang: cleanSubLang })
  };
  return { ...Object.fromEntries(new URLSearchParams(quickQuery({ mode, tmdbId, season, episode }))), provider: prov, ...extra };
}

function normalizeSkipTimes(rawList, source = 'kari') {
  if (!Array.isArray(rawList)) return [];
  return rawList
    .filter(seg => seg && Number.isFinite(Number(seg.start)) && Number.isFinite(Number(seg.end)) && Number(seg.end) > Number(seg.start))
    .map(seg => {
      const raw = String(seg.type || '').toLowerCase();
      const t = raw === 'outro' ? 'outro' : (raw === 'recap' ? 'recap' : (raw === 'preview' ? 'preview' : 'intro'));
      const label = t === 'outro' ? 'Skip Outro' : (t === 'recap' ? 'Skip Recap' : (t === 'preview' ? 'Skip Preview' : 'Skip Intro'));
      return {
        type: t,
        label,
        start: Number(seg.start),
        end: Number(seg.end),
        source
      };
    });
}

function headerValue(headers, name) {
  if (!headers || typeof headers !== 'object') return '';
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target && typeof v === 'string') return v;
  }
  return '';
}

function fallbackProxyUrl(rawUrl, headers, { force = false, vtt = false } = {}) {
  const target = String(rawUrl || '').trim();
  if (!target || /[\r\n\0]/.test(target)) return '';
  if (force && !isSafeProxyUrl(target)) return '';
  const hasHeaders = Boolean(headers && typeof headers === 'object');
  const refererRaw = hasHeaders ? headerValue(headers, 'referer') : '';
  const originRaw = hasHeaders ? headerValue(headers, 'origin') : '';
  const secFetchSiteRaw = hasHeaders ? headerValue(headers, 'sec-fetch-site') : '';
  const uaRaw = hasHeaders ? headerValue(headers, 'user-agent') : '';
  const referer = /[\r\n\0]/.test(refererRaw) ? '' : refererRaw.trim();
  const origin = originRaw.trim();
  const secFetchSiteNorm = /[\r\n\0]/.test(secFetchSiteRaw) ? '' : secFetchSiteRaw.trim().toLowerCase();
  const secFetchSite = ALLOWED_SEC_FETCH_SITE.has(secFetchSiteNorm) ? secFetchSiteNorm : '';
  const uaClean = /[\r\n\0]/.test(uaRaw) ? '' : uaRaw.trim();
  const ua = uaClean.length <= 512 ? uaClean : '';
  if (!force && !referer && !secFetchSite && !ua) return '';
  const qs = new URLSearchParams({ url: target });
  if (referer) qs.set('referer', referer);
  if (referer && !origin) qs.set('suppressOrigin', '1');
  if (secFetchSite) qs.set('secFetchSite', secFetchSite);
  if (ua) qs.set('ua', ua);
  if (vtt) qs.set('vtt', '1');
  return `/api/anime/proxy?${qs.toString()}`;
}

function isUsableSubRef(raw) {
  const value = String(raw || '').trim();
  if (!value || /[\r\n\0]/.test(value)) return false;
  if (/^\/(?!\/)/.test(value)) return true;
  if (/^https?:\/\//i.test(value)) {
    try { new URL(value); return true; } catch { return false; }
  }
  return false;
}

function looksSrtSub(sub) {
  const fmt = String(sub?.format || '').trim().toLowerCase();
  if (fmt === 'srt' || fmt === 'subrip') return true;
  const rawUrl = String(sub?.url || '');
  try {
    const u = new URL(rawUrl);
    if (u.pathname.toLowerCase().endsWith('.srt')) return true;
    const f = (u.searchParams.get('format') || '').toLowerCase();
    return f === 'srt' || f === 'subrip';
  } catch {
    return /\.srt(?:[?#]|$)/i.test(rawUrl);
  }
}

function normalizeSubtitles(rawSubs, base = baseUrl()) {
  if (!Array.isArray(rawSubs)) return [];
  const seenUrls = new Set();
  const items = [];
  for (const sub of rawSubs) {
    if (!sub || typeof sub !== 'object') continue;
    if (sub.preview === true || sub.kind === 'thumbnails' || sub.type === 'thumbnails') continue;

    let url = '';
    if (isUsableSubRef(sub.proxyUrl)) {
      url = absolutizeProxyUrl(sub.proxyUrl, base);
    } else if (isUsableSubRef(sub.url)) {
      const rawUrl = String(sub.url).trim();
      if (/^\/(?!\/)/.test(rawUrl)) {
        url = rawUrl.startsWith('/api/anime/proxy?') ? rawUrl : absolutizeProxyUrl(rawUrl, base);
      } else {
        const subHeaders = sub.headers || (sub.referer ? { Referer: sub.referer } : null);
        url = fallbackProxyUrl(rawUrl, subHeaders, { force: true, vtt: looksSrtSub(sub) });
      }
    }
    if (!url || seenUrls.has(url)) continue;
    seenUrls.add(url);

    const rawLang = String(sub.lang || '').trim();
    const code = rawLang ? (languageCode(rawLang) || rawLang.toLowerCase()) : '';
    const label = String(sub.label || sub.lang || 'English').trim() || 'English';
    const providerName = String(sub.providerName || sub.resolver || '').trim();
    items.push({
      url,
      code,
      label,
      lang: label,
      providerName,
      explicitDefault: Boolean(sub.default)
    });
  }

  items.sort(providerOrder);
  let defaultIdx = items.findIndex(item => item.explicitDefault);
  if (defaultIdx < 0) {
    defaultIdx = items.findIndex(item => /^(en|eng|english)\b/i.test(item.code) || /^(en|eng|english)\b/i.test(item.label));
  }
  const marked = items.map((item, i) => ({
    url: item.url,
    code: item.code,
    label: item.label,
    lang: item.lang,
    providerName: item.providerName,
    default: i === defaultIdx
  }));
  // Trim duplicate provider spam per language while keeping all languages and backup tracks.
  // Allow up to 3 for English/default, 2 for every other language code.
  const counts = new Map();
  const kept = [];
  for (const sub of marked) {
    const key = (sub.code || sub.label || 'other').toLowerCase();
    const limit = sub.default || /^(en|eng|english)\b/i.test(key) ? 3 : 2;
    const seen = counts.get(key) || 0;
    if (seen >= limit && !sub.default) continue;
    counts.set(key, seen + 1);
    kept.push(sub);
  }
  return kept;
}

// Free hosts put Kari to sleep after 15 minutes without a question, and it needs 12 to 16 seconds to get up. So it is
// asked for a sign of life while somebody is still choosing a title. The line has to be held until it answers: a
// question that was given up after a second did not wake it. Vercel may stop working for a request once that is
// answered, unless it is told what is still going on.
function wakeUp() {
  if (!enabled() || Date.now() - lastWakeAt < 5 * 60 * 1000) return;
  lastWakeAt = Date.now();
  const answer = fetchJson('/api/health', {}, 30000)
    .then(data => { updateCapabilities(data); return data; })
    .catch(() => { lastWakeAt = Date.now() - 4 * 60 * 1000; }); // again in a minute
  globalThis[Symbol.for('@vercel/request-context')]?.get?.()?.waitUntil?.(answer);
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
    const why = typeof data?.error === 'string' ? data.error : JSON.stringify(data?.error || '');
    const message = `${path}: HTTP ${res.status} (${why.replace(/token=[\w.-]+/g, 'token=...').slice(0, 240)})`;
    const err = Object.assign(new Error(message), {
      status: res.status,
      code: typeof data?.code === 'string' ? data.code : ''
    });
    if ([401, 429].includes(res.status) || (!oneSource && (res.status === 403 || res.status >= 500))) err.serviceDown = true;
    throw err;
  }
  if (!data) throw down(`${path}: the answer is not JSON`);
  return data;
}

// Being sure of the language is worth 720p instead of 1080p, but not a bad picture. Who asked for a small one gets that.
// "Auto" doesn't go first either: most of Kari's marked ones no longer exist (404, seen on 24 December 2026).
function fits(source, preferredQuality) {
  const height = parseQualityHeight(source.quality), asked = parseQualityHeight(preferredQuality);
  return asked > 0 && asked < 720 ? height === asked : height >= 720;
}
function qualityTier(source, preferredQuality) {
  const height = parseQualityHeight(source.quality), asked = parseQualityHeight(preferredQuality);
  if (asked > 0 && height === asked) return 0;
  if (asked === 0 && height >= 1080) return 0;
  if (height >= 720) return 1;
  if (height > 0) return 2;
  return 3;
}
const languageTier = (source, preferredQuality) => (source.languageRank < 2 && !fits(source, preferredQuality) ? 2 : source.languageRank);
// Of equally good ones first what plays without Kari, then what plays through it, last what nobody has looked at
const byWorth = q => (a, b) =>
  providerOrder(a, b) || tierOrder(a, b) ||
  languageTier(a, q) - languageTier(b, q)
  || fits(b, q) - fits(a, q)
  || qualityTier(a, q) - qualityTier(b, q)
  || a.cost - b.cost;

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

function normalizeStreamPayload(data, { base, audio, isAnime, preferredQuality, language }) {
  const rawSources = Array.isArray(data?.sources) ? data.sources : [];
  const rawSubs = Array.isArray(data?.subtitles) ? data.subtitles.slice() : [];

  const playable = rawSources.filter(s =>
    s && (s.proxyUrl || s.url) &&
    s.type !== 'dash' &&
    !String(s.url || '').toLowerCase().includes('.mpd')
  );

  const seenUrls = new Set();
  const sources = playable.map(raw => {
    const s = withMaster(raw); // a video-only variant would play without sound (public/js/stream-language.js)
    const hasHeaders = Boolean(s.headers && Object.keys(s.headers).length > 0);
    // Without a proxy of Kari's own, a stream that wants headers has to go through ours
    const proxied = absolutizeProxyUrl(s.proxyUrl, base)
      || (hasHeaders ? fallbackProxyUrl(s.url, s.headers) : '');
    const isM3U8 = Boolean(s.type === 'hls' || String(s.url || '').includes('.m3u8'));
    if (Array.isArray(s.subtitles)) rawSubs.push(...s.subtitles);
    const audioTracks = Array.isArray(s.audioTracks)
      ? s.audioTracks
          .filter(tr => tr && typeof tr.url === 'string' && /^https?:\/\//i.test(tr.url.trim()) && !/[\r\n\0]/.test(tr.url) && typeof tr.code === 'string' && tr.code.trim())
          .map(tr => ({ url: tr.url.trim(), code: tr.code.trim().toLowerCase() }))
      : [];
    const audioLabel = s.audioLabel || '';
    const sourceLang = s.language || '';
    const preferredAudio = s.preferredAudio || '';
    const audioInfo = s.audio || null;
    return {
      url: proxied || s.url,
      directUrl: hasHeaders ? '' : (s.url || ''),
      hasReferer: hasHeaders,
      // The same stream at its own host, with the headers that host wants to see. Apps can send them, a browser can't.
      withHeaders: hasHeaders && /^https:/i.test(s.url || '') ? { url: s.url, headers: s.headers } : null,
      isM3U8,
      ...(data.startupSnapshot && raw === data.sources[0] && s.proxyUrl && { verifiedStart: true }),
      isMP4: s.type === "mp4" || /\.mp4(?:[?#]|$)/i.test(s.url || ""),
      quality: s.quality || (s.height ? `${s.height}p` : 'Auto'),
      resolver: s.resolver,
      label: s.resolverDisplayName || s.resolver || s.quality || 'Kari',
      audio: `${audioLabel} ${sourceLang} ${preferredAudio}`.trim(),
      audioLabel,
      language: sourceLang,
      preferredAudio,
      audioInfo,
      audioTracks,
      marks: isAnime ? null : { preferredAudio, language: sourceLang, audioLabel, audio: audioInfo },
      languageRank: isAnime ? 2 : languageRank(s, language) // anime has its own choice: sub or dub
    };
  }).filter(src => !seenUrls.has(src.url) && seenUrls.add(src.url)); // variants of one master are one stream

  if (!sources.length) return null;

  // A video playlist sent as a subtitle (Movy.sx) only fails when it is picked
  const collectedSubs = normalizeSubtitles(rawSubs.filter(sub => !foreignSubtitle(sub)), base);

  // First what is surely in the right language, last what is surely in another one
  const rankedSources = rankSources(sources, {
    preferredQuality,
    audio,
    isAnime,
    hasSubtitles: collectedSubs.length > 0,
    providerId: KARI_ID
  }).sort((a, b) => providerOrder(a, b) || tierOrder(a, b) || languageTier(a, preferredQuality) - languageTier(b, preferredQuality));

  const skipTimes = normalizeSkipTimes(data?.skipTimes, 'kari');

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

// Which way does a stream play? A film is 2 to 5 GB, and the free host Kari runs on sends 5 GB a month before it is
// switched off. So first straight from its own host, then the same with the headers Kari names, and only then through Kari.
async function open(s, until) {
  const wait = AbortSignal.timeout(Math.max(1, Math.min(4000, until - Date.now())));
  const at = (url, headers) => look(url, wait, to => to.startsWith(`${baseUrl()}/`) || isSafeProxyUrl(to), headers);
  // Through our own proxy only the player can tell what plays
  const through = async () => {
    if (!/^https?:/i.test(s.url)) return { plays: true, language: '', height: 0 };
    if (await kariData.mode() === 'none') return { plays: false, language: '', height: 0 };
    return at(s.url);
  };
  const { url, headers } = s.withHeaders || { url: s.directUrl };
  if (!/^https:/i.test(url)) return through();
  const asIs = at(url), dressed = headers ? at(url, headers) : asIs;
  const own = asIs.then(async seen => (seen.plays ? { ...seen, way: 'straight' } : { ...await dressed, way: 'headers' }));
  const early = await Promise.race([own, new Promise(resolve => setTimeout(resolve, 1200, null))]);
  if (early?.plays) return early;
  const kari = through();
  if (early) return kari;
  const playing = [own, kari].map(async seen => ((await seen).plays ? seen : Promise.reject(new Error('does not play'))));
  return Promise.any(playing).catch(() => kari); // a slow host: whoever is first
}

// The start of each stream, all at once: which ones play and how, and what those without a mark are in. When the order
// is settled already, it is enough to know that the best one plays, if possible without Kari: the others stay behind it.
async function check(sources, language, out, until, settled) {
  const seen = [];
  let late, timer;
  await new Promise(resolve => {
    let left = sources.length;
    const perhapsDone = () => {
      const best = seen[sources.findIndex((_, n) => !seen[n] || seen[n].plays)];
      if (!left || (settled && best?.plays && (best.way || late))) resolve();
    };
    timer = setTimeout(() => { late = true; perhapsDone(); }, 1500);
    perhapsDone();
    sources.forEach(async (s, i) => {
      seen[i] = await open(s, until);
      left--;
      if (!seen[i].plays) out.add(s.url);
      perhapsDone();
    });
  });
  clearTimeout(timer);
  const now = sources.map((s, i) => {
    const { plays, way, language: heard, height } = seen[i] || {};
    return {
      ...s,
      ...(s.languageRank === 2 && heard && { languageRank: languageRank(seen[i], language) }),
      ...(height > parseQualityHeight(s.quality) && { quality: `${height}p` }),
      ...(way === 'straight' && { directUrl: s.withHeaders?.url || s.directUrl, hasReferer: false }),
      ...(plays && way !== 'headers' && { withHeaders: null }),
      ...(plays && !way && { directUrl: '', hasReferer: true }),
      cost: !plays ? 2 : way ? 0 : 1
    };
  });
  now.forEach(s => { if (s.languageRank > 2) out.add(s.url); });
  return now.filter(s => !out.has(s.url));
}

/**
 * What VidRift has and really plays, best first. A stream that is surely right, and not small, is enough. Without one,
 * English will do for a title in another language, and so will a language that nobody knows. Same as in player.js.
 * Behind them come the ones that weren't looked at, for when the first ones stop.
 */
async function quickStreams({ mode, tmdbId, imdbId, season, episode, preferredQuality, language, audioLang, subLang, openSubtitles }) {
  const start = Date.now(), until = start + TIME_LIMIT;
  const query = buildQuickQuery({ mode, tmdbId, imdbId, season, episode, audioLang, subLang, openSubtitles });
  const ask = () => fetchJson('/api/stream', query, QUICK_LIMIT - (Date.now() - start));
  // Retry a transient lookup failure once within the same time budget.
  const data = await ask().catch(err => (err.serviceDown || Date.now() - start > 8000 ? Promise.reject(err) : ask()));
  const found = normalizeStreamPayload(data, { base: baseUrl(), isAnime: false, preferredQuality, language });
  const all = (found?.sources || []).filter(s => (s.isM3U8 || s.isMP4) && s.languageRank < 3);
  const verified = all.find(s => s.verifiedStart && s.languageRank < 2);
  if (verified && !preferredQuality && (!providerTier(verified) || all.every(providerTier))) {
    const sources = await withoutKari([verified, ...all.filter(s => s !== verified)]);
    if (sources.length) return { ...found, sources };
  }
  const tier = s => languageTier(s, preferredQuality);
  const out = new Set(); // those that don't play, and those that turn out to be in another language
  const sure = all.filter(s => tier(s) < (languageCode(language) === 'en' ? 2 : 1)).slice(0, 6);
  let sources = await check(sure, language, out, until, true);
  if (!sources.length) sources = await check(all.filter(s => !sure.includes(s)).slice(0, 6), language, out, until);
  if (!sources.length) return null;
  sources.sort(byWorth(preferredQuality));
  const known = new Set(sources.map(s => s.url));
  return { ...found, sources: await withoutKari([...sources, ...all.filter(s => !known.has(s.url) && !out.has(s.url))]) };
}

/**
 * What all of Kari's sources have, for titles VidRift doesn't know. Kari waits for the slowest of them, so this takes
 * half a minute or more: only for apps that ask for it (?all=1) and show something else meanwhile. Vercel ends every
 * request after 60 seconds.
 */
async function allStreams({ mode, title, tmdbId, imdbId, season, episode, preferredQuality, language, audioLang, subLang, openSubtitles }) {
  const until = Date.now() + 56000;
  const cleanAudioLang = cleanLangCode(audioLang);
  const cleanSubLang = cleanLangCode(subLang);
  const data = await fetchJson('/api/stream', {
    id: tmdbId,
    mediaId: tmdbId,
    provider: resolveProviderAlias('movysx') || 'movysx',
    all: '1',
    mode,
    title,
    tmdbId,
    ...(imdbId && /^tt\d+$/i.test(imdbId) && { imdbId }),
    ...(mode === 'tv' && { season, episode }),
    ...(mode !== 'anime' && { openSubtitles: openSubtitles === false ? '0' : '1' }),
    ...(cleanAudioLang && { audioLang: cleanAudioLang }),
    ...(cleanSubLang && { subLang: cleanSubLang }),
    externalSkip: '1'
  }, 50000);
  const found = normalizeStreamPayload(data, { base: baseUrl(), isAnime: false, preferredQuality, language });
  const all = (found?.sources || []).filter(s => (s.isM3U8 || s.isMP4) && s.languageRank < 3);
  const out = new Set();
  const sources = await check(all.slice(0, 24), language, out, until);
  if (!sources.length) return null;
  sources.sort(byWorth(preferredQuality));
  const known = new Set(sources.map(s => s.url));
  return { ...found, sources: await withoutKari([...sources, ...all.filter(s => !known.has(s.url) && !out.has(s.url))]) };
}

// When Kari's data for the month is used up, its addresses must not reach the apps either: they would play them.
// Keep s.url empty when a stream requires headers (never emit a duplicate dead headerless URL alongside withHeaders).
async function withoutKari(sources) {
  if (await kariData.mode() !== 'none') return sources;
  const base = baseUrl();
  return sources.map(s => {
    if (!base || !s.url.startsWith(`${base}/`)) return s;
    if (s.directUrl) return { ...s, url: s.directUrl };
    if (s.withHeaders?.url) return { ...s, url: '', hasReferer: true };
    return { ...s, url: '' };
  }).filter(s => s.url || s.withHeaders?.url);
}

function keep(cacheKey, val) {
  streamCache.set(cacheKey, { exp: Date.now() + CACHE_TTL, val });
  if (streamCache.size > 200) streamCache.delete(streamCache.keys().next().value);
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
  imdbId = '',
  anilistId = '',
  season = 1,
  episode = 1,
  audio = 'sub',
  preferredQuality = '',
  language = '',
  audioLang = '',
  subLang = '',
  openSubtitles = true,
  all = false
} = {}) {
  const base = baseUrl();
  if (!base || !title || health.isCoolingDown(KARI_ID)) return null;

  const isAnime = mode === 'anime';
  const isSeries = mode === 'tv' || mode === 'series' || isAnime;
  const cleanAudioLang = cleanLangCode(audioLang);
  const cleanSubLang = cleanLangCode(subLang);
  const openSubsFlag = isAnime ? '' : (openSubtitles === false ? '0' : '1');
  const cacheKey = `${mode}:${anilistId || tmdbId || title}:${season}:${episode}:${audio}:${preferredQuality}:${language}:${cleanAudioLang}:${cleanSubLang}:${openSubsFlag}:${all}`;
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
      provider: resolveProviderAlias(match.provider) || match.provider,
      mode,
      title: match.title || title,
      season: isSeries ? epSeason : undefined,
      episode: isSeries ? epNum : undefined,
      tmdbId: match.tmdbId || tmdbId,
      imdbId: (imdbId && /^tt\d+$/i.test(imdbId)) ? imdbId : undefined,
      anilistId: match.anilistId || anilistId,
      audio: isAnime ? audio : undefined,
      ...(cleanAudioLang && { audioLang: cleanAudioLang }),
      ...(cleanSubLang && { subLang: cleanSubLang }),
      ...(!isAnime && { openSubtitles: openSubtitles === false ? '0' : '1' }),
      externalSkip: '1'
    };
    const streamData = await ask('/api/stream', streamQuery, isLast ? 20000 : 10000);
    const normalized = normalizeStreamPayload(streamData, { base, audio, isAnime, preferredQuality, language });
    if (!normalized) throw new Error('no playable HLS/MP4 sources');
    if (isAnime && startAt + TIME_LIMIT - Date.now() > 2000) { // the order stays, but those that don't play go last: they may only be slow
      const all = normalized.sources, out = new Set();
      const good = await check(all.slice(0, 6), '', out, startAt + TIME_LIMIT);
      normalized.sources = [...good, ...all.slice(6), ...all.filter(s => out.has(s.url))];
    }
    normalized.sources = await withoutKari(normalized.sources);
    if (!normalized.sources.length) throw new Error('only through Kari, and its data for this month is used up');

    keep(cacheKey, normalized);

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

  // Films and shows are asked for the quick way: everybody together needs longer than somebody who pressed Play waits.
  // When it finds nothing it is better to say so at once, because then the apps open their web player, and ask for all.
  if (!isAnime && /^\d+$/.test(tmdbId)) {
    const how = all ? 'all sources' : 'quick';
    try {
      const found = await (all ? allStreams : quickStreams)({
        mode, title, tmdbId, imdbId, season, episode, preferredQuality, language,
        audioLang: cleanAudioLang, subLang: cleanSubLang, openSubtitles
      });
      health.recordSuccess(KARI_ID, Date.now() - startAt);
      if (found) keep(cacheKey, found);
      else console.error(`Kari error: ${how}, nothing for "${title}" (${mode})`);
      return found;
    } catch (err) {
      console.error(`Kari error: ${how}, "${title}" (${mode}):`, err.message);
      if (err.serviceDown) health.recordFailure(KARI_ID, err);
      return null;
    }
  }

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

async function getSkipMarkers(params = {}) {
  if (!enabled() || !supportsSkipEndpoint || health.isCoolingDown(KARI_ID)) return null;
  const mediaType = String(params.mediaType || '').toLowerCase();
  const mode = mediaType === 'anime' ? 'anime' : (mediaType === 'series' || mediaType === 'tv' ? 'tv' : 'movies');
  const query = {
    mode,
    title: params.title || undefined,
    tmdbId: /^\d+$/.test(String(params.tmdbId || '')) ? String(params.tmdbId) : undefined,
    imdbId: /^tt\d+$/i.test(String(params.imdbId || '')) ? String(params.imdbId) : undefined,
    anilistId: /^\d+$/.test(String(params.anilistId || '')) ? String(params.anilistId) : undefined,
    malId: /^\d+$/.test(String(params.malId || '')) ? String(params.malId) : undefined,
    season: mode === 'tv' ? (parseInt(params.season, 10) || 1) : undefined,
    episode: (mode === 'tv' || mode === 'anime') ? (parseInt(params.episode, 10) || 1) : undefined
  };
  if (!query.title && !query.tmdbId && !query.imdbId && !query.anilistId && !query.malId) return null;
  try {
    const data = await fetchJson('/api/skip', query, 4000);
    const markers = normalizeSkipTimes(data?.skipTimes, data?.source || 'kari');
    return markers.length ? markers : null;
  } catch (err) {
    if (/HTTP 404/.test(err.message)) supportsSkipEndpoint = false;
    return null;
  }
}

async function getSubtitles(params = {}) {
  const base = baseUrl();
  const reqLang = cleanLangCode(params.subLang || params.lang);
  const fallbackLang = reqLang || 'en';
  if (!base || health.isCoolingDown(KARI_ID)) return { configured: false, lang: fallbackLang, subtitles: [] };
  const mode = params.mode === 'anime' ? 'anime' : (params.mode === 'tv' || params.mode === 'series' ? 'tv' : 'movies');
  const title = typeof params.title === 'string' ? params.title.trim().slice(0, 180) : '';
  const id = typeof params.id === 'string' ? params.id.trim().slice(0, 200) : '';
  const resolver = typeof params.resolver === 'string' ? params.resolver.trim().slice(0, 80) : '';
  const query = {
    mode,
    title: title || undefined,
    tmdbId: /^\d+$/.test(String(params.tmdbId || '')) ? String(params.tmdbId) : undefined,
    season: mode === 'tv' ? Math.max(1, parseInt(params.season, 10) || 1) : undefined,
    episode: (mode === 'tv' || mode === 'anime') ? Math.max(1, parseInt(params.episode, 10) || 1) : undefined,
    lang: reqLang || undefined,
    id: id || undefined,
    resolver: resolver || undefined
  };
  if (!query.title && !query.tmdbId && !query.id) {
    return { configured: false, lang: fallbackLang, subtitles: [] };
  }
  try {
    const data = await fetchJson('/api/subtitles', query, 5000);
    const raw = Array.isArray(data?.subtitles) ? data.subtitles.slice() : [];
    if (data?.subtitle && typeof data.subtitle === 'object') raw.unshift(data.subtitle);
    return {
      configured: Boolean(data?.configured),
      lang: cleanLangCode(data?.lang) || fallbackLang,
      subtitles: normalizeSubtitles(raw, base)
    };
  } catch (err) {
    if (err?.status === 404 && (!err.code || err.code === 'no_subtitles')) {
      return { configured: true, lang: fallbackLang, subtitles: [] };
    }
    return { configured: false, lang: fallbackLang, subtitles: [] };
  }
}

async function getProviders(mode = '') {
  if (!enabled()) return null;
  try {
    return await fetchJson('/api/providers', mode ? { mode } : {}, 2500);
  } catch {
    return null;
  }
}

async function getHealth() {
  if (!enabled()) return null;
  try {
    const data = await fetchJson('/api/health', {}, 2500);
    updateCapabilities(data);
    return data;
  } catch {
    return null;
  }
}

module.exports = {
  enabled,
  browserUrl,
  wakeUp,
  resolveStreams,
  resolveProviderAlias,
  cleanLangCode,
  normalizeSubtitles,
  normalizeStreamPayload,
  normalizeSkipTimes,
  getCachedSkipMarkers,
  getSkipMarkers,
  getSubtitles,
  getProviders,
  getHealth
};
