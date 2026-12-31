// The slideshow at the top of a page, Continue Watching 16:9 artwork hydration, and a reusable, GPU-fast floating hover card.
(() => {
  const calm = () => document.documentElement.dataset.cjMotion === 'reduce' || matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Only mark a resolution actually decoded in this browser session.
  function markPlayedQuality(root) {
    for (const card of root.querySelectorAll('a.card-p[href]')) {
      const meta = card.querySelector('.p-meta small');
      if (!meta || meta.querySelector('[data-played-quality]')) continue;
      let height;
      try { height = Number(sessionStorage.getItem('cinebase.playedHeight.' + card.pathname)); } catch { return; }
      if (height < 720) continue;
      const badge = document.createElement('span');
      badge.dataset.playedQuality = '';
      badge.title = 'Played in this session';
      badge.textContent = height >= 2160 ? '4K' : 'HD';
      meta.append(badge);
    }
  }
  markPlayedQuality(document);
  const rows = document.querySelector('main.rows');
  if (rows) new MutationObserver(records => {
    for (const record of records) for (const node of record.addedNodes) {
      if (node.nodeType === 1 && node.childElementCount) markPlayedQuality(node);
    }
  }).observe(rows, { childList: true, subtree: true });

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

  // ---------- Continue Watching: fixed 16:9 widescreen artwork hydration ----------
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
            card.dataset.cwBackdrop = url;
          };
          pre.src = url;
        });
      }
    });
  };
  hydrateCwCards();

  document.querySelectorAll('[data-cw-list]').forEach(list => {
    new MutationObserver(() => hydrateCwCards(list)).observe(list, { childList: true });
  });

  // ---------- Continue Watching floating hover card (reusable node, zero live blur lag, snappy & centered) ----------
  if (matchMedia('(hover: hover) and (pointer: fine)').matches) {
    const CARD = '[data-cw]:not(.is-editing) .cw-item';
    const OPEN_DELAY = 70, SWITCH_DELAY = 35, CLOSE_DELAY = 100;
    const PLUS = '<svg class="ic" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>';
    const CHECK = '<svg class="ic" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>';
    const PLAY = '<svg viewBox="0 0 24 24" fill="currentColor" width="15" height="15" aria-hidden="true"><path d="M8 5.14v14l11-7-11-7z"/></svg>';
    const INFO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/></svg>';

    let cachedZoom = 0;
    const getZoom = () => (cachedZoom ||= Number(getComputedStyle(document.documentElement).getPropertyValue('--z')) || 1);
    addEventListener('resize', () => { cachedZoom = 0; }, { passive: true });

    let openTimer = 0, closeTimer = 0, hideTimer = 0;
    let current = null, activeCard = null, isOpen = false;
    const savedState = new Map();
    const statusPending = new Set();

    // Build ONE persistent popup element — zero DOM allocation & GC churn on hover
    const pv = document.createElement('div');
    pv.className = 'pv';
    pv.hidden = true;
    pv.innerHTML =
      '<div class="pv-inner">' +
        '<img class="pv-tint" alt="" aria-hidden="true">' +
        '<div class="pv-media">' +
          '<img class="pv-bg-fill" alt="" hidden>' +
          '<img class="pv-bg on" alt="">' +
        '</div>' +
        '<div class="pv-body">' +
          '<div class="pv-prog-row">' +
            '<div class="pv-prog-bar"><i></i></div>' +
            '<span class="pv-prog-left"></span>' +
          '</div>' +
          '<div class="pv-cta">' +
            `<a class="sbtn sbtn-play">${PLAY}<span>Resume</span></a>` +
            `<a class="sbtn sbtn-glass">${INFO}<span>More Info</span></a>` +
            `<button type="button" class="sbtn sbtn-glass pv-add-btn" aria-label="Add to My List" title="Add to My List">${PLUS}</button>` +
          '</div>' +
        '</div>' +
      '</div>';

    const tintImg = pv.querySelector('.pv-tint');
    const mediaEl = pv.querySelector('.pv-media');
    const bgFill = pv.querySelector('.pv-bg-fill');
    const bgImg = pv.querySelector('.pv-bg');
    const progRow = pv.querySelector('.pv-prog-row');
    const progFill = pv.querySelector('.pv-prog-bar i');
    const progLeft = pv.querySelector('.pv-prog-left');
    const resumeBtn = pv.querySelector('.sbtn-play');
    const infoBtn = pv.querySelector('.sbtn-glass:not(.pv-add-btn)');
    const addBtn = pv.querySelector('.pv-add-btn');

    let latestUrl = '';
    const applyImg = (url, knownPortrait = false) => {
      if (!url) return;
      latestUrl = url;
      const syncPortrait = p => {
        bgImg.classList.toggle('is-portrait', p);
        bgFill.hidden = !p;
        if (p) bgFill.src = url;
      };
      if (bgImg.getAttribute('src') === url) {
        if (tintImg.getAttribute('src') !== url) tintImg.src = url;
        syncPortrait(bgImg.naturalWidth ? bgImg.naturalHeight > bgImg.naturalWidth * 1.05 : knownPortrait);
        bgImg.classList.add('on');
        return;
      }
      bgImg.onload = () => {
        if (latestUrl !== url) return;
        tintImg.src = url;
        syncPortrait(bgImg.naturalHeight > bgImg.naturalWidth * 1.05);
        bgImg.classList.add('on');
      };
      syncPortrait(knownPortrait);
      tintImg.src = url;
      bgImg.src = url;
      if (bgImg.complete && bgImg.naturalWidth) {
        syncPortrait(bgImg.naturalHeight > bgImg.naturalWidth * 1.05);
        bgImg.classList.add('on');
      }
    };

    const setAddState = (key, saved) => {
      if (key) savedState.set(key, saved);
      addBtn.classList.toggle('is-saved', saved);
      addBtn.innerHTML = saved ? CHECK : PLUS;
      addBtn.title = saved ? 'Remove from My List' : 'Add to My List';
      addBtn.setAttribute('aria-label', addBtn.title);
    };

    addBtn.addEventListener('click', async e => {
      e.preventDefault();
      e.stopPropagation();
      if (!activeCard || addBtn.disabled) return;
      const mType = activeCard.dataset.cwType;
      const mId = activeCard.dataset.cwId;
      if (!mType || !mId) return;
      addBtn.disabled = true;
      try {
        const res = await fetch('/api/watchlist', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            media_type: mType,
            media_id: mId,
            title: activeCard.dataset.cwTitle || '',
            poster_url: activeCard.dataset.cwPoster || '',
            href: activeCard.dataset.info || '/'
          })
        });
        if (res.ok) {
          const d = await res.json();
          const saved = Boolean(d.inWatchlist ?? d.saved);
          setAddState(`${mType}:${mId}`, saved);
          window.cb?.toast?.(saved ? `Added "${activeCard.dataset.cwTitle}" to My List` : 'Removed from My List');
        }
      } catch {}
      addBtn.disabled = false;
    });

    pv.addEventListener('mouseenter', () => clearTimeout(closeTimer));
    pv.addEventListener('mouseleave', () => { closeTimer = setTimeout(closePreview, CLOSE_DELAY); });

    function closePreview(instant = false) {
      clearTimeout(openTimer);
      clearTimeout(closeTimer);
      current?.classList.remove('pv-open');
      current = null;
      if (!isOpen) return;
      isOpen = false;
      activeCard = null;
      clearTimeout(hideTimer);
      if (instant === true || calm()) {
        pv.classList.remove('in');
        pv.hidden = true;
        return;
      }
      pv.classList.remove('in');
      hideTimer = setTimeout(() => { if (!isOpen) pv.hidden = true; }, 165);
    }

    function openPreview(card) {
      if (!card.matches(CARD) || !card.isConnected) return;
      clearTimeout(hideTimer);
      const wasOpen = isOpen;
      if (current && current !== card) current.classList.remove('pv-open');
      current = card;
      activeCard = card;
      card.classList.add('pv-open');

      const cwMedia = card.querySelector('.cw-media') || card;
      const cwImg = cwMedia.querySelector('.cw-img');
      const z = getZoom();
      const box = cwMedia.getBoundingClientRect();
      const itemBox = card.getBoundingClientRect();
      const prLeft = box.left / z, prWidth = box.width / z;
      const cardCenterY = (itemBox.top + itemBox.height / 2) / z;

      const width = Math.min(Math.max(prWidth * 1.12, 340), 388);
      const left = Math.round(Math.min(Math.max(prLeft + prWidth / 2 - width / 2, 12), innerWidth / z - width - 12));
      const rowHead = card.closest('.row')?.querySelector('.row-head');
      const headBottom = rowHead ? rowHead.getBoundingClientRect().bottom / z : 0;
      const minTop = Math.max(76, headBottom + 8);

      // Update artwork instantly from already-loaded card image (zero flash)
      const plain = cwMedia.querySelector('.poster-fb');
      mediaEl.style.background = plain ? getComputedStyle(plain).background : '';
      const immediate = card.dataset.cwBackdrop || cwImg?.currentSrc || card.dataset.cwPoster || '';
      const knownPortrait = Boolean(cwImg?.classList.contains('is-portrait'));
      applyImg(immediate, knownPortrait);
      if (!card.dataset.cwBackdrop && card.dataset.info) {
        fetchWide(card.dataset.info).then(url => {
          if (url && activeCard === card) applyImg(url, false);
        });
      }

      // Progress bar & label
      const pct = Number(card.dataset.cwPct) || 0;
      const progressLabel = card.dataset.cwFacts || card.dataset.cwLeft || '';
      const hasProg = pct > 0 || Boolean(progressLabel);
      progRow.hidden = !hasProg;
      if (hasProg) {
        progFill.style.width = `${Math.max(3, Math.min(100, pct))}%`;
        progLeft.textContent = progressLabel;
        progLeft.hidden = !progressLabel;
      }

      // Links & watchlist state
      const infoHref = card.dataset.info || '/';
      resumeBtn.href = card.dataset.cwWatch || `/watch${infoHref}`;
      infoBtn.href = infoHref;
      const mType = card.dataset.cwType;
      const mId = card.dataset.cwId;
      addBtn.hidden = !(mType && mId);
      if (mType && mId) {
        const key = `${mType}:${mId}`;
        setAddState(null, Boolean(savedState.get(key)));
        if (!savedState.has(key) && !statusPending.has(key)) {
          statusPending.add(key);
          fetch(`/api/watchlist/status/${encodeURIComponent(mType)}/${encodeURIComponent(mId)}`)
            .then(r => (r.ok ? r.json() : null))
            .then(d => {
              statusPending.delete(key);
              if (!d) return;
              const s = Boolean(d.inWatchlist);
              savedState.set(key, s);
              if (activeCard === card) setAddState(key, s);
            })
            .catch(() => { statusPending.delete(key); });
        }
      }

      // Mount once, snap on fresh open or glide smoothly when switching card-to-card
      pv.classList.toggle('pv-calm', calm());
      pv.classList.toggle('is-glide', wasOpen && !calm());
      if (!pv.isConnected) document.body.append(pv);
      pv.style.zoom = z;
      pv.style.width = `${Math.round(width)}px`;
      pv.style.left = `${left}px`;
      pv.hidden = false;

      const realH = pv.offsetHeight || Math.round(width * 9 / 16) + (hasProg ? 76 : 52);
      const top = Math.round(Math.min(Math.max(cardCenterY - realH / 2, minTop), innerHeight / z - realH - 12));
      pv.style.top = `${top}px`;

      isOpen = true;
      if (wasOpen) {
        pv.classList.add('in');
      } else {
        void pv.offsetWidth;
        pv.classList.add('in');
      }
    }

    document.addEventListener('mouseover', e => {
      const card = e.target.closest?.(CARD);
      if (!card || card === current) return;
      clearTimeout(openTimer);
      clearTimeout(closeTimer);
      if (card.dataset.info) fetchWide(card.dataset.info);
      openTimer = setTimeout(() => openPreview(card), isOpen ? SWITCH_DELAY : OPEN_DELAY);
    });
    document.addEventListener('mouseout', e => {
      const card = e.target.closest?.(CARD);
      if (!card || card.contains(e.relatedTarget)) return;
      clearTimeout(openTimer);
      if (card === current && !pv.contains(e.relatedTarget)) closeTimer = setTimeout(closePreview, CLOSE_DELAY);
    });
    addEventListener('scroll', () => closePreview(true), { passive: true, capture: true });
    addEventListener('keydown', e => { if (e.key === 'Escape') closePreview(true); });
    addEventListener('pagehide', () => closePreview(true));
  }
})();
