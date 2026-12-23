// The slideshow at the top of a page, Continue Watching 16:9 artwork hydration, and the floating hover card.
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

  // ---------- Continue Watching floating hover card (keeps idle 16:9 tablet, never overlaps heading) ----------
  if (matchMedia('(hover: hover) and (pointer: fine)').matches) {
    const CARD = '[data-cw]:not(.is-editing) .cw-item';
    const OPEN_DELAY = 180, CLOSE_DELAY = 160;
    const PLUS = '<svg class="ic" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>';
    const CHECK = '<svg class="ic" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>';
    const mk = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };

    let openTimer, closeTimer, current = null, pv = null;
    const savedState = new Map();

    function closePreview(instant = false) {
      clearTimeout(openTimer);
      current = null;
      if (!pv) return;
      const old = pv;
      pv = null;
      const done = () => { old.remove(); old._card?.classList.remove('pv-open'); };
      if (instant === true || calm()) return done();
      old.classList.remove('in');
      setTimeout(done, 260);
    }

    function openPreview(card) {
      if (!card.matches(CARD) || !card.isConnected) return;
      if (pv) { pv.remove(); pv._card?.classList.remove('pv-open'); pv = null; }
      current = card;
      card.classList.add('pv-open');

      const mediaEl = card.querySelector('.cw-media') || card;
      const z = Number(getComputedStyle(document.documentElement).getPropertyValue('--z')) || 1;
      const box = mediaEl.getBoundingClientRect();
      const itemBox = card.getBoundingClientRect();
      const pr = { left: box.left / z, top: box.top / z, width: box.width / z, height: box.height / z };
      const cardCenterY = (itemBox.top + itemBox.height / 2) / z;

      const width = Math.min(Math.max(pr.width * 1.12, 340), 388);
      const pct = Number(card.dataset.cwPct) || 0;
      const progressLabel = card.dataset.cwFacts || card.dataset.cwLeft || '';
      const hasProg = pct > 0 || Boolean(progressLabel);

      const left = Math.min(Math.max(pr.left + pr.width / 2 - width / 2, 12), innerWidth / z - width - 12);
      const rowHead = card.closest('.row')?.querySelector('.row-head');
      const headBottom = rowHead ? rowHead.getBoundingClientRect().bottom / z : 0;
      const minTop = Math.max(76, headBottom + 8);

      pv = mk('div', calm() ? 'pv pv-calm' : 'pv');
      pv._card = card;
      pv.style.zoom = z;
      pv.style.width = `${width}px`;
      pv.style.left = `${left}px`;
      pv.style.top = `${Math.max(pr.top, minTop)}px`;

      const inner = mk('div', 'pv-inner');
      const tint = mk('img', 'pv-tint');
      tint.alt = '';
      const media = mk('div', 'pv-media');

      let latest = '';
      const show = url => {
        if (!url) return;
        latest = url;
        const img = mk('img', 'pv-bg');
        img.alt = '';
        img.onload = () => {
          if (latest !== url || !pv) return;
          const fill = [];
          if (img.naturalHeight > img.naturalWidth * 1.05) {
            img.classList.add('is-portrait');
            const bgFill = mk('img', 'pv-bg-fill');
            bgFill.alt = '';
            bgFill.src = url;
            fill.push(bgFill);
          }
          media.replaceChildren(...fill, img);
          tint.src = url;
          img.getBoundingClientRect();
          img.classList.add('on');
        };
        img.src = url;
      };

      const plain = mediaEl.querySelector('.poster-fb');
      if (plain) media.style.background = getComputedStyle(plain).background;
      const immediate = card.dataset.cwBackdrop || mediaEl.querySelector('.cw-img')?.currentSrc || card.dataset.cwPoster || '';
      if (immediate) show(immediate);
      if (!card.dataset.cwBackdrop && card.dataset.info) {
        fetchWide(card.dataset.info).then(url => {
          if (url && pv && pv._card === card) show(url);
        });
      }

      const body = mk('div', 'pv-body');
      if (hasProg) {
        const progRow = mk('div', 'pv-prog-row');
        const bar = mk('div', 'pv-prog-bar');
        const barFill = mk('i');
        barFill.style.width = `${Math.max(3, Math.min(100, pct))}%`;
        bar.append(barFill);
        progRow.append(bar);
        if (progressLabel) progRow.append(mk('span', 'pv-prog-left', progressLabel));
        body.append(progRow);
      }

      const cta = mk('div', 'pv-cta');
      const infoHref = card.dataset.info || '/';
      const resumeBtn = mk('a', 'sbtn sbtn-play', 'Resume');
      resumeBtn.insertAdjacentHTML('afterbegin', '<svg viewBox="0 0 24 24" fill="currentColor" width="15" height="15" aria-hidden="true"><path d="M8 5.14v14l11-7-11-7z"/></svg>');
      resumeBtn.href = card.dataset.cwWatch || `/watch${infoHref}`;

      const infoBtn = mk('a', 'sbtn sbtn-glass', 'More Info');
      infoBtn.insertAdjacentHTML('afterbegin', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/></svg>');
      infoBtn.href = infoHref;
      cta.append(resumeBtn, infoBtn);

      const mType = card.dataset.cwType;
      const mId = card.dataset.cwId;
      if (mType && mId) {
        const key = `${mType}:${mId}`;
        const addBtn = mk('button', 'sbtn sbtn-glass pv-add-btn');
        addBtn.type = 'button';
        const setSaved = s => {
          savedState.set(key, s);
          addBtn.classList.toggle('is-saved', s);
          addBtn.innerHTML = s ? CHECK : PLUS;
          addBtn.title = s ? 'Remove from My List' : 'Add to My List';
          addBtn.setAttribute('aria-label', addBtn.title);
        };
        setSaved(Boolean(savedState.get(key)));
        if (!savedState.has(key)) {
          fetch(`/api/watchlist/status/${encodeURIComponent(mType)}/${encodeURIComponent(mId)}`)
            .then(r => (r.ok ? r.json() : null))
            .then(d => { if (d) setSaved(Boolean(d.inWatchlist)); })
            .catch(() => {});
        }
        addBtn.addEventListener('click', async e => {
          e.preventDefault();
          e.stopPropagation();
          if (addBtn.disabled) return;
          addBtn.disabled = true;
          try {
            const res = await fetch('/api/watchlist', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                media_type: mType,
                media_id: mId,
                title: card.dataset.cwTitle || '',
                poster_url: card.dataset.cwPoster || '',
                href: infoHref
              })
            });
            if (res.ok) {
              const d = await res.json();
              const saved = Boolean(d.inWatchlist ?? d.saved);
              setSaved(saved);
              window.cb?.toast?.(saved ? `Added "${card.dataset.cwTitle}" to My List` : 'Removed from My List');
            }
          } catch {}
          addBtn.disabled = false;
        });
        cta.append(addBtn);
      }

      body.append(cta);
      inner.append(tint, media, body);
      pv.append(inner);

      pv.addEventListener('mouseenter', () => clearTimeout(closeTimer));
      pv.addEventListener('mouseleave', () => { closeTimer = setTimeout(closePreview, CLOSE_DELAY); });
      document.body.append(pv);

      // Measure actual unscaled height so the popup centers pixel-perfectly around the hovered card
      const realH = pv.offsetHeight || Math.round(width * 9 / 16) + (hasProg ? 78 : 54);
      const top = Math.min(Math.max(cardCenterY - realH / 2, minTop), innerHeight / z - realH - 12);
      pv.style.top = `${Math.round(top)}px`;
      void pv.offsetWidth;
      requestAnimationFrame(() => pv?.classList.add('in'));
    }

    document.addEventListener('mouseover', e => {
      const card = e.target.closest?.(CARD);
      if (!card || card === current) return;
      clearTimeout(openTimer);
      clearTimeout(closeTimer);
      if (card.dataset.info) fetchWide(card.dataset.info);
      openTimer = setTimeout(() => openPreview(card), OPEN_DELAY);
    });
    document.addEventListener('mouseout', e => {
      const card = e.target.closest?.(CARD);
      if (!card || card.contains(e.relatedTarget)) return;
      clearTimeout(openTimer);
      if (card === current && !pv?.contains(e.relatedTarget)) closeTimer = setTimeout(closePreview, CLOSE_DELAY);
    });
    addEventListener('scroll', () => closePreview(true), { passive: true, capture: true });
    addEventListener('keydown', e => { if (e.key === 'Escape') closePreview(true); });
    addEventListener('pagehide', () => closePreview(true));
  }
})();
