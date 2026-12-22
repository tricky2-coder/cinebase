// Cinejoy UI runtime: theme switcher, floating header, back button, ambient aura,
// movie finish-time calculator, share button, and back-to-top button.
(() => {
  const THEME_KEY = 'cb_cj_theme';
  const MOTION_KEY = 'cb_cj_motion';
  const BADGES_KEY = 'cb_cj_badges';

  // Apply persisted appearance prefs immediately
  const applyPrefs = () => {
    try {
      const theme = localStorage.getItem(THEME_KEY) || 'default';
      document.documentElement.setAttribute('data-cj-theme', theme);
      const motion = localStorage.getItem(MOTION_KEY) || 'normal';
      document.documentElement.setAttribute('data-cj-motion', motion);
      const badges = localStorage.getItem(BADGES_KEY) || 'clean';
      document.documentElement.setAttribute('data-cj-badges', badges);
    } catch {}
  };
  applyPrefs();

  // Floating Header solid/compact on scroll + Back-to-top button
  const hdr = document.getElementById('s-top');
  const topBtn = document.getElementById('cj-top-btn');
  const onScroll = () => {
    const y = window.scrollY || 0;
    if (hdr) hdr.classList.toggle('solid', y > 28);
    if (topBtn) topBtn.classList.toggle('is-visible', y > 480);
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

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

  // Dynamic ambient blurred backdrop synced with active hero slide or detail backdrop
  const ambientImg = document.getElementById('cj-ambient-img');
  if (ambientImg) {
    const syncAmbient = () => {
      const activeSlide = document.querySelector('.slide.on');
      const dBg = document.querySelector('.d-bg');
      const srcEl = activeSlide || dBg;
      if (!srcEl) return;
      const rawImg = srcEl.style.getPropertyValue('--img') || getComputedStyle(srcEl).getPropertyValue('--img');
      if (rawImg && rawImg.trim() && rawImg.trim() !== 'none') {
        ambientImg.style.backgroundImage = rawImg.trim();
      }
    };
    syncAmbient();
    const hero = document.getElementById('hero');
    if (hero) {
      const obs = new MutationObserver(syncAmbient);
      obs.observe(hero, { attributes: true, subtree: true, attributeFilter: ['class'] });
    }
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
          shareBtn.setAttribute('title', 'Link copied!');
          shareBtn.style.color = 'var(--cj-accent)';
          setTimeout(() => { shareBtn.style.color = ''; }, 1600);
        }
      } catch {}
    });
  }

  // Hero joined "+" button forwards to watchlist toggle or opens detail page
  document.querySelectorAll('[data-cj-add-list]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const payload = {
        media_type: btn.dataset.mediaType,
        media_id: btn.dataset.mediaId,
        title: btn.dataset.title,
        poster_url: btn.dataset.poster || '',
        release_year: btn.dataset.year || '',
        rating: btn.dataset.rating || '',
        href: btn.dataset.href
      };
      try {
        const res = await fetch('/api/watchlist/toggle', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        if (res.ok) {
          const data = await res.json();
          btn.classList.toggle('is-saved', Boolean(data.inWatchlist));
          btn.style.color = data.inWatchlist ? 'var(--cj-accent)' : '';
          btn.title = data.inWatchlist ? 'Saved to My List' : 'Add to My List';
        }
      } catch {}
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
