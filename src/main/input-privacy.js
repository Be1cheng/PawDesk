/* PawDesk - gate key names before they leave the main process. */
const path = require('node:path');
const { Worker } = require('node:worker_threads');
const { createFocusReader, sameFocus } = require('./privacy-worker');

const TYPING = /^(?:[A-Z0-9]|Numpad(?:\d|Decimal|Divide|Multiply|Add|Subtract)|Space|Backspace|Delete|Semicolon|Equal|Comma|Minus|Period|Slash|Backquote|BracketLeft|BracketRight|Backslash|Quote)$/;
const NATIVE_FRESH = 10000; // a native edit can still be switched to password style; recheck now and then
const DEADLINE = 350, SETTLE = 120, CONFIRM = 200, SHARED_FRESH = 1000, HOLD = 1500;
const BACKOFF = [1000, 3000, 10000], MAX_RETIRING = 3;
const MODIFIER = /^(?:Shift|Ctrl|Alt|Meta)(?:Right)?$|^CapsLock$/;

function startWorker(sticky) {
  const file = path.join(__dirname, 'privacy-worker.js');
  const unpacked = __dirname.replace(/([/\\])app\.asar(?=[/\\])/, '$1app.asar.unpacked');
  if (unpacked === __dirname) return new Worker(file, { workerData: { sticky } });
  // The worker source is inside app.asar. Plain Node workers need a real
  // filesystem path for the already-unpacked Koffi binary and rawinput-control.
  return new Worker(require('node:fs').readFileSync(file, 'utf8'), { eval: true, workerData: { moduleDir: unpacked, sticky } });
}

function createInputPrivacy(onChange, log) {
  let automatic = false, manual = false, closed = false, on = false;
  let readFocus, focus, worker, pending, watchdog, checkTimer, holdTimer;
  let epoch = 0, serial = 0, checkAt = 0, freshUntil = 0, holdUntil = 0, lastKey = -Infinity;
  let verdict = 'pending', confirming = false, wanted = false, nontextFresh = SHARED_FRESH;
  let sticky = [], blockedFocus, crashes = 0, spawnAt = 0;
  const retiring = new Set(), failures = new Map(), hiddenDown = new Map(), shortcuts = new Set();

  function publish(next) {
    if (next !== on) { on = next; onChange(on); }
  }
  function endHold() {
    const left = holdUntil - performance.now();
    if (left > 0) { holdTimer = setTimeout(endHold, Math.ceil(left)); return; }
    holdTimer = null;
    publish(false);
  }
  function privateKey(now) {
    holdUntil = now + HOLD;
    if (!holdTimer) holdTimer = setTimeout(endHold, HOLD);
    publish(true);
  }
  function invalidate() {
    epoch++;
    clearTimeout(checkTimer);
    checkTimer = null;
    wanted = confirming = false;
    verdict = 'pending';
    freshUntil = 0;
    nontextFresh = SHARED_FRESH;
    checkAt = performance.now() + SETTLE;
  }
  function focusKey(f) { return f.hwnd + ':' + f.pid + ':' + f.focus; }
  function failed(f) {
    const key = focusKey(f);
    const level = Math.min((failures.get(key)?.level ?? -1) + 1, BACKOFF.length - 1);
    failures.delete(key);
    if (failures.size >= 32) failures.delete(failures.keys().next().value);
    failures.set(key, { level, until: performance.now() + BACKOFF[level] });
    if (sameFocus(focus, f)) {
      verdict = 'pending';
      freshUntil = 0;
      confirming = false;
      nontextFresh = SHARED_FRESH;
    }
  }
  function detach() {
    clearTimeout(watchdog);
    worker = pending = null;
  }
  function retire() {
    if (!worker) return;
    const current = worker;
    detach();
    retiring.add(current);
    const timer = setTimeout(() => { current.terminate().catch(() => {}); }, 5000);
    timer.unref();
    current.once('exit', () => { clearTimeout(timer); retiring.delete(current); });
    try { current.postMessage({ id: 0 }); } catch (_) { /* already exiting */ }
  }
  function timeout() {
    const f = pending.focus;
    failed(f);
    if (sameFocus(focus, f)) blockedFocus = f;
    retire();
    log?.('timeout');
    pump();
  }
  function crashed(started) {
    invalidate();
    if (performance.now() - started >= 60000) crashes = 0;
    spawnAt = performance.now() + (BACKOFF[crashes++] ?? Infinity);
  }
  function result({ id, reason, native, sticky: windows }) {
    if (id !== pending?.id) return;
    const request = pending, now = performance.now();
    if (now >= request.deadline) { timeout(); return; }
    pending = null;
    clearTimeout(watchdog);
    if (windows) sticky = windows;
    if (request.epoch !== epoch) { pump(); return; }
    wanted = false;
    log?.(reason);
    if (reason === 'unknown') { failed(request.focus); return; }
    failures.delete(focusKey(request.focus));
    if (reason === 'public' || reason === 'nontext') {
      if (!native && !confirming) {
        verdict = 'pending';
        confirming = wanted = true;
        checkAt = now + CONFIRM;
        pump();
        return;
      }
      verdict = 'public';
      freshUntil = now + (native ? NATIVE_FRESH : reason === 'nontext' ? nontextFresh : SHARED_FRESH);
      nontextFresh = reason === 'nontext' ? Math.min(nontextFresh * 2, 16000) : SHARED_FRESH;
    } else {
      verdict = 'private';
      freshUntil = now + (native ? NATIVE_FRESH : SHARED_FRESH);
      if (now - lastKey < 600) privateKey(now);
    }
    confirming = false;
  }
  function getWorker() {
    if (worker) return worker;
    const current = worker = startWorker(sticky);
    const started = performance.now();
    current.on('message', message => { if (current === worker) result(message); });
    current.on('error', () => { if (current === worker) { retire(); crashed(started); } });
    current.on('exit', () => {
      if (current !== worker) return;
      detach();
      crashed(started);
    });
    current.unref();
    return current;
  }
  // Only typing asks for UIA. A burst before focus settles needs one delayed
  // request, and a shared public result needs one independent confirmation.
  function pump() {
    if (!wanted || closed || !automatic || manual || !focus || pending || checkTimer) return;
    const now = performance.now();
    if (now < freshUntil || sameFocus(blockedFocus, focus) || now < spawnAt ||
        now < (failures.get(focusKey(focus))?.until ?? 0) || retiring.size >= MAX_RETIRING) return;
    if (now < checkAt) {
      checkTimer = setTimeout(() => { checkTimer = null; pump(); }, Math.ceil(checkAt - now));
      return;
    }
    try {
      const current = getWorker();
      wanted = false;
      pending = { id: ++serial, epoch, focus, deadline: now + DEADLINE };
      current.postMessage({ id: serial, focus });
      watchdog = setTimeout(timeout, Math.max(0, pending.deadline - performance.now()));
    } catch (_) { retire(); crashed(); }
  }
  function checkDown(name, now) {
    let next;
    try { readFocus ??= createFocusReader(); next = readFocus(); }
    catch (_) { next = null; }
    const typing = TYPING.test(name);
    if (!sameFocus(focus, next) || (!MODIFIER.test(name) && (!typing || shortcuts.size))) invalidate();
    focus = next;
    if (focus && !sameFocus(focus, blockedFocus)) blockedFocus = null;
    if (typing && !shortcuts.size && now >= freshUntil) { wanted = true; pump(); }
  }
  function key(code, name, down, paired) {
    const now = performance.now();
    if (automatic && !manual && !closed) {
      if (/^(?:Ctrl|Alt|Meta)(?:Right)?$/.test(name)) {
        if (down) shortcuts.add(code); else shortcuts.delete(code);
      }
      if (down) { lastKey = now; checkDown(name, now); }
    }
    let mask = null;
    if (manual) mask = 'hidden';
    else if (automatic && verdict === 'private' && (on || now < freshUntil)) { privateKey(now); mask = 'private'; }
    else if (automatic && (verdict !== 'public' || now >= freshUntil || (!down && !paired))) mask = 'pending';
    else if (on) mask = 'pending';
    // Never reveal the release of a masked press, including across a mode change.
    const previous = hiddenDown.get(code);
    if (down) {
      if (paired && previous && !mask) mask = 'pending';
      if (mask) hiddenDown.set(code, previous || mask);
    } else {
      if (previous === 'pending') mask = 'pending';
      else mask ||= previous || null;
      hiddenDown.delete(code);
    }
    return mask;
  }
  function configure(auto, always) {
    if (closed) return;
    automatic = auto && process.platform === 'win32';
    manual = always;
    invalidate();
    if (!automatic || manual) {
      retire();
      shortcuts.clear();
      holdUntil = crashes = spawnAt = 0;
      clearTimeout(holdTimer);
      holdTimer = null;
      publish(false);
    }
  }
  function reset() {
    invalidate();
    focus = null;
    hiddenDown.clear();
    shortcuts.clear();
  }
  function close() {
    closed = true;
    reset();
    clearTimeout(holdTimer);
    retire();
  }
  return { key, invalidate, configure, reset, close, get on() { return on; } };
}

module.exports = { createInputPrivacy };
