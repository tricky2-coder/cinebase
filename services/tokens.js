// App authentication for /api/v1: short-lived signed access tokens, rotating refresh tokens
// (stored hashed in api_tokens) and TV device pairing codes (device_auth_codes).
//
// Access token:  "v1.<base64url JSON payload>.<base64url HMAC-SHA256>"
//                payload { uid, pid, role, isKids, tid, exp }  (exp in epoch seconds, 15 min)
// Stream ticket: "s1.<payload>.<HMAC>"  — goes into video addresses: AVPlayer, AirPlay and picture in picture load
//                playlists and segments themselves and can't send an Authorization header. Good for the proxy only.
// Refresh token: "<api_tokens.id>.<32 random bytes base64url>"  — only its sha256 is stored.
const crypto = require('crypto');
const db = require('../db');

const ACCESS_TTL_SEC = 15 * 60;
const TICKET_TTL_SEC = 6 * 60 * 60;
const REFRESH_TTL_MS = 90 * 24 * 60 * 60 * 1000;
const DEVICE_CODE_TTL_MS = 10 * 60 * 1000;
const POLL_INTERVAL_SEC = 5;
// No 0/O, 1/I/L: codes are typed with a TV remote or read off a screen
const USER_CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

const SECRET = process.env.API_TOKEN_SECRET || process.env.SESSION_SECRET || (() => {
  console.warn('Warning: API_TOKEN_SECRET / SESSION_SECRET not set; app access tokens will stop working on restart.');
  return crypto.randomBytes(32).toString('hex');
})();

const b64url = buf => Buffer.from(buf).toString('base64url');
const sha256 = s => crypto.createHash('sha256').update(s).digest('hex');
const hmac = data => crypto.createHmac('sha256', SECRET).update(data).digest();
const randomToken = () => crypto.randomBytes(32).toString('base64url');

function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

// ---------------------------------------------------------------- ACCESS TOKENS

function signAccessToken({ userId, profileId, role, isKids, tokenId }) {
  const exp = Math.floor(Date.now() / 1000) + ACCESS_TTL_SEC;
  const payload = b64url(JSON.stringify({ uid: userId, pid: profileId || null, role, isKids: Boolean(isKids), tid: tokenId, exp }));
  const body = `v1.${payload}`;
  return { accessToken: `${body}.${b64url(hmac(body))}`, expiresIn: ACCESS_TTL_SEC };
}

// Returns the payload, or null if the token is malformed, forged or expired.
function verifyAccessToken(token) {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') return null;
  const body = `${parts[0]}.${parts[1]}`;
  if (!safeEqual(parts[2], b64url(hmac(body)))) return null;
  let payload;
  try { payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')); } catch { return null; }
  if (!payload || typeof payload.exp !== 'number' || payload.exp * 1000 <= Date.now()) return null;
  if (!Number.isInteger(payload.uid) || !Number.isInteger(payload.tid)) return null;
  return payload;
}

function signStreamTicket(userId) {
  const body = `s1.${b64url(JSON.stringify({ uid: userId, exp: Math.floor(Date.now() / 1000) + TICKET_TTL_SEC }))}`;
  return `${body}.${b64url(hmac(body))}`;
}
// Returns the user id, or null
function verifyStreamTicket(ticket) {
  const parts = typeof ticket === 'string' ? ticket.split('.') : [];
  if (parts.length !== 3 || parts[0] !== 's1' || !safeEqual(parts[2], b64url(hmac(`s1.${parts[1]}`)))) return null;
  try {
    const p = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    return Number.isInteger(p.uid) && p.exp * 1000 > Date.now() ? p.uid : null;
  } catch { return null; }
}

// ---------------------------------------------------------------- REFRESH TOKENS / SESSIONS

const cleanLabel = (v, max = 80) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

// Creates an api_tokens row for a newly signed-in device. Returns { tokenId, refreshToken }.
async function createTokenSession(userId, { deviceName, platform, profileId = null } = {}) {
  const secret = randomToken();
  const now = Date.now();
  const r = await db.run(
    `INSERT INTO api_tokens (user_id, active_profile_id, refresh_token_hash, device_name, platform, expires_at, last_used_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    userId, profileId, sha256(secret), cleanLabel(deviceName), cleanLabel(platform, 40), now + REFRESH_TTL_MS, now
  );
  return { tokenId: r.lastInsertRowid, refreshToken: `${r.lastInsertRowid}.${secret}` };
}

// A just-rotated refresh token still works for this long. Covers two parallel refreshes and a
// retry after the first response was lost on the network.
const REUSE_GRACE_MS = 30 * 1000;

const parseRefreshToken = t => {
  const m = typeof t === 'string' && t.match(/^(\d+)\.([A-Za-z0-9_-]{20,})$/);
  return m ? { id: Number(m[1]), hash: sha256(m[2]) } : null;
};

// Exchanges a refresh token for a new one (rotation). Returns the api_tokens row (with the new
// refreshToken attached) or null when invalid.
//  - current token            -> rotate
//  - previous token, < 30 s   -> rotate again (benign race / retry)
//  - previous token, older    -> revoke the device: that token was replayed, so it probably leaked
//  - anything else            -> null, nothing revoked (a guessed id with a wrong secret must not
//                                let strangers sign other people's devices out)
async function rotateRefreshToken(refreshToken) {
  const p = parseRefreshToken(refreshToken);
  if (!p) return null;
  const row = await db.get('SELECT * FROM api_tokens WHERE id = ?', p.id);
  if (!row || row.revoked_at || row.expires_at <= Date.now()) return null;
  const now = Date.now();
  const isCurrent = safeEqual(p.hash, row.refresh_token_hash);
  const isPrevious = !isCurrent && row.prev_refresh_token_hash && safeEqual(p.hash, row.prev_refresh_token_hash);
  if (!isCurrent && !isPrevious) return null;
  if (isPrevious && !(row.rotated_at && now - row.rotated_at <= REUSE_GRACE_MS)) {
    await revokeTokenSession(p.id);
    return null;
  }
  const secret = randomToken();
  // Compare-and-swap against the hash we read, so two concurrent refreshes can't both succeed.
  // runOnce: never auto-retried, a retry after a silent commit would match 0 rows.
  const upd = await db.runOnce(
    `UPDATE api_tokens SET prev_refresh_token_hash = refresh_token_hash, refresh_token_hash = ?, rotated_at = ?, expires_at = ?, last_used_at = ?
     WHERE id = ? AND refresh_token_hash = ? AND revoked_at IS NULL`,
    sha256(secret), now, now + REFRESH_TTL_MS, now, p.id, row.refresh_token_hash
  );
  if (!upd.changes) return null;
  return { ...row, refreshToken: `${p.id}.${secret}` };
}

// Logout with only a refresh token (the access token may have expired while the TV sat idle)
async function revokeByRefreshToken(refreshToken) {
  const p = parseRefreshToken(refreshToken);
  if (!p) return false;
  const row = await db.get('SELECT id, refresh_token_hash, prev_refresh_token_hash FROM api_tokens WHERE id = ? AND revoked_at IS NULL', p.id);
  if (!row) return false;
  if (!safeEqual(p.hash, row.refresh_token_hash) && !(row.prev_refresh_token_hash && safeEqual(p.hash, row.prev_refresh_token_hash))) return false;
  await revokeTokenSession(p.id);
  return true;
}

// Password reset / role change: sign every app device of the account out
const revokeAllForUser = userId => db.run('UPDATE api_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL', Date.now(), userId);

const revokeTokenSession = id => db.run('UPDATE api_tokens SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL', Date.now(), id);
const setTokenProfile = (id, profileId) => db.run('UPDATE api_tokens SET active_profile_id = ?, last_used_at = ? WHERE id = ?', profileId, Date.now(), id);
const getTokenSession = id => db.get('SELECT * FROM api_tokens WHERE id = ?', id);

// ---------------------------------------------------------------- DEVICE PAIRING

function newUserCode() {
  return Array.from({ length: 6 }, () => USER_CODE_ALPHABET[crypto.randomInt(USER_CODE_ALPHABET.length)]).join('');
}
// "k7m-9xp " -> "K7M9XP"; returns null if it can't be a code
function normalizeUserCode(input) {
  const s = String(input || '').toUpperCase().replace(/[\s-]/g, '');
  return s.length === 6 && [...s].every(c => USER_CODE_ALPHABET.includes(c)) ? s : null;
}
const formatUserCode = c => `${c.slice(0, 3)}-${c.slice(3)}`;

async function createDeviceCode({ deviceName, platform } = {}) {
  // Housekeeping: drop codes that expired over a day ago
  db.run('DELETE FROM device_auth_codes WHERE expires_at < ?', Date.now() - 24 * 60 * 60 * 1000).catch(() => {});
  const deviceCode = randomToken();
  const expiresAt = Date.now() + DEVICE_CODE_TTL_MS;
  for (let attempt = 0; attempt < 5; attempt++) {
    const userCode = newUserCode();
    const clash = await db.get("SELECT id FROM device_auth_codes WHERE user_code = ? AND status IN ('pending','approved') AND expires_at > ?", userCode, Date.now());
    if (clash) continue;
    await db.run(
      'INSERT INTO device_auth_codes (device_code_hash, user_code, device_name, platform, expires_at) VALUES (?, ?, ?, ?, ?)',
      sha256(deviceCode), userCode, cleanLabel(deviceName), cleanLabel(platform, 40), expiresAt
    );
    return { deviceCode, userCode, expiresIn: DEVICE_CODE_TTL_MS / 1000, interval: POLL_INTERVAL_SEC };
  }
  throw new Error('Could not allocate a pairing code');
}

// Looks up a live (pending, unexpired) code typed on the /pair page
function findPendingUserCode(userCode) {
  return db.get("SELECT * FROM device_auth_codes WHERE user_code = ? AND status = 'pending' AND expires_at > ? ORDER BY id DESC LIMIT 1", userCode, Date.now());
}

async function decideUserCode(id, userId, approve) {
  const status = approve ? 'approved' : 'denied';
  const r = await db.runOnce(
    "UPDATE device_auth_codes SET status = ?, user_id = ? WHERE id = ? AND status = 'pending' AND expires_at > ?",
    status, userId, id, Date.now()
  );
  if (r.changes > 0) return true;
  // Double-submitted form: report success if this same user already made this same decision
  const row = await db.get('SELECT status, user_id FROM device_auth_codes WHERE id = ?', id);
  return Boolean(row && row.status === status && row.user_id === userId);
}

// Device polling. Returns { status: 'pending' | 'slow_down' | 'expired' | 'denied' | 'invalid' }
// or { status: 'approved', userId, deviceName, platform } exactly once (the code is then consumed).
async function pollDeviceCode(deviceCode) {
  if (typeof deviceCode !== 'string' || !deviceCode) return { status: 'invalid' };
  const row = await db.get('SELECT * FROM device_auth_codes WHERE device_code_hash = ?', sha256(deviceCode));
  if (!row || row.status === 'consumed') return { status: 'invalid' };
  const now = Date.now();
  if (row.expires_at <= now) return { status: 'expired' };
  if (row.status === 'denied') return { status: 'denied' };
  if (row.status === 'pending') {
    const tooSoon = row.last_polled_at && now - row.last_polled_at < (POLL_INTERVAL_SEC * 1000) - 500;
    await db.run('UPDATE device_auth_codes SET last_polled_at = ? WHERE id = ?', now, row.id);
    return { status: tooSoon ? 'slow_down' : 'pending' };
  }
  // approved -> consume atomically so a replayed poll can't mint a second session
  const r = await db.runOnce("UPDATE device_auth_codes SET status = 'consumed' WHERE id = ? AND status = 'approved'", row.id);
  if (!r.changes) return { status: 'invalid' };
  return { status: 'approved', userId: row.user_id, deviceName: row.device_name, platform: row.platform };
}

module.exports = {
  ACCESS_TTL_SEC, POLL_INTERVAL_SEC,
  signAccessToken, verifyAccessToken, signStreamTicket, verifyStreamTicket,
  createTokenSession, rotateRefreshToken, revokeByRefreshToken, revokeAllForUser, revokeTokenSession, setTokenProfile, getTokenSession,
  normalizeUserCode, formatUserCode, createDeviceCode, findPendingUserCode, decideUserCode, pollDeviceCode
};
