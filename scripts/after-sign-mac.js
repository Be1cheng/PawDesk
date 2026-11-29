/* Sign the prepared app before electron-builder creates the DMG and ZIP. */
exports.default = async function afterSign(context) {
  if (context.electronPlatformName !== 'darwin') return;
  const identity = process.env.PAWDESK_SIGN_ID;
  if (!identity) return;
  if (!/^[a-f0-9]{40}$/i.test(identity)) throw new Error('Invalid macOS signing configuration');

  const path = require('node:path');
  const { execFileSync } = require('node:child_process');
  const { identity: signer } = require('../package.json').build.mac;
  const { productFilename, id } = context.packager.appInfo;
  const bundle = path.join(context.appOutDir, productFilename + '.app');
  const requirements = `designated => identifier "${id}" and certificate leaf = H"${identity}"`;
  const args = ['--force', '--sign', signer, '--timestamp=none',
    '--preserve-metadata=identifier,entitlements,flags,runtime'];

  execFileSync('/usr/bin/codesign', [...args, '--deep', bundle], { stdio: 'inherit' });
  execFileSync('/usr/bin/codesign', [...args, `-r=${requirements}`, bundle], { stdio: 'inherit' });
};
