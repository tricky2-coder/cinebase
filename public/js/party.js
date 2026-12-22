// Watch party. Everybody in a party checks in with the server every couple of seconds (routes/party.js):
// what this viewer did goes up, where the party is comes back, and the player is moved to match.
(() => {
  const { toast, el, icon, send, openDialog, pickTitle, twoStep } = window.cb;
  const $ = s => document.querySelector(s);
  const title = () => ($('.w-title h1') || $('.t-hero h1'))?.textContent.trim() || '';
  const player = window.cbPlayer;         // on the player page only
  const button = (cls, text, run) => { const b = el('button', cls, text); b.type = 'button'; if (run) b.onclick = run; return b; };
  const face = p => {
    const a = el('span', 'wp-face');
    if (p.avatar && /^\/[^/]/.test(p.avatar)) { const i = el('img'); i.src = p.avatar; i.alt = ''; i.onerror = () => { i.remove(); a.textContent = p.name[0] || '?'; }; a.append(i); }
    else a.textContent = p.name[0] || '?';
    return a;
  };

  // ---------- Pages without a player: choose what to watch ----------
  function openStart() {
    const { d, body } = openDialog('Watch party', 'wp-dialog');
    const path = location.pathname, here = /^\/(m|tv|a|t)\/\d+$/.test(path);
    const go = href => { location.href = `/watch${href}?party=new`; };
    body.append(el('p', 'wp-text', 'Watch together, each on your own screen. When somebody plays, pauses, jumps or changes the episode, it happens for everyone.'));
    if (here) body.append(button('pill on wp-main', `Start with ${title()}`, () => go(path)));
    body.append(button(`pill wp-main${here ? '' : ' on'}`, here ? 'Choose another title' : 'Choose a title', () => { d.close(); pickTitle('What are you watching together?', i => go(i.href)); }));
    body.append(el('p', 'cb-hint wp-small', 'You get a link to send to your friends. They need an account here to join.'));
  }
  const gear = $('#btn-watch-party');
  if (gear) gear.addEventListener('click', () => {
    const menu = $('#s-settings-menu');
    if (menu) menu.hidden = true;
    player ? openPanel() : openStart();
  });
  if (!player) return;

  // ---------- Player page ----------
  const cfg = player.cfg, stage = $('.player'), chip = $('#wp-chip');
  const SERVERS = (cfg.anime ? ['pstream', 'auto'] : ['embed.pstream.cfd', 'artplayer']).filter(v => player.hasServer(v)); // the ones that can be told what to do
  const nameOf = v => [...document.querySelectorAll('.w-select option')].find(o => o.value === v)?.textContent.trim() || 'this server';
  const now = () => performance.now() / 1000;
  const id = Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join('');
  const clock = t => { t = Math.max(0, Math.round(t)); const h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, s = String(t % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`; };

  let code = null;     // the party this viewer is in
  let party = null;    // where the party is, as last heard; party.t0 is when that was true
  let act = null;      // something this viewer did that the server does not know yet
  let me = blank();    // this viewer's own player
  let engaged = false; // the player has caught up with the party: from here on a change in it is the viewer's doing
  let fresh = true;    // the party changed and the player still has to follow
  let stuck = false;   // the video did not start on this server
  let lead = .2, tries = 0; // how far ahead to jump so that a player that needs a moment to load lands on time
  let busy = false, timer, pauseTimer, graceUntil = 0, panel = null;

  function blank() { return { ready: false, readyAt: 0, playing: false, time: 0, at: now(), dur: 0, seekAt: -9, seekTo: 0, cmdAt: -9, ended: -99 }; }
  const cur = () => (cfg.isSeries ? [cfg.anime ? 1 : player.state.s, player.state.e] : [0, 0]);
  const together = () => { const [s, e] = cur(); return party.s === s && party.e === e; };
  const target = () => party.pos + (party.playing && !party.waiting ? now() - party.t0 : 0);
  const local = () => me.time + (me.playing ? Math.min(now() - me.at, 2.5) : 0); // a player that stands still to load does not count on
  const wanted = () => party.playing && !party.waiting;
  const follows = () => Boolean(player.kind()) && !stuck;

  // ---------- Following ----------
  function command(what, value) {
    if (what === 'seek') { me.seekAt = now(); me.seekTo = value; me.time = value; me.at = now(); } else me.cmdAt = now();
    player.send(what, value);
  }
  // Jumps to where the party is. When the last jump landed late or early, aims better this time.
  function chase(t, moving) {
    if (moving && tries) lead = Math.min(8, Math.max(0, lead + t - local()));
    tries++;
    command('seek', moving ? t + lead : t);
  }
  function settle() {
    if (!code || !party || !follows()) return;
    if (!together()) {
      // This player is about to reach the next episode by itself: a reload would end full screen for nothing
      const nearly = me.dur > 60 && me.playing && me.dur - local() < 5;
      if (player.autoNext() && (nearly || now() - me.ended < 6) && !graceUntil) graceUntil = now() + 7;
      if (graceUntil && now() < graceUntil) return;
      graceUntil = 0;
      return player.play?.(party.s, party.e);
    }
    graceUntil = 0;
    if (!me.ready) return;
    const t = target(), want = wanted(), off = Math.abs(local() - t);
    const landed = !want || !me.playing || me.time > me.seekTo + .3 || now() - me.seekAt > 15; // not in the middle of loading after a jump
    if (fresh || !engaged || party.waiting) {
      if (off > 1 && now() - me.seekAt > 1.2 && landed && tries < 5) chase(t, want);
      // Right after loading a player starts by itself: give it a moment before pressing play
      if (want !== me.playing && now() - Math.max(me.cmdAt, want ? me.readyAt : -9) > (want ? 1 : .5)) command(want ? 'play' : 'pause');
      // A player that should stand still can start by itself for a while after loading: that is nobody pressing play
      const close = Math.abs(local() - target()) <= 1.5 || (tries >= 5 && landed); // a very slow player: good enough, it gets another go below
      if (want === me.playing && close && landed && (want || now() - me.readyAt > 3)) { engaged = true; fresh = false; tries = 0; }
    } else if (want && me.playing && off > 3 && landed && now() - me.at < 1 && now() - me.seekAt > 8) chase(t, true); // fell behind while loading
    notes();
  }

  // ---------- What this viewer does ----------
  function report(type, pos) {
    const [s, e] = cur();
    if (act?.type === 'episode') type = 'episode';
    party = { ...party, s, e, pos, playing: type === 'pause' ? false : type === 'play' || type === 'episode' ? true : party.playing, waiting: type === 'episode', t0: now() };
    act = { type, s, e, pos, playing: party.playing, t: now() };
    checkIn();
  }
  // A new place in the title: ours (we moved the player) or the viewer's
  function placed(time, jumped) {
    const ours = now() - me.seekAt < 3 && Math.abs(time - me.seekTo) < 3;
    me.time = time; me.at = now();
    if (code && jumped && !ours && engaged && !fresh && Math.abs(time - target()) > 1.5) { me.seekTo = time; return report('seek', time); }
    settle();
  }
  player.on = (event, time, dur) => {
    if (dur) me.dur = dur;
    if (event === 'load' || event === 'episode') {
      clearTimeout(pauseTimer);
      stuck = false;
      const ended = me.ended;
      me = blank(); me.ended = ended;
      engaged = false; fresh = true; tries = 0;
      if (!code || !party) return;
      if (event === 'episode') {
        if (follows() && !together()) report('episode', 0);
      }
      return render();
    }
    if (event === 'switch') { engaged = false; fresh = true; me.cmdAt = now() + 1; return; } // Artplayer changing quality pauses for a moment
    if (event === 'error') return failed();
    if (!me.ready && (event === 'ready' || event === 'play' || event === 'time')) {
      stuck = false;
      Object.assign(me, { ready: true, readyAt: now(), time, at: now(), playing: event !== 'ready' });
      if (code) { settle(); checkIn(); render(); }
      return;
    }
    if (event === 'play') {
      clearTimeout(pauseTimer);
      me.playing = true; me.at = now();
      if (time) me.time = time;
      if (code && party && engaged && !fresh && !party.playing) report('play', me.time); else settle();
    } else if (event === 'pause') {
      me.playing = false; me.time = time || me.time; me.at = now();
      const atEnd = me.dur > 60 && me.time > me.dur - 3;
      clearTimeout(pauseTimer);
      // Players also pause for an instant around a jump: only a pause that lasts is one
      if (code && party && engaged && !fresh && party.playing && !atEnd) pauseTimer = setTimeout(() => { if (code && !me.playing && engaged && !fresh && party.playing) report('pause', me.time); }, 350);
      else settle();
    } else if (event === 'seeked') placed(time, true);
    else if (event === 'time') {
      const expected = me.time + (me.playing ? now() - me.at : 0);
      placed(time, time > expected + 1.5 || time < me.time - 1.5);
    } else if (event === 'ended') { me.playing = false; me.ended = now(); }
  };
  // The video did not start. Server 1 says why in the player (it checks that a person is watching, for one), so nothing
  // is reloaded behind the viewer's back: they choose what to do, and the party does not wait for them meanwhile.
  function failed() {
    if (!code || !player.kind()) return;
    stuck = true;
    me.ready = false; engaged = false; fresh = true;
    checkIn();
    render();
  }
  function useServer(v) {
    if (player.server() !== v) player.setServer(v);
    if (together()) player.load(); else player.play(party.s, party.e);
  }
  const choices = () => {
    const at = player.server(), other = SERVERS.find(v => v !== at);
    return [['Try again', () => useServer(at)], ...(other ? [[`Use ${nameOf(other)}`, () => useServer(other)]] : [])];
  };

  // ---------- Checking in ----------
  async function checkIn() {
    clearTimeout(timer);
    if (!code || busy) return;
    busy = true;
    const from = now(), sent = act, into = code;
    let wait = 2;
    try {
      const body = { id, follow: follows(), ready: me.ready && party ? party.rev : null };
      if (sent) body.act = { type: sent.type, s: sent.s, e: sent.e, playing: sent.playing, pos: sent.pos + (sent.playing && sent.type !== 'episode' ? now() - sent.t : 0) };
      const r = await fetch(`/api/party/${into}/sync`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(12000) });
      if (r.redirected) { over('You have been signed out. Reload the page to sign in again.'); return; }
      const data = await r.json();
      if (code !== into) return;
      if (r.status === 404 || r.status === 409) { over(data.error); return; }
      if (!r.ok) throw new Error(data.error);
      if (lost) { lost = 0; notes(); }
      if (act === sent) { act = null; heard(data, from + (now() - from) / 2); }
      wait = party.waiting ? 1 : party.people.length > 1 ? 2 : 4;
    } catch {
      if (code !== into) return;
      if (++lost > 2) notes();
      wait = 3;
    } finally {
      busy = false;
      if (code) timer = setTimeout(checkIn, act && !lost ? 0 : wait * 1000);
    }
  }
  let lost = 0; // failed check-ins in a row
  function heard(data, t0) {
    const was = party, news = data.rev !== was.rev, by = data.by === id ? null : data.name;
    party = { ...data, t0 };
    if (was.waiting !== data.waiting || (news && by !== null)) { fresh = true; tries = 0; }
    if (news && by) {
      toast({ pause: `${by} paused`, play: `${by} pressed play`, seek: `${by} jumped to ${clock(data.pos)}`, episode: `${by} started ${cfg.anime ? '' : `season ${data.s}, `}episode ${data.e}` }[data.act] || '');
    }
    if (was.people) {
      const gone = was.people.filter(p => !data.people.some(q => q.id === p.id)), came = data.people.filter(p => p.id !== id && !was.people.some(q => q.id === p.id));
      if (came.length) toast(`${came.map(p => p.name).join(', ')} joined`); else if (gone.length) toast(`${gone.map(p => p.name).join(', ')} left`);
    }
    if (stuck && !together()) player.play?.(data.s, data.e); // another episode may well start
    settle();
    render();
  }

  // ---------- Starting, joining, leaving ----------
  const address = c => history.replaceState(history.state, '', location.pathname + (c ? `?party=${c}` : ''));
  const remember = (c, on) => { try { on ? sessionStorage.setItem('cinebase.party', c) : sessionStorage.removeItem('cinebase.party'); } catch {} };
  function enter(c, state) {
    code = c; party = state; act = null; lost = 0; stuck = false; engaged = false; fresh = true;
    player.inParty = true;
    player.startAt = () => (party && together() ? target() : null);
    address(c); remember(c, true);
  }
  // Puts the player on a server that can follow; false when it was already there
  function pickServer() {
    if (player.kind() || !SERVERS.length) return false;
    player.setServer(SERVERS[0]);
    return true;
  }
  async function start() {
    const [s, e] = cur(), pos = me.ready ? local() : player.resume();
    const { code: c } = await send('POST', '/api/party', { path: cfg.href, s, e, pos, playing: true });
    enter(c, { rev: 1, s, e, pos, playing: true, waiting: true, t0: now(), people: null, mine: true });
    if (pickServer() || cfg.party === 'new') { cfg.party = null; player.load(); }
    checkIn();
  }
  async function join(c) {
    const from = now();
    const data = await send('POST', `/api/party/${c}/sync`, { id, follow: true });
    enter(c, { ...data, t0: from + (now() - from) / 2 });
    pickServer();
    if (together()) player.load(); else player.play(party.s, party.e);
    render();
    checkIn();
  }
  function over(text) {
    const was = code;
    clearTimeout(timer); clearTimeout(pauseTimer);
    code = party = act = null; stuck = false;
    player.inParty = false; player.startAt = null;
    if (was) { address(null); remember(was, false); }
    say('');
    render();
    if (text) toast(text);
  }
  async function leave() {
    const was = code;
    over('You left the watch party');
    await send('POST', `/api/party/${was}/leave`, { id }).catch(() => {});
  }
  async function endAll() {
    try { await send('DELETE', `/api/party/${code}`); over('The watch party has ended'); } catch (e) { toast(e.message); }
  }
  addEventListener('pagehide', () => { if (code) navigator.sendBeacon(`/api/party/${code}/leave`, new Blob([JSON.stringify({ id })], { type: 'application/json' })); });
  addEventListener('pageshow', e => { if (e.persisted) checkIn(); });

  // ---------- On the player ----------
  let note = null;
  function say(text, actions = []) {
    if (!text) { note?.remove(); note = null; return; }
    if (note?.firstChild.textContent === text) return;
    note?.remove();
    note = el('div', 'wp-note');
    note.append(el('span', null, text));
    note.append(...actions.map(([label, run], i) => button(`pill${i ? '' : ' on'}`, label, run)));
    note.setAttribute('role', 'status');
    stage.append(note);
  }
  function notes() {
    if (!code || !party) return;
    if (lost > 2) return say('Connection lost. Trying to rejoin the party…');
    if (stuck) return say(`${nameOf(player.server())} did not start here.`, choices());
    if (!follows()) return say('');
    if (me.ready && !engaged && wanted() && !me.playing && now() - me.readyAt > 4) return say('Press play in the video to join in');
    if (me.ready && party.waiting && party.people?.length > 1) return say('Waiting for everyone to load…');
    say('');
  }

  // The invitation: a click here also lets the browser start the video with sound
  function invite(p) {
    const box = el('div', 'wp-invite'), faces = el('div', 'wp-faces'), acts = el('div', 'wp-invite-acts');
    faces.append(...p.people.slice(0, 5).map(face));
    const others = p.people.length;
    box.append(faces, el('h2', null, `${p.host}’s watch party`),
      el('p', null, others ? `${others === 1 ? `${p.people[0].name} is` : `${others} people are`} watching ${title()}. Playing, pausing and jumping happens for everyone.` : `Watch ${title()} together. Playing, pausing and jumping happens for everyone.`));
    const go = button('sbtn sbtn-play', 'Join', async () => {
      go.disabled = true;
      try { await join(p.code); box.remove(); } catch (e) { toast(e.message); go.disabled = false; }
    });
    acts.append(go, button('sbtn sbtn-glass', 'Watch on my own', () => { box.remove(); address(null); player.load(); }));
    box.append(acts);
    stage.append(box);
    go.focus({ preventScroll: true });
  }

  // ---------- Panel ----------
  function openPanel() {
    if (panel) return;
    panel = openDialog('Watch party', 'wp-dialog');
    panel.d.addEventListener('close', () => { panel = null; });
    render();
  }
  function render() {
    if (chip) {
      const n = party?.people?.length || 0;
      chip.classList.toggle('on', Boolean(code));
      chip.lastElementChild.textContent = code ? Math.max(n, 1) : '';
      chip.setAttribute('aria-label', code ? `Watch party, ${n} watching` : 'Watch party');
    }
    notes();
    if (!panel) return;
    const { body } = panel;
    if (!code) {
      if (body.dataset.view === 'start') return;
      body.dataset.view = 'start';
      const go = button('pill on wp-main', 'Start a watch party', async () => {
        go.disabled = true;
        try { await start(); render(); } catch (e) { toast(e.message); go.disabled = false; }
      });
      go.disabled = !SERVERS.length;
      const other = !follows() && SERVERS.length ? ` The video moves to ${nameOf(SERVERS[0])}, because ${nameOf(player.server())} can’t be kept in sync.` : '';
      body.replaceChildren(el('p', 'wp-text', 'Watch together, each on your own screen. When somebody plays, pauses, jumps or changes the episode, it happens for everyone.'), go,
        el('p', 'cb-hint wp-small', `You get a link to send to your friends. They need an account here to join.${other}`));
      return;
    }
    if (body.dataset.view !== code) {
      body.dataset.view = code;
      const row = el('div', 'wp-link'), box = el('input', 'cb-input');
      box.readOnly = true; box.value = `${location.origin}/party/${code}`; box.setAttribute('aria-label', 'Invite link');
      box.onfocus = () => box.select();
      const copy = button('pill on', 'Copy link', async () => {
        try { await navigator.clipboard.writeText(box.value); } catch { box.select(); document.execCommand('copy'); }
        copy.textContent = 'Copied';
        setTimeout(() => { copy.textContent = 'Copy link'; }, 2000);
      });
      row.append(box, copy);
      const acts = el('div', 'cb-acts wp-acts');
      acts.append(button('pill', 'Leave', leave));
      if (party.mine) { const end = button('pill', 'End for everyone'); end.onclick = () => twoStep(end, 'End it now?', endAll); acts.append(end); }
      body.replaceChildren(el('p', 'cb-hint wp-small', 'Send this link to the people you want to watch with.'), row, el('ul', 'wp-people'), el('div', 'wp-warn'), acts);
    }
    const list = body.querySelector('.wp-people'), warn = body.querySelector('.wp-warn');
    list.replaceChildren(...(party.people || []).map(p => {
      const li = el('li'), state = !p.follow ? 'Not in sync' : party.waiting && !p.ready ? 'Loading' : 'In sync';
      li.append(face(p), el('b', null, p.name + (p.id === id ? ' (you)' : '')), el('span', p.follow ? 'wp-ok' : 'wp-off', state));
      return li;
    }));
    const off = !follows() && SERVERS.length > 0, popped = Boolean($('.player.popped')), state = off ? [player.server(), stuck, popped].join() : '';
    if (warn.dataset.state === state) return; // unchanged: leave the buttons alone
    warn.dataset.state = state;
    if (!off) return warn.replaceChildren();
    const pills = popped ? [] : stuck ? choices() : [[`Switch to ${nameOf(SERVERS[0])}`, () => useServer(SERVERS[0])]], row = el('div', 'wp-pills');
    row.append(...pills.map(([label, run], i) => button(`pill${i ? '' : ' on'}`, label, run)));
    warn.replaceChildren(el('p', null, popped ? 'The pop-out window can’t be kept in sync. Bring it back to follow the party.'
      : `${nameOf(player.server())} ${stuck ? 'did not start here' : 'can’t be kept in sync'}, so the party goes on without you.`), row);
  }
  $('#w-party')?.addEventListener('click', openPanel);
  chip?.addEventListener('click', openPanel);

  // ---------- Opened with ?party= ----------
  const given = cfg.party;
  if (given === 'over') { address(null); setTimeout(() => toast('This watch party has ended'), 400); }
  else if (given === 'new') start().then(openPanel, e => { toast(e.message); address(null); cfg.party = null; player.load(); });
  else if (given) {
    let mine = false;
    try { mine = sessionStorage.getItem('cinebase.party') === given.code; } catch {}
    if (mine) join(given.code).catch(() => invite(given)); else invite(given); // a reload goes straight back in
  }
})();
