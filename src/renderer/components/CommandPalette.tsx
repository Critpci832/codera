import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useApp, type Route } from '../lib/store';
import type { Course } from '../../shared/types';
import { LangBadge } from './LangDropdown';
import { courseStats } from '../lib/progress';
import { IconHome, IconGrid, IconCode, IconCards, IconChart, IconAward, IconSettings, IconSearch, IconPlay, IconPalette, IconArrowRight, IconBook } from './Icons';

type Item = {
  id: string;
  group: 'Pages' | 'Courses' | 'Lessons' | 'Actions';
  title: string;
  sub?: string;
  icon: React.ReactNode;
  keywords?: string;
  boost?: number;   // ranks things from your own courses higher
  run: () => void;
};

/** Scores how well `q` matches `text`: all query words must appear; earlier and word-start matches rank higher. */
export function score(q: string, text: string): number {
  const t = text.toLowerCase();
  let total = 0;
  for (const w of q.toLowerCase().split(/\s+/).filter(Boolean)) {
    const i = t.indexOf(w);
    if (i < 0) return -1;
    total += (i === 0 ? 30 : /\W/.test(t[i - 1] ?? ' ') ? 18 : 6) - Math.min(i, 40) / 10;
  }
  return total;
}

export function CommandPalette() {
  const app = useApp();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const [courses, setCourses] = useState<Course[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen(o => !o); }
    };
    const openEvt = () => setOpen(true);
    window.addEventListener('keydown', h);
    window.addEventListener('codera:palette', openEvt);
    return () => { window.removeEventListener('keydown', h); window.removeEventListener('codera:palette', openEvt); };
  }, []);

  useEffect(() => {
    if (!open) return;
    setQ(''); setSel(0);
    setTimeout(() => input.current?.focus(), 20);
    // Lessons from every full course, loaded once (cached by the store).
    Promise.all(app.catalog.courses.map(c => app.getCourse(c.id).catch(() => null))).then(cs => setCourses(cs.filter(Boolean) as Course[]));
  }, [open]);

  const go = (r: Route) => () => { setOpen(false); app.go(r); };
  const items = useMemo<Item[]>(() => {
    const out: Item[] = [
      { id: 'p-home', group: 'Pages', title: 'Home', icon: <IconHome size={16} />, run: go({ name: 'home' }) },
      { id: 'p-cat', group: 'Pages', title: 'Courses', sub: 'Browse all 18 languages', icon: <IconGrid size={16} />, keywords: 'catalog languages', run: go({ name: 'catalog' }) },
      { id: 'p-play', group: 'Pages', title: 'Playground', sub: 'Write and run any code', icon: <IconCode size={16} />, run: go({ name: 'playground' }) },
      { id: 'p-rev', group: 'Pages', title: 'Review', sub: 'Quiz yourself on finished lessons', icon: <IconCards size={16} />, keywords: 'quiz practice', run: go({ name: 'review' }) },
      { id: 'p-prog', group: 'Pages', title: 'Progress', sub: 'XP, streak, achievements', icon: <IconChart size={16} />, keywords: 'stats level xp', run: go({ name: 'progress' }) },
      { id: 'p-cert', group: 'Pages', title: 'Certificates', icon: <IconAward size={16} />, run: go({ name: 'certificates' }) },
      { id: 'p-set', group: 'Pages', title: 'Settings', icon: <IconSettings size={16} />, keywords: 'preferences theme font', run: go({ name: 'settings' }) },
      { id: 'a-theme', group: 'Actions', title: `Switch to ${app.state.settings.theme === 'dark' ? 'light' : 'dark'} theme`, icon: <IconPalette size={16} />, keywords: 'theme dark light mode',
        run: () => { setOpen(false); app.update(s => ({ ...s, settings: { ...s.settings, theme: s.settings.theme === 'dark' ? 'light' : 'dark' } })); } },
      { id: 'a-review', group: 'Actions', title: 'Start a review session', icon: <IconCards size={16} />, run: go({ name: 'review' }) },
    ];
    for (const c of app.catalog.courses) {
      const l = app.language(c.language);
      if (!l) continue;
      const started = !!app.state.courses[c.id];
      // Same numbers as Home and the roadmap, so all three always agree.
      const cs = courseStats(c, app.state.courses[c.id]);
      const status = cs.total > 0 && cs.done >= cs.total ? ' · complete' : started ? ` · ${cs.done} of ${cs.total} done` : '';
      out.push({ id: `c-${c.id}`, group: 'Courses', boost: started ? 10 : 0, title: c.title, sub: `${l.name} · ${c.lessonCount} lessons${status}`, icon: <LangBadge l={l} sm />, keywords: `${l.name} ${l.tagline}`, run: go({ name: 'course', courseId: c.id }) });
      out.push({ id: `pg-${c.id}`, group: 'Actions', title: `Open ${l.name} in the Playground`, icon: <IconPlay size={16} />, keywords: `${l.name} playground run`, run: go({ name: 'playground', language: l.id }) });
    }
    for (const c of courses) {
      const l = app.language(c.language);
      if (!l) continue;
      for (const m of c.modules) for (const les of m.lessons) {
        const done = app.state.courses[c.id]?.lessons[les.id]?.status === 'completed';
        const mine = app.state.courses[c.id] ? (c.id === app.state.lastCourseId ? 14 : 9) : 0;
        out.push({ id: `l-${c.id}-${les.id}`, group: 'Lessons', title: les.title, sub: `${l.name} · ${m.title}${done ? ' · done' : ''}`, icon: <LangBadge l={l} sm />, keywords: `${l.name} ${les.objective ?? ''}`, boost: mine, run: go({ name: 'lesson', courseId: c.id, lessonId: les.id }) });
      }
    }
    return out;
  }, [courses, app.catalog, app.state.settings.theme, app.state.courses]);

  const results = useMemo(() => {
    if (!q.trim()) {
      const recent = items.filter(i => i.group === 'Courses' && app.state.courses[i.id.slice(2)]);
      return [...items.filter(i => i.group === 'Pages'), ...recent, ...items.filter(i => i.id === 'a-theme' || i.id === 'a-review')];
    }
    const order = { Pages: 0, Courses: 1, Actions: 2, Lessons: 3 } as const;
    return items
      .map(i => { const s = Math.max(score(q, i.title) * 1.6, score(q, `${i.title} ${i.sub ?? ''} ${i.keywords ?? ''}`)); return { i, s: s < 0 ? s : s + (i.boost ?? 0) }; })
      .filter(x => x.s >= 0)
      .sort((a, b) => b.s - a.s || order[a.i.group] - order[b.i.group])
      .slice(0, 40)
      .map(x => x.i);
  }, [q, items]);

  useEffect(() => { setSel(0); }, [q]);
  useEffect(() => { list.current?.querySelector<HTMLElement>(`[data-i="${sel}"]`)?.scrollIntoView({ block: 'nearest' }); }, [sel]);

  if (!open) return null;
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setSel(s => Math.min(results.length - 1, s + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setSel(s => Math.max(0, s - 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); results[sel]?.run(); }
    else if (e.key === 'Escape') { e.preventDefault(); setOpen(false); }
  };
  let lastGroup = '';
  return createPortal(
    <div className="cmdk-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) setOpen(false); }}>
      <div className="cmdk" role="dialog" aria-modal="true" aria-label="Search CODERA" onKeyDown={onKey}>
        <div className="cmdk-input">
          <IconSearch size={18} />
          <input ref={input} value={q} onChange={e => setQ(e.target.value)} placeholder="Search lessons, courses, pages and actions…" aria-label="Search" />
          <kbd>Esc</kbd>
        </div>
        <div className="cmdk-list" ref={list} role="listbox">
          {results.length === 0 && <div className="cmdk-empty"><IconBook size={22} /><div>Nothing matches “{q}”</div><span>Try a topic like “loops”, “classes” or “SQL joins”.</span></div>}
          {results.map((it, i) => {
            const head = it.group !== lastGroup ? (lastGroup = it.group) : null;
            return (
              <React.Fragment key={it.id}>
                {head && <div className="cmdk-group">{q ? head : head === 'Courses' ? 'Your courses' : head}</div>}
                <button data-i={i} role="option" aria-selected={i === sel} className={`cmdk-item ${i === sel ? 'on' : ''}`} onMouseMove={() => setSel(i)} onClick={it.run}>
                  <span className="cmdk-ico">{it.icon}</span>
                  <span className="cmdk-text"><b>{it.title}</b>{it.sub && <span>{it.sub}</span>}</span>
                  {i === sel && <span className="cmdk-go"><IconArrowRight size={14} /></span>}
                </button>
              </React.Fragment>
            );
          })}
        </div>
        <div className="cmdk-foot"><span><kbd>↑</kbd><kbd>↓</kbd> move</span><span><kbd>↵</kbd> open</span><span><kbd>Ctrl</kbd><kbd>K</kbd> toggle</span></div>
      </div>
    </div>,
    document.body,
  );
}

export const openPalette = () => window.dispatchEvent(new Event('codera:palette'));
