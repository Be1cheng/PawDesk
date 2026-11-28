// Run with plain Node on an interactive Windows x64 desktop.
const assert = require('node:assert/strict');
const path = require('node:path');
const { Worker } = require('node:worker_threads');
const koffi = require('koffi');
const { createSharedState, stopWorker, systemDll } = require('../src/main/rawinput-control');

const sendInput = koffi.load(systemDll('user32.dll')).func('uint32_t SendInput(uint32_t count, const void *inputs, int size)');
const lastError = koffi.load(systemDll('kernel32.dll')).func('uint32_t GetLastError()');
const shared = createSharedState();
const worker = new Worker(path.join(__dirname, '../src/main/rawinput-worker.js'), { workerData: shared.buffer });
const F24 = 0x6b; // uiohook-compatible keycode delivered to the main process
let sawDown = false, sawUp = false, stopAt;

function stop() {
  if (stopAt !== undefined) return;
  stopAt = performance.now();
  stopWorker(shared);
  setTimeout(() => { console.error('Worker did not exit'); process.exit(1); }, 1500).unref();
}

const deadline = setTimeout(() => {
  console.error('Timed out waiting for F24 down and up');
  process.exitCode = 1;
  stop();
}, 4000);

worker.on('message', message => {
  if (message === 'ready') {
    console.log('Raw Input registered');
    const size = 40; // x64 INPUT with its KEYBDINPUT union at offset 8
    const inputs = Buffer.alloc(2 * size);
    for (const offset of [0, size]) {
      inputs.writeUInt32LE(1, offset); // INPUT_KEYBOARD
      inputs.writeUInt16LE(0x76, offset + 10);
      inputs.writeUInt32LE(offset ? 0x0a : 0x08, offset + 12); // SCANCODE, then SCANCODE | KEYUP
    }
    const sent = sendInput(2, inputs, size);
    if (sent !== 2) {
      console.error(`SendInput failed (Win32 ${lastError()})`);
      if (sent === 1) sendInput(1, inputs.subarray(size), size);
      process.exitCode = 1;
      stop();
    }
  } else if (Array.isArray(message)) {
    for (const [type, key] of message) {
      if (key !== F24) continue;
      if (type === 'kd') sawDown = true;
      if (type === 'ku' && sawDown) sawUp = true;
    }
    if (sawUp) {
      clearTimeout(deadline);
      console.log('Received F24 down and up');
      stop();
    }
  }
});

worker.on('exit', code => {
  clearTimeout(deadline);
  assert.equal(code, 0);
  assert.notEqual(stopAt, undefined, 'Worker exited before stop');
  const elapsed = performance.now() - stopAt;
  console.log(`Stop to exit: ${elapsed.toFixed(1)} ms`);
  assert(elapsed < 200, 'Worker shutdown exceeded 200 ms');
  if (!sawDown || !sawUp) process.exitCode = 1;
});
