// Per-provider health tracking & circuit breaker (inspired by Kari's internal/provider/health.go).
// Tracks EWMA latency, success/failure counts, and applies exponential cooldowns to failing servers.

const MAX_PROVIDERS = 100;
const BASE_COOLDOWN_MS = 30 * 1000;
const MAX_COOLDOWN_MS = 5 * 60 * 1000;
const FAIL_THRESHOLD = 2;

const stats = new Map();

function ensure(id) {
  const key = String(id || 'unknown');
  let entry = stats.get(key);
  if (!entry) {
    entry = {
      id: key,
      successes: 0,
      failures: 0,
      consecutiveFailures: 0,
      ewmaLatencyMs: 0,
      lastSuccessAt: 0,
      lastFailureAt: 0,
      lastError: '',
      cooldownUntil: 0
    };
    stats.set(key, entry);
    if (stats.size > MAX_PROVIDERS) {
      stats.delete(stats.keys().next().value);
    }
  }
  return entry;
}

function recordSuccess(id, latencyMs = 0) {
  const s = ensure(id);
  const ms = Number.isFinite(latencyMs) && latencyMs >= 0 ? Math.round(latencyMs) : 0;
  s.successes += 1;
  s.consecutiveFailures = 0;
  s.cooldownUntil = 0;
  s.lastSuccessAt = Date.now();
  s.lastError = '';
  s.ewmaLatencyMs = s.ewmaLatencyMs === 0
    ? ms
    : Math.round(s.ewmaLatencyMs * 0.7 + ms * 0.3);
}

function recordFailure(id, err = null) {
  const s = ensure(id);
  s.failures += 1;
  s.consecutiveFailures += 1;
  s.lastFailureAt = Date.now();
  s.lastError = err ? String(err.message || err).slice(0, 160) : 'failure';
  if (s.consecutiveFailures >= FAIL_THRESHOLD) {
    const exp = Math.min(s.consecutiveFailures - FAIL_THRESHOLD, 4);
    const wait = Math.min(BASE_COOLDOWN_MS * (2 ** exp), MAX_COOLDOWN_MS);
    s.cooldownUntil = Date.now() + wait;
  }
}

function isCoolingDown(id) {
  const s = stats.get(String(id || 'unknown'));
  if (!s) return false;
  return s.cooldownUntil > Date.now();
}

function getScore(id) {
  const s = stats.get(String(id || 'unknown'));
  if (!s) return 0; // neutral for unknown providers
  if (s.cooldownUntil > Date.now()) return -1000;
  const total = s.successes + s.failures;
  const reliability = total > 0 ? (s.successes / total) : 0.5;
  const latencyPenalty = s.ewmaLatencyMs > 0 ? Math.min(s.ewmaLatencyMs / 100, 120) : 0;
  return Math.round(reliability * 200 - latencyPenalty);
}

// Counts for one provider in the form public/js/server-tiers.js reads, or null when it hasn't been asked yet
function statsOf(id) {
  const s = stats.get(String(id || 'unknown'));
  if (!s) return null;
  const now = Date.now();
  return { ok: s.successes, fail: s.failures, ewmaMs: s.ewmaLatencyMs, coolingDownSec: s.cooldownUntil > now ? Math.ceil((s.cooldownUntil - now) / 1000) : 0 };
}
const ids = () => [...stats.keys()];

function snapshot() {
  const now = Date.now();
  const out = [];
  for (const s of stats.values()) {
    out.push({
      id: s.id,
      healthy: s.cooldownUntil <= now,
      coolingDownSec: s.cooldownUntil > now ? Math.ceil((s.cooldownUntil - now) / 1000) : 0,
      successes: s.successes,
      failures: s.failures,
      consecutiveFailures: s.consecutiveFailures,
      ewmaLatencyMs: s.ewmaLatencyMs,
      score: getScore(s.id),
      lastError: s.lastError || null
    });
  }
  out.sort((a, b) => b.score - a.score);
  return out;
}

function reset() {
  stats.clear();
}

module.exports = {
  recordSuccess,
  recordFailure,
  isCoolingDown,
  getScore,
  snapshot,
  statsOf,
  ids,
  reset
};
