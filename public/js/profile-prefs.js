// Settings → Profile & privacy (views/site/_profile_privacy.ejs): private viewing, the titles recommendations
// start from, and the confirmed recommendation reset. Uses the existing history endpoints for removing and undoing.
(() => {
  const root = document.querySelector('[data-pp]');
  if (!root) return;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const toast = msg => { try { window.cb?.toast?.(msg); } catch {} };
  const name = root.dataset.ppName || 'this profile';
  const plural = (c, one, many) => `${c} ${c === 1 ? one : (many || `${one}s`)}`;

  async function send(method, url, body) {
    const r = await fetch(url, { method, credentials: 'same-origin', headers: body ? { 'Content-Type': 'application/json' } : {}, body: body && JSON.stringify(body) });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || 'Something went wrong. Please try again.');
    return data;
  }
  const restore = async items => {
    for (let i = 0; i < items.length; i += 100) await send('POST', '/api/history/restore', { items: items.slice(i, i + 100) });
  };

  // ---------- Private viewing ----------
  const sw = $('#pp-private'), state = $('#pp-private-state');
  const describe = on => { if (state) state.textContent = on ? 'On: what you watch is not saved to this profile.' : 'Off: your place and history are saved as usual.'; };
  sw?.addEventListener('change', async () => {
    const want = sw.checked;
    sw.disabled = true;
    try {
      const r = await send('POST', '/api/privacy', { privateViewing: want });
      sw.checked = r.privateViewing;
      describe(r.privateViewing);
      toast(r.privateViewing ? `Private viewing is on for ${name}` : 'Private viewing is off');
    } catch (e) {
      sw.checked = !want;
      toast(e.message);
    } finally { sw.disabled = false; }
  });

  // ---------- Undo bar (same look as Continue Watching's) ----------
  let bar = null, barTimer;
  function offerUndo(text, items, { seconds = 30, onUndo } = {}) {
    bar?.remove();
    clearTimeout(barTimer);
    if (!items?.length) return;
    bar = el('div', 'cb-undo');
    bar.setAttribute('role', 'status');
    const b = el('button', null, 'Undo');
    b.type = 'button';
    b.onclick = async () => {
      b.disabled = true;
      try {
        await restore(items);
        bar.remove();
        onUndo?.();
      } catch (e) { b.disabled = false; toast(e.message); }
    };
    bar.append(el('span', null, text), b);
    document.body.append(bar);
    const mine = bar;
    barTimer = setTimeout(() => mine.remove(), seconds * 1000);
  }

  // ---------- Titles recommendations start from ----------
  const list = $('[data-pp-inputs]');
  list?.addEventListener('click', async e => {
    const b = e.target.closest('[data-pp-forget]');
    if (!b) return;
    const li = b.closest('li');
    b.disabled = true;
    try {
      const { removed } = await send('DELETE', `/api/history?href=${encodeURIComponent(b.dataset.ppForget)}`);
      li.hidden = true;
      const next = $$('li:not([hidden]) [data-pp-forget]', list)[0];
      next?.focus({ preventScroll: true });
      offerUndo(`Removed ${removed[0]?.title || 'the title'} from your history`, removed, { seconds: 15, onUndo: () => { li.hidden = false; b.disabled = false; } });
    } catch (err) { toast(err.message); b.disabled = false; }
  });

  // ---------- Reset recommendations (asks first) ----------
  const reset = $('[data-pp-reset]');
  function showEmpty() {
    $$('[data-pp-summary]', root).forEach(n => { n.hidden = true; });
    $$('[data-pp-empty]', root).forEach(n => { n.hidden = false; });
    if (list) list.hidden = true;
    const basis = $('[data-pp-basis]', root);
    if (basis) basis.textContent = 'Viewing history cleared. Until something is watched, recommendations come from My List.';
    root.dataset.ppCount = '0';
    if (reset) reset.disabled = true;
  }
  function confirmReset() {
    const count = Number(root.dataset.ppCount) || 0;
    const d = el('dialog', 'cb-dialog pp-dialog');
    d.setAttribute('aria-labelledby', 'pp-reset-title');
    const head = el('div', 'cb-dialog-head'), title = el('h2', null, 'Reset recommendations?');
    title.id = 'pp-reset-title';
    head.append(title);
    const body = el('div', 'cb-dialog-body');
    const what = el('ul');
    [
      `Continue Watching for ${name} is emptied on every device.`,
      '“Because you watched” and Top Picks start again. Until something is watched, they come from My List.',
      'Viewing statistics start again from zero.'
    ].forEach(t => what.append(el('li', null, t)));
    const ok = el('button', 'pill on', 'Reset'), cancel = el('button', 'pill', 'Cancel');
    ok.type = cancel.type = 'button';
    const acts = el('div', 'cb-acts');
    acts.append(cancel, ok);
    body.append(
      el('p', null, `This removes ${plural(count, 'title')} from ${name}'s viewing history:`),
      what,
      el('p', 'pp-keep', 'Not changed: My List, your lists, people you follow and the other profiles. You can undo this for 30 seconds afterwards.'),
      acts
    );
    d.append(head, body);
    cancel.onclick = () => d.close();
    d.addEventListener('click', e => { if (e.target === d) d.close(); });
    d.addEventListener('close', () => { d.remove(); reset?.focus(); });
    ok.onclick = async () => {
      ok.disabled = cancel.disabled = true;
      try {
        const { removed } = await send('DELETE', '/api/history?all=1');
        d.close();
        showEmpty();
        offerUndo(`Recommendations reset: removed ${plural(removed.length, 'title')}`, removed, { onUndo: () => location.reload() });
      } catch (e) {
        ok.disabled = cancel.disabled = false;
        toast(e.message);
      }
    };
    document.body.append(d);
    d.showModal();
    cancel.focus();
  }
  reset?.addEventListener('click', confirmReset);
})();
