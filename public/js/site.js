// Public site behaviour. Wrapped in a function: a global `const top` would clash with window.top.
(() => {
  // Google's font sheets come as print-only (_head.ejs), so a slow answer (2.1s once on the player page) held up
  // neither the first paint nor the player. They count for the screen once they are in; text swaps to Inter then.
  for (const link of document.querySelectorAll('link[data-font]')) {
    const use = () => { link.media = 'all'; };
    if (link.sheet) use(); else link.addEventListener('load', use, { once: true });
  }

  // Row arrows. Delegated, so rows that load later work too; arrows hide at either end.
  // An arrow at its end is also disabled, so the keyboard does not stop on a button that is not there.
  // Only rows near the screen are measured (rows further down are not even laid out: content-visibility in cinejoy.css).
  const setEnds = (body, start, end) => {
    body.classList.toggle('at-start', start);
    body.classList.toggle('at-end', end);
    const l = body.querySelector(':scope > .arrow.l'), r = body.querySelector(':scope > .arrow.r');
    for (const [btn, off, other, otherOff] of [[l, start, r, end], [r, end, l, start]]) {
      if (!btn || btn.disabled === off) continue;
      // The focused arrow reached its end: hand focus to the other arrow, or to the first card
      if (off && document.activeElement === btn) (other && !otherOff ? other : body.querySelector('.track a[href]'))?.focus({ preventScroll: true });
      btn.disabled = off;
    }
  };
  const ends = t => [t.scrollLeft <= 4, t.scrollLeft >= t.scrollWidth - t.clientWidth - 4];
  const syncArrows = track => {
    const body = track.closest('.row-body');
    if (body) setEnds(body, ...ends(track));
  };
  // Read every size first, then write, so the browser lays the page out once
  const syncBodies = bodies => {
    const known = bodies.map(b => [b, b.querySelector(':scope > .track')]).filter(([, t]) => t);
    const at = known.map(([, t]) => ends(t));
    known.forEach(([b], i) => setEnds(b, ...at[i]));
  };
  const near = new Set(); // row bodies on or near the screen
  const nearWatch = 'IntersectionObserver' in window && new IntersectionObserver(list => {
    list.forEach(e => (e.isIntersecting ? near.add(e.target) : near.delete(e.target)));
    syncBodies(list.filter(e => e.isIntersecting).map(e => e.target));
  }, { rootMargin: '300px 0px' });
  const watched = new WeakSet();
  const syncAll = (root = document) => {
    root ||= document;
    const bodies = [...(root.matches?.('.row-body') ? [root] : []), ...root.querySelectorAll('.row-body')];
    bodies.filter(b => !watched.has(b)).forEach(b => { watched.add(b); if (nearWatch) nearWatch.observe(b); });
    syncBodies(nearWatch ? bodies.filter(b => near.has(b)) : bodies);
  };
  window.cbSyncRows = syncAll;
  // A wider or narrower window changes which rows can scroll, so the arrows have to be checked again
  let resyncT = 0;
  addEventListener('resize', () => { clearTimeout(resyncT); resyncT = setTimeout(() => syncAll(), 150); }, { passive: true });
  document.addEventListener('scroll', e => { if (e.target.classList?.contains('track')) syncArrows(e.target); }, { passive: true, capture: true });
  document.addEventListener('click', e => {
    const b = e.target.closest?.('.row-body .arrow');
    const track = b?.closest('.row-body').querySelector('.track');
    if (track) track.scrollBy({ left: (b.dataset.dir === 'r' ? 1 : -1) * track.clientWidth * 0.85, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.cjMotion === 'reduce' ? 'auto' : 'smooth' });
  });
  // Left and right arrow keys move between the cards of a rail, which scrolls along; Tab still goes through in order
  document.addEventListener('keydown', e => {
    if ((e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.defaultPrevented) return;
    const track = e.target.closest?.('.row-body > .track');
    if (!track || e.target.matches('input, select, textarea, [contenteditable]')) return;
    const item = [...track.children].find(c => c.contains(e.target));
    let next = item;
    do next = e.key === 'ArrowRight' ? next?.nextElementSibling : next?.previousElementSibling;
    while (next && !(next.matches('a[href]') || next.querySelector('a[href]')));
    const to = next && (next.matches('a[href]') ? next : next.querySelector('a[href]'));
    if (!to) return;
    e.preventDefault();
    to.focus();
  });
  let resizeTimer;
  addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(syncAll, 150); });
  requestAnimationFrame(() => syncAll());

  // Browse filters submit on change
  document.querySelectorAll('.filterbar select').forEach(s => s.addEventListener('change', () => s.form.submit()));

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
        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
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

        queueHomeFireworks();
        setTimeout(() => {
          window.location.href = afterProfile();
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

  // Home, except for somebody who signed in to follow an invitation to a watch party
  function afterProfile() {
    return /[?&]party=\w/.test(location.search) ? location.pathname + location.search.replace(/[?&]whosWatching=1/, '') : '/';
  }

  function queueHomeFireworks() {
    try { sessionStorage.setItem('cb_ny_fireworks', '1'); } catch {}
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
          queueHomeFireworks();
          setTimeout(() => {
            window.location.href = afterProfile();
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
              window.dispatchEvent(new Event('cb:fireworks'));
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
    document.documentElement.dataset.wwOpen = '1';
    try {
      const g = localStorage.getItem('cb_login_gradient');
      document.documentElement.dataset.wwGrad = (g === 'random' || g === 'theme') ? g : 'blend';
    } catch {}
    document.body.style.overflow = 'hidden';
    window.cb?.syncThemeColor?.(true);
    loadProfiles();
  }

  function closeWhosWatching() {
    if (window.location.pathname === '/whos-watching') {
      window.location.href = '/';
      return;
    }
    if (!wwModal) return;
    wwModal.hidden = true;
    delete document.documentElement.dataset.wwOpen;
    document.body.classList.remove('ww-active');
    document.body.style.overflow = '';
    window.cb?.syncThemeColor?.(false);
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
      if (isHeroPinActive || isSwitchingProfile) return;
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
      (wwManageBtn || wwBtn)?.focus?.();
    } else if (isManageMode) {
      e.preventDefault();
      wwManageBtn?.click();
      wwManageBtn?.focus?.();
    } else if (document.body.dataset.showWhosWatching !== 'true' && window.location.pathname !== '/whos-watching') {
      e.preventDefault();
      closeWhosWatching();
      wwBtn?.focus?.();
    }
  });
  if (wwFormCancel) {
    wwFormCancel.addEventListener('click', () => {
      resetDeleteBtn();
      if (wwViewForm) wwViewForm.hidden = true;
      if (wwViewSelect) wwViewSelect.hidden = false;
      (wwManageBtn || wwBtn)?.focus?.();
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
              previewBox.style.boxShadow = '0 24px 60px rgb(0 0 0 / .9), 0 0 35px color-mix(in srgb, var(--cj-accent, #95ff50) 45%, transparent)';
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

            queueHomeFireworks();
            setTimeout(() => {
              window.location.href = afterProfile();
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
      if (e.key === 'Escape' && !settingsMenu.hidden) {
        settingsMenu.hidden = true;
        settingsBtn.setAttribute('aria-expanded', 'false');
      }
    });
  }

  // "Turn off ads" in the settings menu. On the player page player.js also applies it to the video.
  const adsToggle = document.getElementById('toggle-show-ads');
  if (adsToggle) {
    adsToggle.checked = localStorage.getItem('cinebase.showAds') !== 'true';
    adsToggle.addEventListener('change', () => localStorage.setItem('cinebase.showAds', adsToggle.checked ? 'false' : 'true'));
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
          item.media === 'tv' ? 'Show' : null,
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

  // Dismissible app update banner (hidden in HTML so returning users who dismissed it see no flash)
  const appBanners = [...document.querySelectorAll('[data-app-update-banner]')];
  if (appBanners.length) {
    const BANNER_STORAGE_KEY = 'cb_app_update_banner_dismissed';
    let dismissedKey = null;
    try { dismissedKey = localStorage.getItem(BANNER_STORAGE_KEY); } catch {}
    appBanners.forEach(banner => {
      const key = banner.getAttribute('data-app-update-banner');
      if (key && key !== dismissedKey) banner.hidden = false;
    });
    document.addEventListener('click', e => {
      const btn = e.target.closest?.('[data-dismiss-app-banner]');
      if (!btn) return;
      const key = btn.getAttribute('data-dismiss-app-banner');
      try { if (key) localStorage.setItem(BANNER_STORAGE_KEY, key); } catch {}
      document.querySelectorAll('[data-app-update-banner]').forEach(el => { el.hidden = true; });
    });
  }
})();
