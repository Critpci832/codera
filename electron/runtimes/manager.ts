// Runtime manager: downloads language runtimes on first use from pinned, trusted
// sources, verifies SHA-256, resumes interrupted downloads, retries transient failures,
// extracts into the app's data folder and smoke-tests the result.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import * as tar from 'tar';
import type { RuntimeProgress, RuntimeStatus } from '../../src/shared/types';

interface Artifact { url: string; sha256: string; sizeMB: number; exe: string; format: 'tar.gz' }
export interface RuntimeDef {
  id: string; name: string; version: string; source: string; smokeTest: string[];
  platforms: Partial<Record<string, Artifact>>;
}

// Python: python-build-standalone (Astral) — the relocatable CPython builds used by uv.
// SHA-256 values copied from the release's SHA256SUMS file.
const PBS = 'https://github.com/astral-sh/python-build-standalone/releases/download/20241206/';
export const RUNTIMES: RuntimeDef[] = [
  {
    id: 'python', name: 'Python', version: '3.12.8',
    source: 'github.com/astral-sh/python-build-standalone (release 20241206)',
    smokeTest: ['-c', 'import sys, json, sqlite3; print(sys.version_info[:2])'],
    platforms: {
      'win32-x64': { url: PBS + 'cpython-3.12.8%2B20241206-x86_64-pc-windows-msvc-install_only_stripped.tar.gz', sha256: '236aaa1b7b7ceecc7f327df50a8a45fbe32e9449427fa18541b94e78873cb513', sizeMB: 21, exe: 'python/python.exe', format: 'tar.gz' },
      'win32-ia32': { url: PBS + 'cpython-3.12.8%2B20241206-i686-pc-windows-msvc-install_only_stripped.tar.gz', sha256: '8e62562ef4cef48ba77dc8ccf3d0505fc7dfbb43fc2b611fe823878c06169676', sizeMB: 20, exe: 'python/python.exe', format: 'tar.gz' },
      'linux-x64': { url: PBS + 'cpython-3.12.8%2B20241206-x86_64-unknown-linux-gnu-install_only_stripped.tar.gz', sha256: 'a19f6765df233ec3943c5e975c104a2ffd60ba1258cb038d7d6b8208308921c0', sizeMB: 30, exe: 'python/bin/python3', format: 'tar.gz' },
    },
  },
];

export interface FetchResponse { status: number; headers: Record<string, string | string[] | undefined>; body: AsyncIterable<Buffer> }
export type Fetcher = (url: string, headers: Record<string, string>, signal: AbortSignal) => Promise<FetchResponse>;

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
  private dir(d: RuntimeDef) { return path.join(this.root, `${d.id}-${d.version}`); }
  private marker(d: RuntimeDef) { return path.join(this.dir(d), 'codera-runtime.json'); }

  exePath(id: string): string | null {
    const d = this.def(id);
    const art = d.platforms[this.platformKey];
    if (!art || !fs.existsSync(this.marker(d))) return null;
    const exe = path.join(this.dir(d), art.exe);
    return fs.existsSync(exe) ? exe : null;
  }

  status(): RuntimeStatus[] {
    const bundled: RuntimeStatus[] = [
      { id: 'node', name: 'JavaScript & TypeScript (Node.js, bundled)', kind: 'bundled', installed: true, version: process.versions.node, supported: true, source: 'Bundled with CODERA' },
      { id: 'sqlite', name: 'SQL (SQLite via sql.js, bundled)', kind: 'bundled', installed: true, version: '3.x (WASM)', supported: true, source: 'Bundled with CODERA' },
      { id: 'browser', name: 'HTML/CSS live preview (Chromium, bundled)', kind: 'bundled', installed: true, version: process.versions.chrome || 'bundled', supported: true, source: 'Bundled with CODERA' },
    ];
    return [
      ...this.defs.map(d => {
        const art = d.platforms[this.platformKey];
        const exe = this.exePath(d.id);
        return { id: d.id, name: d.name, kind: 'download' as const, installed: !!exe, version: d.version, sizeMB: art?.sizeMB, source: d.source, path: exe ?? undefined, supported: !!art };
      }),
      ...bundled,
    ];
  }

  cancel(id: string) { this.jobs.get(id)?.abort(); }

  async remove(id: string) {
    const d = this.def(id);
    fs.rmSync(this.dir(d), { recursive: true, force: true });
  }

  async install(id: string): Promise<void> {
    if (this.jobs.has(id)) return;
    const d = this.def(id);
    const art = d.platforms[this.platformKey];
    if (!art) throw new Error(`${d.name} isn't available for ${this.platformKey} yet.`);
    if (this.exePath(id)) { this.emit({ id, phase: 'done' }); return; }
    const ac = new AbortController();
    this.jobs.set(id, ac);
    const dlDir = path.join(this.root, '.downloads');
    fs.mkdirSync(dlDir, { recursive: true });
    const part = path.join(dlDir, `${d.id}-${d.version}.${art.format}.part`);
    try {
      await this.download(id, art, part, ac.signal);
      this.emit({ id, phase: 'verifying' });
      const hash = await sha256File(part);
      if (hash !== art.sha256) {
        fs.rmSync(part, { force: true });
        throw new Error(`Download verification failed (SHA-256 mismatch). The file was deleted — please try again. Expected ${art.sha256.slice(0, 12)}…, got ${hash.slice(0, 12)}…`);
      }
      this.emit({ id, phase: 'extracting' });
      const staging = this.dir(d) + '.staging';
      fs.rmSync(staging, { recursive: true, force: true });
      fs.mkdirSync(staging, { recursive: true });
      await tar.x({ file: part, cwd: staging, strict: true });
      if (ac.signal.aborted) throw abortErr();
      this.emit({ id, phase: 'testing' });
      const exe = path.join(staging, art.exe);
      const t = spawnSync(exe, d.smokeTest, { encoding: 'utf8', timeout: 30_000, windowsHide: true });
      if (t.status !== 0) throw new Error(`The runtime was installed but failed its self-test: ${(t.stderr || t.error?.message || '').slice(0, 300)}`);
      fs.writeFileSync(path.join(staging, 'codera-runtime.json'), JSON.stringify({ id: d.id, version: d.version, sha256: art.sha256, source: art.url, installedAt: new Date().toISOString() }, null, 2));
      fs.rmSync(this.dir(d), { recursive: true, force: true });
      fs.renameSync(staging, this.dir(d));
      fs.rmSync(part, { force: true });
      this.emit({ id, phase: 'done' });
    } catch (e: any) {
      if (ac.signal.aborted || e?.name === 'AbortError') {
        // Keep the partial file so a later attempt can resume.
        this.emit({ id, phase: 'cancelled', message: 'Download paused. Starting again will resume where it stopped.' });
      } else {
        this.emit({ id, phase: 'error', message: friendlyNetError(e) });
      }
      fs.rmSync(this.dir(d) + '.staging', { recursive: true, force: true });
      throw e;
    } finally {
      this.jobs.delete(id);
    }
  }

  private async download(id: string, art: Artifact, part: string, signal: AbortSignal) {
    const maxAttempts = 5;
    for (let attempt = 1; ; attempt++) {
      try {
        await this.downloadOnce(id, art, part, signal);
        return;
      } catch (e: any) {
        if (signal.aborted || e?.permanent || attempt >= maxAttempts) throw e;
        const wait = Math.min(this.retryBaseMs * 2 ** (attempt - 1), 15_000);
        this.emit({ id, phase: 'retrying', attempt: attempt + 1, message: `${friendlyNetError(e)} Retrying in ${Math.round(wait / 1000)}s (attempt ${attempt + 1} of ${maxAttempts})…` });
        await sleep(wait, signal);
      }
    }
  }

  private async downloadOnce(id: string, art: Artifact, part: string, signal: AbortSignal) {
    let have = fs.existsSync(part) ? fs.statSync(part).size : 0;
    this.emit({ id, phase: 'connecting', received: have });
    const headers: Record<string, string> = { 'User-Agent': 'CODERA-Runtime-Manager' };
    if (have > 0) headers.Range = `bytes=${have}-`;
    const res = await this.fetcher(art.url, headers, signal);
    if (res.status === 416) { // already complete
      return;
    }
    if (res.status >= 400) {
      const err: any = new Error(`Server responded with HTTP ${res.status}.`);
      err.permanent = res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429;
      throw err;
    }
    if (res.status === 200 && have > 0) { have = 0; fs.rmSync(part, { force: true }); } // server ignored Range
    const len = Number(res.headers['content-length'] || 0);
    const total = len ? len + have : art.sizeMB * 1024 * 1024;
    const out = fs.createWriteStream(part, { flags: have > 0 ? 'a' : 'w' });
    let received = have;
    let lastEmit = 0;
    let windowStart = Date.now();
    let windowBytes = 0;
    let rate = 0;
    try {
      for await (const chunk of res.body) {
        if (signal.aborted) throw abortErr();
        if (!out.write(chunk)) await new Promise(r => out.once('drain', r));
        received += chunk.length;
        windowBytes += chunk.length;
        const now = Date.now();
        if (now - windowStart > 500) { rate = windowBytes / ((now - windowStart) / 1000); windowStart = now; windowBytes = 0; }
        if (now - lastEmit > 150) { lastEmit = now; this.emit({ id, phase: 'downloading', received, total, bytesPerSec: rate }); }
      }
    } finally {
      await new Promise<void>(r => out.end(() => r()));
    }
    if (len && received - have < len) throw new Error('The connection closed before the download finished.');
    this.emit({ id, phase: 'downloading', received, total: received, bytesPerSec: rate });
  }
}

function abortErr() { const e = new Error('Cancelled'); e.name = 'AbortError'; return e; }
function sleep(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => { clearTimeout(t); reject(abortErr()); }, { once: true });
  });
}
export function sha256File(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(file).on('data', d => h.update(d)).on('end', () => resolve(h.digest('hex'))).on('error', reject);
  });
}
function friendlyNetError(e: any): string {
  const m = String(e?.message || e);
  if (/ENOTFOUND|ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED|ENETUNREACH/.test(m)) return 'No internet connection, or the download server could not be reached.';
  if (/ETIMEDOUT|ERR_TIMED_OUT|timed out/i.test(m)) return 'The connection timed out.';
  if (/ECONNRESET|ERR_CONNECTION_RESET|closed before/i.test(m)) return 'The connection was interrupted.';
  if (/CERT|SSL/i.test(m)) return 'A secure connection could not be established (certificate problem). If you are behind a corporate proxy, check its settings.';
  return m;
}
