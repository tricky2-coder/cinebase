// Discover: ready-made lists (TMDB and AniList) and the lists people make themselves.
// A ready-made list is put together the first time someone sees it and kept in the ready_lists table,
// so the page opens at once and a new server instance does not start from nothing.
const db = require('../db');
const tmdb = require('./tmdb');
const anilist = require('./anilist');

const MAX_ITEMS = 60;                       // in a ready-made list
const KEEP_MS = 3 * 24 * 60 * 60 * 1000;    // then it is put together again
const LIMITS = { name: 60, description: 300, lists: 50, items: 300 };

const CATEGORIES = [
  ['watch-orders', 'Watch orders'], ['marvel', 'Marvel'], ['dc', 'DC'], ['horror', 'Horror'], ['anime', 'Anime'], ['comedy', 'Comedy'],
  ['romance', 'Romance'], ['action', 'Action'], ['thriller-crime', 'Thriller & crime'], ['sci-fi', 'Sci-fi'], ['fantasy', 'Fantasy'],
  ['kids', 'Kids & cartoons'], ['k-drama', 'K-drama'], ['best-of', 'Best of']
];

// ---------- What goes into a ready-made list ----------
const pages = async (n, get) => (await Promise.all(Array.from({ length: n }, (_, i) => get(i + 1)))).flatMap(r => r.items);
const discover = (media, opts, n = 2) => () => pages(n, page => tmdb.discover(media, { ...opts, page }));
const movies = (opts, n) => discover('movie', opts, n);
const shows = (opts, n) => discover('tv', opts, n);
const series = (...names) => async () => (await Promise.all(names.map(n => tmdb.collection(n)))).flat().sort((a, b) => a.date.localeCompare(b.date));
const everySeries = name => () => tmdb.collection(name, true);
const about = (media, keyword, opts, n) => async () => { // titles TMDB has tagged with a keyword
  const id = await tmdb.keywordId(keyword);
  return id ? discover(media, { ...opts, keywords: id }, n)() : [];
};
const studio = (name, opts, n) => async () => {
  const id = await tmdb.companyId(name);
  return id ? movies({ ...opts, company: id }, n)() : [];
};
const plusFilms = (get, ...names) => async () => // films that belong to a story but not to its TMDB collection
  (await Promise.all([get(), ...names.map(n => tmdb.film(n))])).flat().sort((a, b) => a.date.localeCompare(b.date));
const anime = (opts, n = 1) => () => pages(n, page => anilist.list({ perPage: 40, ...opts, page }));

const YEAR = new Date().getFullYear();
const RELEASE = { sort: 'oldest', runtimeMin: 70, minVotes: 300 }; // full-length films in release order
const L = (cat, slug, name, get) => ({ slug, name, cats: cat.split(' '), get, source: cat.includes('anime') ? 'anilist' : 'tmdb' });

const READY = [
  L('watch-orders marvel', 'marvel-cinematic-universe', 'Marvel Cinematic Universe, in release order', about('movie', 'marvel cinematic universe (mcu)', RELEASE, 3)),
  L('watch-orders', 'star-wars', 'Star Wars, in release order', plusFilms(series('Star Wars Collection'), 'Rogue One: A Star Wars Story', 'Solo: A Star Wars Story')),
  L('watch-orders marvel', 'x-men', 'X-Men, in release order', series('X-Men Collection', 'The Wolverine Collection', 'Deadpool Collection')),
  L('watch-orders fantasy', 'wizarding-world', 'Harry Potter and the Wizarding World', series('Harry Potter Collection', 'Fantastic Beasts Collection')),
  L('watch-orders fantasy', 'middle-earth', 'Middle-earth: The Lord of the Rings and The Hobbit', series('The Lord of the Rings Collection', 'The Hobbit Collection')),
  L('watch-orders action', 'fast-and-furious', 'Fast & Furious, in release order', plusFilms(series('The Fast and the Furious Collection'), 'Fast & Furious Presents: Hobbs & Shaw')),
  L('watch-orders dc', 'dc-extended-universe', 'DC Extended Universe, in release order', about('movie', 'dc extended universe (dceu)', RELEASE)),
  L('watch-orders action', 'james-bond', 'James Bond, in release order', series('James Bond Collection')),
  L('watch-orders action', 'mission-impossible', 'Mission: Impossible, in release order', series('Mission: Impossible Collection')),
  L('watch-orders horror', 'conjuring-universe', 'The Conjuring universe', series('The Conjuring Collection', 'Annabelle Collection', 'The Nun Collection')),
  L('watch-orders sci-fi', 'planet-of-the-apes', 'Planet of the Apes', series('Planet of the Apes (Original) Collection', 'Planet of the Apes (Reboot) Collection')),
  L('watch-orders sci-fi', 'jurassic-park', 'Jurassic Park and Jurassic World', series('Jurassic Park Collection')),
  L('watch-orders', 'indiana-jones', 'Indiana Jones', series('Indiana Jones Collection')),
  L('watch-orders action', 'john-wick', 'John Wick', series('John Wick Collection')),
  L('watch-orders sci-fi', 'hunger-games', 'The Hunger Games', series('The Hunger Games Collection')),

  L('marvel', 'marvel-shows', 'Marvel shows', about('tv', 'marvel cinematic universe (mcu)', {}, 1)),
  L('marvel', 'spider-man', 'Every Spider-Man', everySeries('Spider-Man')),
  L('marvel', 'avengers', 'The Avengers', series('The Avengers Collection')),
  L('dc', 'batman', 'Every Batman', everySeries('Batman')),
  L('dc', 'superman', 'Every Superman', everySeries('Superman')),
  L('dc', 'dc-animated', 'DC animated films', studio('DC Entertainment', { genre: 16 })),
  L('dc', 'dc-shows', 'DC shows', about('tv', 'dc comics', {}, 1)),

  L('horror', 'best-horror', 'The best of horror', movies({ genre: 27, sort: 'rating' })),
  L('horror', 'new-horror', 'New horror', movies({ genre: 27, sort: 'newest', minVotes: 100 })),
  L('horror', 'slashers', 'Slashers', about('movie', 'slasher', {})),
  L('horror', 'haunted-houses', 'Haunted houses', about('movie', 'haunted house', {})),
  L('horror', 'zombies', 'Zombies', about('movie', 'zombie', {})),
  L('horror', 'vampires', 'Vampires', about('movie', 'vampire', {})),
  L('horror', 'found-footage', 'Found footage', about('movie', 'found footage', {})),

  L('anime', 'anime-trending', 'Anime everyone is watching', anime({ sort: 'trending', format: 'series' })),
  L('anime', 'anime-best', 'The best anime of all time', anime({ sort: 'rating', format: 'series' })),
  L('anime', 'anime-films', 'Anime films to see once', anime({ sort: 'rating', format: 'MOVIE' })),
  L('anime', 'anime-first', 'Your first anime', anime({ sort: 'popular', format: 'series' })),
  L('anime', 'anime-action', 'Action anime', anime({ genre: 'Action' })),
  L('anime', 'anime-romance', 'Romance anime', anime({ genre: 'Romance' })),
  L('anime', 'anime-fantasy', 'Fantasy anime', anime({ genre: 'Fantasy' })),
  L('anime', 'anime-slice-of-life', 'Slice of life anime', anime({ genre: 'Slice of Life' })),
  L('anime', 'anime-thriller', 'Psychological anime', anime({ genre: 'Psychological' })),
  L('anime', 'anime-sports', 'Sports anime', anime({ genre: 'Sports' })),

  L('comedy', 'best-comedies', 'The best comedies', movies({ genre: 35, sort: 'rating' })),
  L('comedy', 'comedy-shows', 'Comedy shows', shows({ genre: 35, sort: 'rating' })),
  L('comedy', 'action-comedies', 'Action comedies', movies({ genre: '28,35' })),
  L('comedy', 'dark-comedies', 'Dark comedies', about('movie', 'dark comedy', {})),
  L('comedy', 'parodies', 'Parodies', about('movie', 'parody', {})),
  L('romance', 'best-romance', 'The best love stories', movies({ genre: 10749, sort: 'rating' })),
  L('romance comedy', 'romantic-comedies', 'Romantic comedies', movies({ genre: '10749,35' })),
  L('romance', 'romantic-dramas', 'Romantic dramas', movies({ genre: '10749,18' })),
  L('romance', 'new-romance', 'New romance', movies({ genre: 10749, sort: 'newest', minVotes: 60 })),
  L('romance', 'romance-2000s', 'Romance of the 2000s', movies({ genre: 10749, yearFrom: 2000, yearTo: 2009 })),
  L('action', 'best-action', 'The best action', movies({ genre: 28, sort: 'rating' })),
  L('action', 'action-shows', 'Action and adventure shows', shows({ genre: 10759 })),
  L('action', 'martial-arts', 'Martial arts', about('movie', 'martial arts', {})),
  L('action', 'spies', 'Spies', about('movie', 'spy', {})),
  L('action', 'superheroes', 'Superheroes', about('movie', 'superhero', {})),
  L('thriller-crime', 'best-thrillers', 'The best thrillers', movies({ genre: 53, sort: 'rating' })),
  L('thriller-crime', 'crime-shows', 'Crime shows', shows({ genre: 80, sort: 'rating' })),
  L('thriller-crime', 'heists', 'Heists', about('movie', 'heist', {})),
  L('thriller-crime', 'whodunits', 'Whodunits', about('movie', 'whodunit', {})),
  L('thriller-crime', 'serial-killers', 'Serial killers', about('movie', 'serial killer', {})),
  L('thriller-crime', 'gangsters', 'Gangsters', about('movie', 'gangster', {})),
  L('sci-fi', 'best-sci-fi', 'The best of science fiction', movies({ genre: 878, sort: 'rating' })),
  L('sci-fi fantasy', 'sci-fi-shows', 'Sci-fi and fantasy shows', shows({ genre: 10765 })),
  L('sci-fi', 'time-travel', 'Time travel', about('movie', 'time travel', {})),
  L('sci-fi', 'space', 'Out in space', about('movie', 'space', {})),
  L('sci-fi', 'dystopias', 'Dystopias', about('movie', 'dystopia', {})),
  L('fantasy', 'best-fantasy', 'The best of fantasy', movies({ genre: 14, sort: 'rating' })),
  L('fantasy', 'magic', 'Magic', about('movie', 'magic', {})),
  L('fantasy', 'dragons', 'Dragons', about('movie', 'dragon', {})),
  L('kids', 'pixar', 'Pixar', studio('Pixar', { sort: 'oldest', runtimeMin: 70, minVotes: 300 })),
  L('kids', 'disney-animation', 'Disney animation', studio('Walt Disney Animation Studios', {})),
  L('kids', 'dreamworks', 'DreamWorks', studio('DreamWorks Animation', {})),
  L('kids', 'illumination', 'Minions and friends', studio('Illumination', {})),
  L('kids', 'studio-ghibli', 'Studio Ghibli', studio('Studio Ghibli', { sort: 'oldest', runtimeMin: 60, minVotes: 50 })),
  L('kids', 'family-night', 'Family film night', movies({ genre: 10751, sort: 'rating' })),
  L('kids', 'kids-shows', 'Shows for kids', shows({ genre: 10762 })),
  L('k-drama', 'k-drama-best', 'The best K-dramas', shows({ language: 'ko', genre: 18, sort: 'rating' })),
  L('k-drama', 'k-drama-now', 'K-dramas everyone is watching', shows({ language: 'ko', genre: 18 })),
  L('k-drama', 'k-drama-thrillers', 'Korean crime and mystery', shows({ language: 'ko', genre: '80|9648' })),
  L('k-drama', 'k-comedy', 'K-dramas to laugh with', shows({ language: 'ko', genre: '18,35' })),
  L('k-drama', 'korean-films', 'Korean cinema', movies({ language: 'ko', sort: 'rating' })),
  L('best-of', 'top-films', 'The best films of all time', () => pages(3, page => tmdb.discover('movie', { sort: 'rating', minVotes: 3000, page }))),
  L('best-of', 'top-shows', 'The best shows of all time', () => pages(3, page => tmdb.discover('tv', { sort: 'rating', minVotes: 1000, page }))),
  L('best-of', `best-${YEAR}`, `Best films of ${YEAR}`, movies({ year: YEAR, sort: 'rating' })),
  L('best-of', `best-${YEAR - 1}`, `Best films of ${YEAR - 1}`, movies({ year: YEAR - 1, sort: 'rating' })),
  ...[2020, 2010, 2000, 1990, 1980, 1970].map(y => L('best-of', `best-${y}s`, `Best films of the ${y}s`, movies({ yearFrom: y, yearTo: y + 9, sort: 'rating' }))),
  L('best-of', 'hidden-gems', 'Hidden gems', movies({ sort: 'hidden' }))
];

const ready = () => READY.filter(l => l.source === 'anilist' || tmdb.enabled());
const readyOf = slug => ready().find(l => l.slug === slug) || null;

// The fields a poster card needs, for the table and for user lists
const slim = c => ({
  id: c.id, tmdb_id: c.tmdb_id, anilist_id: c.anilist_id, title: c.title, type: c.type, href: c.href, poster_url: c.poster_url,
  backdrop_url: c.backdrop_url, release_year: c.release_year, rating: c.rating, genre: c.genre
});

const building = new Map(); // slug -> promise, so two visitors never build the same list at once
function build(list) {
  if (!building.has(list.slug)) {
    building.set(list.slug, (async () => {
      const seen = new Set();
      const items = (await list.get()).filter(c => c.poster_url && !seen.has(c.href) && seen.add(c.href)).slice(0, MAX_ITEMS).map(slim);
      await db.run(
        `INSERT INTO ready_lists (slug, count, posters, titles, items, updated_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(slug) DO UPDATE SET count = excluded.count, posters = excluded.posters, titles = excluded.titles, items = excluded.items, updated_at = excluded.updated_at`,
        list.slug, items.length, JSON.stringify(items.slice(0, 4).map(c => c.poster_url)), items.map(c => c.title).join('\n').toLowerCase(), JSON.stringify(items), Date.now()
      );
      return items;
    })().finally(() => building.delete(list.slug)));
  }
  return building.get(list.slug);
}

const readyCard = (l, row) => ({
  id: l.slug, href: `/lists/${l.slug}`, name: l.name, by: 'CineBase', cats: l.cats,
  count: row?.count, posters: row ? JSON.parse(row.posters) : [], load: !row || row.updated_at < Date.now() - KEEP_MS
});

// Cards of the ready-made lists, at once: a card that was never put together (or is old) says `load`
async function readyCards() {
  const rows = new Map((await db.all('SELECT slug, count, posters, updated_at FROM ready_lists')).map(r => [r.slug, r]));
  return ready().map(l => readyCard(l, rows.get(l.slug))).filter(c => c.count !== 0 || c.load);
}
// The same for a few lists, putting them together first
async function buildCards(slugs) {
  const lists = ready().filter(l => slugs.includes(l.slug));
  return (await Promise.all(lists.map(async l => {
    try {
      const items = await build(l);
      return readyCard(l, { count: items.length, posters: JSON.stringify(items.slice(0, 4).map(c => c.poster_url)), updated_at: Date.now() });
    } catch (e) { console.error(`List ${l.slug} failed:`, e.message); return null; }
  }))).filter(c => c?.count);
}
async function readyItems(list) {
  const row = await db.get('SELECT items, updated_at FROM ready_lists WHERE slug = ?', list.slug);
  if (row && row.updated_at > Date.now() - KEEP_MS) return JSON.parse(row.items);
  try { return await build(list); }
  catch (e) { if (row) return JSON.parse(row.items); throw e; }
}

// ---------- Lists people make ----------
const CARD_SQL = `SELECT l.id, l.name, l.is_public, l.profile_id, l.updated_at, p.name AS profile,
  (SELECT COUNT(*) FROM list_items i WHERE i.list_id = l.id) AS count,
  (SELECT json_group_array(poster_url) FROM (SELECT poster_url FROM list_items i WHERE i.list_id = l.id AND poster_url IS NOT NULL ORDER BY position, id LIMIT 4)) AS posters
  FROM lists l JOIN profiles p ON p.id = l.profile_id`;
const userCard = r => ({
  id: r.id, href: `/lists/${r.id}`, name: r.name, by: r.profile, count: r.count, posters: JSON.parse(r.posters), cats: [], priv: !r.is_public
});

// A profile's own lists and what others have made public (kids profiles only see their own and the ready-made ones).
async function userCards(profile) {
  const rows = await db.all(
    `${CARD_SQL} WHERE l.profile_id = ? OR (l.is_public = 1 AND ? = 0) ORDER BY l.updated_at DESC, l.id DESC LIMIT 200`, profile?.id || 0, profile?.is_kids ? 1 : 0
  );
  return rows.filter(r => r.count || r.profile_id === profile?.id).map(r => ({ ...userCard(r), mine: r.profile_id === profile?.id }));
}

// Ids of the lists that hold a title with these words in its name
async function withTitle(q) {
  const [a, b] = await Promise.all([
    db.all('SELECT slug AS id FROM ready_lists WHERE instr(titles, ?) > 0', q.toLowerCase()),
    db.all('SELECT DISTINCT list_id AS id FROM list_items WHERE instr(lower(title), ?) > 0', q.toLowerCase())
  ]);
  return new Set([...a, ...b].map(r => r.id));
}

const fail = (status, message) => Object.assign(new Error(message), { status });
const text = (v, max) => (typeof v === 'string' ? v : '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max);

const IMAGE_HOSTS = /^https:\/\/(image\.tmdb\.org|s4\.anilist\.co|m\.media-amazon\.com)\/[\w\-./%@,]+$/;
// One title from a request, checked: only pages of this site, and pictures from the hosts the site uses
function cleanItem(i) {
  const href = String(i?.href || ''), title = text(i?.title, 240), poster = String(i?.poster_url || '');
  const type = { m: ['movie'], tv: ['series'], a: ['anime'], t: ['movie', 'series', 'anime'] }[href.match(/^\/(m|tv|a|t)\/\d{1,10}$/)?.[1]];
  if (!type?.includes(i.media_type) || !/^\d{1,10}$/.test(String(i.media_id)) || !title) throw fail(400, 'That title can’t be added.');
  const year = String(i.year || '').match(/^\d{4}$/)?.[0] || null, rating = Number(i.rating);
  return {
    media_type: i.media_type, media_id: String(i.media_id), title, href, year,
    poster_url: poster.length < 300 && (IMAGE_HOSTS.test(poster) || /^\/(?![/\\])[\w\-./%]+$/.test(poster)) ? poster : null,
    rating: rating > 0 && rating <= 10 ? rating : null
  };
}
const toItem = c => ({ media_type: c.anilist_id ? 'anime' : c.type === 'Series' ? 'series' : 'movie', media_id: String(c.anilist_id || c.tmdb_id || c.id), title: c.title, href: c.href, poster_url: c.poster_url, year: c.release_year, rating: c.rating });
const fromItem = i => ({ id: i.media_id, title: i.title, poster_url: i.poster_url, href: i.href, release_year: i.year, rating: i.rating, type: { movie: 'Movie', anime: 'Anime' }[i.media_type] || 'Series', item_id: i.id });

const get = id => db.get('SELECT l.*, p.name AS profile FROM lists l JOIN profiles p ON p.id = l.profile_id WHERE l.id = ?', id);
const items = id => db.all('SELECT * FROM list_items WHERE list_id = ? ORDER BY position, id', id);
const touch = (tx, id) => tx.run("UPDATE lists SET updated_at = datetime('now') WHERE id = ?", id);

// A profile's lists for the "Add to a list" menu, saying which ones already hold the title
const mine = (profileId, type, mediaId) => db.all(
  `SELECT l.id, l.name, l.is_public, EXISTS(SELECT 1 FROM list_items i WHERE i.list_id = l.id AND i.media_type = ? AND i.media_id = ?) AS has
   FROM lists l WHERE l.profile_id = ? ORDER BY l.updated_at DESC, l.id DESC`, type, mediaId, profileId);

async function insert(tx, listId, list, from = 0) {
  for (const [n, i] of list.entries()) {
    await tx.run(
      `INSERT INTO list_items (list_id, media_type, media_id, title, poster_url, href, year, rating, position) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(list_id, media_type, media_id) DO NOTHING`,
      listId, i.media_type, i.media_id, i.title, i.poster_url, i.href, i.year, i.rating, from + n);
  }
}

async function create({ profileId, userId, name, description, isPublic, list = [] }) {
  name = text(name, LIMITS.name);
  if (!name) throw fail(400, 'Give the list a name.');
  const { n } = await db.get('SELECT COUNT(*) AS n FROM lists WHERE profile_id = ?', profileId);
  if (n >= LIMITS.lists) throw fail(400, `A profile can have ${LIMITS.lists} lists.`);
  return db.transaction(async tx => {
    const { lastInsertRowid: id } = await tx.run('INSERT INTO lists (profile_id, user_id, name, description, is_public) VALUES (?, ?, ?, ?, ?)',
      profileId, userId, name, text(description, LIMITS.description), isPublic ? 1 : 0);
    await insert(tx, id, list.slice(0, LIMITS.items));
    return id;
  });
}

async function update(id, { name, description, is_public }) {
  const row = await get(id);
  const next = name === undefined ? row.name : text(name, LIMITS.name);
  if (!next) throw fail(400, 'Give the list a name.');
  await db.run("UPDATE lists SET name = ?, description = ?, is_public = ?, updated_at = datetime('now') WHERE id = ?",
    next, description === undefined ? row.description : text(description, LIMITS.description), is_public === undefined ? row.is_public : is_public === true, id);
}

async function add(id, item) {
  const { n, last } = await db.get('SELECT COUNT(*) AS n, COALESCE(MAX(position), -1) AS last FROM list_items WHERE list_id = ?', id);
  if (n >= LIMITS.items) throw fail(400, `A list can hold ${LIMITS.items} titles.`);
  await insert(db, id, [cleanItem(item)], last + 1);
  await touch(db, id);
}
async function remove(id, type, mediaId) {
  await db.run('DELETE FROM list_items WHERE list_id = ? AND media_type = ? AND media_id = ?', id, String(type), String(mediaId));
  await touch(db, id);
}
// `order`: every item id of the list, in its new order
async function reorder(id, order) {
  const have = (await items(id)).map(i => i.id);
  if (!Array.isArray(order) || order.length !== have.length || new Set(order).size !== have.length || !order.every(i => have.includes(i))) throw fail(409, 'The list has changed. Please reload the page.');
  await db.transaction(async tx => {
    for (const [n, i] of order.entries()) await tx.run('UPDATE list_items SET position = ? WHERE id = ?', n, i);
    await touch(tx, id);
  });
}
const destroy = id => db.run('DELETE FROM lists WHERE id = ?', id);

module.exports = { CATEGORIES, LIMITS, fail, readyOf, readyCards, readyItems, buildCards, userCards, withTitle, cleanItem, toItem, fromItem, get, items, mine, create, update, add, remove, reorder, destroy };
