// A short id that changes whenever the site's CSS or JS changes, added to asset links as ?v=…
// so browsers can keep files forever and still pick up a new release at once.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function fromFiles() {
  const hash = crypto.createHash('sha1');
  for (const dir of ['css', 'js']) {
    const full = path.join(__dirname, '..', 'public', dir);
    for (const f of fs.readdirSync(full).sort()) hash.update(fs.readFileSync(path.join(full, f)));
  }
  return hash.digest('hex').slice(0, 8);
}

function version() {
  if (process.env.VERCEL_GIT_COMMIT_SHA) return process.env.VERCEL_GIT_COMMIT_SHA.slice(0, 8);
  try { return fromFiles(); } catch { return Date.now().toString(36); }
}

module.exports = version();
