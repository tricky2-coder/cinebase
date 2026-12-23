// The slideshow at the top of a page, and in-place 16:9 Continue Watching artwork/watchlist hydration.
// No popping floating window on Continue Watching — cards stay the exact same size & position before and on hover.
(() => {
  const calm = () => document.documentElement.dataset.cjMotion === 'reduce' || matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- Slideshow ----------
  const hero = document.getElementById('hero');
  const slides = hero ? [...hero.querySelectorAll('.slide')] : [], dots = hero ? [...hero.querySelectorAll('.dots button')] : [];
  const ready = slide => {
    const imgs = [...slide.querySelectorAll('img')];
    imgs.forEach(img => {
      if (!img.dataset.src) return;
      if (img.dataset.srcset) img.srcset = img.dataset.srcset;
      img.src = img.dataset.src;
      img.removeAttribute('data-src');
    });
    return Promise.race([Promise.all(imgs.map(i => i.decode().catch(() => {}))), new Promise(r => setTimeout(r, 4000))]);
  };
  if (slides.length > 1) {
    let now = 0, want = 0, settle = 0;
    const go = async n => {
      const next = want = (n + slides.length) % slides.length;
      if (next === now) return;
      await ready(slides[next]);
      if (next !== want || next === now) return;
      hero.classList.add('is-changing');
      slides[now].classList.remove('on'); dots[now].classList.remove('on');
      now = next;
      slides[now].classList.add('on'); dots[now].classList.add('on');
      document.dispatchEvent(new CustomEvent('cb:slide', { detail: slides[now] }));
      clearTimeout(settle);
      settle = setTimeout(() => { hero.classList.remove('is-changing'); ready(slides[(now + 1) % slides.length]); }, 1300);
    };
    dots.forEach((d, i) => d.addEventListener('click', () => go(i)));
    hero.addEventListener('animationend', e => { if (e.animationName === 'dotFill' && !calm()) go(now + 1); });
    new IntersectionObserver(([e]) => hero.classList.toggle('is-paused', !e.isIntersecting), { threshold: 0.2 }).observe(hero);
    let x = 0, y = 0;
    hero.addEventListener('touchstart', e => { x = e.touches[0].clientX; y = e.touches[0].clientY; }, { passive: true });
    hero.addEventListener('touchend', e => {
      const dx = e.changedTouches[0].clientX - x, dy = e.changedTouches[0].clientY - y;
      if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.5) go(now + (dx < 0 ? 1 : -1));
    }, { passive: true });
    setTimeout(() => ready(slides[1]), 2500);
  }

  // ---------- Continue Watching: fixed 16:9 widescreen artwork + in-place My List toggle ----------
  const wideCache = new Map();
  const fetchWide = info => {
    const [, kind, id] = (info || '').match(/^\/(m|tv|a)\/(\d+)$/) || [];
    if (!kind) return Promise.resolve('');
    const url = `/preview/${{ m: 'movie', tv: 'tv', a: 'anime' }[kind]}/${id}`;
    if (!wideCache.has(url)) {
      wideCache.set(url, fetch(url).then(r => (r.ok ? r.json() : {})).then(j => j.image || '').catch(() => ''));
    }
    return wideCache.get(url);
  };

  const markOrientation = img => {
    if (!img || !img.naturalWidth) return;
    const isPortrait = img.naturalHeight > img.naturalWidth * 1.05;
    img.classList.toggle('is-portrait', isPortrait);
    img.classList.toggle('is-landscape', !isPortrait);
    const fill = img.closest('.cw-media')?.querySelector('.cw-fill');
    if (fill) fill.hidden = !isPortrait;
  };

  const hydrateCwCards = (scope = document) => {
    scope.querySelectorAll('[data-cw-card]:not([data-cw-ready])').forEach(card => {
      card.setAttribute('data-cw-ready', '1');
      const img = card.querySelector('.cw-img');
      const fill = card.querySelector('.cw-fill');
      if (img) {
        if (img.complete && img.naturalWidth) markOrientation(img);
        img.addEventListener('load', () => markOrientation(img));
      }
      if (!card.dataset.cwBackdrop && card.dataset.info && img) {
        fetchWide(card.dataset.info).then(url => {
          if (!url || !card.isConnected) return;
          const pre = new Image();
          pre.onload = () => {
            if (!card.isConnected) return;
            img.src = url;
            if (fill) fill.src = url;
          };
          pre.src = url;
        });
      }
    });
  };
  hydrateCwCards();

  // Re-hydrate if Continue Watching cards are restored/reloaded
  document.querySelectorAll('[data-cw-list]').forEach(list => {
    new MutationObserver(() => hydrateCwCards(list)).observe(list, { childList: true });
  });

  // In-place "+" / "✓" My List toggle on Continue Watching cards (no popping window)
  const PLUS = '<svg class="ic" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>';
  const CHECK = '<svg class="ic" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>';

  document.addEventListener('click', async e => {
    const btn = e.target.closest('[data-cw-save]');
    if (!btn) return;
    e.preventDefault();
    e.stopPropagation();
    if (btn.disabled) return;
    btn.disabled = true;
    try {
      const res = await fetch('/api/watchlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          media_type: btn.dataset.mediaType,
          media_id: btn.dataset.mediaId,
          title: btn.dataset.title,
          poster_url: btn.dataset.poster || '',
          href: btn.dataset.href
        })
      });
      if (res.ok) {
        const d = await res.json();
        const saved = Boolean(d.inWatchlist ?? d.saved);
        btn.classList.toggle('is-saved', saved);
        btn.innerHTML = saved ? CHECK : PLUS;
        btn.title = saved ? 'Remove from My List' : 'Add to My List';
        btn.setAttribute('aria-label', btn.title);
        window.cb?.toast?.(saved ? `Added "${btn.dataset.title}" to My List` : 'Removed from My List');
      }
    } catch {}
    btn.disabled = false;
  });

  // Sync saved state when hovering a CW card (lazy, zero upfront requests on page load)
  document.addEventListener('pointerenter', e => {
    const card = e.target.closest?.('[data-cw-card]');
    if (!card || card.dataset.cwSavedChecked) return;
    const btn = card.querySelector('[data-cw-save]');
    if (!btn) return;
    card.dataset.cwSavedChecked = '1';
    fetch(`/api/watchlist/status/${encodeURIComponent(btn.dataset.mediaType)}/${encodeURIComponent(btn.dataset.mediaId)}`)
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (d?.inWatchlist) {
          btn.classList.add('is-saved');
          btn.innerHTML = CHECK;
          btn.title = 'Remove from My List';
          btn.setAttribute('aria-label', btn.title);
        }
      })
      .catch(() => {});
  }, true);
})();
