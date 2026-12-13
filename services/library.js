// Per-profile data shared by the web JSON API (routes/profiles.js) and the app API (routes/api-v1.js):
// profile switching rules, watchlist and watch history. Functions take plain ids, never req/res.
//
// Validation failures throw an Error with `status` (400/401/403/404) and optional extra fields
// (e.g. pinRequired) that callers copy into the JSON response.
const bcrypt = require('bcryptjs');
const db = require('../db');

const fail = (status, error, extra = {}) => Object.assign(new Error(error), { status, extra });

const safeInternalHref = v => (typeof v === 'string' && /^\/(?![\/\\])/.test(v.trim()) ? v.trim() : null);
const safeMediaUrl = v => {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  if (!s) return null;
  return (/^https?:\/\//i.test(s) || /^\/(?![\/\\])/.test(s)) ? s : null;
};

// Web page for a title, used when an app client doesn't send an href
const DEFAULT_HREF = { movie: id => `/m/${id}`, tv: id => `/tv/${id}`, anime: id => `/a/${id}`, local: id => `/t/${id}` };
const defaultHref = (mediaType, mediaId) => (DEFAULT_HREF[mediaType] && /^\d+$/.test(String(mediaId)) ? DEFAULT_HREF[mediaType](mediaId) : null);

const PROFILE_COLS = 'id, user_id, name, avatar, is_kids, (pin IS NOT NULL) AS has_pin, created_at';
const listProfiles = userId => db.all(`SELECT ${PROFILE_COLS} FROM profiles WHERE user_id = ? ORDER BY id ASC`, userId);
const getProfile = (userId, profileId) => db.get(`SELECT ${PROFILE_COLS} FROM profiles WHERE id = ? AND user_id = ?`, profileId, userId);

// ---------------------------------------------------------------- PROFILE SWITCH

// Checks whether the account may switch from `currentProfile` (may be null) to profile `targetId`.
// Rules (same as the web Who's Watching screen):
//   - a PIN-locked profile needs its own PIN;
//   - leaving a Kids profile for an unlocked adult profile needs an adult profile's PIN.
// Returns the public profile object on success; throws fail(...) otherwise.
async function verifyProfileSwitch({ userId, currentProfile, targetId, pin, authProfileId }) {
  const profile = await db.get('SELECT * FROM profiles WHERE id = ? AND user_id = ?', targetId, userId);
  if (!profile) throw fail(404, 'Profile not found');

  const inputPin = (pin ?? '').toString().trim();
  const isExitingKids = currentProfile && currentProfile.is_kids && !profile.is_kids;

  if (profile.pin) {
    if (!inputPin) throw fail(403, 'PIN required', { pinRequired: true });
    if (!(await bcrypt.compare(inputPin, profile.pin))) throw fail(401, 'Incorrect PIN', { incorrectPin: true });
  } else if (isExitingKids) {
    // Only an *adult* profile's PIN unlocks: a Kids profile may have its own PIN, and that must
    // not be accepted as the way out of Kids mode.
    let adultCandidates = [];
    if (authProfileId) {
      const specific = await db.get('SELECT * FROM profiles WHERE id = ? AND user_id = ? AND is_kids = 0 AND pin IS NOT NULL', authProfileId, userId);
      if (specific) adultCandidates = [specific];
    }
    if (!adultCandidates.length) {
      adultCandidates = await db.all('SELECT * FROM profiles WHERE user_id = ? AND is_kids = 0 AND pin IS NOT NULL', userId);
    }
    // Only require an adult PIN when at least one adult profile actually has a PIN;
    // otherwise allow exiting so the account is never permanently locked in Kids mode.
    if (adultCandidates.length > 0) {
      if (!inputPin) throw fail(403, 'Adult PIN required to exit Kids profile', { pinRequired: true });
      let matched = false;
      for (const adult of adultCandidates) {
        if (await bcrypt.compare(inputPin, adult.pin)) {
          matched = true;
          break;
        }
      }
      if (!matched) {
        throw fail(401, 'Incorrect PIN', { incorrectPin: true });
      }
    }
  }

  return {
    id: profile.id,
    user_id: profile.user_id,
    name: profile.name,
    avatar: profile.avatar,
    is_kids: profile.is_kids,
    has_pin: Boolean(profile.pin)
  };
}

// ---------------------------------------------------------------- WATCHLIST

const listWatchlist = profileId => db.all('SELECT * FROM watchlists WHERE profile_id = ? ORDER BY id DESC', profileId);

async function watchlistStatus(profileId, mediaType, mediaId) {
  if (!profileId) return false;
  const row = await db.get('SELECT id FROM watchlists WHERE profile_id = ? AND media_type = ? AND media_id = ?', profileId, mediaType, String(mediaId));
  return Boolean(row);
}

// Validates and normalises a watchlist payload. allowDefaultHref: app clients may omit href.
function cleanWatchlistItem(body = {}, { allowDefaultHref = false } = {}) {
  const { media_type, media_id, title, poster_url, release_year, rating } = body;
  const href = safeInternalHref(body.href) || (allowDefaultHref ? defaultHref(media_type, media_id) : null);
  if (!media_type || !media_id || !title || !href) throw fail(400, 'Missing or invalid media fields');
  return {
    media_type: String(media_type),
    media_id: String(media_id),
    title: String(title).slice(0, 240),
    poster_url: safeMediaUrl(poster_url),
    release_year: release_year ?? null,
    rating: rating ?? null,
    href
  };
}

async function addWatchlist(userId, profileId, item) {
  await db.run(
    `INSERT INTO watchlists (profile_id, user_id, media_type, media_id, title, poster_url, release_year, rating, href)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(profile_id, media_type, media_id) DO NOTHING`,
    profileId, userId, item.media_type, item.media_id, item.title, item.poster_url, item.release_year, item.rating, item.href
  );
}

async function removeWatchlist(profileId, mediaType, mediaId) {
  await db.run('DELETE FROM watchlists WHERE profile_id = ? AND media_type = ? AND media_id = ?', profileId, mediaType, String(mediaId));
}

// Web button behaviour: add if missing, remove if present. Returns the new state.
async function toggleWatchlist(userId, profileId, item) {
  const exists = await watchlistStatus(profileId, item.media_type, item.media_id);
  if (exists) {
    await removeWatchlist(profileId, item.media_type, item.media_id);
    return false;
  }
  await addWatchlist(userId, profileId, item);
  return true;
}

// ---------------------------------------------------------------- WATCH HISTORY

const listHistory = (profileId, limit = 50) => db.all('SELECT * FROM watch_history WHERE profile_id = ? ORDER BY updated_at DESC LIMIT ?', profileId, limit);

async function getProgress(profileId, mediaType, mediaId) {
  if (!profileId) return null;
  const row = await db.get(
    'SELECT season, episode, progress_seconds, duration_seconds, updated_at FROM watch_history WHERE profile_id = ? AND media_type = ? AND media_id = ?',
    profileId, mediaType, String(mediaId)
  );
  return row || null;
}

async function saveProgress(userId, profileId, body = {}, { allowDefaultHref = false } = {}) {
  const { media_type, media_id, title, season, episode, progress_seconds, duration_seconds } = body;
  const href = safeInternalHref(body.href) || (allowDefaultHref ? defaultHref(media_type, media_id) : null);
  const poster = safeMediaUrl(body.poster_url) || '';
  if (!media_type || !media_id || !title || !href) throw fail(400, 'Missing or invalid media fields');
  const t = String(title).slice(0, 240);
  const exists = await db.get('SELECT id FROM watch_history WHERE profile_id = ? AND media_type = ? AND media_id = ?', profileId, media_type, String(media_id));
  if (exists) {
    await db.run(
      `UPDATE watch_history SET title = ?, poster_url = ?, href = ?, season = ?, episode = ?, progress_seconds = ?, duration_seconds = ?, updated_at = datetime('now')
       WHERE id = ?`,
      t, poster, href, season || null, episode || null, progress_seconds || 0, duration_seconds || 0, exists.id
    );
  } else {
    await db.run(
      `INSERT INTO watch_history (profile_id, user_id, media_type, media_id, title, poster_url, href, season, episode, progress_seconds, duration_seconds)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      profileId, userId, media_type, String(media_id), t, poster, href, season || null, episode || null, progress_seconds || 0, duration_seconds || 0
    );
  }
}

async function removeHistory(profileId, mediaType, mediaId) {
  await db.run('DELETE FROM watch_history WHERE profile_id = ? AND media_type = ? AND media_id = ?', profileId, mediaType, String(mediaId));
}

async function unreadNotificationCount(profileId) {
  if (!profileId) return 0;
  const row = await db.get('SELECT COUNT(*) AS c FROM person_notifications WHERE profile_id = ? AND is_read = 0', profileId);
  return row?.c || 0;
}

module.exports = {
  fail, safeInternalHref, safeMediaUrl, defaultHref,
  listProfiles, getProfile, verifyProfileSwitch,
  listWatchlist, watchlistStatus, cleanWatchlistItem, addWatchlist, removeWatchlist, toggleWatchlist,
  listHistory, getProgress, saveProgress, removeHistory,
  unreadNotificationCount
};
