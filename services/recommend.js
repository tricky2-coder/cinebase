// Personal rows: "Because you watched …" and "Top picks", built from a profile's history and list.
const db = require('../db');
const tmdb = require('./tmdb');
const anilist = require('./anilist');

const HREF_RE = /^\/(m|tv|a)\/(\d+)/;
const MEDIA = { m: 'movie', tv: 'tv', a: 'anime' };
const keyOf = s => `${s.media}:${s.id}`;

// History / watchlist rows -> { media, id, title }, newest first, one per title
async function resolve(rows) {
  const localIds = [...new Set(rows.map(r => /^\/t\/(\d+)/.exec(r.href || '')?.[1]).filter(Boolean))];
  const local = new Map();
  if (localIds.length) {
    const found = await db.all(`SELECT id, type, tmdb_id, anilist_id FROM titles WHERE id IN (${localIds.map(() => '?').join(',')})`, ...localIds);
    found.forEach(t => local.set(String(t.id), t));
  }
  const seen = new Set();
  const out = [];
  for (const r of rows) {
    let media = null, id = null;
    const m = HREF_RE.exec(r.href || '');
    if (m) { media = MEDIA[m[1]]; id = Number(m[2]); }
    else {
      const t = local.get(/^\/t\/(\d+)/.exec(r.href || '')?.[1]);
      if (t?.anilist_id) { media = 'anime'; id = t.anilist_id; }
      else if (t?.tmdb_id) { media = t.type === 'Series' ? 'tv' : 'movie'; id = t.tmdb_id; }
    }
    if (!media || seen.has(`${media}:${id}`)) continue;
    seen.add(`${media}:${id}`);
    out.push({ media, id, title: r.title });
  }
  return out;
}

// What this profile has watched, or saved when it hasn't watched anything yet
async function seeds(profileId) {
  if (!profileId) return { verb: 'watched', list: [], known: new Set() };
  const [history, saved] = await Promise.all([
    db.all('SELECT title, href FROM watch_history WHERE profile_id = ? ORDER BY updated_at DESC LIMIT 40', profileId),
    db.all('SELECT title, href FROM watchlists WHERE profile_id = ? ORDER BY id DESC LIMIT 40', profileId)
  ]);
  const usable = s => s.media === 'anime' || tmdb.enabled();
  const watched = (await resolve(history)).filter(usable);
  const listed = (await resolve(saved)).filter(usable);
  return {
    verb: watched.length ? 'watched' : 'saved',
    list: watched.length ? watched : listed,
    listed,
    known: new Set(watched.map(keyOf))
  };
}

const cardKey = c => keyOf({ media: c.anilist_id ? 'anime' : (c.type === 'Series' ? 'tv' : 'movie'), id: c.anilist_id || c.tmdb_id });

async function similarTo(seed) {
  if (seed.media === 'anime') return (await anilist.titlePage(seed.id)).similar || [];
  return (await tmdb.recommendations(seed.media, seed.id)).items;
}

// Titles recommended by several recent watches rank first; recent watches count for more
async function topPicks(s, limit = 20) {
  const from = [...s.list, ...(s.verb === 'watched' ? s.listed : [])].filter(x => x.media !== 'anime').slice(0, 6);
  const lists = await Promise.allSettled(from.map(similarTo));
  const saved = new Set((s.listed || []).map(keyOf));
  // Give the adjacent Because You row first choice of its recommendations.
  const lead = lists.slice(0, 3).find(r => r.status === 'fulfilled' && r.value.filter(c => !s.known.has(cardKey(c))).length >= 4);
  const repeated = new Set(lead?.value.map(cardKey));
  const scores = new Map();
  lists.forEach((r, i) => {
    if (r.status !== 'fulfilled') return;
    r.value.forEach((card, pos) => {
      const k = cardKey(card);
      if (s.known.has(k) || saved.has(k)) return;
      const cur = scores.get(k) || { card, score: 0 };
      cur.score += (24 - pos) * (1 - i * 0.1);
      scores.set(k, cur);
    });
  });
  return [...scores.values()].sort((a, b) => Number(repeated.has(cardKey(a.card))) - Number(repeated.has(cardKey(b.card))) || b.score - a.score).slice(0, limit).map(x => x.card);
}

module.exports = { seeds, similarTo, topPicks, cardKey };
