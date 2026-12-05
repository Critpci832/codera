// Bundles the Electron main + preload processes with esbuild.
//
// Release builds (CODERA_MASTER_KEY set) get the licence server's public signing key built in.
// CODERA_OBFUSCATE=1 scrambles the bundled code so the licence logic is hard to find or follow.
import { build } from 'esbuild';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { isMasterKey, signingPublicKeyB64 } = require('./keys.cjs');

const master = process.env.CODERA_MASTER_KEY || '';
const pubkey = isMasterKey(master) ? signingPublicKeyB64(master) : '';
const define = {
  __CODERA_PUBKEY__: JSON.stringify(pubkey),
  __CODERA_TEST_BUILD__: JSON.stringify(process.env.CODERA_TEST_BUILD === '1'),
  // Public Discord application ID for Rich Presence (a GitHub Actions variable). Empty = off.
  __CODERA_DISCORD_APP_ID__: JSON.stringify(/^\d{17,20}$/.test(process.env.CODERA_DISCORD_APP_ID || '') ? process.env.CODERA_DISCORD_APP_ID : ''),
};
const common = { bundle: true, platform: 'node', target: 'node20', sourcemap: false, logLevel: 'info', external: ['electron', 'typescript', 'electron-updater'], define, legalComments: 'none' };
await build({ ...common, entryPoints: ['electron/main.ts'], outfile: 'out/main.js', format: 'cjs', minify: process.env.CODERA_OBFUSCATE === '1' });
await build({ ...common, entryPoints: ['electron/preload.ts'], outfile: 'out/preload.js', format: 'cjs', minify: process.env.CODERA_OBFUSCATE === '1' });
console.log(pubkey ? 'Licence signing: ON (public key built in)' : 'Licence signing: off (no CODERA_MASTER_KEY)');

if (process.env.CODERA_OBFUSCATE === '1') {
  const { default: Obfuscator } = await import('javascript-obfuscator');
  for (const f of ['out/main.js', 'out/preload.js']) {
    const t0 = Date.now();
    const code = fs.readFileSync(f, 'utf8');
    const out = Obfuscator.obfuscate(code, {
      target: 'node',
      compact: true,
      identifierNamesGenerator: 'hexadecimal',
      renameGlobals: false,
      stringArray: true,
      stringArrayEncoding: ['base64'],
      stringArrayThreshold: 1,
      stringArrayRotate: true,
      stringArrayShuffle: true,
      stringArrayIndexShift: true,
      stringArrayWrappersCount: 2,
      stringArrayWrappersType: 'function',
      splitStrings: true,
      splitStringsChunkLength: 8,
      numbersToExpressions: true,
      simplify: true,
      // Heavier transforms only on the code that matters, to keep the app fast.
      controlFlowFlattening: false,
      deadCodeInjection: false,
      selfDefending: false,
      transformObjectKeys: false,
      unicodeEscapeSequence: false,
    }).getObfuscatedCode();
    fs.writeFileSync(f, out);
    console.log(`Obfuscated ${f}: ${(code.length / 1024).toFixed(0)} KB -> ${(out.length / 1024).toFixed(0)} KB in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  }
}
