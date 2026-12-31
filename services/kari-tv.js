const { providerOrder, languageCode, quickQuery } = require('../public/js/stream-language');
const base = new URL(process.env.KARI_API_URL || 'https://132-145-32-59.sslip.io');

async function request(path, query, timeout) {
  const headers = {};
  if (process.env.KARI_API_URL && process.env.KARI_API_KEY) headers.Authorization = 'Bearer ' + process.env.KARI_API_KEY;
  const res = await fetch(new URL(path + '?' + query, base), {
    redirect: 'error', headers, signal: AbortSignal.timeout(timeout)
  });
  if (!res.ok) throw Error('Kari unavailable');
  return res.json();
}

// Keep upstream URLs, cookies and provider headers out of browser and TV payloads.
function ticket(value) {
  if (!value) return '';
  try {
    const u = new URL(value, base);
    if (u.origin === base.origin && !u.username && !u.password &&
        ['/api/proxy', '/api/subtitles/file'].includes(u.pathname)) return u.href;
  } catch {}
  return '';
}

function tracks(raw, lang) {
  const seen = new Set(), result = [];
  for (const s of raw) {
    const url = ticket(s.proxyUrl || s.url);
    const key = JSON.stringify([s.url || url, s.lang, s.providerName || s.resolver, s.label]);
    if (!url || seen.has(key)) continue;
    seen.add(key);
    const code = languageCode(s.lang || s.label);
    const label = s.label || s.lang || 'Subtitles';
    result.push({ url, lang: label, code, label, providerName: s.providerName || s.resolver || '' });
  }
  result.sort(providerOrder);
  const preferred = result.find(t => t.code === (languageCode(lang) || 'en')) || result[0];
  if (preferred && lang !== 'off') preferred.default = true;
  return result;
}

async function media(params, options) {
  if (!/^\d+$/.test(params.tmdbId)) return null;
  const q = new URLSearchParams(quickQuery({ ...params, mode: params.type === 'Series' ? 'tv' : 'movies' }));
  const full = options.all === '1';
  if (full) { q.set('startup', 'full'); q.set('all', '1'); q.delete('provider'); }
  for (const name of ['quality', 'audioLang', 'subLang']) {
    if (typeof options[name] === 'string') q.set(name, options[name].slice(0, 24));
  }
  q.set('externalSkip', '1');
  const data = await request('/api/stream', q, full ? 16000 : 6500);
  const rows = data.sources || [];
  const sources = rows.filter(s => ticket(s.proxyUrl) && ['hls', 'mp4'].includes(s.type)).map(s => ({
    url: ticket(s.proxyUrl), isM3U8: s.type === 'hls', quality: s.quality || 'Auto',
    label: s.resolverDisplayName || s.resolver || 'Kari', resolver: s.resolver,
    language: s.language, preferredAudio: s.preferredAudio, audioLabel: s.audioLabel
  })).sort(providerOrder);
  if (!sources.length) return null;
  const subtitles = tracks([...(data.subtitles || []), ...rows.flatMap(s => s.subtitles || [])], options.subLang);
  // Native players may open every supplied subtitle at startup. Keep the full list for all=1.
  const counts = new Map();
  const initial = full || options.webCaptions === true ? subtitles : subtitles.filter(t => {
    const key = t.code || t.lang;
    const count = counts.get(key) || 0;
    counts.set(key, count + 1);
    return count < 3;
  });
  return { sources, subtitles: initial, providerLabel: 'Kari', provider: 'kari' };
}

async function subtitles(params) {
  const q = new URLSearchParams();
  for (const name of ['mode', 'tmdbId', 'season', 'episode', 'title', 'id', 'resolver', 'lang']) {
    if (typeof params[name] === 'string') q.set(name, params[name].slice(0, 180));
  }
  const lang = languageCode(params.subLang || params.lang) || 'en';
  q.set('lang', lang);
  const data = await request('/api/subtitles', q, 5500);
  return { configured: data.configured !== false, lang, subtitles: tracks([...(data.subtitle ? [data.subtitle] : []), ...(data.subtitles || [])], lang) };
}

// Where the apps may ask Kari themselves, as the website's browser does: the address this server uses,
// or null when Kari needs a key (the key stays on the server).
function appUrl() {
  if (String(process.env.KARI_API_KEY || '').trim()) return null;
  return base.href.replace(/\/+$/, '');
}

module.exports = { media, subtitles, appUrl };
