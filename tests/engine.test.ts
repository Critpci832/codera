// Unit/integration tests for the execution engine, checkers and runtime manager.
import { describe, it, expect, beforeAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { execSync, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { runProcess, baseEnv, makeWorkspace, sanitizeRelPath } from '../electron/runner/process';
import { runChecks, startRun, type EngineConfig } from '../electron/runner/engine';
import { outputMismatchMessage } from '../electron/runner/errors';
import { loadCourse } from '../electron/content';
import { explainError } from '../electron/runner/errors';
import { RuntimeManager, type Fetcher, type RuntimeDef } from '../electron/runtimes/manager';
import { runSqlChecks } from '../src/shared/sqlcheck';
import { buildPreview } from '../src/shared/htmlcheck';
import type { RuntimeProgress } from '../src/shared/types';

const root = path.resolve(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'codera-test-'));
// Find a real Python (Windows ships a 'python3' alias that just opens the Store).
// Resolve the absolute path: the sandboxed runner uses a minimal PATH.
const python = (['python3', 'python'].map(c => spawnSync(c, ['-c', 'import sys; print(sys.executable)'], { encoding: 'utf8' })).find(r => r.status === 0 && r.stdout.trim())?.stdout.trim() ?? '');
const itPy = python ? it : it.skip;
const cfg: EngineConfig = {
  harnessDir: path.join(root, 'resources/harness'), sandboxRoot: path.join(tmp, 'sandbox'),
  pythonExe: () => python, nodeExe: process.execPath, nodeEnv: {},
};

describe('process runner', () => {
  it('kills programs that exceed the time limit', async () => {
    const ws = makeWorkspace(tmp, {});
    const r = await runProcess({ cmd: process.execPath, args: ['-e', 'setInterval(() => {}, 1000)'], cwd: ws, env: baseEnv(ws), timeoutMs: 400, maxOutputBytes: 1e6 }).promise;
    expect(r.timedOut).toBe(true);
    expect(r.durationMs).toBeLessThan(3000);
  });

  it('stops programs that print too much', async () => {
    const ws = makeWorkspace(tmp, {});
    const r = await runProcess({ cmd: process.execPath, args: ['-e', 'for(;;) console.log("x".repeat(200))'], cwd: ws, env: baseEnv(ws), timeoutMs: 10000, maxOutputBytes: 50_000 }).promise;
    expect(r.outputLimited).toBe(true);
    expect(r.stdout.length).toBeLessThanOrEqual(50_000);
  });

  it('cleans up the whole process tree on stop', async () => {
    const ws = makeWorkspace(tmp, {});
    const script = `const c = require('child_process').spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { stdio: 'ignore' }); console.log(c.pid); setInterval(()=>{},1000);`;
    let out = '';
    const h = runProcess({ cmd: process.execPath, args: ['-e', script], cwd: ws, env: baseEnv(ws), timeoutMs: 10000, maxOutputBytes: 1e6, onData: (_s, d) => { out += d; } });
    while (!out.trim()) await new Promise(r => setTimeout(r, 50));
    const grandchild = Number(out.trim());
    h.stop();
    const r = await h.promise;
    expect(r.stopped).toBe(true);
    await new Promise(r => setTimeout(r, 200));
    // A killed process can linger as a zombie until reaped by init; that's not "running".
    let state = 'gone';
    try { state = fs.readFileSync(`/proc/${grandchild}/status`, 'utf8').match(/State:\s+(\w)/)?.[1] ?? 'gone'; } catch { /* gone */ }
    if (process.platform === 'linux') expect(['gone', 'Z', 'X']).toContain(state);
  });

  it('does not leak the parent environment', async () => {
    process.env.CODERA_SECRET_TEST = 'hunter2';
    const ws = makeWorkspace(tmp, {});
    const r = await runProcess({ cmd: process.execPath, args: ['-e', 'console.log(process.env.CODERA_SECRET_TEST ?? "none")'], cwd: ws, env: baseEnv(ws), timeoutMs: 5000, maxOutputBytes: 1e6 }).promise;
    expect(r.stdout.trim()).toBe('none');
  });

  it('rejects file names that escape the workspace', () => {
    expect(() => sanitizeRelPath('../evil.py')).toThrow();
    expect(() => sanitizeRelPath('/etc/passwd')).not.toThrow(); // made relative
    expect(sanitizeRelPath('/etc/passwd')).toBe(path.normalize('etc/passwd'));
    expect(sanitizeRelPath('src/util.py')).toBe(path.normalize('src/util.py'));
  });
});

describe('checks', () => {
  const ex = [{ type: 'output' as const, name: 'sum', stdin: '2\n3\n', expect: '5' }, { type: 'test' as const, name: 'fn', stdin: '0\n0\n', code: 'assert add(2, 2) == 4, "add broken"' }];
  itPy('accepts a correct Python solution and an alternative one', async () => {
    const a = await runChecks(cfg, 'python', { 'main.py': 'def add(a, b):\n    return a + b\nprint(add(int(input()), int(input())))\n' }, undefined, ex);
    expect(a.passed).toBe(true);
    const b = await runChecks(cfg, 'python', { 'main.py': 'add = lambda a, b: sum([a, b])\nx = int(input()); y = int(input())\nprint(f"{add(x, y)}")\n' }, undefined, ex);
    expect(b.passed).toBe(true);
  });
  itPy('rejects wrong answers with useful feedback', async () => {
    const r = await runChecks(cfg, 'python', { 'main.py': 'def add(a, b):\n    return a - b\nprint(add(int(input()), int(input())))\n' }, undefined, ex);
    expect(r.passed).toBe(false);
    expect(r.results[0].expected).toBe('5');
    expect(r.results[0].actual).toBe('-1');
    expect(r.results[1].message).toBe('add broken');
  });
  itPy('explains runtime errors and points at the line', async () => {
    const r = await runChecks(cfg, 'python', { 'main.py': 'x = 1\nprint(y)\n' }, undefined, [{ type: 'output', name: 'o', expect: '1' }]);
    expect(r.results[0].friendly?.title).toBe('Unknown name');
    expect(r.results[0].friendly?.line).toBe(2);
    expect(r.results[0].error).toContain("NameError");
  });
  itPy('times out infinite loops during checks', async () => {
    const r = await runChecks({ ...cfg }, 'python', { 'main.py': 'while True:\n    pass\n' }, undefined, [{ type: 'output', name: 'o', expect: '' }]);
    expect(r.results[0].message).toMatch(/took longer/);
  }, 20000);
  it('runs JavaScript checks including async code', async () => {
    const r = await runChecks(cfg, 'javascript', { 'main.js': 'const sq = x => x * x;\nsetTimeout(() => console.log("later"), 10);\n' }, undefined,
      [{ type: 'test', name: 't', code: 'assertEqual(sq(4), 16); assert(output.includes("later"), "async output")' }]);
    expect(r.passed).toBe(true);
  });
  it('type-checks TypeScript before running', async () => {
    const bad = await runChecks(cfg, 'typescript', { 'main.ts': 'const n: number = "x";\nconsole.log(n);\n' }, undefined, [{ type: 'output', name: 'o', expect: 'x' }]);
    expect(bad.passed).toBe(false);
    expect(bad.compileError).toMatch(/TS2322/);
    expect(bad.friendly?.title).toBe('Type mismatch');
    const good = await runChecks(cfg, 'typescript', { 'main.ts': 'const n: number = 4;\nconsole.log(n * 2);\n' }, undefined, [{ type: 'output', name: 'o', expect: '8' }]);
    expect(good.passed).toBe(true);
  }, 20000);
  it('type-checks with lib files from a separate folder (packaged layout)', async () => {
    const libDir = path.join(tmp, 'tslib');
    fs.mkdirSync(libDir, { recursive: true });
    const src = path.join(root, 'node_modules/typescript/lib');
    for (const f of fs.readdirSync(src)) if (/^lib\..*\.d\.ts$/.test(f)) fs.copyFileSync(path.join(src, f), path.join(libDir, f));
    const r = await runChecks({ ...cfg, tsLibDir: libDir }, 'typescript', { 'main.ts': 'const xs: number[] = [1, 2];\nconsole.log(xs.map(x => x * 2).join(","));\n' }, undefined, [{ type: 'output', name: 'o', expect: '2,4' }]);
    expect(r.compileError).toBeUndefined();
    expect(r.passed).toBe(true);
  }, 20000);
  itPy('streams interactive input to running programs', async () => {
    let out = '';
    const r = startRun(cfg, 'r1', 'python', { 'main.py': 'n = input("Name? ")\nprint("Hi", n)\n' }, undefined, (_s, d) => { out += d; });
    await new Promise(res => setTimeout(res, 300));
    r.handle!.write('Ada\n');
    const exit = await r.done;
    expect(exit.code).toBe(0);
    expect(out).toContain('Hi Ada');
  });
});

describe('SQL checker', () => {
  const req = createRequire(import.meta.url);
  let SQL: any;
  beforeAll(async () => { SQL = await req('sql.js')(); });
  const setup = 'CREATE TABLE t (id INTEGER PRIMARY KEY, v INTEGER); INSERT INTO t VALUES (1, 5), (2, 9), (3, 1);';
  const make = () => new SQL.Database();
  it('accepts any query producing the same result', () => {
    const sol = 'SELECT v FROM t WHERE v > 2 ORDER BY v';
    expect(runSqlChecks(make, setup, 'select v from t where not v <= 2', sol, [{ type: 'query', name: 'q' }]).results[0].passed).toBe(true);
    expect(runSqlChecks(make, setup, 'select v from t where v > 2 order by v desc', sol, [{ type: 'query', name: 'q', ordered: true }]).results[0].passed).toBe(false);
  });
  it('verifies data changes', () => {
    const r = runSqlChecks(make, setup, 'UPDATE t SET v = v + 1', 'UPDATE t SET v = v + 1 WHERE id > 0', [{ type: 'query', name: 'q', verify: 'SELECT * FROM t' }]);
    expect(r.results[0].passed).toBe(true);
  });
});

describe('HTML preview', () => {
  it('inlines local files and keeps $ characters intact', () => {
    const doc = buildPreview({ 'index.html': '<head><link rel="stylesheet" href="s.css"></head><body><script src="a.js"></script></body>', 's.css': 'p{color:red}', 'a.js': 'const $$ = 1;' }, 'index.html', { checks: [{ type: 'dom', name: 'x', code: 'assert($$("p").length === 0)' }] });
    expect(doc).toContain('p{color:red}');
    expect(doc).toContain('const $$ = 1;');
    expect(doc).toContain("fn($,$$,css");
  });
});

describe('friendly errors', () => {
  it('explains common Python and JS errors', () => {
    expect(explainError('python', 'TypeError: can only concatenate str (not "int") to str')?.title).toBe('Joining text and a number');
    expect(explainError('javascript', 'ReferenceError: totl is not defined')?.explanation).toContain('totl');
  });
});

// ---------------- runtime manager ----------------
function makeArchive(dir: string) {
  const src = path.join(dir, 'src');
  fs.mkdirSync(path.join(src, 'python', 'bin'), { recursive: true });
  const exe = path.join(src, 'python', 'bin', 'python3');
  fs.writeFileSync(exe, '#!/bin/sh\necho fake-python\n');
  fs.chmodSync(exe, 0o755);
  const file = path.join(dir, 'rt.tar.gz');
  execSync(`tar -czf "${file}" -C "${src}" python`);
  const buf = fs.readFileSync(file);
  return { buf, sha: crypto.createHash('sha256').update(buf).digest('hex') };
}

function serve(handler: (req: http.IncomingMessage, res: http.ServerResponse) => void): Promise<{ url: string; close: () => void }> {
  return new Promise(resolve => {
    const srv = http.createServer(handler).listen(0, '127.0.0.1', () => {
      const port = (srv.address() as any).port;
      resolve({ url: `http://127.0.0.1:${port}/rt.tar.gz`, close: () => srv.close() });
    });
  });
}
const nodeFetcher: Fetcher = (url, headers, signal) => new Promise((resolve, reject) => {
  const req = http.get(url, { headers, signal }, (res) => resolve({ status: res.statusCode!, headers: res.headers as any, body: res }));
  req.on('error', reject);
});

describe.skipIf(process.platform === 'win32')('runtime manager', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'codera-rt-'));
  const { buf, sha } = makeArchive(dir);
  const def = (url: string, sum = sha): RuntimeDef => ({ id: 'python', name: 'Python', version: '0.0.1', source: 'test', smokeTest: [], platforms: { 'test-x': { url, sha256: sum, sizeMB: 1, exe: 'python/bin/python3', format: 'tar.gz' } } });

  it('downloads, verifies, extracts and smoke-tests a runtime with progress', async () => {
    const s = await serve((req, res) => { res.writeHead(200, { 'content-length': buf.length }); res.end(buf); });
    const events: RuntimeProgress[] = [];
    const m = new RuntimeManager(fs.mkdtempSync(path.join(dir, 'a')), nodeFetcher, e => events.push(e), 'test-x', [def(s.url)], 5);
    await m.install('python');
    s.close();
    expect(m.exePath('python')).toBeTruthy();
    expect(events.map(e => e.phase)).toEqual(expect.arrayContaining(['connecting', 'downloading', 'verifying', 'extracting', 'testing', 'done']));
  });

  it('resumes an interrupted download with a Range request', async () => {
    let first = true;
    const ranges: string[] = [];
    const s = await serve((req, res) => {
      if (req.headers.range) {
        ranges.push(req.headers.range);
        const start = Number(/bytes=(\d+)-/.exec(req.headers.range)![1]);
        res.writeHead(206, { 'content-length': buf.length - start });
        res.end(buf.subarray(start));
      } else if (first) {
        first = false;
        res.writeHead(200, { 'content-length': buf.length });
        res.write(buf.subarray(0, Math.floor(buf.length / 2)));
        setTimeout(() => res.destroy(), 50);   // connection drops halfway
      } else { res.writeHead(200, { 'content-length': buf.length }); res.end(buf); }
    });
    const events: RuntimeProgress[] = [];
    const m = new RuntimeManager(fs.mkdtempSync(path.join(dir, 'b')), nodeFetcher, e => events.push(e), 'test-x', [def(s.url)], 5);
    await m.install('python');
    s.close();
    expect(ranges.length).toBe(1);
    expect(events.some(e => e.phase === 'retrying')).toBe(true);
    expect(m.exePath('python')).toBeTruthy();
  });

  it('retries server errors and gives up cleanly on a bad checksum', async () => {
    let n = 0;
    const s = await serve((req, res) => { if (n++ < 2) { res.writeHead(503); res.end(); } else { res.writeHead(200, { 'content-length': buf.length }); res.end(buf); } });
    const events: RuntimeProgress[] = [];
    const root2 = fs.mkdtempSync(path.join(dir, 'c'));
    const m = new RuntimeManager(root2, nodeFetcher, e => events.push(e), 'test-x', [def(s.url, '0'.repeat(64))], 5);
    await expect(m.install('python')).rejects.toThrow(/SHA-256 mismatch/);
    s.close();
    expect(n).toBe(3);
    expect(events.at(-1)?.phase).toBe('error');
    expect(m.exePath('python')).toBeNull();
    expect(fs.readdirSync(path.join(root2, '.downloads'))).toEqual([]);   // corrupt file removed
  });

  it('does not retry permanent errors', async () => {
    let n = 0;
    const s = await serve((req, res) => { n++; res.writeHead(404); res.end(); });
    const m = new RuntimeManager(fs.mkdtempSync(path.join(dir, 'd')), nodeFetcher, () => {}, 'test-x', [def(s.url)], 5);
    await expect(m.install('python')).rejects.toThrow(/404/);
    s.close();
    expect(n).toBe(1);
  });
});

describe('output mismatch hints', () => {
  it('explains a spacing-only difference (the egg boxes lesson, with an extra space)', async () => {
    const course = loadCourse('content', 'python');
    const lesson = course.modules.flatMap(m => m.lessons).find(l => (l.exercise?.checks ?? []).some(c => c.name === 'Correct output for 53 eggs'))!;
    const code = 'eggs = 53\nbox_size = 6\n\nboxes = eggs // box_size\nremaining = eggs % box_size\n\nprint("Full boxes: ", boxes)\nprint("Eggs left over: ", remaining)\n';
    const r = await runChecks(cfg, 'python', { 'main.py': code }, undefined, lesson.exercise!.checks);
    expect(r.passed).toBe(false);
    const [out, vars] = r.results;
    expect(out.passed).toBe(false);
    expect(out.message).toMatch(/except for the spacing/);
    expect(out.message).toMatch(/two spaces in a row/);
    expect(out.message).toMatch(/print\(\) already puts a space/);
    expect(vars.passed).toBe(true);   // the variables ARE used correctly
    const fixed = code.replace('"Full boxes: ", boxes', '"Full boxes:", boxes').replace('"Eggs left over: ", remaining', '"Eggs left over:", remaining');
    expect((await runChecks(cfg, 'python', { 'main.py': fixed }, undefined, lesson.exercise!.checks)).passed).toBe(true);
  });
  it('keeps the plain message for real differences, and spots case-only ones', () => {
    expect(outputMismatchMessage('Hello', 'Goodbye', undefined, 'python')).toBe("The output didn't match what was expected.");
    expect(outputMismatchMessage('Hello World', 'hello world', undefined, 'java')).toMatch(/capital letters/);
    expect(outputMismatchMessage('a: 1', 'a:  1', '5', 'c')).toMatch(/^So close! With input \["5"\], your output/);
  });
});
