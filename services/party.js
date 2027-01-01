// Watch parties: people who open the same invite link stay on the same moment of a title.
//
// The hosting has no lasting connections, so a party is one row that every viewer reads every couple of
// seconds (routes/party.js). `pos` was right at the time `at`; while playing, the position now is
// pos + (now - at). `at` is empty while the party waits for people's players to load an episode.
const crypto = require('crypto');
const db = require('../db');

const CODE_RE = /^[a-z2-9]{10}$/;
const PATH_RE = /^\/(m|tv|a|t)\/\d{1,12}$/;
const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789';
const SEEN_MS = 45 * 1000;         // not heard from for this long: gone
const FRESH_MS = 12 * 1000;        // how often a viewer’s presence is written down
const WAIT_MS = 12 * 1000;         // longest wait for slow players once somebody can start
const KEEP_MS = 24 * 3600 * 1000;  // unused parties are cleared after a day
const MAX_PEOPLE = 20;
const MAX_POS = 100 * 3600;

const fail = (status, message) => Object.assign(new Error(message), { status });
const newCode = () => Array.from({ length: 10 }, () => LETTERS[crypto.randomInt(LETTERS.length)]).join('');
const whole = v => (Number.isInteger(v) && v >= 0 && v < 100000 ? v : 0);
const seconds = v => (Number.isFinite(v) ? Math.min(Math.max(v, 0), MAX_POS) : 0);

const find = async code => (CODE_RE.test(String(code)) ? (await db.get('SELECT * FROM parties WHERE code = ?', code)) || null : null);
const people = (code, now = Date.now()) =>
  db.all('SELECT id, profile_id, name, avatar, follow, ready, seen FROM party_members WHERE code = ? AND seen > ? ORDER BY joined, id', code, now - SEEN_MS);

async function create(profile, { path, s, e, pos, playing }) {
  if (!PATH_RE.test(String(path))) throw fail(400, 'Open a title first.');
  const now = Date.now(), code = newCode();
  await db.run('DELETE FROM party_members WHERE code IN (SELECT code FROM parties WHERE used < ?)', now - KEEP_MS);
  await db.run('DELETE FROM parties WHERE used < ?', now - KEEP_MS);
  // Starts waiting: the clock runs once the first player has loaded
  await db.run(`INSERT INTO parties (code, path, host_id, host, season, episode, pos, playing, at, changed, used)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
  code, path, profile.id, profile.name, whole(s), whole(e), seconds(pos), playing === false ? 0 : 1, now, now);
  return code;
}

// What a viewer needs to follow along
function view(p, members, me, now) {
  const waiting = Boolean(p.playing && p.at == null);
  return {
    rev: p.rev, s: p.season, e: p.episode,
    pos: Math.round((p.pos + (p.playing && !waiting ? Math.max(0, now - p.at) / 1000 : 0)) * 100) / 100,
    playing: Boolean(p.playing), waiting,
    act: p.act, by: p.by_id, name: p.by_name,
    host: p.host, mine: p.host_id === me.profile.id,
    people: members.map(m => ({ id: m.id, name: m.name, avatar: m.avatar, follow: Boolean(m.follow), ready: m.ready === p.rev }))
  };
}

// One viewer checking in: takes what they did (if anything), notes that they are here, answers with the party
async function sync(code, profile, body) {
  const now = Date.now();
  const id = String(body.id || '');
  if (!/^[\w-]{8,40}$/.test(id)) throw fail(400, 'That request could not be read.');
  let [p, members] = await Promise.all([find(code), people(code, now)]);
  if (!p) throw fail(404, 'This watch party has ended.');
  const known = members.find(m => m.id === id);
  if (known && known.profile_id !== profile.id) throw fail(403, 'Please reload the page.');
  if (!known && members.length >= MAX_PEOPLE) throw fail(409, `This watch party is full (${MAX_PEOPLE} people).`);

  // 1. Play, pause, a jump or another episode. The action carries the whole state, so the last one wins.
  const act = body.act && ['play', 'pause', 'seek', 'episode'].includes(body.act.type) ? body.act : null;
  if (act) {
    const s = whole(act.s), e = whole(act.e), same = s === p.season && e === p.episode;
    // Two players that reach the end together both ask for the next episode; and a pause in the old episode means nothing in the new one
    if (act.type === 'episode' ? !same : same) {
      const playing = act.playing ? 1 : 0;
      const other = act.type === 'episode';
      await db.run(`UPDATE parties SET season = ?, episode = ?, pos = ?, playing = ?, at = ?, act = ?, by_id = ?, by_name = ?, changed = ?, used = ?, rev = rev + 1
        WHERE code = ? AND (season = ? AND episode = ?) = ?`,
      s, e, other ? 0 : seconds(act.pos), playing, other ? null : now, act.type, id, profile.name, now, now, code, s, e, other ? 0 : 1);
      p = await find(code);
      if (!p) throw fail(404, 'This watch party has ended.');
    }
  }

  // 2. Presence. Written only when something changed or it is getting old: this runs every two seconds for everybody.
  const follow = body.follow ? 1 : 0;
  const ready = body.ready === p.rev ? p.rev : -1;
  const row = { id, profile_id: profile.id, name: profile.name, avatar: profile.avatar || '', follow, ready };
  const stale = !known || known.follow !== follow || known.ready !== ready || known.name !== row.name || known.avatar !== row.avatar;
  if (stale || now - known.seen > FRESH_MS) {
    await db.run(`INSERT INTO party_members (code, id, profile_id, name, avatar, follow, ready, joined, seen) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(code, id) DO UPDATE SET name = excluded.name, avatar = excluded.avatar, follow = excluded.follow, ready = excluded.ready, seen = excluded.seen`,
    code, id, row.profile_id, row.name, row.avatar, follow, ready, now, now);
    if (!stale) await db.run('UPDATE parties SET used = ? WHERE code = ?', now, code);
  }
  members = known ? members.map(m => (m.id === id ? row : m)) : [...members, row];

  // 3. Everybody has the episode ready, or the wait has been long enough: start the clock
  if (p.playing && p.at == null) {
    const following = members.filter(m => m.follow), up = following.filter(m => m.ready === p.rev).length;
    if (up && (up === following.length || now - p.changed > WAIT_MS)) {
      await db.run('UPDATE parties SET at = ? WHERE code = ? AND rev = ? AND at IS NULL', now, code, p.rev);
      p = (await find(code)) || p;
    }
  }
  return view(p, members, { profile }, now);
}

const leave = (code, id, profile) => db.run('DELETE FROM party_members WHERE code = ? AND id = ? AND profile_id = ?', String(code), String(id || ''), profile.id);

async function end(code, profile) {
  const p = await find(code);
  if (!p) return;
  if (p.host_id !== profile.id) throw fail(403, 'Only the person who started the party can end it.');
  await db.run('DELETE FROM party_members WHERE code = ?', code);
  await db.run('DELETE FROM parties WHERE code = ?', code);
}

module.exports = { create, find, people, sync, leave, end, fail };
