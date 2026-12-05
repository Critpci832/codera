// Prepares the course content that ships inside the installer (build-content/content).
//
// With CODERA_MASTER_KEY set (release builds), every lesson file is bundled into one
// AES-256-GCM encrypted file, content.pack, so nothing readable ships. Before doing that it asks
// the live licence server for its key ID: if the server isn't set up with the same master key,
// customers couldn't unlock the lessons, so the build stops here instead of publishing.
// Without CODERA_MASTER_KEY the lessons are copied as plain files (development, local builds).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { isMasterKey, contentKeyHex, keyIdHex } = require('./keys.cjs');

const SRC = 'content', OUT = 'build-content/content';
const SERVER = process.env.CODERA_LICENSE_SERVER_CHECK || 'https://codera-license.tylerxdyayyy.workers.dev';
const master = (process.env.CODERA_MASTER_KEY || '').trim();

fs.rmSync('build-content', { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

function walk(dir, base = '') {
  const out = {};
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = base ? `${base}/${e.name}` : e.name;
    if (e.isDirectory()) Object.assign(out, walk(path.join(dir, e.name), rel));
    else out[rel] = fs.readFileSync(path.join(dir, e.name), 'utf8');
  }
  return out;
}

if (!master) {
  fs.cpSync(SRC, OUT, { recursive: true });
  console.log('Content: plain files (no CODERA_MASTER_KEY set). Lessons are NOT encrypted in this build.');
  process.exit(0);
}
if (!isMasterKey(master)) { console.error('CODERA_MASTER_KEY must be 64 hex characters.'); process.exit(1); }

const want = keyIdHex(master);
if (process.env.CODERA_SKIP_SERVER_CHECK !== '1') {
  let got;
  try { got = (await (await fetch(SERVER + '/', { signal: AbortSignal.timeout(20000) })).json()).keyId; }
  catch (e) { console.error(`Couldn't reach the licence server at ${SERVER} to check its key: ${e.message}`); process.exit(1); }
  if (got !== want) {
    console.error(`\nSTOP: the licence server's key (${got ?? 'not set'}) doesn't match this build's CODERA_MASTER_KEY (${want}).`);
    console.error('Customers would not be able to unlock the lessons. Set the same CODERA_MASTER_KEY secret in Cloudflare and paste the latest worker.js, then build again.\n');
    process.exit(1);
  }
  console.log(`Licence server key matches (${want}).`);
}

const files = walk(SRC);
const key = Buffer.from(contentKeyHex(master), 'hex');
const iv = crypto.randomBytes(12);
const c = crypto.createCipheriv('aes-256-gcm', key, iv);
const body = Buffer.concat([c.update(zlib.gzipSync(Buffer.from(JSON.stringify(files)), { level: 9 })), c.final()]);
const pack = Buffer.concat([Buffer.from('CDRPACK1'), Buffer.from(want, 'hex').subarray(0, 8), iv, c.getAuthTag(), body]);
fs.writeFileSync(path.join(OUT, 'content.pack'), pack);
console.log(`Content: ${Object.keys(files).length} files encrypted into content.pack (${(pack.length / 1024).toFixed(0)} KB).`);
