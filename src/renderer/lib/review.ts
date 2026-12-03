// Review mode: spaced-repetition questions drawn from lessons the learner has completed.
// Sources: each lesson's quiz questions, its key terms ("what does X mean?") and its
// common mistakes ("what's the fix?"). Cards move up a box when answered correctly
// (shown again after longer and longer gaps) and back to box 1 when missed.
import type { AppState, Course, CourseProgress, ReviewCard, ReviewState } from '../../shared/types';
import { today } from './progress';

export interface ReviewQ {
  key: string;
  courseId: string;
  lessonId: string;
  lessonTitle: string;
  language: string;
  source: 'quiz' | 'term' | 'mistake';
  q: string;
  code?: string;
  choices: string[];
  answer: number;
  explain: string;
}

/** Days until a card is shown again, by box (index = box). */
export const INTERVALS = [0, 1, 3, 7, 14, 30];
export const MASTERED_BOX = 4;

const addDays = (iso: string, n: number) => {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d + n);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
};

function shuffle<T>(a: T[], rnd = Math.random): T[] {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; }
  return b;
}

/** Picks `n` distractors from `pool`, never the correct answer and never duplicates. */
function distractors(correct: string, pool: string[], n: number) {
  const seen = new Set([correct.trim().toLowerCase()]);
  const out: string[] = [];
  for (const p of shuffle(pool)) {
    const k = p.trim().toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k); out.push(p);
    if (out.length === n) break;
  }
  return out;
}

/** Every review question available from the completed lessons of one course. */
export function poolForCourse(course: Course, cp: CourseProgress | undefined): ReviewQ[] {
  if (!cp) return [];
  const lessons = course.modules.flatMap(m => m.lessons);
  const allMeanings = lessons.flatMap(l => l.terms ?? []).map(t => t.meaning);
  const allFixes = lessons.flatMap(l => l.mistakes ?? []).map(m => m.fix);
  const out: ReviewQ[] = [];
  for (const l of lessons) {
    if (cp.lessons[l.id]?.status !== 'completed') continue;
    const base = { courseId: course.id, lessonId: l.id, lessonTitle: l.title, language: course.language };
    (l.quiz ?? []).forEach((q, i) => out.push({ ...base, key: `${course.id}:${l.id}:q${i}`, source: 'quiz', q: q.q, code: q.code, choices: q.choices, answer: q.answer, explain: q.explain }));
    (l.terms ?? []).forEach((t, i) => {
      const wrong = distractors(t.meaning, allMeanings, 3);
      if (wrong.length < 2) return;
      out.push({ ...base, key: `${course.id}:${l.id}:t${i}`, source: 'term', q: `What does **${t.term}** mean?`, choices: [t.meaning, ...wrong], answer: 0, explain: `**${t.term}**: ${t.meaning}` });
    });
    (l.mistakes ?? []).forEach((m, i) => {
      const wrong = distractors(m.fix, allFixes, 3);
      if (wrong.length < 2) return;
      out.push({ ...base, key: `${course.id}:${l.id}:m${i}`, source: 'mistake', q: `A common mistake: ${m.mistake}\n\nWhat’s the fix?`, choices: [m.fix, ...wrong], answer: 0, explain: m.fix });
    });
  }
  return out;
}

export interface Session { questions: ReviewQ[] }

/** Due cards first (oldest first), then new cards, then the weakest of the rest. Choices are shuffled. */
export function pickSession(pool: ReviewQ[], review: ReviewState, n: number, day = today()): ReviewQ[] {
  const due = pool.filter(q => review.cards[q.key] && review.cards[q.key].due <= day)
    .sort((a, b) => review.cards[a.key].due.localeCompare(review.cards[b.key].due) || review.cards[a.key].box - review.cards[b.key].box);
  const fresh = shuffle(pool.filter(q => !review.cards[q.key]));
  const rest = pool.filter(q => review.cards[q.key] && review.cards[q.key].due > day)
    .sort((a, b) => review.cards[a.key].box - review.cards[b.key].box || review.cards[a.key].due.localeCompare(review.cards[b.key].due));
  const picked = [...due, ...fresh, ...rest].slice(0, n);
  return shuffle(picked).map(q => {
    const order = shuffle(q.choices.map((_, i) => i));
    return { ...q, choices: order.map(i => q.choices[i]), answer: order.indexOf(q.answer) };
  });
}

export function schedule(card: ReviewCard | undefined, correct: boolean, day = today()): ReviewCard {
  const box = correct ? Math.min(INTERVALS.length - 1, (card?.box ?? 0) + 1) : 1;
  return {
    box,
    due: addDays(day, correct ? INTERVALS[box] : 0),
    seen: (card?.seen ?? 0) + 1,
    correct: (card?.correct ?? 0) + (correct ? 1 : 0),
    last: day,
  };
}

export function reviewSummary(pool: ReviewQ[], review: ReviewState, day = today()) {
  let due = 0, fresh = 0, mastered = 0, learning = 0;
  for (const q of pool) {
    const c = review.cards[q.key];
    if (!c) fresh++;
    else {
      if (c.due <= day) due++;
      if (c.box >= MASTERED_BOX) mastered++; else learning++;
    }
  }
  return { total: pool.length, due, fresh, mastered, learning };
}

/** Records one finished session: card schedules, totals, and one learning task for today's goal. */
export function applySession(s: AppState, results: { key: string; correct: boolean }[]): AppState {
  const day = today();
  const cards = { ...s.review.cards };
  for (const r of results) cards[r.key] = schedule(cards[r.key], r.correct, day);
  const correct = results.filter(r => r.correct).length;
  return {
    ...s,
    review: { ...s.review, cards, sessions: s.review.sessions + 1, answered: s.review.answered + results.length, correct: s.review.correct + correct, lastSession: new Date().toISOString() },
    activity: { ...s.activity, [day]: (s.activity[day] || 0) + 1 },
  };
}
