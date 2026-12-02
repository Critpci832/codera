// Installs every toolchain CODERA offers on this platform through the app's own
// RuntimeManager (download → checksum → extract → self-test), exactly as the app does.
// Writes <dir>/tooldirs.env with CODERA_TOOLDIR_<ID>=<folder> lines for the content validator.
//   npx tsx scripts/install-runtimes.ts <dir> [runtime ids…]
import fs from 'node:fs';
import path from 'node:path';
import https from 'node:https';
import { fileURLToPath } from 'node:url';
import { RuntimeManager, RUNTIMES, setBundledToolsDir, type Fetcher } from '../electron/runtimes/manager';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.resolve(process.argv[2] || 'runtimes');
const only = process.argv.slice(3);
setBundledToolsDir(path.join(root, 'resources/tools'));

const fetcher: Fetcher = (url, headers, signal) => new Promise((resolve, reject) => {
  const go = (u: string, hops: number) => {
    const req = https.get(u, { headers, signal }, (res) => {
      if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && hops < 10) { res.resume(); go(new URL(res.headers.location, u).toString(), hops + 1); return; }
      resolve({ status: res.statusCode!, headers: res.headers as any, body: res });
    });
    req.on('error', reject);
  };
  go(url, 0);
});

let last = '';
const m = new RuntimeManager(dir, fetcher, (p) => {
  const line = `[${p.id}] ${p.phase}${p.message ? ' — ' + p.message : ''}`;
  if (p.phase === 'downloading') return;
  if (line !== last) console.log(line);
  last = line;
});
const key = `${process.platform}-${process.arch}`;
const lines: string[] = [];
let failed = 0;
async function main() {
for (const d of RUNTIMES) {
  if (only.length && !only.includes(d.id)) continue;
  if (!d.platforms[key]) { console.log(`- ${d.id}: not offered on ${key}`); continue; }
  const t0 = Date.now();
  try {
    await m.install(d.id);
    console.log(`✓ ${d.id} ${d.version} installed and self-tested in ${((Date.now() - t0) / 1000).toFixed(0)}s → ${m.toolDir(d.id)}`);
  } catch (e: any) { failed++; console.log(`✗ ${d.id}: ${e.message}`); }
  const td = m.toolDir(d.id);
  if (td) lines.push(`CODERA_TOOLDIR_${d.id.toUpperCase()}=${td}`);
}
}
main().then(() => {
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, 'tooldirs.env'), lines.join('\n') + '\n');
console.log(lines.join('\n'));
if (failed) process.exit(1);
});
