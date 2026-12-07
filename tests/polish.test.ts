import { describe, it, expect } from 'vitest';
import { placementStart, placementInfo, nextLesson } from '../src/renderer/lib/progress';
import { isCheckShortcut } from '../src/renderer/lib/keys';
import type { CourseSummary, CourseProgress } from '../src/shared/types';

const course = {
  id: 'python', language: 'python', title: 'Python', lessonCount: 6,
  modules: [
    { id: 'm1', title: 'Basics', level: 'beginner', lessonIds: ['a', 'b'] },
    { id: 'm2', title: 'More', level: 'beginner', lessonIds: ['c', 'd'] },
    { id: 'm3', title: 'Functions', level: 'intermediate', lessonIds: ['e', 'f'] },
  ],
} as unknown as CourseSummary;

describe('placement', () => {
  it('starts beginners and unknown experience at lesson 1', () => {
    expect(placementStart(course, 'beginner')).toBe('a');
    expect(placementStart(course, undefined)).toBe('a');
  });
  it('starts some-experience at module 2 and experienced at the first intermediate module', () => {
    expect(placementStart(course, 'some')).toBe('c');
    expect(placementStart(course, 'experienced')).toBe('e');
  });
  it('explains a skip-ahead and offers lesson 1 while nothing is done', () => {
    const info = placementInfo(course, undefined, { recommendedCourse: 'python', recommendedLesson: 'e', experience: 'experienced' });
    expect(info).toMatchObject({ lessonNo: 5, firstId: 'a' });
    expect(info!.why).toMatch(/another language/);
  });
  it('says nothing for beginners', () => {
    expect(placementInfo(course, undefined, { recommendedCourse: 'python', recommendedLesson: 'a', experience: 'beginner' })).toBeNull();
  });
  it('never moves a returning learner: once they open lesson 1, Continue follows them', () => {
    const cp = { lastLessonId: 'a', lessons: { a: { status: 'started', attempts: 0, hintsUsed: 0 } } } as unknown as CourseProgress;
    expect(nextLesson(course, cp, 'e')).toBe('a');
    expect(placementInfo(course, cp, { recommendedCourse: 'python', recommendedLesson: 'e', experience: 'experienced' })).toBeNull();
  });
  it('drops the note once any lesson is complete', () => {
    const cp = { lastLessonId: 'e', lessons: { e: { status: 'completed', attempts: 1, hintsUsed: 0 } } } as unknown as CourseProgress;
    expect(placementInfo(course, cp, { recommendedCourse: 'python', recommendedLesson: 'e', experience: 'experienced' })).toBeNull();
  });
});

describe('check shortcut', () => {
  const k = (o: Partial<KeyboardEvent>) => ({ ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, key: '', code: '', ...o });
  it('matches Ctrl+Shift+Enter, Cmd+Shift+Enter and number-pad Enter', () => {
    expect(isCheckShortcut(k({ ctrlKey: true, shiftKey: true, key: 'Enter', code: 'Enter' }))).toBe(true);
    expect(isCheckShortcut(k({ metaKey: true, shiftKey: true, key: 'Enter', code: 'Enter' }))).toBe(true);
    expect(isCheckShortcut(k({ ctrlKey: true, shiftKey: true, key: 'Enter', code: 'NumpadEnter' }))).toBe(true);
  });
  it('does not fire for Run (Ctrl+Enter) or with Alt', () => {
    expect(isCheckShortcut(k({ ctrlKey: true, key: 'Enter', code: 'Enter' }))).toBe(false);
    expect(isCheckShortcut(k({ ctrlKey: true, shiftKey: true, altKey: true, key: 'Enter', code: 'Enter' }))).toBe(false);
  });
});
