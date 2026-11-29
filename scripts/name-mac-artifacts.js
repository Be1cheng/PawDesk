/* Keep the Mac download names and update metadata in sync. */
const { existsSync, readFileSync, renameSync, writeFileSync } = require('node:fs');
const path = require('node:path');
const { build, version } = require('../package.json');

const output = path.resolve(__dirname, '..', build.directories.output);
const manifest = path.join(output, 'latest-mac.yml');
const original = readFileSync(manifest, 'utf8');
let updated = original;
const renames = [];

function fileName(arch, extension) {
  return build.mac.artifactName.replace('${version}', version).replace('${arch}', arch).replace('${ext}', extension);
}

for (const [arch, chip] of [['arm64', 'apple-silicon'], ['x64', 'intel']]) {
  for (const extension of ['dmg', 'zip']) {
    const before = fileName(arch, extension);
    const after = fileName(chip, extension);
    const from = path.join(output, before);
    const to = path.join(output, after);
    if (existsSync(from)) renames.push([from, to]);
    else if (!existsSync(to)) throw new Error(`Missing Mac artifact ${before}`);
    if (existsSync(from + '.blockmap')) renames.push([from + '.blockmap', to + '.blockmap']);
    updated = updated.replaceAll(before, after);
    if (extension === 'zip' && !updated.includes(after)) throw new Error(`Missing Mac update entry ${after}`);
  }
}

for (const [from, to] of renames) renameSync(from, to);
if (updated !== original) {
  const temporary = `${manifest}.${process.pid}.tmp`;
  writeFileSync(temporary, updated);
  renameSync(temporary, manifest);
}
