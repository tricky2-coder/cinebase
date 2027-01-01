// Title page, player page, lists (Discover) and Continue Watching editing.
(() => {
  const $ = (s, root = document) => root.querySelector(s);
  const $$ = (s, root = document) => [...root.querySelectorAll(s)];
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const read = key => { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; } };
  const write = (key, v) => { try { localStorage.setItem(key, JSON.stringify(v)); } catch {} };
  const { toast = () => {}, closeDrops = () => {}, setAmbientFrom } = window.cb || {};
  function showPlayedDetails() {
    const meta = $('.t-meta[data-viewer]');
    if (!meta) return;
    try {
      const data = JSON.parse(sessionStorage.getItem('cinebase.played.' + meta.dataset.viewer + ':' + location.pathname));
      if (!data?.height) return;
      const describe = code => {
        try { return new Intl.DisplayNames(['en'], { type: 'language' }).of(code); } catch { return code; }
      };
      const parts = [data.height >= 2160 ? '4K' : data.height + 'p'];
      if (data.audio) parts.push(describe(data.audio) + ' audio');
      if (data.caption) parts.push(data.caption === 'on' ? 'Captions' : describe(data.caption) + ' captions');
      let badge = $('[data-played]', meta);
      if (!badge) { badge = el('span'); badge.dataset.played = ''; meta.append(badge); }
      badge.textContent = 'Played this session · ' + parts.join(' · ');
    } catch {}
  }
  showPlayedDetails();
  window.addEventListener('pageshow', showPlayedDetails);
  // Icons are drawn on the server; scripts copy them from a button that already has one, or use these few
  const ICON = {
    play: '<path d="M8 5.14v14l11-7-11-7z" fill="currentColor" stroke="none"/>', check: '<path d="M20 6 9 17l-5-5"/>', plus: '<path d="M12 5v14M5 12h14"/>',
    eye: '<path d="M2.5 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12z"/><circle cx="12" cy="12" r="3"/>', left: '<path d="m15 6-6 6 6 6"/>', close: '<path d="M18 6 6 18M6 6l12 12"/>'
  };
  const icon = (name, size = 18) => { const s = el('span', 'i'); s.innerHTML = `<svg class="ic" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[name]}</svg>`; return s.firstChild; };
  // JSON request; a refusal becomes an Error with the server's message
  async function send(method, url, body) {
    const r = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body && JSON.stringify(body) });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || 'Something went wrong. Please try again.');
    return data;
  }

  // ---------- Small windows ----------
  function openDialog(title, cls = '') {
    const d = el('dialog', `cb-dialog ${cls}`), head = el('div', 'cb-dialog-head'), x = el('button', 'w-btn');
    x.type = 'button'; x.setAttribute('aria-label', 'Close'); x.append(icon('close', 20));
    x.onclick = () => d.close();
    head.append(el('h2', null, title), x);
    const body = el('div', 'cb-dialog-body');
    d.append(head, body);
    d.setAttribute('aria-label', title);
    d.addEventListener('close', () => d.remove());
    d.addEventListener('click', e => { if (e.target === d) d.close(); }); // the area around it
    document.body.append(d);
    d.showModal();
    return { d, body, head };
  }
  // Second click within a few seconds does it
  function twoStep(btn, question, run) {
    const label = btn.querySelector('span') || btn, name = label.textContent;
    if (btn.dataset.sure) { delete btn.dataset.sure; label.textContent = name === question ? btn.dataset.name : name; return run(); }
    btn.dataset.sure = '1'; btn.dataset.name = name;
    label.textContent = question;
    setTimeout(() => { if (btn.dataset.sure) { delete btn.dataset.sure; label.textContent = btn.dataset.name; } }, 4000);
  }
  // Search for a title and pick it. onPick(title, done) gets the /suggest entry.
  function pickTitle(heading, onPick) {
    const { d, body, head } = openDialog(heading, 'cb-pick');
    const box = el('input', 'cb-input');
    Object.assign(box, { type: 'search', placeholder: 'Search movies, shows and anime', autocomplete: 'off', maxLength: 100 });
    box.setAttribute('aria-label', 'Search titles');
    const out = el('div', 'cb-results'), hint = el('p', 'cb-hint', 'Type a name to find it.');
    out.setAttribute('aria-live', 'polite');
    out.append(hint);
    body.append(box, out);
    box.focus();
    let timer, turn = 0;
    const find = async () => {
      const q = box.value.trim(), t = ++turn;
      if (q.length < 2) { hint.textContent = 'Type a name to find it.'; return out.replaceChildren(hint); }
      let list = null;
      try { const r = await fetch(`/suggest?q=${encodeURIComponent(q)}`); if (r.ok) list = await r.json(); } catch {}
      if (t !== turn) return;
      hint.textContent = list ? `Nothing found for “${q}”.` : 'The search did not work. Please try again.';
      out.replaceChildren(...(list?.length ? list.map(i => {
        const b = el('button', 'cb-result'), pic = el('span', 'cb-pic'), info = el('span');
        b.type = 'button';
        if (i.poster) { const img = el('img'); img.src = i.poster; img.alt = ''; img.loading = 'lazy'; pic.append(img); }
        info.append(el('b', null, i.title), el('small', null, [i.type === 'Series' ? 'Show' : i.type, i.year, i.rating ? `★ ${Number(i.rating).toFixed(1)}` : ''].filter(Boolean).join(' · ')));
        b.append(pic, info, icon('plus', 20));
        b.onclick = () => onPick(i, { d, body, head, button: b, back: () => { body.replaceChildren(box, out); box.focus(); } });
        return b;
      }) : [hint]));
    };
    box.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(find, 250); });
    return d;
  }
  window.cb = Object.assign(window.cb || { toast }, { el, icon, send, openDialog, pickTitle, twoStep }); // for party.js

  // ---------- Title page ----------
  // Links from before the player had its own page
  if (location.hash === '#watch' && /^\/(m|tv|a|t)\/\d+$/.test(location.pathname)) location.replace(`/watch${location.pathname}`);

  const hero = $('.t-hero');
  if (hero) {
    setAmbientFrom?.(hero);
    addEventListener('pageshow', e => { if (e.persisted) location.reload(); }); // back from the player: new progress
    const syn = $('#t-syn'), more = $('#t-more');
    if (syn) {
      const fit = () => { if (more.getAttribute('aria-expanded') === 'false') more.hidden = syn.scrollHeight <= syn.clientHeight + 2; };
      more.onclick = () => { const open = syn.classList.toggle('is-open'); more.setAttribute('aria-expanded', open); more.textContent = open ? 'Read less' : 'Read more'; };
      fit(); addEventListener('resize', fit); document.fonts?.ready.then(fit);
    }
    $('#t-lists-btn')?.addEventListener('click', loadListsMenu);
    // Start over: the player goes on from the place this browser saved, so save "the beginning" there first
    const restart = $('[data-restart]');
    if (restart) {
      restart.hidden = false;
      restart.addEventListener('click', () => write(restart.dataset.restart, { t: 0, d: Number(restart.dataset.d) || 0 }));
    }
    // Air dates in the visitor's own time zone, with how long until then
    $$('time[data-airs], time[data-air-date]', hero).forEach(t => { t.textContent = airLabel(t.dataset.airs ? t.dataset.airs * 1000 : t.dataset.airDate, Boolean(t.dataset.airs)); });
  }

  // "Fri 3 Jan, 17:30 · in 3 days" (with a time only when the source has one)
  function airLabel(when, withTime) {
    const at = typeof when === 'number' ? new Date(when) : new Date(`${when}T00:00:00`);
    if (Number.isNaN(at.getTime())) return '';
    const day = at.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', ...(at.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) });
    const clock = withTime ? `, ${at.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}` : '';
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const then = new Date(at); then.setHours(0, 0, 0, 0);
    const days = Math.round((then - today) / 86400000);
    const rel = days === 0 ? 'today' : days === 1 ? 'tomorrow' : days > 1 && days < 60 ? `in ${days} days` : '';
    return `${day}${clock}${rel ? ` · ${rel}` : ''}`;
  }
  const hours = m => (m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}` : `${m}m`);

  // "Add to a list": the profile's lists, ticked when the title is in them, and a box to start a new one
  async function loadListsMenu() {
    const menu = $('#t-lists'), t = $('[data-cj-add-list]').dataset;
    const item = { media_type: t.mediaType, media_id: t.mediaId, title: t.title, poster_url: t.poster, href: t.href, year: t.year, rating: t.rating };
    const say = text => menu.replaceChildren(el('span', 't-lists-msg', text));
    let lists;
    try { lists = (await send('GET', `/api/lists?type=${item.media_type}&id=${item.media_id}`)).lists; }
    catch (e) { return say(e.message); }
    const row = l => {
      const b = el('button', 'drop-opt');
      b.type = 'button'; b.setAttribute('role', 'menuitemcheckbox'); b.setAttribute('aria-checked', l.has);
      b.append(el('span', null, l.name), icon('check', 16));
      b.onclick = async () => {
        b.disabled = true;
        try {
          await (l.has ? send('DELETE', `/api/lists/${l.id}/items/${item.media_type}/${item.media_id}`) : send('POST', `/api/lists/${l.id}/items`, item));
          l.has = !l.has;
          b.setAttribute('aria-checked', l.has);
          toast(l.has ? `Added to ${l.name}` : `Removed from ${l.name}`);
        } catch (e) { toast(e.message); }
        b.disabled = false;
      };
      return b;
    };
    const form = el('form', 't-newlist'), name = el('input', 'cb-input'), ok = el('button', 'w-btn');
    Object.assign(name, { placeholder: 'New list', maxLength: 60, required: true });
    name.setAttribute('aria-label', 'Name of the new list');
    ok.setAttribute('aria-label', 'Make this list'); ok.append(icon('plus', 20));
    form.append(name, ok);
    form.onsubmit = async e => {
      e.preventDefault();
      ok.disabled = true;
      try {
        const { id } = await send('POST', '/api/lists', { name: name.value, item });
        form.before(row({ id, name: name.value.trim(), has: true }));
        toast(`Added to ${name.value.trim()}`);
        name.value = '';
      } catch (err) { toast(err.message); }
      ok.disabled = false;
    };
    menu.replaceChildren(el('span', 't-lists-msg', lists.length ? 'Add to a list' : 'Make your first list'), ...lists.map(row), form);
  }

  // ---------- Episodes on the title page ----------
  const epBox = $('#episodes');
  if (epBox) {
    const d = JSON.parse(epBox.dataset.eps);
    const track = $('#e-track'), find = $('#e-find'), sortBtn = $('#e-sort'), seenBtn = $('#e-seen'), allBtn = $('#e-all');
    const spoilBtn = $('#e-spoil'), sum = $('#e-sum');
    const cache = d.list ? { [d.season]: d.list } : {};
    const seen = new Set(read(d.watched) || []);
    const seasonOf = n => d.seasons.find(s => s.n === n);
    const idOf = (s, e) => (d.anime ? `${e}` : `${s}.${e}`);
    const plainAnime = d.watch.startsWith('/watch/a/');
    const fmt = v => new Date(`${v}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
    let season = d.season, newest = false, all = false, shown = [], turn = 0, searching = false, current = [];
    // Spoiler protection: one choice per profile (d.spoilers is that profile's key)
    let guarded = Boolean(d.spoilers && read(d.spoilers));

    async function episodes(n) {
      if (!cache[n] && d.epBase) {
        try { const r = await fetch(d.epBase + n); if (r.ok) cache[n] = await r.json(); } catch {}
      }
      // Without details there is still something to click
      const s = seasonOf(n);
      const list = cache[n]?.length ? cache[n] : Array.from({ length: s.episodes || 10 }, (_, i) => ({ n: (s.start || 1) + i, name: `Episode ${(s.start || 1) + i}` }));
      // AniList lists aired episodes only; the next one, with its air time, ends the last tab when it fits there
      const nx = d.anime && d.next;
      if (nx && nx.e === (s.start || 1) + list.length && list.length < 100 && !list.some(ep => ep.n === nx.e)) {
        return [...list, { n: nx.e, name: `Episode ${nx.e}`, aired: false, air_at: nx.at, air_date: nx.date }];
      }
      return list;
    }

    // A spoiler is an episode this profile hasn't seen, other than the one it would play next
    const isAhead = (s, ep) => !seen.has(idOf(s, ep.n)) && !(d.at && d.at.e === ep.n && (d.anime || d.at.s === s)) &&
      !(!d.at && s === d.seasons[0].n && ep.n === (d.seasons[0].start || 1));
    const guard = (card, s, ep) => {
      const on = guarded && isAhead(s, ep);
      card.classList.toggle('is-spoiler', on);
      const p = $('p', card);
      if (p) p.textContent = on ? 'Description hidden to avoid spoilers' : card._text;
    };

    const markCard = (card, on) => {
      card.classList.toggle('is-seen', on);
      if (card._ep) guard(card, card._s, card._ep);
      const b = $('.e-eye', card);
      if (!b) return;
      b.setAttribute('aria-pressed', on);
      b.title = on ? 'Watched' : 'Mark as watched';
      b.replaceChildren(icon(on ? 'check' : 'eye', 17));
    };
    function card(s, ep, withSeason) {
      const out = ep.aired === false, box = el('div', 'e-card'), id = idOf(s, ep.n);
      const a = el(out ? 'div' : 'a', 'e-link'), pic = el('span', 'e-pic');
      if (!out) a.href = `${d.watch}/${plainAnime ? '' : `${s}/`}${ep.n}`;
      const img = el('img');
      img.alt = ''; img.loading = 'lazy'; img.decoding = 'async';
      // No picture of its own: a different part of the title's artwork for every episode
      const fallback = () => {
        img.onerror = () => img.remove();
        if (!d.art) return img.remove();
        pic.classList.add('no-still');
        img.style.objectPosition = img.style.transformOrigin = `${ep.n * 37 % 101}% ${ep.n * 61 % 101}%`;
        img.src = d.art;
      };
      if (ep.still) { img.onerror = fallback; img.src = ep.still; } else fallback();
      pic.append(img, el('span', 'e-chip e-num', withSeason && !d.anime ? `S${s} E${ep.n}` : `E${ep.n}`));
      if (out) pic.append(el('span', 'e-chip e-time', ep.air_at ? `Airs ${airLabel(ep.air_at * 1000, true)}` : ep.air_date ? `Airs ${airLabel(ep.air_date)}` : 'Date not announced'));
      else if (ep.runtime) pic.append(el('span', 'e-chip e-time', `${ep.runtime}m`));
      const now = d.at && d.at.e === ep.n && (d.anime || d.at.s === s);
      const pos = (now && d.at.t ? d.at : null) || read(`cinebase.pos.${d.key}.${s}.${ep.n}`);
      if (pos?.d > 0 && pos.t > 30 && !seen.has(id)) {
        const bar = el('span', 'e-bar'), fill = el('i');
        fill.style.width = `${Math.min(100, Math.max(4, pos.t / pos.d * 100))}%`;
        bar.append(fill); pic.append(bar);
      }
      if (!out) { const p = el('span', 'e-play'); p.append(icon('play', 26)); pic.append(p); }
      a.append(pic, el('b', null, ep.name || `Episode ${ep.n}`));
      box._text = ep.overview || (ep.air_date && !out ? fmt(ep.air_date) : out ? 'Not out yet: it can be played once it has aired.' : '');
      a.append(el('p', null, box._text));
      if (out) a.setAttribute('aria-label', `Episode ${ep.n}, not out yet`);
      box.append(a);
      box.classList.toggle('is-now', Boolean(now));
      box.classList.toggle('is-out', out);
      Object.assign(box, { _s: s, _ep: ep });
      guard(box, s, ep);
      if (!out) {
        const eye = el('button', 'e-eye');
        eye.type = 'button'; eye.setAttribute('aria-label', `Watched: episode ${ep.n}`);
        eye.onclick = () => { const on = !seen.has(id); seen[on ? 'add' : 'delete'](id); save(); markCard(box, on); syncSeen(); };
        box.append(eye);
        markCard(box, seen.has(id));
      }
      box._id = out ? null : id;
      return box;
    }
    const save = () => write(d.watched, [...seen]);
    const syncSeen = () => {
      const cards = shown.filter(c => c._id);
      seenBtn.hidden = !cards.length;
      seenBtn.lastElementChild.textContent = cards.every(c => seen.has(c._id)) ? 'Mark not watched' : 'Mark watched';
      summarize();
    };
    // "4 of 10 watched · 3h 20m left", and roughly how long the rest of the series takes. Runtimes TMDB doesn't
    // have are filled in with the usual episode length and the time is then marked "about"; with neither, no time.
    function summarize() {
      if (!sum) return;
      const list = current;
      // Only real episode lists: without TMDB a library series has a made-up list of ten to click on
      if (searching || !list.length || !(cache[season]?.length || seasonOf(season)?.episodes)) { sum.hidden = true; return; }
      const aired = list.filter(ep => ep.aired !== false);
      const done = aired.filter(ep => seen.has(idOf(season, ep.n)));
      let mins = 0, guessed = false, unknown = false;
      for (const ep of aired) {
        if (seen.has(idOf(season, ep.n))) continue;
        const m = ep.runtime || d.runtime;
        if (!m) { unknown = true; continue; }
        if (!ep.runtime) guessed = true;
        const pos = read(`cinebase.pos.${d.key}.${season}.${ep.n}`) || (d.at && d.at.e === ep.n && (d.anime || d.at.s === season) ? d.at : null);
        mins += pos?.d > 0 && pos.t > 30 ? Math.max(1, m - Math.round(pos.t / 60)) : m;
      }
      const s = seasonOf(season), name = d.anime ? (d.seasons.length > 1 ? `episodes ${s.name}` : 'this series') : 'this season';
      const bits = [`${done.length} of ${aired.length} watched`];
      if (aired.length && done.length === aired.length) bits[0] = `All ${aired.length} watched`;
      else if (mins && !unknown) bits.push(`${guessed ? 'about ' : ''}${hours(mins)} left in ${name}`);
      // The whole series: episodes not ticked, at the usual length
      const total = d.seasons.reduce((n, x) => n + (x.episodes || 0), 0);
      if (d.seasons.length > 1 && d.runtime && total > seen.size) bits.push(`about ${hours((total - seen.size) * d.runtime)} left in the series`);
      sum.replaceChildren();
      const bar = el('span', 'e-sum-bar'), fill = el('i');
      fill.style.width = `${aired.length ? Math.round(done.length / aired.length * 100) : 0}%`;
      bar.append(fill);
      bar.setAttribute('role', 'img');
      bar.setAttribute('aria-label', `${aired.length ? Math.round(done.length / aired.length * 100) : 0}% of ${d.anime ? 'these episodes' : 'this season'} watched`);
      sum.append(bar, el('span', null, bits.join(' · ')));
      sum.hidden = false;
    }
    if (spoilBtn) {
      const paintSpoil = () => { spoilBtn.setAttribute('aria-pressed', String(guarded)); spoilBtn.classList.toggle('on', guarded); };
      paintSpoil();
      spoilBtn.onclick = () => {
        guarded = !guarded;
        write(d.spoilers, guarded);
        paintSpoil();
        shown.forEach(c => c._ep && guard(c, c._s, c._ep));
        toast(guarded ? 'Spoilers hidden for episodes you haven’t watched' : 'Spoilers shown');
      };
    }
    const paint = (cards, message) => {
      shown = cards;
      track.replaceChildren(...(cards.length ? cards : [el('p', 'empty-s', message)]));
      allBtn.hidden = cards.length < 5;
      track.classList.toggle('is-grid', all);
      track.scrollLeft = 0;
      syncSeen();
      window.cbSyncRows?.(epBox);
    };
    async function show(n, keepPlace) {
      season = n;
      const t = ++turn;
      if (!cache[n] && d.epBase) track.classList.add('is-loading');
      const list = await episodes(n);
      if (t !== turn) return;
      track.classList.remove('is-loading');
      searching = false; current = list;
      $$('.drop-opt[data-season]', epBox).forEach(o => {
        const on = +o.dataset.season === n;
        o.setAttribute('aria-selected', on);
        if (on) $('[data-drop-label]', epBox).textContent = $('span', o).textContent;
      });
      paint((newest ? [...list].reverse() : list).map(ep => card(n, ep)));
      const now = keepPlace && $('.is-now', track); // this row only; the page stays where it is
      if (now && !all) track.scrollLeft = now.offsetLeft - track.firstElementChild.offsetLeft;
    }
    async function search(q) {
      const t = ++turn, num = q.match(/^(?:s(\d+)\s*)?e?(?:p(?:isode)?\s*)?(\d+)$/i), hits = [];
      track.classList.add('is-loading');
      const wanted = num && d.anime ? d.seasons.filter(s => +num[2] >= s.start && +num[2] < s.start + s.episodes) : d.seasons;
      for (let i = 0; i < wanted.length && t === turn; i += 4) { // a few seasons at a time
        const part = wanted.slice(i, i + 4), lists = await Promise.all(part.map(s => episodes(s.n)));
        part.forEach((s, k) => lists[k].forEach(ep => {
          if (num ? ep.n === +num[2] && (!num[1] || s.n === +num[1]) : `${ep.name} ${ep.overview || ''}`.toLowerCase().includes(q)) hits.push([s.n, ep]);
        }));
      }
      if (t !== turn) return;
      track.classList.remove('is-loading');
      searching = true;
      paint(hits.slice(0, 60).map(([s, ep]) => card(s, ep, true)), `No episode matches “${q}”.`);
    }

    $$('.drop-opt[data-season]', epBox).forEach(o => { o.onclick = () => { closeDrops(); find.value = ''; show(+o.dataset.season); }; });
    let timer;
    find.oninput = () => { clearTimeout(timer); timer = setTimeout(() => { const q = find.value.trim().toLowerCase(); if (q) search(q); else show(season, true); }, 220); };
    sortBtn.onclick = () => {
      newest = !newest;
      sortBtn.lastElementChild.textContent = newest ? 'Newest' : 'Oldest';
      find.value = '';
      show(d.anime ? (newest ? d.seasons.at(-1) : d.seasons[0]).n : season); // anime ranges are one long season
    };
    allBtn.onclick = () => {
      all = !all;
      allBtn.setAttribute('aria-pressed', all);
      allBtn.classList.toggle('on', all);
      track.classList.toggle('is-grid', all);
      window.cbSyncRows?.(epBox);
    };
    seenBtn.onclick = () => {
      const cards = shown.filter(c => c._id), on = !cards.every(c => seen.has(c._id));
      cards.forEach(c => { seen[on ? 'add' : 'delete'](c._id); markCard(c, on); });
      save(); syncSeen();
    };
    show(season, true);
  }

  // ---------- Player page ----------
  const stage = $('#watch');
  if (stage) {
    // Back to the title page without leaving the player behind in the browser's history
    $('.w-back', stage).addEventListener('click', e => {
      if (e.ctrlKey || e.metaKey || e.shiftKey) return;
      e.preventDefault();
      const to = e.currentTarget.href;
      if (document.referrer.split(/[?#]/)[0] === to && history.length > 1) history.back(); else location.replace(to);
    });
    const panel = $('#w-eps'), btn = $('#w-eps-btn');
    if (panel) {
      const below = matchMedia('(max-width: 860px) and (orientation: portrait)'); // phones: the list sits under the player
      const set = open => {
        panel.classList.toggle('is-open', open);
        btn.setAttribute('aria-expanded', open);
        panel.inert = !open && !below.matches;
      };
      btn.onclick = () => { set(!panel.classList.contains('is-open')); if (panel.classList.contains('is-open')) $('.ep-card.on', panel)?.focus({ preventScroll: true }); };
      $('#w-eps-close').onclick = () => { set(false); btn.focus(); };
      $('#ep-list').addEventListener('click', e => { if (e.target.closest('.ep-card')) set(false); });
      addEventListener('keydown', e => { if (e.key === 'Escape' && panel.classList.contains('is-open')) { set(false); btn.focus(); } });
      addEventListener('blur', () => { if (document.activeElement?.tagName === 'IFRAME') set(false); }); // a click in the video
      below.addEventListener('change', () => set(false));
      set(false);
    }
    const ads = $('#toggle-show-ads'), adsBtn = $('#w-ads');
    if (ads && adsBtn) {
      const sync = () => adsBtn.setAttribute('aria-checked', ads.checked);
      adsBtn.onclick = () => ads.click();
      stage.addEventListener('click', () => setTimeout(sync));
      sync();
    }
    $$('.w-menu .drop-opt:not([role="menuitemcheckbox"])').forEach(b => b.addEventListener('click', () => closeDrops()));
  }

  // ---------- Continue Watching ----------
  const cw = $('[data-cw]');
  if (cw && $('.cw-tools', cw)) {
    const list = $('[data-cw-list]', cw), isRow = cw.matches('section');
    let editing = false, bar = null, barTimer;
    const editBtn = $('[data-cw-do="edit"]', cw);
    const refresh = async () => {
      const r = await fetch('/history?partial=1');
      if (!r.ok) throw new Error('Could not load the list. Please reload the page.');
      list.innerHTML = await r.text();
      sync();
    };
    const sync = () => {
      const none = !$('.cw-item', list);
      if (none && editing) setEditing(false);
      editBtn.hidden = none;
      if (isRow) cw.hidden = none; // the row on Home goes away with its last title
      window.cbSyncRows?.(cw);
    };
    function setEditing(on) {
      editing = on;
      cw.classList.toggle('is-editing', on);
      editBtn.setAttribute('aria-pressed', on);
      editBtn.classList.toggle('on', on);
      editBtn.lastElementChild.textContent = on ? 'Done' : 'Edit';
      // While editing a click on a card must not start it
      $$('.card-p', list).forEach(a => { a.tabIndex = on ? -1 : 0; });
    }
    function offerUndo(text, items) {
      bar?.remove();
      bar = el('div', 'cb-undo');
      bar.setAttribute('role', 'status');
      const b = el('button', null, 'Undo');
      b.type = 'button';
      b.onclick = async () => {
        bar.remove();
        try {
          for (let i = 0; i < items.length; i += 100) await send('POST', '/api/history/restore', { items: items.slice(i, i + 100) });
          await refresh();
          if (editing) setEditing(true);
        } catch (e) { toast(e.message); }
      };
      bar.append(el('span', null, text), b);
      document.body.append(bar);
      clearTimeout(barTimer);
      const mine = bar;
      barTimer = setTimeout(() => mine.remove(), 9000);
    }
    list.addEventListener('click', async e => {
      const x = e.target.closest('.cw-x');
      if (!x) { if (editing && e.target.closest('.card-p')) e.preventDefault(); return; }
      const item = x.closest('.cw-item'), next = item.nextElementSibling || item.previousElementSibling;
      x.disabled = true;
      try {
        const { removed } = await send('DELETE', `/api/history?href=${encodeURIComponent(x.dataset.href)}`);
        item.remove();
        $('.cw-x', next || document.createElement('i'))?.focus({ preventScroll: true });
        sync();
        offerUndo(`Removed ${removed[0]?.title || 'the title'}`, removed);
      } catch (err) { toast(err.message); x.disabled = false; }
    });
    addEventListener('keydown', e => { if (e.key === 'Escape' && editing && !$('dialog[open]')) { setEditing(false); editBtn.focus(); } });

    // Adding a title: a film goes in at once, a series asks for the episode first
    async function put(i, season, episode, d) {
      try {
        const { stored } = await send('POST', '/api/history', { media_type: i.media_type, media_id: i.media_id, title: i.title, poster_url: i.poster_url, href: i.href, season, episode, progress_seconds: 0, duration_seconds: 0 });
        d.close();
        // Private viewing (Settings → Profile & privacy) accepts the request but saves nothing
        if (stored === false) return toast(`Private viewing is on, so ${i.title} was not added`);
        await refresh();
        if (editing) setEditing(true);
        toast(`Added ${i.title}`);
      } catch (e) { toast(e.message); }
    }
    async function pickEpisode(i, { d, body, button, back }) {
      button.disabled = true;
      const [, kind, id] = i.href.match(/^\/(\w+)\/(\d+)/);
      let seasons = [];
      try { seasons = await (await fetch(`/api/seasons/${kind}/${id}`)).json(); } catch {}
      button.disabled = false;
      if (!seasons.length) return put(i, 1, 1, d);
      const form = el('form', 'cb-ep'), field = (name, input) => { const l = el('label', null, name); l.append(input); return l; };
      const sel = el('select', 'cb-input'), ep = el('select', 'cb-input');
      sel.append(...seasons.map(s => new Option(kind === 'a' ? `Episodes ${s.name === 'Episodes' ? '' : s.name}`.trim() : s.name, s.n)));
      const fill = () => {
        const s = seasons.find(x => x.n === +sel.value), from = s.start || 1;
        ep.replaceChildren(...Array.from({ length: s.episodes || 24 }, (_, n) => new Option(`Episode ${from + n}`, from + n)));
      };
      sel.onchange = fill; fill();
      const cancel = el('button', 'pill', 'Back'), ok = el('button', 'pill on', 'Add');
      cancel.type = 'button'; cancel.onclick = back;
      const acts = el('div', 'cb-acts');
      acts.append(cancel, ok);
      form.append(el('p', 'cb-hint', `Where are you in ${i.title}?`));
      if (seasons.length > 1) form.append(field(kind === 'a' ? 'Part' : 'Season', sel));
      form.append(field('Episode', ep), acts);
      form.onsubmit = e => { e.preventDefault(); ok.disabled = true; put(i, +sel.value, +ep.value, d).finally(() => { ok.disabled = false; }); };
      body.replaceChildren(form);
      ep.focus();
    }
    cw.addEventListener('click', e => {
      const b = e.target.closest('[data-cw-do]');
      if (!b) return;
      const what = b.dataset.cwDo;
      if (what === 'edit') setEditing(!editing);
      if (what === 'add') pickTitle('Add to Continue Watching', (i, ui) => (i.type === 'Movie' || i.type === 'Anime Movie' ? put(i, null, null, ui.d) : pickEpisode(i, ui)));
      if (what === 'clear') twoStep(b, 'Remove everything?', async () => {
        try {
          const { removed } = await send('DELETE', '/api/history?all=1');
          list.replaceChildren();
          sync();
          offerUndo(`Removed ${removed.length} title${removed.length === 1 ? '' : 's'}`, removed);
        } catch (err) { toast(err.message); }
      });
    });
    sync();
  }

  // ---------- Discover: all lists ----------
  // Cards of lists that still have to be put together load in small groups as they come into view
  function watchLoads(root) {
    const queue = new Set();
    let busy = 0, timer;
    const run = async () => {
      if (busy >= 2 || !queue.size) return;
      const group = [...queue].slice(0, 6);
      group.forEach(c => queue.delete(c));
      busy++;
      try {
        const r = await fetch(`/lists/cards?ids=${group.map(c => c.dataset.id).join(',')}`), box = el('div');
        if (r.ok) box.innerHTML = await r.text();
        // A list with nothing in it (or one that failed) goes away, unless it already had a card
        group.forEach(c => { const fresh = r.ok && $(`[data-id="${c.dataset.id}"]`, box); if (fresh) c.replaceWith(fresh); else if (!$('.l-count', c)) c.remove(); });
      } catch {}
      busy--;
      run();
    };
    const io = new IntersectionObserver(seen => {
      seen.forEach(e => { if (e.isIntersecting) { io.unobserve(e.target); queue.add(e.target); } });
      clearTimeout(timer);
      timer = setTimeout(() => { run(); run(); }, 60);
    }, { rootMargin: '500px' });
    $$('[data-load]', root).forEach(c => io.observe(c));
  }

  const discover = $('#lists');
  if (discover) {
    const grid = $('#l-grid'), box = $('#l-find'), tabs = $('.l-tabs'), ind = $('.l-ind');
    let tab = discover.dataset.tab, sort = $('[data-sort][aria-selected="true"]').dataset.sort, turn = 0, timer;
    const moveInd = () => {
      const on = $('a[aria-current]', tabs);
      ind.hidden = !on;
      if (on) { ind.style.width = `${on.offsetWidth}px`; ind.style.translate = `${on.offsetLeft}px`; }
    };
    async function load() {
      const q = box.value.trim(), t = ++turn, qs = new URLSearchParams({ ...(q ? { q } : { tab }), ...(sort !== 'newest' && { sort }) });
      history.replaceState(null, '', `/lists?${qs}`);
      $$('a', tabs).forEach(a => { if (!q && a.dataset.tab === tab) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); });
      moveInd();
      grid.classList.add('is-loading');
      try {
        const r = await fetch(`/lists?${qs}&partial=1`), html = await r.text();
        if (t !== turn) return;
        if (!r.ok) throw new Error();
        grid.innerHTML = html;
        watchLoads(grid);
      } catch { if (t === turn) toast('Could not load the lists. Please try again.'); }
      if (t === turn) grid.classList.remove('is-loading');
    }
    tabs.addEventListener('click', e => {
      const a = e.target.closest('a');
      if (!a || e.ctrlKey || e.metaKey || e.shiftKey) return;
      e.preventDefault();
      tab = a.dataset.tab; box.value = '';
      load();
      tabs.scrollTo({ left: a.offsetLeft - tabs.clientWidth / 2 + a.offsetWidth / 2, behavior: 'smooth' });
    });
    box.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(load, 280); });
    $$('[data-sort]', discover).forEach(o => {
      o.onclick = () => {
        sort = o.dataset.sort;
        $$('[data-sort]', discover).forEach(x => x.setAttribute('aria-selected', x === o));
        $('[data-drop-label]', discover).textContent = $('span', o).textContent;
        closeDrops(); load();
      };
    });
    $('#l-new')?.addEventListener('click', () => listForm('New list', {}, async v => { location.href = (await send('POST', '/api/lists', v)).href; }));
    addEventListener('resize', moveInd);
    ind.style.transition = 'none'; // no slide-in when the page opens
    moveInd();
    document.fonts?.ready.then(() => { moveInd(); ind.offsetWidth; ind.style.transition = ''; });
    const on = $('a[aria-current]', tabs);
    if (on) tabs.scrollLeft = on.offsetLeft - tabs.clientWidth / 2 + on.offsetWidth / 2;
    watchLoads(grid);
  }

  // Name, description and who can see it
  function listForm(heading, { name = '', description = '', isPublic = false }, save) {
    const { body } = openDialog(heading);
    const form = el('form', 'cb-form'), n = el('input', 'cb-input'), t = el('textarea', 'cb-input'), pub = el('input'), ok = el('button', 'pill on', 'Save'), err = el('p', 'cb-error');
    Object.assign(n, { value: name, maxLength: 60, required: true, placeholder: 'For a rainy Sunday' });
    Object.assign(t, { value: description, maxLength: 300, rows: 3 });
    pub.type = 'checkbox'; pub.checked = isPublic;
    const wrap = (label, input) => { const l = el('label', null, label); l.append(input); return l; };
    const toggle = el('label', 'cb-check'), words = el('span', null, 'Public'), acts = el('div', 'cb-acts');
    words.append(el('small', null, 'Everyone on this site can see it, with your profile name.'));
    toggle.append(pub, el('i', 'w-switch'), words);
    err.setAttribute('role', 'alert');
    acts.append(ok);
    form.append(wrap('Name', n), wrap('Description', t), toggle, err, acts);
    form.onsubmit = async e => {
      e.preventDefault();
      ok.disabled = true;
      try { await save({ name: n.value, description: t.value, is_public: pub.checked }); }
      catch (x) { err.textContent = x.message; ok.disabled = false; }
    };
    body.append(form);
    n.focus();
  }

  // ---------- Discover: one list ----------
  const page = $('#list');
  if (page) {
    const { id, name, description } = page.dataset, grid = $('.l-items');
    const count = () => { const n = $$('.l-item', page).length; $('#l-total').textContent = n; if (!n) location.reload(); };
    const act = {
      save: async b => { b.disabled = true; try { location.href = (await send('POST', '/api/lists', { name, from: id })).href; } catch (e) { toast(e.message); b.disabled = false; } },
      add: () => {
        let added = false;
        const d = pickTitle(`Add to ${name}`, async (i, { button }) => {
          button.disabled = true;
          try { await send('POST', `/api/lists/${id}/items`, i); added = true; button.replaceChild(icon('check', 20), button.lastElementChild); toast(`Added ${i.title}`); }
          catch (e) { toast(e.message); button.disabled = false; }
        });
        d.addEventListener('close', () => { if (added) location.reload(); });
      },
      settings: () => listForm('Name and privacy', { name, description, isPublic: 'public' in page.dataset }, async v => { await send('PATCH', `/api/lists/${id}`, v); location.reload(); }),
      delete: b => twoStep(b, 'Delete it for good?', async () => { try { await send('DELETE', `/api/lists/${id}`); location.href = '/lists?tab=yours'; } catch (e) { toast(e.message); } }),
      edit: b => {
        const on = page.classList.toggle('is-editing');
        b.setAttribute('aria-pressed', on);
        b.classList.toggle('on', on);
        b.lastElementChild.textContent = on ? 'Done' : 'Edit titles';
        $$('.l-edit', page).forEach(x => { x.hidden = !on; });
      }
    };
    page.addEventListener('click', e => { const b = e.target.closest('[data-list-do]'); if (b) act[b.dataset.listDo](b); });
    let saving;
    const saveOrder = () => { // once the moving stops
      clearTimeout(saving);
      saving = setTimeout(() => send('PUT', `/api/lists/${id}/order`, { order: $$('.l-item', grid).map(i => +i.dataset.item) }).catch(e => toast(e.message)), 500);
    };
    grid?.addEventListener('click', async e => {
      if (!page.classList.contains('is-editing')) return;
      const item = e.target.closest('.l-item'), mv = e.target.closest('.l-mv');
      if (e.target.closest('.card-p')) e.preventDefault();
      if (mv) {
        const to = +mv.dataset.mv < 0 ? item.previousElementSibling : item.nextElementSibling;
        if (!to) return;
        to[+mv.dataset.mv < 0 ? 'before' : 'after'](item);
        mv.focus({ preventScroll: true });
        saveOrder();
      } else if (e.target.closest('.l-rm')) {
        try { await send('DELETE', `/api/lists/${id}/items/${item.dataset.type}/${item.dataset.media}`); item.remove(); count(); }
        catch (err) { toast(err.message); }
      }
    });
  }
})();
