// Parallel fan-out with short grace window + stream ranking pipeline
// (inspired by Kari's MediaService.Resolve grace-window pattern and internal/filter/*).

const health = require('./provider-health');
const ranking = require('./server-ranking');

// A provider's tier (services/server-ranking.js) on top of its live health score
const TIER_BONUS = { reliable: 60, working: 0, unreliable: -150, 'not-working': -1000 };

function parseQualityHeight(label) {
  const str = String(label || '').toLowerCase();
  if (str.includes('4k') || str.includes('2160')) return 2160;
  if (/\bfhd\b/.test(str)) return 1080;
  if (/\bhd\b/.test(str)) return 720;
  const m = str.match(/(\d{3,4})\s*p?\b/);
  return m ? Number(m[1]) : 0;
}

/**
 * Default ranking: saved preferred quality -> 1080p -> 4K -> >1080p -> >720p -> 720p -> SD -> Auto.
 */
function qualityScore(label, preferredQuality = '') {
  const h = parseQualityHeight(label);
  const prefH = parseQualityHeight(preferredQuality);
  if (prefH > 0 && h === prefH) return 5000;
  if (h === 1080) return 3000;
  if (h >= 2160) return 2900;
  if (h > 1080) return 2800 + Math.min(h - 1080, 99);
  if (h === 720) return 2500;
  if (h > 720) return 2500 + Math.min(h - 720, 99);
  if (h > 0) return h;
  return /auto|default/i.test(String(label || '')) ? 500 : 100;
}

function audioMatchScore(text, audioPref = 'sub', isAnime = false) {
  const lower = String(text || '').toLowerCase();
  if (!lower) return 0;
  if (isAnime && audioPref === 'sub') {
    if (/\b(sub|jpn|japanese|jp|original)\b/.test(lower)) return 250;
    if (/\bdub\b/.test(lower)) return -200;
    return 0;
  }
  if (audioPref === 'dub') {
    if (/\b(dub|eng|english|dual)\b/.test(lower)) return 250;
    return -50;
  }
  // Movies/Series: slight preference for English/multi/dual audio labels when present
  if (/\b(eng|english|multi|dual)\b/.test(lower)) return 120;
  return 0;
}

function scoreSource(source, { preferredQuality = '', audio = 'sub', isAnime = false, hasSubtitles = false, providerId = '' } = {}) {
  const q = qualityScore(source?.quality, preferredQuality);
  const metaText = `${source?.audio || ''} ${source?.label || ''} ${source?.quality || ''}`;
  const a = audioMatchScore(metaText, audio, isAnime);
  const subBonus = (hasSubtitles || (Array.isArray(source?.subtitles) && source.subtitles.length > 0)) ? 180 : 0;
  const h = providerId ? health.getScore(providerId) + (TIER_BONUS[ranking.tierOf(providerId)] || 0) : 0;
  const m3u8Bonus = source?.isM3U8 ? 40 : 0;
  const directBonus = (source?.directUrl && !source?.hasReferer) ? 30 : 0;
  return q + a + subBonus + h + m3u8Bonus + directBonus;
}

function rankSources(sources, prefs = {}) {
  if (!Array.isArray(sources) || !sources.length) return [];
  return [...sources].sort((a, b) => scoreSource(b, prefs) - scoreSource(a, prefs));
}

function scoreResult(res, prefs = {}) {
  const sources = Array.isArray(res?.sources) ? res.sources : [];
  if (!sources.length) return -9999;
  const best = sources.reduce((max, s) => {
    const sc = scoreSource(s, {
      ...prefs,
      hasSubtitles: Boolean(res?.subtitles?.length),
      providerId: res?.providerId || res?.provider || ''
    });
    return sc > max ? sc : max;
  }, -9999);
  return best;
}

/**
 * Run provider tasks in parallel. Once the first provider succeeds, wait up to `graceMs`
 * for stronger/higher-quality providers to finish, then abort remaining stragglers.
 *
 * Each task item: { id: string, run: (signal: AbortSignal) => Promise<result> }
 */
async function fanOutWithGrace(tasks, { graceMs = 1000, overallTimeoutMs = 9500 } = {}) {
  if (!Array.isArray(tasks) || !tasks.length) {
    throw new Error('No providers available');
  }

  // Filter out cooling-down providers unless ALL providers are cooling down
  const healthy = tasks.filter(t => !health.isCoolingDown(t.id));
  const selected = healthy.length ? healthy : tasks;

  const ac = new AbortController();
  const successes = [];
  const errors = [];
  let finished = 0;
  let settled = false;
  let graceTimer = null;
  let overallTimer = null;

  return new Promise((resolve, reject) => {
    const finalize = () => {
      if (settled) return;
      settled = true;
      clearTimeout(graceTimer);
      clearTimeout(overallTimer);
      try { ac.abort(); } catch {}
      if (successes.length) resolve(successes);
      else reject(Object.assign(new Error('All providers failed'), { errors }));
    };

    overallTimer = setTimeout(finalize, overallTimeoutMs);

    for (const task of selected) {
      const startAt = Date.now();
      Promise.resolve()
        .then(() => task.run(ac.signal))
        .then(value => {
          health.recordSuccess(task.id, Date.now() - startAt);
          successes.push({ id: task.id, latencyMs: Date.now() - startAt, value });
          if (!graceTimer && !settled) {
            graceTimer = setTimeout(finalize, graceMs);
          }
        })
        .catch(err => {
          // Don't penalize providers we intentionally aborted after grace expiry
          if (!settled && !(err && err.name === 'AbortError')) {
            health.recordFailure(task.id, err);
            errors.push(`${task.id}: ${err?.message || 'failed'}`);
          }
        })
        .finally(() => {
          finished += 1;
          if (finished >= selected.length) finalize();
        });
    }
  });
}

function mergeRankedResults(entries, prefs = {}) {
  if (!Array.isArray(entries) || !entries.length) return null;
  const ranked = [...entries].sort((a, b) => scoreResult(b.value, prefs) - scoreResult(a.value, prefs));
  const winner = ranked[0].value;

  // Combine unique sources (ranked best-first) & subtitles from all fulfilled providers
  const seenUrls = new Set();
  const mergedSources = [];
  for (const entry of ranked) {
    const srcList = Array.isArray(entry.value?.sources) ? entry.value.sources : [];
    for (const s of rankSources(srcList, {
      ...prefs,
      hasSubtitles: Boolean(entry.value?.subtitles?.length),
      providerId: entry.id
    })) {
      const key = s.directUrl || s.url;
      if (!key || seenUrls.has(key)) continue;
      seenUrls.add(key);
      mergedSources.push(s);
    }
  }

  const seenSubs = new Set();
  const mergedSubs = [];
  for (const entry of ranked) {
    for (const sub of (entry.value?.subtitles || [])) {
      const key = sub.url;
      if (!key || seenSubs.has(key)) continue;
      seenSubs.add(key);
      mergedSubs.push(sub);
    }
  }

  return {
    ...winner,
    sources: mergedSources,
    subtitles: mergedSubs,
    candidatesCount: entries.length,
    healthScore: health.getScore(ranked[0].id)
  };
}

module.exports = {
  parseQualityHeight,
  scoreSource,
  rankSources,
  fanOutWithGrace,
  mergeRankedResults
};
