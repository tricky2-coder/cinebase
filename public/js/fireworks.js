// Grand New Year homepage fireworks: runs ONLY on the home page right after selecting a profile,
// and only from 31 December to 7 January (the viewer's own date).
// Never plays on /login or while Who's Watching is open. Transparent canvas, zero pointer blocking,
// and cleans itself up completely after ~5.2 seconds.
(() => {
  const DURATION_MS = 5200;
  const FADE_LEAD_MS = 850;
  const STORE_KEY = 'cb_ny_fireworks';
  const root = document.documentElement;
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)');

  const sget = k => { try { return sessionStorage.getItem(k); } catch { return null; } };
  const sdel = k => { try { sessionStorage.removeItem(k); } catch {} };

  const isHome = () => /^\/?$/.test(location.pathname);
  const wwIsOpen = () => root.dataset.wwOpen === '1' || document.body.classList.contains('ww-active');
  const shouldCalm = () => calm.matches || root.dataset.cjMotion === 'reduce';

  const isNewYear = d => (d.getMonth() === 11 && d.getDate() === 31) || (d.getMonth() === 0 && d.getDate() <= 7);

  let activeCleanup = null;

  function launchShow() {
    if (!isNewYear(new Date())) return;
    if (!isHome() || wwIsOpen()) return;
    if (shouldCalm()) return;

    if (activeCleanup) activeCleanup();

    const lite = root.hasAttribute('data-cj-lite');
    const scale = lite ? 0.58 : 1;

    const d = new Date();
    const displayYear = d.getMonth() === 11 ? d.getFullYear() + 1 : d.getFullYear();

    const PALETTES = [
      ['#ffd97d', '#ffae42', '#fff8e7'], // champagne gold
      ['#ff5e8a', '#ffd97d', '#fff0f5'], // rose gold
      ['#5ce1ff', '#b8f2ff', '#ffffff'], // electric ice blue
      ['#c288ff', '#ff70e2', '#fff0ff'], // aurora violet
      ['#4dffb8', '#ffd97d', '#effff8'], // emerald & gold
      ['#ff9f43', '#ff5252', '#fff3cf'], // fiery amber ruby
      ['#fff0a8', '#ffd166', '#ffffff'], // royal diamond gold
    ];

    const canvas = document.createElement('canvas');
    canvas.className = 'ny-fireworks';
    canvas.setAttribute('aria-hidden', 'true');
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const banner = document.createElement('div');
    banner.className = 'ny-banner';
    banner.setAttribute('role', 'status');
    banner.setAttribute('aria-live', 'polite');
    const starL = document.createElement('span');
    starL.className = 'ny-banner-star';
    starL.setAttribute('aria-hidden', 'true');
    starL.textContent = '✦';
    const label = document.createElement('span');
    label.className = 'ny-banner-text';
    label.textContent = `Happy New Year ${displayYear}`;
    const starR = document.createElement('span');
    starR.className = 'ny-banner-star';
    starR.setAttribute('aria-hidden', 'true');
    starR.textContent = '✦';
    banner.append(starL, label, starR);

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
    const hexAlpha = (hex, a) => {
      const n = parseInt(hex.slice(1), 16);
      return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${Math.max(0, Math.min(1, a)).toFixed(3)})`;
    };

    const rockets = [];
    const sparks = [];
    const flashes = [];
    const embers = []; // ambient rocket trail embers

    const addFlash = (x, y, color, radius, intensity = 0.42) => {
      flashes.push({ x, y, color, r: radius, intensity, life: 1, decay: rand(2.0, 2.9) });
    };

    // Secondary mini-crackles for crossette & grand finale shells
    const miniCrack = (x, y, color) => {
      const n = Math.round((lite ? 6 : 11));
      for (let i = 0; i < n; i++) {
        const ang = (Math.PI * 2 * i) / n + rand(-0.18, 0.18);
        const spd = rand(45, 115);
        sparks.push({
          x, y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          color: Math.random() < 0.35 ? '#ffffff' : color,
          size: rand(1.3, 2.1),
          life: 1,
          decay: rand(1.25, 1.75),
          drag: 0.93,
          gravity: 115,
          twinkle: true,
          splitAt: -1,
          trail: [{ x, y }],
          maxTrail: 5,
        });
      }
      addFlash(x, y, color, rand(26, 44), 0.24);
    };

    function explode(x, y, palette, style, sizeBoost = 1) {
      const burstStyle = style || pick(['chrysanthemum', 'doubleRing', 'willow', 'palm', 'crossette', 'brocade']);
      const radiusFactor = sizeBoost * (w < 640 ? 0.72 : Math.min(1.25, Math.max(0.92, w / 1280)));

      // Rich atmospheric sky bloom
      addFlash(x, y, palette[0], rand(125, 210) * radiusFactor, Math.min(0.55, 0.38 * sizeBoost));

      if (burstStyle === 'doubleRing') {
        const outerN = Math.round(rand(52, 64) * scale);
        const outerSpd = rand(265, 345) * radiusFactor;
        for (let i = 0; i < outerN; i++) {
          const ang = (Math.PI * 2 * i) / outerN + rand(-0.03, 0.03);
          const spd = outerSpd * rand(0.96, 1.04);
          sparks.push({
            x, y,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd,
            color: i % 4 === 0 ? '#ffffff' : palette[0],
            size: rand(2.3, 3.3),
            life: 1,
            decay: rand(0.62, 0.85),
            drag: 0.962,
            gravity: 96,
            twinkle: Math.random() < 0.45,
            splitAt: -1,
            trail: [{ x, y }],
            maxTrail: 9,
          });
        }
        const innerN = Math.round(rand(32, 42) * scale);
        const innerSpd = outerSpd * 0.54;
        for (let i = 0; i < innerN; i++) {
          const ang = (Math.PI * 2 * i) / innerN + rand(-0.04, 0.04);
          const spd = innerSpd * rand(0.94, 1.06);
          sparks.push({
            x, y,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd,
            color: i % 2 === 0 ? '#ffffff' : palette[1],
            size: rand(1.9, 2.8),
            life: 1,
            decay: rand(0.75, 1.02),
            drag: 0.955,
            gravity: 105,
            twinkle: true,
            splitAt: -1,
            trail: [{ x, y }],
            maxTrail: 7,
          });
        }
        return;
      }

      if (burstStyle === 'palm') {
        const fronds = Math.round(rand(12, 16) * (lite ? 0.75 : 1));
        for (let f = 0; f < fronds; f++) {
          const baseAng = (Math.PI * 2 * f) / fronds + rand(-0.1, 0.1);
          const baseSpd = rand(240, 340) * radiusFactor;
          // Each frond is a thick head + trailing cluster
          for (let k = 0; k < 5; k++) {
            const frac = 1 - k * 0.12;
            const ang = baseAng + rand(-0.035, 0.035);
            sparks.push({
              x, y,
              vx: Math.cos(ang) * baseSpd * frac,
              vy: Math.sin(ang) * baseSpd * frac,
              color: k === 0 ? '#fff9e6' : (k % 2 ? '#ffd97d' : palette[1]),
              size: k === 0 ? 3.8 : rand(2.1, 3.0),
              life: 1,
              decay: rand(0.45, 0.68),
              drag: 0.958,
              gravity: 190,
              twinkle: k > 1,
              splitAt: -1,
              trail: [{ x, y }],
              maxTrail: 13,
            });
          }
        }
        // Center crackle fill
        const fill = Math.round(32 * scale);
        for (let i = 0; i < fill; i++) {
          const ang = rand(0, Math.PI * 2);
          const spd = rand(50, 145) * radiusFactor;
          sparks.push({
            x, y,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd,
            color: '#fff3c4',
            size: rand(1.6, 2.4),
            life: 1,
            decay: rand(0.85, 1.25),
            drag: 0.945,
            gravity: 135,
            twinkle: true,
            splitAt: -1,
            trail: [{ x, y }],
            maxTrail: 6,
          });
        }
        return;
      }

      if (burstStyle === 'crossette') {
        const count = Math.round(rand(22, 28) * (lite ? 0.65 : 1));
        for (let i = 0; i < count; i++) {
          const ang = (Math.PI * 2 * i) / count + rand(-0.1, 0.1);
          const spd = rand(180, 295) * radiusFactor;
          sparks.push({
            x, y,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd,
            color: i % 3 === 0 ? '#ffffff' : palette[i % palette.length],
            size: rand(2.6, 3.5),
            life: 1,
            decay: rand(0.75, 0.98),
            drag: 0.96,
            gravity: 118,
            twinkle: false,
            splitAt: rand(0.36, 0.56),
            trail: [{ x, y }],
            maxTrail: 9,
          });
        }
        return;
      }

      const isWillow = burstStyle === 'willow';
      const isBrocade = burstStyle === 'brocade';
      const baseCount = isBrocade ? rand(115, 145) : isWillow ? rand(95, 125) : rand(88, 118);
      const count = Math.round(baseCount * scale);

      for (let i = 0; i < count; i++) {
        const ang = rand(0, Math.PI * 2);
        const layer = Math.random();
        const rawSpd = isWillow
          ? rand(95, 290)
          : isBrocade
            ? rand(110, 385)
            : rand(105, 360);
        const spd = rawSpd * radiusFactor * (0.48 + 0.52 * Math.sqrt(layer));
        const color = isWillow
          ? (Math.random() < 0.72 ? '#ffd97d' : '#fff5d1')
          : isBrocade
            ? (Math.random() < 0.55 ? '#ffd97d' : Math.random() < 0.5 ? '#ffffff' : palette[1])
            : (Math.random() < 0.18 ? '#ffffff' : palette[Math.floor(Math.random() * palette.length)]);

        sparks.push({
          x, y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          color,
          size: isWillow ? rand(1.7, 2.6) : isBrocade ? rand(1.9, 3.0) : rand(1.9, 3.2),
          life: 1,
          decay: isWillow ? rand(0.38, 0.62) : isBrocade ? rand(0.45, 0.72) : rand(0.55, 0.85),
          drag: isWillow ? 0.942 : isBrocade ? 0.955 : 0.962,
          gravity: isWillow ? 168 : isBrocade ? 148 : 122,
          twinkle: isWillow || isBrocade ? Math.random() < 0.78 : Math.random() < 0.42,
          splitAt: -1,
          trail: [{ x, y }],
          maxTrail: isWillow ? 13 : isBrocade ? 11 : 10,
        });
      }
    }

    function launchRocket(txRatio, tyRatio, palette, style, flightSec, sizeBoost = 1) {
      const startX = w * Math.max(0.06, Math.min(0.94, txRatio + rand(-0.06, 0.06)));
      const startY = h + 12;
      const targetX = w * Math.max(0.09, Math.min(0.91, txRatio));
      const targetY = h * Math.max(0.14, Math.min(0.52, tyRatio));
      rockets.push({
        x: startX,
        y: startY,
        startX,
        startY,
        targetX,
        targetY,
        elapsed: 0,
        dur: flightSec || rand(0.42, 0.66),
        palette: palette || pick(PALETTES),
        style: style || null,
        sizeBoost,
        trail: [{ x: startX, y: startY }],
      });
    }

    const timers = [];
    const after = (ms, fn) => timers.push(setTimeout(fn, ms));

    // ---------- GRAND CHOREOGRAPHY (5.2s) ----------
    // 0ms: Instant wide 3-shell opening fanfare right as the homepage greets you
    explode(w * 0.22, h * 0.30, PALETTES[0], 'willow', 1.15);
    explode(w * 0.50, h * 0.22, PALETTES[2], 'doubleRing', 1.25);
    explode(w * 0.78, h * 0.30, PALETTES[1], 'chrysanthemum', 1.15);

    // Wave 1: Rapid climbing bursts across the whole horizon
    const cues = [
      [180,  () => launchRocket(0.15, 0.26, PALETTES[3], 'palm', 0.44, 1.05)],
      [300,  () => launchRocket(0.85, 0.26, PALETTES[4], 'crossette', 0.46, 1.05)],
      [460,  () => launchRocket(0.36, 0.20, PALETTES[1], 'chrysanthemum', 0.48, 1.1)],
      [580,  () => launchRocket(0.64, 0.22, PALETTES[5], 'doubleRing', 0.48, 1.1)],

      // Wave 2: Golden crown & crossette interplay
      [880,  () => launchRocket(0.50, 0.25, PALETTES[6], 'brocade', 0.5, 1.25)],
      [1020, () => launchRocket(0.24, 0.32, PALETTES[2], 'crossette', 0.46, 1.05)],
      [1140, () => launchRocket(0.76, 0.31, PALETTES[3], 'chrysanthemum', 0.48, 1.05)],

      // Wave 3: Full-sky rhythm
      [1480, () => launchRocket(0.18, 0.22, PALETTES[0], 'willow', 0.5, 1.1)],
      [1580, () => launchRocket(0.42, 0.28, PALETTES[4], 'palm', 0.48, 1.1)],
      [1680, () => launchRocket(0.62, 0.20, PALETTES[1], 'doubleRing', 0.46, 1.12)],
      [1780, () => launchRocket(0.84, 0.24, PALETTES[5], 'crossette', 0.5, 1.1)],

      // GRAND FINALE: 5-shell panoramic sweep
      [2260, () => launchRocket(0.14, 0.30, PALETTES[0], 'willow', 0.5, 1.2)],
      [2340, () => launchRocket(0.32, 0.22, PALETTES[2], 'doubleRing', 0.52, 1.18)],
      [2420, () => launchRocket(0.50, 0.18, PALETTES[6], 'brocade', 0.56, 1.42)],
      [2500, () => launchRocket(0.68, 0.22, PALETTES[1], 'doubleRing', 0.52, 1.18)],
      [2580, () => launchRocket(0.86, 0.30, PALETTES[0], 'willow', 0.5, 1.2)],

      // Encore curtain: twin shimmering palms + center crossette shower
      [3040, () => launchRocket(0.28, 0.24, PALETTES[0], 'brocade', 0.5, 1.25)],
      [3140, () => launchRocket(0.72, 0.24, PALETTES[1], 'brocade', 0.5, 1.25)],
      [3260, () => launchRocket(0.50, 0.28, PALETTES[3], 'crossette', 0.46, 1.2)],
      [3480, () => launchRocket(0.50, 0.20, PALETTES[6], 'willow', 0.46, 1.32)],
    ];
    for (const [ms, fn] of cues) after(ms, fn);

    let fading = false;
    let cleaned = false;
    let rafId = 0;
    let lastTs = performance.now();

    after(DURATION_MS - FADE_LEAD_MS, () => {
      fading = true;
      canvas.classList.add('is-fading');
      banner.classList.add('is-fading');
    });

    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      cancelAnimationFrame(rafId);
      for (const id of timers) clearTimeout(id);
      window.removeEventListener('resize', resize);
      calm.removeEventListener('change', onCalmChange);
      canvas.remove();
      banner.remove();
      if (activeCleanup === cleanup) activeCleanup = null;
    };
    activeCleanup = cleanup;

    function onCalmChange() {
      if (calm.matches) cleanup();
    }
    calm.addEventListener('change', onCalmChange);

    after(DURATION_MS + 80, cleanup);

    function draw(ts) {
      if (cleaned) return;
      const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
      lastTs = ts;
      const dragStep = dt * 60;

      ctx.globalCompositeOperation = 'source-over';
      ctx.clearRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'lighter';

      // Soft atmospheric sky bloom halos
      for (let i = flashes.length - 1; i >= 0; i--) {
        const f = flashes[i];
        f.life -= f.decay * dt;
        if (f.life <= 0) {
          flashes.splice(i, 1);
          continue;
        }
        const alpha = f.life * f.life * f.intensity;
        const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r);
        g.addColorStop(0, `rgba(255, 250, 232, ${alpha.toFixed(3)})`);
        g.addColorStop(0.32, hexAlpha(f.color, alpha * 0.72));
        g.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Rocket tail ember shed particles
      for (let i = embers.length - 1; i >= 0; i--) {
        const e = embers[i];
        e.x += e.vx * dt;
        e.y += e.vy * dt;
        e.vy += 80 * dt;
        e.life -= e.decay * dt;
        if (e.life <= 0) {
          embers.splice(i, 1);
          continue;
        }
        ctx.fillStyle = `rgba(255, 224, 150, ${(e.life * 0.7).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.size * e.life, 0, Math.PI * 2);
        ctx.fill();
      }

      // Rising rockets with glowing comet tails
      for (let i = rockets.length - 1; i >= 0; i--) {
        const r = rockets[i];
        r.elapsed += dt;
        const t = Math.min(1, r.elapsed / r.dur);
        const ease = 1 - Math.pow(1 - t, 2.2);
        r.x = r.startX + (r.targetX - r.startX) * ease;
        r.y = r.startY + (r.targetY - r.startY) * ease;
        r.trail.push({ x: r.x, y: r.y });
        if (r.trail.length > 11) r.trail.shift();

        if (Math.random() < (lite ? 0.35 : 0.7)) {
          embers.push({
            x: r.x + rand(-2, 2),
            y: r.y + rand(0, 4),
            vx: rand(-22, 22),
            vy: rand(15, 55),
            size: rand(1.1, 2.1),
            life: 1,
            decay: rand(2.1, 3.3),
          });
        }

        if (r.trail.length > 1) {
          for (let j = 1; j < r.trail.length; j++) {
            const p0 = r.trail[j - 1];
            const p1 = r.trail[j];
            const ratio = j / r.trail.length;
            ctx.strokeStyle = `rgba(255, 238, 184, ${(ratio * 0.78).toFixed(3)})`;
            ctx.lineWidth = ratio * 2.8;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(p0.x, p0.y);
            ctx.lineTo(p1.x, p1.y);
            ctx.stroke();
          }
        }

        ctx.fillStyle = 'rgba(255, 252, 232, 0.98)';
        ctx.beginPath();
        ctx.arc(r.x, r.y, 2.8, 0, Math.PI * 2);
        ctx.fill();

        if (t >= 1) {
          explode(r.targetX, r.targetY, r.palette, r.style, r.sizeBoost);
          rockets.splice(i, 1);
        }
      }

      // Grand burst sparks with silk-smooth fading trails & crossette splits
      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i];
        const drag = Math.pow(s.drag, dragStep);
        s.vx *= drag;
        s.vy = s.vy * drag + s.gravity * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.life -= s.decay * dt;

        if (s.splitAt > 0 && s.life <= s.splitAt) {
          miniCrack(s.x, s.y, s.color);
          sparks.splice(i, 1);
          continue;
        }
        if (s.life <= 0) {
          sparks.splice(i, 1);
          continue;
        }

        s.trail.push({ x: s.x, y: s.y });
        if (s.trail.length > s.maxTrail) s.trail.shift();

        const twinkle = s.twinkle && s.life < 0.72
          ? (0.38 + 0.62 * Math.sin(ts * 0.036 + i * 2.3))
          : 1;
        const alpha = Math.max(0, Math.min(1, s.life * twinkle));

        if (s.trail.length > 1) {
          ctx.strokeStyle = hexAlpha(s.color, alpha * 0.78);
          ctx.lineWidth = s.size * Math.max(0.45, s.life);
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(s.trail[0].x, s.trail[0].y);
          for (let j = 1; j < s.trail.length; j++) ctx.lineTo(s.trail[j].x, s.trail[j].y);
          ctx.stroke();
        }

        ctx.fillStyle = `rgba(255, 255, 255, ${(alpha * 0.92).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.size * 0.6 * Math.max(0.4, s.life), 0, Math.PI * 2);
        ctx.fill();
      }

      if (fading && !rockets.length && !sparks.length && !flashes.length && !embers.length) {
        return;
      }
      rafId = requestAnimationFrame(draw);
    }

    rafId = requestAnimationFrame(draw);
  }

  // Trigger on landing on / right after selecting a profile (consumes flag so reload won't replay)
  if (isHome() && !wwIsOpen() && sget(STORE_KEY) === '1') {
    sdel(STORE_KEY);
    launchShow();
  }

  // Trigger in-place when clicking the already-active profile on / closes Who's Watching
  window.addEventListener('cb:fireworks', launchShow);
})();
