import { ReviewNudge } from './Review';
import React from 'react';
import { useApp } from '../lib/store';
import { courseStats, nextLesson, streak, today, ACHIEVEMENTS, dayKey } from '../lib/progress';
import { Ring, Bar } from '../components/Ring';
import { LangBadge, LangDropdown } from '../components/LangDropdown';
import { IconArrowRight, IconFlame, IconTrophy, IconTarget, IconPlay, IconCheck, IconCode, IconBook } from '../components/Icons';
import type { CourseSummary } from '../../shared/types';

/** A few lines of each language, drawn faintly behind the Continue card. */
const SNIPPETS: Record<string, string> = {
  python: 'def greet(name):\n    return f"Hello, {name}!"\n\nfor n in ["Ada", "Linus"]:\n    print(greet(n))',
  javascript: 'const greet = (name) =>\n  `Hello, ${name}!`;\n\n["Ada", "Linus"]\n  .forEach(n => console.log(greet(n)));',
  typescript: 'function greet(name: string): string {\n  return `Hello, ${name}!`;\n}\n\nconsole.log(greet("Ada"));',
  html: '<section class="hero">\n  <h1>Hello, world</h1>\n  <p>Built with CODERA</p>\n</section>',
  sql: 'SELECT name, COUNT(*) AS orders\nFROM customers\nJOIN orders USING (id)\nGROUP BY name\nORDER BY orders DESC;',
  java: 'public class Hello {\n  public static void main(String[] a) {\n    System.out.println("Hello!");\n  }\n}',
  rust: 'fn main() {\n    let names = ["Ada", "Linus"];\n    for n in names {\n        println!("Hello, {n}!");\n    }\n}',
  c: '#include <stdio.h>\n\nint main(void) {\n    printf("Hello!\\n");\n    return 0;\n}',
  cpp: '#include <iostream>\n\nint main() {\n    std::cout << "Hello!\\n";\n}',
  csharp: 'foreach (var n in new[] { "Ada", "Linus" })\n{\n    Console.WriteLine($"Hello, {n}!");\n}',
  go: 'func main() {\n    for _, n := range []string{"Ada", "Linus"} {\n        fmt.Printf("Hello, %s!\\n", n)\n    }\n}',
  ruby: '%w[Ada Linus].each do |name|\n  puts "Hello, #{name}!"\nend',
  php: '<?php\nforeach (["Ada", "Linus"] as $n) {\n    echo "Hello, $n!\\n";\n}',
  kotlin: 'fun main() {\n    listOf("Ada", "Linus")\n        .forEach { println("Hello, $it!") }\n}',
  dart: 'void main() {\n  for (final n in ["Ada", "Linus"]) {\n    print("Hello, $n!");\n  }\n}',
  lua: 'for _, n in ipairs({"Ada", "Linus"}) do\n  print("Hello, " .. n .. "!")\nend',
  r: 'names <- c("Ada", "Linus")\nfor (n in names) {\n  cat("Hello,", n, "\\n")\n}',
  powershell: '"Ada", "Linus" | ForEach-Object {\n    Write-Host "Hello, $_!"\n}',
  default: 'print("Hello, world!")',
};

export function useNext(c: CourseSummary) {
  const app = useApp();
  const start = app.state.profile.recommendedCourse === c.id ? app.state.profile.recommendedLesson : undefined;
  return nextLesson(c, app.state.courses[c.id], start);
}

export function lessonTitle(app: ReturnType<typeof useApp>, courseId: string, lessonId: string | null, cache: Record<string, string>) {
  return lessonId ? cache[`${courseId}:${lessonId}`] ?? lessonId.replace(/-/g, ' ') : '';
}

export function Home() {
  const app = useApp();
  const s = app.state;
  const [titles, setTitles] = React.useState<Record<string, string>>({});
  const started = app.catalog.courses.filter(c => s.courses[c.id]);
  const current = app.catalog.courses.find(c => c.id === s.lastCourseId) ?? app.catalog.courses.find(c => c.id === s.profile.recommendedCourse) ?? started[0];
  React.useEffect(() => {
    const ids = new Set([current?.id, ...started.map(c => c.id)].filter(Boolean) as string[]);
    ids.forEach(id => app.getCourse(id).then(c => setTitles(t => {
      const n = { ...t };
      c.modules.forEach(m => m.lessons.forEach(l => { n[`${c.id}:${l.id}`] = l.title; n[`${c.id}:${l.id}:module`] = m.title; }));
      return n;
    })));
  }, [current?.id, started.length]);
  const goal = s.settings.dailyGoal;
  const doneToday = s.activity[today()] || 0;
  const st = streak(s.activity);
  const total = Object.values(s.courses).reduce((a, c) => a + Object.values(c.lessons).filter(l => l.status === 'completed').length, 0);
  const next = current ? (current.id === s.profile.recommendedCourse ? nextLesson(current, s.courses[current.id], s.profile.recommendedLesson) : nextLesson(current, s.courses[current.id])) : null;
  const stats = current ? courseStats(current, s.courses[current.id]) : null;
  const upcoming = (() => {
    if (!current || !next) return [] as string[];
    const ids = current.modules.flatMap(m => m.lessonIds);
    const i = ids.indexOf(next);
    return ids.slice(i + 1).filter(id => s.courses[current.id]?.lessons[id]?.status !== 'completed').slice(0, 3);
  })();
  const recentAch = Object.entries(s.achievements).sort((a, b) => b[1].localeCompare(a[1])).slice(0, 3);
  const days = Array.from({ length: 28 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() - (27 - i)); return s.activity[dayKey(d)] || 0; });
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

  const checks = Object.values(s.courses).reduce((a, c) => a + Object.values(c.lessons).reduce((b, l) => b + (l.attempts || 0), 0), 0);
  const achieved = Object.keys(s.achievements).length;
  const dateText = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
  return (
    <div className="page"><div className="page-inner stagger">
      <div className="page-head">
        <div><div className="eyebrow">{dateText}</div><h1>{greet}{s.profile.name ? `, ${s.profile.name}` : ''}</h1><p className="sub">{total === 0 ? "Let's write your first program." : `You've completed ${total} learning task${total === 1 ? '' : 's'}. Keep going!`}</p></div>
        <div style={{ width: 300 }}><LangDropdown languages={app.catalog.languages} onChange={(id) => { const l = app.language(id)!; if (l.courseId && l.status !== 'development') app.go({ name: 'course', courseId: l.courseId }); else app.go({ name: 'language', langId: id }); }} placeholder="Jump to a language…" /></div>
      </div>

      <div className="hero">
        {current && stats ? (
          <div className="continue-card" style={{ ['--lc' as any]: app.language(current.language)!.color }}>
            <div className="continue-art" aria-hidden="true">
              <span className="continue-abbr">{app.language(current.language)!.abbr}</span>
              <pre className="continue-code">{SNIPPETS[current.language] ?? SNIPPETS.default}</pre>
            </div>
            <div className="row"><LangBadge l={app.language(current.language)!} /><div><div className="muted small" style={{ textTransform: 'uppercase', letterSpacing: '.1em', fontWeight: 700, fontSize: 11 }}>{stats.done ? 'Continue where you left off' : 'Your recommended course'}</div><h2 style={{ margin: 0, color: '#fff' }}>{current.title}</h2></div></div>
            {next ? (
              <div>
                <div className="muted small">{titles[`${current.id}:${next}:module`] ?? ''}</div>
                <div style={{ fontSize: 22, fontWeight: 750, letterSpacing: '-0.015em' }}>{titles[`${current.id}:${next}`] ?? <span className="skeleton" style={{ display: 'inline-block', width: 220, height: 24, opacity: .4 }} />}</div>
              </div>
            ) : <div style={{ fontSize: 18, fontWeight: 600 }}>🎓 Course complete!</div>}
            <div className="row"><div style={{ flex: 1 }}><Bar value={stats.pct} lg /></div><span className="muted small">{stats.done}/{stats.total} lessons · {Math.round(stats.pct * 100)}%</span></div>
            <div className="row">
              {next && <button className="btn primary lg" onClick={() => app.go({ name: 'lesson', courseId: current.id, lessonId: next })} autoFocus><IconPlay size={15} /> {stats.done ? 'Continue' : 'Start'}</button>}
              <button className="btn" onClick={() => app.go({ name: 'course', courseId: current.id })}>View roadmap</button>
            </div>
          </div>
        ) : (
          <div className="continue-card"><h2>Pick your first course</h2><p className="sub">Choose a language to see its roadmap.</p><button className="btn primary" onClick={() => app.go({ name: 'catalog' })}>Browse courses <IconArrowRight size={15} /></button></div>
        )}
        <div className={`card row goal-card ${st > 0 ? 'lit' : ''}`} style={{ gap: 20, alignItems: 'center' }}>
          {goal > 0 ? (
            <Ring value={doneToday / goal} size={104}><b style={{ fontSize: 22 }}>{doneToday}</b><div className="muted small">of {goal}</div></Ring>
          ) : <Ring value={0} size={104}><span className="muted small">No goal</span></Ring>}
          <div className="stack" style={{ gap: 10 }}>
            <div><div className="row" style={{ gap: 6 }}><IconTarget size={16} /><b>Daily goal</b></div><div className="muted small">{goal ? (doneToday >= goal ? 'Goal reached today 🎉' : `${goal - doneToday} more task${goal - doneToday === 1 ? '' : 's'} today`) : 'Set one in Settings'}</div></div>
            <div><div className="row" style={{ gap: 6 }}><span className={`flame ${st > 0 ? 'on' : ''}`}><IconFlame size={16} /></span><b>{st}-day streak</b></div><div className="muted small">Complete a task each day to grow it.</div></div>
            <div className="heat" style={{ gridTemplateColumns: 'repeat(14, 12px)' }} aria-label="Activity in the last 28 days">{days.map((n, i) => <i key={i} className={n >= 5 ? 'l3' : n >= 2 ? 'l2' : n >= 1 ? 'l1' : ''} title={`${n} task(s)`} />)}</div>
          </div>
        </div>
      </div>

      <div className="grid cols-4" style={{ marginBottom: 16 }}>
        <div className="card stat-card tint-ok"><span className="stat-ico ok"><IconCheck /></span><div className="stat"><b>{total}</b><span>tasks completed</span></div></div>
        <div className="card stat-card tint-warn"><span className="stat-ico warn"><IconFlame /></span><div className="stat"><b>{st} day{st === 1 ? '' : 's'}</b><span>current streak</span></div></div>
        <div className="card stat-card tint-accent"><span className="stat-ico"><IconCode /></span><div className="stat"><b>{checks}</b><span>code checks run</span></div></div>
        <div className="card stat-card tint-cyan"><span className="stat-ico cyan"><IconTrophy /></span><div className="stat"><b>{achieved}/{ACHIEVEMENTS.length}</b><span>achievements</span></div></div>
      </div>

      <ReviewNudge />

      <div className="grid cols-2">
        <div className="card">
          <h2>What to learn next</h2>
          {current && next ? (
            <div className="stack" style={{ gap: 6 }}>
              {[next, ...upcoming].map((id, i) => (
                <button key={id} className="lesson-row" style={{ paddingLeft: 8, borderRadius: 8, borderTop: i ? undefined : 0 }} onClick={() => app.go({ name: 'lesson', courseId: current.id, lessonId: id })}>
                  <span className={`status-dot ${i === 0 ? 'started' : ''}`} />
                  <span style={{ flex: 1 }}>{titles[`${current.id}:${id}`] ?? id}</span>
                  <span className="muted small">{titles[`${current.id}:${id}:module`]}</span>
                </button>
              ))}
            </div>
          ) : <div className="empty" style={{ padding: 24 }}><span className="empty-ico"><IconBook /></span><div>Start a course to see your path.</div><button className="btn sm primary" onClick={() => app.go({ name: 'catalog' })}>Browse courses</button></div>}
        </div>
        <div className="card">
          <h2>Your courses</h2>
          <div className="stack">
            {(started.length ? started : app.catalog.courses.slice(0, 3)).map(c => {
              const cs = courseStats(c, s.courses[c.id]);
              return (
                <button key={c.id} className="row home-course" style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer', textAlign: 'left', ['--lc' as any]: app.language(c.language)!.color }} onClick={() => app.go({ name: 'course', courseId: c.id })}>
                  <LangBadge l={app.language(c.language)!} sm />
                  <div style={{ flex: 1 }}><div>{c.title}</div><Bar value={cs.pct} /></div>
                  <span className="muted small">{Math.round(cs.pct * 100)}%</span>
                </button>
              );
            })}
          </div>
          {recentAch.length > 0 && (<>
            <h3 style={{ marginTop: 20 }}>Recent achievements</h3>
            <div className="row wrap">{recentAch.map(([id]) => { const a = ACHIEVEMENTS.find(x => x.id === id); return a ? <span key={id} className="chip" title={a.desc}><IconTrophy size={13} /> {a.title}</span> : null; })}</div>
          </>)}
        </div>
      </div>
    </div></div>
  );
}
