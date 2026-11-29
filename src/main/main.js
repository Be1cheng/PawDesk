/*
 * PawDesk - main process
 * Copyright (C) 2026 Be1cheng
 * SPDX-License-Identifier: GPL-3.0-only
 */
const { app, BrowserWindow, Tray, Menu, ipcMain, screen, globalShortcut, nativeImage, dialog, shell, powerMonitor, session } = require('electron');
const { existsSync, realpathSync, statSync } = require('fs');
const path = require('path');
const { pathToFileURL } = require('node:url');
const { createInputBackend, inputNow } = require('./input-backend');
const { createInputPrivacy } = require('./input-privacy');
const { systemDll } = process.platform === 'win32' ? require('./rawinput-control') : {};
const { keyNames, LEFT_CTRL, RIGHT_CTRL } = require('./input-keys');
const { JsonStore, Stats, DEFAULT_SETTINGS, MIN_SCALE, MAX_SCALE, normalizeSettings, normalizeOpacity, normalizePeekStyle } = require('./store');
const { createUpdater, newer } = require('./updater');
const I18N = require('../shared/i18n');

const APP_ID = 'io.github.be1cheng.pawdesk';
const MAC = process.platform === 'darwin';
const PET_TOP_LEVEL = MAC ? 'floating' : 'screen-saver';
const BASE_W = 420;
const BASE_H = 396;
const MENU_W = 276;
const MENU_H = 900;
const TRAY_W = 204;
const SETUP_W = 340;
const MAC_INSTALL_GUIDE = 'https://github.com/Be1cheng/PawDesk/blob/main/docs/INSTALL_MAC.md';
const MENU_TOGGLES = [
  'showKeycaps', 'showMouse', 'popMode', 'soundMeow', 'soundKeys',
  'reminders', 'alwaysOnTop', 'paused', 'checkUpdates',
];
const DEV = !app.isPackaged && process.argv.includes('--dev');
const FADE_TEST = !app.isPackaged && process.env.PAWDESK_FADE_TEST === '1';

const debugSwitches = ['remote-debugging-port', 'remote-debugging-pipe', 'remote-debugging-address',
  'remote-debugging-socket-name', 'inspect', 'inspect-brk', 'inspect-port', 'inspect-wait', 'js-flags',
  'inspect-publish-uid', 'debug', 'debug-brk', 'debug-port', 'auto-open-devtools-for-tabs', 'wait-for-debugger',
  'renderer-startup-dialog', 'gpu-startup-dialog', 'utility-startup-dialog', 'wait-for-debugger-children',
  'renderer-cmd-prefix', 'utility-cmd-prefix', 'gpu-launcher', 'remote-allow-origins'];
function debugArgument(arg) {
  const name = /^[-/]{1,2}([^=]+)/.exec(arg)?.[1].toLowerCase();
  return name && (name.startsWith('inspect') || name.startsWith('remote-debugging') || debugSwitches.includes(name));
}
if (app.isPackaged && (debugSwitches.some(name => app.commandLine.hasSwitch(name)) || process.argv.some(debugArgument))) {
  app.exit(1);
  return;
}

for (const name of ['disable-background-networking', 'disable-component-update', 'disable-http-cache']) {
  app.commandLine.appendSwitch(name);
}
const disabledFeatures = app.commandLine.getSwitchValue('disable-features').split(',').filter(Boolean);
disabledFeatures.push('CalculateNativeWinOcclusion', 'MediaRouter', 'OptimizationHints', 'Translate',
  'AutofillServerCommunication', 'HardwareMediaKeyHandling');
app.commandLine.appendSwitch('disable-features', [...new Set(disabledFeatures)].join(','));
Menu.setApplicationMenu(null);

// developer aid: PAWDESK_PROFILE=<dir> runs from source with its own settings, next to an installed copy
if (!app.isPackaged && process.env.PAWDESK_PROFILE) app.setPath('userData', process.env.PAWDESK_PROFILE);
if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }
if (process.platform === 'win32') app.setAppUserModelId(APP_ID);

let win = null;
let winBounds = null;
let statsWin = null;
let menuWin = null;
let menuOpen = false;
let menuOpenedAt = 0;
let menuDestroyTimer = null;
let tray = null;
let trayWin = null;
let setupWin = null;
let trayOpenedAt = 0;
let trayDestroyTimer = null;
let trayAnchor = null;
let autoStart;
let visibilityShortcutRegistered = false;
let appIcon;
let settings;
let stats;
let inputBackend = null;
let privacyReady = false;
let hookFailed = false;
let hookHintShown = false;
let inputElevated = false;
let ignoring = null;
let drag = null;
let cursorTimer = null;
let lastCursor = null;
let lastScreenCursor = null;
let lastCursorMove = 0;
let lastCursorActivity = 0;
let lastKeyboardActivity = 0;
let nextCtrlCheck = 0;
let fadeTestStart = null;
let opacityPreview = null;
const held = new Map(); // keycode -> time of the last keydown (repeat filter; a lost key-up heals itself)
const ctrlKeys = new Set();
const mouseButtons = new Set();
const powerBlocks = new Set(); // resume can arrive while the screen is still locked

// reminder bookkeeping
let lastKeyAt = 0;
let typingSince = 0;
let lastWaterAt = Date.now();
let lastRestAt = 0;
let updater = null;     // quiet GitHub updates (src/main/updater.js)
let lastUpdate = null;
let giftRight = false;
let balloonUrl = null;  // page a click on the current tray balloon opens
let quitting = false;   // includes the goodbye animation
let quitStarted = false; // Electron has started closing windows
let updatingNow = false; // quitting to install an update

const S = () => I18N.t(settings.get('lang'));
const send = (ch, data) => { if (win && !win.isDestroyed()) win.webContents.send(ch, data); };
const inputPrivacy = createInputPrivacy(on => {
  if (on) clearCtrl(); // release a previously published modifier before masking
  if (privacyReady) send('private-input', { on });
}, !app.isPackaged && process.env.PAWDESK_PRIVACY_LOG === '1'
  ? (reason, trigger, ms) => console.log('[privacy]', trigger, reason, ms + ' ms') : null,
  () => (process.platform === 'darwin' ? !quitting && !powerBlocks.size : hookRunning) &&
    win?.isVisible() && !settings.get('paused'));

/* ---------------------------------------------------------------- window */

function sizeFor(scale) {
  return { width: Math.round(BASE_W * scale), height: Math.round(BASE_H * scale) };
}

function clampToScreen(b, display = screen.getDisplayMatching(b)) {
  const d = display.workArea;
  // allow the transparent margin to go slightly off-screen, but keep the cat reachable
  const mx = b.width * 0.25;
  const x = Math.min(Math.max(b.x, d.x - mx), d.x + d.width - b.width + mx);
  const minY = d.y - b.height * 0.3;
  const maxY = d.y + d.height - b.height * 0.985; // the keyboard stays above the taskbar
  // On short displays, keep the head reachable when the full cat cannot fit.
  const y = minY > maxY ? Math.max(d.y - b.height * 0.15, d.y + d.height - b.height) : Math.min(Math.max(b.y, minY), maxY);
  return { ...b, x: Math.round(x), y: Math.round(y) };
}

function defaultPos(size) {
  const wa = screen.getPrimaryDisplay().workArea;
  return { x: wa.x + wa.width - size.width - 24, y: wa.y + wa.height - size.height };
}

function cacheWindowBounds() {
  if (win) winBounds = win.getBounds();
}

function reclampWindow() {
  cacheWindowBounds();
  if (win) setWindowBounds(clampToScreen(winBounds));
}

function setWindowBounds(bounds) {
  const b = winBounds;
  if (b.x !== bounds.x || b.y !== bounds.y || b.width !== bounds.width || b.height !== bounds.height) {
    win.setBounds(bounds);
    cacheWindowBounds();
  }
  if (!drag) syncGiftPosition();
}

const localPages = new WeakMap();
function loadPage(panel, name) {
  const file = path.join(__dirname, '..', 'renderer', name);
  localPages.set(panel.webContents, pathToFileURL(file).href);
  return panel.loadFile(file);
}

function createWindow() {
  const size = sizeFor(settings.get('scale'));
  let pos = { x: settings.get('x'), y: settings.get('y') };
  if (pos.x == null || pos.y == null) pos = defaultPos(size);
  const bounds = clampToScreen({ ...pos, ...size });

  win = new BrowserWindow({
    ...bounds,
    transparent: true,
    backgroundColor: '#00000000',
    frame: false,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    hasShadow: false,
    skipTaskbar: true,
    focusable: false, // clicking the cat never steals focus from what you're typing in
    alwaysOnTop: settings.get('alwaysOnTop'),
    show: false,
    title: 'PawDesk',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: DEV,
      backgroundThrottling: false,
      spellcheck: false,
      autoplayPolicy: 'no-user-gesture-required',
    },
  });
  cacheWindowBounds();
  win.on('move', cacheWindowBounds);
  win.on('resize', cacheWindowBounds);
  if (settings.get('alwaysOnTop')) win.setAlwaysOnTop(true, PET_TOP_LEVEL);
  if (MAC && app.isPackaged) {
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
  } else {
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  }
  setIgnore(true);
  win.webContents.on('did-start-loading', () => { privacyReady = false; });
  loadPage(win, 'index.html');
  win.webContents.on('did-finish-load', () => {
    privacyReady = true;
    pushSettings();
    if (inputPrivacy.on) send('private-input', { on: true });
    send('hook-active', hookRunning);
    syncPopup();
    syncGiftPosition(true);
    if (settings.get('visible') !== false) { win.showInactive(); startCursorPoll(); setTimeout(greet, 1200); }
    else send('visible', false); // started hidden (tray only): the renderer idles
  });
  win.on('closed', () => { stopCursorPoll(); win = null; winBounds = null; });
  win.on('hide', () => { clearCtrl(); stopCursorPoll(); closeMenu(); });
  win.on('show', clearCtrl);
  if (DEV && process.argv.includes('--devtools')) win.webContents.openDevTools({ mode: 'detach' });

  // developer aid: PAWDESK_DEMO=1 plays a scripted sequence of synthetic events (for visual testing)
  if (!app.isPackaged && process.env.PAWDESK_DEMO === 'mouse') { // mouse-only demo: move around, click left and right
    for (let i = 0; i < 120; i++) setTimeout(() => send('cursor', { x: 120 + Math.sin(i / 9) * 80, y: 180 + Math.cos(i / 7) * 40 }), 2500 + i * 30);
    [3600, 4300, 5000].forEach((at, k) => setTimeout(() => send('input', { t: 'md', b: k === 1 ? 2 : 1 }), at));
    for (let i = 0; i < 26; i++) setTimeout(() => send('input', { t: 'wh', r: i < 16 ? 1 : -1 }), 5600 + i * 100 + (i >= 16 ? 400 : 0));
  } else if (!app.isPackaged && process.env.PAWDESK_DEMO) {
    const kd = (name, at) => { setTimeout(() => send('input', { t: 'kd', name, kpm: 120 }), at); setTimeout(() => send('input', { t: 'ku', name }), at + 70); };
    const base = 2500;
    'HELLOWORLD'.split('').forEach((k, i) => kd(k, base + i * 150));
    setTimeout(() => act('soul'), base + 3000);
    setTimeout(() => act('hiss'), base + 7000);
    setTimeout(() => send('feed'), base + 9500);
    setTimeout(() => act('wiggle'), base + 12500);
    setTimeout(() => act('water'), base + 15500);
    if (process.env.PAWDESK_SKIN) setTimeout(() => { settings.set('skin', process.env.PAWDESK_SKIN); pushSettings(); }, 100);
    if (process.env.PAWDESK_KB) setTimeout(() => { settings.set('kbTheme', process.env.PAWDESK_KB); pushSettings(); }, 100);
    // mouse activity in the demo: wiggle the cursor sample + a click, so the paw goes to the mouse
    for (let i = 0; i < 20; i++) setTimeout(() => send('cursor', { x: 60 + i * 3, y: 200 + (i % 5) * 4 }), base + 4200 + i * 40);
    setTimeout(() => send('input', { t: 'md', b: 1 }), base + 4700);
    if (process.env.PAWDESK_STATS) setTimeout(openStats, base);
    if (process.env.PAWDESK_MENU_SNAP) {
      setTimeout(() => openMenu(), base + 1000);
      setTimeout(async () => { if (menuWin) require('fs').writeFileSync(process.env.PAWDESK_MENU_SNAP, (await menuWin.webContents.capturePage()).toPNG()); }, base + 2500);
    }
    if (process.env.PAWDESK_TRAY_SNAP) {
      setTimeout(() => openTrayMenu(), base + 1000);
      setTimeout(async () => { if (trayWin) require('fs').writeFileSync(process.env.PAWDESK_TRAY_SNAP, (await trayWin.webContents.capturePage()).toPNG()); }, base + 2500);
    }
  }
  // developer aid: PAWDESK_SNAP=<dir> saves a few frames of the pet window for visual checks
  if (!app.isPackaged && process.env.PAWDESK_SNAP) {
    const fs = require('fs');
    let n = 0;
    const iv = setInterval(async () => {
      if (!win || n >= Number(process.env.PAWDESK_SNAP_N || 40)) return clearInterval(iv);
      let img;
      try { img = await win.webContents.capturePage(); } catch (_) { return; } // a GPU hiccup: take the next frame instead
      fs.writeFileSync(path.join(process.env.PAWDESK_SNAP, `snap${String(n++).padStart(2, '0')}.png`), img.toPNG());
      if (statsWin && n === 6) fs.writeFileSync(path.join(process.env.PAWDESK_SNAP, 'stats.png'), (await statsWin.webContents.capturePage()).toPNG());
      if (n === 3 && process.argv.includes('--test-scale')) setScale(1.6);
    }, Number(process.env.PAWDESK_SNAP_MS || 700));
  }
}

function setIgnore(ignore, propActive = false) {
  if (!win) return;
  const lock = settings.get('lockThrough') && !propActive;
  const v = lock ? true : drag ? false : ignore; // never go click-through in the middle of a drag
  if (v === ignoring) return;
  ignoring = v;
  // No forwarding: Electron forwards with a low-level mouse hook that sits in every mouse move of the
  // system. Hover is decided from the polled cursor instead (pollCursor -> renderer 'cursor').
  win.setIgnoreMouseEvents(v, { forward: false });
}

function rearmPetWindow() {
  // Windows can drop click-through forwarding and the topmost level after hide/show or sleep.
  ignoring = null; setIgnore(true);
  if (settings.get('alwaysOnTop')) win.setAlwaysOnTop(true, PET_TOP_LEVEL);
}

function setScale(next, preview = false) {
  const s = Math.min(MAX_SCALE, Math.max(MIN_SCALE, Math.round(next * 100) / 100));
  const changed = s !== settings.get('scale');
  if (changed) {
    settings.set('scale', s);
    if (win) {
      const b = winBounds, size = sizeFor(s);
      // keep the bottom-center (where the cat sits) fixed while resizing
      const nb = { x: Math.round(b.x + b.width / 2 - size.width / 2), y: b.y + b.height - size.height, ...size };
      setWindowBounds(clampToScreen(nb));
      if (drag) drag.win = { ...drag.win, width: size.width, height: size.height };
      savePos();
    }
    pushSettings();
  }
}

function savePos() {
  if (!winBounds) return;
  settings.data.x = winBounds.x; settings.data.y = winBounds.y; settings.save();
}

function toggleVisible(force) {
  if (!win) return;
  const v = typeof force === 'boolean' ? force : !win.isVisible();
  clearCtrl();
  if (drag) { const moved = drag.moved; drag = null; if (moved) send('held', false); } // a drag can't survive a hide
  if (v) {
    win.showInactive();
    rearmPetWindow();
    win.moveTop();
    syncGiftPosition();
  } else {
    win.hide();
    if (!settings.get('hideHintShown') && tray && process.platform === 'win32') { // tell people where the cat went
      settings.set('hideHintShown', true);
      showTrayBalloon(visibilityShortcutRegistered ? S().hiddenHint : S().hiddenTrayHint);
    }
  }
  settings.set('visible', v);
  syncHook();
  send('visible', v);
  if (v) startCursorPoll();
  rebuildMenus();
}

function stopCursorPoll() {
  clearTimeout(cursorTimer); cursorTimer = null;
}

function startCursorPoll() {
  stopCursorPoll();
  lastCursor = null; // refresh hover after showing
  lastScreenCursor = null;
  if (process.platform === 'darwin') inputPrivacy.proactive('show');
  pollCursor();
}

// Drive the usual cursor channel for frame captures, without moving the system pointer.
function fadeTestCursor(now) {
  if (fadeTestStart === -Infinity) return null;
  if (fadeTestStart === null) {
    fadeTestStart = now;
    if (settings.get('hoverFade') === 'off') pushSettings({ hoverFade: 'fade' });
  }
  const elapsed = now - fadeTestStart;
  const restEnd = 5300, readEnd = restEnd + 1800, strokeStart = readEnd + 120, strokeEnd = strokeStart + 3200;
  const leaveEnd = strokeEnd + 300;
  if (elapsed >= leaveEnd + 1000) {
    fadeTestStart = -Infinity;
    pushSettings({ hoverFade: settings.get('hoverFade') });
    return null;
  }
  const chestX = BASE_W / 2 + 6, chestY = BASE_H * 0.63, headY = BASE_H * 0.38;
  if (elapsed < restEnd) {
    const enter = Math.min(1, Math.max(0, (elapsed - 2500) / 300));
    return { x: -24 + (chestX + 24) * enter, y: chestY };
  }
  if (elapsed < readEnd) {
    const line = (elapsed - restEnd) / (readEnd - restEnd);
    return { x: chestX + 28 * Math.sin(line * 2 * Math.PI), y: chestY };
  }
  const rise = Math.min(1, (elapsed - readEnd) / (strokeStart - readEnd));
  const stroke = Math.max(0, Math.min(elapsed, strokeEnd) - strokeStart);
  const period = 560 * winBounds.width / BASE_W; // keep the head rub at the same screen speed at every size
  const x = chestX + 42 * Math.sin(stroke * 2 * Math.PI / period);
  const leave = Math.min(1, Math.max(0, (elapsed - strokeEnd) / (leaveEnd - strokeEnd)));
  return { x: x - (x + 120) * leave, y: chestY + (headY - chestY) * rise };
}

function pollCursor() {
  cursorTimer = null;
  if (!win?.isVisible() || powerBlocks.size) return;
  const p = screen.getCursorScreenPoint();
  const now = performance.now();
  if (ctrlKeys.size && now >= nextCtrlCheck) {
    nextCtrlCheck = now + 100;
    if (inputBackend && !inputBackend.ctrlIsDown()) clearCtrl();
  }
  if (p.x !== lastScreenCursor?.x || p.y !== lastScreenCursor?.y) {
    if (lastScreenCursor) lastCursorActivity = inputNow();
    lastScreenCursor = p;
    lastCursorMove = now;
  }
  const b = winBounds, scale = b.width / BASE_W;
  const fake = FADE_TEST && !drag && fadeTestCursor(now);
  const x = fake ? fake.x : (p.x - b.x) / scale, y = fake ? fake.y : (p.y - b.y) / scale;
  const moved = x !== lastCursor?.x || y !== lastCursor?.y;
  const inside = x >= 0 && x < BASE_W && y >= 0 && y < b.height / scale;
  // Some touchpads omit raw button edges. Sample only on approach/motion in the window,
  // or to finish a press we detected, before publishing the new hover position.
  const checkButton = inside && ignoring !== false && (moved || ctrlKeys.size || mouseButtons.has(1));
  const sampleLeft = !drag && (checkButton || pollCursor.leftHeld);
  if (process.platform === 'win32' && !fake && (sampleLeft || mouseButtons.size || drag)) {
    try {
      if (pollCursor.keyState === undefined) {
        const user = require('koffi').load(systemDll('user32.dll'));
        pollCursor.keyState = user.func('int16_t GetAsyncKeyState(int key)');
        pollCursor.metrics = user.func('int GetSystemMetrics(int index)');
      }
      if (pollCursor.keyState) {
        const swapped = pollCursor.metrics(23); // GetAsyncKeyState uses physical buttons
        if (sampleLeft || drag || mouseButtons.has(1)) {
          const down = pollCursor.keyState(swapped ? 2 : 1) < 0;
          if (sampleLeft) {
            if (down !== mouseButtons.has(1)) trackButton(1, down);
            pollCursor.leftHeld = down;
          } else if (!down) {
            trackButton(1, false);
            if (drag) endDrag();
          }
        }
        for (const button of mouseButtons) {
          if (button === 1) continue;
          const vk = button === 2 ? (swapped ? 1 : 2) : button + 1;
          if (pollCursor.keyState(vk) >= 0) trackButton(button, false);
        }
      }
    } catch (_) { pollCursor.keyState = false; pollCursor.leftHeld = false; }
  }
  const outsideHeld = !inside && mouseButtons.size > 0;
  if (drag) dragStep(p);
  if (moved || outsideHeld !== lastCursor?.outsideHeld) {
    lastCursor = { x, y, outsideHeld };
    send('cursor', lastCursor);
  }
  cursorTimer = setTimeout(pollCursor, fake || drag || now - lastCursorMove < 1000 ? 16 : 100);
}

/* ---------------------------------------------------------------- drag */

function dragStep(p) {
  if (!drag || !win) return;
  const dx = p.x - drag.start.x;
  const dy = p.y - drag.start.y;
  if (!drag.moved && Math.hypot(dx, dy) > 4) {
    drag.moved = true;
    send('held', true);
  }
  if (drag.moved) {
    const nx = Math.round(drag.win.x + dx);
    const ny = Math.round(drag.win.y + dy);
    setWindowBounds({ x: nx, y: ny, width: drag.win.width, height: drag.win.height });
  }
}

let lastDragEnd = { moved: false, at: 0 };
function endDrag() {
  // the hook's mouseup and the renderer's drag-end can both end the same drag: answer both the same way
  if (!drag) return Date.now() - lastDragEnd.at < 800 ? lastDragEnd.moved : false;
  const moved = drag.moved;
  drag = null;
  lastDragEnd = { moved, at: Date.now() };
  if (moved && win) {
    const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    setWindowBounds(clampToScreen(winBounds, display));
    savePos();
    send('held', false);
  }
  return moved;
}

/* ---------------------------------------------------------------- input hook */

function exePath() {
  const dir = process.env.PORTABLE_EXECUTABLE_DIR, file = process.env.PORTABLE_EXECUTABLE_FILE;
  if (!dir || !file || !path.isAbsolute(dir) || !path.isAbsolute(file) || path.extname(file).toLowerCase() !== '.exe') return process.execPath;
  try {
    const target = realpathSync(file);
    const relative = path.relative(realpathSync(dir), target);
    if (relative && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative) &&
        path.extname(target).toLowerCase() === '.exe' && statSync(target).isFile()) return target;
  } catch (_) { /* missing portable launcher */ }
  return process.execPath;
}
// a source run (npm start) is `electron.exe <project dir>`: the login item needs that argument too
const sourceLoginArgs = () => (app.isPackaged ? [] : [path.resolve(process.argv[1] || '.')]);
const loginArgs = () => [...sourceLoginArgs(), '--startup'];
function setAutoStart(openAtLogin) {
  if (MAC) {
    app.setLoginItemSettings({ openAtLogin });
    autoStart = app.getLoginItemSettings().openAtLogin;
    return;
  }
  app.setLoginItemSettings({ openAtLogin, path: exePath(), args: loginArgs() });
  autoStart = openAtLogin;
}

let hookRunning = false;
function clearCtrl() {
  // a released Ctrl must not keep later letters looking like a shortcut in stream mode
  for (const code of held.keys()) if (/^Ctrl(?:Right)?$/.test(keyNames[code] || '')) held.delete(code);
  if (!ctrlKeys.size) return;
  ctrlKeys.clear();
  if (settings.get('hoverFade') === 'peek') send('modifier', { ctrl: false });
}

function reconcileCtrl(e) {
  if (ctrlKeys.size && e.ctrlKey === false) clearCtrl();
}

function clearMouseButtons() {
  if (!mouseButtons.size) return;
  mouseButtons.clear();
  send('pointer-held', false);
}

let pressedPet = false;
function trackButton(button, down, event) {
  if (!Number.isInteger(button) || button < 1 || button > 5) return false;
  let check = false;
  if (process.platform === 'darwin') check = !down;
  else if (button === 1 && hookRunning && settings.get('privacyMode') === 'smart') {
    let overPet = !!drag;
    if (!overPet && winBounds && ignoring !== true) {
      const p = hookPoint(event), b = winBounds;
      overPet = p.x >= b.x && p.y >= b.y && p.x < b.x + b.width && p.y < b.y + b.height;
    }
    if (down) pressedPet = overPet;
    else check = !pressedPet && !overPet;
  }
  if (check) inputPrivacy.proactive('click'); else inputPrivacy.invalidate();
  const held = mouseButtons.size > 0;
  if (down) mouseButtons.add(button);
  else mouseButtons.delete(button);
  if (held !== !!mouseButtons.size) send('pointer-held', !!mouseButtons.size);
  return true;
}

function stopHook() {
  const stopped = inputBackend?.setWanted(false);
  inputPrivacy.reset();
  clearCtrl();
  clearMouseButtons();
  return stopped;
}

function resetInput() {
  inputPrivacy.reset();
  if (drag) endDrag();
  clearCtrl();
  clearMouseButtons();
  held.clear();
  lastCursor = null; // the renderer needs a fresh sample after clearing its cursor state
  send('input', { t: 'reset' });
}

function reportHookFailure(err) {
  if (hookFailed) return;
  console.error('[hook] global input hook unavailable:', err.message);
  hookFailed = true;
  if (!hookHintShown) {
    hookHintShown = true;
    showTrayBalloon(S().hookFailedHint);
  }
  rebuildMenus();
}

function syncHook() { // listen only while the pet is visible and not paused
  const want = !quitting && !powerBlocks.size && settings.get('visible') !== false && !settings.get('paused');
  if (want) {
    if (process.platform === 'darwin') inputPrivacy.proactive('resume');
    return inputBackend?.setWanted(true);
  }
  const wasRunning = hookRunning;
  const stopped = stopHook();
  held.clear();
  if (wasRunning) send('input', { t: 'ku', name: 'Hidden' }); // renderer: release everything
  return stopped;
}

function onHookState(state) {
  const running = state === 'running';
  const elevated = state === 'elevated';
  const trayChanged = inputElevated !== elevated || (running && hookFailed);
  inputElevated = elevated;
  if (hookRunning !== running) {
    hookRunning = running;
    send('hook-active', running);
  }
  if (elevated || state === 'retrying') resetInput();
  if (running) {
    hookFailed = false;
    showPeekHint();
  }
  if (trayChanged) rebuildMenus();
}

function trackCtrl(e, down) {
  const code = e.keycode;
  if ((!down && e.ctrlKey === false) || (code !== LEFT_CTRL && code !== RIGHT_CTRL)) {
    reconcileCtrl(e);
    return;
  }
  const ctrl = ctrlKeys.size > 0;
  if (down) {
    if (!menuOpen && !trayAnchor && !trayWin?.isVisible()) ctrlKeys.add(code);
  } else ctrlKeys.delete(code);
  if (ctrl !== !!ctrlKeys.size && settings.get('hoverFade') === 'peek') send('modifier', { ctrl: !!ctrlKeys.size });
}

let lastWheel = -Infinity;
// Letters, digits and symbols are what spell out text (and passwords). With the icon or meow keycap style
// they leave the main process as anonymous presses; a held Ctrl / Alt / Win shortcut is still shown.
const CHAR_KEY = /^(?:[A-Z0-9]|Numpad(?:\d|Decimal|Divide|Multiply|Add|Subtract)|Semicolon|Equal|Comma|Minus|Period|Slash|Backquote|BracketLeft|BracketRight|Backslash|Quote|IntlBackslash|IntlRo|IntlYen)$/;
// Ctrl / Win chords are shortcuts. Alt is not: AltGr (reported as Ctrl + right Alt) and Alt + numpad codes type text.
const SHORTCUT_MOD = /^(?:Ctrl|Meta)(?:Right)?$/;
const softDown = new Set();
function softMask(name) {
  if (settings.get('privacyMode') !== 'stream' || !CHAR_KEY.test(name)) return false;
  // A modifier counts only while it is really down: Windows repeats a held key, so a press or repeat within
  // the last 1.1 s proves it. A lost key-up can never turn later letters into a visible "shortcut".
  const tick = performance.now();
  let shortcut = false;
  for (const [code, at] of held) {
    if (tick - at >= 1100) continue;
    const mod = keyNames[code] || '';
    if (/^Alt(?:Right)?$/.test(mod)) return true; // AltGr or Alt codes: text, keep it hidden
    if (SHORTCUT_MOD.test(mod)) shortcut = true;
  }
  return !shortcut;
}

const inputHandlers = {
  kd(e) {
    const name = keyNames[e.keycode] || 'Unknown';
    const mask = inputPrivacy.key(e.keycode, name, true, held.has(e.keycode));
    if (!mask) trackCtrl(e, true);
    const now = Date.now();
    // Filter auto-repeat and let a key recover if its key-up was lost.
    const prev = held.get(e.keycode);
    const tick = performance.now();
    held.set(e.keycode, tick);
    if (prev !== undefined && tick - prev < 1100) return;
    if (now - lastKeyAt > 5 * 60 * 1000) typingSince = now;
    lastKeyAt = now;
    const soft = !mask && softMask(name);
    if (soft) softDown.add(e.keycode);
    const packet = { t: 'kd', name: mask || soft ? 'Hidden' : name };
    if (soft) packet.soft = true;
    if (mask !== 'private') { packet.kpm = stats.key(now); packet.day = stats.data.days[stats.todayKey].keys; packet.dayId = stats.todayKey; } // a count only, for the quiet milestones
    if (mask === 'pending') packet.pending = true;
    send('input', packet);
  },
  ku(e) {
    const name = keyNames[e.keycode] || 'Unknown';
    const mask = inputPrivacy.key(e.keycode, name, false, held.has(e.keycode));
    if (!mask) trackCtrl(e, false);
    held.delete(e.keycode);
    const soft = softDown.delete(e.keycode);
    const packet = { t: 'ku', name: mask || soft ? 'Hidden' : name };
    if (soft) packet.soft = true;
    if (mask === 'pending') packet.pending = true;
    send('input', packet);
  },
  md(e) {
    const tracked = trackButton(e.button, true, e);
    reconcileCtrl(e);
    if (!tracked) return;
    closePopupsOnClick(e);
    stats.click();
    send('input', { t: 'md', b: e.button });
  },
  mu(e) {
    reconcileCtrl(e);
    trackButton(e.button, false, e);
    if (drag && e.button === 1) endDrag();
  },
  mm: reconcileCtrl,
  wh(e) {
    reconcileCtrl(e);
    if (!e.rotation) return;
    const now = performance.now();
    if (now - lastWheel < 100) return;
    lastWheel = now;
    send('input', { t: 'wh', r: e.rotation });
  },
};

function recentSystemInput(lastPacket, now) {
  const recent = at => at - lastPacket > 500 && now - at < 5000;
  if (recent(lastKeyboardActivity)) return 'keyboard';
  if (recent(lastCursorActivity)) return 'cursor';
  return null;
}

function startHook() {
  const log = !app.isPackaged && process.env.PAWDESK_INPUT_LOG === '1' ? line => console.log('[input]', line) : null;
  inputBackend = createInputBackend({
    log, allowProbe: !app.isPackaged,
    recentActivity: recentSystemInput,
    onInput: (type, event) => inputHandlers[type](event),
    onState: onHookState,
    onFailure: reportHookFailure,
  });
  syncHook();
}

function suspendInput(reason) {
  powerBlocks.add(reason);
  stopCursorPoll();
  stopHook();
  resetInput();
}

function resumeInput(reason) {
  powerBlocks.delete(reason);
  if (powerBlocks.size || !win?.isVisible()) return;
  syncHook();
  rearmPetWindow();
  startCursorPoll();
}

/* ---------------------------------------------------------------- talk */

// the pet never shows text: main only asks it to *act*
function act(kind) { send('act', kind); }

function greet() { act('greet'); }

function quitWithGoodbye() {
  if (quitting) return;
  quitting = true;
  if (!win || !win.isVisible()) { app.quit(); return; }
  act('bye');
  setTimeout(() => app.quit(), 1600);
}

function reminderTick() {
  if (!settings.get('reminders') || !win || !win.isVisible()) return;
  const now = Date.now();
  const active = now - lastKeyAt < 5 * 60 * 1000;
  if (!active) { lastWaterAt = Math.max(lastWaterAt, now - settings.get('waterMinutes') * 60000 + 60000); return; }
  if (typingSince && now - typingSince >= settings.get('restMinutes') * 60000 && now - lastRestAt > settings.get('restMinutes') * 60000) {
    lastRestAt = now; typingSince = now;
    act('rest');
    return;
  }
  if (now - lastWaterAt >= settings.get('waterMinutes') * 60000) {
    lastWaterAt = now;
    act('water');
  }
}

/* ---------------------------------------------------------------- menus */

function pickSettings(keys) {
  return Object.fromEntries(keys.map(key => [key, settings.get(key)]));
}

function petSettings() {
  return { ...pickSettings(['hoverFade', 'peekStyle', 'skin', 'kbTheme', 'showKeycaps', 'paused',
    'showMouse', 'popMode', 'soundMeow', 'soundKeys', 'keySound', 'volume', 'lockThrough', 'lang']), opacity: opacityPreview ?? settings.get('opacity'),
    dayKeys: stats ? stats.today().keys : 0,
    dayId: stats ? stats.todayKey : null,
    privacy: false, keycapStyle: settings.get('privacyMode') === 'stream' ? settings.get('streamStyle') : 'keys' };
}

function pushSettings(data = petSettings()) {
  send('settings', data);
}

function setOpacity(value, preview) {
  if (!Number.isFinite(value)) return;
  const opacity = normalizeOpacity(value);
  const previous = opacityPreview ?? settings.get('opacity');
  opacityPreview = preview ? opacity : null;
  if (!preview && opacity !== settings.get('opacity')) settings.set('opacity', opacity);
  if (opacity !== previous) pushSettings({ opacity });
}

function showPeekHint() {
  if (settings.get('hoverFade') !== 'peek' || !hookRunning || settings.get('peekHintShown') || !tray || process.platform !== 'win32') return;
  settings.set('peekHintShown', true);
  showTrayBalloon(S().peekHint);
}

function setHoverFade(mode) {
  if (mode !== 'off' && mode !== 'fade' && mode !== 'peek') return;
  if (settings.get('hoverFade') === mode) return;
  clearCtrl();
  settings.set('hoverFade', mode);
  if (mode !== 'off') settings.set('lastHoverFade', mode);
  showPeekHint();
  pushSettings({ hoverFade: mode });
  rebuildMenus();
}

function toggleSetting(key) {
  settings.set(key, !settings.get(key));
  if (key === 'alwaysOnTop' && win) win.setAlwaysOnTop(settings.get(key), PET_TOP_LEVEL);
  if (key === 'lockThrough') {
    ignoring = null; setIgnore(true);
    if (settings.get(key) && !settings.get('lockHintShown') && tray && process.platform === 'win32') {
      settings.set('lockHintShown', true);
      showTrayBalloon(S().lockHint);
    }
  }
  if (key === 'checkUpdates' && updater) {
    if (settings.get(key)) updater.start();
    else updater.stop();
  }
  pushSettings();
  rebuildMenus();
}

function rebuildMenus() {
  if (!tray) return;
  const t = stats.today(), s = S();
  const lines = [s.appName];
  if (MAC && visibilityShortcutRegistered) lines.push(`${win?.isVisible() ? s.trayHide : s.trayShow} · ⌘⌥P`);
  if (inputElevated) lines.push(s.trayInputElevated);
  lines.push(s.todayLine(t.keys, t.clicks));
  if (settings.get('paused')) lines.push(s.trayPaused);
  if (settings.get('lockThrough')) lines.push(s.trayLock);
  if (hookFailed) lines.push(s.trayHookUnavailable);
  const up = updater?.state;
  if (up?.status === 'ready') lines.push(settings.get('checkUpdates') ? s.updateReadyTip(up.version) : s.updateReadyManualTip(up.version));
  tray.setToolTip(lines.join('\n'));
  if (trayWin && !trayWin.isDestroyed() && trayWin.isVisible()) trayWin.webContents.send('tray-open', trayState());
}

function showTrayBalloon(content, url = null) {
  if (!tray || process.platform !== 'win32') return;
  balloonUrl = url; // clicking the balloon opens this page (only the "updated" note has one)
  try { tray.displayBalloon({ title: S().appName, content, iconType: 'info' }); } catch (_) { balloonUrl = null; }
}

function showAbout() {
  dialog.showMessageBox({
    type: 'info', title: S().about, message: 'PawDesk v' + app.getVersion(), detail: S().aboutText,
    buttons: ['OK', 'GitHub'], icon: iconImage(),
  }).then((r) => { if (r.response === 1) shell.openExternal('https://github.com/Be1cheng/PawDesk').catch(() => {}); });
}

async function offerMoveToApplications() {
  if (!app.isPackaged || app.isInApplicationsFolder()) return false;
  const version = app.getVersion();
  if (settings.get('moveToApplicationsVersion') === version) return false;
  settings.set('moveToApplicationsVersion', version);

  const s = S();
  const { response } = await dialog.showMessageBox({
    type: 'question', message: s.moveToApplicationsTitle, detail: s.moveToApplicationsDetail,
    buttons: [s.moveToApplicationsMove, s.moveToApplicationsLater], defaultId: 0, cancelId: 1,
  });
  if (response !== 0 || quitting) return false;
  await settings.pendingWrite;
  try { return app.moveToApplicationsFolder(); }
  catch (err) { console.error('[applications]', err.message); return false; }
}

function iconImage() {
  return appIcon ??= nativeImage.createFromPath(path.join(__dirname, '..', '..', 'assets', 'icon.png'));
}

function createTray() {
  // tray.png is 16px with @1.5x / @2x siblings, so the icon stays crisp on high-DPI screens
  const dir = path.join(__dirname, '..', '..', 'assets');
  let small = nativeImage.createFromPath(path.join(dir, MAC ? 'trayTemplate.png' : 'tray.png'));
  if (MAC && small.isEmpty()) small = nativeImage.createFromPath(path.join(dir, 'tray.png'));
  const img = small.isEmpty() ? iconImage().resize({ width: 16, height: 16, quality: 'best' }) : small;
  if (MAC) img.setTemplateImage(true);
  tray = new Tray(img);
  if (MAC) tray.on('click', openTrayMenu);
  else tray.on('click', () => { closeTrayMenu(); toggleVisible(); });
  tray.on('right-click', openTrayMenu);
  tray.on('balloon-closed', () => { balloonUrl = null; });
  tray.on('balloon-click', () => {
    const url = balloonUrl;
    balloonUrl = null;
    if (url?.startsWith('https://github.com/Be1cheng/PawDesk/')) shell.openExternal(url).catch(() => {});
  });
  rebuildMenus();
}

/* ---------------------------------------------------------------- updates */

function syncGiftPosition(force = false) {
  const state = updater?.state;
  if (!state || !winBounds || (!force && state.status !== 'ready')) return;
  const { x, width } = winBounds;
  const right = x + 60 * width / BASE_W < screen.getDisplayMatching(winBounds).workArea.x;
  if (!force && right === giftRight) return;
  giftRight = right;
  send('update', { ...state, giftRight });
}

function onUpdateChange(state) {
  const previous = lastUpdate;
  lastUpdate = state;
  if ((state.status === 'ready') !== (previous?.status === 'ready')) syncGiftPosition(true);
  if (menuOpen && menuWin && !menuWin.isDestroyed()) menuWin.webContents.send('menu-update', state);
  if (state.status !== previous?.status || state.version !== previous?.version) rebuildMenus();
}

function quitForUpdate(install) {
  if (quitting) return;
  quitting = true;
  // save everything now and skip the save on quit: the installer restarts the new version right away,
  // and a late write from this old process must not overwrite what the new one stores
  const go = async () => {
    if (quitStarted) return;
    clearTimeout(settings.timer); settings.timer = null;
    clearTimeout(stats.timer); stats.timer = null;
    await syncHook();
    while (settings.pendingWrite || stats.pendingWrite) {
      await Promise.allSettled([settings.pendingWrite, stats.pendingWrite]);
    }
    if (quitStarted) return;
    settings.save(true); stats.save(true);
    updatingNow = true;
    try { install(); } catch (err) { console.error('[update]', err.message); }
    setTimeout(() => {
      if (quitStarted) return;
      updatingNow = false;
      quitting = false;
      syncHook();
    }, 1000);
  };
  if (!win || !win.isVisible()) { go(); return; }
  act('bye');
  setTimeout(go, 1600);
}

function announceUpdated() { // one quiet note after the app updated itself; clicking it shows what's new
  const last = settings.get('lastVersion'), now = app.getVersion();
  // electron-updater relaunches with --updated after installing; otherwise (installed on quit) compare versions
  const updated = process.argv.includes('--updated') || (last && newer(now, last));
  if (updated) showTrayBalloon(S().updatedHint(now), updater.releaseUrl(now));
  if (last !== now || updated) settings.set('lastVersion', now); // always written after an update, so the note shows once
}

function openStats() {
  if (statsWin && !statsWin.isDestroyed()) { statsWin.show(); statsWin.focus(); return; }
  statsWin = new BrowserWindow({
    width: 440, height: 560, useContentSize: true, resizable: false, maximizable: false, title: S().statsTitle,
    icon: iconImage(), autoHideMenuBar: true, backgroundColor: '#fff9f2',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, spellcheck: false, devTools: DEV },
  });
  statsWin.setMenu(null);
  loadPage(statsWin, 'stats.html');
  statsWin.on('closed', () => { statsWin = null; });
}

function clampPopupBounds(bounds, area) {
  const width = Math.min(bounds.width, area.width);
  const height = Math.min(bounds.height, area.height);
  return {
    x: Math.max(area.x, Math.min(bounds.x, area.x + area.width - width)),
    y: Math.max(area.y, Math.min(bounds.y, area.y + area.height - height)),
    width, height,
  };
}

function keepPopupOnScreen(panel) {
  function clamp(bounds, area, event) {
    const next = clampPopupBounds(bounds, area);
    if (next.x === bounds.x && next.y === bounds.y && next.width === bounds.width && next.height === bounds.height) return;
    event?.preventDefault();
    panel.setBounds(next);
  }

  if (process.platform === 'win32') {
    panel.on('will-move', (event, bounds) => {
      // Follow the cursor across displays even when the popup is clamped at a seam.
      const { workArea } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
      clamp(bounds, workArea, event);
    });
    panel.on('system-context-menu', (event) => event.preventDefault());
  } else {
    panel.on('move', () => {
      const bounds = panel.getBounds();
      clamp(bounds, screen.getDisplayMatching(bounds).workArea);
    });
  }
}

function hookPoint(e) {
  if (e?.x == null) return screen.getCursorScreenPoint();
  const point = { x: e.x, y: e.y };
  // Hook coordinates are physical on Windows and X11; popup bounds are in DIP.
  return process.platform === 'darwin' ? point : screen.screenToDipPoint(point);
}
function closePopupsOnClick(e) {
  if (!menuOpen && !trayWin?.isVisible()) return;
  const now = Date.now(), p = hookPoint(e);
  function outside(panel, openedAt) {
    if (e.button === 2 && now - openedAt < 250) return false; // the opening click can arrive late
    const b = panel.getBounds();
    return p.x < b.x || p.y < b.y || p.x >= b.x + b.width || p.y >= b.y + b.height;
  }
  if (menuOpen && outside(menuWin, menuOpenedAt)) closeMenu();
  if (trayWin?.isVisible() && outside(trayWin, trayOpenedAt)) closeTrayMenu();
}

function syncPopup() {
  send('popup-open', menuOpen || !!trayWin?.isVisible());
}

function clearOpacityPreview() {
  if (opacityPreview === null) return;
  opacityPreview = null;
  pushSettings({ opacity: settings.get('opacity') });
}

function closeMenu() {
  held.clear(); // a key-up that happened while the panel had focus can never leave a key stuck
  if (!menuOpen) return;
  menuOpen = false;
  clearOpacityPreview();
  if (menuWin && !menuWin.isDestroyed() && menuWin.isVisible()) menuWin.hide();
  syncPopup();
  if (!menuWin || menuWin.isDestroyed()) return;
  menuDestroyTimer = setTimeout(() => {
    menuDestroyTimer = null;
    if (!menuOpen) menuWin?.destroy();
  }, 60000);
}

function openMenu() {
  if (!win?.isVisible()) return;
  menuOpenedAt = Date.now();
  const cursor = screen.getCursorScreenPoint();
  const area = screen.getDisplayNearestPoint(cursor).workArea;
  const bounds = clampPopupBounds({ ...cursor, width: MENU_W, height: MENU_H }, area);
  clearTimeout(menuDestroyTimer); menuDestroyTimer = null;
  menuOpen = true;
  syncPopup();
  clearCtrl();
  if (menuWin && !menuWin.isDestroyed()) {
    menuWin.setBounds(bounds);
    if (!menuWin.webContents.isLoadingMainFrame()) menuWin.webContents.send('menu-open');
    return;
  }

  const panel = new BrowserWindow({
    ...bounds,
    title: 'PawDesk',
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    hasShadow: false,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      devTools: DEV,
    },
  });
  menuWin = panel;
  panel.setMenu(null);
  panel.setAlwaysOnTop(true, 'screen-saver');
  keepPopupOnScreen(panel);
  panel.on('blur', closeMenu);
  panel.on('closed', () => {
    if (menuWin !== panel) return;
    clearTimeout(menuDestroyTimer); menuDestroyTimer = null;
    menuWin = null; menuOpen = false;
    clearOpacityPreview();
    syncPopup();
  });
  panel.webContents.on('before-input-event', (e, input) => {
    if (input.key !== 'Escape' || (input.type !== 'keyDown' && input.type !== 'rawKeyDown')) return;
    e.preventDefault();
    closeMenu();
  });
  loadPage(panel, 'menu.html').then(() => {
    if (menuOpen && !panel.isDestroyed()) panel.webContents.send('menu-open');
  }).catch((err) => {
    if (panel.isDestroyed()) return;
    console.error('[menu]', err.message);
    panel.destroy();
  });
}

/* ---------------------------------------------------------------- tray menu */

function trayState() {
  return {
    lang: settings.get('lang'), today: stats.today(), visible: !!win?.isVisible(),
    paused: !!settings.get('paused'), lockThrough: !!settings.get('lockThrough'),
    hoverFade: settings.get('hoverFade') !== 'off',
    visibilityShortcutRegistered: !MAC && visibilityShortcutRegistered,
    update: updater ? { ...updater.state } : null,
  };
}

function closeTrayMenu() {
  if (!trayWin || trayWin.isDestroyed() || !trayWin.isVisible()) return;
  trayAnchor = null;
  trayWin.hide();
  syncPopup();
  clearTimeout(trayDestroyTimer);
  trayDestroyTimer = setTimeout(() => { trayDestroyTimer = null; if (!trayWin?.isVisible()) trayWin?.destroy(); }, 60000);
}

function openTrayMenu() {
  trayOpenedAt = Date.now();
  clearTimeout(trayDestroyTimer); trayDestroyTimer = null;
  const iconBounds = MAC ? tray?.getBounds() : null;
  trayAnchor = iconBounds?.width ? {
    x: Math.round(iconBounds.x + iconBounds.width / 2), y: iconBounds.y + iconBounds.height,
  } : screen.getCursorScreenPoint();
  clearCtrl();
  if (trayWin && !trayWin.isDestroyed()) {
    if (!trayWin.webContents.isLoadingMainFrame()) trayWin.webContents.send('tray-open', trayState());
    return;
  }
  const panel = new BrowserWindow({
    width: TRAY_W, height: 300, show: false, frame: false, transparent: true, backgroundColor: '#00000000',
    alwaysOnTop: true, skipTaskbar: true, resizable: false, maximizable: false, minimizable: false,
    fullscreenable: false, hasShadow: false, title: 'PawDesk',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, spellcheck: false, devTools: DEV },
  });
  trayWin = panel;
  panel.setMenu(null);
  panel.setAlwaysOnTop(true, 'screen-saver');
  keepPopupOnScreen(panel);
  panel.on('blur', closeTrayMenu);
  panel.on('closed', () => { if (trayWin === panel) { trayWin = null; syncPopup(); } });
  panel.webContents.on('before-input-event', (e, input) => {
    if (input.key === 'Escape' && input.type === 'keyDown') { e.preventDefault(); closeTrayMenu(); }
  });
  loadPage(panel, 'tray.html')
    .then(() => { if (!panel.isDestroyed()) panel.webContents.send('tray-open', trayState()); })
    .catch((err) => { console.error('[tray]', err.message); if (!panel.isDestroyed()) panel.destroy(); });
}

function placeTrayMenu(height) {
  if (!trayWin || trayWin.isDestroyed()) return;
  const visible = trayWin.isVisible();
  const anchor = trayAnchor;
  if (!anchor && !visible) return;
  trayAnchor = null;

  const current = trayWin.getBounds();
  const { workArea } = anchor ? screen.getDisplayNearestPoint(anchor) : screen.getDisplayMatching(current);
  const h = Math.min(Math.max(80, Math.round(height)), workArea.height);
  let { x, y } = current;
  if (anchor && MAC) {
    x = Math.round(anchor.x - TRAY_W / 2);
    y = anchor.y;
  } else if (anchor) {
    // Open above the cursor when there's room, then keep the current position on refresh.
    x = anchor.x - TRAY_W + 14;
    y = anchor.y - h >= workArea.y ? anchor.y - h : anchor.y;
  }
  const bounds = clampPopupBounds({ x, y, width: TRAY_W, height: h }, workArea);
  if (bounds.x !== current.x || bounds.y !== current.y || bounds.width !== current.width || bounds.height !== current.height) {
    trayWin.setBounds(bounds);
  }
  if (!visible || anchor) {
    if (!visible) trayWin.show();
    syncPopup();
    trayWin.focus();
    trayWin.moveTop();
  }
}

function trayAction(action) {
  if (MAC && action === 'permissions') {
    closeTrayMenu();
    openSetupWindow();
    return;
  }
  const wake = () => { if (!win?.isVisible()) toggleVisible(true); };
  const actions = {
    show: () => toggleVisible(),
    pause: () => { settings.set('paused', !settings.get('paused')); syncHook(); pushSettings(); rebuildMenus(); },
    lock: () => toggleSetting('lockThrough'),
    fade: () => setHoverFade(settings.get('hoverFade') === 'off' ? settings.get('lastHoverFade') : 'off'),
    feed: () => { wake(); send('feed'); },
    pet: () => { wake(); act('spin'); },
    panel: () => { wake(); openMenu(); },
    stats: openStats,
    reset: () => { if (win) { wake(); setWindowBounds(clampToScreen({ ...winBounds, ...defaultPos(winBounds) })); savePos(); } },
    about: showAbout,
    quit: quitWithGoodbye,
    update: () => updater?.apply(quitForUpdate),
  };
  if (!Object.hasOwn(actions, action)) return;
  closeTrayMenu();
  actions[action]();
}

function openSetupWindow(capturePath) {
  if (!MAC || quitting) return;
  if (setupWin && !setupWin.isDestroyed()) {
    if (setupWin.isVisible()) setupWin.focus();
    return;
  }

  const permissions = require('./permissions-mac');
  const panel = new BrowserWindow({
    width: SETUP_W, height: 410, show: false, frame: false, transparent: true, backgroundColor: '#00000000',
    resizable: false, maximizable: false, fullscreenable: false, hasShadow: false, title: 'PawDesk',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false,
      sandbox: true, spellcheck: false, devTools: DEV,
    },
  });
  setupWin = panel;
  panel.setMenu(null);
  let previousAccess = permissions.accessibility();
  let pollTimer, closeTimer, captureTimer, previousState;

  function refresh() {
    const accessibility = permissions.accessibility();
    const monitoring = permissions.inputMonitoring();
    const lang = settings.get('lang');
    if (!previousAccess && accessibility) {
      inputBackend?.retryAccessibility();
      greet();
      closeTimer = setTimeout(() => panel.close(), 2500);
    } else if (!accessibility) {
      clearTimeout(closeTimer);
    }
    previousAccess = accessibility;
    if (previousState?.accessibility === accessibility && previousState.monitoring === monitoring && previousState.lang === lang) return;
    previousState = { accessibility, monitoring, lang };
    panel.webContents.send('setup-state', previousState);
  }

  panel.once('show', () => {
    pollTimer = setInterval(refresh, 1500);
    if (capturePath) captureTimer = setTimeout(async () => {
      try {
        const frame = await panel.webContents.capturePage();
        if (!frame.isEmpty()) require('node:fs').writeFileSync(capturePath, frame.toPNG());
      } catch (err) { console.error('[setup] capture:', err.message); }
    }, 1200);
  });
  panel.once('closed', () => {
    clearInterval(pollTimer);
    clearTimeout(closeTimer);
    clearTimeout(captureTimer);
    if (setupWin === panel) setupWin = null;
  });
  loadPage(panel, 'setup.html').then(() => {
    if (!panel.isDestroyed()) refresh();
  }).catch(err => {
    console.error('[setup]', err.message);
    if (!panel.isDestroyed()) panel.destroy();
  });
}

function setMenuSetting({ key, value, preview }) {
  if (MENU_TOGGLES.includes(key)) {
    if (typeof value !== 'boolean' || !!settings.get(key) === value) return;
    toggleSetting(key);
    if (key === 'paused') syncHook();
    return;
  }

  switch (key) {
    case 'scale':
      if (Number.isFinite(value)) setScale(value, preview === true);
      return;
    case 'opacity':
      if (menuOpen && menuWin?.isVisible()) setOpacity(value, preview === true);
      return;
    case 'hoverFade':
      setHoverFade(value);
      return;
    case 'privacyMode':
    case 'streamStyle': {
      const allowed = key === 'privacyMode' ? ['off', 'smart', 'stream'] : ['icons', 'meow'];
      if (!allowed.includes(value) || settings.get(key) === value) return;
      settings.set(key, value);
      // smart watches for password fields; stream never shows typed text, so it needs no detection
      inputPrivacy.configure(settings.get('privacyMode') === 'smart', false);
      // keep softDown: a key held across the switch must still be released as 'Hidden'
      pushSettings();
      return;
    }
    case 'peekStyle':
      if (normalizePeekStyle(value) !== value || settings.get(key) === value) return;
      settings.set(key, value);
      pushSettings({ peekStyle: value });
      return;
    case 'keySound':
      if (!['clicky', 'piano'].includes(value) || settings.get(key) === value) return;
      settings.set(key, value);
      pushSettings({ keySound: value });
      return;
    case 'volume': {
      if (!Number.isFinite(value)) return;
      value = Math.max(0, Math.min(1, value));
      const changed = settings.get(key) !== value;
      if (changed) { settings.set(key, value); pushSettings(); }
      return;
    }
    case 'kbTheme':
      if (typeof value !== 'string' || !Object.hasOwn(S().kbThemes, value)) return;
      break;
    case 'lang':
      if (value !== 'zh' && value !== 'en') return;
      break;
    case 'autoStart':
      if (typeof value !== 'boolean') return;
      setAutoStart(value);
      pushSettings();
      rebuildMenus();
      return;
    default:
      return;
  }
  if (settings.get(key) === value) return;
  settings.set(key, value);
  pushSettings();
  rebuildMenus();
}

/* ---------------------------------------------------------------- ipc */

function setupIpc() {
  function fromWindow(e, panel) {
    if (!panel || panel.isDestroyed() || e.sender !== panel.webContents) return false;
    const frame = e.senderFrame;
    return !!frame && frame === e.sender.mainFrame && frame.url === localPages.get(e.sender);
  }
  const fromPet = e => fromWindow(e, win);
  const fromMenu = e => fromWindow(e, menuWin);
  const menuActions = {
    feed: () => send('feed'),
    pet: () => act('wiggle'),
    hide: () => { toggleVisible(false); pushSettings(); },
    stats: openStats,
    about: showAbout,
    quit: quitWithGoodbye,
    close: () => {}, // the handler below already closes the panel
  };
  ipcMain.on('set-ignore', (e, state) => {
    if (fromPet(e) && typeof state?.ignore === 'boolean' && typeof state.propActive === 'boolean') setIgnore(state.ignore, state.propActive);
  });
  ipcMain.on('pointer-released', (e) => { if (fromPet(e) && ignoring === false) clearMouseButtons(); });
  ipcMain.on('drag-start', (e) => {
    if (!fromPet(e) || powerBlocks.size) return;
    if (menuOpen) closeMenu();
    drag = { start: screen.getCursorScreenPoint(), win: winBounds, moved: false };
    stopCursorPoll();
    pollCursor();
  });
  ipcMain.handle('drag-end', (e) => (fromPet(e) ? endDrag() : false));
  ipcMain.on('scale-step', (e, dir) => {
    if (fromPet(e) && (dir === 1 || dir === -1)) setScale(settings.get('scale') * (dir === 1 ? 1.08 : 1 / 1.08));
  });
  ipcMain.on('context-menu', (e) => { if (fromPet(e)) openMenu(); });
  ipcMain.on('menu-ready', (e) => {
    if (!fromMenu(e) || !menuOpen || !win?.isVisible()) return;
    if (!menuWin.isVisible()) menuWin.show();
    menuWin.focus();
  });
  ipcMain.on('menu-setting', (e, data) => {
    if (fromMenu(e) && data && typeof data === 'object') setMenuSetting(data);
  });
  ipcMain.on('menu-action', (e, action) => {
    if (!fromMenu(e) || typeof action !== 'string' || !Object.hasOwn(menuActions, action)) return;
    closeMenu();
    menuActions[action]();
  });
  ipcMain.on('menu-update', (e, what) => { // 'check' keeps the panel open to show the result; 'apply' updates
    if (!fromMenu(e) || !updater) return;
    if (what === 'check') updater.check(true);
    else if (what === 'apply') {
      const { status, portable } = updater.state;
      if (status === 'ready' || (portable && status === 'available')) closeMenu();
      updater.apply(quitForUpdate);
    }
  });
  ipcMain.on('update-apply', (e) => {
    if (fromPet(e) && updater?.state.status === 'ready') updater.apply(quitForUpdate);
  });
  const fromTray = e => fromWindow(e, trayWin);
  ipcMain.on('tray-ready', (e, height) => { if (fromTray(e) && Number.isFinite(height)) placeTrayMenu(height); });
  ipcMain.on('tray-action', (e, action) => { if (fromTray(e) && typeof action === 'string') trayAction(action); });
  if (MAC) {
    ipcMain.on('setup-size', (e, height) => {
      if (!fromWindow(e, setupWin) || !Number.isFinite(height)) return;
      const { workArea } = screen.getDisplayMatching(setupWin.getBounds());
      setupWin.setContentSize(SETUP_W, Math.min(Math.max(180, Math.ceil(height)), workArea.height));
      if (!setupWin.isVisible()) {
        setupWin.center();
        setupWin.show();
      }
    });
    ipcMain.on('setup-action', (e, action) => {
      if (!fromWindow(e, setupWin)) return;
      if (action === 'close') setupWin.close();
      else if (action === 'install-guide') shell.openExternal(MAC_INSTALL_GUIDE).catch(err => console.error('[setup]', err.message));
      else if (action === 'Privacy_Accessibility' || action === 'Privacy_ListenEvent') {
        require('./permissions-mac').open(action).catch(err => console.error('[setup]', err.message));
      }
    });
  }
  ipcMain.handle('get-stats', (e) => {
    if (fromMenu(e)) {
      const { keys, clicks } = stats.today();
      return { today: { keys, clicks } };
    }
    if (!fromWindow(e, statsWin)) return null;
    const t = stats.today();
    return {
      lang: settings.get('lang'), today: t, totalKeys: stats.data.totalKeys,
      totalClicks: stats.data.totalClicks, week: stats.lastDays(7),
    };
  });
  ipcMain.handle('get-settings', (e) => {
    if (fromPet(e)) return petSettings();
    if (!fromMenu(e)) return null;
    return { ...pickSettings([...MENU_TOGGLES, 'kbTheme', 'scale', 'opacity', 'volume', 'lang', 'hoverFade', 'peekStyle', 'privacyMode', 'streamStyle', 'keySound']),
      autoStart, update: updater ? { ...updater.state } : null };
  });
}

/* ---------------------------------------------------------------- lifecycle */

app.on('second-instance', (_event, argv) => {
  if (!argv.includes('--startup')) toggleVisible(true);
});

app.on('web-contents-created', (_, contents) => {
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  for (const event of ['will-navigate', 'will-redirect', 'will-frame-navigate']) {
    contents.on(event, e => { if (e.url !== localPages.get(contents) || !e.isMainFrame) e.preventDefault(); });
  }
  contents.on('will-attach-webview', e => e.preventDefault());
  contents.on('before-input-event', () => { lastKeyboardActivity = inputNow(); });
});

app.whenReady().then(async () => {
  const local = session.defaultSession;
  local.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  local.setPermissionCheckHandler(() => false);
  local.webRequest.onBeforeRequest(({ url }, callback) => {
    const allowed = /^(?:data|blob|devtools):/.test(url) || (url.startsWith('file:///') && !url.startsWith('file:////'));
    callback({ cancel: !allowed });
  });
  const dir = app.getPath('userData');
  const file = path.join(dir, 'settings.json');
  const defaults = existsSync(file) ? DEFAULT_SETTINGS : { ...DEFAULT_SETTINGS, lang: app.getLocale().startsWith('zh') ? 'zh' : 'en' };
  settings = new JsonStore(file, defaults);
  const raw = settings.data;
  settings.data = normalizeSettings(raw, defaults);
  if (MAC && typeof raw.moveToApplicationsVersion === 'string') {
    settings.data.moveToApplicationsVersion = raw.moveToApplicationsVersion;
  }
  inputPrivacy.configure(settings.get('privacyMode') === 'smart', false);
  if (JSON.stringify(settings.data) !== JSON.stringify(raw)) settings.save();
  stats = new Stats(path.join(dir, 'stats.json'));
  const loginItem = MAC ? app.getLoginItemSettings() : app.getLoginItemSettings({ path: exePath(), args: loginArgs() });
  autoStart = loginItem.openAtLogin;
  if (!autoStart && process.platform === 'win32') {
    // Migrate the old registration without overriding Windows' startup approval setting.
    const legacy = app.getLoginItemSettings({ path: exePath(), args: sourceLoginArgs() });
    autoStart = legacy.openAtLogin;
    if (autoStart) {
      const entry = legacy.launchItems.find((item) => item.name === APP_ID && item.scope === 'user');
      if (entry) app.setLoginItemSettings({ openAtLogin: true, enabled: entry.enabled, path: exePath(), args: loginArgs() });
    }
  }
  const startup = process.argv.includes('--startup') || loginItem.wasOpenedAtLogin;
  if (!startup && settings.get('visible') === false) settings.set('visible', true);

  setupIpc();
  updater = createUpdater({ settings, onChange: onUpdateChange, log: (m) => console.error('[update]', m) });
  createWindow();
  createTray();
  if (MAC && (await offerMoveToApplications() || quitting)) return;
  setTimeout(announceUpdated, 10000); // after an update the installer has only just finished; let things settle
  if (settings.get('checkUpdates')) updater.start();
  if (MAC) {
    const captureSetup = !app.isPackaged && process.env.PAWDESK_SETUP_SNAP;
    if (captureSetup || !require('./permissions-mac').accessibility()) openSetupWindow(captureSetup);
  }
  startHook();
  visibilityShortcutRegistered = globalShortcut.register('CommandOrControl+Alt+P', () => toggleVisible());
  if (MAC) rebuildMenus();
  if (process.argv.includes('--stats')) openStats();
  setInterval(reminderTick, 60 * 1000);
  setInterval(rebuildMenus, 60 * 1000); // refresh the "today" tooltip
  screen.on('display-added', cacheWindowBounds);
  screen.on('display-metrics-changed', reclampWindow);
  screen.on('display-removed', reclampWindow);
  powerMonitor.on('suspend', () => suspendInput('sleep'));
  powerMonitor.on('lock-screen', () => suspendInput('lock'));
  powerMonitor.on('resume', () => resumeInput('sleep'));
  powerMonitor.on('unlock-screen', () => resumeInput('lock'));
});

app.on('window-all-closed', (e) => e.preventDefault());

app.on('before-quit', () => { quitting = quitStarted = true; stopHook(); inputPrivacy.close(); });

app.on('will-quit', (e) => {
  globalShortcut.unregisterAll();
  stopCursorPoll();
  clearTimeout(menuDestroyTimer);
  clearTimeout(trayDestroyTimer);
  const stopped = stopHook();
  const pending = [stopped, settings?.pendingWrite, stats?.pendingWrite].filter(Boolean);
  if (pending.length) {
    // Finish native input cleanup and any in-flight rename before exiting.
    e.preventDefault();
    Promise.allSettled(pending).then(() => app.quit());
    return;
  }
  if (updatingNow) return; // already saved in quitForUpdate
  settings?.save(true);
  stats?.save(true);
});
