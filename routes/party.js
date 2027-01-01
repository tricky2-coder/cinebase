// Watch party: the invite link and the JSON API the player page uses (services/party.js)
const express = require('express');
const { rateLimit } = require('express-rate-limit');
const party = require('../services/party');
const { watchHref } = require('../services/vidsrc');

const router = express.Router();
const profileOf = req => {
  if (req.apiAuth) return req.apiAuth.profile; // an app, checked by requireApiProfile
  const p = req.session.activeProfile;
  if (!p || p.id !== Number(req.session.activeProfileId)) throw party.fail(400, 'Choose a profile first.');
  return p;
};
const api = handler => async (req, res, next) => {
  try { res.set('Cache-Control', 'no-store').json((await handler(req)) || { ok: true }); }
  catch (e) { if (e.status) res.status(e.status).json({ error: e.message }); else next(e); }
};
const startLimiter = rateLimit({
  windowMs: 10 * 60 * 1000, limit: 30, standardHeaders: 'draft-8', legacyHeaders: false,
  handler: (req, res) => res.status(429).json({ error: 'Too many parties started. Try again in a few minutes.' })
});

// Invite link: opens the player where the party is now
router.get('/party/:code', async (req, res, next) => {
  try {
    const p = await party.find(req.params.code);
    if (!p) return res.status(404).render('error', { title: 'Watch party', message: 'This watch party has ended.' });
    // Just signed in: the question who is watching comes along
    res.redirect(`${watchHref(p.path, p.season, p.episode)}?party=${p.code}${res.locals.showWhosWatching ? '&whosWatching=1' : ''}`);
  } catch (e) { next(e); }
});

// At /api/party for the player page and at /api/v1/party for the apps
const json = express.Router();
json.get('/:code', api(async req => {
  const p = await party.find(req.params.code);
  if (!p) throw party.fail(404, 'This watch party has ended.');
  const people = await party.people(p.code);
  return { code: p.code, path: p.path, season: p.season, episode: p.episode, host: p.host, people: people.map(x => ({ id: x.id, name: x.name, avatar: x.avatar })) };
}));
json.post('/', startLimiter, api(async req => ({ code: await party.create(profileOf(req), req.body || {}) })));
json.post('/:code/sync', api(req => party.sync(req.params.code, profileOf(req), req.body || {})));
json.post('/:code/leave', api(async req => { await party.leave(req.params.code, req.body?.id, profileOf(req)); }));
json.delete('/:code', api(async req => { await party.end(req.params.code, profileOf(req)); }));

router.use('/api/party', json);

module.exports = router;
module.exports.json = json;
