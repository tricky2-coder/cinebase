const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../db');
const { safeNext } = require('../middleware/auth');
const { loginLimiter } = require('../middleware/rate-limits');

const router = express.Router();

// Compared against when the username doesn't exist, so response time doesn't reveal valid usernames
const DUMMY_HASH = bcrypt.hashSync('cinebase-dummy-password', 10);

const SPOTLIGHT_LIMIT = 5;
const CACHE_TTL_MS = 10 * 60 * 1000;
const ERROR_BACKOFF_MS = 30 * 1000;

// Primary-source-verified cinephile quotes shown subtly inside the /login glass card
const CINE_QUOTES = [
  { text: 'Film is a mosaic made up of time.', author: 'Andrei Tarkovsky' },
  { text: 'The film of tomorrow will be an act of love.', author: 'François Truffaut' },
  { text: 'Cinema is the most beautiful fraud in the world.', author: 'Jean-Luc Godard' },
  { text: 'Movies are the most powerful empathy machine in all the arts.', author: 'Roger Ebert' },
  { text: 'A film is \u2014 or should be \u2014 more like music than like fiction.', author: 'Stanley Kubrick' },
  { text: 'What is drama, after all, but life with the dull bits cut out.', author: 'Alfred Hitchcock' },
  { text: 'Life is very, very complicated and so films should be allowed to be too.', author: 'David Lynch' },
  { text: 'A film is never really good unless the camera is an eye in the head of a poet.', author: 'Orson Welles' }
];

function pickQuote() {
  return CINE_QUOTES[Math.floor(Math.random() * CINE_QUOTES.length)];
}

function isHttpUrl(url) {
  return /^https?:\/\//i.test(String(url || '').trim());
}

function franchiseKey(title) {
  return String(title || '')
    .split(':')[0]
    .replace(/\s*\(\d{4}\).*$/, '')
    .replace(/\b(the|a|an)\b/gi, ' ')
    .replace(/[^a-z0-9]+/gi, ' ')
    .trim()
    .toLowerCase();
}

// Cleanly trim synopsis at a full sentence or whole-word boundary (skipping common abbreviations & stacked ellipses)
function truncateText(text, max = 126) {
  const clean = String(text || '').replace(/\s+/g, ' ').replace(/\.{3,}/g, '…').trim();
  if (clean.length <= max) return clean;
  const slice = clean.slice(0, max);
  const re = /[.!?](?=\s|$)/g;
  let sentenceEnd = -1;
  let m;
  while ((m = re.exec(slice)) !== null) {
    const before = slice.slice(Math.max(0, m.index - 4), m.index + 1);
    if (m.index >= 56 && !/(?:^|\s)(?:Mr|Mrs|Ms|Dr|St|Jr|Sr|vs|U\.S)\.$/i.test(before)) {
      sentenceEnd = m.index;
    }
  }
  if (sentenceEnd >= 56) return slice.slice(0, sentenceEnd + 1).trim();
  const wordEnd = slice.lastIndexOf(' ');
  const out = (wordEnd > max * 0.55 ? slice.slice(0, wordEnd) : slice).replace(/[,;:\-–—.…\s]+$/g, '');
  return out ? `${out}…` : '';
}

function artScore(row) {
  if (isHttpUrl(row.backdrop_url)) return 4;
  const p = String(row.poster_url || '').trim();
  if (!isHttpUrl(p)) return 0;
  if (/\/t\/p\/(w(780|1280)|original)/i.test(p)) return 3.5;
  const dim = p.match(/_(?:SX|UX|UY|SL)(\d{3,4})/i);
  if (dim) {
    const px = Number(dim[1]);
    if (px >= 700) return 3;
    if (px >= 380) return 2;
    return 1;
  }
  if (/\/t\/p\//i.test(p)) return 2.5;
  return 1.5;
}

function pickDiverseSpotlight(rows, limit = SPOTLIGHT_LIMIT) {
  const clean = (rows || [])
    .map(r => {
      const posterUrl = isHttpUrl(r.poster_url) ? String(r.poster_url).trim() : null;
      const backdropUrl = isHttpUrl(r.backdrop_url) ? String(r.backdrop_url).trim() : null;
      if (!posterUrl && !backdropUrl) return null;
      return {
        _id: r.id,
        title: String(r.title || '').trim(),
        type: String(r.type || 'Movie'),
        genre: String(r.genre || '').trim(),
        year: r.release_year || null,
        rating: r.rating != null ? Number(r.rating) : null,
        durationMin: r.duration_min || null,
        seasons: r.seasons || null,
        synopsis: truncateText(r.synopsis, 126),
        posterUrl,
        backdropUrl,
        _score: artScore(r),
        _franchise: franchiseKey(r.title)
      };
    })
    .filter(Boolean)
    .sort((a, b) =>
      (b._score - a._score) ||
      ((b.rating || 0) - (a.rating || 0)) ||
      ((b.year || 0) - (a.year || 0))
    );

  const picked = [];
  const usedIds = new Set();
  const usedFranchises = new Set();
  const usedGenres = new Set();

  // Pass 1: unique franchise + unique genre for visual & catalogue diversity
  for (const item of clean) {
    if (picked.length >= limit) break;
    const gKey = item.genre.toLowerCase();
    if (usedFranchises.has(item._franchise)) continue;
    if (gKey && usedGenres.has(gKey)) continue;
    picked.push(item);
    usedIds.add(item._id);
    if (item._franchise) usedFranchises.add(item._franchise);
    if (gKey) usedGenres.add(gKey);
  }

  // Pass 2: fill remaining slots with unique franchises
  for (const item of clean) {
    if (picked.length >= limit) break;
    if (usedIds.has(item._id) || usedFranchises.has(item._franchise)) continue;
    picked.push(item);
    usedIds.add(item._id);
    if (item._franchise) usedFranchises.add(item._franchise);
  }

  // Pass 3: fill any remaining slots if catalogue is very small
  for (const item of clean) {
    if (picked.length >= limit) break;
    if (usedIds.has(item._id)) continue;
    picked.push(item);
    usedIds.add(item._id);
  }

  return picked.map(({ _id, _score, _franchise, ...pub }) => pub);
}

// Cached public catalogue showcase for /login (strictly titles table, zero user data)
let showcaseCache = { exp: 0, spotlight: [] };
let showcaseInFlight = null;

async function getLoginSpotlight() {
  if (showcaseCache.exp > Date.now()) return showcaseCache.spotlight;
  if (showcaseInFlight) return showcaseInFlight;
  showcaseInFlight = (async () => {
    try {
      const rows = await db.all(
        `SELECT id, title, type, genre, release_year, rating,
                duration_min, seasons, synopsis, poster_url, backdrop_url
         FROM titles
         WHERE (poster_url IS NOT NULL AND TRIM(poster_url) != '')
            OR (backdrop_url IS NOT NULL AND TRIM(backdrop_url) != '')
         ORDER BY
           CASE WHEN backdrop_url IS NOT NULL AND TRIM(backdrop_url) != '' THEN 0 ELSE 1 END,
           rating DESC,
           release_year DESC
         LIMIT 40`
      );
      const spotlight = pickDiverseSpotlight(rows, SPOTLIGHT_LIMIT);
      showcaseCache = { exp: Date.now() + CACHE_TTL_MS, spotlight };
      return spotlight;
    } catch (err) {
      console.warn('[auth] login showcase query failed:', err?.message || err);
      showcaseCache = { exp: Date.now() + ERROR_BACKOFF_MS, spotlight: showcaseCache.spotlight };
      return showcaseCache.spotlight;
    } finally {
      showcaseInFlight = null;
    }
  })();
  return showcaseInFlight;
}

async function renderLogin(res, status, { error = null, username = '', next = '' } = {}) {
  const spotlight = await getLoginSpotlight();
  res.set('Cache-Control', 'no-store');
  return res.status(status).render('login', {
    title: 'Sign in',
    error,
    username,
    next,
    spotlight,
    quote: pickQuote()
  });
}

function bodyStr(val) {
  return typeof val === 'string' ? val : '';
}

// The limit is shared with the app's API (middleware/rate-limits.js); this is how it shows its message on the website
const withLoginPage = (req, res, next) => { req.renderLogin = renderLogin; next(); };

// Landing path after sign-in
const homeFor = () => '/';

router.get('/admin', async (req, res) => res.redirect(req.session.user ? (req.session.user.role === 'admin' ? '/dashboard' : '/') : '/login'));

router.get('/login', async (req, res) => {
  if (req.session.user) return res.redirect(homeFor());
  return renderLogin(res, 200, { next: safeNext(bodyStr(req.query?.next)) });
});

router.post('/login', withLoginPage, loginLimiter, async (req, res, next) => {
  const username = bodyStr(req.body?.username).trim();
  const password = bodyStr(req.body?.password);
  const target = safeNext(bodyStr(req.body?.next));
  // Usernames are stored lowercase by the Users form; the seeded admin keeps ADMIN_USERNAME's casing
  const row = await db.get('SELECT * FROM users WHERE username = ? COLLATE NOCASE', username);

  const passwordOk = await bcrypt.compare(password, row ? row.password : DUMMY_HASH);
  if (!row || !passwordOk) {
    // Stay on login page and show the message
    return renderLogin(res, 401, { error: 'Wrong credentials', username, next: target });
  }

  req.session.regenerate(err => {
    if (err) return next(err);
    req.session.user = { id: row.id, name: row.name, username: row.username, role: row.role };
    req.session.justLoggedIn = true;
    if (row.role === 'admin') req.session.flash = { type: 'success', msg: `Welcome back, ${row.name}!` };
    // Users can't open admin pages, so ignore an admin "next" for them
    const dest = target && (row.role === 'admin' || !/^\/(dashboard|titles|users|plex)\b/.test(target)) ? target : homeFor();
    const isDashboard = /^\/(dashboard|titles|users|plex)\b/.test(dest);
    if (isDashboard) {
      return res.redirect(dest);
    }
    const redirectUrl = `${dest}${dest.includes('?') ? '&' : '?'}whosWatching=1`;
    res.redirect(redirectUrl);
  });
});

router.post('/logout', async (req, res) => {
  req.session.destroy(() => res.redirect('/login'));
});

module.exports = router;
