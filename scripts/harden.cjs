// electron-builder afterPack hook: locks down the packaged app, then proves it still starts.
//
//  1. Electron fuses (switches compiled into the binary):
//     - NODE_OPTIONS and --inspect/--inspect-brk are ignored, so nobody can attach a debugger
//       or inject code at startup;
//     - the app only loads from app.asar, and on Windows/macOS that archive's contents are
//       checked against a hash embedded in CODERA.exe: an edited app.asar won't start;
//     - cookies are encrypted.
//     RunAsNode stays ON: CODERA runs learners' JavaScript with its own binary in Node mode.
//  2. Windows: writes the app.asar hash into CODERA.exe (the resource Electron checks).
//  3. Self-test: launches the packaged app with --codera-selftest. If it doesn't start (or, in
//     release builds, can't decrypt its lessons) the build fails, so nothing broken is published.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

async function harden(ctx) {
  const { flipFuses, FuseVersion, FuseV1Options } = require('@electron/fuses');
  const asar = require('@electron/asar');
  const platform = ctx.electronPlatformName;
  const name = ctx.packager.appInfo.productFilename;
  const exe = platform === 'win32' ? path.join(ctx.appOutDir, `${ctx.packager.platformSpecificBuildOptions.executableName || name}.exe`)
    : platform === 'darwin' ? path.join(ctx.appOutDir, `${name}.app`)
    : path.join(ctx.appOutDir, ctx.packager.executableName);
  const resources = platform === 'darwin' ? path.join(exe, 'Contents', 'Resources') : path.join(ctx.appOutDir, 'resources');
  const asarPath = path.join(resources, 'app.asar');
  const integrity = platform === 'win32' || platform === 'darwin';

  // Windows: embed the asar header hash, exactly as @electron/packager does.
  if (platform === 'win32') {
    const R = await import('resedit').then(m => m.default ?? m);
    const hash = crypto.createHash('SHA256').update(asar.getRawHeader(asarPath).headerString).digest('hex');
    const pe = R.NtExecutable.from(fs.readFileSync(exe), { ignoreCert: true });
    const res = R.NtExecutableResource.from(pe);
    const [vi] = R.Resource.VersionInfo.fromEntries(res.entries);
    const lang = vi?.getAllLanguagesForStringValues()[0] ?? { lang: 1033, codepage: 1200 };
    res.entries = res.entries.filter(e => !(String(e.type).toUpperCase() === 'INTEGRITY'));
    res.entries.push({ type: 'INTEGRITY', id: 'ELECTRONASAR', lang: lang.lang, codepage: lang.codepage,
      bin: Buffer.from(JSON.stringify([{ file: path.win32.normalize('resources/app.asar'), alg: 'SHA256', value: hash }])) });
    res.outputResource(pe);
    fs.writeFileSync(exe, Buffer.from(pe.generate()));
    console.log(`  • harden: embedded app.asar integrity hash ${hash.slice(0, 12)}…`);
  }

  await flipFuses(exe, {
    version: FuseVersion.V1,
    resetAdHocDarwinSignature: platform === 'darwin',
    [FuseV1Options.RunAsNode]: true,
    [FuseV1Options.EnableCookieEncryption]: true,
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
    [FuseV1Options.EnableNodeCliInspectArguments]: false,
    [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: integrity,
    [FuseV1Options.OnlyLoadAppFromAsar]: true,
  });
  console.log(`  • harden: fuses set (asar integrity ${integrity ? 'on' : 'n/a on ' + platform})`);

  // Self-test (only when this machine can run the binary).
  const canRun = platform === process.platform;
  if (!canRun) { console.log('  • harden: self-test skipped (cross-build)'); return; }
  const bin = platform === 'darwin' ? path.join(exe, 'Contents', 'MacOS', name) : exe;
  const marker = path.join(os.tmpdir(), 'codera-selftest.txt');
  fs.rmSync(marker, { force: true });
  const { contentKeyHex, isMasterKey } = require('./keys.cjs');
  const master = process.env.CODERA_MASTER_KEY || '';
  const env = { ...process.env, CODERA_SELFTEST_KEY: isMasterKey(master) ? contentKeyHex(master) : '' };
  delete env.ELECTRON_RUN_AS_NODE; delete env.NODE_OPTIONS;
  const r = spawnSync(bin, ['--codera-selftest', ...(platform === 'linux' ? ['--no-sandbox'] : [])], { env, timeout: 90000, encoding: 'utf8' });
  const result = fs.existsSync(marker) ? fs.readFileSync(marker, 'utf8') : `(no result) exit=${r.status} ${r.error?.message || ''} ${String(r.stderr || '').slice(-400)}`;
  if (r.status !== 0 || !result.startsWith('CODERA_SELFTEST_OK') || (isMasterKey(master) && !/pack=true files=\d+/.test(result))) {
    throw new Error(`Packaged app failed its self-test: ${result}`);
  }
  console.log(`  • harden: self-test passed (${result})`);
}

module.exports = harden;
module.exports.default = harden;
