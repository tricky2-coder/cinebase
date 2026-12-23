const db = require('../db');
const tokens = require('../services/tokens');

// Any signed-in account (admin or user) — the movie site
function requireUser(req, res, next) {
  if (req.session.user) return next();
  const target = req.method === 'GET' && req.originalUrl !== '/' ? `?next=${encodeURIComponent(req.originalUrl)}` : '';
  return res.redirect(`/login${target}`);
}

// Admins only — dashboard, catalogue management, users, Plex
function requireAdmin(req, res, next) {
  if (req.session.user?.role === 'admin') return next();
  if (req.session.user) return res.redirect('/'); // signed-in users just get the movie site
  req.session.flash = { type: 'error', msg: 'Please log in to continue.' };
  return res.redirect('/login');
}

// Only allow redirects back into this site after login ("//x" and "/\x" would leave the site)
const safeNext = v => (typeof v === 'string' && /^\/(?![\/\\])/.test(v) && !v.startsWith('/login') ? v : null);

function setFlash(req, type, msg) {
  req.session.flash = { type, msg };
}

// ---------------------------------------------------------------- /api/v1 (apps + browser)

// Sets req.apiAuth = { userId, profileId, role, isKids, tokenId, via } from either
//   - "Authorization: Bearer <accessToken>" (TV / mobile apps), or
//   - the web session cookie (so the browser can call the same API).
// A Bearer header that is present but invalid is never silently replaced by the cookie.
function attachApiAuth(req, res, next) {
  req.apiAuth = null;
  const header = req.get('authorization') || '';
  if (/^bearer\s+/i.test(header)) {
    const payload = tokens.verifyAccessToken(header.replace(/^bearer\s+/i, '').trim());
    if (!payload) {
      req.apiAuthError = 'invalid_token';
      return next();
    }
    req.apiAuth = {
      userId: payload.uid,
      profileId: payload.pid || null,
      role: payload.role,
      isKids: Boolean(payload.isKids),
      tokenId: payload.tid,
      via: 'bearer'
    };
    return next();
  }
  const u = req.session?.user;
  if (u) {
    req.apiAuth = {
      userId: u.id,
      profileId: req.session.activeProfileId || null,
      role: u.role,
      isKids: Boolean(req.session.activeProfile?.is_kids),
      tokenId: null,
      via: 'session'
    };
  }
  next();
}

// JSON 401 instead of the web's redirect to /login
function requireApiUser(req, res, next) {
  if (req.apiAuth) return next();
  res.set('WWW-Authenticate', `Bearer${req.apiAuthError ? ' error="invalid_token"' : ''}`);
  return res.status(401).json({ error: req.apiAuthError || 'unauthorized' });
}

// Endpoints that act on a profile (watchlist, history, playback) need one picked on Who's Watching.
// For app tokens we re-check that the profile still exists and still belongs to the account,
// and take is_kids from the database so a stale token can't keep adult access.
async function requireApiProfile(req, res, next) {
  if (!req.apiAuth) return requireApiUser(req, res, next);
  const { profileId, userId } = req.apiAuth;
  if (!profileId) return res.status(409).json({ error: 'profile_required' });
  if (req.apiAuth.via === 'bearer') {
    const p = await db.get('SELECT id, name, avatar, is_kids FROM profiles WHERE id = ? AND user_id = ?', profileId, userId);
    if (!p) return res.status(409).json({ error: 'profile_required' });
    req.apiAuth.isKids = Boolean(p.is_kids);
    req.apiAuth.profile = p;
  } else req.apiAuth.profile = req.session.activeProfile;
  next();
}

module.exports = { requireUser, requireAdmin, safeNext, setFlash, attachApiAuth, requireApiUser, requireApiProfile };
