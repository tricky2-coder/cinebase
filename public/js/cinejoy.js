// Cinejoy UI runtime: theme switcher, floating header, back button, working hero watchlist toggle,
// movie finish-time calculator, share button, and back-to-top button.
(() => {
  const THEME_KEY = 'cb_cj_theme';
  const MOTION_KEY = 'cb_cj_motion';
  const BADGES_KEY = 'cb_cj_badges';

  // Apply persisted appearance prefs immediately
  try {
    document.documentElement.setAttribute('data-cj-theme', localStorage.getItem(THEME_KEY) || 'default');
    document.documentElement.setAttribute('data-cj-motion', localStorage.getItem(MOTION_KEY) || 'normal');
    document.documentElement.setAttribute('data-cj-badges', localStorage.getItem(BADGES_KEY) || 'clean');
  } catch {}

  // Lightweight toast notification for watchlist / share actions
  let toastTimer = null;
  function showToast(msg) {
    let el = document.getElementById('cj-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'cj-toast';
      el.className = 'cj-toast';
      el.setAttribute('role', 'status');
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.classList.add('is-on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('is-on'), 2200);
  }

  // Floating Header solid/compact on scroll + Back-to-top button (rAF throttled for 60fps)
  const hdr = document.getElementById('s-top');
  const topBtn = document.getElementById('cj-top-btn');
  let scrollTick = false;
  const syncScroll = () => {
    scrollTick = false;
    const y = window.scrollY || 0;
    if (hdr) hdr.classList.toggle('solid', y > 28);
    if (topBtn) topBtn.classList.toggle('is-visible', y > 480);
  };
  window.addEventListener('scroll', () => {
    if (!scrollTick) { scrollTick = true; requestAnimationFrame(syncScroll); }
  }, { passive: true });
  syncScroll();

  if (topBtn) {
    topBtn.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
  }

  // Circular Back button on inner pages
  const backBtn = document.getElementById('cj-back-btn');
  if (backBtn) {
    backBtn.addEventListener('click', () => {
      if (window.history.length > 1 && document.referrer && document.referrer.startsWith(window.location.origin)) {
        window.history.back();
      } else {
        window.location.href = '/';
      }
    });
  }

  // Movie finish-time calculator ("Ends HH:MM PM") on Detail page
  const endsEl = document.getElementById('cj-ends-time');
  if (endsEl) {
    const mins = Number(endsEl.dataset.runtime);
    if (mins > 0) {
      const updateEnd = () => {
        const end = new Date(Date.now() + mins * 60000);
        endsEl.textContent = `Ends ${end.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
      };
      updateEnd();
      setInterval(updateEnd, 60000);
    }
  }

  // Share button on Detail page
  const shareBtn = document.getElementById('cj-share-btn');
  if (shareBtn) {
    shareBtn.addEventListener('click', async () => {
      try {
        if (navigator.share) {
          await navigator.share({ title: document.title, url: window.location.href });
        } else if (navigator.clipboard) {
          await navigator.clipboard.writeText(window.location.href);
          showToast('Link copied to clipboard');
        }
      } catch {}
    });
  }

  // Working Hero "+" Watchlist toggle (calls real POST /api/watchlist & GET /api/watchlist/status)
  const CHECK_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>';
  const PLUS_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>';

  document.querySelectorAll('[data-cj-add-list]').forEach(btn => {
    const mediaType = btn.dataset.mediaType;
    const mediaId = btn.dataset.mediaId;

    const setBtnState = saved => {
      btn.classList.toggle('is-saved', saved);
      btn.style.color = saved ? 'var(--cj-accent)' : '';
      btn.title = saved ? 'Remove from My List' : 'Add to My List';
      btn.setAttribute('aria-label', btn.title);
      btn.innerHTML = saved ? CHECK_SVG : PLUS_SVG;
    };

    if (mediaType && mediaId) {
      fetch(`/api/watchlist/status/${encodeURIComponent(mediaType)}/${encodeURIComponent(mediaId)}`)
        .then(r => (r.ok ? r.json() : null))
        .then(d => { if (d && d.inWatchlist) setBtnState(true); })
        .catch(() => {});
    }

    btn.addEventListener('click', async () => {
      if (btn.disabled) return;
      btn.disabled = true;
      try {
        const res = await fetch('/api/watchlist', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            media_type: mediaType,
            media_id: mediaId,
            title: btn.dataset.title,
            poster_url: btn.dataset.poster || '',
            release_year: btn.dataset.year || '',
            rating: btn.dataset.rating || '',
            href: btn.dataset.href
          })
        });
        if (res.ok) {
          const data = await res.json();
          const saved = Boolean(data.inWatchlist ?? data.saved);
          setBtnState(saved);
          showToast(saved ? `Added "${btn.dataset.title}" to My List` : `Removed "${btn.dataset.title}" from My List`);
        } else {
          showToast('Could not update My List');
        }
      } catch {
        showToast('Network error updating My List');
      } finally {
        btn.disabled = false;
      }
    });
  });

  // Settings page live theme & preference controls
  const themeBtns = [...document.querySelectorAll('[data-cj-set-theme]')];
  if (themeBtns.length) {
    const current = (() => { try { return localStorage.getItem(THEME_KEY) || 'default'; } catch { return 'default'; } })();
    themeBtns.forEach(b => {
      b.classList.toggle('is-on', b.dataset.cjSetTheme === current);
      b.addEventListener('click', () => {
        const t = b.dataset.cjSetTheme;
        document.documentElement.setAttribute('data-cj-theme', t);
        try { localStorage.setItem(THEME_KEY, t); } catch {}
        themeBtns.forEach(x => x.classList.toggle('is-on', x === b));
        showToast(`Theme switched to ${b.querySelector('b')?.textContent || t}`);
      });
    });
  }

  const motionToggle = document.getElementById('cj-pref-motion');
  if (motionToggle) {
    try { motionToggle.checked = localStorage.getItem(MOTION_KEY) === 'reduce'; } catch {}
    motionToggle.addEventListener('change', () => {
      const val = motionToggle.checked ? 'reduce' : 'normal';
      document.documentElement.setAttribute('data-cj-motion', val);
      try { localStorage.setItem(MOTION_KEY, val); } catch {}
    });
  }

  const badgesToggle = document.getElementById('cj-pref-badges');
  if (badgesToggle) {
    try { badgesToggle.checked = localStorage.getItem(BADGES_KEY) === 'show'; } catch {}
    badgesToggle.addEventListener('change', () => {
      const val = badgesToggle.checked ? 'show' : 'clean';
      document.documentElement.setAttribute('data-cj-badges', val);
      try { localStorage.setItem(BADGES_KEY, val); } catch {}
    });
  }

  const adSync = document.getElementById('cj-pref-ads');
  const navAd = document.getElementById('toggle-show-ads');
  if (adSync && navAd) {
    adSync.checked = navAd.checked;
    adSync.addEventListener('change', () => {
      navAd.checked = adSync.checked;
      navAd.dispatchEvent(new Event('change', { bubbles: true }));
    });
  }
})();
