/* Tiny JSON persistence for settings and statistics (no external deps). */
const fs = require('fs');
const path = require('path');

const { t } = require('../shared/i18n');
const MIN_SCALE = 0.4, MAX_SCALE = 3;

const DEFAULT_SETTINGS = {
  scale: 1,
  opacity: 1,
  hoverFade: 'fade',
  peekStyle: 'cozy',
  lastHoverFade: 'fade',
  skin: 'siamese',
  kbTheme: 'latte',
  showKeycaps: true,
  privacyMode: 'smart', // off | smart (cover eyes on password fields) | stream (keycaps never show typed text)
  streamStyle: 'icons', // icons | meow: what letter keycaps show in stream mode
  paused: false,
  showMouse: true,
  popMode: false,
  soundMeow: true,
  soundKeys: false,
  keySound: 'clicky', // clicky | piano: what the key sounds are while soundKeys is on
  volume: 0.6,
  alwaysOnTop: true,
  lockThrough: false,
  reminders: true,
  waterMinutes: 45,
  restMinutes: 50,
  lang: 'zh',
  x: null,
  y: null,
  visible: true,
  checkUpdates: false, // opt in to background update checks
  lastVersion: null,  // to say "updated to vX" once after an update
};

function normalizeOpacity(value) {
  return Number.isFinite(value) ? Math.round(Math.min(1, Math.max(0.3, value)) * 20) / 20 : DEFAULT_SETTINGS.opacity;
}

function normalizePeekStyle(value) {
  return value === 'clear' ? 'clear' : DEFAULT_SETTINGS.peekStyle;
}

function normalizeSettings(raw, defaults) {
  const result = { ...defaults }; // only the default skin is bundled
  for (const [key, value] of Object.entries(defaults)) {
    if (typeof value === 'boolean' && typeof raw[key] === 'boolean') result[key] = raw[key];
  }
  for (const key of ['peekHintShown', 'hideHintShown', 'lockHintShown']) {
    if (typeof raw[key] === 'boolean') result[key] = raw[key];
  }
  for (const [key, min, max] of [['scale', MIN_SCALE, MAX_SCALE], ['volume', 0, 1],
    ['waterMinutes', 1, 1440], ['restMinutes', 1, 1440]]) {
    if (Number.isFinite(raw[key])) result[key] = Math.min(max, Math.max(min, raw[key]));
  }
  for (const key of ['x', 'y']) {
    if (Number.isInteger(raw[key]) && raw[key] >= -2147483648 && raw[key] <= 2147483647) result[key] = raw[key];
  }
  result.opacity = normalizeOpacity(raw.opacity);
  result.peekStyle = normalizePeekStyle(raw.peekStyle);
  if (['off', 'fade', 'peek'].includes(raw.hoverFade)) result.hoverFade = raw.hoverFade;
  if (['icons', 'meow'].includes(raw.streamStyle)) result.streamStyle = raw.streamStyle;
  if (['clicky', 'piano'].includes(raw.keySound)) result.keySound = raw.keySound;
  if (['off', 'smart', 'stream'].includes(raw.privacyMode)) result.privacyMode = raw.privacyMode;
  else if (raw.privacy === true) result.privacyMode = 'stream'; // the older always-private mode
  else if (['icons', 'meow'].includes(raw.keycapStyle)) { result.privacyMode = 'stream'; result.streamStyle = raw.keycapStyle; }
  else if (raw.autoPrivacy === false) result.privacyMode = 'off';
  delete result.privacy; delete result.autoPrivacy; delete result.keycapStyle;
  result.lastHoverFade = raw.lastHoverFade === 'peek' || result.hoverFade === 'peek' ? 'peek' : 'fade';
  if (raw.lang === 'en' || raw.lang === 'zh') result.lang = raw.lang;
  if (typeof raw.kbTheme === 'string' && Object.hasOwn(t(result.lang).kbThemes, raw.kbTheme)) result.kbTheme = raw.kbTheme;
  const version = value => typeof value === 'string' && value.length <= 128 && /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.+-]+)?$/.test(value);
  if (version(raw.lastVersion)) result.lastVersion = raw.lastVersion;
  const release = raw.updateRelease;
  if (version(release?.version) && typeof release.tag === 'string' && release.tag.length > 0 &&
      release.tag.length <= 255 && release.tag.isWellFormed() && !/[\x00-\x1f\x7f]/.test(release.tag)) {
    result.updateRelease = { version: release.version, tag: release.tag };
  }
  return result;
}

class JsonStore {
  constructor(file, defaults, delay = 2000, indent = 2) {
    this.file = file;
    this.tmp = file + '.tmp';
    this.delay = delay;
    this.indent = indent;
    this.data = { ...defaults };
    this.timer = null;
    this.pendingWrite = null;
    this.retries = 0;
    try { fs.mkdirSync(path.dirname(file), { recursive: true }); }
    catch (e) { console.error('[store] mkdir failed', e.message); }
    try {
      const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (raw && typeof raw === 'object') this.data = { ...defaults, ...raw };
    } catch (_) { /* first run or corrupt file: use defaults */ }
  }
  get(k) { return this.data[k]; }
  set(k, v) { this.data[k] = v; this.retries = 0; this.save(); }
  save(immediate = false) {
    if (immediate) {
      clearTimeout(this.timer); this.timer = null;
      // The quit handler waits for pending async writes before calling this.
      try {
        fs.writeFileSync(this.tmp, JSON.stringify(this.data, null, this.indent));
        fs.renameSync(this.tmp, this.file);
        this.retries = 0;
      } catch (e) { console.error('[store] save failed', e.message); }
      return;
    }
    // Continuous typing still gets a periodic save.
    if (this.timer) return;
    this.timer = setTimeout(async () => {
      this.timer = null;
      const write = async () => {
        try {
          await fs.promises.writeFile(this.tmp, JSON.stringify(this.data, null, this.indent));
          await fs.promises.rename(this.tmp, this.file);
          this.retries = 0;
        } catch (e) {
          // e.g. the file is briefly locked (antivirus, an installer, a process still exiting): try again soon
          const retry = !this.timer && this.retries < 3;
          console.error(retry ? '[store] save failed, retrying' : '[store] save failed', e.message);
          if (retry) {
            this.retries++;
            this.timer = setTimeout(() => { this.timer = null; this.save(); }, 3000);
          }
        }
      };
      const pending = this.pendingWrite = this.pendingWrite ? this.pendingWrite.then(write) : write();
      await pending;
      if (this.pendingWrite === pending) this.pendingWrite = null;
    }, this.delay);
  }
}

function dayKey(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Statistics: only counts. Never stores which keys were pressed. */
class Stats extends JsonStore {
  constructor(file) {
    super(file, { totalKeys: 0, totalClicks: 0, days: {} }, 15000, 0);
    this.dayStart = 0;
    this.nextMidnight = 0;
    this.todayKey = null;
    // a hand-edited or damaged file must never break startup
    if (!this.data.days || typeof this.data.days !== 'object' || Array.isArray(this.data.days)) this.data.days = {};
    for (const k of ['totalKeys', 'totalClicks']) if (!Number.isFinite(this.data[k])) this.data[k] = 0;
    this.recent = []; // timestamps of last key presses (memory only) for KPM
    this.lastActive = 0;
  }
  today() {
    const now = Date.now();
    if (now >= this.dayStart && now < this.nextMidnight) return this.data.days[this.todayKey];
    const day = new Date(now), k = dayKey(day);
    this.nextMidnight = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).getTime();
    this.dayStart = day.setHours(0, 0, 0, 0);
    this.todayKey = k;
    if (!this.data.days[k]) {
      this.data.days[k] = { keys: 0, clicks: 0, bestKpm: 0, activeSec: 0 };
      // keep 60 days
      const keys = Object.keys(this.data.days).sort();
      while (keys.length > 60) delete this.data.days[keys.shift()];
    }
    return this.data.days[k];
  }
  tickActive(now) {
    if (this.lastActive && now - this.lastActive < 5000) this.today().activeSec += Math.min(5, (now - this.lastActive) / 1000);
    this.lastActive = now;
  }
  key(now = Date.now()) {
    const d = this.today();
    d.keys++; this.data.totalKeys++;
    this.recent.push(now);
    while (this.recent.length && now - this.recent[0] > 10000) this.recent.shift();
    const kpm = this.kpm(now);
    if (kpm > d.bestKpm) d.bestKpm = kpm;
    this.tickActive(now);
    this.save();
    return kpm;
  }
  click(now = Date.now()) {
    this.today().clicks++; this.data.totalClicks++;
    this.tickActive(now);
    this.save();
  }
  kpm(now = Date.now()) {
    while (this.recent.length && now - this.recent[0] > 10000) this.recent.shift();
    return this.recent.length * 6;
  }
  lastDays(n = 7) {
    const out = [];
    for (let i = n - 1; i >= 0; i--) {
      const d = new Date(); d.setDate(d.getDate() - i);
      const k = dayKey(d);
      out.push({ day: k.slice(5), keys: (this.data.days[k] || {}).keys || 0 });
    }
    return out;
  }
}

module.exports = { JsonStore, Stats, DEFAULT_SETTINGS, MIN_SCALE, MAX_SCALE, normalizeSettings, dayKey, normalizeOpacity, normalizePeekStyle };
