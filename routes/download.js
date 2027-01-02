// The TV and Android phone apps, for everybody: no sign-in, because a TV's browser or the Downloader app opens these.
// The app files are on GitHub Releases. "latest" is always the newest TV app: phone releases are made with
// --latest=false. Both addresses below name one exact release, so that the checksum always belongs to the file the
// in-app updater downloads. For a new release, change the address, code, name, checksum and notes together.
const express = require('express');
const router = express.Router();

const DEFAULT_TV_APK = 'https://github.com/tricky2-coder/cinebase/releases/download/tv-v0.3.2/cinebase-tv.apk';
const DEFAULT_MOBILE_APK = 'https://github.com/tricky2-coder/cinebase/releases/download/phone-v0.2.1/cinebase-phone.apk';
const DEFAULT_TV_SHA256 = '114037bdc261135940103f3ed395e5d44977f0b0e0783b75fc65c04286167ed0';
const DEFAULT_MOBILE_SHA256 = '83af8bb09e121e6901e4c16108534c12af9a9745b00f62e97d047690c70e588a';
const DEFAULT_DOWNLOADER_CODE = '8913513'; // short number from go.aftvnews.com for /releases/latest/download/cinebase-tv.apk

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
      latestCode: positiveInt(process.env.TV_LATEST_CODE, 4),
      latestName: str(process.env.TV_LATEST_NAME, '0.3.2'),
      minSupportedCode: positiveInt(process.env.TV_MIN_CODE, 1),
      url: safeHttpUrl(process.env.TV_APK_URL, DEFAULT_TV_APK),
      sha256: cleanSha256(str(process.env.TV_APK_SHA256, DEFAULT_TV_SHA256)),
      downloaderCode,
      notes: str(process.env.TV_RELEASE_NOTES, 'The app can now update itself: it tells you when a new version is out and downloads it for you. You can also check in Settings. New Year fireworks from 31 December to 7 January.')
    },
    mobile: {
      latestCode: positiveInt(process.env.MOBILE_LATEST_CODE, 3),
      latestName: str(process.env.MOBILE_LATEST_NAME, '0.2.1'),
      minSupportedCode: positiveInt(process.env.MOBILE_MIN_CODE, 1),
      url: safeHttpUrl(process.env.MOBILE_APK_URL, DEFAULT_MOBILE_APK),
      sha256: cleanSha256(str(process.env.MOBILE_APK_SHA256, DEFAULT_MOBILE_SHA256)),
      downloaderCode,
      notes: str(process.env.MOBILE_RELEASE_NOTES, 'The app can now update itself: it tells you when a new version is out and downloads it for you. You can also check in Settings. New Year fireworks from 31 December to 7 January.')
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
