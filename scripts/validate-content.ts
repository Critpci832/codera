// Content validator: structural checks + executes every reference solution, alternative
// solution and known-wrong attempt through the same checkers the app uses.
//   npm run validate                 (all courses)
//   npm run validate -- python       (one course)
// Python: uses CODERA_PYTHON or `python3`/`python` on PATH. HTML checks run in Electron.
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { loadCourse, loadLanguages } from '../electron/content';
import { runChecks, type EngineConfig } from '../electron/runner/engine';
import { runSqlChecks, type SqlDb } from '../src/shared/sqlcheck';
import { buildPreview } from '../src/shared/htmlcheck';
import type { Check, Exercise, FileMap, Language, Lesson } from '../src/shared/types';
import { DEFAULT_ENTRY, LANGUAGE_RUNTIME } from '../src/shared/types';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const contentDir = path.join(root, 'content');
const req = createRequire(import.meta.url);
// Windows has a 'python3' alias that only opens the Microsoft Store, so test that it really runs.
const pythonExe = process.env.CODERA_PYTHON || (['python3', 'python'].map(c => spawnSync(c, ['-c', 'import sys; print(sys.executable)'], { encoding: 'utf8' })).find(r => r.status === 0 && r.stdout.trim())?.stdout.trim()?? 'python');
const cfg: EngineConfig = {
  harnessDir: path.join(root, 'resources/harness'),
  sandboxRoot: path.join(os.tmpdir(), 'codera-validate'),
  pythonExe: () => pythonExe,
  nodeExe: process.execPath,
  nodeEnv: {},
  // Toolchains for compiled/scripting languages: CODERA_TOOLDIR_<RUNTIME>=folder laid out like the downloaded runtime.
  toolDir: (id: string) => process.env[`CODERA_TOOLDIR_${id.toUpperCase()}`] || null,
  bundledToolsDir: path.join(root, 'resources/tools'),
};

let errors = 0, checked = 0;
const fail = (where: string, msg: string) => { errors++; console.log(`  ✗ ${where}: ${msg}`); };

let SQL: any;
async function sqlInit() { if (!SQL) SQL = await req('sql.js')(); return SQL; }

interface HtmlJob { id: string; group: string; doc: string; expectPass: boolean; where: string }
const htmlJobs: HtmlJob[] = [];

function entryOf(lang: Language, ex: { entry?: string }) { return ex.entry || DEFAULT_ENTRY[lang.runtime!]; }
function asFiles(lang: Language, ex: { entry?: string; files?: FileMap }, sol: string | FileMap): FileMap {
  return typeof sol === 'string' ? { ...(ex.files ?? {}), [entryOf(lang, ex)]: sol } : { ...(ex.files ?? {}), ...sol };
}

async function evaluate(lang: Language, ex: Exercise, files: FileMap, where: string, expectPass: boolean) {
  checked++;
  const entry = entryOf(lang, ex);
  if (lang.runtime === 'sqljs') {
    const S = await sqlInit();
    const sol = asFiles(lang, ex, ex.solution)[entry];
    const make = (): SqlDb => { const db = new S.Database(); db.run('PRAGMA foreign_keys = ON;'); return db; };
    const r = runSqlChecks(make, ex.setup || '', files[entry] ?? '', sol, ex.checks);
    const passed = r.results.every(x => x.passed);
    if (passed !== expectPass) fail(where, `${expectPass ? 'should pass' : 'should FAIL'} but ${passed ? 'passed' : 'failed'}: ${JSON.stringify(r.results.filter(x => !x.passed).map(x => [x.name, x.message, x.error]))}`);
    return;
  }
  if (lang.runtime === 'browser') {
    const dom = ex.checks.filter(c => c.type === 'dom');
    const src = ex.checks.filter(c => c.type === 'source') as Extract<Check, { type: 'source' }>[];
    const srcOk = src.every(c => { const t = files[c.file || entry] ?? ''; const f = new RegExp(c.pattern, 'im').test(t); return c.absent ? !f : f; });
    if (!dom.length) { if (srcOk !== expectPass) fail(where, `source checks ${srcOk ? 'passed' : 'failed'} unexpectedly`); return; }
    const group = `g${htmlJobs.length}`;
    for (const c of dom) htmlJobs.push({ id: `${group}:${htmlJobs.length}`, group, doc: buildPreview(files, entry, { checks: [c], consoleShim: false }), expectPass, where: where + (srcOk ? '' : ' [source checks failed]') });
    if (!srcOk && expectPass) fail(where, 'source checks failed');
    return;
  }
  const r = await runChecks(cfg, lang.id, files, entry, ex.checks);
  if (r.passed !== expectPass) {
    const bad = r.results.filter(x => x.passed === expectPass ? false : !x.passed);
    fail(where, `${expectPass ? 'should pass' : 'should FAIL'} but ${r.passed ? 'passed' : 'failed'}. ${r.compileError ? 'Compile: ' + r.compileError.slice(0, 400) : ''} ${JSON.stringify(bad.map(x => ({ n: x.name, m: x.message, e: x.error?.slice(0, 300), a: x.actual?.slice(0, 200), x: x.expected?.slice(0, 200) })))}`);
  }
}

async function checkExercise(lang: Language, ex: Exercise, where: string, kind: string) {
  if (!ex.prompt) fail(where, 'missing prompt');
  if (!ex.checks?.length) fail(where, 'no checks');
  if (!ex.hints?.length || ex.hints.length < 2) fail(where, 'needs at least 2 progressive hints');
  if (ex.solution === undefined) { fail(where, 'missing solution'); return; }
  await evaluate(lang, ex, asFiles(lang, ex, ex.solution), `${where} [solution]`, true);
  for (const [i, alt] of (ex.alternatives ?? []).entries()) await evaluate(lang, ex, asFiles(lang, ex, alt), `${where} [alternative ${i + 1}]`, true);
  for (const [i, w] of (ex.wrong ?? []).entries()) await evaluate(lang, ex, asFiles(lang, ex, w), `${where} [wrong ${i + 1}]`, false);
  const starter = ex.files ? { ...ex.files } : { [entryOf(lang, ex)]: ex.starter ?? '' };
  await evaluate(lang, ex, starter, `${where} [starter]`, false);
  if (kind === 'debug' && !(ex.starter || ex.files)) fail(where, 'debug lesson needs buggy starter code');
}

async function checkLesson(lang: Language, l: Lesson, where: string) {
  if (!l.title || !l.objective) fail(where, 'missing title/objective');
  switch (l.kind) {
    case 'quiz':
      if (!l.quiz?.length) fail(where, 'quiz has no questions');
      l.quiz?.forEach((q, i) => { if (!(q.answer >= 0 && q.answer < q.choices.length)) fail(`${where} q${i + 1}`, 'answer index out of range'); if (!q.explain) fail(`${where} q${i + 1}`, 'missing explanation'); });
      break;
    case 'predict': {
      if (!l.predict) { fail(where, 'missing predict block'); break; }
      checked++;
      const entry = DEFAULT_ENTRY[lang.runtime!];
      const r = await runChecks(cfg, lang.id, { [entry]: l.predict.code }, entry, [{ type: 'output', name: 'run', expect: '\u0000never', stdin: l.predict.stdin }]);
      if (r.results[0].error || r.compileError) fail(where, `predict code errors: ${r.results[0].error ?? r.compileError}`);
      if (!r.results[0].actual) fail(where, 'predict code prints nothing');
      if (!l.predict.explain) fail(where, 'missing explanation');
      break;
    }
    case 'project': {
      const p = l.project;
      if (!p?.steps?.length) { fail(where, 'project has no steps'); break; }
      let files = { ...p.files };
      for (const [i, s] of p.steps.entries()) {
        const ex: Exercise = { prompt: s.instructions, checks: s.checks, hints: s.hints, solution: s.solution, entry: p.entry, files: p.files, setup: p.setup };
        if (!s.hints || s.hints.length < 2) fail(`${where} step ${i + 1}`, 'needs at least 2 hints');
        await evaluate(lang, ex, files, `${where} step ${i + 1} [before]`, false);
        files = { ...files, ...s.solution };
        await evaluate(lang, ex, files, `${where} step ${i + 1} [solution]`, true);
      }
      break;
    }
    case 'assessment':
      if (!l.quiz?.length) fail(where, 'assessment needs a quiz');
      if (!l.tasks?.length) fail(where, 'assessment needs coding tasks');
      for (const [i, t] of (l.tasks ?? []).entries()) await checkExercise(lang, t, `${where} task ${i + 1}`, 'challenge');
      break;
    default:
      if (!l.exercise) { fail(where, 'missing exercise'); break; }
      if (!l.body) fail(where, 'missing explanation body');
      await checkExercise(lang, l.exercise, where, l.kind);
  }
}

async function runHtmlJobs() {
  if (!htmlJobs.length) return;
  const jobFile = path.join(os.tmpdir(), 'codera-html-jobs.json');
  fs.writeFileSync(jobFile, JSON.stringify(htmlJobs));
  const electron = req('electron') as string;
  const args = [path.join(root, 'scripts/validate-html.cjs'), jobFile];
  const useXvfb = process.platform === 'linux' && !process.env.DISPLAY;
  const r = useXvfb
    ? spawnSync('xvfb-run', ['-a', electron, '--no-sandbox', ...args], { encoding: 'utf8', timeout: 300_000 })
    : spawnSync(electron, args, { encoding: 'utf8', timeout: 300_000 });
  const out = fs.existsSync(jobFile + '.out') ? JSON.parse(fs.readFileSync(jobFile + '.out', 'utf8')) : null;
  if (!out) { fail('html', `Electron validator produced no output: ${r.stderr?.slice(0, 500)}`); return; }
  const groups = new Map<string, { job: HtmlJob; res: any[] }>();
  for (const j of htmlJobs) {
    const res = out[j.id] as { passed: boolean; message?: string; name: string }[] | null;
    const g = groups.get(j.group) ?? { job: j, res: [] };
    g.res.push(...(res ?? [{ name: 'timeout', passed: false, message: 'no result (page timed out?)' }]));
    groups.set(j.group, g);
  }
  for (const { job, res } of groups.values()) {
    checked++;
    const passed = res.every(x => x.passed);
    if (passed !== job.expectPass) fail(job.where, `${job.expectPass ? 'should pass' : 'should FAIL'}: ${JSON.stringify(res.filter(x => !x.passed))}`);
  }
}

async function main() {
  const only = process.argv[2];
  const langs = loadLanguages(contentDir);
  const ids = new Set<string>();
  for (const lang of langs) {
    // A course still being written can be validated by naming it: npm run validate -- <courseId>
    if (lang.status === 'development' && !(only && lang.courseId === only)) {
      if (!lang.plannedOutline?.length && !lang.courseId) fail(lang.id, 'development language needs a planned outline');
      continue;
    }
    if (!lang.courseId) { fail(lang.id, 'runnable language without courseId'); continue; }
    if (only && lang.courseId !== only) continue;
    // Compiled/scripting languages need their toolchain (CODERA_TOOLDIR_<RUNTIME>). Plain CI runs skip
    // them; the Runtimes workflow installs every toolchain on Windows and sets CODERA_REQUIRE_TOOLCHAINS=1.
    const rt = lang.runtime && lang.runtime !== 'python' ? LANGUAGE_RUNTIME[lang.runtime] : undefined;
    const deps = rt === 'kotlin' ? ['kotlin', 'jdk'] : rt ? [rt] : [];
    const missing = deps.filter(d => !cfg.toolDir!(d));
    if (missing.length) {
      if (process.env.CODERA_REQUIRE_TOOLCHAINS) fail(lang.id, `toolchain not available: ${missing.join(', ')}`);
      else console.log(`\n${lang.name}: skipped — toolchain not installed here (${missing.join(', ')}). Set CODERA_TOOLDIR_${missing[0].toUpperCase()} to validate it.`);
      continue;
    }
    const course = loadCourse(contentDir, lang.courseId);
    const lessons = course.modules.flatMap(m => m.lessons);
    console.log(`\n${course.title}: ${course.modules.length} modules, ${lessons.length} lessons`);
    for (const m of course.modules) {
      for (const l of m.lessons) {
        const key = `${course.id}/${l.id}`;
        if (ids.has(key)) fail(key, 'duplicate lesson id');
        ids.add(key);
        await checkLesson(lang, l, `${course.id}/${m.id}/${l.id}`);
      }
    }
  }
  await runHtmlJobs();
  console.log(`\n${checked} executions checked, ${errors} problem(s).`);
  process.exit(errors ? 1 : 0);
}
main();
