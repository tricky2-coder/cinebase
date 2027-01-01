// What the player tries first and next. The page brings the server's counts and an admin's pins (data-server-stats
// on #player); this browser adds what played here (cinebase.serverHealth). public/js/server-tiers.js turns both into
// one of four tiers. Results are also sent to the server (/api/providers/report), so everyone learns from them.
(() => {
  const T = window.cbTiers;
  if (!T) return;
  const KEY = 'cinebase.serverHealth';
  const pref = (key, fallback) => { try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; } };
  const readAll = () => {
    try {
      const all = JSON.parse(localStorage.getItem(KEY) || '{}');
      return all && typeof all === 'object' && !Array.isArray(all) ? all : {};
    } catch { return {}; }
  };
  const writeAll = all => { try { localStorage.setItem(KEY, JSON.stringify(all)); } catch {} };

  let fromServer = {}; // id -> { ok, fail, ewmaMs, coolingDownSec, pin }
  const setServerStats = map => {
    fromServer = {};
    for (const [raw, s] of Object.entries(map && typeof map === 'object' ? map : {})) {
      const id = T.normalize(raw);
      if (id && s && typeof s === 'object') fromServer[id] = s;
    }
  };

  // With the ad shield on, servers that refuse an HTML sandbox (VidRock, VidLink, VidFast, 2Embed) can't play here:
  // for picking they count as Unreliable until ads are allowed for them (player.js, isShieldBypassed)
  const shielded = id => {
    try {
      if (localStorage.getItem('cinebase.showAds') === 'true') return false;
      const hosts = JSON.parse(sessionStorage.getItem('cinebase.allowAdsHosts') || '[]');
      return !(Array.isArray(hosts) && hosts.includes(id));
    } catch { return true; }
  };
  function classify(rawId) {
    const id = T.normalize(rawId);
    if (!id) return null;
    const s = fromServer[id] || {};
    const c = T.classify(id, T.addStats(s, T.faded(readAll()[id])), s.pin || '');
    if (c.sandboxSensitive && !c.override && c.rank < T.RANK.unreliable && shielded(id)) {
      return { ...c, tier: 'unreliable', rank: T.RANK.unreliable, reason: `${c.reason}; the ad shield is on` };
    }
    return c;
  }
  const tierOf = id => classify(id)?.tier || 'working';

  // Sent at most once a minute per server, except a viewer's own report
  const sentAt = new Map();
  function record(rawId, outcome, ms = 0) {
    const id = T.normalize(rawId);
    if (!id || !['ok', 'fail', 'report'].includes(outcome)) return;
    const all = readAll();
    all[id] = T.record(all[id], outcome, ms);
    const ids = Object.keys(all);
    if (ids.length > 80) delete all[ids.sort((a, b) => (all[a].at || 0) - (all[b].at || 0))[0]];
    writeAll(all);
    if (outcome !== 'report' && Date.now() - (sentAt.get(id) || 0) < 60000) return;
    sentAt.set(id, Date.now());
    fetch('/api/providers/report', {
      method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, outcome, ms: Math.round(ms) || 0 })
    }).catch(() => {});
  }
  const reset = () => { try { localStorage.removeItem(KEY); } catch {} };

  // Settings → Servers (public/js/prefs.js)
  const P = window.cbPrefs;
  const on = (name, key, fallback) => (P ? P.get(name) : pref(key, String(fallback)) !== 'false');
  const prefs = {
    autoPick: () => on('serverAutoPick', 'cinebase.serverAutoPick', true),
    autoFallback: () => on('serverAutoFallback', 'cinebase.serverAutoFallback', true),
    hideNotWorking: () => (P ? P.get('hideNotWorkingServers') : pref('cinebase.hideNotWorkingServers', 'false') === 'true')
  };

  const GROUPS = T.TIERS;
  // Puts a server <select> in tier order with a group per tier. Its first option (Kari (Auto)) stays first.
  function regroup(sel) {
    if (!sel || !sel.options.length) return;
    const [first, ...rest] = [...sel.options];
    const value = sel.value;
    const hide = prefs.hideNotWorking();
    const byTier = new Map(GROUPS.map(g => [g.key, []]));
    for (const o of rest) {
      const tier = tierOf(o.value);
      o.dataset.tier = tier;
      if (hide && tier === 'not-working' && o.value !== value) continue;
      byTier.get(tier).push(o);
    }
    const parts = [first];
    for (const g of GROUPS) {
      const list = byTier.get(g.key);
      if (!list.length) continue;
      const group = document.createElement('optgroup');
      group.label = g.label;
      group.dataset.tier = g.key;
      group.append(...list);
      parts.push(group);
    }
    sel.replaceChildren(...parts);
    first.dataset.tier = tierOf(first.value);
    sel.value = value;
  }

  // The best server not tried yet on this page (tried: a Set of values, the current one included). One known not
  // to work comes only when nothing else is left; when all were tried, it starts again with the best of the others.
  function next(sel, tried = new Set()) {
    const opts = [...(sel?.options || [])].filter(o => !o.disabled);
    const fresh = opts.filter(o => !tried.has(o.value));
    const round = fresh.length ? fresh : opts.filter(o => o.value !== sel.value);
    const ok = round.filter(o => tierOf(o.value) !== 'not-working');
    return T.order(ok.length ? ok : round, o => tierOf(o.value))[0] || null;
  }

  window.cbServerPicks = { classify, tierOf, record, reset, setServerStats, regroup, next, prefs, GROUPS, readAll };
})();
