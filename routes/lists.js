// Discover (/lists): ready-made lists and the lists people make. Pages plus the JSON API the pages use.
const express = require('express');
const lists = require('../services/lists');

const router = express.Router();
const { fail } = lists;
const SORTS = { newest: 'Newest', titles: 'Most titles', name: 'A–Z' };
const TABS = [['new', 'New'], ...lists.CATEGORIES, ['yours', 'Yours']];
// The JSON routes further down also serve the apps, which sign in with a token (req.apiAuth) instead of a session
const profileOf = req => (req.apiAuth ? { id: req.apiAuth.profileId, is_kids: req.apiAuth.isKids }
  : req.session.activeProfileId ? { id: req.session.activeProfileId, is_kids: Boolean(req.session.activeProfile?.is_kids) } : null);
const accountOf = req => (req.apiAuth ? { id: req.apiAuth.userId, role: req.apiAuth.role } : req.session.user);

// Kids profiles get the children's lists and their own, nothing else
const kidsMay = (profile, cats) => !profile?.is_kids || cats.includes('kids');
const readyFor = (req, slug) => { const r = lists.readyOf(slug); return r && kidsMay(profileOf(req), r.cats) ? r : null; };

// ---------- Pages ----------
async function index(req) {
  const profile = profileOf(req);
  const tabs = profile?.is_kids ? TABS.filter(([k]) => ['new', 'kids', 'yours'].includes(k)) : TABS;
  const tab = tabs.some(([k]) => k === req.query.tab) ? req.query.tab : 'new';
  const sort = SORTS[req.query.sort] ? req.query.sort : 'newest';
  const q = String(req.query.q || '').trim().slice(0, 60);
  const [own, all, holding] = await Promise.all([lists.userCards(profile), lists.readyCards(), q ? lists.withTitle(q) : null]);
  const ready = all.filter(c => kidsMay(profile, c.cats));
  // A search looks through every list, whatever tab is open
  const cards = q ? [...own, ...ready].filter(c => c.name.toLowerCase().includes(q.toLowerCase()) || holding.has(c.id))
    : tab === 'yours' ? own.filter(c => c.mine)
    : tab === 'new' ? [...own.filter(c => !c.mine || !c.priv), ...ready]
    : ready.filter(c => c.cats.includes(tab));
  if (sort === 'titles') cards.sort((a, b) => (b.count || 0) - (a.count || 0));
  if (sort === 'name') cards.sort((a, b) => a.name.localeCompare(b.name));
  return { cards, tab, sort, q, tabs, profile };
}
router.get('/lists', async (req, res, next) => {
  try {
    const { cards, tab, sort, q, tabs, profile } = await index(req);
    if (req.query.partial) return res.render('site/_list_cards', { cards, tab, q });
    res.render('site/lists', { title: 'Discover', cards, tab, sort, q, tabs, sorts: SORTS, canCreate: Boolean(profile) });
  } catch (e) { next(e); }
});

// Cards of ready-made lists that had to be put together first
const buildFor = req => lists.buildCards(String(req.query.ids || '').split(',').filter(s => /^[\w-]{1,60}$/.test(s) && readyFor(req, s)).slice(0, 6));
router.get('/lists/cards', async (req, res, next) => {
  try {
    res.render('site/_list_cards', { cards: await buildFor(req), tab: '', q: '' });
  } catch (e) { next(e); }
});

// Who may do what with a list someone made. Private lists do not exist for anybody else.
async function access(req, need) {
  const row = /^\d{1,10}$/.test(req.params.id) ? await lists.get(req.params.id) : null;
  const profile = profileOf(req);
  const own = Boolean(row && profile && row.profile_id === profile.id);
  const canSee = own || (row?.is_public && !profile?.is_kids);
  const canDelete = own || (row?.is_public && accountOf(req).role === 'admin');
  if (!row || !canSee) throw fail(404, 'List not found.');
  if ((need === 'edit' && !own) || (need === 'delete' && !canDelete)) throw fail(403, 'This is not your list.');
  return { row, own, canDelete, profile };
}

async function open(req) {
  const ready = readyFor(req, req.params.id);
  if (ready) {
    return {
      list: { id: ready.slug, name: ready.name, by: 'CineBase', description: '' }, items: await lists.readyItems(ready),
      own: false, canDelete: false, canSave: Boolean(profileOf(req))
    };
  }
  const { row, own, canDelete, profile } = await access(req);
  return {
    list: { id: row.id, name: row.name, by: row.profile, description: row.description, isPublic: Boolean(row.is_public) },
    items: (await lists.items(row.id)).map(lists.fromItem), own, canDelete, canSave: Boolean(profile) && !own
  };
}
router.get('/lists/:id', async (req, res, next) => {
  try {
    const data = await open(req);
    res.render('site/list', { title: data.list.name, ...data });
  } catch (e) {
    if (e.status === 404) return next();
    next(e);
  }
});

// ---------- API ----------
// At /api/lists for the pages and at /api/v1/lists for the apps
const json = express.Router();
const api = handler => async (req, res) => {
  try {
    if (!profileOf(req)) throw fail(401, 'Choose a profile first.');
    res.set('Cache-Control', 'no-store').json(await handler(req) || { ok: true });
  } catch (e) {
    if (!e.status) console.error('Lists:', e.message);
    res.status(e.status || 500).json({ error: e.status ? e.message : 'Something went wrong. Please try again.' });
  }
};
const publicFor = (req, on) => {
  if (on === true && profileOf(req).is_kids) throw fail(403, 'Kids profiles can’t make lists public.');
  return on;
};

// The profile's lists; with ?type=&id= also whether each one holds that title
json.get('/', api(async req => ({
  lists: (await lists.mine(profileOf(req).id, String(req.query.type || ''), String(req.query.id || ''))).map(l => ({ id: l.id, name: l.name, has: Boolean(l.has), isPublic: Boolean(l.is_public) }))
})));

// What the pages above show, as data
json.get('/index', api(async req => {
  const { cards, tab, sort, q, tabs } = await index(req);
  return { cards, tab, sort, q, tabs: tabs.map(([id, name]) => ({ id, name })), sorts: Object.entries(SORTS).map(([id, name]) => ({ id, name })) };
}));
json.get('/cards', api(async req => ({ cards: await buildFor(req) })));
json.get('/:id', api(open));

// A new list: empty, with a first title (`item`), or as a copy of another list (`from`)
json.post('/', api(async req => {
  const { name, description, is_public, item, from } = req.body || {};
  let copied = [];
  if (from) {
    const ready = readyFor(req, String(from));
    if (ready) copied = (await lists.readyItems(ready)).map(lists.toItem);
    else {
      req.params.id = String(from);
      copied = await lists.items((await access(req)).row.id);
    }
  } else if (item) copied = [lists.cleanItem(item)];
  const id = await lists.create({
    profileId: profileOf(req).id, userId: accountOf(req).id, name, description, isPublic: publicFor(req, is_public === true), list: copied
  });
  return { id, href: `/lists/${id}` };
}));
json.patch('/:id', api(async req => {
  const { row } = await access(req, 'edit');
  publicFor(req, req.body?.is_public);
  await lists.update(row.id, req.body || {});
}));
json.delete('/:id', api(async req => { await lists.destroy((await access(req, 'delete')).row.id); }));
json.post('/:id/items', api(async req => { await lists.add((await access(req, 'edit')).row.id, req.body); }));
json.delete('/:id/items/:type/:mediaId', api(async req => { await lists.remove((await access(req, 'edit')).row.id, req.params.type, req.params.mediaId); }));
json.put('/:id/order', api(async req => { await lists.reorder((await access(req, 'edit')).row.id, req.body?.order); }));

router.use('/api/lists', json);

module.exports = router;
module.exports.json = json;
