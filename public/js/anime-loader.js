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
  const MIN_SHOW_MS = 1550; // lets user enjoy cycling through Straw Hat + iconic silhouettes
  const CYCLE_MS = 270;

  let cycleTimer = null;
  let progTimer = null;
  let activeIdx = 0;

  function setSilhouette(i) {
    activeIdx = ((i % items.length) + items.length) % items.length;
    items.forEach((el, idx) => el.classList.toggle('is-active', idx === activeIdx));
    dots.forEach((el, idx) => el.classList.toggle('is-active', idx === activeIdx));
    if (objLabel && items[activeIdx]) {
      objLabel.textContent = items[activeIdx].dataset.label || 'ANIME';
    }
  }

  function startAnimation(initialPct = 10, targetPct = 86, startedAt = Date.now()) {
    stopAnimation();
    loader.hidden = false;
    loader.classList.remove('is-leaving');
    loader.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';

    // Always lead with Straw Hat (index 0)
    const elapsedIdx = Math.floor((Date.now() - startedAt) / CYCLE_MS);
    setSilhouette(elapsedIdx % items.length);

    if (barFill) barFill.style.width = `${initialPct}%`;

    cycleTimer = setInterval(() => {
      setSilhouette(activeIdx + 1);
    }, CYCLE_MS);

    let pct = initialPct;
    progTimer = setInterval(() => {
      pct = Math.min(targetPct, pct + (targetPct - pct) * 0.14 + 1.2);
      if (barFill) barFill.style.width = `${pct.toFixed(1)}%`;
    }, 90);
  }

  function stopAnimation() {
    clearInterval(cycleTimer);
    clearInterval(progTimer);
    cycleTimer = null;
    progTimer = null;
  }

  function finishLoader() {
    if (barFill) barFill.style.width = '100%';
    if (subLabel) subLabel.textContent = 'Ready';
    loader.classList.add('is-leaving');
    document.body.style.overflow = '';
    setTimeout(() => {
      stopAnimation();
      loader.hidden = true;
      loader.classList.remove('is-open', 'is-leaving');
      loader.setAttribute('aria-hidden', 'true');
    }, 360);
  }

  function showAndNavigate(href) {
    try { sessionStorage.setItem(STORAGE_KEY, String(Date.now())); } catch {}
    startAnimation(8, 62, Date.now());
    requestAnimationFrame(() => loader.classList.add('is-open'));
    setTimeout(() => {
      window.location.href = href;
    }, 170);
  }

  const isAnimePath = p => p === '/anime' || p.startsWith('/anime/') || p.startsWith('/a/');

  // Intercept clicking the Anime tab from any non-anime CineBase page
  document.addEventListener('click', e => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    const link = e.target.closest('a[data-anime-enter], a[href="/anime"], a[href="/discover?type=anime"]');
    if (!link) return;
    const targetUrl = new URL(link.href, window.location.origin);
    if (targetUrl.origin !== window.location.origin) return;
    // Skip replaying if already browsing inside the Anime section
    if (isAnimePath(window.location.pathname) && !link.hasAttribute('data-force-loader')) return;
    e.preventDefault();
    showAndNavigate(targetUrl.pathname + targetUrl.search + targetUrl.hash);
  });

  // On arrival to the Anime section, seamlessly continue & fade out the silhouette montage
  if (isAnimePath(window.location.pathname)) {
    let enteredAt = 0;
    try {
      enteredAt = Number(sessionStorage.getItem(STORAGE_KEY) || 0);
      sessionStorage.removeItem(STORAGE_KEY);
    } catch {}

    let fromOutside = false;
    if (document.referrer) {
      try {
        const refUrl = new URL(document.referrer);
        if (refUrl.origin === window.location.origin && !isAnimePath(refUrl.pathname)) {
          fromOutside = true;
        }
      } catch {}
    }

    const shouldPlay = (enteredAt > 0 && Date.now() - enteredAt < 15000) || (window.location.pathname === '/anime' && fromOutside);
    if (shouldPlay) {
      const startTime = enteredAt > 0 ? enteredAt : Date.now();
      startAnimation(enteredAt > 0 ? 52 : 14, 94, startTime);
      loader.classList.add('is-open');

      const waitAndClose = () => {
        const elapsed = Date.now() - startTime;
        const remain = Math.max(260, MIN_SHOW_MS - elapsed);
        setTimeout(finishLoader, remain);
      };

      if (document.readyState === 'complete') waitAndClose();
      else window.addEventListener('load', waitAndClose, { once: true });

      // Safety cap so loader can never stick even if an external poster hangs
      setTimeout(() => {
        if (!loader.hidden && !loader.classList.contains('is-leaving')) finishLoader();
      }, 4200);
    }
  }
})();
