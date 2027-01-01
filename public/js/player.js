// The player page: servers, our own Artplayer, episodes, resuming and the shield against pop-ups and redirects.
// Only loaded where there is a player.
(() => {
  // -------------------------------------------------------------
  // Anti-Redirect & Ad-Shield Protection (for Vidy & Embedded Players)
  // -------------------------------------------------------------
  // Vidy player embeds contain third-party ad scripts that attempt to hijack
  // the top window via window.open or Navigation API redirects.
  // Because Vidy has internal anti-sandbox detection that halts playback under HTML `sandbox`,
  // we keep HTML sandbox off Vidy and shield the top window silently without beforeunload prompts.

  // 1-2. Install popup & Navigation API redirect shield on a window (main window or Document PiP)
  function installWindowShield(win) {
    if (!win || win.__cbShieldInstalled) return;
    win.__cbShieldInstalled = true;
    const nativeOpen = win.open;
    if (typeof nativeOpen === 'function') {
      win.open = function(url, target, features) {
        // Allow CineBase's own Picture-in-Picture window on the main page
        if (win === window && target === 'cinebase-player') {
          return nativeOpen.call(win, url, target, features);
        }
        let showAds = false;
        try { showAds = localStorage.getItem('cinebase.showAds') === 'true'; } catch {}
        if (!showAds) {
          console.warn('[CineBase Shield] Blocked popup window:', url);
          return null;
        }
        return nativeOpen.call(win, url, target, features);
      };
    }
    if (typeof win.navigation !== 'undefined' && win.navigation.addEventListener) {
      win.navigation.addEventListener('navigate', (e) => {
        let showAds = false;
        try { showAds = localStorage.getItem('cinebase.showAds') === 'true'; } catch {}
        if (showAds) return;
        try {
          const dest = new URL(e.destination.url);
          const isExternal = dest.origin !== window.location.origin;
          if (isExternal && e.cancelable) {
            e.preventDefault();
            console.warn('[CineBase Shield] Blocked external redirect to:', e.destination.url);
          }
        } catch {}
      });
    }
  }
  installWindowShield(window);

  // Note: Do NOT attach a blocking `beforeunload` handler (`e.returnValue = ''`), as it triggers
  // Chrome's "Leave site? Changes you made may not be saved." dialog when users close or refresh the tab.

  // Ad & Redirect Shield ("Turn off ads" switch — ON by default):
  // - Vidy (vidy.st) detects HTML `sandbox` and halts playback, so Vidy never gets `sandbox`;
  //   its top-window redirects are shielded silently via Navigation API + window.open.
  // - Other iframe mirrors receive `sandbox` when "Turn off ads" is ON to block popups/redirects.
  //   If a mirror needs ads allowed to play, users see a friendly "Allow ads & retry" button
  //   scoped only to that mirror host in this tab (sessionStorage), leaving the global setting intact.
  const AD_SANDBOX_FLAGS = 'allow-scripts allow-same-origin allow-forms allow-presentation';
  const ALLOW_ADS_HOSTS_KEY = 'cinebase.allowAdsHosts';
  let getActiveIframe = () => document.querySelector('#player iframe');
  let setActiveIframe = () => {};

  function hostOfUrl(rawUrl) {
    if (!rawUrl || rawUrl === 'about:blank') return '';
    try { return new URL(rawUrl, window.location.href).hostname.toLowerCase(); } catch { return ''; }
  }

  function isVidyUrl(rawUrl) {
    const host = hostOfUrl(rawUrl);
    return host === 'vidy.st' || host.endsWith('.vidy.st');
  }

  function referrerPolicyFor(rawUrl) {
    return hostOfUrl(rawUrl) === 'embed.pstream.cfd' ? 'strict-origin' : 'no-referrer';
  }

  function getAllowedAdsHosts() {
    try {
      const list = JSON.parse(sessionStorage.getItem(ALLOW_ADS_HOSTS_KEY) || '[]');
      return Array.isArray(list) ? list.filter(h => typeof h === 'string' && h) : [];
    } catch { return []; }
  }

  function allowAdsForHost(rawUrl) {
    const h = hostOfUrl(rawUrl);
    if (!h) return;
    const list = getAllowedAdsHosts();
    if (!list.includes(h)) {
      list.push(h);
      try { sessionStorage.setItem(ALLOW_ADS_HOSTS_KEY, JSON.stringify(list)); } catch {}
    }
  }

  function isShieldBypassed(rawUrl) {
    try { if (localStorage.getItem('cinebase.showAds') === 'true') return true; } catch {}
    const h = hostOfUrl(rawUrl);
    return Boolean(h && getAllowedAdsHosts().includes(h));
  }

  function syncAllowAdsHint(srcStr) {
    const btn = document.getElementById('btn-allow-ads-retry');
    if (!btn) return;
    const activeIframe = getActiveIframe();
    const urlStr = String(srcStr || activeIframe?.getAttribute('src') || activeIframe?.src || '').trim();
    const showHint = Boolean(
      activeIframe && !activeIframe.hidden && urlStr && urlStr !== 'about:blank' &&
      !isShieldBypassed(urlStr) && !isVidyUrl(urlStr)
    );
    btn.hidden = !showHint;
  }

  function applyAdSandbox(iframeEl, targetUrl, opts = {}) {
    if (!iframeEl) return iframeEl;
    const srcStr = String(targetUrl || iframeEl.getAttribute('src') || iframeEl.src || '').trim();
    const wantSandbox = Boolean(srcStr && srcStr !== 'about:blank' && !isShieldBypassed(srcStr) && !isVidyUrl(srcStr));
    const curSandbox = iframeEl.getAttribute('sandbox');
    const matches = wantSandbox ? curSandbox === AD_SANDBOX_FLAGS : curSandbox === null;
    const rp = opts.referrerPolicy !== undefined ? opts.referrerPolicy : referrerPolicyFor(srcStr);

    if (matches) {
      if (rp) iframeEl.referrerPolicy = rp;
      syncAllowAdsHint(srcStr);
      return iframeEl;
    }

    if (iframeEl.parentNode) {
      const fresh = iframeEl.cloneNode(false);
      if (wantSandbox) fresh.setAttribute('sandbox', AD_SANDBOX_FLAGS);
      else fresh.removeAttribute('sandbox');
      if (rp) fresh.referrerPolicy = rp;
      if (opts.assignSrc && srcStr && srcStr !== 'about:blank') fresh.src = srcStr;
      else fresh.removeAttribute('src');
      iframeEl.parentNode.replaceChild(fresh, iframeEl);
      syncAllowAdsHint(srcStr);
      return fresh;
    }

    if (wantSandbox) iframeEl.setAttribute('sandbox', AD_SANDBOX_FLAGS);
    else iframeEl.removeAttribute('sandbox');
    if (rp) iframeEl.referrerPolicy = rp;
    if (opts.assignSrc && srcStr && srcStr !== 'about:blank') iframeEl.src = srcStr;
    syncAllowAdsHint(srcStr);
    return iframeEl;
  }

  const allowAdsBtn = document.getElementById('btn-allow-ads-retry');
  if (allowAdsBtn) {
    allowAdsBtn.addEventListener('click', () => {
      const activeIframe = getActiveIframe();
      if (activeIframe) {
        const currentSrc = activeIframe.getAttribute('src') || activeIframe.src;
        allowAdsForHost(currentSrc);
        const updated = applyAdSandbox(activeIframe, currentSrc, { assignSrc: Boolean(currentSrc && currentSrc !== 'about:blank') });
        if (updated !== activeIframe) setActiveIframe(updated);
        else if (currentSrc && currentSrc !== 'about:blank') updated.src = currentSrc;
      }
      allowAdsBtn.hidden = true;
    });
  }

  const adsToggle = document.getElementById('toggle-show-ads');
  if (adsToggle) {
    adsToggle.addEventListener('change', () => { // site.js has saved the choice
      if (adsToggle.checked) {
        try { sessionStorage.removeItem(ALLOW_ADS_HOSTS_KEY); } catch {}
      }
      const activeIframe = getActiveIframe();
      if (activeIframe) {
        const currentSrc = activeIframe.getAttribute('src') || activeIframe.src;
        const updated = applyAdSandbox(activeIframe, currentSrc, { assignSrc: Boolean(currentSrc && currentSrc !== 'about:blank') });
        if (updated !== activeIframe) setActiveIframe(updated);
      }
      syncAllowAdsHint();
    });
  }

  // Vidy player: dedicated engine for movies, series, and anime + quick season/episode navigation
  const player = document.getElementById('player');
  if (player) {
    const cfg = JSON.parse(player.dataset.cfg);
    const mainIframe = () => player.querySelector('iframe');
    // A new address goes into a new frame (single clone covering sandbox + referrerPolicy + src):
    // changing the old one would add a step to the browser's Back button.
    // Only while the frame itself fills the screen is it kept, or full screen would end.
    function go(f, u) {
      const rp = referrerPolicyFor(u);
      const isPip = Boolean(pipFrame && f === pipFrame);
      const fsEl = f.ownerDocument.fullscreenElement || f.ownerDocument.webkitFullscreenElement;
      const canClone = (player.contains(f) || isPip) && fsEl !== f;
      if (!canClone) {
        const updated = applyAdSandbox(f, u, { assignSrc: true, referrerPolicy: rp });
        if (updated === f) {
          f.referrerPolicy = rp;
          f.src = u;
        } else if (isPip) {
          pipFrame = updated;
        }
        return updated;
      }
      const wantSandbox = Boolean(u && u !== 'about:blank' && !isShieldBypassed(u) && !isVidyUrl(u));
      const fresh = f.cloneNode(false);
      if (wantSandbox) fresh.setAttribute('sandbox', AD_SANDBOX_FLAGS);
      else fresh.removeAttribute('sandbox');
      fresh.referrerPolicy = rp;
      fresh.src = u;
      f.replaceWith(fresh);
      if (isPip) pipFrame = fresh;
      syncAllowAdsHint(u);
      return fresh;
    }
    applyAdSandbox(mainIframe());
    const EP_KEY = `cinebase.ep.${cfg.key}`;
    const AUTONEXT_KEY = 'cinebase.autonext';
    let autoNext = localStorage.getItem(AUTONEXT_KEY) !== 'false';
    const autoNextBtn = document.getElementById('p-autonext');
    function syncAutoNext() {
      if (!autoNextBtn) return;
      autoNextBtn.setAttribute('aria-checked', String(autoNext));
    }
    syncAutoNext();
    if (autoNextBtn) {
      autoNextBtn.addEventListener('click', () => {
        autoNext = !autoNext;
        localStorage.setItem(AUTONEXT_KEY, autoNext ? 'true' : 'false');
        syncAutoNext();
      });
    }
    // The same switch in Settings (public/js/prefs.js), also from another tab
    window.cbPrefs?.onChange(name => {
      if (name !== 'autoNext' && name !== '*') return;
      autoNext = window.cbPrefs.get('autoNext');
      syncAutoNext();
    });

    const state = { s: 1, e: 1 };
    let pendingNav = null; // { s, e, deadline } to guard against stale messages during episode change

    // What the watch party (party.js) needs. Only two players can be told what to do: P-Stream, which takes
    // commands from the page it is in, and our own Artplayer. The others only accept a starting time.
    let pstreamOrigin = null;
    const partyPlayer = window.cbPlayer = {
      cfg, state,
      on: null,       // (event, time, duration) for: load, ready, play, pause, seeked, time, ended, episode, switch, error
      startAt: null,  // () => second to start at, or null for this viewer's own place
      inParty: false,
      autoNext: () => autoNext,
      resume: () => resumeAt() || 0,
      server: () => (isAnimePlayer ? animeProvider : mirror?.value || cfg.domain),
      kind() {
        if (pipWin) return ''; // the pop-out window is out of reach
        const s = this.server();
        if (s === 'pstream' || s === 'embed.pstream.cfd') return 'pstream';
        return isAnimePlayer ? (s === 'vidy' ? '' : 'art') : (s === 'artplayer' ? 'art' : '');
      },
      // For this visit only: the viewer's own choice of server stays saved
      setServer(v) {
        if (isAnimePlayer) { animeProvider = v; if (animeServerSel) animeServerSel.value = v; } else if (mirror) mirror.value = v;
      },
      hasServer: v => Boolean([...((isAnimePlayer ? animeServerSel : mirror)?.options || [])].some(o => o.value === v)),
      load: () => load(true),
      play: null,     // (season, episode), for series
      send(command, value) {
        if (this.kind() === 'pstream') {
          if (pstreamOrigin) mainIframe()?.contentWindow?.postMessage({ type: 'pstream', command, value }, pstreamOrigin);
          return;
        }
        const art = artInstance || mediaArtInstance;
        if (!art) return;
        if (command === 'play') Promise.resolve(art.play()).catch(() => {});
        else if (command === 'pause') art.pause();
        else if (command === 'seek') art.currentTime = value;
      }
    };
    const tellParty = (event, time, duration) => partyPlayer.on?.(event, Number(time) || 0, Number(duration) || 0);
    let loaded = false; // false while the invitation to a party is still on screen

    // Watch position per movie / episode (reported by Vidy events)
    const posKey = (s = state.s, e = state.e) => `cinebase.pos.${cfg.key}` + (cfg.isSeries ? `.${s}.${e}` : '');
    const resumeAt = () => {
      const together = partyPlayer.startAt?.();
      if (together != null) return together > 1 ? Math.floor(together) : null;
      if (window.cbPrefs?.get('resumeEnabled') === false) return null; // Settings → Playback: always from the start
      try {
        const key = posKey();
        const p = JSON.parse(localStorage.getItem(key) || 'null');
        if (!p || typeof p.t !== 'number' || p.t < 30) return null;
        // If watched past 90% or within last 90 seconds, episode is completed -> restart from 0:00
        if (finished(p.t, p.d)) {
          localStorage.removeItem(key);
          return null;
        }
        // If duration was not recorded but time is over 35 min on a series / 18 min on anime, likely credits -> restart from 0:00
        if (!p.d && cfg.isSeries && p.t > (cfg.anime ? 1100 : 2100)) {
          localStorage.removeItem(key);
          return null;
        }
        return Math.floor(p.t);
      } catch { return null; }
    };

    // Pop-out: the player can move into an always-on-top Document Picture-in-Picture window
    // (Chrome/Edge) or, elsewhere, a plain pop-up window. While popped out the page frame is blank.
    let pipWin = null;   // the pop-out window
    let pipFrame = null; // player iframe inside a Document PiP window (null for a plain pop-up)
    const frame = () => pipFrame || mainIframe();
    getActiveIframe = frame;
    setActiveIframe = next => { if (pipFrame && next) pipFrame = next; };

    const mirror = document.getElementById('p-mirror');
    const MIRROR_KEY = `cinebase.player.${cfg.key}`;
    const QUALITY_KEY = 'cinebase.quality';
    const mediaMount = document.getElementById('media-artplayer');
    const mediaMsg = document.getElementById('media-player-msg');
    const backupPillBtn = document.getElementById('btn-backup-player');
    let mediaArtInstance = null;
    let mediaAbort = null;

    // ---------- Which server plays: tiers (public/js/server-tiers.js) and this browser's results (server-picks.js) ----------
    const serverPicks = window.cbServerPicks || null;
    try { serverPicks?.setServerStats(JSON.parse(player.dataset.serverStats || '{}')); } catch {}
    function readPref(key) { try { return localStorage.getItem(key) || ''; } catch { return ''; } }
    let startVolumeSet = false; // Settings' volume applies to the first video of a page, not to every episode
    // With no server chosen for this title: the default from Settings, else Kari (Auto), unless Kari is known not to
    // work right now and Settings lets the player pick: then the best server there is.
    function firstServer(sel, preferred, auto) {
      const has = v => [...sel.options].some(o => o.value === v);
      if (preferred && preferred !== auto && has(preferred)) return preferred;
      if (serverPicks?.prefs.autoPick() && serverPicks.tierOf(auto) === 'not-working') {
        return serverPicks.next(sel, new Set([auto]))?.value || auto;
      }
      return auto;
    }
    const serverSelect = () => (cfg.anime ? document.getElementById('anime-server') : mirror);
    const triedServers = new Set();
    let serverRun = { id: '', at: 0, timer: 0 };
    // load() calls this. An embedded server that is still on after three minutes played; Kari reports its own picture.
    function startedServer(id) {
      clearTimeout(serverRun.timer);
      serverRun = { id, at: Date.now(), timer: 0 };
      if (!id) return;
      triedServers.add(id);
      if (serverPicks && id !== 'artplayer' && id !== 'auto') {
        serverRun.timer = setTimeout(() => { if (serverRun.id === id) serverPicks.record(id, 'ok'); }, 180000);
      }
    }
    // On to the best server not tried yet. why: 'fail' (Try another), 'report' (Report a broken stream) or 'auto'
    // (Kari found nothing that plays). A viewer's own choice is remembered for the title, the player's is not.
    function moveOn(why) {
      const sel = serverSelect();
      const from = serverRun.id || sel?.value || '';
      clearTimeout(serverRun.timer);
      if (serverPicks && from && why !== 'auto' && (why === 'report' || Date.now() - serverRun.at < 60000)) serverPicks.record(from, why);
      const nextOpt = sel && (serverPicks ? serverPicks.next(sel, triedServers.add(from)) : [...sel.options][([...sel.options].findIndex(o => o.value === sel.value) + 1) % sel.options.length]);
      if (!nextOpt) return null;
      if (cfg.anime) {
        animeProvider = nextOpt.value;
        if (why !== 'auto') try { localStorage.setItem(ANIME_SERVER_KEY, animeProvider); } catch {}
        sel.value = animeProvider;
        syncAnimeAudioHint();
      } else {
        sel.value = nextOpt.value;
        if (why !== 'auto') try { localStorage.setItem(MIRROR_KEY, sel.value); } catch {}
      }
      load(true);
      return nextOpt;
    }
    // Kari couldn't play this: say so, and (unless Settings says not to, or a party is on) go on with the next server
    let fellBack = false;
    function kariFailed(started) {
      serverPicks?.record('artplayer', 'fail', Date.now() - started);
      if (fellBack || partyPlayer.inParty || !serverPicks?.prefs.autoFallback()) return;
      fellBack = true;
      const sel = serverSelect();
      const nextOpt = sel && serverPicks.next(sel, new Set([...triedServers, sel.value]));
      if (!nextOpt) return;
      showPlayerToast(`Kari couldn't play this. Trying ${nextOpt.textContent.trim()}…`);
      setTimeout(() => { if (serverRun.id === 'artplayer' || serverRun.id === 'auto') moveOn('auto'); }, 1500);
    }
    // Kari's first picture
    function kariPlays(mount, started) {
      mount?.addEventListener('playing', () => serverPicks?.record('artplayer', 'ok', Date.now() - started), { capture: true, once: true });
    }
    let activeFilm = null; // the film Kari (Auto) is playing (openFilm), for reporting the source itself
    document.getElementById('w-report')?.addEventListener('click', async () => {
      // On Kari (Auto) the source playing is what is broken, not all of Kari: report its provider and go on with
      // Kari's next source. Only when Kari has no other does the player move to the next server.
      if (serverRun.id === 'artplayer' && activeFilm?.reportNow) {
        const r = activeFilm.reportNow();
        if (r?.provider) serverPicks?.record(r.provider, 'report');
        if (r?.next) {
          showPlayerToast(`Thanks, ${r.name} was reported. Trying ${r.next}…`);
          if (await r.switched) return;
        }
      }
      const sel = serverSelect();
      const name = [...(sel?.options || [])].find(o => o.value === (serverRun.id || sel?.value))?.textContent.trim() || 'This server';
      const nextOpt = moveOn('report');
      showPlayerToast(nextOpt ? `Thanks, ${name} was reported. Trying ${nextOpt.textContent.trim()}…` : `Thanks, ${name} was reported.`);
    });

    // A wide film of 1920 x 800 is "1080p" like any other, and so is one of 2538 x 1080
    const levelHeight = level => window.cbStreams.usualHeight(Number(level?.width) || 0, Number(level?.height) || 0);

    function parseQualityHeight(label) {
      const str = String(label || '').toLowerCase();
      if (str.includes('4k') || str.includes('2160')) return 2160;
      if (/\bfhd\b/.test(str)) return 1080;
      if (/\bhd\b/.test(str)) return 720;
      const m = str.match(/(\d{3,4})\s*p?\b/);
      return m ? Number(m[1]) : 0;
    }

    // Being sure of the language is worth 720p instead of 1080p, but not a bad picture. Who asked for a small one gets that.
    // HLS supports in-place retries. MP4 can be selected as a separate source.
    function languageTier(source, saved) {
      const rank = rankOf(source);
      const height = parseQualityHeight(source.quality);
      const asked = parseQualityHeight(saved);
      const fits = asked > 0 && asked < 720 ? height === asked : height >= 720;
      return rank < 2 && !(fits && source.isM3U8) ? 2 : rank;
    }

    function pickPreferredSource(all) {
      if (!Array.isArray(all) || !all.length) return null;
      let saved = '';
      try { saved = localStorage.getItem(QUALITY_KEY) || ''; } catch {}
      const regular = all.filter(s => !providerTier(s));
      if (regular.length) all = regular;
      const best = Math.min(...all.map(s => languageTier(s, saved)));
      const equal = all.filter(s => languageTier(s, saved) === best);
      // Prefer Kari's proxy (s.url) when available so browsers don't hit WARP/IP or missing-Referer blocks.
      // Only prefer straight host links (isFree) once Kari's monthly data guard enters 'none'.
      if (kariVideo === 'none') {
        const asked = parseQualityHeight(saved), sizeOf = s => parseQualityHeight(s.quality);
        const enough = Math.min(720, Math.max(...equal.map(sizeOf)));
        const free = equal.filter(s => isFree(s) && sizeOf(s) >= enough);
        const has = list => !asked || list.some(s => parseQualityHeight(s.quality) === asked);
        return pickBySize(free.length && (has(free) || !has(equal)) ? free : equal, saved);
      }
      const proxied = equal.filter(s => throughKari(s.url));
      const asked = parseQualityHeight(saved);
      const has = list => !asked || list.some(s => parseQualityHeight(s.quality) === asked);
      return pickBySize(proxied.length && (has(proxied) || !has(equal)) ? proxied : equal, saved);
    }
    const isFree = s => Boolean(s.directUrl) && !s.hasReferer;

    const preferredSourceUrl = s => (kariVideo !== 'none' && s.url) ? s.url : ((s.directUrl && !s.hasReferer) ? s.directUrl : s.url);

    function sizeScore(quality) {
      const h = parseQualityHeight(quality);
      if (h === 1080) return 3000;
      if (h >= 2160) return 2900;
      if (h > 1080) return 2800 + Math.min(h - 1080, 99);
      if (h === 720) return 2500;
      if (h > 720) return 2500 + Math.min(h - 720, 99);
      if (h > 0) return h;
      return /auto|default/i.test(String(quality || '')) ? 100 : 0;
    }

    function pickBySize(sources, saved) {
      const savedHeight = parseQualityHeight(saved);
      if (savedHeight > 0) {
        const exact = sources.find(s => parseQualityHeight(s.quality) === savedHeight);
        if (exact) return exact;
      }
      // Prefer 1080p -> 4K -> 1440p -> 720p -> highest numeric -> Auto/default (avoid 360p start)
      const ranked = [...sources].sort((a, b) => sizeScore(b.quality) - sizeScore(a.quality));
      return ranked[0] || sources[0];
    }

    // film: see openFilm. Anime has none.
    // A stream that refuses a part or doesn't answer is asked again and again, for a minute. Before a film plays there
    // is no patience: the next stream is tried at once. Afterwards a short break in the connection must not end it.
    const hurry = ms => ({ default: { maxTimeToFirstByteMs: 3000, maxLoadTimeMs: ms, timeoutRetry: null, errorRetry: null } });
    const HURRY = { manifestLoadPolicy: hurry(10000), playlistLoadPolicy: hurry(10000), fragLoadPolicy: hurry(15000) };
    // One stream can come under several addresses: a host's master and its sizes sit in the folder named after the
    // stream (…/hls/<id>/master.m3u8, …/hls/<id>/1080p/playlist.jpg). The family is the host and the path up to that
    // name; a proxy's address is read for the one inside. '' when the path names nothing (…/play/<token> is its own).
    function streamFamily(url) {
      try {
        let u = new URL(String(url || ''), 'https://relative.invalid/');
        const inner = u.searchParams.get('url') || '';
        if (/^https?:\/\//i.test(inner)) u = new URL(inner);
        const parts = u.pathname.split('/');
        const named = parts.findIndex(p => p.length >= 16 && /\d/.test(p) && /^[\w-]+$/.test(p));
        return named > 0 && named < parts.length - 1 ? `${u.host}${parts.slice(0, named + 1).join('/')}` : '';
      } catch {
        return '';
      }
    }

    // ArtPlayer empties its notice on every resize, and it resizes once the video's size is known (video:loadedmetadata):
    // a notice given before that was gone at once (the CAM notice, said when hls.js reads the sound tracks). It waits.
    function noticeAfterSize(art, text) {
      if (!art?.notice || art.isDestroy) return;
      if (art.video?.readyState >= 1) {
        art.notice.show = text;
        return;
      }
      art.once('video:loadedmetadata', () => setTimeout(() => { if (!art.isDestroy) art.notice.show = text; }, 0));
    }

    // How long what is playing should be, in seconds: the episode's own runtime when known, else the title's
    function expectedSeconds() {
      const ep = cfg.isSeries ? window.cbEpisodes?.cached?.(state.s)?.find?.(x => x.n === state.e) : null;
      return (Number(ep?.runtime) || Number(cfg.runtime) || 0) * 60;
    }

    // Sub or Dub, in a stream that holds both. A track picked by hand in the player's settings goes before it, until
    // Sub or Dub is chosen again.
    let animeTrackLang = '';
    function pickAnimeTrack(hls, art) {
      const list = hls.audioTracks || [];
      const track = (animeTrackLang && animeTrack(list, animeTrackLang)) || animeTrack(list, animeAudio);
      if (track) {
        if (track.id !== hls.audioTrack) hls.audioTrack = track.id;
      } else if (animeAudio === 'dub' && list.length > 1 && list.every(t => languageCode(t.lang) || languageCode(t.name))) {
        noticeAfterSize(art, 'This stream has no English dub. Try another server.');
      }
    }

    function createHlsM3u8Handler(candidateUrls, onFatalError, film) {
      return function playM3u8(video, m3u8Url, art) {
        if (art.isDestroy) return; // one second after an error Artplayer loads again, even when it is gone
        film?.trying(m3u8Url);
        if (window.Hls && window.Hls.isSupported()) {
          if (art.hls) art.hls.destroy();
          const hls = new window.Hls({
            enableWorker: true,
            lowLatencyMode: false,
            backBufferLength: 45,
            autoStartLoad: false,
            abrEwmaDefaultEstimate: 10000000, // Start HD (10 Mbps estimate) instead of low-bitrate 360p
            abrMaxWithRealBitrate: true,
            startLevel: -1,
            ...(film && HURRY)
          });
          let plays = false, refused = 0;
          // Usually up to 60 MB are loaded ahead, however short somebody looks. Through Kari only the next half minute is.
          hls.on(window.Hls.Events.MANIFEST_LOADING, (_, { url }) => {
            hls.config.maxBufferSize = throughKari(url) ? 0 : window.Hls.DefaultConfig.maxBufferSize;
          });
          hls.on(window.Hls.Events.FRAG_BUFFERED, () => {
            refused = 0;
            if (plays) return;
            plays = true;
            if (film) for (const key of Object.keys(HURRY)) hls.config[key] = window.Hls.DefaultConfig[key];
          });
          const broken = data => {
            if (data.fatal) return true;
            if (!film || !/^(?!subtitle).*(Load(Error|TimeOut)|fragParsingError)$/.test(data.details)) return false;
            if (plays && !(data.response?.code >= 400 && data.response.code < 500)) return false;
            refused++;
            return refused > (plays ? 2 : 0);
          };
          // Keep extra headroom only for UHD, respecting data saver and small devices.
          const normalAhead = hls.config.maxBufferLength;
          hls.on(window.Hls.Events.FRAG_BUFFERED, (_, { frag }) => {
            if (frag.type !== 'main') return;
            const level = hls.levels[frag.level];
            const uhd = level?.width >= 3600 || level?.height >= 2000 || video.videoWidth >= 3600;
            const constrained = navigator.connection?.saveData || (navigator.deviceMemory || 8) <= 4;
            hls.config.maxBufferLength = uhd && !constrained ? Math.max(45, normalAhead) : normalAhead;
          });
          let attemptIdx = Math.max(0, candidateUrls.indexOf(m3u8Url));
          hls.on(window.Hls.Events.AUDIO_TRACKS_UPDATED, () => {
            // New releases often come only as a copy filmed in a cinema; its sound tracks say so ("DKS CAM", "1xbet CAM")
            if (film && (hls.audioTracks || []).some(t => /\b(hd)?cam(rip)?\b/i.test(`${t.name || ''} ${t.lang || ''}`))) film.markCam?.();
            if (cfg.anime) pickAnimeTrack(hls, art); else film?.pickTrack(hls);
            art.emit?.('cb:hls-audio-updated', hls);
          });
          if (window.Hls.Events.AUDIO_TRACK_SWITCHED) {
            hls.on(window.Hls.Events.AUDIO_TRACK_SWITCHED, () => {
              film?.refresh?.();
              art.emit?.('cb:hls-audio-updated', hls);
            });
          }
          if (window.Hls.Events.SUBTITLE_TRACKS_UPDATED) {
            hls.on(window.Hls.Events.SUBTITLE_TRACKS_UPDATED, () => {
              art.emit?.('cb:hls-sub-updated', hls);
            });
          }
          // One stalled CDN must not consume the entire startup budget. Leave the
          // last alternative and already-buffered playback on normal HLS timeouts.
          let startupTimer;
          // A first piece that is still coming in is slow, not stalled: resuming deep into a film, the host often needs
          // a few seconds more for it. Cutting it there starts the next source from nothing (Cars at 63 min: 8.9s).
          let firstPiece = null;
          const arriving = () => (firstPiece?.loader?.stats?.loaded || 0) > 0;
          const cancelStartup = () => clearTimeout(startupTimer);
          hls.on(window.Hls.Events.DESTROYING, cancelStartup);
          hls.on(window.Hls.Events.FRAG_BUFFERED, cancelStartup);
          hls.on(window.Hls.Events.FRAG_LOADING, (_, { frag }) => {
            if (frag?.type === 'main' && !plays) firstPiece = frag;
          });
          hls.on(window.Hls.Events.MANIFEST_LOADING, () => {
            cancelStartup();
            firstPiece = null;
            if (!film || attemptIdx >= Math.min(2, candidateUrls.length - 1)) return;
            let waited = false;
            const check = () => {
              if (art.hls !== hls || art.isDestroy || plays || video.readyState >= 2) return;
              if (!waited && arriving()) {
                waited = true;
                startupTimer = setTimeout(check, 4000);
                return;
              }
              goOn(new Error('Slow startup'));
            };
            startupTimer = setTimeout(check, 4500);
          });
          // Some hosts promise 1080p and send 720p. A size that was picked is reported at once, but only seen from the next
          // piece on: so the picture is judged when a second piece of the same size plays.
          let piece = null;
          if (film) {
            hls.on(window.Hls.Events.FRAG_CHANGED, (_, { frag }) => {
              const second = piece?.level === frag.level && piece.sn !== frag.sn;
              piece = frag;
              if (second) setTimeout(() => {
                if (piece !== frag || video.readyState < 2 || !(video.currentTime > 0)) return;
                const real = levelHeight({ width: video.videoWidth, height: video.videoHeight });
                const declared = levelHeight(hls.levels?.[frag.level]);
                if (real >= 144 && declared > real) film.isSmaller(real);
              }, 1000);
            });
          }

          hls.on(window.Hls.Events.MANIFEST_PARSED, (_, parsed) => {
            const levels = Array.isArray(parsed?.levels) ? parsed.levels : hls.levels || [];
            if (!levels.length) {
              hls.startLoad(film?.startAt() || -1);
              return;
            }
            let saved = '';
            try { saved = localStorage.getItem(QUALITY_KEY) || ''; } catch {}
            const isAutoPref = saved.trim().toLowerCase() === 'auto';
            const targetH = parseQualityHeight(saved) || 1080;

            let bestIdx = -1;
            if (kariVideo === 'small' && !parseQualityHeight(saved) && throughKari(candidateUrls[attemptIdx])) {
              if (isAutoPref) hls.autoLevelCapping = smallLevel(levels); // a slow line goes on choosing less by itself
              else {
                hls.autoLevelCapping = -1;
                bestIdx = smallLevel(levels);
              }
            } else {
              hls.autoLevelCapping = -1;
              if (!isAutoPref) {
                // Exact saved height -> closest >= 720 (preferring 1080 then highest) -> highest height/bitrate (never default to 360p)
                const indexed = levels.map((lvl, idx) => ({
                  idx,
                  h: levelHeight(lvl) || parseQualityHeight(lvl.name) || 0,
                  bw: Number(lvl.bitrate) || 0
                }));
                const exact = indexed.find(x => x.h === targetH);
                if (exact) {
                  bestIdx = exact.idx;
                } else {
                  const hd = indexed
                    .filter(x => x.h >= 720)
                    .sort((a, b) => (a.h === 1080 ? -1 : b.h === 1080 ? 1 : (b.h - a.h) || (b.bw - a.bw)));
                  if (hd.length) bestIdx = hd[0].idx;
                  else {
                    indexed.sort((a, b) => (b.h - a.h) || (b.bw - a.bw));
                    bestIdx = indexed[0].idx;
                  }
                }
              }
            }

            if (bestIdx >= 0) {
              hls.startLevel = bestIdx;
              hls.currentLevel = bestIdx;
              hls.nextLevel = bestIdx;
              hls.loadLevel = bestIdx;
            }
            hls.startLoad(film?.startAt() || -1);

            if (levels.length > 1 && art.setting && typeof art.setting.update === 'function') {
              const items = levels
                .map((lvl, idx) => {
                  const h = levelHeight(lvl);
                  const bw = Number(lvl.bitrate) || 0;
                  const label = h ? `${h}p` : (bw ? `${Math.round(bw / 1000)}k` : `Level ${idx + 1}`);
                  return { idx, h, bw, html: label, default: bestIdx === idx };
                })
                .sort((a, b) => (b.h - a.h) || (b.bw - a.bw));
              items.push({ idx: -1, h: 0, bw: 0, html: 'Auto', default: bestIdx === -1 });

              const currentLabel = bestIdx >= 0 ? (items.find(x => x.idx === bestIdx)?.html || 'HD') : 'Auto';
              try {
                const qSetting = {
                  name: 'hls-quality',
                  html: 'Quality',
                  tooltip: currentLabel,
                  selector: items,
                  onSelect(item) {
                    hls.autoLevelCapping = -1;
                    hls.currentLevel = item.idx;
                    hls.nextLevel = item.idx;
                    hls.loadLevel = item.idx;
                    try {
                      localStorage.setItem(QUALITY_KEY, item.idx === -1 ? 'auto' : item.html);
                    } catch {}
                    return item.html;
                  }
                };
                if (typeof art.setting.find === 'function' && art.setting.find('hls-quality')) {
                  art.setting.update(qSetting);
                } else if (typeof art.setting.add === 'function') {
                  art.setting.add(qSetting);
                } else {
                  art.setting.update(qSetting);
                }
              } catch {}
            }
          });

          // A finished playlist much shorter than the title is not the title: a provider's notice video (Cno's 5-minute
          // /assets/notice-…, 31 Dec 2026) or a warning clip. On with the next stream, as with one that doesn't play.
          if (film || cfg.anime) hls.once(window.Hls.Events.LEVEL_LOADED, (_, data) => {
            const total = Number(data?.details?.totalduration) || 0;
            if (!data?.details?.endList || !total) return;
            const expected = expectedSeconds();
            if (expected >= 1200 ? total >= expected * 0.45 : total >= 150) return;
            serverPicks?.record(film?.provider?.(), 'fail');
            console.warn('Player: a', Math.round(total), 's clip instead of', Math.round(expected), 's - going on');
            if (art.notice) art.notice.show = 'That stream is only a short clip. Trying another…';
            goOn(new Error('Short clip'));
          });
          // A stream without sound: some providers hand over only the video part of a playlist (Bingr, 31 Dec 2026).
          // With another source the film goes on there, as with one that doesn't play; without, it plays on and says so.
          if (film || cfg.anime) hls.on(window.Hls.Events.BUFFER_CODECS, (_, tracks) => {
            if (!tracks?.video || tracks.audio || tracks.audiovideo) return;
            setTimeout(() => {
              // Audio in its own rendition comes later; a level that names an audio codec has some too
              if (art.hls !== hls || art.isDestroy || (hls.audioTracks || []).length || hls.levels?.some(l => l.audioCodec)) return;
              if (!film) { // anime: its other addresses, in the order of the list
                console.warn('Player: no sound in this stream');
                if (attemptIdx + 1 < candidateUrls.length) {
                  if (art.notice) art.notice.show = 'That stream has no sound. Trying another…';
                  goOn(new Error('No sound'));
                } else noticeAfterSize(art, 'This stream has no sound. Try another server.');
                return;
              }
              serverPicks?.record(film.provider?.(), 'fail');
              console.warn('Player: no sound in', film.provider?.() || 'this stream', film.hasOther?.() ? '- going on with another' : '- no other to go to');
              if (film.hasOther?.()) {
                if (art.notice) art.notice.show = 'That stream has no sound. Trying another…';
                try { hls.destroy(); } catch {}
                onFatalError(new Error('No sound'));
              } else noticeAfterSize(art, 'This stream has no sound. Try another server.');
            }, 300);
          });
          hls.on(window.Hls.Events.ERROR, (_, errData) => {
            if (film && errData?.fatal && /^subtitle/.test(errData.details)) { // the film plays without them
              hls.subtitleTrack = -1;
              hls.startLoad();
              return;
            }
            if (errData && broken(errData)) goOn(errData);
          });
          function goOn(errData) { // with the next stream
            film?.failed(candidateUrls[attemptIdx]);
            do attemptIdx++; while (kariVideo === 'none' && throughKari(candidateUrls[attemptIdx]));
            if (attemptIdx < candidateUrls.length) {
              plays = false;
              refused = 0;
              if (film) Object.assign(hls.config, HURRY);
              film?.trying(candidateUrls[attemptIdx]);
              if (film) tellParty('load'); // going on elsewhere is no jump of this viewer's
              hls.loadSource(candidateUrls[attemptIdx]);
              return;
            }
            try { hls.destroy(); } catch {}
            onFatalError(errData);
          }
          // Video through Kari is counted. When its data for this month gets tight while something plays, that goes on in
          // a smaller size, and at the end with another stream.
          hls.on(window.Hls.Events.FRAG_LOADED, async (_, { frag }) => {
            if (!throughKari(frag.url)) return;
            const before = kariVideo;
            await countKari(frag.stats?.total);
            if (kariVideo === before || art.hls !== hls || art.isDestroy || !throughKari(candidateUrls[attemptIdx])) return;
            if (kariVideo === 'none') goOn(new Error(USED_UP));
            else if (kariVideo === 'small' && !parseQualityHeight(savedQuality())) {
              if (hls.autoLevelEnabled) hls.autoLevelCapping = smallLevel(hls.levels);
              else hls.loadLevel = smallLevel(hls.levels);
            }
          });

          hls.loadSource(m3u8Url);
          hls.attachMedia(video);
          art.hls = hls;
          art.on('destroy', () => { try { hls.destroy(); } catch {} });
        } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
          video.src = m3u8Url;
        } else if (art.notice) {
          art.notice.show = 'HLS playback is not supported in this browser.';
        }
      };
    }

    function getActiveFullscreenEl() {
      return document.fullscreenElement || document.webkitFullscreenElement || (player.classList.contains('is-fs') ? player : null);
    }

    function syncFullscreenBtn() {
      const fsEl = document.getElementById('p-fullscreen');
      const isFs = Boolean(getActiveFullscreenEl());
      if (fsEl) {
        fsEl.setAttribute('aria-label', isFs ? 'Exit full screen' : 'Full screen');
        fsEl.classList.toggle('active', isFs);
      }
      player.dispatchEvent(new CustomEvent('cinebase:fschange', { detail: { isFs } }));
    }

    async function togglePlayerFullscreen() {
      const isNativeFs = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
      if (isNativeFs) {
        try {
          if (document.exitFullscreen) await document.exitFullscreen();
          else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
        } catch {}
        try { screen.orientation?.unlock?.(); } catch {}
        player.classList.remove('is-fs');
        document.body.style.overflow = '';
        syncFullscreenBtn();
        return;
      }
      if (player.classList.contains('is-fs')) {
        player.classList.remove('is-fs');
        document.body.style.overflow = '';
        syncFullscreenBtn();
        return;
      }
      // For iframe players (Vidy, P-Stream, etc.), fullscreen the iframe directly so
      // wrapper padding / container events don't interfere with the iframe's own controls.
      const mf = mainIframe();
      const target = (mf && !mf.hidden) ? mf : player;
      try {
        if (target.requestFullscreen) {
          await target.requestFullscreen();
          if (window.matchMedia?.('(pointer: coarse)').matches) {
            screen.orientation?.lock?.('landscape').catch(() => {});
          }
          return;
        }
        if (target.webkitRequestFullscreen) {
          target.webkitRequestFullscreen();
          return;
        }
      } catch {}
      // iOS iPhone Safari fallback: native <video> fullscreen if active, else fixed viewport overlay
      const v = player.querySelector('video');
      if (v && typeof v.webkitEnterFullscreen === 'function') {
        try { v.webkitEnterFullscreen(); return; } catch {}
      }
      player.classList.add('is-fs');
      document.body.style.overflow = 'hidden';
      syncFullscreenBtn();
    }

    function createArtWrapperFullscreenControl() {
      return {
        name: 'cinebase-fullscreen',
        position: 'right',
        index: 99,
        tooltip: 'Fullscreen',
        html: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/></svg>',
        click: togglePlayerFullscreen
      };
    }

    function buildCandidateUrls(sources, primary) {
      const urls = [];
      const pushUrls = s => {
        if (!s) return;
        const canUseKari = s.url && !(kariVideo === 'none' && throughKari(s.url));
        // Proxy-first in browsers: Kari sends its own IP + Referer + Sec-Fetch-Site headers,
        // avoiding "turn off WARP" and "go to the original site" blocks. Fall back to straight links.
        if (kariVideo !== 'none' && canUseKari) urls.push(s.url);
        if (s.directUrl && !s.hasReferer) urls.push(s.directUrl);
        if (kariVideo === 'none' && canUseKari) urls.push(s.url);
        if (s.directUrl && s.hasReferer) urls.push(s.directUrl);
      };
      pushUrls(primary);
      let saved = '';
      try { saved = localStorage.getItem(QUALITY_KEY) || ''; } catch {}
      sources.filter(s => s !== primary && s.isM3U8 === primary.isM3U8)
        .sort((a, b) => providerOrder(a, b) || languageTier(a, saved) - languageTier(b, saved) || (kariVideo === 'none' ? isFree(b) - isFree(a) : throughKari(b.url) - throughKari(a.url)))
        .forEach(pushUrls);
      return [...new Set(urls)];
    }

    // Symmetrically mirrored 10s rewind/forward icons with crisp clearance for "10" across all fonts
    const CB_REW_10_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M9.5 12L5 7.5 9.5 3"/><path d="M5 7.5h8.5a5 5 0 0 1 5 5 5 5 0 0 1-3.1 4.6"/><text x="6.8" y="21.5" font-size="8.2" font-weight="800" text-anchor="middle" font-family="Inter,system-ui,sans-serif" fill="currentColor" stroke="none">10</text></svg>';
    const CB_FWD_10_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 12L19 7.5 14.5 3"/><path d="M19 7.5h-8.5a5 5 0 0 0-5 5 5 5 0 0 0 3.1 4.6"/><text x="17.2" y="21.5" font-size="8.2" font-weight="800" text-anchor="middle" font-family="Inter,system-ui,sans-serif" fill="currentColor" stroke="none">10</text></svg>';

    function createArtSeekControls() {
      return [
        {
          name: 'cb-rewind',
          position: 'left',
          index: 12,
          tooltip: 'Rewind 10s',
          html: `<button type="button" class="cb-bar-seek-btn" aria-label="Rewind 10 seconds">${CB_REW_10_SVG}</button>`,
          click: function () {
            this.currentTime = Math.max(0, (Number(this.currentTime) || 0) - 10);
          }
        },
        {
          name: 'cb-forward',
          position: 'left',
          index: 13,
          tooltip: 'Forward 10s',
          html: `<button type="button" class="cb-bar-seek-btn" aria-label="Forward 10 seconds">${CB_FWD_10_SVG}</button>`,
          click: function () {
            const dur = Number(this.duration) || 0;
            this.currentTime = Math.min(dur > 0 ? dur : Infinity, (Number(this.currentTime) || 0) + 10);
          }
        },
        {
          name: 'cb-vol-slider',
          position: 'left',
          index: 21,
          html: '<div class="cb-vol-slider-wrap"><input type="range" class="cb-vol-slider" min="0" max="1" step="0.02" aria-label="Volume"></div>',
          mounted: function (el) {
            const input = el.querySelector('.cb-vol-slider');
            if (!input) return;
            const art = this;
            const paint = () => {
              const v = art.muted ? 0 : Math.max(0, Math.min(1, Number(art.volume) || 0));
              input.value = String(v);
              const pct = Math.round(v * 100);
              input.style.background = `linear-gradient(to right, #ffffff ${pct}%, rgba(255,255,255,0.3) ${pct}%)`;
            };
            input.addEventListener('input', ev => {
              ev.stopPropagation();
              const val = Number(input.value);
              art.muted = val === 0;
              art.volume = val;
              paint();
            });
            input.addEventListener('click', ev => ev.stopPropagation());
            art.on('video:volumechange', paint);
            art.on('ready', paint);
            paint();
          }
        }
      ];
    }

    const SUB_ENABLED_KEY = 'cinebase.sub.enabled';
    const SUB_LANG_KEY = 'cinebase.sub.lang';
    const SUB_SIZE_KEY = 'cinebase.sub.size';
    const SUB_COLOR_KEY = 'cinebase.sub.color';
    const SUB_BG_KEY = 'cinebase.sub.bg';
    const SUB_DELAY_KEY = 'cinebase.sub.delay';

    const SUB_SIZE_OPTIONS = [
      { id: 'small', label: 'Small' },
      { id: 'normal', label: 'Normal' },
      { id: 'large', label: 'Large' },
      { id: 'xlarge', label: 'XL' }
    ];
    const SUB_COLOR_OPTIONS = [
      { id: '#ffffff', label: 'White' },
      { id: '#ffd54f', label: 'Yellow' },
      { id: '#a8e6ff', label: 'Cyan' }
    ];
    const SUB_BG_OPTIONS = [
      { id: 'shadow', label: 'Shadow' },
      { id: 'box', label: 'Box' },
      { id: 'none', label: 'None' }
    ];
    const ONLINE_SUB_LANGS = [
      { code: 'en', label: 'English' },
      { code: 'hi', label: 'Hindi' },
      { code: 'es', label: 'Spanish' },
      { code: 'fr', label: 'French' },
      { code: 'ja', label: 'Japanese' }
    ];

    // Netflix sizes captions to the picture: its default text is about 5.7% of a 16:9 frame's height.
    // Measure against the largest 16:9 frame that fits the player, so tall phones don't get huge text.
    const SUB_FRAME_RATIO = 0.057;
    const SUB_SIZE_SCALE = { small: 0.8, normal: 1, large: 1.25, xlarge: 1.5 };
    const SUB_SIZE_MIN_PX = { small: 12, normal: 14, large: 16, xlarge: 18 };

    function subtitleFrameHeight(box) {
      const w = box?.clientWidth || window.innerWidth;
      const h = box?.clientHeight || window.innerHeight;
      return Math.min(h, w * 9 / 16);
    }

    function getSubFontSize(sizeId, box) {
      const id = Object.hasOwn(SUB_SIZE_SCALE, sizeId) ? sizeId : 'normal';
      const px = subtitleFrameHeight(box) * SUB_FRAME_RATIO * SUB_SIZE_SCALE[id];
      return `${Math.round(Math.max(SUB_SIZE_MIN_PX[id], px))}px`;
    }

    function readSubPrefs() {
      let enabled = null, lang = '', size = 'normal', color = '#ffffff', bg = 'shadow', delay = 0, bottomPct = 8;
      try {
        const rawBottom = Number(localStorage.getItem('cinebase.sub.bottomPct')); // Settings → Subtitles
        if (rawBottom >= 4 && rawBottom <= 20) bottomPct = Math.round(rawBottom);
      } catch {}
      try {
        const rawEnabled = localStorage.getItem(SUB_ENABLED_KEY);
        if (rawEnabled === '0' || rawEnabled === '1') enabled = rawEnabled;
        lang = String(localStorage.getItem(SUB_LANG_KEY) || '').trim();
        const rawSize = String(localStorage.getItem(SUB_SIZE_KEY) || '').trim().toLowerCase();
        if (SUB_SIZE_OPTIONS.some(o => o.id === rawSize)) size = rawSize;
        const rawColor = String(localStorage.getItem(SUB_COLOR_KEY) || '').trim().toLowerCase();
        if (SUB_COLOR_OPTIONS.some(o => o.id === rawColor)) color = rawColor;
        const rawBg = String(localStorage.getItem(SUB_BG_KEY) || '').trim().toLowerCase();
        if (SUB_BG_OPTIONS.some(o => o.id === rawBg)) bg = rawBg;
        const rawDelay = Number(localStorage.getItem(SUB_DELAY_KEY));
        if (Number.isFinite(rawDelay)) delay = Math.max(-5, Math.min(5, Math.round(rawDelay * 10) / 10));
      } catch {}
      return { enabled, lang, size, color, bg, delay, bottomPct };
    }

    function saveSubPref(key, value) {
      try { localStorage.setItem(key, String(value)); } catch {}
    }

    function isSafeSubtitleUrl(rawUrl) {
      const s = String(rawUrl || '').trim();
      if (!s || /[\r\n\0]/.test(s)) return false;
      if (s.startsWith('blob:')) return true;
      if (s.startsWith('/') && !s.startsWith('//')) return true;
      return /^https?:\/\//i.test(s);
    }

    function detectSubtitleType(url, hint = '') {
      const u = String(url || '').trim();
      const h = String(hint || '').trim().toLowerCase();
      if (u.startsWith('blob:')) return 'vtt';
      if (/[?&](vtt=1|convert=vtt)\b/i.test(u) || /\/api\/subtitles\/file\b/i.test(u) || /\.vtt([?#]|$)/i.test(u) || h === 'vtt') {
        return 'vtt';
      }
      if (/\.(ass|ssa)([?#]|$)/i.test(u) || h === 'ass' || h === 'ssa') return 'ass';
      if (/\.srt([?#]|$)/i.test(u) || h === 'srt') return 'srt';
      return 'vtt';
    }

    function srtToVtt(text) {
      const normalized = String(text || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
      if (/^WEBVTT(?:[\t \n]|$)/.test(normalized)) return normalized;
      const converted = normalized.replace(
        /^(\s*(?:\d{1,2}:)?\d{2}:\d{2}),(\d{3})(\s*-->\s*(?:\d{1,2}:)?\d{2}:\d{2}),(\d{3}.*)$/gm,
        '$1.$2$3.$4'
      );
      return `WEBVTT\n\n${converted.trimStart()}`;
    }

    function normalizeSubEntry(sub, source = 'api') {
      if (!sub || !isSafeSubtitleUrl(sub.url)) return null;
      const url = String(sub.url).trim();
      const rawCode = String(sub.code || sub.lang || '').trim();
      const code = languageCode(rawCode || sub.label || '') || rawCode.toLowerCase();
      const label = String(sub.label || sub.lang || (code ? languageName(code) : '') || 'Subtitles').trim();
      const providerName = typeof sub.providerName === 'string' ? sub.providerName.trim() : '';
      return {
        key: `${source}:${url}`,
        url,
        code,
        label,
        default: Boolean(sub.default),
        providerName,
        source,
        type: detectSubtitleType(url, sub.format || sub.type)
      };
    }

    function pickBestSubTrack(tracks, savedLang = '') {
      if (!Array.isArray(tracks) || !tracks.length) return null;
      tracks = [...tracks].sort(providerOrder);
      const wantedRaw = String(savedLang || '').trim().toLowerCase();
      if (wantedRaw) {
        const wantedCode = languageCode(wantedRaw);
        const byCode = wantedCode && tracks.find(t => (t.code && t.code.toLowerCase() === wantedCode) || (languageCode(t.label) === wantedCode));
        if (byCode) return byCode;
        const byExact = tracks.find(t => String(t.code || '').toLowerCase() === wantedRaw || String(t.label || '').toLowerCase() === wantedRaw);
        if (byExact) return byExact;
        if (wantedRaw.length >= 2) {
          const byPart = tracks.find(t => String(t.label || '').toLowerCase().includes(wantedRaw));
          if (byPart) return byPart;
        }
      }
      // No language chosen yet: the browser's own, then English, before what a provider marks default (Miruro marks
      // Chinese for some anime, 31 Dec 2026)
      const browserLang = typeof navigator !== 'undefined' ? String(navigator.language || '').slice(0, 2).toLowerCase() : '';
      for (const want of [browserLang, 'en']) {
        const hit = want && tracks.find(t => String(t.code || '').toLowerCase() === want || languageCode(t.label) === want);
        if (hit) return hit;
      }
      const preferred = tracks.find(t => t.default);
      const code = preferred && languageCode(preferred.code || preferred.lang || preferred.label);
      return (code && tracks.find(t => languageCode(t.code || t.lang || t.label) === code)) || preferred || tracks[0] || null;
    }

    // Stage captions beside the current track. A failed request must leave working CC intact.
    async function prepareCaption(video, track, signal) {
      const response = await fetch(track.url, { signal });
      if (!response.ok) throw Error('Caption request failed');
      const raw = await response.text();
      signal.throwIfAborted();
      // What the file is, not only what its address says: some providers send ASS (Aegisub) under an address with
      // no .ass and as application/octet-stream, and read as SRT it has no lines at all
      const isAss = track.type === 'ass' || /^\uFEFF?\s*\[Script Info\]/i.test(raw) || /^\[Events\]\s*$/im.test(raw);
      const vtt = isAss ? window.Artplayer.utils.assToVtt(raw) : srtToVtt(raw);
      const el = document.createElement('track');
      el.kind = 'metadata';
      el.label = track.label;
      el.src = URL.createObjectURL(new Blob([vtt], { type: 'text/vtt' }));
      try {
        await new Promise((resolve, reject) => {
          el.onload = resolve;
          el.onerror = reject;
          signal.addEventListener('abort', reject, { once: true });
          video.append(el);
          el.track.mode = 'hidden';
        });
        signal.throwIfAborted();
        if (!el.track.cues?.length) throw Error('No caption cues');
        // A trailer's lines under the title's name: Catflix's English for Avengers: Doomsday ends at 1:41 of 2h22m.
        // A file the viewer loaded is theirs to judge.
        const expected = expectedSeconds();
        const lastLine = el.track.cues[el.track.cues.length - 1].endTime;
        if (track.source !== 'local' && expected >= 1200 && lastLine < Math.min(expected * 0.25, 900)) throw Error('Captions of a trailer');
        return el;
      } catch (err) {
        el.remove();
        URL.revokeObjectURL(el.src);
        throw err;
      } finally {
        el.onload = el.onerror = null;
      }
    }

    function captionChoices(track, tracks) {
      const code = languageCode(track.code || track.label);
      if (!code || track.source === 'local') return [track];
      const seen = new Set([track.url]);
      const choices = [track];
      for (const other of [...tracks].sort(providerOrder)) {
        if (seen.has(other.url) || other.source === 'local' ||
            languageCode(other.code || other.label) !== code) continue;
        seen.add(other.url);
        choices.push(other);
        if (choices.length === 5) break; // providers send junk under a language's name too (31 Dec 2026)
      }
      return choices;
    }

    function applySubtitleStyleToEl(art, prefs) {
      if (!art) return;
      const delay = Math.max(-5, Math.min(5, Number(prefs?.delay) || 0));
      const track = art.template?.$track;
      if (track && (track.offset || 0) !== delay && art.duration > 0 && track.track?.cues?.length) {
        art.subtitleOffset = delay;
      }
      const el = art.template?.$subtitle;
      if (!el) return;
      const box = art.template?.$player;
      el.style.color = prefs?.color || '#ffffff';
      el.style.fontSize = getSubFontSize(prefs?.size || 'normal', box);
      // Sit captions about 8% up the frame, as Netflix does, instead of hugging the bottom edge (Settings can move it).
      const lift = (Number(prefs?.bottomPct) || 8) / 100;
      el.style.setProperty('--art-subtitle-bottom', `${Math.round(Math.max(15, subtitleFrameHeight(box) * lift))}px`);
      el.style.textShadow = '';
      el.style.background = '';
      el.style.padding = '';
      el.style.borderRadius = '';
      const bg = prefs?.bg || 'shadow';
      el.classList.remove('cb-sub-bg-shadow', 'cb-sub-bg-box', 'cb-sub-bg-none');
      el.classList.add(`cb-sub-bg-${bg}`);
    }

    function showPlayerToast(text) {
      if (!player || !text) return;
      let toast = player.querySelector('.cb-player-toast');
      if (!toast) {
        toast = document.createElement('div');
        toast.className = 'cb-player-toast';
        toast.setAttribute('role', 'status');
        player.append(toast);
      }
      toast.textContent = text;
      toast.classList.add('show');
      clearTimeout(toast._timer);
      toast._timer = setTimeout(() => toast.classList.remove('show'), 2800);
    }

    function buildArtBaseOptions({ container, primary, sources, startUrl, candidateUrls, defaultSub, onFatalError, film, extra }) {
      const subPrefs = readSubPrefs();
      const opts = {
        container,
        url: startUrl,
        type: primary.isM3U8 ? 'm3u8' : '',
        theme: '#f5b301',
        volume: 0.9,
        autoplay: true,
        pip: true,
        setting: true,
        playbackRate: true,
        aspectRatio: true,
        fullscreen: false, // Use #player wrapper fullscreen so auto-next keeps fullscreen
        fullscreenWeb: false, // Single clean fullscreen control (cinebase-fullscreen)
        miniProgressBar: false,
        contextmenu: [], // Hide consumer-unfriendly ArtPlayer 5.4.0 / Video Info menu
        playsInline: true,
        subtitleOffset: false, // Our controls set the numeric delay on the player instance.
        controls: [...createArtSeekControls(), createArtWrapperFullscreenControl()],
        // No `quality` here: Artplayer would put its own button in the bar, next to ours (cb-quality)
        customType: {
          m3u8: createHlsM3u8Handler(candidateUrls, onFatalError, film)
        },
        ...extra
      };
      if (defaultSub && isSafeSubtitleUrl(defaultSub.url)) {
        opts.subtitle = {
          url: '', // The CC controller validates the initial track too.
          name: defaultSub.label || defaultSub.lang || 'Subtitles',
          type: detectSubtitleType(defaultSub.url, defaultSub.format || defaultSub.type),
          encoding: 'utf-8',
          escape: true,
          style: { color: subPrefs.color, fontSize: getSubFontSize(subPrefs.size, container) }
        };
      }
      return opts;
    }

    function finished(time, duration) {
      return Number.isFinite(duration) && duration > 60 &&
        (time / duration >= 0.9 || (duration > 180 && time >= duration - 90));
    }

    function validMarker(seg) {
      return Boolean(seg && ['intro', 'recap', 'outro', 'preview'].includes(String(seg.type).toLowerCase()) &&
        seg.start != null && seg.end != null && Number.isFinite(+seg.start) && +seg.start >= 0 &&
        Number.isFinite(+seg.end) && +seg.end > +seg.start);
    }

    // A detached or disabled TextTrack can expose null cue lists during HLS changes.
    // Artplayer 5.4 assumes they are iterable. Keep the workaround local to this instance.
    function guardCueLists(subtitle) {
      if (!subtitle || !Object.isExtensible(subtitle)) return;
      const proto = Object.getPrototypeOf(subtitle);
      for (const name of ['cues', 'activeCues']) {
        const get = proto && Object.getOwnPropertyDescriptor(proto, name)?.get;
        if (!get || Object.hasOwn(subtitle, name)) continue;
        Object.defineProperty(subtitle, name, {
          configurable: true,
          get() { return this.textTrack?.[name] == null ? [] : get.call(this); }
        });
      }
    }

    function attachArtCommonEvents(art, resumeTime, { onError, onReadyExtra, initialSkipTimes = [], qualityLabel = '', film, sources = [], candidateUrls = null, currentSource = null, initialSubtitles = [], subtitleQuery = null, onSubtitleController = null } = {}) {
      guardCueLists(art.subtitle);
      // Artplayer shows a line exactly as the file has it. Each line is cleaned once, just before it is first drawn.
      const cleaned = new WeakSet();
      art.on('subtitleBeforeUpdate', cues => {
        for (const cue of cues || []) {
          if (!cue || cleaned.has(cue)) continue;
          cleaned.add(cue);
          const text = window.cbStreams.plainCaption(cue.text);
          if (text !== cue.text) try { cue.text = text; } catch {}
        }
      });
      art.on('video:seeked', () => {
        if (art.template.$track?.readyState === 2) art.subtitle.update();
      });
      // Settings → Player: the speed every video starts at, and the volume a page starts at when one was chosen
      art.on('ready', () => {
        const P = window.cbPrefs;
        if (!P) return;
        const rate = P.get('playbackRate');
        if (rate !== 1) art.playbackRate = rate;
        if (!startVolumeSet && readPref('cinebase.volume')) art.volume = P.get('volume') / 100;
        startVolumeSet = true;
      });
      let activeAnimeSource = currentSource || sources[0] || null;
      for (const [name, event] of [['play', 'play'], ['pause', 'pause'], ['seeked', 'seeked'], ['timeupdate', 'time'], ['ended', 'ended']]) {
        art.on(`video:${name}`, () => tellParty(event, art.currentTime, art.duration));
      }
      art.on('quality', item => {
        tellParty('switch');
        if (item?.html) try { localStorage.setItem(QUALITY_KEY, item.html); } catch {}
      });
      art.on('video:error', () => { if (onError) onError(); });
      art.on('ready', () => {
        if (resumeTime && resumeTime > 0 && !(film && art.currentTime > 1)) art.currentTime = resumeTime; // a film starts there
        tellParty('ready', art.currentTime, art.duration);
        if (onReadyExtra) onReadyExtra();
      });
      if (film) art.on('video:seeking', () => film.at(art.currentTime));
      art.on('video:timeupdate', () => {
        if (art.video?.readyState < 2) return; // changing to another stream: it says 0 for a moment
        const currentTime = Number(art.currentTime);
        const duration = Number(art.duration);
        if (!Number.isFinite(currentTime)) return;
        film?.at(currentTime);
        const isNearEnd = finished(currentTime, duration);
        if (isNearEnd) {
          if (cfg.isSeries && autoNext) window._cinebasePrepareNext?.();
          try { localStorage.removeItem(posKey(state.s, state.e)); } catch {}
          lastSaved = 0;
          syncHistoryToServer(duration || currentTime, duration);
        } else if (currentTime >= 30 && Math.abs(currentTime - lastSaved) >= 5) {
          lastSaved = currentTime;
          try {
            localStorage.setItem(posKey(state.s, state.e), JSON.stringify({
              t: currentTime,
              d: Number.isFinite(duration) && duration > 0 ? duration : null
            }));
          } catch {}
          syncHistoryToServer(currentTime, duration);
        }
      });
      art.on('video:ended', () => {
        const dur = Number(art.duration) || 0;
        try { localStorage.removeItem(posKey(state.s, state.e)); } catch {}
        lastSaved = 0;
        syncHistoryToServer(dur, dur);
        if (cfg.isSeries && autoNext && typeof window._cinebaseStepNext === 'function') {
          // Up Next counts down first when a skin offers it (player-skins.js, Settings → Playback)
          (window.cbUpNext || (go => go()))(() => window._cinebaseStepNext());
        }
      });

      // Mobile fix: Artplayer v5 leaves controls.isHover=true and .art-hover stuck after
      // synthetic mouse events from touch taps, and video:resize / video:seeked re-show
      // controls/mask while playing — causing fullscreen controls to stay stuck on screen.
      const CONTROL_HIDE_MS = window.cbPrefs?.get('controlsHideMs') || 3000; // Settings → Player
      const isTouchUI = () => Boolean(window.matchMedia?.('(hover: none), (pointer: coarse)').matches);
      let hideTimer = null;
      let hoverClearTimer = null;

      function clearTouchHover() {
        if (!isTouchUI()) return;
        if (art.controls) art.controls.isHover = false;
        const el = art.template?.$player;
        if (el) el.classList.remove('art-hover');
      }

      function scheduleTouchClear() {
        clearTimeout(hoverClearTimer);
        if (!isTouchUI()) return;
        hoverClearTimer = setTimeout(clearTouchHover, 60);
      }

      function canAutoHide() {
        return Boolean(
          art.playing &&
          art.controls?.show &&
          !art.setting?.show &&
          !art.isInput &&
          !art.isLock &&
          !art.template?.$player?.classList.contains('cb-pop-open') // a skin's menu is open (player-skins.js)
        );
      }

      function scheduleAutoHide(delay = CONTROL_HIDE_MS) {
        clearTimeout(hideTimer);
        if (!isTouchUI() || !art.playing || !art.controls?.show) return;
        hideTimer = setTimeout(() => {
          if (art.isDestroy) return;
          clearTouchHover();
          if (canAutoHide()) {
            art.controls.show = false;
            if (art.mask?.show) art.mask.show = false;
          }
        }, delay);
      }

      art.on('control', show => {
        if (!isTouchUI()) return;
        if (show) {
          scheduleTouchClear();
          scheduleAutoHide(CONTROL_HIDE_MS);
        } else {
          clearTimeout(hideTimer);
          clearTouchHover();
        }
      });
      art.on('video:playing', () => {
        if (!isTouchUI()) return;
        scheduleTouchClear();
        if (art.mask?.show) art.mask.show = false;
        scheduleAutoHide(CONTROL_HIDE_MS);
      });
      art.on('video:seeked', () => {
        if (!isTouchUI() || !art.playing) return;
        scheduleTouchClear();
        if (art.mask?.show) art.mask.show = false;
        scheduleAutoHide(CONTROL_HIDE_MS);
      });
      art.on('video:pause', () => {
        clearTimeout(hideTimer);
      });
      art.on('setting', show => {
        if (!isTouchUI()) return;
        if (show) clearTimeout(hideTimer);
        else scheduleAutoHide(CONTROL_HIDE_MS);
      });
      const onMobileLayoutChange = () => {
        if (!isTouchUI()) return;
        scheduleTouchClear();
        if (art.playing) {
          if (art.mask?.show) art.mask.show = false;
          scheduleAutoHide(2500);
        }
      };
      art.on('resize', onMobileLayoutChange);
      art.on('fullscreenWeb', onMobileLayoutChange);
      player.addEventListener('cinebase:fschange', onMobileLayoutChange);

      const artPlayerEl = art.template?.$player;
      const onTouchInteract = () => {
        if (!isTouchUI()) return;
        scheduleTouchClear();
        if (art.playing && art.controls?.show) {
          scheduleAutoHide(CONTROL_HIDE_MS);
        }
      };
      if (artPlayerEl) {
        artPlayerEl.addEventListener('touchend', onTouchInteract, { passive: true });
      }

      art.on('destroy', () => {
        clearTimeout(hideTimer);
        clearTimeout(hoverClearTimer);
        player.removeEventListener('cinebase:fschange', onMobileLayoutChange);
        if (artPlayerEl) {
          artPlayerEl.removeEventListener('touchend', onTouchInteract);
        }
      });

      // CineBase Cinema UI: scrim + top info bar + floating center controls (-10s / Play-Pause / +10s)
      const AUTO_SKIP_KEY = 'cinebase.autoSkip';
      let autoSkip = false;
      try { autoSkip = localStorage.getItem(AUTO_SKIP_KEY) === 'true'; } catch {}
      window.cbPrefs?.onChange(name => { if (!art.isDestroy && (name === 'autoSkip' || name === '*')) autoSkip = window.cbPrefs.get('autoSkip'); });
      let skipMarkers = Array.isArray(initialSkipTimes)
        ? initialSkipTimes
          .filter(validMarker)
          .map(seg => {
            const rawType = String(seg.type || '').toLowerCase();
            const t = rawType === 'outro' ? 'outro' : (rawType === 'recap' ? 'recap' : (rawType === 'preview' ? 'preview' : 'intro'));
            return {
              type: t,
              label: seg.label || (t === 'outro' ? 'Skip Credits' : (t === 'recap' ? 'Skip Recap' : (t === 'preview' ? 'Skip Preview' : 'Skip Intro'))),
              start: Number(seg.start),
              end: Number(seg.end)
            };
          })
        : [];
      let skippedSet = new Set();
      let activeSkipMarker = null;
      let skipFetchAbort = null;
      let skipBtn = null;
      let centerEl = null;
      let scrimEl = null;
      let topEl = null;

      if (artPlayerEl) {
        artPlayerEl.classList.add('cb-art-enhanced');

        // Soft top/bottom clear-center gradient scrim (cinejoy.pk style)
        scrimEl = document.createElement('div');
        scrimEl.className = 'cb-art-scrim';
        artPlayerEl.append(scrimEl);

        // Minimal top bar: back button (exits fullscreen) + centered title
        topEl = document.createElement('div');
        topEl.className = 'cb-art-top';
        const backBtn = document.createElement('button');
        backBtn.type = 'button';
        backBtn.className = 'cb-art-back';
        backBtn.setAttribute('aria-label', 'Back');
        backBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m12 19-7-7 7-7"/><path d="M19 12H5"/></svg>';
        backBtn.addEventListener('click', ev => {
          ev.stopPropagation();
          ev.currentTarget.blur();
          if (getActiveFullscreenEl()) togglePlayerFullscreen();
          else history.back();
        });

        const titleSpan = document.createElement('span');
        titleSpan.className = 'cb-art-title';
        const rawTitle = cfg.title || 'Playing';
        titleSpan.textContent = cfg.isSeries
          ? `${rawTitle} · ${cfg.anime ? `Ep ${state.e || 1}` : `S${state.s || 1} E${state.e || 1}`}`
          : rawTitle;
        const spacer = document.createElement('span');
        topEl.append(backBtn, titleSpan, spacer);
        artPlayerEl.append(topEl);

        // Mobile-only bare white center controls (matches cinejoy.pk mobile screenshots)
        centerEl = document.createElement('div');
        centerEl.className = 'cb-art-center';
        const PLAY_SOLID = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7.5 4.8a1.2 1.2 0 0 1 1.82-1.02l11.2 7.2a1.2 1.2 0 0 1 0 2.04l-11.2 7.2A1.2 1.2 0 0 1 7.5 19.2V4.8z"/></svg>';
        const PAUSE_SOLID = '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4.4" height="16" rx="1.4"/><rect x="13.6" y="4" width="4.4" height="16" rx="1.4"/></svg>';

        const mRew = document.createElement('button');
        mRew.type = 'button';
        mRew.className = 'cb-m-btn';
        mRew.setAttribute('aria-label', 'Rewind 10 seconds');
        mRew.innerHTML = CB_REW_10_SVG;

        const mPlay = document.createElement('button');
        mPlay.type = 'button';
        mPlay.className = 'cb-m-btn cb-m-btn-main';
        mPlay.setAttribute('aria-label', 'Play or pause');
        mPlay.innerHTML = art.playing ? PAUSE_SOLID : PLAY_SOLID;

        const mFwd = document.createElement('button');
        mFwd.type = 'button';
        mFwd.className = 'cb-m-btn';
        mFwd.setAttribute('aria-label', 'Forward 10 seconds');
        mFwd.innerHTML = CB_FWD_10_SVG;

        const syncMobilePlay = () => {
          mPlay.innerHTML = art.playing ? PAUSE_SOLID : PLAY_SOLID;
        };
        mRew.addEventListener('click', ev => {
          ev.stopPropagation();
          ev.currentTarget.blur();
          art.currentTime = Math.max(0, (Number(art.currentTime) || 0) - 10);
          scheduleTouchClear();
          scheduleAutoHide(CONTROL_HIDE_MS);
        });
        mFwd.addEventListener('click', ev => {
          ev.stopPropagation();
          ev.currentTarget.blur();
          const dur = Number(art.duration) || 0;
          art.currentTime = Math.min(dur > 0 ? dur : Infinity, (Number(art.currentTime) || 0) + 10);
          scheduleTouchClear();
          scheduleAutoHide(CONTROL_HIDE_MS);
        });
        mPlay.addEventListener('click', ev => {
          ev.stopPropagation();
          ev.currentTarget.blur();
          if (art.playing) art.pause();
          else art.play();
          scheduleTouchClear();
          scheduleAutoHide(CONTROL_HIDE_MS);
        });
        centerEl.append(mRew, mPlay, mFwd);
        artPlayerEl.append(centerEl);
        art.on('video:play', syncMobilePlay);
        art.on('video:playing', syncMobilePlay);
        art.on('video:pause', syncMobilePlay);
        art.on('video:ended', syncMobilePlay);
        art.on('ready', syncMobilePlay);

        const SKIP_ICON = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M5 5.5a1 1 0 0 1 1.56-.83l8.5 6a1 1 0 0 1 0 1.66l-8.5 6A1 1 0 0 1 5 17.5v-12zM17 5h2v14h-2V5z"/></svg>';

        // Floating Skip Intro / Outro / Recap button — dual-layer clip-path with smooth rAF interpolation
        skipBtn = document.createElement('button');
        skipBtn.type = 'button';
        skipBtn.className = 'cb-skip-btn';
        skipBtn.hidden = true;
        const skipBase = document.createElement('span');
        skipBase.className = 'cb-skip-base';
        const skipOverlay = document.createElement('span');
        skipOverlay.className = 'cb-skip-overlay';
        skipBtn.append(skipBase, skipOverlay);
        const fillSkipLayer = (layer, text) => {
          layer.replaceChildren();
          const s = document.createElement('span');
          s.textContent = text;
          const ic = document.createElement('span');
          ic.innerHTML = SKIP_ICON;
          layer.append(s, ic.firstChild);
        };
        skipBtn.setSkipLabel = (text) => {
          fillSkipLayer(skipBase, text);
          fillSkipLayer(skipOverlay, text);
        };
        let skipRafId = null;
        let skipAnchorTime = 0;
        let skipAnchorPerf = 0;
        skipBtn.setSkipProgress = (pct) => {
          const ratio = Math.max(0, Math.min(1, pct / 100));
          skipBtn.style.setProperty('--skip-p', ratio.toFixed(4));
        };
        skipBtn.syncAnchor = (videoTime, force = false) => {
          const next = Number(videoTime) || 0;
          if (!force && skipRafId) {
            const est = skipAnchorTime + ((performance.now() - skipAnchorPerf) / 1000) * (Number(art.playbackRate) || 1);
            // Ignore tiny <0.35s timeupdate jitter so the 60fps sweep never stutters backwards
            if (Math.abs(est - next) < 0.35) return;
          }
          skipAnchorTime = next;
          skipAnchorPerf = performance.now();
        };
        skipBtn.startSmoothFill = () => {
          if (skipRafId) return;
          skipBtn.syncAnchor(art.currentTime, true);
          const tick = () => {
            if (!activeSkipMarker || !art.playing || art.isDestroy) {
              skipRafId = null;
              return;
            }
            const elapsed = ((performance.now() - skipAnchorPerf) / 1000) * (Number(art.playbackRate) || 1);
            const smoothCur = Math.min(activeSkipMarker.end, skipAnchorTime + Math.max(0, elapsed));
            const segDur = Math.max(0.1, activeSkipMarker.end - activeSkipMarker.start);
            skipBtn.setSkipProgress(((smoothCur - activeSkipMarker.start) / segDur) * 100);
            skipRafId = requestAnimationFrame(tick);
          };
          skipRafId = requestAnimationFrame(tick);
        };
        skipBtn.stopSmoothFill = () => {
          if (skipRafId) {
            cancelAnimationFrame(skipRafId);
            skipRafId = null;
          }
        };
        art.on('video:playing', () => { if (activeSkipMarker) skipBtn.startSmoothFill(); });
        art.on('video:pause', () => skipBtn.stopSmoothFill());
        art.on('video:seeking', () => skipBtn.stopSmoothFill());
        art.on('video:seeked', () => { if (activeSkipMarker && art.playing) skipBtn.startSmoothFill(); });
        art.on('video:ended', () => {
          activeSkipMarker = null;
          skipBtn.hidden = true;
          skipBtn.stopSmoothFill();
        });
        art.on('destroy', () => skipBtn.stopSmoothFill());
        skipBtn.addEventListener('click', ev => {
          ev.stopPropagation();
          ev.currentTarget.blur();
          if (!activeSkipMarker) return;
          const m = activeSkipMarker;
          skippedSet.add(`${m.type}:${m.start}`);
          skipBtn.hidden = true;
          activeSkipMarker = null;
          if (skipBtn.stopSmoothFill) skipBtn.stopSmoothFill();
          if (m.type === 'outro' && cfg.isSeries && typeof window._cinebaseStepNext === 'function') {
            window._cinebaseStepNext();
            return;
          }
          art.currentTime = m.end;
          if (art.notice) art.notice.show = m.label.replace('Skip ', 'Skipped ');
          scheduleTouchClear();
          scheduleAutoHide(CONTROL_HIDE_MS);
        });
        artPlayerEl.append(skipBtn);

        // Mobile-only double-tap left/right to seek 10s (no text notice)
        const pulseLeft = document.createElement('div');
        pulseLeft.className = 'cb-dtap-pulse left';
        pulseLeft.innerHTML = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M11 18V6l-8.5 6 8.5 6zm.5-6l8.5 6V6l-8.5 6z"/></svg>';
        const pulseRight = document.createElement('div');
        pulseRight.className = 'cb-dtap-pulse right';
        pulseRight.innerHTML = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M4 18l8.5-6L4 6v12zm9-12v12l8.5-6L13 6z"/></svg>';
        artPlayerEl.append(pulseLeft, pulseRight);

        const triggerPulse = el => {
          el.classList.remove('show');
          void el.offsetWidth;
          el.classList.add('show');
        };

        let lastTapTime = 0;
        let lastTapSide = '';
        const onDoubleTapSeek = (ev) => {
          if (!isTouchUI() || art.isLock || art.setting?.show || window.cbPrefs?.get('doubleTapSeek') === false) return;
          if (ev.target.closest?.('.art-bottom, .cb-skip-btn, .art-settings, .cb-art-back')) return;
          const touch = ev.changedTouches?.[0];
          if (!touch) return;
          const rect = artPlayerEl.getBoundingClientRect();
          if (!rect.width) return;
          const relX = (touch.clientX - rect.left) / rect.width;
          const side = relX <= 0.35 ? 'left' : (relX >= 0.65 ? 'right' : '');
          if (!side) {
            lastTapTime = 0;
            lastTapSide = '';
            return;
          }
          const now = Date.now();
          if (side === lastTapSide && now - lastTapTime < 320) {
            lastTapTime = 0;
            lastTapSide = '';
            const delta = side === 'left' ? -10 : 10;
            const dur = Number(art.duration) || 0;
            art.currentTime = Math.max(0, Math.min(dur > 0 ? dur : Infinity, (Number(art.currentTime) || 0) + delta));
            triggerPulse(side === 'left' ? pulseLeft : pulseRight);
            scheduleTouchClear();
            if (art.playing) scheduleAutoHide(CONTROL_HIDE_MS);
          } else {
            lastTapTime = now;
            lastTapSide = side;
          }
        };
        artPlayerEl.addEventListener('touchend', onDoubleTapSeek, { passive: true });
        art.on('destroy', () => {
          artPlayerEl.removeEventListener('touchend', onDoubleTapSeek);
          pulseLeft.remove();
          pulseRight.remove();
        });
      }

      // Optional Auto-skip setting (OFF by default)
      function addAutoSkipSetting() {
        try {
          if (!art.setting || typeof art.setting.add !== 'function') return;
          art.setting.add({
            name: 'auto-skip-intros',
            html: 'Auto-skip Intros',
            tooltip: autoSkip ? 'On' : 'Off',
            switch: autoSkip,
            onSwitch(item) {
              const next = !item.switch;
              autoSkip = next;
              try { localStorage.setItem(AUTO_SKIP_KEY, next ? 'true' : 'false'); } catch {}
              item.tooltip = next ? 'On' : 'Off';
              return next;
            }
          });
        } catch {}
      }

      function renderSkipMarkers() {
        const dur = Number(art.duration) || 0;
        const bar = artPlayerEl?.querySelector('.art-control-progress-inner');
        if (!bar || !dur) return;
        bar.querySelectorAll('.cb-skip-marker').forEach(n => n.remove());
        for (const m of skipMarkers) {
          const leftPct = Math.max(0, Math.min(100, (m.start / dur) * 100));
          const widthPct = Math.max(0.5, Math.min(100 - leftPct, ((m.end - m.start) / dur) * 100));
          const el = document.createElement('span');
          el.className = 'cb-skip-marker';
          el.dataset.type = m.type;
          el.style.left = `${leftPct}%`;
          el.style.width = `${widthPct}%`;
          bar.append(el);
        }
      }

      async function loadSkipMarkers() {
        if (!cfg.isSeries && !cfg.anime) return;
        try {
          if (skipFetchAbort) skipFetchAbort.abort();
          skipFetchAbort = new AbortController();
          const qs = new URLSearchParams({
            type: cfg.anime ? 'anime' : 'series',
            title: cfg.title || '',
            season: String(state.s || 1),
            episode: String(state.e || 1)
          });
          if (cfg.anime && cfg.id) qs.set('anilistId', String(cfg.id));
          if (cfg.tmdbId) qs.set('tmdbId', String(cfg.tmdbId));
          else if (!cfg.anime && cfg.id) qs.set('tmdbId', String(cfg.id));
          const dur = Number(art.duration) || 0;
          if (dur > 0) qs.set('duration', String(Math.floor(dur)));
          const res = await fetch(`/api/skip?${qs.toString()}`, { signal: skipFetchAbort.signal });
          if (!res.ok) return;
          const data = await res.json();
          if (Array.isArray(data?.markers)) {
            skipMarkers = data.markers.filter(validMarker);
            skippedSet = new Set();
            renderSkipMarkers();
          }
        } catch {}
      }

      art.on('ready', () => {
        addAutoSkipSetting();
        if (skipMarkers.length) renderSkipMarkers();
        else loadSkipMarkers();
      });
      art.on('video:loadedmetadata', renderSkipMarkers);
      art.on('video:durationchange', renderSkipMarkers);

      art.on('video:timeupdate', () => {
        if (!skipMarkers.length || !skipBtn) return;
        const cur = Number(art.currentTime) || 0;
        const match = skipMarkers.find(m => (!Number.isFinite(art.duration) || m.end <= art.duration + 1) && cur >= m.start && cur < m.end - 0.5);
        if (!match) {
          if (activeSkipMarker) {
            activeSkipMarker = null;
            skipBtn.hidden = true;
            if (skipBtn.stopSmoothFill) skipBtn.stopSmoothFill();
          }
          return;
        }
        const key = `${match.type}:${match.start}`;
        if (autoSkip && !skippedSet.has(key) && art.playing) {
          skippedSet.add(key);
          art.currentTime = match.end;
          skipBtn.hidden = true;
          activeSkipMarker = null;
          if (skipBtn.stopSmoothFill) skipBtn.stopSmoothFill();
          if (art.notice) art.notice.show = match.label.replace('Skip ', 'Skipped ');
          return;
        }
        if (activeSkipMarker !== match) {
          activeSkipMarker = match;
          const pillLabel = (match.type === 'outro' && cfg.isSeries) ? 'Next Episode' : match.label;
          skipBtn.setSkipLabel(pillLabel);
          skipBtn.hidden = false;
          if (art.playing && skipBtn.startSmoothFill) skipBtn.startSmoothFill();
        }
        const segDur = Math.max(0.1, match.end - match.start);
        if (skipBtn.syncAnchor) skipBtn.syncAnchor(cur);
        if (!art.playing) {
          skipBtn.setSkipProgress(((cur - match.start) / segDur) * 100);
        }
      });

      art.on('destroy', () => {
        if (skipFetchAbort) try { skipFetchAbort.abort(); } catch {}
        if (scrimEl) scrimEl.remove();
        if (topEl) topEl.remove();
        if (centerEl) centerEl.remove();
        if (skipBtn) skipBtn.remove();
      });

      // Desktop seekbar hover frame preview (rounded card above the 20:22 timestamp pill).
      // Uses a lightweight hidden <video> + <canvas> on hover when direct CORS allows it.
      if (artPlayerEl && window.matchMedia?.('(hover: hover) and (pointer: fine)').matches) {
        const previewBox = document.createElement('div');
        previewBox.className = 'cb-seek-preview';
        const previewCanvas = document.createElement('canvas');
        previewCanvas.width = 168;
        previewCanvas.height = 94;
        previewBox.append(previewCanvas);
        const ctx2d = previewCanvas.getContext('2d');
        artPlayerEl.append(previewBox);

        let ghostVideo = null;
        let ghostReady = false;
        let ghostBlocked = false;
        let seekDebounce = null;
        let lastTargetSec = -1;

        const initGhost = () => {
          if (ghostVideo || ghostBlocked) return;
          const mainVideo = art.template?.$video;
          const srcUrl = art.option?.url || '';
          if (!mainVideo || !srcUrl || art.option?.type === 'm3u8') {
            ghostBlocked = true;
            return;
          }
          ghostVideo = document.createElement('video');
          ghostVideo.crossOrigin = 'anonymous';
          ghostVideo.muted = true;
          ghostVideo.preload = 'metadata';
          ghostVideo.src = srcUrl;
          ghostVideo.addEventListener('loadedmetadata', () => { ghostReady = true; });
          ghostVideo.addEventListener('error', () => { ghostBlocked = true; previewBox.classList.remove('show'); });
          ghostVideo.addEventListener('seeked', () => {
            if (!ctx2d || !ghostVideo) return;
            try {
              ctx2d.drawImage(ghostVideo, 0, 0, previewCanvas.width, previewCanvas.height);
              previewBox.classList.add('show');
            } catch {
              ghostBlocked = true;
              previewBox.classList.remove('show');
            }
          });
        };

        const progressEl = artPlayerEl.querySelector('.art-control-progress');
        const onProgMove = (ev) => {
          const dur = Number(art.duration) || 0;
          if (!progressEl || !dur || ghostBlocked) return;
          const rect = progressEl.getBoundingClientRect();
          if (!rect.width) return;
          const ratio = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
          const half = 84;
          const clampedX = Math.max(half + 12, Math.min(artPlayerEl.clientWidth - half - 12, ev.clientX - artPlayerEl.getBoundingClientRect().left));
          previewBox.style.left = `${clampedX}px`;
          const targetSec = Math.floor(ratio * dur);
          if (Math.abs(targetSec - lastTargetSec) < 2) return;
          lastTargetSec = targetSec;
          initGhost();
          clearTimeout(seekDebounce);
          seekDebounce = setTimeout(() => {
            if (ghostReady && ghostVideo && !ghostBlocked) {
              try { ghostVideo.currentTime = targetSec; } catch {}
            }
          }, 120);
        };
        const onProgLeave = () => {
          clearTimeout(seekDebounce);
          previewBox.classList.remove('show');
        };
        if (progressEl) {
          progressEl.addEventListener('mousemove', onProgMove);
          progressEl.addEventListener('mouseleave', onProgLeave);
        }
        art.on('destroy', () => {
          clearTimeout(seekDebounce);
          if (progressEl) {
            progressEl.removeEventListener('mousemove', onProgMove);
            progressEl.removeEventListener('mouseleave', onProgLeave);
          }
          if (ghostVideo) {
            ghostVideo.src = '';
            ghostVideo = null;
          }
          previewBox.remove();
        });
      }

      // Custom frosted Playback Settings panel (2x2 grid + Sleep Timer, Watch Party, Toggles, Speed, Sub Size)
      if (artPlayerEl) {
        const panel = document.createElement('div');
        panel.className = 'cb-settings-panel';
        panel.setAttribute('aria-label', 'Playback Settings');
        artPlayerEl.append(panel);

        let panelOpen = false;
        let activeSubView = 'main';
        let panelRefresh = null;
        let sleepTimerId = null;
        let sleepLabel = 'Off';
        let sleepEndOfEp = false;

        // Shared Subtitle Controller (API + embedded HLS + online search + local .vtt/.srt + persisted style)
        const subPrefs = readSubPrefs();
        const apiTracks = [];
        const hlsTracks = [];
        const blobUrls = [];
        let activeTrack = null;
        // Only record rendered video, active HLS audio and captions actually displayed.
        let lastEvidence = '';
        const recordPlayback = () => {
          if (player.dataset.private === 'true' || !cfg.href || art.isDestroy) return;
          const v = art.video;
          if (!v || v.paused || v.readyState < 2 || !v.videoWidth) return;
          const height = levelHeight({ width: v.videoWidth, height: v.videoHeight });
          const track = art.hls?.audioTracks?.find(t => t.id === art.hls.audioTrack);
          const audio = languageCode(track?.lang || track?.name || '');
          const caption = activeTrack && art.subtitle?.show && art.template?.$subtitle?.textContent?.trim()
            ? languageCode(activeTrack.code || activeTrack.label || '') || 'on' : '';
          const key = 'cinebase.played.' + player.dataset.viewer + ':' + cfg.href;
          const signature = [height, audio, caption, key].join('|');
          if (signature === lastEvidence) return;
          lastEvidence = signature;
          try {
            const data = JSON.parse(sessionStorage.getItem(key) || '{}');
            data.height = Math.max(data.height || 0, height);
            if (audio) data.audio = audio;
            if (caption) data.caption = caption;
            sessionStorage.setItem(key, JSON.stringify(data));
            if (height >= 720) sessionStorage.setItem('cinebase.playedHeight.' + cfg.href, String(data.height));
          } catch {}
        };
        art.on('video:timeupdate', recordPlayback);
        let onlineStatus = '';
        let searchingOnline = false;
        let onlineAbort = null;
        let onlineLang = ONLINE_SUB_LANGS.some(l => l.code === languageCode(subPrefs.lang))
          ? languageCode(subPrefs.lang)
          : 'en';
        let subBarBtn = null;

        const subFileInput = document.createElement('input');
        subFileInput.type = 'file';
        subFileInput.accept = '.vtt,.srt';
        subFileInput.hidden = true;
        subFileInput.style.display = 'none';
        artPlayerEl.append(subFileInput);

        const formatDelay = val => {
          const n = Math.round((Number(val) || 0) * 10) / 10;
          if (n === 0) return '0s';
          return `${n > 0 ? '+' : ''}${n.toFixed(1).replace(/\.0$/, '')}s`;
        };

        const subSizeLabel = id => SUB_SIZE_OPTIONS.find(o => o.id === id)?.label || 'Normal';
        const getAllSubTracks = () => [...apiTracks, ...hlsTracks].sort(providerOrder);

        const decorateSubLabels = list => {
          const extCounts = new Map();
          const extLabels = new Set();
          for (const t of list) {
            if (t.source === 'hls') continue;
            const k = t.label.toLowerCase();
            extLabels.add(k);
            extCounts.set(k, (extCounts.get(k) || 0) + 1);
          }
          const seenExt = new Map();
          return list.map(t => {
            const k = t.label.toLowerCase();
            if (t.source === 'hls') {
              return { track: t, displayLabel: extLabels.has(k) ? `${t.label} (Embedded)` : t.label };
            }
            if (t.source === 'local') {
              return { track: t, displayLabel: `${t.label} (Local)` };
            }
            if ((extCounts.get(k) || 0) > 1) {
              const n = (seenExt.get(k) || 0) + 1;
              seenExt.set(k, n);
              return { track: t, displayLabel: `${t.label} (${n})` };
            }
            return { track: t, displayLabel: t.label };
          });
        };

        const applySubtitleStyle = () => applySubtitleStyleToEl(art, subPrefs);
        // Settings → Subtitles changes the look of an open player at once, also from another tab
        window.cbPrefs?.onChange(name => {
          if (art.isDestroy || !(name === '*' || /^sub(Size|Color|Bg|Delay|BottomPct)$/.test(name))) return;
          Object.assign(subPrefs, readSubPrefs(), { enabled: subPrefs.enabled, lang: subPrefs.lang });
          applySubtitleStyle();
        });

        // Caption size follows the player, so refit it on resize, rotation and fullscreen.
        if (typeof ResizeObserver === 'function' && art.template?.$player) {
          let fitFrame = 0;
          const subFit = new ResizeObserver(() => {
            cancelAnimationFrame(fitFrame);
            fitFrame = requestAnimationFrame(() => { if (!art.isDestroy) applySubtitleStyle(); });
          });
          subFit.observe(art.template.$player);
          art.on('destroy', () => { cancelAnimationFrame(fitFrame); subFit.disconnect(); });
        }

        const syncSubButton = () => {
          if (subBarBtn) subBarBtn.classList.toggle('cb-sub-active', Boolean(activeTrack));
        };

        const redrawIfOpen = () => {
          syncSubButton();
          if (panelOpen && typeof panelRefresh === 'function') panelRefresh();
        };

        const mergeExternalSubtitles = (list, source = 'api') => {
          if (!Array.isArray(list) || !list.length) return [];
          const known = new Set(apiTracks.map(t => t.url));
          const added = [];
          for (const raw of list) {
            const entry = normalizeSubEntry(raw, source);
            if (!entry || known.has(entry.url)) continue;
            known.add(entry.url);
            apiTracks.push(entry);
            added.push(entry);
          }
          if (added.length) redrawIfOpen();
          return added;
        };

        let pendingCaption = null;
        let loadedCaption = null;
        const cancelCaption = () => {
          pendingCaption?.controller.abort();
          pendingCaption = null;
        };
        // Subtitles that come inside an HLS stream are read from hls.js's own text track and drawn in the
        // styled box like every other track, instead of by the browser's plain caption renderer.
        let hlsCueTrack = null;
        // HLS can insert another track ahead of Artplayer's metadata track.
        Object.defineProperty(art.subtitle, 'textTrack', {
          configurable: true, get: () => activeTrack?.source === 'hls' ? hlsCueTrack : art.template.$track?.track
        });
        // hls.js marks its CEA-608 caption tracks with textTrack1..textTrack4.
        const isCeaTrack = t => ['textTrack1', 'textTrack2', 'textTrack3', 'textTrack4'].some(k => t[k]);
        const nativeTextTracks = () => [...(art.video?.textTracks || [])].filter(t => t.kind === 'subtitles' || t.kind === 'captions');
        const findHlsTextTrack = id => {
          const meta = art.hls?.subtitleTracks?.find(t => t.id === id);
          if (!meta) return null;
          const same = nativeTextTracks().filter(t => !isCeaTrack(t) && t.label === (meta.name || '') && t.language === (meta.lang || ''));
          return same.find(t => t.mode !== 'disabled') || same[0] || null;
        };
        const onHlsCueChange = () => { if (!art.isDestroy) art.subtitle.update(); };
        // hls.js gives its tracks a data: src, which our CSP (media-src) blocks, so each track is in the
        // error state. Chrome then drops its cues from the timeline when it is turned off and doesn't
        // restore them when it is turned on again: activeCues stay empty. Adding the same cues again does.
        const refreshCueTimeline = track => {
          for (const cue of [...(track.cues || [])]) {
            track.removeCue(cue);
            track.addCue(cue);
          }
        };
        let bridgeQueued = false;
        const bridgeHlsCues = () => {
          bridgeQueued = false;
          if (art.isDestroy) return;
          const want = activeTrack?.source === 'hls' ? findHlsTextTrack(activeTrack.id) : null;
          // iPhone's native video fullscreen hides the styled box, so let the browser draw it there.
          const nativeFs = Boolean(art.video?.webkitDisplayingFullscreen);
          if (want) want.mode = nativeFs ? 'showing' : 'hidden';
          if (want !== hlsCueTrack) {
            hlsCueTrack?.removeEventListener('cuechange', onHlsCueChange);
            hlsCueTrack = want;
            if (want) {
              want.addEventListener('cuechange', onHlsCueChange);
              refreshCueTimeline(want);
            }
          }
          // One set of subtitles on screen: hide other native captions (such as CEA-608) once a track is picked or CC is off.
          if (activeTrack || subPrefs.enabled === '0') {
            for (const t of nativeTextTracks()) if (t !== want && t.mode === 'showing') t.mode = 'hidden';
          }
          if (activeTrack?.source === 'hls') art.subtitle.update();
        };
        const queueHlsBridge = () => {
          if (bridgeQueued) return;
          bridgeQueued = true;
          queueMicrotask(bridgeHlsCues);
        };
        if (art.video?.textTracks) {
          const video = art.video, list = video.textTracks;
          list.addEventListener('addtrack', queueHlsBridge);
          list.addEventListener('change', queueHlsBridge);
          video.addEventListener('webkitbeginfullscreen', queueHlsBridge);
          video.addEventListener('webkitendfullscreen', queueHlsBridge);
          art.on('destroy', () => {
            list.removeEventListener('addtrack', queueHlsBridge);
            list.removeEventListener('change', queueHlsBridge);
            video.removeEventListener('webkitbeginfullscreen', queueHlsBridge);
            video.removeEventListener('webkitendfullscreen', queueHlsBridge);
            hlsCueTrack?.removeEventListener('cuechange', onHlsCueChange);
          });
        }

        const disableSubtitles = ({ persist = true } = {}) => {
          cancelCaption();
          activeTrack = null;
          if (art.subtitle) art.subtitle.show = false;
          if (art.hls) {
            try {
              art.hls.subtitleDisplay = false;
              art.hls.subtitleTrack = -1;
            } catch {}
          }
          if (persist) {
            subPrefs.enabled = '0';
            saveSubPref(SUB_ENABLED_KEY, '0');
          }
          bridgeHlsCues();
          // Off means off, including captions the browser would draw by itself.
          for (const t of nativeTextTracks()) if (t.mode === 'showing') t.mode = 'hidden';
          syncSubButton();
        };

        const selectSubTrack = async (track, { persist = true, persistLang = true, silent = false } = {}) => {
          if (!track) {
            disableSubtitles({ persist });
            return false;
          }
          cancelCaption();
          if (track.source === 'hls') {
            activeTrack = track;
            if (art.hls) {
              try {
                // hls.js keeps loading the track but leaves drawing it to us.
                art.hls.subtitleDisplay = false;
                art.hls.subtitleTrack = track.id;
              } catch {}
            }
            if (art.subtitle) art.subtitle.show = true;
          } else {
            if (!isSafeSubtitleUrl(track.url)) return false;
            let selected = null;
            for (const candidate of captionChoices(track, apiTracks)) {
              if (loadedCaption === candidate && art.template.$track.track.cues?.length) {
                selected = candidate;
                break;
              }
              const controller = new AbortController();
              const request = { controller, track: candidate };
              pendingCaption = request;
              const timer = setTimeout(() => controller.abort(), 4000);
              let el;
              try {
                el = await prepareCaption(art.video, candidate, controller.signal);
              } catch {
                if (pendingCaption !== request || art.isDestroy) return false;
                continue;
              } finally {
                clearTimeout(timer);
              }
              if (pendingCaption !== request || art.isDestroy) {
                el.remove();
                URL.revokeObjectURL(el.src);
                return false;
              }
              const old = art.template.$track;
              art.events.remove(art.subtitle.destroyEvent);
              old.remove();
              if (loadedCaption) URL.revokeObjectURL(old.src);
              art.template.$track = el;
              art.subtitle.destroyEvent = art.proxy(el.track, 'cuechange', () => art.subtitle.update());
              loadedCaption = selected = candidate;
              break;
            }
            pendingCaption = null;
            if (!selected) {
              if (art.notice) art.notice.show = 'Captions unavailable. Try another track.';
              redrawIfOpen();
              return false;
            }
            if (art.hls) {
              try {
                art.hls.subtitleDisplay = false;
                art.hls.subtitleTrack = -1;
              } catch {}
            }
            track = activeTrack = selected;
            art.option.subtitle.escape = true;
            art.option.subtitle.name = track.label;
            art.subtitle.show = true;
            art.subtitle.update();
          }
          bridgeHlsCues();
          if (persist) {
            subPrefs.enabled = '1';
            saveSubPref(SUB_ENABLED_KEY, '1');
            if (persistLang && (track.code || track.label)) {
              subPrefs.lang = track.code || track.label;
              saveSubPref(SUB_LANG_KEY, subPrefs.lang);
            }
          }
          applySubtitleStyle();
          redrawIfOpen();
          if (!silent && art.notice) art.notice.show = `Subtitles: ${track.label}`;
          return true;
        };

        const syncHlsSubTracks = hls => {
          const list = Array.isArray(hls?.subtitleTracks) ? hls.subtitleTracks : [];
          hlsTracks.length = 0;
          const seenIds = new Set();
          for (const t of list) {
            if (!t || seenIds.has(t.id)) continue;
            seenIds.add(t.id);
            const code = languageCode(t.lang || t.name || '') || String(t.lang || '').trim().toLowerCase();
            // Some streams name a track by its code only ("chi" on Cars): show the language instead
            const name = String(t.name || '').trim();
            const bare = /^[a-z]{2,3}(?:[-_][a-z]{2,4})?$/i.test(name) && languageCode(name) ? languageName(languageCode(name)) : '';
            const label = String(bare || name || (code ? languageName(code) : '') || `Track ${t.id + 1}`).trim();
            hlsTracks.push({
              key: `hls:${t.id}`,
              id: t.id,
              code,
              label,
              default: Boolean(t.default),
              providerName: '',
              source: 'hls',
              type: 'vtt'
            });
          }
          if (activeTrack?.source === 'hls' && !hlsTracks.some(t => t.id === activeTrack.id)) {
            activeTrack = null;
            // The styled box was showing this stream track; don't fall back to an older file track.
            if (art.subtitle) art.subtitle.show = false;
            bridgeHlsCues();
          }
          if (!pendingCaption && !activeTrack && subPrefs.enabled !== '0' && hlsTracks.length) {
            const best = pickBestSubTrack(hlsTracks, subPrefs.lang);
            if (best) selectSubTrack(best, { persist: false, silent: true });
          } else if (activeTrack?.source === 'hls' && hls) {
            try {
              hls.subtitleDisplay = false;
              hls.subtitleTrack = activeTrack.id;
            } catch {}
            bridgeHlsCues();
          }
          redrawIfOpen();
        };

        const findOnlineSubtitles = async (langCode = onlineLang) => {
          if (searchingOnline) return;
          const code = languageCode(langCode) || String(langCode || 'en').trim().toLowerCase() || 'en';
          onlineLang = code;
          if (!subtitleQuery || (!subtitleQuery.title && !subtitleQuery.tmdbId && !subtitleQuery.imdbId && !subtitleQuery.anilistId)) {
            onlineStatus = 'No extra subtitles found';
            redrawIfOpen();
            return;
          }
          if (onlineAbort) try { onlineAbort.abort(); } catch {}
          onlineAbort = new AbortController();
          searchingOnline = true;
          onlineStatus = 'Looking for subtitles...';
          redrawIfOpen();

          const qs = new URLSearchParams();
          const mode = subtitleQuery.mode === 'anime' ? 'anime' : (subtitleQuery.mode === 'tv' ? 'tv' : 'movies');
          qs.set('mode', mode);
          qs.set('lang', code);
          if (subtitleQuery.title) qs.set('title', String(subtitleQuery.title));
          if (subtitleQuery.tmdbId) qs.set('tmdbId', String(subtitleQuery.tmdbId));
          if (subtitleQuery.imdbId && /^tt\d+$/i.test(subtitleQuery.imdbId)) qs.set('imdbId', String(subtitleQuery.imdbId));
          if (mode === 'tv' && subtitleQuery.season) qs.set('season', String(subtitleQuery.season));
          if ((mode === 'tv' || mode === 'anime') && subtitleQuery.episode) qs.set('episode', String(subtitleQuery.episode));
          if (mode === 'anime' && (subtitleQuery.anilistId || subtitleQuery.id)) qs.set('anilistId', String(subtitleQuery.anilistId || subtitleQuery.id));

          const fetchFrom = async (base, absBase) => {
            const res = await fetch(`${base}/api/subtitles?${qs.toString()}`, {
              headers: { Accept: 'application/json' },
              signal: onlineAbort.signal
            });
            const json = await res.json().catch(() => ({}));
            if (!res.ok) return { ok: false, configured: json?.configured, list: [] };
            const rawList = Array.isArray(json?.subtitles) ? json.subtitles : [];
            const list = rawList.map(s => {
              if (!s) return null;
              const rawUrl = String(s.url || '').trim();
              const resolvedUrl = s.proxyUrl
                ? absolutizeKariProxy(s.proxyUrl, absBase)
                : (absBase && rawUrl.startsWith('/api/') ? absolutizeKariProxy(rawUrl, absBase) : rawUrl);
              return { ...s, url: resolvedUrl };
            }).filter(Boolean);
            return { ok: true, configured: json?.configured, list };
          };

          try {
            let result = null;
            if (KARI_API_URL) {
              try {
                result = await fetchFrom(KARI_API_URL, KARI_API_URL);
              } catch (err) {
                if (err?.name === 'AbortError') return;
                result = null;
              }
            }
            if (!result || !result.ok || !result.list.length) {
              const localRes = await fetchFrom('', '');
              if (localRes.list.length || !result || !result.ok || localRes.configured === false) {
                result = localRes;
              }
            }
            if (art.isDestroy) return;
            if (result.list.length) {
              const added = mergeExternalSubtitles(result.list, 'online');
              const pool = added.length ? added : apiTracks.filter(t => t.source === 'online');
              const best = pickBestSubTrack(pool.length ? pool : getAllSubTracks(), code);
              const ok = best && await selectSubTrack(best, { persist: true });
              onlineStatus = ok ? 'Subtitles loaded' : '';
            } else if (result.configured === false) {
              onlineStatus = "Online subtitle search isn't set up right now";
              if (art.notice) art.notice.show = onlineStatus;
            } else {
              onlineStatus = 'No extra subtitles found';
              if (art.notice) art.notice.show = 'No extra subtitles found';
            }
          } catch (err) {
            if (err?.name === 'AbortError') return;
            onlineStatus = 'No extra subtitles found';
            if (art.notice) art.notice.show = 'No extra subtitles found';
          } finally {
            searchingOnline = false;
            redrawIfOpen();
          }
        };

        const onSubFileChange = async () => {
          const file = subFileInput.files?.[0];
          subFileInput.value = '';
          if (!file || art.isDestroy) return;
          if (!/\.(vtt|srt)$/i.test(file.name)) {
            if (art.notice) art.notice.show = 'Please choose a .vtt or .srt file';
            return;
          }
          if (file.size > 5 * 1024 * 1024) {
            if (art.notice) art.notice.show = 'Subtitle file is too large';
            return;
          }
          try {
            const rawText = await file.text();
            if (art.isDestroy) return;
            const vttText = srtToVtt(rawText);
            const blobUrl = URL.createObjectURL(new Blob([vttText], { type: 'text/vtt;charset=utf-8' }));
            blobUrls.push(blobUrl);
            const cleanName = file.name.replace(/\.(vtt|srt)$/i, '').trim().slice(0, 40) || 'Subtitles';
            const entry = {
              key: `local:${blobUrl}`,
              url: blobUrl,
              code: '',
              label: cleanName,
              default: false,
              providerName: '',
              source: 'local',
              type: 'vtt'
            };
            apiTracks.push(entry);
            const ok = await selectSubTrack(entry, { persist: true, persistLang: false, silent: false });
            onlineStatus = ok ? 'Subtitles loaded' : '';
            redrawIfOpen();
          } catch {
            if (art.notice) art.notice.show = 'Could not load subtitle file';
          }
        };
        subFileInput.addEventListener('change', onSubFileChange);

        mergeExternalSubtitles(initialSubtitles, 'api');
        if (subPrefs.enabled === '0') {
          disableSubtitles({ persist: false });
        } else if (apiTracks.length) {
          selectSubTrack(pickBestSubTrack(apiTracks, subPrefs.lang), { persist: false, silent: true });
        }
        applySubtitleStyle();
        if (art.hls) syncHlsSubTracks(art.hls);

        const subController = {
          // Subtitles that arrive after the start (anime, a fuller search) are picked as the first ones would have been
          mergeSubtitles: list => {
            const added = mergeExternalSubtitles(list, 'api');
            if (added.length && !activeTrack && !pendingCaption && subPrefs.enabled !== '0') {
              const best = pickBestSubTrack(getAllSubTracks(), subPrefs.lang);
              if (best) selectSubTrack(best, { persist: false, silent: true });
            }
            return added;
          },
          open: () => { openPanel(); openSubtitles(); }
        };
        if (typeof onSubtitleController === 'function') onSubtitleController(subController);

        const closePanel = () => {
          panelOpen = false;
          activeSubView = 'main';
          panelRefresh = null;
          if (film) film.refresh = null;
          panel.classList.remove('open');
          artPlayerEl.classList.remove('art-setting-show');
          if (art.playing) scheduleAutoHide(CONTROL_HIDE_MS);
        };

        const openPanel = () => {
          panelOpen = true;
          clearTimeout(hideTimer);
          renderMain();
          panel.classList.add('open');
          artPlayerEl.classList.add('art-setting-show');
        };

        const getCurrentServerLabel = () => {
          const sel = cfg.anime ? document.getElementById('anime-server') : document.getElementById('p-mirror');
          const opt = sel?.options?.[sel.selectedIndex];
          return opt?.textContent?.replace(' ★', '') || 'Auto';
        };

        // Not every playlist says how large its picture is; then the picture itself does
        const sizeOf = level => levelHeight(level) || (film ? levelHeight({ width: art.video.videoWidth, height: art.video.videoHeight }) : 0);
        const getCurrentQualityLabel = () => {
          const real = film && levelHeight({ width: art.video.videoWidth, height: art.video.videoHeight });
          if (real) return `${real}p`;
          if (art.hls && art.hls.levels?.length) {
            const idx = art.hls.currentLevel;
            if (idx === -1) {
              const vReal = levelHeight({ width: art.video.videoWidth, height: art.video.videoHeight });
              return vReal ? `${vReal}p` : 'Auto';
            }
            const lvl = art.hls.levels[idx];
            if (sizeOf(lvl)) return `${sizeOf(lvl)}p`;
          }
          if (!film && activeAnimeSource) {
            const ah = heightOf(activeAnimeSource);
            if (ah) return `${ah}p`;
            if (activeAnimeSource.quality) return String(activeAnimeSource.quality);
          }
          try {
            const saved = localStorage.getItem(QUALITY_KEY);
            if (saved) return saved;
          } catch {}
          return 'Auto';
        };

        const getCurrentSubLabel = () => {
          if (!activeTrack) return 'Off';
          return activeTrack.label || 'On';
        };

        const getCurrentAudioLabel = () => {
          if (cfg.anime) {
            const hlsAud = art.hls?.audioTracks || [];
            if (hlsAud.length > 1) {
              const cur = hlsAud.find(t => t.id === art.hls.audioTrack);
              const code = cur ? (languageCode(cur.lang) || languageCode(cur.name)) : '';
              if (cur?.name || code) return cur.name || languageName(code);
            }
            return animeAudio === 'dub' ? 'Dub' : 'Sub';
          }
          return film ? film.audioLabel() : 'Default';
        };

        const mkRow = (label, rightText, onClick, iconSvg = '', active = false) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = `cb-set-row${active ? ' active' : ''}`;
          const left = document.createElement('span');
          left.className = 'cb-set-row-left';
          if (iconSvg) {
            const ic = document.createElement('span');
            ic.innerHTML = iconSvg;
            left.append(ic.firstChild);
          }
          const t = document.createElement('span');
          t.textContent = label;
          left.append(t);
          b.append(left);
          if (rightText != null) {
            const r = document.createElement('span');
            r.className = 'cb-set-row-right';
            r.textContent = rightText;
            b.append(r);
          }
          b.addEventListener('click', ev => { ev.stopPropagation(); onClick(); });
          return b;
        };

        const mkSwitchRow = (label, isOn, onToggle, iconSvg = '') => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'cb-set-row';
          const left = document.createElement('span');
          left.className = 'cb-set-row-left';
          if (iconSvg) {
            const ic = document.createElement('span');
            ic.innerHTML = iconSvg;
            left.append(ic.firstChild);
          }
          const t = document.createElement('span');
          t.textContent = label;
          left.append(t);
          const sw = document.createElement('span');
          sw.className = `cb-set-switch${isOn ? ' on' : ''}`;
          b.append(left, sw);
          b.addEventListener('click', ev => {
            ev.stopPropagation();
            const next = onToggle();
            sw.classList.toggle('on', Boolean(next));
          });
          return b;
        };

        const renderSubHead = (title, onBack = null) => {
          const head = document.createElement('div');
          head.className = 'cb-set-subhead';
          const back = document.createElement('button');
          back.type = 'button';
          back.className = 'cb-set-back';
          back.setAttribute('aria-label', onBack ? 'Back' : 'Back to playback settings');
          back.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>';
          back.addEventListener('click', ev => { ev.stopPropagation(); (onBack || renderMain)(); });
          const ht = document.createElement('span');
          ht.textContent = title;
          head.append(back, ht);
          return head;
        };

        const renderSubMenu = (title, items) => {
          if (film) film.refresh = null;
          panel.replaceChildren();
          panel.append(renderSubHead(title));
          for (const item of items) {
            panel.append(mkRow(item.label, item.active ? [item.note, '✓'].filter(Boolean).join(' ') : item.note || '', () => { if (item.pick() !== false) renderMain(); }, '', item.active));
          }
        };
        // A menu that is drawn again when a search has found more
        const openMenu = (title, items, viewName = title.toLowerCase()) => {
          const draw = () => {
            activeSubView = viewName;
            renderSubMenu(title, items());
            panelRefresh = draw;
            if (film) film.refresh = draw;
          };
          draw();
        };

        const mkChip = (label, active, onClick, swatchColor = '') => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = `cb-set-chip${active ? ' active' : ''}`;
          if (swatchColor) {
            const dot = document.createElement('span');
            dot.className = 'cb-sub-swatch';
            dot.style.background = swatchColor;
            b.append(dot);
          }
          const t = document.createElement('span');
          t.textContent = label;
          b.append(t);
          b.addEventListener('click', ev => { ev.stopPropagation(); onClick(); });
          return b;
        };

        const mkSecLabel = text => {
          const el = document.createElement('div');
          el.className = 'cb-set-section-label';
          el.textContent = text;
          return el;
        };
        const mkDivider = () => {
          const el = document.createElement('div');
          el.className = 'cb-set-divider';
          return el;
        };
        // "English (Cinejoy)" reads better as the language, with where it came from beside it in grey
        const splitSubLabel = (label, track) => {
          // "English (Miruro) (2)": up to two bracketed parts at the end, the provider and a number
          let name = String(label || '').trim();
          const parts = [];
          for (let i = 0; i < 2; i++) {
            const m = name.match(/^(.*\S)\s*\(([^()]+)\)$/);
            if (!m) break;
            name = m[1];
            parts.unshift(m[2]);
          }
          let from = parts.join(' · ');
          if (/^\d+$/.test(from)) from = `Track ${from}`;
          if (/^(und|unk|unknown|undefined|undetermined)$/i.test(name)) name = 'Unknown language';
          return { name, from: from || track?.providerName || '' };
        };
        const mkSubRow = (track, label, isAct, onClick) => {
          const { name, from } = track ? splitSubLabel(label, track) : { name: label, from: '' };
          const row = mkRow(name, isAct ? '✓' : track && pendingCaption?.track === track ? 'Loading…' : '', onClick, '', isAct);
          if (from) {
            const small = document.createElement('small');
            small.className = 'cb-sub-from';
            small.textContent = from;
            row.firstChild.append(small);
          }
          return row;
        };
        const subStyleSummary = () => [
          subSizeLabel(subPrefs.size),
          SUB_COLOR_OPTIONS.find(o => o.id === subPrefs.color)?.label || 'White',
          SUB_BG_OPTIONS.find(o => o.id === subPrefs.bg)?.label || 'Shadow'
        ].join(' · ');
        const setSubDelay = next => {
          subPrefs.delay = Math.max(-5, Math.min(5, Math.round(next * 10) / 10));
          saveSubPref(SUB_DELAY_KEY, subPrefs.delay);
          applySubtitleStyle();
        };
        // Timing is what people change while watching, so it sits on the first page as a stepper
        const mkTimingRow = redraw => {
          const row = document.createElement('div');
          row.className = 'cb-set-row cb-sub-timing';
          const left = document.createElement('span');
          left.className = 'cb-set-row-left';
          left.textContent = 'Timing';
          const steps = document.createElement('span');
          steps.className = 'cb-set-chips cb-set-timing';
          steps.append(
            mkChip('−0.5s', false, () => { setSubDelay(subPrefs.delay - 0.5); redraw(); }),
            mkChip(formatDelay(subPrefs.delay), subPrefs.delay === 0, () => { setSubDelay(0); redraw(); }),
            mkChip('+0.5s', false, () => { setSubDelay(subPrefs.delay + 0.5); redraw(); })
          );
          row.append(left, steps);
          return row;
        };

        // Subtitles: choose a track, add one, fix the timing. How they look is one tap further, in Style.
        let showAllSubs = false; // the long list of other languages, opened from the Subtitles page
        const openSubtitles = () => {
          const draw = () => {
            activeSubView = 'subtitles';
            panelRefresh = draw;
            if (film) film.refresh = null;
            panel.replaceChildren(renderSubHead('Subtitles'));

            const trackList = document.createElement('div');
            trackList.className = 'cb-set-scroll cb-sub-tracks';
            trackList.append(mkSubRow(null, 'Off', !activeTrack, () => {
              disableSubtitles({ persist: true });
              draw();
            }));
            const decorated = decorateSubLabels(getAllSubTracks());
            // Some films bring 100 to 200 tracks: first the ones in this viewer's languages, the rest one tap further
            const mine = new Set([languageCode(subPrefs.lang), typeof navigator !== 'undefined' ? String(navigator.language || '').slice(0, 2) : '', 'en'].filter(Boolean));
            const isMine = ({ track }) => (activeTrack && activeTrack.key === track.key) || track.source !== 'api' || mine.has(languageCode(track.code || track.label));
            const folded = !showAllSubs && decorated.length > 12 && decorated.some(d => !isMine(d));
            for (const item of folded ? decorated.filter(isMine) : decorated) {
              const { track, displayLabel } = item;
              const isAct = Boolean(activeTrack && activeTrack.key === track.key);
              trackList.append(mkSubRow(track, displayLabel, isAct, () => {
                selectSubTrack(track, { persist: true, persistLang: track.source !== 'local' });
                draw();
              }));
            }
            if (folded) {
              const others = decorated.filter(d => !isMine(d));
              const langs = new Set(others.map(({ track }) => languageCode(track.code || track.label) || track.label)).size;
              trackList.append(mkRow(`All languages (${langs})`, '›', () => { showAllSubs = true; draw(); }));
            }
            if (!decorated.length) {
              const emptyHint = document.createElement('div');
              emptyHint.className = 'cb-set-status';
              emptyHint.textContent = 'None in this stream. Find some online or load a file.';
              trackList.append(emptyHint);
            }
            panel.append(trackList, mkDivider());

            panel.append(mkSecLabel(searchingOnline ? 'Looking for subtitles…' : 'Find online'));
            const langChips = document.createElement('div');
            langChips.className = 'cb-set-chips';
            for (const l of ONLINE_SUB_LANGS) {
              const chip = mkChip(l.label, onlineLang === l.code, () => { findOnlineSubtitles(l.code); });
              chip.disabled = searchingOnline;
              langChips.append(chip);
            }
            panel.append(langChips);
            if (onlineStatus) {
              const st = document.createElement('div');
              st.className = 'cb-set-status';
              st.textContent = onlineStatus;
              panel.append(st);
            }
            panel.append(mkRow('Load a .vtt or .srt file', 'File', () => { subFileInput.click(); }));

            panel.append(mkDivider(), mkTimingRow(draw), mkRow('Style', `${subStyleSummary()} ›`, openSubStyle));
          };
          draw();
        };

        // Servers by tier, each with its dot and how often it played (public/js/server-picks.js)
        const tierDot = tier => `<svg class="cb-ico-fill cb-tier-dot" data-tier="${tier}" viewBox="0 0 10 10" aria-hidden="true"><circle cx="5" cy="5" r="4"/></svg>`;
        const openServers = () => {
          const sel = cfg.anime ? document.getElementById('anime-server') : document.getElementById('p-mirror');
          if (!sel) return;
          activeSubView = 'server';
          panelRefresh = null;
          if (film) film.refresh = null;
          panel.replaceChildren(renderSubHead('Server'));
          const picks = window.cbServerPicks;
          const list = document.createElement('div');
          list.className = 'cb-set-scroll cb-sub-tracks';
          const hide = picks?.prefs.hideNotWorking();
          let lastTier = '';
          for (const o of sel.options) {
            const info = picks?.classify(o.value);
            const tier = info?.tier || o.dataset.tier || 'working';
            if (hide && tier === 'not-working' && sel.value !== o.value) continue;
            if (o.index > 0 && tier !== lastTier) list.append(mkSecLabel(picks?.GROUPS.find(g => g.key === tier)?.label || tier));
            lastTier = o.index > 0 ? tier : '';
            const active = sel.value === o.value;
            const rate = info?.successRate != null && info.samples ? `${info.successRate}%` : '';
            const row = mkRow(o.textContent.replace(' ★', ''), active ? '✓' : rate, () => {
              closePanel();
              sel.value = o.value;
              sel.dispatchEvent(new Event('change'));
            }, tierDot(tier), active);
            row.title = [info?.name !== o.value ? info?.name : '', info?.reason].filter(Boolean).join(': ');
            list.append(row);
          }
          panel.append(list, mkDivider(), mkRow('Report a broken stream', '›', () => {
            closePanel();
            document.getElementById('w-report')?.click();
          }));
        };

        // Size, colour and background, with a sample drawn the way the player draws subtitles
        const openSubStyle = () => {
          const draw = () => {
            activeSubView = 'subtitle-style';
            panelRefresh = draw;
            if (film) film.refresh = null;
            panel.replaceChildren(renderSubHead('Subtitle style', openSubtitles));

            const preview = document.createElement('div');
            preview.className = `cb-sub-preview cb-sub-bg-${subPrefs.bg}`;
            preview.style.setProperty('--cb-sub-scale', String(SUB_SIZE_SCALE[subPrefs.size] || 1));
            preview.style.color = subPrefs.color;
            preview.setAttribute('aria-hidden', 'true');
            for (const text of ['Subtitles will', 'look like this']) {
              const line = document.createElement('span');
              line.className = 'cb-sub-preview-line';
              line.textContent = text;
              preview.append(line);
            }
            panel.append(preview);

            const chips = (label, options, current, pick, swatch = false) => {
              panel.append(mkSecLabel(label));
              const row = document.createElement('div');
              row.className = 'cb-set-chips';
              for (const o of options) row.append(mkChip(o.label, current === o.id, () => { pick(o.id); applySubtitleStyle(); draw(); }, swatch ? o.id : ''));
              panel.append(row);
            };
            chips('Size', SUB_SIZE_OPTIONS, subPrefs.size, id => { subPrefs.size = id; saveSubPref(SUB_SIZE_KEY, id); });
            chips('Color', SUB_COLOR_OPTIONS, subPrefs.color, id => { subPrefs.color = id; saveSubPref(SUB_COLOR_KEY, id); }, true);
            chips('Background', SUB_BG_OPTIONS, subPrefs.bg, id => { subPrefs.bg = id; saveSubPref(SUB_BG_KEY, id); });
            panel.append(mkTimingRow(draw));
          };
          draw();
        };

        const animeQualityItems = hlsHeights => {
          if (film || !Array.isArray(sources) || sources.length <= 1) return [];
          const activeUrl = art.hls?.url || art.option?.url || '';
          const liveActive = (activeUrl && sources.find(s => s.url === activeUrl || s.directUrl === activeUrl)) || activeAnimeSource;
          const byKey = new Map();
          for (const s of sources) {
            const h = heightOf(s);
            if (h > 0 && hlsHeights.has(h)) continue;
            const key = h > 0 ? `h:${h}` : `q:${String(s.quality || 'Auto').toLowerCase()}`;
            const prev = byKey.get(key);
            if (!prev || s === liveActive || (prev !== liveActive && (kariVideo === 'none' ? isFree(s) && !isFree(prev) : throughKari(s.url) && !throughKari(prev.url)))) {
              byKey.set(key, s);
            }
          }
          const isSingleHls = Boolean(art.hls?.levels?.length === 1);
          // The menu has its own Auto for a stream with several sizes: that one is not listed twice, and another
          // stream without a size gets a name of its own
          const ownAuto = (art.hls?.levels?.length || 0) > 1;
          const sizeless = s => ownAuto && !heightOf(s) && /^auto$/i.test(String(s.quality || 'Auto'));
          return [...byKey.values()]
            .filter(s => !(sizeless(s) && s === liveActive))
            .sort((a, b) => (heightOf(b) - heightOf(a)) || (sizeScore(b.quality) - sizeScore(a.quality)))
            .map(s => {
              const h = heightOf(s);
              const label = h ? `${h}p` : String(s.quality || 'Auto');
              return {
                label: sizeless(s) ? 'Other stream' : label,
                active: s === liveActive && (!art.hls || art.hls.currentLevel === -1 || isSingleHls),
                pick: () => {
                  let targetUrl = preferredSourceUrl(s);
                  if (Array.isArray(candidateUrls)) {
                    const rest = sources.filter(x => x !== s);
                    candidateUrls.splice(0, candidateUrls.length, ...buildCandidateUrls([s, ...rest], s));
                    if (!candidateUrls.length) {
                      if (art.notice) art.notice.show = USED_UP;
                      return false;
                    }
                    targetUrl = candidateUrls[0];
                  }
                  if (!targetUrl) return false;
                  activeAnimeSource = s;
                  try { localStorage.setItem(QUALITY_KEY, label); } catch {}
                  tellParty('switch');
                  art.type = s.isM3U8 ? 'm3u8' : '';
                  Promise.resolve(art.switchQuality(targetUrl)).catch(() => {});
                }
              };
            });
        };

        const openQuality = () => openMenu('Quality', () => {
          const items = [];
          const hlsLevels = art.hls?.levels || [];
          const hlsHeights = new Set();
          const showAuto = Boolean(film || !Array.isArray(sources) || sources.length <= 1 || hlsLevels.length > 1);
          if (showAuto) {
            items.push({
              label: 'Auto',
              active: !art.hls || art.hls.currentLevel === -1,
              pick: () => {
                film?.touched();
                if (art.hls) {
                  art.hls.autoLevelCapping = -1;
                  art.hls.currentLevel = -1;
                  art.hls.nextLevel = -1;
                  art.hls.loadLevel = -1;
                }
                try { localStorage.setItem(QUALITY_KEY, 'auto'); } catch {}
              }
            });
          }
          if (hlsLevels.length) {
            const most = film?.realHeight() || Infinity, current = art.hls.currentLevel;
            const skipSingleUnknown = !film && Array.isArray(sources) && sources.length > 1 && hlsLevels.length === 1 && !levelHeight(hlsLevels[0]);
            if (!skipSingleUnknown) {
              const lvls = hlsLevels
                .map((l, idx) => {
                  const rawH = levelHeight(l);
                  const bw = Number(l.bitrate) || 0;
                  const h = Math.min(idx === current ? sizeOf(l) : rawH, most);
                  return { idx, rawH, h, bw };
                })
                .sort((a, b) => b.h - a.h || (b.idx === current) - (a.idx === current) || b.bw - a.bw)
                .filter((l, i, all) => l.h === 0 || all[i - 1]?.h !== l.h);
              for (const l of lvls) {
                if (l.h > 0) hlsHeights.add(l.h);
                items.push({
                  label: l.h ? `${l.h}p` : `Level ${l.idx + 1}`,
                  active: art.hls.currentLevel === l.idx || (!showAuto && hlsLevels.length === 1 && art.hls.currentLevel === -1),
                  pick: () => {
                    film?.touched();
                    art.hls.autoLevelCapping = -1;
                    art.hls.currentLevel = l.idx;
                    art.hls.nextLevel = l.idx;
                    art.hls.loadLevel = l.idx;
                    const persistH = l.rawH || l.h;
                    if (persistH) try { localStorage.setItem(QUALITY_KEY, `${persistH}p`); } catch {}
                  }
                });
              }
            }
          }
          const choices = [...items, ...(film ? film.qualityItems(hlsHeights) : animeQualityItems(hlsHeights))];
          const order = item => item.label === 'Auto' ? Infinity : parseQualityHeight(item.label);
          return choices.sort((a, b) => order(b) - order(a));
        });

        const renderMain = () => {
          activeSubView = 'main';
          panelRefresh = renderMain;
          if (film) film.refresh = renderMain;
          panel.replaceChildren();
          const grid = document.createElement('div');
          grid.className = 'cb-set-grid';

          const mkCard = (kicker, val, onClick, iconSvg = '') => {
            const c = document.createElement('button');
            c.type = 'button';
            c.className = 'cb-set-card';
            const k = document.createElement('span');
            k.className = 'cb-set-card-label';
            if (iconSvg) {
              const ic = document.createElement('span');
              ic.innerHTML = iconSvg;
              k.append(ic.firstChild);
            }
            const kt = document.createElement('span');
            kt.textContent = kicker;
            k.append(kt);
            const v = document.createElement('span');
            v.className = 'cb-set-card-val';
            v.dataset.setting = kicker;
            v.textContent = val;
            c.append(k, v);
            c.addEventListener('click', ev => { ev.stopPropagation(); onClick(); });
            return c;
          };

          const ICO_HD = '<svg class="cb-ico-fill" viewBox="0 0 24 24"><path d="M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zm3 4v6h1.6v-2.4h2.2V15h1.6V9h-1.6v2.2H8.6V9H7zm6.8 0v6h2.2a2.6 2.6 0 0 0 2.6-2.6v-.8A2.6 2.6 0 0 0 16 9h-2.2zm1.6 1.4h.6a1.2 1.2 0 0 1 1.2 1.2v.8a1.2 1.2 0 0 1-1.2 1.2h-.6v-3.2z" fill-rule="evenodd"/></svg>';
          const ICO_SRV = '<svg class="cb-ico-fill" viewBox="0 0 24 24"><path d="M4 5h16a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zm2 2.5v2h2v-2H6zM4 13h16a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2zm2 2.5v2h2v-2H6z" fill-rule="evenodd"/></svg>';
          const ICO_CC_MINI = '<svg viewBox="0 0 24 24"><path d="M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zm2.5 9.5h3v-1.2h-1.8v-2.6h1.8V9.5h-3a1 1 0 0 0-1 1v3a1 1 0 0 0 1 1zm6 0h3v-1.2h-1.8v-2.6h1.8V9.5h-3a1 1 0 0 0-1 1v3a1 1 0 0 0 1 1z" fill-rule="evenodd"/></svg>';
          const ICO_AUDIO = '<svg viewBox="0 0 24 24"><path d="M14 4v10.2a3.5 3.5 0 1 1-1.8-3.06V6h5.8V4H14z"/></svg>';

          grid.append(
            mkCard('Quality', getCurrentQualityLabel(), openQuality, ICO_HD),
            mkCard('Server', getCurrentServerLabel(), openServers, ICO_SRV),
            mkCard('Subtitles', getCurrentSubLabel(), openSubtitles, ICO_CC_MINI),
            mkCard('Audio', getCurrentAudioLabel(), () => {
              if (film) {
                openMenu('Audio', () => film.audioItems(), 'audio');
                return;
              }
              if (!cfg.anime) return;
              openMenu('Audio', () => {
                const items = [
                  { label: 'Sub (Original)', active: animeAudio !== 'dub', pick: () => { closePanel(); document.querySelector('#anime-audio [data-audio="sub"]')?.click(); } },
                  { label: 'Dub (English)', active: animeAudio === 'dub', pick: () => { closePanel(); document.querySelector('#anime-audio [data-audio="dub"]')?.click(); } }
                ];
                const hlsAud = art.hls?.audioTracks || [];
                if (hlsAud.length > 1) {
                  for (const t of hlsAud) {
                    const code = languageCode(t.lang) || languageCode(t.name);
                    const label = t.name || (code ? languageName(code) : `Track ${t.id + 1}`);
                    items.push({
                      label,
                      note: 'Track',
                      active: art.hls.audioTrack === t.id,
                      pick: () => { animeTrackLang = code; art.hls.audioTrack = t.id; }
                    });
                  }
                }
                return items;
              }, 'audio');
            }, ICO_AUDIO)
          );
          panel.append(grid);
          if (film) panel.append(mkRow('Stream source', '›', () => openMenu('Stream source', () => film.sourceItems()), ICO_SRV));
          // Original, Netflix or Apple TV (player-skins.js); the video goes on playing
          const STYLE_NAMES = { original: 'Original', netflix: 'Netflix', apple: 'Apple TV' };
          if (window.cbPrefs) panel.append(mkRow('Player style', `${STYLE_NAMES[window.cbPrefs.get('playerStyle')]} ›`, () => renderSubMenu('Player style', Object.entries(STYLE_NAMES).map(([value, label]) => ({
            label, active: window.cbPrefs.get('playerStyle') === value, pick: () => { window.cbPrefs.set('playerStyle', value); closePanel(); return false; }
          }))), ICO_HD));

          const MOON_SVG = '<svg class="cb-ico-fill" viewBox="0 0 24 24"><path d="M21 12.79A9 9 0 1 1 11.21 3a7 7 0 0 0 9.79 9.79z"/></svg>';
          const PARTY_SVG = '<svg class="cb-ico-fill" viewBox="0 0 24 24"><path d="M16 11a3 3 0 1 0-3-3 3 3 0 0 0 3 3zM8 11a3 3 0 1 0-3-3 3 3 0 0 0 3 3zm0 2c-2.67 0-8 1.34-8 4v2h10v-2c0-1.15.48-2.16 1.28-2.97A12.3 12.3 0 0 0 8 13zm8 0c-.6 0-1.26.08-1.92.22A4.4 4.4 0 0 1 16 17v2h8v-2c0-2.66-5.33-4-8-4z"/></svg>';
          const SPEED_SVG = '<svg viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 14l4-4"/><path d="M3.34 17a10 10 0 1 1 17.32 0"/><path d="M6 17h12"/></svg>';
          const SKIP_SVG = '<svg class="cb-ico-fill" viewBox="0 0 24 24"><path d="M5 4.5a1 1 0 0 1 1.56-.83l9 6.5a1 1 0 0 1 0 1.66l-9 6.5A1 1 0 0 1 5 17.5v-13zM17.5 4h2v16h-2V4z"/></svg>';
          const TEXT_SVG = '<svg class="cb-ico-fill" viewBox="0 0 24 24"><path d="M3 5h12v2.4h-4.7V19H7.7V7.4H3V5zm9.5 5.5H21v2.1h-3.1V19h-2.3v-6.4h-3.1v-2.1z"/></svg>';

          panel.append(
            mkRow('Sleep Timer', sleepLabel === 'Off' ? '›' : `${sleepLabel} ›`, () => {
              const setTimer = (mins, label) => {
                clearTimeout(sleepTimerId);
                sleepTimerId = null;
                sleepEndOfEp = false;
                sleepLabel = label;
                if (mins > 0) {
                  sleepTimerId = setTimeout(() => { art.pause(); sleepLabel = 'Off'; }, mins * 60000);
                }
              };
              renderSubMenu('Sleep Timer', [
                { label: 'Off', active: sleepLabel === 'Off', pick: () => setTimer(0, 'Off') },
                { label: '15 min', active: sleepLabel === '15m', pick: () => setTimer(15, '15m') },
                { label: '30 min', active: sleepLabel === '30m', pick: () => setTimer(30, '30m') },
                { label: '45 min', active: sleepLabel === '45m', pick: () => setTimer(45, '45m') },
                { label: '60 min', active: sleepLabel === '60m', pick: () => setTimer(60, '60m') },
                { label: '90 min', active: sleepLabel === '90m', pick: () => setTimer(90, '90m') },
                { label: cfg.isSeries ? 'End of episode' : 'End of movie', active: sleepEndOfEp, pick: () => { clearTimeout(sleepTimerId); sleepTimerId = null; sleepEndOfEp = true; sleepLabel = 'End'; } }
              ]);
            }, MOON_SVG),
            mkRow('Watch Party', '›', () => {
              closePanel();
              if (getActiveFullscreenEl()) togglePlayerFullscreen();
              document.getElementById('btn-watch-party')?.click();
            }, PARTY_SVG)
          );

          const div = document.createElement('div');
          div.className = 'cb-set-divider';
          panel.append(div);

          panel.append(
            mkSwitchRow('Enable Subtitles', Boolean(activeTrack), () => {
              if (activeTrack) {
                disableSubtitles({ persist: true });
                renderMain();
                return false;
              }
              const list = getAllSubTracks();
              const best = pickBestSubTrack(list, subPrefs.lang) || list[0];
              if (!best) {
                if (art.notice) art.notice.show = 'No subtitles loaded yet — try Find online subtitles';
                return false;
              }
              selectSubTrack(best, { persist: true });
              renderMain();
              return true;
            }, CC_BAR_SVG),
            mkSwitchRow('Auto-skip Intros', autoSkip, () => {
              autoSkip = !autoSkip;
              try { localStorage.setItem(AUTO_SKIP_KEY, autoSkip ? 'true' : 'false'); } catch {}
              return autoSkip;
            }, SKIP_SVG),
            mkRow('Playback Speed', `${art.playbackRate || 1}× ›`, () => {
              renderSubMenu('Playback Speed', [0.5, 0.75, 1, 1.25, 1.5, 2].map(r => ({
                label: r === 1 ? 'Normal (1×)' : `${r}×`,
                active: (art.playbackRate || 1) === r,
                pick: () => { art.playbackRate = r; }
              })));
            }, SPEED_SVG),
            mkRow('Subtitle Size', `${subSizeLabel(subPrefs.size)} ›`, () => {
              renderSubMenu('Subtitle Size', SUB_SIZE_OPTIONS.map(o => ({
                label: o.label,
                active: subPrefs.size === o.id,
                pick: () => {
                  subPrefs.size = o.id;
                  saveSubPref(SUB_SIZE_KEY, o.id);
                  applySubtitleStyle();
                }
              })));
            }, TEXT_SVG)
          );
        };

        // An outlined CC: the filled one read as a solid blob at bar size, above all in gold
        const CC_BAR_SVG = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.75" y="4.75" width="18.5" height="14.5" rx="3.25"/><path d="M10.4 10.05a2.3 2.3 0 1 0 0 3.9M17.2 10.05a2.3 2.3 0 1 0 0 3.9"/></svg>';
        art.controls.add({
          name: 'cb-sub', position: 'right', index: 9, html: CC_BAR_SVG, tooltip: 'Subtitles',
          click: () => { if (panelOpen && activeSubView === 'subtitles') closePanel(); else { openPanel(); openSubtitles(); } }
        });
        subBarBtn = artPlayerEl.querySelector('.art-control-cb-sub');
        syncSubButton();
        art.controls.add({
          name: 'cb-quality', position: 'right', index: 10, html: '', tooltip: 'Quality',
          click: () => { if (panelOpen && activeSubView === 'quality') closePanel(); else { openPanel(); openQuality(); } }
        });
        const button = artPlayerEl.querySelector('.art-control-cb-quality');
        for (const [name, label] of [['cb-quality', 'Quality'], ['cb-sub', 'Subtitles'], ['setting', 'Playback settings'], ['cinebase-fullscreen', 'Full screen']]) {
          const control = artPlayerEl.querySelector('.art-control-' + name);
          if (!control) continue;
          control.setAttribute('aria-label', label);
          if (control.tagName === 'BUTTON') continue;
          control.setAttribute('role', 'button');
          control.tabIndex = 0;
          control.addEventListener('keydown', ev => {
            if (ev.key !== 'Enter' && ev.key !== ' ') return;
            ev.preventDefault();
            ev.stopPropagation();
            control.click();
          });
        }
        const show = () => {
          const quality = getCurrentQualityLabel();
          if (button && button.textContent !== quality) button.textContent = quality;
          if (!panelOpen || activeSubView !== 'main') return;
          // Update values in place so an open panel keeps keyboard focus.
          for (const [key, text] of [['Quality', quality], ['Audio', getCurrentAudioLabel()], ['Subtitles', getCurrentSubLabel()]]) {
            const value = panel.querySelector('[data-setting="' + key + '"]');
            if (value && value.textContent !== text) value.textContent = text;
          }
        };
        art.on('cb:hls-audio-updated', show);
        art.on('subtitleSwitch', show);
        ['video:canplay', 'video:playing', 'video:progress', 'ready'].forEach(event => art.on(event, show));
        art.video.addEventListener('resize', show); // Artplayer doesn't pass this one on
        art.on('ready', () => {
          if (subPrefs.enabled === '0') disableSubtitles({ persist: false });
          else applySubtitleStyle();
          if (art.hls) syncHlsSubTracks(art.hls);
          syncSubButton();
        });
        art.on('subtitleLoad', applySubtitleStyle);
        art.on('subtitleSwitch', applySubtitleStyle);
        art.on('cb:hls-sub-updated', hls => syncHlsSubTracks(hls || art.hls));
        art.on('cb:hls-audio-updated', redrawIfOpen);
        art.on('destroy', () => art.video.removeEventListener('resize', show));
        show();

        // ---------- For the Netflix and Apple TV looks (public/js/player-skins.js) ----------
        // What this player offers and how to choose it; the skins draw their own menus with it.
        const audioChoices = () => {
          if (film) return film.audioItems();
          if (!cfg.anime) return [];
          const items = [
            { label: 'Japanese (Sub)', active: animeAudio !== 'dub', pick: () => document.querySelector('#anime-audio [data-audio="sub"]')?.click() },
            { label: 'English (Dub)', active: animeAudio === 'dub', pick: () => document.querySelector('#anime-audio [data-audio="dub"]')?.click() }
          ];
          const tracks = art.hls?.audioTracks || [];
          if (tracks.length > 1) for (const t of tracks) {
            const code = languageCode(t.lang) || languageCode(t.name);
            items.push({ label: t.name || (code ? languageName(code) : `Track ${t.id + 1}`), note: 'Track', active: art.hls.audioTrack === t.id, pick: () => { animeTrackLang = code; art.hls.audioTrack = t.id; } });
          }
          return items;
        };
        const toggleSubtitles = () => {
          if (activeTrack) return disableSubtitles({ persist: true }), false;
          const list = getAllSubTracks();
          const best = pickBestSubTrack(list, subPrefs.lang) || list[0];
          if (!best) {
            if (art.notice) art.notice.show = 'No subtitles yet. Find some in the Subtitles menu.';
            return false;
          }
          selectSubTrack(best, { persist: true });
          return true;
        };
        art.cbUI = {
          subtitles: () => [
            { key: '', label: 'Off', from: '', active: !activeTrack },
            ...decorateSubLabels(getAllSubTracks()).map(({ track, displayLabel }) => {
              const { name, from } = splitSubLabel(displayLabel, track);
              return {
                key: track.key, code: track.code || '', label: name, from,
                active: Boolean(activeTrack && activeTrack.key === track.key), loading: pendingCaption?.track === track
              };
            })
          ],
          pickSubtitle: key => {
            if (!key) return disableSubtitles({ persist: true });
            const track = getAllSubTracks().find(t => t.key === key);
            if (track) selectSubTrack(track, { persist: true, persistLang: track.source !== 'local' });
          },
          toggleSubtitles,
          audio: audioChoices,
          onlineLangs: ONLINE_SUB_LANGS,
          onlineLang: () => onlineLang,
          onlineStatus: () => (searchingOnline ? 'Looking for subtitles…' : onlineStatus),
          findOnline: code => findOnlineSubtitles(code || onlineLang),
          loadFile: () => subFileInput.click(),
          openPanel: view => {
            openPanel();
            ({ subtitles: openSubtitles, style: openSubStyle, quality: openQuality, server: openServers })[view]?.();
          },
          closePanel: () => { if (panelOpen) closePanel(); },
          panelOpen: () => panelOpen,
          qualityLabel: getCurrentQualityLabel,
          serverLabel: getCurrentServerLabel,
          audioLabel: getCurrentAudioLabel
        };
        // The skins redraw an open menu when tracks or languages change
        const tracksChanged = () => document.dispatchEvent(new CustomEvent('cb:art-tracks', { detail: art }));
        ['subtitleSwitch', 'cb:hls-audio-updated', 'cb:hls-sub-updated', 'ready'].forEach(event => art.on(event, tracksChanged));
        document.dispatchEvent(new CustomEvent('cb:art', { detail: art }));

        const onGearClick = ev => {
          if (!ev.target.closest?.('.art-control-setting')) return;
          ev.preventDefault();
          ev.stopPropagation();
          if (panelOpen) closePanel();
          else openPanel();
        };
        const onOutsideClick = ev => {
          if (!panelOpen) return;
          if (!panel.contains(ev.target) && !ev.target.closest?.('.art-control-setting, .art-control-cb-quality, .art-control-cb-sub')) {
            closePanel();
          }
        };
        artPlayerEl.addEventListener('click', onGearClick, true);
        document.addEventListener('click', onOutsideClick);
        art.on('video:ended', () => {
          if (sleepEndOfEp) {
            sleepEndOfEp = false;
            sleepLabel = 'Off';
            art.pause();
          }
        });
        art.on('destroy', () => {
          cancelCaption();
          if (loadedCaption) URL.revokeObjectURL(art.template.$track.src);
          clearTimeout(sleepTimerId);
          if (onlineAbort) try { onlineAbort.abort(); } catch {}
          subFileInput.removeEventListener('change', onSubFileChange);
          subFileInput.remove();
          for (const u of blobUrls.splice(0, blobUrls.length)) {
            try { URL.revokeObjectURL(u); } catch {}
          }
          artPlayerEl.removeEventListener('click', onGearClick, true);
          document.removeEventListener('click', onOutsideClick);
          panel.remove();
        });
      }
    }

    // One second after an error Artplayer loads again, even when it is gone: then there would be sound without a picture
    function destroyForGood(art) {
      const { option, video } = art;
      try { art.destroy(false); } catch {}
      option.url = '';
      video?.pause();
    }

    function destroyMediaArtplayer() {
      if (mediaArtInstance) {
        destroyForGood(mediaArtInstance);
        mediaArtInstance = null;
      }
      if (mediaMount) mediaMount.replaceChildren();
    }

    function showMediaMsg(text, allowRetry = false) {
      if (!mediaMsg) return;
      mediaMsg.replaceChildren();
      const p = document.createElement('p');
      p.textContent = text;
      mediaMsg.append(p);
      if (allowRetry) {
        const actions = document.createElement('div');
        actions.className = 'anime-msg-actions';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'sbtn sbtn-play';
        btn.textContent = 'Retry';
        btn.addEventListener('click', () => load(true));
        actions.append(btn);
        mediaMsg.append(actions);
        tellParty('error');
      }
      if (backupPillBtn && mirror?.options.length > 1) {
        const backup = document.createElement('button');
        backup.type = 'button';
        backup.className = 'sbtn sbtn-glass';
        backup.textContent = 'Try another source';
        backup.onclick = () => backupPillBtn.click();
        mediaMsg.append(backup);
      }
      mediaMsg.setAttribute('role', 'status');
      mediaMsg.hidden = false;
    }

    function hideMediaMsg() {
      if (mediaMsg) mediaMsg.hidden = true;
    }

    const KARI_API_URL = (player.dataset.kariUrl || '').trim().replace(/\/+$/, '');
    // Video through Kari costs Kari's data, and there are only 5 GB a month: see services/kari-data.js
    let kariVideo = player.dataset.kariVideo || 'full';
    const throughKari = address => /^https?:\/\/[^/]+\/api\/proxy\?/.test(address || '');
    const isBlocked = s => kariVideo === 'none' && !isFree(s) && !s.straight && throughKari(s.url);
    const NOT_PLAYING = "This server isn't playing right now. Please try another server.";
    const USED_UP = 'The film server has used up its data for this month. Please try another server.';
    const notPlaying = err => (err?.message === USED_UP ? USED_UP : NOT_PLAYING);
    const smallLevel = levels => { // the largest of those with 720p or less
      const all = levels.map((lvl, idx) => ({ idx, h: levelHeight(lvl), bw: Number(lvl.bitrate) || 0 }));
      const fits = all.filter(x => x.h > 0 && x.h <= 720).sort((a, b) => b.h - a.h || a.bw - b.bw);
      return (fits[0] || all.sort((a, b) => a.h - b.h || a.bw - b.bw)[0]).idx;
    };
    let kariBytes = 0;
    async function tellKari(least) {
      const mb = Math.floor(kariBytes / 1e6);
      if (mb < least) return;
      kariBytes -= mb * 1e6;
      try {
        const res = await fetch('/api/kari/data', {
          method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mb })
        });
        kariVideo = (await res.json()).mode || kariVideo;
      } catch {} // the film matters more
    }
    const countKari = bytes => { kariBytes += Number(bytes) || 0; return tellKari(20); };
    addEventListener('pagehide', () => tellKari(1));
    const kariDirectCache = new Map();

    function absolutizeKariProxy(proxyUrl, base) {
      const raw = String(proxyUrl || '').trim();
      if (!raw) return '';
      if (/^https?:\/\//i.test(raw)) return raw;
      return `${base}${raw.startsWith('/') ? '' : '/'}${raw}`;
    }

    // The results worth trying, best first. Same rules as searchMatches in services/kari-client.js.
    function kariMatches(results, { tmdbId, anilistId, title, year }) {
      const plain = t => String(t || '').normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
      const known = (ours, theirs) => Number(ours) > 0 && Number(theirs) > 0;
      const score = r => {
        if (known(anilistId, r.anilistId)) return Number(r.anilistId) === Number(anilistId) ? 4 : -1; // another title
        if (known(tmdbId, r.tmdbId)) return Number(r.tmdbId) === Number(tmdbId) ? 4 : -1;
        if (plain(r.title) !== plain(title)) return 0;
        return !year || !r.year || String(r.year) === String(year) ? 3 : 1;
      };
      const rated = (Array.isArray(results) ? results : [])
        .filter(r => r && r.id && r.provider)
        .map(r => ({ r, s: score(r) }))
        .filter(x => x.s >= 0)
        .sort((a, b) => b.s - a.s);
      const best = rated.filter(x => x.s > 0);
      return (best.length ? best : rated.slice(0, 1)).map(x => x.r);
    }
    const { animeTrack, providerTier, providerOrder, languageCode, languageName, languagesOf, isOriginal, languageRank, quickQuery, look } = window.cbStreams;
    const AUDIO_KEY = `cinebase.audio.${cfg.key}`; // the language chosen for this title, if any
    // The language chosen for this title, else the one chosen in Settings → Playback for all of them
    const chosenLanguage = () => { try { return localStorage.getItem(AUDIO_KEY) || localStorage.getItem('cinebase.preferredAudioLang') || ''; } catch { return ''; } };
    // Can a stream be played in this language? With several, only if they are tracks: then Kari says which one it starts in.
    const reaches = (s, code) => {
      const list = languagesOf(s.marks);
      return list.includes(code) && (list.length === 1 || Boolean(languageCode(s.marks.preferredAudio)));
    };
    // 0: the language that is wanted, 1: English, 2: nobody knows, 3: another language
    const rankOf = s => {
      if (!s.marks) return s.languageRank ?? 2;
      const own = languageCode(chosenLanguage() || cfg.language);
      return own && reaches(s, own) ? 0 : reaches(s, 'en') ? 1 : languageRank(s.marks, own);
    };

    const kariTried = new Set(); // streams that did not play on this page: "Retry" goes on with the next one
    const KARI_TRIES = 3;
    const KARI_WAIT = 70 * 1000; // a sleeping server needs up to a minute; after this ours asks as well
    const KARI_WAIT_ANIME = 45 * 1000; // for anime ours can still find something

    // Free hosts put Kari to sleep. Asked for a sign of life now, it may be up before somebody picks Artplayer.
    if (KARI_API_URL) fetch(`${KARI_API_URL}/api/health`, { mode: 'no-cors', cache: 'no-store' }).catch(() => {});

    // Kari's answer in the shape the player wants
    function kariLinks(streamData, isAnime) {
      const ALLOWED_SFS = new Set(['same-origin', 'same-site', 'cross-site', 'none']);
      const hdr = (headers, name) => {
        if (!headers || typeof headers !== 'object') return '';
        const k = Object.keys(headers).find(x => x.toLowerCase() === name.toLowerCase());
        return k && typeof headers[k] === 'string' ? headers[k].trim() : '';
      };
      const fallbackProxy = (rawUrl, headers) => {
        if (!headers || typeof headers !== 'object') return '';
        const referer = hdr(headers, 'referer');
        const origin = hdr(headers, 'origin');
        const sfsRaw = hdr(headers, 'sec-fetch-site').toLowerCase();
        const sfs = ALLOWED_SFS.has(sfsRaw) ? sfsRaw : '';
        const ua = hdr(headers, 'user-agent');
        if (!referer && !sfs && !ua) return '';
        const qs = new URLSearchParams({ url: rawUrl });
        if (referer && !/[\r\n\0]/.test(referer)) qs.set('referer', referer);
        if (!origin) qs.set('suppressOrigin', '1');
        if (sfs) qs.set('secFetchSite', sfs);
        if (ua && !/[\r\n\0]/.test(ua) && ua.length <= 512) qs.set('ua', ua);
        return `/api/anime/proxy?${qs.toString()}`;
      };

      const subtitles = [], files = new Set(); // the same file comes through Kari and, for each source, without
      const pushSub = (sub) => {
        if (!sub) return;
        const hasSubHeaders = Boolean(sub.headers && typeof sub.headers === 'object' && Object.keys(sub.headers).length > 0);
        const rawUrl = String(sub.url || '').trim();
        const u = sub.proxyUrl
          ? absolutizeKariProxy(sub.proxyUrl, KARI_API_URL)
          : (hasSubHeaders && rawUrl ? fallbackProxy(rawUrl, sub.headers) : (KARI_API_URL && rawUrl.startsWith('/api/') ? absolutizeKariProxy(rawUrl, KARI_API_URL) : rawUrl));
        if (!u || !isSafeSubtitleUrl(u) || files.has(rawUrl || u)) return;
        files.add(rawUrl || u);
        const rawCode = String(sub.code || sub.lang || '').trim();
        const code = languageCode(rawCode || sub.label || '') || rawCode.toLowerCase();
        const label = String(sub.label || sub.lang || (code ? languageName(code) : '') || 'English').trim();
        const providerName = typeof sub.providerName === 'string' ? sub.providerName.trim() : '';
        subtitles.push({
          url: u,
          code,
          label,
          lang: label,
          providerName,
          default: Boolean(sub.default)
        });
      };
      (Array.isArray(streamData?.subtitles) ? streamData.subtitles : []).forEach(pushSub);

      const rawSources = Array.isArray(streamData?.sources) ? streamData.sources : [];
      const sources = rawSources
        .filter(s => s && (s.proxyUrl || s.url) && s.type !== 'dash' && !String(s.url || '').toLowerCase().includes('.mpd'))
        .map(raw => {
          const s = window.cbStreams.withMaster(raw); // a video-only variant would play without sound
          const hasHeaders = Boolean(s.headers && Object.keys(s.headers).length > 0);
          // Without a proxy of Kari's own, a stream that wants headers has to go through the website's
          const proxied = absolutizeKariProxy(s.proxyUrl, KARI_API_URL)
            || (hasHeaders ? fallbackProxy(s.url, s.headers) : '');
          if (Array.isArray(s.subtitles)) s.subtitles.forEach(pushSub);
          return {
            url: proxied || s.url,
            directUrl: hasHeaders ? '' : (s.url || ''),
            hasReferer: hasHeaders,
            straight: hasHeaders && /^https:/i.test(s.url || '') ? s.url : '', // see straighten
            // Only the first transport in a Kari startup snapshot has passed verification.
            plays: Boolean(streamData.startupSnapshot && rawSources[0] === raw && s.proxyUrl && kariVideo !== 'none'),
            isMP4: s.type === 'mp4' || /\.mp4(?:[?#]|$)/i.test(s.url || ''),
            isM3U8: Boolean(s.type === 'hls' || String(s.url || '').includes('.m3u8')),
            quality: s.quality || (s.height ? `${s.height}p` : 'Auto'),
            resolver: s.resolver,
            label: s.resolverDisplayName || s.resolver || s.quality || 'Kari',
            // anime has its own choice: sub or dub
            marks: isAnime ? null : { preferredAudio: s.preferredAudio, language: s.language, audioLabel: s.audioLabel, audio: s.audio }
          };
        })
        .filter((src, i, all) => all.findIndex(o => o.url === src.url) === i); // variants of one master are one stream
      subtitles.sort(providerOrder);
      let defaultIdx = subtitles.findIndex(s => s.default);
      if (defaultIdx === -1) defaultIdx = subtitles.findIndex(s => s.code === 'en' || /\beng(lish)?\b/i.test(s.label));
      subtitles.forEach((s, i) => { s.default = i === defaultIdx; });
      const subCounts = new Map();
      const trimmedSubs = subtitles.filter(s => {
        const key = (s.code || s.label || 'other').toLowerCase();
        const limit = s.default || /^(en|eng|english)\b/i.test(key) ? 3 : 2;
        const seen = subCounts.get(key) || 0;
        if (seen >= limit && !s.default) return false;
        subCounts.set(key, seen + 1);
        return true;
      });
      return {
        engine: 'kari',
        provider: rawSources[0]?.resolver || 'kari',
        providerLabel: rawSources[0]?.resolverDisplayName || 'Kari (Artplayer)',
        sources,
        subtitles: trimmedSubs,
        skipTimes: Array.isArray(streamData?.skipTimes) ? streamData.skipTimes : [],
        via: 'kari-direct'
      };
    }

    // Call Kari REST API directly from the browser to bypass Vercel's 10s serverless timeout.
    // Caches search match & episode IDs in localStorage for 24h so repeat visits and episode
    // switches skip /api/search & /api/episodes and jump straight to 1-call /api/stream.
    async function fetchKariDirect({ signal, ...wanted }) {
      if (!KARI_API_URL || !wanted.title) return null;
      const limit = new AbortController();
      const stop = () => limit.abort();
      const wait = wanted.mode === 'anime' ? KARI_WAIT_ANIME : KARI_WAIT;
      const timer = setTimeout(stop, wait);
      signal.addEventListener('abort', stop);
      try {
        return await askKari({ ...wanted, signal: limit.signal });
      } catch (err) {
        if (err?.name === 'AbortError' && !signal.aborted) throw new Error(`Kari: no answer after ${wait / 1000} s`);
        throw err;
      } finally {
        clearTimeout(timer);
        signal.removeEventListener('abort', stop);
      }
    }
    async function askKari({ mode, title, year, tmdbId, anilistId, season, episode, audio, signal }) {
      const isAnime = mode === 'anime';
      const isSeries = mode === 'tv' || mode === 'series' || isAnime;
      const cacheKey = `${mode}:${anilistId || tmdbId || title}:${season || 1}:${episode || 1}:${audio || 'sub'}`;
      if (kariDirectCache.has(cacheKey)) return kariDirectCache.get(cacheKey);

      const metaKey = `cinebase.kariMeta.${mode}.${anilistId || tmdbId || title}.${isAnime ? (audio || 'sub') : 'm'}`;
      const META_TTL = 24 * 60 * 60 * 1000;
      let savedMeta = null;
      try {
        const raw = JSON.parse(localStorage.getItem(metaKey) || 'null');
        if (raw && raw.exp > Date.now() && raw.match?.id && raw.match?.provider) savedMeta = raw;
      } catch {}

      const getJson = async (path, params) => {
        const qs = new URLSearchParams();
        for (const [k, v] of Object.entries(params || {})) {
          if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
        }
        const res = await fetch(`${KARI_API_URL}${path}?${qs.toString()}`, {
          headers: { Accept: 'application/json' },
          signal
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(`${path}: HTTP ${res.status}${typeof json?.error === 'string' ? ` (${json.error})` : ''}`);
        return json;
      };

      const matchKey = m => `${m.provider}|${m.id}|${season || 1}|${episode || 1}|${audio || ''}`;
      const forget = () => { try { localStorage.removeItem(metaKey); } catch {} };
      if (savedMeta && !kariTried.has(matchKey(savedMeta.match))) {
        try { return await streamsOf(savedMeta.match, savedMeta.episodes); } catch (err) {
          if (err?.name === 'AbortError') throw err;
          console.warn('Kari:', savedMeta.match.provider, err.message);
        }
      }
      forget(); // the search below may find the same one again, but with today's episodes
      const search = await getJson('/api/search', { q: title, mode });
      const found = kariMatches(search?.results, { tmdbId, anilistId, title, year });
      const matches = found.filter(m => !kariTried.has(matchKey(m))).slice(0, KARI_TRIES);
      if (!matches.length) {
        found.forEach(m => kariTried.delete(matchKey(m))); // all of them had their turn: start again next time
        throw new Error(found.length ? 'Kari: no other source' : `Kari: nothing found for "${title}"`);
      }
      for (const m of matches) {
        try { return await streamsOf(m); } catch (err) {
          if (err?.name === 'AbortError') throw err;
          console.warn('Kari:', m.provider, err.message);
        }
      }
      throw new Error('Kari: no source has a stream');

      async function streamsOf(match, savedEpisodes) {
        let epId = match.id;
        let epSeason = Number(season) || 1;
        let epNum = Number(episode) || 1;
        let epList = Array.isArray(savedEpisodes) ? savedEpisodes : null;
        if (isSeries) {
          if (!epList || !epList.length) {
            const epData = await getJson('/api/episodes', {
              id: match.id,
              provider: match.provider,
              mode,
              title: match.title || title,
              tmdbId: match.tmdbId || tmdbId,
              anilistId: match.anilistId || anilistId,
              audio: isAnime ? audio : undefined
            });
            epList = Array.isArray(epData?.episodes) ? epData.episodes : [];
          }
          if (epList.length) {
            const picked = epList.find(e => Number(e.episode) === epNum && (isAnime || !e.season || Number(e.season) === epSeason));
            if (!picked?.id) throw new Error(`does not have episode ${epNum}`);
            epId = picked.id;
            epSeason = Number(picked.season) || epSeason;
            epNum = Number(picked.episode) || epNum;
          }
        }

        const streamExtras = kariStreamExtras(isAnime);
        const streamData = await getJson('/api/stream', {
          id: epId,
          mediaId: match.id,
          provider: match.provider,
          mode,
          title: match.title || title,
          season: isSeries ? epSeason : undefined,
          episode: isSeries ? epNum : undefined,
          tmdbId: match.tmdbId || tmdbId,
          anilistId: match.anilistId || anilistId,
          audio: isAnime ? audio : undefined,
          externalSkip: '1',
          ...streamExtras
        });

        const links = kariLinks(streamData, isAnime);
        if (!links.sources.length) throw new Error('no playable HLS/MP4 sources');
        // Only a match that has a stream is worth remembering
        try {
          localStorage.setItem(metaKey, JSON.stringify({
            exp: Date.now() + META_TTL,
            match: { id: match.id, provider: match.provider, title: match.title || title, tmdbId: match.tmdbId || tmdbId, anilistId: match.anilistId || anilistId },
            episodes: isSeries && epList ? epList.map(e => ({ id: e.id, season: e.season, episode: e.episode })) : []
          }));
        } catch {}

        const out = {
          ...links,
          failed() { // it was found, but it does not play
            kariTried.add(matchKey(match));
            kariDirectCache.delete(cacheKey);
            forget();
          }
        };
        kariDirectCache.set(cacheKey, out);
        return out;
      }
    }

    function kariStreamExtras(isAnime = false) {
      const out = {};
      const audioLang = chosenLanguage();
      if (audioLang) out.audioLang = audioLang;
      const subLang = languageCode(readSubPrefs().lang);
      if (subLang) out.subLang = subLang;
      if (cfg.imdbId && /^tt\d+$/i.test(String(cfg.imdbId))) out.imdbId = String(cfg.imdbId);
      if (!isAnime) out.openSubtitles = '1';
      return out;
    }

    const quickAnswers = new Map(); // the next episode is asked for when this one is nearly over
    function forgetQuickAnswer(query) {
      if (!query) return;
      quickAnswers.delete(query);
      const prefix = `${query}&`;
      for (const k of quickAnswers.keys()) {
        if (k.startsWith(prefix)) quickAnswers.delete(k);
      }
    }
    function startupExtras() {
      // Kari disables quick snapshots for audioLang. Match the requested track
      // locally first and keep audioLang on full discovery and server fallback.
      const extras = kariStreamExtras(false);
      delete extras.audioLang;
      const quality = parseQualityHeight(savedQuality());
      if (quality) extras.quality = quality + 'p';
      return extras;
    }
    async function askQuick(query) {
      const extraQs = new URLSearchParams(startupExtras()).toString();
      const fullQuery = extraQs ? `${query}&${extraQs}` : query;
      const known = quickAnswers.get(fullQuery);
      if (known?.exp > Date.now()) return kariLinks(await known.json, false);
      const signal = within(KARI_WAIT);
      const load = () => fetch(`${KARI_API_URL}/api/stream?${fullQuery}&externalSkip=1`, { headers: { Accept: 'application/json' }, signal }).then(async res => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(typeof body?.error === 'string' ? body.error.slice(0, 200) : `HTTP ${res.status}`);
        return body;
      });
      const json = load().catch(() => pause(500).then(load)); // it sometimes fails by chance, and works a moment later
      quickAnswers.set(fullQuery, { json, exp: Date.now() + 30 * 60 * 1000 }); // the links work for about two hours
      json.catch(() => quickAnswers.delete(fullQuery));
      return kariLinks(await json, false);
    }

    const within = ms => { const limit = new AbortController(); setTimeout(() => limit.abort(), ms); return limit.signal; };
    const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
    const heightOf = s => parseQualityHeight(s?.quality);
    // Some hosts promise 1080p and send 720p. Once one of them was caught, its next promise counts for as much.
    const SIZE_KEY = 'cinebase.realSizes';
    const hostOf = address => (address ? hostOfUrl(address) : '');
    const realSizes = () => { try { return JSON.parse(localStorage.getItem(SIZE_KEY)) || {}; } catch { return {}; } };
    const learn = (s, seen) => { // what a look at a stream tells
      s.plays = true;
      if (seen.language && s.marks && !languagesOf(s.marks).length) s.marks.language = seen.language;
      const realHost = hostOf(s.directUrl);
      if (!heightOf(s) && seen.height) s.quality = `${Math.min(seen.height, (realHost && realSizes()[realHost]) || Infinity)}p`;
    };
    // Probe straight host URLs only when Kari's proxy is disabled ('none') so browsers stay proxy-first
    // and avoid hitting upstream hosts directly with WARP IPs or missing Referer/Sec-Fetch-Site headers.
    async function straighten(streams) {
      if (kariVideo !== 'none') return;
      const all = streams.filter(s => s.straight).map(async s => {
        const address = s.straight;
        s.straight = ''; // one look is enough
        const seen = await look(address, within(4000));
        if (!seen.plays) return;
        Object.assign(s, { directUrl: address, hasReferer: false });
        learn(s, seen);
      });
      await Promise.race([Promise.all(all), pause(4000)]);
    }
    const savedQuality = () => { try { return localStorage.getItem(QUALITY_KEY) || ''; } catch { return ''; } };
    const remember = (key, value) => { try { if (value) localStorage.setItem(key, value); else localStorage.removeItem(key); } catch {} };

    function serverWatchUrl(all = false) {
      const qs = new URLSearchParams({
        title: cfg.title || '',
        year: String(cfg.year || ''),
        tmdbId: String(cfg.tmdbId || cfg.id || ''),
        type: cfg.isSeries ? 'Series' : 'Movie',
        season: String(state.s || 1),
        episode: String(state.e || 1)
      });
      if (savedQuality()) qs.set('quality', savedQuality());
      const audioLang = chosenLanguage();
      if (audioLang) qs.set('audioLang', audioLang);
      const subLang = languageCode(readSubPrefs().lang);
      if (subLang) qs.set('subLang', subLang);
      if (cfg.imdbId && /^tt\d+$/i.test(String(cfg.imdbId))) qs.set('imdbId', String(cfg.imdbId));
      if (all) qs.set('all', '1');
      return `/api/media/watch?${qs.toString()}`;
    }

    // The film or episode on screen. It starts with one quick stream that is surely in the right language. Everybody
    // else is only asked when there is none, when it doesn't play, or when the viewer wants another language or size.
    // Discovery updates the menus. Only explicit choices or playback failures replace the picture.
    // A stalled media element can buffer a fragment without ever decoding video.
    // Cover native MP4, HLS and the final candidate, and retire stale timers.
    function guardFirstFrame(instance, signal, failed, deadline = 6500) {
      const video = instance.video;
      const clear = () => {
        clearTimeout(timer);
        signal.removeEventListener('abort', clear);
        video.removeEventListener('playing', clear);
      };
      const timer = setTimeout(() => {
        clear();
        if (!signal.aborted && !instance.isDestroy && !(video.readyState >= 2 && video.videoWidth)) failed();
      }, deadline);
      signal.addEventListener('abort', clear, { once: true });
      video.addEventListener('playing', clear, { once: true });
      instance.once('destroy', clear);
      return clear;
    }

    function openFilm(signal) {
      const wanted = {
        mode: cfg.isSeries ? 'tv' : 'movies',
        title: cfg.title || '',
        year: String(cfg.year || ''),
        tmdbId: String(cfg.tmdbId || cfg.id || ''),
        season: state.s || 1,
        episode: state.e || 1
      };
      const query = quickQuery(wanted);
      async function fromSite(full) {
        const res = await fetch(serverWatchUrl(full), { signal });
        const data = await res.json();
        if (!res.ok || !data.sources?.length) throw new Error(data.error || 'No direct stream available');
        return data;
      }
      const dead = new Set();        // links that did not play
      const candidateUrls = [];      // what the player tries, in this order
      let links = [];                // everything known so far
      let everybody = null;          // the search that asks all of Kari's sources, and its answer
      let answer = null;
      let complete = false;
      let fromServer = !KARI_API_URL;
      let currentData;
      let retriedQuick = false;
      let serverLookup;
      // Reuse one server request across lookup and playback failure paths.
      function serverBackup() {
        if (!serverLookup) serverLookup = fromSite(false).then(data => {
          add(data.sources);
          recordSubtitles(data.subtitles);
          return data;
        }).catch(err => { serverLookup = null; throw err; });
        return serverLookup.then(data => {
          const sources = data.sources.filter(alive);
          if (!sources.length) throw new Error('No unused backup');
          return { ...data, sources };
        });
      }
      let now = null;                // the stream that plays
      let back = null;               // where to return to when a chosen one doesn't play: { stream, undo }
      let speed = 1;
      let startAt = 0;               // the second to go on from
      let art = null;
      let subCtrl = null;
      const allSubtitles = [];
      const seenSubUrls = new Set();
      const recordSubtitles = list => {
        if (!Array.isArray(list) || !list.length) return;
        const fresh = [];
        for (const s of list) {
          if (!s?.url || seenSubUrls.has(s.url)) continue;
          seenSubUrls.add(s.url);
          if (window.cbStreams?.foreignSubtitle?.(s, { title: cfg.title, year: cfg.year })) continue;
          allSubtitles.push(s);
          fresh.push(s);
        }
        if (fresh.length) subCtrl?.mergeSubtitles(fresh);
      };

      const streamKey = s => s.url || s.directUrl || s.straight || '';
      // A stream that never showed a picture goes last for this title under all its addresses: Cinejoy's Cars hung at
      // 64 min as its 1080p playlist and then again as its master, 6.5s each, because the first piece passed the check.
      const stalledStreams = new Set();
      let pictured = false;
      const stalled = s => { const f = streamFamily(streamKey(s)); return f !== '' && stalledStreams.has(f); };
      const playableInBrowser = s => Boolean((s.directUrl && !s.hasReferer) || s.url || s.straight || s.directUrl);
      const alive = s => (s.isM3U8 || s.isMP4) && playableInBrowser(s) && !dead.has(streamKey(s)) && !isBlocked(s);
      function add(sources) {
        const known = new Set(links.map(streamKey));
        for (const source of sources) {
          const key = streamKey(source);
          if (!key || known.has(key)) continue;
          known.add(key);
          links.push(source);
        }
      }
      const say = text => { if (art && !signal.aborted) noticeAfterSize(art, text); };
      // Sources of an unreliable or not working provider go after the others (server-picks.js: the server's
      // counts and this browser's, e.g. a reported fake). Among good ones language and quality decide, as before.
      const sourceBadness = s => { const t = serverPicks?.tierOf(s?.resolver); return t === 'not-working' ? 2 : t === 'unreliable' ? 1 : 0; };
      const byPref = (a, b) => {
        if (providerOrder(a, b)) return providerOrder(a, b);
        if (sourceBadness(a) !== sourceBadness(b)) return sourceBadness(a) - sourceBadness(b);
        const savedH = parseQualityHeight(savedQuality());
        if (savedH > 0) {
          const ea = heightOf(a) === savedH ? 1 : 0;
          const eb = heightOf(b) === savedH ? 1 : 0;
          if (eb !== ea) return eb - ea;
        }
        return sizeScore(b.quality) - sizeScore(a.quality)
          || (kariVideo === 'none' ? isFree(b) - isFree(a) : throughKari(b.url) - throughKari(a.url));
      };

      // Looks at the start of a few streams at once: do they play, and what are those in that don't say it?
      async function inspect(streams) {
        await straighten(streams);
        let waiting = true; // a slow stream is not a dead one
        const all = streams.filter(s => !s.plays).map(async s => {
          const seen = await look(s.url, within(4000));
          if (!waiting) return;
          if (seen.plays) learn(s, seen); else dead.add(streamKey(s));
        });
        await Promise.race([Promise.all(all), pause(3000)]);
        waiting = false;
        return streams.filter(alive);
      }

      // Quick snapshot. Its best stream starts at once if it is surely right (after a quick clip/liveness probe for unchecked ones).
      async function quick() {
        if (!(Number(wanted.tmdbId) > 0)) return null;
        const data = await askQuick(query);
        add(data.sources);
        recordSubtitles(data.subtitles);
        await straighten(data.sources);
        // Do not start an unlabelled stream over an explicit audio selection.
        const requested = chosenLanguage();
        if (requested) {
          const matches = data.sources.filter(s => alive(s) && reaches(s, requested)).sort(byPref);
          if (!matches.length) return null;
          return { ...data, sources: matches, preferredStart: matches[0] };
        }
        const verifiedStart = data.sources.find(s => s.plays && (!providerTier(s) || !data.sources.some(x => alive(x) && !providerTier(x) && rankOf(x) < 3)) && alive(s) && rankOf(s) < (chosenLanguage() ? 1 : 3));
        if (verifiedStart && (!parseQualityHeight(savedQuality()) || heightOf(verifiedStart) === parseQualityHeight(savedQuality()))) {
          return { ...data, sources: [verifiedStart, ...data.sources.filter(s => s !== verifiedStart && alive(s) && rankOf(s) <= rankOf(verifiedStart))], verifiedStart };
        }
        const right = !chosenLanguage() && languageCode(cfg.language) === 'en' ? 2 : 1;
        // Sort by preferred quality -> 1080p -> 4K -> 1440p -> 720p before probing; unmarked / 'Auto' stay in `links`
        const sure = data.sources.filter(s => alive(s) && heightOf(s) > 0 && rankOf(s) < right).sort(byPref);
        // Small ones only stand behind a larger one: perhaps there is something better among those without a mark
        if (sure.some(s => languageTier(s, savedQuality()) < right)) {
          const unchecked = sure.filter(s => !s.plays && s.url).slice(0, 6);
          if (unchecked.length) {
            let waiting = true;
            // Do not wait on slower backups once the first eligible choice passes.
            let ready;
            const preferredReady = new Promise(resolve => { ready = resolve; });
            const probes = unchecked.map(async s => {
              const seen = await look(s.url, within(2500));
              if (!waiting) return;
              if (seen.plays) learn(s, seen);
              else dead.add(streamKey(s));
              const best = sure.find(x => alive(x) && languageTier(x, savedQuality()) < right);
              if (best?.plays && !providerTier(best)) ready(best);
            });
            const preferred = await Promise.race([preferredReady, Promise.all(probes).then(() => null), pause(1800)]);
            waiting = false;
            if (preferred) return { ...data, sources: sure.filter(alive), preferredStart: preferred };
          }
          const verified = sure.filter(alive);
          if (verified.some(s => languageTier(s, savedQuality()) < right)) {
            return { ...data, sources: verified };
          }
        }
        return others(data);
      }
      // English instead of the title's own language will do, and so will a language that nobody knows: keep all matching alternatives in the menus.
      // But when the viewer has chosen a language, nothing else will.
      async function others(data) {
        const list = await inspect(links.filter(s => alive(s) && rankOf(s) < 3)
          .sort((a, b) => stalled(a) - stalled(b) || providerOrder(a, b) || (kariVideo === 'none' ? isFree(b) - isFree(a) : throughKari(b.url) - throughKari(a.url)) || byPref(a, b))
          .slice(0, 6));
        const good = list.filter(s => rankOf(s) < (chosenLanguage() ? 1 : 3));
        const best = Math.min(...good.map(rankOf));
        return good.length ? { ...data, sources: good.filter(s => rankOf(s) === best || rankOf(s) < 2) } : null;
      }

      // Supplement the unrestricted full lookup with a small, independent UHD query.
      // Never attach its result to the active video or block startup on it.
      let soughtUhd = false;
      async function earlyUhd() {
        if (soughtUhd || fromServer || !KARI_API_URL || !/^[1-9]\d*$/.test(wanted.tmdbId) ||
            links.some(s => alive(s) && heightOf(s) >= 2160) || navigator.connection?.saveData ||
            (kariVideo !== 'full' && parseQualityHeight(savedQuality()) !== 2160)) return;
        soughtUhd = true;
        const q = new URLSearchParams(query);
        q.set('only', 'movysx,pengu');
        q.set('quality', '2160p');
        q.set('externalSkip', '1');
        if (cfg.imdbId && /^tt\d+$/i.test(cfg.imdbId)) q.set('imdbId', cfg.imdbId);
        const res = await fetch(KARI_API_URL + '/api/stream?' + q, {
          signal: AbortSignal.any([signal, AbortSignal.timeout(15000)])
        });
        if (!res.ok || signal.aborted) return;
        const data = kariLinks(await res.json(), false);
        if (signal.aborted || complete) return;
        add(data.sources);
        recordSubtitles(data.subtitles);
        film.refresh?.();
      }

      async function discover() {
        if (fromServer) return fromSite(true);
        // Join the existing TMDB lookup. Retain metadata search for older servers and opaque IDs.
        if (/^[1-9]\d*$/.test(wanted.tmdbId)) {
          try {
            const full = new URLSearchParams(query);
            for (const [key, value] of Object.entries(kariStreamExtras(false))) full.set(key, value);
            full.set('startup', 'full');
            full.set('all', '1');
            full.set('externalSkip', '1');
            const res = await fetch(KARI_API_URL + '/api/stream?' + full, {
              signal: AbortSignal.any([signal, AbortSignal.timeout(50000)])
            });
            if (res.ok) {
              const data = kariLinks(await res.json(), false);
              if (data.sources.some(alive)) return data;
            }
          } catch (err) {
            if (signal.aborted) throw err;
          }
        }
        return fetchKariDirect({ ...wanted, signal });
      }

      function search() {
        everybody ||= discover().then(data => {
          add(data.sources);
          recordSubtitles(data.subtitles);
          complete = true;
          answer = data;
          return data;
        }).catch(err => {
          everybody = null; // it can be tried again
          throw err;
        });
        return everybody;
      }
      // Many of these links are dead, so the best few are looked at before one of them is started
      async function searched() {
        const data = await search();
        if (kariVideo === 'none') await straighten(data.sources); // only those that play without Kari count now
        const rest = data.sources.filter(alive), best = [];
        while (rest.length && best.length < 6) best.push(...rest.splice(rest.indexOf(pickPreferredSource(rest)), 1));
        await inspect(best);
        return data;
      }

      // The quick answer. If that takes long or finds nothing: whoever is first.
      async function first() {
        const early = (KARI_API_URL ? quick() : serverBackup()).catch(err => {
          if (!signal.aborted) console.warn('Kari, quick:', err.message);
          return null;
        });
        const data = await Promise.race([early, pause(1600)]);
        if (data || signal.aborted) return data;
        showMediaMsg('Checking more sources for a playable stream…', false);
        const pending = [searched(), early.then(found => found || Promise.reject(new Error('nothing quick')))];
        if (KARI_API_URL) pending.push(serverBackup());
        return Promise.any(pending);
      }

      function start(data, at = resumeAt()) {
        currentData = data;
        const sources = data.sources.filter(s => playableInBrowser(s) && !dead.has(streamKey(s)) && !isBlocked(s));
        if (!sources.length) {
          forgetQuickAnswer(query);
          data.failed?.();
          throw new Error(data.sources.some(isBlocked) ? USED_UP : 'No direct stream available');
        }
        if (typeof window.Artplayer === 'undefined') throw new Error('Artplayer failed to load');

        destroyMediaArtplayer();
        hideMediaMsg();

        const preferred = data.verifiedStart || data.preferredStart;
        const fresh = sources.filter(s => !stalled(s));
        const pool = fresh.length ? fresh : sources;
        const primary = pool.includes(preferred) && !pool.some(s => providerOrder(s, preferred) < 0) ? preferred : pickPreferredSource(pool);
        const later = sources.filter(s => !pool.includes(s));
        candidateUrls.splice(0, Infinity, ...new Set([...buildCandidateUrls(pool, primary), ...(later.length ? buildCandidateUrls(later, later[0]) : [])]));
        if (!candidateUrls.length) throw new Error(USED_UP); // or the player would take primary.url, through Kari
        recordSubtitles(data.subtitles);
        const subtitles = allSubtitles;
        const defaultSub = pickBestSubTrack(subtitles, readSubPrefs().lang) || subtitles.find(s => s.default) || subtitles[0] || null;
        now = primary;
        startAt = at || 0;

        const since = Date.now();
        let over = false;
        let clearGuard;
        const gaveUp = async () => {
          if (over || signal.aborted) return;
          over = true;
          clearGuard?.();
          film.failed(now.url);
          destroyMediaArtplayer();
          art = null;
          tellParty('load'); // going on elsewhere is no jump of this viewer's
          try {
            if (back && !dead.has(streamKey(back.stream))) {
              const { stream, undo } = back;
              back = null;
              undo?.();
              start({ ...data, sources: [stream] }, startAt);
              return;
            }
            showMediaMsg('Finding server...', false);
            // It has played for a while: links run out after about two hours, and VidRift has new ones
            const fresh = KARI_API_URL && Date.now() - since > 60000 ? await quick().catch(() => null) : null;
            if (signal.aborted) return;
            if (fresh) { start(fresh, startAt); return; }
            // Never queue a new quick lookup behind the slowest provider.
            const pending = [others(data), searched()];
            if (!retriedQuick) {
              retriedQuick = true;
              if (KARI_API_URL) pending.push(quick());
              pending.push(serverBackup());
            }
            const next = await Promise.any(pending.map(async request => {
              const result = await request;
              const sources = result?.sources?.filter(alive);
              if (!sources?.length) throw new Error('No usable alternate stream');
              return { ...result, sources };
            }));
            if (!signal.aborted) start(next, startAt);
          } catch (err) {
            if (signal.aborted) return;
            answer?.failed?.();
            showMediaMsg(notPlaying(err), true);
          }
        };

        art = mediaArtInstance = new window.Artplayer(buildArtBaseOptions({
          container: mediaMount,
          primary,
          sources,
          startUrl: candidateUrls[0] || primary.url,
          candidateUrls,
          defaultSub,
          onFatalError: gaveUp,
          film
        }));
        const instance = art;
        pictured = false;
        art.once('video:playing', () => { if (art === instance) pictured = true; });
        clearGuard = guardFirstFrame(instance, signal, () => {
          if (art === instance && mediaArtInstance === instance) gaveUp();
        }, cfg.isSeries && candidateUrls.length > 1 && /^(?:720|1080)p?$/i.test(primary.quality) ? 3800 : 6500);
        art.once('video:playing', () => {
          if (signal.aborted) return;
          if (complete) return;
          earlyUhd().catch(() => {}); // full discovery remains authoritative
          search().then(() => film.refresh?.(), () => film.refresh?.());
        });
        const { video } = art;
        video.playbackRate = video.defaultPlaybackRate = speed;
        art.on('video:ratechange', () => { if (video.readyState > 1) speed = video.defaultPlaybackRate = video.playbackRate; });
        attachArtCommonEvents(art, at, {
          initialSkipTimes: Array.isArray(data.skipTimes) ? data.skipTimes : [],
          qualityLabel: primary?.quality || '',
          initialSubtitles: subtitles,
          subtitleQuery: {
            mode: wanted.mode,
            title: wanted.title,
            tmdbId: wanted.tmdbId,
            imdbId: (cfg.imdbId && /^tt\d+$/i.test(String(cfg.imdbId))) ? String(cfg.imdbId) : '',
            season: wanted.season,
            episode: wanted.episode
          },
          onSubtitleController: ctrl => { subCtrl = ctrl; },
          onError: gaveUp,
          film
        });
      }

      // The same moment of the film from another stream. If none of these plays, the one before comes back.
      function change(streams, undo) {
        const extraSubs = streams.flatMap(s => (Array.isArray(s.subtitles) ? s.subtitles : []));
        if (extraSubs.length) recordSubtitles(extraSubs);
        else if (allSubtitles.length) subCtrl?.mergeSubtitles(allSubtitles);
        const others = streams.filter(s => s !== now).sort((a, b) => providerOrder(a, b) || rankOf(a) - rankOf(b) || (kariVideo === 'none' ? isFree(b) - isFree(a) : throughKari(b.url) - throughKari(a.url)));
        const best = pickBySize(others, savedQuality());
        if (!best || !art) {
          undo?.();
          say("That one isn't playing right now");
          return false;
        }
        back = { stream: now, undo };
        if (!best.isM3U8 || !now.isM3U8) {
          start({ ...currentData, sources: [best] }, startAt);
          return true;
        }
        candidateUrls.splice(0, Infinity, ...buildCandidateUrls(others, best), ...buildCandidateUrls([now], now));
        tellParty('switch');
        art.type = 'm3u8';
        // Artplayer goes on where the video is, but while a change is under way that is 0
        const at = startAt;
        Promise.resolve(art.switchQuality(candidateUrls[0])).catch(() => {});
        art.once('video:loadedmetadata', () => { if (at > 1) art.currentTime = at; });
        return true;
      }

      // --- languages
      const trackLanguage = t => languageCode(t.lang) || languageCode(t.name);
      const tracks = () => (art?.hls?.audioTracks?.length > 1 ? art.hls.audioTracks : []);
      const heard = () => {
        const list = tracks();
        return (list.length && trackLanguage(list[art.hls.audioTrack] || {})) || languagesOf(now?.marks)[0] || '';
      };

      async function chooseLanguage(code) {
        pendingSwitch?.abort();
        const track = tracks().find(t => trackLanguage(t) === code);
        if (track) { art.hls.audioTrack = track.id; remember(AUDIO_KEY, code); return; }
        say(`Changing to ${languageName(code)}...`);
        const directMatches = links.filter(s => alive(s) && reaches(s, code));
        const pool = directMatches.length ? directMatches : links.filter(s => alive(s) && languagesOf(s.marks).includes(code));
        await switchWhenReady(pool, null, code);
      }

      // Another size in the language that is heard. Streams that don't say what they are in come second.
      const sameLanguage = s => { const code = heard(); return code ? reaches(s, code) : rankOf(s) <= rankOf(now); };
      const fitting = () => links.filter(s => alive(s) && (sameLanguage(s) || !languagesOf(s.marks).length));

      // Keep the current picture and sound until an alternate host actually
      // decodes. Some advertised 4K URLs are offline or use unsupported codecs.
      let pendingSwitch;
      function checkPicture(source, height, stop) {
        return new Promise((resolve, reject) => {
          const video = document.createElement('video');
          video.muted = true;
          video.playsInline = true;
          video.preload = 'auto';
          let hls, done = false;
          const timeout = setTimeout(() => finish(false), 6500);
          const cancel = () => finish(false);
          function finish(ok) {
            if (done) return;
            done = true;
            clearTimeout(timeout);
            stop.removeEventListener('abort', cancel);
            video.onloadeddata = video.onerror = null;
            hls?.destroy();
            video.removeAttribute('src');
            video.load();
            if (ok) resolve(source);
            else reject(new Error('Stream unavailable'));
          }
          if (stop.aborted) return cancel();
          stop.addEventListener('abort', cancel, { once: true });
          video.onerror = cancel;
          video.onloadeddata = () => finish(!height || levelHeight({ width: video.videoWidth, height: video.videoHeight }) === height);
          const url = buildCandidateUrls([source], source)[0];
          if (!url) return cancel();
          if (source.isM3U8 && window.Hls?.isSupported()) {
            hls = new window.Hls({ ...HURRY, autoStartLoad: false, maxBufferLength: 1, maxMaxBufferLength: 2 });
            hls.on(window.Hls.Events.ERROR, (_, err) => { if (err.fatal) cancel(); });
            hls.on(window.Hls.Events.MANIFEST_PARSED, () => {
              const index = hls.levels.findIndex(level => levelHeight(level) === height);
              if (index >= 0) hls.startLevel = index;
              hls.startLoad();
            });
            hls.loadSource(url);
            hls.attachMedia(video);
          } else video.src = url;
        });
      }

      async function switchWhenReady(list, height, language, quiet = false) { // true once it switched
        pendingSwitch?.abort();
        const task = pendingSwitch = new AbortController();
        const stop = AbortSignal.any([task.signal, signal]);
        const before = language ? chosenLanguage() : savedQuality();
        say(height ? 'Checking ' + height + 'p…' : 'Checking source…');
        try {
          const candidates = list.filter(s => s !== now && alive(s))
            .sort((a, b) => Number(sameLanguage(b)) - Number(sameLanguage(a)));
          await straighten(candidates);
          // Limit concurrent probes without dropping later alternatives.
          let ready;
          for (let i = 0; i < candidates.length && !ready && !stop.aborted; i += 3) {
            ready = await Promise.any(candidates.slice(i, i + 3).map(s => checkPicture(s, height, stop))).catch(() => null);
          }
          if (!ready) throw new Error('No playable alternate');
          if (stop.aborted || !art) return;
          if (height) remember(QUALITY_KEY, height + 'p');
          if (language) remember(AUDIO_KEY, language);
          change([ready], () => remember(language ? AUDIO_KEY : QUALITY_KEY, before));
          return true;
        } catch {
          if (!stop.aborted && !quiet) say('That stream is unavailable. Keeping your current stream.');
          return false;
        } finally {
          task.abort();
        }
      }

      function chooseHeight(height) {
        return switchWhenReady(fitting().filter(s => heightOf(s) === height), height);
      }

      const moreItem = what => (complete ? [] : [{
        label: everybody ? 'Looking for more...' : `Find more ${what}`,
        note: everybody ? '' : 'about 30 s',
        pick() {
          if (!everybody) {
            searched().then(async () => {
              const unknown = links.filter(s => alive(s) && !s.plays && heightOf(s) === 0 && rankOf(s) < 3).slice(0, 6);
              if (unknown.length) await inspect(unknown);
              say('More languages and qualities are ready');
            }, () => say('Nothing more found right now'))
              .finally(() => film.refresh?.());
            film.refresh?.();
          }
          return false; // the menu stays open
        }
      }]);

      const film = {
        first, start,
        refresh: null, // draws the open menu again
        async siteFallback() {
          fromServer = true;
          return serverBackup();
        },
        touched() { pendingSwitch?.abort(); },

        // --- from the player
        startAt: () => startAt,
        at(time) { startAt = time; },
        trying(url) {
          now = links.find(s => s.url === url || s.directUrl === url) || now;
          if (back?.stream === now) {
            back.undo?.();
            back = null;
            say("That one isn't playing right now");
          }
          setTimeout(() => film.refresh?.(), 0);
        },
        failed(url) {
          dead.add(url);
          if (!pictured && streamFamily(url)) stalledStreams.add(streamFamily(url));
          forgetQuickAnswer(query);
        },
        provider: () => now?.resolver || '',
        markCam() {
          if (!now || now.cam) return;
          now.cam = true;
          say('This copy was filmed in a cinema (CAM). Try Stream source for another.');
          film.refresh?.();
        },
        hasOther: () => links.some(s => s !== now && alive(s)),
        // Report a broken stream: the source playing now (a fake, the wrong film) is put aside and counts against its
        // provider, and Kari's best other source goes on, from another provider if there is one
        reportNow() {
          const bad = now;
          if (!bad) return null;
          dead.add(streamKey(bad));
          forgetQuickAnswer(query);
          const rest = links.filter(alive).sort(byPref);
          const others = [...rest.filter(s => s.resolver !== bad.resolver), ...rest.filter(s => s.resolver === bad.resolver)];
          const next = others[0] || null;
          return {
            provider: bad.resolver || '', name: bad.label || bad.resolver || 'this source',
            next: next ? next.label || next.resolver || 'the next source' : '',
            switched: next ? switchWhenReady(others, undefined, undefined, true) : Promise.resolve(false)
          };
        },
        isSmaller(height) { // than its playlist says
          now.quality = `${height}p`;
          now.real = height;
          if (isFree(now)) {
            const host = hostOf(now.directUrl);
            if (host) {
              const known = Object.entries({ ...realSizes(), [host]: height }).slice(-20);
              try { localStorage.setItem(SIZE_KEY, JSON.stringify(Object.fromEntries(known))); } catch {}
            }
          }
          film.refresh?.();
        },
        realHeight: () => now?.real || 0,
        // A stream with several languages starts in the right one
        pickTrack(hls) {
          const list = hls.audioTracks || [];
          if (list.length < 2) return;
          const own = chosenLanguage() || languageCode(cfg.language);
          // The default one of that language, if there is one: another can be the description for the blind
          const inThis = code => { const all = list.filter(t => trackLanguage(t) === code); return all.find(t => t.default) || all[0]; };
          const track = inThis(own) || inThis('en');
          if (track && track.id !== hls.audioTrack) hls.audioTrack = track.id;
        },

        // --- for the settings panel
        subtitles() {
          const tracks = [...(currentData?.subtitles || []), ...(answer?.subtitles || [])];
          return [...new Map(tracks.filter(t => t.url).map(t => [t.url, t])).values()];
        },
        audioLabel() {
          const code = heard();
          return code ? languageName(code) : isOriginal(now?.marks) ? 'Original' : 'Default';
        },
        audioItems() {
          const current = heard();
          const known = new Set([current, ...tracks().map(trackLanguage)]);
          for (const s of links.filter(alive)) languagesOf(s.marks).forEach(code => known.add(code));
          known.delete('');
          return [
            ...(current ? [] : [{ label: film.audioLabel(), active: true, pick() {} }]),
            ...[...known].map(code => ({ label: languageName(code), active: code === current, pick() { if (code !== current) chooseLanguage(code); } })),
            ...moreItem('languages')
          ];
        },
        sourceItems() {
          return [...links.filter(alive).sort(providerOrder).map((source, index) => ({
            label: (index + 1) + '. ' + (source.label || 'Kari'),
            note: [source.cam && 'CAM', source.quality, languagesOf(source.marks).join('/')].filter(Boolean).join(' · '),
            active: source === now,
            pick() {
              if (source === now) return;
              switchWhenReady([source]);
            }
          })), ...moreItem('sources')];
        },
        qualityItems(hlsHeights) {
          const real = now?.real || 0;
          // Use the same measured sizes already shown by the HLS menu.
          const here = new Set([
            ...hlsHeights,
            ...(real ? [real] : []),
            ...(art?.hls?.levels || []).map(levelHeight).filter(h => h > 0 && (!real || h <= real))
          ]);
          const list = fitting();
          const heights = [...new Set(list.map(heightOf))].filter(h => h > 0 && !here.has(h)).sort((a, b) => b - a);
          return [
            ...heights.map(h => ({
              label: `${h}p`,
              note: list.some(s => heightOf(s) === h && sameLanguage(s)) ? '' : 'language not stated',
              pick: () => chooseHeight(h)
            })),
            ...moreItem('qualities')
          ];
        }
      };
      return film;
    }

    async function loadMediaArtplayer() {
      if (!mediaMount) return;
      if (mediaAbort) mediaAbort.abort();
      mediaAbort = new AbortController();
      const { signal } = mediaAbort;
      destroyMediaArtplayer(); // or it would go on saving its place, as the place in the next episode
      const mf = mainIframe();
      if (mf) {
        mf.hidden = true;
        if (mf.src && mf.src !== 'about:blank') go(mf, 'about:blank');
      }
      mediaMount.hidden = false;
      const pBtn = document.getElementById('p-popout');
      if (pBtn) pBtn.hidden = true;
      showMediaMsg('Finding server...', false);

      const started = Date.now();
      const film = activeFilm = openFilm(signal);
      try {
        const data = await film.first().catch(err => {
          if (!KARI_API_URL || signal.aborted) throw err;
          return film.siteFallback();
        });
        if (signal.aborted) return;
        if (!Array.isArray(data?.sources) || !data.sources.length) {
          throw new Error(data?.error || 'No direct stream available');
        }
        kariPlays(mediaMount, started);
        film.start(data);
      } catch (err) {
        if (signal.aborted) return;
        destroyMediaArtplayer();
        showMediaMsg(notPlaying(err), true);
        kariFailed(started);
      }
    }

    if (mirror) {
      serverPicks?.regroup(mirror);
      let savedMirror = '';
      try { savedMirror = localStorage.getItem(MIRROR_KEY) || ''; } catch {}
      if (savedMirror && [...mirror.options].some(o => o.value === savedMirror)) mirror.value = savedMirror;
      else mirror.value = firstServer(mirror, readPref('cinebase.defaultServer'), 'artplayer');
      mirror.addEventListener('change', () => {
        try { localStorage.setItem(MIRROR_KEY, mirror.value); } catch {}
        load(true);
      });
    }

    if (backupPillBtn && mirror) backupPillBtn.addEventListener('click', () => moveOn('fail'));

    function buildPStreamEmbedUrl(path, resumeSeconds, audioLang) {
      const u = new URL(`https://embed.pstream.cfd${path}`);
      u.searchParams.set('autoplay', '1');
      // Let P-Stream auto-advance smoothly inside its SPA when Auto-next is ON (preserves fullscreen!)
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
      if (!partyPlayer.inParty) u.searchParams.set('party', '1'); // P-Stream's own parties would work against ours
      u.searchParams.set('lang', 'en');
      if (audioLang) u.searchParams.set('audio', audioLang);
      if (resumeSeconds && resumeSeconds > 0) u.searchParams.set('t', resumeSeconds);
      try {
        const partyCode = new URLSearchParams(window.location.search).get('code');
        if (partyCode) u.searchParams.set('code', partyCode);
      } catch {}
      return u.href;
    }

    const url = (sn = state.s, ep = state.e) => {
      const t = (sn === state.s && ep === state.e) ? resumeAt() : null;
      if (isAnimePlayer && animeProvider === 'pstream') {
        const audioParam = animeAudio === 'dub' ? 'en' : 'ja';
        const epNum = Math.max(1, Number(ep) || 1);
        return buildPStreamEmbedUrl(`/anime/${encodeURIComponent(cfg.id)}/${epNum}`, t, audioParam);
      }
      const domain = (mirror && cfg.players && cfg.players[mirror.value]) ? mirror.value : (cfg.domain || 'www.vidy.st');
      if (domain === 'embed.pstream.cfd') {
        const pCfg = cfg.players[domain];
        const path = pCfg.path.replace('{id}', encodeURIComponent(pCfg.id)).replace('{s}', sn).replace('{e}', ep).split('?')[0];
        return buildPStreamEmbedUrl(path, t, null);
      }
      const domainLower = String(domain || '').toLowerCase();
      const isVidyDomain = domainLower === 'vidy.st' || domainLower.endsWith('.vidy.st');
      const pCfg = (cfg.players && cfg.players[domain]) || { id: cfg.id, path: cfg.path, events: isVidyDomain, startParam: isVidyDomain ? 'progress' : null };
      const u = new URL(`https://${domain}` + pCfg.path
        .replace('{id}', encodeURIComponent(pCfg.id)).replace('{s}', sn).replace('{e}', ep));
      if (pCfg.startParam) {
        if (pCfg.startParam === 'progress') {
          u.searchParams.set('progress', (t && t > 0) ? t : 0);
        } else if (t && t > 0) {
          u.searchParams.set(pCfg.startParam, t);
        }
      }
      return u.href;
    };
    const animeMount = document.getElementById('anime-artplayer');
    const animeMsg = document.getElementById('anime-player-msg');
    const animeAudioBox = document.getElementById('anime-audio');
    const animeServerSel = document.getElementById('anime-server');
    const isAnimePlayer = Boolean(cfg.anime && animeMount);

    const ANIME_SERVER_KEY = `cinebase.animeServer.${cfg.key}`;
    let animeAudio = localStorage.getItem('cinebase.animeAudio') === 'dub' ? 'dub' : 'sub';
    if (animeServerSel) serverPicks?.regroup(animeServerSel);
    let animeProvider = localStorage.getItem(ANIME_SERVER_KEY)
      || (animeServerSel ? firstServer(animeServerSel, readPref('cinebase.defaultAnimeServer'), 'auto') : 'auto');
    const animeBackupPill = document.getElementById('btn-anime-backup');
    if (animeBackupPill) {
      animeBackupPill.addEventListener('click', () => {
        if (animeServerSel && animeServerSel.options.length) {
          moveOn('fail');
          return;
        }
        animeProvider = animeProvider === 'vidy' ? 'pstream' : (animeProvider === 'pstream' ? 'auto' : 'vidy');
        try { localStorage.setItem(ANIME_SERVER_KEY, animeProvider); } catch {}
        syncAnimeAudioHint();
        load(true);
      });
    }
    let artInstance = null;
    let animeAbort = null;

    function showAnimeMsg(text, allowRetry = false) {
      if (!animeMsg) return;
      animeMsg.replaceChildren();
      const p = document.createElement('p');
      p.textContent = text;
      animeMsg.append(p);
      if (allowRetry) {
        const actions = document.createElement('div');
        actions.className = 'anime-msg-actions';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'sbtn sbtn-play';
        btn.textContent = 'Retry';
        btn.addEventListener('click', () => load(true));
        actions.append(btn);
        if (mainIframe()) {
          const vidyBtn = document.createElement('button');
          vidyBtn.type = 'button';
          vidyBtn.className = 'sbtn sbtn-glass';
          vidyBtn.textContent = 'Play on Vidy';
          vidyBtn.addEventListener('click', () => {
            animeProvider = 'vidy';
            try { localStorage.setItem(ANIME_SERVER_KEY, 'vidy'); } catch {}
            if (animeServerSel) animeServerSel.value = 'vidy';
            load(true);
          });
          actions.append(vidyBtn);
        }
        animeMsg.append(actions);
        tellParty('error');
      }
      animeMsg.hidden = false;
    }

    function hideAnimeMsg() {
      if (animeMsg) animeMsg.hidden = true;
    }

    function syncAnimeAudioHint() {
      if (!animeAudioBox) return;
      const tip = animeProvider === 'vidy' ? 'Vidy manages audio inside its player' : '';
      animeAudioBox.title = tip;
      animeAudioBox.querySelectorAll('button[data-audio]').forEach(btn => {
        btn.title = tip;
      });
    }

    if (animeAudioBox) {
      syncAnimeAudioHint();
      animeAudioBox.querySelectorAll('button[data-audio]').forEach(btn => {
        btn.classList.toggle('on', btn.dataset.audio === animeAudio);
        btn.addEventListener('click', () => {
          if (animeProvider === 'vidy') {
            showPlayerToast('Vidy manages audio inside its player');
            return;
          }
          const nextAudio = btn.dataset.audio === 'dub' ? 'dub' : 'sub';
          animeTrackLang = '';
          if (nextAudio === animeAudio) return;
          animeAudio = nextAudio;
          try { localStorage.setItem('cinebase.animeAudio', animeAudio); } catch {}
          animeAudioBox.querySelectorAll('button[data-audio]').forEach(b => b.classList.toggle('on', b.dataset.audio === animeAudio));
          load(true);
        });
      });
    }

    if (animeServerSel) {
      // A server remembered from before may not be set up any more
      if (![...animeServerSel.options].some(o => o.value === animeProvider)) animeProvider = 'auto';
      animeServerSel.value = animeProvider;
      syncAnimeAudioHint();
      animeServerSel.addEventListener('change', () => {
        animeProvider = animeServerSel.value;
        try { localStorage.setItem(ANIME_SERVER_KEY, animeProvider); } catch {}
        syncAnimeAudioHint();
        load(true);
      });
    }

    function destroyArtplayer() {
      if (artInstance) {
        destroyForGood(artInstance);
        artInstance = null;
      }
      if (animeMount) animeMount.replaceChildren();
    }

    let animeStarted = 0;
    function fallbackToVidy(err) {
      destroyArtplayer();
      showAnimeMsg(notPlaying(err), true);
      if (animeProvider === 'auto') kariFailed(animeStarted);
    }

    async function loadAnimeEpisode(epNum) {
      if (!isAnimePlayer) return;
      if (animeAbort) animeAbort.abort();
      const { signal } = animeAbort = new AbortController();
      destroyArtplayer(); // or it would go on saving its place, as the place in the next episode
      const mf = mainIframe();
      if (mf) {
        mf.hidden = true;
        if (mf.src && mf.src !== 'about:blank') go(mf, 'about:blank');
      }
      if (animeMount) animeMount.hidden = false;
      const pBtn = document.getElementById('p-popout');
      if (pBtn) pBtn.hidden = true;
      showAnimeMsg('Finding server...', false);
      animeStarted = Date.now();
      if (animeProvider === 'auto') kariPlays(animeMount, animeStarted);

      try {
        let data = null;
        if (KARI_API_URL && (!animeProvider || animeProvider === 'auto')) {
          try {
            showAnimeMsg('Finding server...', false);
            data = await fetchKariDirect({
              mode: 'anime',
              title: cfg.title || '',
              year: String(cfg.year || ''),
              tmdbId: String(cfg.tmdbId || ''),
              anilistId: String(cfg.id || ''),
              episode: epNum,
              audio: animeAudio,
              signal: animeAbort.signal
            });
          } catch (kariErr) {
            if (kariErr && kariErr.name === 'AbortError') throw kariErr;
            console.warn(kariErr?.message || 'Kari failed');
          }
        }
        if (!data) {
          const qs = new URLSearchParams({ audio: animeAudio });
          if (cfg.title) qs.set('title', cfg.title);
          if (cfg.year) qs.set('year', String(cfg.year));
          if (cfg.tmdbId) qs.set('tmdbId', String(cfg.tmdbId));
          if (animeProvider && animeProvider !== 'vidy') qs.set('provider', animeProvider);
          try {
            const savedQ = localStorage.getItem(QUALITY_KEY);
            if (savedQ) qs.set('quality', savedQ);
          } catch {}
          const res = await fetch(`/api/anime/watch/${encodeURIComponent(cfg.id)}/${encodeURIComponent(epNum)}?${qs.toString()}`, {
            signal: animeAbort.signal
          });
          data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || 'No stream sources available for this episode.');
        }
        if (!Array.isArray(data?.sources) || !data.sources.length) {
          throw new Error(data?.error || 'No stream sources available for this episode.');
        }

        await straighten(data.sources);
        if (signal.aborted) return;

        if (animeServerSel && Array.isArray(data.providers)) {
          const keepAuto = animeProvider === 'auto';
          animeServerSel.replaceChildren();
          const vidyOpt = document.createElement('option');
          vidyOpt.value = 'vidy';
          vidyOpt.textContent = 'Vidy';
          animeServerSel.append(vidyOpt);
          const pstreamProv = data.providers.find(p => p.id === 'pstream');
          if (pstreamProv) {
            const pOpt = document.createElement('option');
            pOpt.value = pstreamProv.id;
            pOpt.textContent = pstreamProv.label;
            animeServerSel.append(pOpt);
          }
          const autoOpt = document.createElement('option');
          autoOpt.value = 'auto';
          autoOpt.textContent = 'Kari (Auto)';
          animeServerSel.prepend(autoOpt);
          data.providers.forEach(p => {
            if (p.id === 'pstream') return;
            const opt = document.createElement('option');
            opt.value = p.id;
            opt.textContent = p.id === data.provider ? `${p.label} ★` : p.label;
            animeServerSel.append(opt);
          });
          const nextSel = keepAuto ? 'auto' : (data.provider || 'auto');
          animeServerSel.value = [...animeServerSel.options].some(o => o.value === nextSel) ? nextSel : 'auto';
        }

        const sources = data.sources.filter(s => (s.url || s.directUrl) && !isBlocked(s));
        if (!sources.length) throw new Error(USED_UP);
        const primary = pickPreferredSource(sources);
        const subtitles = Array.isArray(data.subtitles) ? data.subtitles : [];
        const defaultSub = pickBestSubTrack(subtitles, readSubPrefs().lang) || subtitles.find(s => s.default) || subtitles[0] || null;

        if (typeof window.Artplayer === 'undefined') {
          throw new Error('Video player failed to initialize. Please refresh the page.');
        }

        destroyArtplayer();
        hideAnimeMsg();

        const resumeTime = resumeAt();
        const candidateUrls = buildCandidateUrls(sources, primary);
        const startUrl = candidateUrls[0] || preferredSourceUrl(primary);

        const artOpts = buildArtBaseOptions({
          container: animeMount,
          primary,
          sources,
          startUrl,
          candidateUrls,
          defaultSub,
          onFatalError: errData => {
            data.failed?.();
            fallbackToVidy(errData);
          },
          extra: { autoSize: false, autoMini: false, screenshot: false }
        });

        artInstance = new window.Artplayer(artOpts);
        attachArtCommonEvents(artInstance, resumeTime, {
          initialSkipTimes: Array.isArray(data.skipTimes) ? data.skipTimes : [],
          qualityLabel: primary?.quality || '',
          sources,
          candidateUrls,
          currentSource: primary,
          initialSubtitles: subtitles,
          subtitleQuery: {
            mode: 'anime',
            title: cfg.title || '',
            tmdbId: String(cfg.tmdbId || ''),
            imdbId: (cfg.imdbId && /^tt\d+$/i.test(String(cfg.imdbId))) ? String(cfg.imdbId) : '',
            id: String(cfg.id || ''),
            anilistId: String(cfg.id || ''),
            episode: epNum
          },
          onError: () => { data.failed?.(); fallbackToVidy(); },
          onReadyExtra: () => {
            if (cfg.isSeries && data.provider && data.via !== 'kari-direct' && typeof window._cinebasePrefetchAnime === 'function') {
              window._cinebasePrefetchAnime(data.provider);
            }
          }
        });
      } catch (err) {
        if (err && err.name === 'AbortError') return;
        fallbackToVidy(err);
      }
    }

    const load = (force = false) => {
      loaded = true;
      tellParty('load');
      startedServer(isAnimePlayer ? animeProvider : mirror?.value || '');
      const isAnimeIframe = isAnimePlayer && (animeProvider === 'vidy' || animeProvider === 'pstream');
      if (isAnimePlayer && !isAnimeIframe) {
        loadAnimeEpisode(state.e);
        return;
      }
      if (isAnimeIframe) {
        if (animeAbort) animeAbort.abort();
        destroyArtplayer();
        hideAnimeMsg();
        if (animeMount) animeMount.hidden = true;
        const mf = mainIframe();
        if (mf) mf.hidden = false;
        const pBtn = document.getElementById('p-popout');
        if (pBtn) pBtn.hidden = false;
      }
      if (!isAnimePlayer && mirror && mirror.value === 'artplayer') {
        loadMediaArtplayer();
        return;
      }
      if (!isAnimePlayer && mediaMount) {
        if (mediaAbort) mediaAbort.abort();
        destroyMediaArtplayer();
        hideMediaMsg();
        mediaMount.hidden = true;
        const mf = mainIframe();
        if (mf) mf.hidden = false;
        const pBtn = document.getElementById('p-popout');
        if (pBtn) pBtn.hidden = false;
      }
      const u = url();
      if (pipWin && !pipFrame) { try { pipWin.location.href = u; } catch {} return; } // plain pop-up
      const f = frame();
      if (!f) return;
      if (force || f.src !== u) {
        go(f, u);
      } else {
        const updated = applyAdSandbox(f, u, { assignSrc: true, referrerPolicy: referrerPolicyFor(u) });
        if (pipFrame && updated !== f) pipFrame = updated;
      }
    };

    // Playback events posted by Vidy / P-Stream players. Only trust our own iframe.
    let lastSaved = 0;
    let lastServerSync = 0;
    let knownDur = 0; // length of what is playing; the last save on leaving does not carry it
    let pstreamNextTimer = null;

    // Ticks the episode off on the title page
    function markWatched() {
      const id = cfg.anime ? `${state.e}` : `${state.s}.${state.e}`;
      try {
        const seen = JSON.parse(localStorage.getItem(cfg.watched) || '[]');
        if (!seen.includes(id)) localStorage.setItem(cfg.watched, JSON.stringify([...seen, id]));
      } catch {}
    }

    // Synchronize playback progress to active profile's watch history on backend
    function syncHistoryToServer(time, dur) {
      if (!Number.isFinite(time) || time < 30) return;
      if (dur > 0) knownDur = dur;
      if (cfg.isSeries && finished(time, dur)) markWatched();
      const now = Date.now();
      if (now - lastServerSync < 10000 && time > 0) return; // throttle 10s
      lastServerSync = now;
      const mediaType = cfg.anime ? 'anime' : (cfg.isSeries ? 'series' : 'movie');
      const payload = {
        media_type: mediaType,
        media_id: String(cfg.id || cfg.key),
        title: cfg.title || 'Untitled',
        poster_url: cfg.poster || '',
        href: cfg.href, // the title page, not this player page
        season: cfg.isSeries ? state.s : null,
        episode: cfg.isSeries ? state.e : null,
        progress_seconds: Math.floor(time || 0),
        duration_seconds: Math.floor(dur || knownDur || 0)
      };
      try {
        fetch('/api/history', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          keepalive: true
        }).catch(() => {});
      } catch {}
    }

    let play = () => {}, step = () => null;
    function onPlayerMessage(e) {
      const activeF = frame();
      if (!activeF || e.source !== activeF.contentWindow) return;
      let msg = e.data;
      if (typeof msg === 'string') {
        try { msg = JSON.parse(msg); } catch { return; }
      }
      if (!msg || typeof msg !== 'object') return;

      // Do NOT process MEDIA_DATA for episode navigation — MEDIA_DATA is a bulk localStorage dump
      // where last_episode_watched can be stale and falsely revert state.e to 1.
      if (msg.type === 'MEDIA_DATA') return;
      // Accept { type: 'PLAYER_EVENT', data: {...} }, { type: 'pstream', event: '...', media: {...}, time, duration }, and direct { event: '...' }
      const isPStreamEvt = msg.type === 'pstream';
      const isPlayerEvt = isPStreamEvt || msg.type === 'PLAYER_EVENT' || typeof msg.event === 'string' || typeof msg.data?.event === 'string';
      if (!isPlayerEvt) return;

      const data = (msg.data && typeof msg.data === 'object') ? msg.data : msg;
      const isAnime = Boolean(cfg.anime || data.type === 'anime' || msg.media?.kind === 'anime');
      let epNum;
      let snNum;

      if (isPStreamEvt) {
        epNum = msg.media?.episode != null ? Number(msg.media.episode) : NaN;
        if (isAnime && Number.isFinite(epNum) && epNum > 0) {
          const tab = cfg.seasons?.find(x => epNum >= (x.start || 1) && (!x.episodes || epNum <= (x.start || 1) + x.episodes - 1));
          snNum = tab ? tab.n : 1;
        } else {
          snNum = msg.media?.season != null ? Number(msg.media.season) : NaN;
        }
      } else if (isAnime) {
        // Vidy's anime URL structure is /anime/:id/:episode (there is no season param).
        // Inside Vidy's video player (chunk 5114), param 1 (episode) is assigned to `season`, while `episode` defaults to 1.
        // Therefore, for anime events from Vidy, `data.season` is the real episode number, whereas `data.episode` is always 1!
        const rawSeason = data.season != null ? data.season : msg.season;
        const rawEpisode = data.episode != null ? data.episode : msg.episode;
        const parsedSeason = rawSeason != null ? Number(rawSeason) : NaN;
        const parsedEpisode = rawEpisode != null ? Number(rawEpisode) : NaN;
        epNum = Number.isFinite(parsedSeason) && parsedSeason > 0
          ? parsedSeason
          : (Number.isFinite(parsedEpisode) && parsedEpisode > 0 ? parsedEpisode : state.e);

        const tab = cfg.seasons?.find(x => epNum >= (x.start || 1) && (!x.episodes || epNum <= (x.start || 1) + x.episodes - 1));
        snNum = tab ? tab.n : 1;
      } else {
        const rawEpisode = data.episode != null ? data.episode : msg.episode;
        const rawSeason = data.season != null ? data.season : msg.season;
        epNum = rawEpisode != null ? Number(rawEpisode) : NaN;
        snNum = rawSeason != null ? Number(rawSeason) : NaN;
      }

      const event = data.event || msg.event;
      if (isPStreamEvt) pstreamOrigin = e.origin;
      if (allowAdsBtn && ['play', 'time', 'timeupdate'].includes(event)) allowAdsBtn.hidden = true; // it plays: nothing is blocked
      if (isPStreamEvt && event === 'error') tellParty('error');
      if (isPStreamEvt && (event === 'error' || event === 'status')) return;

      // 1. If we commanded a manual navigation, ignore any stale messages from old episodes until target loads
      if (pendingNav) {
        if (Date.now() < pendingNav.deadline) {
          if (Number.isFinite(epNum) && epNum === pendingNav.e && (!snNum || snNum === pendingNav.s)) {
            pendingNav = null; // Target episode arrived!
          } else {
            return; // Drop stale messages from old episode while target is loading
          }
        } else {
          pendingNav = null;
          // Deadline expired: do not let an event from an old episode revert state.e
          if (Number.isFinite(epNum) && epNum !== state.e) return;
        }
      }

      // 2. Synchronize when user navigates inside Vidy or P-Stream (Next Episode button, Episodes drawer, etc.)
      if (cfg.isSeries && Number.isFinite(epNum) && epNum > 0) {
        const diffEp = epNum !== state.e;
        const diffSn = Number.isFinite(snNum) && snNum > 0 && snNum !== state.s;
        if (diffEp || diffSn) {
          // Clear previously finished episode's saved position so re-watching starts at 0:00
          try { localStorage.removeItem(posKey(state.s, state.e)); } catch {}
          const targetSn = diffSn ? snNum : state.s;
          clearTimeout(pstreamNextTimer);
          if (isPStreamEvt && typeof window._cinebaseSyncEpisodeUI === 'function') {
            // P-Stream already transitioned internally inside its React player — sync UI/counter smoothly without reloading iframe
            window._cinebaseSyncEpisodeUI(targetSn, epNum);
          } else {
            play(targetSn, epNum);
          }
          return;
        }
      }

      // P-Stream says 0 until it has found a source: that is not where the viewer is
      if (isPStreamEvt && event === 'media') return;
      if (isPStreamEvt && event !== 'episode') tellParty(event, msg.time, msg.duration);
      if (isPStreamEvt && (event === 'ready' || (event === 'play' && !msg.time))) return;

      const rawTime = data.currentTime != null ? data.currentTime : (msg.currentTime != null ? msg.currentTime : msg.time);
      const currentTime = rawTime != null ? Number(rawTime) : NaN;
      const rawDur = data.duration != null ? data.duration : msg.duration;
      const duration = rawDur != null ? Number(rawDur) : NaN;

      // 3. Save watch progress periodically during playback
      if (Number.isFinite(currentTime)) {
        const isNearEnd = finished(currentTime, duration);
        const isFinished = Number.isFinite(duration) && duration > 60 && currentTime >= duration - 1;

        if (isFinished && cfg.isSeries && autoNext && !pendingNav && !isPStreamEvt) {
          // Episode reached the end on non-SPA iframe player -> clear saved position and advance cleanly
          try { localStorage.removeItem(posKey(snNum || state.s, epNum || state.e)); } catch {}
          lastSaved = 0;
          const nxt = step(1);
          if (nxt) {
            play(nxt.s, nxt.e);
            return;
          }
        } else if (isNearEnd) {
          // If within credits / end, clear saved position so future visits start from 0:00
          try { localStorage.removeItem(posKey(snNum || state.s, epNum || state.e)); } catch {}
          lastSaved = 0;
          syncHistoryToServer(duration || currentTime, duration);
        } else if (currentTime >= 30 && Math.abs(currentTime - lastSaved) >= 5) {
          lastSaved = currentTime;
          try {
            localStorage.setItem(posKey(snNum || state.s, epNum || state.e), JSON.stringify({
              t: currentTime,
              d: Number.isFinite(duration) && duration > 0 ? duration : null
            }));
          } catch {}
          syncHistoryToServer(currentTime, duration);
        }
      }

      // 4. When episode finishes, advance to next episode if autoNext is on
      if (event === 'ended') {
        try { localStorage.removeItem(posKey(snNum || state.s, epNum || state.e)); } catch {}
        lastSaved = 0;
        syncHistoryToServer(duration || 0, duration || 0);
        if (cfg.isSeries && autoNext && !pendingNav) {
          const nxt = step(1);
          if (nxt) {
            if (isPStreamEvt) {
              // Give P-Stream's SPA auto-next ~4s to transition without leaving fullscreen; fall back to reload only if needed
              clearTimeout(pstreamNextTimer);
              pstreamNextTimer = setTimeout(() => {
                if (!pendingNav && state.e === (epNum || state.e)) play(nxt.s, nxt.e);
              }, 4000);
            } else {
              play(nxt.s, nxt.e);
            }
          }
        }
      }
    }
    addEventListener('message', onPlayerMessage);
    window.addEventListener('beforeunload', () => {
      if (lastSaved > 0) syncHistoryToServer(lastSaved, 0);
    });

    const popBtn = document.getElementById('p-popout');
    const popLabel = popBtn?.querySelector('[data-label]');
    const fsBtn = document.getElementById('p-fullscreen');
    if (fsBtn) {
      fsBtn.addEventListener('click', togglePlayerFullscreen);
      document.addEventListener('fullscreenchange', syncFullscreenBtn);
      document.addEventListener('webkitfullscreenchange', syncFullscreenBtn);
    }

    // Keyboard 'F' shortcut for full screen
    window.addEventListener('keydown', (e) => {
      if ((e.key === 'f' || e.key === 'F') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const tag = document.activeElement?.tagName?.toLowerCase();
        if (tag !== 'input' && tag !== 'textarea' && tag !== 'select') {
          e.preventDefault();
          togglePlayerFullscreen();
        }
      }
    });
    const popped = document.getElementById('p-popped');
    let pollClosed;

    function bringBack() {
      if (!pipWin) return;
      const w = pipWin;
      pipWin = null;
      pipFrame = null;
      clearInterval(pollClosed);
      player.classList.remove('popped');
      popped.hidden = true;
      popLabel.textContent = 'Pop out';
      load(); // back in the page, resuming from the saved position
      try { if (!w.closed) w.close(); } catch {}
    }

    async function popOut() {
      if (pipWin) return bringBack();
      const u = url();
      if ('documentPictureInPicture' in window) {
        try {
          pipWin = await documentPictureInPicture.requestWindow({ width: 640, height: 360 });
        } catch { pipWin = null; }
      }
      if (pipWin) {
        installWindowShield(pipWin);
        const d = pipWin.document;
        d.title = cfg.title || 'CineBase';
        const style = d.createElement('style');
        style.textContent = 'html,body{margin:0;height:100%;background:#000;overflow:hidden}iframe{position:fixed;inset:0;width:100%;height:100%;border:0}';
        d.head.append(style);
        const curFrame = mainIframe();
        const rp = referrerPolicyFor(u);
        pipFrame = d.createElement('iframe');
        for (const a of ['allow', 'allowfullscreen', 'title']) {
          if (curFrame?.hasAttribute(a)) pipFrame.setAttribute(a, curFrame.getAttribute(a));
        }
        pipFrame = applyAdSandbox(pipFrame, u, { referrerPolicy: rp });
        pipFrame.src = u;
        d.body.append(pipFrame);
        pipWin.addEventListener('message', onPlayerMessage); // the player now reports to the pop-out window
        pipWin.addEventListener('pagehide', bringBack);
      } else {
        // No Document PiP (Firefox, Safari): a normal small window — not always on top
        pipWin = window.open(u, 'cinebase-player', 'popup,width=720,height=405');
        if (!pipWin) { popLabel.textContent = 'Allow pop-ups to pop out'; return; }
        pollClosed = setInterval(() => { if (pipWin?.closed) bringBack(); }, 700);
      }
      const mf = mainIframe();
      if (mf) go(mf, 'about:blank'); // stop the page copy so audio doesn't play twice
      player.classList.add('popped');
      popped.hidden = false;
      popLabel.textContent = 'Bring back';
      syncAllowAdsHint(u);
    }

    if (popBtn && mainIframe()) popBtn.addEventListener('click', popOut);
    const bringBackBtn = document.getElementById('p-bringback');
    if (bringBackBtn) bringBackBtn.addEventListener('click', bringBack);
    addEventListener('pagehide', () => { try { pipWin?.close(); } catch {} });

    if (cfg.isSeries) {
      const seasons = cfg.seasons;
      const tabs = [...document.querySelectorAll('.season-tab')];
      const list = document.getElementById('ep-list');
      const now = document.getElementById('ep-now');
      const prev = document.getElementById('ep-prev'), next = document.getElementById('ep-next');
      const cache = {}; // season number -> episodes from TMDB / AniList (or null if unavailable)
      if (cfg.initialEpisodes && Array.isArray(cfg.initialEpisodes) && cfg.initialEpisodes.length) {
        cache[1] = cfg.initialEpisodes;
      }
      let shown = null; // season whose episodes are listed

      const sIdx = s => seasons.findIndex(x => x.n === s);
      const count = s => cache[s]?.length || seasons[sIdx(s)]?.episodes || null;
      const first = s => seasons[sIdx(s)]?.start || 1; // anime tabs start at 101, 201, …
      const last = s => (count(s) ? first(s) + count(s) - 1 : null);
      const aired = (s, e) => { const ep = cache[s]?.find(x => x.n === e); return !ep || ep.aired; };
      const fmtDate = d => new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
      const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };

      async function episodes(s) {
        if (s in cache) return cache[s];
        if (!cfg.epBase) return (cache[s] = null);
        try {
          const r = await fetch(`${cfg.epBase}${s}`);
          cache[s] = r.ok ? await r.json() : null;
        } catch { cache[s] = null; }
        return cache[s];
      }

      function card(s, ep) {
        const b = el('button', 'ep-card');
        b.type = 'button';
        b.dataset.e = ep.n;
        if (ep.overview) b.title = ep.overview;
        const thumb = el('span', 'ep-thumb');
        if (ep.still) {
          const img = el('img');
          img.src = ep.still.replace('/t/p/w500/', '/t/p/w300/'); // small in this list
          img.alt = '';
          img.loading = 'lazy';
          img.decoding = 'async';
          img.onerror = () => img.remove();
          thumb.append(img);
        }
        thumb.append(el('span', 'ep-badge', `E${ep.n}`), el('span', 'ep-playing', '▶ Playing'));
        const info = el('span', 'ep-info');
        const meta = ep.aired === false
          ? (ep.air_date ? `Airs ${fmtDate(ep.air_date)}` : 'Not aired yet')
          : [ep.runtime && `${ep.runtime} min`, ep.air_date && fmtDate(ep.air_date)].filter(Boolean).join(' · ');
        info.append(el('b', null, ep.name), el('small', null, meta));
        b.append(thumb, info);
        if (ep.aired === false) { b.disabled = true; b.classList.add('upcoming'); }
        else b.addEventListener('click', () => play(s, ep.n));
        return b;
      }

      // Neighbouring episode, crossing into the next/previous season when counts are known
      step = function (dir) {
        const end = last(state.s);
        if (dir > 0) {
          if (!end || state.e < end) return aired(state.s, state.e + 1) ? { s: state.s, e: state.e + 1 } : null;
          const ns = seasons[sIdx(state.s) + 1];
          return ns ? { s: ns.n, e: first(ns.n) } : null;
        }
        if (state.e > first(state.s)) return { s: state.s, e: state.e - 1 };
        const ps = seasons[sIdx(state.s) - 1];
        return ps ? { s: ps.n, e: last(ps.n) || first(ps.n) } : null;
      }

      function mark() {
        list.querySelectorAll('.ep-card').forEach(c => {
          const on = shown === state.s && +c.dataset.e === state.e;
          c.classList.toggle('on', on);
          c.setAttribute('aria-current', on ? 'true' : 'false');
          if (on) list.scrollTo({ top: c.offsetTop - list.offsetTop - 12, behavior: 'smooth' }); // the list only, not the page
        });
        const name = cache[state.s]?.find(x => x.n === state.e)?.name;
        const label = cfg.anime ? `Episode ${state.e}` : `S${state.s} E${state.e}`;
        now.textContent = label + (name && name !== `Episode ${state.e}` ? ` · ${name}` : '');
        document.title = `${cfg.title} · ${label}`;
        // The address always names the episode that is playing
        const at = `${cfg.watch}/${cfg.anime && cfg.href.startsWith('/a/') ? '' : `${state.s}/`}${state.e}`;
        if (location.pathname !== at) history.replaceState(history.state, '', at + location.search);
        if (jump) jump.value = state.e;
        prev.disabled = !step(-1);
        next.disabled = !step(1);
        document.dispatchEvent(new CustomEvent('cb:episode', { detail: { s: state.s, e: state.e } })); // player-skins.js
      }

      function renderCards(s, eps) {
        const items = eps?.length
          ? eps
          : Array.from({ length: count(s) || (cfg.anime ? Math.max(24, state.e) : 10) }, (_, i) => ({ n: first(s) + i, name: `Episode ${first(s) + i}` }));
        list.replaceChildren(...(items.length ? items.map(ep => card(s, ep)) : [el('p', 'ep-msg', cfg.anime ? 'Episode list unavailable — enter an episode number or use Prev / Next.' : 'Episode list unavailable — use Prev / Next.')]));
      }

      async function showSeason(s) {
        shown = s;
        tabs.forEach(t => {
          const on = +t.dataset.season === s;
          t.setAttribute('aria-selected', String(on));
          if (on) t.parentElement.scrollLeft = t.offsetLeft - t.parentElement.offsetLeft - 8; // the row only: opening a title must not scroll the page
        });

        // 1. Render cards instantly from cache or known counts (0ms delay)
        renderCards(s, cache[s]);
        mark();

        // 2. Fetch full metadata in background (enriching titles, stills, air dates)
        const eps = await episodes(s);
        if (shown !== s) return; // switched again while loading
        if (eps?.length) {
          renderCards(s, eps);
            mark();
        }
      }

      let prefetchTimer = null;
      function schedulePrefetch() {
        if (!cfg.isSeries || isAnimePlayer) return;
        clearTimeout(prefetchTimer);
        prefetchTimer = setTimeout(() => {
          const nxt = step(1);
          if (!nxt) return;
          if (mirror && mirror.value === 'artplayer') {
            if (KARI_API_URL) return; // see _cinebasePrepareNext
            const qs = new URLSearchParams({
              title: cfg.title || '',
              year: String(cfg.year || ''),
              tmdbId: String(cfg.tmdbId || cfg.id || ''),
              type: 'Series',
              season: String(nxt.s || 1),
              episode: String(nxt.e || 1)
            });
            fetch(`/api/media/watch?${qs.toString()}`).catch(() => {});
            return;
          }
          try {
            const nextHref = url(nxt.s, nxt.e);
            let link = document.getElementById('p-prefetch-next');
            if (!link) {
              link = document.createElement('link');
              link.id = 'p-prefetch-next';
              link.rel = 'prefetch';
              link.as = 'document';
              document.head.appendChild(link);
            }
            link.href = nextHref;
          } catch {}
        }, 3500);
      }

      window._cinebasePrefetchAnime = (winningProvider) => {
        const nxt = step(1);
        if (!nxt || !winningProvider || winningProvider === 'vidy') return;
        clearTimeout(prefetchTimer);
        prefetchTimer = setTimeout(() => {
          const qs = new URLSearchParams({ audio: animeAudio, provider: winningProvider });
          fetch(`/api/anime/watch/${encodeURIComponent(cfg.id)}/${encodeURIComponent(nxt.e)}?${qs.toString()}`).catch(() => {});
        }, 5000);
      };

      // Shortly before the end, so that the next episode starts at once and its links are fresh
      let prepared = '';
      window._cinebasePrepareNext = () => {
        const nxt = !cfg.anime && KARI_API_URL && Number(cfg.tmdbId || cfg.id) > 0 && step(1);
        if (!nxt) return;
        const query = quickQuery({ mode: 'tv', tmdbId: String(cfg.tmdbId || cfg.id), season: nxt.s, episode: nxt.e });
        if (prepared === query) return;
        prepared = query;
        askQuick(query).catch(() => setTimeout(() => { if (prepared === query) prepared = ''; }, 15000));
      };

      window._cinebaseStepNext = () => {
        const nxt = step(1);
        if (nxt) play(nxt.s, nxt.e);
      };

      function commitEpisode(s, e, { reload = true } = {}) {
        clearTimeout(pstreamNextTimer);
        s = Number(s); e = Number(e);
        if (cfg.anime) {
          const tab = seasons.find(x => e >= first(x.n) && (!last(x.n) || e <= last(x.n)));
          s = tab ? tab.n : (seasons[0]?.n || 1);
        }
        state.s = s; state.e = e;
        lastSaved = 0;
        knownDur = 0;
        try { localStorage.setItem(EP_KEY, JSON.stringify(state)); } catch {}
        lastServerSync = 0;
        syncHistoryToServer(resumeAt() || 0, 0);
        pendingNav = reload ? { s, e, deadline: Date.now() + 25000 } : null;
        tellParty('episode');
        if (reload) load(true);
        if (shown !== s) showSeason(s); else mark();
        schedulePrefetch();
      }

      window._cinebaseSyncEpisodeUI = (s, e) => commitEpisode(s, e, { reload: false });
      play = (s, e) => commitEpisode(s, e, { reload: true });
      partyPlayer.play = play;
      // For the Netflix and Apple TV looks (player-skins.js): seasons, episodes, the one playing and the next one
      window.cbEpisodes = {
        anime: Boolean(cfg.anime),
        seasons: () => seasons,
        state: () => ({ s: state.s, e: state.e }),
        cached: s => (s in cache ? cache[s] : undefined), // undefined: not asked yet; null: there is no list
        list: s => episodes(s),
        next: () => step(1),
        play: (s, e) => play(s, e),
        first: s => first(s)
      };

      tabs.forEach(t => t.addEventListener('click', () => showSeason(+t.dataset.season)));
      // Anime: jump straight to any episode number (long shows / unknown counts)
      const jump = document.getElementById('ep-jump');
      jump?.addEventListener('change', () => {
        const e = Math.max(1, parseInt(jump.value, 10) || 1);
        const tab = seasons.find(x => e >= first(x.n) && (!last(x.n) || e <= last(x.n))) || seasons[seasons.length - 1];
        play(tab.n, e);
      });
      prev.addEventListener('click', () => { const t = step(-1); if (t) play(t.s, t.e); });
      next.addEventListener('click', () => { const t = step(1); if (t) play(t.s, t.e); });
      // Resume where this viewer left off
      try {
        const saved = cfg.start || JSON.parse(localStorage.getItem(EP_KEY) || 'null');
        if (saved && sIdx(saved.s) >= 0 && saved.e >= 1) Object.assign(state, { s: saved.s, e: saved.e });
      } catch {}
      if (cfg.anime) {
        const tab = seasons.find(x => state.e >= first(x.n) && (!last(x.n) || state.e <= last(x.n)));
        state.s = tab ? tab.n : (seasons[0]?.n || 1);
      } else {
        if (sIdx(state.s) < 0 && seasons.length) state.s = seasons[0].n;
        if (state.e < first(state.s)) state.e = first(state.s);
      }
      if (state.s !== 1 || state.e !== 1) {
        pendingNav = { s: state.s, e: state.e, deadline: Date.now() + 15000 };
      }
      showSeason(state.s);
      schedulePrefetch();
    }

    // With an invitation to a watch party the player waits for the answer (party.js)
    if (!cfg.party || cfg.party === 'over') load();
  }
})();
