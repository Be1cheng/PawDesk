/* PawDesk - on-demand Windows focus classification. Only the worker initializes COM. */
const path = require('node:path');
const { isMainThread, parentPort, workerData } = require('node:worker_threads');
// Packaged Node workers can load the native dependencies from the unpacked tree.
const localRequire = workerData?.moduleDir
  ? require('node:module').createRequire(path.join(workerData.moduleDir, 'privacy-worker.js')) : require;
const { systemDll } = localRequire('./rawinput-control');

const PRIVATE_PROCESSES = new Set(['1password', 'bitwarden', 'keepass', 'keepassxc', 'dashlane', 'enpass',
  'nordpass', 'lastpass', 'credentialuibroker', 'consent', 'logonui']);
const CODE_EDITORS = new Set(['code', 'cursor', 'devenv', 'idea64', 'pycharm64', 'webstorm64', 'sublime_text', 'notepad++']);
const LOGIN = /登录|登陆|注册(?!表)|\b(?:sign ?in|log ?in|sign ?up|register)\b/i;
const PRIVATE_TITLE = /密码|验证码|支付|收银台|网上银行|\b(?:password|checkout|payment|online banking)\b/i;
const PRIVATE_FIELD = /密码|账号|帐号|用户名|验证码|校验码|动态码|身份证|银行卡|卡号|支付|\b(?:password|passwd|pwd|account|user ?(?:name|id)|login id|pin(?: ?code)?|passcode|(?:verification|security|auth|sms) code|one time code|otp|2 ?fa|totp|mfa|card ?number|(?:credit|debit) card|cvv|cvc|ssn|iban)\b/i;
const CONTACT = /手机|邮箱|\b(?:e ?mail|phone|mobile)\b/i;
const SEARCH = /search|搜索|find|filter|query/i;
// strong words count even inside identifiers such as userPassword1 or txtPwd
const STRONG_FIELD = /password|passwd|passcode|pwd|密码/i;
const SHARED_HOST = /^(?:Chrome_|Mozilla|HwndWrapper|ApplicationFrame|Windows\.UI\.|Microsoft\.UI\.|WindowsForms\d+\.Window\.)/i;

function tokens(text) {
  return text.replace(/([A-Z])([A-Z][a-z])/g, '$1 $2').replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([a-z])(\d)/gi, '$1 $2').replace(/(\d)([a-z])/gi, '$1 $2')
    .replace(/[\s_\p{P}]+/gu, ' ').trim();
}

function createFocusReader() {
  const koffi = localRequire('koffi');
  const user = koffi.load(systemDll('user32.dll'));
  const foreground = user.func('intptr_t GetForegroundWindow()');
  const windowThread = user.func('uint32_t GetWindowThreadProcessId(intptr_t hwnd, uint32_t *pid)');
  const threadInfo = user.func('int GetGUIThreadInfo(uint32_t thread, void *info)');
  const size = koffi.sizeof('void *');
  const info = Buffer.alloc(8 + 6 * size + 16), pid = Buffer.alloc(4);
  info.writeUInt32LE(info.length);
  const focused = thread => threadInfo(thread, info) && (size === 8 ? Number(info.readBigUInt64LE(16)) : info.readUInt32LE(12));
  return () => {
    const hwnd = foreground();
    if (!hwnd) return null;
    let focus = focused(0);
    if (!focus) {
      const thread = windowThread(hwnd, null);
      focus = thread && focused(thread);
    }
    return focus && windowThread(focus, pid) ? { hwnd, pid: pid.readUInt32LE(), focus } : null;
  };
}

function sameFocus(a, b) {
  return !!a && !!b && a.hwnd === b.hwnd && a.pid === b.pid && a.focus === b.focus;
}

function createClassifier() {
  const koffi = localRequire('koffi');
  const user = koffi.load(systemDll('user32.dll'));
  const kernel = koffi.load(systemDll('kernel32.dll'));
  const ole = koffi.load(systemDll('ole32.dll')), automation = koffi.load(systemDll('oleaut32.dll'));
  const initialize = ole.func('int32_t CoInitializeEx(void *reserved, uint32_t mode)');
  const uninitialize = ole.func('void CoUninitialize()');
  const guid = ole.func('int32_t CLSIDFromString(str16 text, void *guid)');
  const create = ole.func('int32_t CoCreateInstance(void *clsid, void *outer, uint32_t context, void *iid, _Out_ void **out)');
  const freeString = automation.func('void SysFreeString(void *str)');
  const stringLength = automation.func('uint32_t SysStringLen(void *str)');
  const clearVariant = automation.func('int32_t VariantClear(void *value)');
  const open = kernel.func('void *OpenProcess(uint32_t access, int inherit, uint32_t pid)');
  const close = kernel.func('int CloseHandle(void *handle)');
  const imageName = kernel.func('int QueryFullProcessImageNameW(void *process, uint32_t flags, void *name, uint32_t *size)');
  const windowText = user.func('int GetWindowTextW(intptr_t hwnd, void *text, int size)');
  const className = user.func('int GetClassNameW(intptr_t hwnd, void *text, int size)');
  const readFocus = createFocusReader(), sticky = new Map(workerData?.sticky);
  const size = koffi.sizeof('void *'), text = Buffer.alloc(65536), length = Buffer.alloc(4);

  // Slot numbers include IUnknown and all inherited methods in UIAutomationClient.h.
  function method(slot, result, args) {
    const proto = koffi.proto('__stdcall', null, result, ['void *', ...args]);
    return (self, ...values) => {
      const table = koffi.decode(self, 'void *');
      return koffi.call(koffi.decode(table, slot * size, 'void *'), proto, self, ...values);
    };
  }
  const release = method(2, 'uint32_t', []);
  const connectionTimeout = method(61, 'int32_t', ['uint32_t']);
  const transactionTimeout = method(63, 'int32_t', ['uint32_t']);
  const createCache = method(20, 'int32_t', ['_Out_ void **']);
  const elementFromHandle = method(10, 'int32_t', ['intptr_t', 'void *', '_Out_ void **']);
  const focusedElement = method(12, 'int32_t', ['void *', '_Out_ void **']);
  const addProperty = method(3, 'int32_t', ['int']);
  const treeScope = method(7, 'int32_t', ['int']), elementMode = method(11, 'int32_t', ['int']);
  const cachedProperty = method(13, 'int32_t', ['int', 'int', 'void *']); // GetCachedPropertyValueEx
  const controlType = method(53, 'int32_t', ['_Out_ int *']);
  const fieldName = method(55, 'int32_t', ['_Out_ void **']), automationId = method(61, 'int32_t', ['_Out_ void **']);
  const client = [null], cache = [null];
  let initialized = false;
  let lastNative = false; // the focused field has its own window, so a focus change always changes the HWND

  function check(hr) { if (hr < 0) throw new Error('UI Automation unavailable'); }
  function dispose() {
    if (cache[0]) { release(cache[0]); cache[0] = null; }
    if (client[0]) { release(client[0]); client[0] = null; }
    if (initialized) { uninitialize(); initialized = false; }
  }
  function prepareCache() {
    if (cache[0]) return;
    try {
      check(initialize(null, 0)); // COINIT_MULTITHREADED
      initialized = true;
      const clsid = Buffer.alloc(16), iid = Buffer.alloc(16);
      check(guid('{e22ad333-b25f-460c-83d0-0581107395c9}', clsid));
      check(guid('{34723aff-0c9d-49d0-9896-7ab52df8cd8a}', iid));
      check(create(clsid, null, 1, iid, client));
      check(connectionTimeout(client[0], 250));
      check(transactionTimeout(client[0], 300));
      check(createCache(client[0], cache));
      check(treeScope(cache[0], 1)); // TreeScope_Element
      check(elementMode(cache[0], 0)); // AutomationElementMode_None
      for (const id of [30019, 30003, 30005, 30011]) check(addProperty(cache[0], id));
    } catch (err) { dispose(); throw err; }
  }
  function fieldText(getter, element) {
    const out = [null];
    check(getter(element, out));
    if (!out[0]) return '';
    try { return tokens(koffi.decode(out[0], 'char16', stringLength(out[0]))); }
    finally { freeString(out[0]); }
  }
  function getText(fn, hwnd) {
    const capacity = fn === className ? 256 : 32767;
    const count = fn(hwnd, text, capacity);
    if ((!count && fn === className) || count >= capacity - 1) throw new Error('Window metadata unavailable');
    return text.toString('utf16le', 0, count * 2);
  }
  function query(expected, title, exe) {
    prepareCache();
    const element = [null], value = [0];
    const cls = getText(className, expected.focus);
    // A native edit has its own HWND. Browser and XAML hosts can contain many virtual edits.
    const nativeEdit = /^(?:edit$|richedit|windowsforms\d+\.(?:edit|richedit)\.)/i.test(cls);
    lastNative = nativeEdit;
    if (nativeEdit) check(elementFromHandle(client[0], expected.focus, cache[0], element));
    else {
      if (!sameFocus(expected, readFocus())) return 'unknown';
      check(focusedElement(client[0], cache[0], element));
    }
    if (!element[0]) return 'unknown';
    try {
      if (!nativeEdit && !sameFocus(expected, readFocus())) return 'unknown';
      // Suppress UIA's default false for unsupported IsPassword. A provider
      // must actually supply VT_BOOL before this edit can be called public.
      const variant = Buffer.alloc(24);
      let known;
      try {
        check(cachedProperty(element[0], 30019, 1, variant));
        known = variant.readUInt16LE() === 11; // VT_BOOL
        if (known && variant.readInt16LE(8)) return 'password';
      } finally { clearVariant(variant); }
      check(controlType(element[0], value));
      if (value[0] < 50000) return 'unknown';
      if (value[0] !== 50004 && value[0] !== 50003) {
        lastNative = false;
        // Virtual controls in a browser or XAML window can change without a new focus HWND.
        // a payment / password window stays private even when its fields are custom drawn
        if (!CODE_EDITORS.has(exe) && PRIVATE_TITLE.test(tokens(title))) return 'title';
        if (SHARED_HOST.test(cls)) return 'public';
        if (expected.focus !== expected.hwnd && SHARED_HOST.test(getText(className, expected.hwnd))) return 'public';
        return 'nontext';
      }
      const fields = [fieldText(fieldName, element[0]), fieldText(automationId, element[0]), tokens(cls)];
      if (fields.some(field => PRIVATE_FIELD.test(field) || STRONG_FIELD.test(field.replace(/\s+/g, '')))) return 'keyword';
      if (!CODE_EDITORS.has(exe) && PRIVATE_TITLE.test(tokens(title))) return 'title'; // even on a search box
      if (!fields.some(field => SEARCH.test(field))) {
        const caption = CODE_EDITORS.has(exe) ? '' : tokens(title);
        if (fields.some(field => CONTACT.test(field))) {
          if (LOGIN.test(caption) || fields.some(field => LOGIN.test(field))) return 'keyword';
        } else if (LOGIN.test(caption) || PRIVATE_TITLE.test(caption)) return 'title';
      }
      return known ? 'public' : 'unknown';
    } finally { release(element[0]); }
  }
  function classify(expected) {
    const { hwnd, pid } = expected;
    lastNative = false;
    if (!sameFocus(expected, readFocus())) return 'unknown';
    const now = Date.now();
    for (const [key, entry] of sticky) if (now >= entry.until) sticky.delete(key);
    const handle = open(0x1000, 0, pid);
    if (!handle) return 'unknown';
    let exe;
    try {
      length.writeUInt32LE(text.length / 2);
      if (!imageName(handle, 0, text, length)) return 'unknown';
      exe = path.win32.parse(text.toString('utf16le', 0, length.readUInt32LE() * 2)).name.toLowerCase();
      if (PRIVATE_PROCESSES.has(exe)) return 'process';
    } finally { close(handle); }
    const title = getText(windowText, hwnd);
    const titleHash = () => require('node:crypto').createHash('sha256').update(title).digest('hex');
    const entry = sticky.get(hwnd);
    if (entry && (entry.titleHash !== titleHash() || entry.pid !== pid)) sticky.delete(hwnd);
    if (sticky.has(hwnd)) return 'sticky';
    const reason = query(expected, title, exe);
    if (!sameFocus(expected, readFocus()) || title !== getText(windowText, hwnd)) return 'unknown';
    if (reason === 'password') sticky.set(hwnd, { pid, titleHash: titleHash(), until: Date.now() + 120000 });
    return reason;
  }
  return { classify, dispose, sticky, native: () => lastNative };
}

if (!isMainThread) {
  let classifier;
  parentPort.on('message', ({ id, focus }) => {
    if (!id) { classifier?.dispose(); parentPort.close(); return; }
    let reason = 'unknown';
    try {
      classifier ??= createClassifier();
      reason = classifier.classify(focus);
    } catch (_) { /* fail closed; retry on subsequent input */ }
    parentPort.postMessage({ id, reason, native: !!classifier?.native(), sticky: classifier && [...classifier.sticky] });
  });
}

module.exports = { createFocusReader, sameFocus };
