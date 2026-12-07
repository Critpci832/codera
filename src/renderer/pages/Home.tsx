import { usePool } from './Review';
import { reviewSummary } from '../lib/review';
import React from 'react';
import { useApp } from '../lib/store';
import { courseStats, nextLesson, placementInfo, streak, today, ACHIEVEMENTS, dayKey } from '../lib/progress';
import { Ring, Bar } from '../components/Ring';
import { LangBadge, LangDropdown } from '../components/LangDropdown';
import { IconArrowRight, IconFlame, IconTrophy, IconPlay, IconCheck, IconBolt, IconAward } from '../components/Icons';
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
  const placed = current ? placementInfo(current, s.courses[current.id], s.profile) : null;
  const finished = !!current && !next;
  const cert = current ? s.certificates?.[current.id] : undefined;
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
  const lang = current ? app.language(current.language)! : null;
  const week = Array.from({ length: 7 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() - (6 - i)); return { k: dayKey(d), n: s.activity[dayKey(d)] || 0, label: d.toLocaleDateString(undefined, { weekday: 'narrow' }), today: i === 6 }; });
  const heat = Array.from({ length: 26 * 7 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() - (26 * 7 - 1 - i)); return s.activity[dayKey(d)] || 0; });
  const activeDays = heat.filter(n => n > 0).length;
  const lvl = app.level;
  const goalPct = goal > 0 ? Math.min(1, doneToday / goal) : 0;
  return (
    <div className="page home"><div className="page-inner stagger">
      <header className="home-head">
        <div>
          <div className="eyebrow">{dateText}</div>
          <h1 className="display">{greet}{s.profile.name ? <>,<br /><span className="grad-text">{s.profile.name.split(' ')[0]}</span></> : ''}</h1>
          <p className="sub">{total === 0 ? "Let's write your first program." : st > 0 ? `You're on a ${st}-day streak. ${goal && doneToday < goal ? `${goal - doneToday} more task${goal - doneToday === 1 ? '' : 's'} to hit today's goal.` : 'Keep it going!'}` : `${total} tasks done so far. Pick up where you left off.`}</p>
        </div>
        <div className="home-jump"><LangDropdown languages={app.catalog.languages} onChange={(id) => { const l = app.language(id)!; if (l.courseId && l.status !== 'development') app.go({ name: 'course', courseId: l.courseId }); else app.go({ name: 'language', langId: id }); }} placeholder="Jump to a language…" /></div>
      </header>

      <div className="bento">
        {current && stats && lang ? (
          <section className="tile tile-continue" style={{ ['--lc' as any]: lang.color }}>
            <div className="continue-art" aria-hidden="true">
              <span className="continue-abbr">{lang.abbr}</span>
              <pre className="continue-code">{SNIPPETS[current.language] ?? SNIPPETS.default}</pre>
              <div className="continue-orb" />
            </div>
            <div className="tc-top">
              <LangBadge l={lang} />
              <div><div className="tile-label">{finished ? 'Course finished' : stats.done ? 'Continue where you left off' : 'Your recommended course'}</div><b className="tc-course">{current.title}</b></div>
            </div>
            <div className="tc-mid">
              {next ? (<>
                <div className="tc-module">{titles[`${current.id}:${next}:module`] ?? ''}</div>
                <h2 className="tc-lesson">{titles[`${current.id}:${next}`] ?? <span className="skeleton" style={{ display: 'inline-block', width: 260, height: 34, opacity: .4 }} />}</h2>
                {placed && <p className="tc-placed">Lesson {placed.lessonNo} of {stats.total}. You start here because {placed.why}; the earlier lessons cover the basics.</p>}
              </>) : (<>
                <h2 className="tc-lesson">Course complete 🎓</h2>
                <p className="tc-placed">You finished all {stats.total} lessons{cert ? ' and earned your certificate' : ''}. Your code and progress stay saved.</p>
              </>)}
            </div>
            <div className="tc-bottom">
              <Ring value={stats.pct} size={78} stroke={7} color={lang.color}><b className="tc-pct">{Math.round(stats.pct * 100)}<small>%</small></b></Ring>
              <div className="tc-meta"><b>{stats.done} of {stats.total}</b><span>lessons done</span></div>
              <div className="tc-actions">
                {next && <button className="btn primary lg tc-go" onClick={() => app.go({ name: 'lesson', courseId: current.id, lessonId: next })} autoFocus><IconPlay size={15} /> {stats.done ? 'Continue' : placed ? `Start at lesson ${placed.lessonNo}` : 'Start'}</button>}
                {placed && <button className="btn tc-ghost" onClick={() => app.go({ name: 'lesson', courseId: current.id, lessonId: placed.firstId })}>Start from lesson 1</button>}
                {finished && cert && <button className="btn primary lg tc-go" onClick={() => app.go({ name: 'certificates', courseId: current.id })} autoFocus><IconAward size={15} /> View certificate</button>}
                {finished && <button className={cert ? 'btn tc-ghost' : 'btn primary lg tc-go'} onClick={() => app.go({ name: 'catalog' })}>Start another course <IconArrowRight size={14} /></button>}
                <button className={finished || placed ? 'tc-link' : 'btn tc-ghost'} onClick={() => app.go({ name: 'course', courseId: current.id })}>Roadmap</button>
              </div>
            </div>
            {upcoming.length > 0 && (
              <div className="tc-then">
                <span>Then</span>
                {upcoming.slice(0, 2).map(id => <button key={id} onClick={() => app.go({ name: 'lesson', courseId: current.id, lessonId: id })}>{titles[`${current.id}:${id}`] ?? id}</button>)}
              </div>
            )}
          </section>
        ) : (
          <section className="tile tile-continue">
            <div className="tc-mid"><div className="tile-label">Welcome</div><h2 className="tc-lesson">Pick your first course</h2><p className="sub">18 languages, each with real compilers and checked exercises.</p></div>
            <div className="tc-actions"><button className="btn primary lg" onClick={() => app.go({ name: 'catalog' })}>Browse courses <IconArrowRight size={15} /></button></div>
          </section>
        )}

        <section className="tile tile-today">
          <div className="tile-head"><div className="tile-label">Today</div><span className="today-date">{new Date().toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}</span></div>
          <div className="today-goal">
            <Ring value={goalPct} size={112} stroke={9} color={goalPct >= 1 ? '#34D399' : undefined}>
              <div className="today-ring"><b>{doneToday}</b><span>of {goal || '–'}</span></div>
            </Ring>
            <div>
              <b className="today-headline">{!goal ? 'No daily goal' : doneToday >= goal ? 'Goal smashed' : doneToday === 0 ? 'Ready when you are' : `${goal - doneToday} more to go`}</b>
              <p>{!goal ? 'Set one in Settings → Learning.' : doneToday >= goal ? 'Anything more today is a bonus.' : doneToday === 0 ? `Finish ${goal} task${goal === 1 ? '' : 's'} to hit today’s goal.` : 'Lessons, quizzes and reviews all count.'}</p>
            </div>
          </div>
          <div className="today-sep" />
          <div className="today-streak">
            <span className={`flame ${st > 0 ? 'on' : ''}`}><IconFlame size={18} /></span>
            <b>{st > 0 ? `${st}-day streak` : 'Start a streak today'}</b>
          </div>
          <div className="week">
            {week.map(d => <div key={d.k} className={`wd ${d.n ? 'on' : ''} ${d.today ? 'today' : ''}`} title={`${d.n} task(s)`}><i>{d.n ? <IconCheck size={11} /> : null}</i><span>{d.label}</span></div>)}
          </div>
          <div className="today-sep" />
          <button className="today-level" onClick={() => app.go({ name: 'progress' })}>
            <span className="today-lvl">{lvl.level}</span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="row" style={{ justifyContent: 'space-between' }}><b>{lvl.title}</b><span className="muted small">{(lvl.need - lvl.into).toLocaleString()} XP to go</span></div>
              <div className="today-xpbar"><i style={{ width: `${Math.round(lvl.pct * 100)}%` }} /></div>
            </div>
          </button>
        </section>

        <section className="tile tile-courses">
          <div className="tile-head"><div className="tile-label">Your courses</div><button className="btn sm ghost" onClick={() => app.go({ name: 'catalog' })}>All courses <IconArrowRight size={13} /></button></div>
          <div className="course-strip">
            {(started.length ? started : app.catalog.courses.slice(0, 4)).map(c => {
              const cs = courseStats(c, s.courses[c.id]);
              const l = app.language(c.language)!;
              return (
                <button key={c.id} className="mini-course" style={{ ['--lc' as any]: l.color }} onClick={() => app.go({ name: 'course', courseId: c.id })}>
                  <span className="mini-abbr" aria-hidden="true">{l.abbr}</span>
                  <div className="row" style={{ gap: 10 }}><LangBadge l={l} sm /><b>{l.name}</b></div>
                  <div className="mini-title">{c.title}</div>
                  <div className="row" style={{ gap: 8, marginTop: 'auto', width: '100%' }}><div style={{ flex: 1 }}><Bar value={cs.pct} /></div><span className="mini-pct">{Math.round(cs.pct * 100)}%</span></div>
                </button>
              );
            })}
            <button className="mini-course add" onClick={() => app.go({ name: 'catalog' })}><span className="add-plus">+</span><b>Start a new language</b><span className="muted small">{app.catalog.courses.length - started.length} more to explore</span></button>
          </div>
        </section>

        <section className="tile tile-next">
          <div className="tile-label">Up next</div>
          {current && next ? (
            <ol className="next-list">
              {[next, ...upcoming].map((id, i) => (
                <li key={id}><button onClick={() => app.go({ name: 'lesson', courseId: current.id, lessonId: id })}>
                  <span className={`next-n ${i === 0 ? 'first' : ''}`}>{i + 1}</span>
                  <span className="next-t"><b>{titles[`${current.id}:${id}`] ?? id}</b><span>{titles[`${current.id}:${id}:module`]}</span></span>
                  <IconArrowRight size={14} />
                </button></li>
              ))}
            </ol>
          ) : finished ? (
            <div className="next-done"><b>All done in {current!.title}</b><span className="muted small">Pick a new language to keep your streak going.</span><button className="btn sm" onClick={() => app.go({ name: 'catalog' })}>Browse courses <IconArrowRight size={13} /></button></div>
          ) : <div className="muted small">Start a course to see your path.</div>}
        </section>

        <ReviewTile />

        <section className="tile tile-activity">
          <div className="tile-head"><div className="tile-label">Activity</div><span className="muted small">{activeDays} active day{activeDays === 1 ? '' : 's'} · {checks} code checks</span></div>
          <div className="heat-big" aria-label="Activity in the last 26 weeks">{heat.map((n, i) => <i key={i} className={n >= 5 ? 'l3' : n >= 2 ? 'l2' : n >= 1 ? 'l1' : ''} title={`${n} task(s)`} />)}</div>
          <div className="heat-legend"><span>Less</span><i /><i className="l1" /><i className="l2" /><i className="l3" /><span>More</span></div>
        </section>
      </div>
    </div></div>
  );
}

function ReviewTile() {
  const app = useApp();
  const { pool } = usePool();
  const sum = reviewSummary(pool, app.state.review);
  const ready = sum.due + sum.fresh;
  return (
    <button className="tile tile-review" onClick={() => app.go({ name: 'review' })}>
      <div className="tile-label">Review</div>
      {pool.length ? (
        <div className="rev-row"><b className="rev-num">{ready}</b><div><b>{ready ? 'questions ready' : 'All caught up'}</b><div className="muted small">{sum.mastered} of {sum.total} mastered · keeps lessons fresh</div></div></div>
      ) : (
        <div className="rev-row"><span className="rev-empty"><IconCheck size={20} /></span><div><b>Unlocks as you learn</b><div className="muted small">Finish a few lessons and quick review quizzes appear here.</div></div></div>
      )}
      {pool.length > 0 && <div className="rev-bar"><i style={{ width: `${sum.total ? (sum.mastered / sum.total) * 100 : 0}%` }} /></div>}
      <span className="tile-cta">{pool.length ? 'Start review' : 'How review works'} <IconArrowRight size={13} /></span>
    </button>
  );
}
