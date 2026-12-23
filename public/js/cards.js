// The slideshow at the top of a page, and the pop-up card in the Continue Watching row.
(() => {
  const calm = () => document.documentElement.dataset.cjMotion === 'reduce' || matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- Slideshow ----------
  const hero = document.getElementById('hero');
  const slides = hero ? [...hero.querySelectorAll('.slide')] : [], dots = hero ? [...hero.querySelectorAll('.dots button')] : [];
  // Loads a slide's pictures and resolves once they can be painted without a flash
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
      if (next !== want || next === now) return; // you picked another one meanwhile
      hero.classList.add('is-changing');
      slides[now].classList.remove('on'); dots[now].classList.remove('on');
      now = next;
      slides[now].classList.add('on'); dots[now].classList.add('on');
      document.dispatchEvent(new CustomEvent('cb:slide', { detail: slides[now] }));
      clearTimeout(settle);
      settle = setTimeout(() => { hero.classList.remove('is-changing'); ready(slides[(now + 1) % slides.length]); }, 1300);
    };
    dots.forEach((d, i) => d.addEventListener('click', () => go(i)));
    // The current dot fills up over eight seconds; when it is full, the next slide comes
    hero.addEventListener('animationend', e => { if (e.animationName === 'dotFill' && !calm()) go(now + 1); });
    new IntersectionObserver(([e]) => hero.classList.toggle('is-paused', !e.isIntersecting), { threshold: 0.2 }).observe(hero);
    // Swipe
    let x = 0, y = 0;
    hero.addEventListener('touchstart', e => { x = e.touches[0].clientX; y = e.touches[0].clientY; }, { passive: true });
    hero.addEventListener('touchend', e => {
      const dx = e.changedTouches[0].clientX - x, dy = e.changedTouches[0].clientY - y;
      if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.5) go(now + (dx < 0 ? 1 : -1));
    }, { passive: true });
    setTimeout(() => ready(slides[1]), 2500);
  }

  // ---------- Continue Watching pop-up ----------
  // Resting the mouse on a title opens a wide card with Play and More info. Every other row uses the plain CSS hover.
  if (matchMedia('(hover: hover) and (pointer: fine)').matches && !calm()) {
    const CARD = '[data-cw]:not(.is-editing) .card-p';
    const OPEN_DELAY = 300, CLOSE_DELAY = 140;
    let openTimer, closeTimer, current = null, pv = null;

    const mk = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
    const pvImg = card => (card.dataset.pvImg || '').replace('/t/p/w1280/', '/t/p/w780/');

    // The row only knows the poster: ask once per title for its wide picture
    const wide = new Map();
    const widePicture = card => {
      const [, kind, id] = (card.dataset.info || '').match(/^\/(m|tv|a)\/(\d+)$/) || [];
      if (!kind) return Promise.resolve('');
      const url = `/preview/${{ m: 'movie', tv: 'tv', a: 'anime' }[kind]}/${id}`;
      if (!wide.has(url)) wide.set(url, fetch(url).then(r => (r.ok ? r.json() : {})).then(j => j.image || '').catch(() => ''));
      return wide.get(url);
    };

    function closePreview(instant = false) {
      clearTimeout(openTimer);
      current = null;
      if (!pv) return;
      const old = pv;
      pv = null;
      const done = () => { old.remove(); old._card?.classList.remove('pv-open'); };
      if (instant === true) return done();
      old.classList.remove('in');
      setTimeout(done, 190);
    }

    function openPreview(card) {
      if (calm() || !card.matches(CARD)) return;
      if (pv) { pv.remove(); pv._card?.classList.remove('pv-open'); pv = null; }
      current = card;
      card.classList.add('pv-open');
      const href = card.getAttribute('href') || '/';
      const poster = card.querySelector('.poster') || card;
      const z = Number(getComputedStyle(document.documentElement).getPropertyValue('--z')) || 1; // large screens are zoomed (cinejoy.css)
      const box = poster.getBoundingClientRect(), pr = { left: box.left / z, top: box.top / z, width: box.width / z, height: box.height / z };

      // Always open as a sleek HORIZONTAL landscape card — never overlapping the row heading above!
      const width = Math.min(Math.max(pr.width * 2.05, 340), 400);
      const pct = Number(card.dataset.pvPct) || 0;
      const leftText = card.dataset.pvLeft || '';
      const estHeight = Math.round(width * 0.5625) + (pct > 0 || leftText ? 86 : 64);
      const left = Math.min(Math.max(pr.left + pr.width / 2 - width / 2, 12), innerWidth / z - width - 12);
      const rowHead = card.closest('.row')?.querySelector('.row-head');
      const headBottom = rowHead ? rowHead.getBoundingClientRect().bottom / z : 0;
      const minTop = Math.max(76, headBottom + 8);
      const centeredTop = pr.top + pr.height / 2 - estHeight / 2;
      const top = Math.min(Math.max(centeredTop, minTop), innerHeight / z - estHeight - 12);

      pv = mk('div', 'pv');
      pv._card = card;
      pv.style.zoom = z;
      pv.style.width = `${width}px`;
      pv.style.left = `${left}px`;
      pv.style.top = `${top}px`;

      const inner = mk('div', 'pv-inner');
      const media = mk('div', 'pv-media');
      const tint = mk('img', 'pv-tint');
      tint.alt = '';
      let latest = '';
      const show = url => {
        latest = url;
        const img = mk('img', 'pv-bg');
        img.alt = '';
        img.onload = () => {
          if (latest !== url) return;
          const fill = [];
          if (img.naturalHeight > img.naturalWidth) { // a poster: whole, with a blurred copy at its sides
            img.classList.add('is-portrait');
            fill.push(mk('img', 'pv-bg-fill'));
            fill[0].alt = '';
            fill[0].src = url;
          }
          media.replaceChildren(...fill, img);
          tint.src = url;
          img.getBoundingClientRect();
          img.classList.add('on');
        };
        img.src = url;
      };
      const plain = poster.querySelector('.poster-fb');
      if (plain) media.style.background = getComputedStyle(plain).background;
      const small = pvImg(card) || poster.querySelector('img')?.currentSrc || '';
      const late = setTimeout(() => small && show(small), 160);
      widePicture(card).then(url => { if (url) { clearTimeout(late); show(url); } });

      const body = mk('div', 'pv-body');
      const titleRow = mk('div', 'pv-head');
      titleRow.append(mk('b', null, card.dataset.pvTitle || ''));

      // Progress bar + remaining time row (matches Cinejoy Continue Watching card, cleanly aligned)
      if (pct > 0 || leftText) {
        const progRow = mk('div', 'pv-prog-row');
        const bar = mk('div', 'pv-prog-bar');
        const fill = mk('i');
        fill.style.width = `${Math.max(2, Math.min(100, pct))}%`;
        bar.append(fill);
        progRow.append(bar);
        if (leftText) progRow.append(mk('span', 'pv-prog-left', leftText));
        body.append(titleRow, progRow);
      } else {
        titleRow.append(mk('small', null, card.dataset.pvMeta || ''));
        body.append(titleRow);
      }

      const cta = mk('div', 'pv-cta');
      const playBtn = mk('a', 'sbtn sbtn-play', 'Resume');
      playBtn.insertAdjacentHTML('afterbegin', '<svg viewBox="0 0 24 24" fill="currentColor" width="15" height="15" aria-hidden="true"><path d="M8 5.14v14l11-7-11-7z"/></svg>');
      playBtn.href = card.dataset.watch || `/watch${href}`;

      const info = mk('a', 'sbtn sbtn-glass', 'More info');
      info.insertAdjacentHTML('afterbegin', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/></svg>');
      info.href = card.dataset.info || href;
      cta.append(playBtn, info);

      // Circular "+" / "✓" My List toggle
      const mType = card.dataset.pvMediaType;
      const mId = card.dataset.pvMediaId;
      if (mType && mId) {
        const addBtn = mk('button', 'sbtn sbtn-glass pv-add-btn');
        addBtn.type = 'button';
        addBtn.title = 'Add to My List';
        addBtn.setAttribute('aria-label', 'Add to My List');
        const PLUS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" width="17" height="17" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>';
        const CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" width="17" height="17" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>';
        addBtn.innerHTML = PLUS;
        const setSaved = s => {
          addBtn.classList.toggle('is-saved', s);
          addBtn.innerHTML = s ? CHECK : PLUS;
          addBtn.title = s ? 'Remove from My List' : 'Add to My List';
          addBtn.setAttribute('aria-label', addBtn.title);
        };
        fetch(`/api/watchlist/status/${encodeURIComponent(mType)}/${encodeURIComponent(mId)}`)
          .then(r => (r.ok ? r.json() : null))
          .then(d => { if (d && d.inWatchlist) setSaved(true); })
          .catch(() => {});
        addBtn.addEventListener('click', async e => {
          e.preventDefault();
          e.stopPropagation();
          addBtn.disabled = true;
          try {
            const res = await fetch('/api/watchlist', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                media_type: mType,
                media_id: mId,
                title: card.dataset.pvTitle || '',
                poster_url: card.dataset.pvPoster || '',
                release_year: card.dataset.pvYear || '',
                rating: card.dataset.pvRating || '',
                href: card.dataset.info || href
              })
            });
            if (res.ok) {
              const d = await res.json();
              const saved = Boolean(d.inWatchlist ?? d.saved);
              setSaved(saved);
              window.cb?.toast?.(saved ? `Added "${card.dataset.pvTitle}" to My List` : `Removed from My List`);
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

      requestAnimationFrame(() => pv?.classList.add('in'));
    }

    document.addEventListener('mouseover', e => {
      const card = e.target.closest?.(CARD);
      if (!card || card === current) return;
      clearTimeout(openTimer);
      clearTimeout(closeTimer);
      const src = pvImg(card);
      if (src) new Image().src = src;
      widePicture(card).then(url => { if (url) new Image().src = url; });
      openTimer = setTimeout(() => openPreview(card), OPEN_DELAY);
    });
    document.addEventListener('mouseout', e => {
      const card = e.target.closest?.(CARD);
      if (!card || card.contains(e.relatedTarget)) return;
      clearTimeout(openTimer);
      if (card === current && !pv?.contains(e.relatedTarget)) closeTimer = setTimeout(closePreview, CLOSE_DELAY);
    });
    addEventListener('scroll', () => closePreview(true), { passive: true, capture: true }); // page and rows
    addEventListener('keydown', e => { if (e.key === 'Escape') closePreview(true); });
    addEventListener('pagehide', () => closePreview(true));
  }
})();
