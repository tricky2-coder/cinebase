const path = require('path');
const crypto = require('crypto');
const express = require('express');
const session = require('express-session');
const methodOverride = require('method-override');
const helmet = require('helmet');

const IS_PROD = process.env.NODE_ENV === 'production';
if (!process.env.SESSION_SECRET) {
  console.warn('Warning: SESSION_SECRET is not set; using a random secret. Set SESSION_SECRET in production to persist sessions across restarts.');
}

const db = require('./db');
const SqlStore = require('./services/session-store');
const { requireUser, requireAdmin } = require('./middleware/auth');
const tmdb = require('./services/tmdb');
const plex = require('./services/plex');
const appSettings = require('./services/app-settings');
const library = require('./services/library');
const assetVersion = require('./services/asset-version');

const app = express();
const PORT = process.env.PORT || 3000;

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.set('trust proxy', 1); // needed behind Render/Railway proxies for secure cookies
// One string per key: `?genre=a&genre=b` becomes genre=b instead of an array that breaks SQL bindings
app.set('query parser', qs => Object.fromEntries(new URLSearchParams(qs)));

app.use(helmet({
  contentSecurityPolicy: {
    useDefaults: false,
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", 'https://cdn.jsdelivr.net'],
      scriptSrcAttr: ["'none'"],
      workerSrc: ["'self'", 'blob:'],
      mediaSrc: ["'self'", 'blob:', 'https:', 'http:'],
      styleSrc: ["'self'", 'https://fonts.googleapis.com', 'https://cdn.jsdelivr.net', "'unsafe-inline'"],
      fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
      imgSrc: ["'self'", 'data:', 'https:', 'http:'],
      // Any https frame: VidSrc mirrors change domains and redirect, so pinning them would break the player
      frameSrc: ["'self'", 'https:'],
      connectSrc: ["'self'", 'blob:', 'https:'],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'self'"],
      frameAncestors: ["'self'"]
    }
  },
  // YouTube embeds fail without a Referer; this is also the browser default
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' }
}));

app.use(express.json());
app.use(express.urlencoded({ extended: false }));
app.use(methodOverride('_method'));
app.use(express.static(path.join(__dirname, 'public'), {
  etag: true,
  // Versioned files (?v=…) never change; everything else is checked again after a while
  setHeaders: res => res.set('Cache-Control', res.req.query.v ? 'public, max-age=31536000, immutable' : `public, max-age=${IS_PROD ? 604800 : 3600}`)
}));
app.locals.v = assetVersion; // for asset links in every view
app.locals.icon = require('./services/icons');
app.locals.score = r => (r !== '' && Number.isFinite(Number(r)) ? Number(r).toFixed(1) : r); // ratings always read 8.0, never 8
app.locals.kindLabel = type => (type === 'Series' ? 'Show' : type); // the menu says Shows, so the cards do too
app.locals.watchHref = require('./services/vidsrc').watchHref;
app.locals.animeServers = require('./services/anivexa').available();
const kariClient = require('./services/kari-client');
const providerResolver = require('./services/provider-resolver');
const downloadRoutes = require('./routes/download');

// Safe default view locals on every incoming request
app.use((req, res, next) => {
  res.locals.user = null;
  res.locals.activeProfile = null;
  res.locals.userProfiles = [];
  res.locals.flash = null;
  res.locals.path = req.path || '/';
  res.locals.showWhosWatching = false;
  res.locals.christmas = false;
  res.locals.tmdbEnabled = tmdb.enabled();
  res.locals.plexEnabled = plex.enabled();
  res.locals.kariApiUrl = kariClient.browserUrl();
  res.locals.appVersions = downloadRoutes.getAppVersions();
  res.locals.q = '';
  res.locals.query = {};
  next();
});

// Everything below needs the database schema in place (matters on serverless cold starts)
app.use((req, res, next) => (db.ensureReady ? db.ensureReady() : db.ready).then(() => next(), next));

app.use(session({
  store: new SqlStore(db),
  secret: process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex'),
  resave: false,
  saveUninitialized: false,
  // Eight hours from the last visit, not from signing in: otherwise a sign-in runs out in the middle of a film, and from
  // then on the player's saves of your place land on the sign-in page. The store writes the new expiry at most every 15 min.
  rolling: true,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    secure: IS_PROD,
    maxAge: 1000 * 60 * 60 * 8 // 8 hours
  }
}));

// Re-read the signed-in account on page/profile requests (skip redundant DB round-trips on high-frequency media/stream/proxy endpoints)
const LIGHT_ENDPOINTS_RE = /^\/(?:rows$|calendar\/day\/|api\/v1\/app-version$|api\/v1\/streams\/proxy$|api\/v1\/subtitles$|api\/anime\/proxy|api\/anime\/watch|api\/media\/watch|api\/kari\/data$|api\/skip$|api\/subtitles$|api\/jellyfin\/|media\/plex-art|preview\/|episodes\/|suggest$|api\/party\/\w+\/(?:sync|leave)$|download(?:\/(?:tv|phone|mobile))?$)/;
app.use(async (req, res, next) => {
  if (req.session.user && !LIGHT_ENDPOINTS_RE.test(req.path)) {
    const [fresh, profilesList] = await Promise.all([
      db.get('SELECT id, name, username, role FROM users WHERE id = ?', req.session.user.id),
      db.all('SELECT id, user_id, name, avatar, is_kids, (pin IS NOT NULL) AS has_pin, created_at FROM profiles WHERE user_id = ? ORDER BY id ASC', req.session.user.id)
    ]);
    if (fresh) {
      req.session.user = { ...fresh };
      let profiles = profilesList;
      let profile = profiles.find(p => p.id === Number(req.session.activeProfileId)) || profiles[0] || null;
      if (!profile) {
        profiles = await library.profilesOf(fresh.id);
        profile = profiles[0];
      }
      req.session.activeProfileId = profile.id;
      req.session.activeProfile = profile;
      res.locals.userProfiles = profiles;
    } else {
      delete req.session.user;
      delete req.session.activeProfileId;
      delete req.session.activeProfile;
    }
  }
  next();
});

// Whoever is signed in, on the website or in an app, may press Play soon: a sleeping stream service needs 15 seconds or
// more to get up, and falls asleep again after 15 minutes. While somebody watches, their player saves its place, so it
// stays awake for the next film. At the sign-in page only for browsers that were here before, not for every robot.
app.use((req, res, next) => {
  const isBack = req.path === '/login' && /(?:^|;\s*)cb_tz=/.test(req.headers.cookie || '');
  if (req.session.user || isBack || /^bearer\s/i.test(req.get('authorization') || '')) providerResolver.wakeUp();
  next();
});

// Flash messages + current user + active profile available in every view
app.use(async (req, res, next) => {
  res.locals.christmas = await appSettings.christmas();
  res.locals.user = req.session.user || null;
  res.locals.activeProfile = req.session.activeProfile || null;
  res.locals.userProfiles = res.locals.userProfiles || [];
  res.locals.flash = req.session.flash || null;
  res.locals.path = req.path;
  res.locals.showWhosWatching = !!(req.session.justLoggedIn || req.query.whosWatching);
  res.locals.tmdbEnabled = tmdb.enabled();
  res.locals.plexEnabled = plex.enabled();
  res.locals.kariApiUrl = kariClient.browserUrl();
  res.locals.appVersions = downloadRoutes.getAppVersions();
  res.locals.q = '';
  res.locals.query = req.query || {};
  delete req.session.justLoggedIn;
  delete req.session.flash;
  next();
});

app.use('/', require('./routes/auth'));
// JSON API for the iPhone, iPad and Apple TV apps. Must come before the routers that redirect anonymous visitors to /login.
app.use('/api/v1', require('./routes/api-v1'));
app.use('/', require('./routes/pair')); // approves an Apple TV's sign-in code
app.use('/', downloadRoutes); // the TV app's download page
app.use('/dashboard', requireAdmin, require('./routes/dashboard'));
app.use('/titles', requireAdmin, require('./routes/titles'));
app.use('/users', requireAdmin, require('./routes/users'));
app.use('/plex', requireAdmin, require('./routes/plex'));
app.use('/', require('./routes/profiles'));
app.use('/', requireUser, require('./routes/catalogue')); // home, movies, series, calendar
app.use('/', requireUser, require('./routes/lists')); // Discover: ready-made and user lists
app.use('/', requireUser, require('./routes/party')); // watch parties
app.use('/', requireUser, require('./routes/site')); // the movie site — any signed-in account

app.use((req, res) => res.status(404).render('error', { title: 'Not found', message: 'Page not found.' }));
app.use((err, req, res, next) => {
  const status = err.status >= 400 && err.status < 500 ? err.status : 500; // 4xx: the request itself was broken
  if (status === 500) console.error('[CineBase 500 Error]', req.method, req.url, err);
  if (res.headersSent) return next(err);
  // Template errors quote file paths and code: only show them while developing
  const message = status !== 500 ? 'That request could not be read.' : process.env.NODE_ENV === 'production' ? 'Please try again in a moment.' : err.message;
  if (req.path.startsWith('/api/v1/') && err.type === 'entity.parse.failed') return res.status(400).json({ error: 'invalid_json' });
  if (req.path.startsWith('/api/')) return res.status(status).json({ error: message });
  res.status(status).render('error', { title: 'Something Went Wrong', message });
});

db.ready.catch(e => {
  console.error('FATAL: database setup failed:', e);
});

if (require.main === module || !process.env.VERCEL) {
  const server = app.listen(PORT, () => console.log(`CineBase running on http://localhost:${PORT}`));

  for (const sig of ['SIGINT', 'SIGTERM']) {
    process.on(sig, () => {
      server.close(() => {
        db.close();
        process.exit(0);
      });
      setTimeout(() => process.exit(0), 5000).unref();
    });
  }
}

module.exports = app;
