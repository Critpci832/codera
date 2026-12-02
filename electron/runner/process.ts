// Controlled child-process execution: timeouts, output caps, stdin streaming and
// reliable process-tree cleanup. Electron-free so the content validator can reuse it.
import { spawn, spawnSync, ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

export interface SpawnOptions {
  cmd: string;
  args: string[];
  cwd: string;
  env?: Record<string, string>;
  stdin?: string;            // if provided, written then closed
  interactive?: boolean;     // keep stdin open for streaming
  timeoutMs: number;         // wall-clock limit
  idleResetOnInput?: boolean;// interactive runs: reset the timer when the learner types
  maxOutputBytes: number;
  onData?: (stream: 'stdout' | 'stderr', chunk: string) => void;
}

export interface SpawnResult {
  code: number | null;
  signal: string | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  outputLimited: boolean;
  stopped: boolean;
  durationMs: number;
  spawnError?: string;
}

export interface Handle {
  promise: Promise<SpawnResult>;
  write(data: string): void;
  closeStdin(): void;
  stop(): void;
  pid?: number;
}

const live = new Set<ChildProcess>();

export function killTree(child: ChildProcess) {
  if (child.exitCode !== null || child.pid === undefined) return;
  try {
    if (process.platform === 'win32') {
      // /T kills the whole tree, /F forces. Runs synchronously so cleanup is certain on quit.
      spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
    } else {
      // Child was started detached as its own process group leader.
      process.kill(-child.pid, 'SIGKILL');
    }
  } catch {
    try { child.kill('SIGKILL'); } catch { /* already gone */ }
  }
}

export function killAll() {
  for (const c of live) killTree(c);
  live.clear();
}

/** Minimal environment: no inherited secrets, temp dir inside the workspace. */
export function baseEnv(workspace: string, extraPath: string[] = []): Record<string, string> {
  const tmp = path.join(workspace, '.tmp');
  fs.mkdirSync(tmp, { recursive: true });
  const env: Record<string, string> = {
    TEMP: tmp, TMP: tmp, TMPDIR: tmp,
    HOME: workspace, USERPROFILE: workspace,
    LANG: 'en_US.UTF-8',
    PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1', PYTHONDONTWRITEBYTECODE: '1', PYTHONNOUSERSITE: '1',
    NO_COLOR: '1', FORCE_COLOR: '0',
  };
  const sys = process.platform === 'win32'
    ? [process.env.SystemRoot ? path.join(process.env.SystemRoot, 'System32') : 'C:\\Windows\\System32']
    : ['/usr/bin', '/bin'];
  env.PATH = [...extraPath, ...sys].join(path.delimiter);
  if (process.platform === 'win32') {
    for (const k of ['SystemRoot', 'SYSTEMROOT', 'windir', 'COMSPEC', 'PATHEXT', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE']) {
      if (process.env[k]) env[k] = process.env[k]!;
    }
  }
  return env;
}

export function runProcess(opts: SpawnOptions): Handle {
  const start = Date.now();
  let stdout = '';
  let stderr = '';
  let bytes = 0;
  let timedOut = false;
  let outputLimited = false;
  let stopped = false;
  let child: ChildProcess;
  try {
    child = spawn(opts.cmd, opts.args, {
      cwd: opts.cwd,
      env: opts.env,
      detached: process.platform !== 'win32',
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
  } catch (e: any) {
    return {
      promise: Promise.resolve({ code: null, signal: null, stdout: '', stderr: '', timedOut: false, outputLimited: false, stopped: false, durationMs: 0, spawnError: String(e?.message || e) }),
      write() {}, closeStdin() {}, stop() {},
    };
  }
  live.add(child);
  let timer: NodeJS.Timeout;
  const arm = () => {
    clearTimeout(timer);
    timer = setTimeout(() => { timedOut = true; killTree(child); }, opts.timeoutMs);
  };
  arm();

  const onChunk = (stream: 'stdout' | 'stderr') => (buf: Buffer) => {
    if (outputLimited) return;
    let s = buf.toString('utf8');
    bytes += buf.length;
    if (bytes > opts.maxOutputBytes) {
      outputLimited = true;
      s = s.slice(0, Math.max(0, s.length - (bytes - opts.maxOutputBytes)));
      killTree(child);
    }
    if (stream === 'stdout') stdout += s; else stderr += s;
    if (s) opts.onData?.(stream, s);
  };
  child.stdout!.on('data', onChunk('stdout'));
  child.stderr!.on('data', onChunk('stderr'));
  child.stdin!.on('error', () => { /* program exited before reading input */ });

  if (opts.stdin !== undefined) child.stdin!.write(opts.stdin);
  if (!opts.interactive) child.stdin!.end();

  const promise = new Promise<SpawnResult>((resolve) => {
    let spawnError: string | undefined;
    child.on('error', (e) => { spawnError = e.message; });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      live.delete(child);
      // Make sure nothing the program started is left behind.
      killTree(child);
      resolve({ code, signal, stdout, stderr, timedOut, outputLimited, stopped, durationMs: Date.now() - start, spawnError });
    });
  });

  return {
    promise,
    pid: child.pid,
    write(data: string) {
      if (opts.idleResetOnInput) arm();
      try { child.stdin!.write(data); } catch { /* closed */ }
    },
    closeStdin() { try { child.stdin!.end(); } catch { /* closed */ } },
    stop() { stopped = true; killTree(child); },
  };
}

/** Creates an isolated, disposable workspace directory and writes the learner's files. */
export function makeWorkspace(root: string, files: Record<string, string>): string {
  const dir = path.join(root, `ws-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`);
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, content] of Object.entries(files)) {
    const safe = sanitizeRelPath(name);
    const full = path.join(dir, safe);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, 'utf8');
  }
  return dir;
}

export function sanitizeRelPath(name: string): string {
  const norm = path.normalize(name).replace(/^([/\\])+/, '');
  if (norm.startsWith('..') || path.isAbsolute(norm) || /[:*?"<>|]/.test(norm)) {
    throw new Error(`Invalid file name: ${name}`);
  }
  return norm;
}

export function removeWorkspace(dir: string) {
  // Retries help on Windows where a just-killed process can hold a handle briefly.
  for (let i = 0; i < 5; i++) {
    try { fs.rmSync(dir, { recursive: true, force: true }); return; } catch { /* retry */ }
    const until = Date.now() + 100 * (i + 1); while (Date.now() < until) { /* brief wait */ }
  }
}

export function sweepOldWorkspaces(root: string, maxAgeMs = 60 * 60 * 1000) {
  if (!fs.existsSync(root)) return;
  for (const d of fs.readdirSync(root)) {
    const full = path.join(root, d);
    try {
      if (Date.now() - fs.statSync(full).mtimeMs > maxAgeMs) removeWorkspace(full);
    } catch { /* ignore */ }
  }
}

export const tmpRoot = () => path.join(os.tmpdir(), 'codera-sandbox');
