/* PawDesk - gate key names before they leave the main process. */
const path = require('node:path');
const { Worker } = require('node:worker_threads');
const { createFocusReader, sameFocus } = process.platform === 'win32' ? require('./privacy-worker') : {};
const MAC = process.platform === 'darwin';

const TYPING = /^(?:[A-Z0-9]|Numpad(?:\d|Decimal|Divide|Multiply|Add|Subtract)|Space|Backspace|Delete|Semicolon|Equal|Comma|Minus|Period|Slash|Backquote|BracketLeft|BracketRight|Backslash|Quote)$/;
const NATIVE_FRESH = 10000; // a native edit can still be switched to password style; recheck now and then
const DEADLINE = 350, SETTLE = 120, CONFIRM = 200, SHARED_FRESH = 1000, HOLD = 1500;
const PROACTIVE_INTERVAL = 500, COVER_FOCUS_INTERVAL = 200;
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

function nativePasswordReader() {
  const user = require('koffi').load(require('./rawinput-control').systemDll('user32.dll'));
  const style = user.func('int32_t GetWindowLongW(intptr_t hwnd, int index)');
  const className = user.func('int GetClassNameW(intptr_t hwnd, void *name, int size)');
  const name = Buffer.alloc(512);
  return hwnd => {
    if (!(style(hwnd, -16) & 0x20)) return false; // GWL_STYLE, ES_PASSWORD
    const count = className(hwnd, name, 256);
    return /^(?:Edit$|RichEdit\d*[AW]?$|WindowsForms\d+\.(?:Edit|RichEdit)\.)/i.test(name.toString('utf16le', 0, count * 2));
  };
}

function createInputPrivacy(onChange, log, canCheck = () => true) {
  let automatic = false, manual = false, closed = false, on = false;
  let secureInput;
  let readFocus, readPassword, focus, worker, pending, watchdog, checkTimer, coverTimer;
  let epoch = 0, serial = 0, checkAt = 0, freshUntil = 0, holdUntil = 0, lastKey = -Infinity;
  let verdict = 'pending', confirming = false, wanted, nontextFresh = SHARED_FRESH;
  let lastResult, lastProactive = -Infinity, coverUntil = 0;
  let sticky = [], blockedFocus, crashes = 0, spawnAt = 0;
  const retiring = new Set(), failures = new Map(), hiddenDown = new Map(), shortcuts = new Set(), alts = new Set();

  function publish(next) {
    if (next !== on) { on = next; onChange(on); }
  }
  function currentFocus() {
    try { readFocus ??= createFocusReader(); return readFocus(); }
    catch (_) { return null; }
  }
  function hasPasswordStyle(f) {
    try { readPassword ??= nativePasswordReader(); return readPassword(f.focus); }
    catch (_) { readPassword = () => false; return false; }
  }
  function clearCover() {
    clearTimeout(coverTimer);
    coverTimer = null;
    coverUntil = holdUntil = 0;
    publish(false);
  }
  function updateCover() {
    const left = Math.max(holdUntil, coverUntil) - performance.now();
    if (left <= 0) { clearCover(); return; }
    publish(true);
    if (!coverTimer) coverTimer = setTimeout(() => {
      coverTimer = null;
      // Only sample Win32 focus while covered. No idle UI Automation queries.
      if (observeFocus(currentFocus()) && !wanted) checkAt = performance.now() + SETTLE;
      updateCover();
    }, Math.min(COVER_FOCUS_INTERVAL, Math.ceil(left)));
  }
  function privateKey(now) {
    holdUntil = now + HOLD;
    updateCover();
  }
  function privateResult(now, until) {
    verdict = 'private';
    confirming = false;
    coverUntil = freshUntil = until;
    if (now - lastKey < 600) holdUntil = Math.max(holdUntil, lastKey + HOLD);
    updateCover();
  }
  function forgetVerdict() {
    epoch++;
    lastKey = -Infinity;
    confirming = false;
    verdict = 'pending';
    freshUntil = 0;
    nontextFresh = SHARED_FRESH;
  }
  function invalidate() {
    forgetVerdict();
    clearTimeout(checkTimer);
    checkTimer = wanted = null;
    checkAt = performance.now() + SETTLE;
  }
  function observeFocus(next) {
    if (sameFocus(focus, next)) return false;
    if (on && (!next || focus?.hwnd !== next.hwnd || focus?.pid !== next.pid)) clearCover();
    forgetVerdict();
    lastResult = null;
    focus = next;
    if (focus && !sameFocus(focus, blockedFocus)) blockedFocus = null;
    return true;
  }
  function focusKey(f) { return f.hwnd + ':' + f.pid + ':' + f.focus; }
  function failed(request) {
    const key = focusKey(request.focus);
    const level = Math.min((failures.get(key)?.level ?? -1) + 1, BACKOFF.length - 1);
    failures.delete(key);
    if (failures.size >= 32) failures.delete(failures.keys().next().value);
    failures.set(key, { level, until: performance.now() + BACKOFF[level] });
    if (sameFocus(focus, request.focus) && !(request.passwordUntil && request.epoch === epoch)) {
      forgetVerdict();
      coverUntil = 0;
      updateCover();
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
    const { focus: f, trigger, at } = pending;
    failed(pending);
    if (sameFocus(focus, f)) blockedFocus = f;
    retire();
    log?.('timeout', trigger, Math.round(performance.now() - at));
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
    log?.(reason, request.trigger, Math.round(now - request.at));
    if (request.epoch !== epoch || (request.trigger !== 'key' && !canCheck())) { pump(); return; }
    const next = currentFocus();
    if (!sameFocus(request.focus, next)) { observeFocus(next); pump(); return; }
    const demand = wanted || request;
    wanted = null;
    if (reason === 'unknown') { failed(request); return; }
    failures.delete(focusKey(request.focus));
    if (reason === 'public' || reason === 'nontext') {
      if (request.passwordUntil && hasPasswordStyle(focus)) return;
      if (!native && !confirming) {
        verdict = 'pending';
        freshUntil = 0;
        lastResult = null;
        confirming = true;
        wanted = { trigger: demand.trigger, at: demand.at };
        checkAt = now + CONFIRM;
        pump();
        return;
      }
      verdict = 'public';
      freshUntil = now + (native ? NATIVE_FRESH : reason === 'nontext' ? nontextFresh : SHARED_FRESH);
      nontextFresh = reason === 'nontext' ? Math.min(nontextFresh * 2, 16000) : SHARED_FRESH;
      coverUntil = 0;
      updateCover();
    } else {
      const until = now + (native ? NATIVE_FRESH : SHARED_FRESH);
      privateResult(now, Math.min(request.passwordUntil ?? Infinity, until));
    }
    confirming = false;
    lastResult = { focus, until: freshUntil };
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
  // Coalesce input while focus settles. Typing can bypass the proactive rate limit.
  function pump() {
    if (!wanted || closed || !automatic || manual || pending || checkTimer) return;
    const now = performance.now();
    const proactive = wanted.trigger !== 'key';
    if (proactive && !canCheck()) { wanted = null; return; }
    const due = proactive ? Math.max(checkAt, lastProactive + PROACTIVE_INTERVAL) : checkAt;
    if (now < due) {
      checkTimer = setTimeout(() => { checkTimer = null; pump(); }, Math.ceil(due - now));
      return;
    }
    observeFocus(currentFocus());
    if (!focus || now < freshUntil || sameFocus(blockedFocus, focus) || now < spawnAt ||
        now < (failures.get(focusKey(focus))?.until ?? 0) || retiring.size >= MAX_RETIRING ||
        (proactive && sameFocus(lastResult?.focus, focus) && now < lastResult.until)) { wanted = null; return; }
    try {
      const current = getWorker();
      pending = { ...wanted, id: ++serial, epoch, focus, deadline: now + DEADLINE };
      wanted = lastResult = null;
      if (proactive) lastProactive = now;
      current.postMessage({ id: serial, focus });
      watchdog = setTimeout(timeout, Math.max(0, pending.deadline - performance.now()));
      // A native password edit can cover immediately while UIA updates the sticky window.
      // A missing style or an unavailable API leaves the request pending.
      if (hasPasswordStyle(focus) && sameFocus(focus, currentFocus())) {
        const at = performance.now();
        pending.passwordUntil = at + NATIVE_FRESH;
        privateResult(at, pending.passwordUntil);
        lastResult = { focus, until: pending.passwordUntil };
        log?.('password-style', pending.trigger, Math.round(at - pending.at));
      }
    } catch (_) { retire(); crashed(); }
  }
  function proactive(trigger) {
    if (closed) return;
    if (MAC) { secureInput?.check(); return; }
    invalidate();
    if (!automatic || manual || !canCheck()) return;
    wanted = { trigger, at: performance.now() };
    pump();
  }
  function checkDown(name, now) {
    const changed = observeFocus(currentFocus());
    const typing = TYPING.test(name);
    if (!shortcuts.size && /^(?:Tab|Enter|NumpadEnter)$/.test(name)) { proactive('tab'); return; }
    if (changed || (!MODIFIER.test(name) && (!typing || shortcuts.size))) invalidate();
    if (typing && !shortcuts.size && now >= freshUntil) {
      lastKey = now;
      if (wanted?.trigger !== 'key') {
        clearTimeout(checkTimer);
        checkTimer = null;
        wanted = { trigger: 'key', at: now };
      }
      pump();
    }
  }
  function key(code, name, down, paired) {
    const now = performance.now();
    if (automatic && !manual && !closed) {
      if (/^(?:Ctrl|Meta)(?:Right)?$/.test(name)) {
        if (down) shortcuts.add(code); else shortcuts.delete(code);
      }
      if (/^Alt(?:Right)?$/.test(name)) { // AltGr and Alt + numpad codes type text: never a visible shortcut
        if (down) alts.add(code); else alts.delete(code);
      }
      if (down) checkDown(name, now);
    }
    let mask = null;
    if (manual) mask = 'hidden';
    else if (automatic && verdict === 'private' && (now < holdUntil || now < freshUntil)) { privateKey(now); mask = 'private'; }
    // A Ctrl / Alt / Win shortcut (Ctrl+C, Alt+Tab) is never typed text: show it even while the field is being
    // checked. It still counts as a possible focus change for the keys after it.
    else if (automatic && shortcuts.size && !alts.size && !hiddenDown.has(code)) mask = null;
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
    if (MAC) {
      manual = always;
      if (!auto || always) { secureInput?.stop(); return; }
      if (secureInput === undefined) {
        try {
          const { createSecureInputMonitor } = require('./secure-input-mac');
          secureInput = createSecureInputMonitor(publish, canCheck);
        } catch (err) {
          console.error('[privacy] Secure Event Input unavailable:', err.message);
          secureInput = null;
        }
      }
      secureInput?.start();
      return;
    }
    automatic = auto && process.platform === 'win32';
    manual = always;
    invalidate();
    lastResult = null;
    if (!automatic || manual) {
      retire();
      shortcuts.clear(); alts.clear();
      crashes = spawnAt = 0;
      clearCover();
    }
  }
  function reset() {
    if (MAC) secureInput?.reset();
    invalidate();
    focus = lastResult = null;
    clearCover();
    hiddenDown.clear();
    shortcuts.clear(); alts.clear();
  }
  function close() {
    closed = true;
    if (MAC) secureInput?.stop();
    reset();
    retire();
  }
  return { key, proactive, invalidate, configure, reset, close, get on() { return on; } };
}

module.exports = { createInputPrivacy };
