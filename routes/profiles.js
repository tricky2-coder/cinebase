const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../db');
const library = require('../services/library');
const people = require('../services/people');
const { pinLimiter } = require('../middleware/rate-limits');
const { requireUser, safeNext } = require('../middleware/auth');

const router = express.Router();
router.use(requireUser);

const { safeInternalHref, safeMediaUrl } = library;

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
    const profile = await library.verifyProfileSwitch({
      userId: req.session.user.id,
      currentProfile: req.session.activeProfile,
      targetId: req.params.id,
      pin: req.body?.pin,
      authProfileId: req.body?.authProfileId
    });
    req.session.activeProfileId = profile.id;
    req.session.activeProfile = profile;
    await new Promise((resolve, reject) => req.session.save(err => (err ? reject(err) : resolve())));
    res.json({ success: true, profile });
  } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message, ...e.extra });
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
    res.json(await library.listWatchlist(req.session.activeProfileId));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Check if a specific title is in the active profile's watchlist
router.get('/api/watchlist/status/:mediaType/:mediaId', async (req, res) => {
  try {
    res.json({ inWatchlist: await library.watchlistStatus(req.session.activeProfileId, req.params.mediaType, req.params.mediaId) });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Toggle: adds the title, or removes it when already saved
router.post('/api/watchlist', async (req, res) => {
  try {
    const item = library.cleanWatchlistItem(req.body);
    const saved = await library.toggleWatchlist(req.session.user.id, req.session.activeProfileId, item);
    res.json({ saved, inWatchlist: saved });
  } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message });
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
    await library.removeWatchlist(req.session.activeProfileId, req.params.mediaType, req.params.mediaId);
    res.json({ success: true, inWatchlist: false });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// FOLLOWED PEOPLE & RELEASE NOTIFICATIONS API (logic in services/people.js, shared with /api/v1)
router.get('/api/people/following', async (req, res) => {
  try {
    const profileId = req.session.activeProfileId;
    if (!profileId) return res.json([]);
    res.json(await people.listFollowing(profileId));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Toggle: follows, or unfollows when already following
router.post('/api/people/follow', async (req, res) => {
  try {
    const profileId = req.session.activeProfileId;
    if (!profileId || !req.session.user) return res.status(401).json({ error: 'Not authenticated' });
    const source = people.cleanSource(req.body.source);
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
    if (await people.getFollow(profileId, source, personId)) {
      await people.removeFollow(profileId, source, personId);
      return res.json({ followed: false });
    }
    await people.addFollow(profileId, req.session.user.id, { source, personId, name, photo, href, latestId, latestTitle, latestDate });
    res.json({ followed: true, notify_enabled: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.patch('/api/people/follow/:source/:personId/notify', async (req, res) => {
  try {
    const profileId = req.session.activeProfileId;
    const source = people.cleanSource(req.params.source);
    const personId = String(req.params.personId || '').trim();
    if (!profileId || !source || !/^\d+$/.test(personId)) return res.status(400).json({ error: 'Invalid request' });
    const enabled = Boolean(req.body.notify_enabled);
    if (!(await people.setNotify(profileId, source, personId, enabled))) return res.status(404).json({ error: 'Not following this person' });
    res.json({ notify_enabled: enabled });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.get('/api/notifications', async (req, res) => {
  try {
    const profileId = req.session.activeProfileId;
    if (!profileId || !req.session.user) return res.json({ unreadCount: 0, notifications: [] });
    if (req.query.sync === '1') {
      await people.syncNotificationsForProfile(profileId, req.session.user.id, false);
    }
    res.json(await people.listNotifications(profileId));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.post('/api/notifications/sync', async (req, res) => {
  try {
    const profileId = req.session.activeProfileId;
    if (!profileId || !req.session.user) return res.status(401).json({ error: 'Not authenticated' });
    const result = await people.syncNotificationsForProfile(profileId, req.session.user.id, Boolean(req.body?.force));
    res.json({ ...result, unreadCount: await people.unreadCount(profileId) });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.post('/api/notifications/read', async (req, res) => {
  try {
    const profileId = req.session.activeProfileId;
    if (!profileId) return res.status(401).json({ error: 'Not authenticated' });
    const unreadCount = await people.markRead(profileId, { all: Boolean(req.body?.all), id: req.body?.id || null });
    res.json({ success: true, unreadCount });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.delete('/api/notifications/:id', async (req, res) => {
  try {
    await people.deleteNotification(req.session.activeProfileId, req.params.id);
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// WATCH HISTORY API
router.get('/api/history', async (req, res) => {
  try {
    res.json(await library.listHistory(req.session.activeProfileId, 50));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Get watch progress for a specific title
router.get('/api/history/progress/:mediaType/:mediaId', async (req, res) => {
  try {
    res.json({ progress: await library.getProgress(req.session.activeProfileId, req.params.mediaType, req.params.mediaId) });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.post('/api/history', async (req, res) => {
  try {
    const profileId = req.session.activeProfileId;
    if (!profileId) return res.status(401).json({ error: 'No active profile' });
    await library.saveProgress(req.session.user.id, profileId, req.body);
    res.json({ success: true });
  } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message });
    res.status(500).json({ error: e.message });
  }
});

router.delete('/api/history/:mediaType/:mediaId', async (req, res) => {
  try {
    await library.removeHistory(req.session.activeProfileId, req.params.mediaType, req.params.mediaId);
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

module.exports = router;
