// Interactive behaviour for the Re:ANIME-inspired Anime Hub & Browse pages
(() => {
  // 1. Solid header on scroll
  const hdr = document.getElementById('an-hdr');
  if (hdr) {
    const syncHdr = () => hdr.classList.toggle('is-solid', window.scrollY > 24);
    window.addEventListener('scroll', syncHdr, { passive: true });
    syncHdr();
  }

  // 2. Left rail expand/collapse & mobile drawer
  const rail = document.getElementById('an-rail');
  const railToggle = document.getElementById('an-rail-toggle');
  const mobileBtn = document.getElementById('an-mobile-menu-btn');
  const backdrop = document.getElementById('an-rail-backdrop');

  if (rail) {
    const savedWide = localStorage.getItem('cb_an_rail_wide') === '1';
    if (savedWide && window.innerWidth > 700) {
      rail.classList.add('is-wide');
      document.body.classList.add('an-rail-expanded');
    }
    if (railToggle) {
      railToggle.addEventListener('click', () => {
        const wide = rail.classList.toggle('is-wide');
        document.body.classList.toggle('an-rail-expanded', wide);
        try { localStorage.setItem('cb_an_rail_wide', wide ? '1' : '0'); } catch {}
      });
    }
    const closeMobile = () => {
      rail.classList.remove('is-mobile-open');
      if (backdrop) backdrop.hidden = true;
    };
    if (mobileBtn) {
      mobileBtn.addEventListener('click', () => {
        const open = rail.classList.toggle('is-mobile-open');
        if (backdrop) backdrop.hidden = !open;
      });
    }
    if (backdrop) backdrop.addEventListener('click', closeMobile);
    rail.querySelectorAll('a').forEach(a => a.addEventListener('click', closeMobile));
  }

  // 3. Global EN | JP Title Language Switcher
  const applyLang = lang => {
    const clean = lang === 'jp' ? 'jp' : 'en';
    document.body.setAttribute('data-an-lang', clean);
    document.querySelectorAll('[data-an-title]').forEach(el => {
      const next = clean === 'jp' ? el.dataset.jp : el.dataset.en;
      if (next) el.textContent = next;
    });
    document.querySelectorAll('.an-lang-btn').forEach(b => b.classList.toggle('is-on', b.dataset.lang === clean));
    document.querySelectorAll('.an-foot-lang-btn').forEach(b => b.classList.toggle('is-on', b.dataset.setLang === clean));
    try { localStorage.setItem('cb_an_lang', clean); } catch {}
  };

  let initLang = 'en';
  try { initLang = localStorage.getItem('cb_an_lang') || 'en'; } catch {}
  applyLang(initLang);

  document.querySelectorAll('.an-lang-btn').forEach(b => b.addEventListener('click', () => applyLang(b.dataset.lang)));
  document.querySelectorAll('.an-foot-lang-btn').forEach(b => b.addEventListener('click', () => applyLang(b.dataset.setLang)));

  // 4. Search Bar (Cmd+S / Ctrl+S / '/' shortcut + live AniList suggestions)
  const searchForm = document.getElementById('an-search-form');
  const searchInput = document.getElementById('an-search-input');
  const suggestList = document.getElementById('an-suggest');

  if (searchInput && suggestList && searchForm) {
    let results = [];
    let activeIdx = -1;
    let timer = null;
    let ctrl = null;

    const closeSuggest = () => {
      suggestList.hidden = true;
      searchInput.setAttribute('aria-expanded', 'false');
      activeIdx = -1;
    };
    const highlight = i => {
      activeIdx = i;
      [...suggestList.children].forEach((li, n) => li.classList.toggle('is-on', n === i));
    };
    const renderSuggest = items => {
      results = items;
      const lang = document.body.getAttribute('data-an-lang') || 'en';
      suggestList.replaceChildren(...items.map((r, i) => {
        const li = document.createElement('li');
        li.setAttribute('role', 'option');
        const a = document.createElement('a');
        a.href = r.href;
        if (r.poster) {
          const img = document.createElement('img');
          img.src = r.poster;
          img.alt = '';
          img.loading = 'lazy';
          a.append(img);
        } else {
          const ph = document.createElement('span');
          ph.className = 'an-sg-ph';
          a.append(ph);
        }
        const body = document.createElement('span');
        body.className = 'an-sg-body';
        const b = document.createElement('b');
        b.textContent = lang === 'jp' ? (r.title_jp || r.title_en) : (r.title_en || r.title_jp);
        const sm = document.createElement('small');
        sm.textContent = [r.format, r.year, r.episodes ? `${r.episodes} ep` : null].filter(Boolean).join(' · ');
        body.append(b, sm);
        a.append(body);
        if (r.rating) {
          const rate = document.createElement('span');
          rate.className = 'an-sg-rate';
          rate.textContent = `★ ${r.rating}`;
          a.append(rate);
        }
        li.append(a);
        li.addEventListener('mouseenter', () => highlight(i));
        return li;
      }));
      suggestList.hidden = !items.length;
      searchInput.setAttribute('aria-expanded', String(Boolean(items.length)));
      highlight(-1);
    };

    searchInput.addEventListener('input', () => {
      clearTimeout(timer);
      const q = searchInput.value.trim();
      if (q.length < 2) { ctrl?.abort(); closeSuggest(); return; }
      timer = setTimeout(async () => {
        ctrl?.abort();
        ctrl = new AbortController();
        try {
          const res = await fetch(`/api/anime/suggest?q=${encodeURIComponent(q)}`, { signal: ctrl.signal });
          if (res.ok && searchInput.value.trim() === q) renderSuggest(await res.json());
        } catch {}
      }, 240);
    });

    searchInput.addEventListener('keydown', e => {
      if (suggestList.hidden) return;
      if (e.key === 'ArrowDown') { e.preventDefault(); highlight((activeIdx + 1) % results.length); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); highlight((activeIdx - 1 + results.length) % results.length); }
      else if (e.key === 'Enter' && activeIdx >= 0 && results[activeIdx]) { e.preventDefault(); window.location.href = results[activeIdx].href; }
      else if (e.key === 'Escape') closeSuggest();
    });

    document.addEventListener('click', e => { if (!searchForm.contains(e.target)) closeSuggest(); });
    document.addEventListener('keydown', e => {
      const tag = document.activeElement?.tagName;
      const inField = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        searchInput.focus();
        searchInput.select();
      } else if (e.key === '/' && !inField) {
        e.preventDefault();
        searchInput.focus();
      }
    });
  }

  // 5. Hero Spotlight Carousel
  const hero = document.getElementById('an-hero');
  if (hero) {
    const slides = [...hero.querySelectorAll('.an-slide')];
    const dots = [...hero.querySelectorAll('.an-hero-dot')];
    const prevBtn = document.getElementById('an-hero-prev');
    const nextBtn = document.getElementById('an-hero-next');
    if (slides.length > 1) {
      let cur = 0;
      let timer = null;
      const go = idx => {
        slides[cur].classList.remove('is-on');
        if (dots[cur]) dots[cur].classList.remove('is-on');
        cur = (idx + slides.length) % slides.length;
        slides[cur].classList.add('is-on');
        if (dots[cur]) dots[cur].classList.add('is-on');
      };
      const restart = () => {
        clearInterval(timer);
        timer = setInterval(() => go(cur + 1), 7000);
      };
      if (prevBtn) prevBtn.addEventListener('click', () => { go(cur - 1); restart(); });
      if (nextBtn) nextBtn.addEventListener('click', () => { go(cur + 1); restart(); });
      dots.forEach(d => d.addEventListener('click', () => { go(Number(d.dataset.goto)); restart(); }));
      hero.addEventListener('mouseenter', () => clearInterval(timer));
      hero.addEventListener('mouseleave', restart);
      restart();
    }
  }

  // 6. Announcement Banner dismiss
  const notice = document.getElementById('an-notice');
  const noticeClose = document.getElementById('an-notice-close');
  if (notice) {
    try { if (sessionStorage.getItem('cb_an_notice_off') === '1') notice.hidden = true; } catch {}
    if (noticeClose) {
      noticeClose.addEventListener('click', () => {
        notice.hidden = true;
        try { sessionStorage.setItem('cb_an_notice_off', '1'); } catch {}
      });
    }
  }

  // 7. Paged Anime Grid Sections + Format Filter Tabs + Show more
  document.querySelectorAll('[data-an-paged-section]').forEach(sec => {
    const grid = sec.querySelector('[data-an-grid]');
    if (!grid) return;
    const allCards = [...grid.querySelectorAll('.an-card')];
    const baseSize = Number(sec.dataset.pageSize) || 12;
    const prevBtn = sec.querySelector('[data-dir="prev"]');
    const nextBtn = sec.querySelector('[data-dir="next"]');
    const expandBtn = sec.querySelector('[data-an-expand]');
    const filterTabs = [...sec.querySelectorAll('.an-seg-tab')];

    let filter = 'all';
    let page = 0;
    let expanded = false;

    const getMatching = () => {
      if (filter === 'all') return allCards;
      return allCards.filter(c => {
        const fmt = c.dataset.format || '';
        if (filter === 'TV') return fmt === 'TV' || fmt === 'TV_SHORT';
        return fmt === filter;
      });
    };

    const render = () => {
      const match = getMatching();
      const emptyMsg = grid.querySelector('[data-an-empty]');
      const pageSize = expanded ? match.length : baseSize;
      const pages = Math.max(1, Math.ceil(match.length / Math.max(1, pageSize)));
      if (page >= pages) page = 0;
      const start = page * pageSize;
      const end = start + pageSize;
      const visible = new Set(match.slice(start, end));
      allCards.forEach(c => { c.hidden = !visible.has(c); });
      if (emptyMsg) emptyMsg.hidden = match.length > 0;
      if (prevBtn) prevBtn.disabled = expanded || pages <= 1 || page <= 0;
      if (nextBtn) nextBtn.disabled = expanded || pages <= 1 || page >= pages - 1;
      if (expandBtn) {
        expandBtn.hidden = match.length <= baseSize;
        expandBtn.textContent = expanded ? 'Show less' : 'Show more';
      }
    };

    if (prevBtn) prevBtn.addEventListener('click', () => { if (page > 0) { page--; render(); } });
    if (nextBtn) nextBtn.addEventListener('click', () => { page++; render(); });
    if (expandBtn) expandBtn.addEventListener('click', () => { expanded = !expanded; page = 0; render(); });
    filterTabs.forEach(t => t.addEventListener('click', () => {
      filter = t.dataset.filter || 'all';
      page = 0;
      expanded = false;
      filterTabs.forEach(x => x.classList.toggle('is-on', x === t));
      render();
    }));

    render();
  });

  // 8. Top Trending Day / Week / Month tabs
  const rankTabs = [...document.querySelectorAll('.an-rank-tab')];
  const rankLists = [...document.querySelectorAll('.an-rank-list')];
  rankTabs.forEach(t => t.addEventListener('click', () => {
    const key = t.dataset.rank;
    rankTabs.forEach(x => x.classList.toggle('is-on', x === t));
    rankLists.forEach(l => l.classList.toggle('is-on', l.dataset.rankList === key));
  }));

  // 9. Airing Schedule Widget (local times, 3-tile sliding window, live clock, MORE toggle)
  const sched = document.getElementById('an-schedule');
  if (sched) {
    const tiles = [...sched.querySelectorAll('.an-day-tile')];
    const lists = [...sched.querySelectorAll('.an-sched-day')];
    const prevBtn = document.getElementById('an-sched-prev');
    const nextBtn = document.getElementById('an-sched-next');
    const clockEl = document.getElementById('an-sched-clock');

    // Format every episode airingAt into the viewer's local HH:MM
    sched.querySelectorAll('[data-airing-at]').forEach(el => {
      const ts = Number(el.dataset.airingAt);
      if (!ts) return;
      const d = new Date(ts * 1000);
      el.textContent = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
    });

    const tickClock = () => {
      if (!clockEl) return;
      const now = new Date();
      clockEl.textContent = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
    };
    tickClock();
    setInterval(tickClock, 1000);

    let activeDay = Math.max(0, tiles.findIndex(t => t.classList.contains('is-on')));
    const maxStart = Math.max(0, tiles.length - 3);
    const renderDays = () => {
      const winStart = Math.min(maxStart, Math.max(0, activeDay - 1));
      tiles.forEach((t, i) => {
        t.classList.toggle('is-on', i === activeDay);
        t.hidden = i < winStart || i > winStart + 2;
      });
      lists.forEach((l, i) => l.classList.toggle('is-on', i === activeDay));
      if (prevBtn) prevBtn.disabled = activeDay <= 0;
      if (nextBtn) nextBtn.disabled = activeDay >= tiles.length - 1;
    };

    tiles.forEach(t => t.addEventListener('click', () => {
      activeDay = Number(t.dataset.dayIndex);
      renderDays();
    }));
    if (prevBtn) prevBtn.addEventListener('click', () => { if (activeDay > 0) { activeDay--; renderDays(); } });
    if (nextBtn) nextBtn.addEventListener('click', () => { if (activeDay < tiles.length - 1) { activeDay++; renderDays(); } });
    sched.querySelectorAll('[data-sched-more]').forEach(btn => {
      btn.addEventListener('click', () => {
        const dayEl = btn.closest('.an-sched-day');
        const expanded = dayEl.classList.toggle('is-expanded');
        btn.textContent = expanded ? 'LESS ▴' : 'MORE ▾';
      });
    });
    renderDays();
  }

  // 10. Browse filter form auto-submit on dropdown change
  const filterForm = document.getElementById('an-filter-form');
  if (filterForm) {
    filterForm.querySelectorAll('select').forEach(sel => sel.addEventListener('change', () => filterForm.submit()));
  }

  // 11. Subtle bottom ticker showcasing live upcoming episodes from schedule
  const tickerMsg = document.getElementById('an-ticker-msg');
  if (tickerMsg) {
    const msgs = ['ANIME HUB ONLINE · Press ⌘S or / to search catalogue'];
    const schedRows = [...document.querySelectorAll('.an-sched-day.is-on .an-sched-row')].slice(0, 8);
    schedRows.forEach(row => {
      const time = row.querySelector('.an-sched-time')?.textContent?.trim();
      const title = row.querySelector('.an-sched-title')?.textContent?.trim();
      const ep = row.querySelector('.an-sched-ep')?.textContent?.trim();
      if (title) msgs.push(`AIRING ${time || ''} · ${title} ${ep || ''}`.trim());
    });
    if (msgs.length > 1) {
      let ti = 0;
      setInterval(() => {
        ti = (ti + 1) % msgs.length;
        tickerMsg.textContent = msgs[ti];
      }, 4800);
    }
  }
})();
