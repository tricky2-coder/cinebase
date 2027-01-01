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
const DEFAULT_HREF = { movie: id => `/m/${id}`, series: id => `/tv/${id}`, tv: id => `/tv/${id}`, anime: id => `/a/${id}`, local: id => `/t/${id}` };
const defaultHref = (mediaType, mediaId) => (DEFAULT_HREF[mediaType] && /^\d+$/.test(String(mediaId)) ? DEFAULT_HREF[mediaType](mediaId) : null);

const PROFILE_COLS = 'id, user_id, name, avatar, is_kids, (pin IS NOT NULL) AS has_pin, created_at';
const listProfiles = userId => db.all(`SELECT ${PROFILE_COLS} FROM profiles WHERE user_id = ? ORDER BY id ASC`, userId);
const getProfile = (userId, profileId) => db.get(`SELECT ${PROFILE_COLS} FROM profiles WHERE id = ? AND user_id = ?`, profileId, userId);

const AVATAR_PRESETS = [
  { id: 'alien', name: 'Alien', path: '/profiles/avatars/alien.svg' },
  { id: 'blue-classic-icon', name: 'Blue Classic Icon', path: '/profiles/avatars/blue-classic-icon.svg' },
  { id: 'chicken', name: 'Chicken', path: '/profiles/avatars/chicken.svg' },
  { id: 'dark-grey-smile', name: 'Dark Grey Smile', path: '/profiles/avatars/dark-grey-smile.svg' },
  { id: 'dog', name: 'Dog', path: '/profiles/avatars/dog.svg' },
  { id: 'dusty-chilleez', name: 'Dusty Chilleez', path: '/profiles/avatars/dusty-chilleez.svg' },
  { id: 'eyepatch', name: 'Eyepatch', path: '/profiles/avatars/eyepatch.svg' },
  { id: 'green-smile', name: 'Green Smile', path: '/profiles/avatars/green-smile.svg' },
  { id: 'helmet', name: 'Helmet', path: '/profiles/avatars/helmet.svg' },
  { id: 'moustache', name: 'Moustache', path: '/profiles/avatars/moustache.svg' },
  { id: 'mummy', name: 'Mummy', path: '/profiles/avatars/mummy.svg' },
  { id: 'pink-giggle', name: 'Pink Giggle', path: '/profiles/avatars/pink-giggle.svg' },
  { id: 'pink-smile', name: 'Pink Smile', path: '/profiles/avatars/pink-smile.svg' },
  { id: 'purple-penguin', name: 'Purple Penguin', path: '/profiles/avatars/purple-penguin.svg' },
  { id: 'purple-smile', name: 'Purple Smile', path: '/profiles/avatars/purple-smile.svg' },
  { id: 'purple-superhero', name: 'Purple Superhero', path: '/profiles/avatars/purple-superhero.svg' },
  { id: 'red-smile', name: 'Red Smile', path: '/profiles/avatars/red-smile.svg' },
  { id: 'robin-chilleez', name: 'Robin Chilleez', path: '/profiles/avatars/robin-chilleez.svg' },
  { id: 'robot', name: 'Robot', path: '/profiles/avatars/robot.svg' },
  { id: 'scarlet-chilleez', name: 'Scarlet Chilleez', path: '/profiles/avatars/scarlet-chilleez.svg' },
  { id: 'sunny-chilleez', name: 'Sunny Chilleez', path: '/profiles/avatars/sunny-chilleez.svg' },
  { id: 'yellow-smile', name: 'Yellow Smile', path: '/profiles/avatars/yellow-smile.svg' },
  { id: 'red-superhero', name: 'Red Superhero', path: '/profiles/avatars/red-superhero.svg' }
];
const isPreset = v => AVATAR_PRESETS.some(p => p.path === v);

// ---------------------------------------------------------------- MANAGING PROFILES
// `active` is the profile doing it: kids profiles may not, and a PIN is only changed from the profile it belongs to.

const newPin = v => (/^\d{4}$/.test(String(v ?? '').trim()) ? String(v).trim() : null);
// Another adult profile with a PIN: without one a Kids profile could be left by anybody
const lockedAdult = (userId, exceptId = 0) =>
  db.get('SELECT id FROM profiles WHERE user_id = ? AND id != ? AND is_kids = 0 AND pin IS NOT NULL LIMIT 1', userId, exceptId);
const hasKids = userId => db.get('SELECT id FROM profiles WHERE user_id = ? AND is_kids = 1 LIMIT 1', userId);
const nameOf = body => {
  const name = String(body?.name || '').trim().slice(0, 40);
  if (!name) throw fail(400, 'Name is required');
  return name;
};

// A new account starts with one profile. In one statement, so two requests at once cannot make two.
async function profilesOf(userId) {
  const list = await listProfiles(userId);
  if (list.length) return list;
  await db.run('INSERT INTO profiles (user_id, name, avatar, is_kids) SELECT ?, ?, ?, 0 WHERE NOT EXISTS (SELECT 1 FROM profiles WHERE user_id = ?)',
    userId, 'Me', '/profiles/avatars/purple-superhero.svg', userId);
  return listProfiles(userId);
}

async function createProfile(userId, active, body = {}) {
  if (active?.is_kids) throw fail(403, 'Kids profiles cannot manage or create profiles.');
  const name = nameOf(body);
  const { c } = await db.get('SELECT COUNT(*) AS c FROM profiles WHERE user_id = ?', userId);
  if (c >= 6) throw fail(400, 'Maximum 6 profiles allowed');
  if (body.is_kids && !await lockedAdult(userId)) throw fail(400, 'An adult profile must have a PIN lock first before creating a Kids profile.');
  const pin = newPin(body.pin);
  const r = await db.run('INSERT INTO profiles (user_id, name, avatar, is_kids, pin) VALUES (?, ?, ?, ?, ?)',
    userId, name, isPreset(body.avatar) ? body.avatar : AVATAR_PRESETS[1].path, body.is_kids ? 1 : 0, pin ? await bcrypt.hash(pin, 10) : null);
  return getProfile(userId, r.lastInsertRowid);
}

async function updateProfile(userId, active, id, body = {}) {
  if (active?.is_kids) throw fail(403, 'Kids profiles cannot manage or edit profiles.');
  const name = nameOf(body);
  const current = await db.get('SELECT * FROM profiles WHERE id = ? AND user_id = ?', id, userId);
  if (!current) throw fail(404, 'Profile not found');
  const isKids = body.is_kids ? 1 : 0;
  if (isKids && !await lockedAdult(userId, current.id)) throw fail(400, 'An adult profile must have a PIN lock first before enabling a Kids profile.');

  let pin = current.pin;
  const remove = body.remove_pin === true || body.remove_pin === 'true' || body.lock_pin === false, set = newPin(body.pin);
  if (current.pin && (remove || set)) {
    if (Number(active?.id) !== current.id) throw fail(403, 'Only this profile can change or turn off its PIN lock. Please switch to this profile first.');
    const old = String(body.old_pin ?? '').trim();
    if (!old) throw fail(400, 'Current PIN is required to change or turn off the PIN lock.');
    if (!await bcrypt.compare(old, current.pin)) throw fail(401, 'Incorrect current PIN. Please enter your existing PIN.', { incorrectPin: true });
  }
  if (remove) pin = null;
  else if (set) pin = await bcrypt.hash(set, 10);

  if (current.pin && !current.is_kids && (isKids || !pin) && await hasKids(userId) && !await lockedAdult(userId, current.id)) {
    throw fail(400, 'Cannot remove PIN lock: at least one adult profile must remain locked with a PIN while a Kids profile exists.');
  }
  await db.run('UPDATE profiles SET name = ?, avatar = ?, is_kids = ?, pin = ? WHERE id = ? AND user_id = ?',
    name, isPreset(body.avatar) ? body.avatar : current.avatar, isKids, pin, current.id, userId);
  return getProfile(userId, current.id);
}

async function deleteProfile(userId, active, id) {
  if (active?.is_kids) throw fail(403, 'Kids profiles cannot delete profiles.');
  const { c } = await db.get('SELECT COUNT(*) AS c FROM profiles WHERE user_id = ?', userId);
  if (c <= 1) throw fail(400, 'Cannot delete the only profile');
  const current = await db.get('SELECT * FROM profiles WHERE id = ? AND user_id = ?', id, userId);
  if (!current) throw fail(404, 'Profile not found');
  if (current.pin && Number(active?.id) !== current.id) throw fail(403, 'Only this profile can delete itself when locked with a PIN. Please switch to this profile first.');
  if (current.pin && !current.is_kids && await hasKids(userId) && !await lockedAdult(userId, current.id)) {
    throw fail(400, 'Cannot delete this profile: at least one locked adult profile is required while a Kids profile exists.');
  }
  await db.run('DELETE FROM profiles WHERE id = ? AND user_id = ?', current.id, userId);
}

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

// ---------------------------------------------------------------- PRIVATE VIEWING
// A switch per sign-in and per profile, kept in the server-side session (no schema change). While it is on,
// history and progress writes from that session are checked and accepted but not stored, so they never reach
// Continue Watching, statistics or the recommendation rows (which are built from watch_history). It records
// the account too, so it cannot apply to another account or profile; signing out or in again ends it.
// Kids profiles cannot use it, so their viewing stays visible to the adults on the account.
function privateViewingOn(session, userId, profile) {
  const pv = session?.privateViewing;
  if (!pv || !userId || !profile?.id || profile.is_kids) return false;
  return Number(pv.userId) === Number(userId) && Array.isArray(pv.profiles) && pv.profiles.includes(Number(profile.id));
}

function setPrivateViewing(session, userId, profile, on) {
  if (!session || !userId || !profile?.id) throw fail(409, 'No active profile');
  if (on && profile.is_kids) throw fail(403, 'Private viewing is not available on Kids profiles.');
  const mine = session.privateViewing && Number(session.privateViewing.userId) === Number(userId) ? session.privateViewing.profiles : [];
  const ids = new Set((Array.isArray(mine) ? mine : []).map(Number));
  if (on) ids.add(Number(profile.id));
  else ids.delete(Number(profile.id));
  if (ids.size) session.privateViewing = { userId: Number(userId), profiles: [...ids] };
  else delete session.privateViewing;
  return privateViewingOn(session, userId, profile);
}

// Returns { stored }: false when private viewing is on (from the session, or `private_viewing: true` sent by an
// app client that has no web session). The payload is validated either way, so errors stay the same.
async function saveProgress(userId, profileId, body = {}, { allowDefaultHref = false, privateViewing = false } = {}) {
  const { media_type, media_id, title, season, episode, progress_seconds, duration_seconds } = body;
  const href = safeInternalHref(body.href) || (allowDefaultHref ? defaultHref(media_type, media_id) : null);
  const poster = safeMediaUrl(body.poster_url) || '';
  if (!media_type || !media_id || !title || !href) throw fail(400, 'Missing or invalid media fields');
  if (privateViewing || body.private_viewing === true) return { stored: false };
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
  return { stored: true };
}

async function removeHistory(profileId, mediaType, mediaId) {
  await db.run('DELETE FROM watch_history WHERE profile_id = ? AND media_type = ? AND media_id = ?', profileId, mediaType, String(mediaId));
}

const HISTORY_COLS = 'media_type, media_id, title, poster_url, href, season, episode, progress_seconds, duration_seconds, updated_at';

// Takes one title (its href) or everything (no href) off Continue Watching.
// Returns what was removed, which is what restoreHistory needs to undo it.
async function clearHistory(profileId, href = null) {
  const where = `profile_id = ?${href ? ' AND href = ?' : ''}`, args = href ? [profileId, href] : [profileId];
  const removed = await db.all(`SELECT ${HISTORY_COLS} FROM watch_history WHERE ${where}`, ...args);
  await db.run(`DELETE FROM watch_history WHERE ${where}`, ...args);
  return removed;
}

async function restoreHistory(userId, profileId, list) {
  const num = v => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : 0);
  const items = (Array.isArray(list) ? list : []).slice(0, 500).filter(i =>
    i && /^[a-z]{1,10}$/.test(i.media_type) && /^[\w-]{1,40}$/.test(i.media_id) && i.title && safeInternalHref(i.href) && /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(i.updated_at));
  await db.transaction(async tx => {
    for (const i of items) {
      await tx.run(
        `INSERT INTO watch_history (profile_id, user_id, ${HISTORY_COLS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(profile_id, media_type, media_id) DO NOTHING`,
        profileId, userId, i.media_type, String(i.media_id), String(i.title).slice(0, 240), safeMediaUrl(i.poster_url) || '', safeInternalHref(i.href),
        num(i.season) || null, num(i.episode) || null, num(i.progress_seconds), num(i.duration_seconds), i.updated_at
      );
    }
  });
  return items.length;
}

async function unreadNotificationCount(profileId) {
  if (!profileId) return 0;
  const row = await db.get('SELECT COUNT(*) AS c FROM person_notifications WHERE profile_id = ? AND is_read = 0', profileId);
  return row?.c || 0;
}

module.exports = {
  fail, safeInternalHref, safeMediaUrl, defaultHref,
  AVATAR_PRESETS, listProfiles, profilesOf, getProfile, createProfile, updateProfile, deleteProfile, verifyProfileSwitch,
  listWatchlist, watchlistStatus, cleanWatchlistItem, addWatchlist, removeWatchlist, toggleWatchlist,
  listHistory, getProgress, saveProgress, removeHistory, clearHistory, restoreHistory,
  privateViewingOn, setPrivateViewing,
  unreadNotificationCount
};
