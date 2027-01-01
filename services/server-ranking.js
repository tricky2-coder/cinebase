// Tiers of servers and sources on the server: the shared rules (public/js/server-tiers.js) fed with what this
// instance saw (provider-health.js, gone at each restart), what viewers reported (kept, fading by half each day)
// and tiers an admin pinned. Reports and pins live in app_settings, so there is no new table.
// A report can't kill a server for good: counts fade, and only an admin's pin is permanent.
const tiers = require('../public/js/server-tiers');
const health = require('./provider-health');
const appSettings = require('./app-settings');

const OVERRIDES_KEY = 'provider_tier_overrides';
const REPORTS_KEY = 'provider_reports';
const MAX_IDS = 200;
const RELOAD_MS = 15 * 1000;
const SAVE_EVERY_MS = 60 * 1000; // viewers' results are saved with the next one after a minute, a report at once

let overrides = {};
let reports = new Map();
let loadedAt = 0;
let loading = null;
let dirty = false;
let savedAt = 0;

const parse = text => {
  try {
    const value = JSON.parse(text || '{}');
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch { return {}; }
};

// Pins and reports from the database, at most every 15 seconds (app-settings caches them too)
async function load() {
  if (Date.now() - loadedAt < RELOAD_MS) return;
  loading ||= appSettings.all().then(all => {
    overrides = Object.fromEntries(Object.entries(parse(all[OVERRIDES_KEY]))
      .filter(([id, tier]) => tiers.normalize(id) === id && Object.hasOwn(tiers.RANK, tier)));
    if (!dirty) { // what this instance counted and has not saved yet is newer
      reports = new Map(Object.entries(parse(all[REPORTS_KEY]))
        .filter(([id, e]) => tiers.normalize(id) === id && e && typeof e === 'object')
        .slice(0, MAX_IDS));
    }
    loadedAt = Date.now();
  }).catch(err => console.error('Server ranking load failed:', err.message)).finally(() => { loading = null; });
  return loading;
}

function statsOf(id) {
  const own = tiers.normalize(id) === 'artplayer' ? health.statsOf('kari-api') : health.statsOf(id);
  return tiers.addStats(own || {}, tiers.faded(reports.get(id)));
}

// Sync: uses what load() last read. Unknown ids are "working".
function classify(rawId) {
  const id = tiers.normalize(rawId);
  if (!id) return null;
  return tiers.classify(id, statsOf(id), overrides[id]);
}
const tierOf = rawId => classify(rawId)?.tier || 'working';
// Counts and pins for the given servers, for the player page (data-server-stats). Keyed by the ids given.
function statsFor(rawIds) {
  const out = {};
  for (const raw of rawIds) {
    const id = tiers.normalize(raw);
    if (!id) continue;
    const s = statsOf(id);
    const entry = { ok: Math.round(s.ok * 10) / 10, fail: Math.round(s.fail * 10) / 10, ewmaMs: s.ewmaMs || 0, coolingDownSec: s.coolingDownSec || 0 };
    if (overrides[id]) entry.pin = overrides[id];
    out[raw] = entry;
  }
  return out;
}
// For sorting sources: 0 for reliable and working, 1 unreliable, 2 not working. Language and quality still
// decide among good sources (handoff.md 4a), this only moves the bad ones down.
const badness = rawId => Math.max(0, (tiers.RANK[tierOf(rawId)] ?? 1) - 1);

async function save() {
  dirty = false;
  savedAt = Date.now();
  const now = Date.now();
  const out = {};
  for (const [id, entry] of reports) {
    const f = tiers.faded(entry, now);
    if (f.ok + f.fail < 0.05) continue; // faded away
    out[id] = { ok: Math.round(f.ok * 100) / 100, fail: Math.round(f.fail * 100) / 100, ewmaMs: Math.round(f.ewmaMs || 0), at: now };
  }
  try { await appSettings.set(REPORTS_KEY, JSON.stringify(out)); } catch (err) {
    dirty = true;
    console.error('Server ranking save failed:', err.message);
  }
}

// One person counts once per server and outcome every half hour, however often they press or retry
const lastFrom = new Map();
const PER_PERSON_MS = 30 * 60 * 1000;
function firstInWhile(who, id, outcome) {
  if (!who) return true;
  const key = `${who}|${id}|${outcome}`, now = Date.now();
  if (now - (lastFrom.get(key) || 0) < PER_PERSON_MS) return false;
  lastFrom.set(key, now);
  if (lastFrom.size > 5000) lastFrom.delete(lastFrom.keys().next().value);
  return true;
}

// outcome: 'ok' (it played), 'fail' (it did not), 'report' (a viewer pressed Report). who: the account or address.
async function report(rawId, outcome, ms = 0, who = '') {
  const id = tiers.normalize(rawId);
  if (!id || !['ok', 'fail', 'report'].includes(outcome)) return null;
  await load();
  if (!firstInWhile(who, id, outcome)) return classify(id);
  reports.set(id, tiers.record(reports.get(id), outcome, Math.max(0, Math.min(120000, Number(ms) || 0)), Date.now(), 1));
  if (reports.size > MAX_IDS) {
    const oldest = [...reports].sort((a, b) => (a[1].at || 0) - (b[1].at || 0))[0][0];
    reports.delete(oldest);
  }
  dirty = true;
  // Serverless instances may stop after the answer, so save while answering rather than on a timer
  if (outcome === 'report' || Date.now() - savedAt > SAVE_EVERY_MS) await save();
  return classify(id);
}

async function setOverride(rawId, tier) {
  const id = tiers.normalize(rawId);
  if (!id) throw Object.assign(new Error('Unknown server'), { status: 400 });
  if (tier !== 'auto' && !Object.hasOwn(tiers.RANK, tier)) throw Object.assign(new Error('Unknown tier'), { status: 400 });
  loadedAt = 0;
  await load();
  if (tier === 'auto') delete overrides[id];
  else overrides[id] = tier;
  await appSettings.set(OVERRIDES_KEY, JSON.stringify(overrides));
  return classify(id);
}

// Forget viewers' reports and this instance's counts; with { overrides: true } the admins' pins as well
async function reset({ overrides: andPins = false } = {}) {
  reports.clear();
  dirty = false;
  health.reset();
  await appSettings.set(REPORTS_KEY, '{}');
  if (andPins) {
    overrides = {};
    await appSettings.set(OVERRIDES_KEY, '{}');
  }
}

// Everything known, best first: the catalogue, the given ids (e.g. the mirrors), pinned, reported and asked ones
function catalog(extraIds = []) {
  const ids = new Set([
    ...Object.keys(tiers.BASELINE), ...extraIds, ...Object.keys(overrides), ...reports.keys(),
    ...health.ids().filter(id => id !== 'kari-api')
  ].map(tiers.normalize).filter(Boolean));
  return [...ids].map(classify).sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));
}

module.exports = { load, classify, tierOf, badness, statsFor, report, setOverride, reset, catalog, OVERRIDES_KEY, REPORTS_KEY };
