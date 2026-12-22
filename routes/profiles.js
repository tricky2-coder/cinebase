const express = require('express');
const bcrypt = require('bcryptjs');
const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const db = require('../db');
const tmdb = require('../services/tmdb');
const anilist = require('../services/anilist');
const { requireUser, safeNext } = require('../middleware/auth');

const router = express.Router();
router.use(requireUser);

const safeInternalHref = v => (typeof v === 'string' && /^\/(?![\/\\])/.test(v.trim()) ? v.trim() : null);
const safeMediaUrl = v => {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  if (!s) return null;
  return (/^https?:\/\//i.test(s) || /^\/(?![\/\\])/.test(s)) ? s : null;
};

const pinLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 15,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: req => String(req.session?.user?.id || ipKeyGenerator(req.ip)),
  handler: (req, res) => res.status(429).json({ error: 'Too many incorrect PIN attempts. Try again in 10 minutes.' })
});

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
    if (req.session.activeProfile && req.session.activeProfile.is_kids) {
      return res.status(403).json({ error: 'Kids profiles cannot manage or create profiles.' });
    }
    const name = (req.body.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Name is required' });
    const validPaths = AVATAR_PRESETS.map(p => p.path);
    const avatar = validPaths.includes(req.body.avatar) ? req.body.avatar : AVATAR_PRESETS[1].path; // default blue classic icon
    const isKids = req.body.is_kids ? 1 : 0;

    let pin = null;
    if (req.body.pin && /^\d{4}$/.test(String(req.body.pin).trim())) {
      pin = bcrypt.hashSync(String(req.body.pin).trim(), 10);
    }
    
    // Check limit (e.g. max 6 profiles)
    const count = (await db.get('SELECT COUNT(*) as c FROM profiles WHERE user_id = ?', req.session.user.id)).c;
    if (count >= 6) return res.status(400).json({ error: 'Maximum 6 profiles allowed' });

    // If creating a kids profile, require at least one locked adult profile
    if (isKids) {
      const hasLockedAdult = await db.get(
        'SELECT id FROM profiles WHERE user_id = ? AND is_kids = 0 AND pin IS NOT NULL LIMIT 1',
        req.session.user.id
      );
      if (!hasLockedAdult) {
        return res.status(400).json({ error: 'An adult profile must have a PIN lock first before creating a Kids profile.' });
      }
    }

    const r = await db.run(
      'INSERT INTO profiles (user_id, name, avatar, is_kids, pin) VALUES (?, ?, ?, ?, ?)',
      req.session.user.id, name, avatar, isKids, pin
    );
    const newProfile = { id: r.lastInsertRowid, user_id: req.session.user.id, name, avatar, is_kids: isKids, has_pin: Boolean(pin) };
    res.status(201).json(newProfile);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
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
    if (req.session.activeProfile && req.session.activeProfile.is_kids) {
      return res.status(403).json({ error: 'Kids profiles cannot manage or edit profiles.' });
    }
    const name = (req.body.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Name is required' });
    const avatar = req.body.avatar || AVATAR_PRESETS[0].path;
    const isKids = req.body.is_kids ? 1 : 0;
    const current = await db.get('SELECT * FROM profiles WHERE id = ? AND user_id = ?', req.params.id, req.session.user.id);
    if (!current) return res.status(404).json({ error: 'Profile not found' });

    // If enabling a kids profile, require at least one locked adult profile
    if (isKids) {
      const hasLockedAdult = await db.get(
        'SELECT id FROM profiles WHERE user_id = ? AND id != ? AND is_kids = 0 AND pin IS NOT NULL LIMIT 1',
        req.session.user.id, req.params.id
      );
      if (!hasLockedAdult) {
        return res.status(400).json({ error: 'An adult profile must have a PIN lock first before enabling a Kids profile.' });
      }
    }

    let pin = current.pin;
    const wantsToRemovePin = (req.body.remove_pin === true || req.body.remove_pin === 'true' || req.body.lock_pin === false);
    const wantsToSetNewPin = (req.body.pin && /^\d{4}$/.test(String(req.body.pin).trim()));

    // If profile already has a PIN, changing or removing it is strictly restricted:
    // 1. Only the profile itself (when active) can change or remove its PIN
    // 2. Must provide the correct current (old) PIN
    if (current.pin && (wantsToRemovePin || wantsToSetNewPin)) {
      if (Number(req.session.activeProfileId) !== current.id) {
        return res.status(403).json({
          error: 'Only this profile can change or turn off its PIN lock. Please switch to this profile first.'
        });
      }

      const oldPin = (req.body.old_pin || '').toString().trim();
      if (!oldPin) {
        return res.status(400).json({ error: 'Current PIN is required to change or turn off the PIN lock.' });
      }
      const match = bcrypt.compareSync(oldPin, current.pin);
      if (!match) {
        return res.status(401).json({ error: 'Incorrect current PIN. Please enter your existing PIN.' });
      }
    }

    if (wantsToRemovePin) {
      pin = null;
    } else if (wantsToSetNewPin) {
      pin = bcrypt.hashSync(String(req.body.pin).trim(), 10);
    }

    // If this profile was a locked adult, check if changes would leave kids profile unprotected
    const willBeLockedAdult = (!isKids && Boolean(pin));
    if (current.pin && !current.is_kids && !willBeLockedAdult) {
      const hasKids = await db.get('SELECT id FROM profiles WHERE user_id = ? AND is_kids = 1 LIMIT 1', req.session.user.id);
      if (hasKids) {
        const otherLockedAdult = await db.get(
          'SELECT id FROM profiles WHERE user_id = ? AND id != ? AND is_kids = 0 AND pin IS NOT NULL LIMIT 1',
          req.session.user.id, req.params.id
        );
        if (!otherLockedAdult) {
          return res.status(400).json({ error: 'Cannot remove PIN lock: at least one adult profile must remain locked with a PIN while a Kids profile exists.' });
        }
      }
    }

    await db.run(
      'UPDATE profiles SET name = ?, avatar = ?, is_kids = ?, pin = ? WHERE id = ? AND user_id = ?',
      name, avatar, isKids, pin, req.params.id, req.session.user.id
    );
    const updated = await db.get('SELECT id, user_id, name, avatar, is_kids, (pin IS NOT NULL) AS has_pin, created_at FROM profiles WHERE id = ? AND user_id = ?', req.params.id, req.session.user.id);
    if (req.session.activeProfileId === Number(req.params.id)) {
      req.session.activeProfile = updated;
    }
    res.json(updated);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Delete profile
router.delete('/api/profiles/:id', async (req, res) => {
  try {
    if (req.session.activeProfile && req.session.activeProfile.is_kids) {
      return res.status(403).json({ error: 'Kids profiles cannot delete profiles.' });
    }
    const count = (await db.get('SELECT COUNT(*) as c FROM profiles WHERE user_id = ?', req.session.user.id)).c;
    if (count <= 1) return res.status(400).json({ error: 'Cannot delete the only profile' });

    const current = await db.get('SELECT * FROM profiles WHERE id = ? AND user_id = ?', req.params.id, req.session.user.id);
    if (!current) return res.status(404).json({ error: 'Profile not found' });

    if (current.pin && Number(req.session.activeProfileId) !== current.id) {
      return res.status(403).json({ error: 'Only this profile can delete itself when locked with a PIN. Please switch to this profile first.' });
    }

    if (current.pin && !current.is_kids) {
      const hasKids = await db.get('SELECT id FROM profiles WHERE user_id = ? AND is_kids = 1 LIMIT 1', req.session.user.id);
      if (hasKids) {
        const otherLockedAdult = await db.get(
          'SELECT id FROM profiles WHERE user_id = ? AND id != ? AND is_kids = 0 AND pin IS NOT NULL LIMIT 1',
          req.session.user.id, req.params.id
        );
        if (!otherLockedAdult) {
          return res.status(400).json({ error: 'Cannot delete this profile: at least one locked adult profile is required while a Kids profile exists.' });
        }
      }
    }

    await db.run('DELETE FROM profiles WHERE id = ? AND user_id = ?', req.params.id, req.session.user.id);
    if (req.session.activeProfileId === Number(req.params.id)) {
      const first = await db.get('SELECT * FROM profiles WHERE user_id = ? ORDER BY id ASC LIMIT 1', req.session.user.id);
      req.session.activeProfileId = first.id;
      req.session.activeProfile = first;
    }
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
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

router.post('/api/history', async (req, res) => {
  try {
    const profileId = req.session.activeProfileId;
    if (!profileId) return res.status(401).json({ error: 'No active profile' });
    const { media_type, media_id, title, poster_url, href, season, episode, progress_seconds, duration_seconds } = req.body;
    const cleanHref = safeInternalHref(href);
    const cleanPoster = safeMediaUrl(poster_url) || '';
    if (!media_type || !media_id || !title || !cleanHref) {
      return res.status(400).json({ error: 'Missing or invalid media fields' });
    }
    const exists = await db.get(
      'SELECT id FROM watch_history WHERE profile_id = ? AND media_type = ? AND media_id = ?',
      profileId, media_type, String(media_id)
    );
    if (exists) {
      await db.run(
        `UPDATE watch_history SET title = ?, poster_url = ?, href = ?, season = ?, episode = ?, progress_seconds = ?, duration_seconds = ?, updated_at = datetime('now')
         WHERE id = ?`,
        String(title).slice(0, 240), cleanPoster, cleanHref, season || null, episode || null, progress_seconds || 0, duration_seconds || 0, exists.id
      );
    } else {
      await db.run(
        `INSERT INTO watch_history (profile_id, user_id, media_type, media_id, title, poster_url, href, season, episode, progress_seconds, duration_seconds)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        profileId, req.session.user.id, media_type, String(media_id), String(title).slice(0, 240), cleanPoster, cleanHref, season || null, episode || null, progress_seconds || 0, duration_seconds || 0
      );
    }
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

const HISTORY_COLS = 'media_type, media_id, title, poster_url, href, season, episode, progress_seconds, duration_seconds, updated_at';

// Takes one title (?href=/tv/123) or everything (?all=1) off Continue Watching.
// Answers with what was removed, which is what /restore needs to undo it.
router.delete('/api/history', async (req, res) => {
  try {
    const profileId = req.session.activeProfileId;
    const href = safeInternalHref(req.query.href);
    if (!profileId || (!href && req.query.all !== '1')) return res.status(400).json({ error: 'Nothing to remove' });
    const where = `profile_id = ?${href ? ' AND href = ?' : ''}`, args = href ? [profileId, href] : [profileId];
    const removed = await db.all(`SELECT ${HISTORY_COLS} FROM watch_history WHERE ${where}`, ...args);
    await db.run(`DELETE FROM watch_history WHERE ${where}`, ...args);
    res.json({ removed });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.post('/api/history/restore', async (req, res) => {
  try {
    const profileId = req.session.activeProfileId;
    if (!profileId) return res.status(401).json({ error: 'No active profile' });
    const num = v => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : 0);
    const items = (Array.isArray(req.body.items) ? req.body.items : []).slice(0, 500).filter(i =>
      i && /^[a-z]{1,10}$/.test(i.media_type) && /^[\w-]{1,40}$/.test(i.media_id) && i.title && safeInternalHref(i.href) && /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(i.updated_at));
    await db.transaction(async tx => {
      for (const i of items) {
        await tx.run(
          `INSERT INTO watch_history (profile_id, user_id, ${HISTORY_COLS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(profile_id, media_type, media_id) DO NOTHING`,
          profileId, req.session.user.id, i.media_type, String(i.media_id), String(i.title).slice(0, 240), safeMediaUrl(i.poster_url) || '', safeInternalHref(i.href),
          num(i.season) || null, num(i.episode) || null, num(i.progress_seconds), num(i.duration_seconds), i.updated_at
        );
      }
    });
    res.json({ restored: items.length });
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

module.exports = router;
