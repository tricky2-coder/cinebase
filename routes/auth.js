const express = require('express');
const bcrypt = require('bcryptjs');
const { rateLimit } = require('express-rate-limit');
const db = require('../db');
const { safeNext } = require('../middleware/auth');

const router = express.Router();

// Compared against when the username doesn't exist, so response time doesn't reveal valid usernames
const DUMMY_HASH = bcrypt.hashSync('cinebase-dummy-password', 10);

const SPOTLIGHT_LIMIT = 5;
const CACHE_TTL_MS = 10 * 60 * 1000;
const ERROR_BACKOFF_MS = 30 * 1000;

function isHttpUrl(url) {
  return /^https?:\/\//i.test(String(url || ''));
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

function truncateText(text, max = 155) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const slice = clean.slice(0, max - 1);
  const cut = slice.lastIndexOf(' ');
  return `${(cut > max * 0.6 ? slice.slice(0, cut) : slice).trimEnd()}…`;
}

function artScore(row) {
  if (isHttpUrl(row.backdrop_url)) return 4;
  const p = String(row.poster_url || '');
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
      const posterUrl = isHttpUrl(r.poster_url) ? String(r.poster_url) : null;
      const backdropUrl = isHttpUrl(r.backdrop_url) ? String(r.backdrop_url) : null;
      if (!posterUrl && !backdropUrl) return null;
      return {
        id: r.id,
        title: String(r.title || '').trim(),
        type: String(r.type || 'Movie'),
        genre: String(r.genre || '').trim(),
        language: String(r.language || '').trim(),
        year: r.release_year || null,
        rating: r.rating != null ? Number(r.rating) : null,
        durationMin: r.duration_min || null,
        seasons: r.seasons || null,
        synopsis: truncateText(r.synopsis, 155),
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
    usedIds.add(item.id);
    if (item._franchise) usedFranchises.add(item._franchise);
    if (gKey) usedGenres.add(gKey);
  }

  // Pass 2: fill remaining slots with unique franchises
  for (const item of clean) {
    if (picked.length >= limit) break;
    if (usedIds.has(item.id) || usedFranchises.has(item._franchise)) continue;
    picked.push(item);
    usedIds.add(item.id);
    if (item._franchise) usedFranchises.add(item._franchise);
  }

  // Pass 3: fill any remaining slots if catalogue is very small
  for (const item of clean) {
    if (picked.length >= limit) break;
    if (usedIds.has(item.id)) continue;
    picked.push(item);
    usedIds.add(item.id);
  }

  return picked.map(({ _score, _franchise, ...pub }) => pub);
}

// Cached public catalogue showcase for /login (strictly titles table, zero user data)
let showcaseCache = { exp: 0, data: { spotlight: [], stats: { total: 0, movies: 0, series: 0, genres: 0, languages: 0 } } };
let showcaseInFlight = null;

async function getLoginShowcase() {
  if (showcaseCache.exp > Date.now()) return showcaseCache.data;
  if (showcaseInFlight) return showcaseInFlight;
  showcaseInFlight = (async () => {
    try {
      const [rows, statsRow] = await Promise.all([
        db.all(
          `SELECT id, title, type, genre, language, release_year, rating,
                  duration_min, seasons, synopsis, poster_url, backdrop_url
           FROM titles
           WHERE (poster_url IS NOT NULL AND poster_url != '')
              OR (backdrop_url IS NOT NULL AND backdrop_url != '')
           ORDER BY
             CASE WHEN backdrop_url IS NOT NULL AND backdrop_url != '' THEN 0 ELSE 1 END,
             rating DESC,
             release_year DESC
           LIMIT 40`
        ),
        db.get(
          `SELECT COUNT(*) AS total,
                  SUM(CASE WHEN type = 'Movie' THEN 1 ELSE 0 END) AS movies,
                  SUM(CASE WHEN type = 'Series' THEN 1 ELSE 0 END) AS series,
                  COUNT(DISTINCT NULLIF(TRIM(genre), '')) AS genres,
                  COUNT(DISTINCT NULLIF(TRIM(language), '')) AS languages
           FROM titles`
        )
      ]);
      const spotlight = pickDiverseSpotlight(rows, SPOTLIGHT_LIMIT);
      const stats = {
        total: Number(statsRow?.total || 0),
        movies: Number(statsRow?.movies || 0),
        series: Number(statsRow?.series || 0),
        genres: Number(statsRow?.genres || 0),
        languages: Number(statsRow?.languages || 0)
      };
      const data = { spotlight, stats };
      showcaseCache = { exp: Date.now() + CACHE_TTL_MS, data };
      return data;
    } catch (err) {
      console.warn('[auth] login showcase query failed:', err?.message || err);
      showcaseCache = { exp: Date.now() + ERROR_BACKOFF_MS, data: showcaseCache.data };
      return showcaseCache.data;
    } finally {
      showcaseInFlight = null;
    }
  })();
  return showcaseInFlight;
}

async function renderLogin(res, status, { error = null, username = '', next = '' } = {}) {
  const { spotlight, stats } = await getLoginShowcase();
  return res.status(status).render('login', {
    title: 'Sign in',
    error,
    username,
    next,
    spotlight,
    stats
  });
}

function bodyStr(val) {
  return typeof val === 'string' ? val : '';
}

// 10 failed attempts per IP per 15 minutes; successful logins (redirects) don't count
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: async (req, res, next) => {
    try {
      await renderLogin(res, 429, {
        error: 'Too many failed attempts. Try again in 15 minutes.',
        username: bodyStr(req.body?.username).trim(),
        next: safeNext(bodyStr(req.body?.next))
      });
    } catch (err) {
      next(err);
    }
  }
});

// Landing path after sign-in
const homeFor = () => '/';

router.get('/admin', async (req, res) => res.redirect(req.session.user ? (req.session.user.role === 'admin' ? '/dashboard' : '/') : '/login'));

router.get('/login', async (req, res) => {
  if (req.session.user) return res.redirect(homeFor());
  return renderLogin(res, 200, { next: safeNext(bodyStr(req.query?.next)) });
});

router.post('/login', loginLimiter, async (req, res, next) => {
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
