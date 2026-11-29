/* PawDesk - macOS input permissions. */
const { shell, systemPreferences } = require('electron');

const STATUS = ['granted', 'denied', 'unknown'];
let checkAccess;

function accessibility(prompt = false) {
  return systemPreferences.isTrustedAccessibilityClient(prompt);
}

function inputMonitoring() {
  try {
    checkAccess ??= require('koffi').load('/System/Library/Frameworks/IOKit.framework/IOKit')
      .func('uint32_t IOHIDCheckAccess(uint32_t requestType)');
    return STATUS[checkAccess(1)] ?? 'unknown'; // kIOHIDRequestTypeListenEvent
  } catch (err) {
    console.error('[permissions] Input Monitoring unavailable:', err.message);
    checkAccess = () => 2;
    return 'unknown';
  }
}

function open(pane) {
  if (pane !== 'Privacy_Accessibility' && pane !== 'Privacy_ListenEvent') return Promise.resolve();
  return shell.openExternal('x-apple.systempreferences:com.apple.preference.security?' + pane);
}

module.exports = { accessibility, inputMonitoring, open };
