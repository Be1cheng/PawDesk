/* PawDesk - shared state and thread messages for the Windows input pump */
const STOP = 0, LAST_PACKET = 1, PACKETS = 2, THREAD_ID = 3, REPORT_PACKET = 4;
const WM_QUIT = 0x0012, WM_CHECK_INPUT = 0x8001; // private WM_APP message
let postMessage;

function createSharedState() {
  return new BigInt64Array(new SharedArrayBuffer(5 * BigInt64Array.BYTES_PER_ELEMENT));
}

function inputNow() {
  return Number(process.hrtime.bigint() / 1000000n);
}

function postToWorker(shared, message, id = 0) {
  const tid = Number(Atomics.load(shared, THREAD_ID));
  if (!tid) return false;
  postMessage ??= require('koffi').load('user32.dll').func('int PostThreadMessageW(uint32_t thread, uint32_t msg, uintptr_t wp, intptr_t lp)');
  return !!postMessage(tid, message, id, 0);
}

function stopWorker(shared) {
  Atomics.store(shared, STOP, 1n);
  Atomics.notify(shared, STOP);
  postToWorker(shared, WM_QUIT);
}

module.exports = { STOP, LAST_PACKET, PACKETS, THREAD_ID, REPORT_PACKET, WM_QUIT, WM_CHECK_INPUT,
  createSharedState, inputNow, postToWorker, stopWorker };
