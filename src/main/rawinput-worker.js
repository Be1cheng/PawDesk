/* PawDesk - Windows Raw Input message pump */
const { parentPort, workerData } = require('node:worker_threads');
const koffi = require('koffi');
const { rawKeycode } = require('./input-keys');
const { STOP, LAST_PACKET, PACKETS, THREAD_ID, REPORT_PACKET, PROBE_TOKEN, systemDll, WM_QUIT, WM_CHECK_INPUT, inputNow } = require('./rawinput-control');

const WM_INPUT = 0x00ff;
const RIDEV_REMOVE = 0x0001;
const RIDEV_INPUTSINK = 0x0100;
const RID_INPUT = 0x10000003;
const QS_MESSAGES = 0x0400 | 0x0100 | 0x0040 | 0x0008; // raw input, posted and sent messages
const MWMO_INPUTAVAILABLE = 0x0004;
const UINT_ERROR = 0xffffffff;
const HEADER_SIZE = 24;
const DEVICE_SIZE = 16;

if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('Raw Input requires Windows x64');
const user32 = koffi.load(systemDll('user32.dll'));
const kernel32 = koffi.load(systemDll('kernel32.dll'));
const createWindow = user32.func('intptr_t CreateWindowExW(uint32_t exStyle, str16 className, str16 name, uint32_t style, int x, int y, int w, int h, intptr_t parent, intptr_t menu, intptr_t instance, void *param)');
const destroyWindow = user32.func('int DestroyWindow(intptr_t hwnd)');
const registerDevices = user32.func('int RegisterRawInputDevices(const void *devices, uint32_t count, uint32_t size)');
const registeredDevices = user32.func('uint32_t GetRegisteredRawInputDevices(void *devices, uint32_t *count, uint32_t size)');
const getSystemMetrics = user32.func('int GetSystemMetrics(int index)');
const getThreadId = kernel32.func('uint32_t GetCurrentThreadId()');
const waitForMessages = user32.func('uint32_t MsgWaitForMultipleObjectsEx(uint32_t count, void *handles, uint32_t ms, uint32_t mask, uint32_t flags)');
const peekMessage = user32.func('int PeekMessageW(void *msg, intptr_t hwnd, uint32_t first, uint32_t last, uint32_t remove)');
const dispatchMessage = user32.func('intptr_t DispatchMessageW(const void *msg)');
const defWindowProc = user32.func('intptr_t DefWindowProcW(intptr_t hwnd, uint32_t msg, uintptr_t wparam, intptr_t lparam)');
const getRawBuffer = user32.func('uint32_t GetRawInputBuffer(void *data, uint32_t *size, uint32_t headerSize)');
const getRawData = user32.func('uint32_t GetRawInputData(intptr_t input, uint32_t command, void *data, uint32_t *size, uint32_t headerSize)');
const getCursor = user32.func('int GetPhysicalCursorPos(void *point)');
const getLastError = kernel32.func('uint32_t GetLastError()');

const state = new BigInt64Array(workerData);
const stopping = () => Atomics.load(state, STOP) !== 0n;
const message = Buffer.alloc(48); // x64 MSG
const data = Buffer.alloc(64 * 1024);
const size = Buffer.alloc(4);
const point = Buffer.alloc(8);

function win32Error(api) {
  return new Error(`${api} failed (Win32 ${getLastError()})`);
}

function register(hwnd, flags) {
  const devices = Buffer.alloc(2 * DEVICE_SIZE);
  for (const [i, usage] of [0x06, 0x02].entries()) {
    const offset = i * DEVICE_SIZE;
    devices.writeUInt16LE(0x01, offset);
    devices.writeUInt16LE(usage, offset + 2);
    devices.writeUInt32LE(flags, offset + 4);
    devices.writeBigInt64LE(BigInt(hwnd), offset + 8);
  }
  return registerDevices(devices, 2, DEVICE_SIZE);
}

function readMouse(offset, events) {
  // The button union is DWORD-aligned after the USHORT usFlags.
  const flags = data.readUInt16LE(offset + 4);
  if (!flags) return;
  const swapped = (flags & 0xf) && getSystemMetrics(23); // SM_SWAPBUTTON
  for (let i = 0; i < 5; i++) {
    const button = swapped && i < 2 ? 2 - i : i + 1;
    if (flags & (1 << (2 * i))) {
      const event = ['md', button];
      if (getCursor(point)) event.push(point.readInt32LE(0), point.readInt32LE(4));
      events.push(event);
    }
    if (flags & (2 << (2 * i))) events.push(['mu', button]);
  }
  if (flags & 0x0400) events.push(['wh', data.readInt16LE(offset + 6), 0]);
  if (flags & 0x0800) events.push(['wh', data.readInt16LE(offset + 6), 1]);
}

function readPacket(offset, length, events) {
  const type = data.readUInt32LE(offset);
  const body = offset + HEADER_SIZE;
  if (type === 0 && length >= HEADER_SIZE + 24) readMouse(body, events);
  if (type === 1 && length >= HEADER_SIZE + 16) {
    const flags = data.readUInt16LE(body + 2);
    const code = rawKeycode(data.readUInt16LE(body), flags, data.readUInt16LE(body + 6));
    if (code !== null) events.push([flags & 1 ? 'ku' : 'kd', code]);
  }
}

function recordPackets(count) {
  Atomics.add(state, PACKETS, BigInt(count));
  Atomics.store(state, LAST_PACKET, BigInt(inputNow()));
  // Motion-only batches normally stay off the parent thread.
  if (Atomics.load(state, REPORT_PACKET) && Atomics.exchange(state, REPORT_PACKET, 0n)) parentPort.postMessage('packet');
}

function drainBuffer(events) {
  for (let batch = 0; batch < 16 && !stopping(); batch++) {
    size.writeUInt32LE(data.length);
    const count = getRawBuffer(data, size, HEADER_SIZE);
    if (!count) return true;
    if (count === UINT_ERROR) return false;
    recordPackets(count);
    let offset = 0;
    for (let i = 0; i < count; i++) {
      if (offset + HEADER_SIZE > data.length) return false;
      const length = data.readUInt32LE(offset + 4);
      if (length < HEADER_SIZE || offset + length > data.length) return false;
      readPacket(offset, length, events);
      offset += (length + 7) & ~7; // NEXTRAWINPUTBLOCK on x64
    }
  }
  return true;
}

function drainMessages(events) {
  let count = 0;
  for (let i = 0; i < 512 && !stopping() && peekMessage(message, 0, WM_INPUT, WM_INPUT, 1); i++) {
    if (message.readUInt32LE(8) === WM_QUIT) continue;
    const raw = message.readBigInt64LE(24);
    size.writeUInt32LE(data.length);
    const length = getRawData(raw, RID_INPUT, data, size, HEADER_SIZE);
    if (length >= HEADER_SIZE && length <= data.length) {
      count++;
      readPacket(0, length, events);
    }
    defWindowProc(message.readBigInt64LE(0), WM_INPUT, message.readBigUInt64LE(16), raw);
  }
  if (count) recordPackets(count);
}

function registrationsIntact(hwnd) {
  const count = Buffer.alloc(4);
  if (registeredDevices(null, count, DEVICE_SIZE) === UINT_ERROR) return null;
  if (!count.readUInt32LE()) return false;
  const devices = Buffer.alloc(count.readUInt32LE() * DEVICE_SIZE);
  const n = registeredDevices(devices, count, DEVICE_SIZE);
  if (n === UINT_ERROR) return null;
  let mouse = false, keyboard = false;
  for (let i = 0; i < n; i++) {
    const offset = i * DEVICE_SIZE;
    if (devices.readUInt16LE(offset) !== 1 || !(devices.readUInt32LE(offset + 4) & RIDEV_INPUTSINK) ||
        devices.readBigInt64LE(offset + 8) !== BigInt(hwnd)) continue;
    if (devices.readUInt16LE(offset + 2) === 2) mouse = true;
    if (devices.readUInt16LE(offset + 2) === 6) keyboard = true;
  }
  return mouse && keyboard;
}

function pumpMessages(hwnd) {
  for (let i = 0; i < 64 && !stopping(); i++) {
    if (!peekMessage(message, 0, 0, WM_INPUT - 1, 1) && !peekMessage(message, 0, WM_INPUT + 1, 0xffff, 1)) return;
    const msg = message.readUInt32LE(8);
    if (msg === WM_QUIT) continue;
    if (msg === WM_CHECK_INPUT && !message.readBigInt64LE(0)) {
      if (message.readBigInt64LE(24) !== Atomics.load(state, PROBE_TOKEN)) continue;
      parentPort.postMessage({ probe: Number(message.readBigUInt64LE(16)), registered: registrationsIntact(hwnd) });
    } else dispatchMessage(message);
  }
}

function run() {
  if (stopping()) return;
  const hwnd = createWindow(0, 'STATIC', null, 0, 0, 0, 0, 0, -3, 0, 0, null); // HWND_MESSAGE
  if (!hwnd) throw win32Error('CreateWindowExW');
  let registered = false;
  try {
    Atomics.store(state, THREAD_ID, BigInt(getThreadId())); // the window has created the thread's queue
    registered = register(hwnd, RIDEV_INPUTSINK);
    if (!registered) throw win32Error('RegisterRawInputDevices');
    parentPort.postMessage('ready');
    let buffered = true;
    while (!stopping()) {
      const wake = waitForMessages(0, null, 0xffffffff, QS_MESSAGES, MWMO_INPUTAVAILABLE);
      if (wake === UINT_ERROR) throw win32Error('MsgWaitForMultipleObjectsEx');
      if (wake !== 0 || stopping()) continue;
      Atomics.wait(state, STOP, 0n, 4); // coalesce high-rate mouse traffic before reading
      const events = [];
      if (buffered) buffered = drainBuffer(events);
      if (!buffered) drainMessages(events);
      if (events.length && !stopping()) parentPort.postMessage(events);
      pumpMessages(hwnd);
    }
  } finally {
    Atomics.store(state, THREAD_ID, 0n);
    if (registered) register(0, RIDEV_REMOVE);
    destroyWindow(hwnd);
  }
}

run();
