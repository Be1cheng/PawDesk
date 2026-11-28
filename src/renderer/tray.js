/* PawDesk - tray menu
 * SPDX-License-Identifier: GPL-3.0-only */

(function () {
  const { paw, PawI18n } = window;
  const card = document.querySelector('.tray-card');
  const labels = document.querySelectorAll('[data-i18n]');
  const today = document.getElementById('today');
  const showLabel = document.getElementById('show-label');
  const shortcut = document.getElementById('visibility-shortcut');

  function render(state) {
    const s = PawI18n.t(state.lang);
    const locale = state.lang === 'en' ? 'en' : 'zh-CN';
    document.documentElement.lang = locale;
    for (const el of labels) el.textContent = s[el.dataset.i18n];
    showLabel.textContent = state.visible ? s.trayHide : s.trayShow;
    shortcut.hidden = !state.visibilityShortcutRegistered;
    const n = (v) => Number(v || 0).toLocaleString(locale);
    today.replaceChildren(
      s.trayToday + ' ', Object.assign(document.createElement('b'), { textContent: n(state.today.keys) }),
      ' ' + s.trayKeys + ' · ', Object.assign(document.createElement('b'), { textContent: n(state.today.clicks) }),
      ' ' + s.trayClicks,
    );
    // a quiet row on top only when a new version exists (nothing at all when GitHub can't be reached)
    const u = state.update, hasUpdate = !!u && (u.status === 'ready' || u.status === 'available');
    document.getElementById('update-group').hidden = !hasUpdate;
    if (hasUpdate) document.getElementById('update-label').textContent = u.status === 'ready' ? s.trayUpdateReady(u.version) : s.trayUpdateAvailable(u.version);
    document.querySelector('[data-action="pause"]').setAttribute('aria-checked', state.paused);
    document.querySelector('[data-action="lock"]').setAttribute('aria-checked', state.lockThrough);
    document.querySelector('[data-action="fade"]').setAttribute('aria-checked', state.hoverFade);
  }

  for (const button of document.querySelectorAll('[data-action]')) {
    button.addEventListener('click', () => paw.send('tray-action', button.dataset.action));
  }

  paw.on('tray-open', (state) => {
    render(state);
    const wasHidden = card.hidden;
    card.hidden = false;
    document.activeElement?.blur();
    if (wasHidden || !document.hasFocus()) {
      card.classList.remove('is-opening');
      void card.offsetHeight;
      card.classList.add('is-opening');
    }
    const { paddingTop, paddingBottom } = getComputedStyle(document.body);
    paw.send('tray-ready', card.getBoundingClientRect().height + parseFloat(paddingTop) + parseFloat(paddingBottom));
  });
})();
