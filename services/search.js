// Search helpers shared by the search page, its suggestions and the app API (routes/site.js findAll):
// typo-tolerant matching, the library's own titles and people, one ranked list from every source,
// and a "did you mean" correction. No network calls here: callers pass in what the catalogues returned.
const db = require('../db');

const CARD_COLS = 'id,title,type,genre,release_year,rating,poster_url,backdrop_url,trailer_key,tmdb_id,anilist_id,plex_rating_key';

// "Amélie & Co." -> "amelie and co"
const norm = s => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const words = s => norm(s).split(' ').filter(Boolean);

// Edits (insert, delete, change, swap two neighbours) between two strings; stops counting past `max`
function distance(a, b, max = 3) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev2 = null, prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (prev2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      cur.push(v);
      if (v < best) best = v;
    }
    if (best > max) return max + 1;
    prev2 = prev; prev = cur;
  }
  return prev[b.length];
}
// How many typos a word of this length may have
const allowed = n => (n <= 3 ? 0 : n <= 5 ? 1 : n <= 9 ? 2 : 3);

// How well a name matches what was typed: 5 the same · 4 starts with it · 3 a word starts with it · 2 contains it ·
// 1 close with typos · 0 no match
function matchTier(query, ...names) {
  const q = norm(query);
  if (!q) return 0;
  const qw = q.split(' ');
  let tier = 0;
  for (const name of names) {
    const n = norm(name);
    if (!n) continue;
    if (n === q) return 5;
    if (n.startsWith(q)) tier = Math.max(tier, 4);
    else if (` ${n}`.includes(` ${q}`)) tier = Math.max(tier, 3);
    else if (n.includes(q)) tier = Math.max(tier, 2);
    else if (tier < 1 && fuzzy(qw, n.split(' '))) tier = 1;
  }
  return tier;
}
// Every typed word is close to a different word of the name (the last one may be half typed)
function fuzzy(qw, nw) {
  if (!qw.length || !nw.length || qw.length > nw.length + 1) return false;
  const used = new Set();
  for (let i = 0; i < qw.length; i++) {
    const w = qw[i], last = i === qw.length - 1;
    let hit = -1, cost = Infinity;
    nw.forEach((x, k) => {
      if (used.has(k)) return;
      const d = Math.min(distance(w, x, 3), last && x.length > w.length ? distance(w, x.slice(0, w.length), 3) : Infinity);
      if (d <= allowed(Math.max(w.length, 4)) && d < cost) { hit = k; cost = d; }
    });
    if (hit < 0) {
      if (w.length <= 2) continue; // "of", "a" … don't decide it
      return false;
    }
    used.add(hit);
  }
  return used.size > 0;
}

// The library's titles and people, read once a minute (search runs on every keystroke)
let library = null;
const LIBRARY_MS = 60 * 1000;
async function libraryNow() {
  if (library && library.exp > Date.now()) return library.value;
  const rows = await db.all(`SELECT ${CARD_COLS}, director, cast_members FROM titles ORDER BY rating DESC LIMIT 5000`);
  const people = new Map();
  for (const r of rows) {
    const add = (list, role) => String(list || '').split(',').map(s => s.trim()).filter(Boolean).forEach(name => {
      const key = norm(name);
      const p = people.get(key) || { name, roles: new Set(), titles: [] };
      p.roles.add(role);
      if (!p.titles.includes(r.title)) p.titles.push(r.title);
      people.set(key, p);
    });
    add(r.director, r.type === 'Series' ? 'Creator' : 'Director');
    add(r.cast_members, 'Actor');
  }
  library = { exp: Date.now() + LIBRARY_MS, value: { rows, people: [...people.values()] } };
  return library.value;
}
const card = ({ director, cast_members, ...c }) => ({ ...c, href: c.href || `/t/${c.id}` });

// Library titles for a search: the ones whose name, director or cast match, typos allowed.
// `skipLinked`: leave out titles TMDB / AniList will show themselves.
async function libraryTitles(q, { skipLinked = false, limit = 24 } = {}) {
  const { rows } = await libraryNow();
  return rows
    .filter(r => !skipLinked || (r.tmdb_id == null && r.anilist_id == null))
    .map(r => ({ r, tier: Math.max(matchTier(q, r.title), Math.min(3, matchTier(q, ...String(r.director || '').split(','), ...String(r.cast_members || '').split(',')))) }))
    .filter(x => x.tier > 0)
    .sort((a, b) => b.tier - a.tier || (b.r.rating || 0) - (a.r.rating || 0))
    .slice(0, limit)
    .map(x => card(x.r));
}

// People in the library whose name matches: there are no person pages without TMDB, so they lead to a search for them
async function libraryPeople(q, limit = 6) {
  const { people } = await libraryNow();
  return people
    .map(p => ({ p, tier: matchTier(q, p.name) }))
    .filter(x => x.tier >= (norm(q).length >= 4 ? 1 : 3))
    .sort((a, b) => b.tier - a.tier || b.p.titles.length - a.p.titles.length)
    .slice(0, limit)
    .map(({ p }) => ({
      id: null, name: p.name, href: `/search?${new URLSearchParams({ q: p.name })}`, role: [...p.roles].join(' · '),
      known: p.titles.slice(0, 2), photo: null, source: 'Library'
    }));
}

// The people to show above the titles: somebody known, or somebody whose full name was typed. Strangers who only
// share a word with a film ("batman") stay under the People tab.
const KNOWN_VOTES = 1000;
function leadingPeople(q, people) {
  const fullName = norm(q).includes(' ');
  return people.filter(p => {
    const tier = matchTier(q, p.name);
    if (tier < 3) return false;
    if (p.source === 'Library') return true; // no pictures or votes there
    return Boolean(p.photo) && (p.votes >= KNOWN_VOTES || (tier === 5 && fullName));
  }).slice(0, 8);
}

const sameTitle = (a, b) => norm(a.title) === norm(b.title) && String(a.release_year || '') === String(b.release_year || '');
const kindOf = c => (c.anilist_id || /^Anime/.test(c.type || '') ? 'anime' : c.type === 'Series' ? 'tv' : 'movie');

// One list from every source, best match first. Within the same match, TMDB's own order (popularity) leads,
// AniList's comes next and the library's fills in. An anime TMDB also lists is shown once, as the anime.
function rank(q, { tmdb = [], anime = [], local = [] }) {
  const all = [
    ...tmdb.map((c, i) => ({ c, at: i, src: 'tmdb' })),
    ...anime.map((c, i) => ({ c, at: i + 0.5, src: 'anime' })),
    ...local.map((c, i) => ({ c, at: i + 0.25, src: 'local' }))
  ].map(x => ({ ...x, tier: matchTier(q, x.c.title, x.c.title_en, x.c.title_jp) }));
  const kept = all.filter(x => !(x.src === 'tmdb' && x.c.genre === 'Animation' && anime.some(a => sameTitle(a, x.c))));
  return kept.sort((a, b) => b.tier - a.tier || a.at - b.at).map(x => ({ ...x.c, kind: kindOf(x.c) }));
}

// A likely intended spelling from names we already have, or null. Only when it is close and actually different.
function correction(q, names) {
  const nq = norm(q);
  if (nq.length < 4) return null;
  let best = null, bestD = Infinity;
  for (const name of names) {
    const n = norm(name);
    if (!n || n === nq) continue;
    // The whole name, or as many of its first words as were typed
    const cut = n.split(' ').slice(0, nq.split(' ').length).join(' ');
    const d = Math.min(distance(nq, n, 3), distance(nq, cut, 3));
    // As close: the shorter name ("Batman", not "Batman: The Animated Series")
    if (d > 0 && d <= allowed(nq.length) && (d < bestD || (d === bestD && n.length < norm(best).length))) { best = name; bestD = d; }
  }
  return best;
}
// What was typed without one likely slip: a stray letter at either end ("sthe night of", "batmanx", easy with a TV
// remote) or a letter pressed twice ("battman"). Worth asking the catalogues for when nothing matched.
function nearMisses(q) {
  const nq = norm(q);
  if (nq.length < 4) return [];
  const twice = [...nq.matchAll(/(\p{L})\1/gu)].slice(0, 2).map(m => nq.slice(0, m.index) + nq.slice(m.index + 1));
  return [...new Set([nq.slice(1), nq.slice(0, -1), ...twice].map(s => s.trim()))].filter(s => s.length >= 3 && s !== nq);
}
async function libraryNames() {
  const { rows, people } = await libraryNow();
  return [...rows.map(r => r.title), ...people.map(p => p.name)];
}

module.exports = { norm, words, distance, matchTier, libraryTitles, libraryPeople, leadingPeople, rank, correction, nearMisses, libraryNames, kindOf };
