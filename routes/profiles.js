const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../db');
const tmdb = require('../services/tmdb');
const anilist = require('../services/anilist');
const library = require('../services/library');
const profileStats = require('../services/profile-stats');
const recommend = require('../services/recommend');
const { requireUser, safeNext } = require('../middleware/auth');
const { pinLimiter } = require('../middleware/rate-limits');

const router = express.Router();
router.use(requireUser);

// Whether private viewing is on for the active profile in this sign-in; views can show it (res.locals.privateViewing)
const isPrivate = req => library.privateViewingOn(req.session, req.session.user?.id, req.session.activeProfile);
router.use((req, res, next) => {
  res.locals.privateViewing = isPrivate(req);
  next();
});

const { safeInternalHref, safeMediaUrl, AVATAR_PRESETS } = library;
// Library rules answer with a status and a message; anything else is a server error
const refuse = (res, e) => res.status(e.status || 500).json({ error: e.message, ...e.extra });

// "Who's Watching?" route
router.get('/whos-watching', (req, res) => {
  const dest = safeNext(req.query.next) || '/';
  const redirectUrl = `${dest}${dest.includes('?') ? '&' : '?'}whosWatching=1`;
  res.redirect(redirectUrl);
});

// Guard all /api endpoints in this router against unauthenticated access
router.use('/api', (req, res, next) => {
  if (!req.session || !req.session.user) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  next();
});

// List profiles
router.get('/api/profiles', async (req, res) => {
  try {
    const profiles = await db.all('SELECT id, user_id, name, avatar, is_kids, (pin IS NOT NULL) AS has_pin, created_at FROM profiles WHERE user_id = ? ORDER BY id ASC', req.session.user.id);
    res.json({
      profiles,
      activeProfileId: req.session.activeProfileId,
      presets: AVATAR_PRESETS
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Create profile
router.post('/api/profiles', async (req, res) => {
  try {
    res.status(201).json(await library.createProfile(req.session.user.id, req.session.activeProfile, req.body));
  } catch (e) { refuse(res, e); }
});

// Switch active profile (with PIN validation if locked or when exiting kids)
router.post('/api/profiles/:id/switch', pinLimiter, async (req, res) => {
  try {
    const profile = await db.get('SELECT * FROM profiles WHERE id = ? AND user_id = ?', req.params.id, req.session.user.id);
    if (!profile) return res.status(404).json({ error: 'Profile not found' });

    const currentActive = req.session.activeProfile;
    const isExitingKids = currentActive && currentActive.is_kids && !profile.is_kids;

    // If profile has a PIN lock, verify PIN
    if (profile.pin) {
      const inputPin = (req.body.pin || '').toString().trim();
      if (!inputPin) {
        return res.status(403).json({ error: 'PIN required', pinRequired: true });
      }
      const ok = bcrypt.compareSync(inputPin, profile.pin);
      if (!ok) {
        return res.status(401).json({ error: 'Incorrect PIN', incorrectPin: true });
      }
    } else if (isExitingKids) {
      // Switching out of a Kids profile to an adult profile requires adult PIN
      const inputPin = (req.body.pin || '').toString().trim();
      if (!inputPin) {
        return res.status(403).json({ error: 'Adult PIN required to exit Kids profile', pinRequired: true });
      }
      let adultWithPin = null;
      if (req.body.authProfileId) {
        adultWithPin = await db.get('SELECT * FROM profiles WHERE id = ? AND user_id = ? AND pin IS NOT NULL', req.body.authProfileId, req.session.user.id);
      }
      if (!adultWithPin) {
        adultWithPin = await db.get('SELECT * FROM profiles WHERE user_id = ? AND is_kids = 0 AND pin IS NOT NULL LIMIT 1', req.session.user.id);
      }
      if (adultWithPin && adultWithPin.pin) {
        const ok = bcrypt.compareSync(inputPin, adultWithPin.pin);
        if (!ok) {
          return res.status(401).json({ error: 'Incorrect PIN', incorrectPin: true });
        }
      }
    }

    req.session.activeProfileId = profile.id;
    req.session.activeProfile = {
      id: profile.id,
      user_id: profile.user_id,
      name: profile.name,
      avatar: profile.avatar,
      is_kids: profile.is_kids,
      has_pin: Boolean(profile.pin)
    };
    res.json({ success: true, profile: req.session.activeProfile });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Update profile
router.put('/api/profiles/:id', async (req, res) => {
  try {
    const updated = await library.updateProfile(req.session.user.id, req.session.activeProfile, req.params.id, req.body);
    if (Number(req.session.activeProfileId) === updated.id) req.session.activeProfile = updated;
    res.json(updated);
  } catch (e) { refuse(res, e); }
});

// Delete profile
router.delete('/api/profiles/:id', async (req, res) => {
  try {
    await library.deleteProfile(req.session.user.id, req.session.activeProfile, req.params.id);
    if (Number(req.session.activeProfileId) === Number(req.params.id)) {
      const first = await db.get('SELECT * FROM profiles WHERE user_id = ? ORDER BY id ASC LIMIT 1', req.session.user.id);
      req.session.activeProfileId = first.id;
      req.session.activeProfile = first;
    }
    res.json({ success: true });
  } catch (e) { refuse(res, e); }
});

// WATCHLIST API
router.get('/api/watchlist', async (req, res) => {
  try {
    const profileId = req.session.activeProfileId;
    const items = await db.all('SELECT * FROM watchlists WHERE profile_id = ? ORDER BY id DESC', profileId);
    res.json(items);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Check if a specific title is in the active profile's watchlist
router.get('/api/watchlist/status/:mediaType/:mediaId', async (req, res) => {
  try {
    const profileId = req.session.activeProfileId;
    if (!profileId) return res.json({ inWatchlist: false });
    const row = await db.get(
      'SELECT id FROM watchlists WHERE profile_id = ? AND media_type = ? AND media_id = ?',
      profileId, req.params.mediaType, String(req.params.mediaId)
    );
    res.json({ inWatchlist: Boolean(row) });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.post('/api/watchlist', async (req, res) => {
  try {
    const profileId = req.session.activeProfileId;
    const { media_type, media_id, title, poster_url, release_year, rating, href } = req.body;
    const cleanHref = safeInternalHref(href);
    const cleanPoster = safeMediaUrl(poster_url);
    if (!media_type || !media_id || !title || !cleanHref) {
      return res.status(400).json({ error: 'Missing or invalid media fields' });
    }
    // Already there -> take it off. The address also counts: older entries were saved under other ids.
    const gone = await db.run(
      'DELETE FROM watchlists WHERE profile_id = ? AND ((media_type = ? AND media_id = ?) OR href = ?)',
      profileId, media_type, String(media_id), cleanHref
    );
    if (gone.changes) return res.json({ saved: false, inWatchlist: false });
    await db.run(
      `INSERT INTO watchlists (profile_id, user_id, media_type, media_id, title, poster_url, release_year, rating, href)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      profileId, req.session.user.id, media_type, String(media_id), String(title).slice(0, 240), cleanPoster, release_year, rating, cleanHref
    );
    res.json({ saved: true, inWatchlist: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.delete('/api/watchlist/:id', async (req, res) => {
  try {
    await db.run('DELETE FROM watchlists WHERE id = ? AND profile_id = ?', req.params.id, req.session.activeProfileId);
    res.json({ success: true, inWatchlist: false });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.delete('/api/watchlist/:mediaType/:mediaId', async (req, res) => {
  try {
    const profileId = req.session.activeProfileId;
    await db.run(
      'DELETE FROM watchlists WHERE profile_id = ? AND media_type = ? AND media_id = ?',
      profileId, req.params.mediaType, String(req.params.mediaId)
    );
    res.json({ success: true, inWatchlist: false });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// FOLLOWED PEOPLE & RELEASE NOTIFICATIONS API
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

router.get('/api/people/following', async (req, res) => {
  try {
    const profileId = req.session.activeProfileId;
    if (!profileId) return res.json([]);
    const list = await db.all('SELECT * FROM followed_people WHERE profile_id = ? ORDER BY id DESC', profileId);
    res.json(list);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.post('/api/people/follow', async (req, res) => {
  try {
    const profileId = req.session.activeProfileId;
    if (!profileId || !req.session.user) return res.status(401).json({ error: 'Not authenticated' });
    const source = req.body.source === 'anime' ? 'anime' : req.body.source === 'tmdb' ? 'tmdb' : null;
    const personId = String(req.body.person_id || '').trim();
    const name = String(req.body.name || '').trim();
    const photo = safeMediaUrl(req.body.photo);
    const href = safeInternalHref(req.body.href);
    const latestId = req.body.latest_work_id ? String(req.body.latest_work_id).trim() : null;
    const latestTitle = req.body.latest_work_title ? String(req.body.latest_work_title).trim() : null;
    const latestDate = req.body.latest_work_date ? String(req.body.latest_work_date).trim() : null;
    if (!source || !/^\d+$/.test(personId) || !name || !href) {
      return res.status(400).json({ error: 'Invalid person payload' });
    }
    const exists = await db.get(
      'SELECT id FROM followed_people WHERE profile_id = ? AND source = ? AND person_id = ?',
      profileId, source, personId
    );
    if (exists) {
      await db.run('DELETE FROM followed_people WHERE id = ?', exists.id);
      return res.json({ followed: false });
    }
    const nowIso = new Date().toISOString();
    await db.run(
      `INSERT INTO followed_people
       (profile_id, user_id, source, person_id, name, photo, href, notify_enabled, last_known_work_id, last_known_work_title, last_known_work_date, last_checked_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`,
      profileId, req.session.user.id, source, personId, name, photo, href,
      latestId, latestTitle, latestDate, latestId ? nowIso : null
    );
    res.json({ followed: true, notify_enabled: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.patch('/api/people/follow/:source/:personId/notify', async (req, res) => {
  try {
    const profileId = req.session.activeProfileId;
    const source = req.params.source === 'anime' ? 'anime' : req.params.source === 'tmdb' ? 'tmdb' : null;
    const personId = String(req.params.personId || '').trim();
    if (!profileId || !source || !/^\d+$/.test(personId)) return res.status(400).json({ error: 'Invalid request' });
    const enabled = req.body.notify_enabled ? 1 : 0;
    const r = await db.run(
      'UPDATE followed_people SET notify_enabled = ? WHERE profile_id = ? AND source = ? AND person_id = ?',
      enabled, profileId, source, personId
    );
    if (!r.changes) return res.status(404).json({ error: 'Not following this person' });
    res.json({ notify_enabled: Boolean(enabled) });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.get('/api/notifications', async (req, res) => {
  try {
    const profileId = req.session.activeProfileId;
    if (!profileId || !req.session.user) return res.json({ unreadCount: 0, notifications: [] });
    if (req.query.sync === '1') {
      await syncNotificationsForProfile(profileId, req.session.user.id, false);
    }
    const notifications = await db.all(
      'SELECT * FROM person_notifications WHERE profile_id = ? ORDER BY is_read ASC, id DESC LIMIT 40',
      profileId
    );
    const unreadRow = await db.get(
      'SELECT COUNT(*) AS c FROM person_notifications WHERE profile_id = ? AND is_read = 0',
      profileId
    );
    res.json({ unreadCount: unreadRow?.c || 0, notifications });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.post('/api/notifications/sync', async (req, res) => {
  try {
    const profileId = req.session.activeProfileId;
    if (!profileId || !req.session.user) return res.status(401).json({ error: 'Not authenticated' });
    const result = await syncNotificationsForProfile(profileId, req.session.user.id, Boolean(req.body?.force));
    const unreadRow = await db.get(
      'SELECT COUNT(*) AS c FROM person_notifications WHERE profile_id = ? AND is_read = 0',
      profileId
    );
    res.json({ ...result, unreadCount: unreadRow?.c || 0 });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.post('/api/notifications/read', async (req, res) => {
  try {
    const profileId = req.session.activeProfileId;
    if (!profileId) return res.status(401).json({ error: 'Not authenticated' });
    if (req.body?.all) {
      await db.run('UPDATE person_notifications SET is_read = 1 WHERE profile_id = ?', profileId);
    } else if (req.body?.id) {
      await db.run('UPDATE person_notifications SET is_read = 1 WHERE id = ? AND profile_id = ?', Number(req.body.id), profileId);
    }
    const unreadRow = await db.get(
      'SELECT COUNT(*) AS c FROM person_notifications WHERE profile_id = ? AND is_read = 0',
      profileId
    );
    res.json({ success: true, unreadCount: unreadRow?.c || 0 });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.delete('/api/notifications/:id', async (req, res) => {
  try {
    const profileId = req.session.activeProfileId;
    await db.run('DELETE FROM person_notifications WHERE id = ? AND profile_id = ?', Number(req.params.id), profileId);
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// WATCH HISTORY API
router.get('/api/history', async (req, res) => {
  try {
    const profileId = req.session.activeProfileId;
    const items = await db.all('SELECT * FROM watch_history WHERE profile_id = ? ORDER BY updated_at DESC LIMIT 50', profileId);
    res.json(items);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Get watch progress for a specific title
router.get('/api/history/progress/:mediaType/:mediaId', async (req, res) => {
  try {
    const profileId = req.session.activeProfileId;
    if (!profileId) return res.json({ progress: null });
    const row = await db.get(
      'SELECT season, episode, progress_seconds, duration_seconds, updated_at FROM watch_history WHERE profile_id = ? AND media_type = ? AND media_id = ?',
      profileId, req.params.mediaType, String(req.params.mediaId)
    );
    res.json({ progress: row || null });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Same rules as the app API (services/library.js saveProgress). With private viewing on, the position is
// accepted but not stored: { success: true, stored: false }.
router.post('/api/history', async (req, res) => {
  try {
    const profileId = req.session.activeProfileId;
    if (!profileId) return res.status(401).json({ error: 'No active profile' });
    const { stored } = await library.saveProgress(req.session.user.id, profileId, req.body, { privateViewing: isPrivate(req) });
    res.json({ success: true, stored });
  } catch (e) { refuse(res, e); }
});

// Takes one title (?href=/tv/123) or everything (?all=1) off Continue Watching.
// Answers with what was removed, which is what /restore needs to undo it.
router.delete('/api/history', async (req, res) => {
  try {
    const profileId = req.session.activeProfileId;
    const href = safeInternalHref(req.query.href);
    if (!profileId || (!href && req.query.all !== '1')) return res.status(400).json({ error: 'Nothing to remove' });
    res.json({ removed: await library.clearHistory(profileId, href) });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.post('/api/history/restore', async (req, res) => {
  try {
    const profileId = req.session.activeProfileId;
    if (!profileId) return res.status(401).json({ error: 'No active profile' });
    res.json({ restored: await library.restoreHistory(req.session.user.id, profileId, req.body.items) });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.delete('/api/history/:mediaType/:mediaId', async (req, res) => {
  try {
    const profileId = req.session.activeProfileId;
    await db.run(
      'DELETE FROM watch_history WHERE profile_id = ? AND media_type = ? AND media_id = ?',
      profileId, req.params.mediaType, String(req.params.mediaId)
    );
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ---------------------------------------------------------------- PROFILE & PRIVACY (Settings)

const noStore = res => res.set('Cache-Control', 'private, no-store');
const privacyState = req => {
  const p = req.session.activeProfile;
  return {
    privateViewing: isPrivate(req),
    available: Boolean(p && !p.is_kids),
    profile: p ? { id: p.id, name: p.name, is_kids: Boolean(p.is_kids) } : null
  };
};

// Private viewing for the active profile in this sign-in only (D13)
router.get('/api/privacy', (req, res) => noStore(res).json(privacyState(req)));
router.post('/api/privacy', (req, res) => {
  if (typeof req.body?.privateViewing !== 'boolean') return res.status(400).json({ error: 'privateViewing must be true or false' });
  try {
    library.setPrivateViewing(req.session, req.session.user.id, req.session.activeProfile, req.body.privateViewing);
    noStore(res).json(privacyState(req));
  } catch (e) { refuse(res, e); }
});

// Viewing statistics of the active profile, read from its history (D06–D09). ?full=1 adds genres and series endings.
router.get('/api/profile/stats', async (req, res) => {
  try {
    noStore(res).json(await profileStats.viewingStats(req.session.activeProfileId, { lookups: req.query.full === '1' }));
  } catch (e) { refuse(res, e); }
});
router.get('/profile/stats', async (req, res, next) => {
  try {
    const stats = await profileStats.viewingStats(req.session.activeProfileId, { lookups: true });
    noStore(res).render('site/profile_stats', { title: 'Viewing statistics', stats, finishedShare: Math.round(profileStats.FINISHED * 100) });
  } catch (e) { next(e); }
});

// The Settings page itself is rendered by routes/site.js; this adds the short summary its Profile & privacy section shows
router.get('/settings', async (req, res, next) => {
  res.locals.profileSummary = null; // null: the section shows that it could not load
  res.locals.recommendationBasis = null;
  try {
    const [summary, basis] = await Promise.all([
      profileStats.viewingStats(req.session.activeProfileId, { lookups: false }),
      recommend.basis(req.session.activeProfileId)
    ]);
    res.locals.profileSummary = summary;
    res.locals.recommendationBasis = basis;
  } catch (e) { console.error('[settings] profile summary failed:', e.message); }
  next();
});

module.exports = router;
