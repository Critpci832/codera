// Visual tour + extra journeys: catalog search, SQL workspace, HTML preview, quiz,
// project, in-development language, settings, light theme, progress.
import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
// Work on a throw-away copy of the given profile so the tour is repeatable.
const userData = fs.mkdtempSync('/tmp/codera-tour-');
if (process.env.CODERA_USER_DATA) fs.cpSync(process.env.CODERA_USER_DATA, userData, { recursive: true });
const shots = path.resolve('tests/screens/tour'); fs.mkdirSync(shots, { recursive: true });
const app = await electron.launch({ ...(process.env.CODERA_EXE ? { executablePath: process.env.CODERA_EXE, args: ['--no-sandbox'] } : { args: ['--no-sandbox', '.'] }), env: { ...process.env, CODERA_USER_DATA: userData } });
const win = await app.firstWindow();
win.on('pageerror', e => console.log('[pageerror]', e.message));
await win.setViewportSize({ width: 1440, height: 900 });
await win.waitForSelector('#root > *');
await win.locator('nav.sidebar').waitFor({ timeout: 30000 });
await win.locator('.boot').waitFor({ state: 'detached', timeout: 30000 });
process.on('unhandledRejection', async (e) => { console.log('FAILED:', e.message.split('\n')[0]); try { await win.screenshot({ path: `${shots}/FAIL.png` }); } catch {} await app.close(); process.exit(1); });
const shot = (n) => win.screenshot({ path: `${shots}/${n}.png` });
const log = (...a) => console.log('•', ...a);
async function setEditor(code) {
  await win.locator('.ws-right .cm-content').first().click();
  await win.keyboard.press('Control+a'); await win.keyboard.press('Delete');
  await win.keyboard.insertText(code);
}
async function openLesson(moduleName, lessonName) {
  const lesson = win.getByRole('button', { name: lessonName });
  if (!(await lesson.count())) await win.getByRole('button', { name: moduleName }).click();
  await lesson.first().click();
}
const nav = (label) => win.locator('nav.sidebar').getByRole('button', { name: label, exact: true }).click();

try {
await shot('01-home');
await nav('Courses');
await shot('02-catalog');
await win.getByPlaceholder(/Search languages/).fill('data');
assert.ok(await win.getByRole('button', { name: /SQL/ }).count());
await shot('03-catalog-search');
await win.getByPlaceholder(/Search languages/).fill('');
await win.getByRole('button', { name: /Rust/ }).click();
await win.getByText('In development — not available yet.').waitFor();
assert.equal(await win.getByRole('button', { name: /^Run/ }).count(), 0);
await shot('04-in-development');
log('in-development language shows plan, no Run button');

// SQL lesson
await nav('Courses');
await win.getByRole('button', { name: /SQL/ }).first().click();
await win.getByRole('heading', { name: 'SQL and Databases' }).waitFor();
await shot('05-sql-roadmap');
await openLesson(/Querying data/, /Filtering with WHERE/);
await setEditor("SELECT title, genre, price FROM books WHERE price < 10 AND stock > 0 AND (genre = 'fantasy' OR genre = 'sci-fi');");
await win.getByRole('button', { name: /^Run/ }).click();
await win.locator('.sql-grid table').first().waitFor();
await shot('06-sql-results');
await win.getByRole('button', { name: /Check my code/ }).click();
await win.getByText('All checks passed').waitFor({ timeout: 15000 });
log('SQL: real query results + alternative correct query accepted');
await win.getByRole('tab', { name: /Schema/ }).click();
await shot('07-sql-schema');

// HTML lesson
await nav('Courses');
await win.getByRole('button', { name: /HTML & CSS/ }).first().click();
await openLesson(/Styling with CSS/, /The box model/);
await win.getByRole('heading', { name: 'The box model' }).waitFor();
await win.getByRole('tab', { name: 'style.css' }).click();
await setEditor('.card { box-sizing: border-box; width: 320px; padding: 24px; border: 1px solid #cbd5e1; border-radius: 16px; margin: 32px auto; }');
await win.getByRole('button', { name: /^Run/ }).click();
await win.waitForTimeout(600);
await shot('08-html-preview');
await win.getByRole('button', { name: /Check my code/ }).click();
await win.getByText('All checks passed').waitFor({ timeout: 15000 });
log('HTML/CSS: live preview + DOM checks pass');

// JavaScript lesson run
await nav('Courses');
await win.getByRole('button', { name: /JavaScript/ }).first().click();
await openLesson(/First steps in JavaScript/, /Hello, JavaScript/);
await win.getByRole('heading', { name: 'Hello, JavaScript' }).waitFor();
await setEditor('console.log("Hello from JavaScript!");\nconsole.log("2 + 3 =", 2 + 3);\nconsole.log("Ready to learn.");\n');
await win.getByRole('button', { name: /Check my code/ }).click();
await win.getByText('All checks passed').waitFor({ timeout: 15000 });
await shot('09-js-passed');
log('JavaScript runs on bundled Node and passes');

// TypeScript: real compiler, type error blocks running, then passes
await nav('Courses');
await win.getByRole('button', { name: /TypeScript/ }).first().click();
await openLesson(/Type basics/, /Types and inference/);
await win.getByRole('heading', { name: 'Types and inference' }).waitFor();
await setEditor('const n: number = "oops";\nconsole.log(n);\n');
await win.getByRole('button', { name: /^Run/ }).click();
await win.locator('.console').getByText(/TS2322/).waitFor({ timeout: 20000 });
await shot('09b-ts-type-error');
await setEditor('function fullName(first: string, last: string): string {\n  return `${first} ${last}`;\n}\nfunction initials(first: string, last: string): string {\n  return `${first[0].toUpperCase()}.${last[0].toUpperCase()}.`;\n}\nfunction isAdult(age: number): boolean {\n  return age >= 18;\n}\nconsole.log(fullName("Ada", "Lovelace"), initials("Ada", "Lovelace"), isAdult(36));\n');
await win.getByRole('button', { name: /Check my code/ }).click();
await win.getByText('All checks passed').waitFor({ timeout: 30000 });
log('TypeScript: compiler errors block running; typed solution passes');
await nav('Courses');
await win.getByRole('button', { name: /JavaScript/ }).first().click();
await openLesson(/First steps in JavaScript/, /Variables with let and const/);

// Hints + solution flow
await win.getByRole('heading', { name: 'Variables with let and const' }).waitFor();
await win.getByRole('button', { name: /Show a hint/ }).click();
await win.getByRole('button', { name: /Next hint/ }).click();
await win.getByRole('button', { name: /Show worked solution/ }).click();
await win.getByRole('button', { name: /Show it anyway/ }).click();
await win.getByText('Worked solution').waitFor();
await shot('10-hints-solution');
log('progressive hints then solution');

// Quiz (Python module 1)
await nav('Courses');
await win.getByRole('button', { name: /Python/ }).first().click();
await openLesson(/First steps/, /Quiz: first steps/);
const answers = [1, 1, 2, 2, 1];
for (let i = 0; i < answers.length; i++) {
  await win.getByRole('radiogroup', { name: `Question ${i + 1}` }).getByRole('radio').nth(answers[i]).click();
}
await win.getByRole('button', { name: 'Submit answers' }).click();
await win.getByText(/You scored 100%/).waitFor();
await shot('11-quiz');
log('quiz scored and completed');

// Project
await win.getByRole('button', { name: /Python Programming/ }).first().click();
await openLesson(/Repeating with loops/, /Project: grade book/);
await win.getByText('Milestones', { exact: true }).waitFor();
await shot('12-project');

// Predict
await win.getByRole('button', { name: /Python Programming/ }).first().click();
await openLesson(/First steps/, /Predict: numbers and strings/);
await win.getByLabel('Your prediction').fill('3.5\n3 1\n72\nhahaha\n9');
await win.getByRole('button', { name: /Run it and compare/ }).click();
await win.getByText('Correct prediction!').waitFor({ timeout: 20000 });
await shot('13-predict');
log('predict-the-output runs real code and compares');

// Progress + settings + light theme
await nav('Progress');
await shot('14-progress');
await nav('Settings');
await shot('15-settings');
await win.getByRole('group', { name: 'Theme' }).getByRole('button', { name: 'Light' }).click();
await win.waitForTimeout(300);
await shot('16-settings-light');
await nav('Home');
await shot('17-home-light');
await nav('Courses');
await win.getByRole('button', { name: /Python/ }).first().click();
await openLesson(/First steps/, /Getting input from the user/);
await win.waitForTimeout(400);
await shot('18-lesson-light');
await nav('Settings');
await win.getByRole('group', { name: 'Theme' }).getByRole('button', { name: 'Dark' }).click();
await nav('Playground');
await win.waitForTimeout(400);
await shot('19-playground');
} catch (e) {
  console.log('FAILED:', String(e.message).split('\n')[0]);
  await win.screenshot({ path: `${shots}/FAIL.png` });
  await app.close();
  process.exit(1);
}
await app.close();
console.log('\nTOUR PASSED');
