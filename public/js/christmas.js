// Christmas look: light snow over the page and a string of lights on the menu.
// Only loaded while an admin has it on; follows each person's own switch and reduced-motion setting.
(() => {
  const root = document.documentElement;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let canvas = null, frame = 0, onResize = null;

  function lights(on) {
    document.querySelector('.lights')?.remove();
    const pill = document.querySelector('.cj-nav-pill');
    if (!on || !pill) return;
    const el = document.createElement('span');
    el.className = 'lights';
    el.setAttribute('aria-hidden', 'true');
    const colours = ['#ff4d4d', '#ffd24d', '#4dd17a', '#4da6ff', '#ff8ad4'];
    for (let i = 0; i < 18; i++) {
      const b = document.createElement('i');
      b.style.cssText = `--c:${colours[i % colours.length]};--d:${(i % 5) * -0.5}s`;
      el.append(b);
    }
    pill.append(el);
  }

  function stopSnow() {
    cancelAnimationFrame(frame);
    if (onResize) removeEventListener('resize', onResize);
    canvas?.remove();
    canvas = null;
  }
  function startSnow() {
    if (canvas) return;
    canvas = document.createElement('canvas');
    canvas.className = 'snow';
    canvas.setAttribute('aria-hidden', 'true');
    document.body.append(canvas);
    const ctx = canvas.getContext('2d');
    let w, h, flakes;
    onResize = () => {
      w = canvas.width = innerWidth;
      h = canvas.height = innerHeight;
      flakes = Array.from({ length: Math.min(90, Math.round(w / 16)) }, () => ({
        x: Math.random() * w, y: Math.random() * h, r: 0.8 + Math.random() * 2.2, v: 14 + Math.random() * 30, p: Math.random() * 6.3
      }));
    };
    onResize();
    addEventListener('resize', onResize);
    let last = 0;
    const draw = t => {
      frame = requestAnimationFrame(draw);
      if (t - last < 32) return; // 30 frames a second is plenty for snow
      const dt = Math.min(0.1, (t - last) / 1000);
      last = t;
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(255,255,255,.72)';
      ctx.beginPath();
      for (const f of flakes) {
        f.y += f.v * dt;
        f.x += Math.sin(t / 1600 + f.p) * 10 * dt;
        if (f.y > h + 4) { f.y = -4; f.x = Math.random() * w; }
        ctx.moveTo(f.x + f.r, f.y);
        ctx.arc(f.x, f.y, f.r, 0, 6.3);
      }
      ctx.fill();
    };
    frame = requestAnimationFrame(draw);
  }

  function sync() {
    const on = root.dataset.xmas === 'on';
    lights(on);
    // Never over a film: the title page keeps the lights but not the snow
    if (on && !calm.matches && root.dataset.cjMotion !== 'reduce' && !document.getElementById('player')) startSnow();
    else stopSnow();
  }
  document.addEventListener('cb:xmas', sync);
  sync();
})();
