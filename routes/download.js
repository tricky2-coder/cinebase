// The TV and Android phone apps, for everybody: no sign-in, because a TV's browser or the Downloader app opens these.
// The app files are on GitHub Releases. "latest" is always the newest TV app: phone releases are made with
// --latest=false, and MOBILE_APK_URL names the newest one (tag-pinned so it does not collide with /releases/latest).
const express = require('express');
const router = express.Router();

const DEFAULT_TV_APK = 'https://github.com/tricky2-coder/cinebase/releases/latest/download/cinebase-tv.apk';
const DEFAULT_MOBILE_APK = 'https://github.com/tricky2-coder/cinebase/releases/download/phone-v0.2.0/cinebase-phone.apk';
const DEFAULT_DOWNLOADER_CODE = '8913513'; // short number from go.aftvnews.com for DEFAULT_TV_APK

const positiveInt = (value, fallback) => {
  const raw = String(value ?? '').trim();
  if (!/^\d+$/.test(raw)) return fallback;
  const n = Number.parseInt(raw, 10);
  return Number.isSafeInteger(n) && n > 0 ? n : fallback;
};

const str = (value, fallback) => {
  const s = String(value ?? '').trim();
  return s || fallback;
};

const safeHttpUrl = (value, fallback) => {
  const raw = String(value ?? '').trim();
  if (!raw) return fallback;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:' && parsed.hostname) return parsed.href;
  } catch {}
  return fallback;
};

const cleanSha256 = value => {
  const raw = String(value ?? '').trim().toLowerCase();
  return /^[0-9a-f]{64}$/.test(raw) ? raw : '';
};

function getAppVersions() {
  const downloaderCode = str(process.env.TV_DOWNLOADER_CODE, DEFAULT_DOWNLOADER_CODE);
  return {
    tv: {
      latestCode: positiveInt(process.env.TV_LATEST_CODE, 3),
      latestName: str(process.env.TV_LATEST_NAME, '0.3.1'),
      minSupportedCode: positiveInt(process.env.TV_MIN_CODE, 1),
      url: safeHttpUrl(process.env.TV_APK_URL, DEFAULT_TV_APK),
      sha256: cleanSha256(process.env.TV_APK_SHA256),
      downloaderCode,
      notes: str(process.env.TV_RELEASE_NOTES, 'Bug fixes, CineBase branding, and playback improvements.')
    },
    mobile: {
      latestCode: positiveInt(process.env.MOBILE_LATEST_CODE, 2),
      latestName: str(process.env.MOBILE_LATEST_NAME, '0.2.0'),
      minSupportedCode: positiveInt(process.env.MOBILE_MIN_CODE, 1),
      url: safeHttpUrl(process.env.MOBILE_APK_URL, DEFAULT_MOBILE_APK),
      sha256: cleanSha256(process.env.MOBILE_APK_SHA256),
      downloaderCode,
      notes: str(process.env.MOBILE_RELEASE_NOTES, 'Android phone release with full catalog, playback, and sync.')
    }
  };
}

router.get('/download', (req, res) => {
  const v = getAppVersions();
  res.render('download', {
    host: req.get('host'),
    apk: v.tv.url,
    phoneApk: v.mobile.url,
    code: v.tv.downloaderCode,
    tv: v.tv,
    mobile: v.mobile
  });
});

// Short enough to type with a remote
router.get('/download/tv', (req, res) => {
  res.set('Cache-Control', 'no-store').redirect(302, getAppVersions().tv.url);
});
router.get('/download/phone', (req, res) => {
  res.set('Cache-Control', 'no-store').redirect(302, getAppVersions().mobile.url);
});
router.get('/download/mobile', (req, res) => {
  res.set('Cache-Control', 'no-store').redirect(302, getAppVersions().mobile.url);
});

router.getAppVersions = getAppVersions;

module.exports = router;
