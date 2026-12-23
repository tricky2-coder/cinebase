/* CSP-safe login interactions: snappy pick-up/throw card deck, auto-flow progress, password UX & bfcache reset */
(function () {
  var root = document.documentElement;
  var reducedMotion = function () {
    return root.getAttribute('data-cj-motion') === 'reduce' ||
      (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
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

  /* ---------- Auto-flowing spotlight + Interactive Pick-Up Card Deck ---------- */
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
  var dragging = false;
  var hoverPaused = false;
  var focusPaused = false;
  var throwTimers = typeof WeakMap === 'function' ? new WeakMap() : null;
  var springTimers = typeof WeakMap === 'function' ? new WeakMap() : null;

  function clamp(n, min, max) { return Math.max(min, Math.min(max, n)); }

  function updatePaused() {
    if (showcase) showcase.classList.toggle('is-paused', dragging || hoverPaused || focusPaused || document.hidden || reducedMotion());
  }

  function restartDotProgress(btn) {
    var fill = btn && btn.querySelector('.lg-dot-fill');
    if (!fill) return;
    fill.style.animation = 'none';
    void fill.offsetWidth;
    fill.style.animation = '';
  }

  function clearInlineState(el) {
    if (!el) return;
    el.style.transform = '';
    el.style.opacity = '';
    el.style.filter = '';
    el.style.removeProperty('--sx');
    el.style.removeProperty('--sy');
  }

  function cancelThrowTimer(el) {
    if (!throwTimers || !el) return;
    var t = throwTimers.get(el);
    if (t) { clearTimeout(t); throwTimers.delete(el); }
  }

  function cancelSpringTimer(el) {
    if (!springTimers || !el) return;
    var t = springTimers.get(el);
    if (t) { clearTimeout(t); springTimers.delete(el); }
  }

  function roleFor(idx) {
    if (idx === current) return 'is-active';
    if (total > 1 && idx === (current + 1) % total) return 'is-next';
    if (total > 2 && idx === (current + 2) % total) return 'is-far';
    return 'is-hidden';
  }

  function applyCardRole(el, idx) {
    el.classList.remove('is-active', 'is-next', 'is-far', 'is-hidden', 'is-dragging', 'is-springing');
    el.classList.add(roleFor(idx));
  }

  function getDeckStops() {
    var w = window.innerWidth;
    if (w <= 960 && w > 600) {
      return { nx: 18, ny: 4, nr: 5.5, ns: 0.90, no: 0.32, nb: 0.68, fx: 18, fy: 4, fr: 5.5, fs: 0.90, fo: 0.32, fb: 0.48 };
    }
    if (w <= 1120) {
      return { nx: 34, ny: 5, nr: 6.5, ns: 0.87, no: 0.64, nb: 0.68, fx: 48, fy: 9, fr: 10, fs: 0.74, fo: 0.22, fb: 0.48 };
    }
    return { nx: 34, ny: 5, nr: 6.5, ns: 0.87, no: 0.64, nb: 0.68, fx: 60, fy: 10, fr: 12, fs: 0.75, fo: 0.34, fb: 0.48 };
  }

  function showSlide(index, skipThrownEl) {
    if (!total) return;
    current = ((index % total) + total) % total;

    slides.forEach(function (el, i) {
      var on = i === current;
      el.classList.toggle('is-on', on);
      if (on) el.removeAttribute('aria-hidden');
      else el.setAttribute('aria-hidden', 'true');
    });

    cards.forEach(function (el, i) {
      if (el === skipThrownEl) return;
      cancelThrowTimer(el);
      cancelSpringTimer(el);
      el.classList.remove('is-throwing');
      clearInlineState(el);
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

  if (total > 1) {
    dotBtns.forEach(function (btn) {
      var idx = Number(btn.getAttribute('data-slide-idx'));
      btn.addEventListener('click', function () { showSlide(idx); });
      var fill = btn.querySelector('.lg-dot-fill');
      if (fill) {
        fill.addEventListener('animationend', function () {
          if (idx === current && !dragging && !document.hidden && !reducedMotion()) showSlide(current + 1);
        });
      }
    });

    // Pause only while hovering with a mouse on poster deck or copy text (prevents sticky touch pause)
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

    /* ---------- Pointer pick-up, tilt, peel parallax & race-free throw physics ---------- */
    if (stack) {
      var activeCard = null;
      var nextCard = null;
      var farCard = null;
      var cardRect = null;
      var pointerId = null;
      var startX = 0;
      var startY = 0;
      var lastX = 0;
      var lastT = 0;
      var velX = 0;
      var moved = false;
      var pendingFrame = 0;
      var latestEv = null;
      var stops = getDeckStops();

      function setSheen(card, clientX, clientY, rect) {
        if (!rect || !rect.width || !rect.height) return;
        var sx = clamp(((clientX - rect.left) / rect.width) * 100, 0, 100);
        var sy = clamp(((clientY - rect.top) / rect.height) * 100, 0, 100);
        card.style.setProperty('--sx', sx.toFixed(1) + '%');
        card.style.setProperty('--sy', sy.toFixed(1) + '%');
      }

      function paintDragFrame() {
        pendingFrame = 0;
        if (!dragging || !activeCard || !latestEv) return;
        var dx = latestEv.clientX - startX;
        var dy = latestEv.clientY - startY;
        if (Math.hypot(dx, dy) > 3) moved = true;

        var rot = clamp(dx * 0.055, -18, 18);
        var lift = moved ? 1.035 : 1.015;
        activeCard.style.transform = 'translate3d(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px,0) rotate(' + rot.toFixed(2) + 'deg) scale(' + lift + ')';
        setSheen(activeCard, latestEv.clientX, latestEv.clientY, cardRect);

        var p = clamp(Math.hypot(dx, dy) / 130, 0, 1);
        if (nextCard) {
          var nx = stops.nx * (1 - p);
          var ny = stops.ny * (1 - p);
          var nr = stops.nr * (1 - p);
          var ns = stops.ns + (1 - stops.ns) * p;
          var nb = stops.nb + (1 - stops.nb) * p;
          var no = stops.no + (1 - stops.no) * p;
          nextCard.style.transform = 'translate3d(' + nx.toFixed(2) + '%,' + ny.toFixed(2) + '%,0) rotate(' + nr.toFixed(2) + 'deg) scale(' + ns.toFixed(3) + ')';
          nextCard.style.filter = 'brightness(' + nb.toFixed(2) + ') saturate(' + (0.85 + 0.15 * p).toFixed(2) + ')';
          nextCard.style.opacity = no.toFixed(2);
        }
        if (farCard) {
          var fx = stops.fx + (stops.nx - stops.fx) * p;
          var fy = stops.fy + (stops.ny - stops.fy) * p;
          var fr = stops.fr + (stops.nr - stops.fr) * p;
          var fs = stops.fs + (stops.ns - stops.fs) * p;
          var fb = stops.fb + (stops.nb - stops.fb) * p;
          var fo = stops.fo + (stops.no - stops.fo) * p;
          farCard.style.transform = 'translate3d(' + fx.toFixed(2) + '%,' + fy.toFixed(2) + '%,0) rotate(' + fr.toFixed(2) + 'deg) scale(' + fs.toFixed(3) + ')';
          farCard.style.filter = 'brightness(' + fb.toFixed(2) + ') saturate(' + (0.7 + 0.15 * p).toFixed(2) + ')';
          farCard.style.opacity = fo.toFixed(2);
        }
      }

      stack.addEventListener('pointerdown', function (ev) {
        if (dragging) return;
        var card = ev.target.closest('.lg-poster-card.is-active');
        if (!card || card.classList.contains('is-throwing')) return;
        if (ev.pointerType === 'mouse' && ev.button !== 0) return;

        cancelSpringTimer(card);
        cancelThrowTimer(card);

        // Capture exact visual pose before removing hover so grab never snaps or teleports
        cardRect = card.getBoundingClientRect();
        var startPose = getComputedStyle(card).transform;

        activeCard = card;
        nextCard = cards[(current + 1) % total] || null;
        farCard = total > 2 ? cards[(current + 2) % total] : null;
        stops = getDeckStops();
        pointerId = ev.pointerId;
        startX = lastX = ev.clientX;
        startY = ev.clientY;
        lastT = performance.now();
        velX = 0;
        moved = false;
        latestEv = null;
        dragging = true;

        card.classList.remove('is-springing');
        card.classList.add('is-dragging');
        if (startPose && startPose !== 'none') card.style.transform = startPose;
        stack.classList.add('is-peeling');
        try { card.setPointerCapture(pointerId); } catch (e) {}
        setSheen(card, ev.clientX, ev.clientY, cardRect);
        updatePaused();
      });

      stack.addEventListener('pointermove', function (ev) {
        if (!dragging) {
          var top = cards[current];
          if (top && ev.pointerType === 'mouse' && !top.classList.contains('is-throwing')) {
            setSheen(top, ev.clientX, ev.clientY, top.getBoundingClientRect());
          }
          return;
        }
        if (!activeCard || ev.pointerId !== pointerId) return;

        var now = performance.now();
        var dt = Math.max(now - lastT, 8);
        var instVx = (ev.clientX - lastX) / dt;
        velX = velX * 0.45 + instVx * 0.55;
        lastX = ev.clientX;
        lastT = now;
        if (Math.hypot(ev.clientX - startX, ev.clientY - startY) > 3) moved = true;
        latestEv = ev;

        if (!pendingFrame) pendingFrame = requestAnimationFrame(paintDragFrame);
      });

      function endDrag(ev) {
        if (!dragging || !activeCard) return;
        if (ev && ev.pointerId !== undefined && ev.pointerId !== pointerId) return;
        if (pendingFrame) { cancelAnimationFrame(pendingFrame); pendingFrame = 0; }

        var clientX = (ev && typeof ev.clientX === 'number') ? ev.clientX : lastX;
        var clientY = (ev && typeof ev.clientY === 'number') ? ev.clientY : startY;
        var dx = clientX - startX;
        var dy = clientY - startY;
        var isFresh = (performance.now() - lastT) < 120;
        var effVx = isFresh ? velX : 0;

        var compact = window.innerWidth <= 960;
        var minX = compact ? 56 : 86;
        var minY = compact ? 74 : 104;
        var minV = compact ? 0.36 : 0.44;
        var card = activeCard;
        var cardIdx = cards.indexOf(card);
        var canceled = ev && (ev.type === 'pointercancel' || ev.type === 'lostpointercapture' || ev.type === 'blur');
        var shouldThrow = !canceled && moved && (Math.abs(dx) > minX || Math.abs(dy) > minY || Math.abs(effVx) > minV);

        dragging = false;
        activeCard = null;
        latestEv = null;
        stack.classList.remove('is-peeling');
        card.classList.remove('is-dragging');
        if (pointerId !== null) {
          try { card.releasePointerCapture(pointerId); } catch (e) {}
          pointerId = null;
        }

        if (shouldThrow) {
          var dirX = (dx === 0 && effVx === 0) ? 1 : ((Math.abs(effVx) > 0.3 ? effVx : dx) >= 0 ? 1 : -1);
          var travel = clamp(window.innerWidth * 0.36, 320, 560);
          var throwX = dirX * travel;
          var throwY = clamp(dy * 1.15, -180, 180);
          var throwRot = dirX * 22;

          if (reducedMotion()) {
            clearInlineState(card);
            showSlide(current + 1);
            updatePaused();
            return;
          }

          card.classList.add('is-throwing');
          card.style.transform = 'translate3d(' + throwX.toFixed(0) + 'px,' + throwY.toFixed(0) + 'px,0) rotate(' + throwRot + 'deg) scale(.94)';
          showSlide(current + 1, card);
          updatePaused();

          cancelThrowTimer(card);
          var tt = setTimeout(function () {
            if (throwTimers) throwTimers.delete(card);
            card.classList.remove('is-throwing');
            clearInlineState(card);
            applyCardRole(card, cardIdx);
          }, 320);
          if (throwTimers) throwTimers.set(card, tt);
        } else if (moved) {
          card.classList.add('is-springing');
          clearInlineState(card);
          clearInlineState(nextCard);
          clearInlineState(farCard);
          cancelSpringTimer(card);
          var st = setTimeout(function () {
            if (springTimers) springTimers.delete(card);
            card.classList.remove('is-springing');
          }, 390);
          if (springTimers) springTimers.set(card, st);
          updatePaused();
        } else {
          // Pure tap/zero-movement click: release cleanly with zero jump or stale peek styles
          clearInlineState(card);
          clearInlineState(nextCard);
          clearInlineState(farCard);
          updatePaused();
        }
      }

      stack.addEventListener('pointerup', endDrag);
      stack.addEventListener('pointercancel', endDrag);
      stack.addEventListener('lostpointercapture', endDrag);
      window.addEventListener('blur', function () { endDrag({ type: 'blur' }); });
    }

    document.addEventListener('visibilitychange', updatePaused);
    updatePaused();
  }

  /* ---------- Password toggle, Caps Lock hint & race-free submit state ---------- */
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
    window.addEventListener('pageshow', resetSubmit);
  }
})();
