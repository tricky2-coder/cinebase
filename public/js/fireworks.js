// New Year login fireworks: runs for 5 seconds on every fresh sign-in.
// Sits transparently above the page (including Who's Watching) with zero pointer blocking,
// and cleanly removes itself when finished. Survives an immediate profile switch within those 5s.
(() => {
  const DURATION_MS = 5000;
  const FADE_LEAD_MS = 700;
  const STORE_KEY = 'cb_ny_fireworks_end';
  const root = document.documentElement;
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)');

  const sget = k => { try { return sessionStorage.getItem(k); } catch { return null; } };
  const sset = (k, v) => { try { sessionStorage.setItem(k, v); } catch {} };
  const sdel = k => { try { sessionStorage.removeItem(k); } catch {} };

  const freshLogin = root.hasAttribute('data-ny-fireworks');
  if (freshLogin) root.removeAttribute('data-ny-fireworks');

  // Never show over an active video player unless Who's Watching covers it on login
  if (document.getElementById('player') && root.dataset.wwOpen !== '1') {
    if (freshLogin) sdel(STORE_KEY);
    return;
  }

  let endAt = 0;
  const now0 = Date.now();
  if (freshLogin) {
    endAt = now0 + DURATION_MS;
    sset(STORE_KEY, String(endAt));
  } else {
    const saved = Number(sget(STORE_KEY));
    if (saved > now0 + 450) {
      endAt = Math.min(saved, now0 + DURATION_MS);
    } else {
      if (saved) sdel(STORE_KEY);
      return;
    }
  }

  // Respect OS & CineBase reduced-motion settings (matches christmas.js)
  if (calm.matches || root.dataset.cjMotion === 'reduce') {
    sdel(STORE_KEY);
    return;
  }

  const remainingTotal = Math.max(0, endAt - now0);
  const lite = root.hasAttribute('data-cj-lite');

  // Treat late December as celebrating the incoming year; Jan+ as the current year
  const d = new Date();
  const displayYear = d.getMonth() === 11 ? d.getFullYear() + 1 : d.getFullYear();

  const PALETTES = [
    ['#ffd97d', '#ffae42', '#fff8e7'], // champagne gold
    ['#ff6b8b', '#ffd97d', '#fff0f3'], // rose gold
    ['#66d9ff', '#b8f2ff', '#ffffff'], // ice blue
    ['#b388ff', '#ff7ae2', '#fff0ff'], // aurora violet
    ['#5cffb0', '#ffd97d', '#f0fff8'], // emerald & gold
    ['#ff9f43', '#ff5e57', '#fff4d6'], // warm amber ruby
  ];

  // Create transparent fullscreen canvas & sleek fading New Year pill
  const canvas = document.createElement('canvas');
  canvas.className = 'ny-fireworks';
  canvas.setAttribute('aria-hidden', 'true');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    sdel(STORE_KEY);
    return;
  }

  const banner = document.createElement('div');
  banner.className = 'ny-banner';
  banner.setAttribute('role', 'status');
  banner.setAttribute('aria-live', 'polite');
  const star = document.createElement('span');
  star.className = 'ny-banner-star';
  star.setAttribute('aria-hidden', 'true');
  star.textContent = '✦';
  const label = document.createElement('span');
  label.className = 'ny-banner-text';
  label.textContent = `Happy New Year ${displayYear}`;
  banner.append(star, label);

  document.body.append(canvas, banner);
  requestAnimationFrame(() => banner.classList.add('is-visible'));

  let w = 0;
  let h = 0;
  let dpr = 1;
  const resize = () => {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = window.innerWidth;
    h = window.innerHeight;
    canvas.width = Math.max(1, Math.round(w * dpr));
    canvas.height = Math.max(1, Math.round(h * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resize();
  window.addEventListener('resize', resize, { passive: true });

  const rand = (min, max) => min + Math.random() * (max - min);
  const pick = arr => arr[Math.floor(Math.random() * arr.length)];

  const rockets = [];
  const sparks = [];
  const flashes = [];

  function addFlash(x, y, color, radius) {
    flashes.push({ x, y, color, r: radius, life: 1, decay: rand(2.8, 3.8) });
  }

  function explode(x, y, palette, style) {
    const scale = lite ? 0.62 : 1;
    const burstStyle = style || pick(['peony', 'chrysanthemum', 'willow', 'ring']);
    addFlash(x, y, palette[0], rand(70, 125));

    if (burstStyle === 'ring') {
      const n = Math.round(rand(34, 46) * scale);
      const speed = rand(180, 260);
      for (let i = 0; i < n; i++) {
        const angle = (Math.PI * 2 * i) / n + rand(-0.04, 0.04);
        const spd = speed * rand(0.95, 1.05);
        sparks.push({
          x, y,
          vx: Math.cos(angle) * spd,
          vy: Math.sin(angle) * spd,
          color: i % 3 === 0 ? '#ffffff' : palette[i % palette.length],
          size: rand(1.9, 2.8),
          life: 1,
          decay: rand(0.75, 1.05),
          drag: 0.96,
          gravity: 110,
          twinkle: Math.random() < 0.45,
          trail: [{ x, y }],
          maxTrail: 6,
        });
      }
      // Bright inner core cluster
      const core = Math.round(14 * scale);
      for (let i = 0; i < core; i++) {
        const angle = rand(0, Math.PI * 2);
        const spd = rand(40, 115);
        sparks.push({
          x, y,
          vx: Math.cos(angle) * spd,
          vy: Math.sin(angle) * spd,
          color: palette[1],
          size: rand(1.5, 2.2),
          life: 1,
          decay: rand(0.95, 1.3),
          drag: 0.95,
          gravity: 100,
          twinkle: true,
          trail: [{ x, y }],
          maxTrail: 4,
        });
      }
      return;
    }

    const isWillow = burstStyle === 'willow';
    const isChrys = burstStyle === 'chrysanthemum';
    const count = Math.round((isWillow ? rand(58, 76) : isChrys ? rand(62, 82) : rand(48, 66)) * scale);

    for (let i = 0; i < count; i++) {
      const angle = rand(0, Math.PI * 2);
      const layer = Math.random();
      const baseSpeed = isWillow ? rand(75, 210) : isChrys ? rand(95, 290) : rand(65, 255);
      const spd = baseSpeed * (0.55 + 0.45 * Math.sqrt(layer));
      const color = isWillow
        ? (Math.random() < 0.72 ? '#ffd97d' : '#fff3c4')
        : (Math.random() < 0.16 ? '#ffffff' : palette[Math.floor(Math.random() * palette.length)]);

      sparks.push({
        x, y,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd,
        color,
        size: isWillow ? rand(1.4, 2.2) : rand(1.6, 2.8),
        life: 1,
        decay: isWillow ? rand(0.48, 0.72) : isChrys ? rand(0.62, 0.95) : rand(0.7, 1.08),
        drag: isWillow ? 0.945 : isChrys ? 0.968 : 0.955,
        gravity: isWillow ? 165 : isChrys ? 128 : 135,
        twinkle: isWillow ? Math.random() < 0.68 : Math.random() < 0.35,
        trail: [{ x, y }],
        maxTrail: isWillow ? 8 : isChrys ? 7 : 5,
      });
    }
  }

  function launchRocket(txRatio, tyRatio, palette, style, flightSec) {
    const startX = w * Math.max(0.08, Math.min(0.92, txRatio + rand(-0.07, 0.07)));
    const startY = h + 8;
    const targetX = w * Math.max(0.1, Math.min(0.9, txRatio));
    const targetY = h * Math.max(0.14, Math.min(0.54, tyRatio));
    const dur = flightSec || rand(0.42, 0.68);
    rockets.push({
      x: startX,
      y: startY,
      startX,
      startY,
      targetX,
      targetY,
      elapsed: 0,
      dur,
      palette: palette || pick(PALETTES),
      style: style || null,
      trail: [{ x: startX, y: startY }],
    });
  }

  // Schedule a lively 5-second show (instant opening bursts + steady waves + grand finale)
  const timers = [];
  const after = (ms, fn) => {
    if (ms < 0 || ms > remainingTotal - 650) return;
    timers.push(setTimeout(fn, ms));
  };

  if (freshLogin || remainingTotal > 2200) {
    // Immediate opening salvo so fireworks pop on frame 1
    explode(w * rand(0.24, 0.36), h * rand(0.24, 0.36), PALETTES[0], 'chrysanthemum');
    explode(w * rand(0.64, 0.76), h * rand(0.22, 0.34), PALETTES[1], 'peony');
  } else {
    explode(w * rand(0.35, 0.65), h * rand(0.24, 0.38), pick(PALETTES), 'peony');
  }

  // Choreographed waves relative to remaining time
  const startOffset = freshLogin ? 0 : Math.max(0, DURATION_MS - remainingTotal);
  const cues = [
    [220,  () => launchRocket(0.50, 0.24, PALETTES[2], 'ring', 0.45)],
    [520,  () => launchRocket(0.20, 0.30, PALETTES[3], 'peony', 0.5)],
    [760,  () => launchRocket(0.80, 0.28, PALETTES[4], 'chrysanthemum', 0.52)],
    [1080, () => launchRocket(0.38, 0.20, PALETTES[0], 'willow', 0.56)],
    [1380, () => launchRocket(0.63, 0.26, PALETTES[5], 'peony', 0.5)],
    [1720, () => launchRocket(0.27, 0.24, PALETTES[2], 'chrysanthemum', 0.48)],
    [1960, () => launchRocket(0.73, 0.22, PALETTES[1], 'ring', 0.5)],
    [2300, () => launchRocket(0.49, 0.32, PALETTES[3], 'peony', 0.46)],
    // Grand finale 3-shell spread
    [2620, () => launchRocket(0.22, 0.28, PALETTES[0], 'willow', 0.52)],
    [2700, () => launchRocket(0.50, 0.19, PALETTES[0], 'chrysanthemum', 0.54)],
    [2780, () => launchRocket(0.78, 0.28, PALETTES[1], 'willow', 0.52)],
    [3180, () => launchRocket(0.34, 0.24, PALETTES[2], 'ring', 0.46)],
    [3280, () => launchRocket(0.66, 0.23, PALETTES[4], 'chrysanthemum', 0.48)],
    [3580, () => launchRocket(0.50, 0.26, PALETTES[5], 'willow', 0.46)],
  ];
  for (const [atMs, fn] of cues) {
    const wait = atMs - startOffset;
    if (wait >= 0) after(wait, fn);
  }

  let fading = false;
  let cleaned = false;
  let rafId = 0;
  let lastTs = performance.now();

  const fadeDelay = Math.max(0, remainingTotal - FADE_LEAD_MS);
  timers.push(setTimeout(() => {
    fading = true;
    canvas.classList.add('is-fading');
    banner.classList.add('is-fading');
  }, fadeDelay));

  function cleanup() {
    if (cleaned) return;
    cleaned = true;
    cancelAnimationFrame(rafId);
    for (const id of timers) clearTimeout(id);
    window.removeEventListener('resize', resize);
    calm.removeEventListener('change', onCalmChange);
    sdel(STORE_KEY);
    canvas.remove();
    banner.remove();
  }

  function onCalmChange() {
    if (calm.matches) cleanup();
  }
  calm.addEventListener('change', onCalmChange);

  timers.push(setTimeout(cleanup, remainingTotal + 60));

  function draw(ts) {
    if (cleaned) return;
    const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
    lastTs = ts;

    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'lighter';

    // Update & draw soft radial burst flashes
    for (let i = flashes.length - 1; i >= 0; i--) {
      const f = flashes[i];
      f.life -= f.decay * dt;
      if (f.life <= 0) {
        flashes.splice(i, 1);
        continue;
      }
      const alpha = f.life * f.life * 0.32;
      const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r);
      g.addColorStop(0, `rgba(255, 250, 232, ${alpha.toFixed(3)})`);
      g.addColorStop(0.35, hexAlpha(f.color, alpha * 0.72));
      g.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Update & draw rising rockets
    for (let i = rockets.length - 1; i >= 0; i--) {
      const r = rockets[i];
      r.elapsed += dt;
      const t = Math.min(1, r.elapsed / r.dur);
      const ease = 1 - Math.pow(1 - t, 2.15);
      r.x = r.startX + (r.targetX - r.startX) * ease;
      r.y = r.startY + (r.targetY - r.startY) * ease;
      r.trail.push({ x: r.x, y: r.y });
      if (r.trail.length > 9) r.trail.shift();

      if (r.trail.length > 1) {
        for (let j = 1; j < r.trail.length; j++) {
          const p0 = r.trail[j - 1];
          const p1 = r.trail[j];
          const ratio = j / r.trail.length;
          ctx.strokeStyle = `rgba(255, 236, 178, ${(ratio * 0.65).toFixed(3)})`;
          ctx.lineWidth = ratio * 2.2;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p1.x, p1.y);
          ctx.stroke();
        }
      }

      ctx.fillStyle = 'rgba(255, 250, 224, 0.95)';
      ctx.beginPath();
      ctx.arc(r.x, r.y, 2.2, 0, Math.PI * 2);
      ctx.fill();

      if (t >= 1) {
        explode(r.targetX, r.targetY, r.palette, r.style);
        rockets.splice(i, 1);
      }
    }

    // Update & draw burst sparks with smooth fading trails
    const dragStep = dt * 60;
    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i];
      const drag = Math.pow(s.drag, dragStep);
      s.vx *= drag;
      s.vy = s.vy * drag + s.gravity * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.life -= s.decay * dt;

      if (s.life <= 0) {
        sparks.splice(i, 1);
        continue;
      }

      s.trail.push({ x: s.x, y: s.y });
      if (s.trail.length > s.maxTrail) s.trail.shift();

      const twinkle = s.twinkle && s.life < 0.65 ? (0.45 + 0.55 * Math.sin(ts * 0.032 + i * 2.1)) : 1;
      const alpha = Math.max(0, Math.min(1, s.life * twinkle));

      if (s.trail.length > 1) {
        ctx.strokeStyle = hexAlpha(s.color, alpha * 0.72);
        ctx.lineWidth = s.size * Math.max(0.45, s.life);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(s.trail[0].x, s.trail[0].y);
        for (let j = 1; j < s.trail.length; j++) ctx.lineTo(s.trail[j].x, s.trail[j].y);
        ctx.stroke();
      }

      // Bright incandescent core dot
      ctx.fillStyle = `rgba(255, 255, 255, ${(alpha * 0.88).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.size * 0.55 * Math.max(0.4, s.life), 0, Math.PI * 2);
      ctx.fill();
    }

    if (fading && rockets.length === 0 && sparks.length === 0 && flashes.length === 0) {
      return;
    }
    rafId = requestAnimationFrame(draw);
  }

  function hexAlpha(hex, a) {
    const n = parseInt(hex.slice(1), 16);
    const r = (n >> 16) & 255;
    const g = (n >> 8) & 255;
    const b = n & 255;
    return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, a)).toFixed(3)})`;
  }

  rafId = requestAnimationFrame(draw);
})();
