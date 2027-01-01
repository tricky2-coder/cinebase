// Every setting this device keeps, in one place: its key in localStorage, its default and what it may be.
// Loaded first on every page (before boot.js), so Settings, the player, the cards and boot.js read and write the
// same keys with the same defaults. window.cbPrefs.get(name) / set(name, value); a change fires 'cb:pref' on document
// here and 'storage' in other tabs. Older keys keep their old values: autonext and showAds store 'false'/'true'.
(() => {
  const bool = (key, def) => ({ key, type: 'bool', def });
  const pick = (key, def, values) => ({ key, type: 'pick', def, values });
  const range = (key, def, min, max, step) => ({ key, type: 'range', def, min, max, step });
  const text = (key, def, re) => ({ key, type: 'text', def, re });
  const DEFS = {
    // Player
    playerStyle: pick('cinebase.playerStyle', 'original', ['original', 'netflix', 'apple']),
    seekStep: pick('cinebase.seekStep', 10, [5, 10, 15, 30]),
    playbackRate: pick('cinebase.playbackRate', 1, [0.5, 0.75, 1, 1.25, 1.5, 2]),
    volume: range('cinebase.volume', 90, 0, 100, 5),
    controlsHideMs: range('cinebase.controlsHideMs', 3000, 1500, 8000, 500),
    doubleTapSeek: bool('cinebase.doubleTapSeek', true),
    hotkeys: bool('cinebase.hotkeys', true),
    // Playback
    autoNext: bool('cinebase.autonext', true),
    autoNextCountdown: range('cinebase.autoNextCountdown', 5, 0, 15, 1),
    autoSkip: bool('cinebase.autoSkip', false),
    quality: pick('cinebase.quality', 'auto', ['auto', '2160p', '1080p', '720p', '480p']),
    preferredAudioLang: text('cinebase.preferredAudioLang', '', /^([a-z]{2})?$/),
    animeAudio: pick('cinebase.animeAudio', 'sub', ['sub', 'dub']),
    resumeEnabled: bool('cinebase.resumeEnabled', true),
    // Subtitles (the player's own keys, see readSubPrefs in player.js)
    subEnabled: { key: 'cinebase.sub.enabled', type: 'bool01', def: true },
    subLang: text('cinebase.sub.lang', '', /^[a-z]{0,3}$/),
    subSize: pick('cinebase.sub.size', 'normal', ['small', 'normal', 'large', 'xlarge']),
    subColor: pick('cinebase.sub.color', '#ffffff', ['#ffffff', '#ffd54f', '#a8e6ff']),
    subBg: pick('cinebase.sub.bg', 'shadow', ['shadow', 'box', 'none']),
    subDelay: range('cinebase.sub.delay', 0, -5, 5, 0.5),
    subBottomPct: range('cinebase.sub.bottomPct', 8, 4, 20, 1),
    // Servers (public/js/server-picks.js)
    serverAutoPick: bool('cinebase.serverAutoPick', true),
    serverAutoFallback: bool('cinebase.serverAutoFallback', true),
    hideNotWorkingServers: bool('cinebase.hideNotWorkingServers', false),
    defaultServer: text('cinebase.defaultServer', 'artplayer', /^[a-z0-9.:-]{1,64}$/),
    defaultAnimeServer: text('cinebase.defaultAnimeServer', 'auto', /^[a-z0-9.:-]{1,64}$/),
    // Display
    hoverPreviews: bool('cinebase.hoverPreviews', true)
  };
  // Older keys Settings also resets (cinejoy.js and boot.js own them): theme, motion, ads, Christmas, sign-in look
  const OTHER_KEYS = ['cb_cj_theme', 'cb_cj_motion', 'cinebase.showAds', 'cb_xmas', 'cb_snow', 'cb_login_layout', 'cb_login_gradient'];

  const raw = key => { try { return localStorage.getItem(key); } catch { return null; } };
  function get(name) {
    const d = DEFS[name];
    if (!d) return undefined;
    const v = raw(d.key);
    if (v === null) return d.def;
    if (d.type === 'bool') return v !== 'false';
    if (d.type === 'bool01') return v !== '0';
    if (d.type === 'pick') {
      const n = typeof d.def === 'number' ? Number(v) : v;
      return d.values.includes(n) ? n : d.def;
    }
    if (d.type === 'range') {
      const n = Number(v);
      return Number.isFinite(n) ? Math.min(d.max, Math.max(d.min, Math.round(n / d.step) * d.step)) : d.def;
    }
    return d.re.test(v) ? v : d.def;
  }
  const announce = (name, value) => document.dispatchEvent(new CustomEvent('cb:pref', { detail: { name, value } }));
  function set(name, value) {
    const d = DEFS[name];
    if (!d) return;
    let v;
    if (d.type === 'bool') v = value ? 'true' : 'false';
    else if (d.type === 'bool01') v = value ? '1' : '0';
    else v = String(value);
    try { localStorage.setItem(d.key, v); } catch {}
    announce(name, get(name));
  }
  // Back to the defaults: every setting above and the older look keys. Never history, profiles, positions or sign-in.
  function reset() {
    for (const d of Object.values(DEFS)) try { localStorage.removeItem(d.key); } catch {}
    for (const k of OTHER_KEYS) try { localStorage.removeItem(k); } catch {}
    announce('*', null);
  }
  // Changes from here ('cb:pref') and from other tabs ('storage'), as (name, value)
  const byKey = Object.fromEntries(Object.entries(DEFS).map(([name, d]) => [d.key, name]));
  function onChange(fn) {
    document.addEventListener('cb:pref', e => fn(e.detail.name, e.detail.value));
    addEventListener('storage', e => {
      const name = e.key === null ? '*' : byKey[e.key];
      if (name) fn(name, name === '*' ? null : get(name));
    });
  }

  window.cbPrefs = { DEFS, OTHER_KEYS, get, set, reset, onChange };
  // The player's look is known before the first paint, so it never switches visibly (player-skins.css), and it
  // follows a change made here or in another tab at once
  const root = document.documentElement;
  root.dataset.playerStyle = get('playerStyle');
  onChange(name => { if (name === 'playerStyle' || name === '*') root.dataset.playerStyle = get('playerStyle'); });
})();
