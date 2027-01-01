// Site-wide behaviour: artwork colours behind the page, header, menus, rows that load on scroll,
// My List buttons, settings, and faster page changes.
(() => {
  const root = document.documentElement;
  const store = {
    get: k => { try { return localStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch {} }
  };
  const sstore = {
    get: k => { try { return sessionStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { try { sessionStorage.setItem(k, v); } catch {} },
    del: k => { try { sessionStorage.removeItem(k); } catch {} }
  };
  const THEMES = ['default', 'gold', 'ocean', 'emerald', 'purple'];
  const THEME_BG = { default: '#050506', gold: '#0b0701', ocean: '#01070f', emerald: '#010a06', purple: '#070311' };
  const validTheme = t => THEMES.includes(t) ? t : 'default';
  const normGrad = g => (g === 'random' || g === 'theme') ? g : 'blend';
  const resolveTheme = () => {
    const grad = normGrad(store.get('cb_login_gradient'));
    if (grad === 'random') {
      const sess = sstore.get('cb_session_theme');
      if (THEMES.includes(sess)) return sess;
    }
    return validTheme(store.get('cb_cj_theme'));
  };
  const syncThemeColor = wwOpen => {
    const m = document.getElementById('whos-watching-modal');
    const isWw = wwOpen !== undefined ? Boolean(wwOpen) : Boolean(m && !m.hidden);
    const grad = normGrad(store.get('cb_login_gradient'));
    const tc = (isWw && grad === 'blend') ? '#050506' : (THEME_BG[root.dataset.cjTheme] || '#050506');
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', tc);
  };

  const calm = () => root.dataset.cjMotion === 'reduce' || matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- Toast ----------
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
    requestAnimationFrame(() => el.classList.add('is-on'));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('is-on'), 2400);
  }

  // ---------- Missing pictures ----------
  // Some posters have no large copy: use the small one instead of showing a broken picture.
  // A card picture that cannot load at all gives way to its title on a coloured tile, in the same box,
  // so the row keeps its shape (posters 2:3, Continue Watching 16:9, provider and theme tiles).
  const hueOf = s => { let h = 0; for (const ch of String(s)) h = (h * 31 + ch.codePointAt(0)) % 360; return h; };
  const titleTile = (box, name) => {
    if (box.querySelector(':scope > .poster-fb')) return;
    const fb = document.createElement('div');
    fb.className = 'poster-fb';
    fb.setAttribute('aria-hidden', 'true');
    fb.style.setProperty('--h', hueOf(name));
    fb.append(document.createElement('span'));
    fb.firstChild.textContent = name;
    box.append(fb);
  };
  const giveUp = img => {
    const box = img.closest('.poster, .cw-link, .cj-prov-tile, .theme-tile, .l-p');
    if (!box || box.classList.contains('is-broken')) return;
    box.classList.add('is-broken');
    if (box.matches('.poster')) titleTile(box, img.closest('.card-p')?.querySelector('.p-meta b')?.textContent || img.closest('[data-pv-title]')?.dataset.pvTitle || '');
    else if (box.matches('.cw-link')) titleTile(box, img.closest('[data-cw-title]')?.dataset.cwTitle || img.alt || '');
    else if (box.matches('.cj-prov-tile')) {
      const fb = document.createElement('span');
      fb.className = 'cj-prov-fb';
      fb.setAttribute('aria-hidden', 'true');
      fb.textContent = (box.textContent.trim().match(/[A-Za-z0-9]/g) || ['?']).slice(0, 2).join('').toUpperCase();
      img.after(fb);
    }
  };
  const useSmall = img => {
    if (img.srcset) img.removeAttribute('srcset'); // the browser tries the plain src next
    else if (img.getAttribute('src')) giveUp(img);
  };
  document.addEventListener('error', e => { if (e.target.tagName === 'IMG') useSmall(e.target); }, true);
  // Pictures that failed before this script ran
  document.querySelectorAll('.poster img, .cw-img, .cj-prov-icon, .theme-tile img').forEach(img => { if (img.complete && !img.naturalWidth && img.getAttribute('src')) useSmall(img); });

  // ---------- Artwork colours behind the page ----------
  // The picture is blurred once into a tiny canvas; CSS stretches it over the page. The same pixels
  // give the colour (--art) that tints the glass.
  const ambient = document.getElementById('cj-ambient');
  const ambientArt = ambient?.appendChild(document.createElement('div'));
  let ambientUrl = '';
  const loadImage = (src, cors) => new Promise((ok, fail) => {
    const img = new Image();
    if (cors) img.crossOrigin = 'anonymous';
    img.onload = () => ok(img);
    img.onerror = fail;
    img.src = src;
  });
  function mainColour(data) {
    let r = 0, g = 0, b = 0, n = 0;
    for (let i = 0; i < data.length; i += 16) {
      const max = Math.max(data[i], data[i + 1], data[i + 2]), min = Math.min(data[i], data[i + 1], data[i + 2]);
      const weight = 4 + (max - min) + max * 0.2; // colourful, brighter parts say more about a picture than its shadows
      r += data[i] * weight; g += data[i + 1] * weight; b += data[i + 2] * weight; n += weight;
    }
    r /= n; g /= n; b /= n;
    const lift = Math.min(2.4, 175 / Math.max(r, g, b, 1)); // keep it visible on glass even for dark artwork
    return `rgb(${[r, g, b].map(v => Math.round(v * lift)).join(' ')})`;
  }
  // How far to turn down a bright picture, so white text stays easy to read on it (1 = not at all)
  function dimFor(data) {
    let sum = 0;
    for (let i = 0; i < data.length; i += 16) sum += data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11;
    return Math.min(1, 92 / (sum / (data.length / 16) || 1));
  }
  // art: a known main colour, for hosts whose pictures can be shown but not read
  async function setAmbient(url, art) {
    if (!ambient || !url || url === ambientUrl) return;
    ambientUrl = url;
    try { sessionStorage.setItem('cb_art', JSON.stringify([url, art])); } catch {}
    const readable = url.includes('/t/p/');
    // ?c keeps this apart from copies cached without permission to read pixels
    const src = readable ? `${url.replace(/\/t\/p\/\w+\//, '/t/p/w300/')}?c=1` : url;
    let img;
    try { img = await loadImage(src, readable); } catch { return; }
    if (url !== ambientUrl) return; // another picture took over meanwhile
    const small = document.createElement('canvas');
    small.width = 16; small.height = 10;
    small.getContext('2d').drawImage(img, 0, 0, 16, 10);
    const c = document.createElement('canvas');
    c.width = 96; c.height = 60;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingQuality = 'high';
    ctx.filter = 'blur(7px) saturate(1.35)'; // ignored by older Safari, where the upscale alone blurs it
    ctx.drawImage(small, -14, -9, 124, 78);
    let dim = 0.8;
    if (readable) {
      try {
        const { data } = ctx.getImageData(0, 0, 96, 60);
        art = mainColour(data);
        dim = dimFor(data);
      } catch {}
    }
    c.style.filter = `brightness(${dim.toFixed(2)})`;
    ambientArt.append(c);
    if (art) root.style.setProperty('--art', art); else root.style.removeProperty('--art');
    requestAnimationFrame(() => requestAnimationFrame(() => c.classList.add('on')));
    const old = [...ambientArt.children].slice(0, -1);
    setTimeout(() => old.forEach(o => o.remove()), 1300); // the new one fades in over it
  }
  const setAmbientFrom = el => el && setAmbient(el.dataset.ambient || el.dataset.pvImg, el.dataset.art);
  const heroSlide = () => document.querySelector('.slide.on[data-ambient]');
  const lead = heroSlide() || document.querySelector('main [data-ambient]') || document.querySelector('.card-p[data-pv-img]');
  const anyImg = document.querySelector('main img[src*="/"]')?.src;
  if (lead) setAmbientFrom(lead);
  else if (anyImg) setAmbient(anyImg);
  else try { setAmbient(...JSON.parse(sessionStorage.getItem('cb_art'))); } catch {} // a page without pictures keeps the last mood
  // The small readable copy for the next slide is fetched ahead, so its colours arrive with its picture
  // (other hosts reuse the slide's own picture, which cards.js already fetches ahead)
  const warmed = new Set();
  const warmNext = slide => {
    const next = slide?.nextElementSibling?.classList.contains('slide') ? slide.nextElementSibling : slide?.parentElement?.querySelector('.slide');
    const url = next?.dataset.ambient;
    if (!url || !url.includes('/t/p/') || warmed.has(url)) return;
    warmed.add(url);
    loadImage(`${url.replace(/\/t\/p\/\w+\//, '/t/p/w300/')}?c=1`, true).catch(() => {});
  };
  if (heroSlide()) setTimeout(() => warmNext(heroSlide()), 3000); // after the first picture has had the line to itself
  document.addEventListener('cb:slide', e => { if (scrollY < innerHeight * 0.7) setAmbientFrom(e.detail); warmNext(e.detail); });
  // Further down the page, the poster you rest on sets the mood
  if (matchMedia('(hover: hover)').matches) {
    let dwell = null;
    document.addEventListener('mouseover', e => {
      const card = e.target.closest?.('.card-p[data-pv-img]');
      if (!card) return;
      clearTimeout(dwell);
      if (scrollY > innerHeight * 0.45) dwell = setTimeout(() => setAmbientFrom(card), 420);
    });
  }

  // ---------- Header & back to top ----------
  const hdr = document.getElementById('s-top');
  const topBtn = document.getElementById('cj-top-btn');
  let ticking = false, wasTop = true;
  const syncScroll = () => {
    ticking = false;
    hdr?.classList.toggle('solid', scrollY > 24);
    topBtn?.classList.toggle('is-visible', scrollY > 700);
    const atTop = scrollY < innerHeight * 0.4;
    if (atTop && !wasTop) setAmbientFrom(heroSlide());
    wasTop = atTop;
  };
  addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(syncScroll); } }, { passive: true });
  syncScroll();
  topBtn?.addEventListener('click', () => scrollTo({ top: 0, behavior: 'smooth' }));

  // ---------- Menu ----------
  // The pill slides to the item you pick while the next page loads
  const navs = [...document.querySelectorAll('.cj-nav-pill, .cj-dock-nav')];
  const current = navs.map(n => n.querySelector('.on'));
  const pick = (nav, item) => {
    const old = nav.querySelector('.on');
    const swap = (from, to) => { from?.classList.remove('on'); to?.classList.add('on'); };
    if (old === item) return;
    // Measure where things end up, step back, then let the icons and the pill move there together
    nav.classList.add('no-anim');
    swap(old, item);
    const left = item?.offsetLeft, width = item?.offsetWidth;
    swap(item, old);
    void nav.offsetWidth;
    nav.classList.remove('no-anim');
    swap(old, item);
    nav.classList.toggle('is-placed', Boolean(width));
    const pill = nav.querySelector('.cj-nav-ind');
    pill.style.width = `${width}px`;
    pill.style.transform = `translateX(${left}px)`;
  };
  window.cbPlaceNav();
  requestAnimationFrame(() => requestAnimationFrame(() => navs.forEach(n => n.classList.add('is-live'))));
  navs.forEach(nav => nav.addEventListener('click', e => {
    const a = e.target.closest('a[href]');
    if (a && !e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) pick(nav, a);
  }));
  addEventListener('resize', () => window.cbPlaceNav());
  addEventListener('pageshow', e => { if (e.persisted) navs.forEach((n, i) => pick(n, current[i])); }); // came back with the browser's Back button
  // Phones open the same settings menu from the bottom bar
  const gear = document.getElementById('btn-settings-toggle'), phoneGear = document.getElementById('btn-settings-phone');
  phoneGear?.addEventListener('click', e => { e.stopPropagation(); gear.click(); });
  if (gear && phoneGear) new MutationObserver(() => phoneGear.setAttribute('aria-expanded', gear.getAttribute('aria-expanded'))).observe(gear, { attributeFilter: ['aria-expanded'] });

  document.getElementById('cj-back-btn')?.addEventListener('click', () => {
    if (history.length > 1 && document.referrer.startsWith(location.origin)) history.back();
    else location.href = '/';
  });

  // ---------- Dropdown menus ----------
  const closeDrops = except => {
    document.querySelectorAll('.drop-menu:not([hidden])').forEach(m => {
      if (m === except) return;
      m.hidden = true;
      m.previousElementSibling?.setAttribute('aria-expanded', 'false');
    });
    document.dispatchEvent(new Event('cb:drops-closed'));
  };
  document.addEventListener('click', e => {
    const btn = e.target.closest('[data-drop] > button[aria-expanded]');
    if (!btn) { if (!e.target.closest('.drop-menu')) closeDrops(); return; }
    const menu = btn.nextElementSibling;
    if (menu.classList.contains('at-dock')) { menu.hidden = true; menu.classList.remove('at-dock'); } // was open from the floating bar
    closeDrops(menu);
    menu.hidden = !menu.hidden;
    btn.setAttribute('aria-expanded', String(!menu.hidden));
    if (!menu.hidden) {
      // Keep it on screen, and show the current choice
      menu.style.translate = '';
      const box = menu.getBoundingClientRect();
      const shift = box.left < 12 ? 12 - box.left : Math.min(0, innerWidth - 12 - box.right);
      if (shift) menu.style.translate = `${shift / (menu.currentCSSZoom || 1)}px`; // large screens are zoomed
      const on = menu.querySelector('[aria-selected="true"], [aria-current="true"]');
      if (on) menu.scrollTop = on.offsetTop - menu.clientHeight / 2;
      if (e.detail === 0) (on || menu.querySelector('a, button, input'))?.focus(); // opened with the keyboard
    }
  });
  document.addEventListener('keydown', e => {
    const menu = document.querySelector('.drop-menu:not([hidden])');
    if (!menu) return;
    if (e.key === 'Escape') { const b = menu.previousElementSibling; closeDrops(); b?.focus(); }
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !e.target.matches('input')) {
      const items = [...menu.querySelectorAll('.drop-opt')];
      if (!items.length) return;
      e.preventDefault();
      const i = items.indexOf(document.activeElement);
      items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus();
    }
  });

  // "Because you watched …" / "Movies on …": swap the titles in the row
  // Row addresses carry the profile (home.ejs data-rows-key): /rows answers differ per profile and may come from the browser cache.
  const rowsKey = document.querySelector('[data-rows-key]')?.dataset.rowsKey;
  const rowsUrl = keys => `/rows?keys=${encodeURIComponent(keys)}${rowsKey ? `&pv=${encodeURIComponent(rowsKey)}` : ''}`;
  const rowCache = new Map();
  const getRow = key => {
    if (!rowCache.has(key)) {
      rowCache.set(key, fetch(rowsUrl(key)).then(r => (r.ok ? r.json() : {})).then(d => {
        if (d[key] === undefined) throw new Error('row failed');
        return d[key];
      }).catch(err => { rowCache.delete(key); throw err; }));
    }
    return rowCache.get(key);
  };
  document.addEventListener('pointerover', e => {
    const o = e.target.closest?.('[data-row-key]');
    if (o) getRow(o.dataset.rowKey).catch(() => {});
  });
  document.addEventListener('click', async e => {
    const opt = e.target.closest('[data-row-key]');
    if (!opt) return;
    const row = opt.closest('.row'), track = row.querySelector('.track');
    closeDrops();
    if (opt.getAttribute('aria-selected') === 'true') return;
    row.dataset.want = opt.dataset.rowKey;
    track.classList.add('is-loading');
    try {
      const html = await getRow(opt.dataset.rowKey);
      if (row.dataset.want !== opt.dataset.rowKey) return; // a later choice won
      row.querySelectorAll('[data-row-key]').forEach(o => o.setAttribute('aria-selected', String(o === opt)));
      const label = opt.querySelector('span').textContent;
      row.querySelector('[data-drop-label]').textContent = label;
      if (track.hasAttribute('aria-label')) track.setAttribute('aria-label', `${row.querySelector('.row-head h2 > span')?.textContent || ''} ${label}`.trim());
      const all = row.querySelector('.cj-see-all');
      if (all && opt.dataset.rowLink) all.href = opt.dataset.rowLink;
      if (html.trim()) track.innerHTML = html.trim();
      else { // say what happened and where to go instead of leaving a gap
        const p = document.createElement('p');
        p.className = 'empty-s row-empty';
        p.textContent = `Nothing to show for ${label} yet. Pick another one from the menu`;
        if (opt.dataset.rowLink) {
          const a = document.createElement('a');
          a.href = opt.dataset.rowLink;
          a.textContent = 'see everything';
          p.append(', or ', a);
        }
        p.append('.');
        track.replaceChildren(p);
      }
      track.scrollLeft = 0;
      window.cbSyncRows?.(row);
    } catch { showToast('Could not load these titles. Please try again.'); }
    track.classList.remove('is-loading');
  });

  // ---------- While the page scrolls ----------
  // A card passing under a still mouse must not grow, open its pop-up or fetch its page (cinejoy.css, cards.js read the class)
  let scrolling = false, scrollEnd = 0;
  addEventListener('scroll', () => {
    if (!scrolling) { scrolling = true; root.classList.add('cb-scrolling'); }
    clearTimeout(scrollEnd);
    scrollEnd = setTimeout(() => { scrolling = false; root.classList.remove('cb-scrolling'); }, 160);
  }, { passive: true });

  // ---------- Rails come back where you left them (Back button) ----------
  // The browser restores the page's own scroll; the sideways position of each rail is kept here, by row heading.
  const railStore = `cb_rails:${location.pathname}${location.search}`;
  const railId = track => track.closest('.row')?.querySelector('.row-head h2')?.textContent.trim() || '';
  const movedRails = new Set();
  document.addEventListener('scroll', e => { if (e.target.classList?.contains('track')) movedRails.add(e.target); }, { passive: true, capture: true });
  addEventListener('pagehide', () => {
    const at = {};
    for (const t of movedRails) if (t.isConnected && t.scrollLeft > 8 && railId(t)) at[railId(t)] = Math.round(t.scrollLeft);
    if (Object.keys(at).length) sstore.set(railStore, JSON.stringify(at)); else sstore.del(railStore);
  });
  let railsBack = null;
  try { if (performance.getEntriesByType('navigation')[0]?.type === 'back_forward') railsBack = JSON.parse(sstore.get(railStore) || 'null'); } catch {}
  // A rail far off screen is not laid out yet (content-visibility), so it cannot be scrolled: each one is put back
  // as it comes into view, which is also after the browser has restored the page's own scroll.
  const putRail = (t, x, tries = 0) => {
    t.scrollLeft = x;
    if (t.scrollLeft < x - 8 && tries < 5) return requestAnimationFrame(() => putRail(t, x, tries + 1));
    window.cbSyncRows?.(t.closest('.row'));
  };
  const railLater = new IntersectionObserver(list => list.forEach(e => {
    if (!e.isIntersecting) return;
    railLater.unobserve(e.target);
    const x = railsBack?.[railId(e.target)];
    if (x) putRail(e.target, x);
  }));
  const restoreRails = (scope = document) => {
    if (!railsBack) return;
    scope.querySelectorAll?.('.row-body > .track').forEach(t => { if (railsBack[railId(t)]) railLater.observe(t); });
  };
  restoreRails();

  // ---------- Rows further down load just before you reach them ----------
  // Asked for a few at a time. Every row stands alone: one that is slow, empty or broken never holds up the others.
  // A failed row quietly tries once more by itself, then offers a button, and tries again when the connection returns.
  const waiting = new Set();
  let batchTimer = null;
  const showFailed = r => {
    r.removeAttribute('aria-busy');
    r.classList.add('row-failed');
    const p = document.createElement('p');
    p.className = 'empty-s row-retry';
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'pill';
    b.dataset.rowRetry = '';
    b.textContent = 'Try again';
    p.append(navigator.onLine === false ? 'You are offline. This row will load when you are back online. ' : 'This row could not be loaded. ', b);
    r.replaceChildren(p);
  };
  const place = (r, html) => {
    const t = document.createElement('template');
    t.innerHTML = html.trim();
    const el = t.content.firstElementChild;
    if (!el) return r.remove(); // nothing to show for this profile: no gap left behind
    r.replaceWith(el);
    window.cbSyncRows?.(el);
    restoreRails(el);
  };
  const loadRows = async () => {
    batchTimer = null;
    const rows = [...waiting].slice(0, 6);
    rows.forEach(r => waiting.delete(r));
    if (waiting.size) batchTimer = setTimeout(loadRows, 30);
    let data = {};
    try {
      const res = await fetch(rowsUrl(rows.map(r => r.dataset.row).join(',')));
      if (res.ok) data = await res.json();
    } catch {}
    rows.forEach(r => {
      if (!r.isConnected) return;
      const html = data[r.dataset.row];
      if (typeof html === 'string') {
        try { place(r, html); } catch { showFailed(r); }
        return;
      }
      const tries = Number(r.dataset.tries || 0) + 1;
      r.dataset.tries = tries;
      if (tries < 2 && navigator.onLine !== false) setTimeout(() => queueRow(r), 1500);
      else showFailed(r);
    });
  };
  const queueRow = el => {
    waiting.add(el);
    batchTimer ||= setTimeout(loadRows, 20);
  };
  const rowWatch = new IntersectionObserver(list => list.forEach(e => {
    if (!e.isIntersecting) return;
    rowWatch.unobserve(e.target);
    queueRow(e.target);
  }), { rootMargin: '900px 0px' });
  const watchRows = (scope = document) => scope.querySelectorAll('.row-lazy[data-row]').forEach(r => rowWatch.observe(r));
  watchRows();
  const retryRow = r => {
    r.classList.remove('row-failed');
    r.dataset.tries = '0';
    r.setAttribute('aria-busy', 'true');
    const p = r.querySelector('.row-retry');
    if (p) p.textContent = 'Loading…';
    queueRow(r);
  };
  document.addEventListener('click', e => {
    const r = e.target.closest('[data-row-retry]')?.closest('.row-lazy');
    if (r) retryRow(r);
  });
  addEventListener('online', () => document.querySelectorAll('.row-lazy.row-failed').forEach(retryRow));

  // ---------- Get the next page early ----------
  // Resting the mouse on a link, or a finger that stays on one, is a strong hint: by the click the page is usually here.
  // Bounded: a dozen pages per visit; never player pages (they start stream lookups) or actions;
  // nothing on Data Saver or 2G, in a background tab, or for links passing by while the page scrolls.
  const PREFETCH_MAX = 12;
  const prefetched = new Set([location.pathname + location.search]);
  let prefetchCount = 0;
  const conn = navigator.connection;
  const canPrefetch = () => !conn?.saveData && !/2g/.test(conn?.effectiveType || '') && document.visibilityState === 'visible';
  const prefetch = a => {
    if (!a || prefetchCount >= PREFETCH_MAX || !canPrefetch() || a.target || a.hasAttribute('download') || a.origin !== location.origin || a.closest('[data-no-prefetch]') || a.hasAttribute('data-browse')) return;
    const url = a.pathname + a.search;
    if (prefetched.has(url) || /^\/(logout|surprise|anime\/random|dashboard|titles|users|plex|login|watch|party|api|rows|preview)(\/|$)/.test(a.pathname) || /\/plex$/.test(a.pathname)) return;
    prefetched.add(url);
    prefetchCount++;
    const l = document.createElement('link');
    l.rel = 'prefetch';
    l.href = url;
    document.head.append(l);
  };
  let hint = null, touchHint = null;
  document.addEventListener('pointerover', e => {
    clearTimeout(hint);
    if (e.pointerType !== 'mouse' || scrolling) return;
    const a = e.target.closest?.('a[href]');
    if (a) hint = setTimeout(() => prefetch(a), 80);
  });
  document.addEventListener('touchstart', e => {
    clearTimeout(touchHint);
    const a = e.touches.length === 1 && e.target.closest?.('a[href]');
    if (a) touchHint = setTimeout(() => prefetch(a), 90); // a scroll starts with a touch too: wait for the finger to stay
  }, { passive: true });
  const dropTouchHint = () => clearTimeout(touchHint);
  document.addEventListener('touchmove', dropTouchHint, { passive: true });
  document.addEventListener('touchcancel', dropTouchHint, { passive: true });

  // ---------- Local timing readout (opt in: localStorage cb_perf = 1, then reload) ----------
  // LCP, layout shift, long tasks and request counts in the console. Nothing is sent anywhere.
  if (store.get('cb_perf') === '1' && 'PerformanceObserver' in window) {
    const m = { lcp: 0, lcpEl: '', cls: 0, longTasks: 0, longMs: 0 };
    const watch = (type, fn) => { try { new PerformanceObserver(l => l.getEntries().forEach(fn)).observe({ type, buffered: true }); } catch {} };
    watch('largest-contentful-paint', e => { m.lcp = Math.round(e.startTime); m.lcpEl = e.element ? e.element.tagName + (e.element.className ? `.${String(e.element.className).split(' ')[0]}` : '') : e.url; });
    watch('layout-shift', e => { if (!e.hadRecentInput) m.cls += e.value; });
    watch('longtask', e => { m.longTasks++; m.longMs += Math.round(e.duration); });
    addEventListener('load', () => setTimeout(() => {
      const nav = performance.getEntriesByType('navigation')[0] || {};
      const res = performance.getEntriesByType('resource');
      console.table({
        ...m, cls: Number(m.cls.toFixed(3)), ttfb: Math.round(nav.responseStart || 0), load: Math.round(nav.loadEventEnd || 0),
        requests: res.length + 1, rows: res.filter(r => r.name.includes('/rows?')).length, external: res.filter(r => !r.name.startsWith(location.origin)).length,
        domNodes: document.getElementsByTagName('*').length, prefetched: prefetchCount, lite: root.hasAttribute('data-cj-lite')
      });
    }, 3000), { once: true });
  }

  // ---------- Title page ----------
  const endsEl = document.getElementById('cj-ends-time');
  const mins = Number(endsEl?.dataset.runtime);
  if (mins > 0) {
    const update = () => { endsEl.textContent = new Date(Date.now() + mins * 60000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); };
    update();
    setInterval(update, 60000);
  }
  document.getElementById('cj-share-btn')?.addEventListener('click', async () => {
    try {
      if (navigator.share) await navigator.share({ title: document.title, url: location.href });
      else { await navigator.clipboard.writeText(location.href); showToast('Link copied'); }
    } catch {}
  });

  // ---------- + buttons in the hero ----------
  const ICON = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const setSaved = (btn, saved) => {
    btn.classList.toggle('is-saved', saved);
    btn.title = saved ? 'Remove from My List' : 'Add to My List';
    btn.setAttribute('aria-label', btn.title);
    if (btn.hasAttribute('aria-pressed')) btn.setAttribute('aria-pressed', String(saved));
    btn.innerHTML = ICON(saved ? '<path d="M20 6 9 17l-5-5"/>' : '<path d="M12 5v14M5 12h14"/>');
  };
  // One answer per title, shared by the hero, title page and card pop-ups (cards.js): the same title is asked for once
  const savedAsk = new Map();
  const savedOf = (type, id) => {
    const key = `${type}:${id}`;
    if (!savedAsk.has(key)) {
      savedAsk.set(key, fetch(`/api/watchlist/status/${encodeURIComponent(type)}/${encodeURIComponent(id)}`)
        .then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
        .then(d => Boolean(d?.inWatchlist))
        .catch(err => { savedAsk.delete(key); throw err; }));
    }
    return savedAsk.get(key);
  };
  // After a change: remember it, and update every other My List button for the same title on the page
  const noteSaved = (type, id, saved) => {
    savedAsk.set(`${type}:${id}`, Promise.resolve(Boolean(saved)));
    document.dispatchEvent(new CustomEvent('cb:saved', { detail: { type, id: String(id), saved: Boolean(saved) } }));
  };
  const toggleSaved = async item => {
    const res = await fetch('/api/watchlist', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ media_type: item.type, media_id: item.id, title: item.title, poster_url: item.poster || '', release_year: item.year || '', rating: item.rating || '', href: item.href })
    });
    if (!res.ok) throw new Error(String(res.status));
    const data = await res.json();
    const saved = Boolean(data.inWatchlist ?? data.saved);
    noteSaved(item.type, item.id, saved);
    return saved;
  };
  window.cbSaved = { of: savedOf, note: noteSaved, toggle: toggleSaved };
  document.addEventListener('cb:saved', e => {
    document.querySelectorAll('[data-cj-add-list]').forEach(b => {
      if (b.dataset.mediaType === e.detail.type && b.dataset.mediaId === e.detail.id && b.classList.contains('is-saved') !== e.detail.saved) setSaved(b, e.detail.saved);
    });
  });
  const checkSaved = btn => {
    if (!btn || btn.dataset.checked) return;
    btn.dataset.checked = '1';
    savedOf(btn.dataset.mediaType, btn.dataset.mediaId).then(s => { if (s) setSaved(btn, true); }).catch(() => {});
  };
  checkSaved(document.querySelector('.slide.on [data-cj-add-list]'));
  document.addEventListener('cb:slide', e => checkSaved(e.detail.querySelector('[data-cj-add-list]')));
  document.addEventListener('click', async e => {
    const btn = e.target.closest('[data-cj-add-list]');
    if (!btn || btn.disabled) return;
    const d = btn.dataset;
    btn.disabled = true;
    try {
      const saved = await toggleSaved({ type: d.mediaType, id: d.mediaId, title: d.title, poster: d.poster, year: d.year, rating: d.rating, href: d.href });
      setSaved(btn, saved);
      showToast(saved ? `Added ${d.title} to My List` : `Removed ${d.title} from My List`);
    } catch { showToast('Could not update My List. Please try again.'); }
    btn.disabled = false;
  });

  // ---------- Settings ----------
  const themeBtns = [...document.querySelectorAll('[data-cj-set-theme]')];
  const markTheme = () => themeBtns.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.cjSetTheme === root.dataset.cjTheme)));
  const setTheme = (id = 'default') => {
    id = validTheme(id);
    if (id === root.dataset.cjTheme) { markTheme(); syncThemeColor(); return; }
    const apply = () => { root.dataset.cjTheme = id; markTheme(); syncThemeColor(); };
    if (!document.startViewTransition || calm() || document.hidden) return apply();
    root.classList.add('vt-theme');
    const t = document.startViewTransition(apply);
    t.ready.catch(() => {}); // skipped when you switch again quickly: the theme itself still changes
    t.finished.finally(() => root.classList.remove('vt-theme'));
  };
  markTheme();
  themeBtns.forEach(b => b.addEventListener('click', () => {
    const id = validTheme(b.dataset.cjSetTheme);
    sstore.del('cb_session_theme'); // explicit manual pick overrides any session random theme
    store.set('cb_cj_theme', id);
    setTheme(id);
  }));
  // Changed in another tab, or on the page you are coming back to
  addEventListener('storage', e => {
    if (e.key === 'cb_cj_theme') {
      sstore.del('cb_session_theme');
      setTheme(validTheme(e.newValue));
    } else if (e.key === 'cb_login_gradient') {
      const grad = normGrad(e.newValue);
      root.dataset.lgGrad = grad;
      root.dataset.wwGrad = grad;
      if (grad !== 'random') sstore.del('cb_session_theme');
      setTheme(resolveTheme());
    }
  });
  addEventListener('pageshow', e => {
    if (!e.persisted) return;
    const grad = normGrad(store.get('cb_login_gradient'));
    root.dataset.lgGrad = grad;
    root.dataset.wwGrad = grad;
    if (grad !== 'random') sstore.del('cb_session_theme');
    setTheme(resolveTheme());
  });
  document.querySelectorAll('form[action="/logout"]').forEach(f => {
    f.addEventListener('submit', () => sstore.del('cb_session_theme'));
  });
  const bindSwitch = (id, isOn, set) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.checked = isOn();
    el.addEventListener('change', () => set(el.checked));
  };
  // Motion, Christmas look and snow strength apply at once, here and in other open tabs (christmas.js listens)
  const setMotion = reduce => { root.dataset.cjMotion = reduce ? 'reduce' : 'normal'; document.dispatchEvent(new Event('cb:motion')); };
  const setXmas = on => {
    if (on && root.hasAttribute('data-xmas-allowed')) root.dataset.xmas = 'on'; else delete root.dataset.xmas;
    document.dispatchEvent(new Event('cb:xmas'));
  };
  const snowPct = v => { const n = Number(v); return n >= 10 && n <= 100 ? n : 45; };
  const setSnow = pct => { root.style.setProperty('--snow', String(pct / 100)); document.dispatchEvent(new Event('cb:snow')); };
  bindSwitch('cj-pref-motion', () => root.dataset.cjMotion === 'reduce', on => { setMotion(on); store.set('cb_cj_motion', root.dataset.cjMotion); });
  bindSwitch('cj-pref-xmas', () => root.dataset.xmas === 'on', on => {
    store.set('cb_xmas', on ? 'on' : 'off');
    setXmas(on);
  });
  const snowIn = document.getElementById('cj-pref-snow'), snowOut = document.getElementById('cj-pref-snow-val');
  const showSnow = pct => { if (snowIn) snowIn.value = pct; if (snowOut) snowOut.textContent = `${pct}%`; };
  if (snowIn) {
    showSnow(snowPct(store.get('cb_snow')));
    let saveSnow = 0;
    snowIn.addEventListener('input', () => {
      const pct = snowPct(snowIn.value);
      showSnow(pct);
      setSnow(pct);
      clearTimeout(saveSnow);
      saveSnow = setTimeout(() => store.set('cb_snow', String(pct)), 200);
    });
  }
  addEventListener('storage', e => {
    if (e.key === 'cb_cj_motion') setMotion(e.newValue === 'reduce');
    else if (e.key === 'cb_xmas') setXmas(e.newValue !== 'off');
    else if (e.key === 'cb_snow') { showSnow(snowPct(e.newValue)); setSnow(snowPct(e.newValue)); }
  });
  const navAd = document.getElementById('toggle-show-ads');
  if (navAd) bindSwitch('cj-pref-ads', () => navAd.checked, on => { navAd.checked = on; navAd.dispatchEvent(new Event('change', { bubbles: true })); });

  const bindSeg = (attr, key, fallback, onChange) => {
    const btns = [...document.querySelectorAll(`[${attr}]`)];
    if (!btns.length) return;
    const valid = btns.map(b => b.getAttribute(attr));
    const paint = val => btns.forEach(b => b.setAttribute('aria-pressed', String(b.getAttribute(attr) === val)));
    const sync = (fromUser = false) => {
      const stored = store.get(key);
      const val = valid.includes(stored) ? stored : fallback;
      paint(val);
      if (onChange) onChange(val, fromUser);
    };
    sync(false);
    btns.forEach(b => b.addEventListener('click', () => {
      const val = b.getAttribute(attr);
      store.set(key, val);
      paint(val);
      if (onChange) onChange(val, true);
    }));
    addEventListener('storage', e => { if (e.key === key) sync(false); });
    addEventListener('pageshow', e => { if (e.persisted) sync(false); });
  };
  bindSeg('data-cj-login-layout', 'cb_login_layout', 'stack');
  bindSeg('data-cj-login-gradient', 'cb_login_gradient', 'blend', (val, fromUser) => {
    root.dataset.lgGrad = val;
    root.dataset.wwGrad = val;
    if (val === 'random') {
      if (fromUser) {
        // Live preview immediately across Who's Watching & whole site without overwriting saved cb_cj_theme
        const prev = sstore.get('cb_lg_last_rand');
        const choices = THEMES.filter(t => t !== prev);
        const pick = choices[Math.floor(Math.random() * choices.length)] || THEMES[0];
        sstore.set('cb_lg_last_rand', pick);
        sstore.set('cb_session_theme', pick);
        setTheme(pick);
      } else {
        setTheme(resolveTheme());
      }
    } else {
      sstore.del('cb_session_theme');
      setTheme(validTheme(store.get('cb_cj_theme')));
    }
    syncThemeColor();
  });

  const adminXmas = document.getElementById('admin-xmas');
  adminXmas?.addEventListener('change', async () => {
    const enabled = adminXmas.checked;
    adminXmas.disabled = true;
    try {
      const res = await fetch('/api/admin/christmas', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled }) });
      if (!res.ok) throw new Error(String(res.status));
      if (enabled) store.set('cb_xmas', 'on');
      location.reload();
    } catch {
      adminXmas.checked = !enabled;
      adminXmas.disabled = false;
      showToast('Could not change Christmas mode. Please try again.');
    }
  });

  window.cb = { toast: showToast, setAmbient, setAmbientFrom, watchRows, closeDrops, store, syncThemeColor };
})();
