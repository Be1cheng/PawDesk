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
  const scaleValue = document.getElementById('scale-value');
  const volume = document.getElementById('volume');
  const volumeRow = volume.closest('.range-row');
  const soundMeow = document.querySelector('[data-setting="soundMeow"]');
  const soundKeys = document.querySelector('[data-setting="soundKeys"]');
  const steps = document.querySelectorAll('[data-step]');
  const switches = document.querySelectorAll('[data-setting]');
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
    renderRange(volume);
    renderUpdate();
  }

  function renderRange(input) {
    const value = input.valueAsNumber;
    const fill = (value - Number(input.min)) / (Number(input.max) - Number(input.min));
    input.style.setProperty('--fill', `${fill * 100}%`);
    const percent = (value / 100).toLocaleString(document.documentElement.lang, { style: 'percent' });
    document.getElementById(input.id + '-value').value = percent;
    input.setAttribute('aria-valuetext', percent);
    if (input === scale) for (const b of steps) b.disabled = b.dataset.step < 0 ? value <= Number(scale.min) : value >= Number(scale.max);
  }

  function flushRanges() {
    if (rangeFrame !== null) cancelAnimationFrame(rangeFrame);
    rangeFrame = null;
    for (const [key, value] of pendingRanges) set(key, value, true);
    pendingRanges.clear();
  }

  for (const input of [scale, volume]) {
    input.addEventListener('input', () => {
      renderRange(input);
      pendingRanges.set(input.id, input.valueAsNumber / 100);
      if (rangeFrame === null) rangeFrame = requestAnimationFrame(flushRanges);
    });
    input.addEventListener('change', () => {
      pendingRanges.delete(input.id);
      set(input.id, input.valueAsNumber / 100);
    });
  }
  function setScale(value) {
    scale.value = value;
    renderRange(scale);
    pendingRanges.delete('scale');
    set('scale', value / 100);
  }

  scaleValue.addEventListener('dblclick', () => setScale(100));

  // precise size: each tap moves to the next multiple of 5% (40%..300%)
  for (const button of steps) {
    button.addEventListener('click', () => {
      const step = Number(button.dataset.step), v = scale.valueAsNumber;
      const next = Math.min(Number(scale.max), Math.max(Number(scale.min), step > 0 ? Math.floor(v / 5) * 5 + 5 : Math.ceil(v / 5) * 5 - 5));
      if (next !== v) setScale(next);
    });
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

  for (const input of switches) input.addEventListener('change', () => {
    if (input === soundMeow || input === soundKeys) renderVolumeState();
    set(input.dataset.setting, input.checked);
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
  const updateBtn = document.getElementById('update-btn');
  const updateRow = document.querySelector('.update-row');
  const autoUpdateRow = document.getElementById('auto-update-row');
  const updateStatus = document.getElementById('update-status');
  let update = null;
  let updateEpoch = 0;
  function renderUpdate() {
    const s = PawI18n.t(lang), u = update;
    updateRow.hidden = !u;
    autoUpdateRow.hidden = !u || u.portable || u.status === 'unsupported';
    const ready = u?.status === 'ready', avail = u?.status === 'available';
    updatePill.hidden = !ready && !avail;
    if (!u) return;
    document.getElementById('update-version').textContent = s.updateVersion(u.current);
    const st = s.updateStatus[u.status];
    updateStatus.title = updateStatus.textContent = typeof st === 'function' ? st(u.version, u.percent) : (st || '');
    const getLabel = u.portable ? s.updateDownloadPage : s.updateGet;
    updateBtn.hidden = u.status === 'downloading' || u.status === 'checking' || u.status === 'unsupported';
    updateBtn.textContent = ready ? s.updateInstall : avail ? getLabel : s.updateCheck;
    updateBtn.classList.toggle('is-primary', ready || avail);
    if (ready || avail) {
      updatePill.textContent = ready ? s.updatePillReady(u.version) : s.updatePillAvailable(u.version);
      updatePill.title = ready ? s.updateInstall : getLabel;
    }
  }
  const applyUpdate = () => paw.send('menu-update', 'apply');
  updatePill.addEventListener('click', applyUpdate);
  updateBtn.addEventListener('click', () => {
    if (update && (update.status === 'ready' || update.status === 'available')) applyUpdate();
    else paw.send('menu-update', 'check');
  });
  paw.on('menu-update', (u) => { updateEpoch++; update = u; renderUpdate(); });

  async function refresh() {
    const id = ++refreshId;
    const epoch = updateEpoch;
    const [settings, stats] = await Promise.all([paw.invoke('get-settings'), paw.invoke('get-stats')]);
    if (id !== refreshId) return;
    lang = settings.lang === 'en' ? 'en' : 'zh';
    theme = settings.kbTheme;
    today = stats.today;
    scale.value = Math.round(settings.scale * 100);
    volume.value = Math.round(settings.volume * 100);
    if (epoch === updateEpoch) update = settings.update || null;
    localize();
    for (const input of switches) input.checked = !!settings[input.dataset.setting];
    renderVolumeState();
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
