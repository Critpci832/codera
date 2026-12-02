// End-to-end journey test (runs the real built app under Playwright's Electron driver):
// first launch → onboarding → runtime download (real network, SHA-256 verified) →
// lesson → run code with interactive input → wrong answer → alternative correct answer →
// restart → progress and code restored.
import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const userData = process.env.CODERA_USER_DATA || fs.mkdtempSync('/tmp/codera-e2e-');
const shots = path.resolve('tests/screens'); fs.mkdirSync(shots, { recursive: true });
const env = { ...process.env, CODERA_USER_DATA: userData, CODERA_USE_ENV_PROXY: '1' };
let n = 10;
const shot = async (win, name) => win.screenshot({ path: `${shots}/${n++}-${name}.png` });
const log = (...a) => console.log('•', ...a);

async function launch() {
  const app = await electron.launch({ ...(process.env.CODERA_EXE ? { executablePath: process.env.CODERA_EXE, args: ['--no-sandbox'] } : { args: ['--no-sandbox', '.'] }), env });
  const win = await app.firstWindow();
  win.on('pageerror', e => console.log('[pageerror]', e.message));
  win.on('console', m => { if (m.type() === 'error') console.log('[console.error]', m.text()); });
  await win.setViewportSize({ width: 1440, height: 900 });
  await win.waitForSelector('#root > *');
  await win.locator('.boot').waitFor({ state: 'detached', timeout: 60000 });
  return { app, win };
}
async function setEditor(win, code, index = 0) {
  const ed = win.locator('.ws-right .cm-content').nth(index);
  await ed.click();
  await win.keyboard.press('Control+a');
  await win.keyboard.press('Delete');
  await win.keyboard.insertText(code);
}

// ---------- first launch ----------
let { app, win } = await launch();
await win.getByPlaceholder('Your first name').fill('Alex');
await win.getByRole('button', { name: 'Continue', exact: true }).click();
await win.getByRole('button', { name: /Complete beginner/ }).click();
await win.getByRole('button', { name: 'Continue', exact: true }).click();
await win.getByRole('button', { name: /Automate tasks/ }).click();
await win.getByRole('button', { name: 'Continue', exact: true }).click();
await win.getByText('Python Programming').first().waitFor();
await shot(win, 'onboarding-recommendation');
log('onboarding recommended Python');
await win.getByRole('button', { name: /Start learning/ }).click();

// Runtime setup modal appears because Python isn't installed yet.
await win.getByRole('dialog').waitFor();
await shot(win, 'runtime-prompt');
await win.getByRole('button', { name: /Download Python/ }).click();
await win.waitForTimeout(1500);
await shot(win, 'runtime-downloading');
await win.getByText('Ready!').waitFor({ timeout: 180_000 });
log('python runtime downloaded, verified and smoke-tested');
await win.getByRole('button', { name: 'Continue', exact: true }).click();
await shot(win, 'course-roadmap');

// ---------- lesson 1 ----------
await win.getByRole('button', { name: /Start course/ }).click();
await win.getByRole('heading', { name: 'Your first program' }).waitFor();
await shot(win, 'lesson-1');

// Run with output
await setEditor(win, 'print("Welcome to CODERA!")\n');
await win.getByRole('button', { name: /^Run/ }).click();
await win.locator('.console').getByText('Program finished').waitFor({ timeout: 20000 });
const out1 = await win.locator('.console').innerText();
assert.match(out1, /Welcome to CODERA!/);
log('run produced real output');

// Wrong answer: only one line
await win.getByRole('button', { name: /Check my code/ }).click();
await win.locator('.results .result.fail').first().waitFor({ timeout: 20000 });
await shot(win, 'lesson-1-wrong');
assert.equal(await win.locator('.lesson-body .result.pass').count(), 0);
log('incorrect answer rejected with feedback');

// Alternative correct solution (single print with \n) is accepted
await setEditor(win, 'print("Welcome to CODERA!\\nLet\'s write some Python.")\n');
await win.getByRole('button', { name: /Check my code/ }).click();
await win.getByText('All checks passed').waitFor({ timeout: 20000 });
await shot(win, 'lesson-1-passed');
log('alternative correct solution accepted');

// ---------- interactive input in the input lesson ----------
await win.getByRole('button', { name: /Next: Text, quotes/ }).click();
await win.getByRole('heading', { name: 'Text, quotes and comments' }).waitFor();
await setEditor(win, 'name = input("Your name? ")\nprint("Hi", name)\n');
await win.getByRole('button', { name: /^Run/ }).click();
await win.getByPlaceholder(/Type input/).waitFor();
await win.waitForTimeout(800);
await win.getByPlaceholder(/Type input/).fill('Grace');
await win.keyboard.press('Enter');
await win.locator('.console').getByText('Program finished').waitFor({ timeout: 20000 });
assert.match(await win.locator('.console').innerText(), /Hi Grace/);
await shot(win, 'interactive-input');
log('interactive stdin works');

// Infinite loop is stopped by the Stop button
await setEditor(win, 'while True:\n    pass\n');
await win.getByRole('button', { name: /^Run/ }).click();
await win.getByRole('button', { name: /Stop/ }).click();
await win.locator('.console').getByText('Program stopped').waitFor({ timeout: 10000 });
log('stop terminates a runaway program');

// Friendly error explanation
await setEditor(win, 'print(Hello)\n');
await win.getByRole('button', { name: /^Run/ }).click();
await win.locator('.friendly').getByText('Unknown name').waitFor({ timeout: 20000 });
await shot(win, 'friendly-error');
log('friendly error explanation shown, original kept');

// Leave unfinished code in this lesson to verify it persists
await setEditor(win, '# work in progress\nprint("draft")\n');
await win.waitForTimeout(1200);
await app.close();

// ---------- restart: progress restored ----------
({ app, win } = await launch());
await win.getByText(/Continue where you left off|Your recommended course/).waitFor();
await shot(win, 'home-after-restart');
const home = await win.locator('.continue-card').innerText();
assert.match(home, /1\/\d+ lessons/);
log('home shows saved progress after restart');
await win.getByRole('button', { name: /^Continue$/ }).click();
await win.getByRole('heading', { name: 'Text, quotes and comments' }).waitFor();
const code = await win.locator('.ws-right .cm-content').first().innerText();
assert.match(code, /work in progress/);
log('resumed exactly where we left off, with unsaved draft restored');
await app.close();
console.log('\nE2E JOURNEY PASSED. userData:', userData);
