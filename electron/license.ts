// Purchase verification. The app never talks to Stripe and never holds a Stripe key:
// it asks the CODERA licence server (server/license/worker.js), which does.
import { app, net, safeStorage } from 'electron';
import { execFileSync } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

/** The deployed Cloudflare Worker. Override with CODERA_LICENSE_SERVER for testing. */
export const LICENSE_SERVER = (process.env.CODERA_LICENSE_SERVER || 'https://codera-license.tylerxdyayyy.workers.dev').replace(/\/$/, '');
export const BUY_URL = 'https://buy.stripe.com/5kQ5kEcb24c6cuy7lZe3e0i';

export type LicenseCode = 'not_found' | 'refunded' | 'in_use' | 'bad_request' | 'rate_limited' | 'stripe_error' | 'network';
export interface LicenseStatus { licensed: boolean; email?: string; revoked?: { code: LicenseCode; message: string } }
export interface VerifyResult { ok: boolean; code?: LicenseCode; message?: string; email?: string }

interface Stored { purchase: string; email: string; device: string; verifiedAt: string; checkedAt: string }

export class LicenseManager {
  private file: string;
  private device: string;
  private stored: Stored | null;
  private waiters: Array<() => void> = [];
  private licensed = false;

  constructor(userData: string, private bypass = false) {
    this.file = path.join(userData, 'license.dat');
    this.device = deviceId(userData);
    this.stored = this.read();
  }

  /** Called once on launch. Re-checks with the server (to catch refunds); offline keeps the saved licence. */
  async status(): Promise<LicenseStatus> {
    if (this.bypass) return this.open({ licensed: true, email: 'developer' });
    const s = this.stored;
    if (!s || s.device !== this.device) return { licensed: false };
    const res = await this.post('/v1/check', { purchase: s.purchase, device: this.device }, 6000);
    if (res.ok) {
      this.save({ ...s, email: res.email || s.email, checkedAt: new Date().toISOString() });
      return this.open({ licensed: true, email: this.stored!.email });
    }
    if (res.code === 'refunded' || res.code === 'in_use' || res.code === 'not_found') {
      this.clear();
      return { licensed: false, revoked: { code: res.code, message: res.message || 'Your licence is no longer valid.' } };
    }
    return this.open({ licensed: true, email: s.email });   // offline or server trouble: trust the saved licence
  }

  async verify(query: string): Promise<VerifyResult> {
    const res = await this.post('/v1/activate', { query: query.trim(), device: this.device }, 25000);
    if (res.ok && res.purchase) {
      const now = new Date().toISOString();
      this.save({ purchase: res.purchase, email: res.email || '', device: this.device, verifiedAt: now, checkedAt: now });
      this.open({ licensed: true });
      return { ok: true, email: res.email };
    }
    return { ok: false, code: res.code || 'network', message: res.message };
  }

  /** Frees this computer so the purchase can be activated elsewhere. */
  async deactivate(): Promise<VerifyResult> {
    const s = this.stored;
    if (!s) return { ok: true };
    const res = await this.post('/v1/release', { purchase: s.purchase, device: this.device }, 10000);
    if (!res.ok) return { ok: false, code: res.code || 'network', message: res.message || 'Couldn’t reach the licence server.' };
    this.clear();
    return { ok: true };
  }

  info() { return this.stored ? { email: this.stored.email, verifiedAt: this.stored.verifiedAt } : null; }
  isLicensed() { return this.licensed; }
  whenLicensed(): Promise<void> { return this.licensed ? Promise.resolve() : new Promise(r => this.waiters.push(r)); }

  private open(s: LicenseStatus) {
    this.licensed = true;
    this.waiters.splice(0).forEach(r => r());
    return s;
  }

  private async post(route: string, body: unknown, timeoutMs: number): Promise<any> {
    try {
      const res = await net.fetch(LICENSE_SERVER + route, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'user-agent': `CODERA/${app.getVersion()}` },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const data = await res.json().catch(() => null);
      if (data && typeof data.ok === 'boolean') return data;
      return { ok: false, code: 'network', message: `The licence server replied with an error (${res.status}).` };
    } catch {
      return { ok: false, code: 'network', message: 'Couldn’t reach the licence server. Check your internet connection and try again.' };
    }
  }

  private read(): Stored | null {
    try {
      const raw = fs.readFileSync(this.file);
      const text = safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(raw) : Buffer.from(raw.toString(), 'base64').toString();
      const s = JSON.parse(text);
      return s && typeof s.purchase === 'string' ? s : null;
    } catch {
      return null;
    }
  }

  private save(s: Stored) {
    this.stored = s;
    const text = JSON.stringify(s);
    const data = safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(text) : Buffer.from(Buffer.from(text).toString('base64'));
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file + '.tmp', data);
    fs.renameSync(this.file + '.tmp', this.file);
  }

  private clear() {
    this.stored = null;
    this.licensed = false;
    try { fs.rmSync(this.file, { force: true }); } catch { /* ignore */ }
  }
}

/** A stable, anonymous ID for this computer (a hash — the raw machine ID never leaves the PC). */
function deviceId(userData: string): string {
  let raw = '';
  try {
    if (process.platform === 'win32') {
      const out = execFileSync('reg', ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid'], { encoding: 'utf8', windowsHide: true, timeout: 5000 });
      raw = /MachineGuid\s+REG_SZ\s+(\S+)/i.exec(out)?.[1] || '';
    } else if (process.platform === 'darwin') {
      const out = execFileSync('ioreg', ['-rd1', '-c', 'IOPlatformExpertDevice'], { encoding: 'utf8', timeout: 5000 });
      raw = /"IOPlatformUUID" = "([^"]+)"/.exec(out)?.[1] || '';
    } else {
      raw = fs.readFileSync('/etc/machine-id', 'utf8').trim();
    }
  } catch { /* fall back below */ }
  if (!raw) {
    const f = path.join(userData, 'device-id');
    try { raw = fs.readFileSync(f, 'utf8').trim(); } catch { /* new */ }
    if (!raw) { raw = crypto.randomUUID(); try { fs.writeFileSync(f, raw); } catch { /* ignore */ } }
  }
  return crypto.createHash('sha256').update('codera-device-v1:' + raw).digest('hex');
}
