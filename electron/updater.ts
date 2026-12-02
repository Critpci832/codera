// Startup update gate.
//
// Every launch: check GitHub Releases (via electron-updater) → if a newer version exists,
// download it (sha512-verified against latest.yml), install it silently and relaunch.
// The main UI stays locked until the gate opens. Offline/errors never hang: the learner
// can retry or continue with the installed version — except while an update is installing.
import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { autoUpdater, type UpdateInfo, type ProgressInfo } from 'electron-updater';

export type UpdatePhase =
  | 'checking' | 'up-to-date' | 'downloading' | 'verifying' | 'installing' | 'restarting'
  | 'offline' | 'error' | 'skipped' | 'just-updated';

export interface UpdateStatus {
  phase: UpdatePhase;
  currentVersion: string;
  newVersion?: string;
  releaseNotes?: string;
  releaseDate?: string;
  transferred?: number;
  total?: number;
  bytesPerSecond?: number;
  message?: string;
  detail?: string;
  canContinue: boolean;     // may the learner use the installed version now?
  canRetry: boolean;
  updatedFrom?: string;     // set on the first launch after a successful update
}

interface Attempt { from: string; to: string; attempts: number; at: string }

const CHECK_TIMEOUT_MS = 20_000;
const STALL_TIMEOUT_MS = 60_000;     // no download progress for this long → error, keep cache for resume
const MAX_INSTALL_ATTEMPTS = 2;

export class UpdateGate {
  private status: UpdateStatus;
  private listeners = new Set<(s: UpdateStatus) => void>();
  private openResolvers: (() => void)[] = [];
  private opened = false;
  private stallTimer: NodeJS.Timeout | null = null;
  private checkTimer: NodeJS.Timeout | null = null;
  private attemptFile: string;
  private log: (msg: string) => void;
  private running = false;

  constructor(private userData: string, private beforeInstall: () => void) {
    this.attemptFile = path.join(userData, 'update-attempt.json');
    const logFile = path.join(userData, 'logs', 'updater.log');
    fs.mkdirSync(path.dirname(logFile), { recursive: true });
    this.log = (msg) => { try { fs.appendFileSync(logFile, `${new Date().toISOString()} ${msg}\n`); } catch { /* ignore */ } };
    this.status = { phase: 'checking', currentVersion: app.getVersion(), canContinue: false, canRetry: false };

    autoUpdater.logger = { info: (m: unknown) => this.log(`info ${m}`), warn: (m: unknown) => this.log(`warn ${m}`), error: (m: unknown) => this.log(`error ${m}`), debug: () => {} } as any;
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = false;
    autoUpdater.allowDowngrade = false;
    autoUpdater.allowPrerelease = false;
    // Test/staging feeds (e.g. a local server) can be supplied without rebuilding.
    if (process.env.CODERA_UPDATE_FEED) {
      autoUpdater.setFeedURL({ provider: 'generic', url: process.env.CODERA_UPDATE_FEED });
      autoUpdater.forceDevUpdateConfig = true;
    }

    autoUpdater.on('update-available', (info: UpdateInfo) => {
      if (this.opened) return;   // learner already continued: never interrupt them mid-session
      this.clearCheckTimer();
      this.log(`update available ${info.version}`);
      this.set({ phase: 'downloading', newVersion: info.version, releaseNotes: notesToText(info.releaseNotes), releaseDate: info.releaseDate, transferred: 0, total: totalSize(info), canContinue: false, canRetry: false, message: undefined, detail: undefined });
      this.armStall();
    });
    autoUpdater.on('update-not-available', () => {
      if (this.opened) return;   // learner already continued: never interrupt them mid-session
      this.clearCheckTimer();
      this.set({ phase: 'up-to-date', canContinue: true, canRetry: false });
      this.open();
    });
    autoUpdater.on('download-progress', (p: ProgressInfo) => {
      if (this.opened) return;   // learner already continued: never interrupt them mid-session
      this.armStall();
      this.set({ phase: 'downloading', transferred: p.transferred, total: p.total, bytesPerSecond: p.bytesPerSecond });
    });
    autoUpdater.on('update-downloaded', (info) => {
      if (this.opened) return;   // learner already continued: never interrupt them mid-session
      this.clearStall();
      this.log(`downloaded + verified ${info.version}`);
      this.install(info.version);
    });
    autoUpdater.on('error', (err) => {
      if (this.opened) return;   // learner already continued: never interrupt them mid-session
      this.clearCheckTimer();
      this.clearStall();
      this.fail(err);
    });
  }

  get current() { return this.status; }
  onChange(fn: (s: UpdateStatus) => void) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  /** Resolves once the main application may be used. */
  whenOpen(): Promise<void> { return this.opened ? Promise.resolve() : new Promise(r => this.openResolvers.push(r)); }

  async start() {
    if (this.running) return;
    this.running = true;
    const previous = this.readAttempt();
    const version = app.getVersion();

    // Came back from an update: did it work?
    if (previous && previous.to === version) {
      this.log(`now running ${version} (updated from ${previous.from})`);
      this.clearAttempt();
      this.set({ phase: 'just-updated', updatedFrom: previous.from, canContinue: true });
      // Still check — a newer release might already exist.
    }

    if (!app.isPackaged && !process.env.CODERA_UPDATE_FEED) {
      this.set({ phase: 'skipped', canContinue: true, message: 'Development build — update checks are disabled.' });
      this.running = false;
      this.open();
      return;
    }

    // Loop guard: if installing the same version keeps failing, stop retrying automatically.
    if (previous && previous.to !== version && previous.attempts >= MAX_INSTALL_ATTEMPTS) {
      this.log(`giving up auto-install of ${previous.to} after ${previous.attempts} attempts`);
      this.set({
        phase: 'error', newVersion: previous.to, canContinue: true, canRetry: true,
        message: `Version ${previous.to} was downloaded but couldn't be installed.`,
        detail: 'Your current version still works and your progress is safe. You can try again, or keep using this version.',
      });
      this.running = false;
      return;
    }

    this.set({ phase: 'checking', canContinue: false, canRetry: false, message: undefined, detail: undefined });
    this.checkTimer = setTimeout(() => this.fail(new Error('ETIMEDOUT: the update server did not respond')), CHECK_TIMEOUT_MS);
    try {
      await autoUpdater.checkForUpdates();
    } catch (e) {
      this.clearCheckTimer();
      this.fail(e);
    }
  }

  retry() {
    if (this.status.phase === 'installing' || this.status.phase === 'restarting') return;
    if (this.status.phase === 'error' && this.status.newVersion) {
      const a = this.readAttempt();
      if (a && a.attempts >= MAX_INSTALL_ATTEMPTS) this.writeAttempt({ ...a, attempts: 0 });
    }
    this.running = false;
    this.start();
  }

  continueOffline() {
    if (!this.status.canContinue) return;
    this.log(`continuing with installed ${app.getVersion()} (${this.status.phase})`);
    this.open();
  }

  private install(version: string) {
    const prev = this.readAttempt();
    const attempts = prev && prev.to === version ? prev.attempts + 1 : 1;
    this.writeAttempt({ from: app.getVersion(), to: version, attempts, at: new Date().toISOString() });
    this.set({ phase: 'installing', canContinue: false, canRetry: false });
    try { this.beforeInstall(); } catch (e) { this.log(`beforeInstall failed ${e}`); }
    setTimeout(() => {
      this.set({ phase: 'restarting' });
      setTimeout(() => {
        try {
          // isSilent: no installer UI; isForceRunAfter: relaunch the new version.
          autoUpdater.quitAndInstall(true, true);
        } catch (e) {
          this.fail(e);
        }
      }, 700);
    }, 900);
  }

  private fail(err: unknown) {
    const raw = String((err as Error)?.message ?? err);
    this.log(`error ${raw}`);
    if (this.status.phase === 'restarting' || this.status.phase === 'installing') {
      // quitAndInstall threw: the old version is untouched and usable.
      this.set({ phase: 'error', canContinue: true, canRetry: true, message: "The update couldn't be installed.", detail: 'Your current version is unchanged and your progress is safe.' });
      return;
    }
    // The feed exists but has nothing published yet (new repo, or every release is a draft):
    // there is nothing to install, so this is "up to date", not a problem to show the learner.
    const checking = this.status.phase === 'checking' || this.status.phase === 'just-updated';
    if (checking && /No published versions|Unable to find latest version|HttpError: 404|latest\.yml.*(404|not found)|Cannot find latest\.yml/i.test(raw)) {
      this.clearCheckTimer();
      this.running = false;
      this.log('no published release found; treating as up to date');
      this.set({ phase: 'up-to-date', canContinue: true, canRetry: false });
      this.open();
      return;
    }
    const offline = /ENOTFOUND|EAI_AGAIN|ENETUNREACH|ECONNREFUSED|ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED|ERR_NETWORK_CHANGED|ERR_CONTENT_LENGTH_MISMATCH|ERR_PROXY|ETIMEDOUT|ECONNRESET|socket hang up|net::ERR_/i.test(raw);
    const downloading = this.status.phase === 'downloading' || this.status.phase === 'verifying';
    const verify = /sha512|checksum|signature|not signed|publisher/i.test(raw);
    this.running = false;
    this.set({
      phase: offline ? 'offline' : 'error',
      canContinue: true,
      canRetry: true,
      message: offline
        ? (downloading ? 'The download was interrupted.' : "Couldn't check for updates — you appear to be offline.")
        : verify ? 'The downloaded update failed verification and was discarded.'
          : downloading ? "The update couldn't be downloaded." : "Couldn't check for updates.",
      detail: offline
        ? (downloading ? 'Check your connection and try again, or keep using the installed version for now.' : 'You can keep learning with the installed version; everything works offline. CODERA will check again next time it starts.')
        : `Your installed version still works. (${raw.slice(0, 160)})`,
    });
  }

  private set(patch: Partial<UpdateStatus>) {
    this.status = { ...this.status, ...patch };
    for (const l of this.listeners) l(this.status);
  }
  private open() {
    if (this.opened) return;
    this.opened = true;
    for (const r of this.openResolvers) r();
    this.openResolvers = [];
  }
  private armStall() {
    this.clearStall();
    this.stallTimer = setTimeout(() => this.fail(new Error('ETIMEDOUT: the download stalled')), STALL_TIMEOUT_MS);
  }
  private clearStall() { if (this.stallTimer) clearTimeout(this.stallTimer); this.stallTimer = null; }
  private clearCheckTimer() { if (this.checkTimer) clearTimeout(this.checkTimer); this.checkTimer = null; }
  private readAttempt(): Attempt | null { try { return JSON.parse(fs.readFileSync(this.attemptFile, 'utf8')); } catch { return null; } }
  private writeAttempt(a: Attempt) { fs.writeFileSync(this.attemptFile, JSON.stringify(a)); }
  private clearAttempt() { fs.rmSync(this.attemptFile, { force: true }); }
}

function totalSize(info: UpdateInfo) {
  return info.files?.reduce((a, f) => a + (f.size ?? 0), 0) || undefined;
}

function notesToText(notes: UpdateInfo['releaseNotes']): string | undefined {
  if (!notes) return undefined;
  const raw = typeof notes === 'string' ? notes : notes.map(n => n.note ?? '').join('\n\n');
  return raw.trim() || undefined;
}
