/* Tiny JSON persistence for settings and statistics (no external deps). */
const fs = require('fs');
const path = require('path');

const DEFAULT_SETTINGS = {
  scale: 1,
  skin: 'siamese',
  kbTheme: 'latte',
  showKeycaps: true,
  privacy: false,
  paused: false,
  showMouse: true,
  popMode: false,
  soundMeow: true,
  soundKeys: false,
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
};

class JsonStore {
  constructor(file, defaults) {
    this.file = file;
    this.data = { ...defaults };
    this.timer = null;
    try {
      const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (raw && typeof raw === 'object') this.data = { ...defaults, ...raw };
    } catch (_) { /* first run or corrupt file: use defaults */ }
  }
  get(k) { return this.data[k]; }
  set(k, v) { this.data[k] = v; this.save(); }
  save(immediate = false) {
    // throttle (not debounce): continuous typing can't postpone the write forever
    if (!immediate && this.timer) return;
    clearTimeout(this.timer);
    const write = () => {
      try {
        fs.mkdirSync(path.dirname(this.file), { recursive: true });
        const tmp = this.file + '.tmp';
        fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
        fs.renameSync(tmp, this.file);
      } catch (e) { console.error('[store] save failed', e.message); }
      this.timer = null; // a failed write (file briefly locked) must not block every later save
    };
    if (immediate) write(); else this.timer = setTimeout(write, 2000);
  }
}

function dayKey(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Statistics: only counts. Never stores which keys were pressed. */
class Stats extends JsonStore {
  constructor(file) {
    super(file, { totalKeys: 0, totalClicks: 0, days: {} });
    // a hand-edited or damaged file must never break startup
    if (!this.data.days || typeof this.data.days !== 'object' || Array.isArray(this.data.days)) this.data.days = {};
    for (const k of ['totalKeys', 'totalClicks']) if (!Number.isFinite(this.data[k])) this.data[k] = 0;
    this.recent = []; // timestamps of last key presses (memory only) for KPM
    this.lastActive = 0;
  }
  today() {
    const k = dayKey();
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

module.exports = { JsonStore, Stats, DEFAULT_SETTINGS, dayKey };
