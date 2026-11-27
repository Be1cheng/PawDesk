/* electron-builder afterPack hook: drop Chromium parts this app never uses, to keep the download small.
 * PawDesk only draws with Canvas 2D, so the WebGPU shader compiler (dxcompiler.dll) and the SwiftShader
 * Vulkan fallback for WebGL (vk_swiftshader*, vulkan-1.dll) are dead weight. d3dcompiler_47.dll stays:
 * ANGLE needs it for normal GPU drawing on Windows. */
const fs = require('fs');
const path = require('path');

const UNUSED_WIN = ['dxcompiler.dll', 'dxil.dll', 'vk_swiftshader.dll', 'vk_swiftshader_icd.json', 'vulkan-1.dll'];

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'win32') return;
  let saved = 0;
  for (const name of UNUSED_WIN) {
    const file = path.join(context.appOutDir, name);
    if (!fs.existsSync(file)) continue;
    saved += fs.statSync(file).size;
    fs.rmSync(file);
  }
  console.log(`  • after-pack: removed unused Chromium files (${(saved / 1048576).toFixed(1)} MB)`);
};
