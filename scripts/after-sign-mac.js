/* Sign the prepared app before electron-builder creates the DMG and ZIP. */
exports.default = async function afterSign(context) {
  if (context.electronPlatformName !== 'darwin') return;
  const identity = process.env.PAWDESK_SIGN_ID;
  const keychain = process.env.PAWDESK_SIGN_KEYCHAIN;
  if (!identity && !keychain) return;
  if (!/^[a-f0-9]{40}$/i.test(identity || '') || !keychain) throw new Error('Invalid macOS signing configuration');

  const path = require('node:path');
  const { execFileSync } = require('node:child_process');
  const { productFilename, id } = context.packager.appInfo;
  const bundle = path.join(context.appOutDir, productFilename + '.app');
  const requirements = `designated => identifier "${id}" and certificate leaf = H"${identity}"`;
  const args = ['--force', '--sign', identity, '--keychain', keychain, '--timestamp=none',
    '--preserve-metadata=identifier,entitlements,flags,runtime'];

  execFileSync('/usr/bin/codesign', [...args, '--deep', bundle], { stdio: 'inherit' });
  execFileSync('/usr/bin/codesign', [...args, `-r=${requirements}`, bundle], { stdio: 'inherit' });
};
