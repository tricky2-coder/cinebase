// Followed cast/crew and new-release notifications, shared by the website (routes/profiles.js)
// and the app API (routes/api-v1.js). Functions take plain ids, never req/res.
const db = require('../db');
const tmdb = require('./tmdb');
const anilist = require('./anilist');

const SOURCES = new Set(['tmdb', 'anime']);
const cleanSource = s => (SOURCES.has(s) ? s : null);
const personHref = (source, id) => (source === 'anime' ? `/person/anime/${id}` : `/person/${id}`);

async function fetchNewestCreditsForPerson(source, personId) {
  if (source === 'anime') {
    const data = await anilist.staffPage(personId);
    const all = [
      ...(data.filmography?.acting || []),
      ...(data.filmography?.production || [])
    ];
    return all
      .filter(x => x && x.id && x.title && x.href)
      .sort((a, b) => (b.release_date || '0').localeCompare(a.release_date || '0'));
  }
  if (source === 'tmdb' && tmdb.enabled()) {
    const data = await tmdb.personPage(personId);
    const all = [
      ...(data.filmography?.acting || []),
      ...(data.filmography?.production || []),
      ...(data.filmography?.crew || [])
    ];
    return all
      .filter(x => x && x.id && x.title && x.href)
      .sort((a, b) => (b.release_date || '0').localeCompare(a.release_date || '0'));
  }
  return [];
}

async function syncNotificationsForProfile(profileId, userId, forceAll = false) {
  const staleBefore = new Date(Date.now() - 6 * 60 * 60 * 1000).toISOString();
  const candidates = forceAll
    ? await db.all('SELECT * FROM followed_people WHERE profile_id = ? AND notify_enabled = 1 ORDER BY id DESC LIMIT 10', profileId)
    : await db.all(
        `SELECT * FROM followed_people
         WHERE profile_id = ? AND notify_enabled = 1
           AND (last_checked_at IS NULL OR last_checked_at < ?)
         ORDER BY COALESCE(last_checked_at, '') ASC LIMIT 5`,
        profileId, staleBefore
      );
  let created = 0;
  const nowIso = new Date().toISOString();
  for (const fp of candidates) {
    try {
      const credits = await fetchNewestCreditsForPerson(fp.source, fp.person_id);
      const newest = credits[0];
      if (newest) {
        const newestId = String(newest.id);
        const baselineDate = fp.last_known_work_date || fp.created_at.slice(0, 10);
        if (fp.last_known_work_id && newestId !== String(fp.last_known_work_id) && (!newest.release_date || newest.release_date >= baselineDate)) {
          const ins = await db.run(
            `INSERT OR IGNORE INTO person_notifications
             (profile_id, user_id, source, person_id, person_name, person_photo, media_type, media_id, work_title, poster_url, release_date, href)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            profileId, userId, fp.source, fp.person_id, fp.name, fp.photo,
            newest.media || 'movie', newestId, newest.title, newest.poster_url || newest.thumb_url || null,
            newest.release_date || newest.release_year || null, newest.href
          );
          if (ins.changes > 0) created += ins.changes;
        }
        await db.run(
          `UPDATE followed_people
           SET last_known_work_id = ?, last_known_work_title = ?, last_known_work_date = ?, last_checked_at = ?
           WHERE id = ?`,
          newestId, newest.title, newest.release_date || newest.release_year || fp.last_known_work_date, nowIso, fp.id
        );
      } else {
        await db.run('UPDATE followed_people SET last_checked_at = ? WHERE id = ?', nowIso, fp.id);
      }
    } catch {}
  }
  return { checked: candidates.length, created };
}

const listFollowing = profileId => db.all('SELECT * FROM followed_people WHERE profile_id = ? ORDER BY id DESC', profileId);

const getFollow = (profileId, source, personId) =>
  db.get('SELECT * FROM followed_people WHERE profile_id = ? AND source = ? AND person_id = ?', profileId, source, String(personId));

// Adds a follow (no-op if it exists). latest* = the person's newest credit right now, the baseline
// that later releases are compared against. Returns true if a row was added.
async function addFollow(profileId, userId, { source, personId, name, photo, href, latestId = null, latestTitle = null, latestDate = null }) {
  const nowIso = new Date().toISOString();
  const r = await db.run(
    `INSERT INTO followed_people
     (profile_id, user_id, source, person_id, name, photo, href, notify_enabled, last_known_work_id, last_known_work_title, last_known_work_date, last_checked_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)
     ON CONFLICT(profile_id, source, person_id) DO NOTHING`,
    profileId, userId, source, String(personId), String(name).slice(0, 200), photo, href,
    latestId, latestTitle, latestDate, latestId ? nowIso : null
  );
  return r.changes > 0;
}

const removeFollow = (profileId, source, personId) =>
  db.run('DELETE FROM followed_people WHERE profile_id = ? AND source = ? AND person_id = ?', profileId, source, String(personId));

async function setNotify(profileId, source, personId, enabled) {
  const r = await db.run(
    'UPDATE followed_people SET notify_enabled = ? WHERE profile_id = ? AND source = ? AND person_id = ?',
    enabled ? 1 : 0, profileId, source, String(personId)
  );
  return r.changes > 0;
}

async function unreadCount(profileId) {
  const row = await db.get('SELECT COUNT(*) AS c FROM person_notifications WHERE profile_id = ? AND is_read = 0', profileId);
  return row?.c || 0;
}

async function listNotifications(profileId) {
  const [notifications, unread] = await Promise.all([
    db.all('SELECT * FROM person_notifications WHERE profile_id = ? ORDER BY is_read ASC, id DESC LIMIT 40', profileId),
    unreadCount(profileId)
  ]);
  return { unreadCount: unread, notifications };
}

async function markRead(profileId, { all = false, id = null } = {}) {
  if (all) await db.run('UPDATE person_notifications SET is_read = 1 WHERE profile_id = ?', profileId);
  else if (id) await db.run('UPDATE person_notifications SET is_read = 1 WHERE id = ? AND profile_id = ?', Number(id), profileId);
  return unreadCount(profileId);
}

const deleteNotification = (profileId, id) =>
  db.run('DELETE FROM person_notifications WHERE id = ? AND profile_id = ?', Number(id), profileId);

module.exports = {
  cleanSource, personHref,
  fetchNewestCreditsForPerson, syncNotificationsForProfile,
  listFollowing, getFollow, addFollow, removeFollow, setNotify,
  unreadCount, listNotifications, markRead, deleteNotification
};
