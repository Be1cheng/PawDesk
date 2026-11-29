/* PawDesk - input permission setup window. */
(() => {
  const paw = window.paw;
  const card = document.querySelector('.setup-card');
  const close = document.querySelector('.close');
  const intro = document.getElementById('setup-intro');
  const monitoring = document.getElementById('monitoring');
  const accessibility = document.getElementById('accessibility-status');

  paw.on('setup-state', state => {
    const strings = window.PawI18n.t(state.lang);
    document.documentElement.lang = state.lang === 'zh' ? 'zh-CN' : 'en';
    document.title = strings.setupTitle;
    for (const element of document.querySelectorAll('[data-i18n]')) {
      element.textContent = strings[element.dataset.i18n];
    }
    close.setAttribute('aria-label', strings.setupClose);
    intro.hidden = state.accessibility;
    accessibility.textContent = state.accessibility ? strings.setupEnabled : strings.setupDisabled;
    accessibility.classList.toggle('granted', state.accessibility);
    monitoring.hidden = state.monitoring !== 'denied';
    card.hidden = false;
    paw.send('setup-size', card.getBoundingClientRect().bottom + 10);
  });

  card.addEventListener('click', event => {
    const action = event.target.closest('button[data-action]')?.dataset.action;
    if (action) paw.send('setup-action', action);
  });
  window.addEventListener('keydown', event => {
    if (event.key === 'Escape') paw.send('setup-action', 'close');
  });
})();
