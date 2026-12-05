// Purchase verification. The app never talks to Stripe and never holds a Stripe key:
// it asks the CODERA licence server (server/license/worker.js), which does.
import { app, net, safeStorage } from 'electron';
import { execFile, execFileSync } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

import { verifySignature } from './keys';

declare const __CODERA_PUBKEY__: string;
declare const __CODERA_TEST_BUILD__: boolean;
/** Public half of the licence server's signing key, built into release builds (empty in development). */
const PUBKEY = typeof __CODERA_PUBKEY__ === 'string' ? __CODERA_PUBKEY__ : '';

/** The deployed Cloudflare Worker. CODERA_LICENSE_SERVER overrides it, but only in development and tests. */
const DEFAULT_SERVER = 'https://codera-license.tylerxdyayyy.workers.dev';
const overridable = !app.isPackaged || (typeof __CODERA_TEST_BUILD__ === 'boolean' && __CODERA_TEST_BUILD__);
export const LICENSE_SERVER = ((overridable && process.env.CODERA_LICENSE_SERVER) || DEFAULT_SERVER).replace(/\/$/, '');
export const BUY_URL = 'https://buy.stripe.com/5kQ5kEcb24c6cuy7lZe3e0i';

export type LicenseCode = 'not_found' | 'refunded' | 'revoked' | 'banned' | 'in_use' | 'move_limit' | 'bad_request' | 'rate_limited' | 'stripe_error' | 'network' | 'offline_too_long';

/** How long CODERA keeps working without reaching the licence server (gift licences: 3 days). */
export const OFFLINE_GRACE_DAYS = 30;
const GIFT_GRACE_DAYS = 3;
const isGift = (purchase?: string) => !!purchase?.startsWith('gift_');
export interface LicenseStatus { licensed: boolean; email?: string; revoked?: { code: LicenseCode; message: string } }
export interface VerifyResult { ok: boolean; code?: LicenseCode; message?: string; email?: string }

interface Stored { purchase: string; email: string; device: string; verifiedAt: string; checkedAt: string; hw?: boolean; contentKey?: string }

export class LicenseManager {
  private file: string;
  private device = '';
  private hw = false;
  private legacy: string;
  private ready: Promise<void>;
  private stored: Stored | null;
  private waiters: Array<() => void> = [];
  private licensed = false;

  /** needsContentKey: this build's lessons are encrypted, so a licence must come with the key. */
  constructor(userData: string, private bypass = false, private needsContentKey = false) {
    this.file = path.join(userData, 'license.dat');
    this.legacy = legacyDeviceId(userData);
    this.stored = this.read();
    this.ready = hardwareDeviceId(userData).then(d => { this.device = d.id; this.hw = d.hw; });
  }

  /** Is the saved licence for this computer? (Saved by an older version, it carries the older ID.) */
  private mine(s: Stored | null): s is Stored {
    return !!s && (s.device === this.device || s.device === this.legacy);
  }

  /** Called once on launch. Re-checks with the server (to catch refunds); offline keeps the saved licence. */
  async status(): Promise<LicenseStatus> {
    if (this.bypass) return this.open({ licensed: true, email: 'developer' });
    await this.ready;
    const s = this.stored;
    if (!this.mine(s)) {
      let reason: any = null;
      try { reason = JSON.parse(fs.readFileSync(this.file + '.reason', 'utf8')); fs.rmSync(this.file + '.reason', { force: true }); } catch { /* none */ }
      return reason?.code ? { licensed: false, revoked: { code: reason.code, message: reason.message || 'Your licence is no longer valid.' } } : { licensed: false };
    }
    // The hardware ID couldn't be read this time (but was when activated): don't let a hiccup
    // look like a different computer. Fall through to the offline rules instead.
    let res = s.hw && !this.hw ? { ok: false, code: 'network' } : await this.post('/v1/check', { purchase: s.purchase, device: this.device, legacy: this.legacy }, 6000);
    let device = this.device;
    if (!res.ok && res.code === 'in_use' && s.device === this.legacy) {
      // A licence server from before 1.4.1 doesn't know about the new ID yet: keep using the old one.
      const old = await this.post('/v1/check', { purchase: s.purchase, device: this.legacy }, 6000);
      if (old.ok) { res = old; device = this.legacy; }
    }
    if (res.ok) {
      this.save({ ...s, device, hw: device === this.device && this.hw, email: res.email || s.email, contentKey: res.contentKey || s.contentKey, checkedAt: new Date().toISOString() });
      return this.withKey({ licensed: true, email: this.stored!.email });
    }
    if (res.code === 'refunded' || res.code === 'revoked' || res.code === 'banned' || res.code === 'in_use' || res.code === 'not_found') {
      this.clear();
      return { licensed: false, revoked: { code: res.code, message: res.message || 'Your licence is no longer valid.' } };
    }
    // Offline or server trouble: trust the saved licence for a while, so the app works without internet,
    // but not forever (otherwise a computer kept offline could keep a licence that has moved elsewhere).
    const last = Date.parse(s.checkedAt || s.verifiedAt);
    const age = Date.now() - last;
    const grace = isGift(s.purchase) ? GIFT_GRACE_DAYS : OFFLINE_GRACE_DAYS;
    if (!Number.isFinite(last) || age > grace * 86400000 || age < -2 * 86400000) {
      return { licensed: false, revoked: { code: 'offline_too_long', message: `CODERA hasn’t been able to check your licence for over ${grace} days. Connect to the internet and verify again; your progress is safe.` } };
    }
    return this.withKey({ licensed: true, email: s.email });
  }

  /** Opens the app, unless this build's lessons are encrypted and the key hasn't arrived yet. */
  private withKey(st: LicenseStatus): LicenseStatus {
    if (this.needsContentKey && !this.stored?.contentKey) {
      return { licensed: false, revoked: { code: 'network', message: 'Connect to the internet and verify once more to unlock this version of CODERA. Your progress is safe.' } };
    }
    return this.open(st);
  }

  /** The key that decrypts the lessons (release builds), once a purchase has been verified. */
  contentKey() { return this.licensed ? this.stored?.contentKey : undefined; }

  async verify(query: string): Promise<VerifyResult> {
    await this.ready;
    let res = await this.post('/v1/activate', { query: query.trim(), device: this.device, legacy: this.legacy }, 25000);
    let device = this.device;
    if (!res.ok && res.code === 'in_use') {
      // Only succeeds against a licence server from before 1.4.1 that bound this purchase to the old ID.
      const old = await this.post('/v1/activate', { query: query.trim(), device: this.legacy }, 25000);
      if (old.ok) { res = old; device = this.legacy; }
    }
    if (res.ok && res.purchase) {
      const now = new Date().toISOString();
      if (this.needsContentKey && !res.contentKey) return { ok: false, code: 'stripe_error', message: 'The licence server didn’t send the key for this version. Please try again shortly.' };
      this.save({ purchase: res.purchase, email: res.email || '', device, hw: device === this.device && this.hw, contentKey: res.contentKey, verifiedAt: now, checkedAt: now });
      this.open({ licensed: true });
      return { ok: true, email: res.email };
    }
    return { ok: false, code: res.code || 'network', message: res.message };
  }

  /** Frees this computer so the purchase can be activated elsewhere. */
  async deactivate(): Promise<VerifyResult> {
    await this.ready;
    const s = this.stored;
    if (!s) return { ok: true };
    const res = await this.post('/v1/release', { purchase: s.purchase, device: s.device === this.legacy ? this.legacy : this.device, legacy: this.legacy }, 10000);
    if (!res.ok) return { ok: false, code: res.code || 'network', message: res.message || 'Couldn’t reach the licence server.' };
    this.clear();
    return { ok: true };
  }

  /**
   * Re-checks while the app is open (so a refund or a switched-off gift code takes effect without a
   * restart). Returns true only when the server definitely says the licence is gone; network
   * trouble never locks anyone out here.
   */
  async recheck(): Promise<boolean> {
    if (this.bypass || !this.licensed) return false;
    await this.ready;
    const s = this.stored;
    if (!this.mine(s)) return false;
    const res = await this.post('/v1/check', { purchase: s.purchase, device: s.device === this.legacy ? this.legacy : this.device, legacy: this.legacy }, 10000);
    if (res.ok) { this.save({ ...s, email: res.email || s.email, contentKey: res.contentKey || s.contentKey, checkedAt: new Date().toISOString() }); return false; }
    if (res.code === 'refunded' || res.code === 'revoked' || res.code === 'banned' || res.code === 'in_use' || res.code === 'not_found') {
      // Remember why, so the verification screen can say so after the app restarts.
      try { fs.writeFileSync(this.file + '.reason', JSON.stringify({ code: res.code, message: res.message })); } catch { /* ignore */ }
      this.clear();
      return true;
    }
    return false;
  }

  /** Sends a progress summary to the licence server (for the admin dashboard). Never throws. */
  async sendProgress(snapshot: unknown): Promise<void> {
    if (this.bypass || !this.licensed) return;
    await this.ready;
    const s = this.stored;
    if (!this.mine(s)) return;
    await this.post('/v1/sync', { purchase: s.purchase, device: s.device === this.legacy ? this.legacy : this.device, legacy: this.legacy, snapshot }, 10000).catch(() => {});
  }

  /** Sends a lesson rating (1, -1, or 0 to remove it). */
  async rateLesson(p: { course: string; lesson: string; rating: number; comment?: string; name?: string }) {
    if (this.bypass || !this.licensed) return { ok: false, message: 'Ratings are only sent from activated copies.' };
    await this.ready;
    const s = this.stored;
    if (!this.mine(s)) return { ok: false };
    return this.post('/v1/rate', { purchase: s.purchase, device: s.device === this.legacy ? this.legacy : this.device, legacy: this.legacy, ...p }, 10000);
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
      if (data && typeof data.ok === 'boolean') {
        // A "yes" only counts if the real licence server signed it, for this computer.
        const dev = (body as any)?.device;
        if (data.ok && PUBKEY && route !== '/v1/release' && (data.device !== dev || !verifySignature(PUBKEY, data))) {
          return { ok: false, code: 'network', message: 'The licence server’s answer couldn’t be verified. Check your connection and try again.' };
        }
        return data;
      }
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

const JUNK_ID = /^(|0+|f+|none|default.*|to be filled.*|not (applicable|specified).*|system serial number|03000200-0400-0500-0006-000700080009|0{8}-0{4}-0{4}-0{4}-0{12}|f{8}-f{4}-f{4}-f{4}-f{12})$/i;
const run = (cmd: string, args: string[]) => new Promise<string>(res => execFile(cmd, args, { encoding: 'utf8', windowsHide: true, timeout: 8000 }, (_e, out) => res(String(out || ''))));

/**
 * A stable, anonymous ID for this computer's hardware (a hash: the raw IDs never leave the PC).
 * On Windows it is the motherboard's SMBIOS UUID, read from the firmware. It survives a Windows
 * reinstall, and unlike the Windows MachineGuid it can't be copied to another PC with a registry
 * edit. If the manufacturer left it blank or generic, the MachineGuid is used instead.
 */
async function hardwareDeviceId(userData: string): Promise<{ id: string; hw: boolean }> {
  let hw = '';
  try {
    if (process.platform === 'win32') {
      for (let attempt = 0; attempt < 2 && !hw; attempt++) {
        hw = normUuid(await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '(Get-CimInstance Win32_ComputerSystemProduct).UUID']));
      }
      // Windows also records the same SMBIOS UUID here; used if PowerShell is unavailable.
      if (!hw) hw = normUuid(/LastConfig\s+REG_SZ\s+(\S+)/i.exec(await run('reg', ['query', 'HKLM\\SYSTEM\\HardwareConfig', '/v', 'LastConfig']))?.[1] || '');
    } else if (process.platform === 'darwin') {
      hw = normUuid(/"IOPlatformUUID" = "([^"]+)"/.exec(await run('ioreg', ['-rd1', '-c', 'IOPlatformExpertDevice']))?.[1] || '');
    }
  } catch { /* fall back below */ }
  const basis = hw ? 'hw:' + hw : 'os:' + osMachineId(userData);
  return { id: crypto.createHash('sha256').update('codera-device-v2:' + basis).digest('hex'), hw: !!hw };
}

function normUuid(v: string): string {
  const u = v.trim().replace(/[{}]/g, '').toUpperCase();
  return /^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/.test(u) && !JUNK_ID.test(u) && new Set(u.replace(/-/g, '')).size > 2 ? u : '';
}

/** The ID used by CODERA 1.3–1.4 (from the Windows MachineGuid). Sent alongside so existing activations carry over. */
function legacyDeviceId(userData: string): string {
  return crypto.createHash('sha256').update('codera-device-v1:' + osMachineId(userData)).digest('hex');
}

function osMachineId(userData: string): string {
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
  return raw;
}
