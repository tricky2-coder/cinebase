// Iconic anime object silhouette loading overlay (Straw Hat, Katana, Kunai, Dragon Orb, Shuriken, Poke Ball)
(() => {
  const loader = document.getElementById('an-loader');
  if (!loader) return;

  const items = [...loader.querySelectorAll('.an-sil-item')];
  const dots = [...loader.querySelectorAll('.an-strip-dot')];
  const objLabel = document.getElementById('an-loader-obj');
  const barFill = document.getElementById('an-loader-bar-fill');
  const subLabel = document.getElementById('an-loader-sub');

  const STORAGE_KEY = 'cb_anime_entering';
  const MIN_SHOW_MS = 950;   // snappy yet lets the Straw Hat + iconic silhouettes shine
  const MAX_SHOW_MS = 1750;  // hard cap so user never feels stuck waiting
  const CYCLE_MS = 220;

  let cycleTimer = null;
  let progTimer = null;
  let navTimer = null;
  let closeTimer = null;
  let safetyTimer = null;
  let activeIdx = 0;

  const isAnimePath = p => p === '/anime' || p.startsWith('/anime/') || p.startsWith('/a/');

  function clearAllTimers() {
    clearInterval(cycleTimer);
    clearInterval(progTimer);
    clearTimeout(navTimer);
    clearTimeout(closeTimer);
    clearTimeout(safetyTimer);
    cycleTimer = null;
    progTimer = null;
    navTimer = null;
    closeTimer = null;
    safetyTimer = null;
  }

  // Unconditionally reset & hide loader (prevents bfcache Back-button stuck loop forever)
  function hideImmediate() {
    clearAllTimers();
    loader.hidden = true;
    loader.classList.remove('is-open', 'is-leaving');
    loader.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
    if (barFill) barFill.style.width = '0%';
    if (subLabel) subLabel.textContent = 'Loading catalogue & airing schedule…';
    try { sessionStorage.removeItem(STORAGE_KEY); } catch {}
  }

  function setSilhouette(i) {
    activeIdx = ((i % items.length) + items.length) % items.length;
    items.forEach((el, idx) => el.classList.toggle('is-active', idx === activeIdx));
    dots.forEach((el, idx) => el.classList.toggle('is-active', idx === activeIdx));
    if (objLabel && items[activeIdx]) {
      objLabel.textContent = items[activeIdx].dataset.label || 'ANIME';
    }
  }

  function startAnimation(initialPct = 15, targetPct = 88, startedAt = Date.now()) {
    clearAllTimers();
    loader.hidden = false;
    loader.classList.remove('is-leaving');
    loader.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';

    const elapsedIdx = Math.floor((Date.now() - startedAt) / CYCLE_MS);
    setSilhouette(elapsedIdx % items.length);

    if (barFill) barFill.style.width = `${initialPct}%`;

    cycleTimer = setInterval(() => setSilhouette(activeIdx + 1), CYCLE_MS);

    let pct = initialPct;
    progTimer = setInterval(() => {
      pct = Math.min(targetPct, pct + (targetPct - pct) * 0.2 + 1.8);
      if (barFill) barFill.style.width = `${pct.toFixed(1)}%`;
    }, 80);
  }

  function finishLoader() {
    if (loader.hidden || loader.classList.contains('is-leaving')) return;
    clearTimeout(safetyTimer);
    if (barFill) barFill.style.width = '100%';
    if (subLabel) subLabel.textContent = 'Ready';
    loader.classList.add('is-leaving');
    document.body.style.overflow = '';
    closeTimer = setTimeout(hideImmediate, 420);
  }

  function showAndNavigate(href) {
    try { sessionStorage.setItem(STORAGE_KEY, String(Date.now())); } catch {}
    startAnimation(18, 65, Date.now());
    void loader.offsetWidth;
    requestAnimationFrame(() => loader.classList.add('is-open'));
    navTimer = setTimeout(() => {
      window.location.href = href;
    }, 115);
    // Safety fallback if navigation is aborted
    safetyTimer = setTimeout(hideImmediate, 4500);
  }

  // CRITICAL: Hide before browser freezes page into bfcache & whenever restoring via Back/Forward
  window.addEventListener('pagehide', hideImmediate);
  window.addEventListener('pageshow', e => {
    if (e.persisted || !isAnimePath(window.location.pathname)) {
      hideImmediate();
    }
  });

  // Intercept clicking the Anime tab from any non-anime CineBase page
  document.addEventListener('click', e => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    const link = e.target.closest('a[data-anime-enter], a[href="/anime"], a[href="/discover?type=anime"]');
    if (!link) return;
    const targetUrl = new URL(link.href, window.location.origin);
    if (targetUrl.origin !== window.location.origin) return;
    if (isAnimePath(window.location.pathname) && !link.hasAttribute('data-force-loader')) return;
    e.preventDefault();
    showAndNavigate(targetUrl.pathname + targetUrl.search + targetUrl.hash);
  });

  // On arrival to the Anime section (only on fresh click transition — NOT browser Back/Forward)
  const navEntry = performance.getEntriesByType?.('navigation')?.[0];
  const isBackForward = navEntry?.type === 'back_forward';

  if (isBackForward || !isAnimePath(window.location.pathname)) {
    hideImmediate();
    return;
  }

  let enteredAt = 0;
  try {
    enteredAt = Number(sessionStorage.getItem(STORAGE_KEY) || 0);
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {}

  if (enteredAt > 0 && Date.now() - enteredAt < 10000) {
    startAnimation(52, 95, enteredAt);
    loader.classList.add('is-open');

    const closeNow = () => {
      const elapsed = Date.now() - enteredAt;
      const remain = Math.max(180, MIN_SHOW_MS - elapsed);
      closeTimer = setTimeout(finishLoader, remain);
    };

    if (document.readyState === 'interactive' || document.readyState === 'complete') closeNow();
    else document.addEventListener('DOMContentLoaded', closeNow, { once: true });

    safetyTimer = setTimeout(finishLoader, MAX_SHOW_MS);
  } else {
    hideImmediate();
  }
})();
