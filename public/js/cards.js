// The slideshow at the top of a page, Continue Watching 16:9 artwork hydration, and a reusable, GPU-fast floating hover card.
(() => {
  const calm = () => document.documentElement.dataset.cjMotion === 'reduce' || matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Data Saver or 2G: smaller pictures and no extra ones (slow devices get lighter effects from data-cj-lite, set by boot.js)
  const conn = navigator.connection;
  const saveData = Boolean(conn?.saveData || /2g/.test(conn?.effectiveType || ''));
  const scrolling = () => document.documentElement.classList.contains('cb-scrolling');
  // TMDB pictures come in fixed widths: a pop-up about 380px wide needs w780 (w300 on Data Saver), never w1280
  const sized = url => (url || '').replace(/\/t\/p\/(w1280|original)\//, `/t/p/${saveData ? 'w300' : 'w780'}/`);
  // Settings → Display can turn the hover pop-ups off on this device
  const previewsOff = () => window.cbPrefs ? !window.cbPrefs.get('hoverPreviews') : false;
  // A pop-up opens over the row, so it must never cover the row's scroll arrows: it stays 12px clear of each
  // arrow that is showing, and narrows if it has to. Returns where it may go, in zoomed page pixels.
  const ARROW_GAP = 12;
  const roomBeside = (card, z, width, minWidth) => {
    const body = card.closest('.row-body');
    let lo = 12, hi = innerWidth / z - 12;
    for (const a of body ? body.querySelectorAll(':scope > .arrow') : []) {
      const r = a.getBoundingClientRect();
      if (a.disabled || !r.width || getComputedStyle(a).display === 'none') continue;
      if (a.classList.contains('l')) lo = Math.max(lo, r.right / z + ARROW_GAP);
      else hi = Math.min(hi, r.left / z - ARROW_GAP);
    }
    return { body, lo, hi, width: Math.round(Math.max(Math.min(width, hi - lo), Math.min(minWidth, width))) };
  };
  const placeBeside = (center, width, lo, hi) => Math.round(Math.min(Math.max(center - width / 2, lo), Math.max(lo, hi - width)));
  // While a pop-up is open its row keeps its arrows shown (the mouse is on the pop-up, not on the row)
  let rowWithPop = null;
  const markRow = body => {
    if (rowWithPop === body) return;
    rowWithPop?.classList.remove('has-pv');
    rowWithPop = body || null;
    rowWithPop?.classList.add('has-pv');
  };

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
  const slides = hero ? [...hero.querySelectorAll('.slide')] : [], dots = hero ? [...hero.querySelectorAll('.dots [data-i]')] : [];
  // A title logo that cannot load gives way to the title in text (its alt), never a broken picture
  const toText = img => {
    const h = img.closest('.cj-hero-logo');
    if (!h || !img.alt) return;
    h.classList.remove('cj-hero-logo');
    h.textContent = img.alt;
  };
  hero?.addEventListener('error', e => { if (e.target.tagName === 'IMG') toText(e.target); }, true);
  hero?.querySelectorAll('.cj-hero-logo img[src]').forEach(img => {
    if (img.complete && !img.naturalWidth && !/\.svg(\?|$)/i.test(img.currentSrc || img.src)) toText(img);
  });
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
      slides[now].classList.remove('on'); dots[now].classList.remove('on'); dots[now].removeAttribute('aria-current');
      now = next;
      slides[now].classList.add('on'); dots[now].classList.add('on'); dots[now].setAttribute('aria-current', 'true');
      document.dispatchEvent(new CustomEvent('cb:slide', { detail: slides[now] }));
      clearTimeout(settle);
      settle = setTimeout(() => { hero.classList.remove('is-changing'); ready(slides[(now + 1) % slides.length]); }, 1300);
    };
    dots.forEach((d, i) => d.addEventListener('click', () => go(i)));
    // Left and right arrows step through the dots
    hero.querySelector('.dots')?.addEventListener('keydown', e => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (!step || !e.target.matches?.('[data-i]')) return;
      e.preventDefault();
      const n = (want + step + dots.length) % dots.length;
      dots[n].focus();
      go(n);
    });
    // Pause holds the clock until pressed again
    const hold = hero.querySelector('.hero-pause');
    hold?.addEventListener('click', () => {
      const held = hero.classList.toggle('is-held');
      hold.title = held ? 'Play slideshow' : 'Pause slideshow';
      hold.setAttribute('aria-label', hold.title);
    });
    hero.addEventListener('animationend', e => { if (e.animationName === 'dotFill' && !calm()) go(now + 1); });
    new IntersectionObserver(([e]) => hero.classList.toggle('is-paused', !e.isIntersecting), { threshold: 0.2 }).observe(hero);
    // A tab in the background holds the clock too (reading offsetWidth applies that at once)
    document.addEventListener('visibilitychange', () => { hero.classList.toggle('is-away', document.hidden); void hero.offsetWidth; });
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

  // The blurred fill behind an upright poster gets its picture only when it is needed (same address as the card: no new download)
  const markOrientation = img => {
    if (!img || !img.naturalWidth) return;
    const isPortrait = img.naturalHeight > img.naturalWidth * 1.05;
    img.classList.toggle('is-portrait', isPortrait);
    img.classList.toggle('is-landscape', !isPortrait);
    const fill = img.closest('.cw-media')?.querySelector('.cw-fill');
    if (!fill) return;
    if (isPortrait && fill.getAttribute('src') !== img.currentSrc) fill.src = img.currentSrc || img.src;
    fill.hidden = !isPortrait;
  };

  // A wide picture is asked for only for cards on or near the screen, so a long history does not fetch twenty at once.
  // On Data Saver the poster that is already there stays.
  const swapWide = card => {
    const img = card.querySelector('.cw-img');
    if (saveData || card.dataset.cwBackdrop || !card.dataset.info || !img) return;
    fetchWide(card.dataset.info).then(url => {
      if (!url || !card.isConnected) return;
      const pre = new Image();
      pre.onload = () => {
        if (!card.isConnected) return;
        img.src = url;
        card.dataset.cwBackdrop = url;
      };
      pre.src = url;
    });
  };
  const wideWatch = 'IntersectionObserver' in window && new IntersectionObserver(list => list.forEach(e => {
    if (!e.isIntersecting) return;
    wideWatch.unobserve(e.target);
    swapWide(e.target);
  }), { rootMargin: '200px 400px' });

  const hydrateCwCards = (scope = document) => {
    scope.querySelectorAll('[data-cw-card]:not([data-cw-ready])').forEach(card => {
      card.setAttribute('data-cw-ready', '1');
      const img = card.querySelector('.cw-img');
      if (img) {
        if (img.complete && img.naturalWidth) markOrientation(img);
        img.addEventListener('load', () => markOrientation(img));
      }
      if (wideWatch) wideWatch.observe(card); else swapWide(card);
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
      const card = activeCard;
      try {
        // Shared with the hero and the other pop-ups (cinejoy.js), so every My List button on the page agrees
        const saved = await window.cbSaved.toggle({ type: mType, id: mId, title: card.dataset.cwTitle || '', poster: card.dataset.cwPoster || '', href: card.dataset.info || '/' });
        setAddState(`${mType}:${mId}`, saved);
        window.cb?.toast?.(saved ? `Added "${card.dataset.cwTitle}" to My List` : 'Removed from My List');
      } catch { window.cb?.toast?.('Could not update My List. Please try again.'); }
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
      markRow(null);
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
      if (!card.matches(CARD) || !card.isConnected || previewsOff()) return;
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

      const room = roomBeside(card, z, Math.min(Math.max(prWidth * 1.12, 340), 388), 300);
      const width = room.width;
      const left = placeBeside(prLeft + prWidth / 2, width, room.lo, room.hi);
      const rowHead = card.closest('.row')?.querySelector('.row-head');
      const headBottom = rowHead ? rowHead.getBoundingClientRect().bottom / z : 0;
      const minTop = Math.max(76, headBottom + 12); // clear of the row's Edit button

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
        if (!savedState.has(key) && !statusPending.has(key) && window.cbSaved) {
          statusPending.add(key);
          window.cbSaved.of(mType, mId)
            .then(s => {
              statusPending.delete(key);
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
      // Grow out of the card itself, even where the pop-up had to move aside for an edge or an arrow
      pv.style.transformOrigin = `${Math.round(prLeft + prWidth / 2 - left)}px ${Math.round(cardCenterY - top)}px`;
      markRow(room.body);

      isOpen = true;
      if (wasOpen) {
        pv.classList.add('in');
      } else {
        void pv.offsetWidth;
        pv.classList.add('in');
      }
    }

    document.addEventListener('cb:saved', e => savedState.set(`${e.detail.type}:${e.detail.id}`, e.detail.saved));
    document.addEventListener('mouseover', e => {
      const card = e.target.closest?.(CARD);
      if (!card || card === current || scrolling()) return; // a card passing under a still mouse is not a choice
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
    // Pressing a row arrow scrolls the cards away from under the pop-up: close it at once
    document.addEventListener('pointerdown', e => { if (e.target.closest?.('.row-body > .arrow')) closePreview(true); }, true);
    addEventListener('keydown', e => { if (e.key === 'Escape') closePreview(true); });
    addEventListener('pagehide', () => closePreview(true));
  }

  // ---------- Title cards: a pop-up for a resting mouse, a sheet for a long press ----------
  // Rating, year, genre, runtime and kind, with Play, My List and More info, for every poster card (rows, Top 10, grids).
  // The mouse has to rest on a card for a moment, and never while the page or a rail scrolls, so sweeping across a row
  // opens nothing. Shift+F10 or the context-menu key opens it for the focused card and moves focus into it.
  // One node, built once and reused; its picture loads only when it opens (w780, or w300 on Data Saver).
  // On touch screens a long press opens the same choices as a sheet at the bottom; a tap still opens the title page.
  const CARD_SEL = 'a.card-p[href]';
  const SVG = {
    play: '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M8 5.14v14l11-7-11-7z"/></svg>',
    plus: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    check: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>',
    info: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/></svg>',
    close: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>'
  };
  const infoOf = card => {
    const d = card.dataset;
    return {
      name: card.querySelector('.p-meta b')?.textContent.trim() || d.pvTitle || '', // follows the anime name language switch
      href: card.getAttribute('href'), watch: d.watch || '', meta: d.pvMeta || '', rating: d.pvRating || '',
      img: d.pvImg || '', poster: card.querySelector('.poster img')?.getAttribute('src') || '',
      type: d.pvKind || '', id: d.pvId || '', year: (d.pvMeta || '').match(/\b(?:19|20)\d{2}\b/)?.[0] || '', art: d.art || ''
    };
  };
  const paintList = (btn, saved, withText) => {
    btn.classList.toggle('is-saved', saved);
    btn.title = saved ? 'Remove from My List' : 'Add to My List';
    btn.innerHTML = (saved ? SVG.check : SVG.plus) + (withText ? `<span>${saved ? 'In My List' : 'My List'}</span>` : '');
    if (withText) btn.removeAttribute('aria-label'); else btn.setAttribute('aria-label', btn.title);
  };
  // My List state comes from the cache shared with the hero (cinejoy.js); a title is asked about once per page
  const askList = (btn, it, withText, still) => {
    paintList(btn, false, withText);
    btn.hidden = !(it.type && it.id && window.cbSaved);
    if (btn.hidden) return;
    window.cbSaved.of(it.type, it.id).then(s => { if (still()) paintList(btn, s, withText); }).catch(() => { if (still()) btn.hidden = true; });
  };
  const bindList = (btn, withText, current) => btn.addEventListener('click', async e => {
    e.preventDefault();
    e.stopPropagation();
    const it = current();
    if (!it || btn.disabled || !window.cbSaved) return;
    btn.disabled = true;
    try {
      const saved = await window.cbSaved.toggle({ type: it.type, id: it.id, title: it.name, poster: it.poster, year: it.year, rating: it.rating, href: it.href });
      paintList(btn, saved, withText);
      window.cb?.toast?.(saved ? `Added ${it.name} to My List` : `Removed ${it.name} from My List`);
    } catch { window.cb?.toast?.('Could not update My List. Please try again.'); }
    btn.disabled = false;
  });
  const isTitleCard = card => card && !card.closest('[data-cw], .is-editing, [data-no-pop]');

  if (matchMedia('(hover: hover) and (pointer: fine)').matches) {
    const OPEN_AFTER = 520, SWITCH_AFTER = 160, CLOSE_AFTER = 120;
    const pop = document.createElement('div');
    pop.className = 'pv pv-title';
    pop.hidden = true;
    pop.innerHTML =
      '<div class="pv-inner">' +
        '<a class="pv-media" tabindex="-1" aria-hidden="true"><img class="pv-bg-fill" alt="" hidden><img class="pv-bg" alt=""></a>' +
        '<div class="pv-body">' +
          '<a class="pv-name"></a>' +
          '<p class="pv-facts"><span class="p-score p-star"></span><span class="pv-meta"></span></p>' +
          '<div class="pv-cta">' +
            `<a class="sbtn sbtn-play pv-play">${SVG.play}<span>Play</span></a>` +
            '<button type="button" class="sbtn sbtn-glass pv-add-btn"></button>' +
            `<a class="sbtn sbtn-glass pv-info-btn" aria-label="More info" title="More info">${SVG.info}</a>` +
          '</div>' +
        '</div>' +
      '</div>';
    const $ = s => pop.querySelector(s);
    const media = $('.pv-media'), bg = $('.pv-bg'), bgFill = $('.pv-bg-fill'), nameA = $('.pv-name'), score = $('.p-score'), metaEl = $('.pv-meta');
    const playA = $('.pv-play'), addBtn = $('.pv-add-btn'), infoA = $('.pv-info-btn');
    let timer = 0, closeT = 0, hideT = 0, current = null, item = null, open = false, ver = 0, byKeys = false;
    const zoom = () => Number(getComputedStyle(document.documentElement).getPropertyValue('--z')) || 1;
    bindList(addBtn, false, () => item);

    const fill = card => {
      const it = item = infoOf(card);
      const mine = ++ver;
      nameA.textContent = it.name;
      nameA.href = media.href = infoA.href = it.href;
      score.hidden = !it.rating;
      score.textContent = it.rating && Number(it.rating).toFixed(1);
      metaEl.textContent = it.meta;
      playA.hidden = !it.watch;
      if (it.watch) playA.href = it.watch;
      playA.setAttribute('aria-label', `Play ${it.name}`);
      askList(addBtn, it, false, () => mine === ver);
      if (it.art) pop.style.setProperty('--pv-art', it.art); else pop.style.removeProperty('--pv-art');
      // The poster that is already on screen fills in at once; the wide picture fades in over it
      bgFill.hidden = !it.poster;
      if (it.poster) bgFill.src = it.poster;
      const url = sized(it.img) || it.poster;
      bg.classList.remove('on', 'is-portrait');
      const ready = () => {
        if (mine !== ver || !bg.naturalWidth) return;
        const upright = bg.naturalHeight > bg.naturalWidth * 1.05;
        bg.classList.toggle('is-portrait', upright);
        bgFill.hidden = !upright;
        bg.classList.add('on');
      };
      bg.onload = ready;
      bg.onerror = () => { if (mine === ver && it.poster && bg.getAttribute('src') !== it.poster) bg.src = it.poster; };
      if (!url) bg.removeAttribute('src');
      else if (bg.getAttribute('src') === url && bg.complete) ready();
      else bg.src = url;
    };
    const place = card => {
      const z = zoom();
      const box = (card.querySelector('.poster') || card).getBoundingClientRect();
      const bx = box.left / z, by = box.top / z, bw = box.width / z, bh = box.height / z, vw = innerWidth / z, vh = innerHeight / z;
      const room = roomBeside(card, z, Math.round(Math.min(Math.max(bw * 1.65, 300), 360, vw - 24)), 260);
      const width = room.width;
      const left = placeBeside(bx + bw / 2, width, room.lo, room.hi); // never past either edge or over an arrow
      markRow(room.body);
      pop.style.zoom = z;
      pop.style.width = `${width}px`;
      pop.style.left = `${left}px`;
      pop.hidden = false;
      const h = pop.offsetHeight;
      const top = Math.round(Math.min(Math.max(by + bh / 2 - h / 2, 76), vh - h - 12)); // below the header, above the bottom
      pop.style.top = `${top}px`;
      pop.style.transformOrigin = `${Math.round(bx + bw / 2 - left)}px ${Math.round(by + bh / 2 - top)}px`;
    };
    const show = (card, keys = false) => {
      if (!card.isConnected || document.hidden || (!keys && (scrolling() || previewsOff()))) return;
      clearTimeout(hideT);
      clearTimeout(closeT);
      const wasOpen = open;
      current?.classList.remove('pv-open');
      current = card;
      card.classList.add('pv-open');
      byKeys = keys;
      fill(card);
      pop.classList.toggle('pv-calm', calm());
      pop.classList.toggle('is-glide', wasOpen && !calm());
      if (!pop.isConnected) document.body.append(pop);
      place(card);
      open = true;
      if (!wasOpen) void pop.offsetWidth;
      pop.classList.add('in');
      if (keys) (playA.hidden ? infoA : playA).focus({ preventScroll: true });
    };
    const hide = (instant = false) => {
      clearTimeout(timer);
      clearTimeout(closeT);
      const card = current;
      current?.classList.remove('pv-open');
      current = null;
      if (!open) return;
      open = false;
      ver++;
      markRow(null);
      pop.classList.remove('in');
      if (byKeys && pop.contains(document.activeElement)) card?.focus({ preventScroll: true });
      byKeys = false;
      if (instant === true || calm()) pop.hidden = true;
      else hideT = setTimeout(() => { if (!open) pop.hidden = true; }, 170);
    };

    document.addEventListener('mouseover', e => {
      if (pop.contains(e.target)) { clearTimeout(closeT); return; }
      const card = e.target.closest?.(CARD_SEL);
      if (!card) return;
      if (card === current) { clearTimeout(closeT); return; }
      clearTimeout(timer);
      if (!isTitleCard(card) || scrolling()) return; // a card passing under a still mouse is not a choice
      if (open && !byKeys) clearTimeout(closeT); // moving to the next card: the pop-up glides over instead of closing
      timer = setTimeout(() => show(card), open ? SWITCH_AFTER : OPEN_AFTER);
    });
    document.addEventListener('mouseout', e => {
      const to = e.relatedTarget;
      const card = e.target.closest?.(CARD_SEL);
      if (card && card.contains(to)) return;
      if (card && card !== current) clearTimeout(timer);
      const leaving = card === current || pop.contains(e.target);
      if (open && !byKeys && leaving && !pop.contains(to) && !current?.contains(to)) closeT = setTimeout(hide, CLOSE_AFTER);
    });
    // Keyboard: Shift+F10 or the context-menu key on a focused card; Escape or Tab past the last button closes
    document.addEventListener('keydown', e => {
      const card = e.target.closest?.(CARD_SEL);
      if (card && isTitleCard(card) && (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10'))) { e.preventDefault(); show(card, true); return; }
      if (!open) return;
      if (e.key === 'Escape') { hide(true); return; }
      if (e.key === 'Tab' && byKeys && pop.contains(e.target)) {
        const stops = [...pop.querySelectorAll('.pv-cta > :not([hidden])')];
        const i = stops.indexOf(e.target);
        if ((e.shiftKey && i <= 0) || (!e.shiftKey && i === stops.length - 1)) { e.preventDefault(); hide(true); }
      }
    });
    document.addEventListener('contextmenu', e => { if (byKeys && open && (pop.contains(e.target) || e.target === current)) e.preventDefault(); });
    document.addEventListener('focusin', e => { if (open && byKeys && !pop.contains(e.target)) hide(true); });
    addEventListener('scroll', () => { clearTimeout(timer); if (open && !byKeys) hide(true); }, { passive: true, capture: true });
    document.addEventListener('pointerdown', e => { if (e.target.closest?.('.row-body > .arrow')) hide(true); }, true);
    addEventListener('resize', () => hide(true), { passive: true });
    addEventListener('pagehide', () => hide(true));
    document.addEventListener('visibilitychange', () => { if (document.hidden) hide(true); });
  }

  // Touch: hold a card for half a second. Moving the finger (a scroll) cancels it; the release does not open the title.
  if (navigator.maxTouchPoints > 0 || matchMedia('(pointer: coarse)').matches) {
    const HOLD = 480, root = document.documentElement;
    const sheet = document.createElement('dialog');
    sheet.className = 'cb-sheet';
    sheet.setAttribute('aria-labelledby', 'cb-sheet-name');
    sheet.innerHTML =
      '<div class="cb-sheet-in">' +
        '<div class="cb-sheet-head">' +
          '<img class="cb-sheet-poster" alt="">' +
          '<div class="cb-sheet-text"><b id="cb-sheet-name"></b><p class="pv-facts"><span class="p-score p-star"></span><span class="cb-sheet-meta"></span></p></div>' +
          `<button type="button" class="cb-sheet-x" aria-label="Close">${SVG.close}</button>` +
        '</div>' +
        '<div class="cb-sheet-acts">' +
          `<a class="sbtn sbtn-play cb-sheet-play">${SVG.play}<span>Play</span></a>` +
          '<button type="button" class="sbtn sbtn-glass cb-sheet-list"></button>' +
          `<a class="sbtn sbtn-glass cb-sheet-info">${SVG.info}<span>More info</span></a>` +
        '</div>' +
      '</div>';
    const $ = s => sheet.querySelector(s);
    const posterEl = $('.cb-sheet-poster'), nameEl = $('#cb-sheet-name'), score = $('.p-score'), metaEl = $('.cb-sheet-meta');
    const playA = $('.cb-sheet-play'), listBtn = $('.cb-sheet-list'), infoA = $('.cb-sheet-info');
    let holdT = 0, held = null, sx = 0, sy = 0, swallowUntil = 0, item = null, ver = 0;
    bindList(listBtn, true, () => item);
    const close = () => { if (sheet.open) sheet.close(); };
    sheet.addEventListener('close', () => { root.classList.remove('cb-sheet-open'); ver++; });
    sheet.addEventListener('click', e => { if (e.target === sheet || e.target.closest('.cb-sheet-x')) close(); }); // the dimmed page around it
    const openSheet = card => {
      held = null;
      swallowUntil = Date.now() + 5000; // until the finger lifts (then a moment for its click), see pointerup
      const it = item = infoOf(card);
      const mine = ++ver;
      nameEl.textContent = it.name;
      score.hidden = !it.rating;
      score.textContent = it.rating && Number(it.rating).toFixed(1);
      metaEl.textContent = it.meta;
      posterEl.hidden = !it.poster;
      if (it.poster) posterEl.src = it.poster; // already downloaded for the card
      playA.hidden = !it.watch;
      if (it.watch) playA.href = it.watch;
      infoA.href = it.href;
      askList(listBtn, it, true, () => mine === ver && sheet.open);
      if (!sheet.isConnected) document.body.append(sheet);
      root.classList.add('cb-sheet-open');
      sheet.showModal();
    };
    const cancelHold = () => { clearTimeout(holdT); held = null; };
    document.addEventListener('pointerdown', e => {
      if (e.pointerType !== 'touch' || !e.isPrimary) return;
      const card = e.target.closest?.(CARD_SEL);
      cancelHold();
      if (!isTitleCard(card)) return;
      held = card; sx = e.clientX; sy = e.clientY;
      holdT = setTimeout(() => { if (held === card) openSheet(card); }, HOLD);
    }, { passive: true });
    document.addEventListener('pointermove', e => { if (held && e.pointerType === 'touch' && Math.hypot(e.clientX - sx, e.clientY - sy) > 10) cancelHold(); }, { passive: true });
    document.addEventListener('pointerup', e => {
      cancelHold();
      if (e.pointerType === 'touch' && swallowUntil > Date.now() + 400) swallowUntil = Date.now() + 400;
    }, { passive: true });
    document.addEventListener('pointercancel', cancelHold, { passive: true }); // the browser took the touch for a scroll
    addEventListener('scroll', cancelHold, { passive: true, capture: true });
    // Android opens its own link menu on a long press: show ours instead (a mouse right-click is left alone)
    document.addEventListener('contextmenu', e => {
      const card = e.target.closest?.(CARD_SEL);
      if (!card || (held !== card && !sheet.open)) return;
      e.preventDefault();
      if (held === card) { clearTimeout(holdT); openSheet(card); }
    });
    // The finger lifting after a long press is not a tap: not on the title, and not on the dimmed page that would close the sheet
    document.addEventListener('click', e => {
      if (Date.now() >= swallowUntil) return;
      swallowUntil = 0;
      e.preventDefault();
      e.stopPropagation();
    }, true);
    addEventListener('pagehide', close);
  }
})();
