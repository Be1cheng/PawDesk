/* PawDesk - shared state and thread messages for the Windows input pump */
const path = require('node:path');
let system32;
function systemDll(name) {
  // Resolve Windows' kernel-owned SystemRoot link once, independently of the launch environment.
  system32 ??= require('node:fs').realpathSync.native('\\\\?\\GLOBALROOT\\SystemRoot\\System32');
  return path.join(system32, name);
}

const STOP = 0, LAST_PACKET = 1, PACKETS = 2, THREAD_ID = 3, REPORT_PACKET = 4, PROBE_TOKEN = 5;
const WM_QUIT = 0x0012, WM_CHECK_INPUT = 0x8001; // private WM_APP message
let postMessage;

function createSharedState() {
  const shared = new BigInt64Array(new SharedArrayBuffer(6 * BigInt64Array.BYTES_PER_ELEMENT));
  shared[PROBE_TOKEN] = require('node:crypto').randomBytes(8).readBigInt64LE() || 1n;
  return shared;
}

function inputNow() {
  return Number(process.hrtime.bigint() / 1000000n);
}

function postToWorker(shared, message, id = 0) {
  const tid = Number(Atomics.load(shared, THREAD_ID));
  if (!tid) return false;
  postMessage ??= require('koffi').load(systemDll('user32.dll')).func('int PostThreadMessageW(uint32_t thread, uint32_t msg, uintptr_t wp, intptr_t lp)');
  return !!postMessage(tid, message, id, message === WM_CHECK_INPUT ? Atomics.load(shared, PROBE_TOKEN) : 0);
}

function stopWorker(shared) {
  Atomics.store(shared, STOP, 1n);
  Atomics.notify(shared, STOP);
  postToWorker(shared, WM_QUIT);
}

module.exports = { STOP, LAST_PACKET, PACKETS, THREAD_ID, REPORT_PACKET, PROBE_TOKEN, WM_QUIT, WM_CHECK_INPUT, systemDll,
  createSharedState, inputNow, postToWorker, stopWorker };
