/* CSP-safe login interactions: theme switcher, spotlight carousel, swipe/keys, password UX & bfcache reset */
(function () {
  var root = document.documentElement;
  var THEME_COLORS = {
    default: '#050506',
    gold: '#0b0701',
    ocean: '#01070f',
    emerald: '#010a06',
    purple: '#070311'
  };

  var reducedMotion = function () {
    return root.getAttribute('data-cj-motion') === 'reduce' ||
      (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  };

  /* ---------- Theme-color meta + pre-auth theme picker (race-safe VT) ---------- */
  var themeMeta = document.getElementById('lg-theme-color');
  var themeBtns = Array.prototype.slice.call(document.querySelectorAll('[data-cj-set-theme]'));
  var vtSeq = 0;

  function syncThemeUI(theme) {
    var active = THEME_COLORS[theme] ? theme : 'default';
    if (themeMeta) themeMeta.setAttribute('content', THEME_COLORS[active]);
    themeBtns.forEach(function (btn) {
      btn.setAttribute('aria-pressed', btn.getAttribute('data-cj-set-theme') === active ? 'true' : 'false');
    });
  }

  function applyTheme(theme) {
    var next = THEME_COLORS[theme] ? theme : 'default';
    var cur = root.getAttribute('data-cj-theme') || 'default';
    if (next === cur) return;

    var update = function () {
      root.setAttribute('data-cj-theme', next);
      try { localStorage.setItem('cb_cj_theme', next); } catch (e) {}
      syncThemeUI(next);
    };
    if (document.startViewTransition && !document.hidden && !reducedMotion()) {
      var seq = ++vtSeq;
      root.classList.add('vt-theme');
      var vt = document.startViewTransition(update);
      if (vt && vt.ready && vt.ready.catch) vt.ready.catch(function () {});
      var cleanup = function () {
        if (seq === vtSeq) root.classList.remove('vt-theme');
      };
      if (vt && vt.finished && vt.finished.finally) vt.finished.finally(cleanup);
      else setTimeout(cleanup, 460);
    } else {
      update();
    }
  }

  syncThemeUI(root.getAttribute('data-cj-theme') || 'default');
  themeBtns.forEach(function (btn) {
    btn.addEventListener('click', function () {
      applyTheme(btn.getAttribute('data-cj-set-theme'));
    });
  });

  window.addEventListener('storage', function (ev) {
    if (ev.key === 'cb_cj_theme') {
      var next = THEME_COLORS[ev.newValue] ? ev.newValue : 'default';
      root.setAttribute('data-cj-theme', next);
      syncThemeUI(next);
    } else if (ev.key === 'cb_cj_motion') {
      root.setAttribute('data-cj-motion', ev.newValue || 'normal');
    }
  });

  /* ---------- Graceful broken image fallback across every layer (no inline onerror) ---------- */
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
      var remaining = document.querySelectorAll('.lg-hero-bg img:not([style*="display: none"])').length;
      if (!remaining) {
        document.body.classList.remove('has-backdrop', 'backdrop-stage');
      }
    });
  });

  /* ---------- Spotlight carousel (animationend-synced progress + keyboard + swipe) ---------- */
  var slides = Array.prototype.slice.call(document.querySelectorAll('.lg-slide'));
  var cards = Array.prototype.slice.call(document.querySelectorAll('.lg-poster-card'));
  var ambImgs = Array.prototype.slice.call(document.querySelectorAll('.lg-amb-art img'));
  var tintImgs = Array.prototype.slice.call(document.querySelectorAll('.lg-card-tint img'));
  var heroImgs = Array.prototype.slice.call(document.querySelectorAll('.lg-hero-bg img'));
  var dotBtns = Array.prototype.slice.call(document.querySelectorAll('.lg-dot-btn'));
  var numText = document.getElementById('lg-num-text');
  var showcase = document.querySelector('.lg-showcase');
  var controls = document.querySelector('.lg-controls');
  var prevBtn = document.getElementById('lg-prev');
  var nextBtn = document.getElementById('lg-next');

  var total = slides.length;
  var current = 0;

  function restartDotProgress(btn) {
    var fill = btn && btn.querySelector('.lg-dot-fill');
    if (!fill) return;
    fill.style.animation = 'none';
    void fill.offsetWidth;
    fill.style.animation = '';
  }

  function showSlide(index) {
    if (!total) return;
    current = ((index % total) + total) % total;

    slides.forEach(function (el, i) {
      var on = i === current;
      el.classList.toggle('is-on', on);
      if (on) el.removeAttribute('aria-hidden');
      else el.setAttribute('aria-hidden', 'true');
    });

    var next1 = (current + 1) % total;
    var next2 = (current + 2) % total;
    cards.forEach(function (el, i) {
      el.classList.remove('is-active', 'is-next', 'is-far', 'is-hidden');
      if (i === current) el.classList.add('is-active');
      else if (total > 1 && i === next1) el.classList.add('is-next');
      else if (total > 2 && i === next2) el.classList.add('is-far');
      else el.classList.add('is-hidden');
    });

    ambImgs.forEach(function (el) {
      el.classList.toggle('is-on', Number(el.getAttribute('data-slide-idx')) === current);
    });
    tintImgs.forEach(function (el) {
      el.classList.toggle('is-on', Number(el.getAttribute('data-slide-idx')) === current);
    });
    heroImgs.forEach(function (el) {
      el.classList.toggle('is-on', Number(el.getAttribute('data-slide-idx')) === current);
    });

    dotBtns.forEach(function (btn, i) {
      var on = i === current;
      btn.classList.toggle('is-on', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      if (on) restartDotProgress(btn);
    });

    if (numText) numText.textContent = String(current + 1);
  }

  if (total > 1) {
    var hoverPaused = false;
    var kbFocusPaused = false;
    var updatePaused = function () {
      if (showcase) showcase.classList.toggle('is-paused', hoverPaused || kbFocusPaused || document.hidden || reducedMotion());
    };

    dotBtns.forEach(function (btn) {
      var idx = Number(btn.getAttribute('data-slide-idx'));
      btn.addEventListener('click', function () {
        showSlide(idx);
      });
      var fill = btn.querySelector('.lg-dot-fill');
      if (fill) {
        fill.addEventListener('animationend', function () {
          if (idx === current && !document.hidden && !reducedMotion()) showSlide(current + 1);
        });
      }
    });

    if (prevBtn) prevBtn.addEventListener('click', function () { showSlide(current - 1); });
    if (nextBtn) nextBtn.addEventListener('click', function () { showSlide(current + 1); });

    if (controls) {
      controls.addEventListener('keydown', function (ev) {
        if (ev.key === 'ArrowRight') { ev.preventDefault(); showSlide(current + 1); }
        else if (ev.key === 'ArrowLeft') { ev.preventDefault(); showSlide(current - 1); }
        else if (ev.key === 'Home') { ev.preventDefault(); showSlide(0); }
        else if (ev.key === 'End') { ev.preventDefault(); showSlide(total - 1); }
      });
    }

    if (showcase) {
      showcase.addEventListener('mouseenter', function () { hoverPaused = true; updatePaused(); });
      showcase.addEventListener('mouseleave', function () { hoverPaused = false; updatePaused(); });
      // Only pause on keyboard focus (:focus-visible), not mouse clicks on prev/next arrows
      showcase.addEventListener('focusin', function (ev) {
        try { kbFocusPaused = Boolean(ev.target && ev.target.matches && ev.target.matches(':focus-visible')); }
        catch (e) { kbFocusPaused = false; }
        updatePaused();
      });
      showcase.addEventListener('focusout', function (ev) {
        if (!showcase.contains(ev.relatedTarget)) { kbFocusPaused = false; updatePaused(); }
      });

      // Touch swipe support on mobile showcase
      var startX = null;
      var startY = null;
      showcase.addEventListener('touchstart', function (ev) {
        if (!ev.touches || !ev.touches.length) return;
        startX = ev.touches[0].clientX;
        startY = ev.touches[0].clientY;
      }, { passive: true });
      showcase.addEventListener('touchend', function (ev) {
        if (startX === null || !ev.changedTouches || !ev.changedTouches.length) return;
        var dx = ev.changedTouches[0].clientX - startX;
        var dy = ev.changedTouches[0].clientY - startY;
        startX = startY = null;
        if (Math.abs(dx) > 42 && Math.abs(dx) > Math.abs(dy) * 1.4) {
          showSlide(dx < 0 ? current + 1 : current - 1);
        }
      }, { passive: true });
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
    window.addEventListener('pageshow', function () {
      resetSubmit();
      syncThemeUI(root.getAttribute('data-cj-theme') || 'default');
    });
  }
})();
