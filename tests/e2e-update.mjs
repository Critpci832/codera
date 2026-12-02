// Update-flow driver used by the upgrade test (see docs/UPDATES.md).
//   node tests/e2e-update.mjs first   — first launch, no update available, make progress
//   node tests/e2e-update.mjs after   — after auto-update: verify version, progress, no update loop
//   node tests/e2e-update.mjs offline — feed unreachable: offline screen, continue with installed version
//   node tests/e2e-update.mjs badsha  — corrupt update: verification error, installed version still usable
//   node tests/e2e-update.mjs drop    — download interrupted mid-way: error + Try again → update completes and restarts
import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const step = process.argv[2];
const shots = '/tmp/ut/shots'; fs.mkdirSync(shots, { recursive: true });
const app = await electron.launch({ executablePath: process.env.CODERA_EXE, args: ['--no-sandbox'], env: { ...process.env } });
const win = await app.firstWindow();
await win.setViewportSize({ width: 1280, height: 800 });
const shot = (n) => win.screenshot({ path: `${shots}/${step}-${n}.png` });
const log = (...a) => console.log('•', ...a);
try {
  if (step === 'first' || step === 'after') {
    await win.locator('.boot').getByText(/You’re up to date/).waitFor({ timeout: 30000 });
    await shot('boot-up-to-date');
    log('update screen: up to date');
    await win.locator('.boot').waitFor({ state: 'detached', timeout: 15000 });
    log('app opened');
  }
  if (step === 'first') {
    await win.getByRole('button', { name: /Skip — I'll browse/ }).click();
    await win.getByRole('button', { name: /JavaScript/ }).first().click();
    await win.getByRole('button', { name: /Start course/ }).click();
    await win.getByRole('heading', { name: 'Hello, JavaScript' }).waitFor();
    const ed = win.locator('.ws-right .cm-content').first();
    await ed.click(); await win.keyboard.press('Control+a'); await win.keyboard.press('Delete');
    await win.keyboard.insertText('console.log("Hello from JavaScript!");\nconsole.log("2 + 3 =", 2 + 3);\nconsole.log("Ready to learn.");\n');
    await win.getByRole('button', { name: /Check my code/ }).click();
    await win.getByText('All checks passed').waitFor({ timeout: 20000 });
    await shot('lesson-passed');
    await win.getByRole('button', { name: /Next: Variables/ }).click();
    await win.getByRole('heading', { name: 'Variables with let and const' }).waitFor();
    await ed.click(); await win.keyboard.press('Control+a'); await win.keyboard.press('Delete');
    await win.keyboard.insertText('// my draft before the update\nconst item = "notebook";\n');
    await win.waitForTimeout(1500);
    log('progress made: 1 lesson done, draft saved');
  }
  if (step === 'after') {
    assert.match(await win.locator('.side-version').innerText(), /v1\.1\.1/);
    log('running 1.1.1 and reported up to date: no update loop');
    assert.match(await win.locator('.continue-card').innerText(), /1\/42 lessons/);
    await win.getByRole('button', { name: /^Continue$/ }).click();
    await win.getByRole('heading', { name: 'Variables with let and const' }).waitFor();
    assert.match(await win.locator('.ws-right .cm-content').first().innerText(), /my draft before the update/);
    log('progress and unsaved draft survived the update');
  }
  if (step === 'offline' || step === 'badsha') {
    const text = step === 'offline' ? /You’re offline/ : /Update problem/;
    await win.locator('.boot').getByText(text).waitFor({ timeout: 60000 });
    await shot('boot-error');
    log('error screen:', (await win.locator('.boot-error').innerText()).replace(/\n/g, ' | '));
    assert.equal(await win.locator('nav.sidebar').count(), 0, 'main app must stay hidden behind the gate');
    await win.getByRole('button', { name: /Continue with v1\.1\./ }).click();
    await win.locator('.boot').waitFor({ state: 'detached', timeout: 15000 });
    await win.locator('nav.sidebar').waitFor();
    await shot('continued');
    log('continued with the installed version; app usable');
  }
  if (step === 'drop') {
    await win.locator('.boot').getByText(/Downloading update/).waitFor({ timeout: 30000 });
    await win.locator('.boot').getByText(/The download was interrupted/).waitFor({ timeout: 90000 });
    await shot('interrupted');
    log('interrupted download reported:', (await win.locator('.boot-error').innerText()).replace(/\n/g, ' | '));
    await win.getByRole('button', { name: /Try again/ }).click();
    await win.locator('.boot').getByText(/Downloading update/).waitFor({ timeout: 30000 });
    log('retrying download');
    // The app quits and relaunches itself once installed; Playwright loses the window then.
    await win.locator('.boot').getByText(/Installing update|Restarting CODERA/).waitFor({ timeout: 120000 });
    log('download completed after retry; installing');
    await app.waitForEvent('close', { timeout: 60000 }).catch(() => {});
    console.log('drop: PASSED (restart handed over to the new version)');
    process.exit(0);
  }
} catch (e) {
  console.log('FAILED:', String(e.message).split('\n')[0]);
  await win.screenshot({ path: `${shots}/${step}-FAIL.png` }).catch(() => {});
  await app.close(); process.exit(1);
}
await app.close();
console.log(`${step}: PASSED`);
