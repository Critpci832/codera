import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import type { AppState, Catalog, Course, Language, LessonProgress } from '../../shared/types';
import { ACHIEVEMENTS, newAchievements, setKindLookup, today } from './progress';
import { issueCertificates } from './certificate';
import { levelOf, totalXp } from './xp';

export type Route =
  | { name: 'home' } | { name: 'catalog' } | { name: 'progress' } | { name: 'settings' }
  | { name: 'course'; courseId: string }
  | { name: 'language'; langId: string }
  | { name: 'lesson'; courseId: string; lessonId: string }
  | { name: 'playground'; language?: string }
  | { name: 'review'; courseId?: string }
  | { name: 'certificates'; courseId?: string }
  | { name: 'admin' };

interface Toast { id: number; title: string; body?: string; kind?: 'achievement' | 'info' | 'success' }

interface Ctx {
  state: AppState;
  catalog: Catalog;
  update: (fn: (s: AppState) => AppState) => void;
  route: Route;
  go: (r: Route) => void;
  back: () => void;
  getCourse: (id: string) => Promise<Course>;
  language: (id: string) => Language | undefined;
  lessonProgress: (courseId: string, lessonId: string) => LessonProgress | undefined;
  patchLesson: (courseId: string, lessonId: string, patch: Partial<LessonProgress>) => void;
  completeLesson: (courseId: string, lessonId: string, patch?: Partial<LessonProgress>) => void;
  toast: (t: Omit<Toast, 'id'>) => void;
  toasts: Toast[];
  level: ReturnType<typeof levelOf>;
  runtimeRequest: { id: string; resolve: (ok: boolean) => void } | null;
  ensureRuntime: (runtimeId: string) => Promise<boolean>;
  closeRuntimeRequest: (ok: boolean) => void;
}

const AppCtx = createContext<Ctx>(null as any);
export const useApp = () => useContext(AppCtx);

export function AppProvider({ initial, catalog, children }: { initial: AppState; catalog: Catalog; children: React.ReactNode }) {
  const [state, setState] = useState(initial);
  const [route, setRoute] = useState<Route>(initial.profile.onboarded ? { name: 'home' } : { name: 'home' });
  const history = useRef<Route[]>([]);
  const courses = useRef(new Map<string, Course>());
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [runtimeRequest, setRuntimeRequest] = useState<Ctx['runtimeRequest']>(null);
  const saveTimer = useRef<number>();
  const stateRef = useRef(state);
  stateRef.current = state;

  // Autosave: every change is persisted shortly after it happens.
  useEffect(() => {
    clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => api().setState(state), 250);
  }, [state]);
  useEffect(() => {
    const flush = () => api().setState(stateRef.current);
    window.addEventListener('beforeunload', flush);
    return () => window.removeEventListener('beforeunload', flush);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = state.settings.theme;
    document.documentElement.dataset.motion = state.settings.reduceMotion ? 'reduce' : 'full';
    api().setTheme(state.settings.theme);
  }, [state.settings.theme, state.settings.reduceMotion]);

  const toast = useCallback((t: Omit<Toast, 'id'>) => {
    const id = Date.now() + Math.random();
    setToasts(ts => [...ts, { ...t, id }]);
    setTimeout(() => setToasts(ts => ts.filter(x => x.id !== id)), 4500);
  }, []);

  const getCourse = useCallback(async (id: string) => {
    let c = courses.current.get(id);
    if (!c) { c = await api().course(id); courses.current.set(id, c); }
    return c;
  }, []);

  useEffect(() => {
    // Lets achievement rules know each lesson's kind (loaded lazily per course).
    setKindLookup((cid, lid) => {
      const c = courses.current.get(cid);
      return c?.modules.flatMap(m => m.lessons).find(l => l.id === lid)?.kind;
    });
    Promise.all(Object.keys(initial.courses).map(id => getCourse(id).catch(() => {}))).then(() => setKindsReady(true));
    // Courses finished before certificates existed get theirs now.
    setState(s => {
      const next = issueCertificates(s, catalog).state;
      const unlocked = newAchievements(next, catalog);
      return unlocked.length ? { ...next, achievements: { ...next.achievements, ...Object.fromEntries(unlocked.map(id => [id, new Date().toISOString()])) } } : next;
    });
  }, []);

  const update = useCallback((fn: (s: AppState) => AppState) => setState(s => fn(s)), []);

  // XP needs every started course's lesson kinds, so it's only trusted once those have loaded.
  const [kindsReady, setKindsReady] = useState(false);
  const level = useMemo(() => levelOf(totalXp(state)), [state, kindsReady]);
  const lastLevel = useRef<number | null>(null);
  useEffect(() => {
    if (!kindsReady) return;
    if (lastLevel.current !== null && level.level > lastLevel.current) {
      toast({ title: `Level up! You’re now level ${level.level}`, body: `${level.title} · ${level.xp.toLocaleString()} XP`, kind: 'achievement' });
    }
    lastLevel.current = level.level;
  }, [level.level, kindsReady]);
  useEffect(() => { if (kindsReady && state.xp !== level.xp) setState(s => ({ ...s, xp: level.xp })); }, [level.xp, kindsReady]);

  const go = useCallback((r: Route) => {
    setRoute(cur => { history.current.push(cur); if (history.current.length > 50) history.current.shift(); return r; });
  }, []);
  const back = useCallback(() => {
    const prev = history.current.pop();
    setRoute(prev ?? { name: 'home' });
  }, []);

  const patchLesson = useCallback((courseId: string, lessonId: string, patch: Partial<LessonProgress>) => {
    setState(s => {
      const cp = s.courses[courseId] ?? { startedAt: new Date().toISOString(), lessons: {} };
      const lp: LessonProgress = cp.lessons[lessonId] ?? { status: 'started', attempts: 0, hintsUsed: 0 };
      return {
        ...s,
        lastCourseId: courseId,
        courses: { ...s.courses, [courseId]: { ...cp, lastLessonId: lessonId, lessons: { ...cp.lessons, [lessonId]: { ...lp, ...patch } } } },
      };
    });
  }, []);

  const completeLesson = useCallback((courseId: string, lessonId: string, patch: Partial<LessonProgress> = {}) => {
    setState(s => {
      const cp = s.courses[courseId] ?? { startedAt: new Date().toISOString(), lessons: {} };
      const lp: LessonProgress = cp.lessons[lessonId] ?? { status: 'started', attempts: 0, hintsUsed: 0 };
      const first = lp.status !== 'completed';
      let next: AppState = {
        ...s,
        lastCourseId: courseId,
        courses: { ...s.courses, [courseId]: { ...cp, lastLessonId: lessonId, lessons: { ...cp.lessons, [lessonId]: { ...lp, ...patch, status: 'completed', completedAt: lp.completedAt ?? new Date().toISOString() } } } },
        activity: first ? { ...s.activity, [today()]: (s.activity[today()] || 0) + 1 } : s.activity,
      };
      const certs = issueCertificates(next, catalog);
      next = certs.state;
      for (const cid of certs.issued) {
        const title = catalog.courses.find(c => c.id === cid)?.title ?? 'the course';
        setTimeout(() => toast({ title: 'Certificate earned!', body: `You completed ${title}. Find your certificate under Certificates.`, kind: 'achievement' }), 400);
      }
      const unlocked = newAchievements(next, catalog);
      if (unlocked.length) {
        const ach = { ...next.achievements };
        for (const id of unlocked) {
          ach[id] = new Date().toISOString();
          const def = ACHIEVEMENTS.find(a => a.id === id)!;
          setTimeout(() => toast({ title: `Achievement unlocked: ${def.title}`, body: def.desc, kind: 'achievement' }), 50);
        }
        next = { ...next, achievements: ach };
      }
      return next;
    });
  }, [catalog, toast]);

  const ensureRuntime = useCallback(async (runtimeId: string) => {
    const status = await api().runtimeStatus();
    const st = status.find(r => r.id === runtimeId);
    if (!st || st.installed) return true;
    return new Promise<boolean>(resolve => setRuntimeRequest({ id: runtimeId, resolve }));
  }, []);
  const closeRuntimeRequest = useCallback((ok: boolean) => {
    setRuntimeRequest(r => { r?.resolve(ok); return null; });
  }, []);

  const value = useMemo<Ctx>(() => ({
    state, catalog, update, route, go, back, getCourse,
    language: (id) => catalog.languages.find(l => l.id === id),
    lessonProgress: (c, l) => state.courses[c]?.lessons[l],
    patchLesson, completeLesson, toast, toasts, runtimeRequest, ensureRuntime, closeRuntimeRequest, level,
  }), [state, catalog, update, route, go, back, getCourse, patchLesson, completeLesson, toast, toasts, runtimeRequest, ensureRuntime, closeRuntimeRequest, level]);

  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}
