/* PawDesk - pet popup
 * SPDX-License-Identifier: GPL-3.0-only */

(function () {
  const { paw, PawI18n, PawKeyboard } = window;
  const card = document.querySelector('.menu-card');
  const scroll = document.querySelector('.menu-scroll');
  const more = document.querySelector('.disclosure');
  const moreContent = document.getElementById('more-content');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const statChips = [
    ['keys', 'statToday', document.getElementById('today-keys')],
    ['clicks', 'statClicks', document.getElementById('today-clicks')],
  ];
  const scale = document.getElementById('scale');
  const opacity = document.getElementById('opacity');
  const volume = document.getElementById('volume');
  const volumeRow = volume.closest('.range-row');
  const soundMeow = document.querySelector('[data-setting="soundMeow"]');
  const soundKeys = document.querySelector('[data-setting="soundKeys"]');
  const steps = new Map([scale, opacity].map((input) => [input, input.closest('.stepper').querySelectorAll('[data-step]')]));
  const switches = document.querySelectorAll('[data-setting]');
  const fadeOptions = document.querySelectorAll('[data-hover-fade]');
  const peekStyleRow = document.getElementById('peek-style-row');
  const peekStyles = document.querySelectorAll('[data-peek-style]');
  const languages = document.querySelectorAll('[data-lang]');
  const labels = document.querySelectorAll('[data-i18n]');
  const accessibleLabels = document.querySelectorAll('[data-i18n-label]');
  const titles = document.querySelectorAll('[data-i18n-title]');
  const themeGrid = document.querySelector('.theme-grid');
  const themeName = document.getElementById('theme-name');
  const themeTemplate = document.getElementById('theme-chip-template');
  const themes = new Map();
  let lang = 'zh';
  let theme = 'latte';
  let today;
  let refreshId = 0;
  let rangeFrame = null;
  let editingOpacity = false;
  const pendingRanges = new Map();

  const set = (key, value, preview = false) => paw.send('menu-setting', { key, value, preview });

  function selectTheme(key) {
    theme = themes.has(key) ? key : 'latte';
    for (const [id, button] of themes) button.setAttribute('aria-pressed', id === theme);
    themeName.textContent = PawI18n.t(lang).kbThemes[theme];
  }

  for (const palette of Object.values(PawKeyboard.THEMES)) {
    const key = palette.id;
    const button = themeTemplate.content.firstElementChild.cloneNode(true);
    button.dataset.theme = key;
    button.style.setProperty('--preview-case', palette.case);
    button.style.setProperty('--preview-line', palette.line);
    button.style.setProperty('--preview-key', palette.key);
    button.style.setProperty('--preview-accent', palette.accent);
    button.style.setProperty('--preview-mouse', palette.mouse);
    button.addEventListener('click', () => {
      selectTheme(key);
      set('kbTheme', key);
    });
    themes.set(key, button);
    themeGrid.append(button);
  }

  // the short label says what a row is; its longer note shows only as a hover tooltip
  function syncHintTitles() {
    for (const hint of document.querySelectorAll('.switch-hint')) {
      const row = hint.closest('.switch-row, .fade-row');
      if (row) row.title = hint.textContent;
    }
  }
  function localize() {
    const s = PawI18n.t(lang);
    const locale = lang === 'en' ? 'en' : 'zh-CN';
    document.documentElement.lang = locale;
    document.title = s.appName;
    for (const el of labels) el.textContent = s[el.dataset.i18n];
    for (const el of accessibleLabels) el.setAttribute('aria-label', s[el.dataset.i18nLabel]);
    for (const el of titles) el.title = s[el.dataset.i18nTitle];
    for (const button of languages) {
      button.setAttribute('aria-pressed', button.dataset.lang === lang);
    }
    for (const [key, button] of themes) {
      button.title = s.kbThemes[key];
      button.setAttribute('aria-label', button.title);
    }
    for (const [key, label, chip] of statChips) {
      const value = today[key].toLocaleString(locale);
      chip.querySelector('.stat-value').textContent = value;
      chip.title = s[label] + ' ' + value;
    }
    selectTheme(theme);
    renderRange(scale);
    renderRange(opacity);
    renderRange(volume);
    renderUpdate();
    syncHintTitles();
  }

  function renderRange(input) {
    const value = input.valueAsNumber;
    const fill = (value - Number(input.min)) / (Number(input.max) - Number(input.min));
    input.style.setProperty('--fill', `${fill * 100}%`);
    const percent = (value / 100).toLocaleString(document.documentElement.lang, { style: 'percent' });
    document.getElementById(input.id + '-value').value = percent;
    input.setAttribute('aria-valuetext', percent);
    for (const button of steps.get(input) || []) {
      button.disabled = button.dataset.step < 0 ? value <= Number(input.min) : value >= Number(input.max);
    }
  }

  function flushRanges() {
    if (rangeFrame !== null) cancelAnimationFrame(rangeFrame);
    rangeFrame = null;
    for (const [key, value] of pendingRanges) set(key, value, true);
    pendingRanges.clear();
  }

  function clearOpacityEdit() {
    editingOpacity = false;
    pendingRanges.delete(opacity.id);
  }

  document.addEventListener('visibilitychange', () => { if (document.hidden) clearOpacityEdit(); });

  for (const input of [scale, opacity, volume]) {
    input.addEventListener('input', () => {
      if (input === opacity) {
        if (document.hidden) return;
        editingOpacity = true;
      }
      renderRange(input);
      pendingRanges.set(input.id, input.valueAsNumber / 100);
      if (rangeFrame === null) rangeFrame = requestAnimationFrame(flushRanges);
    });
    input.addEventListener('change', () => {
      if (input === opacity) {
        const commit = editingOpacity && !document.hidden;
        clearOpacityEdit();
        if (!commit) return;
      }
      pendingRanges.delete(input.id);
      set(input.id, input.valueAsNumber / 100);
    });
  }
  function setRange(input, value) {
    if (input === opacity) clearOpacityEdit();
    input.value = value;
    renderRange(input);
    pendingRanges.delete(input.id);
    set(input.id, input.valueAsNumber / 100);
  }

  for (const [input, buttons] of steps) {
    document.getElementById(input.id + '-value').addEventListener('dblclick', () => setRange(input, 100));
    // Move to the next multiple of 5%, including after resizing with the wheel.
    for (const button of buttons) {
      button.addEventListener('click', () => {
        const step = Number(button.dataset.step), v = input.valueAsNumber;
        const multiple = step > 0 ? Math.floor(v / 5) : Math.ceil(v / 5);
        const next = Math.min(Number(input.max), Math.max(Number(input.min), multiple * 5 + step));
        if (next !== v) setRange(input, next);
      });
    }
  }
  // A hidden panel may stop receiving animation frames before its last preview is sent.
  window.addEventListener('blur', flushRanges);
  document.addEventListener('visibilitychange', () => { if (document.hidden) flushRanges(); });

  function setMoreOpen(open) {
    more.setAttribute('aria-expanded', open);
    moreContent.inert = !open;
  }

  function revealMore() {
    if (!moreContent.inert) {
      moreContent.scrollIntoView({ block: 'end', behavior: reducedMotion.matches ? 'instant' : 'smooth' });
    }
  }

  more.addEventListener('click', () => {
    setMoreOpen(moreContent.inert);
    if (reducedMotion.matches) revealMore();
  });
  moreContent.addEventListener('transitionend', (event) => {
    if (event.propertyName === 'grid-template-rows') revealMore();
  });
  function renderVolumeState() {
    volumeRow.classList.toggle('is-muted', !soundMeow.checked && !soundKeys.checked);
  }
  const keySounds = document.querySelectorAll('[data-key-sound]');
  const keySoundRow = document.getElementById('key-sound-row');
  function renderKeySoundRow() {
    keySoundRow.hidden = !soundKeys.checked; // the tone only matters while key sounds are on
  }
  function selectKeySound(mode) {
    for (const button of keySounds) button.setAttribute('aria-pressed', button.dataset.keySound === mode);
  }
  for (const button of keySounds) button.addEventListener('click', () => {
    selectKeySound(button.dataset.keySound);
    set('keySound', button.dataset.keySound);
  });

  for (const input of switches) input.addEventListener('change', () => {
    if (input === soundMeow || input === soundKeys) renderVolumeState();
    if (input === soundKeys) renderKeySoundRow();
    set(input.dataset.setting, input.checked);
  });
  function selectHoverFade(mode) {
    peekStyleRow.hidden = mode === 'off';
    for (const button of fadeOptions) button.setAttribute('aria-pressed', button.dataset.hoverFade === mode);
  }
  for (const button of fadeOptions) button.addEventListener('click', () => {
    const mode = button.dataset.hoverFade;
    selectHoverFade(mode);
    set('hoverFade', mode);
  });
  const privacyModes = document.querySelectorAll('[data-privacy-mode]');
  const streamStyles = document.querySelectorAll('[data-stream-style]');
  const streamStyleRow = document.getElementById('stream-style-row');
  const privacyModeHint = document.getElementById('privacy-mode-hint');
  const PRIVACY_HINTS = { off: 'privacyOffHint', smart: 'privacySmartHint', stream: 'privacyStreamHint' };
  function selectPrivacyMode(mode) {
    for (const button of privacyModes) button.setAttribute('aria-pressed', button.dataset.privacyMode === mode);
    streamStyleRow.hidden = mode !== 'stream';
    privacyModeHint.dataset.i18n = PRIVACY_HINTS[mode] || PRIVACY_HINTS.smart; // localize() re-reads it on language changes
    privacyModeHint.textContent = PawI18n.t(lang)[privacyModeHint.dataset.i18n];
    syncHintTitles();
  }
  function selectStreamStyle(style) {
    for (const button of streamStyles) button.setAttribute('aria-pressed', button.dataset.streamStyle === style);
  }
  for (const button of privacyModes) button.addEventListener('click', () => {
    selectPrivacyMode(button.dataset.privacyMode);
    set('privacyMode', button.dataset.privacyMode);
  });
  for (const button of streamStyles) button.addEventListener('click', () => {
    selectStreamStyle(button.dataset.streamStyle);
    set('streamStyle', button.dataset.streamStyle);
  });
  function selectPeekStyle(style) {
    for (const button of peekStyles) button.setAttribute('aria-pressed', button.dataset.peekStyle === style);
  }
  for (const button of peekStyles) button.addEventListener('click', () => {
    const style = button.dataset.peekStyle;
    selectPeekStyle(style);
    set('peekStyle', style);
  });
  for (const button of languages) button.addEventListener('click', () => {
    lang = button.dataset.lang;
    localize();
    set('lang', lang);
  });
  for (const button of document.querySelectorAll('[data-action]')) {
    button.addEventListener('click', () => paw.send('menu-action', button.dataset.action));
  }

  // ---- updates: a quiet row in More, plus a small pill in the header only when a new version exists
  const updatePill = document.getElementById('update-pill');
  const updateCheck = document.getElementById('update-check');
  const updateApply = document.getElementById('update-apply');
  const updateHint = document.getElementById('update-hint');
  const updateVersion = document.getElementById('update-version');
  const updateStatus = document.getElementById('update-status');
  let update = null;
  let updateEpoch = 0;
  function renderUpdate() {
    const s = PawI18n.t(lang), u = update;
    const ready = u?.status === 'ready', avail = u?.status === 'available';
    updatePill.hidden = updateApply.hidden = !ready && !avail;
    if (!u) return;
    updateHint.textContent = !u.supported ? s.checkUpdatesDevHint :
      u.portable ? s.checkUpdatesPortableHint : s.checkUpdatesInstalledHint;
    syncHintTitles();
    updateVersion.textContent = s.updateVersion(u.current);
    const st = s.updateStatus[u.status];
    updateStatus.textContent = typeof st === 'function' ? st(u.version, u.percent) : (st || '');
    updateCheck.disabled = u.status === 'downloading' || u.status === 'checking';
    if (ready || avail) {
      const actionLabel = ready ? s.updateInstall : u.portable ? s.updateDownloadPage : s.updateGet;
      updatePill.textContent = ready ? s.updatePillReady(u.version) : s.updatePillAvailable(u.version);
      updatePill.title = updateApply.textContent = actionLabel;
    }
  }
  const applyUpdate = () => paw.send('menu-update', 'apply');
  updatePill.addEventListener('click', applyUpdate);
  updateApply.addEventListener('click', applyUpdate);
  updateCheck.addEventListener('click', () => paw.send('menu-update', 'check'));
  paw.on('menu-update', (u) => { updateEpoch++; update = u; renderUpdate(); });

  async function refresh() {
    clearOpacityEdit();
    const id = ++refreshId;
    const epoch = updateEpoch;
    const [settings, stats] = await Promise.all([paw.invoke('get-settings'), paw.invoke('get-stats')]);
    if (id !== refreshId) return;
    lang = settings.lang === 'en' ? 'en' : 'zh';
    theme = settings.kbTheme;
    today = stats.today;
    scale.value = Math.round(settings.scale * 100);
    opacity.value = Math.round(settings.opacity * 100);
    volume.value = Math.round(settings.volume * 100);
    if (epoch === updateEpoch) update = settings.update || null;
    localize();
    selectHoverFade(settings.hoverFade);
    selectPeekStyle(settings.peekStyle);
    selectPrivacyMode(settings.privacyMode || 'smart');
    selectStreamStyle(settings.streamStyle || 'icons');
    selectKeySound(settings.keySound === 'piano' ? 'piano' : 'clicky');
    for (const input of switches) input.checked = !!settings[input.dataset.setting];
    renderVolumeState();
    renderKeySoundRow();
    card.classList.remove('is-opening');
    setMoreOpen(false);
    card.hidden = false;
    document.activeElement?.blur();
    scroll.scrollTop = 0;
    // Lay out the card before restarting its entrance on each open.
    void card.offsetHeight;
    card.classList.add('is-opening');
    paw.send('menu-ready');
  }

  paw.on('menu-open', () => { refresh().catch((err) => console.error('[menu]', err)); });
})();
