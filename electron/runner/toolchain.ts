// Execution for compiled and scripting languages that run on a real toolchain:
// C, C++ (Zig's clang), C# (.NET SDK's Roslyn), Dart, Go, Java (Temurin JDK), Kotlin,
// Lua (bundled), PHP, PowerShell 7, R, Ruby and Rust.
//
// Every language follows the same pipeline: copy files into a sandbox workspace,
// optionally compile, then run. "test" checks call the learner's functions from
// a small generated program: the learner's own `main` is renamed so the test
// program can provide one, and the test reports through verify(condition, message).
import fs from 'node:fs';
import path from 'node:path';
import { runProcess, baseEnv, makeWorkspace, removeWorkspace, type Handle } from './process';
import { explainToolchainError } from './errors';
import type { Check, CheckReport, CheckResult, FileMap, RunExit, ToolchainLanguage } from '../../src/shared/types';

export const TOOLCHAIN_LANGUAGES: ToolchainLanguage[] = ['c', 'cpp', 'csharp', 'dart', 'go', 'java', 'kotlin', 'lua', 'php', 'powershell', 'r', 'ruby', 'rust'];
export const isToolchainLanguage = (l: string): l is ToolchainLanguage => (TOOLCHAIN_LANGUAGES as string[]).includes(l);

export interface ToolchainConfig {
  /** Root folder of an installed runtime (e.g. 'jdk', 'zig'), or null if it isn't installed. */
  toolDir: (runtimeId: string) => string | null;
  /** Folder holding tools that ship inside CODERA (Lua). */
  bundledDir: string;
  sandboxRoot: string;
}

export const TOOL_LIMITS = { compileTimeoutMs: 120_000, runTimeoutMs: 30_000, checkTimeoutMs: 10_000, maxOutputBytes: 256 * 1024 };
const FAIL = '\x1eFAIL\x1e';
const DONE = '\x1eDONE\x1e';
const WIN = process.platform === 'win32';
const EXE = WIN ? '.exe' : '';

export class ToolMissingError extends Error {
  constructor(public runtimeId: string) { super(`Runtime ${runtimeId} is not installed`); }
}

interface Cmd { cmd: string; args: string[]; env?: Record<string, string>; extraPath?: string[] }
interface Ctx { cfg: ToolchainConfig; ws: string; entry: string; files: string[] }
interface Spec {
  runtime: string | null;                     // downloadable runtime id; null = bundled with CODERA
  exts: string[];                             // source file extensions that belong to this language
  compile?: (c: Ctx, dir: string) => Cmd;     // build step (compiled languages)
  run: (c: Ctx, dir: string, test: boolean) => Cmd;
  prepare?: (c: Ctx) => void;                 // write helper files before compiling/running
  test: {
    /** 'append' adds the test after the learner's code in the entry file; 'file' writes it to its own file. */
    mode: 'append' | 'file';
    file?: string;
    renameMain?: (src: string) => string;
    wrap: (code: string, entry: string, files: string[]) => string;
  };
  hidden?: string[];                          // generated files to hide from error output
}

function need(cfg: ToolchainConfig, id: string) {
  const d = cfg.toolDir(id);
  if (!d) throw new ToolMissingError(id);
  return d;
}
const list = (c: Ctx, exts: string[]) => c.files.filter(f => exts.some(e => f.toLowerCase().endsWith(e))).sort((a, b) => (a === c.entry ? -1 : b === c.entry ? 1 : a.localeCompare(b)));
const first = (dir: string) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter(n => !n.startsWith('.')).sort().pop() : undefined);
const out = (c: Ctx) => path.join(c.ws, 'prog' + EXE);

// ---------- per-language helpers (verify/DONE protocol) ----------
const C_HELPERS = `
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
static int codera_failed = 0;
static void verify(int ok, const char *msg) { if (!ok) { codera_failed = 1; printf("${FAIL}%s\\n", msg); fflush(stdout); } }
`;
const CPP_HELPERS = `
#include <iostream>
#include <string>
#include <vector>
#include <cmath>
#include <sstream>
#include <map>
#include <algorithm>
static void verify(bool ok, const std::string &msg) { if (!ok) { std::cout << "${FAIL}" << msg << std::endl; } }
`;
const sq = (s: string) => s.replace(/\\/g, '\\\\');

const SPECS: Record<ToolchainLanguage, Spec> = {
  c: {
    runtime: 'zig', exts: ['.c'],
    prepare: (c) => fs.writeFileSync(path.join(c.ws, 'codera_rt.c'), '#include <stdio.h>\n__attribute__((constructor)) static void codera_unbuffered(void) { setvbuf(stdout, NULL, _IONBF, 0); }\n'),
    compile: (c, dir) => ({
      cmd: path.join(dir, 'ziglang', 'zig' + EXE),
      args: ['cc', '-std=c17', '-O0', '-g0', '-fno-sanitize=all', '-Wall', '-Wno-unused-function', '-fdiagnostics-color=never', '-o', out(c), ...list(c, ['.c']), 'codera_rt.c', ...(WIN ? [] : ['-lm'])],
      env: zigEnv(c, dir),
    }),
    run: (c) => ({ cmd: out(c), args: [] }),
    test: { mode: 'append', renameMain: s => s.replace(/\bint\s+main\s*\(/g, 'int codera_user_main('), wrap: code => `\n${C_HELPERS}\nint main(void) {\n${code}\n  printf("${DONE}\\n");\n  return 0;\n}\n` },
    hidden: ['codera_rt.c'],
  },
  cpp: {
    runtime: 'zig', exts: ['.cpp', '.cc', '.cxx'],
    prepare: (c) => fs.writeFileSync(path.join(c.ws, 'codera_rt.cpp'), '#include <cstdio>\n__attribute__((constructor)) static void codera_unbuffered() { std::setvbuf(stdout, nullptr, _IONBF, 0); }\n'),
    compile: (c, dir) => ({
      cmd: path.join(dir, 'ziglang', 'zig' + EXE),
      args: ['c++', '-std=c++20', '-O0', '-g0', '-fno-sanitize=all', '-Wall', '-Wno-unused-function', '-fdiagnostics-color=never', '-o', out(c), ...list(c, ['.cpp', '.cc', '.cxx']), 'codera_rt.cpp'],
      env: zigEnv(c, dir),
    }),
    run: (c) => ({ cmd: out(c), args: [] }),
    test: { mode: 'append', renameMain: s => s.replace(/\bint\s+main\s*\(/g, 'int codera_user_main('), wrap: code => `\n${CPP_HELPERS}\nint main() {\n${code}\n  std::cout << "${DONE}" << std::endl;\n  return 0;\n}\n` },
    hidden: ['codera_rt.cpp'],
  },
  csharp: {
    runtime: 'dotnet', exts: ['.cs'],
    prepare: (c) => fs.writeFileSync(path.join(c.ws, 'codera_usings.cs'), ['System', 'System.Collections.Generic', 'System.IO', 'System.Linq', 'System.Text', 'System.Threading.Tasks'].map(n => `global using ${n};`).join('\n') + '\n'),
    compile: (c, dir) => {
      const sdk = first(path.join(dir, 'sdk'));
      const refVer = first(path.join(dir, 'packs', 'Microsoft.NETCore.App.Ref'));
      if (!sdk || !refVer) throw new ToolMissingError('dotnet');
      const refDir = path.join(dir, 'packs', 'Microsoft.NETCore.App.Ref', refVer, 'ref', 'net' + refVer.split('.').slice(0, 2).join('.'));
      const refs = fs.readdirSync(refDir).filter(f => f.endsWith('.dll')).map(f => '-r:' + path.join(refDir, f));
      const isTest = c.files.includes('CoderaTest.cs');
      const rsp = path.join(c.ws, '.csc.rsp');
      fs.writeFileSync(rsp, [...refs, '-nologo', '-target:exe', '-langversion:latest', '-nullable:disable', '-warn:1', '-out:' + path.join(c.ws, 'prog.dll'),
        ...(isTest ? ['-main:CoderaTest'] : []), ...list(c, ['.cs']), 'codera_usings.cs'].map(a => `"${a}"`).join('\n'));
      const fw = first(path.join(dir, 'shared', 'Microsoft.NETCore.App'))!;
      fs.writeFileSync(path.join(c.ws, 'prog.runtimeconfig.json'), JSON.stringify({ runtimeOptions: { tfm: 'net' + fw.split('.').slice(0, 2).join('.'), framework: { name: 'Microsoft.NETCore.App', version: fw } } }));
      return { cmd: path.join(dir, 'dotnet' + EXE), args: ['exec', path.join(dir, 'sdk', sdk, 'Roslyn', 'bincore', 'csc.dll'), '@' + rsp], env: dotnetEnv(dir) };
    },
    run: (c, dir) => ({ cmd: path.join(dir, 'dotnet' + EXE), args: [path.join(c.ws, 'prog.dll')], env: dotnetEnv(dir) }),
    test: {
      mode: 'file', file: 'CoderaTest.cs',
      renameMain: s => s.replace(/\bstatic\s+(async\s+)?(void|int|Task|Task<int>)\s+Main\s*\(/g, 'static $1$2 CoderaUserMain('),
      wrap: code => `public static class CoderaTest {\n  static void Verify(bool ok, string msg) { if (!ok) Console.WriteLine("${FAIL}" + msg); }\n  public static void Main() {\n${code}\n    Console.WriteLine("${DONE}");\n  }\n}\n`,
    },
    hidden: ['codera_usings.cs'],
  },
  dart: {
    runtime: 'dart', exts: ['.dart'],
    run: (c, dir, test) => ({ cmd: path.join(dir, 'bin', 'dart' + EXE), args: ['--disable-dart-dev', test ? 'codera_test.dart' : c.entry], env: { DART_DISABLE_ANALYTICS: '1', PUB_CACHE: path.join(c.ws, '.pub-cache') } }),
    test: {
      mode: 'file', file: 'codera_test.dart',
      renameMain: s => s.replace(/^(\s*)(void\s+|Future<void>\s+)?main\s*\(/m, '$1$2coderaUserMain('),
      wrap: (code, entry, files) => `import 'dart:io';\n${[entry, ...files.filter(f => f !== entry && f.endsWith('.dart'))].map(f => `import '${f}';`).join('\n')}\n\nvoid verify(bool ok, String msg) { if (!ok) stdout.writeln('${FAIL}' + msg); }\n\nFuture<void> main() async {\n${code}\n  stdout.writeln('${DONE}');\n}\n`,
    },
  },
  go: {
    runtime: 'go', exts: ['.go'],
    compile: (c, dir) => ({ cmd: path.join(dir, 'bin', 'go' + EXE), args: ['build', '-o', out(c), ...list(c, ['.go'])], env: goEnv(c, dir) }),
    run: (c) => ({ cmd: out(c), args: [] }),
    test: {
      mode: 'file', file: 'zz_codera_check.go',
      renameMain: s => s.replace(/\bfunc\s+main\s*\(\s*\)/g, 'func coderaUserMain()'),
      wrap: code => `package main\n\nimport (\n\t"errors"\n\t"fmt"\n\t"math"\n\t"os"\n\t"reflect"\n\t"sort"\n\t"strings"\n\t"sync"\n\t"time"\n)\n\nvar _ = errors.New\nvar _ = math.Abs\nvar _ = os.Remove\nvar _ = reflect.DeepEqual\nvar _ = sort.Ints\nvar _ = strings.Contains\nvar _ sync.Mutex\nvar _ = time.Now\n\nfunc verify(ok bool, msg string) {\n\tif !ok {\n\t\tfmt.Println("${FAIL}" + msg)\n\t}\n}\n\nfunc main() {\n${code}\n\tfmt.Println("${DONE}")\n}\n`,
    },
  },
  java: {
    runtime: 'jdk', exts: ['.java'],
    compile: (c, dir) => ({ cmd: path.join(dir, 'bin', 'javac' + EXE), args: ['-encoding', 'UTF-8', '-nowarn', '-Xlint:none', '-J-XX:+UseSerialGC', '-J-XX:TieredStopAtLevel=1', '-d', path.join(c.ws, '.classes'), ...list(c, ['.java'])], env: javaEnv(dir) }),
    run: (c, dir, test) => ({ cmd: path.join(dir, 'bin', 'java' + EXE), args: ['-XX:+UseSerialGC', '-XX:TieredStopAtLevel=1', '-Xshare:auto', ...JAVA_LOCALE, '-Dfile.encoding=UTF-8', '-Dstdout.encoding=UTF-8', '-cp', path.join(c.ws, '.classes'), test ? 'CoderaTest' : path.basename(c.entry, '.java')], env: javaEnv(dir) }),
    test: {
      mode: 'file', file: 'CoderaTest.java',
      renameMain: s => s.replace(/\bstatic\s+void\s+main\s*\(/g, 'static void coderaUserMain('),
      wrap: code => `import java.util.*;\nimport java.util.function.*;\nimport java.util.stream.*;\nimport java.io.*;\nimport java.nio.file.*;\n\nclass CoderaTest {\n  static void verify(boolean ok, String msg) { if (!ok) System.out.println("${FAIL}" + msg); }\n  public static void main(String[] args) throws Exception {\n${code}\n    System.out.println("${DONE}");\n  }\n}\n`,
    },
  },
  kotlin: {
    runtime: 'kotlin', exts: ['.kt'],
    compile: (c, dir) => {
      const jdk = need(c.cfg, 'jdk');
      return { cmd: path.join(jdk, 'bin', 'java' + EXE), args: ['-Xss2m', '-XX:+UseSerialGC', '-XX:TieredStopAtLevel=1', '-Xshare:auto', '-cp', path.join(dir, 'lib', 'kotlin-compiler.jar'), 'org.jetbrains.kotlin.cli.jvm.K2JVMCompiler', '-kotlin-home', dir, '-no-reflect', '-nowarn', '-d', path.join(c.ws, '.classes'), ...list(c, ['.kt'])], env: javaEnv(jdk) };
    },
    run: (c, dir, test) => {
      const jdk = need(c.cfg, 'jdk');
      const main = test ? 'CoderaTestKt' : ktClass(c.entry);
      return { cmd: path.join(jdk, 'bin', 'java' + EXE), args: ['-XX:+UseSerialGC', '-XX:TieredStopAtLevel=1', '-Xshare:auto', ...JAVA_LOCALE, '-Dfile.encoding=UTF-8', '-Dstdout.encoding=UTF-8', '-cp', [path.join(c.ws, '.classes'), path.join(dir, 'lib', 'kotlin-stdlib.jar')].join(path.delimiter), main], env: javaEnv(jdk) };
    },
    test: {
      mode: 'file', file: 'CoderaTest.kt',
      renameMain: s => s.replace(/\bfun\s+main\s*\(/g, 'fun coderaUserMain('),
      wrap: code => `fun verify(ok: Boolean, msg: String) { if (!ok) println("${FAIL}" + msg) }\n\nfun main() {\n${code}\n    println("${DONE}")\n}\n`,
    },
  },
  lua: {
    runtime: null, exts: ['.lua'],
    run: (c) => ({ cmd: path.join(c.cfg.bundledDir, 'lua', `${process.platform}-${process.arch}`, 'lua' + EXE), args: [c.entry] }),
    test: { mode: 'append', wrap: code => `\nlocal function verify(ok, msg) if not ok then io.write("${FAIL}", tostring(msg), "\\n") end end\n${code}\nio.write("${DONE}\\n")\n` },
  },
  php: {
    runtime: 'php', exts: ['.php'],
    run: (c, dir) => ({ cmd: WIN ? path.join(dir, 'php.exe') : path.join(dir, 'bin', 'php'), args: ['-n', '-d', 'display_errors=stderr', '-d', 'error_reporting=E_ALL', '-d', 'html_errors=0', '-d', 'log_errors=0', ...(WIN ? ['-d', `extension_dir=${path.join(dir, 'ext')}`, '-d', 'extension=mbstring'] : []), c.entry], extraPath: [dir] }),
    test: {
      mode: 'append',
      wrap: code => `\nfunction verify($ok, $msg) { if (!$ok) echo "${FAIL}" . $msg . "\\n"; }\n${code}\necho "${DONE}\\n";\n`,
    },
  },
  powershell: {
    runtime: 'pwsh', exts: ['.ps1'],
    run: (c, dir) => ({ cmd: path.join(dir, 'pwsh' + EXE), args: ['-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', c.entry], env: { POWERSHELL_TELEMETRY_OPTOUT: '1', POWERSHELL_UPDATECHECK: 'Off', DOTNET_CLI_TELEMETRY_OPTOUT: '1', DOTNET_SYSTEM_GLOBALIZATION_INVARIANT: '1' } }),
    test: { mode: 'append', wrap: code => `\n$ErrorActionPreference = 'Stop'\nfunction verify([bool]$ok, [string]$msg) { if (-not $ok) { [Console]::Out.WriteLine("${FAIL}" + $msg) } }\n${code}\n[Console]::Out.WriteLine("${DONE}")\n` },
  },
  r: {
    runtime: 'r', exts: ['.r'],
    run: (c, dir) => ({ cmd: path.join(dir, 'bin', 'Rscript' + EXE), args: ['--vanilla', '--default-packages=base,utils,stats,methods', c.entry], env: { R_LIBS_USER: path.join(c.ws, '.Rlib'), R_HISTFILE: path.join(c.ws, '.Rhistory') } }),
    test: { mode: 'append', wrap: code => `\nverify <- function(ok, msg) { if (!isTRUE(ok)) cat("${FAIL}", msg, "\\n", sep = "") }\n${code}\ncat("${DONE}\\n")\n` },
  },
  ruby: {
    runtime: 'ruby', exts: ['.rb'],
    prepare: (c) => fs.writeFileSync(path.join(c.ws, '.codera_sync.rb'), '$stdout.sync = true\n$stderr.sync = true\n'),
    run: (c, dir) => ({ cmd: path.join(dir, 'bin', 'ruby' + EXE), args: ['--disable-gems', '-r', './.codera_sync', c.entry], extraPath: [path.join(dir, 'bin')] }),
    test: { mode: 'append', wrap: code => `\ndef verify(ok, msg) = (puts("${FAIL}#{msg}") unless ok)\n${code}\nputs "${DONE}"\n` },
  },
  rust: {
    runtime: 'rust', exts: ['.rs'],
    compile: (c, dir) => ({ cmd: path.join(dir, 'bin', 'rustc' + EXE), args: ['--edition', '2021', '-C', 'opt-level=0', '-C', 'debuginfo=0', '--color', 'never', '-o', out(c), c.entry], env: { RUST_BACKTRACE: '0' } }),
    run: (c) => ({ cmd: out(c), args: [], env: { RUST_BACKTRACE: '0' } }),
    test: {
      mode: 'append',
      // Same line, so learner line numbers in error messages don't shift.
      renameMain: s => '#![allow(unused)] ' + s.replace(/\bfn\s+main\s*\(\s*\)/g, 'fn codera_user_main()'),
      wrap: code => `\nfn verify(ok: bool, msg: &str) { if !ok { println!("${FAIL}{}", msg); } }\n\nfn main() {\n${code}\n    println!("${DONE}");\n}\n`,
    },
  },
};

// Programs print numbers the same way on every PC (3.50, not 3,50 on a German Windows).
const JAVA_LOCALE = ['-Duser.language=en', '-Duser.country=US', '-Duser.region=US'];
const ktClass = (entry: string) => { const b = path.basename(entry, '.kt').replace(/[^A-Za-z0-9_]/g, '_'); return b.charAt(0).toUpperCase() + b.slice(1) + 'Kt'; };
function zigEnv(c: Ctx, dir: string) { return { ZIG_GLOBAL_CACHE_DIR: path.join(dir, '.zig-cache'), ZIG_LOCAL_CACHE_DIR: path.join(c.ws, '.zig-cache') }; }
function dotnetEnv(dir: string) { return { DOTNET_SYSTEM_GLOBALIZATION_INVARIANT: '1', DOTNET_ROOT: dir, DOTNET_CLI_TELEMETRY_OPTOUT: '1', DOTNET_NOLOGO: '1', DOTNET_SKIP_FIRST_TIME_EXPERIENCE: '1', DOTNET_GENERATE_ASPNET_CERTIFICATE: 'false', DOTNET_TieredPGO: '0' }; }
function javaEnv(dir: string) { return { JAVA_HOME: dir }; }
function goEnv(c: Ctx, dir: string) {
  return { GOROOT: dir, GOCACHE: path.join(dir, '.gocache'), GOPATH: path.join(c.ws, '.gopath'), GOMODCACHE: path.join(c.ws, '.gopath', 'mod'), GOTOOLCHAIN: 'local', GOTELEMETRY: 'off', GOENV: 'off', GOFLAGS: '-buildvcs=false', GO111MODULE: 'off', CGO_ENABLED: '0' };
}

export function specFor(language: ToolchainLanguage) { return SPECS[language]; }
export function runtimeFor(language: ToolchainLanguage) { return SPECS[language].runtime; }

function toolRoot(cfg: ToolchainConfig, spec: Spec) { return spec.runtime ? need(cfg, spec.runtime) : cfg.bundledDir; }

function envFor(c: Ctx, cmd: Cmd) {
  return { ...baseEnv(c.ws, cmd.extraPath ?? [path.dirname(cmd.cmd)]), ...(cmd.env ?? {}) };
}

function clean(s: string, ws: string) {
  return s.split(ws + path.sep).join('').split(ws).join('.').replace(/\x1e(FAIL|DONE)\x1e[^\n]*\n?/g, '');
}

interface Built { ok: boolean; output: string; durationMs: number }
async function compile(c: Ctx, spec: Spec, dir: string): Promise<Built> {
  spec.prepare?.(c);
  if (!spec.compile) return { ok: true, output: '', durationMs: 0 };
  const cmd = spec.compile(c, dir);
  const r = await runProcess({ cmd: cmd.cmd, args: cmd.args, cwd: c.ws, env: envFor(c, cmd), timeoutMs: TOOL_LIMITS.compileTimeoutMs, maxOutputBytes: TOOL_LIMITS.maxOutputBytes }).promise;
  if (r.spawnError) throw new Error(`Could not start the compiler: ${r.spawnError}`);
  if (r.timedOut) return { ok: false, output: 'The compiler took too long and was stopped.', durationMs: r.durationMs };
  const text = clean((r.stderr + '\n' + r.stdout).trim(), c.ws);
  return { ok: r.code === 0, output: text, durationMs: r.durationMs };
}

function workspaceFiles(ws: string) {
  return fs.readdirSync(ws).filter(f => !f.startsWith('.') && fs.statSync(path.join(ws, f)).isFile());
}

/** Interactive run: compile (if needed), then stream the program's output and accept input. */
export function startToolchainRun(
  cfg: ToolchainConfig, runId: string, language: ToolchainLanguage, files: FileMap, entry: string,
  onData: (stream: 'stdout' | 'stderr' | 'system', s: string) => void,
): { handle: Promise<Handle | null>; done: Promise<RunExit> } {
  const spec = SPECS[language];
  const dir = toolRoot(cfg, spec);               // throws ToolMissingError before anything starts
  const ws = makeWorkspace(cfg.sandboxRoot, files);
  const c: Ctx = { cfg, ws, entry, files: workspaceFiles(ws) };
  const t0 = Date.now();
  let resolveHandle!: (h: Handle | null) => void;
  const handle = new Promise<Handle | null>(r => (resolveHandle = r));
  const done = (async (): Promise<RunExit> => {
    try {
      if (spec.compile) onData('system', 'Compiling…\n');
      const b = await compile(c, spec, dir);
      if (!b.ok) {
        resolveHandle(null);
        onData('stderr', b.output + '\n');
        return { runId, code: 1, durationMs: Date.now() - t0, compileError: true, friendly: explainToolchainError(language, b.output, true) };
      }
      if (b.output && spec.compile) onData('system', b.output.replace(/^/gm, '  ') + '\n');
      const cmd = spec.run(c, dir, false);
      let stderrAll = '';
      const h = runProcess({
        cmd: cmd.cmd, args: cmd.args, cwd: ws, env: envFor(c, cmd), interactive: true, idleResetOnInput: true,
        timeoutMs: TOOL_LIMITS.runTimeoutMs, maxOutputBytes: TOOL_LIMITS.maxOutputBytes,
        onData: (stream, s) => { if (stream === 'stderr') stderrAll += s; onData(stream, clean(s, ws)); },
      });
      resolveHandle(h);
      const r = await h.promise;
      if (r.spawnError) onData('system', `Could not start the program: ${r.spawnError}\n`);
      const friendly = r.code !== 0 && !r.stopped && !r.timedOut ? explainToolchainError(language, clean(stderrAll, ws), false) : null;
      return { runId, code: r.code, signal: r.signal, timedOut: r.timedOut, outputLimited: r.outputLimited, stopped: r.stopped, durationMs: Date.now() - t0, friendly };
    } catch (e: any) {
      resolveHandle(null);
      onData('system', `${e?.message || e}\n`);
      return { runId, code: 1, durationMs: Date.now() - t0 };
    } finally {
      removeWorkspace(ws);
    }
  })();
  return { handle, done };
}

function normalize(s: string) {
  return s.replace(/\r\n/g, '\n').split('\n').map(l => l.replace(/\s+$/, '')).join('\n').replace(/^\n+|\n+$/g, '');
}
function compareOutput(actual: string, check: Extract<Check, { type: 'output' }>): boolean {
  const a = normalize(actual), e = normalize(check.expect);
  switch (check.match ?? 'exact') {
    case 'contains': return a.includes(e);
    case 'regex': return new RegExp(check.expect, 'm').test(a);
    case 'lines-unordered': return a.split('\n').sort().join('\n') === e.split('\n').sort().join('\n');
    default: return a === e;
  }
}
function stripComments(language: ToolchainLanguage, src: string) {
  if (['ruby', 'r', 'powershell'].includes(language)) return src.replace(/<#[\s\S]*?#>/g, '').replace(/(^|\s)#(?!\{).*$/gm, '$1'); // `#{` is Ruby interpolation, not a comment
  if (language === 'lua') return src.replace(/--\[\[[\s\S]*?\]\]/g, '').replace(/--.*$/gm, '');
  if (language === 'php') return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])(\/\/|#(?!\[)).*$/gm, '$1');
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:"])\/\/.*$/gm, '$1');
}

async function runOnce(c: Ctx, spec: Spec, dir: string, stdin: string, test: boolean) {
  const cmd = spec.run(c, dir, test);
  return runProcess({ cmd: cmd.cmd, args: cmd.args, cwd: c.ws, env: envFor(c, cmd), stdin, timeoutMs: TOOL_LIMITS.checkTimeoutMs, maxOutputBytes: TOOL_LIMITS.maxOutputBytes }).promise;
}

function runtimeFailure(language: ToolchainLanguage, name: string, r: Awaited<Handle['promise']>, ws: string): CheckResult | null {
  if (r.spawnError) return { name, passed: false, message: `Could not start the program: ${r.spawnError}` };
  if (r.timedOut) return { name, passed: false, message: `Your program took longer than ${TOOL_LIMITS.checkTimeoutMs / 1000}s. Look for a loop that never ends, or code waiting for input the check doesn't give.` };
  if (r.outputLimited) return { name, passed: false, message: 'Your program printed far too much output — probably an infinite loop containing a print.' };
  if (r.code !== 0) {
    const err = clean(r.stderr || '', ws).trim();
    return { name, passed: false, message: `Your program stopped with an error (exit code ${r.code}).`, error: err || undefined, actual: normalize(clean(r.stdout, ws)) || undefined, friendly: explainToolchainError(language, err, false) };
  }
  return null;
}

/** Evaluates an exercise. Output checks share one build; each test check gets its own build. */
export async function runToolchainChecks(cfg: ToolchainConfig, language: ToolchainLanguage, files: FileMap, entry: string, checks: Check[]): Promise<CheckReport> {
  const t0 = Date.now();
  const spec = SPECS[language];
  const dir = toolRoot(cfg, spec);
  const results: CheckResult[] = [];
  let friendlyFirst: CheckResult['friendly'] = null;
  let compileError: string | undefined;

  // Source checks need no execution.
  const sourceRes = new Map<number, CheckResult>();
  checks.forEach((ch, i) => {
    if (ch.type !== 'source') return;
    const src = files[ch.file || entry] ?? '';
    const found = new RegExp(ch.pattern, 'm').test(stripComments(language, src));
    const passed = ch.absent ? !found : found;
    sourceRes.set(i, { name: ch.name, passed, message: passed ? undefined : ch.message });
  });

  // Output checks: build the learner's program once.
  const outputIdx = checks.map((c, i) => (c.type === 'output' ? i : -1)).filter(i => i >= 0);
  const outputRes = new Map<number, CheckResult>();
  if (outputIdx.length) {
    const ws = makeWorkspace(cfg.sandboxRoot, files);
    try {
      const c: Ctx = { cfg, ws, entry, files: workspaceFiles(ws) };
      const b = await compile(c, spec, dir);
      if (!b.ok) {
        compileError = b.output;
        friendlyFirst = explainToolchainError(language, b.output, true);
        for (const i of outputIdx) outputRes.set(i, { name: checks[i].name, passed: false, message: 'Fix the compile errors first.' });
      } else {
        for (const i of outputIdx) {
          const ch = checks[i] as Extract<Check, { type: 'output' }>;
          const r = await runOnce(c, spec, dir, ch.stdin ?? '', false);
          const bad = runtimeFailure(language, ch.name, r, ws);
          if (bad) { outputRes.set(i, bad); if (bad.friendly && !friendlyFirst) friendlyFirst = bad.friendly; continue; }
          const actual = clean(r.stdout, ws);
          const passed = compareOutput(actual, ch);
          outputRes.set(i, passed ? { name: ch.name, passed } : {
            name: ch.name, passed, expected: normalize(ch.expect), actual: normalize(actual),
            message: ch.stdin ? `With input ${JSON.stringify(ch.stdin.trim().split('\n'))}, the output didn't match.` : "The output didn't match what was expected.",
          });
        }
      }
    } finally { removeWorkspace(ws); }
  }

  // Test checks: the learner's main is renamed and a generated test program calls their code.
  const testRes = new Map<number, CheckResult>();
  for (const [i, ch] of checks.entries()) {
    if (ch.type !== 'test') continue;
    if (compileError) { testRes.set(i, { name: ch.name, passed: false, message: 'Fix the compile errors first.' }); continue; }
    const t = spec.test;
    const fm: FileMap = { ...files };
    if (t.renameMain) for (const f of Object.keys(fm)) if (spec.exts.some(e => f.toLowerCase().endsWith(e))) fm[f] = t.renameMain(fm[f]);
    const code = indent(ch.code);
    if (t.mode === 'append') fm[entry] = (fm[entry] ?? '') + phpBridge(language, fm[entry] ?? '') + t.wrap(code, entry, Object.keys(files));
    else fm[t.file!] = t.wrap(code, entry, Object.keys(files));
    const ws = makeWorkspace(cfg.sandboxRoot, fm);
    try {
      const c: Ctx = { cfg, ws, entry, files: workspaceFiles(ws) };
      const b = await compile(c, spec, dir);
      if (!b.ok) {
        // The learner's code compiled for output checks (or there were none): report it plainly.
        const learnerOnly = !/codera|verify|Verify/i.test(firstErrorLine(b.output));
        testRes.set(i, { name: ch.name, passed: false, message: learnerOnly ? "Your code didn't compile." : "Your code doesn't have what this check needs yet — check the names and types the task asks for.", error: b.output.slice(0, 4000), friendly: learnerOnly ? explainToolchainError(language, b.output, true) : null });
        if (learnerOnly && !compileError) { compileError = b.output; friendlyFirst = friendlyFirst ?? explainToolchainError(language, b.output, true); }
        continue;
      }
      const r = await runOnce(c, spec, dir, ch.stdin ?? '', true);
      const outText = r.stdout.replace(/\r\n/g, '\n');
      const fails = outText.split('\n').filter(l => l.startsWith(FAIL)).map(l => l.slice(FAIL.length).trim());
      const actual = normalize(clean(outText, ws));
      if (fails.length) { testRes.set(i, { name: ch.name, passed: false, message: fails[0], actual: actual || undefined }); continue; }
      const bad = runtimeFailure(language, ch.name, r, ws);
      if (bad) { testRes.set(i, bad); if (bad.friendly && !friendlyFirst) friendlyFirst = bad.friendly; continue; }
      const finished = outText.includes(DONE);
      testRes.set(i, finished ? { name: ch.name, passed: true } : { name: ch.name, passed: false, message: 'The check stopped before it finished — does your code exit the program early?', actual: actual || undefined });
    } finally { removeWorkspace(ws); }
  }

  checks.forEach((ch, i) => results.push(sourceRes.get(i) ?? outputRes.get(i) ?? testRes.get(i) ?? { name: ch.name, passed: false, message: `Check type ${ch.type} is not supported for ${language}.` }));
  return { passed: results.every(r => r.passed), results, compileError, friendly: friendlyFirst, durationMs: Date.now() - t0 };
}

function indent(code: string) { return code.replace(/\r\n/g, '\n').split('\n').map(l => (l ? '    ' + l : l)).join('\n'); }
function firstErrorLine(s: string) { return s.split('\n').find(l => /error/i.test(l)) ?? ''; }
function phpBridge(language: ToolchainLanguage, src: string) {
  if (language !== 'php') return '';
  const open = src.lastIndexOf('<?php'), close = src.lastIndexOf('?>');
  return close > open ? '\n<?php\n' : '\n';
}

export const _internal = { SPECS, sq };
