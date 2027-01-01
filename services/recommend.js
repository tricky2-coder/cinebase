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

// ---------------------------------------------------------------- VARIETY (B18, B19)
// Rows keep every title they had; only the order changes, so that neighbours differ.

const STOP = new Set(['the', 'a', 'an', 'and', 'of', 'le', 'la', 'el', 'der', 'die', 'das']);
// The part of a title a franchise shares: "Harry Potter and the …" / "Toy Story 3" / "Spider-Man: Homecoming"
// -> "harry potter" / "toy story" / "spider man". A guess that can only reorder a row, never drop a title.
function franchiseKey(title) {
  const head = String(title || '').toLowerCase().split(/\s*[:–—]\s*|\s+-\s+/)[0];
  const words = head.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim().split(' ')
    .filter(w => w && !STOP.has(w) && !/^(\d+|[ivx]+|part|chapter|vol|volume)$/.test(w));
  return words.slice(0, 2).join(' ');
}

// Reorders cards so that, where the list allows it, a franchise doesn't repeat within `gap` places and a card
// differs from the one before it in `group` (e.g. which watched title it came from) and genre. Looks at most
// `reach` cards ahead, a card is never placed more than `delay` places after its original position, and the
// titles of one franchise keep their order. Deterministic, and keeps every card exactly once.
function spread(cards, { group = () => '', reach = 6, gap = 2, delay = 3 } = {}) {
  const pool = (cards || []).map((card, i) => ({ card, i, fr: franchiseKey(card?.title), genre: card?.genre || '', group: String(group(card) ?? '') }));
  const out = [];
  while (pool.length) {
    const recent = out.slice(-gap), prev = out[out.length - 1];
    let best = 0;
    if (out.length - pool[0].i < delay) {
      let bestCost = Infinity;
      for (let j = 0; j < Math.min(reach, pool.length); j++) {
        const c = pool[j];
        if (c.fr && pool.slice(0, j).some(o => o.fr === c.fr)) continue; // an earlier title of its franchise goes first
        // Jumping ahead costs too, so a card moves forward far only to avoid a franchise repeat
        const cost = (c.fr && recent.some(r => r.fr === c.fr) ? 4 : 0)
          + (prev && c.group && c.group === prev.group ? 2 : 0)
          + (prev && c.genre && c.genre === prev.genre ? 1 : 0)
          + 0.75 * j;
        if (cost < bestCost) { best = j; bestCost = cost; }
        if (!cost) break;
      }
    }
    out.push(pool.splice(best, 1)[0]);
  }
  return out.map(x => x.card);
}

// The catalogue's own ranking (Top Picks scores positions in it)
async function similarRaw(seed) {
  if (seed.media === 'anime') return (await anilist.titlePage(seed.id)).similar || [];
  return (await tmdb.recommendations(seed.media, seed.id)).items;
}

// "Because you watched …": the same titles, with sequels and look-alikes spaced out
async function similarTo(seed) {
  return spread(await similarRaw(seed));
}

// What the personal rows are built from right now (for Settings): the newest titles in this profile's history,
// or My List when nothing has been watched. Read-only.
async function basis(profileId, limit = 8) {
  if (!profileId) return { from: 'none', items: [] };
  const history = await db.all('SELECT title, href FROM watch_history WHERE profile_id = ? ORDER BY updated_at DESC LIMIT ?', profileId, limit);
  if (history.length) return { from: 'history', items: history };
  const saved = await db.all('SELECT title, href FROM watchlists WHERE profile_id = ? ORDER BY id DESC LIMIT ?', profileId, limit);
  return { from: saved.length ? 'list' : 'none', items: saved };
}

// Titles recommended by several recent watches rank first; recent watches count for more
async function topPicks(s, limit = 20) {
  const from = [...s.list, ...(s.verb === 'watched' ? s.listed : [])].filter(x => x.media !== 'anime').slice(0, 6);
  const lists = await Promise.allSettled(from.map(similarRaw));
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
      const cur = scores.get(k) || { card, score: 0, from: i, best: 0 };
      const add = (24 - pos) * (1 - i * 0.1);
      cur.score += add;
      if (add > cur.best) { cur.best = add; cur.from = i; } // the watched title it is most like
      scores.set(k, cur);
    });
  });
  const ranked = [...scores.values()].sort((a, b) => Number(repeated.has(cardKey(a.card))) - Number(repeated.has(cardKey(b.card))) || b.score - a.score).slice(0, limit);
  // Same titles as the ranking chose; neighbours spaced out by source, franchise and genre. The cards the
  // Because row already shows stay at the end.
  const order = list => spread(list.map(x => x.card), { group: c => scores.get(cardKey(c))?.from });
  return [...order(ranked.filter(x => !repeated.has(cardKey(x.card)))), ...order(ranked.filter(x => repeated.has(cardKey(x.card))))];
}

module.exports = { seeds, similarTo, topPicks, cardKey, basis, spread, franchiseKey };
