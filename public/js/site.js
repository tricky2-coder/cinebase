// Public site behaviour. Wrapped in a function: a global `const top` would clash with window.top.
(() => {
  // Header turns solid on scroll
  const header = document.getElementById('s-top');
  if (header) {
    const onScroll = () => header.classList.toggle('solid', scrollY > 30);
    addEventListener('scroll', onScroll, { passive: true });
    onScroll();
  }

  // Row arrows (works in .row and Person page .row-body tracks, auto-hiding at start/end edges)
  document.querySelectorAll('.row-body').forEach(body => {
    const track = body.querySelector('.track');
    if (!track) return;
    const syncArrows = () => {
      const maxScroll = Math.max(0, track.scrollWidth - track.clientWidth);
      body.classList.toggle('at-start', track.scrollLeft <= 4);
      body.classList.toggle('at-end', track.scrollLeft >= maxScroll - 4);
    };
    track.addEventListener('scroll', syncArrows, { passive: true });
    window.addEventListener('resize', syncArrows);
    requestAnimationFrame(syncArrows);
    body.querySelectorAll('.arrow').forEach(b => b.addEventListener('click', () =>
      track.scrollBy({ left: (b.dataset.dir === 'r' ? 1 : -1) * track.clientWidth * 0.85, behavior: 'smooth' })));
  });

  // Browse filters submit on change
  document.querySelectorAll('.filterbar select').forEach(s => s.addEventListener('change', () => s.form.submit()));

  // Hero carousel
  const slides = [...document.querySelectorAll('.slide')], dots = [...document.querySelectorAll('.dots button')];
  if (slides.length > 1) {
    let i = 0, timer;
    const go = n => { slides[i].classList.remove('on'); dots[i].classList.remove('on'); i = (n + slides.length) % slides.length; slides[i].classList.add('on'); dots[i].classList.add('on'); };
    const start = () => { clearInterval(timer); timer = setInterval(() => go(i + 1), 7000); };
    dots.forEach(d => d.addEventListener('click', () => { go(+d.dataset.i); start(); }));
    start();
  }

  // Trailer modal (privacy-enhanced YouTube embed)
  const modal = document.getElementById('trailer-modal');
  if (modal) {
    const frame = modal.querySelector('.modal-frame');
    const close = () => { modal.hidden = true; frame.innerHTML = ''; document.body.style.overflow = ''; };
    document.addEventListener('click', e => {
      const t = e.target.closest('[data-trailer]');
      if (t) {
        e.preventDefault();
        frame.innerHTML = `<iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(t.dataset.trailer)}?autoplay=1&rel=0" allow="autoplay; encrypted-media; fullscreen" allowfullscreen title="Trailer"></iframe>`;
        modal.hidden = false; document.body.style.overflow = 'hidden';
      } else if (e.target === modal || e.target.closest('.modal-x')) close();
    });
    addEventListener('keydown', e => { if (e.key === 'Escape' && !modal.hidden) close(); });
  }

  // Live search suggestions: type -> TMDB matches -> click opens the title at its player
  const searchForm = document.querySelector('.s-search[data-suggest]');
  if (searchForm) {
    const input = searchForm.querySelector('input[name="q"]');
    const list = searchForm.querySelector('.s-suggest');
    let items = [], active = -1, timer, ctrl;

    const closeList = () => { list.hidden = true; input.setAttribute('aria-expanded', 'false'); active = -1; };
    const highlight = i => {
      active = i;
      [...list.children].forEach((li, n) => li.classList.toggle('on', n === i));
      input.setAttribute('aria-activedescendant', i >= 0 ? `sg-${i}` : '');
    };
    const render = results => {
      items = results;
      list.replaceChildren(...results.map((r, i) => {
        const li = document.createElement('li');
        li.id = `sg-${i}`;
        li.setAttribute('role', 'option');
        const a = document.createElement('a');
        a.href = r.href;
        if (r.poster) {
          const img = document.createElement('img');
          img.src = r.poster; img.alt = ''; img.loading = 'lazy';
          a.append(img);
        } else {
          const ph = document.createElement('span');
          ph.className = 'sg-noimg';
          a.append(ph);
        }
        const text = document.createElement('span');
        const b = document.createElement('b'); b.textContent = r.title;
        const small = document.createElement('small'); small.textContent = [r.year, r.type].filter(Boolean).join(' · ');
        text.append(b, small);
        const play = document.createElement('span'); play.className = 'sg-play'; play.textContent = '▶';
        a.append(text, play);
        li.append(a);
        li.addEventListener('mouseenter', () => highlight(i));
        return li;
      }));
      list.hidden = !results.length;
      input.setAttribute('aria-expanded', String(!!results.length));
      highlight(-1);
    };

    input.addEventListener('input', () => {
      clearTimeout(timer);
      const q = input.value.trim();
      if (q.length < 2) { ctrl?.abort(); closeList(); return; }
      timer = setTimeout(async () => {
        ctrl?.abort();
        ctrl = new AbortController();
        try {
          const r = await fetch(`${searchForm.dataset.suggest}?q=${encodeURIComponent(q)}`, { signal: ctrl.signal });
          if (r.ok && input.value.trim() === q) render(await r.json());
        } catch {} // aborted or offline: keep the plain search form working
      }, 250);
    });
    input.addEventListener('keydown', e => {
      if (list.hidden) return;
      if (e.key === 'ArrowDown') { e.preventDefault(); highlight((active + 1) % items.length); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); highlight((active - 1 + items.length) % items.length); }
      else if (e.key === 'Enter' && active >= 0) { e.preventDefault(); location.href = items[active].href; }
      else if (e.key === 'Escape') closeList();
    });
    input.addEventListener('focus', () => { if (list.children.length && input.value.trim().length >= 2) { list.hidden = false; input.setAttribute('aria-expanded', 'true'); } });
    document.addEventListener('click', e => { if (!searchForm.contains(e.target)) closeList(); });
  }

  // Netflix-Style Who's Watching? Modal (Images 3, 5, 6, 7)
  const wwModal = document.getElementById('whos-watching-modal');
  const wwBtn = document.getElementById('btn-whos-watching');
  const wwViewSelect = document.getElementById('ww-view-select');
  const wwViewForm = document.getElementById('ww-view-form');
  const wwSelectTitle = document.getElementById('ww-select-title');
  const wwSelectSub = document.getElementById('ww-select-sub');
  const wwGrid = document.getElementById('ww-profiles-grid');
  const wwManageBtn = document.getElementById('btn-ww-manage');
  const wwCancelBtn = document.getElementById('btn-ww-cancel');
  const wwMainActions = document.getElementById('ww-main-actions');

  // Integrated Center PIN Prompt elements (NO boxed card)
  const wwPinPrompt = document.getElementById('ww-pin-prompt');
  const wwPinBoxes = document.getElementById('ww-pin-boxes');
  const wwPinDigits = document.querySelectorAll('.ww-pin-digit');
  const wwPinError = document.getElementById('ww-pin-error');
  const wwPinCancelBtn = document.getElementById('btn-ww-pin-cancel');

  // Form View elements
  const wwFormHeading = document.getElementById('ww-form-heading');
  const wwFormPreviewImg = document.getElementById('ww-form-preview-img');
  const wwFormPreviewName = document.getElementById('ww-form-preview-name');
  const wwProfileForm = document.getElementById('ww-profile-form');
  const wwEditId = document.getElementById('ww-edit-id');
  const wwProfileName = document.getElementById('ww-profile-name');
  const wwCharCount = document.getElementById('ww-char-count');
  const wwAvatarSearchInput = document.getElementById('ww-avatar-search-input');
  const wwAvatarGrid = document.getElementById('ww-avatar-grid');
  const wwIsKids = document.getElementById('ww-is-kids');
  const wwKidsLockNotice = document.getElementById('ww-kids-lock-notice');
  const wwLockPin = document.getElementById('ww-lock-pin');
  const wwPinFormGroup = document.getElementById('ww-pin-form-group');
  const wwOldPinRow = document.getElementById('ww-old-pin-row');
  const wwOldPinInput = document.getElementById('ww-old-pin-input');
  const wwNewPinRow = document.getElementById('ww-new-pin-row');
  const wwPinInputLabel = document.getElementById('ww-pin-input-label');
  const wwPinInput = document.getElementById('ww-pin-input');
  const wwPinStatusText = document.getElementById('ww-pin-status-text');
  const wwPinFormError = document.getElementById('ww-pin-form-error');
  const wwPinChangeBtn = document.getElementById('btn-ww-pin-change');
  const wwFormCancel = document.getElementById('btn-ww-form-cancel');
  const wwDeleteBtn = document.getElementById('btn-ww-delete');

  const AVATAR_PRESETS = [
    { id: 'alien', name: 'Alien', path: '/profiles/avatars/alien.svg' },
    { id: 'blue-classic-icon', name: 'Blue Classic Icon', path: '/profiles/avatars/blue-classic-icon.svg' },
    { id: 'chicken', name: 'Chicken', path: '/profiles/avatars/chicken.svg' },
    { id: 'dark-grey-smile', name: 'Dark Grey Smile', path: '/profiles/avatars/dark-grey-smile.svg' },
    { id: 'dog', name: 'Dog', path: '/profiles/avatars/dog.svg' },
    { id: 'dusty-chilleez', name: 'Dusty Chilleez', path: '/profiles/avatars/dusty-chilleez.svg' },
    { id: 'eyepatch', name: 'Eyepatch', path: '/profiles/avatars/eyepatch.svg' },
    { id: 'green-smile', name: 'Green Smile', path: '/profiles/avatars/green-smile.svg' },
    { id: 'helmet', name: 'Helmet', path: '/profiles/avatars/helmet.svg' },
    { id: 'moustache', name: 'Moustache', path: '/profiles/avatars/moustache.svg' },
    { id: 'mummy', name: 'Mummy', path: '/profiles/avatars/mummy.svg' },
    { id: 'pink-giggle', name: 'Pink Giggle', path: '/profiles/avatars/pink-giggle.svg' },
    { id: 'pink-smile', name: 'Pink Smile', path: '/profiles/avatars/pink-smile.svg' },
    { id: 'purple-penguin', name: 'Purple Penguin', path: '/profiles/avatars/purple-penguin.svg' },
    { id: 'purple-smile', name: 'Purple Smile', path: '/profiles/avatars/purple-smile.svg' },
    { id: 'purple-superhero', name: 'Purple Superhero', path: '/profiles/avatars/purple-superhero.svg' },
    { id: 'red-smile', name: 'Red Smile', path: '/profiles/avatars/red-smile.svg' },
    { id: 'robin-chilleez', name: 'Robin Chilleez', path: '/profiles/avatars/robin-chilleez.svg' },
    { id: 'robot', name: 'Robot', path: '/profiles/avatars/robot.svg' },
    { id: 'scarlet-chilleez', name: 'Scarlet Chilleez', path: '/profiles/avatars/scarlet-chilleez.svg' },
    { id: 'sunny-chilleez', name: 'Sunny Chilleez', path: '/profiles/avatars/sunny-chilleez.svg' },
    { id: 'yellow-smile', name: 'Yellow Smile', path: '/profiles/avatars/yellow-smile.svg' },
    { id: 'red-superhero', name: 'Red Superhero', path: '/profiles/avatars/red-superhero.svg' }
  ];

  let profilesData = [];
  let currentActiveId = null;
  let isManageMode = false;
  let isSwitchingProfile = false;
  let selectedAvatar = '/profiles/avatars/blue-classic-icon.svg';
  let presetsList = AVATAR_PRESETS;
  let pendingPinProfile = null;
  let isHeroPinActive = false;
  let pendingPinHeroItem = null;

  function hasLockedAdultProfile(excludeId = null) {
    return profilesData.some(p => p.id !== Number(excludeId) && !p.is_kids && p.has_pin);
  }

  // Pre-populate profiles data from server-rendered JSON if available
  const initDataEl = document.getElementById('ww-init-data');
  if (initDataEl) {
    try {
      const initData = JSON.parse(initDataEl.textContent);
      if (initData && Array.isArray(initData.profiles) && initData.profiles.length) {
        profilesData = initData.profiles;
        currentActiveId = initData.activeProfileId;
        renderProfiles();
      }
    } catch (e) {}
  }

  async function loadProfiles() {
    try {
      const res = await fetch('/api/profiles');
      if (!res.ok) return;
      const data = await res.json();
      profilesData = data.profiles || [];
      currentActiveId = data.activeProfileId;
      if (data.presets && data.presets.length) {
        presetsList = data.presets;
      }
      const activeP = profilesData.find(p => p.id === currentActiveId);
      if (activeP) {
        const navImg = document.getElementById('nav-profile-avatar-img');
        if (navImg && activeP.avatar) navImg.src = activeP.avatar;
        const settingsName = document.querySelector('.s-settings-user-name');
        if (settingsName && activeP.name) settingsName.textContent = activeP.name;
      }
      renderProfiles();
    } catch (e) {
      console.error('Failed to load profiles:', e);
    }
  }

  let isVerifyingPin = false;
  let wwSaveBtn = document.getElementById('btn-ww-save');

  /* Ambient Cinema Glow (commented out for future option):
  function updateAmbientGlow(targetEl) {
    if (!wwModal) return;
    if (!targetEl) {
      wwModal.style.removeProperty('--ww-glow-x');
      wwModal.style.removeProperty('--ww-glow-y');
      wwModal.style.removeProperty('--ww-glow-alpha');
      return;
    }
    const r = targetEl.getBoundingClientRect();
    const xPct = Math.round(((r.left + r.width / 2) / window.innerWidth) * 100);
    const yPct = Math.round(((r.top + r.height / 2) / window.innerHeight) * 100);
    wwModal.style.setProperty('--ww-glow-x', `${xPct}%`);
    wwModal.style.setProperty('--ww-glow-y', `${yPct}%`);
    wwModal.style.setProperty('--ww-glow-alpha', '0.14');
  }
  */

  function renderProfiles() {
    if (!wwGrid || isSwitchingProfile) return;
    wwGrid.innerHTML = '';
    wwGrid.classList.toggle('manage-mode', isManageMode);

    const activeP = profilesData.find(p => p.id === currentActiveId);
    if (activeP && activeP.is_kids) {
      if (wwManageBtn) wwManageBtn.style.display = 'none';
      isManageMode = false;
    } else {
      if (wwManageBtn) wwManageBtn.style.display = '';
    }

    profilesData.forEach(p => {
      const item = document.createElement('div');
      item.setAttribute('role', 'button');
      item.tabIndex = 0;
      item.className = 'ww-profile-item' + (p.id === currentActiveId ? ' active' : '');
      item.dataset.id = p.id;

      const wrap = document.createElement('div');
      wrap.className = 'ww-avatar-wrap';

      const img = document.createElement('img');
      img.src = p.avatar;
      img.alt = p.name;
      wrap.appendChild(img);

      if (p.id === currentActiveId) {
        const activeBadge = document.createElement('span');
        activeBadge.className = 'ww-active-badge';
        activeBadge.textContent = 'CURRENT';
        wrap.appendChild(activeBadge);
      }

      if (p.is_kids) {
        const kidsBadge = document.createElement('span');
        kidsBadge.className = 'ww-kids-badge';
        kidsBadge.textContent = 'KIDS';
        wrap.appendChild(kidsBadge);
      }

      if (p.has_pin) {
        const lockBadge = document.createElement('div');
        lockBadge.className = 'ww-lock-badge';
        lockBadge.title = 'Profile Locked';
        lockBadge.innerHTML = `
          <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
            <path d="M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zm-6 9c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2zm3.1-9H8.9V6c0-1.71 1.39-3.1 3.1-3.1 1.71 0 3.1 1.39 3.1 3.1v2z"/>
          </svg>
        `;
        wrap.appendChild(lockBadge);
      }

      const overlay = document.createElement('div');
      overlay.className = 'ww-edit-overlay';
      overlay.innerHTML = `
        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path>
          <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path>
        </svg>
      `;
      wrap.appendChild(overlay);

      const nameSpan = document.createElement('span');
      nameSpan.className = 'ww-profile-name';
      nameSpan.textContent = p.name;

      item.appendChild(wrap);
      item.appendChild(nameSpan);

      /* Ambient Cinema Glow listeners (commented out for future option):
      item.addEventListener('pointerenter', () => updateAmbientGlow(item));
      item.addEventListener('focus', () => updateAmbientGlow(item));
      item.addEventListener('pointerleave', () => updateAmbientGlow(null));
      item.addEventListener('blur', () => updateAmbientGlow(null));
      */

      item.addEventListener('click', () => {
        if (isManageMode) {
          openEditProfileForm(p);
        } else {
          if (activeP && activeP.is_kids && !p.is_kids) {
            // Child attempting to switch to an adult profile requires adult PIN
            startHeroPinChallenge(p, item, true);
          } else if (p.has_pin) {
            startHeroPinChallenge(p, item, false);
          } else {
            switchProfile(p.id, item);
          }
        }
      });
      item.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          item.click();
        }
      });

      wwGrid.appendChild(item);
    });

    // Add Profile button (if < 6 profiles and not in manage mode and not a kids profile)
    if (profilesData.length < 6 && !isManageMode && !(activeP && activeP.is_kids)) {
      const addBtn = document.createElement('button');
      addBtn.type = 'button';
      addBtn.className = 'ww-profile-item ww-add-item';
      addBtn.id = 'btn-ww-add-profile';
      addBtn.innerHTML = `
        <div class="ww-avatar-wrap ww-add-wrap">
          <span class="ww-add-plus">+</span>
        </div>
        <span class="ww-profile-name">Add Profile</span>
      `;
      addBtn.addEventListener('click', openAddProfileForm);
      wwGrid.appendChild(addBtn);
    }
  }

  let pinResizeTimer = 0;
  let lastPinVh = 0;

  function layoutHeroPinGroup(heroEl, animatePrompt = true) {
    if (!heroEl) return;
    const vv = window.visualViewport;
    const vw = vv ? vv.width : window.innerWidth;
    const vh = vv ? vv.height : window.innerHeight;

    const baseX = Number(heroEl.dataset.baseCenterX);
    const baseY = Number(heroEl.dataset.baseCenterY);

    // Keep PC/desktop (> 680px) identical to main's original positioning
    if (vw > 680) {
      const targetCenterY = (window.innerHeight / 2) - 105;
      const deltaX = Math.round(window.innerWidth / 2 - baseX);
      const deltaY = Math.round(targetCenterY - baseY);
      heroEl.dataset.heroDeltaX = deltaX;
      heroEl.dataset.heroDeltaY = deltaY;
      heroEl.dataset.itemCenterY = baseY;
      heroEl.style.zIndex = '9999';
      heroEl.style.transition = 'transform 0.44s cubic-bezier(0.16, 1, 0.3, 1)';
      heroEl.style.transform = `translate3d(${deltaX}px, ${deltaY}px, 0) scale(1.15)`;
      if (wwPinPrompt) {
        wwPinPrompt.style.transition = '';
        wwPinPrompt.style.transformOrigin = '';
        wwPinPrompt.style.top = '';
        wwPinPrompt.style.transform = '';
      }
      return;
    }

    lastPinVh = vh;

    const heroH = Number(heroEl.dataset.baseH) || 144;
    const promptH = (wwPinPrompt && !wwPinPrompt.hidden && wwPinPrompt.offsetHeight) ? wwPinPrompt.offsetHeight : 205;

    // Unified centered group across ALL mobile screens (real top + scale, zero scroll-loop)
    const topSafe = 56;
    const availH = Math.max(160, vh - topSafe - 14);
    const heroScaleBase = 1.15;
    const gapBase = 30;
    const totalSpan = heroH * heroScaleBase + gapBase + promptH;
    const unitScale = totalSpan <= availH ? 1 : Math.max(0.54, Number((availH / totalSpan).toFixed(3)));

    const scaledSpan = totalSpan * unitScale;
    const groupTop = topSafe + Math.max(0, (availH - scaledSpan) / 2);
    const heroCenterY = groupTop + (heroH * heroScaleBase * unitScale) / 2;
    const promptTop = groupTop + (heroH * heroScaleBase + gapBase) * unitScale;

    const deltaX = Math.round(vw / 2 - baseX);
    const deltaY = Math.round(heroCenterY - baseY);
    const heroFinalScale = Number((heroScaleBase * unitScale).toFixed(3));

    heroEl.dataset.heroDeltaX = deltaX;
    heroEl.dataset.heroDeltaY = deltaY;
    heroEl.dataset.itemCenterY = baseY;
    heroEl.style.zIndex = '9999';
    heroEl.style.transition = animatePrompt
      ? 'transform 0.28s cubic-bezier(0.22, 1, 0.36, 1)'
      : 'transform 0.44s cubic-bezier(0.16, 1, 0.3, 1)';
    heroEl.style.transform = `translate3d(${deltaX}px, ${deltaY}px, 0) scale(${heroFinalScale})`;

    if (wwPinPrompt) {
      wwPinPrompt.style.transformOrigin = 'top center';
      wwPinPrompt.style.transition = animatePrompt
        ? 'top 0.28s cubic-bezier(0.22, 1, 0.36, 1), transform 0.28s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.22s ease'
        : 'none';
      wwPinPrompt.style.top = `${Math.round(promptTop)}px`;
      wwPinPrompt.style.transform = `translateX(-50%) scale(${unitScale})`;
      if (!animatePrompt) {
        requestAnimationFrame(() => {
          if (wwPinPrompt) {
            wwPinPrompt.style.transition = 'top 0.28s cubic-bezier(0.22, 1, 0.36, 1), transform 0.28s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.22s ease';
          }
        });
      }
    }
  }

  function lockPinContainer(lock) {
    const container = wwModal?.querySelector('.ww-container');
    if (lock) {
      if (container && window.innerWidth <= 680) {
        const r = container.getBoundingClientRect();
        container.style.position = 'fixed';
        container.style.top = `${r.top}px`;
        container.style.left = `${r.left}px`;
        container.style.width = `${r.width}px`;
        container.style.height = `${r.height}px`;
        container.style.margin = '0';
      }
      if (wwModal) wwModal.classList.add('ww-pin-open');
    } else {
      if (container) {
        container.style.position = '';
        container.style.top = '';
        container.style.left = '';
        container.style.width = '';
        container.style.height = '';
        container.style.margin = '';
      }
      if (wwModal) wwModal.classList.remove('ww-pin-open');
    }
  }

  function handlePinViewportChange() {
    if (!isHeroPinActive || !pendingPinHeroItem) return;
    if (window.innerWidth <= 680) {
      const vv = window.visualViewport;
      const vh = vv ? vv.height : window.innerHeight;
      // Only transition on genuine keyboard open/close (>= 48px height jump)
      if (Math.abs(vh - lastPinVh) < 48) return;
    }
    if (pinResizeTimer) clearTimeout(pinResizeTimer);
    pinResizeTimer = setTimeout(() => {
      pinResizeTimer = 0;
      if (!isHeroPinActive || !pendingPinHeroItem) return;
      if (window.innerWidth <= 680 && wwModal && wwModal.scrollTop) wwModal.scrollTop = 0;
      layoutHeroPinGroup(pendingPinHeroItem, true);
    }, 80);
  }

  function bindPinViewport(on) {
    if (!on && pinResizeTimer) { clearTimeout(pinResizeTimer); pinResizeTimer = 0; }
    const fn = on ? 'addEventListener' : 'removeEventListener';
    if (window.visualViewport) {
      window.visualViewport[fn]('resize', handlePinViewportChange);
    }
    window[fn]('resize', handlePinViewportChange);
  }

  function startHeroPinChallenge(targetProfile, clickedItem, isExitingKids = false) {
    if (isSwitchingProfile || isHeroPinActive) return;
    isHeroPinActive = true;
    isVerifyingPin = false;
    pendingPinProfile = targetProfile;
    pendingPinHeroItem = clickedItem;

    lockPinContainer(true);

    const itemRect = clickedItem.getBoundingClientRect();
    clickedItem.dataset.baseCenterX = String(itemRect.left + itemRect.width / 2);
    clickedItem.dataset.baseCenterY = String(itemRect.top + itemRect.height / 2);
    clickedItem.dataset.baseH = String(itemRect.height || 144);
    clickedItem.dataset.baseVh = String(window.visualViewport ? window.visualViewport.height : window.innerHeight);

    clickedItem.classList.add('selected-hero');
    document.querySelectorAll('.ww-profile-item').forEach(el => {
      if (el !== clickedItem) el.classList.add('ww-dim-item');
    });
    if (wwSelectTitle) wwSelectTitle.classList.add('ww-fade-element');
    if (wwSelectSub) wwSelectSub.classList.add('ww-fade-element');
    if (wwMainActions) wwMainActions.classList.add('ww-fade-element');

    if (wwPinPrompt) {
      wwPinPrompt.hidden = false;
      wwPinPrompt.style.opacity = '1';
      const titleEl = wwPinPrompt.querySelector('.ww-pin-prompt-title');
      const subEl = wwPinPrompt.querySelector('.ww-pin-prompt-sub');
      if (isExitingKids) {
        if (titleEl) titleEl.textContent = 'Parental Lock';
        if (subEl) subEl.textContent = 'Enter PIN to exit Kids.';
      } else {
        if (titleEl) titleEl.textContent = 'Profile Locked';
        if (subEl) subEl.textContent = 'Enter your 4-digit PIN.';
      }
    }
    if (wwPinError) {
      wwPinError.style.display = 'none';
      wwPinError.textContent = '';
    }
    if (wwPinBoxes) wwPinBoxes.classList.remove('pin-shake');
    if (wwPinDigits) {
      wwPinDigits.forEach(i => { i.value = ''; });
    }
    layoutHeroPinGroup(clickedItem, false);
    bindPinViewport(true);
    setTimeout(() => {
      if (wwPinDigits && wwPinDigits[0]) wwPinDigits[0].focus({ preventScroll: true });
    }, 120);
  }

  function cancelHeroPinChallenge() {
    if (!isHeroPinActive) return;
    bindPinViewport(false);
    if (wwPinPrompt) {
      wwPinPrompt.hidden = true;
      wwPinPrompt.style.top = '';
      wwPinPrompt.style.transform = '';
      wwPinPrompt.style.transformOrigin = '';
      wwPinPrompt.style.transition = '';
    }
    const finishCancel = () => {
      lockPinContainer(false);
    };
    if (pendingPinHeroItem) {
      const hero = pendingPinHeroItem;
      hero.style.transition = 'transform 0.36s cubic-bezier(0.22, 1, 0.36, 1)';
      hero.style.transform = 'translate3d(0, 0, 0) scale(1)';
      setTimeout(() => {
        hero.classList.remove('selected-hero');
        delete hero.dataset.baseCenterX;
        delete hero.dataset.baseCenterY;
        delete hero.dataset.baseH;
        delete hero.dataset.baseVh;
        hero.style.transform = '';
        hero.style.transition = '';
        hero.style.zIndex = '';
        finishCancel();
      }, 360);
    } else {
      finishCancel();
    }
    document.querySelectorAll('.ww-profile-item').forEach(el => {
      el.classList.remove('ww-dim-item');
    });
    if (wwSelectTitle) wwSelectTitle.classList.remove('ww-fade-element');
    if (wwSelectSub) wwSelectSub.classList.remove('ww-fade-element');
    if (wwMainActions) wwMainActions.classList.remove('ww-fade-element');

    isHeroPinActive = false;
    isVerifyingPin = false;
    pendingPinProfile = null;
    pendingPinHeroItem = null;
  }

  async function submitHeroPin(enteredPin) {
    if (!pendingPinProfile || !pendingPinHeroItem || isVerifyingPin) return;
    isVerifyingPin = true;
    const targetProfile = pendingPinProfile;
    const targetItem = pendingPinHeroItem;

    try {
      const activeP = profilesData.find(p => p.id === currentActiveId);
      const isExitingKids = Boolean(activeP && activeP.is_kids && !targetProfile.is_kids);

      const payload = { pin: enteredPin };
      if (isExitingKids && !targetProfile.has_pin) {
        const lockedAdult = profilesData.find(p => !p.is_kids && p.has_pin);
        if (lockedAdult) payload.authProfileId = lockedAdult.id;
      }

      const res = await fetch(`/api/profiles/${targetProfile.id}/switch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      if (res.ok) {
        const data = await res.json();
        isSwitchingProfile = true;
        bindPinViewport(false);
        if (document.activeElement && typeof document.activeElement.blur === 'function') {
          document.activeElement.blur();
        }
        currentActiveId = targetProfile.id;

        if (wwPinPrompt) {
          wwPinPrompt.style.opacity = '0';
          setTimeout(() => { wwPinPrompt.hidden = true; }, 250);
        }

        // Center hero completion transition (use full pre-keyboard viewport center so avatar lands in dead center as keyboard drops)
        if (targetItem) {
          const deltaX = Number(targetItem.dataset.heroDeltaX || 0);
          const itemCenterY = Number(targetItem.dataset.itemCenterY || (window.innerHeight / 2));
          const fullH = Math.max(window.innerHeight, Number(targetItem.dataset.baseVh) || 0);
          const finalDeltaY = Math.round((fullH / 2) - itemCenterY);
          targetItem.style.transition = 'transform 0.44s cubic-bezier(0.16, 1, 0.3, 1)';
          targetItem.style.transform = `translate3d(${deltaX}px, ${finalDeltaY}px, 0) scale(1.35)`;
        }

        const navImg = document.getElementById('nav-profile-avatar-img');
        if (navImg && data.profile && data.profile.avatar) {
          navImg.src = data.profile.avatar;
        }
        const settingsName = document.querySelector('.s-settings-user-name');
        if (settingsName && data.profile && data.profile.name) {
          settingsName.textContent = data.profile.name;
        }

        setTimeout(() => {
          window.location.href = '/';
        }, 500);
      } else {
        isVerifyingPin = false;
        const errData = await res.json().catch(() => ({}));
        if (wwPinBoxes) {
          wwPinBoxes.classList.remove('pin-shake');
          void wwPinBoxes.offsetWidth;
          wwPinBoxes.classList.add('pin-shake');
        }
        if (wwPinError) {
          wwPinError.textContent = errData.error || 'Incorrect PIN. Try again.';
          wwPinError.style.display = 'block';
        }
        if (wwPinDigits) {
          wwPinDigits.forEach(i => { i.value = ''; });
          setTimeout(() => {
            if (wwPinDigits[0]) wwPinDigits[0].focus({ preventScroll: true });
          }, 250);
        }
      }
    } catch (err) {
      isVerifyingPin = false;
      console.error('Error verifying PIN:', err);
      if (wwPinError) {
        wwPinError.textContent = 'Connection error. Please try again.';
        wwPinError.style.display = 'block';
      }
    }
  }

  function resetProfileSelectionAnimations() {
    bindPinViewport(false);
    document.querySelectorAll('.ww-profile-item').forEach(el => {
      el.classList.remove('selected-hero', 'ww-dim-item');
      delete el.dataset.baseCenterX;
      delete el.dataset.baseCenterY;
      delete el.dataset.baseH;
      delete el.dataset.baseVh;
      el.style.transform = '';
      el.style.transition = '';
      el.style.zIndex = '';
      el.style.opacity = '';
    });
    if (wwSelectTitle) wwSelectTitle.classList.remove('ww-fade-element');
    if (wwSelectSub) wwSelectSub.classList.remove('ww-fade-element');
    if (wwMainActions) wwMainActions.classList.remove('ww-fade-element');
    if (wwPinPrompt) {
      wwPinPrompt.hidden = true;
      wwPinPrompt.style.opacity = '1';
      wwPinPrompt.style.top = '';
      wwPinPrompt.style.transform = '';
      wwPinPrompt.style.transformOrigin = '';
      wwPinPrompt.style.transition = '';
    }
    lockPinContainer(false);
    if (wwModal) wwModal.classList.remove('ww-modal-exiting');
    isHeroPinActive = false;
    isVerifyingPin = false;
    pendingPinProfile = null;
    pendingPinHeroItem = null;
  }

  async function switchProfile(id, clickedItem = null) {
    if (isSwitchingProfile || isHeroPinActive) return;
    const targetProfile = profilesData.find(p => p.id === Number(id));
    const activeP = profilesData.find(p => p.id === currentActiveId);

    // If active profile is kids and target is adult, require PIN
    if (activeP && activeP.is_kids && targetProfile && !targetProfile.is_kids) {
      const itemEl = clickedItem || document.querySelector(`.ww-profile-item[data-id="${id}"]`);
      if (itemEl && targetProfile) {
        startHeroPinChallenge(targetProfile, itemEl, true);
        return;
      }
    }

    // If target profile is locked with PIN, require PIN
    if (targetProfile && targetProfile.has_pin) {
      const itemEl = clickedItem || document.querySelector(`.ww-profile-item[data-id="${id}"]`);
      if (itemEl) {
        startHeroPinChallenge(targetProfile, itemEl, false);
        return;
      }
    }

    try {
      isSwitchingProfile = true;
      const isAlreadyActive = Number(id) === Number(currentActiveId);

      const targetEl = clickedItem || document.querySelector(`.ww-profile-item[data-id="${id}"]`);
      if (targetEl) {
        const itemRect = targetEl.getBoundingClientRect();
        const itemCenterX = itemRect.left + itemRect.width / 2;
        const itemCenterY = itemRect.top + itemRect.height / 2;
        const viewportCenterX = window.innerWidth / 2;
        const viewportCenterY = window.innerHeight / 2;
        const deltaX = Math.round(viewportCenterX - itemCenterX);
        const deltaY = Math.round(viewportCenterY - itemCenterY);

        targetEl.classList.add('selected-hero');
        targetEl.style.zIndex = '9999';
        targetEl.style.transition = 'transform 0.44s cubic-bezier(0.16, 1, 0.3, 1)';
        targetEl.style.transform = `translate3d(${deltaX}px, ${deltaY}px, 0) scale(1.25)`;

        if (wwModal) wwModal.classList.add('ww-pin-open');
        document.querySelectorAll('.ww-profile-item').forEach(el => {
          if (el !== targetEl) el.classList.add('ww-dim-item');
        });
        if (wwSelectTitle) wwSelectTitle.classList.add('ww-fade-element');
        if (wwSelectSub) wwSelectSub.classList.add('ww-fade-element');
        if (wwMainActions) wwMainActions.classList.add('ww-fade-element');
      }

      const res = await fetch(`/api/profiles/${id}/switch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      });

      if (res.ok) {
        const data = await res.json();
        currentActiveId = id;

        const navImg = document.getElementById('nav-profile-avatar-img');
        if (navImg && data.profile && data.profile.avatar) {
          navImg.src = data.profile.avatar;
        }
        const settingsName = document.querySelector('.s-settings-user-name');
        if (settingsName && data.profile && data.profile.name) {
          settingsName.textContent = data.profile.name;
        }

        if (!isAlreadyActive || window.location.pathname !== '/') {
          setTimeout(() => {
            window.location.href = '/';
          }, 500);
        } else {
          // Same profile clicked while already on home page: modal smoothly fades out
          setTimeout(() => {
            if (wwModal) wwModal.classList.add('ww-modal-exiting');
            setTimeout(() => {
              closeWhosWatching();
              delete document.body.dataset.showWhosWatching;
              document.body.classList.remove('ww-active');
              isSwitchingProfile = false;
              resetProfileSelectionAnimations();
            }, 300);
          }, 350);
        }
      } else {
        isSwitchingProfile = false;
        resetProfileSelectionAnimations();
        if (wwSelectSub) {
          wwSelectSub.textContent = 'Could not switch profile right now. Please try again.';
          wwSelectSub.style.display = 'block';
        }
      }
    } catch (e) {
      console.error('Error switching profile:', e);
      isSwitchingProfile = false;
      resetProfileSelectionAnimations();
      if (wwSelectSub) {
        wwSelectSub.textContent = 'Connection error while switching profile. Please try again.';
        wwSelectSub.style.display = 'block';
      }
    }
  }

  function getPresetByPath(path) {
    return presetsList.find(p => p.path === path) || { id: '', name: 'Classic Icon', path };
  }

  function renderAvatarGrid(filterQuery = '') {
    if (!wwAvatarGrid) return;
    wwAvatarGrid.innerHTML = '';
    const q = filterQuery.toLowerCase();
    const filtered = presetsList.filter(p => !q || p.name.toLowerCase().includes(q));

    filtered.forEach(preset => {
      const tile = document.createElement('div');
      tile.className = 'ww-avatar-tile' + (preset.path === selectedAvatar ? ' selected' : '');
      tile.title = preset.name;
      const img = document.createElement('img');
      img.src = preset.path;
      img.alt = preset.name;
      img.loading = 'lazy';
      img.decoding = 'async';
      tile.appendChild(img);

      tile.addEventListener('click', () => {
        selectedAvatar = preset.path;
        if (wwFormPreviewImg) wwFormPreviewImg.src = preset.path;
        if (wwFormPreviewName) wwFormPreviewName.textContent = preset.name;
        wwAvatarGrid.querySelectorAll('.ww-avatar-tile').forEach(t => t.classList.remove('selected'));
        tile.classList.add('selected');
      });

      wwAvatarGrid.appendChild(tile);
    });
  }

  let wwDeleteTimeout = null;

  function resetDeleteBtn() {
    if (!wwDeleteBtn) return;
    wwDeleteBtn.classList.remove('confirming');
    wwDeleteBtn.textContent = 'Delete Profile';
    wwDeleteBtn.disabled = false;
    if (wwDeleteTimeout) {
      clearTimeout(wwDeleteTimeout);
      wwDeleteTimeout = null;
    }
  }

  function switchView(targetView) {
    resetDeleteBtn();
    [wwViewSelect, wwViewForm].forEach(v => {
      if (v) {
        if (v === targetView) {
          v.hidden = false;
          v.classList.remove('ww-view-fade-in');
          void v.offsetWidth;
          v.classList.add('ww-view-fade-in');
        } else {
          v.hidden = true;
          v.classList.remove('ww-view-fade-in');
        }
      }
    });
    if (wwViewForm && wwViewForm.hidden && wwSaveBtn) {
      wwSaveBtn.disabled = false;
      wwSaveBtn.textContent = 'Save';
    }
  }

  function openAddProfileForm() {
    const previewBox = document.querySelector('.ww-avatar-preview-box');
    const formMain = document.querySelector('.ww-form-main');
    if (previewBox) {
      previewBox.style.transform = '';
      previewBox.style.transition = '';
      previewBox.style.zIndex = '';
      previewBox.style.boxShadow = '';
    }
    if (formMain) {
      formMain.style.opacity = '';
      formMain.style.transition = '';
    }
    if (wwFormPreviewName) {
      wwFormPreviewName.style.opacity = '';
      wwFormPreviewName.style.transition = '';
    }

    if (wwFormHeading) wwFormHeading.textContent = 'Add Profile';
    if (wwEditId) wwEditId.value = '';
    if (wwProfileName) {
      wwProfileName.value = '';
      if (wwCharCount) wwCharCount.textContent = '0/20';
    }
    if (wwIsKids) wwIsKids.checked = false;
    if (wwKidsLockNotice) wwKidsLockNotice.style.display = 'none';
    if (wwLockPin) {
      wwLockPin.checked = false;
      wwLockPin.disabled = false;
    }
    if (wwPinFormGroup) wwPinFormGroup.style.display = 'none';
    if (wwOldPinRow) wwOldPinRow.style.display = 'none';
    if (wwNewPinRow) wwNewPinRow.style.display = 'block';
    if (wwPinInputLabel) wwPinInputLabel.textContent = 'Enter 4-Digit PIN';
    if (wwPinInput) wwPinInput.value = '';
    if (wwOldPinInput) wwOldPinInput.value = '';
    if (wwPinChangeBtn) wwPinChangeBtn.style.display = 'none';
    if (wwPinStatusText) wwPinStatusText.textContent = '';
    if (wwPinFormError) wwPinFormError.style.display = 'none';

    // Default avatar
    const defaultPreset = presetsList[1] || presetsList[0];
    selectedAvatar = defaultPreset ? defaultPreset.path : '/profiles/avatars/blue-classic-icon.svg';
    if (wwFormPreviewImg) wwFormPreviewImg.src = selectedAvatar;
    if (wwFormPreviewName) wwFormPreviewName.textContent = defaultPreset ? defaultPreset.name : 'Blue Classic Icon';

    if (wwAvatarSearchInput) wwAvatarSearchInput.value = '';
    renderAvatarGrid('');

    if (wwDeleteBtn) wwDeleteBtn.hidden = true;
    switchView(wwViewForm);
    if (wwProfileName) wwProfileName.focus();
  }

  function openEditProfileForm(profile) {
    const previewBox = document.querySelector('.ww-avatar-preview-box');
    const formMain = document.querySelector('.ww-form-main');
    if (previewBox) {
      previewBox.style.transform = '';
      previewBox.style.transition = '';
      previewBox.style.zIndex = '';
      previewBox.style.boxShadow = '';
    }
    if (formMain) {
      formMain.style.opacity = '';
      formMain.style.transition = '';
    }
    if (wwFormPreviewName) {
      wwFormPreviewName.style.opacity = '';
      wwFormPreviewName.style.transition = '';
    }

    if (wwFormHeading) wwFormHeading.textContent = 'Edit Profile';
    if (wwEditId) wwEditId.value = profile.id;
    if (wwProfileName) {
      wwProfileName.value = profile.name;
      if (wwCharCount) wwCharCount.textContent = `${profile.name.length}/20`;
    }
    if (wwKidsLockNotice) wwKidsLockNotice.style.display = 'none';
    if (wwIsKids) wwIsKids.checked = !!profile.is_kids;
    const hasPin = Boolean(profile.has_pin);
    const isCurrentActive = (Number(currentActiveId) === Number(profile.id));

    if (wwPinInput) wwPinInput.value = '';
    if (wwOldPinInput) wwOldPinInput.value = '';
    if (wwPinFormError) wwPinFormError.style.display = 'none';

    if (hasPin) {
      wwLockPin.checked = true;
      if (isCurrentActive) {
        wwLockPin.disabled = false;
        if (wwPinFormGroup) wwPinFormGroup.style.display = 'none';
        if (wwPinChangeBtn) wwPinChangeBtn.style.display = 'inline-block';
        if (wwPinStatusText) wwPinStatusText.textContent = 'Profile is locked with a PIN.';
      } else {
        wwLockPin.disabled = true;
        if (wwPinFormGroup) wwPinFormGroup.style.display = 'none';
        if (wwPinChangeBtn) wwPinChangeBtn.style.display = 'none';
        if (wwPinStatusText) wwPinStatusText.textContent = 'Locked with PIN. Switch to this profile to change or remove its PIN.';
      }
    } else {
      wwLockPin.checked = false;
      wwLockPin.disabled = false;
      if (wwPinFormGroup) wwPinFormGroup.style.display = 'none';
      if (wwPinChangeBtn) wwPinChangeBtn.style.display = 'none';
      if (wwPinStatusText) wwPinStatusText.textContent = '';
    }

    selectedAvatar = profile.avatar;
    const preset = getPresetByPath(selectedAvatar);
    if (wwFormPreviewImg) wwFormPreviewImg.src = selectedAvatar;
    if (wwFormPreviewName) wwFormPreviewName.textContent = preset.name;

    if (wwAvatarSearchInput) wwAvatarSearchInput.value = '';
    renderAvatarGrid('');

    if (wwDeleteBtn) wwDeleteBtn.hidden = profilesData.length <= 1;
    switchView(wwViewForm);
    if (wwProfileName) wwProfileName.focus();
  }

  function openWhosWatching() {
    if (!wwModal) return;
    isManageMode = false;
    isSwitchingProfile = false;
    pendingPinProfile = null;
    resetProfileSelectionAnimations();
    if (wwSelectTitle) wwSelectTitle.textContent = "Who's watching?";
    if (wwSelectSub) wwSelectSub.textContent = '';
    if (wwManageBtn) wwManageBtn.textContent = 'MANAGE PROFILES';
    const isMandatory = document.body.dataset.showWhosWatching === 'true';
    if (wwCancelBtn) {
      wwCancelBtn.hidden = isMandatory;
      wwCancelBtn.style.display = isMandatory ? 'none' : '';
    }
    if (wwViewSelect) wwViewSelect.hidden = false;
    if (wwViewForm) wwViewForm.hidden = true;
    wwModal.hidden = false;
    document.body.style.overflow = 'hidden';
    loadProfiles();
  }

  function closeWhosWatching() {
    if (window.location.pathname === '/whos-watching') {
      window.location.href = '/';
      return;
    }
    if (!wwModal) return;
    wwModal.hidden = true;
    document.body.style.overflow = '';
    isManageMode = false;
    isSwitchingProfile = false;
    pendingPinProfile = null;
    delete document.body.dataset.showWhosWatching;
    resetProfileSelectionAnimations();

    if (window.location.search.includes('whosWatching')) {
      const urlParams = new URLSearchParams(window.location.search);
      urlParams.delete('whosWatching');
      const cleanUrl = window.location.pathname + (urlParams.toString() ? '?' + urlParams.toString() : '') + window.location.hash;
      window.history.replaceState({}, document.title, cleanUrl);
    }
  }

  if (wwBtn) {
    wwBtn.addEventListener('click', openWhosWatching);
  }
  if (wwCancelBtn) {
    wwCancelBtn.addEventListener('click', closeWhosWatching);
  }
  if (wwManageBtn) {
    wwManageBtn.addEventListener('click', () => {
      isManageMode = !isManageMode;
      if (wwSelectTitle) wwSelectTitle.textContent = isManageMode ? 'Manage Profiles' : "Who's watching?";
      if (wwSelectSub) wwSelectSub.textContent = '';
      wwManageBtn.textContent = isManageMode ? 'DONE' : 'MANAGE PROFILES';
      const isMandatory = document.body.dataset.showWhosWatching === 'true';
      if (wwCancelBtn) {
        wwCancelBtn.hidden = isManageMode || isMandatory;
        wwCancelBtn.style.display = (isManageMode || isMandatory) ? 'none' : '';
      }
      renderProfiles();
    });
  }

  // Keyboard shortcuts for Who's Watching: ArrowLeft / ArrowRight / Home / End + Escape
  if (wwGrid) {
    wwGrid.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return;
      const tiles = [...wwGrid.querySelectorAll('.ww-profile-item')].filter(el => el.offsetParent !== null);
      if (!tiles.length) return;
      const curIdx = tiles.indexOf(document.activeElement);
      if (curIdx < 0 && e.key !== 'Home' && e.key !== 'End') return;
      e.preventDefault();
      let nextIdx = 0;
      if (e.key === 'ArrowRight') nextIdx = (curIdx + 1) % tiles.length;
      else if (e.key === 'ArrowLeft') nextIdx = (curIdx - 1 + tiles.length) % tiles.length;
      else if (e.key === 'End') nextIdx = tiles.length - 1;
      tiles[nextIdx]?.focus();
    });
  }

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !wwModal || wwModal.hidden) return;
    if (isHeroPinActive) {
      e.preventDefault();
      cancelHeroPinChallenge();
    } else if (wwViewForm && !wwViewForm.hidden) {
      e.preventDefault();
      resetDeleteBtn();
      wwViewForm.hidden = true;
      if (wwViewSelect) wwViewSelect.hidden = false;
    } else if (isManageMode) {
      e.preventDefault();
      wwManageBtn?.click();
    } else if (document.body.dataset.showWhosWatching !== 'true' && window.location.pathname !== '/whos-watching') {
      e.preventDefault();
      closeWhosWatching();
    }
  });
  if (wwFormCancel) {
    wwFormCancel.addEventListener('click', () => {
      resetDeleteBtn();
      if (wwViewForm) wwViewForm.hidden = true;
      if (wwViewSelect) wwViewSelect.hidden = false;
    });
  }
  if (wwProfileName) {
    wwProfileName.addEventListener('input', () => {
      if (wwCharCount) wwCharCount.textContent = `${wwProfileName.value.length}/20`;
    });
  }
  if (wwAvatarSearchInput) {
    wwAvatarSearchInput.addEventListener('input', (e) => {
      renderAvatarGrid(e.target.value.trim());
    });
  }

  // Kids Profile Toggle
  if (wwIsKids) {
    wwIsKids.addEventListener('change', () => {
      if (wwIsKids.checked) {
        const editNum = wwEditId && wwEditId.value ? Number(wwEditId.value) : null;
        if (!hasLockedAdultProfile(editNum)) {
          wwIsKids.checked = false;
          if (wwKidsLockNotice) {
            wwKidsLockNotice.textContent = 'An adult profile must have a PIN lock first before creating or enabling a Kids profile.';
            wwKidsLockNotice.style.display = 'block';
            setTimeout(() => {
              if (wwKidsLockNotice) wwKidsLockNotice.style.display = 'none';
            }, 4500);
          }
        } else {
          if (wwKidsLockNotice) wwKidsLockNotice.style.display = 'none';
        }
      } else {
        if (wwKidsLockNotice) wwKidsLockNotice.style.display = 'none';
      }
    });
  }

  // Lock PIN Toggle & Change PIN button
  if (wwLockPin) {
    wwLockPin.addEventListener('change', () => {
      const editId = wwEditId && wwEditId.value ? Number(wwEditId.value) : null;
      const existing = editId ? profilesData.find(p => p.id === editId) : null;
      const hadPin = Boolean(existing && existing.has_pin);

      if (wwLockPin.checked) {
        if (hadPin) {
          if (wwPinFormGroup) wwPinFormGroup.style.display = 'none';
          if (wwPinChangeBtn) wwPinChangeBtn.style.display = 'inline-block';
          if (wwPinStatusText) wwPinStatusText.textContent = 'Profile is locked with a PIN.';
          if (wwOldPinRow) wwOldPinRow.style.display = 'none';
          if (wwNewPinRow) wwNewPinRow.style.display = 'block';
          if (wwOldPinInput) wwOldPinInput.value = '';
          if (wwPinInput) wwPinInput.value = '';
          if (wwPinFormError) wwPinFormError.style.display = 'none';
        } else {
          if (wwPinFormGroup) wwPinFormGroup.style.display = 'block';
          if (wwOldPinRow) wwOldPinRow.style.display = 'none';
          if (wwNewPinRow) wwNewPinRow.style.display = 'block';
          if (wwPinInputLabel) wwPinInputLabel.textContent = 'Enter 4-Digit PIN';
          if (wwPinChangeBtn) wwPinChangeBtn.style.display = 'none';
          if (wwPinStatusText) wwPinStatusText.textContent = '';
          if (wwPinInput) {
            wwPinInput.value = '';
            wwPinInput.focus();
          }
        }
      } else {
        if (hadPin) {
          // Turning off existing PIN lock: prompt for current PIN
          if (wwPinFormGroup) wwPinFormGroup.style.display = 'block';
          if (wwOldPinRow) wwOldPinRow.style.display = 'block';
          if (wwNewPinRow) wwNewPinRow.style.display = 'none';
          if (wwPinChangeBtn) wwPinChangeBtn.style.display = 'none';
          if (wwPinStatusText) wwPinStatusText.textContent = 'Enter your current PIN to turn off lock.';
          if (wwOldPinInput) {
            wwOldPinInput.value = '';
            wwOldPinInput.focus();
          }
        } else {
          if (wwPinFormGroup) wwPinFormGroup.style.display = 'none';
          if (wwPinChangeBtn) wwPinChangeBtn.style.display = 'none';
          if (wwPinInput) wwPinInput.value = '';
          if (wwOldPinInput) wwOldPinInput.value = '';
          if (wwPinStatusText) wwPinStatusText.textContent = '';
          if (wwPinFormError) wwPinFormError.style.display = 'none';
        }
      }
    });
  }

  if (wwPinChangeBtn) {
    wwPinChangeBtn.addEventListener('click', () => {
      if (wwPinFormGroup) wwPinFormGroup.style.display = 'block';
      if (wwOldPinRow) wwOldPinRow.style.display = 'block';
      if (wwNewPinRow) wwNewPinRow.style.display = 'block';
      if (wwPinInputLabel) wwPinInputLabel.textContent = 'New 4-Digit PIN';
      if (wwPinChangeBtn) wwPinChangeBtn.style.display = 'none';
      if (wwPinStatusText) wwPinStatusText.textContent = 'Enter current and new PIN to update.';
      if (wwOldPinInput) {
        wwOldPinInput.value = '';
        wwOldPinInput.focus();
      }
      if (wwPinInput) wwPinInput.value = '';
    });
  }

  // Seamless Hero PIN digits inputs (auto-focus, paste, auto-submit)
  if (wwPinDigits && wwPinDigits.length) {
    wwPinDigits.forEach((digitInput, idx) => {
      digitInput.addEventListener('focus', () => {
        if (window.innerWidth <= 680 && wwModal && wwModal.scrollTop) {
          wwModal.scrollTop = 0;
        }
      });

      digitInput.addEventListener('input', () => {
        const val = digitInput.value.replace(/\D/g, '');
        digitInput.value = val ? val[val.length - 1] : '';
        if (digitInput.value && idx < wwPinDigits.length - 1) {
          wwPinDigits[idx + 1].focus({ preventScroll: true });
        }
        const enteredPin = Array.from(wwPinDigits).map(i => i.value).join('');
        if (enteredPin.length === 4 && pendingPinProfile) {
          submitHeroPin(enteredPin);
        }
      });

      digitInput.addEventListener('keydown', (e) => {
        if (e.key === 'Backspace' && !digitInput.value && idx > 0) {
          wwPinDigits[idx - 1].focus({ preventScroll: true });
        } else if (e.key === 'ArrowLeft' && idx > 0) {
          wwPinDigits[idx - 1].focus({ preventScroll: true });
        } else if (e.key === 'ArrowRight' && idx < wwPinDigits.length - 1) {
          wwPinDigits[idx + 1].focus({ preventScroll: true });
        }
      });

      digitInput.addEventListener('paste', (e) => {
        e.preventDefault();
        const pasted = (e.clipboardData || window.clipboardData).getData('text').replace(/\D/g, '').slice(0, 4);
        if (!pasted) return;
        pasted.split('').forEach((char, i) => {
          if (wwPinDigits[i]) wwPinDigits[i].value = char;
        });
        if (pasted.length === 4 && pendingPinProfile) {
          submitHeroPin(pasted);
        } else if (wwPinDigits[pasted.length]) {
          wwPinDigits[pasted.length].focus({ preventScroll: true });
        }
      });
    });
  }

  if (wwPinCancelBtn) {
    wwPinCancelBtn.addEventListener('click', cancelHeroPinChallenge);
  }

  if (wwProfileForm) {
    wwProfileForm.addEventListener('submit', async e => {
      e.preventDefault();
      const name = (wwProfileName ? wwProfileName.value : '').trim();
      if (!name) return;
      const isKids = wwIsKids ? (wwIsKids.checked ? 1 : 0) : 0;
      const editId = wwEditId ? wwEditId.value : '';
      const existing = editId ? profilesData.find(p => p.id === Number(editId)) : null;
      const hadPin = Boolean(existing && existing.has_pin);
      const lockPinChecked = wwLockPin ? wwLockPin.checked : false;
      const enteredNewPin = wwPinInput ? wwPinInput.value.trim() : '';
      const enteredOldPin = wwOldPinInput ? wwOldPinInput.value.trim() : '';

      if (isKids) {
        const editNum = editId ? Number(editId) : null;
        if (!hasLockedAdultProfile(editNum)) {
          if (wwKidsLockNotice) {
            wwKidsLockNotice.textContent = 'An adult profile must have a PIN lock first before creating or enabling a Kids profile.';
            wwKidsLockNotice.style.display = 'block';
          }
          return;
        }
      }

      if (wwPinFormError) wwPinFormError.style.display = 'none';

      let pinVal = undefined;
      let removePin = false;
      let oldPinVal = undefined;

      if (hadPin) {
        if (!lockPinChecked) {
          // Turning off lock: current PIN required
          if (!enteredOldPin || !/^\d{4}$/.test(enteredOldPin)) {
            if (wwPinFormError) {
              wwPinFormError.textContent = 'Enter your current 4-digit PIN to turn off lock.';
              wwPinFormError.style.display = 'block';
            }
            if (wwOldPinInput) wwOldPinInput.focus();
            return;
          }
          removePin = true;
          oldPinVal = enteredOldPin;
        } else if (enteredNewPin || enteredOldPin) {
          // Changing PIN: both old and new PIN required
          if (!enteredOldPin || !/^\d{4}$/.test(enteredOldPin)) {
            if (wwPinFormError) {
              wwPinFormError.textContent = 'Current 4-digit PIN is required.';
              wwPinFormError.style.display = 'block';
            }
            if (wwOldPinInput) wwOldPinInput.focus();
            return;
          }
          if (!enteredNewPin || !/^\d{4}$/.test(enteredNewPin)) {
            if (wwPinFormError) {
              wwPinFormError.textContent = 'New PIN must be exactly 4 digits.';
              wwPinFormError.style.display = 'block';
            }
            if (wwPinInput) wwPinInput.focus();
            return;
          }
          pinVal = enteredNewPin;
          oldPinVal = enteredOldPin;
        }
      } else {
        if (lockPinChecked) {
          if (!enteredNewPin || !/^\d{4}$/.test(enteredNewPin)) {
            if (wwPinFormError) {
              wwPinFormError.textContent = 'Please enter a 4-digit PIN for the profile.';
              wwPinFormError.style.display = 'block';
            }
            if (wwPinInput) {
              if (wwPinFormGroup) wwPinFormGroup.style.display = 'block';
              wwPinInput.focus();
            }
            return;
          }
          pinVal = enteredNewPin;
        }
      }

      const payload = {
        name,
        avatar: selectedAvatar,
        is_kids: isKids
      };
      if (pinVal) payload.pin = pinVal;
      if (removePin) payload.remove_pin = true;
      if (oldPinVal) payload.old_pin = oldPinVal;

      try {
        if (wwSaveBtn) {
          wwSaveBtn.disabled = true;
          wwSaveBtn.textContent = 'Saving...';
        }
        let res;
        if (editId) {
          res = await fetch(`/api/profiles/${editId}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
          });
        } else {
          res = await fetch('/api/profiles', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
          });
        }
        if (res.ok) {
          const savedData = await res.json();
          if (!editId && savedData && savedData.id) {
            // Activate newly created profile in session
            const switchPromise = fetch(`/api/profiles/${savedData.id}/switch`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ pin: pinVal || '' })
            });

            // Smooth center hero transition for the new profile
            const previewBox = document.querySelector('.ww-avatar-preview-box');
            const formMain = document.querySelector('.ww-form-main');
            const previewName = document.getElementById('ww-form-preview-name');

            if (formMain) {
              formMain.style.transition = 'opacity 0.25s ease';
              formMain.style.opacity = '0';
            }
            if (previewName) {
              previewName.style.transition = 'opacity 0.25s ease';
              previewName.style.opacity = '0';
            }

            if (previewBox) {
              const rect = previewBox.getBoundingClientRect();
              const currentCenterX = rect.left + rect.width / 2;
              const currentCenterY = rect.top + rect.height / 2;
              const viewportCenterX = window.innerWidth / 2;
              const viewportCenterY = window.innerHeight / 2;
              const deltaX = Math.round(viewportCenterX - currentCenterX);
              const deltaY = Math.round(viewportCenterY - currentCenterY);

              previewBox.style.zIndex = '9999';
              previewBox.style.transition = 'transform 0.44s cubic-bezier(0.16, 1, 0.3, 1), box-shadow 0.44s ease';
              previewBox.style.transform = `translate3d(${deltaX}px, ${deltaY}px, 0) scale(1.25)`;
              previewBox.style.boxShadow = '0 24px 60px rgba(0, 0, 0, 0.9), 0 0 35px rgba(245, 179, 1, 0.45)';
            }

            const navImg = document.getElementById('nav-profile-avatar-img');
            if (navImg && savedData.avatar) {
              navImg.src = savedData.avatar;
            }
            const settingsName = document.querySelector('.s-settings-user-name');
            if (settingsName && savedData.name) {
              settingsName.textContent = savedData.name;
            }

            await switchPromise;

            setTimeout(() => {
              window.location.href = '/';
            }, 500);
            return;
          }
          await loadProfiles();
          switchView(wwViewSelect);
        } else {
          if (wwSaveBtn) {
            wwSaveBtn.disabled = false;
            wwSaveBtn.textContent = 'Save';
          }
          const errData = await res.json().catch(() => ({}));
          if (wwPinFormError) {
            wwPinFormError.textContent = errData.error || 'Failed to save profile.';
            wwPinFormError.style.display = 'block';
          }
        }
      } catch (err) {
        if (wwSaveBtn) {
          wwSaveBtn.disabled = false;
          wwSaveBtn.textContent = 'Save';
        }
        console.error('Error saving profile:', err);
        if (wwPinFormError) {
          wwPinFormError.textContent = 'Network error. Please try again.';
          wwPinFormError.style.display = 'block';
        }
      }
    });
  }

  // Inline Two-Tap Delete Confirmation in the Same Button (No popup box)
  if (wwDeleteBtn) {
    wwDeleteBtn.addEventListener('click', async (e) => {
      e.preventDefault();
      const editId = wwEditId ? wwEditId.value : '';
      if (!editId) return;

      // 1st Tap: Switch button into confirmation mode
      if (!wwDeleteBtn.classList.contains('confirming')) {
        wwDeleteBtn.classList.add('confirming');
        wwDeleteBtn.textContent = 'Tap again to delete for Good';
        if (wwDeleteTimeout) clearTimeout(wwDeleteTimeout);
        // Auto-revert after 4.5 seconds if user changes mind
        wwDeleteTimeout = setTimeout(() => {
          resetDeleteBtn();
        }, 4500);
        return;
      }

      // 2nd Tap: User confirmed - execute delete!
      if (wwDeleteTimeout) {
        clearTimeout(wwDeleteTimeout);
        wwDeleteTimeout = null;
      }
      wwDeleteBtn.textContent = 'Deleting...';
      wwDeleteBtn.disabled = true;

      try {
        const res = await fetch(`/api/profiles/${editId}`, { method: 'DELETE' });
        if (res.ok) {
          resetDeleteBtn();
          await loadProfiles();
          switchView(wwViewSelect);
        } else {
          const errData = await res.json().catch(() => ({}));
          resetDeleteBtn();
          if (wwPinFormError) {
            wwPinFormError.textContent = errData.error || 'Failed to delete profile.';
            wwPinFormError.style.display = 'block';
          }
        }
      } catch (err) {
        console.error('Error deleting profile:', err);
        resetDeleteBtn();
      }
    });
  }

  // Handle standalone "/whos-watching" page vs. modal mode
  const isStandalonePage = window.location.pathname === '/whos-watching';
  if (isStandalonePage) {
    if (wwModal) wwModal.hidden = false;
    isManageMode = false;
    loadProfiles();
  } else {
    // Auto-open "Who's watching?" modal on regular site pages if requested
    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.has('whosWatching') || document.body.dataset.showWhosWatching === 'true') {
      openWhosWatching();
      if (urlParams.has('whosWatching')) {
        urlParams.delete('whosWatching');
        const cleanUrl = window.location.pathname + (urlParams.toString() ? '?' + urlParams.toString() : '') + window.location.hash;
        window.history.replaceState({}, document.title, cleanUrl);
      }
    }
  }

  // Settings Dropdown Toggle (Images 1 & 2)
  const settingsBtn = document.getElementById('btn-settings-toggle');
  const settingsMenu = document.getElementById('s-settings-menu');

  if (settingsBtn && settingsMenu) {
    settingsBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const isHidden = settingsMenu.hidden;
      settingsMenu.hidden = !isHidden;
      settingsBtn.setAttribute('aria-expanded', isHidden ? 'true' : 'false');
    });

    document.addEventListener('click', (e) => {
      if (!settingsMenu.hidden && !settingsMenu.contains(e.target) && !settingsBtn.contains(e.target)) {
        settingsMenu.hidden = true;
        settingsBtn.setAttribute('aria-expanded', 'false');
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (wwDeleteDialog && !wwDeleteDialog.hidden) {
          wwDeleteDialog.hidden = true;
          e.stopPropagation();
          return;
        }
        if (isHeroPinActive) {
          cancelHeroPinChallenge();
          e.stopPropagation();
          return;
        }
        if (!settingsMenu.hidden) {
          settingsMenu.hidden = true;
          settingsBtn.setAttribute('aria-expanded', 'false');
        } else if (wwModal && !wwModal.hidden) {
          if (wwViewForm && !wwViewForm.hidden) {
            switchView(wwViewSelect);
          } else if (document.body.dataset.showWhosWatching !== 'true') {
            closeWhosWatching();
          }
        }
      }
    });
  }

  // -------------------------------------------------------------
  // Anti-Redirect & Ad-Shield Protection (for Vidy & Embedded Players)
  // -------------------------------------------------------------
  // Vidy player embeds contain third-party ad scripts that attempt to hijack
  // the top window via window.open or Navigation API redirects.
  // Because Vidy has internal anti-sandbox detection that halts playback under HTML `sandbox`,
  // we keep HTML sandbox off Vidy and shield the top window silently without beforeunload prompts.

  // 1. Intercept window.open popups targeted at top or parent
  const nativeWindowOpen = window.open;
  window.open = function(url, target, features) {
    // Allow CineBase's own Picture-in-Picture window
    if (target === 'cinebase-player') {
      return nativeWindowOpen.call(window, url, target, features);
    }
    const showAds = localStorage.getItem('cinebase.showAds') === 'true';
    if (!showAds) {
      console.warn('[CineBase Shield] Blocked popup window:', url);
      return null;
    }
    return nativeWindowOpen.call(window, url, target, features);
  };

  // 2. Navigation API trap (Chromium: Chrome, Edge, Brave, Opera)
  // Cross-origin navigations from the top window are silently blocked when showAds is off
  if (typeof window.navigation !== 'undefined' && window.navigation.addEventListener) {
    window.navigation.addEventListener('navigate', (e) => {
      const showAds = localStorage.getItem('cinebase.showAds') === 'true';
      if (showAds) return;

      try {
        const dest = new URL(e.destination.url);
        const isExternal = dest.origin !== window.location.origin;
        if (isExternal) {
          if (e.cancelable) {
            e.preventDefault();
            console.warn('[CineBase Shield] Blocked external redirect to:', e.destination.url);
          }
        }
      } catch {}
    });
  }

  // Note: Do NOT attach a blocking `beforeunload` handler (`e.returnValue = ''`), as it triggers
  // Chrome's "Leave site? Changes you made may not be saved." dialog when users close or refresh the tab.

  // Ad & Redirect Shield ("Turn off ads" switch — ON by default):
  // - Vidy (vidy.st) detects HTML `sandbox` and halts playback, so Vidy never gets `sandbox`;
  //   its top-window redirects are shielded silently via Navigation API + window.open.
  // - Other iframe mirrors receive `sandbox` when "Turn off ads" is ON to block popups/redirects.
  //   If a mirror needs ads allowed to play, users see a friendly "Allow ads & retry" button.
  const AD_SANDBOX_FLAGS = 'allow-scripts allow-same-origin allow-forms allow-presentation';

  function isVidyUrl(rawUrl) {
    if (!rawUrl || rawUrl === 'about:blank') return false;
    try {
      const host = new URL(rawUrl, window.location.href).hostname.toLowerCase();
      return host === 'vidy.st' || host.endsWith('.vidy.st');
    } catch {
      return String(rawUrl).toLowerCase().includes('vidy.st');
    }
  }

  function syncAllowAdsHint(srcStr) {
    const btn = document.getElementById('btn-allow-ads-retry');
    if (!btn) return;
    const activeIframe = document.querySelector('#player iframe');
    const urlStr = String(srcStr || activeIframe?.getAttribute('src') || activeIframe?.src || '').trim();
    const showAds = localStorage.getItem('cinebase.showAds') === 'true';
    const showHint = Boolean(activeIframe && !activeIframe.hidden && urlStr && urlStr !== 'about:blank' && !showAds && !isVidyUrl(urlStr));
    btn.hidden = !showHint;
  }

  function applyAdSandbox(iframeEl, targetUrl) {
    if (!iframeEl) return iframeEl;
    const srcStr = String(targetUrl || iframeEl.getAttribute('src') || iframeEl.src || '').trim();
    const showAds = localStorage.getItem('cinebase.showAds') === 'true';
    const wantSandbox = Boolean(srcStr && srcStr !== 'about:blank' && !showAds && !isVidyUrl(srcStr));
    const curSandbox = iframeEl.getAttribute('sandbox');
    const matches = wantSandbox ? curSandbox === AD_SANDBOX_FLAGS : curSandbox === null;
    if (matches) {
      syncAllowAdsHint(srcStr);
      return iframeEl;
    }

    if (iframeEl.parentNode) {
      const fresh = iframeEl.cloneNode(false);
      if (wantSandbox) fresh.setAttribute('sandbox', AD_SANDBOX_FLAGS);
      else fresh.removeAttribute('sandbox');
      fresh.removeAttribute('src');
      iframeEl.parentNode.replaceChild(fresh, iframeEl);
      syncAllowAdsHint(srcStr);
      return fresh;
    }

    if (wantSandbox) iframeEl.setAttribute('sandbox', AD_SANDBOX_FLAGS);
    else iframeEl.removeAttribute('sandbox');
    syncAllowAdsHint(srcStr);
    return iframeEl;
  }

  const allowAdsBtn = document.getElementById('btn-allow-ads-retry');
  if (allowAdsBtn) {
    allowAdsBtn.addEventListener('click', () => {
      localStorage.setItem('cinebase.showAds', 'true');
      const t = document.getElementById('toggle-show-ads');
      if (t) t.checked = false;
      const activeIframe = document.querySelector('#player iframe');
      if (activeIframe) {
        const currentSrc = activeIframe.getAttribute('src') || activeIframe.src;
        const updated = applyAdSandbox(activeIframe, currentSrc);
        if (updated && currentSrc && currentSrc !== 'about:blank' && updated !== activeIframe) {
          updated.src = currentSrc;
        }
      }
      allowAdsBtn.hidden = true;
    });
  }

  const adsToggle = document.getElementById('toggle-show-ads');
  if (adsToggle) {
    // Switch checked = "Turn off ads" ON (cinebase.showAds !== 'true')
    adsToggle.checked = localStorage.getItem('cinebase.showAds') !== 'true';
    adsToggle.addEventListener('change', () => {
      localStorage.setItem('cinebase.showAds', adsToggle.checked ? 'false' : 'true');
      const activeIframe = document.querySelector('#player iframe');
      if (activeIframe) {
        const currentSrc = activeIframe.getAttribute('src') || activeIframe.src;
        const updated = applyAdSandbox(activeIframe, currentSrc);
        if (updated && currentSrc && currentSrc !== 'about:blank' && updated !== activeIframe) {
          updated.src = currentSrc;
        }
      }
      syncAllowAdsHint();
    });
  }

  // Interactive "+ Watchlist" Toggle Button on Detail Pages
  const watchlistBtn = document.getElementById('btn-watchlist-toggle');
  if (watchlistBtn) {
    const mediaType = watchlistBtn.dataset.mediaType || 'movie';
    const mediaId = watchlistBtn.dataset.mediaId || '';
    const btnText = watchlistBtn.querySelector('.btn-watchlist-text');

    function updateWatchlistBtnUI(isIn) {
      watchlistBtn.classList.toggle('in-watchlist', isIn);
      if (btnText) {
        btnText.textContent = isIn ? '✓ In Watchlist' : '+ Watchlist';
      }
    }

    // Check if title is already in watchlist for current active profile
    if (mediaType && mediaId) {
      fetch(`/api/watchlist/status/${encodeURIComponent(mediaType)}/${encodeURIComponent(mediaId)}`)
        .then(res => res.json())
        .then(data => {
          if (data && typeof data.inWatchlist === 'boolean') {
            updateWatchlistBtnUI(data.inWatchlist);
          }
        })
        .catch(() => {});
    }

    watchlistBtn.addEventListener('click', async (e) => {
      e.preventDefault();
      watchlistBtn.disabled = true;
      try {
        const payload = {
          media_type: mediaType,
          media_id: mediaId,
          title: watchlistBtn.dataset.title || '',
          poster_url: watchlistBtn.dataset.poster || '',
          release_year: watchlistBtn.dataset.year || '',
          rating: watchlistBtn.dataset.rating ? parseFloat(watchlistBtn.dataset.rating) : null,
          href: watchlistBtn.dataset.href || window.location.pathname
        };
        const res = await fetch('/api/watchlist', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        if (res.ok) {
          const data = await res.json();
          updateWatchlistBtnUI(Boolean(data.saved || data.inWatchlist));
        }
      } catch (err) {
        console.error('Watchlist toggle error:', err);
      } finally {
        watchlistBtn.disabled = false;
      }
    });
  }

  // Watch Party Modal
  const wpBtn = document.getElementById('btn-watch-party');
  const wpModal = document.getElementById('watchparty-modal');
  const wpClose = document.getElementById('btn-close-watchparty');
  const wpRoomLink = document.getElementById('wp-room-link');
  const wpCopyBtn = document.getElementById('btn-wp-copy');
  const wpCopiedMsg = document.getElementById('wp-copied-msg');

  if (wpBtn && wpModal) {
    wpBtn.addEventListener('click', () => {
      if (settingsMenu) {
        settingsMenu.hidden = true;
        settingsBtn?.setAttribute('aria-expanded', 'false');
      }
      const roomCode = Math.random().toString(36).substring(2, 9);
      const link = window.location.origin + window.location.pathname + '?party=' + roomCode;
      if (wpRoomLink) wpRoomLink.value = link;
      if (wpCopiedMsg) wpCopiedMsg.hidden = true;
      wpModal.hidden = false;
      document.body.style.overflow = 'hidden';
    });
  }

  if (wpClose && wpModal) {
    wpClose.addEventListener('click', () => {
      wpModal.hidden = true;
      document.body.style.overflow = '';
    });
  }

  if (wpCopyBtn && wpRoomLink) {
    wpCopyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(wpRoomLink.value);
        if (wpCopiedMsg) {
          wpCopiedMsg.hidden = false;
          setTimeout(() => { if (wpCopiedMsg) wpCopiedMsg.hidden = true; }, 3000);
        }
      } catch (err) {
        wpRoomLink.select();
        document.execCommand('copy');
        if (wpCopiedMsg) {
          wpCopiedMsg.hidden = false;
          setTimeout(() => { if (wpCopiedMsg) wpCopiedMsg.hidden = true; }, 3000);
        }
      }
    });
  }

  // Netflix-style hover preview: hovering a poster opens a larger card that plays the trailer muted.
  // Mouse/trackpad only, and off for people who prefer reduced motion.
  const mq = q => !!window.matchMedia?.(q).matches;
  if (mq('(hover: hover) and (pointer: fine)') && !mq('(prefers-reduced-motion: reduce)')) {
    const OPEN_DELAY = 600, CLOSE_DELAY = 180;
    const trailers = new Map(); // "movie:27205" -> YouTube key | null
    let openTimer, closeTimer, current = null, pv = null, req = 0;

    const mk = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
    // Smaller TMDB backdrop for the card; fetched as soon as the hover starts
    const pvImg = card => (card.dataset.pvImg || '').replace('/t/p/w1280/', '/t/p/w780/');
    const ytCommand = (frame, func) => frame?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args: [] }), 'https://www.youtube-nocookie.com');

    async function trailerFor(card) {
      if (card.dataset.pvYt) return card.dataset.pvYt;
      const { pvMedia: media, pvId: id } = card.dataset;
      if (!id) return null;
      const key = `${media}:${id}`;
      if (!trailers.has(key)) {
        try {
          const r = await fetch(`/preview/${media}/${id}`);
          trailers.set(key, r.ok ? (await r.json()).trailer : null);
        } catch { return null; }
      }
      return trailers.get(key);
    }

    // Close with the reverse morph back into the poster (or instantly, e.g. on scroll)
    function closePreview(instant = false) {
      clearTimeout(openTimer);
      current = null;
      if (!pv) return;
      const old = pv;
      pv = null;
      const done = () => { old.remove(); old._card?.classList.remove('pv-open'); };
      if (instant === true) return done();
      old.classList.remove('in');
      setTimeout(done, 320);
    }

    async function openPreview(card) {
      const myReq = ++req;
      if (pv) { pv.remove(); pv._card?.classList.remove('pv-open'); pv = null; }
      current = card;
      card.classList.add('pv-open'); // drop the poster's own hover lift so the morph starts from its real box
      const href = card.getAttribute('href');
      const poster = card.querySelector('.poster') || card;
      const pr = poster.getBoundingClientRect();
      const width = Math.min(Math.max(pr.width * 1.9, 300), 420);
      const left = Math.min(Math.max(pr.left + pr.width / 2 - width / 2, 8), innerWidth - width - 8);

      pv = mk('div', 'pv');
      pv._card = card;
      pv.style.width = `${width}px`;
      pv.style.left = `${left}px`;
      const inner = mk('div', 'pv-inner');
      const media = mk('div', 'pv-media');
      // Blurred poster fills the frame instantly; the backdrop fades in over it once loaded
      const posterSrc = poster.querySelector('img')?.currentSrc;
      if (posterSrc) { const blur = mk('img', 'pv-blur'); blur.src = posterSrc; blur.alt = ''; media.append(blur); }
      if (pvImg(card)) {
        const bg = mk('img', 'pv-bg');
        bg.alt = '';
        bg.addEventListener('load', () => bg.classList.add('on'));
        bg.src = pvImg(card);
        if (bg.complete) bg.classList.add('on');
        media.append(bg);
      }
      const body = mk('div', 'pv-body');
      const cta = mk('div', 'pv-cta');
      const playBtn = mk('a', 'sbtn sbtn-play', '▶ Play'); playBtn.href = `${href}#watch`;
      const info = mk('a', 'sbtn sbtn-glass', 'More info'); info.href = href;
      cta.append(playBtn, info);
      body.append(mk('b', null, card.dataset.pvTitle), mk('small', null, card.dataset.pvMeta), cta);
      // A copy of the poster sits exactly over the real one and fades out as the card opens
      const ghost = poster.cloneNode(true);
      ghost.className = 'poster pv-ghost';
      inner.append(media, body, ghost);
      pv.append(inner);
      pv.addEventListener('mouseenter', () => clearTimeout(closeTimer));
      pv.addEventListener('mouseleave', () => { closeTimer = setTimeout(closePreview, CLOSE_DELAY); });
      document.body.append(pv);

      // Centre on the poster, kept inside the viewport
      const h = pv.offsetHeight;
      const top = Math.min(Math.max(pr.top + pr.height / 2 - h / 2, 8), innerHeight - h - 8);
      pv.style.top = `${top}px`;
      // Start clipped to the poster's box (relative to the card), then grow to the full card
      const x = pr.left - left, y = pr.top - top;
      Object.assign(ghost.style, { left: `${x}px`, top: `${y}px`, width: `${pr.width}px`, height: `${pr.height}px` });
      const clamp = v => Math.max(0, Math.round(v));
      inner.style.setProperty('--from', `inset(${clamp(y)}px ${clamp(width - x - pr.width)}px ${clamp(h - y - pr.height)}px ${clamp(x)}px round 8px)`);
      inner.getBoundingClientRect(); // commit the start state before transitioning
      requestAnimationFrame(() => pv?.classList.add('in'));

      const key = await trailerFor(card);
      if (myReq !== req || !pv || !key) return; // moved on, or no trailer: keep the still image
      const frame = mk('iframe');
      frame.title = `${card.dataset.pvTitle} trailer`;
      frame.allow = 'autoplay; encrypted-media';
      frame.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(key)}?autoplay=1&mute=1&controls=0&loop=1&playlist=${encodeURIComponent(key)}&modestbranding=1&rel=0&playsinline=1&disablekb=1&iv_load_policy=3&enablejsapi=1`;
      frame.addEventListener('load', () => setTimeout(() => frame.classList.add('on'), 700)); // hide YouTube's loading frame
      let muted = true;
      const mute = mk('button', 'pv-mute', '🔇');
      mute.type = 'button';
      mute.setAttribute('aria-label', 'Unmute trailer');
      mute.addEventListener('click', e => {
        e.preventDefault();
        muted = !muted;
        ytCommand(frame, muted ? 'mute' : 'unMute');
        mute.textContent = muted ? '🔇' : '🔊';
        mute.setAttribute('aria-label', muted ? 'Unmute trailer' : 'Mute trailer');
      });
      media.append(frame, mute);
    }

    document.addEventListener('mouseover', e => {
      const card = e.target.closest('.card-p');
      if (!card || card === current) return;
      clearTimeout(openTimer);
      clearTimeout(closeTimer);
      if (pvImg(card)) new Image().src = pvImg(card); // warm the cache during the hover delay
      openTimer = setTimeout(() => openPreview(card), OPEN_DELAY);
    });
    document.addEventListener('mouseout', e => {
      const card = e.target.closest('.card-p');
      if (!card || card.contains(e.relatedTarget)) return;
      clearTimeout(openTimer);
      if (card === current && !pv?.contains(e.relatedTarget)) closeTimer = setTimeout(closePreview, CLOSE_DELAY);
    });
    addEventListener('scroll', () => closePreview(true), { passive: true });
    document.querySelectorAll('.track').forEach(t => t.addEventListener('scroll', () => closePreview(true), { passive: true }));
    addEventListener('keydown', e => { if (e.key === 'Escape') closePreview(); });
  }

  // Vidy player: dedicated engine for movies, series, and anime + quick season/episode navigation
  const player = document.getElementById('player');
  if (player) {
    const cfg = JSON.parse(player.dataset.cfg);
    const mainIframe = () => player.querySelector('iframe');
    applyAdSandbox(mainIframe());
    const EP_KEY = `cinebase.ep.${cfg.key}`;
    const AUTONEXT_KEY = 'cinebase.autonext';
    let autoNext = localStorage.getItem(AUTONEXT_KEY) !== 'false';
    const autoNextBtn = document.getElementById('p-autonext');
    function syncAutoNext() {
      if (!autoNextBtn) return;
      autoNextBtn.textContent = `Auto-next: ${autoNext ? 'ON' : 'OFF'}`;
      autoNextBtn.classList.toggle('off', !autoNext);
    }
    syncAutoNext();
    if (autoNextBtn) {
      autoNextBtn.addEventListener('click', () => {
        autoNext = !autoNext;
        localStorage.setItem(AUTONEXT_KEY, autoNext ? 'true' : 'false');
        syncAutoNext();
      });
    }

    const state = { s: 1, e: 1 };
    let pendingNav = null; // { s, e, deadline } to guard against stale messages during episode change

    // Watch position per movie / episode (reported by Vidy events)
    const posKey = (s = state.s, e = state.e) => `cinebase.pos.${cfg.key}` + (cfg.isSeries ? `.${s}.${e}` : '');
    const resumeAt = () => {
      try {
        const key = posKey();
        const p = JSON.parse(localStorage.getItem(key) || 'null');
        if (!p || typeof p.t !== 'number' || p.t <= 30) return null;
        // If watched past 90% or within last 90 seconds, episode is completed -> restart from 0:00
        if (p.d && (p.t >= p.d - 90 || (p.d > 120 && p.t / p.d >= 0.90))) {
          localStorage.removeItem(key);
          return null;
        }
        // If duration was not recorded but time is over 35 min on a series / 18 min on anime, likely credits -> restart from 0:00
        if (!p.d && cfg.isSeries && p.t > (cfg.anime ? 1100 : 2100)) {
          localStorage.removeItem(key);
          return null;
        }
        return Math.floor(p.t);
      } catch { return null; }
    };

    // Pop-out: the player can move into an always-on-top Document Picture-in-Picture window
    // (Chrome/Edge) or, elsewhere, a plain pop-up window. While popped out the page frame is blank.
    let pipWin = null;   // the pop-out window
    let pipFrame = null; // player iframe inside a Document PiP window (null for a plain pop-up)
    const frame = () => pipFrame || mainIframe();

    const mirror = document.getElementById('p-mirror');
    const MIRROR_KEY = `cinebase.player.${cfg.key}`;
    const QUALITY_KEY = 'cinebase.quality';
    const mediaMount = document.getElementById('media-artplayer');
    const mediaMsg = document.getElementById('media-player-msg');
    const backupPillBtn = document.getElementById('btn-backup-player');
    let mediaArtInstance = null;
    let mediaAbort = null;

    function parseQualityHeight(label) {
      const str = String(label || '').toLowerCase();
      if (str.includes('4k') || str.includes('2160')) return 2160;
      if (/\bfhd\b/.test(str)) return 1080;
      if (/\bhd\b/.test(str)) return 720;
      const m = str.match(/(\d{3,4})\s*p?\b/);
      return m ? Number(m[1]) : 0;
    }

    function pickPreferredSource(sources) {
      if (!Array.isArray(sources) || !sources.length) return null;
      let saved = '';
      try { saved = localStorage.getItem(QUALITY_KEY) || ''; } catch {}
      const savedHeight = parseQualityHeight(saved);
      if (savedHeight > 0) {
        const exact = sources.find(s => parseQualityHeight(s.quality) === savedHeight);
        if (exact) return exact;
      }
      // Prefer 1080p -> 720p -> highest >= 720p -> highest numeric -> default/first (avoid 360p start)
      const ranked = [...sources].sort((a, b) => {
        const ha = parseQualityHeight(a.quality);
        const hb = parseQualityHeight(b.quality);
        const sa = ha === 1080 ? 3000 : ha === 720 ? 2500 : ha >= 720 ? ha : (ha > 0 ? ha : (/auto|default/i.test(String(a.quality)) ? 100 : 0));
        const sb = hb === 1080 ? 3000 : hb === 720 ? 2500 : hb >= 720 ? hb : (hb > 0 ? hb : (/auto|default/i.test(String(b.quality)) ? 100 : 0));
        return sb - sa;
      });
      return ranked[0] || sources[0];
    }

    function createHlsM3u8Handler(candidateUrls, onFatalError) {
      return function playM3u8(video, m3u8Url, art) {
        if (window.Hls && window.Hls.isSupported()) {
          if (art.hls) art.hls.destroy();
          const hls = new window.Hls({
            enableWorker: true,
            lowLatencyMode: false,
            autoStartLoad: false,
            abrEwmaDefaultEstimate: 10000000, // Start HD (10 Mbps estimate) instead of low-bitrate 360p
            abrMaxWithRealBitrate: true,
            startLevel: -1
          });
          let attemptIdx = Math.max(0, candidateUrls.indexOf(m3u8Url));

          hls.on(window.Hls.Events.MANIFEST_PARSED, (_, parsed) => {
            const levels = Array.isArray(parsed?.levels) ? parsed.levels : hls.levels || [];
            if (!levels.length) {
              hls.startLoad();
              return;
            }
            let saved = '';
            try { saved = localStorage.getItem(QUALITY_KEY) || ''; } catch {}
            const isAutoPref = saved.trim().toLowerCase() === 'auto';
            const targetH = parseQualityHeight(saved) || 1080;

            let bestIdx = -1;
            if (!isAutoPref) {
              // Exact saved height -> closest >= 720 (preferring 1080 then 720) -> highest height/bitrate (never default to 360p)
              const indexed = levels.map((lvl, idx) => ({
                idx,
                h: Number(lvl.height) || parseQualityHeight(lvl.name) || 0,
                bw: Number(lvl.bitrate) || 0
              }));
              const exact = indexed.find(x => x.h === targetH);
              if (exact) {
                bestIdx = exact.idx;
              } else {
                const hd = indexed
                  .filter(x => x.h >= 720)
                  .sort((a, b) => (a.h === 1080 ? -1 : b.h === 1080 ? 1 : (b.h - a.h) || (b.bw - a.bw)));
                if (hd.length) bestIdx = hd[0].idx;
                else {
                  indexed.sort((a, b) => (b.h - a.h) || (b.bw - a.bw));
                  bestIdx = indexed[0].idx;
                }
              }
            }

            if (bestIdx >= 0) {
              hls.startLevel = bestIdx;
              hls.currentLevel = bestIdx;
              hls.nextLevel = bestIdx;
              hls.loadLevel = bestIdx;
            }
            hls.startLoad();

            if (levels.length > 1 && art.setting && typeof art.setting.update === 'function') {
              const items = levels
                .map((lvl, idx) => {
                  const h = Number(lvl.height) || 0;
                  const bw = Number(lvl.bitrate) || 0;
                  const label = h ? `${h}p` : (bw ? `${Math.round(bw / 1000)}k` : `Level ${idx + 1}`);
                  return { idx, h, bw, html: label, default: bestIdx === idx };
                })
                .sort((a, b) => (b.h - a.h) || (b.bw - a.bw));
              items.push({ idx: -1, h: 0, bw: 0, html: 'Auto', default: bestIdx === -1 });

              const currentLabel = bestIdx >= 0 ? (items.find(x => x.idx === bestIdx)?.html || 'HD') : 'Auto';
              try {
                const qSetting = {
                  name: 'hls-quality',
                  html: 'Quality',
                  tooltip: currentLabel,
                  selector: items,
                  onSelect(item) {
                    hls.currentLevel = item.idx;
                    hls.nextLevel = item.idx;
                    try {
                      localStorage.setItem(QUALITY_KEY, item.idx === -1 ? 'auto' : item.html);
                    } catch {}
                    return item.html;
                  }
                };
                if (typeof art.setting.find === 'function' && art.setting.find('hls-quality')) {
                  art.setting.update(qSetting);
                } else if (typeof art.setting.add === 'function') {
                  art.setting.add(qSetting);
                } else {
                  art.setting.update(qSetting);
                }
              } catch {}
            }
          });

          hls.on(window.Hls.Events.ERROR, (_, errData) => {
            if (!errData?.fatal) return;
            attemptIdx++;
            if (attemptIdx < candidateUrls.length) {
              hls.loadSource(candidateUrls[attemptIdx]);
              return;
            }
            try { hls.destroy(); } catch {}
            onFatalError(errData);
          });

          hls.loadSource(m3u8Url);
          hls.attachMedia(video);
          art.hls = hls;
          art.on('destroy', () => { try { hls.destroy(); } catch {} });
        } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
          video.src = m3u8Url;
        } else if (art.notice) {
          art.notice.show = 'HLS playback is not supported in this browser.';
        }
      };
    }

    function getActiveFullscreenEl() {
      return document.fullscreenElement || document.webkitFullscreenElement || (player.classList.contains('is-fs') ? player : null);
    }

    function syncFullscreenBtn() {
      const fsEl = document.getElementById('p-fullscreen');
      const isFs = Boolean(getActiveFullscreenEl());
      if (fsEl) {
        fsEl.textContent = isFs ? '⛶ Exit' : '⛶ Fullscreen';
        fsEl.classList.toggle('active', isFs);
      }
      player.dispatchEvent(new CustomEvent('cinebase:fschange', { detail: { isFs } }));
    }

    async function togglePlayerFullscreen() {
      const isNativeFs = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
      if (isNativeFs) {
        try {
          if (document.exitFullscreen) await document.exitFullscreen();
          else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
        } catch {}
        try { screen.orientation?.unlock?.(); } catch {}
        player.classList.remove('is-fs');
        document.body.style.overflow = '';
        syncFullscreenBtn();
        return;
      }
      if (player.classList.contains('is-fs')) {
        player.classList.remove('is-fs');
        document.body.style.overflow = '';
        syncFullscreenBtn();
        return;
      }
      // For iframe players (Vidy, P-Stream, etc.), fullscreen the iframe directly so
      // wrapper padding / container events don't interfere with the iframe's own controls.
      const mf = mainIframe();
      const target = (mf && !mf.hidden) ? mf : player;
      try {
        if (target.requestFullscreen) {
          await target.requestFullscreen();
          if (window.matchMedia?.('(pointer: coarse)').matches) {
            screen.orientation?.lock?.('landscape').catch(() => {});
          }
          return;
        }
        if (target.webkitRequestFullscreen) {
          target.webkitRequestFullscreen();
          return;
        }
      } catch {}
      // iOS iPhone Safari fallback: native <video> fullscreen if active, else fixed viewport overlay
      const v = player.querySelector('video');
      if (v && typeof v.webkitEnterFullscreen === 'function') {
        try { v.webkitEnterFullscreen(); return; } catch {}
      }
      player.classList.add('is-fs');
      document.body.style.overflow = 'hidden';
      syncFullscreenBtn();
    }

    function createArtWrapperFullscreenControl() {
      return {
        name: 'cinebase-fullscreen',
        position: 'right',
        index: 99,
        tooltip: 'Fullscreen',
        html: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/></svg>',
        click: togglePlayerFullscreen
      };
    }

    function buildCandidateUrls(sources, primary) {
      const urls = [];
      const pushUrls = s => {
        if (!s) return;
        if (s.directUrl && !s.hasReferer) urls.push(s.directUrl);
        if (s.url) urls.push(s.url);
        if (s.directUrl && s.hasReferer) urls.push(s.directUrl);
      };
      pushUrls(primary);
      sources.forEach(s => { if (s !== primary) pushUrls(s); });
      return urls;
    }

    // Symmetrically mirrored 10s rewind/forward icons with crisp clearance for "10" across all fonts
    const CB_REW_10_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M9.5 12L5 7.5 9.5 3"/><path d="M5 7.5h8.5a5 5 0 0 1 5 5 5 5 0 0 1-3.1 4.6"/><text x="6.8" y="21.5" font-size="8.2" font-weight="800" text-anchor="middle" font-family="Inter,system-ui,sans-serif" fill="currentColor" stroke="none">10</text></svg>';
    const CB_FWD_10_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 12L19 7.5 14.5 3"/><path d="M19 7.5h-8.5a5 5 0 0 0-5 5 5 5 0 0 0 3.1 4.6"/><text x="17.2" y="21.5" font-size="8.2" font-weight="800" text-anchor="middle" font-family="Inter,system-ui,sans-serif" fill="currentColor" stroke="none">10</text></svg>';

    function createArtSeekControls() {
      return [
        {
          name: 'cb-rewind',
          position: 'left',
          index: 12,
          tooltip: 'Rewind 10s',
          html: `<button type="button" class="cb-bar-seek-btn" aria-label="Rewind 10 seconds">${CB_REW_10_SVG}</button>`,
          click: function () {
            this.currentTime = Math.max(0, (Number(this.currentTime) || 0) - 10);
          }
        },
        {
          name: 'cb-forward',
          position: 'left',
          index: 13,
          tooltip: 'Forward 10s',
          html: `<button type="button" class="cb-bar-seek-btn" aria-label="Forward 10 seconds">${CB_FWD_10_SVG}</button>`,
          click: function () {
            const dur = Number(this.duration) || 0;
            this.currentTime = Math.min(dur > 0 ? dur : Infinity, (Number(this.currentTime) || 0) + 10);
          }
        },
        {
          name: 'cb-vol-slider',
          position: 'left',
          index: 21,
          html: '<div class="cb-vol-slider-wrap"><input type="range" class="cb-vol-slider" min="0" max="1" step="0.02" aria-label="Volume"></div>',
          mounted: function (el) {
            const input = el.querySelector('.cb-vol-slider');
            if (!input) return;
            const art = this;
            const paint = () => {
              const v = art.muted ? 0 : Math.max(0, Math.min(1, Number(art.volume) || 0));
              input.value = String(v);
              const pct = Math.round(v * 100);
              input.style.background = `linear-gradient(to right, #ffffff ${pct}%, rgba(255,255,255,0.3) ${pct}%)`;
            };
            input.addEventListener('input', ev => {
              ev.stopPropagation();
              const val = Number(input.value);
              art.muted = val === 0;
              art.volume = val;
              paint();
            });
            input.addEventListener('click', ev => ev.stopPropagation());
            art.on('video:volumechange', paint);
            art.on('ready', paint);
            paint();
          }
        }
      ];
    }

    function buildArtBaseOptions({ container, primary, sources, startUrl, candidateUrls, defaultSub, onFatalError, extra }) {
      const isCompact = window.innerWidth <= 560;
      const opts = {
        container,
        url: startUrl,
        type: primary.isM3U8 ? 'm3u8' : '',
        theme: '#f5b301',
        volume: 0.9,
        autoplay: true,
        pip: true,
        setting: true,
        playbackRate: true,
        aspectRatio: true,
        fullscreen: false, // Use #player wrapper fullscreen so auto-next keeps fullscreen
        fullscreenWeb: false, // Single clean fullscreen control (cinebase-fullscreen)
        miniProgressBar: false,
        contextmenu: [], // Hide consumer-unfriendly ArtPlayer 5.4.0 / Video Info menu
        playsInline: true,
        controls: [...createArtSeekControls(), createArtWrapperFullscreenControl()],
        quality: sources.length > 1 ? sources.map(s => ({ default: s === primary, html: String(s.quality || 'Auto'), url: (s.directUrl && !s.hasReferer) ? s.directUrl : s.url })) : [],
        customType: {
          m3u8: createHlsM3u8Handler(candidateUrls, onFatalError)
        },
        ...extra
      };
      if (defaultSub) {
        opts.subtitle = {
          url: defaultSub.url,
          type: defaultSub.url.includes('.ass') ? 'ass' : (defaultSub.url.includes('.srt') ? 'srt' : 'vtt'),
          encoding: 'utf-8',
          style: { color: '#ffffff', fontSize: isCompact ? '15px' : '20px', textShadow: '0 2px 6px rgba(0,0,0,0.9)' }
        };
      }
      return opts;
    }

    function attachArtCommonEvents(art, resumeTime, { onError, onReadyExtra, initialSkipTimes = [], qualityLabel = '' } = {}) {
      art.on('quality', item => {
        if (item?.html) try { localStorage.setItem(QUALITY_KEY, item.html); } catch {}
      });
      art.on('video:error', () => { if (onError) onError(); });
      art.on('ready', () => {
        if (resumeTime && resumeTime > 0) art.currentTime = resumeTime;
        if (onReadyExtra) onReadyExtra();
      });
      art.on('video:timeupdate', () => {
        const currentTime = Number(art.currentTime);
        const duration = Number(art.duration);
        if (!Number.isFinite(currentTime)) return;
        const isNearEnd = Number.isFinite(duration) && duration > 60 && (currentTime >= duration - 90 || currentTime / duration >= 0.90);
        if (isNearEnd) {
          try { localStorage.removeItem(posKey(state.s, state.e)); } catch {}
          lastSaved = 0;
          syncHistoryToServer(duration || currentTime, duration);
        } else if (Math.abs(currentTime - lastSaved) >= 5) {
          lastSaved = currentTime;
          try {
            localStorage.setItem(posKey(state.s, state.e), JSON.stringify({
              t: currentTime,
              d: Number.isFinite(duration) && duration > 0 ? duration : null
            }));
          } catch {}
          syncHistoryToServer(currentTime, duration);
        }
      });
      art.on('video:ended', () => {
        const dur = Number(art.duration) || 0;
        try { localStorage.removeItem(posKey(state.s, state.e)); } catch {}
        lastSaved = 0;
        syncHistoryToServer(dur, dur);
        if (cfg.isSeries && autoNext && typeof window._cinebaseStepNext === 'function') {
          window._cinebaseStepNext();
        }
      });

      // Mobile fix: Artplayer v5 leaves controls.isHover=true and .art-hover stuck after
      // synthetic mouse events from touch taps, and video:resize / video:seeked re-show
      // controls/mask while playing — causing fullscreen controls to stay stuck on screen.
      const CONTROL_HIDE_MS = 3000;
      const isTouchUI = () => Boolean(window.matchMedia?.('(hover: none), (pointer: coarse)').matches);
      let hideTimer = null;
      let hoverClearTimer = null;

      function clearTouchHover() {
        if (!isTouchUI()) return;
        if (art.controls) art.controls.isHover = false;
        const el = art.template?.$player;
        if (el) el.classList.remove('art-hover');
      }

      function scheduleTouchClear() {
        clearTimeout(hoverClearTimer);
        if (!isTouchUI()) return;
        hoverClearTimer = setTimeout(clearTouchHover, 60);
      }

      function canAutoHide() {
        return Boolean(
          art.playing &&
          art.controls?.show &&
          !art.setting?.show &&
          !art.isInput &&
          !art.isLock
        );
      }

      function scheduleAutoHide(delay = CONTROL_HIDE_MS) {
        clearTimeout(hideTimer);
        if (!isTouchUI() || !art.playing || !art.controls?.show) return;
        hideTimer = setTimeout(() => {
          if (art.isDestroy) return;
          clearTouchHover();
          if (canAutoHide()) {
            art.controls.show = false;
            if (art.mask?.show) art.mask.show = false;
          }
        }, delay);
      }

      art.on('control', show => {
        if (!isTouchUI()) return;
        if (show) {
          scheduleTouchClear();
          scheduleAutoHide(CONTROL_HIDE_MS);
        } else {
          clearTimeout(hideTimer);
          clearTouchHover();
        }
      });
      art.on('video:playing', () => {
        if (!isTouchUI()) return;
        scheduleTouchClear();
        if (art.mask?.show) art.mask.show = false;
        scheduleAutoHide(CONTROL_HIDE_MS);
      });
      art.on('video:seeked', () => {
        if (!isTouchUI() || !art.playing) return;
        scheduleTouchClear();
        if (art.mask?.show) art.mask.show = false;
        scheduleAutoHide(CONTROL_HIDE_MS);
      });
      art.on('video:pause', () => {
        clearTimeout(hideTimer);
      });
      art.on('setting', show => {
        if (!isTouchUI()) return;
        if (show) clearTimeout(hideTimer);
        else scheduleAutoHide(CONTROL_HIDE_MS);
      });
      const onMobileLayoutChange = () => {
        if (!isTouchUI()) return;
        scheduleTouchClear();
        if (art.playing) {
          if (art.mask?.show) art.mask.show = false;
          scheduleAutoHide(2500);
        }
      };
      art.on('resize', onMobileLayoutChange);
      art.on('fullscreenWeb', onMobileLayoutChange);
      player.addEventListener('cinebase:fschange', onMobileLayoutChange);

      const artPlayerEl = art.template?.$player;
      const onTouchInteract = () => {
        if (!isTouchUI()) return;
        scheduleTouchClear();
        if (art.playing && art.controls?.show) {
          scheduleAutoHide(CONTROL_HIDE_MS);
        }
      };
      if (artPlayerEl) {
        artPlayerEl.addEventListener('touchend', onTouchInteract, { passive: true });
      }

      art.on('destroy', () => {
        clearTimeout(hideTimer);
        clearTimeout(hoverClearTimer);
        player.removeEventListener('cinebase:fschange', onMobileLayoutChange);
        if (artPlayerEl) {
          artPlayerEl.removeEventListener('touchend', onTouchInteract);
        }
      });

      // CineBase Cinema UI: scrim + top info bar + floating center controls (-10s / Play-Pause / +10s)
      const AUTO_SKIP_KEY = 'cinebase.autoSkip';
      let autoSkip = false;
      try { autoSkip = localStorage.getItem(AUTO_SKIP_KEY) === 'true'; } catch {}
      let skipMarkers = Array.isArray(initialSkipTimes)
        ? initialSkipTimes
          .filter(seg => seg && Number.isFinite(Number(seg.start)) && Number.isFinite(Number(seg.end)) && Number(seg.end) > Number(seg.start))
          .map(seg => {
            const t = seg.type === 'outro' ? 'outro' : (seg.type === 'recap' ? 'recap' : 'intro');
            return {
              type: t,
              label: seg.label || (t === 'outro' ? 'Skip Outro' : (t === 'recap' ? 'Skip Recap' : 'Skip Intro')),
              start: Number(seg.start),
              end: Number(seg.end)
            };
          })
        : [];
      let skippedSet = new Set();
      let activeSkipMarker = null;
      let skipFetchAbort = null;
      let skipBtn = null;
      let centerEl = null;
      let scrimEl = null;
      let topEl = null;

      if (artPlayerEl) {
        artPlayerEl.classList.add('cb-art-enhanced');

        // Soft top/bottom clear-center gradient scrim (cinejoy.pk style)
        scrimEl = document.createElement('div');
        scrimEl.className = 'cb-art-scrim';
        artPlayerEl.append(scrimEl);

        // Minimal top bar: back button (exits fullscreen) + centered title
        topEl = document.createElement('div');
        topEl.className = 'cb-art-top';
        const backBtn = document.createElement('button');
        backBtn.type = 'button';
        backBtn.className = 'cb-art-back';
        backBtn.setAttribute('aria-label', 'Back');
        backBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m12 19-7-7 7-7"/><path d="M19 12H5"/></svg>';
        backBtn.addEventListener('click', ev => {
          ev.stopPropagation();
          ev.currentTarget.blur();
          if (getActiveFullscreenEl()) togglePlayerFullscreen();
          else history.back();
        });

        const titleSpan = document.createElement('span');
        titleSpan.className = 'cb-art-title';
        const rawTitle = cfg.title || document.querySelector('.d-info h1')?.childNodes?.[0]?.textContent?.trim() || 'Playing';
        titleSpan.textContent = cfg.isSeries
          ? `${rawTitle} · ${cfg.anime ? `Ep ${state.e || 1}` : `S${state.s || 1} E${state.e || 1}`}`
          : rawTitle;
        const spacer = document.createElement('span');
        topEl.append(backBtn, titleSpan, spacer);
        artPlayerEl.append(topEl);

        // Mobile-only bare white center controls (matches cinejoy.pk mobile screenshots)
        centerEl = document.createElement('div');
        centerEl.className = 'cb-art-center';
        const PLAY_SOLID = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7.5 4.8a1.2 1.2 0 0 1 1.82-1.02l11.2 7.2a1.2 1.2 0 0 1 0 2.04l-11.2 7.2A1.2 1.2 0 0 1 7.5 19.2V4.8z"/></svg>';
        const PAUSE_SOLID = '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4.4" height="16" rx="1.4"/><rect x="13.6" y="4" width="4.4" height="16" rx="1.4"/></svg>';

        const mRew = document.createElement('button');
        mRew.type = 'button';
        mRew.className = 'cb-m-btn';
        mRew.setAttribute('aria-label', 'Rewind 10 seconds');
        mRew.innerHTML = CB_REW_10_SVG;

        const mPlay = document.createElement('button');
        mPlay.type = 'button';
        mPlay.className = 'cb-m-btn cb-m-btn-main';
        mPlay.setAttribute('aria-label', 'Play or pause');
        mPlay.innerHTML = art.playing ? PAUSE_SOLID : PLAY_SOLID;

        const mFwd = document.createElement('button');
        mFwd.type = 'button';
        mFwd.className = 'cb-m-btn';
        mFwd.setAttribute('aria-label', 'Forward 10 seconds');
        mFwd.innerHTML = CB_FWD_10_SVG;

        const syncMobilePlay = () => {
          mPlay.innerHTML = art.playing ? PAUSE_SOLID : PLAY_SOLID;
        };
        mRew.addEventListener('click', ev => {
          ev.stopPropagation();
          ev.currentTarget.blur();
          art.currentTime = Math.max(0, (Number(art.currentTime) || 0) - 10);
          scheduleTouchClear();
          scheduleAutoHide(CONTROL_HIDE_MS);
        });
        mFwd.addEventListener('click', ev => {
          ev.stopPropagation();
          ev.currentTarget.blur();
          const dur = Number(art.duration) || 0;
          art.currentTime = Math.min(dur > 0 ? dur : Infinity, (Number(art.currentTime) || 0) + 10);
          scheduleTouchClear();
          scheduleAutoHide(CONTROL_HIDE_MS);
        });
        mPlay.addEventListener('click', ev => {
          ev.stopPropagation();
          ev.currentTarget.blur();
          if (art.playing) art.pause();
          else art.play();
          scheduleTouchClear();
          scheduleAutoHide(CONTROL_HIDE_MS);
        });
        centerEl.append(mRew, mPlay, mFwd);
        artPlayerEl.append(centerEl);
        art.on('video:play', syncMobilePlay);
        art.on('video:playing', syncMobilePlay);
        art.on('video:pause', syncMobilePlay);
        art.on('video:ended', syncMobilePlay);
        art.on('ready', syncMobilePlay);

        const SKIP_ICON = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M5 5.5a1 1 0 0 1 1.56-.83l8.5 6a1 1 0 0 1 0 1.66l-8.5 6A1 1 0 0 1 5 17.5v-12zM17 5h2v14h-2V5z"/></svg>';

        // Floating Skip Intro / Outro / Recap button — dual-layer clip-path with smooth rAF interpolation
        skipBtn = document.createElement('button');
        skipBtn.type = 'button';
        skipBtn.className = 'cb-skip-btn';
        skipBtn.hidden = true;
        const skipBase = document.createElement('span');
        skipBase.className = 'cb-skip-base';
        const skipOverlay = document.createElement('span');
        skipOverlay.className = 'cb-skip-overlay';
        skipBtn.append(skipBase, skipOverlay);
        const fillSkipLayer = (layer, text) => {
          layer.replaceChildren();
          const s = document.createElement('span');
          s.textContent = text;
          const ic = document.createElement('span');
          ic.innerHTML = SKIP_ICON;
          layer.append(s, ic.firstChild);
        };
        skipBtn.setSkipLabel = (text) => {
          fillSkipLayer(skipBase, text);
          fillSkipLayer(skipOverlay, text);
        };
        let skipRafId = null;
        let skipAnchorTime = 0;
        let skipAnchorPerf = 0;
        skipBtn.setSkipProgress = (pct) => {
          const ratio = Math.max(0, Math.min(1, pct / 100));
          skipBtn.style.setProperty('--skip-p', ratio.toFixed(4));
        };
        skipBtn.syncAnchor = (videoTime, force = false) => {
          const next = Number(videoTime) || 0;
          if (!force && skipRafId) {
            const est = skipAnchorTime + ((performance.now() - skipAnchorPerf) / 1000) * (Number(art.playbackRate) || 1);
            // Ignore tiny <0.35s timeupdate jitter so the 60fps sweep never stutters backwards
            if (Math.abs(est - next) < 0.35) return;
          }
          skipAnchorTime = next;
          skipAnchorPerf = performance.now();
        };
        skipBtn.startSmoothFill = () => {
          if (skipRafId) return;
          skipBtn.syncAnchor(art.currentTime, true);
          const tick = () => {
            if (!activeSkipMarker || !art.playing || art.isDestroy) {
              skipRafId = null;
              return;
            }
            const elapsed = ((performance.now() - skipAnchorPerf) / 1000) * (Number(art.playbackRate) || 1);
            const smoothCur = Math.min(activeSkipMarker.end, skipAnchorTime + Math.max(0, elapsed));
            const segDur = Math.max(0.1, activeSkipMarker.end - activeSkipMarker.start);
            skipBtn.setSkipProgress(((smoothCur - activeSkipMarker.start) / segDur) * 100);
            skipRafId = requestAnimationFrame(tick);
          };
          skipRafId = requestAnimationFrame(tick);
        };
        skipBtn.stopSmoothFill = () => {
          if (skipRafId) {
            cancelAnimationFrame(skipRafId);
            skipRafId = null;
          }
        };
        art.on('video:playing', () => { if (activeSkipMarker) skipBtn.startSmoothFill(); });
        art.on('video:pause', () => skipBtn.stopSmoothFill());
        art.on('video:seeking', () => skipBtn.stopSmoothFill());
        art.on('video:seeked', () => { if (activeSkipMarker && art.playing) skipBtn.startSmoothFill(); });
        art.on('video:ended', () => {
          activeSkipMarker = null;
          skipBtn.hidden = true;
          skipBtn.stopSmoothFill();
        });
        art.on('destroy', () => skipBtn.stopSmoothFill());
        skipBtn.addEventListener('click', ev => {
          ev.stopPropagation();
          ev.currentTarget.blur();
          if (!activeSkipMarker) return;
          const m = activeSkipMarker;
          skippedSet.add(`${m.type}:${m.start}`);
          skipBtn.hidden = true;
          activeSkipMarker = null;
          if (skipBtn.stopSmoothFill) skipBtn.stopSmoothFill();
          if (m.type === 'outro' && cfg.isSeries && typeof window._cinebaseStepNext === 'function') {
            window._cinebaseStepNext();
            return;
          }
          art.currentTime = m.end;
          if (art.notice) art.notice.show = m.label.replace('Skip ', 'Skipped ');
          scheduleTouchClear();
          scheduleAutoHide(CONTROL_HIDE_MS);
        });
        artPlayerEl.append(skipBtn);

        // Mobile-only double-tap left/right to seek 10s (no text notice)
        const pulseLeft = document.createElement('div');
        pulseLeft.className = 'cb-dtap-pulse left';
        pulseLeft.innerHTML = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M11 18V6l-8.5 6 8.5 6zm.5-6l8.5 6V6l-8.5 6z"/></svg>';
        const pulseRight = document.createElement('div');
        pulseRight.className = 'cb-dtap-pulse right';
        pulseRight.innerHTML = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M4 18l8.5-6L4 6v12zm9-12v12l8.5-6L13 6z"/></svg>';
        artPlayerEl.append(pulseLeft, pulseRight);

        const triggerPulse = el => {
          el.classList.remove('show');
          void el.offsetWidth;
          el.classList.add('show');
        };

        let lastTapTime = 0;
        let lastTapSide = '';
        const onDoubleTapSeek = (ev) => {
          if (!isTouchUI() || art.isLock || art.setting?.show) return;
          if (ev.target.closest?.('.art-bottom, .cb-skip-btn, .art-settings, .cb-art-back')) return;
          const touch = ev.changedTouches?.[0];
          if (!touch) return;
          const rect = artPlayerEl.getBoundingClientRect();
          if (!rect.width) return;
          const relX = (touch.clientX - rect.left) / rect.width;
          const side = relX <= 0.35 ? 'left' : (relX >= 0.65 ? 'right' : '');
          if (!side) {
            lastTapTime = 0;
            lastTapSide = '';
            return;
          }
          const now = Date.now();
          if (side === lastTapSide && now - lastTapTime < 320) {
            lastTapTime = 0;
            lastTapSide = '';
            const delta = side === 'left' ? -10 : 10;
            const dur = Number(art.duration) || 0;
            art.currentTime = Math.max(0, Math.min(dur > 0 ? dur : Infinity, (Number(art.currentTime) || 0) + delta));
            triggerPulse(side === 'left' ? pulseLeft : pulseRight);
            scheduleTouchClear();
            if (art.playing) scheduleAutoHide(CONTROL_HIDE_MS);
          } else {
            lastTapTime = now;
            lastTapSide = side;
          }
        };
        artPlayerEl.addEventListener('touchend', onDoubleTapSeek, { passive: true });
        art.on('destroy', () => {
          artPlayerEl.removeEventListener('touchend', onDoubleTapSeek);
          pulseLeft.remove();
          pulseRight.remove();
        });
      }

      // Optional Auto-skip setting (OFF by default)
      function addAutoSkipSetting() {
        try {
          if (!art.setting || typeof art.setting.add !== 'function') return;
          art.setting.add({
            name: 'auto-skip-intros',
            html: 'Auto-skip Intros',
            tooltip: autoSkip ? 'On' : 'Off',
            switch: autoSkip,
            onSwitch(item) {
              const next = !item.switch;
              autoSkip = next;
              try { localStorage.setItem(AUTO_SKIP_KEY, next ? 'true' : 'false'); } catch {}
              item.tooltip = next ? 'On' : 'Off';
              return next;
            }
          });
        } catch {}
      }

      function renderSkipMarkers() {
        const dur = Number(art.duration) || 0;
        const bar = artPlayerEl?.querySelector('.art-control-progress-inner');
        if (!bar || !dur) return;
        bar.querySelectorAll('.cb-skip-marker').forEach(n => n.remove());
        for (const m of skipMarkers) {
          const leftPct = Math.max(0, Math.min(100, (m.start / dur) * 100));
          const widthPct = Math.max(0.5, Math.min(100 - leftPct, ((m.end - m.start) / dur) * 100));
          const el = document.createElement('span');
          el.className = 'cb-skip-marker';
          el.dataset.type = m.type;
          el.style.left = `${leftPct}%`;
          el.style.width = `${widthPct}%`;
          bar.append(el);
        }
      }

      async function loadSkipMarkers() {
        if (!cfg.isSeries && !cfg.anime) return;
        try {
          if (skipFetchAbort) skipFetchAbort.abort();
          skipFetchAbort = new AbortController();
          const qs = new URLSearchParams({
            type: cfg.anime ? 'anime' : 'series',
            title: cfg.title || '',
            season: String(state.s || 1),
            episode: String(state.e || 1)
          });
          if (cfg.anime && cfg.id) qs.set('anilistId', String(cfg.id));
          if (cfg.tmdbId) qs.set('tmdbId', String(cfg.tmdbId));
          else if (!cfg.anime && cfg.id) qs.set('tmdbId', String(cfg.id));
          const dur = Number(art.duration) || 0;
          if (dur > 0) qs.set('duration', String(Math.floor(dur)));
          const res = await fetch(`/api/skip?${qs.toString()}`, { signal: skipFetchAbort.signal });
          if (!res.ok) return;
          const data = await res.json();
          if (Array.isArray(data?.markers)) {
            skipMarkers = data.markers;
            skippedSet = new Set();
            renderSkipMarkers();
          }
        } catch {}
      }

      art.on('ready', () => {
        addAutoSkipSetting();
        if (skipMarkers.length) renderSkipMarkers();
        else loadSkipMarkers();
      });
      art.on('video:loadedmetadata', renderSkipMarkers);
      art.on('video:durationchange', renderSkipMarkers);

      art.on('video:timeupdate', () => {
        if (!skipMarkers.length || !skipBtn) return;
        const cur = Number(art.currentTime) || 0;
        const match = skipMarkers.find(m => cur >= m.start && cur < m.end - 0.5);
        if (!match) {
          if (activeSkipMarker) {
            activeSkipMarker = null;
            skipBtn.hidden = true;
            if (skipBtn.stopSmoothFill) skipBtn.stopSmoothFill();
          }
          return;
        }
        const key = `${match.type}:${match.start}`;
        if (autoSkip && !skippedSet.has(key) && art.playing) {
          skippedSet.add(key);
          art.currentTime = match.end;
          skipBtn.hidden = true;
          activeSkipMarker = null;
          if (skipBtn.stopSmoothFill) skipBtn.stopSmoothFill();
          if (art.notice) art.notice.show = match.label.replace('Skip ', 'Skipped ');
          return;
        }
        if (activeSkipMarker !== match) {
          activeSkipMarker = match;
          const pillLabel = (match.type === 'outro' && cfg.isSeries) ? 'Next Episode' : match.label;
          skipBtn.setSkipLabel(pillLabel);
          skipBtn.hidden = false;
          if (art.playing && skipBtn.startSmoothFill) skipBtn.startSmoothFill();
        }
        const segDur = Math.max(0.1, match.end - match.start);
        if (skipBtn.syncAnchor) skipBtn.syncAnchor(cur);
        if (!art.playing) {
          skipBtn.setSkipProgress(((cur - match.start) / segDur) * 100);
        }
      });

      art.on('destroy', () => {
        if (skipFetchAbort) try { skipFetchAbort.abort(); } catch {}
        if (scrimEl) scrimEl.remove();
        if (topEl) topEl.remove();
        if (centerEl) centerEl.remove();
        if (skipBtn) skipBtn.remove();
      });

      // Desktop seekbar hover frame preview (rounded card above the 20:22 timestamp pill).
      // Uses a lightweight hidden <video> + <canvas> on hover when direct CORS allows it.
      if (artPlayerEl && window.matchMedia?.('(hover: hover) and (pointer: fine)').matches) {
        const previewBox = document.createElement('div');
        previewBox.className = 'cb-seek-preview';
        const previewCanvas = document.createElement('canvas');
        previewCanvas.width = 168;
        previewCanvas.height = 94;
        previewBox.append(previewCanvas);
        const ctx2d = previewCanvas.getContext('2d');
        artPlayerEl.append(previewBox);

        let ghostVideo = null;
        let ghostReady = false;
        let ghostBlocked = false;
        let seekDebounce = null;
        let lastTargetSec = -1;

        const initGhost = () => {
          if (ghostVideo || ghostBlocked) return;
          const mainVideo = art.template?.$video;
          const srcUrl = art.option?.url || '';
          if (!mainVideo || !srcUrl || art.option?.type === 'm3u8') {
            ghostBlocked = true;
            return;
          }
          ghostVideo = document.createElement('video');
          ghostVideo.crossOrigin = 'anonymous';
          ghostVideo.muted = true;
          ghostVideo.preload = 'metadata';
          ghostVideo.src = srcUrl;
          ghostVideo.addEventListener('loadedmetadata', () => { ghostReady = true; });
          ghostVideo.addEventListener('error', () => { ghostBlocked = true; previewBox.classList.remove('show'); });
          ghostVideo.addEventListener('seeked', () => {
            if (!ctx2d || !ghostVideo) return;
            try {
              ctx2d.drawImage(ghostVideo, 0, 0, previewCanvas.width, previewCanvas.height);
              previewBox.classList.add('show');
            } catch {
              ghostBlocked = true;
              previewBox.classList.remove('show');
            }
          });
        };

        const progressEl = artPlayerEl.querySelector('.art-control-progress');
        const onProgMove = (ev) => {
          const dur = Number(art.duration) || 0;
          if (!progressEl || !dur || ghostBlocked) return;
          const rect = progressEl.getBoundingClientRect();
          if (!rect.width) return;
          const ratio = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
          const half = 84;
          const clampedX = Math.max(half + 12, Math.min(artPlayerEl.clientWidth - half - 12, ev.clientX - artPlayerEl.getBoundingClientRect().left));
          previewBox.style.left = `${clampedX}px`;
          const targetSec = Math.floor(ratio * dur);
          if (Math.abs(targetSec - lastTargetSec) < 2) return;
          lastTargetSec = targetSec;
          initGhost();
          clearTimeout(seekDebounce);
          seekDebounce = setTimeout(() => {
            if (ghostReady && ghostVideo && !ghostBlocked) {
              try { ghostVideo.currentTime = targetSec; } catch {}
            }
          }, 120);
        };
        const onProgLeave = () => {
          clearTimeout(seekDebounce);
          previewBox.classList.remove('show');
        };
        if (progressEl) {
          progressEl.addEventListener('mousemove', onProgMove);
          progressEl.addEventListener('mouseleave', onProgLeave);
        }
        art.on('destroy', () => {
          clearTimeout(seekDebounce);
          if (progressEl) {
            progressEl.removeEventListener('mousemove', onProgMove);
            progressEl.removeEventListener('mouseleave', onProgLeave);
          }
          if (ghostVideo) {
            ghostVideo.src = '';
            ghostVideo = null;
          }
          previewBox.remove();
        });
      }

      // Custom frosted Playback Settings panel (2x2 grid + Sleep Timer, Watch Party, Toggles, Speed, Sub Size)
      if (artPlayerEl) {
        const panel = document.createElement('div');
        panel.className = 'cb-settings-panel';
        panel.setAttribute('aria-label', 'Playback Settings');
        artPlayerEl.append(panel);

        let panelOpen = false;
        let sleepTimerId = null;
        let sleepLabel = 'Off';
        let sleepEndOfEp = false;
        let subSize = 'Normal';

        const SUB_SIZES = {
          Small: '14px',
          Normal: window.innerWidth <= 560 ? '16px' : '20px',
          Large: window.innerWidth <= 560 ? '20px' : '26px'
        };

        const closePanel = () => {
          panelOpen = false;
          panel.classList.remove('open');
          artPlayerEl.classList.remove('art-setting-show');
          if (art.playing) scheduleAutoHide(CONTROL_HIDE_MS);
        };

        const openPanel = () => {
          panelOpen = true;
          clearTimeout(hideTimer);
          renderMain();
          panel.classList.add('open');
          artPlayerEl.classList.add('art-setting-show');
        };

        const getCurrentServerLabel = () => {
          const sel = cfg.anime ? document.getElementById('anime-server') : document.getElementById('p-mirror');
          const opt = sel?.options?.[sel.selectedIndex];
          return opt?.textContent?.replace(' ★', '') || 'Auto';
        };

        const getCurrentQualityLabel = () => {
          if (art.hls && art.hls.levels?.length) {
            const idx = art.hls.currentLevel;
            if (idx === -1) return 'Auto';
            const lvl = art.hls.levels[idx];
            if (lvl?.height) return `${lvl.height}p`;
          }
          try {
            const saved = localStorage.getItem(QUALITY_KEY);
            if (saved) return saved;
          } catch {}
          return 'Auto';
        };

        const getCurrentSubLabel = () => {
          if (!art.subtitle?.show) return 'Off';
          return art.option?.subtitle?.name || 'On';
        };

        const getCurrentAudioLabel = () => {
          if (cfg.anime) return animeAudio === 'dub' ? 'Dub' : 'Sub';
          return 'Default';
        };

        const mkRow = (label, rightText, onClick, iconSvg = '', active = false) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = `cb-set-row${active ? ' active' : ''}`;
          const left = document.createElement('span');
          left.className = 'cb-set-row-left';
          if (iconSvg) {
            const ic = document.createElement('span');
            ic.innerHTML = iconSvg;
            left.append(ic.firstChild);
          }
          const t = document.createElement('span');
          t.textContent = label;
          left.append(t);
          b.append(left);
          if (rightText != null) {
            const r = document.createElement('span');
            r.className = 'cb-set-row-right';
            r.textContent = rightText;
            b.append(r);
          }
          b.addEventListener('click', ev => { ev.stopPropagation(); onClick(); });
          return b;
        };

        const mkSwitchRow = (label, isOn, onToggle, iconSvg = '') => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'cb-set-row';
          const left = document.createElement('span');
          left.className = 'cb-set-row-left';
          if (iconSvg) {
            const ic = document.createElement('span');
            ic.innerHTML = iconSvg;
            left.append(ic.firstChild);
          }
          const t = document.createElement('span');
          t.textContent = label;
          left.append(t);
          const sw = document.createElement('span');
          sw.className = `cb-set-switch${isOn ? ' on' : ''}`;
          b.append(left, sw);
          b.addEventListener('click', ev => {
            ev.stopPropagation();
            const next = onToggle();
            sw.classList.toggle('on', Boolean(next));
          });
          return b;
        };

        const renderSubMenu = (title, items) => {
          panel.replaceChildren();
          const head = document.createElement('div');
          head.className = 'cb-set-subhead';
          const back = document.createElement('button');
          back.type = 'button';
          back.className = 'cb-set-back';
          back.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>';
          back.addEventListener('click', ev => { ev.stopPropagation(); renderMain(); });
          const ht = document.createElement('span');
          ht.textContent = title;
          head.append(back, ht);
          panel.append(head);
          for (const item of items) {
            panel.append(mkRow(item.label, item.active ? '✓' : '', () => { item.pick(); renderMain(); }, '', item.active));
          }
        };

        const renderMain = () => {
          panel.replaceChildren();
          const grid = document.createElement('div');
          grid.className = 'cb-set-grid';

          const mkCard = (kicker, val, onClick, iconSvg = '') => {
            const c = document.createElement('button');
            c.type = 'button';
            c.className = 'cb-set-card';
            const k = document.createElement('span');
            k.className = 'cb-set-card-label';
            if (iconSvg) {
              const ic = document.createElement('span');
              ic.innerHTML = iconSvg;
              k.append(ic.firstChild);
            }
            const kt = document.createElement('span');
            kt.textContent = kicker;
            k.append(kt);
            const v = document.createElement('span');
            v.className = 'cb-set-card-val';
            v.textContent = val;
            c.append(k, v);
            c.addEventListener('click', ev => { ev.stopPropagation(); onClick(); });
            return c;
          };

          const ICO_HD = '<svg viewBox="0 0 24 24"><path d="M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zm3 4v6h1.6v-2.4h2.2V15h1.6V9h-1.6v2.2H8.6V9H7zm6.8 0v6h2.2a2.6 2.6 0 0 0 2.6-2.6v-.8A2.6 2.6 0 0 0 16 9h-2.2zm1.6 1.4h.6a1.2 1.2 0 0 1 1.2 1.2v.8a1.2 1.2 0 0 1-1.2 1.2h-.6v-3.2z" fill-rule="evenodd"/></svg>';
          const ICO_SRV = '<svg viewBox="0 0 24 24"><path d="M4 5h16a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zm2 2.5v2h2v-2H6zM4 13h16a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2zm2 2.5v2h2v-2H6z" fill-rule="evenodd"/></svg>';
          const ICO_CC_MINI = '<svg viewBox="0 0 24 24"><path d="M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zm2.5 9.5h3v-1.2h-1.8v-2.6h1.8V9.5h-3a1 1 0 0 0-1 1v3a1 1 0 0 0 1 1zm6 0h3v-1.2h-1.8v-2.6h1.8V9.5h-3a1 1 0 0 0-1 1v3a1 1 0 0 0 1 1z" fill-rule="evenodd"/></svg>';
          const ICO_AUDIO = '<svg viewBox="0 0 24 24"><path d="M14 4v10.2a3.5 3.5 0 1 1-1.8-3.06V6h5.8V4H14z"/></svg>';

          grid.append(
            mkCard('Quality', getCurrentQualityLabel(), () => {
              const items = [{ label: 'Auto', active: !art.hls || art.hls.currentLevel === -1, pick: () => { if (art.hls) { art.hls.currentLevel = -1; art.hls.nextLevel = -1; } try { localStorage.setItem(QUALITY_KEY, 'auto'); } catch {} } }];
              if (art.hls?.levels?.length) {
                const lvls = art.hls.levels.map((l, idx) => ({ idx, h: l.height || 0 })).sort((a, b) => b.h - a.h);
                for (const l of lvls) {
                  items.push({
                    label: l.h ? `${l.h}p` : `Level ${l.idx + 1}`,
                    active: art.hls.currentLevel === l.idx,
                    pick: () => {
                      art.hls.currentLevel = l.idx;
                      art.hls.nextLevel = l.idx;
                      if (l.h) try { localStorage.setItem(QUALITY_KEY, `${l.h}p`); } catch {}
                    }
                  });
                }
              }
              renderSubMenu('Quality', items);
            }, ICO_HD),
            mkCard('Server', getCurrentServerLabel(), () => {
              const sel = cfg.anime ? document.getElementById('anime-server') : document.getElementById('p-mirror');
              if (!sel) return;
              const items = [...sel.options].map(o => ({
                label: o.textContent.replace(' ★', ''),
                active: sel.value === o.value,
                pick: () => {
                  closePanel();
                  sel.value = o.value;
                  sel.dispatchEvent(new Event('change'));
                }
              }));
              renderSubMenu('Server', items);
            }, ICO_SRV),
            mkCard('Subtitles', getCurrentSubLabel(), () => {
              const cur = Boolean(art.subtitle?.show);
              renderSubMenu('Subtitles', [
                { label: 'Off', active: !cur, pick: () => { if (art.subtitle) art.subtitle.show = false; } },
                { label: 'On', active: cur, pick: () => { if (art.subtitle) art.subtitle.show = true; } }
              ]);
            }, ICO_CC_MINI),
            mkCard('Audio', getCurrentAudioLabel(), () => {
              if (!cfg.anime) return;
              const items = [
                { label: 'Sub (Original)', active: animeAudio !== 'dub', pick: () => { closePanel(); document.querySelector('#anime-audio [data-audio="sub"]')?.click(); } },
                { label: 'Dub (English)', active: animeAudio === 'dub', pick: () => { closePanel(); document.querySelector('#anime-audio [data-audio="dub"]')?.click(); } }
              ];
              renderSubMenu('Audio', items);
            }, ICO_AUDIO)
          );
          panel.append(grid);

          const MOON_SVG = '<svg class="cb-ico-fill" viewBox="0 0 24 24"><path d="M21 12.79A9 9 0 1 1 11.21 3a7 7 0 0 0 9.79 9.79z"/></svg>';
          const PARTY_SVG = '<svg class="cb-ico-fill" viewBox="0 0 24 24"><path d="M16 11a3 3 0 1 0-3-3 3 3 0 0 0 3 3zM8 11a3 3 0 1 0-3-3 3 3 0 0 0 3 3zm0 2c-2.67 0-8 1.34-8 4v2h10v-2c0-1.15.48-2.16 1.28-2.97A12.3 12.3 0 0 0 8 13zm8 0c-.6 0-1.26.08-1.92.22A4.4 4.4 0 0 1 16 17v2h8v-2c0-2.66-5.33-4-8-4z"/></svg>';
          const CC_SVG = '<svg class="cb-ico-fill" viewBox="0 0 24 24"><path fill-rule="evenodd" d="M3 6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6zm3 7.5a.8.8 0 0 1 .8-.8h2.4a.8.8 0 1 1 0 1.6H6.8a.8.8 0 0 1-.8-.8zm5.2 0a.8.8 0 0 1 .8-.8h5.2a.8.8 0 1 1 0 1.6H12a.8.8 0 0 1-.8-.8zM6 16.3a.8.8 0 0 1 .8-.8H12a.8.8 0 1 1 0 1.6H6.8a.8.8 0 0 1-.8-.8zm8.2 0a.8.8 0 0 1 .8-.8h2.2a.8.8 0 1 1 0 1.6H15a.8.8 0 0 1-.8-.8z"/></svg>';
          const SPEED_SVG = '<svg viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 14l4-4"/><path d="M3.34 17a10 10 0 1 1 17.32 0"/><path d="M6 17h12"/></svg>';
          const SKIP_SVG = '<svg class="cb-ico-fill" viewBox="0 0 24 24"><path d="M5 4.5a1 1 0 0 1 1.56-.83l9 6.5a1 1 0 0 1 0 1.66l-9 6.5A1 1 0 0 1 5 17.5v-13zM17.5 4h2v16h-2V4z"/></svg>';
          const TEXT_SVG = '<svg class="cb-ico-fill" viewBox="0 0 24 24"><path d="M3 5h12v2.4h-4.7V19H7.7V7.4H3V5zm9.5 5.5H21v2.1h-3.1V19h-2.3v-6.4h-3.1v-2.1z"/></svg>';

          panel.append(
            mkRow('Sleep Timer', sleepLabel === 'Off' ? '›' : `${sleepLabel} ›`, () => {
              const setTimer = (mins, label) => {
                clearTimeout(sleepTimerId);
                sleepTimerId = null;
                sleepEndOfEp = false;
                sleepLabel = label;
                if (mins > 0) {
                  sleepTimerId = setTimeout(() => { art.pause(); sleepLabel = 'Off'; }, mins * 60000);
                }
              };
              renderSubMenu('Sleep Timer', [
                { label: 'Off', active: sleepLabel === 'Off', pick: () => setTimer(0, 'Off') },
                { label: '15 min', active: sleepLabel === '15m', pick: () => setTimer(15, '15m') },
                { label: '30 min', active: sleepLabel === '30m', pick: () => setTimer(30, '30m') },
                { label: '45 min', active: sleepLabel === '45m', pick: () => setTimer(45, '45m') },
                { label: '60 min', active: sleepLabel === '60m', pick: () => setTimer(60, '60m') },
                { label: '90 min', active: sleepLabel === '90m', pick: () => setTimer(90, '90m') },
                { label: cfg.isSeries ? 'End of episode' : 'End of movie', active: sleepEndOfEp, pick: () => { clearTimeout(sleepTimerId); sleepTimerId = null; sleepEndOfEp = true; sleepLabel = 'End'; } }
              ]);
            }, MOON_SVG),
            mkRow('Watch Party', '›', () => {
              closePanel();
              if (getActiveFullscreenEl()) togglePlayerFullscreen();
              document.getElementById('btn-watch-party')?.click();
            }, PARTY_SVG)
          );

          const div = document.createElement('div');
          div.className = 'cb-set-divider';
          panel.append(div);

          panel.append(
            mkSwitchRow('Enable Subtitles', Boolean(art.subtitle?.show), () => {
              if (!art.subtitle) return false;
              art.subtitle.show = !art.subtitle.show;
              return art.subtitle.show;
            }, CC_SVG),
            mkSwitchRow('Auto-skip Intros', autoSkip, () => {
              autoSkip = !autoSkip;
              try { localStorage.setItem(AUTO_SKIP_KEY, autoSkip ? 'true' : 'false'); } catch {}
              return autoSkip;
            }, SKIP_SVG),
            mkRow('Playback Speed', `${art.playbackRate || 1}× ›`, () => {
              renderSubMenu('Playback Speed', [0.5, 0.75, 1, 1.25, 1.5, 2].map(r => ({
                label: r === 1 ? 'Normal (1×)' : `${r}×`,
                active: (art.playbackRate || 1) === r,
                pick: () => { art.playbackRate = r; }
              })));
            }, SPEED_SVG),
            mkRow('Subtitle Size', `${subSize} ›`, () => {
              renderSubMenu('Subtitle Size', Object.keys(SUB_SIZES).map(name => ({
                label: name,
                active: subSize === name,
                pick: () => {
                  subSize = name;
                  if (art.template?.$subtitle) art.template.$subtitle.style.fontSize = SUB_SIZES[name];
                }
              })));
            }, TEXT_SVG)
          );
        };

        const onGearClick = ev => {
          if (!ev.target.closest?.('.art-control-setting')) return;
          ev.preventDefault();
          ev.stopPropagation();
          if (panelOpen) closePanel();
          else openPanel();
        };
        const onOutsideClick = ev => {
          if (!panelOpen) return;
          if (!panel.contains(ev.target) && !ev.target.closest?.('.art-control-setting')) {
            closePanel();
          }
        };
        artPlayerEl.addEventListener('click', onGearClick, true);
        document.addEventListener('click', onOutsideClick);
        art.on('video:ended', () => {
          if (sleepEndOfEp) {
            sleepEndOfEp = false;
            sleepLabel = 'Off';
            art.pause();
          }
        });
        art.on('destroy', () => {
          clearTimeout(sleepTimerId);
          artPlayerEl.removeEventListener('click', onGearClick, true);
          document.removeEventListener('click', onOutsideClick);
          panel.remove();
        });
      }
    }

    function destroyMediaArtplayer() {
      if (mediaArtInstance) {
        try { mediaArtInstance.destroy(false); } catch {}
        mediaArtInstance = null;
      }
      if (mediaMount) mediaMount.replaceChildren();
    }

    function showMediaMsg(text, allowRetry = false) {
      if (!mediaMsg) return;
      mediaMsg.replaceChildren();
      const p = document.createElement('p');
      p.textContent = text;
      mediaMsg.append(p);
      if (allowRetry) {
        const actions = document.createElement('div');
        actions.className = 'anime-msg-actions';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'sbtn sbtn-play';
        btn.textContent = 'Retry';
        btn.addEventListener('click', () => load(true));
        actions.append(btn);
        mediaMsg.append(actions);
      }
      mediaMsg.hidden = false;
    }

    function hideMediaMsg() {
      if (mediaMsg) mediaMsg.hidden = true;
    }

    const KARI_API_URL = (player.dataset.kariUrl || '').trim().replace(/\/+$/, '');
    const kariDirectCache = new Map();

    function absolutizeKariProxy(proxyUrl, base) {
      const raw = String(proxyUrl || '').trim();
      if (!raw) return '';
      if (/^https?:\/\//i.test(raw)) return raw;
      return `${base}${raw.startsWith('/') ? '' : '/'}${raw}`;
    }

    function pickKariMatch(results, { tmdbId, anilistId, title, year }) {
      if (!Array.isArray(results) || !results.length) return null;
      if (anilistId) {
        const byAni = results.find(r => Number(r.anilistId) === Number(anilistId));
        if (byAni) return byAni;
      }
      if (tmdbId && /^\d+$/.test(String(tmdbId))) {
        const byTmdb = results.find(r => Number(r.tmdbId) === Number(tmdbId));
        if (byTmdb) return byTmdb;
      }
      const clean = String(title || '').trim().toLowerCase();
      return results.find(r => String(r.title || '').trim().toLowerCase() === clean && (!year || !r.year || String(r.year) === String(year)))
        || results.find(r => String(r.title || '').trim().toLowerCase() === clean)
        || results[0];
    }

    // Wake up Render-hosted kari-api early so cold starts happen before the user picks Artplayer
    if (KARI_API_URL) {
      try {
        const lastPing = Number(sessionStorage.getItem('cinebase.kariWake') || 0);
        if (Date.now() - lastPing > 5 * 60 * 1000) {
          sessionStorage.setItem('cinebase.kariWake', String(Date.now()));
          fetch(`${KARI_API_URL}/api/health`, { mode: 'cors', cache: 'no-store' }).catch(() => {});
        }
      } catch {}
    }

    // Call Kari REST API directly from the browser to bypass Vercel's 10s serverless timeout.
    // Caches search match & episode IDs in localStorage for 24h so repeat visits and episode
    // switches skip /api/search & /api/episodes and jump straight to 1-call /api/stream.
    async function fetchKariDirect({ mode, title, year, tmdbId, anilistId, season, episode, audio, signal }) {
      if (!KARI_API_URL || !title) return null;
      const isAnime = mode === 'anime';
      const isSeries = mode === 'tv' || mode === 'series' || isAnime;
      const cacheKey = `${mode}:${anilistId || tmdbId || title}:${season || 1}:${episode || 1}:${audio || 'sub'}`;
      if (kariDirectCache.has(cacheKey)) return kariDirectCache.get(cacheKey);

      const metaKey = `cinebase.kariMeta.${mode}.${anilistId || tmdbId || title}.${isAnime ? (audio || 'sub') : 'm'}`;
      const META_TTL = 24 * 60 * 60 * 1000;
      let savedMeta = null;
      try {
        const raw = JSON.parse(localStorage.getItem(metaKey) || 'null');
        if (raw && raw.exp > Date.now() && raw.match?.id && raw.match?.provider) savedMeta = raw;
      } catch {}

      const getJson = async (path, params) => {
        const qs = new URLSearchParams();
        for (const [k, v] of Object.entries(params || {})) {
          if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
        }
        const res = await fetch(`${KARI_API_URL}${path}?${qs.toString()}`, {
          headers: { Accept: 'application/json' },
          signal
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json?.error || `Kari HTTP ${res.status}`);
        return json;
      };

      let match = savedMeta?.match || null;
      if (!match) {
        const search = await getJson('/api/search', { q: title, mode });
        match = pickKariMatch(search?.results, { tmdbId, anilistId, title, year });
        if (!match || !match.id || !match.provider) throw new Error('Kari: no match');
      }

      let epId = match.id;
      let epSeason = Number(season) || 1;
      let epNum = Number(episode) || 1;
      let epList = Array.isArray(savedMeta?.episodes) ? savedMeta.episodes : null;
      if (isSeries) {
        if (!epList || !epList.length) {
          const epData = await getJson('/api/episodes', {
            id: match.id,
            provider: match.provider,
            mode,
            title: match.title || title,
            tmdbId: match.tmdbId || tmdbId,
            anilistId: match.anilistId || anilistId,
            audio: isAnime ? audio : undefined
          });
          epList = Array.isArray(epData?.episodes) ? epData.episodes : [];
        }
        if (epList.length) {
          const picked = epList.find(e => Number(e.episode) === epNum && (isAnime || !e.season || Number(e.season) === epSeason))
            || epList.find(e => Number(e.episode) === epNum)
            || epList[0];
          if (picked?.id) {
            epId = picked.id;
            epSeason = Number(picked.season) || epSeason;
            epNum = Number(picked.episode) || epNum;
          }
        }
      }

      try {
        localStorage.setItem(metaKey, JSON.stringify({
          exp: Date.now() + META_TTL,
          match: { id: match.id, provider: match.provider, title: match.title || title, tmdbId: match.tmdbId || tmdbId, anilistId: match.anilistId || anilistId },
          episodes: isSeries && epList ? epList.map(e => ({ id: e.id, season: e.season, episode: e.episode })) : []
        }));
      } catch {}

      const streamData = await getJson('/api/stream', {
        id: epId,
        mediaId: match.id,
        provider: match.provider,
        mode,
        title: match.title || title,
        season: isSeries ? epSeason : undefined,
        episode: isSeries ? epNum : undefined,
        tmdbId: match.tmdbId || tmdbId,
        anilistId: match.anilistId || anilistId,
        audio: isAnime ? audio : undefined
      });

      const subs = [];
      const pushSub = (sub) => {
        if (!sub) return;
        const u = absolutizeKariProxy(sub.proxyUrl, KARI_API_URL) || sub.url;
        if (!u || subs.some(x => x.url === u)) return;
        const lang = sub.label || sub.lang || 'English';
        subs.push({ url: u, lang, default: Boolean(sub.default || /eng/i.test(lang)) });
      };
      (Array.isArray(streamData?.subtitles) ? streamData.subtitles : []).forEach(pushSub);

      const rawSources = Array.isArray(streamData?.sources) ? streamData.sources : [];
      const sources = rawSources
        .filter(s => s && (s.proxyUrl || s.url) && s.type !== 'dash' && !String(s.url || '').toLowerCase().includes('.mpd'))
        .map(s => {
          const hasHeaders = Boolean(s.headers && Object.keys(s.headers).length > 0);
          const proxied = absolutizeKariProxy(s.proxyUrl, KARI_API_URL);
          if (Array.isArray(s.subtitles)) s.subtitles.forEach(pushSub);
          return {
            url: proxied || s.url,
            directUrl: hasHeaders ? '' : (s.url || ''),
            hasReferer: hasHeaders,
            isM3U8: Boolean(s.type === 'hls' || String(s.url || '').includes('.m3u8')),
            quality: s.quality || (s.height ? `${s.height}p` : 'Auto'),
            label: s.resolverDisplayName || s.resolver || s.quality || 'Kari'
          };
        });
      if (!sources.length) throw new Error('Kari: no playable HLS/MP4 sources');

      const out = {
        engine: 'kari',
        provider: streamData?.sources?.[0]?.resolver || 'kari',
        providerLabel: streamData?.sources?.[0]?.resolverDisplayName || 'Kari (Artplayer)',
        sources,
        subtitles: subs,
        skipTimes: Array.isArray(streamData?.skipTimes) ? streamData.skipTimes : [],
        via: 'kari-direct'
      };
      kariDirectCache.set(cacheKey, out);
      return out;
    }

    async function loadMediaArtplayer() {
      if (!mediaMount) return;
      if (mediaAbort) mediaAbort.abort();
      mediaAbort = new AbortController();
      const mf = mainIframe();
      if (mf) {
        mf.hidden = true;
        if (mf.src && mf.src !== 'about:blank') mf.src = 'about:blank';
      }
      mediaMount.hidden = false;
      const pBtn = document.getElementById('p-popout');
      if (pBtn) pBtn.hidden = true;
      showMediaMsg('Finding server...', false);

      try {
        let data = null;
        if (KARI_API_URL) {
          try {
            showMediaMsg('Finding server...', false);
            data = await fetchKariDirect({
              mode: cfg.isSeries ? 'tv' : 'movies',
              title: cfg.title || '',
              year: String(cfg.year || ''),
              tmdbId: String(cfg.tmdbId || cfg.id || ''),
              season: state.s || 1,
              episode: state.e || 1,
              signal: mediaAbort.signal
            });
          } catch (kariErr) {
            if (kariErr && kariErr.name === 'AbortError') throw kariErr;
          }
        }
        if (!data) {
          const qs = new URLSearchParams({
            title: cfg.title || '',
            year: String(cfg.year || ''),
            tmdbId: String(cfg.tmdbId || cfg.id || ''),
            type: cfg.isSeries ? 'Series' : 'Movie',
            season: String(state.s || 1),
            episode: String(state.e || 1)
          });
          try {
            const savedQ = localStorage.getItem(QUALITY_KEY);
            if (savedQ) qs.set('quality', savedQ);
          } catch {}
          const res = await fetch(`/api/media/watch?${qs.toString()}`, { signal: mediaAbort.signal });
          data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || 'No direct stream available');
        }
        if (!Array.isArray(data?.sources) || !data.sources.length) {
          throw new Error(data?.error || 'No direct stream available');
        }
        if (typeof window.Artplayer === 'undefined') {
          throw new Error('Artplayer failed to load');
        }

        destroyMediaArtplayer();
        hideMediaMsg();

        const sources = data.sources;
        const primary = pickPreferredSource(sources);
        const candidateUrls = buildCandidateUrls(sources, primary);
        const startUrl = candidateUrls[0] || primary.url;
        const subtitles = Array.isArray(data.subtitles) ? data.subtitles : [];
        const defaultSub = subtitles.find(s => s.default) || subtitles[0] || null;
        const resumeTime = resumeAt();

        const artOpts = buildArtBaseOptions({
          container: mediaMount,
          primary,
          sources,
          startUrl,
          candidateUrls,
          defaultSub,
          onFatalError: () => {
            destroyMediaArtplayer();
            showMediaMsg("This server isn't playing right now. Please try another server.", true);
          }
        });

        mediaArtInstance = new window.Artplayer(artOpts);
        attachArtCommonEvents(mediaArtInstance, resumeTime, {
          initialSkipTimes: Array.isArray(data.skipTimes) ? data.skipTimes : [],
          qualityLabel: primary?.quality || '',
          onError: () => {
            destroyMediaArtplayer();
            showMediaMsg("This server isn't playing right now. Please try another server.", true);
          }
        });
      } catch (err) {
        if (err && err.name === 'AbortError') return;
        destroyMediaArtplayer();
        showMediaMsg("This server isn't playing right now. Please try another server.", true);
      }
    }

    if (mirror) {
      try {
        const savedMirror = localStorage.getItem(MIRROR_KEY);
        if (savedMirror && [...mirror.options].some(o => o.value === savedMirror)) mirror.value = savedMirror;
      } catch {}
      mirror.addEventListener('change', () => {
        try { localStorage.setItem(MIRROR_KEY, mirror.value); } catch {}
        load(true);
      });
    }

    if (backupPillBtn && mirror) {
      backupPillBtn.addEventListener('click', () => {
        const opts = [...mirror.options];
        const idx = opts.findIndex(o => o.value === mirror.value);
        const nextOpt = opts[(idx + 1) % opts.length];
        if (nextOpt) {
          mirror.value = nextOpt.value;
          try { localStorage.setItem(MIRROR_KEY, mirror.value); } catch {}
          load(true);
        }
      });
    }

    function buildPStreamEmbedUrl(path, resumeSeconds, audioLang) {
      const u = new URL(`https://embed.pstream.cfd${path}`);
      u.searchParams.set('autoplay', '1');
      // Let P-Stream auto-advance smoothly inside its SPA when Auto-next is ON (preserves fullscreen!)
      u.searchParams.set('autonext', cfg.isSeries && autoNext ? '1' : '0');
      if (cfg.isSeries) u.searchParams.set('episodes', '1');
      u.searchParams.set('title', '0');
      u.searchParams.set('logo', '0');
      u.searchParams.set('overlay', '1');
      u.searchParams.set('markers', '1');
      u.searchParams.set('boost', '1');
      u.searchParams.set('seek', '1');
      u.searchParams.set('fill', '1');
      u.searchParams.set('cast', '1');
      u.searchParams.set('party', '1');
      u.searchParams.set('lang', 'en');
      if (audioLang) u.searchParams.set('audio', audioLang);
      if (resumeSeconds && resumeSeconds > 0) u.searchParams.set('t', resumeSeconds);
      try {
        const partyCode = new URLSearchParams(window.location.search).get('code');
        if (partyCode) u.searchParams.set('code', partyCode);
      } catch {}
      return u.href;
    }

    const url = (sn = state.s, ep = state.e) => {
      const t = (sn === state.s && ep === state.e) ? resumeAt() : null;
      if (isAnimePlayer && animeProvider === 'pstream') {
        const audioParam = animeAudio === 'dub' ? 'en' : 'ja';
        const epNum = Math.max(1, Number(ep) || 1);
        return buildPStreamEmbedUrl(`/anime/${encodeURIComponent(cfg.id)}/${epNum}`, t, audioParam);
      }
      const domain = (mirror && cfg.players && cfg.players[mirror.value]) ? mirror.value : (cfg.domain || 'www.vidy.st');
      if (domain === 'embed.pstream.cfd') {
        const pCfg = cfg.players[domain];
        const path = pCfg.path.replace('{id}', encodeURIComponent(pCfg.id)).replace('{s}', sn).replace('{e}', ep).split('?')[0];
        return buildPStreamEmbedUrl(path, t, null);
      }
      const pCfg = (cfg.players && cfg.players[domain]) || { id: cfg.id, path: cfg.path, events: domain.includes('vidy') };
      const u = new URL(`https://${domain}` + pCfg.path
        .replace('{id}', encodeURIComponent(pCfg.id)).replace('{s}', sn).replace('{e}', ep));
      if (pCfg.startParam) {
        if (pCfg.startParam === 'progress') {
          u.searchParams.set('progress', (t && t > 0) ? t : 0);
        } else if (t && t > 0) {
          u.searchParams.set(pCfg.startParam, t);
        }
      }
      return u.href;
    };
    const animeMount = document.getElementById('anime-artplayer');
    const animeMsg = document.getElementById('anime-player-msg');
    const animeAudioBox = document.getElementById('anime-audio');
    const animeServerSel = document.getElementById('anime-server');
    const isAnimePlayer = Boolean(cfg.anime && animeMount);

    const ANIME_SERVER_KEY = `cinebase.animeServer.${cfg.key}`;
    let animeAudio = localStorage.getItem('cinebase.animeAudio') === 'dub' ? 'dub' : 'sub';
    let animeProvider = localStorage.getItem(ANIME_SERVER_KEY) || 'vidy';
    const animeBackupPill = document.getElementById('btn-anime-backup');
    if (animeBackupPill) {
      animeBackupPill.addEventListener('click', () => {
        if (animeProvider === 'vidy') animeProvider = 'pstream';
        else if (animeProvider === 'pstream') animeProvider = 'auto';
        else if (animeServerSel) {
          const opts = [...animeServerSel.options];
          const idx = opts.findIndex(o => o.value === animeProvider);
          animeProvider = opts[(idx + 1) % opts.length]?.value || 'auto';
        } else {
          animeProvider = 'auto';
        }
        try { localStorage.setItem(ANIME_SERVER_KEY, animeProvider); } catch {}
        if (animeServerSel) animeServerSel.value = animeProvider;
        load(true);
      });
    }
    let artInstance = null;
    let animeAbort = null;

    function showAnimeMsg(text, allowRetry = false) {
      if (!animeMsg) return;
      animeMsg.replaceChildren();
      const p = document.createElement('p');
      p.textContent = text;
      animeMsg.append(p);
      if (allowRetry) {
        const actions = document.createElement('div');
        actions.className = 'anime-msg-actions';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'sbtn sbtn-play';
        btn.textContent = 'Retry';
        btn.addEventListener('click', () => load(true));
        actions.append(btn);
        if (mainIframe()) {
          const vidyBtn = document.createElement('button');
          vidyBtn.type = 'button';
          vidyBtn.className = 'sbtn sbtn-glass';
          vidyBtn.textContent = 'Play on Vidy';
          vidyBtn.addEventListener('click', () => {
            animeProvider = 'vidy';
            try { localStorage.setItem(ANIME_SERVER_KEY, 'vidy'); } catch {}
            if (animeServerSel) animeServerSel.value = 'vidy';
            load(true);
          });
          actions.append(vidyBtn);
        }
        animeMsg.append(actions);
      }
      animeMsg.hidden = false;
    }

    function hideAnimeMsg() {
      if (animeMsg) animeMsg.hidden = true;
    }

    if (animeAudioBox) {
      animeAudioBox.querySelectorAll('button[data-audio]').forEach(btn => {
        btn.classList.toggle('on', btn.dataset.audio === animeAudio);
        btn.addEventListener('click', () => {
          const nextAudio = btn.dataset.audio === 'dub' ? 'dub' : 'sub';
          if (nextAudio === animeAudio) return;
          animeAudio = nextAudio;
          try { localStorage.setItem('cinebase.animeAudio', animeAudio); } catch {}
          animeAudioBox.querySelectorAll('button[data-audio]').forEach(b => b.classList.toggle('on', b.dataset.audio === animeAudio));
          if (animeProvider !== 'vidy') load(true);
        });
      });
    }

    if (animeServerSel) {
      animeServerSel.value = animeProvider;
      animeServerSel.addEventListener('change', () => {
        animeProvider = animeServerSel.value;
        try { localStorage.setItem(ANIME_SERVER_KEY, animeProvider); } catch {}
        load(true);
      });
    }

    function destroyArtplayer() {
      if (artInstance) {
        try { artInstance.destroy(false); } catch {}
        artInstance = null;
      }
      if (animeMount) animeMount.replaceChildren();
    }

    function fallbackToVidy() {
      destroyArtplayer();
      showAnimeMsg("This server isn't playing right now. Please try another server.", true);
    }

    async function loadAnimeEpisode(epNum) {
      if (!isAnimePlayer) return;
      if (animeAbort) animeAbort.abort();
      animeAbort = new AbortController();
      const mf = mainIframe();
      if (mf) {
        mf.hidden = true;
        if (mf.src && mf.src !== 'about:blank') mf.src = 'about:blank';
      }
      if (animeMount) animeMount.hidden = false;
      const pBtn = document.getElementById('p-popout');
      if (pBtn) pBtn.hidden = true;
      showAnimeMsg('Finding server...', false);

      try {
        let data = null;
        if (KARI_API_URL && (!animeProvider || animeProvider === 'auto')) {
          try {
            showAnimeMsg('Finding server...', false);
            data = await fetchKariDirect({
              mode: 'anime',
              title: cfg.title || '',
              year: String(cfg.year || ''),
              tmdbId: String(cfg.tmdbId || ''),
              anilistId: String(cfg.id || ''),
              episode: epNum,
              audio: animeAudio,
              signal: animeAbort.signal
            });
          } catch (kariErr) {
            if (kariErr && kariErr.name === 'AbortError') throw kariErr;
          }
        }
        if (!data) {
          const qs = new URLSearchParams({ audio: animeAudio });
          if (cfg.title) qs.set('title', cfg.title);
          if (cfg.year) qs.set('year', String(cfg.year));
          if (cfg.tmdbId) qs.set('tmdbId', String(cfg.tmdbId));
          if (animeProvider && animeProvider !== 'vidy') qs.set('provider', animeProvider);
          try {
            const savedQ = localStorage.getItem(QUALITY_KEY);
            if (savedQ) qs.set('quality', savedQ);
          } catch {}
          const res = await fetch(`/api/anime/watch/${encodeURIComponent(cfg.id)}/${encodeURIComponent(epNum)}?${qs.toString()}`, {
            signal: animeAbort.signal
          });
          data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || 'No stream sources available for this episode.');
        }
        if (!Array.isArray(data?.sources) || !data.sources.length) {
          throw new Error(data?.error || 'No stream sources available for this episode.');
        }

        if (animeServerSel && Array.isArray(data.providers)) {
          const keepAuto = animeProvider === 'auto';
          animeServerSel.replaceChildren();
          const vidyOpt = document.createElement('option');
          vidyOpt.value = 'vidy';
          vidyOpt.textContent = 'Vidy (Default)';
          animeServerSel.append(vidyOpt);
          const pstreamProv = data.providers.find(p => p.id === 'pstream');
          if (pstreamProv) {
            const pOpt = document.createElement('option');
            pOpt.value = pstreamProv.id;
            pOpt.textContent = pstreamProv.label;
            animeServerSel.append(pOpt);
          }
          const autoOpt = document.createElement('option');
          autoOpt.value = 'auto';
          autoOpt.textContent = 'Artplayer (Auto)';
          animeServerSel.append(autoOpt);
          data.providers.forEach(p => {
            if (p.id === 'pstream') return;
            const opt = document.createElement('option');
            opt.value = p.id;
            opt.textContent = p.id === data.provider ? `${p.label} ★` : p.label;
            animeServerSel.append(opt);
          });
          animeServerSel.value = keepAuto ? 'auto' : (data.provider || 'auto');
        }

        const sources = data.sources;
        const primary = pickPreferredSource(sources);
        const subtitles = Array.isArray(data.subtitles) ? data.subtitles : [];
        const defaultSub = subtitles.find(s => s.default) || subtitles[0] || null;

        if (typeof window.Artplayer === 'undefined') {
          throw new Error('Video player failed to initialize. Please refresh the page.');
        }

        destroyArtplayer();
        hideAnimeMsg();

        const resumeTime = resumeAt();
        const candidateUrls = buildCandidateUrls(sources, primary);
        const startUrl = candidateUrls[0] || primary.url;

        const artOpts = buildArtBaseOptions({
          container: animeMount,
          primary,
          sources,
          startUrl,
          candidateUrls,
          defaultSub,
          onFatalError: errData => {
            const detail = [data.providerLabel, errData.type, errData.details, errData.response?.code].filter(Boolean).join(' · ');
            fallbackToVidy(`Stream failed (${detail || 'playback error'})`);
          },
          extra: { autoSize: false, autoMini: false, screenshot: false }
        });

        if (subtitles.length > 1) {
          artOpts.settings = [
            {
              html: 'Subtitles',
              tooltip: defaultSub ? defaultSub.lang : 'Off',
              selector: [
                { html: 'Off', url: '' },
                ...subtitles.map(s => ({
                  default: s === defaultSub,
                  html: s.lang,
                  url: s.url
                }))
              ],
              onSelect(item) {
                if (!item.url) {
                  artInstance.subtitle.show = false;
                } else {
                  artInstance.subtitle.switch(item.url, { name: item.html });
                  artInstance.subtitle.show = true;
                }
                return item.html;
              }
            }
          ];
        }

        artInstance = new window.Artplayer(artOpts);
        attachArtCommonEvents(artInstance, resumeTime, {
          initialSkipTimes: Array.isArray(data.skipTimes) ? data.skipTimes : [],
          qualityLabel: primary?.quality || '',
          onError: () => fallbackToVidy('Video playback error'),
          onReadyExtra: () => {
            if (cfg.isSeries && data.provider && typeof window._cinebasePrefetchAnime === 'function') {
              window._cinebasePrefetchAnime(data.provider);
            }
          }
        });
      } catch (err) {
        if (err && err.name === 'AbortError') return;
        fallbackToVidy(err?.message || 'Anivexa unavailable');
      }
    }

    const load = (force = false) => {
      const isAnimeIframe = isAnimePlayer && (animeProvider === 'vidy' || animeProvider === 'pstream');
      if (isAnimePlayer && !isAnimeIframe) {
        loadAnimeEpisode(state.e);
        return;
      }
      if (isAnimeIframe) {
        if (animeAbort) animeAbort.abort();
        destroyArtplayer();
        hideAnimeMsg();
        if (animeMount) animeMount.hidden = true;
        const mf = mainIframe();
        if (mf) mf.hidden = false;
        const pBtn = document.getElementById('p-popout');
        if (pBtn) pBtn.hidden = false;
      }
      if (!isAnimePlayer && mirror && mirror.value === 'artplayer') {
        loadMediaArtplayer();
        return;
      }
      if (!isAnimePlayer && mediaMount) {
        if (mediaAbort) mediaAbort.abort();
        destroyMediaArtplayer();
        hideMediaMsg();
        mediaMount.hidden = true;
        const mf = mainIframe();
        if (mf) mf.hidden = false;
        const pBtn = document.getElementById('p-popout');
        if (pBtn) pBtn.hidden = false;
      }
      const u = url();
      if (pipWin && !pipFrame) { try { pipWin.location.href = u; } catch {} return; } // plain pop-up
      let f = frame();
      if (!f) return;
      f = applyAdSandbox(f, u);
      if (pipFrame && f !== pipFrame) pipFrame = f;
      f.referrerPolicy = u.includes('embed.pstream.cfd') ? 'no-referrer-when-downgrade' : 'no-referrer';
      if (force || f.src !== u) f.src = u;
    };

    // Playback events posted by Vidy / P-Stream players. Only trust our own iframe.
    let lastSaved = 0;
    let lastServerSync = 0;
    let pstreamNextTimer = null;

    // Synchronize playback progress to active profile's watch history on backend
    function syncHistoryToServer(time, dur) {
      if (!Number.isFinite(time)) return;
      const now = Date.now();
      if (now - lastServerSync < 10000 && time > 0) return; // throttle 10s
      lastServerSync = now;
      const titleEl = document.querySelector('.d-info h1');
      const posterImg = document.querySelector('.d-poster img');
      const mediaType = cfg.anime ? 'anime' : (cfg.isSeries ? 'series' : 'movie');
      const payload = {
        media_type: mediaType,
        media_id: String(cfg.id || cfg.key),
        title: titleEl ? titleEl.childNodes[0].textContent.trim() : (cfg.title || 'Untitled'),
        poster_url: posterImg ? posterImg.src : '',
        href: window.location.pathname,
        season: cfg.isSeries ? state.s : null,
        episode: cfg.isSeries ? state.e : null,
        progress_seconds: Math.floor(time || 0),
        duration_seconds: Math.floor(dur || 0)
      };
      try {
        fetch('/api/history', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          keepalive: true
        }).catch(() => {});
      } catch {}
    }

    function onPlayerMessage(e) {
      const activeF = frame();
      if (!activeF || e.source !== activeF.contentWindow) return;
      let msg = e.data;
      if (typeof msg === 'string') {
        try { msg = JSON.parse(msg); } catch { return; }
      }
      if (!msg || typeof msg !== 'object') return;

      // Do NOT process MEDIA_DATA for episode navigation — MEDIA_DATA is a bulk localStorage dump
      // where last_episode_watched can be stale and falsely revert state.e to 1.
      if (msg.type === 'MEDIA_DATA') return;
      // Accept { type: 'PLAYER_EVENT', data: {...} }, { type: 'pstream', event: '...', media: {...}, time, duration }, and direct { event: '...' }
      const isPStreamEvt = msg.type === 'pstream';
      const isPlayerEvt = isPStreamEvt || msg.type === 'PLAYER_EVENT' || typeof msg.event === 'string' || typeof msg.data?.event === 'string';
      if (!isPlayerEvt) return;

      const data = (msg.data && typeof msg.data === 'object') ? msg.data : msg;
      const isAnime = Boolean(cfg.anime || data.type === 'anime' || msg.media?.kind === 'anime');
      let epNum;
      let snNum;

      if (isPStreamEvt) {
        epNum = msg.media?.episode != null ? Number(msg.media.episode) : NaN;
        if (isAnime && Number.isFinite(epNum) && epNum > 0) {
          const tab = cfg.seasons?.find(x => epNum >= (x.start || 1) && (!x.episodes || epNum <= (x.start || 1) + x.episodes - 1));
          snNum = tab ? tab.n : 1;
        } else {
          snNum = msg.media?.season != null ? Number(msg.media.season) : NaN;
        }
      } else if (isAnime) {
        // Vidy's anime URL structure is /anime/:id/:episode (there is no season param).
        // Inside Vidy's video player (chunk 5114), param 1 (episode) is assigned to `season`, while `episode` defaults to 1.
        // Therefore, for anime events from Vidy, `data.season` is the real episode number, whereas `data.episode` is always 1!
        const rawSeason = data.season != null ? data.season : msg.season;
        const rawEpisode = data.episode != null ? data.episode : msg.episode;
        const parsedSeason = rawSeason != null ? Number(rawSeason) : NaN;
        const parsedEpisode = rawEpisode != null ? Number(rawEpisode) : NaN;
        epNum = Number.isFinite(parsedSeason) && parsedSeason > 0
          ? parsedSeason
          : (Number.isFinite(parsedEpisode) && parsedEpisode > 0 ? parsedEpisode : state.e);

        const tab = cfg.seasons?.find(x => epNum >= (x.start || 1) && (!x.episodes || epNum <= (x.start || 1) + x.episodes - 1));
        snNum = tab ? tab.n : 1;
      } else {
        const rawEpisode = data.episode != null ? data.episode : msg.episode;
        const rawSeason = data.season != null ? data.season : msg.season;
        epNum = rawEpisode != null ? Number(rawEpisode) : NaN;
        snNum = rawSeason != null ? Number(rawSeason) : NaN;
      }

      const event = data.event || msg.event;
      if (isPStreamEvt && (event === 'error' || event === 'status')) return;

      // 1. If we commanded a manual navigation, ignore any stale messages from old episodes until target loads
      if (pendingNav) {
        if (Date.now() < pendingNav.deadline) {
          if (Number.isFinite(epNum) && epNum === pendingNav.e && (!snNum || snNum === pendingNav.s)) {
            pendingNav = null; // Target episode arrived!
          } else {
            return; // Drop stale messages from old episode while target is loading
          }
        } else {
          pendingNav = null;
          // Deadline expired: do not let an event from an old episode revert state.e
          if (Number.isFinite(epNum) && epNum !== state.e) return;
        }
      }

      // 2. Synchronize when user navigates inside Vidy or P-Stream (Next Episode button, Episodes drawer, etc.)
      if (cfg.isSeries && Number.isFinite(epNum) && epNum > 0) {
        const diffEp = epNum !== state.e;
        const diffSn = Number.isFinite(snNum) && snNum > 0 && snNum !== state.s;
        if (diffEp || diffSn) {
          // Clear previously finished episode's saved position so re-watching starts at 0:00
          try { localStorage.removeItem(posKey(state.s, state.e)); } catch {}
          const targetSn = diffSn ? snNum : state.s;
          clearTimeout(pstreamNextTimer);
          if (isPStreamEvt && typeof window._cinebaseSyncEpisodeUI === 'function') {
            // P-Stream already transitioned internally inside its React player — sync UI/counter smoothly without reloading iframe
            window._cinebaseSyncEpisodeUI(targetSn, epNum);
          } else {
            play(targetSn, epNum);
          }
          return;
        }
      }

      const rawTime = data.currentTime != null ? data.currentTime : (msg.currentTime != null ? msg.currentTime : msg.time);
      const currentTime = rawTime != null ? Number(rawTime) : NaN;
      const rawDur = data.duration != null ? data.duration : msg.duration;
      const duration = rawDur != null ? Number(rawDur) : NaN;

      // 3. Save watch progress periodically during playback
      if (Number.isFinite(currentTime)) {
        const isNearEnd = Number.isFinite(duration) && duration > 60 && (currentTime >= duration - 90 || currentTime / duration >= 0.90);
        const isFinished = Number.isFinite(duration) && duration > 60 && currentTime >= duration - 1;

        if (isFinished && cfg.isSeries && autoNext && !pendingNav && !isPStreamEvt) {
          // Episode reached the end on non-SPA iframe player -> clear saved position and advance cleanly
          try { localStorage.removeItem(posKey(snNum || state.s, epNum || state.e)); } catch {}
          lastSaved = 0;
          const nxt = step(1);
          if (nxt) {
            play(nxt.s, nxt.e);
            return;
          }
        } else if (isNearEnd) {
          // If within credits / end, clear saved position so future visits start from 0:00
          try { localStorage.removeItem(posKey(snNum || state.s, epNum || state.e)); } catch {}
          lastSaved = 0;
          syncHistoryToServer(duration || currentTime, duration);
        } else if (Math.abs(currentTime - lastSaved) >= 5) {
          lastSaved = currentTime;
          try {
            localStorage.setItem(posKey(snNum || state.s, epNum || state.e), JSON.stringify({
              t: currentTime,
              d: Number.isFinite(duration) && duration > 0 ? duration : null
            }));
          } catch {}
          syncHistoryToServer(currentTime, duration);
        }
      }

      // 4. When episode finishes, advance to next episode if autoNext is on
      if (event === 'ended') {
        try { localStorage.removeItem(posKey(snNum || state.s, epNum || state.e)); } catch {}
        lastSaved = 0;
        syncHistoryToServer(duration || 0, duration || 0);
        if (cfg.isSeries && autoNext && !pendingNav) {
          const nxt = step(1);
          if (nxt) {
            if (isPStreamEvt) {
              // Give P-Stream's SPA auto-next ~4s to transition without leaving fullscreen; fall back to reload only if needed
              clearTimeout(pstreamNextTimer);
              pstreamNextTimer = setTimeout(() => {
                if (!pendingNav && state.e === (epNum || state.e)) play(nxt.s, nxt.e);
              }, 4000);
            } else {
              play(nxt.s, nxt.e);
            }
          }
        }
      }
    }
    addEventListener('message', onPlayerMessage);
    window.addEventListener('beforeunload', () => {
      if (lastSaved > 0) syncHistoryToServer(lastSaved, 0);
    });

    const popBtn = document.getElementById('p-popout');
    const fsBtn = document.getElementById('p-fullscreen');
    if (fsBtn) {
      fsBtn.addEventListener('click', togglePlayerFullscreen);
      document.addEventListener('fullscreenchange', syncFullscreenBtn);
      document.addEventListener('webkitfullscreenchange', syncFullscreenBtn);
    }

    // Keyboard 'F' shortcut for full screen
    window.addEventListener('keydown', (e) => {
      if ((e.key === 'f' || e.key === 'F') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const tag = document.activeElement?.tagName?.toLowerCase();
        if (tag !== 'input' && tag !== 'textarea' && tag !== 'select') {
          e.preventDefault();
          togglePlayerFullscreen();
        }
      }
    });
    const popped = document.getElementById('p-popped');
    let pollClosed;

    function bringBack() {
      if (!pipWin) return;
      const w = pipWin;
      pipWin = null;
      pipFrame = null;
      clearInterval(pollClosed);
      player.classList.remove('popped');
      popped.hidden = true;
      popBtn.textContent = '⧉ Pop out';
      load(); // back in the page, resuming from the saved position
      try { if (!w.closed) w.close(); } catch {}
    }

    async function popOut() {
      if (pipWin) return bringBack();
      const u = url();
      if ('documentPictureInPicture' in window) {
        try {
          pipWin = await documentPictureInPicture.requestWindow({ width: 640, height: 360 });
        } catch { pipWin = null; }
      }
      if (pipWin) {
        const d = pipWin.document;
        d.title = document.querySelector('.d-info h1')?.childNodes[0]?.textContent.trim() || 'CineBase';
        const style = d.createElement('style');
        style.textContent = 'html,body{margin:0;height:100%;background:#000;overflow:hidden}iframe{position:fixed;inset:0;width:100%;height:100%;border:0}';
        d.head.append(style);
        const curFrame = mainIframe();
        pipFrame = d.createElement('iframe');
        for (const a of ['allow', 'referrerpolicy', 'allowfullscreen', 'title']) {
          if (curFrame?.hasAttribute(a)) pipFrame.setAttribute(a, curFrame.getAttribute(a));
        }
        pipFrame = applyAdSandbox(pipFrame, u);
        pipFrame.src = u;
        d.body.append(pipFrame);
        pipWin.addEventListener('message', onPlayerMessage); // the player now reports to the pop-out window
        pipWin.addEventListener('pagehide', bringBack);
      } else {
        // No Document PiP (Firefox, Safari): a normal small window — not always on top
        pipWin = window.open(u, 'cinebase-player', 'popup,width=720,height=405');
        if (!pipWin) { popBtn.textContent = 'Allow pop-ups to pop out'; return; }
        pollClosed = setInterval(() => { if (pipWin?.closed) bringBack(); }, 700);
      }
      const mf = mainIframe();
      if (mf) mf.src = 'about:blank'; // stop the page copy so audio doesn't play twice
      player.classList.add('popped');
      popped.hidden = false;
      popBtn.textContent = '⤓ Bring back';
    }

    if (popBtn && mainIframe()) popBtn.addEventListener('click', popOut);
    const bringBackBtn = document.getElementById('p-bringback');
    if (bringBackBtn) bringBackBtn.addEventListener('click', bringBack);
    addEventListener('pagehide', () => { try { pipWin?.close(); } catch {} });

    if (cfg.isSeries) {
      const seasons = cfg.seasons;
      const tabs = [...document.querySelectorAll('.season-tab')];
      const list = document.getElementById('ep-list');
      const now = document.getElementById('ep-now');
      const prev = document.getElementById('ep-prev'), next = document.getElementById('ep-next');
      const quickPrev = document.getElementById('p-quick-prev'), quickNext = document.getElementById('p-quick-next');
      const quickSelect = document.getElementById('p-quick-select');
      const cache = {}; // season number -> episodes from TMDB / AniList (or null if unavailable)
      if (cfg.initialEpisodes && Array.isArray(cfg.initialEpisodes) && cfg.initialEpisodes.length) {
        cache[1] = cfg.initialEpisodes;
      }
      let shown = null; // season whose episodes are listed

      const sIdx = s => seasons.findIndex(x => x.n === s);
      const count = s => cache[s]?.length || seasons[sIdx(s)]?.episodes || null;
      const first = s => seasons[sIdx(s)]?.start || 1; // anime tabs start at 101, 201, …
      const last = s => (count(s) ? first(s) + count(s) - 1 : null);
      const aired = (s, e) => { const ep = cache[s]?.find(x => x.n === e); return !ep || ep.aired; };
      const fmtDate = d => new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
      const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };

      async function episodes(s) {
        if (s in cache) return cache[s];
        if (!cfg.epBase) return (cache[s] = null);
        try {
          const r = await fetch(`${cfg.epBase}${s}`);
          cache[s] = r.ok ? await r.json() : null;
        } catch { cache[s] = null; }
        return cache[s];
      }

      function card(s, ep) {
        const b = el('button', 'ep-card');
        b.type = 'button';
        b.dataset.e = ep.n;
        if (ep.overview) b.title = ep.overview;
        const thumb = el('span', 'ep-thumb');
        if (ep.still) {
          const img = el('img');
          img.src = ep.still;
          img.alt = '';
          img.loading = 'lazy';
          img.decoding = 'async';
          img.onerror = () => img.remove();
          thumb.append(img);
        }
        thumb.append(el('span', 'ep-badge', `E${ep.n}`), el('span', 'ep-playing', '▶ Playing'));
        const info = el('span', 'ep-info');
        const meta = ep.aired === false
          ? (ep.air_date ? `Airs ${fmtDate(ep.air_date)}` : 'Not aired yet')
          : [ep.runtime && `${ep.runtime} min`, ep.air_date && fmtDate(ep.air_date)].filter(Boolean).join(' · ');
        info.append(el('b', null, ep.name), el('small', null, meta));
        b.append(thumb, info);
        if (ep.aired === false) { b.disabled = true; b.classList.add('upcoming'); }
        else b.addEventListener('click', () => play(s, ep.n));
        return b;
      }

      // Neighbouring episode, crossing into the next/previous season when counts are known
      function step(dir) {
        const end = last(state.s);
        if (dir > 0) {
          if (!end || state.e < end) return aired(state.s, state.e + 1) ? { s: state.s, e: state.e + 1 } : null;
          const ns = seasons[sIdx(state.s) + 1];
          return ns ? { s: ns.n, e: first(ns.n) } : null;
        }
        if (state.e > first(state.s)) return { s: state.s, e: state.e - 1 };
        const ps = seasons[sIdx(state.s) - 1];
        return ps ? { s: ps.n, e: last(ps.n) || first(ps.n) } : null;
      }

      function syncQuickSelect() {
        if (!quickSelect) return;
        quickSelect.replaceChildren();
        seasons.forEach(sn => {
          const c = count(sn.n) || (cfg.anime ? Math.max(24, state.e) : 10);
          const st = first(sn.n);
          const container = seasons.length > 1 ? el('optgroup') : quickSelect;
          if (seasons.length > 1) container.label = sn.name || `Season ${sn.n}`;
          for (let e = st; e < st + c; e++) {
            const epData = cache[sn.n]?.find(x => x.n === e);
            const opt = el('option', null, cfg.anime
              ? `Ep ${e}${epData?.name && epData.name !== `Episode ${e}` ? ` · ${epData.name}` : ''}`
              : `S${sn.n} E${e}${epData?.name && epData.name !== `Episode ${e}` ? ` · ${epData.name}` : ''}`);
            opt.value = `${sn.n}:${e}`;
            container.append(opt);
          }
          if (seasons.length > 1) quickSelect.append(container);
        });
        const currentVal = `${state.s}:${state.e}`;
        quickSelect.value = currentVal;
        if (quickSelect.value !== currentVal) {
          const opt = el('option', null, cfg.anime ? `Ep ${state.e}` : `S${state.s} E${state.e}`);
          opt.value = currentVal;
          quickSelect.append(opt);
          quickSelect.value = currentVal;
        }
      }

      function mark() {
        list.querySelectorAll('.ep-card').forEach(c => {
          const on = shown === state.s && +c.dataset.e === state.e;
          c.classList.toggle('on', on);
          c.setAttribute('aria-current', on ? 'true' : 'false');
          if (on) list.scrollTo({ left: c.offsetLeft - list.offsetLeft - 8, behavior: 'smooth' }); // horizontal only
        });
        const name = cache[state.s]?.find(x => x.n === state.e)?.name;
        const label = cfg.anime ? `Episode ${state.e}` : `Season ${state.s} · Episode ${state.e}`;
        now.textContent = label + (name && name !== `Episode ${state.e}` ? ` — ${name}` : '');
        if (jump) jump.value = state.e;
        if (quickSelect) quickSelect.value = `${state.s}:${state.e}`;
        const canPrev = !!step(-1);
        const canNext = !!step(1);
        prev.disabled = !canPrev;
        next.disabled = !canNext;
        if (quickPrev) quickPrev.disabled = !canPrev;
        if (quickNext) quickNext.disabled = !canNext;
      }

      function renderCards(s, eps) {
        const items = eps?.length
          ? eps
          : Array.from({ length: count(s) || (cfg.anime ? Math.max(24, state.e) : 10) }, (_, i) => ({ n: first(s) + i, name: `Episode ${first(s) + i}` }));
        list.replaceChildren(...(items.length ? items.map(ep => card(s, ep)) : [el('p', 'ep-msg', cfg.anime ? 'Episode list unavailable — enter an episode number or use Prev / Next.' : 'Episode list unavailable — use Prev / Next.')]));
      }

      async function showSeason(s) {
        shown = s;
        tabs.forEach(t => {
          const on = +t.dataset.season === s;
          t.setAttribute('aria-selected', String(on));
          if (on) t.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        });

        // 1. Render cards instantly from cache or known counts (0ms delay)
        renderCards(s, cache[s]);
        syncQuickSelect();
        mark();

        // 2. Fetch full metadata in background (enriching titles, stills, air dates)
        const eps = await episodes(s);
        if (shown !== s) return; // switched again while loading
        if (eps?.length) {
          renderCards(s, eps);
          syncQuickSelect();
          mark();
        }
      }

      let prefetchTimer = null;
      function schedulePrefetch() {
        if (!cfg.isSeries || isAnimePlayer) return;
        clearTimeout(prefetchTimer);
        prefetchTimer = setTimeout(() => {
          const nxt = step(1);
          if (!nxt) return;
          if (mirror && mirror.value === 'artplayer') {
            const qs = new URLSearchParams({
              title: cfg.title || '',
              year: String(cfg.year || ''),
              tmdbId: String(cfg.tmdbId || cfg.id || ''),
              type: 'Series',
              season: String(nxt.s || 1),
              episode: String(nxt.e || 1)
            });
            fetch(`/api/media/watch?${qs.toString()}`).catch(() => {});
            return;
          }
          try {
            const nextHref = url(nxt.s, nxt.e);
            let link = document.getElementById('p-prefetch-next');
            if (!link) {
              link = document.createElement('link');
              link.id = 'p-prefetch-next';
              link.rel = 'prefetch';
              link.as = 'document';
              document.head.appendChild(link);
            }
            link.href = nextHref;
          } catch {}
        }, 3500);
      }

      window._cinebasePrefetchAnime = (winningProvider) => {
        const nxt = step(1);
        if (!nxt || !winningProvider || winningProvider === 'vidy') return;
        clearTimeout(prefetchTimer);
        prefetchTimer = setTimeout(() => {
          const qs = new URLSearchParams({ audio: animeAudio, provider: winningProvider });
          fetch(`/api/anime/watch/${encodeURIComponent(cfg.id)}/${encodeURIComponent(nxt.e)}?${qs.toString()}`).catch(() => {});
        }, 5000);
      };

      window._cinebaseStepNext = () => {
        const nxt = step(1);
        if (nxt) play(nxt.s, nxt.e);
      };

      function commitEpisode(s, e, { reload = true } = {}) {
        clearTimeout(pstreamNextTimer);
        s = Number(s); e = Number(e);
        if (cfg.anime) {
          const tab = seasons.find(x => e >= first(x.n) && (!last(x.n) || e <= last(x.n)));
          s = tab ? tab.n : (seasons[0]?.n || 1);
        }
        state.s = s; state.e = e;
        lastSaved = 0;
        try { localStorage.setItem(EP_KEY, JSON.stringify(state)); } catch {}
        pendingNav = reload ? { s, e, deadline: Date.now() + 25000 } : null;
        if (reload) load(true);
        if (shown !== s) showSeason(s); else mark();
        schedulePrefetch();
      }

      window._cinebaseSyncEpisodeUI = (s, e) => commitEpisode(s, e, { reload: false });
      function play(s, e) { commitEpisode(s, e, { reload: true }); }

      tabs.forEach(t => t.addEventListener('click', () => showSeason(+t.dataset.season)));
      // Anime: jump straight to any episode number (long shows / unknown counts)
      const jump = document.getElementById('ep-jump');
      jump?.addEventListener('change', () => {
        const e = Math.max(1, parseInt(jump.value, 10) || 1);
        const tab = seasons.find(x => e >= first(x.n) && (!last(x.n) || e <= last(x.n))) || seasons[seasons.length - 1];
        play(tab.n, e);
      });
      prev.addEventListener('click', () => { const t = step(-1); if (t) play(t.s, t.e); });
      next.addEventListener('click', () => { const t = step(1); if (t) play(t.s, t.e); });
      if (quickPrev) quickPrev.addEventListener('click', () => { const t = step(-1); if (t) play(t.s, t.e); });
      if (quickNext) quickNext.addEventListener('click', () => { const t = step(1); if (t) play(t.s, t.e); });
      if (quickSelect) {
        quickSelect.addEventListener('change', () => {
          const [s, e] = quickSelect.value.split(':').map(Number);
          if (s && e) play(s, e);
        });
      }

      // Resume where this viewer left off
      try {
        const saved = JSON.parse(localStorage.getItem(EP_KEY) || 'null');
        if (saved && sIdx(saved.s) >= 0 && saved.e >= 1) Object.assign(state, { s: saved.s, e: saved.e });
      } catch {}
      if (cfg.anime) {
        const tab = seasons.find(x => state.e >= first(x.n) && (!last(x.n) || state.e <= last(x.n)));
        state.s = tab ? tab.n : (seasons[0]?.n || 1);
      } else {
        if (sIdx(state.s) < 0 && seasons.length) state.s = seasons[0].n;
        if (state.e < first(state.s)) state.e = first(state.s);
      }
      if (state.s !== 1 || state.e !== 1) {
        pendingNav = { s: state.s, e: state.e, deadline: Date.now() + 15000 };
      }
      showSeason(state.s);
      schedulePrefetch();
    }

    load();
  }

  // Cast / Person detail page interactions (Follow + Bio read more + Filmography tabs, sorting, expand)
  const personPageEl = document.getElementById('person-page');
  if (personPageEl) {
    const followBtn = document.getElementById('person-follow-btn');
    if (followBtn) {
      let followBusy = false;
      const applyFollowState = (isNow, animate = false) => {
        const label = followBtn.querySelector('.person-follow-label');
        followBtn.classList.toggle('following', isNow);
        followBtn.setAttribute('aria-pressed', String(isNow));
        if (label) label.textContent = isNow ? 'Following' : 'Follow';
        followBtn.title = isNow ? 'Following — click to unfollow' : 'Follow to get new release alerts';
        if (animate && isNow) {
          followBtn.classList.remove('ringing');
          void followBtn.offsetWidth;
          followBtn.classList.add('ringing');
        } else {
          followBtn.classList.remove('ringing');
        }
      };

      followBtn.addEventListener('click', async () => {
        if (followBusy) return;
        const prev = followBtn.classList.contains('following');
        const next = !prev;
        // Optimistic instant transition (zero Turso round-trip lag)
        applyFollowState(next, true);
        followBusy = true;
        try {
          const res = await fetch('/api/people/follow', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              source: followBtn.dataset.source,
              person_id: followBtn.dataset.personId,
              name: followBtn.dataset.name,
              photo: followBtn.dataset.photo || null,
              href: followBtn.dataset.href,
              latest_work_id: followBtn.dataset.latestId || null,
              latest_work_title: followBtn.dataset.latestTitle || null,
              latest_work_date: followBtn.dataset.latestDate || null
            })
          });
          if (!res.ok) {
            applyFollowState(prev, false);
          } else {
            const data = await res.json();
            if (Boolean(data.followed) !== next) applyFollowState(Boolean(data.followed), false);
          }
        } catch (err) {
          console.error('Failed to toggle follow:', err);
          applyFollowState(prev, false);
        } finally {
          followBusy = false;
        }
      });
    }

    const bioEl = document.getElementById('person-bio');
    const readMoreBtn = document.getElementById('person-readmore');
    if (bioEl && readMoreBtn) {
      readMoreBtn.addEventListener('click', () => {
        const isCollapsed = bioEl.classList.toggle('collapsed');
        readMoreBtn.textContent = isCollapsed ? 'Read more' : 'Show less';
      });
    }

    const filmoEl = document.getElementById('person-filmo');
    if (filmoEl && filmoEl.dataset.filmo) {
      let filmoData = {};
      try { filmoData = JSON.parse(filmoEl.dataset.filmo); } catch {}
      const tabsWrap = document.getElementById('filmo-tabs');
      const tabIndicator = document.getElementById('filmo-tab-indicator');
      const tabs = [...document.querySelectorAll('#filmo-tabs .filmo-tab')];
      const grid = document.getElementById('filmo-grid');
      const showAllBtn = document.getElementById('filmo-show-all');
      const showAllLabel = document.getElementById('filmo-show-all-label');
      const sortWrap = document.getElementById('filmo-sort-wrap');
      const sortBtn = document.getElementById('filmo-sort-btn');
      const sortIcon = document.getElementById('filmo-sort-icon');
      const sortLabel = document.getElementById('filmo-sort-label');
      const sortMenu = document.getElementById('filmo-sort-menu');

      let activeTab = tabs[0]?.dataset.tab || 'acting';
      let activeSort = 'newest';
      let expanded = false;
      const LIMIT = 12;
      let prevTabLeft = tabs[0]?.offsetLeft || 0;

      function moveTabIndicator(targetTab, animate = true) {
        if (!tabIndicator || !targetTab) return;
        const targetLeft = targetTab.offsetLeft;
        const targetTop = targetTab.offsetTop;
        if (!animate) {
          tabIndicator.style.transition = 'none';
        } else {
          const dx = Math.abs(targetLeft - prevTabLeft);
          let dur = 340;
          let ease = 'cubic-bezier(0.34, 1.54, 0.64, 1)';
          if (dx >= 290) {
            dur = 400;
            ease = 'cubic-bezier(0.34, 1.58, 0.64, 1)';
          } else if (dx >= 140) {
            dur = 370;
            ease = 'cubic-bezier(0.34, 1.56, 0.64, 1)';
          }
          tabIndicator.style.transition = `transform ${dur}ms ${ease}, width ${Math.round(dur * 0.78)}ms cubic-bezier(0.22, 1, 0.36, 1), height ${Math.round(dur * 0.7)}ms ease`;
        }
        tabIndicator.style.width = `${targetTab.offsetWidth}px`;
        tabIndicator.style.height = `${targetTab.offsetHeight}px`;
        tabIndicator.style.transform = `translate3d(${targetLeft}px, ${targetTop}px, 0)`;
        prevTabLeft = targetLeft;
        if (!animate) {
          requestAnimationFrame(() => { tabIndicator.style.transition = ''; });
        }
      }

      function sortItems(items) {
        const copy = [...items];
        if (activeSort === 'oldest') {
          return copy.sort((a, b) => (a.release_date || '9999').localeCompare(b.release_date || '9999'));
        }
        if (activeSort === 'popular') {
          return copy.sort((a, b) => (b.popularity || 0) - (a.popularity || 0));
        }
        if (activeSort === 'rating') {
          return copy.sort((a, b) => (b.rating || 0) - (a.rating || 0) || (b.vote_count || 0) - (a.vote_count || 0));
        }
        return copy.sort((a, b) => (b.release_date || '0').localeCompare(a.release_date || '0') || (b.popularity || 0) - (a.popularity || 0));
      }

      function buildFilmoRow(item, extraEnter = false) {
        const a = document.createElement('a');
        a.className = 'filmo-row' + (extraEnter ? ' is-extra-enter' : '');
        a.href = item.href || '#';

        const thumb = document.createElement('div');
        thumb.className = 'filmo-thumb';
        if (item.thumb_url) {
          const img = document.createElement('img');
          img.src = item.thumb_url;
          img.alt = '';
          img.loading = 'lazy';
          thumb.append(img);
        } else {
          const span = document.createElement('span');
          span.textContent = item.title || '';
          thumb.append(span);
        }

        const info = document.createElement('div');
        info.className = 'filmo-info';
        const todayStr = new Date().toISOString().slice(0, 10);
        const isUpcoming = Boolean(item.upcoming || (item.release_date && item.release_date > todayStr) || (!item.release_date && item.rating == null));
        const titleRow = document.createElement('div');
        titleRow.className = 'filmo-title-row';
        const b = document.createElement('b');
        b.textContent = item.title || '';
        titleRow.append(b);
        if (isUpcoming) {
          const up = document.createElement('span');
          up.className = 'filmo-upcoming';
          up.textContent = 'Upcoming';
          titleRow.append(up);
        }
        info.append(titleRow);
        if (item.role) {
          const r = document.createElement('span');
          r.textContent = item.role;
          info.append(r);
        }
        const subParts = [
          item.release_year,
          item.media === 'tv' ? 'Series' : null,
          item.episode_count ? `${item.episode_count} ${item.episode_count === 1 ? 'episode' : 'episodes'}` : null
        ].filter(Boolean);
        if (subParts.length) {
          const sm = document.createElement('small');
          sm.textContent = subParts.join(' · ');
          info.append(sm);
        }
        a.append(thumb, info);

        if (item.rating != null) {
          const rate = document.createElement('span');
          rate.className = 'filmo-rate';
          rate.innerHTML = '<i>★</i> ' + Number(item.rating).toFixed(1);
          a.append(rate);
        }
        return a;
      }

      function syncShowAllBtn(total) {
        if (!showAllBtn) return;
        if (total > LIMIT) {
          showAllBtn.hidden = false;
          showAllBtn.classList.toggle('expanded', expanded);
          if (showAllLabel) showAllLabel.textContent = expanded ? 'Show less' : `Show all ${total}`;
        } else {
          showAllBtn.hidden = true;
        }
      }

      function renderFilmo(mode = 'instant') {
        if (!grid) return;
        const items = sortItems(filmoData[activeTab] || []);

        if (mode === 'expand-append') {
          const extras = items.slice(LIMIT).map((it, idx) => {
            const row = buildFilmoRow(it, true);
            row.style.animationDelay = `${Math.min(idx * 14, 160)}ms`;
            return row;
          });
          grid.append(...extras);
          syncShowAllBtn(items.length);
          return;
        }

        const visible = expanded ? items : items.slice(0, LIMIT);
        const applyRows = () => {
          grid.replaceChildren(...visible.map(it => buildFilmoRow(it, false)));
          syncShowAllBtn(items.length);
        };

        if (mode === 'swap') {
          grid.classList.add('is-switching');
          setTimeout(() => {
            applyRows();
            requestAnimationFrame(() => grid.classList.remove('is-switching'));
          }, 40);
        } else {
          applyRows();
        }
      }

      tabs.forEach(t => t.addEventListener('click', () => {
        if (activeTab === t.dataset.tab) return;
        activeTab = t.dataset.tab;
        expanded = false;
        tabs.forEach(x => {
          const on = x === t;
          x.classList.toggle('on', on);
          x.setAttribute('aria-selected', String(on));
        });
        moveTabIndicator(t);
        renderFilmo('swap');
      }));

      if (showAllBtn) {
        showAllBtn.addEventListener('click', () => {
          expanded = !expanded;
          renderFilmo(expanded ? 'expand-append' : 'swap');
        });
      }

      if (sortWrap && sortBtn && sortMenu) {
        const setSortOpen = (open) => {
          sortWrap.classList.toggle('open', open);
          sortMenu.setAttribute('aria-hidden', String(!open));
          sortBtn.setAttribute('aria-expanded', String(open));
        };
        sortBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          setSortOpen(!sortWrap.classList.contains('open'));
        });
        sortMenu.querySelectorAll('.filmo-sort-opt').forEach(opt => {
          opt.addEventListener('click', () => {
            activeSort = opt.dataset.sort;
            const iconSvg = opt.querySelector('.filmo-opt-l svg');
            if (sortIcon && iconSvg) sortIcon.innerHTML = iconSvg.outerHTML;
            if (sortLabel) sortLabel.textContent = opt.textContent.replace(/[✓]/g, '').trim();
            sortMenu.querySelectorAll('.filmo-sort-opt').forEach(o => o.classList.toggle('on', o === opt));
            setSortOpen(false);
            renderFilmo('swap');
          });
        });
        document.addEventListener('click', (e) => {
          if (!sortWrap.contains(e.target)) setSortOpen(false);
        });
      }

      renderFilmo('instant');
      if (tabsWrap && tabs[0]) {
        requestAnimationFrame(() => moveTabIndicator(tabs[0], false));
        window.addEventListener('resize', () => {
          const onTab = tabs.find(t => t.classList.contains('on'));
          if (onTab) moveTabIndicator(onTab, false);
        });
      }
    }
  }
})();
