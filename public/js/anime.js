// Interactive behaviour for CineBase's Netflix-style Anime section & Weekly Schedule
(() => {
  // 1. Global EN | JP Title Language Switcher (persists in localStorage)
  const applyLang = lang => {
    const clean = lang === 'jp' ? 'jp' : 'en';
    document.body.setAttribute('data-an-lang', clean);
    document.querySelectorAll('[data-an-title]').forEach(el => {
      const next = clean === 'jp' ? el.dataset.jp : el.dataset.en;
      if (next) el.textContent = next;
    });
    document.querySelectorAll('.an-lang-btn').forEach(b => b.classList.toggle('is-on', b.dataset.lang === clean));
    try { localStorage.setItem('cb_an_lang', clean); } catch {}
  };

  let initLang = 'en';
  try { initLang = localStorage.getItem('cb_an_lang') || 'en'; } catch {}
  applyLang(initLang);

  document.querySelectorAll('.an-lang-btn').forEach(b => {
    b.addEventListener('click', () => applyLang(b.dataset.lang));
  });

  // 2. Airing Today Preview Row on /anime (local times + AIRING NEXT highlight)
  const todayCards = [...document.querySelectorAll('[data-today-airing]')];
  if (todayCards.length) {
    const nowSec = Math.floor(Date.now() / 1000);
    let foundNext = false;
    todayCards.forEach(card => {
      const ts = Number(card.dataset.todayAiring);
      const timeEl = card.querySelector('[data-local-time]');
      const badgeEl = card.querySelector('[data-today-badge]');
      if (timeEl && ts) {
        timeEl.textContent = new Date(ts * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      }
      if (ts && ts < nowSec) {
        card.classList.add('is-aired');
      } else if (!foundNext && ts >= nowSec) {
        foundNext = true;
        card.classList.add('is-airing-next');
        if (badgeEl) badgeEl.textContent = 'AIRING NEXT';
      }
    });
  }

  // 3. Dedicated Weekly Schedule (/anime/schedule) — 7-day tabs, filters & 3 real-time states
  const wkRoot = document.getElementById('an-weekly-schedule');
  if (wkRoot) {
    const tabs = [...wkRoot.querySelectorAll('[data-wk-day]')];
    const panels = [...wkRoot.querySelectorAll('[data-wk-panel]')];
    const filterBtns = [...wkRoot.querySelectorAll('[data-wk-filter]')];
    const tzEl = document.getElementById('an-wk-tz');

    if (tzEl) {
      try {
        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
        if (tz) tzEl.textContent = tz.replace(/_/g, ' ');
      } catch {}
    }

    // Format every episode airingAt into local 12h time (e.g. 12:55 PM)
    wkRoot.querySelectorAll('[data-local-time12]').forEach(el => {
      const ts = Number(el.dataset.localTime12);
      if (!ts) return;
      el.textContent = new Date(ts * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    });

    // Compute live aired / airing-next / upcoming states across all 7 days
    const updateStates = () => {
      const nowSec = Math.floor(Date.now() / 1000);
      const allItems = [...wkRoot.querySelectorAll('.an-tl-item')];
      let nextMarked = false;
      allItems.forEach(item => {
        item.classList.remove('is-aired', 'is-airing-next');
        const ts = Number(item.dataset.airingAt);
        if (!ts) return;
        if (ts < nowSec) {
          item.classList.add('is-aired');
        } else if (!nextMarked && !item.hidden) {
          nextMarked = true;
          item.classList.add('is-airing-next');
        }
      });
    };

    let activeDay = Math.max(0, tabs.findIndex(t => t.classList.contains('is-active')));
    let activeFilter = 'all';

    const applyFilters = () => {
      panels.forEach((panel, pi) => {
        panel.classList.toggle('is-on', pi === activeDay);
        const items = [...panel.querySelectorAll('.an-tl-item')];
        let shown = 0;
        items.forEach(item => {
          const fmt = item.dataset.format || '';
          const match = activeFilter === 'all'
            || (activeFilter === 'TV' && (fmt === 'TV' || fmt === 'TV_SHORT'))
            || fmt === activeFilter;
          item.hidden = !match;
          if (match) shown++;
        });
        const emptyEl = panel.querySelector('[data-wk-empty]');
        if (emptyEl) emptyEl.hidden = shown > 0;
      });
      tabs.forEach((t, ti) => {
        const on = ti === activeDay;
        t.classList.toggle('is-active', on);
        t.setAttribute('aria-selected', String(on));
      });
      updateStates();
    };

    tabs.forEach(t => t.addEventListener('click', () => {
      activeDay = Number(t.dataset.wkDay);
      applyFilters();
    }));

    filterBtns.forEach(b => b.addEventListener('click', () => {
      activeFilter = b.dataset.wkFilter || 'all';
      filterBtns.forEach(x => {
        const on = x === b;
        x.classList.toggle('is-on', on);
        x.setAttribute('aria-pressed', String(on));
      });
      applyFilters();
    }));

    applyFilters();
    setInterval(updateStates, 60000);
  }

  // 4. Browse filter auto-submit
  const filterForm = document.getElementById('an-filter-form');
  if (filterForm) {
    filterForm.querySelectorAll('select').forEach(sel => sel.addEventListener('change', () => filterForm.submit()));
  }
})();
