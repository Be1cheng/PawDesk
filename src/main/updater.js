/*
 * PawDesk - quiet updates from GitHub Releases
 * Copyright (C) 2026 Be1cheng
 * SPDX-License-Identifier: GPL-3.0-only
 *
 * Automatic checks are opt-in. Installed copies can download quietly and install on quit.
 * Portable copies offer the release page. Manual checks are available without opting in.
 */
const { app, shell } = require('electron');
const { existsSync } = require('fs');
const path = require('path');

const RELEASES = 'https://github.com/Be1cheng/PawDesk/releases';
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

function createUpdater({ settings, onChange, log = () => {} }) {
  const state = {
    status: 'idle', // idle | checking | latest | offline | available | downloading | ready | unsupported
    version: null, percent: 0, current: app.getVersion(),
    portable: !!process.env.PORTABLE_EXECUTABLE_DIR, // set by the portable launcher
  };
  const automatic = () => settings.get('checkUpdates') === true;
  let checkTimer = null;
  let checkOnIdle = false;
  let checking = false;
  let manual = false;
  let downloading = false;
  let manualDownload = false;
  let releaseTag = null;
  let au = null;
  const testing = !app.isPackaged && !!process.env.PAWDESK_UPDATE_TEST &&
    existsSync(path.join(app.getAppPath(), 'dev-app-update.yml'));
  const hasConfig = app.isPackaged && existsSync(path.join(process.resourcesPath, 'app-update.yml'));
  if (hasConfig || (app.isPackaged && state.portable) || testing) {
    try {
      au = require('electron-updater').autoUpdater;
      au.autoDownload = false;
      au.autoInstallOnAppQuit = false;
      au.allowDowngrade = false;
      au.logger = null;
      if (testing) au.forceDevUpdateConfig = true;
      else if (!hasConfig) au.setFeedURL({ provider: 'github', owner: 'Be1cheng', repo: 'PawDesk', releaseType: 'release' });
    } catch (err) {
      log(err.message);
      au = null;
    }
  }
  state.supported = !!au;
  const set = (patch) => { Object.assign(state, patch); onChange({ ...state }); };
  const canRequest = () => automatic() || manual || manualDownload;

  function checkWhenIdle() {
    if (!checkOnIdle || checking || downloading) return;
    checkOnIdle = false;
    check();
  }

  async function download(byUser = false) {
    if (!au || downloading || state.portable || state.status !== 'available' || (!byUser && !automatic())) return;
    downloading = true;
    manualDownload = byUser;
    set({ status: 'downloading', percent: 0 });
    try { await au.downloadUpdate(); }
    catch (_) { if (state.status === 'downloading') set({ status: 'available', percent: 0 }); }
    finally {
      downloading = false;
      manualDownload = false;
      checkWhenIdle();
    }
  }

  if (au) {
    // The updater uses its own session. Block follow-up requests from work interrupted by opt-out.
    au.netSession.webRequest.onBeforeRequest((_details, callback) => callback({ cancel: !canRequest() }));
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
    if (!byUser && !automatic()) return;
    if (!au) {
      if (byUser) set({ status: 'unsupported' });
      return;
    }
    if (downloading) return;
    if (checking) {
      if (byUser && !manual) {
        manual = true;
        if (state.status !== 'ready') set({ status: 'checking' });
      }
      return;
    }
    checking = true;
    manual = byUser;
    if (byUser && state.status !== 'ready') set({ status: 'checking' });
    try {
      const result = await au.checkForUpdates();
      if (downloading || state.status === 'ready') return;
      if (result?.isUpdateAvailable) {
        const info = result.updateInfo;
        releaseTag = info.tag || null;
        set({ status: 'available', version: info.version, percent: 0 });
        if (automatic()) download();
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
      checkWhenIdle();
    }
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
      else download(true);
    }
  }

  function start() {
    if (!au || !automatic() || checkTimer !== null) return;
    au.autoInstallOnAppQuit = !state.portable;
    // NSIS skips registering its quit handler if auto-install was off when the download finished.
    if (au.autoInstallOnAppQuit && state.status === 'ready') au.addQuitHandler?.();
    checkTimer = setInterval(check, CHECK_EVERY_MS);
    checkOnIdle = true;
    checkWhenIdle();
  }

  function stop() {
    if (checkTimer !== null) clearInterval(checkTimer);
    checkTimer = null;
    checkOnIdle = false;
    if (!au) return;
    au.autoInstallOnAppQuit = false;
    if (!manual && !manualDownload && (checking || downloading)) {
      au.netSession.closeAllConnections().catch((err) => log(err.message));
    }
  }

  return { state, start, stop, check, apply, releaseUrl };
}

// "1.2.10" > "1.2.9"
function newer(a, b) {
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) { if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0); }
  return false;
}

module.exports = { createUpdater, newer };
