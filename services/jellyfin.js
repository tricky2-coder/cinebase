// Optional self-hosted Jellyfin direct stream provider (mirrors services/plex.js).
// Configured via JELLYFIN_URL and JELLYFIN_API_KEY.

function baseUrl() {
  return (process.env.JELLYFIN_URL || '').trim().replace(/\/+$/, '');
}

function apiKey() {
  return (process.env.JELLYFIN_API_KEY || '').trim();
}

function enabled() {
  return Boolean(baseUrl() && apiKey());
}

function headers() {
  return {
    Accept: 'application/json',
    'X-Emby-Token': apiKey()
  };
}

function wrapProxy(url) {
  return `/api/anime/proxy?url=${encodeURIComponent(url)}`;
}

async function searchItem(base, { title, year, tmdbId, isSeries }, signal) {
  const qs = new URLSearchParams({
    SearchTerm: title,
    Recursive: 'true',
    IncludeItemTypes: isSeries ? 'Series' : 'Movie',
    Fields: 'ProviderIds,ProductionYear',
    Limit: '8'
  });
  const res = await fetch(`${base}/Items?${qs.toString()}`, {
    headers: headers(),
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(5000)]) : AbortSignal.timeout(5000)
  });
  if (!res.ok) throw new Error(`Jellyfin HTTP ${res.status}`);
  const data = await res.json();
  const items = Array.isArray(data?.Items) ? data.Items : [];
  if (!items.length) return null;

  if (tmdbId) {
    const byTmdb = items.find(i => String(i.ProviderIds?.Tmdb || '') === String(tmdbId));
    if (byTmdb) return byTmdb;
  }
  const cleanTitle = String(title || '').trim().toLowerCase();
  const byExact = items.find(i =>
    String(i.Name || '').trim().toLowerCase() === cleanTitle &&
    (!year || !i.ProductionYear || String(i.ProductionYear) === String(year))
  );
  return byExact || items[0];
}

async function findEpisodeItem(base, seriesId, season, episode, signal) {
  const qs = new URLSearchParams({
    Season: String(Number(season) || 1),
    Fields: 'ProviderIds'
  });
  const res = await fetch(`${base}/Shows/${encodeURIComponent(seriesId)}/Episodes?${qs.toString()}`, {
    headers: headers(),
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(5000)]) : AbortSignal.timeout(5000)
  });
  if (!res.ok) throw new Error(`Jellyfin episodes HTTP ${res.status}`);
  const data = await res.json();
  const items = Array.isArray(data?.Items) ? data.Items : [];
  const epNum = Number(episode) || 1;
  return items.find(e => Number(e.IndexNumber) === epNum) || null;
}

async function getMediaStreams({ title, year = '', tmdbId = '', type = 'Movie', season = 1, episode = 1 }, signal) {
  const base = baseUrl();
  const key = apiKey();
  if (!base || !key) throw new Error('Jellyfin is not configured');
  const isSeries = type === 'Series' || type === 'tv';

  const matched = await searchItem(base, { title, year, tmdbId, isSeries }, signal);
  if (!matched) throw new Error('Jellyfin: title not found');

  let targetId = matched.Id;
  if (isSeries) {
    const ep = await findEpisodeItem(base, matched.Id, season, episode, signal);
    if (!ep) throw new Error(`Jellyfin: S${season}E${episode} not found`);
    targetId = ep.Id;
  }

  // Serve via dedicated server-side route so JELLYFIN_API_KEY never leaves the server
  // and LAN Jellyfin addresses work without weakening /api/anime/proxy SSRF guards.
  return {
    engine: 'jellyfin',
    provider: 'jellyfin',
    providerLabel: 'Jellyfin (Self-Hosted)',
    sources: [{
      url: `/api/jellyfin/stream/${encodeURIComponent(targetId)}`,
      directUrl: '',
      hasReferer: false,
      isM3U8: true,
      quality: '1080p',
      label: 'Jellyfin'
    }],
    subtitles: []
  };
}

function streamUrl(itemId) {
  const base = baseUrl();
  if (!base || !itemId) return null;
  return `${base}/Videos/${encodeURIComponent(itemId)}/master.m3u8?MediaSourceId=${encodeURIComponent(itemId)}`;
}

module.exports = { enabled, getMediaStreams, streamUrl, headers, baseUrl };
