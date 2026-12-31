// Runs before the page is drawn, so the chosen theme never flashes in late.
(() => {
  const root = document.documentElement;
  const get = k => { try { return localStorage.getItem(k); } catch { return null; } };
  const sget = k => { try { return sessionStorage.getItem(k); } catch { return null; } };
  const sset = (k, v) => { try { sessionStorage.setItem(k, v); } catch {} };
  const sdel = k => { try { sessionStorage.removeItem(k); } catch {} };

  const THEMES = ['default', 'gold', 'ocean', 'emerald', 'purple'];
  const THEME_BG = { default: '#050506', gold: '#0b0701', ocean: '#01070f', emerald: '#010a06', purple: '#070311' };
  const validTheme = t => THEMES.includes(t) ? t : 'default';

  const savedTheme = validTheme(get('cb_cj_theme'));
  const gradRaw = get('cb_login_gradient');
  const grad = gradRaw === 'random' || gradRaw === 'theme' ? gradRaw : 'blend';
  root.dataset.cjMotion = get('cb_cj_motion') === 'reduce' ? 'reduce' : 'normal';
  root.dataset.lgGrad = grad;

  const isLogin = /^\/login\/?$/i.test(location.pathname);
  const wwOpen = root.dataset.wwOpen === '1'
    || /(?:^|[?&])whosWatching=/.test(location.search)
    || /^\/whos-watching\/?$/i.test(location.pathname);

  let activeTheme = savedTheme;

  if (isLogin) {
    root.dataset.lgLayout = get('cb_login_layout') === 'backdrop' ? 'backdrop' : 'stack';
    if (grad === 'random') {
      const existing = sget('cb_session_theme');
      if (root.dataset.lgRetry === '1' && THEMES.includes(existing)) {
        activeTheme = existing;
      } else {
        const prev = sget('cb_lg_last_rand');
        const choices = THEMES.filter(t => t !== prev);
        activeTheme = choices[Math.floor(Math.random() * choices.length)] || THEMES[0];
        sset('cb_lg_last_rand', activeTheme);
        sset('cb_session_theme', activeTheme);
      }
    } else {
      sdel('cb_session_theme');
    }
  } else if (grad === 'random') {
    const sess = sget('cb_session_theme');
    if (THEMES.includes(sess)) activeTheme = sess;
  } else {
    sdel('cb_session_theme');
  }

  root.dataset.cjTheme = activeTheme;

  // Who's Watching gradient state (syncs with login preferences without clobbering site theme on blend)
  root.dataset.wwGrad = grad;
  const tc = (isLogin || wwOpen) && grad === 'blend' ? '#050506' : (THEME_BG[activeTheme] || '#050506');
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', tc);

  // Christmas look: an admin allows it for the site, then each person can switch it off for themselves
  if (root.hasAttribute('data-xmas-allowed') && get('cb_xmas') !== 'off') root.dataset.xmas = 'on';
  // How strong the snow looks on this device, 10–100 (%); 45 unless the person changed it in Settings
  const snow = Number(get('cb_snow'));
  root.style.setProperty('--snow', String((snow >= 10 && snow <= 100 ? snow : 45) / 100));
  // Few cores, little memory or Data Saver: shorter fades and lighter snow (cinejoy.css, christmas.js)
  const hw = navigator;
  if ((hw.hardwareConcurrency && hw.hardwareConcurrency <= 2) || (hw.deviceMemory && hw.deviceMemory <= 2) || hw.connection?.saveData) root.dataset.cjLite = '';
  // Lets the server work out what "today" is for this visitor (calendar)
  document.cookie = `cb_tz=${-new Date().getTimezoneOffset()};path=/;max-age=31536000;samesite=lax`;

  // The pill behind the current menu item. Placed before the first paint, so it can glide over from the last page.
  window.cbPlaceNav = () => document.querySelectorAll('.cj-nav-items').forEach(items => {
    const nav = items.parentElement, on = items.querySelector('.on'), pill = nav.querySelector('.cj-nav-ind');
    nav.classList.toggle('is-placed', Boolean(on && items.offsetWidth));
    if (!on || !items.offsetWidth) return;
    pill.style.width = `${on.offsetWidth}px`;
    pill.style.transform = `translateX(${on.offsetLeft}px)`;
  });
  // A skipped page animation rejects its promises on both the page you leave and the page you open;
  // none of them matters to either page, so they are handled quietly instead of logging console errors
  const quietTransition = e => { const vt = e.viewTransition; for (const p of [vt?.ready, vt?.finished, vt?.updateCallbackDone]) p?.catch?.(() => {}); };
  addEventListener('pageswap', quietTransition);
  addEventListener('pagereveal', e => {
    window.cbPlaceNav();
    quietTransition(e);
  }, { once: true }); // right before the page animation takes its picture
  const first = () => { // for browsers without that event
    if (document.getElementById('cj-menu-end')) window.cbPlaceNav();
    else if (document.readyState === 'loading') requestAnimationFrame(first);
  };
  requestAnimationFrame(first);
})();
