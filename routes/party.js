// Watch party: the invite link and the JSON API the player page uses (services/party.js)
const express = require('express');
const { rateLimit } = require('express-rate-limit');
const party = require('../services/party');
const { watchHref } = require('../services/vidsrc');

const router = express.Router();
const profileOf = req => {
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

router.post('/api/party', startLimiter, api(async req => ({ code: await party.create(profileOf(req), req.body || {}) })));
router.post('/api/party/:code/sync', api(req => party.sync(req.params.code, profileOf(req), req.body || {})));
router.post('/api/party/:code/leave', api(async req => { await party.leave(req.params.code, req.body?.id, profileOf(req)); }));
router.delete('/api/party/:code', api(async req => { await party.end(req.params.code, profileOf(req)); }));

module.exports = router;
