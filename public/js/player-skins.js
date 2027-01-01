// The Netflix and Apple TV looks of our own player (Artplayer), beside the Original one (player.js, site.css).
// The look is html[data-player-style] (prefs.js sets it before the first paint). Switching never reloads the video:
// the elements made here exist for every look and player-skins.css shows those of the current one.
// The embedded servers (Vidy, P-Stream, …) keep their own controls; there only the bar above the video changes.
// player.js hands over each new player ('cb:art', with art.cbUI) and the episodes (window.cbEpisodes).
// Also here, for every look: keyboard shortcuts, the Up Next countdown and the in-player style switch.
(() => {
  const P = window.cbPrefs;
  const box = document.getElementById('player');
  if (!P || !box || !document.body.classList.contains('is-watch')) return;
  let cfg = {};
  try { cfg = JSON.parse(box.dataset.cfg || '{}'); } catch {}

  const STYLES = [['original', 'Original'], ['netflix', 'Netflix'], ['apple', 'Apple TV']];
  const styleName = v => (STYLES.find(s => s[0] === v) || STYLES[0])[1];
  const look = () => P.get('playerStyle');
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };
  const btn = (cls, label, html) => {
    const b = el('button', cls);
    b.type = 'button';
    b.setAttribute('aria-label', label);
    if (html) b.innerHTML = html;
    return b;
  };
  const icon = (d, fill = false) => `<svg viewBox="0 0 24 24" ${fill ? 'fill="currentColor"' : 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"'} aria-hidden="true">${d}</svg>`;
  const ICON = {
    flag: icon('<path d="M5 21V4h11l-1.8 4L16 12H5"/>'),
    next: icon('<path d="M5 5.5v13l10-6.5z" fill="currentColor"/><path d="M18.5 5v14" stroke-width="2.4"/>'),
    episodes: icon('<rect x="3" y="8" width="14" height="11" rx="1.6"/><path d="M7 4.5h12.4A1.6 1.6 0 0 1 21 6.1V15"/>'),
    talk: icon('<path d="M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-8.5L7 20.5V17H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z"/><path d="M7 9.5h4.5M13.5 9.5H17M7 12.8h7"/>'),
    speed: icon('<path d="M12 14l4.2-4.2"/><path d="M3.3 17a10 10 0 1 1 17.4 0"/>'),
    cc: icon('<rect x="2.75" y="4.75" width="18.5" height="14.5" rx="3.25"/><path d="M10.4 10.05a2.3 2.3 0 1 0 0 3.9M17.2 10.05a2.3 2.3 0 1 0 0 3.9"/>'),
    audio: icon('<path d="M4 10v4M8 7v10M12 4v16M16 8v8M20 11v2"/>'),
    dots: icon('<circle cx="5.5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="18.5" cy="12" r="1.7"/>', true),
    back: icon('<path d="m15 18-6-6 6-6"/>'),
    play: icon('<path d="M8 5.14v14l11-7z"/>', true),
    check: icon('<path d="M20 6 9 17l-5-5"/>'),
    server: icon('<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/>'),
    volume: icon('<path d="M11 5 6 9H3v6h3l5 4z" fill="currentColor" stroke-linejoin="round"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12"/>'),
    mute: icon('<path d="M11 5 6 9H3v6h3l5 4z" fill="currentColor" stroke-linejoin="round"/><path d="m16 9.5 5 5M21 9.5l-5 5"/>'),
    party: icon('<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><circle cx="17" cy="9" r="2.6"/><path d="M16 14.2a5 5 0 0 1 5.5 4.8"/>')
  };
  const clock = s => {
    s = Math.max(0, Math.floor(Number(s) || 0));
    const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`;
  };
  const posOf = (s, e) => {
    try { return JSON.parse(localStorage.getItem(`cinebase.pos.${cfg.key}${cfg.isSeries ? `.${s}.${e}` : ''}`) || 'null'); } catch { return null; }
  };
  const playedPct = (s, e) => { const p = posOf(s, e); return p?.d > 0 ? Math.min(100, Math.round(p.t / p.d * 100)) : 0; };
  const eps = () => window.cbEpisodes || null;
  const epLabel = () => {
    const E = eps();
    if (!E) return '';
    const { s, e } = E.state();
    const name = E.cached(s)?.find?.(x => x.n === e)?.name;
    const code = E.anime ? `E${e}` : `S${s}, E${e}`;
    return name && name !== `Episode ${e}` ? `${code} · ${name}` : code;
  };

  let art = null; // the player on screen
  const ui = () => art?.cbUI || null;
  const say = text => { if (art?.notice) art.notice.show = text; else window.cb?.toast?.(text); };

  // ---------- One pop-over at a time (Netflix and Apple TV menus) ----------
  let pop = null, popKind = '', popFrom = null, popTimer = 0;
  function closePop() {
    clearTimeout(popTimer);
    if (!pop) return;
    pop.hidden = true;
    pop.replaceChildren();
    popKind = '';
    popFrom?.setAttribute('aria-expanded', 'false');
    popFrom = null;
    art?.template?.$player?.classList.remove('cb-pop-open');
  }
  function openPop(kind, from, draw) {
    if (!art || !pop) return;
    if (popKind === kind) return closePop();
    closePop();
    ui()?.closePanel();
    popKind = kind;
    popFrom = from;
    from?.setAttribute('aria-expanded', 'true');
    pop.dataset.kind = kind;
    pop.hidden = false;
    art.template.$player.classList.add('cb-pop-open');
    art.controls.show = true;
    redraw(draw);
    place();
  }
  let drawPop = null;
  function redraw(draw = drawPop) {
    drawPop = draw;
    if (!pop || pop.hidden || !draw) return;
    const scroll = [...pop.querySelectorAll('.sk-scroll')].map(n => n.scrollTop);
    pop.replaceChildren();
    draw(pop);
    pop.querySelectorAll('.sk-scroll').forEach((n, i) => { n.scrollTop = scroll[i] || 0; });
  }
  // Above the button that opened it, kept inside the player; on phones player-skins.css makes it a bottom sheet
  function place() {
    if (!pop || !popFrom || pop.hidden) return;
    const pr = art.template.$player.getBoundingClientRect(), br = popFrom.getBoundingClientRect();
    const w = pop.offsetWidth;
    const centre = br.left + br.width / 2 - pr.left;
    pop.style.left = `${Math.round(Math.max(12, Math.min(pr.width - w - 12, centre - w / 2)))}px`;
  }
  const row = (label, { active = false, note = '', from = '', onClick, cls = '' } = {}) => {
    const b = el('button', `sk-row${active ? ' on' : ''}${cls ? ` ${cls}` : ''}`);
    b.type = 'button';
    b.setAttribute('role', 'menuitemradio');
    b.setAttribute('aria-checked', String(active));
    const tick = el('span', 'sk-tick');
    tick.innerHTML = active ? ICON.check : '';
    const text = el('span', 'sk-label', label);
    if (from) text.append(el('small', null, from));
    b.append(tick, text);
    if (note) b.append(el('span', 'sk-note', note));
    b.addEventListener('click', e => { e.stopPropagation(); onClick?.(); });
    return b;
  };
  const head = (title, onBack) => {
    const h = el('div', 'sk-head');
    if (onBack) {
      const b = btn('sk-back', 'Back', ICON.back);
      b.addEventListener('click', e => { e.stopPropagation(); onBack(); });
      h.append(b);
    }
    h.append(el('span', null, title));
    return h;
  };

  // ---------- The menus ----------
  // Subtitles: the language most people want first, then the rest; Off always at the top
  function subtitleList(compact = false) {
    const list = el('div', 'sk-scroll');
    const items = ui()?.subtitles() || [];
    const lead = items.filter((t, i) => i === 0 || t.active || /^en/.test(t.code || '') || /english/i.test(t.label));
    const rest = items.filter(t => !lead.includes(t));
    for (const [i, part] of [lead, rest].entries()) {
      if (i && part.length) list.append(el('hr', 'sk-rule'));
      for (const t of part) list.append(row(t.label, { active: t.active, from: compact ? '' : t.from, note: t.loading ? 'Loading…' : '', onClick: () => { ui().pickSubtitle(t.key); setTimeout(() => redraw(), 60); } }));
    }
    return list;
  }
  function audioList() {
    const list = el('div', 'sk-scroll');
    const items = ui()?.audio() || [];
    if (!items.length) list.append(el('p', 'sk-empty', 'One audio track'));
    for (const a of items) list.append(row(a.label, { active: a.active, note: a.note || '', onClick: () => { if (a.pick() !== false) setTimeout(() => redraw(), 60); } }));
    return list;
  }
  const subtitleTools = () => {
    const tools = el('div', 'sk-tools');
    const status = ui()?.onlineStatus();
    const find = btn('sk-tool', 'Find subtitles online', 'Find online');
    find.addEventListener('click', e => { e.stopPropagation(); ui().findOnline(); setTimeout(() => redraw(), 80); });
    const file = btn('sk-tool', 'Load a subtitle file', 'Load file');
    file.addEventListener('click', e => { e.stopPropagation(); closePop(); ui().loadFile(); });
    const style = btn('sk-tool', 'Subtitle style and timing', 'Style & timing');
    style.addEventListener('click', e => { e.stopPropagation(); closePop(); ui().openPanel('style'); });
    tools.append(find, file, style);
    if (status) tools.append(el('span', 'sk-status', status));
    return tools;
  };
  // Netflix: Audio and Subtitles side by side
  const drawAudioSubs = p => {
    const cols = el('div', 'sk-cols');
    const a = el('div', 'sk-col'), s = el('div', 'sk-col');
    a.append(el('h4', null, 'Audio'), audioList());
    s.append(el('h4', null, 'Subtitles'), subtitleList(true));
    cols.append(a, s);
    p.append(cols, subtitleTools());
  };
  const drawSubs = p => { p.append(head('Subtitles'), subtitleList(), subtitleTools()); };
  const drawAudio = p => { p.append(head('Audio'), audioList()); };
  // Speed: stops on a rail, Normal in the middle (Netflix), or a list (Apple TV)
  const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5];
  const drawSpeed = p => {
    p.append(el('h4', 'sk-title', 'Playback Speed'));
    const rail = el('div', 'sk-rail');
    rail.setAttribute('role', 'radiogroup');
    rail.setAttribute('aria-label', 'Playback speed');
    for (const r of SPEEDS) {
      const stop = el('button', 'sk-stop');
      stop.type = 'button';
      stop.setAttribute('role', 'radio');
      stop.setAttribute('aria-checked', String((art.playbackRate || 1) === r));
      stop.append(el('i'), el('span', null, r === 1 ? '1x (Normal)' : `${r}x`));
      stop.addEventListener('click', e => { e.stopPropagation(); art.playbackRate = r; redraw(); });
      rail.append(stop);
    }
    p.append(rail);
  };
  const drawStyles = (p, onBack) => {
    p.append(head('Player style', onBack));
    for (const [v, label] of STYLES) p.append(row(label, { active: look() === v, onClick: () => { setLook(v); closePop(); } }));
  };
  // Apple TV's Playback menu, with pages
  const drawPlayback = p => {
    const page = name => () => redraw(q => {
      if (name === 'speed') {
        q.append(head('Speed', () => redraw(drawPlayback)));
        for (const r of [...SPEEDS, 2]) q.append(row(r === 1 ? 'Normal' : `${r}×`, { active: (art.playbackRate || 1) === r, onClick: () => { art.playbackRate = r; redraw(); } }));
      } else drawStyles(q, () => redraw(drawPlayback));
    });
    p.append(head('Playback'));
    p.append(
      row('Speed', { note: `${art.playbackRate === 1 ? 'Normal' : `${art.playbackRate}×`} ›`, onClick: page('speed') }),
      row('Quality', { note: `${ui()?.qualityLabel() || 'Auto'} ›`, onClick: () => { closePop(); ui().openPanel('quality'); } }),
      row('Server', { note: `${ui()?.serverLabel() || ''} ›`, onClick: () => { closePop(); ui().openPanel('server'); } }),
      row('Subtitle style', { note: '›', onClick: () => { closePop(); ui().openPanel('style'); } }),
      row('Player style', { note: `${styleName(look())} ›`, onClick: page('style') }),
      row('More', { note: 'Sleep timer, party… ›', onClick: () => { closePop(); ui().openPanel(); } })
    );
  };
  // Netflix's flag: something is wrong with this stream
  const drawReport = p => {
    p.append(head('Having trouble?'));
    p.append(
      row('Report a broken stream', { onClick: () => { closePop(); document.getElementById('w-report')?.click(); } }),
      row('Try another server', { onClick: () => { closePop(); document.getElementById(cfg.anime ? 'btn-anime-backup' : 'btn-backup-player')?.click(); } })
    );
    p.append(el('hr', 'sk-rule'));
    drawStyles(p);
  };

  // Episodes: Netflix's list with the one playing open, or the season list behind "← Season N"
  let epSeason = null, seasonList = false;
  const nameOfSeason = s => eps()?.seasons().find(x => x.n === s)?.name || `Season ${s}`;
  function drawEpisodes(p) {
    const E = eps();
    if (!E) return;
    const now = E.state();
    epSeason ??= now.s;
    if (seasonList) {
      p.append(head('Seasons'));
      const list = el('div', 'sk-scroll');
      for (const s of E.seasons()) list.append(row(s.name, { active: s.n === epSeason, note: s.episodes ? `${s.episodes} episodes` : '', onClick: () => { epSeason = s.n; seasonList = false; redraw(); } }));
      p.append(list);
      return;
    }
    const top = head(nameOfSeason(epSeason), E.seasons().length > 1 ? () => { seasonList = true; redraw(); } : null);
    top.classList.add('sk-eps-head');
    p.append(top);
    if (E.anime) {
      const jump = el('label', 'sk-jump', 'Go to ');
      const input = el('input');
      Object.assign(input, { type: 'number', min: 1, value: now.e, inputMode: 'numeric' });
      input.setAttribute('aria-label', 'Go to episode');
      input.addEventListener('change', () => { const e = Math.max(1, parseInt(input.value, 10) || 1); closePop(); E.play(epSeason, e); });
      input.addEventListener('keydown', e => e.stopPropagation());
      jump.append(input);
      top.append(jump);
    }
    const list = el('div', 'sk-scroll sk-eps');
    const items = E.cached(epSeason);
    if (items === undefined) {
      list.append(el('p', 'sk-empty', 'Loading episodes…'));
      E.list(epSeason).then(() => { if (E.cached(epSeason) !== undefined) redraw(); });
    } else if (!items?.length) list.append(el('p', 'sk-empty', 'No episode list for this season. Use Next episode.'));
    for (const ep of items || []) {
      const playing = epSeason === now.s && ep.n === now.e;
      const b = el('button', `sk-ep${playing ? ' is-now' : ''}${ep.aired === false ? ' is-soon' : ''}`);
      b.type = 'button';
      b.disabled = ep.aired === false;
      const line = el('span', 'sk-ep-top');
      line.append(el('b', 'sk-ep-n', String(ep.n)), el('span', 'sk-ep-name', ep.name || `Episode ${ep.n}`));
      const nowPlaying = () => { const eq = el('span', 'sk-eq'); eq.append(el('i'), el('i'), el('i')); return [eq, el('span', 'sk-now', 'Now Playing')]; };
      // How far it was watched, or how long it is: an empty bar on every line says nothing
      const pct = playedPct(epSeason, ep.n);
      if (playing && !ep.still) { const tag = el('span', 'sk-ep-tag'); tag.append(...nowPlaying()); line.append(tag); }
      else if (pct) { const bar = el('span', 'sk-ep-bar'), fill = el('i'); fill.style.width = `${pct}%`; bar.append(fill); line.append(bar); }
      else if (ep.aired === false || ep.runtime) line.append(el('span', 'sk-ep-time', ep.aired === false ? 'Not out yet' : `${ep.runtime}m`));
      b.append(line);
      // Only an episode with a picture or a story opens; many anime episodes have neither
      if (ep.still || ep.overview) {
        const more = el('span', 'sk-ep-more');
        if (ep.still) {
          const pic = el('span', 'sk-ep-pic'), img = el('img');
          img.src = ep.still.replace('/t/p/w500/', '/t/p/w300/');
          img.alt = '';
          img.loading = 'lazy';
          img.onerror = () => img.remove();
          pic.append(img);
          if (playing) pic.append(...nowPlaying());
          more.append(pic);
        }
        if (ep.overview) more.append(el('span', 'sk-ep-text', ep.overview));
        b.append(more);
      }
      if (!b.disabled) b.addEventListener('click', e => { e.stopPropagation(); closePop(); E.play(epSeason, ep.n); });
      list.append(b);
    }
    p.append(list);
    requestAnimationFrame(() => { // the one playing in the middle; the list only, never the page
      const on = list.querySelector('.is-now');
      if (on) list.scrollTop = on.offsetTop - list.offsetTop - (list.clientHeight - on.offsetHeight) / 2;
    });
  }

  // Netflix: the next episode, on hovering the next button
  function drawNext(p) {
    const E = eps(), nxt = E?.next();
    if (!nxt) return p.append(el('p', 'sk-empty', 'This is the last episode'));
    const ep = E.cached(nxt.s)?.find?.(x => x.n === nxt.e);
    if (E.cached(nxt.s) === undefined) E.list(nxt.s).then(() => { if (E.cached(nxt.s) !== undefined) redraw(); });
    p.append(el('h4', 'sk-title', 'Next Episode'));
    const card = el('button', 'sk-next');
    card.type = 'button';
    const pic = el('span', 'sk-next-pic');
    if (ep?.still) { const img = el('img'); img.src = ep.still; img.alt = ''; pic.append(img); }
    const playIcon = el('span', 'sk-next-play');
    playIcon.innerHTML = ICON.play;
    pic.append(playIcon);
    const text = el('span', 'sk-next-text');
    text.append(el('b', null, `${nxt.e}  ${ep?.name || `Episode ${nxt.e}`}`), el('span', null, ep?.overview || ''));
    card.append(pic, text);
    card.addEventListener('click', e => { e.stopPropagation(); closePop(); E.play(nxt.s, nxt.e); });
    p.append(card);
  }

  // ---------- Apple TV: the Info and Episodes panel under the bar ----------
  let drawer = null, tab = '';
  function openTab(name) {
    if (!drawer) return;
    tab = tab === name ? '' : name;
    art.template.$player.classList.toggle('sk-drawer-open', Boolean(tab));
    art.template.$player.querySelectorAll('.sk-tab').forEach(t => t.setAttribute('aria-selected', String(t.dataset.tab === tab)));
    if (tab) { art.controls.show = true; paintDrawer(); }
  }
  function paintDrawer() {
    if (!drawer || !tab) return;
    drawer.replaceChildren();
    const E = eps();
    if (tab === 'info') {
      const info = el('div', 'sk-info');
      if (cfg.poster) { const img = el('img', 'sk-info-pic'); img.src = cfg.poster; img.alt = ''; info.append(img); }
      const text = el('div', 'sk-info-text');
      text.append(el('small', null, [epLabel(), cfg.year].filter(Boolean).join(' · ')), el('h3', null, cfg.title || ''));
      // The episode's own story, else the title's (films have only that one)
      const now = E?.cached(E.state().s)?.find?.(x => x.n === E.state().e);
      const story = now?.overview || cfg.synopsis;
      if (story) text.append(el('p', null, story));
      const v = art.video;
      const facts = [ui()?.serverLabel() && `Server: ${ui().serverLabel()}`, ui()?.qualityLabel() && `Quality: ${ui().qualityLabel()}`, v?.videoWidth && `${v.videoWidth}×${v.videoHeight}`, ui()?.audioLabel() && `Audio: ${ui().audioLabel()}`].filter(Boolean);
      text.append(el('p', 'sk-info-facts', facts.join('  ·  ')));
      info.append(text);
      drawer.append(info);
      return;
    }
    if (!E) return;
    const now = E.state();
    epSeason ??= now.s;
    const bar = el('div', 'sk-drawer-bar');
    if (E.seasons().length > 1) {
      const pick = el('select', 'sk-season');
      pick.setAttribute('aria-label', E.anime ? 'Episodes' : 'Season');
      for (const s of E.seasons()) { const o = el('option', null, s.name); o.value = s.n; o.selected = s.n === epSeason; pick.append(o); }
      pick.addEventListener('change', () => { epSeason = Number(pick.value); paintDrawer(); });
      bar.append(pick);
    }
    drawer.append(bar);
    const rowEl = el('div', 'sk-cards');
    const items = E.cached(epSeason);
    if (items === undefined) { rowEl.append(el('p', 'sk-empty', 'Loading episodes…')); E.list(epSeason).then(() => { if (E.cached(epSeason) !== undefined) paintDrawer(); }); }
    else if (!items?.length) rowEl.append(el('p', 'sk-empty', 'No episode list for this season. Use Next episode.'));
    for (const ep of items || []) {
      const playing = epSeason === now.s && ep.n === now.e;
      const c = el('button', `sk-card${playing ? ' is-now' : ''}`);
      c.type = 'button';
      c.disabled = ep.aired === false;
      const pic = el('span', 'sk-card-pic');
      if (ep.still) { const img = el('img'); img.src = ep.still.replace('/t/p/w500/', '/t/p/w300/'); img.alt = ''; img.loading = 'lazy'; pic.append(img); }
      if (playing) pic.append(el('span', 'sk-badge', 'Now Playing'));
      else if (ep.aired === false) pic.append(el('span', 'sk-badge', 'Coming Soon'));
      const pct = playedPct(epSeason, ep.n);
      if (pct) { const b = el('span', 'sk-card-bar'), f = el('i'); f.style.width = `${pct}%`; b.append(f); pic.append(b); }
      c.append(pic, el('small', null, E.anime ? `Episode ${ep.n}` : `Episode ${ep.n}`), el('b', null, ep.name || `Episode ${ep.n}`));
      if (!c.disabled) c.addEventListener('click', () => { openTab(''); E.play(epSeason, ep.n); });
      rowEl.append(c);
    }
    drawer.append(rowEl);
    requestAnimationFrame(() => rowEl.querySelector('.is-now')?.scrollIntoView({ inline: 'center', block: 'nearest' }));
  }

  // ---------- Up Next: a countdown before the next episode (all looks) ----------
  let upNext = null;
  window.cbUpNext = go => {
    const secs = P.get('autoNextCountdown');
    const E = eps(), nxt = E?.next();
    if (!secs || !art || !nxt) return go();
    upNext?.remove();
    const ep = E.cached(nxt.s)?.find?.(x => x.n === nxt.e);
    const card = upNext = el('div', 'sk-upnext');
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-label', 'Up Next');
    const pic = el('span', 'sk-upnext-pic');
    if (ep?.still) { const img = el('img'); img.src = ep.still.replace('/t/p/w500/', '/t/p/w300/'); img.alt = ''; pic.append(img); }
    const ring = el('span', 'sk-upnext-ring');
    ring.style.setProperty('--secs', `${secs}s`);
    pic.append(ring);
    const text = el('span', 'sk-upnext-text');
    const left = el('small', null, `Up Next in ${secs}`);
    text.append(left, el('b', null, ep?.name ? `${E.anime ? `E${nxt.e}` : `S${nxt.s}, E${nxt.e}`} · ${ep.name}` : `Episode ${nxt.e}`));
    const now = el('button', 'sk-upnext-go', 'Play Now'), cancel = el('button', 'sk-upnext-cancel', 'Cancel');
    now.type = cancel.type = 'button';
    const acts = el('span', 'sk-upnext-acts');
    acts.append(now, cancel);
    card.append(pic, text, acts);
    art.template.$player.append(card);
    let n = secs;
    const tick = setInterval(() => { n -= 1; left.textContent = `Up Next in ${n}`; if (n <= 0) finish(true); }, 1000);
    const finish = play => { clearInterval(tick); card.remove(); if (upNext === card) upNext = null; if (play) go(); };
    now.addEventListener('click', () => finish(true));
    cancel.addEventListener('click', () => finish(false));
    art.once?.('destroy', () => finish(false));
    now.focus({ preventScroll: true });
  };

  // ---------- Each new player gets the parts of the looks ----------
  function attach(a) {
    art = a;
    epSeason = null;
    seasonList = false;
    const p = a.template.$player;
    const bottom = a.template.$bottom;
    const progress = bottom?.querySelector('.art-progress');
    const series = Boolean(cfg.isSeries && eps());

    // Netflix: a flag at the top right; Apple TV: glass buttons there
    const top = p.querySelector('.cb-art-top');
    if (top) {
      const flag = btn('sk-flag', 'Report a problem', ICON.flag);
      flag.addEventListener('click', e => { e.stopPropagation(); openPop('report', flag, drawReport); });
      const cluster = el('span', 'sk-ap-top');
      const mute = btn('sk-glass sk-mute', 'Mute', ICON.volume);
      const paintMute = () => { mute.innerHTML = a.muted || !a.volume ? ICON.mute : ICON.volume; mute.setAttribute('aria-pressed', String(Boolean(a.muted))); };
      mute.addEventListener('click', e => { e.stopPropagation(); a.muted = !a.muted; paintMute(); });
      a.on('video:volumechange', paintMute);
      paintMute();
      const party = btn('sk-glass', 'Watch party', ICON.party);
      party.addEventListener('click', e => { e.stopPropagation(); document.getElementById('w-party')?.click(); });
      const server = btn('sk-glass sk-server', 'Server', ICON.server);
      const tierDot = el('i', 'sk-dot');
      tierDot.dataset.tier = window.cbServerPicks?.tierOf(cfg.anime ? 'auto' : 'artplayer') || 'working';
      server.append(tierDot);
      server.addEventListener('click', e => { e.stopPropagation(); ui()?.openPanel('server'); });
      cluster.append(mute, party, server, flag);
      // Into the bar's empty third cell (back, title, this), not a fourth one that would wrap
      const slot = top.lastElementChild;
      if (slot?.tagName === 'SPAN' && !slot.childElementCount && !slot.textContent) slot.replaceWith(cluster);
      else top.append(cluster);
    }

    // Netflix: the title in the middle of the bar
    const title = el('span', 'sk-nf-title');
    const paintTitle = () => {
      title.replaceChildren(el('b', null, cfg.title || ''));
      const ep = epLabel();
      if (ep) title.append(el('span', null, ep.replace(/^S\d+, /, '')));
    };
    paintTitle();
    (a.template.$controlsCenter || a.template.$controls)?.append(title);

    // Apple TV: the title at the bottom left, with the episode above it
    const apHead = el('div', 'sk-ap-head');
    const paintHead = () => apHead.replaceChildren(el('small', null, epLabel() || String(cfg.year || '')), el('b', null, cfg.title || ''));
    paintHead();
    bottom?.prepend(apHead);

    // Times: Netflix shows what is left at the end of the bar; Apple TV the time under the playhead and what is left
    const remaining = el('span', 'sk-remaining');
    const elapsed = el('span', 'sk-elapsed');
    const apRemain = btn('sk-ap-remain', 'Show total time');
    let showTotal = false;
    apRemain.addEventListener('click', e => { e.stopPropagation(); showTotal = !showTotal; paintTime(); });
    const times = el('div', 'sk-times');
    times.append(elapsed, apRemain);
    progress?.after(times);
    progress?.append(remaining);
    function paintTime() {
      const d = Number(a.duration) || 0, t = Number(a.currentTime) || 0;
      remaining.textContent = d ? clock(d - t) : '';
      elapsed.textContent = clock(t);
      elapsed.style.setProperty('--at', d ? `${(t / d) * 100}%` : '0%');
      apRemain.textContent = d ? (showTotal ? clock(d) : `-${clock(d - t)}`) : '';
    }
    let timeFrame = 0;
    const onTime = () => { cancelAnimationFrame(timeFrame); timeFrame = requestAnimationFrame(paintTime); };
    ['video:timeupdate', 'video:durationchange', 'video:seeked', 'ready'].forEach(ev => a.on(ev, onTime));

    // Apple TV: Info and Episodes under the bar, and their panel
    const tabs = el('div', 'sk-tabs');
    tabs.setAttribute('role', 'tablist');
    for (const [name, label] of [['info', 'Info'], ...(series ? [['episodes', 'Episodes']] : [])]) {
      const t = el('button', 'sk-tab', label);
      t.type = 'button';
      t.dataset.tab = name;
      t.setAttribute('role', 'tab');
      t.setAttribute('aria-selected', 'false');
      t.addEventListener('click', e => { e.stopPropagation(); openTab(name); });
      tabs.append(t);
    }
    times.after(tabs);
    drawer = el('div', 'sk-drawer');
    drawer.addEventListener('click', e => e.stopPropagation());
    p.append(drawer);
    tab = '';

    // The buttons: Netflix and Apple TV each show theirs (player-skins.css), Original none of them
    const add = (name, index, html, label, onClick) => {
      a.controls.add({ name, position: 'right', index, html, tooltip: label, click: (_, e) => onClick(p.querySelector(`.art-control-${name}`), e) });
      const c = p.querySelector(`.art-control-${name}`);
      if (c) { c.setAttribute('role', 'button'); c.setAttribute('aria-label', label); c.tabIndex = 0; c.setAttribute('aria-haspopup', 'true'); }
      return c;
    };
    if (series) {
      const nextBtn = add('sk-next', 2, ICON.next, 'Next episode', () => { const n = eps().next(); closePop(); if (n) eps().play(n.s, n.e); });
      if (nextBtn) {
        // Netflix shows what comes next while the mouse is on the button
        nextBtn.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse' && look() === 'netflix') { clearTimeout(popTimer); if (popKind !== 'next') openPop('next', nextBtn, drawNext); } });
        nextBtn.addEventListener('pointerleave', () => { if (popKind === 'next') popTimer = setTimeout(closePop, 300); });
      }
      add('sk-eps', 3, ICON.episodes, 'Episodes', b => { seasonList = false; epSeason = eps().state().s; openPop('episodes', b, drawEpisodes); });
    }
    add('sk-talk', 4, ICON.talk, 'Audio & Subtitles', b => openPop('talk', b, drawAudioSubs));
    add('sk-speed', 5, ICON.speed, 'Playback speed', b => openPop('speed', b, drawSpeed));
    add('sk-cc', 4, ICON.cc, 'Subtitles', b => openPop('subs', b, drawSubs));
    add('sk-audio', 5, ICON.audio, 'Audio', b => openPop('audio', b, drawAudio));
    add('sk-more', 6, ICON.dots, 'Playback', b => openPop('playback', b, drawPlayback));

    // The one menu over the video
    pop = el('div', 'sk-pop');
    pop.hidden = true;
    pop.setAttribute('role', 'menu');
    pop.addEventListener('click', e => e.stopPropagation());
    pop.addEventListener('pointerenter', () => clearTimeout(popTimer));
    pop.addEventListener('pointerleave', () => { if (popKind === 'next') popTimer = setTimeout(closePop, 300); });
    p.append(pop);

    const onEpisode = () => { paintTitle(); paintHead(); if (popKind === 'episodes' || popKind === 'next') redraw(); paintDrawer(); };
    document.addEventListener('cb:episode', onEpisode);
    const onTracks = e => { if (e.detail === a && ['talk', 'subs', 'audio'].includes(popKind)) redraw(); };
    document.addEventListener('cb:art-tracks', onTracks);
    a.on('destroy', () => {
      document.removeEventListener('cb:episode', onEpisode);
      document.removeEventListener('cb:art-tracks', onTracks);
      if (art === a) { closePop(); art = null; pop = null; drawer = null; }
    });
    // A short player (inline on a phone) has no room for the larger layouts: player-skins.css slims them
    if (typeof ResizeObserver === 'function') {
      const fit = new ResizeObserver(() => p.classList.toggle('sk-small', p.clientHeight < 360));
      fit.observe(p);
      a.on('destroy', () => fit.disconnect());
    }
    // Controls stay up while a menu or the panel is open (player.js asks for .cb-pop-open)
    a.on('control', show => { if (!show && (popKind || tab)) a.controls.show = true; });
  }
  document.addEventListener('cb:art', e => attach(e.detail));
  // A player made before this file ran
  const last = window.Artplayer?.instances?.slice(-1)[0];
  if (last?.cbUI && !last.isDestroy) attach(last);

  // Clicks elsewhere and Escape close the menu
  document.addEventListener('pointerdown', e => {
    if (!popKind || pop?.contains(e.target) || popFrom?.contains(e.target)) return;
    closePop();
  }, true);
  addEventListener('resize', () => place(), { passive: true });

  // ---------- The look, from Settings, the player and Shift+S ----------
  function setLook(v) {
    P.set('playerStyle', v);
    say(`Player style: ${styleName(v)}`);
  }
  const styleBtn = document.getElementById('w-style');
  const paintStyleBtn = () => { const b = styleBtn?.querySelector('[data-style-name]'); if (b) b.textContent = styleName(look()); };
  styleBtn?.addEventListener('click', () => {
    const i = STYLES.findIndex(s => s[0] === look());
    setLook(STYLES[(i + 1) % STYLES.length][0]);
  });
  paintStyleBtn();
  P.onChange(name => {
    if (name !== 'playerStyle' && name !== '*') return;
    closePop();
    if (tab) openTab('');
    paintStyleBtn();
  });

  // ---------- Keyboard (Settings → Player → Keyboard shortcuts) ----------
  const typing = t => t?.closest?.('input, select, textarea, [contenteditable=""], [contenteditable="true"]');
  addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
    if (e.key === 'Escape' && (popKind || tab)) { closePop(); openTab(''); e.stopPropagation(); return; }
    if (!P.get('hotkeys')) return;
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (e.shiftKey && key === 's') {
      const i = STYLES.findIndex(s => s[0] === look());
      setLook(STYLES[(i + 1) % STYLES.length][0]);
      e.preventDefault();
      return;
    }
    if (e.shiftKey) return;
    if (key === 'n' && cfg.isSeries && eps()) {
      const n = eps().next();
      if (n) eps().play(n.s, n.e);
      e.preventDefault();
      return;
    }
    const a = art;
    if (!a || a.isDestroy || !a.template?.$player?.isConnected || a.template.$player.closest('[hidden]')) return;
    const seek = by => { const d = Number(a.duration) || Infinity; a.currentTime = Math.max(0, Math.min(d, (Number(a.currentTime) || 0) + by)); };
    const step = P.get('seekStep');
    const actions = {
      ' ': () => a.toggle(), k: () => a.toggle(),
      ArrowLeft: () => seek(-step), ArrowRight: () => seek(step), j: () => seek(-10), l: () => seek(10),
      ArrowUp: () => { a.volume = Math.min(1, (a.volume || 0) + 0.05); say(`Volume ${Math.round(a.volume * 100)}%`); },
      ArrowDown: () => { a.volume = Math.max(0, (a.volume || 0) - 0.05); say(`Volume ${Math.round(a.volume * 100)}%`); },
      m: () => { a.muted = !a.muted; say(a.muted ? 'Muted' : 'Sound on'); },
      c: () => { const on = a.cbUI?.toggleSubtitles(); if (on !== undefined) say(on ? 'Subtitles on' : 'Subtitles off'); },
      p: () => { a.pip = !a.pip; }
    };
    const act = actions[key];
    if (!act) return;
    e.preventDefault();
    e.stopPropagation(); // Artplayer's own keys would act a second time
    act();
    a.controls.show = true;
  }, true);
})();
