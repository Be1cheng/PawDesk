/* PawDesk - gate key names before they leave the main process. */
const path = require('node:path');
const { Worker } = require('node:worker_threads');
const { createFocusReader, sameFocus } = require('./privacy-worker');

const NAVIGATES = new Set(['Tab', 'Enter', 'NumpadEnter', 'Escape']);
const TYPING = /^(?:[A-Z0-9]|Numpad(?:\d|Decimal|Divide|Multiply|Add|Subtract)|Space|Backspace|Delete|Semicolon|Equal|Comma|Minus|Period|Slash|Backquote|BracketLeft|BracketRight|Backslash|Quote)$/;
// A public verdict is trusted for FRESH ms in a native edit (its own window), but only SHARED_FRESH ms in hosts
// where every field shares one window (browsers, Electron, XAML): a script can move focus without a click there.
const DEADLINE = 350, RETRY = 1000, FRESH = 3000, SHARED_FRESH = 1000, HOLD = 1500;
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
  let automatic = false, manual = false, on = false;
  let readFocus, focus, worker, pending, watchdog, holdTimer;
  let sticky = [], retiring = false;
  let epoch = 0, serial = 0, freshUntil = 0, retryAt = 0, holdUntil = 0, publicField = false, privateField = false, lastKey = 0;
  const hiddenDown = new Set();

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
    freshUntil = 0;
    publicField = privateField = false;
  }
  function failed() {
    publicField = privateField = false;
    freshUntil = 0;
    retryAt = performance.now() + RETRY;
  }
  function getWorker() {
    if (worker) return worker;
    const current = worker = startWorker(sticky);
    current.on('message', ({ id, reason, native, sticky: windows }) => {
      if (current !== worker || id !== pending?.id) return;
      if (windows) sticky = windows; // preserves password windows if a later provider hangs
      const request = pending;
      pending = null;
      clearTimeout(watchdog);
      if (request.epoch !== epoch || request.timedOut) return;
      if (performance.now() >= request.deadline || reason === 'unknown') { failed(); log?.('unknown'); return; }
      publicField = reason === 'public';
      privateField = !publicField;
      freshUntil = performance.now() + (native ? FRESH : SHARED_FRESH);
      // the key that started this check is already hidden; show the cover pose only for a confirmed private field
      if (privateField && performance.now() - lastKey < 600) privateKey(performance.now());
      log?.(reason);
    });
    const lost = () => {
      if (current !== worker) return;
      worker = pending = null;
      clearTimeout(watchdog);
      failed();
    };
    current.on('error', lost);
    current.on('exit', lost);
    current.unref();
    return current;
  }
  function request(now) {
    const current = getWorker();
    pending = { id: ++serial, epoch, deadline: now + DEADLINE };
    try { current.postMessage({ id: pending.id, focus }); }
    catch (err) { pending = null; throw err; }
    watchdog = setTimeout(() => {
      pending.timedOut = true;
      failed();
      log?.('timeout');
    }, Math.max(0, pending.deadline - performance.now()));
  }
  function checkDown(name, now) {
    try {
      readFocus ??= createFocusReader();
      const next = readFocus();
      // any key that can move the caret or focus (Tab, arrows, PageUp, F-keys, shortcuts) asks again before the next typed key
      if (!sameFocus(focus, next) || NAVIGATES.has(name) || (!TYPING.test(name) && !MODIFIER.test(name))) invalidate();
      focus = next;
      if (focus && now >= freshUntil && now >= retryAt && TYPING.test(name)) {
        if (pending?.timedOut && !retiring) {
          // A provider can outlive both COM timeouts. Don't queue newer keys behind it.
          retiring = true;
          worker.postMessage({ id: 0 }); // release COM on its owning thread once the provider returns
          worker.once('exit', () => { retiring = false; });
          worker = pending = null;
        }
        if (!pending) request(now);
      }
    } catch (_) { failed(); }
  }
  function key(code, name, down, paired) {
    const now = performance.now();
    if (automatic && !manual && down) checkDown(name, now);
    if (down) lastKey = now;
    // keys stay hidden while a field is unclassified or private; the cat covers its eyes only for a confirmed private field
    const sensitive = manual || (automatic && (!publicField || now >= freshUntil || (!down && !paired)));
    if (automatic && !manual && privateField && now < freshUntil) privateKey(now);
    const hidden = sensitive || on || hiddenDown.has(code);
    if (down && hidden) hiddenDown.add(code);
    if (!down) hiddenDown.delete(code);
    return hidden;
  }
  function configure(auto, always) {
    automatic = auto && process.platform === 'win32';
    manual = always;
    invalidate();
    publish(automatic && !manual && performance.now() < holdUntil); // always-private mode keeps its own look
  }
  function reset() {
    invalidate();
    focus = null;
    hiddenDown.clear();
  }
  function close() {
    clearTimeout(holdTimer);
    clearTimeout(watchdog);
    worker?.postMessage({ id: 0 });
    worker = pending = null;
  }
  return { key, invalidate, configure, reset, close, get on() { return on; } };
}

module.exports = { createInputPrivacy };
