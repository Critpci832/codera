// Runtime manager: downloads language toolchains on first use from pinned, official
// sources, verifies each file's checksum (SHA-256 or SHA-512), resumes interrupted
// downloads, retries transient failures, extracts into the app's data folder and
// self-tests the result before it is used. Toolchains that need another one
// (Kotlin → JDK) install their dependency first.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import * as tar from 'tar';
import yauzl from 'yauzl';
import type { RuntimeProgress, RuntimeStatus } from '../../src/shared/types';
import { runProcess, baseEnv } from '../runner/process';
import { RUNTIME_CATALOG } from './catalog';

export type ArchiveFormat = 'tar.gz' | 'zip' | '7z' | 'inno';
export interface Artifact {
  url: string;
  mirrors?: string[];          // other official URLs for the same file (tried in order)
  sha256?: string;
  sha512?: string;
  sizeMB: number;
  format: ArchiveFormat;
  strip?: number;              // leading path components to drop when extracting
  dest?: string;               // sub-folder of the runtime to extract into
  exe?: string;                // legacy single-artifact definitions: main executable
  uninstallKey?: string;       // 'inno': HKCU uninstall entry to remove (CODERA manages the folder itself)
}
export interface SelfTest { exe: string; args: string[]; files?: Record<string, string>; env?: Record<string, string>; timeoutMs?: number; label?: string; expect?: string }
export interface Package { artifacts: Artifact[]; exe: string; tests: SelfTest[] }
export interface RuntimeDef {
  id: string; name: string; version: string; source: string;
  deps?: string[];
  smokeTest?: string[];        // legacy: arguments for the main executable
  platforms: Partial<Record<string, Package | Artifact>>;
}

export interface FetchResponse { status: number; headers: Record<string, string | string[] | undefined>; body: AsyncIterable<Buffer> }
export type Fetcher = (url: string, headers: Record<string, string>, signal: AbortSignal) => Promise<FetchResponse>;

export const RUNTIMES: RuntimeDef[] = RUNTIME_CATALOG;

/** Where CODERA keeps helper tools that ship with the app (7-Zip for .7z archives). */
let bundledToolsDir = '';
export function setBundledToolsDir(dir: string) { bundledToolsDir = dir; }

export class RuntimeManager {
  private jobs = new Map<string, AbortController>();
  constructor(
    private root: string,                 // <userData>/runtimes
    private fetcher: Fetcher,
    private emit: (p: RuntimeProgress) => void,
    private platformKey = `${process.platform}-${process.arch}`,
    private defs: RuntimeDef[] = RUNTIMES,
    private retryBaseMs = 1000,
  ) { fs.mkdirSync(root, { recursive: true }); }

  private def(id: string) { const d = this.defs.find(r => r.id === id); if (!d) throw new Error(`Unknown runtime ${id}`); return d; }
  private pkg(d: RuntimeDef): Package | null {
    const p = d.platforms[this.platformKey];
    if (!p) return null;
    if ('artifacts' in p) return p;
    const a = p as Artifact;          // legacy single-archive form
    return { artifacts: [a], exe: a.exe!, tests: d.smokeTest?.length ? [{ exe: a.exe!, args: d.smokeTest }] : [] };
  }
  private dir(d: RuntimeDef) { return path.join(this.root, `${d.id}-${d.version}`); }
  private marker(d: RuntimeDef) { return path.join(this.dir(d), 'codera-runtime.json'); }

  /** Root folder of an installed runtime, or null. */
  toolDir(id: string): string | null {
    const d = this.defs.find(r => r.id === id);
    if (!d || !this.pkg(d) || !fs.existsSync(this.marker(d))) return null;
    return this.dir(d);
  }

  exePath(id: string): string | null {
    const d = this.def(id);
    const p = this.pkg(d);
    if (!p || !fs.existsSync(this.marker(d))) return null;
    const exe = path.join(this.dir(d), p.exe);
    return fs.existsSync(exe) ? exe : null;
  }

  private missingChain(id: string, seen = new Set<string>()): RuntimeDef[] {
    if (seen.has(id)) return [];
    seen.add(id);
    const d = this.def(id);
    const deps = (d.deps ?? []).flatMap(x => this.missingChain(x, seen));
    return [...deps, ...(this.toolDir(id) ? [] : [d])];
  }

  status(): RuntimeStatus[] {
    const bundled: RuntimeStatus[] = [
      { id: 'node', name: 'JavaScript & TypeScript (Node.js, bundled)', kind: 'bundled', installed: true, version: process.versions.node, supported: true, source: 'Bundled with CODERA' },
      { id: 'sqlite', name: 'SQL (SQLite via sql.js, bundled)', kind: 'bundled', installed: true, version: '3.x (WASM)', supported: true, source: 'Bundled with CODERA' },
      { id: 'browser', name: 'HTML/CSS live preview (Chromium, bundled)', kind: 'bundled', installed: true, version: process.versions.chrome || 'bundled', supported: true, source: 'Bundled with CODERA' },
      { id: 'lua', name: 'Lua 5.4 (bundled)', kind: 'bundled', installed: true, version: '5.4.8', supported: true, source: 'Bundled with CODERA' },
    ];
    return [
      ...this.defs.map(d => {
        const p = this.pkg(d);
        const installed = !!this.toolDir(d.id);
        // Size of everything still to download, including dependencies (e.g. Kotlin + JDK).
        const sizeMB = installed ? p?.artifacts.reduce((a, x) => a + x.sizeMB, 0) : this.missingChain(d.id).reduce((a, x) => a + (this.pkg(x)?.artifacts.reduce((s, y) => s + y.sizeMB, 0) ?? 0), 0);
        const deps = (d.deps ?? []).map(x => this.def(x).name);
        return {
          id: d.id, name: d.name, kind: 'download' as const, installed, version: d.version, sizeMB,
          source: d.source + (deps.length ? ` (also installs ${deps.join(', ')})` : ''),
          path: installed ? this.dir(d) : undefined, supported: !!p && (d.deps ?? []).every(x => !!this.pkg(this.def(x))),
        };
      }),
      ...bundled,
    ];
  }

  cancel(id: string) { this.jobs.get(id)?.abort(); }

  async remove(id: string) {
    const d = this.def(id);
    fs.rmSync(this.dir(d), { recursive: true, force: true });
  }

  /** Installs a runtime and anything it depends on. Progress is reported under `id`. */
  async install(id: string): Promise<void> {
    if (this.jobs.has(id)) return;
    const chain = this.missingChain(id);
    if (!chain.length) { this.emit({ id, phase: 'done' }); return; }
    const ac = new AbortController();
    this.jobs.set(id, ac);
    try {
      for (const [i, d] of chain.entries()) {
        const step = chain.length > 1 ? `Step ${i + 1} of ${chain.length}: ${d.name}. ` : '';
        await this.installOne(d, id, step, ac.signal);
      }
      this.emit({ id, phase: 'done' });
    } finally {
      this.jobs.delete(id);
    }
  }

  private async installOne(d: RuntimeDef, reportAs: string, step: string, signal: AbortSignal) {
    const p = this.pkg(d);
    if (!p) throw new Error(`${d.name} isn't available for ${this.platformKey} yet.`);
    const emit = (e: Omit<RuntimeProgress, 'id'>) => this.emit({ ...e, id: reportAs, message: e.message ? step + e.message : step || undefined });
    const dlDir = path.join(this.root, '.downloads');
    fs.mkdirSync(dlDir, { recursive: true });
    const staging = this.dir(d) + '.staging';
    try {
      // 1. Download and verify every file before touching the install folder.
      const parts: string[] = [];
      const totalMB = p.artifacts.reduce((a, x) => a + x.sizeMB, 0);
      let doneBytes = 0;
      for (const [i, art] of p.artifacts.entries()) {
        const part = path.join(dlDir, `${d.id}-${d.version}-${i}.${art.format === 'inno' ? 'exe' : art.format}.part`);
        await this.download(art, part, signal, (e) => emit({ ...e, received: e.received !== undefined ? doneBytes + e.received : undefined, total: p.artifacts.length > 1 ? totalMB * 1048576 : e.total }));
        emit({ phase: 'verifying' });
        const algo = art.sha512 ? 'sha512' : 'sha256';
        const want = (art.sha512 ?? art.sha256 ?? '').toLowerCase();
        const got = await hashFile(part, algo);
        if (!want || got !== want) {
          fs.rmSync(part, { force: true });
          throw new Error(`Download verification failed (${algo === 'sha512' ? 'SHA-512' : 'SHA-256'} mismatch). The file was deleted — please try again. Expected ${want.slice(0, 12) || '(none)'}…, got ${got.slice(0, 12)}…`);
        }
        doneBytes += fs.statSync(part).size;
        parts.push(part);
      }
      if (signal.aborted) throw abortErr();
      // 2. Extract into a staging folder.
      emit({ phase: 'extracting' });
      fs.rmSync(staging, { recursive: true, force: true });
      fs.mkdirSync(staging, { recursive: true });
      for (const [i, art] of p.artifacts.entries()) {
        const target = art.dest ? path.join(staging, art.dest) : staging;
        fs.mkdirSync(target, { recursive: true });
        await extract(art, parts[i], target);
        if (signal.aborted) throw abortErr();
      }
      // 3. Move into place, then self-test there (some compilers cache absolute paths).
      const final = this.dir(d);
      fs.rmSync(final, { recursive: true, force: true });
      fs.renameSync(staging, final);
      try {
        emit({ phase: 'testing' });
        for (const t of p.tests) {
          emit({ phase: 'testing', message: t.label });
          await this.selfTest(final, t, signal);
        }
      } catch (e) {
        fs.rmSync(final, { recursive: true, force: true });
        throw e;
      }
      fs.writeFileSync(this.marker(d), JSON.stringify({ id: d.id, version: d.version, files: p.artifacts.map(a => ({ url: a.url, sha256: a.sha256, sha512: a.sha512 })), installedAt: new Date().toISOString() }, null, 2));
      for (const part of parts) fs.rmSync(part, { force: true });
    } catch (e: any) {
      if (signal.aborted || e?.name === 'AbortError') {
        // Keep partial files so a later attempt can resume.
        this.emit({ id: reportAs, phase: 'cancelled', message: 'Download paused. Starting again will resume where it stopped.' });
      } else {
        this.emit({ id: reportAs, phase: 'error', message: step + friendlyNetError(e) });
      }
      fs.rmSync(staging, { recursive: true, force: true });
      throw e;
    }
  }

  private async selfTest(dir: string, t: SelfTest, signal: AbortSignal) {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'codera-selftest-'));
    try {
      for (const [n, c] of Object.entries(t.files ?? {})) fs.writeFileSync(path.join(work, n), c);
      const sub = (s: string) => s.replace(/\{dir\}/g, dir).replace(/\{work\}/g, work);
      const exe = path.join(dir, sub(t.exe));
      const env = { ...baseEnv(work, [path.dirname(exe)]), ...Object.fromEntries(Object.entries(t.env ?? {}).map(([k, v]) => [k, sub(v)])) };
      const h = runProcess({ cmd: exe, args: t.args.map(sub), cwd: work, env, timeoutMs: t.timeoutMs ?? 60_000, maxOutputBytes: 1 << 20 });
      const onAbort = () => h.stop();
      signal.addEventListener('abort', onAbort, { once: true });
      const r = await h.promise;
      signal.removeEventListener('abort', onAbort);
      if (signal.aborted) throw abortErr();
      const ok = r.code === 0 && !r.timedOut && (!t.expect || (r.stdout + r.stderr).includes(t.expect));
      if (!ok) {
        const why = r.spawnError || r.stderr || r.stdout || (r.timedOut ? 'timed out' : `exit code ${r.code}`);
        const vc = /vcruntime|msvcp|0xc0000135|-1073741515/i.test(why + r.code) ? ' This usually means the Microsoft Visual C++ Redistributable is missing — install it from https://aka.ms/vs/17/release/vc_redist.x64.exe and try again.' : '';
        throw new Error(`The runtime was installed but failed its self-test: ${why.slice(0, 300)}${vc}`);
      }
    } finally {
      fs.rmSync(work, { recursive: true, force: true });
    }
  }

  private async download(art: Artifact, part: string, signal: AbortSignal, emit: (e: Omit<RuntimeProgress, 'id'>) => void) {
    const urls = [art.url, ...(art.mirrors ?? [])];
    const maxAttempts = 5;
    for (let attempt = 1; ; attempt++) {
      try {
        let lastErr: any;
        for (const url of urls) {
          try { await this.downloadOnce(url, art, part, signal, emit); return; }
          catch (e: any) { lastErr = e; if (signal.aborted || !e?.permanent) throw e; }   // 404 on one mirror → try the next
        }
        throw lastErr;
      } catch (e: any) {
        if (signal.aborted || e?.permanent || attempt >= maxAttempts) throw e;
        const wait = Math.min(this.retryBaseMs * 2 ** (attempt - 1), 15_000);
        emit({ phase: 'retrying', attempt: attempt + 1, message: `${friendlyNetError(e)} Retrying in ${Math.round(wait / 1000)}s (attempt ${attempt + 1} of ${maxAttempts})…` });
        await sleep(wait, signal);
      }
    }
  }

  private async downloadOnce(url: string, art: Artifact, part: string, signal: AbortSignal, emit: (e: Omit<RuntimeProgress, 'id'>) => void) {
    let have = fs.existsSync(part) ? fs.statSync(part).size : 0;
    emit({ phase: 'connecting', received: have });
    const headers: Record<string, string> = { 'User-Agent': 'CODERA-Runtime-Manager' };
    if (have > 0) headers.Range = `bytes=${have}-`;
    const res = await this.fetcher(url, headers, signal);
    if (res.status === 416) return;   // already complete
    if (res.status >= 400) {
      const err: any = new Error(`Server responded with HTTP ${res.status}.`);
      err.permanent = res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429;
      throw err;
    }
    if (res.status === 200 && have > 0) { have = 0; fs.rmSync(part, { force: true }); }   // server ignored Range
    const len = Number(res.headers['content-length'] || 0);
    const total = len ? len + have : art.sizeMB * 1024 * 1024;
    const out = fs.createWriteStream(part, { flags: have > 0 ? 'a' : 'w' });
    let received = have, lastEmit = 0, windowStart = Date.now(), windowBytes = 0, rate = 0;
    try {
      for await (const chunk of res.body) {
        if (signal.aborted) throw abortErr();
        if (!out.write(chunk)) await new Promise(r => out.once('drain', r));
        received += chunk.length;
        windowBytes += chunk.length;
        const now = Date.now();
        if (now - windowStart > 500) { rate = windowBytes / ((now - windowStart) / 1000); windowStart = now; windowBytes = 0; }
        if (now - lastEmit > 150) { lastEmit = now; emit({ phase: 'downloading', received, total, bytesPerSec: rate }); }
      }
    } finally {
      await new Promise<void>(r => out.end(() => r()));
    }
    if (len && received - have < len) throw new Error('The connection closed before the download finished.');
    emit({ phase: 'downloading', received, total: received, bytesPerSec: rate });
  }
}

// ---------- extraction ----------
async function extract(art: Artifact, file: string, target: string) {
  const strip = art.strip ?? 0;
  if (art.format === 'tar.gz') { await tar.x({ file, cwd: target, strip, strict: true }); return; }
  if (art.format === 'zip') { await unzip(file, target, strip); return; }
  if (art.format === '7z') {
    const tmp = target + '.7z-tmp';
    fs.rmSync(tmp, { recursive: true, force: true });
    const exe = path.join(bundledToolsDir, '7za', `${process.platform}-${process.arch}`, process.platform === 'win32' ? '7za.exe' : '7za');
    const r = spawnSync(exe, ['x', '-y', '-bd', `-o${tmp}`, file], { encoding: 'utf8', windowsHide: true, maxBuffer: 64 << 20 });
    if (r.status !== 0) throw new Error(`Couldn't unpack the archive: ${(r.stderr || r.error?.message || '').slice(0, 300)}`);
    moveStripped(tmp, target, strip);
    fs.rmSync(tmp, { recursive: true, force: true });
    return;
  }
  if (art.format === 'inno') {
    // Official Windows installer: install silently for the current user into our folder only.
    const r = spawnSync(file, ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/SP-', '/CURRENTUSER', '/NOICONS', '/TASKS=', `/DIR=${target}`], { encoding: 'utf8', windowsHide: true, timeout: 600_000 });
    if (r.status !== 0) throw new Error(`The installer reported an error (code ${r.status}).`);
    if (art.uninstallKey) spawnSync('reg', ['delete', `HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${art.uninstallKey}`, '/f'], { windowsHide: true });
    return;
  }
  throw new Error(`Unsupported archive format ${art.format}`);
}

function moveStripped(from: string, to: string, strip: number) {
  let base = from;
  for (let i = 0; i < strip; i++) {
    const entries = fs.readdirSync(base);
    if (entries.length !== 1) throw new Error('Unexpected archive layout.');
    base = path.join(base, entries[0]);
  }
  for (const n of fs.readdirSync(base)) fs.renameSync(path.join(base, n), path.join(to, n));
}

function unzip(file: string, target: string, strip: number): Promise<void> {
  const root = path.resolve(target);
  return new Promise((resolve, reject) => {
    yauzl.open(file, { lazyEntries: true, autoClose: true }, (err, zip) => {
      if (err || !zip) return reject(err ?? new Error('Could not open the archive.'));
      zip.on('error', reject);
      zip.on('end', () => resolve());
      zip.on('entry', (entry: yauzl.Entry) => {
        const parts = entry.fileName.replace(/\\/g, '/').split('/').filter(Boolean);
        const rel = parts.slice(strip).join('/');
        if (!rel) { zip.readEntry(); return; }
        const dest = path.resolve(root, rel);
        if (!dest.startsWith(root + path.sep)) return reject(new Error('Unsafe path in archive.'));
        if (entry.fileName.endsWith('/')) { fs.mkdirSync(dest, { recursive: true }); zip.readEntry(); return; }
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        zip.openReadStream(entry, (e, rs) => {
          if (e || !rs) return reject(e ?? new Error('Could not read the archive.'));
          const mode = (entry.externalFileAttributes >>> 16) & 0o777;
          const ws = fs.createWriteStream(dest, { mode: mode & 0o111 ? 0o755 : 0o644 });
          rs.on('error', reject);
          ws.on('error', reject);
          ws.on('close', () => zip.readEntry());
          rs.pipe(ws);
        });
      });
      zip.readEntry();
    });
  });
}

function abortErr() { const e = new Error('Cancelled'); e.name = 'AbortError'; return e; }
function sleep(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => { clearTimeout(t); reject(abortErr()); }, { once: true });
  });
}
export function hashFile(file: string, algo: 'sha256' | 'sha512' = 'sha256'): Promise<string> {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash(algo);
    fs.createReadStream(file).on('data', d => h.update(d)).on('end', () => resolve(h.digest('hex'))).on('error', reject);
  });
}
export const sha256File = (file: string) => hashFile(file, 'sha256');
function friendlyNetError(e: any): string {
  const m = String(e?.message || e);
  if (/ENOTFOUND|ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED|ENETUNREACH/.test(m)) return 'No internet connection, or the download server could not be reached.';
  if (/ETIMEDOUT|ERR_TIMED_OUT|timed out/i.test(m)) return 'The connection timed out.';
  if (/ECONNRESET|ERR_CONNECTION_RESET|closed before/i.test(m)) return 'The connection was interrupted.';
  if (/CERT|SSL/i.test(m)) return 'A secure connection could not be established (certificate problem). If you are behind a corporate proxy, check its settings.';
  return m;
}
