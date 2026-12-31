// Viewing statistics for one profile (checklist D06–D09), worked out on request from that profile's
// watch_history rows. Read-only: nothing here writes to the database or keeps the results.
//
// What the data can and cannot tell: watch_history holds ONE row per title with the latest saved episode,
// the position in it and its running time. So viewing time is a minimum (earlier episodes of a series are
// not kept), and "completed" is only known where the catalogue says how a series ends.
const db = require('../db');
const tmdb = require('./tmdb');
const anilist = require('./anilist');

const FINISHED = 0.9;     // share of the running time that counts as watched to the end
const MAX_ROWS = 2000;    // one row per title, so this is far more than a profile has
const LOOKUPS = 30;       // newest titles whose genres / episode counts are looked up
const BUDGET_MS = 3500;   // catalogue lookups that take longer count as "not determined"

const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0);
const secondsOf = r => {
  const p = Math.max(0, num(r.progress_seconds)), d = Math.max(0, num(r.duration_seconds));
  return d > 0 ? Math.min(p, d) : p;
};
const finished = r => num(r.duration_seconds) > 0 && num(r.progress_seconds) >= FINISHED * num(r.duration_seconds);

function duration(seconds) {
  const m = Math.floor(seconds / 60), h = Math.floor(m / 60);
  if (!h) return `${m} min`;
  return `${h} h ${String(m % 60).padStart(2, '0')} min`;
}

// What a row is: from its address first (the player always sends the title page), then from media_type
function kindOf(row, local) {
  const m = /^\/(m|tv|a|t)\/(\d+)/.exec(row.href || '');
  if (m?.[1] === 'm') return { kind: 'movie', source: 'tmdb', id: m[2] };
  if (m?.[1] === 'tv') return { kind: 'series', source: 'tmdb', id: m[2] };
  if (m?.[1] === 'a') return { kind: 'anime', source: 'anilist', id: m[2] };
  if (m?.[1] === 't' && local.has(m[2])) {
    const t = local.get(m[2]);
    return { kind: t.type === 'Series' ? 'series' : 'movie', source: 'local', id: m[2], local: t };
  }
  const type = String(row.media_type || '').toLowerCase();
  const kind = type === 'anime' ? 'anime' : type === 'series' || type === 'tv' ? 'series' : type === 'movie' ? 'movie' : 'other';
  return { kind, source: null, id: null };
}

async function localTitles(rows) {
  const ids = [...new Set(rows.map(r => /^\/t\/(\d+)/.exec(r.href || '')?.[1]).filter(Boolean))];
  const map = new Map();
  for (let i = 0; i < ids.length; i += 200) {
    const part = ids.slice(i, i + 200);
    const found = await db.all(`SELECT id, type, genre, status, tmdb_id FROM titles WHERE id IN (${part.map(() => '?').join(',')})`, ...part);
    found.forEach(t => map.set(String(t.id), t));
  }
  return map;
}

const tvInfo = id => tmdb.titlePage('tv', id).then(p => ({
  genres: (p.facts?.genres || []).map(g => g.name), status: p.item?.status, seasons: p.seasons || []
}));

// Genres and how a series ends, from the catalogues the title pages already use (both cache their answers)
function lookup(k) {
  if (k.source === 'tmdb' && tmdb.enabled()) {
    return k.kind === 'series' ? tvInfo(k.id) : tmdb.titlePage('movie', k.id).then(p => ({ genres: (p.facts?.genres || []).map(g => g.name) }));
  }
  if (k.source === 'anilist') {
    return anilist.titlePage(Number(k.id)).then(p => ({
      genres: (p.facts?.genres || []).map(g => g.name), status: p.item?.status,
      episodes: p.facts?.episodes || p.item?.episode_count || null, movie: p.item?.type === 'Movie'
    }));
  }
  if (k.source === 'local' && k.kind === 'series' && k.local?.tmdb_id && tmdb.enabled()) return tvInfo(k.local.tmdb_id);
  return null;
}

// Waits for the lookups up to `ms`; unfinished or failed ones come back as undefined
async function settleWithin(tasks, ms) {
  const out = tasks.map(() => undefined);
  let timer;
  const deadline = new Promise(resolve => { timer = setTimeout(resolve, ms); });
  const all = Promise.all(tasks.map((t, i) => (t ? Promise.resolve(t).then(v => { out[i] = v; }, () => {}) : null)));
  await Promise.race([all, deadline]);
  clearTimeout(timer);
  return out;
}

// true / false when it can be told, null when it cannot
function completed(row, k, info) {
  if (k.kind === 'anime' && info?.movie) return null; // a film, counted with the films
  if (!info || !info.status) return null;
  if (info.status !== 'Ended') return false; // still airing or not out: there is no last episode yet
  if (k.kind === 'anime') return info.episodes ? num(row.episode) === Number(info.episodes) && finished(row) : null;
  const last = (info.seasons || []).reduce((a, s) => (s.n > (a?.n || 0) ? s : a), null);
  if (!last) return null;
  return num(row.season) === last.n && num(row.episode) === last.episodes && finished(row);
}

// opts.lookups: also ask the catalogues for genres and series endings (the full page); off for the short summary
async function viewingStats(profileId, { lookups = true, limit = LOOKUPS, budgetMs = BUDGET_MS } = {}) {
  const rows = profileId ? await db.all(
    `SELECT media_type, media_id, title, href, season, episode, progress_seconds, duration_seconds, updated_at
     FROM watch_history WHERE profile_id = ? ORDER BY updated_at DESC LIMIT ?`, profileId, MAX_ROWS) : [];
  const local = await localTitles(rows);
  const kinds = rows.map(r => kindOf(r, local));

  const titles = { total: rows.length, movie: 0, series: 0, anime: 0, other: 0 };
  kinds.forEach(k => { titles[k.kind] += 1; });

  const seconds = rows.reduce((s, r) => s + secondsOf(r), 0);
  const films = rows.filter((r, i) => kinds[i].kind === 'movie');
  const timed = films.filter(r => num(r.duration_seconds) > 0);

  const stats = {
    empty: rows.length === 0,
    titles,
    time: { seconds: Math.round(seconds), text: duration(seconds) },
    finishedFilms: { count: timed.filter(finished).length, of: films.length, withDuration: timed.length },
    first: rows.length ? rows[rows.length - 1].updated_at : null,
    last: rows.length ? rows[0].updated_at : null,
    looked: false
  };
  if (!lookups) return stats;

  // Genres: local catalogue entries carry their own; others are looked up for the newest `limit` titles
  const infos = await settleWithin(kinds.map((k, i) => (i < limit ? lookup(k) : null)), budgetMs);
  const genreCount = new Map();
  let withGenres = 0;
  rows.forEach((r, i) => {
    const k = kinds[i];
    const names = k.source === 'local' ? String(k.local?.genre || '').split(/\s*[,/|]\s*/) : (infos[i]?.genres || []);
    const clean = [...new Set(names.map(n => String(n || '').trim()).filter(Boolean))];
    if (!clean.length) return;
    withGenres += 1;
    clean.forEach(n => genreCount.set(n, (genreCount.get(n) || 0) + 1));
  });
  const top = [...genreCount.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 5).map(([name, count]) => ({ name, count }));

  const series = [];
  rows.forEach((r, i) => {
    const k = kinds[i];
    if (k.kind === 'series' || (k.kind === 'anime' && !infos[i]?.movie)) series.push({ title: r.title, done: completed(r, k, infos[i]) });
  });
  const done = series.filter(s => s.done === true);
  stats.genres = { top, basedOn: withGenres, of: rows.length };
  stats.completedSeries = {
    count: done.length,
    titles: done.map(s => s.title).slice(0, 12),
    determined: series.filter(s => s.done !== null).length,
    of: series.length
  };
  stats.looked = true;
  stats.catalogue = tmdb.enabled();
  return stats;
}

module.exports = { viewingStats, FINISHED, _test: { kindOf, completed, duration, secondsOf } };
