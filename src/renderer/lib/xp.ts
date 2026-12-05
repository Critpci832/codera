// XP and levels, worked out from progress (nothing extra is stored, so it can't drift).
import type { AppState } from '../../shared/types';
import { lessonKindLookup } from './progress';

export const XP_BY_KIND: Record<string, number> = {
  lesson: 10, predict: 10, quiz: 15, complete: 15, debug: 20, review: 20, challenge: 40, project: 50, assessment: 100,
};
export const XP_REVIEW_CORRECT = 2;
export const XP_ACHIEVEMENT = 25;
export const XP_CERTIFICATE = 250;

export const xpForKind = (kind?: string) => XP_BY_KIND[kind ?? 'lesson'] ?? 10;

export function totalXp(s: AppState): number {
  let xp = 0;
  for (const [cid, c] of Object.entries(s.courses)) {
    for (const [lid, l] of Object.entries(c.lessons)) if (l.status === 'completed') xp += xpForKind(lessonKindLookup(cid, lid));
  }
  xp += (s.review?.correct ?? 0) * XP_REVIEW_CORRECT;
  xp += Object.keys(s.achievements ?? {}).length * XP_ACHIEVEMENT;
  xp += Object.keys(s.certificates ?? {}).length * XP_CERTIFICATE;
  return xp;
}

/** XP needed to reach a level: 0, 100, 300, 600, 1000, … (each level needs 100 more than the last). */
export const levelStart = (level: number) => 50 * level * (level - 1);

export function levelOf(xp: number) {
  let level = 1;
  while (levelStart(level + 1) <= xp) level++;
  const from = levelStart(level), to = levelStart(level + 1);
  return { level, xp, into: xp - from, need: to - from, pct: (xp - from) / (to - from), title: levelTitle(level) };
}

export function levelTitle(level: number) {
  return level >= 20 ? 'Legend' : level >= 15 ? 'Architect' : level >= 11 ? 'Engineer' : level >= 8 ? 'Builder' : level >= 5 ? 'Coder' : level >= 3 ? 'Apprentice' : 'Newcomer';
}
