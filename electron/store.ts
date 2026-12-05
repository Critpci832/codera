// Local, automatic persistence of progress, code and preferences.
// Writes are debounced and atomic (temp file + rename) with a rolling backup.
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_STATE, type AppState } from '../src/shared/types';

export class StateStore {
  private state: AppState;
  private timer: NodeJS.Timeout | null = null;
  private file: string;
  constructor(dir: string) {
    fs.mkdirSync(dir, { recursive: true });
    this.file = path.join(dir, 'codera-progress.json');
    this.state = this.read();
  }
  private read(): AppState {
    for (const f of [this.file, this.file + '.bak']) {
      try {
        const raw = JSON.parse(fs.readFileSync(f, 'utf8'));
        return merge(raw);
      } catch { /* try backup */ }
    }
    return structuredClone(DEFAULT_STATE);
  }
  get(): AppState { return this.state; }
  set(next: AppState) {
    this.state = merge(next);
    this.schedule();
  }
  private schedule() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), 400);
  }
  flush() {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.state));
    if (fs.existsSync(this.file)) { try { fs.copyFileSync(this.file, this.file + '.bak'); } catch { /* ignore */ } }
    fs.renameSync(tmp, this.file);
  }
}

export function merge(raw: any): AppState {
  const d = structuredClone(DEFAULT_STATE);
  return {
    ...d, ...raw,
    profile: { ...d.profile, ...(raw?.profile ?? {}) },
    settings: { ...d.settings, ...(raw?.settings ?? {}) },
    courses: raw?.courses ?? {},
    activity: raw?.activity ?? {},
    achievements: raw?.achievements ?? {},
    playground: raw?.playground ?? {},
    certificates: raw?.certificates ?? {},
    xp: typeof raw?.xp === 'number' ? raw.xp : undefined,
    review: { ...d.review, ...(raw?.review ?? {}), cards: raw?.review?.cards ?? {} },
    version: 1,
  };
}
