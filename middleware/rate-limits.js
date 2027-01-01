// Rate limiters shared by the web routes and the /api/v1 app API.
const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const { safeNext } = require('./auth');

// Key by account when we know it (web session or app token), else by client IP.
// ipKeyGenerator collapses IPv6 addresses to their /56 subnet so one client can't rotate through
// its IPv6 range to dodge the limit (and silences ERR_ERL_KEY_GEN_IPV6).
const accountOrIp = req => {
  const uid = req.apiAuth?.userId || req.session?.user?.id;
  return uid ? `u:${uid}` : ipKeyGenerator(req.ip);
};

const json429 = msg => (req, res) => res.status(429).json({ error: msg });

// Wrong PIN attempts on profile switch (web + app share one counter per account).
// Skip requests without a PIN so unlocked profile switches are never blocked.
const pinLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 15,
  skipSuccessfulRequests: true,
  skip: req => !String(req.body?.pin ?? '').trim(),
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: accountOrIp,
  handler: json429('Too many incorrect PIN attempts. Try again in 10 minutes.')
});

// Password sign-in, web form and app API share ONE counter: 10 failures per IP per 15 minutes in
// total (two separate limiters would double the guesses). Successful logins don't count.
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: async (req, res, next) => {
    const error = 'Too many failed attempts. Try again in 15 minutes.';
    if (req.originalUrl.startsWith('/api/')) return res.status(429).json({ error });
    // The sign-in page needs its artwork as well, so routes/auth.js draws it
    const text = v => (typeof v === 'string' ? v : '');
    try { await req.renderLogin(res, 429, { error, username: text(req.body?.username).trim(), next: safeNext(text(req.body?.next)) }); } catch (err) { next(err); }
  }
});

// Unauthenticated pairing polls (every 5 s for up to 10 min per code = 120): room for a few TVs per IP
const devicePollLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 600,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: json429('Too many requests. Try again later.')
});

// New TV pairing codes: plenty for real use, stops table flooding
const deviceCodeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: json429('Too many pairing requests. Try again later.')
});

// Code entry on the /pair page: limits guessing of other people's codes
const pairLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: accountOrIp,
  handler: (req, res) => res.status(429).render('pair', {
    title: 'Pair a device', step: 'enter', code: '', device: null, error: 'Too many attempts. Try again in 15 minutes.', done: null
  })
});

// Refresh-token exchanges
const refreshLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: json429('Too many requests. Try again later.')
});

module.exports = { pinLimiter, loginLimiter, deviceCodeLimiter, devicePollLimiter, pairLimiter, refreshLimiter, accountOrIp };
