// Movies, Shows, Search and Calendar: filters, results and days swap in without a page reload.
// Every control is a normal link or form too, so the pages still work if this script doesn't.
(() => {
  const { watchRows, closeDrops, store, toast, setAmbient, setAmbientFrom } = window.cb;
  const withParam = (url, k, v) => { const u = new URL(url, location.href); u.searchParams.set(k, v); return u.pathname + u.search; };
  // Only the newest request for a target may change the page
  const latest = new Map();
  async function load(name, url) {
    latest.get(name)?.abort();
    const ctl = new AbortController();
    latest.set(name, ctl);
    const res = await fetch(url, { signal: ctl.signal });
    if (!res.ok) throw new Error(String(res.status));
    if (res.redirected && new URL(res.url).pathname === '/login') { location.reload(); throw new Error('signed out'); }
    const text = await res.text();
    if (latest.get(name) !== ctl) throw new DOMException('superseded', 'AbortError');
    return text;
  }
  const failed = e => { if (e.name !== 'AbortError') toast('Could not load that. Please try again.'); };

  // ---------- More titles as you scroll ----------
  const moreWatch = new IntersectionObserver(list => list.forEach(e => { if (e.isIntersecting) loadMore(e.target); }), { rootMargin: '1200px 0px' });
  const watchMore = (scope = document) => scope.querySelectorAll('[data-more=""]').forEach(a => moreWatch.observe(a));
  async function loadMore(a) {
    if (a.classList.contains('is-busy')) return;
    a.classList.add('is-busy');
    moreWatch.unobserve(a);
    try {
      const res = await fetch(withParam(a.href, 'partial', 'page'));
      if (!res.ok) throw new Error(String(res.status));
      const t = document.createElement('template');
      t.innerHTML = await res.text();
      if (!a.isConnected) return;
      const grid = a.parentElement;
      // Lists shift while you scroll, so a title can come back on the next page
      const have = new Set([...grid.querySelectorAll('.card-p')].map(c => c.getAttribute('href')));
      t.content.querySelectorAll('.card-p').forEach(c => { if (have.has(c.getAttribute('href'))) c.remove(); });
      a.replaceWith(t.content);
      watchMore(grid);
    } catch {
      a.classList.remove('is-busy');
      a.textContent = 'Could not load more. Try again';
    }
  }
  document.addEventListener('click', e => {
    const a = e.target.closest('[data-more]');
    if (a && !e.metaKey && !e.ctrlKey) { e.preventDefault(); loadMore(a); }
  });
  watchMore();

  // ---------- Movies / Shows ----------
  const browse = document.getElementById('browse-root');
  if (browse) {
    const years = form => {
      const [a, b] = form.querySelectorAll('.range input');
      let lo = +a.value, hi = +b.value;
      if (lo > hi) [lo, hi] = [hi, lo];
      return { a, b, lo, hi, min: +a.min, max: +a.max };
    };
    const paintRange = form => {
      const { lo, hi, min, max } = years(form);
      const range = form.querySelector('.range');
      range.style.setProperty('--a', `${((lo - min) / (max - min)) * 100}%`);
      range.style.setProperty('--b', `${((hi - min) / (max - min)) * 100}%`);
      form.querySelector('[data-range-label]').textContent = lo === min && hi === max ? 'Any year'
        : lo === hi ? String(lo) : lo === min ? `${hi} and earlier` : hi === max ? `${lo} and later` : `${lo} – ${hi}`;
      form.querySelectorAll('[data-years]').forEach(c => c.classList.toggle('on', c.dataset.years === `${lo}-${hi}`));
    };
    const formUrl = form => {
      const p = new URLSearchParams([...new FormData(form)].filter(([, v]) => v));
      const { lo, hi, min, max } = years(form);
      p.delete('from'); p.delete('to');
      if (lo > min) p.set('from', lo);
      if (hi < max) p.set('to', hi);
      const s = p.toString();
      return form.getAttribute('action') + (s ? `?${s}` : '');
    };
    // ---------- Floating filter bar ----------
    const dock = document.getElementById('browse-dock');
    const tabs = dock.querySelector('.cj-dock-tabs'), pill = dock.querySelector('.cj-dock-ind');
    const filtersBtn = dock.querySelector('[data-dock-filters]'), arrows = [...dock.querySelectorAll('[data-dock-scroll]')];
    const syncEdges = () => {
      const l = tabs.scrollLeft > 4, r = tabs.scrollLeft < tabs.scrollWidth - tabs.clientWidth - 4;
      tabs.classList.toggle('more-l', l); tabs.classList.toggle('more-r', r);
      arrows[0].classList.toggle('is-off', !l); arrows[1].classList.toggle('is-off', !r);
    };
    // Follows the page: which genre is on, where each tab leads, how many filters are set
    const syncDock = () => {
      const here = new URL(location.href), genre = here.searchParams.get('genre') || '';
      here.searchParams.delete('page');
      let on = null;
      tabs.querySelectorAll('a').forEach(a => {
        const u = new URL(here);
        if (a.dataset.genre) u.searchParams.set('genre', a.dataset.genre); else u.searchParams.delete('genre');
        a.href = u.pathname + u.search;
        a.setAttribute('aria-current', String(a.dataset.genre === genre));
        if (a.dataset.genre === genre) on = a;
      });
      pill.style.width = `${on?.offsetWidth || 0}px`;
      if (on) {
        pill.style.transform = `translateX(${on.offsetLeft}px)`;
        tabs.scrollTo({ left: on.offsetLeft - (tabs.clientWidth - on.offsetWidth) / 2 });
      }
      const set = browse.querySelectorAll('.active-chips .chip-x').length, badge = filtersBtn.querySelector('b');
      badge.hidden = !set;
      badge.textContent = set;
      syncEdges();
    };
    const dockWatch = new IntersectionObserver(([e]) => {
      const show = !e.isIntersecting && e.boundingClientRect.top < 0;
      dock.classList.toggle('is-there', show);
      dock.inert = !show;
      if (!show && browse.querySelector('.at-dock:not([hidden])')) closeDrops();
    });
    tabs.addEventListener('scroll', syncEdges, { passive: true });
    arrows.forEach(b => b.addEventListener('click', () => tabs.scrollBy({ left: b.dataset.dockScroll * tabs.clientWidth * 0.7 })));
    tabs.addEventListener('click', e => {
      const a = e.target.closest('a');
      if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      go(a.getAttribute('href'));
    });
    filtersBtn.addEventListener('click', e => {
      e.stopPropagation(); // the page-wide menu code would close it again
      const menu = browse.querySelector('.all-menu');
      const open = menu.hidden || !menu.classList.contains('at-dock');
      closeDrops();
      if (!open) return;
      menu.style.translate = '';
      menu.classList.add('at-dock');
      menu.hidden = false;
      filtersBtn.setAttribute('aria-expanded', 'true');
      if (e.detail === 0) menu.querySelector('input:not([type="hidden"])').focus();
    });
    document.addEventListener('cb:drops-closed', () => {
      filtersBtn.setAttribute('aria-expanded', 'false');
      browse.querySelector('.at-dock[hidden]')?.classList.remove('at-dock');
    });

    // ---------- The last filters, per profile ----------
    // Saved whenever filters change. Coming back to the page without any (the menu link) offers them again
    // instead of switching them on unasked. "Clear all" forgets them.
    const SAVED = `cb_browse_filters.${browse.dataset.profile || 0}.${browse.dataset.base}`;
    const filterQuery = () => { const p = new URLSearchParams(location.search); p.delete('page'); p.delete('partial'); return p; };
    const rememberFilters = () => {
      const p = filterQuery();
      if (![...p.keys()].length) return;
      const sort = p.get('sort') && browse.querySelector('.b-title .drop-btn u')?.textContent.trim();
      const labels = [sort, ...[...browse.querySelectorAll('.active-chips .chip-x')].map(c => c.textContent.trim())].filter(Boolean);
      store.set(SAVED, JSON.stringify({ qs: p.toString(), labels }));
    };
    const offerFilters = () => {
      browse.querySelector('.b-restore')?.remove();
      if ([...filterQuery().keys()].length) return;
      let saved = null;
      try { saved = JSON.parse(store.get(SAVED) || 'null'); } catch {}
      if (!saved?.qs || !saved.labels?.length) return;
      const bar = document.createElement('div');
      bar.className = 'b-restore';
      bar.setAttribute('role', 'region');
      bar.setAttribute('aria-label', 'Your last filters');
      const text = document.createElement('span');
      text.textContent = 'Your last filters: ';
      const b = document.createElement('b');
      b.textContent = saved.labels.join(' · ');
      text.append(b);
      const use = document.createElement('a');
      use.className = 'pill on';
      use.href = `${browse.dataset.base}?${saved.qs}`;
      use.dataset.browse = '';
      use.textContent = 'Use them again';
      const x = document.createElement('button');
      x.type = 'button';
      x.className = 'pill';
      x.textContent = 'Forget';
      x.addEventListener('click', () => { store.set(SAVED, ''); bar.remove(); });
      bar.append(text, use, x);
      (browse.querySelector('.b-sub') || browse.firstElementChild)?.before(bar);
    };

    const ready = () => {
      browse.querySelectorAll('[data-browse-form]').forEach(paintRange);
      watchRows(browse); watchMore(browse);
      dockWatch.disconnect();
      dockWatch.observe(browse.querySelector('.pills'));
      syncDock();
      rememberFilters();
    };

    const go = async (url, push = true) => {
      closeDrops();
      browse.classList.add('is-loading');
      try {
        const html = await load('browse', withParam(url, 'partial', 'grid'));
        browse.innerHTML = html;
        if (push) history.pushState({ browse: true }, '', url);
        document.title = `${browse.querySelector('.b-title .drop-btn')?.textContent.trim() || 'Browse'} · CineBase`;
        ready();
        const top = browse.getBoundingClientRect().top + scrollY - 84;
        if (scrollY > top) scrollTo({ top, behavior: 'instant' });
        browse.classList.remove('is-loading');
      } catch (e) {
        failed(e);
        if (e.name !== 'AbortError') browse.classList.remove('is-loading');
      }
    };
    browse.addEventListener('click', e => {
      const a = e.target.closest('a[data-browse], a.theme-tile');
      if (a?.matches('[data-clear-filters]')) store.set(SAVED, ''); // asked for no filters: don't offer them back
      if (a && !e.metaKey && !e.ctrlKey && !e.shiftKey) { e.preventDefault(); go(a.getAttribute('href')); return; }
      const decade = e.target.closest('[data-years]');
      if (decade) {
        const form = decade.closest('form');
        const { a: from, b: to, min, max } = years(form);
        const [lo, hi] = decade.classList.contains('on') ? [min, max] : decade.dataset.years.split('-');
        from.value = lo; to.value = hi;
        paintRange(form);
        count(form);
      }
    });
    browse.addEventListener('submit', e => {
      if (!e.target.matches('[data-browse-form]')) return;
      e.preventDefault();
      go(formUrl(e.target));
    });
    // The button says how many titles the current choices would show
    let countTimer = null;
    const count = form => {
      const btn = form.querySelector('[data-show-count]');
      if (!btn) return;
      clearTimeout(countTimer);
      countTimer = setTimeout(async () => {
        const noun = btn.textContent.trim().split(' ').pop();
        try {
          const { total, more } = JSON.parse(await load('count', withParam(formUrl(form), 'partial', 'count')));
          btn.textContent = `Show ${more ? '10,000+' : total.toLocaleString('en-US')} ${noun}`;
        } catch { /* the button still works without a number */ }
      }, 300);
    };
    browse.addEventListener('input', e => {
      const form = e.target.closest('[data-browse-form]');
      if (!form) return;
      paintRange(form);
      count(form);
    });
    addEventListener('popstate', () => go(location.pathname + location.search, false));
    ready();
    offerFilters(); // on arrival only: after that the page shows what was just picked
    requestAnimationFrame(() => requestAnimationFrame(() => tabs.classList.add('is-live')));
    addEventListener('resize', syncDock);
  }

  // ---------- Search ----------
  const input = document.getElementById('search-q');
  if (input) {
    const form = document.getElementById('search-form'), out = document.getElementById('search-results');
    const clear = document.getElementById('search-clear'), recents = document.getElementById('search-recents');
    // Each profile has its own recent searches (they used to be shared by everyone on this browser)
    const KEY = `cb_recent_searches.${recents.dataset.profile || 0}`;
    const typeBox = document.getElementById('search-type');
    let kind = new URLSearchParams(location.search).get('type') || 'all';
    const read = () => { try { return JSON.parse(store.get(KEY) || '[]').filter(x => typeof x === 'string'); } catch { return []; } };
    const drawRecents = () => {
      const list = read();
      recents.replaceChildren(...list.map(q => {
        const chip = document.createElement('span');
        chip.className = 'recent';
        const again = document.createElement('button');
        again.type = 'button';
        again.textContent = q;
        again.onclick = () => { input.value = q; search(0); };
        const x = document.createElement('button');
        x.type = 'button';
        x.setAttribute('aria-label', `Forget ${q}`);
        x.innerHTML = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>';
        x.onclick = () => { store.set(KEY, JSON.stringify(read().filter(r => r !== q))); drawRecents(); };
        chip.append(again, x);
        return chip;
      }));
      recents.hidden = !list.length;
    };
    const remember = () => {
      const q = input.value.trim();
      if (q.length < 2) return;
      store.set(KEY, JSON.stringify([q, ...read().filter(r => r.toLowerCase() !== q.toLowerCase())].slice(0, 6)));
      drawRecents();
    };
    // What is on screen: the words and the tab (All, Movies, Shows, Anime, People)
    let shown = `${input.value.trim()}|${kind}`, timer = null;
    const urlFor = (q, extra) => {
      const p = new URLSearchParams();
      if (q) p.set('q', q);
      if (q && kind !== 'all') p.set('type', kind);
      if (extra) for (const [k, v] of Object.entries(extra)) p.set(k, v);
      const s = p.toString();
      return `/search${s ? `?${s}` : ''}`;
    };
    const search = (delay = 260, extra = null) => {
      const q = input.value.trim(), key = `${q}|${kind}`;
      clear.hidden = !input.value;
      clearTimeout(timer);
      if (key === shown && !extra) { latest.get('search')?.abort(); out.classList.remove('is-loading'); return; }
      if (q.length === 1) return;
      timer = setTimeout(async () => {
        const url = urlFor(q, extra);
        out.classList.add('is-loading');
        try {
          out.innerHTML = await load('search', withParam(url, 'partial', '1'));
          shown = key;
          history.replaceState(null, '', url);
          document.title = `${q ? `Search: ${q}` : 'Search'} · CineBase`;
          watchMore(out);
          setAmbientFrom(out.querySelector('.card-p[data-pv-img]'));
          out.classList.remove('is-loading');
        } catch (e) {
          failed(e);
          if (e.name !== 'AbortError') out.classList.remove('is-loading');
        }
      }, delay);
    };

    // ---------- Suggestions while typing ----------
    // A short list under the box (titles, then people); arrows move through it, Enter opens one, Escape closes it.
    const box = document.getElementById('search-suggest');
    const KIND = { movie: 'Movie', tv: 'Show', anime: 'Anime' };
    let options = [], active = -1, sgTimer = null;
    const closeSuggest = () => {
      clearTimeout(sgTimer);
      latest.get('suggest')?.abort();
      box.hidden = true;
      input.setAttribute('aria-expanded', 'false');
      input.removeAttribute('aria-activedescendant');
      active = -1;
    };
    const choose = i => {
      active = i;
      options.forEach((o, k) => o.setAttribute('aria-selected', String(k === i)));
      if (i < 0) return input.removeAttribute('aria-activedescendant');
      input.setAttribute('aria-activedescendant', options[i].id);
      options[i].scrollIntoView({ block: 'nearest' });
    };
    const option = (i, href, pic, title, meta, round) => {
      const a = document.createElement('a');
      Object.assign(a, { id: `s-opt-${i}`, className: 's-opt', href, tabIndex: -1 });
      a.setAttribute('role', 'option');
      a.setAttribute('aria-selected', 'false');
      const p = document.createElement('span');
      p.className = `s-opt-pic${round ? ' is-round' : ''}`;
      if (pic) { const img = document.createElement('img'); Object.assign(img, { src: pic, alt: '', loading: 'lazy', decoding: 'async' }); p.append(img); }
      else p.textContent = title.split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase();
      const t = document.createElement('span'), b = document.createElement('b'), s = document.createElement('small');
      t.className = 's-opt-text';
      b.textContent = title;
      s.textContent = meta;
      t.append(b, s);
      a.append(p, t);
      return a;
    };
    const suggest = () => {
      const q = input.value.trim();
      clearTimeout(sgTimer);
      if (q.length < 2) return closeSuggest();
      sgTimer = setTimeout(async () => {
        let data;
        try { data = JSON.parse(await load('suggest', `/search/suggest?${new URLSearchParams({ q })}`)); } catch { return; } // the results below still come
        if (input.value.trim() !== q || document.activeElement !== input) return;
        let i = 0;
        options = [
          ...data.titles.map(t => option(i++, t.href, t.poster, t.title, [KIND[t.kind], t.year].filter(Boolean).join(' · '))),
          ...data.people.map(p => option(i++, p.href, p.photo, p.name, p.role || 'Person', true))
        ];
        box.replaceChildren(...options);
        active = -1;
        box.hidden = !options.length;
        input.setAttribute('aria-expanded', String(!box.hidden));
      }, 120);
    };
    input.addEventListener('keydown', e => {
      if (box.hidden || !options.length) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const n = options.length;
        choose(e.key === 'ArrowDown' ? (active + 1) % n : active <= 0 ? n - 1 : active - 1);
      } else if (e.key === 'Enter' && active >= 0) {
        e.preventDefault();
        remember();
        location.href = options[active].href;
      } else if (e.key === 'Escape') {
        e.preventDefault(); // closes the list, keeps the words
        closeSuggest();
      }
    });
    input.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== input) closeSuggest(); }, 150));
    box.addEventListener('mousedown', e => e.preventDefault()); // the box keeps focus, so the click opens the link
    box.addEventListener('click', e => { if (e.target.closest('.s-opt')) remember(); });

    input.addEventListener('input', () => { search(); suggest(); });
    form.addEventListener('submit', e => { e.preventDefault(); closeSuggest(); remember(); search(0); if (matchMedia('(hover: none)').matches) input.blur(); });
    clear.addEventListener('click', () => { input.value = ''; kind = 'all'; if (typeBox) typeBox.value = 'all'; closeSuggest(); search(0); input.focus(); });
    out.addEventListener('click', e => {
      if (e.metaKey || e.ctrlKey || e.shiftKey) return;
      const tab = e.target.closest('[data-search-tab]');
      if (tab) {
        e.preventDefault();
        kind = tab.dataset.searchTab;
        if (typeBox) typeBox.value = kind;
        return search(0);
      }
      const fix = e.target.closest('[data-search-link]');
      if (fix) {
        // "Did you mean …" / "Search for … instead": the box shows what is searched for
        e.preventDefault();
        const u = new URL(fix.href, location.href);
        input.value = u.searchParams.get('q') || '';
        return search(0, u.searchParams.get('exact') ? { exact: 1 } : null);
      }
      if (e.target.closest('.card-p, .s-person')) remember(); // you found it: worth remembering
    });
    drawRecents();
    if (input.value.trim()) input.setSelectionRange(input.value.length, input.value.length);
  }

  // ---------- Calendar ----------
  const cal = document.getElementById('cal-body');
  if (cal) {
    let filter = store.get('cb_cal_filter') || 'all';
    const days = [...document.querySelectorAll('.cal-day')], filters = [...document.querySelectorAll('[data-cal-filter]')];
    if (!filters.some(b => b.dataset.calFilter === filter)) filter = 'all';
    const paint = () => {
      filters.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.calFilter === filter)));
      cal.querySelectorAll('[data-cal-group]').forEach(g => { g.hidden = filter !== 'all' && g.dataset.calGroup !== filter; });
      cal.querySelectorAll('[data-time]').forEach(t => {
        t.textContent = new Date(t.dataset.time * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      });
    };
    const html = new Map();
    const fetchDay = date => {
      if (!html.has(date)) {
        html.set(date, fetch(`/calendar/day/${date}`).then(r => { if (!r.ok) throw new Error(String(r.status)); return r.text(); })
          .catch(e => { html.delete(date); throw e; }));
      }
      return html.get(date);
    };
    let want = cal.dataset.date;
    const show = async (date, push) => {
      want = date;
      days.forEach(d => (d.dataset.day === date ? d.setAttribute('aria-current', 'date') : d.removeAttribute('aria-current')));
      cal.classList.add('is-loading');
      try {
        const body = await fetchDay(date);
        if (want !== date) return;
        cal.innerHTML = body;
        cal.dataset.date = date;
        if (push) history.replaceState(null, '', `/calendar?d=${date}`);
        paint();
        setAmbient(cal.querySelector('.cal-item img')?.src);
      } catch { if (want === date) toast('Could not load that day. Please try again.'); }
      if (want === date) cal.classList.remove('is-loading');
    };
    days.forEach(d => {
      d.addEventListener('click', e => { if (!e.metaKey && !e.ctrlKey) { e.preventDefault(); show(d.dataset.day, true); } });
      d.addEventListener('pointerenter', () => fetchDay(d.dataset.day).catch(() => {}));
    });
    filters.forEach(b => b.addEventListener('click', () => { filter = b.dataset.calFilter; store.set('cb_cal_filter', filter); paint(); }));
    if (cal.querySelector('[data-cal-load]')) {
      cal.innerHTML = `<span class="sk sk-h" style="margin-bottom:24px"></span><div class="cal-list">${'<span class="sk" style="height:112px"></span>'.repeat(8)}</div>`;
      show(want, false);
    } else paint();
  }
})();
