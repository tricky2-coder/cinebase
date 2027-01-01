// The TV and Android phone apps, for everybody: no sign-in, because a TV's browser or the Downloader app opens these.
// The app files are on GitHub Releases. "latest" is always the newest TV app: phone releases are made with
// --latest=false, and PHONE_APK names the newest one.
const express = require('express');
const router = express.Router();

const TV_APK = 'https://github.com/tricky2-coder/cinebase/releases/latest/download/cinebase-tv.apk';
const PHONE_APK = 'https://github.com/tricky2-coder/cinebase/releases/download/phone-v0.2.0/cinebase-phone.apk';
const DOWNLOADER_CODE = '8913513'; // short number from go.aftvnews.com for TV_APK

router.get('/download', (req, res) => {
  res.render('download', { host: req.get('host'), apk: TV_APK, phoneApk: PHONE_APK, code: DOWNLOADER_CODE });
});
// Short enough to type with a remote
router.get('/download/tv', (req, res) => res.redirect(302, TV_APK));
router.get('/download/phone', (req, res) => res.redirect(302, PHONE_APK));

module.exports = router;
