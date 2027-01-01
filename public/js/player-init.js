(function () {
  var player = document.getElementById('player');
  if (!player || !player.dataset.cfg) return;
  var iframe = player.querySelector('iframe');
  if (!iframe) return;

  // Install top-window popup & redirect shield before setting the initial iframe src.
  if (!window.__cbShieldInstalled) {
    window.__cbShieldInstalled = true;
    var nativeOpen = window.open;
    if (typeof nativeOpen === 'function') {
      window.open = function (url, target, features) {
        if (target === 'cinebase-player') return nativeOpen.call(window, url, target, features);
        var adsOn = false;
        try { adsOn = localStorage.getItem('cinebase.showAds') === 'true'; } catch (e) {}
        if (!adsOn) {
          console.warn('[CineBase Shield] Blocked popup window:', url);
          return null;
        }
        return nativeOpen.call(window, url, target, features);
      };
    }
    if (typeof window.navigation !== 'undefined' && window.navigation.addEventListener) {
      window.navigation.addEventListener('navigate', function (e) {
        var adsOn = false;
        try { adsOn = localStorage.getItem('cinebase.showAds') === 'true'; } catch (err) {}
        if (adsOn) return;
        try {
          var dest = new URL(e.destination.url);
          if (dest.origin !== window.location.origin && e.cancelable) {
            e.preventDefault();
            console.warn('[CineBase Shield] Blocked external redirect to:', e.destination.url);
          }
        } catch (err) {}
      });
    }
  }

  var cfg;
  try { cfg = JSON.parse(player.dataset.cfg); } catch (e) { return; }
  if (cfg.party && cfg.party !== 'over') return; // a watch party decides when and where to start (party.js)

  var showAds = false;
  var autoNext = true;
  var partyCode = '';
  var partyParam = '';
  try {
    showAds = localStorage.getItem('cinebase.showAds') === 'true';
    autoNext = localStorage.getItem('cinebase.autonext') !== 'false';
    var qs = new URLSearchParams(window.location.search);
    partyCode = qs.get('code') || '';
    partyParam = qs.get('party') || '';
  } catch (e) {}
  var inParty = Boolean((cfg.party && cfg.party !== 'over') || (partyParam && cfg.party !== 'over'));
  var SANDBOX = 'allow-scripts allow-same-origin allow-forms allow-presentation';

  var s = 1, e = 1;
  if (cfg.isSeries) {
    try {
      // From the address or this profile's history (server); otherwise what this browser remembers
      var savedEp = cfg.start || JSON.parse(localStorage.getItem('cinebase.ep.' + cfg.key) || 'null');
      if (savedEp && savedEp.s >= 1 && savedEp.e >= 1) {
        s = Number(savedEp.s) || 1;
        e = Number(savedEp.e) || 1;
      }
      // Anime episodes are numbered straight through; positions are kept per range of 100
      if (cfg.anime) s = (cfg.seasons.find(function (x) { return e >= x.start && e < x.start + x.episodes; }) || cfg.seasons[0]).n;
    } catch (err) {}
  }

  var resumeSeconds = null;
  try {
    var posKey = 'cinebase.pos.' + cfg.key + (cfg.isSeries ? '.' + s + '.' + e : '');
    var p = JSON.parse(localStorage.getItem(posKey) || 'null');
    if (!p && cfg.start && cfg.start.t > 30) { // started on another device
      p = { t: cfg.start.t, d: cfg.start.d || null };
      localStorage.setItem(posKey, JSON.stringify(p));
    }
    if (p && typeof p.t === 'number' && p.t > 30) {
      var finished = (p.d && (p.t >= p.d - 90 || (p.d > 120 && p.t / p.d >= 0.90))) ||
                     (!p.d && cfg.isSeries && p.t > (cfg.anime ? 1100 : 2100));
      if (!finished) resumeSeconds = Math.floor(p.t);
    }
  } catch (err) {}

  function buildPStreamUrl(path, audioLang) {
    var u = new URL('https://embed.pstream.cfd' + path);
    u.searchParams.set('autoplay', '1');
    u.searchParams.set('autonext', cfg.isSeries && autoNext ? '1' : '0');
    if (cfg.isSeries) u.searchParams.set('episodes', '1');
    u.searchParams.set('title', '0');
    u.searchParams.set('logo', '0');
    u.searchParams.set('overlay', '1');
    u.searchParams.set('markers', '1');
    u.searchParams.set('boost', '1');
    u.searchParams.set('seek', '1');
    u.searchParams.set('fill', '1');
    u.searchParams.set('cast', '1');
    if (!inParty) u.searchParams.set('party', '1');
    u.searchParams.set('lang', 'en');
    if (audioLang) u.searchParams.set('audio', audioLang);
    if (resumeSeconds && resumeSeconds > 0) u.searchParams.set('t', resumeSeconds);
    if (partyCode) u.searchParams.set('code', partyCode);
    return u.href;
  }

  var targetUrl = '';
  if (cfg.anime) {
    var animeProv = 'auto';
    try { animeProv = localStorage.getItem('cinebase.animeServer.' + cfg.key) || 'auto'; } catch (err) {}
    if (animeProv === 'pstream') {
      var audio = 'ja';
      try { if (localStorage.getItem('cinebase.animeAudio') === 'dub') audio = 'en'; } catch (err) {}
      targetUrl = buildPStreamUrl('/anime/' + encodeURIComponent(cfg.id) + '/' + Math.max(1, e), audio);
    } else if (animeProv === 'vidy') {
      var uVidy = new URL('https://' + (cfg.domain || 'www.vidy.st') + cfg.path.replace('{id}', encodeURIComponent(cfg.id)).replace('{e}', e));
      uVidy.searchParams.set('progress', (resumeSeconds && resumeSeconds > 0) ? resumeSeconds : 0);
      targetUrl = uVidy.href;
    } else {
      return; // Artplayer server: leave iframe unloaded
    }
  } else {
    var savedMirror = '';
    try { savedMirror = localStorage.getItem('cinebase.player.' + cfg.key) || ''; } catch (err) {}
    if (!savedMirror || savedMirror === 'artplayer' || !cfg.players?.[savedMirror]) return;
    var domain = (savedMirror && cfg.players && cfg.players[savedMirror]) ? savedMirror : (cfg.domain || 'www.vidy.st');
    var domainLower = String(domain || '').toLowerCase();
    var isVidyDomain = domainLower === 'vidy.st' || domainLower.endsWith('.vidy.st');
    var pCfg = (cfg.players && cfg.players[domain]) || { id: cfg.id, path: cfg.path, startParam: isVidyDomain ? 'progress' : null };
    var path = pCfg.path.replace('{id}', encodeURIComponent(pCfg.id)).replace('{s}', s).replace('{e}', e);
    if (domain === 'embed.pstream.cfd') {
      targetUrl = buildPStreamUrl(path.split('?')[0], null);
    } else {
      var u = new URL('https://' + domain + path);
      if (pCfg.startParam) {
        if (pCfg.startParam === 'progress') u.searchParams.set('progress', (resumeSeconds && resumeSeconds > 0) ? resumeSeconds : 0);
        else if (resumeSeconds && resumeSeconds > 0) u.searchParams.set(pCfg.startParam, resumeSeconds);
      }
      targetUrl = u.href;
    }
  }

  if (!targetUrl) return;
  var targetHost = '';
  try { targetHost = new URL(targetUrl, window.location.href).hostname.toLowerCase(); } catch (err) {}
  var isVidy = targetHost === 'vidy.st' || targetHost.endsWith('.vidy.st');
  var hostAllowed = false;
  if (targetHost) {
    try {
      var allowedHosts = JSON.parse(sessionStorage.getItem('cinebase.allowAdsHosts') || '[]');
      hostAllowed = Array.isArray(allowedHosts) && allowedHosts.indexOf(targetHost) !== -1;
    } catch (err) {}
  }

  // Apply HTML `sandbox` to non-Vidy mirrors when "Turn off ads" is ON (unless allowed for this host in this tab).
  // Vidy detects `sandbox` and halts playback, so top-window redirects are shielded above instead.
  if (!showAds && !hostAllowed && !isVidy) iframe.setAttribute('sandbox', SANDBOX);
  else iframe.removeAttribute('sandbox');

  iframe.referrerPolicy = targetHost === 'embed.pstream.cfd' ? 'strict-origin' : 'no-referrer';
  iframe.src = targetUrl;
})();
