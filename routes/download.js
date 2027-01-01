// The TV app, for everybody: no sign-in, because a TV's browser or the Downloader app opens these.
// The app file itself is on GitHub Releases; "latest" always gives the newest one.
const express = require('express');
const router = express.Router();

const TV_APK = 'https://github.com/tricky2-coder/cinebase/releases/latest/download/cinebase-tv.apk';
const DOWNLOADER_CODE = ''; // short number from go.aftvnews.com for TV_APK; shown once it is filled in

router.get('/download', (req, res) => {
  res.render('download', { host: req.get('host'), apk: TV_APK, code: DOWNLOADER_CODE });
});
// Short enough to type with a remote
router.get('/download/tv', (req, res) => res.redirect(302, TV_APK));

module.exports = router;
