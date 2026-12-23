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
  // Some posters have no large copy: use the small one instead of showing a broken picture
  const useSmall = img => { if (img.srcset) img.removeAttribute('srcset'); };
  document.addEventListener('error', e => { if (e.target.tagName === 'IMG') useSmall(e.target); }, true);
  document.querySelectorAll('.poster img[srcset]').forEach(img => { if (img.complete && !img.naturalWidth && img.currentSrc) useSmall(img); });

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
  document.addEventListener('cb:slide', e => { if (scrollY < innerHeight * 0.7) setAmbientFrom(e.detail); });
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
  const rowCache = new Map();
  const getRow = key => {
    if (!rowCache.has(key)) {
      rowCache.set(key, fetch(`/rows?keys=${encodeURIComponent(key)}`).then(r => (r.ok ? r.json() : {})).then(d => {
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
      row.querySelector('[data-drop-label]').textContent = opt.querySelector('span').textContent;
      const all = row.querySelector('.cj-see-all');
      if (all && opt.dataset.rowLink) all.href = opt.dataset.rowLink;
      track.innerHTML = html.trim() || '<p class="empty-s">No recommendations for this title yet.</p>';
      track.scrollLeft = 0;
      window.cbSyncRows?.(row);
    } catch { showToast('Could not load these titles. Please try again.'); }
    track.classList.remove('is-loading');
  });

  // ---------- Rows further down load just before you reach them ----------
  const waiting = new Set();
  let batchTimer = null;
  const loadRows = async () => {
    batchTimer = null;
    const rows = [...waiting].slice(0, 6);
    rows.forEach(r => waiting.delete(r));
    if (waiting.size) batchTimer = setTimeout(loadRows, 30);
    let data = {};
    try {
      const res = await fetch(`/rows?keys=${encodeURIComponent(rows.map(r => r.dataset.row).join(','))}`);
      if (res.ok) data = await res.json();
    } catch {}
    rows.forEach(r => {
      if (!r.isConnected) return;
      const html = data[r.dataset.row];
      if (html === undefined) { // failed: offer another go
        r.removeAttribute('aria-busy');
        r.innerHTML = '<p class="empty-s" style="padding:24px">This row could not be loaded. <button type="button" class="pill" data-row-retry>Try again</button></p>';
        return;
      }
      if (!html.trim()) return r.remove();
      const t = document.createElement('template');
      t.innerHTML = html.trim();
      const el = t.content.firstElementChild;
      r.replaceWith(el);
      window.cbSyncRows?.(el);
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
  document.addEventListener('click', e => {
    const r = e.target.closest('[data-row-retry]')?.closest('.row-lazy');
    if (r) { r.setAttribute('aria-busy', 'true'); queueRow(r); }
  });

  // ---------- Get the next page early ----------
  // Pointing at (or touching) a link is a strong hint; by the click the page is usually here already.
  const prefetched = new Set([location.pathname + location.search]);
  const canPrefetch = !navigator.connection?.saveData && !/2g/.test(navigator.connection?.effectiveType || '');
  const prefetch = a => {
    if (!a || !canPrefetch || prefetched.size > 40 || a.target || a.origin !== location.origin || a.closest('[data-no-prefetch]') || a.hasAttribute('data-browse')) return;
    const url = a.pathname + a.search;
    if (prefetched.has(url) || /^\/(logout|surprise|anime\/random|dashboard|titles|users|plex|login)/.test(a.pathname) || /\/plex$/.test(a.pathname)) return;
    prefetched.add(url);
    const l = document.createElement('link');
    l.rel = 'prefetch';
    l.href = url;
    document.head.append(l);
  };
  let hint = null;
  document.addEventListener('pointerover', e => {
    clearTimeout(hint);
    const a = e.target.closest?.('a[href]');
    if (a && e.pointerType === 'mouse') hint = setTimeout(() => prefetch(a), 50);
  });
  document.addEventListener('touchstart', e => prefetch(e.target.closest?.('a[href]')), { passive: true });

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
    btn.innerHTML = ICON(saved ? '<path d="M20 6 9 17l-5-5"/>' : '<path d="M12 5v14M5 12h14"/>');
  };
  const checkSaved = btn => {
    if (!btn || btn.dataset.checked) return;
    btn.dataset.checked = '1';
    fetch(`/api/watchlist/status/${encodeURIComponent(btn.dataset.mediaType)}/${encodeURIComponent(btn.dataset.mediaId)}`)
      .then(r => (r.ok ? r.json() : null))
      .then(d => { if (d?.inWatchlist) setSaved(btn, true); })
      .catch(() => {});
  };
  checkSaved(document.querySelector('.slide.on [data-cj-add-list]'));
  document.addEventListener('cb:slide', e => checkSaved(e.detail.querySelector('[data-cj-add-list]')));
  document.addEventListener('click', async e => {
    const btn = e.target.closest('[data-cj-add-list]');
    if (!btn || btn.disabled) return;
    const d = btn.dataset;
    btn.disabled = true;
    try {
      const res = await fetch('/api/watchlist', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ media_type: d.mediaType, media_id: d.mediaId, title: d.title, poster_url: d.poster || '', release_year: d.year || '', rating: d.rating || '', href: d.href })
      });
      if (!res.ok) throw new Error(String(res.status));
      const data = await res.json();
      const saved = Boolean(data.inWatchlist ?? data.saved);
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
  bindSwitch('cj-pref-motion', () => root.dataset.cjMotion === 'reduce', on => { root.dataset.cjMotion = on ? 'reduce' : 'normal'; store.set('cb_cj_motion', root.dataset.cjMotion); });
  bindSwitch('cj-pref-xmas', () => root.dataset.xmas === 'on', on => {
    store.set('cb_xmas', on ? 'on' : 'off');
    if (on) root.dataset.xmas = 'on'; else delete root.dataset.xmas;
    document.dispatchEvent(new Event('cb:xmas'));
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
