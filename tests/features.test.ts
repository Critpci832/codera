import { describe, it, expect } from 'vitest';
import { poolForCourse, pickSession, schedule, applySession, reviewSummary } from '../src/renderer/lib/review';
import { buildExplanation, excerpt, keyLineOf } from '../src/renderer/lib/explain';
import { issueCertificates, certificateSvg, certData } from '../src/renderer/lib/certificate';
import { DEFAULT_STATE, type Course, type Catalog, type AppState } from '../src/shared/types';

const course: Course = {
  id: 'py', language: 'python', title: 'Python <Basics> & More', description: '', outcomes: [],
  modules: [{ id: 'm1', title: 'M1', level: 'beginner', summary: '', lessons: [
    { id: 'a', kind: 'lesson', title: 'A', objective: '', terms: [{ term: 'variable', meaning: 'a named value' }, { term: 'loop', meaning: 'repeats code' }, { term: 'string', meaning: 'text' }],
      mistakes: [{ mistake: 'forgetting quotes', fix: 'add quotes' }, { mistake: 'x', fix: 'y' }, { mistake: 'p', fix: 'q' }] },
    { id: 'b', kind: 'quiz', title: 'B', objective: '', quiz: [{ q: 'What is 1+1?', choices: ['1', '2', '3'], answer: 1, explain: 'two' }] },
    { id: 'c', kind: 'quiz', title: 'C', objective: '', quiz: [{ q: 'Not done', choices: ['a', 'b'], answer: 0, explain: '' }] },
  ] }],
};
const done = (ids: string[]): AppState => ({ ...structuredClone(DEFAULT_STATE), courses: { py: { startedAt: '2026-01-01', lessons: Object.fromEntries(ids.map(id => [id, { status: 'completed', attempts: 1, hintsUsed: 0, completedAt: `2026-02-0${ids.indexOf(id) + 1}T10:00:00Z` }])) } } });

describe('review mode', () => {
  it('only uses completed lessons, and every question has exactly one right answer', () => {
    const pool = poolForCourse(course, done(['a', 'b']).courses.py);
    expect(pool.some(q => q.lessonId === 'c')).toBe(false);
    expect(pool.filter(q => q.source === 'term')).toHaveLength(3);
    expect(pool.filter(q => q.source === 'quiz')).toHaveLength(1);
    for (const q of pool) expect(q.choices.filter(c => c === q.choices[q.answer])).toHaveLength(1);
  });
  it('shuffles choices but keeps the answer pointing at the right one', () => {
    const pool = poolForCourse(course, done(['a', 'b']).courses.py);
    for (let i = 0; i < 20; i++) for (const q of pickSession(pool, DEFAULT_STATE.review, 10)) {
      const orig = pool.find(p => p.key === q.key)!;
      expect(q.choices[q.answer]).toBe(orig.choices[orig.answer]);
    }
  });
  it('moves cards up a box when right and back to 1 when wrong', () => {
    const a = schedule(undefined, true, '2026-03-01');
    expect(a).toMatchObject({ box: 1, due: '2026-03-02' });
    const b = schedule(a, true, '2026-03-02');
    expect(b).toMatchObject({ box: 2, due: '2026-03-05' });
    expect(schedule(b, false, '2026-03-05')).toMatchObject({ box: 1, due: '2026-03-05' });
  });
  it('puts due cards first and counts the session toward today', () => {
    const s = done(['a', 'b']);
    const pool = poolForCourse(course, s.courses.py);
    const key = pool[0].key;
    s.review.cards[key] = { box: 2, due: '2000-01-01', seen: 1, correct: 1 };
    expect(pickSession(pool, s.review, 1)[0].key).toBe(key);
    const next = applySession(s, [{ key, correct: true }]);
    expect(next.review.sessions).toBe(1);
    expect(Object.values(next.activity)[0]).toBe(1);
    expect(reviewSummary(pool, next.review).fresh).toBe(pool.length - 1);
  });
});

describe('explain my error', () => {
  it('finds the line in raw output when the runner gave none', () => {
    const ex = buildExplanation(null, 'main.c:3:5: error: expected expression', { 'main.c': 'int main(){\n  int x\n  return x;\n}' }, true);
    expect(ex.line).toBe(3);
    expect(ex.kind).toBe('compile');
    expect(excerpt({ 'main.c': 'a\nb\nc\nd' }, 'main.c', 3)!.lines.find(l => l.hit)!.text).toBe('c');
  });
  it('picks a checklist that matches the error', () => {
    const ex = buildExplanation({ title: 'Unknown name', explanation: 'x' }, '', undefined);
    expect(ex.steps[0]).toMatch(/spelling/);
  });
  it('picks the key line of a traceback', () => {
    expect(keyLineOf('Traceback (most recent call last):\n  File "main.py", line 2\nNameError: name \'x\' is not defined')).toBe("NameError: name 'x' is not defined");
  });
});

describe('certificates', () => {
  const cat: Catalog = { languages: [{ id: 'python', name: 'Python', status: 'full', runtime: 'python', editor: 'python', color: '#3572A5', abbr: 'Py', tagline: '', description: '', goodFor: [] }],
    courses: [{ id: 'py', language: 'python', title: course.title, description: '', outcomes: [], moduleCount: 1, lessonCount: 3, projectCount: 1, minutes: 120, modules: [{ id: 'm1', title: 'M1', level: 'beginner', lessonIds: ['a', 'b', 'c'] }] }] };
  it('issues one only when every lesson is complete, dated at the last lesson', () => {
    expect(issueCertificates(done(['a', 'b']), cat).issued).toEqual([]);
    const r = issueCertificates({ ...done(['a', 'b', 'c']), profile: { onboarded: true, name: 'Ada' } }, cat);
    expect(r.issued).toEqual(['py']);
    expect(r.state.certificates.py).toMatchObject({ name: 'Ada', issuedAt: '2026-02-03T10:00:00Z' });
    expect(r.state.certificates.py.id).toMatch(/^CDR-[0-9A-F]{4}-[0-9A-F]{4}$/);
    expect(issueCertificates(r.state, cat).issued).toEqual([]);
  });
  it('escapes names and titles in the SVG', () => {
    const r = issueCertificates({ ...done(['a', 'b', 'c']), profile: { onboarded: true, name: '<script>' } }, cat);
    const svg = certificateSvg(certData(r.state.certificates.py, cat.courses[0], cat.languages[0]));
    expect(svg).not.toContain('<script>');
    expect(svg).toContain('&lt;script&gt;');
    expect(svg).toContain('Python &lt;Basics&gt; &amp; More');
  });
});
