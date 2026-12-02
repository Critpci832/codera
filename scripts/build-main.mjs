// Bundles the Electron main + preload processes with esbuild.
import { build } from 'esbuild';
const common = { bundle: true, platform: 'node', target: 'node20', sourcemap: false, logLevel: 'info', external: ['electron', 'typescript', 'electron-updater'] };
await build({ ...common, entryPoints: ['electron/main.ts'], outfile: 'out/main.js', format: 'cjs' });
await build({ ...common, entryPoints: ['electron/preload.ts'], outfile: 'out/preload.js', format: 'cjs' });
