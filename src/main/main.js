/*
 * PawDesk - main process
 * Copyright (C) 2026 Be1cheng
 * SPDX-License-Identifier: GPL-3.0-only
 */
const { app, BrowserWindow, Tray, Menu, ipcMain, screen, globalShortcut, nativeImage, dialog, shell } = require('electron');
const path = require('path');
const { JsonStore, Stats, DEFAULT_SETTINGS } = require('./store');
const I18N = require('../shared/i18n');

const BASE_W = 420;
const BASE_H = 396;
const MIN_SCALE = 0.4;
const MAX_SCALE = 3;
const SIZE_PRESETS = [0.5, 0.75, 1, 1.25, 1.5, 2, 2.5];
const MENU_W = 240;
const MENU_H = 466;
const MENU_TOGGLES = [
  'showKeycaps', 'showMouse', 'popMode', 'soundMeow', 'soundKeys',
  'reminders', 'alwaysOnTop', 'privacy', 'paused',
];
const SKINS = ['siamese']; // more cats live in extras/ until they're ready
const DEV = process.argv.includes('--dev');

if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }
if (process.platform === 'win32') app.setAppUserModelId('io.github.be1cheng.pawdesk');

let win = null;
let statsWin = null;
let menuWin = null;
let menuOpen = false;
let tray = null;
let settings;
let stats;
let hook = null;
let ignoring = null;
let drag = null;
let cursorTimer = null;
let lastCursor = { x: -1, y: -1 };
const held = new Map(); // keycode -> time of the last keydown (repeat filter; a lost key-up heals itself)

// reminder bookkeeping
let lastKeyAt = 0;
let typingSince = 0;
let lastWaterAt = Date.now();
let lastRestAt = 0;

const S = () => I18N.t(settings.get('lang'));
const send = (ch, data) => { if (win && !win.isDestroyed()) win.webContents.send(ch, data); };

/* ---------------------------------------------------------------- window */

function sizeFor(scale) {
  return { width: Math.round(BASE_W * scale), height: Math.round(BASE_H * scale) };
}

function clampToScreen(b) {
  const d = screen.getDisplayMatching(b).workArea;
  // allow the transparent margin to go slightly off-screen, but keep the cat reachable
  const mx = b.width * 0.25;
  const x = Math.min(Math.max(b.x, d.x - mx), d.x + d.width - b.width + mx);
  const y = Math.min(Math.max(b.y, d.y - b.height * 0.3), d.y + d.height - b.height * 0.985); // the keyboard stays above the taskbar
  return { ...b, x: Math.round(x), y: Math.round(y) };
}

function defaultPos(size) {
  const wa = screen.getPrimaryDisplay().workArea;
  return { x: wa.x + wa.width - size.width - 24, y: wa.y + wa.height - size.height };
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
      backgroundThrottling: false,
      spellcheck: false,
      autoplayPolicy: 'no-user-gesture-required',
    },
  });
  if (settings.get('alwaysOnTop')) win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  setIgnore(true);
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.webContents.on('did-finish-load', () => {
    pushSettings();
    if (settings.get('visible') !== false) { win.showInactive(); setTimeout(greet, 1200); }
    else send('visible', false); // started hidden (tray only): the renderer idles
  });
  win.on('closed', () => { win = null; });
  win.on('hide', closeMenu);
  if (process.argv.includes('--devtools')) win.webContents.openDevTools({ mode: 'detach' });

  cursorTimer = setInterval(pollCursor, 16); // 60 Hz: eyes & paws react without lag

  // developer aid: PAWDESK_DEMO=1 plays a scripted sequence of synthetic events (for visual testing)
  if (!app.isPackaged && process.env.PAWDESK_DEMO) {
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
  }
  // developer aid: PAWDESK_SNAP=<dir> saves a few frames of the pet window for visual checks
  if (!app.isPackaged && process.env.PAWDESK_SNAP) {
    const fs = require('fs');
    let n = 0;
    const iv = setInterval(async () => {
      if (!win || n >= Number(process.env.PAWDESK_SNAP_N || 40)) return clearInterval(iv);
      const img = await win.webContents.capturePage();
      fs.writeFileSync(path.join(process.env.PAWDESK_SNAP, `snap${String(n++).padStart(2, '0')}.png`), img.toPNG());
      if (statsWin && n === 6) fs.writeFileSync(path.join(process.env.PAWDESK_SNAP, 'stats.png'), (await statsWin.webContents.capturePage()).toPNG());
      if (n === 3 && process.argv.includes('--test-scale')) setScale(1.6);
    }, Number(process.env.PAWDESK_SNAP_MS || 700));
  }
}

function setIgnore(ignore) {
  if (!win) return;
  const lock = settings.get('lockThrough');
  const v = lock ? true : drag ? false : ignore; // never go click-through in the middle of a drag
  if (v === ignoring) return;
  ignoring = v;
  win.setIgnoreMouseEvents(v, { forward: !lock });
}

function setScale(next, anchor = true) {
  const s = Math.min(MAX_SCALE, Math.max(MIN_SCALE, Math.round(next * 100) / 100));
  settings.set('scale', s);
  if (win) {
    const b = win.getBounds();
    const size = sizeFor(s);
    // keep the bottom-center (where the cat sits) fixed while resizing
    const nb = anchor
      ? { x: Math.round(b.x + b.width / 2 - size.width / 2), y: b.y + b.height - size.height, ...size }
      : { x: b.x, y: b.y, ...size };
    win.setBounds(clampToScreen(nb));
    if (drag) drag.win = { ...drag.win, width: size.width, height: size.height };
    savePos();
  }
  pushSettings();
  rebuildMenus();
}

function savePos() {
  if (!win) return;
  const b = win.getBounds();
  settings.data.x = b.x; settings.data.y = b.y; settings.save();
}

function toggleVisible(force) {
  if (!win) return;
  const v = typeof force === 'boolean' ? force : !win.isVisible();
  if (drag) { const moved = drag.moved; drag = null; if (moved) send('held', false); } // a drag can't survive a hide
  if (v) {
    lastCursor = { x: -1e9, y: -1e9 }; // force a fresh cursor sample right after showing
    win.showInactive();
    // after hide/show Windows can drop the click-through forwarding and the topmost level: re-arm both
    ignoring = null; setIgnore(true);
    if (settings.get('alwaysOnTop')) win.setAlwaysOnTop(true, 'screen-saver');
    win.moveTop();
  } else {
    win.hide();
    if (menuWin && !menuWin.isDestroyed()) menuWin.hide();
    if (!settings.get('hideHintShown') && tray && process.platform === 'win32') { // tell people where the cat went
      settings.set('hideHintShown', true);
      try { tray.displayBalloon({ title: S().appName, content: S().hiddenHint, iconType: 'info' }); } catch (_) { /* ignore */ }
    }
  }
  settings.set('visible', v);
  syncHook();
  send('visible', v);
  rebuildMenus();
}

function pollCursor() {
  if (!win || !win.isVisible()) return;
  const p = screen.getCursorScreenPoint();
  const b = win.getBounds();
  const scale = b.width / BASE_W;
  const x = (p.x - b.x) / scale;
  const y = (p.y - b.y) / scale;
  if (drag) dragStep(p);
  if (Math.abs(x - lastCursor.x) > 0.05 || Math.abs(y - lastCursor.y) > 0.05) {
    lastCursor = { x, y };
    send('cursor', { x, y, sx: p.x, sy: p.y });
  }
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
    win.setBounds({ x: nx, y: ny, width: drag.win.width, height: drag.win.height });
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
    win.setBounds(clampToScreen(win.getBounds()));
    savePos();
    send('held', false);
  }
  return moved;
}

/* ---------------------------------------------------------------- input hook */

const exePath = () => process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
// a source run (npm start) is `electron.exe <project dir>`: the login item needs that argument too
const loginArgs = () => (app.isPackaged ? [] : [path.resolve(process.argv[1] || '.')]);
let hookRunning = false;
function syncHook() { // listen only while the pet is visible and not paused
  if (!hook) return;
  const want = settings.get('visible') !== false && !settings.get('paused');
  try {
    if (want && !hookRunning) { hook.start(); hookRunning = true; }
    if (!want && hookRunning) { hook.stop(); hookRunning = false; held.clear(); send('input', { t: 'ku', name: 'Hidden' }); } // renderer: release everything
  } catch (e) { console.error('[hook]', e.message); }
}

function startHook() {
  try {
    const { uIOhook, UiohookKey } = require('uiohook-napi');
    const names = {};
    for (const [n, c] of Object.entries(UiohookKey)) if (names[c] == null) names[c] = n;

    uIOhook.on('keydown', (e) => {
      const now = Date.now();
      // auto-repeat arrives every ~30-50ms while a key is held: ignore it. If a key-up was ever lost
      // (hook hiccup, focus change, lock screen) the key works again after a short pause instead of never.
      const prev = held.get(e.keycode);
      if (prev) {
        const gap = now - prev.t;
        if (gap < 120) { prev.t = now; prev.slow = false; return; }                // auto-repeat
        if (gap < 1100 && !prev.slow) { prev.t = now; prev.slow = true; return; } // the first repeat (Windows delay is up to 1 s)
      }
      held.set(e.keycode, { t: now, slow: false });
      const kpm = stats.key(now);
      if (now - lastKeyAt > 5 * 60 * 1000) typingSince = now;
      lastKeyAt = now;
      send('input', { t: 'kd', name: settings.get('privacy') ? 'Hidden' : (names[e.keycode] || 'Unknown'), kpm });
      if (DEV) console.log('[hook] keydown received, kpm', kpm); // never logs which key
    });
    uIOhook.on('keyup', (e) => {
      held.delete(e.keycode);
      send('input', { t: 'ku', name: settings.get('privacy') ? 'Hidden' : (names[e.keycode] || 'Unknown') });
    });
    uIOhook.on('mousedown', (e) => {
      stats.click();
      send('input', { t: 'md', b: e.button });
    });
    uIOhook.on('mouseup', (e) => {
      if (drag && e.button === 1) endDrag();
      send('input', { t: 'mu', b: e.button });
    });
    uIOhook.on('wheel', (e) => send('input', { t: 'wh', r: e.rotation }));
    hook = uIOhook;
    syncHook();
  } catch (err) {
    console.error('[hook] global input hook unavailable:', err.message);
  }
}

/* ---------------------------------------------------------------- talk */

// the pet never shows text: main only asks it to *act*
function act(kind) { send('act', kind); }

function greet() { act('greet'); }

function quitWithGoodbye() {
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

function pushSettings() { send('settings', { ...settings.data }); }

function toggleSetting(key) {
  settings.set(key, !settings.get(key));
  if (key === 'alwaysOnTop' && win) win.setAlwaysOnTop(settings.get(key), 'screen-saver');
  if (key === 'lockThrough') { ignoring = null; setIgnore(true); }
  pushSettings();
  rebuildMenus();
}

function buildMenu() {
  const s = S();
  const st = settings.data;
  const today = stats.today();
  const kbTheme = Object.hasOwn(s.kbThemes, st.kbTheme) ? st.kbTheme : 'latte';
  const check = (label, key) => ({ label, type: 'checkbox', checked: !!st[key], click: () => toggleSetting(key) });
  const radio = (label, key, value, after) => ({
    label, type: 'radio', checked: st[key] === value,
    click: () => { settings.set(key, value); pushSettings(); rebuildMenus(); if (after) after(); },
  });

  return Menu.buildFromTemplate([
    { label: s.appName, enabled: false },
    { label: s.todayLine(today.keys, today.clicks), enabled: false },
    { type: 'separator' },
    { label: s.show + '    Ctrl+Alt+P', click: () => toggleVisible() },
    { label: s.pause, type: 'checkbox', checked: !!st.paused, click: () => { settings.set('paused', !settings.get('paused')); syncHook(); rebuildMenus(); } },
    { label: s.feed, click: () => { if (!win.isVisible()) toggleVisible(true); send('feed'); } },
    { label: s.spin, click: () => { if (!win.isVisible()) toggleVisible(true); act('spin'); } },
    { type: 'separator' },
    {
      label: s.size, submenu: [
        ...SIZE_PRESETS.map((p) => ({ label: `${Math.round(p * 100)}%`, type: 'checkbox', checked: Math.abs(st.scale - p) < 0.001, click: () => setScale(p) })),
        { type: 'separator' },
        { label: s.sizeHint, enabled: false },
      ],
    },
    ...(SKINS.length > 1 ? [{ label: s.skin, submenu: SKINS.map((k) => radio(s.skins[k], 'skin', k)) }] : []),
    {
      label: s.keyboard,
      submenu: Object.entries(s.kbThemes).map(([key, label]) => ({
        ...radio(label, 'kbTheme', key), checked: key === kbTheme,
      })),
    },
    {
      label: s.display, submenu: [
        check(s.showKeycaps, 'showKeycaps'),
        check(s.privacy, 'privacy'),
        check(s.showMouse, 'showMouse'),
        check(s.popMode, 'popMode'),
      ],
    },
    {
      label: s.sound, submenu: [
        check(s.soundMeow, 'soundMeow'),
        check(s.soundKeys, 'soundKeys'),
        { type: 'separator' },
        ...[0.2, 0.4, 0.6, 0.8, 1].map((v) => ({ label: `${s.volume} ${Math.round(v * 100)}%`, type: 'checkbox', checked: Math.abs(st.volume - v) < 0.01, click: () => { settings.set('volume', v); pushSettings(); rebuildMenus(); } })),
      ],
    },
    {
      label: s.behavior, submenu: [
        check(s.alwaysOnTop, 'alwaysOnTop'),
        check(s.lockThrough, 'lockThrough'),
        check(s.reminders, 'reminders'),
        {
          label: s.autoStart, type: 'checkbox', checked: app.getLoginItemSettings({ path: exePath(), args: loginArgs() }).openAtLogin,
          click: (mi) => { app.setLoginItemSettings({ openAtLogin: mi.checked, path: exePath(), args: loginArgs() }); },
        },
        { label: s.resetPos, click: () => { const b = win.getBounds(); win.setBounds({ ...b, ...defaultPos(b) }); savePos(); } },
      ],
    },
    { label: s.language, submenu: [radio('中文', 'lang', 'zh'), radio('English', 'lang', 'en')] },
    { type: 'separator' },
    { label: s.stats, click: openStats },
    { label: s.about, click: showAbout },
    { label: s.quit, click: quitWithGoodbye },
  ]);
}

function rebuildMenus() {
  if (tray) {
    tray.setContextMenu(buildMenu());
    tray.setToolTip(S().appName);
  }
}

function showAbout() {
  dialog.showMessageBox({
    type: 'info', title: S().about, message: 'PawDesk v' + app.getVersion(), detail: S().aboutText,
    buttons: ['OK', 'GitHub'], icon: iconImage(),
  }).then((r) => { if (r.response === 1) shell.openExternal('https://github.com/Be1cheng/PawDesk'); });
}

function iconImage() {
  const img = nativeImage.createFromPath(path.join(__dirname, '..', '..', 'assets', 'icon.png'));
  return img.isEmpty() ? nativeImage.createEmpty() : img;
}

function createTray() {
  // tray.png is 16px with @1.5x / @2x siblings, so the icon stays crisp on high-DPI screens
  const small = nativeImage.createFromPath(path.join(__dirname, '..', '..', 'assets', 'tray.png'));
  const img = small.isEmpty() ? iconImage().resize({ width: 16, height: 16, quality: 'best' }) : small;
  tray = new Tray(img);
  tray.on('click', () => toggleVisible());
  rebuildMenus();
}

function openStats() {
  if (statsWin && !statsWin.isDestroyed()) { statsWin.show(); statsWin.focus(); return; }
  statsWin = new BrowserWindow({
    width: 440, height: 560, useContentSize: true, resizable: false, maximizable: false, title: S().statsTitle,
    icon: iconImage(), autoHideMenuBar: true, backgroundColor: '#fff9f2',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true },
  });
  statsWin.setMenu(null);
  statsWin.loadFile(path.join(__dirname, '..', 'renderer', 'stats.html'));
  statsWin.on('closed', () => { statsWin = null; });
}

function closeMenu() {
  held.clear(); // a key-up that happened while the panel had focus can never leave a key stuck
  if (!menuOpen) return;
  menuOpen = false;
  if (menuWin?.isVisible()) menuWin.hide();
}

function openMenu() {
  if (!win?.isVisible()) return;
  const cursor = screen.getCursorScreenPoint();
  const area = screen.getDisplayNearestPoint(cursor).workArea;
  const width = Math.min(MENU_W, area.width);
  const height = Math.min(MENU_H, area.height);
  const bounds = {
    x: Math.max(area.x, Math.min(cursor.x, area.x + area.width - width)),
    y: Math.max(area.y, Math.min(cursor.y, area.y + area.height - height)),
    width, height,
  };
  menuOpen = true;
  if (menuWin) {
    menuWin.setBounds(bounds);
    if (!menuWin.isVisible() && !menuWin.webContents.isLoadingMainFrame()) menuWin.webContents.send('menu-open');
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
    },
  });
  menuWin = panel;
  panel.setMenu(null);
  panel.setAlwaysOnTop(true, 'screen-saver');
  panel.on('blur', closeMenu);
  panel.on('closed', () => { menuWin = null; menuOpen = false; });
  panel.webContents.on('before-input-event', (e, input) => {
    if (input.key !== 'Escape' || (input.type !== 'keyDown' && input.type !== 'rawKeyDown')) return;
    e.preventDefault();
    closeMenu();
  });
  panel.loadFile(path.join(__dirname, '..', 'renderer', 'menu.html')).then(() => {
    if (menuOpen && !panel.isDestroyed()) panel.webContents.send('menu-open');
  }).catch((err) => {
    if (panel.isDestroyed()) return;
    console.error('[menu]', err.message);
    panel.destroy();
  });
}

function setMenuSetting({ key, value }) {
  if (MENU_TOGGLES.includes(key)) {
    if (typeof value !== 'boolean' || !!settings.get(key) === value) return;
    toggleSetting(key);
    if (key === 'paused') syncHook();
    return;
  }

  switch (key) {
    case 'scale':
      if (Number.isFinite(value)) setScale(value);
      return;
    case 'volume':
      if (!Number.isFinite(value)) return;
      value = Math.max(0, Math.min(1, value));
      break;
    case 'kbTheme':
      if (typeof value !== 'string' || !Object.hasOwn(S().kbThemes, value)) return;
      break;
    case 'lang':
      if (value !== 'zh' && value !== 'en') return;
      break;
    case 'autoStart':
      if (typeof value !== 'boolean') return;
      app.setLoginItemSettings({ openAtLogin: value, path: exePath(), args: loginArgs() });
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
  const fromPet = (e) => win && !win.isDestroyed() && e.sender === win.webContents;
  const fromMenu = (e) => menuWin && !menuWin.isDestroyed() && e.sender === menuWin.webContents;
  const menuActions = {
    feed: () => send('feed'),
    pet: () => act('wiggle'),
    hide: () => { toggleVisible(false); pushSettings(); },
    stats: openStats,
    about: showAbout,
    quit: quitWithGoodbye,
  };
  ipcMain.on('set-ignore', (e, v) => { if (fromPet(e)) setIgnore(!!v); });
  ipcMain.on('drag-start', (e) => {
    if (!fromPet(e)) return;
    if (!win) return;
    drag = { start: screen.getCursorScreenPoint(), win: win.getBounds(), moved: false };
  });
  ipcMain.handle('drag-end', (e) => (fromPet(e) ? endDrag() : false));
  ipcMain.on('scale-step', (e, dir) => { if (fromPet(e)) setScale(settings.get('scale') * (dir > 0 ? 1.08 : 1 / 1.08)); });
  ipcMain.on('context-menu', (e) => { if (fromPet(e)) openMenu(); });
  ipcMain.on('menu-ready', (e) => {
    if (fromMenu(e) && menuOpen && !menuWin.isVisible() && win?.isVisible()) menuWin.show();
  });
  ipcMain.on('menu-setting', (e, data) => {
    if (fromMenu(e) && data && typeof data === 'object') setMenuSetting(data);
  });
  ipcMain.on('menu-action', (e, action) => {
    if (!fromMenu(e) || typeof action !== 'string' || !Object.hasOwn(menuActions, action)) return;
    closeMenu();
    menuActions[action]();
  });
  ipcMain.handle('get-stats', () => {
    const t = stats.today();
    return {
      lang: settings.get('lang'), today: t, totalKeys: stats.data.totalKeys,
      totalClicks: stats.data.totalClicks, week: stats.lastDays(7), skin: settings.get('skin'),
    };
  });
  ipcMain.handle('get-settings', (e) => {
    const data = { ...settings.data };
    if (fromMenu(e)) data.autoStart = app.getLoginItemSettings({ path: exePath(), args: loginArgs() }).openAtLogin;
    return data;
  });
}

/* ---------------------------------------------------------------- lifecycle */

app.on('second-instance', () => toggleVisible(true));

app.whenReady().then(() => {
  const dir = app.getPath('userData');
  settings = new JsonStore(path.join(dir, 'settings.json'), DEFAULT_SETTINGS);
  if (!SKINS.includes(settings.get('skin'))) settings.set('skin', SKINS[0]);
  stats = new Stats(path.join(dir, 'stats.json'));

  setupIpc();
  createWindow();
  createTray();
  startHook();
  globalShortcut.register('CommandOrControl+Alt+P', () => toggleVisible());
  if (process.argv.includes('--stats')) openStats();
  setInterval(reminderTick, 60 * 1000);
  setInterval(rebuildMenus, 60 * 1000); // refresh "today" line
  screen.on('display-removed', () => { if (win) win.setBounds(clampToScreen(win.getBounds())); });
});

app.on('window-all-closed', (e) => e.preventDefault());

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  clearInterval(cursorTimer);
  try { if (hook && hookRunning) hook.stop(); } catch (_) { /* ignore */ }
  if (settings) settings.save(true);
  if (stats) stats.save(true);
});
