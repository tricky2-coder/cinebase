// Settings: every control with data-pref reads and writes its setting through public/js/prefs.js, and follows
// changes from other tabs. Also the subtitle sample, the server list (public/js/server-tiers.js) and Reset.
(() => {
  const P = window.cbPrefs;
  const page = document.querySelector('.settings-page');
  if (!P || !page) return;
  const $$ = s => [...page.querySelectorAll(s)];

  const typed = (name, raw) => (typeof P.DEFS[name].def === 'number' ? Number(raw) : raw);
  const FORMAT = {
    volume: v => `${v}%`,
    controlsHideMs: v => `${(v / 1000).toFixed(1)}s`,
    autoNextCountdown: v => (v ? `${v}s` : 'At once'),
    subDelay: v => (v ? `${v > 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}s` : '0s'),
    subBottomPct: v => `${v}%`
  };

  function paint() {
    for (const el of $$('[data-pref]')) {
      const name = el.dataset.pref, value = P.get(name);
      if (value === undefined) continue;
      if (el.type === 'checkbox') el.checked = Boolean(value);
      else if (el.type === 'range') el.value = String(value);
      else if (el.tagName === 'SELECT') el.value = [...el.options].some(o => o.value === String(value)) ? String(value) : el.options[0]?.value;
      else {
        for (const b of el.querySelectorAll('[data-value]')) {
          const on = String(typed(name, b.dataset.value)) === String(value);
          b.setAttribute(b.getAttribute('role') === 'radio' ? 'aria-checked' : 'aria-pressed', String(on));
        }
      }
    }
    for (const out of $$('[data-pref-out]')) {
      const name = out.dataset.prefOut;
      out.value = (FORMAT[name] || String)(P.get(name));
    }
    paintDemo();
  }

  // Ranges take their limits from the one place they are defined
  for (const el of $$('input[type="range"][data-pref]')) {
    const d = P.DEFS[el.dataset.pref];
    if (!d) continue;
    Object.assign(el, { min: d.min, max: d.max, step: d.step });
    el.addEventListener('input', () => P.set(el.dataset.pref, Number(el.value)));
  }
  for (const el of $$('input[type="checkbox"][data-pref]')) el.addEventListener('change', () => P.set(el.dataset.pref, el.checked));
  for (const el of $$('select[data-pref]')) el.addEventListener('change', () => P.set(el.dataset.pref, el.value));
  for (const group of $$('[data-pref]:not(input):not(select)')) {
    group.addEventListener('click', e => {
      const b = e.target.closest('[data-value]');
      if (b) P.set(group.dataset.pref, typed(group.dataset.pref, b.dataset.value));
    });
    // Arrow keys move along a set of choices, as in a radio group
    group.addEventListener('keydown', e => {
      if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
      const opts = [...group.querySelectorAll('[data-value]')];
      const i = opts.indexOf(document.activeElement);
      if (i < 0) return;
      const next = opts[(i + (e.key === 'ArrowRight' ? 1 : opts.length - 1)) % opts.length];
      e.preventDefault();
      next.focus();
      next.click();
    });
  }
  for (const b of $$('[data-pref-reset]')) b.addEventListener('click', () => P.set(b.dataset.prefReset, P.DEFS[b.dataset.prefReset].def));

  // The subtitle sample, drawn like the player draws subtitles (.cb-sub-preview in site.css)
  const SCALE = { small: 0.8, normal: 1, large: 1.25, xlarge: 1.5 };
  const demo = document.getElementById('sub-demo');
  function paintDemo() {
    if (!demo) return;
    demo.className = `cb-sub-preview cb-sub-bg-${P.get('subBg')}`;
    demo.style.color = P.get('subColor');
    demo.style.setProperty('--cb-sub-scale', String(SCALE[P.get('subSize')] || 1));
    demo.style.paddingBottom = `${P.get('subBottomPct')}%`;
    demo.classList.toggle('is-off', !P.get('subEnabled'));
  }

  // Hide spoilers is kept per profile by the title pages (pages.js), as true or false
  const spoil = document.getElementById('pref-spoilers');
  if (spoil?.dataset.key) {
    try { spoil.checked = JSON.parse(localStorage.getItem(spoil.dataset.key) || 'false') === true; } catch {}
    spoil.addEventListener('change', () => { try { localStorage.setItem(spoil.dataset.key, JSON.stringify(spoil.checked)); } catch {} });
  }

  // ---------- Servers by tier ----------
  const T = window.cbTiers;
  const box = document.getElementById('srv-rank');
  const isAdmin = box?.dataset.admin === '1';
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const local = () => { try { return JSON.parse(localStorage.getItem('cinebase.serverHealth') || '{}') || {}; } catch { return {}; } };
  let servers = [];
  function paintServers() {
    if (!box || !T) return;
    const mine = local();
    const groups = new Map(T.TIERS.map(t => [t.key, []]));
    for (const s of servers) groups.get(s.tier)?.push(s);
    box.replaceChildren();
    for (const t of T.TIERS) {
      const list = groups.get(t.key);
      if (!list.length) continue;
      const group = el('div', 'srv-group');
      const head = el('h3', 'srv-head');
      head.append(el('i', `srv-dot srv-${t.key}`), el('span', null, t.label), el('small', null, String(list.length)));
      group.append(head);
      for (const s of list) {
        const row = el('div', 'srv-row');
        const name = el('span', 'srv-name');
        name.append(el('b', null, s.name), el('small', null, s.id));
        const facts = [];
        if (s.samples) facts.push(`${s.successRate}% of ${s.samples}`);
        if (s.ewmaLatencyMs) facts.push(`${(s.ewmaLatencyMs / 1000).toFixed(1)}s to start`);
        const here = mine[s.id] && T.classify(s.id, T.faded(mine[s.id]));
        if (here?.samples) facts.push(`here: ${here.successRate}% of ${here.samples}`);
        const info = el('span', 'srv-info');
        info.append(el('span', 'srv-reason', s.reason), el('small', null, facts.join(' · ')));
        row.append(name, info);
        if (isAdmin) {
          const pin = el('select', 'srv-pin');
          pin.setAttribute('aria-label', `Tier for ${s.name}`);
          for (const [v, label] of [['auto', 'Auto'], ...T.TIERS.map(x => [x.key, x.label])]) {
            const o = el('option', null, label);
            o.value = v;
            o.selected = s.override ? v === s.tier : v === 'auto';
            pin.append(o);
          }
          pin.addEventListener('change', async () => {
            pin.disabled = true;
            const r = await fetch('/api/admin/providers/tier', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: s.id, tier: pin.value }) }).catch(() => null);
            window.cb?.toast?.(r?.ok ? `${s.name}: ${pin.options[pin.selectedIndex].text}` : 'Could not save the tier');
            await loadServers();
          });
          row.append(pin);
        }
        group.append(row);
      }
      box.append(group);
    }
  }
  async function loadServers() {
    if (!box) return;
    try {
      const r = await fetch('/api/providers/tiers', { headers: { Accept: 'application/json' } });
      if (!r.ok) throw new Error(r.status);
      servers = (await r.json()).servers || [];
      paintServers();
    } catch {
      box.replaceChildren(el('p', 'srv-note', 'The server list could not be loaded. Try again later.'));
    }
  }
  loadServers();
  document.getElementById('srv-reset-local')?.addEventListener('click', () => {
    try { localStorage.removeItem('cinebase.serverHealth'); } catch {}
    paintServers();
    window.cb?.toast?.('This device\'s server results were forgotten');
  });
  document.getElementById('srv-reset-all')?.addEventListener('click', async () => {
    if (!confirm('Forget every viewer\'s reports for all servers? Tiers you pinned stay.')) return;
    const r = await fetch('/api/admin/providers/reset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).catch(() => null);
    window.cb?.toast?.(r?.ok ? 'Everyone\'s reports were forgotten' : 'Could not reset');
    loadServers();
  });

  // ---------- Reset this device ----------
  const dialog = document.getElementById('prefs-reset-dialog');
  document.getElementById('prefs-reset')?.addEventListener('click', () => dialog?.showModal());
  dialog?.addEventListener('close', () => {
    if (dialog.returnValue !== 'reset') return;
    P.reset();
    location.reload(); // the theme, sign-in look and Christmas switches belong to cinejoy.js and boot.js
  });

  P.onChange(() => paint());
  paint();
})();
