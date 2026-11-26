// Static self-check: node scripts/check.js  (npm run check)
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
let fail = 0;
const ok = (cond, msg) => { console.log((cond ? '  ✔ ' : '  ✘ ') + msg); if (!cond) fail++; };

console.log('1) syntax');
const files = [];
(function walk(d) { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); fs.statSync(p).isDirectory() ? walk(p) : p.endsWith('.js') && files.push(p); } })(path.join(root, 'src'));
for (const f of files) {
  try { execFileSync(process.execPath, ['--check', f]); ok(true, path.relative(root, f)); } catch (e) { ok(false, path.relative(root, f) + '\n' + e.stderr); }
}

console.log('2) key layout covers every uiohook key');
global.window = undefined;
require(path.join(root, 'src/renderer/keyboard.js'));
const KB = globalThis.PawKeyboard;
const { UiohookKey } = require('uiohook-napi');
const unmapped = Object.keys(UiohookKey).filter((n) => KB.keyFor(n) === KB.KEYS.Space && n !== 'Space');
ok(unmapped.length === 0, unmapped.length ? 'unmapped: ' + unmapped.join(', ') : `${Object.keys(UiohookKey).length} keys mapped`);
ok(KB.ROWS.every((r) => Math.abs(r.reduce((s, [, w]) => s + w, 0) - 15) < 1e-9), 'every row is 15u wide');

console.log('3) i18n parity');
const I = require(path.join(root, 'src/shared/i18n.js'));
const zh = Object.keys(I.STR.zh).sort(), en = Object.keys(I.STR.en).sort();
ok(JSON.stringify(zh) === JSON.stringify(en), 'zh/en have the same keys');

console.log('4) settings defaults');
const { DEFAULT_SETTINGS } = require(path.join(root, 'src/main/store.js'));
ok(DEFAULT_SETTINGS.scale >= 0.4 && DEFAULT_SETTINGS.scale <= 3, 'default scale in range');

console.log(fail ? `\n${fail} check(s) failed` : '\nall checks passed');
process.exit(fail ? 1 : 0);
