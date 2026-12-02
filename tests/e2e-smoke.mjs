// Launches the built app under Playwright's Electron driver and walks the core journey.
import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
const userData = process.env.CODERA_USER_DATA || fs.mkdtempSync('/tmp/codera-e2e-');
const shots = path.resolve('tests/screens'); fs.mkdirSync(shots, { recursive: true });
const app = await electron.launch({ args: ['--no-sandbox', '.'], env: { ...process.env, CODERA_USER_DATA: userData, ...(process.env.E2E_ENV ? JSON.parse(process.env.E2E_ENV) : {}) } });
const win = await app.firstWindow();
win.on('console', m => { if (m.type() === 'error') console.log('[renderer error]', m.text()); });
win.on('pageerror', e => console.log('[pageerror]', e.message));
await win.setViewportSize({ width: 1440, height: 900 });
await win.waitForTimeout(1500);
await win.screenshot({ path: `${shots}/01-start.png` });
console.log('title:', await win.title());
await app.close();
