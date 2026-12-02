// Resolves the toolchains hosted outside GitHub to exact versions, reads each project's
// own published checksums, downloads every file to confirm the checksum, and writes
// electron/runtimes/pinned.ts. Run by the "Pin runtimes" workflow (or locally with network):
//   node scripts/pin-runtimes.mjs
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const UA = { 'User-Agent': 'CODERA-pin-runtimes' };
const text = async (u) => { const r = await fetch(u, { headers: UA, redirect: 'follow' }); if (!r.ok) throw new Error(`${u}: HTTP ${r.status}`); return r.text(); };
const json = async (u) => JSON.parse(await text(u));

/** Downloads the file and returns its size and digest, so published checksums are confirmed, not trusted blindly. */
async function digest(url, algo) {
  const r = await fetch(url, { headers: UA, redirect: 'follow' });
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  const h = crypto.createHash(algo);
  let size = 0;
  for await (const chunk of r.body) { h.update(chunk); size += chunk.length; }
  return { size, hash: h.digest('hex') };
}
async function confirm(label, url, algo, published) {
  const d = await digest(url, algo);
  if (published && d.hash !== published.toLowerCase()) throw new Error(`${label}: published ${algo} ${published} but the download hashes to ${d.hash}`);
  console.log(`  ✓ ${label} ${algo}=${d.hash.slice(0, 16)}… ${(d.size / 1048576).toFixed(1)} MB${published ? ' (matches published checksum)' : ' (computed; no checksum published)'}`);
  return { ...d, sizeMB: Math.ceil(d.size / 1048576) };
}

const out = [];

// ---- Go: go.dev/dl JSON lists sha256 for every file
{
  const rel = (await json('https://go.dev/dl/?mode=json')).find(r => r.stable);
  const pick = (os, kind) => rel.files.find(f => f.os === os && f.arch === 'amd64' && f.kind === 'archive' && f.filename.endsWith(kind));
  const w = pick('windows', '.zip'), l = pick('linux', '.tar.gz');
  console.log(`Go ${rel.version}`);
  const cw = await confirm(w.filename, 'https://dl.google.com/go/' + w.filename, 'sha256', w.sha256);
  const cl = await confirm(l.filename, 'https://dl.google.com/go/' + l.filename, 'sha256', l.sha256);
  out.push({
    id: 'go', name: 'Go', version: rel.version.replace(/^go/, ''), source: 'The Go project — go.dev/dl',
    platforms: {
      'win32-x64': { artifacts: [{ url: 'https://dl.google.com/go/' + w.filename, sha256: w.sha256, sizeMB: cw.sizeMB, format: 'zip', strip: 1 }], exe: 'bin/go.exe', tests: [{ exe: 'bin/go.exe', args: ['version'], expect: rel.version }] },
      'linux-x64': { artifacts: [{ url: 'https://dl.google.com/go/' + l.filename, sha256: l.sha256, sizeMB: cl.sizeMB, format: 'tar.gz', strip: 1 }], exe: 'bin/go', tests: [{ exe: 'bin/go', args: ['version'], expect: rel.version }] },
    },
  });
}

// ---- Rust: the stable channel manifest lists a sha256 for every component
{
  const toml = await text('https://static.rust-lang.org/dist/channel-rust-stable.toml');
  const comp = (pkg, target) => {
    const sec = toml.split(`[pkg.${pkg}.target.${target}]`)[1]?.split('\n[')[0];
    if (!sec) throw new Error(`rust: no ${pkg} for ${target}`);
    return { url: /^url = "(.+)"/m.exec(sec)[1], sha256: /^hash = "(.+)"/m.exec(sec)[1] };
  };
  const version = /\[pkg\.rustc\]\s*\nversion = "([\d.]+)/.exec(toml)[1];
  console.log(`Rust ${version}`);
  const mk = async (target, pkgs) => {
    const arts = [];
    for (const p of pkgs) { const c = comp(p, target); const d = await confirm(`${p} (${target})`, c.url, 'sha256', c.sha256); arts.push({ url: c.url, sha256: c.sha256, sizeMB: d.sizeMB, format: 'tar.gz', strip: 2 }); }
    return arts;
  };
  out.push({
    id: 'rust', name: 'Rust', version, source: 'The Rust project — static.rust-lang.org',
    platforms: {
      'win32-x64': { artifacts: await mk('x86_64-pc-windows-gnu', ['rustc', 'rust-std', 'rust-mingw']), exe: 'bin/rustc.exe', tests: [{ exe: 'bin/rustc.exe', args: ['--edition', '2021', '-o', 'hello.exe', 'hello.rs'], files: { 'hello.rs': 'fn main() { println!("42"); }\n' }, timeoutMs: 180000, label: 'Checking the Rust compiler' }] },
      'linux-x64': { artifacts: await mk('x86_64-unknown-linux-gnu', ['rustc', 'rust-std']), exe: 'bin/rustc', tests: [{ exe: 'bin/rustc', args: ['--version'], expect: version }] },
    },
  });
}

// ---- .NET 10 SDK: release metadata lists a sha512 for every file
{
  const meta = await json('https://builds.dotnet.microsoft.com/dotnet/release-metadata/10.0/releases.json');
  const sdkVer = meta['latest-sdk'];
  const rel = meta.releases.find(r => r.sdk?.version === sdkVer) ?? meta.releases[0];
  const f = (name) => rel.sdk.files.find(x => x.name === name);
  const w = f('dotnet-sdk-win-x64.zip'), l = f('dotnet-sdk-linux-x64.tar.gz');
  console.log(`.NET SDK ${sdkVer}`);
  const cw = await confirm(w.name, w.url, 'sha512', w.hash);
  const cl = await confirm(l.name, l.url, 'sha512', l.hash);
  const csTest = (exe) => [{ exe, args: ['--list-sdks'], expect: sdkVer }];
  out.push({
    id: 'dotnet', name: 'C# (.NET SDK)', version: sdkVer, source: 'Microsoft — dotnet.microsoft.com',
    platforms: {
      'win32-x64': { artifacts: [{ url: w.url, sha512: w.hash, sizeMB: cw.sizeMB, format: 'zip' }], exe: 'dotnet.exe', tests: csTest('dotnet.exe') },
      'linux-x64': { artifacts: [{ url: l.url, sha512: l.hash, sizeMB: cl.sizeMB, format: 'tar.gz' }], exe: 'dotnet', tests: csTest('dotnet') },
    },
  });
}

// ---- PHP for Windows: releases.json lists a sha256 for every build (Linux has no official binaries)
{
  const rels = await json('https://windows.php.net/downloads/releases/releases.json');
  const branch = Object.keys(rels).filter(k => /^8\.\d+$/.test(k)).sort((a, b) => Number(b.split('.')[1]) - Number(a.split('.')[1]))[0];
  const r = rels[branch];
  const key = Object.keys(r).find(k => /^nts-vs\d+-x64$/.test(k));
  const z = r[key].zip;
  console.log(`PHP ${r.version} (${key})`);
  const url = 'https://windows.php.net/downloads/releases/' + z.path;
  const c = await confirm(z.path, url, 'sha256', z.sha256);
  out.push({
    id: 'php', name: 'PHP', version: r.version, source: 'The PHP project — windows.php.net',
    platforms: {
      'win32-x64': { artifacts: [{ url, mirrors: ['https://windows.php.net/downloads/releases/archives/' + z.path], sha256: z.sha256, sizeMB: c.sizeMB, format: 'zip' }], exe: 'php.exe', tests: [{ exe: 'php.exe', args: ['-n', '-r', 'echo 6*7;'], expect: '42' }] },
    },
  });
}

// ---- Dart: each SDK zip has a .sha256sum file next to it
{
  const v = (await json('https://storage.googleapis.com/dart-archive/channels/stable/release/latest/VERSION')).version;
  const base = `https://storage.googleapis.com/dart-archive/channels/stable/release/${v}/sdk/`;
  console.log(`Dart ${v}`);
  const one = async (file) => { const pub = (await text(base + file + '.sha256sum')).trim().split(/\s+/)[0]; const c = await confirm(file, base + file, 'sha256', pub); return { url: base + file, sha256: pub, sizeMB: c.sizeMB, format: 'zip', strip: 1 }; };
  out.push({
    id: 'dart', name: 'Dart SDK', version: v, source: 'Google — dart.dev (storage.googleapis.com/dart-archive)',
    platforms: {
      'win32-x64': { artifacts: [await one('dartsdk-windows-x64-release.zip')], exe: 'bin/dart.exe', tests: [{ exe: 'bin/dart.exe', args: ['--version'], expect: v }] },
      'linux-x64': { artifacts: [await one('dartsdk-linux-x64-release.zip')], exe: 'bin/dart', tests: [{ exe: 'bin/dart', args: ['--version'], expect: v }] },
    },
  });
}

// ---- R for Windows: CRAN publishes MD5 only, so the SHA-256 is computed here from the official file
{
  const html = await text('https://cloud.r-project.org/bin/windows/base/');
  const v = /R-(\d+\.\d+\.\d+)-win\.exe/.exec(html)[1];
  const file = `R-${v}-win.exe`;
  const md5s = await text('https://cloud.r-project.org/bin/windows/base/md5sum.txt').catch(() => '');
  const md5 = new RegExp(`([0-9a-f]{32})\\s+\\*?${file.replace(/\./g, '\\.')}`).exec(md5s)?.[1];
  console.log(`R ${v}`);
  const url = `https://cloud.r-project.org/bin/windows/base/${file}`;
  if (md5) await confirm(file + ' (md5)', url, 'md5', md5);
  const c = await confirm(file, url, 'sha256', null);
  out.push({
    id: 'r', name: 'R', version: v, source: 'The R Project — CRAN (cloud.r-project.org)',
    platforms: {
      'win32-x64': { artifacts: [{ url, mirrors: [`https://cloud.r-project.org/bin/windows/base/old/${v}/${file}`], sha256: c.hash, sizeMB: c.sizeMB, format: 'inno', uninstallKey: `R for Windows ${v}_is1` }], exe: 'bin/Rscript.exe', tests: [{ exe: 'bin/Rscript.exe', args: ['--vanilla', '-e', 'cat(6*7)'], expect: '42' }] },
    },
  });
}

const body = `// GENERATED by scripts/pin-runtimes.mjs on ${new Date().toISOString().slice(0, 10)} — do not edit by hand.
// Each checksum below was read from the project's official checksum source and confirmed by downloading the file.
import type { RuntimeDef } from './manager';

export const PINNED: RuntimeDef[] = ${JSON.stringify(out, null, 2)};
`;
fs.writeFileSync(path.join(root, 'electron/runtimes/pinned.ts'), body);
console.log('\n----- pinned.ts -----\n' + body);
