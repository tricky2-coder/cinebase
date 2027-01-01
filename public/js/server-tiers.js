// Four tiers for every server CineBase can play from: Kari and the sources it asks, the embedded players and the
// anime servers. Reliable is picked first, then Working, then Unreliable; Not working is skipped when the player
// picks by itself, and stays in the pickers for whoever wants to try it.
// One catalogue and one set of rules for the server (services/server-ranking.js requires this file) and the
// browser (window.cbTiers), so the server picker, the player and Settings never disagree.
(root => {
  const TIERS = [
    { key: 'reliable', label: 'Reliable', color: '#22c55e' },
    { key: 'working', label: 'Working', color: '#38bdf8' },
    { key: 'unreliable', label: 'Unreliable', color: '#f59e0b' },
    { key: 'not-working', label: 'Not working', color: '#ef4444' }
  ];
  const RANK = Object.fromEntries(TIERS.map((t, i) => [t.key, i]));

  // What is known from handoff.md and the logs. Live results still move every one of them; no made-up uptimes.
  // sandbox: plays only without the ad shield's HTML sandbox (shown as a note while the shield is on).
  const BASELINE = {
    artplayer: { tier: 'reliable', name: 'Kari (Auto)', reason: 'Checks each stream before it plays and moves on by itself' },
    'www.vidy.st': { tier: 'reliable', name: 'Vidy', reason: 'Films, shows and anime, and it remembers your place' },
    'embed.pstream.cfd': { tier: 'reliable', name: 'P-Stream', reason: 'Starts where you were and works in watch parties' },
    vidrift: { tier: 'reliable', name: 'VidRift', reason: 'Answers in 1 to 3 seconds' },
    'vidrock.net': { tier: 'working', name: 'VidRock', sandbox: true, reason: 'Plays only with the ad shield off' },
    'vidlink.pro': { tier: 'working', name: 'VidLink', sandbox: true, reason: 'Plays only with the ad shield off' },
    'vidfast.pro': { tier: 'working', name: 'VidFast', sandbox: true, reason: 'Plays only with the ad shield off' },
    'www.2embed.cc': { tier: 'unreliable', name: '2Embed', sandbox: true, reason: 'Often refuses to play inside the ad shield' },
    vidora: { tier: 'unreliable', name: 'Vidora', reason: 'Refused every request (HTTP 429) on 24 Dec 2026, so it is tried last' },
    'vidsrc.cc': { tier: 'not-working', name: 'VidSrc (vidsrc.cc)', reason: 'Down: HTTP 522 and timeouts' }
  };
  // Other names for the same server: Kari's renames, the anime picker's values, bare domains
  const ALIASES = {
    cinecat: 'catflix', sweetfox: 'vidgold', auto: 'artplayer', kari: 'artplayer', 'kari-api': 'artplayer',
    vidy: 'www.vidy.st', 'vidy.st': 'www.vidy.st', pstream: 'embed.pstream.cfd', '2embed.cc': 'www.2embed.cc'
  };
  const ID_RE = /^[a-z0-9._:-]{1,64}$/;
  const normalize = raw => {
    const id = String(raw ?? '').trim().toLowerCase();
    const known = ALIASES[id] || id;
    return ID_RE.test(known) ? known : '';
  };

  const percent = rate => Math.round(rate * 100);
  // stats: { ok, fail, ewmaMs, coolingDownSec } from the server's circuit breaker, viewers' reports or this browser.
  // override: a tier an admin pinned. Returns the tier and why, for the pickers and Settings.
  function classify(rawId, stats = {}, override = '') {
    const id = normalize(rawId);
    const base = BASELINE[id];
    const ok = Math.max(0, Number(stats?.ok) || 0), fail = Math.max(0, Number(stats?.fail) || 0);
    const samples = Math.round((ok + fail) * 10) / 10, rate = ok + fail > 0 ? ok / (ok + fail) : null;
    const ewmaLatencyMs = Math.max(0, Math.round(Number(stats?.ewmaMs) || 0));
    const coolingDownSec = Math.max(0, Math.round(Number(stats?.coolingDownSec) || 0));
    const tried = rate === null ? '' : `Played ${percent(rate)}% of ${Math.round(samples)} recent tries`;
    const out = (tier, reason, isOverride = false) => ({
      id, name: base?.name || id, tier, rank: RANK[tier], reason, override: isOverride,
      successRate: rate === null ? null : percent(rate), samples: Math.round(samples), ewmaLatencyMs, coolingDownSec,
      sandboxSensitive: Boolean(base?.sandbox)
    });
    if (Object.hasOwn(RANK, override)) return out(override, 'Set by an admin', true);
    if (coolingDownSec) return out('not-working', `Resting ${coolingDownSec}s after failing several times in a row`);
    if (samples >= 3 && fail >= 3 && rate < 0.25) return out('not-working', tried);
    if (samples >= 4 && rate < 0.5) return out('unreliable', tried);
    if (samples >= 5 && rate >= 0.85 && (!ewmaLatencyMs || ewmaLatencyMs <= 8000)) return out('reliable', tried);
    if (base) {
      if (base.tier === 'not-working' && ok >= 2 && rate >= 0.5) return out('working', `Playing again: ${tried.toLowerCase()}`);
      if (base.tier === 'reliable' && samples >= 4 && rate < 0.7) return out('working', tried);
      return out(base.tier, base.reason);
    }
    return out('working', tried || 'No problems seen yet');
  }

  // Two sets of counts for one server, e.g. the server's and this browser's
  const addStats = (a = {}, b = {}) => ({
    ok: (Number(a.ok) || 0) + (Number(b.ok) || 0),
    fail: (Number(a.fail) || 0) + (Number(b.fail) || 0),
    ewmaMs: Math.max(Number(a.ewmaMs) || 0, Number(b.ewmaMs) || 0),
    coolingDownSec: Math.max(Number(a.coolingDownSec) || 0, Number(b.coolingDownSec) || 0)
  });

  // Counts that fade: a server that failed last week has had time to be fixed. Half of a count is gone after a day.
  const HALF_LIFE_MS = 24 * 60 * 60 * 1000;
  const faded = (entry, now = Date.now()) => {
    if (!entry) return { ok: 0, fail: 0, at: now };
    const k = 0.5 ** (Math.max(0, now - (Number(entry.at) || now)) / HALF_LIFE_MS);
    return { ...entry, ok: (Number(entry.ok) || 0) * k, fail: (Number(entry.fail) || 0) * k, at: now };
  };
  // outcome: 'ok' (it played), 'fail' (it did not) or 'report' (a viewer said it is broken). In this browser a report
  // counts as two failures; the server counts it as one, from each person at most every half hour.
  const record = (entry, outcome, ms = 0, now = Date.now(), reportWeight = 2) => {
    const e = faded(entry, now);
    if (outcome === 'ok') {
      e.ok += 1;
      if (ms > 0) e.ewmaMs = e.ewmaMs ? Math.round(e.ewmaMs * 0.7 + ms * 0.3) : Math.round(ms);
    } else e.fail += outcome === 'report' ? reportWeight : 1;
    return e;
  };

  // Best first, keeping the given order within a tier (that order already says language, quality and speed)
  const byTier = tierOf => (a, b) => (RANK[tierOf(a)] ?? 1) - (RANK[tierOf(b)] ?? 1);
  const order = (list, tierOf) => list.map((x, i) => [x, i]).sort((a, b) => byTier(tierOf)(a[0], b[0]) || a[1] - b[1]).map(([x]) => x);

  const api = { TIERS, RANK, BASELINE, normalize, classify, addStats, faded, record, byTier, order, HALF_LIFE_MS };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.cbTiers = api;
})(this);
