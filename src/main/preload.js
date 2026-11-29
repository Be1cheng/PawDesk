/* PawDesk - preload bridge (only a small whitelist of channels is exposed) */
const { contextBridge, ipcRenderer } = require('electron');

const ON = ['cursor', 'input', 'private-input', 'settings', 'act', 'held', 'feed', 'visible', 'modifier', 'hook-active', 'pointer-held', 'popup-open', 'menu-open', 'tray-open', 'update', 'menu-update'];
const SEND = ['set-ignore', 'pointer-released', 'drag-start', 'scale-step', 'context-menu', 'menu-ready', 'menu-setting', 'menu-action', 'tray-ready', 'tray-action', 'menu-update', 'update-apply'];
const INVOKE = ['drag-end', 'get-stats', 'get-settings'];

if (process.platform === 'darwin') {
  ON.push('setup-state');
  SEND.push('setup-action', 'setup-size');
  window.addEventListener('DOMContentLoaded', () => {
    const permissions = document.getElementById('mac-permissions');
    if (permissions) permissions.hidden = false;
  }, { once: true });
}

for (const event of ['dragover', 'drop']) window.addEventListener(event, e => e.preventDefault(), true);

contextBridge.exposeInMainWorld('paw', {
  on(ch, cb) { if (ON.includes(ch)) ipcRenderer.on(ch, (_e, d) => cb(d)); },
  send(ch, d) { if (SEND.includes(ch)) ipcRenderer.send(ch, d); },
  invoke(ch, d) { return INVOKE.includes(ch) ? ipcRenderer.invoke(ch, d) : Promise.reject(new Error('blocked')); },
});
