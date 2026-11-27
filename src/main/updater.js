/*
 * PawDesk - quiet updates from GitHub Releases
 * Copyright (C) 2026 Be1cheng
 * SPDX-License-Identifier: GPL-3.0-only
 *
 * Checks a little after start and every few hours. When GitHub can't be reached nothing is shown at all.
 * Installed copy + "auto update" on: the new version downloads in the background and installs when the app
 * quits (or right away if the user asks). Auto update off, or the portable build: we only check, and the
 * menus quietly offer the new version.
 */
const { app, shell } = require('electron');
const { existsSync } = require('fs');
const path = require('path');

const RELEASES = 'https://github.com/Be1cheng/PawDesk/releases';
const FIRST_CHECK_MS = 20 * 1000;
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

function createUpdater({ settings, onChange, log = () => {} }) {
  const state = {
    status: 'idle', // idle | checking | latest | offline | available | downloading | ready | unsupported
    version: null, percent: 0, current: app.getVersion(),
    portable: !!process.env.PORTABLE_EXECUTABLE_DIR, // set by the portable launcher
  };
  let checking = false;
  let manual = false;
  let downloading = false;
  let releaseTag = null;
  let au = null;
  const testing = !app.isPackaged && !!process.env.PAWDESK_UPDATE_TEST; // dev only: dev-app-update.yml
  const hasConfig = app.isPackaged && existsSync(path.join(process.resourcesPath, 'app-update.yml'));
  if (hasConfig || (app.isPackaged && state.portable) || testing) {
    try {
      au = require('electron-updater').autoUpdater;
      au.autoDownload = false;
      au.autoInstallOnAppQuit = !!settings.get('autoUpdate');
      au.allowDowngrade = false;
      au.logger = null;
      if (testing) au.forceDevUpdateConfig = true;
      else if (!hasConfig) au.setFeedURL({ provider: 'github', owner: 'Be1cheng', repo: 'PawDesk', releaseType: 'release' });
    } catch (err) {
      log(err.message);
      au = null;
    }
  }
  if (!au) state.status = 'unsupported';
  const set = (patch) => { Object.assign(state, patch); onChange({ ...state }); };

  async function download() {
    if (!au || downloading || state.portable || state.status !== 'available') return;
    downloading = true;
    set({ status: 'downloading', percent: 0 });
    try { await au.downloadUpdate(); }
    catch (_) { if (state.status === 'downloading') set({ status: 'available', percent: 0 }); }
    finally { downloading = false; }
  }

  if (au) {
    au.on('download-progress', (p) => {
      const percent = Math.floor(p.percent || 0);
      if (state.status === 'downloading' && percent !== state.percent) set({ percent });
    });
    au.on('update-downloaded', (info) => {
      releaseTag = info.tag || releaseTag;
      if (releaseTag) settings.set('updateRelease', { version: info.version, tag: releaseTag });
      set({ status: 'ready', version: info.version, percent: 100 });
    });
    au.on('error', (err) => log(err && err.message));
  }

  async function check(byUser = false) {
    if (!au || downloading || state.status === 'downloading' || state.status === 'ready') return;
    if (checking) {
      if (byUser && !manual) { manual = true; set({ status: 'checking' }); }
      return;
    }
    checking = true;
    manual = byUser;
    if (byUser) set({ status: 'checking' });
    try {
      const result = await au.checkForUpdates();
      if (downloading || state.status === 'ready') return;
      if (result?.isUpdateAvailable) {
        const info = result.updateInfo;
        releaseTag = info.tag || null;
        set({ status: 'available', version: info.version, percent: 0 });
        if (settings.get('autoUpdate')) download();
      } else {
        releaseTag = null;
        const status = manual ? (result ? 'latest' : 'unsupported') : state.status === 'available' ? 'idle' : state.status;
        if (status !== state.status || state.version !== null) set({ status, version: null, percent: 0 });
      }
    } catch (_) {
      if (downloading || state.status === 'ready') return;
      // Background failures never show an error or bring back an old update offer.
      releaseTag = null;
      if (manual || state.status === 'available') set({ status: manual ? 'offline' : 'idle', version: null, percent: 0 });
    } finally {
      checking = false;
      manual = false;
    }
  }

  function setAutoInstall(enabled) {
    if (!au) return;
    au.autoInstallOnAppQuit = !!enabled;
    // NSIS skips registering its quit handler if auto-install was off when the download finished.
    if (enabled && state.status === 'ready') au.addQuitHandler?.();
  }

  function releaseUrl(version) {
    const saved = settings.get('updateRelease');
    const tag = (version === state.version && releaseTag) || (version === saved?.version && saved?.tag) || `v${version}`;
    return `${RELEASES}/tag/${encodeURIComponent(tag)}`;
  }

  // what clicking the update item / the gift does; quit(fn) plays the goodbye and then calls fn
  function apply(quit) {
    if (state.status === 'ready' && au) { quit(() => au.quitAndInstall(true, true)); return; }
    if (state.status === 'available') {
      if (state.portable) shell.openExternal(releaseUrl(state.version)).catch(() => {});
      else download();
    }
  }

  function start() {
    if (!au) return;
    setTimeout(() => check(false), testing ? 1500 : FIRST_CHECK_MS);
    setInterval(() => check(false), CHECK_EVERY_MS);
  }

  return { state, start, check, apply, download, setAutoInstall, releaseUrl };
}

// "1.2.10" > "1.2.9"
function newer(a, b) {
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) { if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0); }
  return false;
}

module.exports = { createUpdater, newer };
