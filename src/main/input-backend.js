/* PawDesk - global input sources and watchdog */
const path = require('node:path');
const { Worker } = require('node:worker_threads');
const MAC = process.platform === 'darwin';
const {
  systemDll, LAST_PACKET, REPORT_PACKET, WM_CHECK_INPUT, createSharedState,
  inputNow = () => performance.now(), postToWorker, stopWorker,
} = MAC ? {} : require('./rawinput-control');

const WINDOWS = process.platform === 'win32';
const RAW_SUPPORTED = WINDOWS && process.arch === 'x64';
const STALE_MS = 5000;
const RETRY_MS = [1000, 3000, 10000];
const HOOK_EVENTS = { 4: 'kd', 5: 'ku', 7: 'md', 8: 'mu', 9: 'mm', 11: 'wh' };

function createElevationCheck() {
  const koffi = require('koffi');
  const user = koffi.load(systemDll('user32.dll'));
  const kernel = koffi.load(systemDll('kernel32.dll'));
  const advapi = koffi.load(systemDll('advapi32.dll'));
  const foreground = user.func('intptr_t GetForegroundWindow()');
  const windowProcess = user.func('uint32_t GetWindowThreadProcessId(intptr_t hwnd, uint32_t *pid)');
  const openProcess = kernel.func('void *OpenProcess(uint32_t access, int inherit, uint32_t pid)');
  const closeHandle = kernel.func('int CloseHandle(void *handle)');
  const currentProcess = kernel.func('void *GetCurrentProcess()');
  const openToken = advapi.func('int OpenProcessToken(void *process, uint32_t access, _Out_ void **token)');
  const tokenInfo = advapi.func('int GetTokenInformation(void *token, int infoClass, void *info, uint32_t size, uint32_t *written)');
  const subCount = advapi.func('void *GetSidSubAuthorityCount(void *sid)');
  const subAuthority = advapi.func('void *GetSidSubAuthority(void *sid, uint32_t index)');
  const pid = Buffer.alloc(4), label = Buffer.alloc(128), written = Buffer.alloc(4);

  function integrity(processHandle, allowElevation) {
    const token = [null];
    if (!openToken(processHandle, 0x0008, token)) return null; // TOKEN_QUERY
    try {
      if (tokenInfo(token[0], 25, label, label.length, written)) { // TokenIntegrityLevel
        const sid = koffi.decode(label, 'void *');
        const countPtr = sid && subCount(sid);
        const count = countPtr && koffi.decode(countPtr, 'uint8_t');
        const authority = count && subAuthority(sid, count - 1);
        return authority ? koffi.decode(authority, 'uint32_t') : null;
      }
      // An unreadable label alone says nothing about a protected foreground process.
      if (allowElevation && tokenInfo(token[0], 20, label, 4, written) && label.readUInt32LE()) return 0x3000;
      return null;
    } finally {
      closeHandle(token[0]);
    }
  }

  const own = integrity(currentProcess(), false);
  return () => {
    const hwnd = foreground();
    if (own === null || !hwnd || !windowProcess(hwnd, pid)) return false;
    const processHandle = openProcess(0x1000, 0, pid.readUInt32LE()); // PROCESS_QUERY_LIMITED_INFORMATION
    if (!processHandle) return false;
    try {
      const level = integrity(processHandle, own < 0x3000);
      return level !== null && level > own;
    } finally {
      closeHandle(processHandle);
    }
  };
}

function createInputBackend({ log, allowProbe = false, recentActivity, onInput, onState, onFailure }) {
  let wanted = false, useRaw = RAW_SUPPORTED, source = null, closing = null;
  let state = 'off', watchdog = null, retry = null, retryStep = 0, logTimer = null;
  let rawFailures = 0, probeId = 0, retiring = false, elevationCheck, getKeyState, hookClock;
  let accessibilityPrompted = false, accessibilityTimer = null;
  const counts = { kd: 0, ku: 0, md: 0, mu: 0, wh: 0 };

  function ctrlIsDown() {
    if (!source?.worker || state !== 'running') return true;
    try {
      getKeyState ??= require('koffi').load(systemDll('user32.dll')).func('int16_t GetAsyncKeyState(int key)');
      return getKeyState(0x11) < 0; // VK_CONTROL, either side
    } catch (err) {
      log?.(`Ctrl state check failed: ${err.message}`);
      getKeyState = () => -1;
      return true;
    }
  }

  function elevatedForeground() {
    if (!WINDOWS) return false;
    try {
      elevationCheck ??= createElevationCheck();
      return elevationCheck();
    } catch (err) {
      log?.(`foreground check failed: ${err.message}`);
      elevationCheck = () => false;
      return false;
    }
  }

  function setState(next) {
    if (next === state) return;
    state = next;
    log?.(`watchdog ${state}`);
    onState(state);
  }

  function deliver(type, event) {
    if (log && type !== 'mm') counts[type]++;
    onInput(type, event);
  }

  function markReady(current) {
    clearTimeout(current.deadline);
    current.ready = true;
    current.startedAt = inputNow();
    const name = current.worker ? 'Raw Input' : 'uiohook';
    log?.(`backend ${name}`);
    if (allowProbe && process.env.PAWDESK_INPUT_PROBE) {
      try { require('node:fs').writeFileSync(process.env.PAWDESK_INPUT_PROBE, name + '\n'); }
      catch (err) { console.error('[hook] input probe:', err.message); }
    }
    setState('running');
  }

  function startRaw() {
    const shared = createSharedState();
    const dir = __dirname.replace(/([/\\])app\.asar(?=[/\\])/, '$1app.asar.unpacked');
    const worker = new Worker(path.join(dir, 'rawinput-worker.js'), { workerData: shared.buffer });
    const current = source = { worker, shared, wheel: [0, 0] };
    current.deadline = setTimeout(() => failRaw(current, new Error('Raw Input startup timed out')), 4000);
    current.exited = new Promise(resolve => worker.once('exit', code => {
      resolve();
      failRaw(current, new Error(`Raw Input worker exited (${code})`));
    }));
    worker.on('error', err => failRaw(current, err));
    worker.on('message', message => {
      if (source !== current) return;
      if (message === 'ready') { markReady(current); return; }
      if (message.probe) {
        if (message.probe === current.probe) current.pumpHealthy = message.registered !== false;
        return;
      }
      if (state !== 'running') setState('running');
      if (message === 'packet') return;
      for (const [type, value, x, y] of message) {
        if (type === 'wh') {
          const delta = current.wheel[x] + value;
          current.wheel[x] = delta % 120;
          const rotation = Math.trunc(delta / (x ? 120 : -120));
          if (rotation) deliver(type, { rotation });
        } else if (type === 'kd' || type === 'ku') {
          deliver(type, { keycode: value });
        } else {
          deliver(type, { button: value, x, y });
        }
      }
    });
  }

  function startFallback() {
    delete process.env.UIOHOOK_NAPI_PREBUILD;
    const { uIOhook } = require('uiohook-napi');
    const current = source = { hook: uIOhook, startedAt: inputNow() };
    if (WINDOWS && hookClock === undefined) {
      try { hookClock = require('koffi').load(systemDll('kernel32.dll')).func('uint32_t GetTickCount()'); }
      catch (_) { hookClock = null; }
    }
    const tick = hookClock?.();
    current.listener = event => {
      if (source !== current) return;
      const now = inputNow();
      // The native callback queue can still hold events from before this start.
      if (tick != null && now - current.startedAt < STALE_MS && ((event.time - tick) | 0) < 0) return;
      current.lastPacket = now;
      if (state !== 'running') setState('running');
      const type = HOOK_EVENTS[event.type];
      if (type) deliver(type, event);
    };
    uIOhook.on('input', current.listener);
    try { uIOhook.start(); }
    catch (err) { uIOhook.off('input', current.listener); source = null; throw err; }
    markReady(current);
  }

  function waitForAccessibility() {
    const { accessibility } = require('./permissions-mac');
    if (accessibility()) return false;
    if (!accessibilityPrompted) {
      accessibilityPrompted = true;
      if (accessibility(true)) return false;
    }
    clearInterval(watchdog);
    watchdog = null;
    accessibilityTimer = setTimeout(() => {
      accessibilityTimer = null;
      start();
    }, 3000);
    return true;
  }

  function start() {
    if (!wanted || source || closing || (retiring && useRaw) || retry || state === 'failed') return;
    if (MAC) {
      if (accessibilityTimer || waitForAccessibility()) return;
      watchdog ??= setInterval(checkHealth, 4000);
    }
    setState('starting');
    if (useRaw) {
      try { startRaw(); return; }
      catch (err) { useRaw = false; log?.(`Raw Input unavailable: ${err.message}`); }
    }
    try { startFallback(); }
    catch (err) {
      clearInterval(watchdog);
      setState('failed');
      onFailure(err);
    }
  }

  function closeSource() {
    const current = source;
    source = null;
    if (!current) return closing;
    if (current.hook) {
      current.hook.off('input', current.listener);
      try { current.hook.stop(); } catch (err) { console.error('[hook]', err.message); }
      return null;
    }
    clearTimeout(current.deadline);
    if (current.worker.threadId !== -1) {
      try { stopWorker(current.shared); } catch (err) { log?.(err.message); }
    }
    retiring = true;
    let deadline;
    const timeout = new Promise(resolve => {
      deadline = setTimeout(() => {
        log?.('Raw Input worker stop timed out');
        current.worker.terminate().catch(err => console.error('[hook]', err.message));
        current.worker.unref();
        resolve();
      }, 1500);
    });
    // A late teardown must finish unregistering before another worker registers.
    current.exited.then(() => { retiring = false; start(); });
    closing = Promise.race([current.exited, timeout]).then(() => {
      clearTimeout(deadline);
      closing = null;
      start();
    });
    return closing;
  }

  function failRaw(current, err) {
    if (source !== current) return;
    log?.(err.message);
    clearTimeout(retry); retry = null;
    if (!current.ready) {
      useRaw = false;
    } else {
      countRawFailure();
      setState('retrying');
      scheduleRestart(null);
    }
    closeSource();
  }

  function countRawFailure() {
    if (++rawFailures < RETRY_MS.length) return;
    useRaw = false;
    log?.('Raw Input recovery exhausted; switching to uiohook');
  }

  function lastPacket(current) {
    return current.worker ? Number(Atomics.load(current.shared, LAST_PACKET)) : current.lastPacket || 0;
  }

  function blockInput(current, packetAt) {
    clearTimeout(retry); retry = null;
    if (current.worker) {
      Atomics.store(current.shared, REPORT_PACKET, 1n);
      if (lastPacket(current) !== packetAt) return;
    }
    setState('elevated');
  }

  function scheduleRestart(current, activity, packetAt) {
    if (retry) return;
    if (current?.worker && activity === 'cursor') {
      current.probe = ++probeId;
      current.pumpHealthy = false;
      try { postToWorker(current.shared, WM_CHECK_INPUT, current.probe); }
      catch (err) { log?.(err.message); return; }
    }
    const delay = RETRY_MS[Math.min(retryStep++, RETRY_MS.length - 1)];
    log?.(`watchdog retry in ${delay} ms`);
    retry = setTimeout(() => {
      retry = null;
      if (current) {
        if (source !== current) return;
        const last = Math.max(packetAt, current.startedAt);
        const evidence = recentActivity(last, inputNow());
        const failedProbe = activity === 'cursor' && !current.pumpHealthy;
        if (lastPacket(current) !== packetAt || !(evidence === 'keyboard' || (evidence === 'cursor' && failedProbe))) {
          retryStep = 0;
          return;
        }
        if (elevatedForeground()) { blockInput(current, packetAt); return; }
        if (lastPacket(current) !== packetAt) return;
        setState('retrying');
        closeSource();
      }
      start();
    }, delay);
  }

  function checkHealth() {
    const now = inputNow();
    if (!source?.ready) return;
    if (state === 'elevated') {
      if (elevatedForeground()) return;
      source.startedAt = now;
      setState('running');
      return;
    }
    const packetAt = lastPacket(source);
    if (packetAt && packetAt !== source.observedPacket) {
      source.observedPacket = packetAt;
      retryStep = 0;
    }
    const last = Math.max(packetAt, source.startedAt);
    if (source.worker && now - source.startedAt > 60000 && now - packetAt < STALE_MS) rawFailures = 0;
    if (now - last < STALE_MS || retry) return;
    const activity = recentActivity(last, now);
    if (!activity) return;
    if (elevatedForeground()) blockInput(source, packetAt);
    else if (source.worker || activity === 'keyboard') scheduleRestart(source, activity, packetAt);
  }

  function setWanted(want) {
    if (want === wanted) return closing;
    wanted = want;
    if (want) {
      useRaw = RAW_SUPPORTED;
      retryStep = 0;
      rawFailures = 0;
      if (!MAC) watchdog = setInterval(checkHealth, 4000);
      if (log) logTimer = setInterval(() => {
        log(`events kd=${counts.kd} ku=${counts.ku} md=${counts.md} mu=${counts.mu} wh=${counts.wh}`);
        for (const type of Object.keys(counts)) counts[type] = 0;
      }, 1000);
      start();
    } else {
      clearInterval(watchdog);
      if (MAC) {
        clearTimeout(accessibilityTimer);
        accessibilityTimer = null;
        watchdog = null;
      }
      clearInterval(logTimer);
      clearTimeout(retry); retry = null;
      setState('off');
      return closeSource();
    }
  }

  function retryAccessibility() {
    if (!accessibilityTimer) return;
    clearTimeout(accessibilityTimer);
    accessibilityTimer = null;
    start();
  }

  return MAC ? { setWanted, ctrlIsDown, retryAccessibility } : { setWanted, ctrlIsDown };
}

module.exports = { createInputBackend, inputNow };
