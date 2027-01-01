// Christmas look, drawn in pixels: snow on top of the menu, a string of lights under it, snow over the page.
// Only loaded while an admin has it on; follows each person's own switch and reduced-motion setting.
(() => {
  const root = document.documentElement;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const PX = 2; // size of one drawn pixel on the menu
  const SVG = 'http://www.w3.org/2000/svg';
  const still = () => calm.matches || root.dataset.cjMotion === 'reduce';

  const svg = (cls, w, h) => {
    const s = document.createElementNS(SVG, 'svg');
    s.setAttribute('class', cls);
    s.setAttribute('viewBox', `0 0 ${w} ${h}`);
    s.setAttribute('width', w * PX);
    s.setAttribute('height', h * PX);
    s.setAttribute('shape-rendering', 'crispEdges');
    s.setAttribute('aria-hidden', 'true');
    return s;
  };
  const path = (parent, fill, d, cls) => {
    const p = document.createElementNS(SVG, 'path');
    p.setAttribute('fill', fill);
    p.setAttribute('d', d);
    if (cls) p.setAttribute('class', cls);
    parent.append(p);
    return p;
  };
  const box = (x, y, w = 1, h = 1) => `M${x} ${y}h${w}v${h}h${-w}z`;
  // The same drift every time, so the snow doesn't jump about when the menu is redrawn
  const noise = seed => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

  // Snow lying along the top edge: a flat layer, small mounds on it, and ends that hang over the corners
  function cap(host, seed) {
    const w = Math.floor(host.offsetWidth / PX);
    const r = Math.min(host.offsetHeight / 2, parseFloat(getComputedStyle(host).borderTopLeftRadius) || 0) / PX;
    if (w < 12) return;
    const H = 14, base = 5, rnd = noise(seed);
    const s = svg('x-cap', w, H);
    // How far down the rounded corner is at column x
    const drop = x => {
      const d = Math.min(x, w - 1 - x);
      return d >= r ? 0 : Math.round(r - Math.sqrt(Math.max(0, r * r - (r - d) ** 2)));
    };
    const edge = Math.max(3, Math.round(r * 0.32));
    const top = new Array(w).fill(0);
    for (let x = edge + 3; x < w - edge - 6;) {
      const len = 6 + Math.floor(rnd() * 10), tall = 1 + Math.floor(rnd() * 2.4);
      for (let i = 0; i < len && x + i < w - edge; i++) top[x + i] = Math.min(tall, Math.min(i, len - 1 - i) + 1);
      x += len + 4 + Math.floor(rnd() * 20);
    }
    let snow = '', shade = '';
    for (let x = edge; x < w - edge; x++) {
      const y = base + drop(x), thick = Math.min(x - edge, w - 1 - edge - x) < 2 ? 1 : 2;
      if (y + thick >= H) continue;
      snow += box(x, y - top[x], 1, thick + top[x]);
      shade += box(x, y + thick);
    }
    path(s, '#fff', snow);
    path(s, '#b9cbf2', shade);
    s.style.top = `${-(base + 1) * PX}px`;
    host.append(s);
  }

  // Wire that sags between its hooks, with a bulb at the bottom of each dip
  const COLOURS = [['#ff3d5a', '#a8142d'], ['#ffc93d', '#a87a08'], ['#46e07c', '#12803d'], ['#4aa8ff', '#1457a8']];
  function lights(host, atTop) {
    const w = Math.floor(host.offsetWidth / PX);
    const pad = atTop ? 2 : Math.max(6, Math.round(host.offsetHeight / PX * 0.42));
    const n = Math.max(3, Math.round((w - pad * 2) / 20));
    const step = (w - pad * 2) / n, H = 13;
    const s = svg('x-lights', w, H);
    let wire = '';
    const wireY = x => { const t = ((x - pad) / (step * 2)) % 1; return Math.round(Math.sin(Math.PI * t) * 2); };
    for (let x = pad; x < w - pad; x++) wire += box(x, wireY(x));
    path(s, '#0f3d2a', wire);
    for (let i = 0; i < n; i++) {
      const x = Math.round(pad + step * (i + 0.5)) - 2, y = wireY(x + 2) + 1;
      const [on, off] = COLOURS[i % COLOURS.length];
      const shape = box(x + 1, y + 1, 3, 1) + box(x, y + 2, 5, 2) + box(x + 1, y + 4, 3, 1) + box(x + 2, y + 5);
      path(s, '#0c1210', box(x + 1, y, 3, 1) + box(x - 1, y + 2, 1, 2) + box(x + 5, y + 2, 1, 2) + box(x, y + 1) + box(x + 4, y + 1) + box(x, y + 4) + box(x + 4, y + 4) + box(x + 1, y + 5) + box(x + 3, y + 5) + box(x + 2, y + 6));
      path(s, off, shape);
      const g = document.createElementNS(SVG, 'g');
      g.setAttribute('class', 'x-bulb');
      g.style.cssText = `--c:${on};--dur:${(1.6 + (i * 7 % 5) * 0.45).toFixed(2)}s;--wait:${(-(i * 5 % 7) * 0.4).toFixed(2)}s`;
      path(g, on, shape);
      path(g, '#fff', box(x + 1, y + 2));
      s.append(g);
    }
    host.append(s);
  }

  // ---------- Snow over the page ----------
  // Drawn on a canvas a third of the window's size and scaled up, so every flake is a square block.
  const SHAPES = [
    [[0, 0]], [[0, 0]], [[0, 0]],
    [[1, 0], [0, 1], [1, 1], [2, 1], [1, 2]],
    [[2, 0], [2, 1], [0, 2], [1, 2], [2, 2], [3, 2], [4, 2], [2, 3], [2, 4], [1, 1], [3, 1], [1, 3], [3, 3]]
  ];
  const lite = () => root.hasAttribute('data-cj-lite'); // set by boot.js on slower devices
  // How strong the snow is (0.1–1, the Settings slider): it sets the canvas opacity in CSS and, here, how many flakes fall
  const level = () => Math.min(1, Math.max(0.1, parseFloat(root.style.getPropertyValue('--snow')) || 0.45));

  // Titles, text and buttons stay clear: a flake fades out as it comes near them
  const CLEAR = '#hero .slide.on .slide-body, #hero .dots, .t-info, .b-head, .panel, .row-head';
  const EDGE = 8; // canvas pixels (24 on screen) over which a flake fades
  let clear = [], dirty = true;
  const measureClear = () => {
    clear = [];
    for (const el of document.querySelectorAll(CLEAR)) {
      const r = el.getBoundingClientRect();
      if (r.width && r.bottom > 0 && r.top < innerHeight) clear.push([r.left / 3, r.top / 3, r.right / 3, r.bottom / 3]);
    }
  };
  const clearance = (x, y) => {
    let k = 1;
    for (const [l, t, r, b] of clear) {
      const d = Math.max(l - x, x - r, t - y, y - b); // below 0 inside the box
      if (d < EDGE) k = Math.min(k, Math.max(0, d) / EDGE);
    }
    return k;
  };
  addEventListener('scroll', () => { dirty = true; }, { passive: true });
  document.addEventListener('cb:slide', () => { dirty = true; });

  let canvas = null, frame = 0, wait = 0, fit = null, run = null;
  const halt = () => { clearTimeout(wait); cancelAnimationFrame(frame); };
  function stopSnow() {
    halt();
    if (fit) removeEventListener('resize', fit);
    canvas?.remove();
    canvas = null;
    run = null;
  }
  function startSnow() {
    if (canvas) return;
    canvas = document.createElement('canvas');
    canvas.className = 'snow';
    canvas.setAttribute('aria-hidden', 'true');
    document.body.append(canvas);
    const ctx = canvas.getContext('2d');
    let w, h, flakes, thin = 1;
    fit = () => {
      w = canvas.width = Math.ceil(innerWidth / 3);
      h = canvas.height = Math.ceil(innerHeight / 3);
      const count = Math.min(70, Math.max(22, Math.round(w / 7))) * (0.5 + level() / 0.9) * (lite() ? 0.6 : 1) * thin;
      flakes = Array.from({ length: Math.round(count) }, () => {
        const shape = SHAPES[Math.floor(Math.random() ** 1.7 * SHAPES.length)];
        const near = shape.length > 1 ? 1 : 0.45 + Math.random() * 0.5;
        return { x: Math.random() * w, y: Math.random() * h, shape, a: near, v: 5 + near * 8 + Math.random() * 4, p: Math.random() * 6.3 };
      });
      dirty = true;
    };
    fit();
    addEventListener('resize', fit);
    let last = 0, steps = 0, late = 0;
    // A step every 40 ms suits the blocky look (60 on phones and slower devices, for the battery). The pause between
    // steps is a timer: asking for every frame and skipping most would keep the browser drawing.
    let pause = matchMedia('(pointer: coarse)').matches || lite() ? 60 : 40;
    const draw = t => {
      wait = setTimeout(() => { frame = requestAnimationFrame(draw); }, pause - 8);
      const gap = t - last;
      const dt = Math.min(0.1, gap / 1000);
      last = t;
      // A device that keeps falling behind gets half the flakes and a slower step, once
      if (thin === 1 && steps++ < 90 && steps > 5 && gap > pause + 45 && ++late > 24) {
        thin = 0.5; pause += 20; fit();
      }
      if (dirty) { dirty = false; measureClear(); }
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = '#fff';
      for (const f of flakes) {
        f.y += f.v * dt;
        f.x += Math.sin(t / 1500 + f.p) * 4 * dt;
        if (f.y > h + 3) { f.y = -5; f.x = Math.random() * w; }
        const k = clear.length ? clearance(f.x + 1, f.y + 1) : 1;
        if (!k) continue;
        ctx.globalAlpha = f.a * k;
        const x = Math.round(f.x), y = Math.round(f.y);
        for (const [dx, dy] of f.shape) ctx.fillRect(x + dx, y + dy, 1, 1);
      }
    };
    run = () => { halt(); frame = requestAnimationFrame(draw); };
    if (!held()) run();
  }
  // Nothing falls while the tab is in the background or a trailer is open on top
  const trailer = document.getElementById('trailer-modal');
  const held = () => document.hidden || Boolean(trailer && !trailer.hidden);
  const hold = () => { if (!canvas) return; if (held()) halt(); else run?.(); };
  document.addEventListener('visibilitychange', hold);
  if (trailer) new MutationObserver(hold).observe(trailer, { attributes: true, attributeFilter: ['hidden'] });

  // ---------- Putting it on the page ----------
  const HOSTS = '.cj-nav-pill, .s-avatar-btn, .cj-dock-nav';
  const shown = el => el.offsetWidth > 0 && getComputedStyle(el).visibility !== 'hidden';
  function trim() {
    document.querySelectorAll('.x-cap, .x-lights').forEach(el => el.remove());
    if (root.dataset.xmas !== 'on') return;
    document.querySelectorAll(HOSTS).forEach((el, i) => { if (shown(el)) cap(el, 4211 + i * 977); });
    const pill = document.querySelector('.cj-nav-pill');
    const hdr = document.querySelector('.cj-hdr');
    if (pill && shown(pill)) lights(pill, false);
    else if (hdr) lights(hdr, true); // phones: the lights hang from the top of the screen
    root.classList.toggle('x-still', still());
  }
  function sync() {
    trim();
    // Never over a film: the player page keeps the trim but not the snow
    if (root.dataset.xmas === 'on' && !still() && !document.getElementById('player')) startSnow();
    else stopSnow();
  }

  // Redraw when the menu changes size (window resized, fonts loaded), once it has settled
  let settle = 0;
  const seen = new Map();
  const ro = new ResizeObserver(list => {
    if (!list.some(e => Math.abs((seen.get(e.target) ?? -99) - e.target.offsetWidth) > 1)) return;
    list.forEach(e => seen.set(e.target, e.target.offsetWidth));
    clearTimeout(settle);
    settle = setTimeout(trim, 120);
  });
  document.querySelectorAll(`${HOSTS}, .cj-hdr`).forEach(el => ro.observe(el));
  document.addEventListener('cb:xmas', sync);
  document.addEventListener('cb:motion', sync); // the Reduce motion switch in Settings, no reload needed
  document.addEventListener('cb:snow', () => { if (canvas) fit(); }); // the snow slider: new number of flakes
  calm.addEventListener('change', sync);
  sync();
})();
