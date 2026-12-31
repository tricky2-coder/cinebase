// Recommendation variety (checklist B18/B19): the personal rows keep exactly the titles they had,
// only the order changes so that neighbours differ. Run: node --test website/scripts/recommend.test.js
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// services/recommend.js loads the database module: give it a throwaway local database, never a shared one.
for (const k of Object.keys(process.env)) if (/^TURSO_/i.test(k)) delete process.env[k];
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cb-recommend-test-'));
process.env.DATA_DIR = dataDir;

const db = require('../db');
const tmdb = require('../services/tmdb');
const recommend = require('../services/recommend');
const { spread, franchiseKey, cardKey } = recommend;

after(async () => {
  await db.ready.catch(() => {});
  db.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

let nextId = 1;
const card = (title, genre) => { const id = nextId++; return { id, tmdb_id: id, href: `/m/${id}`, title, type: 'Movie', genre }; };
const adjacent = (list, key) => list.reduce((n, c, i) => n + (i && key(c) && key(c) === key(list[i - 1]) ? 1 : 0), 0);
const keys = list => list.map(cardKey).sort();

test('franchise key groups sequels and ignores articles, numbers and subtitles', () => {
  assert.equal(franchiseKey('Harry Potter and the Chamber of Secrets'), 'harry potter');
  assert.equal(franchiseKey('Harry Potter and the Deathly Hallows: Part 2'), 'harry potter');
  assert.equal(franchiseKey('Toy Story 3'), 'toy story');
  assert.equal(franchiseKey('Spider-Man: Homecoming'), 'spider man');
  assert.equal(franchiseKey('The Dark Knight Rises'), 'dark knight');
  assert.equal(franchiseKey('Rocky II'), 'rocky');
  assert.equal(franchiseKey('Amélie'), 'amelie');
  assert.equal(franchiseKey('1917'), '');
  assert.equal(franchiseKey(undefined), '');
});

test('spread keeps every card exactly once and is deterministic', () => {
  const input = [
    card('Saga One', 'Action'), card('Saga Two', 'Action'), card('Saga Three', 'Action'),
    card('Quiet Film', 'Drama'), card('Funny Film', 'Comedy'), card('Saga Four', 'Action'), card('Scary Film', 'Horror')
  ];
  const a = spread(input), b = spread(input);
  assert.equal(a.length, input.length);
  assert.deepEqual(new Set(a), new Set(input));
  assert.deepEqual(a, b);
  assert.deepEqual(spread([]), []);
  assert.deepEqual(spread(undefined), []);
});

test('spread breaks up a run of one franchise when other titles allow it', () => {
  const input = [
    card('Harry Potter and the Philosopher\'s Stone', 'Fantasy'), card('Harry Potter and the Chamber of Secrets', 'Fantasy'),
    card('Harry Potter and the Prisoner of Azkaban', 'Fantasy'), card('Paddington', 'Family'), card('Matilda', 'Comedy'),
    card('Stardust', 'Adventure'), card('Harry Potter and the Goblet of Fire', 'Fantasy'), card('Coraline', 'Animation')
  ];
  assert.ok(adjacent(input, c => franchiseKey(c.title)) >= 2);
  const out = spread(input);
  assert.equal(adjacent(out, c => franchiseKey(c.title)), 0);
  assert.equal(out[0], input[0], 'the best match still leads');
});

test('spread moves cards only a few places and leaves a varied row alone', () => {
  const genres = ['Action', 'Action', 'Drama', 'Comedy', 'Action', 'Horror', 'Drama', 'Drama'];
  let seed = 7;
  const rand = () => { seed = (seed * 48271) % 2147483647; return seed; };
  const input = Array.from({ length: 40 }, (_, i) => card(`${['Alpha', 'Beta', 'Gamma'][rand() % 3]} Story ${i}`, genres[rand() % genres.length]));
  const out = spread(input);
  input.forEach((c, i) => {
    const j = out.indexOf(c);
    assert.ok(j <= i + 3, `card ${i} moved down to ${j}`);
    assert.ok(j >= i - 5, `card ${i} moved up to ${j}`);
  });
  assert.ok(adjacent(out, c => c.genre) < adjacent(input, c => c.genre), 'fewer neighbours share a genre');
  assert.ok(adjacent(out, c => franchiseKey(c.title)) < adjacent(input, c => franchiseKey(c.title)), 'fewer neighbours share a franchise');

  const varied = [card('One', 'Action'), card('Two', 'Drama'), card('Three', 'Comedy'), card('Four', 'Horror')];
  assert.deepEqual(spread(varied), varied);
});

// ---- Top Picks and Because rows, with the catalogue stubbed (no network) ----

const GENRES = ['Action', 'Drama', 'Comedy', 'Horror', 'Animation', 'Thriller'];
const shared = [card('Common Ground', 'Drama'), card('Second Wind', 'Comedy'), card('Third Rail', 'Action')];
const lists = new Map();
for (const seedId of [1, 2, 3, 4]) {
  const list = [];
  for (let p = 0; p < 20; p++) {
    if (seedId > 1 && p >= 5 && p < 8) { list.push(shared[p - 5]); continue; }
    // Each list opens with a run of one franchise and runs of one genre, like real recommendation lists
    const title = p < 4 ? `Saga${seedId} Chapter ${p + 1}` : `T${seedId}x${p} Film`; // the others are unrelated titles
    list.push(card(title, GENRES[Math.floor(p / 3) % GENRES.length]));
  }
  lists.set(seedId, list);
}
tmdb.recommendations = async (media, id) => ({ items: lists.get(Number(id)) || [] });
const s = {
  verb: 'watched',
  list: [1, 2, 3, 4].map(id => ({ media: 'movie', id, title: `Seed ${id}` })),
  listed: [],
  known: new Set()
};

// The ranking before this change, to check that the chosen titles are unchanged
async function legacyTopPicks(seeds, limit = 20) {
  const from = [...seeds.list, ...(seeds.verb === 'watched' ? seeds.listed : [])].filter(x => x.media !== 'anime').slice(0, 6);
  const res = await Promise.allSettled(from.map(x => tmdb.recommendations(x.media, x.id).then(r => r.items)));
  const saved = new Set();
  const lead = res.slice(0, 3).find(r => r.status === 'fulfilled' && r.value.filter(c => !seeds.known.has(cardKey(c))).length >= 4);
  const repeated = new Set(lead?.value.map(cardKey));
  const scores = new Map();
  res.forEach((r, i) => {
    if (r.status !== 'fulfilled') return;
    r.value.forEach((c, pos) => {
      const k = cardKey(c);
      if (seeds.known.has(k) || saved.has(k)) return;
      const cur = scores.get(k) || { card: c, score: 0 };
      cur.score += (24 - pos) * (1 - i * 0.1);
      scores.set(k, cur);
    });
  });
  return { repeated, cards: [...scores.values()].sort((a, b) => Number(repeated.has(cardKey(a.card))) - Number(repeated.has(cardKey(b.card))) || b.score - a.score).slice(0, limit).map(x => x.card) };
}

test('Top Picks keeps the same titles and card objects, with fewer repeated neighbours', async () => {
  const before = await legacyTopPicks(s);
  const now = await recommend.topPicks(s);
  assert.equal(now.length, before.cards.length);
  assert.deepEqual(keys(now), keys(before.cards), 'no title added or removed');
  now.forEach(c => assert.ok(before.cards.includes(c), 'cards are passed through unchanged'));
  // Cards the neighbouring Because row shows first still come last
  const firstRepeat = now.findIndex(c => before.repeated.has(cardKey(c)));
  if (firstRepeat >= 0) assert.ok(now.slice(firstRepeat).every(c => before.repeated.has(cardKey(c))));
  const source = c => [...lists.entries()].find(([, l]) => l.includes(c))?.[0];
  const repeats = list => adjacent(list, c => franchiseKey(c.title)) + adjacent(list, source) + adjacent(list, c => c.genre);
  assert.ok(repeats(now) < repeats(before.cards), `repeats ${repeats(now)} vs ${repeats(before.cards)}`);
  assert.equal(adjacent(now, c => franchiseKey(c.title)), 0);

  assert.equal((await recommend.topPicks(s, 5)).length, 5, 'the limit is respected');
});

test('Because rows keep the catalogue titles, with sequels spaced out', async () => {
  const raw = lists.get(1);
  const row = await recommend.similarTo({ media: 'movie', id: 1 });
  assert.equal(row.length, raw.length);
  assert.deepEqual(keys(row), keys(raw));
  assert.equal(row[0], raw[0]);
  assert.ok(adjacent(row, c => franchiseKey(c.title)) < adjacent(raw, c => franchiseKey(c.title)));
});
