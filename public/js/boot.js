// Runs before the page is drawn, so the chosen theme never flashes in late.
(() => {
  const root = document.documentElement;
  const get = k => { try { return localStorage.getItem(k); } catch { return null; } };
  const THEMES = ['default', 'gold', 'ocean', 'emerald', 'purple'];
  const rawTheme = get('cb_cj_theme');
  const savedTheme = THEMES.includes(rawTheme) ? rawTheme : 'default';
  let activeTheme = savedTheme;
  root.dataset.cjMotion = get('cb_cj_motion') === 'reduce' ? 'reduce' : 'normal';

  // Login screen appearance preferences (saved from Settings on this device)
  const isLogin = /^\/login\/?$/i.test(location.pathname);
  if (isLogin) {
    const layout = get('cb_login_layout') === 'backdrop' ? 'backdrop' : 'stack';
    const gradRaw = get('cb_login_gradient');
    const grad = gradRaw === 'random' || gradRaw === 'theme' ? gradRaw : 'blend';
    root.dataset.lgLayout = layout;
    root.dataset.lgGrad = grad;
    if (grad === 'random') {
      let prev = null;
      try { prev = sessionStorage.getItem('cb_lg_last_rand'); } catch {}
      const choices = THEMES.filter(t => t !== prev);
      activeTheme = choices[Math.floor(Math.random() * choices.length)] || THEMES[0];
      try { sessionStorage.setItem('cb_lg_last_rand', activeTheme); } catch {}
    } else if (grad === 'blend') {
      activeTheme = savedTheme;
    }
  }

  root.dataset.cjTheme = activeTheme;
  const tc = (isLogin && root.dataset.lgGrad === 'blend')
    ? '#050506'
    : { default: '#050506', gold: '#0b0701', ocean: '#01070f', emerald: '#010a06', purple: '#070311' }[activeTheme];
  if (tc) {
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', tc);
  }

  // Christmas look: an admin allows it for the site, then each person can switch it off for themselves
  if (root.hasAttribute('data-xmas-allowed') && get('cb_xmas') !== 'off') root.dataset.xmas = 'on';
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
  addEventListener('pagereveal', e => {
    window.cbPlaceNav();
    e.viewTransition?.ready?.catch?.(() => {});
  }, { once: true }); // right before the page animation takes its picture
  const first = () => { // for browsers without that event
    if (document.getElementById('cj-menu-end')) window.cbPlaceNav();
    else if (document.readyState === 'loading') requestAnimationFrame(first);
  };
  requestAnimationFrame(first);
})();
