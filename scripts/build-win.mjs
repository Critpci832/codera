// Reproducible Windows build: produces release/CODERA-Setup-<version>.exe (NSIS) and release/win-unpacked.
//
// On Windows this is a plain electron-builder run.
// On Linux/macOS (cross-build) it avoids Wine:
//   * the exe icon + version info are written with `resedit` (pure JS) instead of rcedit.exe;
//   * the NSIS uninstaller is extracted with electron-builder's own UninstallerReader
//     (the code path it uses on macOS) instead of executing the installer under Wine.
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const cross = process.platform !== 'win32';

if (cross) {
  const mv = require('app-builder-lib/out/util/macosVersion');
  mv.isMacOsCatalina = () => true;   // => NsisTarget uses UninstallerReader (no Wine)
}

async function setExeResources(exePath) {
  const ResEdit = await import('resedit');
  const R = ResEdit.default ?? ResEdit;
  const exe = R.NtExecutable.from(fs.readFileSync(exePath), { ignoreCert: true });
  const res = R.NtExecutableResource.from(exe);
  const ico = R.Data.IconFile.from(fs.readFileSync(path.join(root, 'build/icon.ico')));
  const groups = R.Resource.IconGroupEntry.fromEntries(res.entries);
  const gid = groups.length ? groups[0].id : 1;
  const lang = groups.length ? groups[0].lang : 1033;
  R.Resource.IconGroupEntry.replaceIconsForResource(res.entries, gid, lang, ico.icons.map(i => i.data));
  const [vi] = R.Resource.VersionInfo.fromEntries(res.entries);
  const [maj, min, pat] = pkg.version.split('.').map(Number);
  const strings = {
    FileDescription: 'CODERA', ProductName: 'CODERA', CompanyName: 'CODERA', InternalName: 'CODERA',
    OriginalFilename: 'CODERA.exe', LegalCopyright: pkg.build.copyright, FileVersion: pkg.version, ProductVersion: pkg.version,
  };
  for (const l of vi.getAllLanguagesForStringValues()) vi.setStringValues(l, strings);
  vi.setFileVersion(maj, min, pat, 0, 1033);
  vi.setProductVersion(maj, min, pat, 0, 1033);
  vi.outputToResourceEntries(res.entries);
  res.outputResource(exe);
  fs.writeFileSync(exePath, Buffer.from(exe.generate()));
  console.log(`  • set icon (group ${gid}) and version info on ${path.basename(exePath)} with resedit`);
}

const builder = require('electron-builder');
// electron-builder already reads `build` from package.json and deep-merges this on top.
// Arrays (like `publish`) don't merge cleanly, so leave them to package.json.
const { publish: _fromPackageJson, ...buildBase } = structuredClone(pkg.build);
const config = {
  ...buildBase,
  win: { ...pkg.build.win, signAndEditExecutable: !cross },
  afterPack: async (ctx) => {
    if (cross && ctx.electronPlatformName === 'win32') {
      await setExeResources(path.join(ctx.appOutDir, `${pkg.build.win.executableName}.exe`));
    }
    await require('./harden.cjs')(ctx);   // fuses, asar integrity, self-test
  },
};
const dirOnly = process.argv.includes('--dir');
await builder.build({
  targets: builder.Platform.WINDOWS.createTarget(dirOnly ? ['dir'] : ['nsis'], builder.Arch.x64),
  config,
  publish: 'never',
});
console.log('Windows build finished → release/');
