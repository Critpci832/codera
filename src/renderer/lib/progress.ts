import type { AppState, Catalog, CourseProgress, CourseSummary } from '../../shared/types';

export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
export function dayKey(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function completedCount(cp?: CourseProgress) {
  return cp ? Object.values(cp.lessons).filter(l => l.status === 'completed').length : 0;
}

export function courseStats(c: CourseSummary, cp?: CourseProgress) {
  const done = completedCount(cp);
  return { done, total: c.lessonCount, pct: c.lessonCount ? done / c.lessonCount : 0 };
}

export function allLessonIds(c: CourseSummary) { return c.modules.flatMap(m => m.lessonIds); }

/** The next lesson to study: first incomplete lesson after the last one opened, otherwise the first incomplete. */
export function nextLesson(c: CourseSummary, cp?: CourseProgress, startAt?: string): string | null {
  const ids = allLessonIds(c);
  const done = (id: string) => cp?.lessons[id]?.status === 'completed';
  if (!cp || !Object.keys(cp.lessons).length) return startAt && ids.includes(startAt) ? startAt : ids[0] ?? null;
  const last = cp.lastLessonId ? ids.indexOf(cp.lastLessonId) : -1;
  if (last >= 0 && !done(ids[last])) return ids[last];
  for (let i = Math.max(0, last); i < ids.length; i++) if (!done(ids[i])) return ids[i];
  return ids.find(id => !done(id)) ?? null;
}

export function streak(activity: Record<string, number>): number {
  let n = 0;
  const d = new Date();
  if (!activity[dayKey(d)]) d.setDate(d.getDate() - 1); // today not done yet doesn't break the streak
  while (activity[dayKey(d)]) { n++; d.setDate(d.getDate() - 1); }
  return n;
}

export interface AchievementDef { id: string; title: string; desc: string; test: (s: AppState, cat: Catalog) => boolean }
const totalDone = (s: AppState) => Object.values(s.courses).reduce((a, c) => a + completedCount(c), 0);
const kindDone = (s: AppState, cat: Catalog, kinds: string[], kindOf: (courseId: string, lessonId: string) => string | undefined) =>
  Object.entries(s.courses).reduce((a, [cid, c]) => a + Object.entries(c.lessons).filter(([lid, l]) => l.status === 'completed' && kinds.includes(kindOf(cid, lid) || '')).length, 0);

export let lessonKindLookup: (courseId: string, lessonId: string) => string | undefined = () => undefined;
export function setKindLookup(f: typeof lessonKindLookup) { lessonKindLookup = f; }

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: 'first-step', title: 'First step', desc: 'Complete your first lesson.', test: s => totalDone(s) >= 1 },
  { id: 'five', title: 'Warming up', desc: 'Complete 5 learning tasks.', test: s => totalDone(s) >= 5 },
  { id: 'twenty-five', title: 'Committed', desc: 'Complete 25 learning tasks.', test: s => totalDone(s) >= 25 },
  { id: 'hundred', title: 'Centurion', desc: 'Complete 100 learning tasks.', test: s => totalDone(s) >= 100 },
  { id: 'debugger', title: 'Bug hunter', desc: 'Fix 3 broken programs in debugging exercises.', test: (s, c) => kindDone(s, c, ['debug'], lessonKindLookup) >= 3 },
  { id: 'builder', title: 'Builder', desc: 'Finish your first project.', test: (s, c) => kindDone(s, c, ['project'], lessonKindLookup) >= 1 },
  { id: 'assessed', title: 'Proven', desc: 'Pass an assessment.', test: (s, c) => kindDone(s, c, ['assessment'], lessonKindLookup) >= 1 },
  { id: 'independent', title: 'Independent', desc: 'Solve 10 exercises without using a hint.', test: s => Object.values(s.courses).reduce((a, c) => a + Object.values(c.lessons).filter(l => l.status === 'completed' && l.hintsUsed === 0 && !l.solutionViewed && l.attempts > 0).length, 0) >= 10 },
  { id: 'streak-3', title: 'On a roll', desc: 'Study 3 days in a row.', test: s => streak(s.activity) >= 3 },
  { id: 'streak-7', title: 'Habit formed', desc: 'Study 7 days in a row.', test: s => streak(s.activity) >= 7 },
  { id: 'goal', title: 'Goal getter', desc: 'Reach your daily goal.', test: s => s.settings.dailyGoal > 0 && (s.activity[today()] || 0) >= s.settings.dailyGoal },
  { id: 'polyglot', title: 'Polyglot', desc: 'Complete lessons in 2 different courses.', test: s => Object.values(s.courses).filter(c => completedCount(c) > 0).length >= 2 },
  { id: 'module', title: 'Module master', desc: 'Complete every lesson in a module.', test: (s, cat) => cat.courses.some(c => c.modules.some(m => m.lessonIds.every(id => s.courses[c.id]?.lessons[id]?.status === 'completed'))) },
  { id: 'graduate', title: 'Graduate', desc: 'Complete an entire course.', test: (s, cat) => cat.courses.some(c => completedCount(s.courses[c.id]) >= c.lessonCount) },
  { id: 'certified', title: 'Certified', desc: 'Earn your first course certificate.', test: s => Object.keys(s.certificates ?? {}).length >= 1 },
  { id: 'reviewer', title: 'Sharp memory', desc: 'Finish 5 review sessions.', test: s => (s.review?.sessions ?? 0) >= 5 },
  { id: 'recall', title: 'Total recall', desc: 'Master 25 review questions.', test: s => Object.values(s.review?.cards ?? {}).filter(c => c.box >= 4).length >= 25 },
];

export function newAchievements(s: AppState, cat: Catalog): string[] {
  return ACHIEVEMENTS.filter(a => !s.achievements[a.id] && a.test(s, cat)).map(a => a.id);
}
