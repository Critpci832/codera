// Loads course content (YAML) from the content directory. Content is kept
// separate from application code so lessons can be reviewed and expanded easily.
import fs from 'node:fs';
import path from 'node:path';
import * as yaml from 'js-yaml';
import type { Catalog, Course, CourseSummary, Language } from '../src/shared/types';

/** Reads a content file by its path relative to the content root, e.g. "courses/python/course.yaml". */
export type ContentReader = (rel: string) => string;

/** Content as plain files in a folder (development, tests and the validator). */
export function dirReader(contentDir: string): ContentReader {
  return (rel) => {
    const clean = path.posix.normalize(rel);
    if (clean.startsWith('..') || path.isAbsolute(clean)) throw new Error('Invalid content path');
    return fs.readFileSync(path.join(contentDir, clean), 'utf8');
  };
}

const asReader = (src: string | ContentReader): ContentReader => typeof src === 'string' ? dirReader(src) : src;

export function loadLanguages(src: string | ContentReader): Language[] {
  return yaml.load(asReader(src)('languages.yaml')) as Language[];
}

export function loadCourse(src: string | ContentReader, courseId: string): Course {
  const read = asReader(src);
  const dir = `courses/${courseId}`;
  const meta = yaml.load(read(`${dir}/course.yaml`)) as any;
  const modules = (meta.modules as string[]).map((file) => {
    const m = yaml.load(read(`${dir}/${file}`)) as any;
    return { ...m, lessons: m.lessons ?? [] };
  }).filter((m: any) => m.lessons.length > 0);
  // `setup: "@file:name.sql"` pulls shared sample data from a file in the course folder.
  const resolve = (v: unknown) => (typeof v === 'string' && v.startsWith('@file:')) ? read(`${dir}/${v.slice(6).trim()}`) : v;
  for (const m of modules) for (const l of m.lessons) {
    if (l.exercise?.setup) l.exercise.setup = resolve(l.exercise.setup);
    for (const t of l.tasks ?? []) if (t.setup) t.setup = resolve(t.setup);
    if (l.project?.setup) l.project.setup = resolve(l.project.setup);
  }
  return { id: meta.id, language: meta.language, title: meta.title, description: meta.description, outcomes: meta.outcomes ?? [], modules };
}

export function summarize(c: Course): CourseSummary {
  const lessons = c.modules.flatMap(m => m.lessons);
  return {
    id: c.id, language: c.language, title: c.title, description: c.description, outcomes: c.outcomes,
    moduleCount: c.modules.length,
    lessonCount: lessons.length,
    projectCount: lessons.filter(l => l.kind === 'project').length,
    minutes: lessons.reduce((a, l) => a + (l.minutes ?? 10), 0),
    modules: c.modules.map(m => ({ id: m.id, title: m.title, level: m.level, lessonIds: m.lessons.map(l => l.id) })),
  };
}

export class ContentStore {
  private courses = new Map<string, Course>();
  private catalog: Catalog | null = null;
  private read: ContentReader;
  constructor(src: string | ContentReader) { this.read = asReader(src); }
  getCatalog(): Catalog {
    if (this.catalog) return this.catalog;
    const languages = loadLanguages(this.read);
    const courses: CourseSummary[] = [];
    for (const l of languages) {
      if (!l.courseId || l.status === 'development') continue;
      try {
        const c = summarize(this.getCourse(l.courseId));
        // Never present an empty course as available.
        if (c.lessonCount === 0) throw new Error('course has no lessons');
        c.modules = c.modules.filter(m => m.lessonIds.length > 0);
        c.moduleCount = c.modules.length;
        courses.push(c);
      } catch (e) {
        console.warn(`[content] ${l.id}: ${(e as Error).message} — shown as in development`);
        l.status = 'development';
      }
    }
    this.catalog = { languages, courses };
    return this.catalog;
  }
  getCourse(id: string): Course {
    if (!/^[a-z0-9-]+$/.test(id)) throw new Error('Invalid course id');
    let c = this.courses.get(id);
    if (!c) { c = loadCourse(this.read, id); this.courses.set(id, c); }
    return c;
  }
}
