/* PawDesk - macOS Secure Event Input monitor. */
const { app, systemPreferences } = require('electron');

function createSecureInputMonitor(publish, canCheck) {
  const carbon = require('koffi').load('/System/Library/Frameworks/Carbon.framework/Carbon');
  const isEnabled = carbon.func('bool IsSecureEventInputEnabled(void)');
  let subscription, timer;

  function reset() {
    clearInterval(timer);
    timer = undefined;
    publish(false);
  }

  function check() {
    if (subscription === undefined || !canCheck() || !isEnabled()) {
      reset();
      return;
    }
    publish(true);
    timer ??= setInterval(check, 1000);
  }

  function start() {
    if (subscription === undefined) {
      subscription = systemPreferences.subscribeWorkspaceNotification('NSWorkspaceDidActivateApplicationNotification', check);
      app.on('browser-window-focus', check);
      app.on('browser-window-blur', check);
    }
    check();
  }

  function stop() {
    if (subscription === undefined) return;
    systemPreferences.unsubscribeWorkspaceNotification(subscription);
    subscription = undefined;
    app.off('browser-window-focus', check);
    app.off('browser-window-blur', check);
    reset();
  }

  return { start, stop, check, reset };
}

module.exports = { createSecureInputMonitor };
