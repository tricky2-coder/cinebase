// Runs before the page is drawn, so the chosen theme never flashes in late.
(() => {
  const root = document.documentElement;
  const get = k => { try { return localStorage.getItem(k); } catch { return null; } };
  const theme = get('cb_cj_theme') || 'default';
  root.dataset.cjTheme = theme;
  root.dataset.cjMotion = get('cb_cj_motion') || 'normal';
  const tc = { default: '#050506', gold: '#0b0701', ocean: '#01070f', emerald: '#010a06', purple: '#070311' }[theme];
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
