/* CSP-safe login interactions: 60/120Hz silky damped physics, C¹ ballistic throws, outgoing peel & bfcache sync */
(function () {
  var root = document.documentElement;
  var THEMES = ['default', 'gold', 'ocean', 'emerald', 'purple'];
  var THEME_BG = { default: '#050506', gold: '#0b0701', ocean: '#01070f', emerald: '#010a06', purple: '#070311' };
  var rmQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  var reducedMotion = function () {
    return root.getAttribute('data-cj-motion') === 'reduce' || Boolean(rmQuery && rmQuery.matches);
  };

  /* ---------- Graceful broken image fallback (no inline onerror) ---------- */
  Array.prototype.slice.call(document.querySelectorAll('.lg-poster-card img')).forEach(function (img) {
    var markBroken = function () {
      var card = img.closest('.lg-poster-card');
      if (card) card.classList.add('is-broken');
    };
    img.addEventListener('error', markBroken);
    if (img.complete && img.naturalWidth === 0) markBroken();
  });

  function hideIfBroken(img, onFail) {
    var handle = function () {
      img.style.display = 'none';
      if (onFail) onFail();
    };
    img.addEventListener('error', handle);
    if (img.complete && img.naturalWidth === 0) handle();
  }
  Array.prototype.slice.call(document.querySelectorAll('.lg-amb-art img, .lg-card-tint img')).forEach(function (img) {
    hideIfBroken(img);
  });
  Array.prototype.slice.call(document.querySelectorAll('.lg-hero-bg img')).forEach(function (img) {
    hideIfBroken(img, function () {
      var left = document.querySelectorAll('.lg-hero-bg img:not([style*="display: none"])').length;
      if (!left) document.body.classList.remove('has-backdrop', 'has-all-backdrops');
    });
  });

  /* ---------- Math helpers (frame-rate independent 60/120/144Hz) ---------- */
  function clamp(n, min, max) { return Math.max(min, Math.min(max, n)); }
  function damp(cur, target, lambda, dt) {
    return cur + (target - cur) * (1 - Math.exp(-lambda * dt));
  }
  function springStep(cur, target, vel, omega, zeta, dt) {
    var d = cur - target;
    var e, c1, c2, nextD, nextV;
    if (zeta < 1) {
      var wd = omega * Math.sqrt(1 - zeta * zeta);
      e = Math.exp(-zeta * omega * dt);
      c1 = d;
      c2 = (vel + zeta * omega * d) / wd;
      var cs = Math.cos(wd * dt);
      var sn = Math.sin(wd * dt);
      nextD = e * (c1 * cs + c2 * sn);
      nextV = e * ((c2 * wd - c1 * zeta * omega) * cs - (c1 * wd + c2 * zeta * omega) * sn);
    } else {
      e = Math.exp(-omega * dt);
      c1 = d;
      c2 = vel + omega * d;
      nextD = e * (c1 + c2 * dt);
      nextV = e * (vel - c2 * omega * dt);
    }
    return { x: target + nextD, v: nextV };
  }
  function parseTransform(str) {
    if (!str || str === 'none') return { x: 0, y: 0, r: 0, s: 1 };
    try {
      if (typeof DOMMatrixReadOnly === 'function') {
        var m = new DOMMatrixReadOnly(str);
        return {
          x: m.m41 || 0,
          y: m.m42 || 0,
          r: Math.atan2(m.m12, m.m11) * (180 / Math.PI),
          s: Math.hypot(m.m11, m.m12) || 1
        };
      }
    } catch (e) {}
    var mt = str.match(/matrix\(([^)]+)\)/);
    if (!mt) return { x: 0, y: 0, r: 0, s: 1 };
    var p = mt[1].split(',').map(Number);
    return {
      x: p[4] || 0,
      y: p[5] || 0,
      r: Math.atan2(p[1], p[0]) * (180 / Math.PI),
      s: Math.hypot(p[0], p[1]) || 1
    };
  }
  function parseFilter(str, defB, defSat) {
    var b = defB;
    var sat = defSat;
    if (str && str !== 'none') {
      var bm = str.match(/brightness\(([0-9.]+)\)/);
      var sm = str.match(/saturate\(([0-9.]+)\)/);
      if (bm) b = Number(bm[1]);
      if (sm) sat = Number(sm[1]);
    }
    return { b: b, sat: sat };
  }
  function getPointerVel(samples, now) {
    while (samples.length > 2 && now - samples[0].t > 90) samples.shift();
    if (samples.length < 2) return { vx: 0, vy: 0, fresh: false };
    var a = samples[0];
    var b = samples[samples.length - 1];
    var dt = (b.t - a.t) / 1000;
    if (dt <= 0.004 || now - b.t > 100) return { vx: 0, vy: 0, fresh: false };
    return {
      vx: clamp((b.x - a.x) / dt, -2600, 2600),
      vy: clamp((b.y - a.y) / dt, -2600, 2600),
      fresh: true
    };
  }

  /* ---------- Auto-flowing spotlight + Interactive Silky Card Deck ---------- */
  var slides = Array.prototype.slice.call(document.querySelectorAll('.lg-slide'));
  var cards = Array.prototype.slice.call(document.querySelectorAll('.lg-poster-card'));
  var ambImgs = Array.prototype.slice.call(document.querySelectorAll('.lg-amb-art img'));
  var tintImgs = Array.prototype.slice.call(document.querySelectorAll('.lg-card-tint img'));
  var heroImgs = Array.prototype.slice.call(document.querySelectorAll('.lg-hero-bg img'));
  var dotBtns = Array.prototype.slice.call(document.querySelectorAll('.lg-dot-btn'));
  var numText = document.getElementById('lg-num-text');
  var showcase = document.querySelector('.lg-showcase');
  var visualWrap = document.querySelector('.lg-visual-wrap');
  var copyEl = document.getElementById('lg-copy');
  var stack = document.getElementById('lg-stack');

  var total = slides.length;
  var current = 0;
  var hoverPaused = false;
  var focusPaused = false;
  var hoveringStack = false;
  var mode = 'idle'; // 'idle' | 'hover' | 'drag' | 'spring' | 'throw'
  var rafId = 0;
  var lastFrame = 0;
  var abortSpring = null;
  var leaveTimers = typeof WeakMap === 'function' ? new WeakMap() : null;

  function updatePaused() {
    var active = mode === 'drag' || mode === 'throw';
    if (showcase) showcase.classList.toggle('is-paused', active || hoverPaused || focusPaused || document.hidden || reducedMotion());
  }

  function restartDotProgress(btn) {
    var fill = btn && btn.querySelector('.lg-dot-fill');
    if (!fill) return;
    if (typeof fill.getAnimations === 'function') {
      var anims = fill.getAnimations();
      if (anims && anims.length) {
        anims.forEach(function (a) { a.currentTime = 0; a.play(); });
        return;
      }
    }
    fill.style.animation = 'none';
    void fill.offsetWidth;
    fill.style.animation = '';
  }

  function clearInlineState(el, keepSheen) {
    if (!el) return;
    el.style.transform = '';
    el.style.opacity = '';
    el.style.filter = '';
    if (!keepSheen) {
      el.style.removeProperty('--sx');
      el.style.removeProperty('--sy');
    }
  }

  function cancelLeaveTimer(el) {
    if (!leaveTimers || !el) return;
    var t = leaveTimers.get(el);
    if (t) { clearTimeout(t); leaveTimers.delete(el); }
  }

  function roleFor(idx) {
    if (idx === current) return 'is-active';
    if (total > 1 && idx === (current + 1) % total) return 'is-next';
    if (total > 2 && idx === (current + 2) % total) return 'is-far';
    return 'is-hidden';
  }

  function applyCardRole(el, idx) {
    el.classList.remove('is-active', 'is-next', 'is-far', 'is-hidden', 'is-dragging', 'is-springing', 'is-leaving', 'is-leaving-back');
    el.classList.add(roleFor(idx));
  }

  // Park thrown or leaving card cleanly in its new role without swooping across the deck
  function parkCardSilently(el, idx) {
    if (!el) return;
    cancelLeaveTimer(el);
    el.style.transition = 'none';
    el.classList.remove('is-throwing', 'is-leaving', 'is-leaving-back', 'is-dragging', 'is-springing');
    el.style.transform = '';
    el.style.filter = '';
    el.style.removeProperty('--sx');
    el.style.removeProperty('--sy');
    el.style.opacity = '0';
    applyCardRole(el, idx);
    void el.offsetWidth;
    el.style.transition = '';
    el.style.opacity = '';
  }

  function getDeckStops() {
    var w = window.innerWidth;
    if (w <= 960 && w > 600) {
      return { nx: 18, ny: 4, nr: 5.5, ns: 0.90, no: 0.32, nb: 0.68, nsat: 0.85, fx: 18, fy: 4, fr: 5.5, fs: 0.90, fo: 0.32, fb: 0.48, fsat: 0.70 };
    }
    if (w <= 1120) {
      return { nx: 34, ny: 5, nr: 6.5, ns: 0.87, no: 0.64, nb: 0.68, nsat: 0.85, fx: 48, fy: 9, fr: 10, fs: 0.74, fo: 0.22, fb: 0.48, fsat: 0.70 };
    }
    return { nx: 34, ny: 5, nr: 6.5, ns: 0.87, no: 0.64, nb: 0.68, nsat: 0.85, fx: 60, fy: 10, fr: 12, fs: 0.75, fo: 0.34, fb: 0.48, fsat: 0.70 };
  }

  function showSlide(index, skipThrownEl) {
    if (!total) return;
    if (mode === 'spring' && abortSpring) abortSpring();
    var prev = current;
    var next = ((index % total) + total) % total;
    var goingBack = ((prev - next + total) % total) < (total / 2) && next !== (prev + 1) % total;
    current = next;

    slides.forEach(function (el, i) {
      var on = i === current;
      el.classList.toggle('is-on', on);
      if (on) el.removeAttribute('aria-hidden');
      else el.setAttribute('aria-hidden', 'true');
    });

    var leavingCard = (!skipThrownEl && prev !== current && !reducedMotion()) ? cards[prev] : null;
    cards.forEach(function (el, i) {
      if (el === skipThrownEl) return;
      if (el === leavingCard) {
        cancelLeaveTimer(el);
        clearInlineState(el);
        el.classList.remove('is-active', 'is-next', 'is-far', 'is-hidden', 'is-dragging', 'is-springing', 'is-throwing');
        el.classList.add('is-leaving');
        if (goingBack) el.classList.add('is-leaving-back');
        var lt = setTimeout(function () {
          if (leaveTimers) leaveTimers.delete(el);
          parkCardSilently(el, i);
        }, 390);
        if (leaveTimers) leaveTimers.set(el, lt);
        return;
      }
      cancelLeaveTimer(el);
      el.classList.remove('is-throwing', 'is-leaving', 'is-leaving-back');
      clearInlineState(el, hoveringStack && i === current);
      applyCardRole(el, i);
    });

    ambImgs.forEach(function (el) { el.classList.toggle('is-on', Number(el.getAttribute('data-slide-idx')) === current); });
    tintImgs.forEach(function (el) { el.classList.toggle('is-on', Number(el.getAttribute('data-slide-idx')) === current); });
    heroImgs.forEach(function (el) { el.classList.toggle('is-on', Number(el.getAttribute('data-slide-idx')) === current); });

    dotBtns.forEach(function (btn, i) {
      var on = i === current;
      btn.classList.toggle('is-on', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      if (on) restartDotProgress(btn);
    });

    if (numText) numText.textContent = String(current + 1);
  }

  /* ---------- Single self-terminating rAF physics loop ---------- */
  if (total > 1) {
    dotBtns.forEach(function (btn) {
      var idx = Number(btn.getAttribute('data-slide-idx'));
      btn.addEventListener('click', function () {
        if (mode === 'drag' || mode === 'throw') return;
        showSlide(idx);
      });
      var fill = btn.querySelector('.lg-dot-fill');
      if (fill) {
        fill.addEventListener('animationend', function () {
          if (idx === current && mode !== 'drag' && mode !== 'throw' && !document.hidden && !reducedMotion()) {
            showSlide(current + 1);
          }
        });
      }
    });

    [visualWrap, copyEl].forEach(function (zone) {
      if (!zone) return;
      zone.addEventListener('pointerenter', function (ev) {
        if (ev.pointerType === 'mouse') { hoverPaused = true; updatePaused(); }
      });
      zone.addEventListener('pointerleave', function (ev) {
        if (ev.pointerType === 'mouse') { hoverPaused = false; updatePaused(); }
      });
    });
    if (showcase) {
      showcase.addEventListener('focusin', function (ev) {
        try { focusPaused = Boolean(ev.target && ev.target.matches && ev.target.matches(':focus-visible')); }
        catch (e) { focusPaused = false; }
        updatePaused();
      });
      showcase.addEventListener('focusout', function (ev) {
        if (!showcase.contains(ev.relatedTarget)) { focusPaused = false; updatePaused(); }
      });
    }

    if (stack) {
      stack.classList.add('has-deck-fx');
      var stops = getDeckStops();
      var hoverRect = null;
      var activeCard = null;
      var nextCard = null;
      var farCard = null;
      var throwCard = null;
      var throwCardIdx = -1;
      var throwAge = 0;
      var throwVert = false;
      var throwDir = 1;
      var pointerId = null;
      var startX = 0;
      var startY = 0;
      var dragDx = 0;
      var dragDy = 0;
      var moved = false;
      var samples = [];

      // Live active card pose & velocity
      var cardS = { x: 0, y: 0, r: 0, s: 1, vx: 0, vy: 0, vr: 0 };
      var sheen = { sx: 50, sy: 20 };
      var cursor = { hx: 0, hy: 0, px: 50, py: 20 };
      var nextS = { x: stops.nx, y: stops.ny, r: stops.nr, s: stops.ns, o: stops.no, b: stops.nb, sat: stops.nsat };
      var farS = { x: stops.fx, y: stops.fy, r: stops.fr, s: stops.fs, o: stops.fo, b: stops.fb, sat: stops.fsat };

      function applyCardPose(el, st) {
        el.style.transform = 'translate3d(' + st.x.toFixed(2) + 'px,' + st.y.toFixed(2) + 'px,0) rotate(' + st.r.toFixed(2) + 'deg) scale(' + st.s.toFixed(4) + ')';
      }
      function applyBackPose(el, st) {
        el.style.transform = 'translate3d(' + st.x.toFixed(2) + '%,' + st.y.toFixed(2) + '%,0) rotate(' + st.r.toFixed(2) + 'deg) scale(' + st.s.toFixed(4) + ')';
        el.style.opacity = st.o.toFixed(3);
        el.style.filter = 'brightness(' + st.b.toFixed(3) + ') saturate(' + st.sat.toFixed(3) + ')';
      }
      function canHoverFx() {
        return hoveringStack && window.innerWidth > 960 && !reducedMotion();
      }
      function hoverTarget() {
        if (!canHoverFx()) return { x: 0, y: 0, r: 0, s: 1 };
        return { x: cursor.hx * 4, y: -6 + cursor.hy * 3, r: cursor.hx * 1.4, s: 1.018 };
      }
      function nextRestTarget() {
        if (canHoverFx()) {
          return { x: stops.nx + 3, y: stops.ny - 0.5, r: stops.nr + 1, s: stops.ns + 0.015, o: Math.min(stops.no + 0.08, 1), b: stops.nb + 0.06, sat: stops.nsat + 0.05 };
        }
        return { x: stops.nx, y: stops.ny, r: stops.nr, s: stops.ns, o: stops.no, b: stops.nb, sat: stops.nsat };
      }
      function farRestTarget() {
        return { x: stops.fx, y: stops.fy, r: stops.fr, s: stops.fs, o: stops.fo, b: stops.fb, sat: stops.fsat };
      }
      function captureBackState(el, def) {
        if (!el) return { x: def.x, y: def.y, r: def.r, s: def.s, o: def.o, b: def.b, sat: def.sat };
        var cs = getComputedStyle(el);
        var t = parseTransform(cs.transform);
        var ow = el.offsetWidth || 1;
        var oh = el.offsetHeight || 1;
        var f = parseFilter(cs.filter, def.b, def.sat);
        return {
          x: (t.x / ow) * 100,
          y: (t.y / oh) * 100,
          r: t.r,
          s: t.s,
          o: Number(cs.opacity) || def.o,
          b: f.b,
          sat: f.sat
        };
      }
      function wakeLoop() {
        if (rafId) return;
        lastFrame = performance.now();
        rafId = requestAnimationFrame(tick);
      }
      function stopLoop() {
        if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
      }
      abortSpring = function () {
        stopLoop();
        clearInlineState(activeCard, hoveringStack);
        clearInlineState(nextCard);
        clearInlineState(farCard);
        if (activeCard) activeCard.classList.remove('is-springing');
        activeCard = nextCard = farCard = null;
        mode = 'idle';
      };

      function tick(now) {
        rafId = 0;
        var dt = clamp((now - lastFrame) / 1000, 0, 0.05);
        lastFrame = now;
        var w = window.innerWidth;
        var useNext = w > 600;
        var useFar = w > 960;

        if (mode === 'hover') {
          var top = cards[current];
          if (!top || top.classList.contains('is-throwing') || top.classList.contains('is-leaving') || reducedMotion()) {
            mode = 'idle';
            return;
          }
          var ht = hoverTarget();
          var nrt = nextRestTarget();
          cardS.x = damp(cardS.x, ht.x, 14.0, dt);
          cardS.y = damp(cardS.y, ht.y, 14.0, dt);
          cardS.r = damp(cardS.r, ht.r, 14.0, dt);
          cardS.s = damp(cardS.s, ht.s, 14.0, dt);
          sheen.sx = damp(sheen.sx, cursor.px, 14.0, dt);
          sheen.sy = damp(sheen.sy, cursor.py, 14.0, dt);
          applyCardPose(top, cardS);
          top.style.setProperty('--sx', sheen.sx.toFixed(1) + '%');
          top.style.setProperty('--sy', sheen.sy.toFixed(1) + '%');

          var nEl = total > 1 ? cards[(current + 1) % total] : null;
          if (nEl && useNext && !nEl.classList.contains('is-leaving')) {
            nextS.x = damp(nextS.x, nrt.x, 14.0, dt);
            nextS.y = damp(nextS.y, nrt.y, 14.0, dt);
            nextS.r = damp(nextS.r, nrt.r, 14.0, dt);
            nextS.s = damp(nextS.s, nrt.s, 14.0, dt);
            nextS.o = damp(nextS.o, nrt.o, 14.0, dt);
            nextS.b = damp(nextS.b, nrt.b, 14.0, dt);
            nextS.sat = damp(nextS.sat, nrt.sat, 14.0, dt);
            applyBackPose(nEl, nextS);
          }

          var settled = Math.abs(cardS.x - ht.x) < 0.08 && Math.abs(cardS.y - ht.y) < 0.08 &&
            Math.abs(cardS.r - ht.r) < 0.04 && Math.abs(sheen.sx - cursor.px) < 0.2 && Math.abs(sheen.sy - cursor.py) < 0.2 &&
            (!nEl || !useNext || Math.abs(nextS.x - nrt.x) < 0.08);
          if (!settled) rafId = requestAnimationFrame(tick);
          return;
        }

        if (mode === 'drag' && activeCard) {
          if (reducedMotion()) {
            cardS.x = dragDx;
            cardS.y = 0;
            cardS.r = 0;
            cardS.s = 1;
            applyCardPose(activeCard, cardS);
            return;
          }
          var tx = dragDx;
          var ty = dragDy;
          var tr = clamp(dragDx * 0.055, -18, 18);
          var ts = moved ? 1.035 : 1.022;
          var ox = cardS.x;
          var oy = cardS.y;
          var or = cardS.r;
          cardS.x = damp(cardS.x, tx, 28.0, dt);
          cardS.y = damp(cardS.y, ty, 28.0, dt);
          cardS.r = damp(cardS.r, tr, 19.7, dt);
          cardS.s = damp(cardS.s, ts, 19.7, dt);
          if (dt > 0.001) {
            cardS.vx = (cardS.x - ox) / dt;
            cardS.vy = (cardS.y - oy) / dt;
            cardS.vr = (cardS.r - or) / dt;
          }
          applyCardPose(activeCard, cardS);

          sheen.sx = damp(sheen.sx, cursor.px, 16.5, dt);
          sheen.sy = damp(sheen.sy, cursor.py, 16.5, dt);
          activeCard.style.setProperty('--sx', sheen.sx.toFixed(1) + '%');
          activeCard.style.setProperty('--sy', sheen.sy.toFixed(1) + '%');

          var p = clamp(Math.hypot(dragDx, dragDy) / 130, 0, 1);
          if (nextCard && useNext) {
            nextS.x = damp(nextS.x, stops.nx * (1 - p), 19.7, dt);
            nextS.y = damp(nextS.y, stops.ny * (1 - p), 19.7, dt);
            nextS.r = damp(nextS.r, stops.nr * (1 - p), 19.7, dt);
            nextS.s = damp(nextS.s, stops.ns + (1 - stops.ns) * p, 19.7, dt);
            nextS.o = damp(nextS.o, stops.no + (1 - stops.no) * p, 19.7, dt);
            nextS.b = damp(nextS.b, stops.nb + (1 - stops.nb) * p, 19.7, dt);
            nextS.sat = damp(nextS.sat, stops.nsat + (1 - stops.nsat) * p, 19.7, dt);
            applyBackPose(nextCard, nextS);
          }
          if (farCard && useFar) {
            farS.x = damp(farS.x, stops.fx + (stops.nx - stops.fx) * p, 19.7, dt);
            farS.y = damp(farS.y, stops.fy + (stops.ny - stops.fy) * p, 19.7, dt);
            farS.r = damp(farS.r, stops.fr + (stops.nr - stops.fr) * p, 19.7, dt);
            farS.s = damp(farS.s, stops.fs + (stops.ns - stops.fs) * p, 19.7, dt);
            farS.o = damp(farS.o, stops.fo + (stops.no - stops.fo) * p, 19.7, dt);
            farS.b = damp(farS.b, stops.fb + (stops.nb - stops.fb) * p, 19.7, dt);
            farS.sat = damp(farS.sat, stops.fsat + (stops.nsat - stops.fsat) * p, 19.7, dt);
            applyBackPose(farCard, farS);
          }
          rafId = requestAnimationFrame(tick);
          return;
        }

        if (mode === 'spring' && activeCard) {
          var tgt = hoverTarget();
          var sx = springStep(cardS.x, tgt.x, cardS.vx, 19, 0.80, dt);
          var sy = springStep(cardS.y, tgt.y, cardS.vy, 19, 0.80, dt);
          var sr = springStep(cardS.r, tgt.r, cardS.vr, 19, 0.80, dt);
          var ss = springStep(cardS.s, tgt.s, 0, 21, 0.86, dt);
          cardS.x = sx.x; cardS.vx = sx.v;
          cardS.y = sy.x; cardS.vy = sy.v;
          cardS.r = sr.x; cardS.vr = sr.v;
          cardS.s = ss.x;
          applyCardPose(activeCard, cardS);

          var nTgt = nextRestTarget();
          if (nextCard && useNext) {
            nextS.x = damp(nextS.x, nTgt.x, 18, dt);
            nextS.y = damp(nextS.y, nTgt.y, 18, dt);
            nextS.r = damp(nextS.r, nTgt.r, 18, dt);
            nextS.s = damp(nextS.s, nTgt.s, 18, dt);
            nextS.o = damp(nextS.o, nTgt.o, 18, dt);
            nextS.b = damp(nextS.b, nTgt.b, 18, dt);
            nextS.sat = damp(nextS.sat, nTgt.sat, 18, dt);
            applyBackPose(nextCard, nextS);
          }
          var fTgt = farRestTarget();
          if (farCard && useFar) {
            farS.x = damp(farS.x, fTgt.x, 18, dt);
            farS.y = damp(farS.y, fTgt.y, 18, dt);
            farS.r = damp(farS.r, fTgt.r, 18, dt);
            farS.s = damp(farS.s, fTgt.s, 18, dt);
            farS.o = damp(farS.o, fTgt.o, 18, dt);
            farS.b = damp(farS.b, fTgt.b, 18, dt);
            farS.sat = damp(farS.sat, fTgt.sat, 18, dt);
            applyBackPose(farCard, farS);
          }

          var done = Math.abs(cardS.x - tgt.x) < 0.1 && Math.abs(cardS.y - tgt.y) < 0.1 &&
            Math.abs(cardS.r - tgt.r) < 0.04 && Math.abs(cardS.s - tgt.s) < 0.001 &&
            Math.hypot(cardS.vx, cardS.vy) < 4;
          if (!done) {
            rafId = requestAnimationFrame(tick);
          } else {
            var released = activeCard;
            released.classList.remove('is-springing');
            clearInlineState(farCard);
            farCard = null;
            activeCard = null;
            if (!canHoverFx()) {
              clearInlineState(released);
              clearInlineState(nextCard);
              nextCard = null;
              cardS = { x: 0, y: 0, r: 0, s: 1, vx: 0, vy: 0, vr: 0 };
              mode = 'idle';
            } else {
              mode = 'hover';
            }
            updatePaused();
          }
          return;
        }

        if (mode === 'throw' && throwCard) {
          throwAge += dt;
          var minSpeed = 1050;
          var curV = throwVert ? cardS.vy : cardS.vx;
          if (Math.abs(curV) < minSpeed) {
            var boost = Math.min(minSpeed - Math.abs(curV), 4200 * dt);
            if (throwVert) cardS.vy += throwDir * boost;
            else cardS.vx += throwDir * boost;
          }
          var drag = Math.exp(-2.2 * dt);
          cardS.x += cardS.vx * dt;
          cardS.y += cardS.vy * dt + 360 * throwAge * dt;
          cardS.vx *= drag;
          cardS.vy *= drag;
          cardS.r += clamp(cardS.vx * 0.032, -95, 95) * dt;
          cardS.s = damp(cardS.s, 0.94, 6.0, dt);

          var u = clamp((throwAge - 0.05) / 0.29, 0, 1);
          var op = 1 - u * u * (3 - 2 * u);
          applyCardPose(throwCard, cardS);
          throwCard.style.opacity = op.toFixed(3);

          if (throwAge >= 0.34 || op <= 0.005) {
            var doneCard = throwCard;
            var doneIdx = throwCardIdx;
            throwCard = null;
            parkCardSilently(doneCard, doneIdx);
            mode = canHoverFx() ? 'hover' : 'idle';
            if (mode === 'hover') {
              var newTop = cards[current];
              var nt = newTop ? parseTransform(getComputedStyle(newTop).transform) : { x: 0, y: 0, r: 0, s: 1 };
              cardS = { x: nt.x, y: nt.y, r: nt.r, s: nt.s, vx: 0, vy: 0, vr: 0 };
              nextS = captureBackState(total > 1 ? cards[(current + 1) % total] : null, { x: stops.nx, y: stops.ny, r: stops.nr, s: stops.ns, o: stops.no, b: stops.nb, sat: stops.nsat });
              wakeLoop();
            }
            updatePaused();
          } else {
            rafId = requestAnimationFrame(tick);
          }
        }
      }

      /* ---------- Mouse hover & sheen on untransformed .lg-stack ---------- */
      function updateCursor(clientX, clientY) {
        if (!hoverRect || !hoverRect.width || !hoverRect.height) hoverRect = stack.getBoundingClientRect();
        var nx = clamp((clientX - hoverRect.left) / hoverRect.width, 0, 1);
        var ny = clamp((clientY - hoverRect.top) / hoverRect.height, 0, 1);
        cursor.hx = (nx - 0.5) * 2;
        cursor.hy = (ny - 0.5) * 2;
        cursor.px = nx * 100;
        cursor.py = ny * 100;
      }

      stack.addEventListener('pointerenter', function (ev) {
        if (ev.pointerType !== 'mouse' || window.innerWidth <= 960) return;
        hoveringStack = true;
        hoverRect = stack.getBoundingClientRect();
        stack.classList.add('is-hovered');
        updateCursor(ev.clientX, ev.clientY);
        if (mode === 'idle' && !reducedMotion()) {
          var top = cards[current];
          if (top) {
            var t = parseTransform(getComputedStyle(top).transform);
            cardS = { x: t.x, y: t.y, r: t.r, s: t.s, vx: 0, vy: 0, vr: 0 };
          }
          nextS = captureBackState(total > 1 ? cards[(current + 1) % total] : null, { x: stops.nx, y: stops.ny, r: stops.nr, s: stops.ns, o: stops.no, b: stops.nb, sat: stops.nsat });
          sheen.sx = cursor.px;
          sheen.sy = cursor.py;
          mode = 'hover';
          wakeLoop();
        }
      });

      stack.addEventListener('pointerleave', function (ev) {
        if (ev.pointerType !== 'mouse') return;
        hoveringStack = false;
        hoverRect = null;
        stack.classList.remove('is-hovered');
        if (mode === 'hover') {
          var top = cards[current];
          if (top) {
            activeCard = top;
            nextCard = total > 1 ? cards[(current + 1) % total] : null;
            farCard = null;
            mode = 'spring';
            wakeLoop();
          } else {
            mode = 'idle';
          }
        }
      });

      stack.addEventListener('pointerdown', function (ev) {
        if (mode === 'drag' || mode === 'throw') return;
        var card = ev.target.closest('.lg-poster-card.is-active');
        if (!card || card.classList.contains('is-leaving')) return;
        if (ev.pointerType === 'mouse' && ev.button !== 0) return;

        // Catch live pose seamlessly (zero jump whether hovering, springing, or idle)
        hoverRect = stack.getBoundingClientRect();
        if (mode === 'spring' || mode === 'hover') {
          // keep live cardS / nextS as-is!
        } else {
          var t = parseTransform(getComputedStyle(card).transform);
          cardS = { x: t.x, y: t.y, r: t.r, s: t.s, vx: 0, vy: 0, vr: 0 };
        }
        stops = getDeckStops();
        activeCard = card;
        nextCard = total > 1 ? cards[(current + 1) % total] : null;
        farCard = total > 2 ? cards[(current + 2) % total] : null;
        [nextCard, farCard].forEach(function (bc) {
          if (!bc) return;
          if (bc.classList.contains('is-leaving')) {
            cancelLeaveTimer(bc);
            bc.classList.remove('is-leaving', 'is-leaving-back');
            applyCardRole(bc, cards.indexOf(bc));
          }
        });
        if (mode !== 'spring' && mode !== 'hover') {
          nextS = captureBackState(nextCard, { x: stops.nx, y: stops.ny, r: stops.nr, s: stops.ns, o: stops.no, b: stops.nb, sat: stops.nsat });
        }
        farS = captureBackState(farCard, { x: stops.fx, y: stops.fy, r: stops.fr, s: stops.fs, o: stops.fo, b: stops.fb, sat: stops.fsat });

        pointerId = ev.pointerId;
        startX = ev.clientX;
        startY = ev.clientY;
        dragDx = 0;
        dragDy = 0;
        moved = false;
        samples = [{ x: ev.clientX, y: ev.clientY, t: performance.now() }];
        updateCursor(ev.clientX, ev.clientY);
        if (mode === 'idle') { sheen.sx = cursor.px; sheen.sy = cursor.py; }

        card.classList.remove('is-springing');
        card.classList.add('is-dragging');
        stack.classList.add('is-peeling');
        mode = 'drag';
        try { card.setPointerCapture(pointerId); } catch (e) {}
        updatePaused();
        wakeLoop();
      });

      stack.addEventListener('pointermove', function (ev) {
        if (mode === 'drag' && activeCard && ev.pointerId === pointerId) {
          var list = typeof ev.getCoalescedEvents === 'function' ? ev.getCoalescedEvents() : null;
          if (list && list.length) {
            for (var i = 0; i < list.length; i++) {
              samples.push({ x: list[i].clientX, y: list[i].clientY, t: list[i].timeStamp || performance.now() });
            }
          } else {
            samples.push({ x: ev.clientX, y: ev.clientY, t: performance.now() });
          }
          dragDx = ev.clientX - startX;
          dragDy = ev.clientY - startY;
          if (Math.hypot(dragDx, dragDy) > 3) moved = true;
          updateCursor(ev.clientX, ev.clientY);
          wakeLoop();
          return;
        }
        if (ev.pointerType === 'mouse' && hoveringStack && window.innerWidth > 960) {
          updateCursor(ev.clientX, ev.clientY);
          if (mode === 'idle' && !reducedMotion()) mode = 'hover';
          if (mode === 'hover') wakeLoop();
        }
      });

      function endDrag(ev) {
        if (mode !== 'drag' || !activeCard) return;
        if (ev && ev.pointerId !== undefined && ev.pointerId !== pointerId) return;

        var now = performance.now();
        var pv = getPointerVel(samples, now);
        var vx = pv.fresh ? (Math.abs(pv.vx) > Math.abs(cardS.vx) ? pv.vx : cardS.vx) : cardS.vx;
        var vy = pv.fresh ? (Math.abs(pv.vy) > Math.abs(cardS.vy) ? pv.vy : cardS.vy) : cardS.vy;

        var compact = window.innerWidth <= 960;
        var minX = compact ? 56 : 86;
        var minY = compact ? 74 : 104;
        var projX = dragDx + vx * 0.18;
        var projY = dragDy + vy * 0.18;
        var pullingBack = Math.abs(dragDx) > Math.abs(dragDy) && (dragDx * vx < -350 * Math.abs(dragDx));
        var canceled = ev && (ev.type === 'pointercancel' || ev.type === 'lostpointercapture' || ev.type === 'blur');
        var shouldThrow = !canceled && moved && !pullingBack && (
          Math.abs(projX) > minX * 1.15 ||
          Math.abs(projY) > minY * 1.15 ||
          Math.abs(dragDx) > minX ||
          Math.abs(dragDy) > minY
        );

        var card = activeCard;
        var cardIdx = cards.indexOf(card);
        stack.classList.remove('is-peeling');
        card.classList.remove('is-dragging');
        if (pointerId !== null) {
          try { card.releasePointerCapture(pointerId); } catch (e) {}
          pointerId = null;
        }

        if (shouldThrow) {
          if (reducedMotion()) {
            activeCard = null;
            mode = 'idle';
            clearInlineState(card);
            showSlide(current + 1);
            updatePaused();
            return;
          }
          throwVert = Math.abs(vy) > Math.abs(vx) * 1.4 && Math.abs(dragDy) > Math.abs(dragDx);
          throwDir = throwVert
            ? ((Math.abs(vy) > 250 ? vy : dragDy) >= 0 ? 1 : -1)
            : ((Math.abs(vx) > 250 ? vx : dragDx) >= 0 ? 1 : -1);
          cardS.vx = vx;
          cardS.vy = vy;
          throwCard = card;
          throwCardIdx = cardIdx;
          throwAge = 0;
          activeCard = null;
          card.classList.add('is-throwing');
          showSlide(current + 1, card);
          mode = 'throw';
          updatePaused();
          wakeLoop();
        } else if (reducedMotion()) {
          activeCard = null;
          mode = 'idle';
          clearInlineState(card);
          clearInlineState(nextCard);
          clearInlineState(farCard);
          updatePaused();
        } else {
          // Smooth damped spring directly back to live hover pose (zero double-jump!)
          cardS.vx = pv.fresh ? 0.4 * cardS.vx + 0.6 * pv.vx : 0;
          cardS.vy = pv.fresh ? 0.4 * cardS.vy + 0.6 * pv.vy : 0;
          card.classList.add('is-springing');
          mode = 'spring';
          updatePaused();
          wakeLoop();
        }
      }

      stack.addEventListener('pointerup', endDrag);
      stack.addEventListener('pointercancel', endDrag);
      stack.addEventListener('lostpointercapture', endDrag);
      window.addEventListener('blur', function () { endDrag({ type: 'blur' }); });
      window.addEventListener('resize', function () {
        hoverRect = null;
        stops = getDeckStops();
        if (window.innerWidth <= 960 && mode === 'hover') {
          stopLoop();
          hoveringStack = false;
          stack.classList.remove('is-hovered');
          cards.forEach(function (el) { clearInlineState(el); });
          mode = 'idle';
        }
      });
    }

    if (rmQuery && rmQuery.addEventListener) {
      rmQuery.addEventListener('change', function () {
        if (reducedMotion() && mode !== 'idle') {
          stopLoop();
          if (pointerId !== null && activeCard) {
            try { activeCard.releasePointerCapture(pointerId); } catch (e) {}
            pointerId = null;
          }
          if (stack) stack.classList.remove('is-peeling', 'is-hovered');
          activeCard = nextCard = farCard = throwCard = null;
          mode = 'idle';
          cards.forEach(function (el, i) { parkCardSilently(el, i); });
        }
        updatePaused();
      });
    }
    document.addEventListener('visibilitychange', updatePaused);
    updatePaused();
  }

  /* ---------- Password toggle, Caps Lock hint & race-free submit + bfcache sync ---------- */
  var pwInput = document.getElementById('login-password');
  var pwToggle = document.getElementById('btn-toggle-pw');
  var capsHint = document.getElementById('caps-hint');
  var form = document.getElementById('login-form');
  var submitBtn = document.getElementById('btn-login-submit');
  var submitText = document.getElementById('login-submit-text');
  var spinner = document.getElementById('login-spinner');
  var submitting = false;

  if (pwInput && pwToggle) {
    pwToggle.addEventListener('click', function () {
      var show = pwInput.type === 'password';
      pwInput.type = show ? 'text' : 'password';
      pwToggle.setAttribute('aria-pressed', show ? 'true' : 'false');
      pwToggle.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
      pwInput.focus();
    });

    var updateCaps = function (ev) {
      if (!capsHint || typeof ev.getModifierState !== 'function') return;
      capsHint.hidden = !ev.getModifierState('CapsLock');
    };
    pwInput.addEventListener('keydown', updateCaps);
    pwInput.addEventListener('keyup', updateCaps);
    pwInput.addEventListener('blur', function () { if (capsHint) capsHint.hidden = true; });
  }

  function resetSubmit() {
    submitting = false;
    if (!submitBtn) return;
    submitBtn.classList.remove('is-loading');
    submitBtn.removeAttribute('aria-busy');
    if (submitText) submitText.textContent = 'Sign in';
    if (spinner) spinner.hidden = true;
  }

  function syncBfcachePrefs() {
    try {
      var layout = localStorage.getItem('cb_login_layout') === 'backdrop' ? 'backdrop' : 'stack';
      var gradRaw = localStorage.getItem('cb_login_gradient');
      var grad = (gradRaw === 'random' || gradRaw === 'theme') ? gradRaw : 'blend';
      var rawT = localStorage.getItem('cb_cj_theme');
      var saved = THEMES.indexOf(rawT) >= 0 ? rawT : 'default';
      var active = saved;
      if (grad === 'random') {
        var sess = sessionStorage.getItem('cb_session_theme');
        if (THEMES.indexOf(sess) >= 0) active = sess;
      } else {
        sessionStorage.removeItem('cb_session_theme');
      }
      root.dataset.lgLayout = layout;
      root.dataset.lgGrad = grad;
      root.dataset.cjTheme = active;
      var meta = document.getElementById('lg-theme-color');
      if (meta) meta.setAttribute('content', grad === 'blend' ? '#050506' : (THEME_BG[active] || '#050506'));
    } catch (e) {}
  }

  if (form && submitBtn) {
    form.addEventListener('submit', function (ev) {
      if (submitting) { ev.preventDefault(); return; }
      if (!form.checkValidity()) return;
      submitting = true;
      submitBtn.classList.add('is-loading');
      submitBtn.setAttribute('aria-busy', 'true');
      if (submitText) submitText.textContent = 'Signing in…';
      if (spinner) spinner.hidden = false;
    });
    window.addEventListener('pageshow', function (ev) {
      resetSubmit();
      if (ev && ev.persisted) syncBfcachePrefs();
    });
  }
})();
