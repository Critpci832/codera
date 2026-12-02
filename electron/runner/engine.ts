// Execution engine for process-based languages (Python, JavaScript, TypeScript).
// SQL (sql.js worker) and HTML/CSS (sandboxed preview) run in the renderer.
import fs from 'node:fs';
import path from 'node:path';
import { runProcess, baseEnv, makeWorkspace, removeWorkspace, Handle } from './process';
import { explainError } from './errors';
import { compileTypeScript } from './tsc';
import { isToolchainLanguage, startToolchainRun, runToolchainChecks, ToolMissingError } from './toolchain';
import type { Check, CheckReport, CheckResult, FileMap, RunExit } from '../../src/shared/types';
import { DEFAULT_ENTRY } from '../../src/shared/types';

export interface EngineConfig {
  harnessDir: string;
  sandboxRoot: string;
  pythonExe: () => string | null;       // null => runtime not installed
  nodeExe: string;                      // Electron binary (with ELECTRON_RUN_AS_NODE) or node
  nodeEnv: Record<string, string>;
  tsLibDir?: string;                    // packaged builds: folder with TypeScript's lib.*.d.ts
  toolDir?: (runtimeId: string) => string | null;   // installed toolchains (Java, Go, …)
  bundledToolsDir?: string;             // tools shipped with CODERA (Lua)
}

export const LIMITS = {
  runTimeoutMs: 30_000,        // interactive runs: reset whenever the learner sends input
  checkTimeoutMs: 8_000,
  maxOutputBytes: 256 * 1024,
};

const MARK = '\x1eCODERA_RESULT\x1e';

export class RuntimeMissingError extends Error {
  constructor(public runtimeId: string) { super(`Runtime ${runtimeId} is not installed`); }
}

function defaultEntry(language: string) {
  return (DEFAULT_ENTRY as Record<string, string>)[language] ?? 'main.js';
}
const toolCfg = (cfg: EngineConfig) => ({ toolDir: cfg.toolDir ?? (() => null), bundledDir: cfg.bundledToolsDir ?? '', sandboxRoot: cfg.sandboxRoot });

function command(cfg: EngineConfig, language: string, ws: string, script: string, args: string[]) {
  if (language === 'python') {
    const exe = cfg.pythonExe();
    if (!exe) throw new RuntimeMissingError('python');
    return { cmd: exe, args: ['-u', script, ...args], env: baseEnv(ws, [path.dirname(exe)]) };
  }
  return { cmd: cfg.nodeExe, args: [script, ...args], env: { ...baseEnv(ws), ...cfg.nodeEnv } };
}

function compileIfNeeded(language: string, ws: string, files: FileMap, libDir?: string): { ok: boolean; text: string; line?: number; file?: string } {
  if (language !== 'typescript') return { ok: true, text: '' };
  const r = compileTypeScript(ws, Object.keys(files), libDir);
  const first = r.diagnostics[0];
  return { ok: r.ok, text: r.text, line: first?.line, file: first?.file };
}

export interface RunHandle { handle: Handle | null; done: Promise<RunExit> }

/** Interactive run: streams output, accepts stdin, cleans up its workspace afterwards. */
export function startRun(
  cfg: EngineConfig, runId: string, language: string, files: FileMap, entry: string | undefined,
  onData: (stream: 'stdout' | 'stderr' | 'system', s: string) => void,
): RunHandle {
  if (isToolchainLanguage(language)) {
    let r;
    try { r = startToolchainRun(toolCfg(cfg), runId, language, files, entry || defaultEntry(language), onData); }
    catch (e) { if (e instanceof ToolMissingError) throw new RuntimeMissingError(e.runtimeId); throw e; }
    // Input typed while the program is still compiling is queued and delivered when it starts.
    let real: Handle | null = null, stopped = false, eof = false;
    const queued: string[] = [];
    r.handle.then(h => { real = h; if (!h) return; if (stopped) h.stop(); queued.forEach(d => h.write(d)); if (eof) h.closeStdin(); });
    const proxy: Handle = {
      promise: r.done.then(x => ({ code: x.code, signal: null, stdout: '', stderr: '', timedOut: !!x.timedOut, outputLimited: !!x.outputLimited, stopped: !!x.stopped, durationMs: x.durationMs })),
      write: d => (real ? real.write(d) : queued.push(d)),
      closeStdin: () => (real ? real.closeStdin() : (eof = true)),
      stop: () => (real ? real.stop() : (stopped = true)),
    };
    return { handle: proxy, done: r.done };
  }
  const ws = makeWorkspace(cfg.sandboxRoot, files);
  const ent = entry || defaultEntry(language);
  const t0 = Date.now();
  const compiled = compileIfNeeded(language, ws, files, cfg.tsLibDir);
  if (!compiled.ok) {
    removeWorkspace(ws);
    onData('stderr', compiled.text + '\n');
    const friendly = explainError('typescript', compiled.text);
    if (friendly && compiled.line) { friendly.line = compiled.line; friendly.file = compiled.file; }
    return { handle: null, done: Promise.resolve({ runId, code: 1, durationMs: Date.now() - t0, compileError: true, friendly }) };
  }
  const script = language === 'python' ? ent
    : path.join(cfg.harnessDir, 'js_run.js');
  const args = language === 'python' ? [] : [language === 'typescript' ? ent.replace(/\.ts$/, '.js') : ent];
  let c;
  try { c = command(cfg, language, ws, script, args); }
  catch (e) { removeWorkspace(ws); throw e; }
  let stderrAll = '';
  const handle = runProcess({
    cmd: c.cmd, args: c.args, cwd: ws, env: c.env, interactive: true, idleResetOnInput: true,
    timeoutMs: LIMITS.runTimeoutMs, maxOutputBytes: LIMITS.maxOutputBytes,
    onData: (stream, s) => { if (stream === 'stderr') stderrAll += s; onData(stream, cleanPaths(s, ws)); },
  });
  const done = handle.promise.then((r) => {
    removeWorkspace(ws);
    const friendly = r.code !== 0 && !r.stopped && !r.timedOut ? explainError(language, stderrAll) : null;
    if (r.spawnError) onData('system', `Could not start the ${language} runtime: ${r.spawnError}\n`);
    return {
      runId, code: r.code, signal: r.signal, timedOut: r.timedOut, outputLimited: r.outputLimited,
      stopped: r.stopped, durationMs: r.durationMs, friendly,
    } as RunExit;
  });
  return { handle, done };
}

function cleanPaths(s: string, ws: string) {
  // Show "main.py" rather than the long temporary workspace path.
  return s.split(ws + path.sep).join('').split(ws).join('.');
}

export function normalizeOutput(s: string) {
  return s.replace(/\r\n/g, '\n').split('\n').map(l => l.replace(/\s+$/, '')).join('\n').replace(/^\n+|\n+$/g, '');
}

function compareOutput(actual: string, check: Extract<Check, { type: 'output' }>): boolean {
  const a = normalizeOutput(actual);
  const e = normalizeOutput(check.expect);
  switch (check.match ?? 'exact') {
    case 'contains': return a.includes(e);
    case 'regex': return new RegExp(check.expect, 'm').test(a);
    case 'lines-unordered': return a.split('\n').sort().join('\n') === e.split('\n').sort().join('\n');
    default: return a === e;
  }
}

/** Evaluates an exercise against its checks. Each check runs in a fresh process. */
export async function runChecks(cfg: EngineConfig, language: string, files: FileMap, entry: string | undefined, checks: Check[]): Promise<CheckReport> {
  if (isToolchainLanguage(language)) {
    try { return await runToolchainChecks(toolCfg(cfg), language, files, entry || defaultEntry(language), checks); }
    catch (e) { if (e instanceof ToolMissingError) throw new RuntimeMissingError(e.runtimeId); throw e; }
  }
  const t0 = Date.now();
  const ent = entry || defaultEntry(language);
  const results: CheckResult[] = [];
  const ws = makeWorkspace(cfg.sandboxRoot, files);
  try {
    const compiled = compileIfNeeded(language, ws, files, cfg.tsLibDir);
    if (!compiled.ok) {
      const friendly = explainError('typescript', compiled.text);
      if (friendly && compiled.line) { friendly.line = compiled.line; friendly.file = compiled.file; }
      return { passed: false, results: checks.map(c => ({ name: c.name, passed: false, message: 'Fix the type errors first.' })), compileError: compiled.text, friendly, durationMs: Date.now() - t0 };
    }
    let firstFriendly = null as CheckResult['friendly'];
    for (let i = 0; i < checks.length; i++) {
      const check = checks[i];
      if (check.type === 'source') {
        const target = check.file || ent;
        const src = files[target] ?? '';
        const found = new RegExp(check.pattern, 'm').test(stripComments(language, src));
        const passed = check.absent ? !found : found;
        results.push({ name: check.name, passed, message: passed ? undefined : check.message });
        continue;
      }
      if (check.type !== 'output' && check.type !== 'test') {
        results.push({ name: check.name, passed: false, message: `Check type ${check.type} is not supported for ${language}.` });
        continue;
      }
      // Every check gets a fresh copy of the workspace so files written by one run can't leak into the next.
      const cws = ws + `-c${i}`;
      fs.cpSync(ws, cws, { recursive: true });
      const specPath = path.join(cws, `.check-${i}.json`);
      const spec: any = { entry: path.join(cws, ent), stdin: check.stdin ?? '', test: check.type === 'test' ? check.code : null };
      if (language === 'typescript') spec.compiled = path.join(cws, ent.replace(/\.ts$/, '.js'));
      fs.writeFileSync(specPath, JSON.stringify(spec));
      const harness = path.join(cfg.harnessDir, language === 'python' ? 'py_check.py' : 'js_check.js');
      let res: CheckResult;
      try {
        const c = command(cfg, language, cws, harness, [specPath]);
        const r = await runProcess({ cmd: c.cmd, args: c.args, cwd: cws, env: c.env, timeoutMs: LIMITS.checkTimeoutMs, maxOutputBytes: LIMITS.maxOutputBytes }).promise;
        res = interpret(language, check, r, cws);
      } finally {
        removeWorkspace(cws);
      }
      if (res.friendly && !firstFriendly) firstFriendly = res.friendly;
      results.push(res);
    }
    return { passed: results.every(r => r.passed), results, friendly: firstFriendly, durationMs: Date.now() - t0 };
  } finally {
    removeWorkspace(ws);
  }
}

function stripComments(language: string, src: string) {
  if (language === 'python') return src.replace(/(^|\s)#.*$/gm, '$1');
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

function interpret(language: string, check: Check, r: Awaited<Handle['promise']>, ws: string): CheckResult {
  const name = check.name;
  if (r.spawnError) return { name, passed: false, message: `Could not start the runtime: ${r.spawnError}` };
  if (r.timedOut) return { name, passed: false, message: `Your program took longer than ${LIMITS.checkTimeoutMs / 1000}s. Look for a loop that never ends, or a prompt waiting for input the check doesn't give.` };
  if (r.outputLimited) return { name, passed: false, message: 'Your program printed far too much output — probably an infinite loop containing a print.' };
  const idx = r.stdout.lastIndexOf(MARK);
  if (idx < 0) {
    const err = cleanPaths(r.stderr || r.stdout, ws).trim();
    return { name, passed: false, message: 'The program stopped unexpectedly.', error: err, friendly: explainError(language, err) };
  }
  let data: any;
  try { data = JSON.parse(r.stdout.slice(idx + MARK.length).trim()); }
  catch { return { name, passed: false, message: 'Could not read the check result.' }; }
  const actual = String(data.stdout ?? '');
  if (data.error) {
    const tb = cleanPaths(String(data.error.traceback || `${data.error.type}: ${data.error.message}`), ws);
    const friendly = explainError(language, tb);
    if (friendly && data.error.line) { friendly.line = data.error.line; friendly.file = data.error.file; }
    return { name, passed: false, message: `Your program raised ${data.error.type}: ${data.error.message}`, error: tb, actual, friendly };
  }
  if (check.type === 'output') {
    const passed = compareOutput(actual, check);
    return passed ? { name, passed } : {
      name, passed, expected: normalizeOutput(check.expect), actual: normalizeOutput(actual),
      message: check.stdin ? `With input ${JSON.stringify(check.stdin.trim().split('\n'))}, the output didn't match.` : "The output didn't match what was expected.",
    };
  }
  const t = data.test || { passed: false, message: 'The check did not run.' };
  let friendly = null;
  let error: string | undefined;
  if (t.error) {
    error = cleanPaths(String(t.error.traceback || ''), ws);
    friendly = explainError(language, error);
    if (friendly && t.error.line) { friendly.line = t.error.line; friendly.file = t.error.file; }
  }
  return { name, passed: !!t.passed, message: t.passed ? undefined : t.message, actual: t.passed ? undefined : actual, error, friendly };
}
