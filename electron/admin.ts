// Admin dashboard client. All checks happen on the licence server: the app holds no admin
// password or list of admins, only a short-lived session token in memory after sign-in.
import { net, shell } from 'electron';
import crypto from 'node:crypto';
import { LICENSE_SERVER } from './license';
import type { AppState } from '../src/shared/types';

let token: string | null = null;
let who: string | null = null;

async function call(route: string, body: unknown = {}, timeoutMs = 15000): Promise<any> {
  try {
    const res = await net.fetch(LICENSE_SERVER + route, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const data = await res.json().catch(() => null);
    if (data?.code === 'unauthorized') { token = null; who = null; }
    return data ?? { ok: false, message: `Server error (${res.status}).` };
  } catch {
    return { ok: false, code: 'network', message: 'Couldn’t reach the CODERA server. Check your internet connection.' };
  }
}

export const admin = {
  status: () => ({ signedIn: !!token, who }),
  async login(user: string, password: string) {
    const r = await call('/admin/login', { user: String(user).slice(0, 100), password: String(password).slice(0, 200) });
    if (r.ok) { token = r.token; who = r.who; }
    return { ok: !!r.ok, message: r.message, who: r.who };
  },
  /** Opens Discord in the browser and waits (up to 3 minutes) for the sign-in to finish. */
  async discord(isCancelled: () => boolean) {
    const state = crypto.randomBytes(32).toString('hex');
    await shell.openExternal(`${LICENSE_SERVER}/admin/discord/start?state=${state}`);
    const until = Date.now() + 180000;
    while (Date.now() < until && !isCancelled()) {
      await new Promise(r => setTimeout(r, 2500));
      const r = await call('/admin/discord/poll', { state });
      if (r.ok) { token = r.token; who = r.who; return { ok: true, who }; }
      if (r.code && !['pending', 'network', 'rate_limited'].includes(r.code)) return { ok: false, message: r.message };
    }
    return { ok: false, message: isCancelled() ? 'Cancelled.' : 'Discord sign-in timed out. Try again.' };
  },
  async logout() { if (token) await call('/admin/logout'); token = null; who = null; return { ok: true }; },
  users: () => call('/admin/users'),
  user: (purchase: string) => call('/admin/user', { purchase }),
  action: (purchase: string, action: string, reason?: string, days?: number) => call('/admin/action', { purchase, action, reason, days }),
  giftCreate: (name: string, days: number) => call('/admin/gift/create', { name, days }),
  ratings: () => call('/admin/ratings'),
};

/** The progress summary that is shared: what was completed and when, never the code someone wrote. */
export function progressSnapshot(s: AppState, version: string, platform: string) {
  const since = Date.now() - 180 * 86400000;
  return {
    v: 1, version, platform,
    name: s.profile.name || '', experience: s.profile.experience, goals: s.profile.goals ?? [],
    courses: Object.fromEntries(Object.entries(s.courses).map(([id, c]) => {
      const lessons = Object.entries(c.lessons);
      return [id, {
        startedAt: c.startedAt, lastLessonId: c.lastLessonId,
        // [lessonId, completedAt, attempts, hintsUsed, solutionViewed]
        done: lessons.filter(([, l]) => l.status === 'completed').map(([lid, l]) => [lid, l.completedAt ?? '', l.attempts ?? 0, l.hintsUsed ?? 0, l.solutionViewed ? 1 : 0]),
        started: lessons.filter(([, l]) => l.status === 'started').map(([lid]) => lid),
        scores: Object.fromEntries(lessons.filter(([, l]) => typeof l.score === 'number').map(([lid, l]) => [lid, l.score])),
      }];
    })),
    activity: Object.fromEntries(Object.entries(s.activity).filter(([d]) => Date.parse(d) >= since)),
    achievements: s.achievements,
    certificates: Object.fromEntries(Object.entries(s.certificates ?? {}).map(([k, c]) => [k, { id: c.id, issuedAt: c.issuedAt, name: c.name }])),
    review: { sessions: s.review?.sessions ?? 0, answered: s.review?.answered ?? 0, correct: s.review?.correct ?? 0, mastered: Object.values(s.review?.cards ?? {}).filter(c => c.box >= 4).length },
    settings: { theme: s.settings.theme, dailyGoal: s.settings.dailyGoal },
    xp: s.xp,
  };
}
