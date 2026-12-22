// Runs before the page is drawn, so the chosen theme never flashes in late.
(() => {
  const root = document.documentElement;
  const get = k => { try { return localStorage.getItem(k); } catch { return null; } };
  root.dataset.cjTheme = get('cb_cj_theme') || 'default';
  root.dataset.cjMotion = get('cb_cj_motion') || 'normal';
  root.dataset.cjBadges = get('cb_cj_badges') || 'clean';
  // Christmas look: an admin allows it for the site, then each person can switch it off for themselves
  if (root.hasAttribute('data-xmas-allowed') && get('cb_xmas') !== 'off') root.dataset.xmas = 'on';
  // Lets the server work out what "today" is for this visitor (calendar)
  document.cookie = `cb_tz=${-new Date().getTimezoneOffset()};path=/;max-age=31536000;samesite=lax`;
})();
