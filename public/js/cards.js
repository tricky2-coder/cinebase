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

      // Always open as a sleek HORIZONTAL landscape card (16:9 media + compact action row)
      const width = Math.min(Math.max(pr.width * 1.95, 320), 400);
      const estHeight = Math.round(width * 0.5625) + 92;
      const left = Math.min(Math.max(pr.left + pr.width / 2 - width / 2, 12), innerWidth / z - width - 12);
      const top = Math.min(Math.max(pr.top + pr.height / 2 - estHeight / 2, 76), innerHeight / z - estHeight - 12);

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
          img.getBoundingClientRect(); // so the fade starts from nothing
          img.classList.add('on');
        };
        img.src = url;
      };
      const plain = poster.querySelector('.poster-fb'); // no artwork at all: keep the card's colour
      if (plain) media.style.background = getComputedStyle(plain).background;
      const small = pvImg(card) || poster.querySelector('img')?.currentSrc || '';
      const late = setTimeout(() => small && show(small), 160); // the wide picture is usually here by then
      widePicture(card).then(url => { if (url) { clearTimeout(late); show(url); } });

      const body = mk('div', 'pv-body');
      const titleRow = mk('div', 'pv-head');
      titleRow.append(mk('b', null, card.dataset.pvTitle || ''), mk('small', null, card.dataset.pvMeta || ''));

      const cta = mk('div', 'pv-cta');
      const playBtn = mk('a', 'sbtn sbtn-play', 'Play');
      playBtn.insertAdjacentHTML('afterbegin', '<svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16" aria-hidden="true"><path d="M8 5.14v14l11-7-11-7z"/></svg>');
      playBtn.href = card.dataset.watch || `/watch${href}`;
      const info = mk('a', 'sbtn sbtn-glass', 'More info');
      info.href = card.dataset.info || href;
      cta.append(playBtn, info);

      body.append(titleRow, cta);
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
