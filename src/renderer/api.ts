import type { AppState, Catalog, CheckReport, CheckRequest, Course, RunExit, RunRequest, RuntimeProgress, RuntimeStatus } from '../shared/types';

export type UpdatePhase = 'checking' | 'up-to-date' | 'downloading' | 'verifying' | 'installing' | 'restarting' | 'offline' | 'error' | 'skipped' | 'just-updated';
export interface UpdateStatus {
  phase: UpdatePhase; currentVersion: string; newVersion?: string; releaseNotes?: string; releaseDate?: string;
  transferred?: number; total?: number; bytesPerSecond?: number; message?: string; detail?: string;
  canContinue: boolean; canRetry: boolean; updatedFrom?: string; open?: boolean;
}

export type LicenseCode = 'not_found' | 'refunded' | 'revoked' | 'banned' | 'in_use' | 'move_limit' | 'offline_too_long' | 'bad_request' | 'rate_limited' | 'stripe_error' | 'network';
export interface LicenseStatus { licensed: boolean; email?: string; revoked?: { code: LicenseCode; message: string } }
export interface VerifyResult { ok: boolean; code?: LicenseCode; message?: string; email?: string }

export interface WindowState { maximized: boolean; focused: boolean; fullscreen: boolean }
export interface CoderaApi {
  platform: string;
  licenseStatus(): Promise<LicenseStatus>;
  verifyLicense(query: string): Promise<VerifyResult>;
  licenseInfo(): Promise<{ email: string; verifiedAt: string } | null>;
  deactivateLicense(): Promise<VerifyResult>;
  buyLicense(): Promise<void>;
  windowControl(action: 'minimize' | 'maximize' | 'close'): void;
  windowState(): Promise<WindowState>;
  onWindowState(cb: (s: WindowState) => void): () => void;
  updateStatus(): Promise<UpdateStatus>;
  onUpdateStatus(cb: (s: UpdateStatus) => void): () => void;
  retryUpdate(): void;
  continueWithoutUpdate(): void;
  catalog(): Promise<Catalog>;
  course(id: string): Promise<Course>;
  getState(): Promise<AppState>;
  setState(s: AppState): void;
  info(): Promise<{ version: string; platform: string; arch: string; userData: string; contentDir: string; electron: string }>;
  openDataFolder(): Promise<void>;
  openExternal(url: string): Promise<void>;
  setTheme(t: string): void;
  run(req: RunRequest): Promise<{ ok: boolean; runtimeMissing?: string; error?: string }>;
  stdin(runId: string, data: string): void;
  eof(runId: string): void;
  stop(runId: string): void;
  onRunData(cb: (p: { runId: string; stream: 'stdout' | 'stderr' | 'system'; data: string }) => void): () => void;
  onRunExit(cb: (p: RunExit) => void): () => void;
  check(req: CheckRequest): Promise<{ ok: boolean; report?: CheckReport; runtimeMissing?: string; error?: string }>;
  runtimeStatus(): Promise<RuntimeStatus[]>;
  installRuntime(id: string): Promise<{ ok: boolean; error?: string }>;
  cancelRuntime(id: string): void;
  removeRuntime(id: string): Promise<RuntimeStatus[]>;
  onRuntimeProgress(cb: (p: RuntimeProgress) => void): () => void;
  exportCourse(p: { courseTitle: string; files: Record<string, string> }): Promise<{ ok: boolean; path?: string }>;
  exportCertificate(p: { svg: string; format: 'pdf' | 'png'; fileName: string }): Promise<{ ok: boolean; path?: string }>;
  exportState(): Promise<{ ok: boolean; path?: string }>;
  adminStatus(): Promise<{ signedIn: boolean; who: string | null }>;
  adminLogin(user: string, password: string): Promise<{ ok: boolean; message?: string; who?: string }>;
  adminDiscord(): Promise<{ ok: boolean; message?: string; who?: string }>;
  adminDiscordCancel(): void;
  adminLogout(): Promise<{ ok: boolean }>;
  adminUsers(): Promise<any>;
  adminUser(id: string): Promise<any>;
  adminAction(id: string, action: string, reason?: string, days?: number): Promise<any>;
  adminGiftCreate(name: string, days: number): Promise<any>;
  adminRatings(): Promise<any>;
  setPresence(p: { enabled: boolean; details?: string; state?: string; smallImage?: string; smallText?: string }): void;
  rateLesson(p: { course: string; lesson: string; rating: 1 | -1 | 0; comment?: string }): Promise<{ ok: boolean; message?: string }>;
  importState(): Promise<{ ok: boolean; state?: AppState; error?: string }>;
}

declare global { interface Window { codera: CoderaApi } }
export const api = (): CoderaApi => window.codera;
