// /pair — approve a TV / app sign-in from a browser that is already signed in.
// The TV shows a 6-character code (and a QR to /pair?code=XXXXXX). Scanning the QR goes straight
// to the confirm step, so pairing is one tap on the phone.
const crypto = require('crypto');
const express = require('express');
const tokens = require('../services/tokens');
const { requireUser } = require('../middleware/auth');
const { pairLimiter } = require('../middleware/rate-limits');

const router = express.Router();

const view = (res, status, locals) => res.status(status).set('Cache-Control', 'no-store').render('pair', {
  title: 'Pair a device', step: 'enter', code: '', device: null, error: null, done: null, csrf: '', ...locals
});
const kidsBlocked = req => Boolean(req.session.activeProfile?.is_kids);
const KIDS_MSG = 'Kids profiles can’t sign in new devices. Switch to an adult profile first.';

// Approving hands out a 90-day device sign-in, so the confirm form carries a per-session token
// on top of the SameSite=Lax cookie.
function csrfToken(req) {
  if (!req.session.pairCsrf) req.session.pairCsrf = crypto.randomBytes(24).toString('base64url');
  return req.session.pairCsrf;
}
function csrfOk(req, sent) {
  const want = req.session.pairCsrf;
  if (!want || typeof sent !== 'string' || sent.length !== want.length) return false;
  return crypto.timingSafeEqual(Buffer.from(sent), Buffer.from(want));
}

async function showConfirm(req, res, rawCode) {
  const code = tokens.normalizeUserCode(rawCode);
  const row = code && await tokens.findPendingUserCode(code);
  if (!row) return view(res, 400, { code: String(rawCode || '').slice(0, 12), error: 'That code is invalid or has expired. Check the code on your TV.' });
  return view(res, 200, {
    step: 'confirm',
    code: tokens.formatUserCode(code),
    device: { id: row.id, name: row.device_name || 'TV', platform: row.platform || '' },
    csrf: csrfToken(req)
  });
}

router.get('/pair', requireUser, (req, res, next) => (req.query.code ? pairLimiter(req, res, next) : next()), async (req, res) => {
  if (kidsBlocked(req)) return view(res, 403, { error: KIDS_MSG });
  if (!req.query.code) return view(res, 200, {});
  return showConfirm(req, res, req.query.code);
});

router.post('/pair', requireUser, pairLimiter, async (req, res) => {
  if (kidsBlocked(req)) return view(res, 403, { error: KIDS_MSG });
  const body = req.body || {};
  const action = body.action;
  if (action !== 'approve' && action !== 'deny') return showConfirm(req, res, body.code);
  if (!csrfOk(req, body.csrf)) return view(res, 403, { error: 'This page expired. Enter the code from your TV again.' });

  const code = tokens.normalizeUserCode(body.code);
  const row = code && await tokens.findPendingUserCode(code);
  // The hidden id must match the code the user saw, so a stale form can't approve a different device
  if (!row || String(row.id) !== String(body.device_id)) {
    return view(res, 400, { error: 'That code is invalid or has expired. Start pairing again on your TV.' });
  }
  const ok = await tokens.decideUserCode(row.id, req.session.user.id, action === 'approve');
  if (!ok) return view(res, 400, { error: 'That code has expired. Start pairing again on your TV.' });
  return view(res, 200, { step: 'done', done: action === 'approve' ? 'approved' : 'denied', device: { name: row.device_name || 'TV' } });
});

module.exports = router;
