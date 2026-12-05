import { levelTitle } from '../lib/xp';
import React from 'react';
import { useApp } from '../lib/store';
import { ACHIEVEMENTS, courseStats, dayKey, streak } from '../lib/progress';
import { Bar, Ring } from '../components/Ring';
import { LangBadge } from '../components/LangDropdown';
import { IconTrophy, IconLock } from '../components/Icons';

export function Progress() {
  const app = useApp();
  const s = app.state;
  const all = Object.values(s.courses).flatMap(c => Object.values(c.lessons));
  const completed = all.filter(l => l.status === 'completed').length;
  const attempts = all.reduce((a, l) => a + (l.attempts || 0), 0);
  const noHint = all.filter(l => l.status === 'completed' && !l.hintsUsed && !l.solutionViewed).length;
  const weeks = 18;
  const days = Array.from({ length: weeks * 7 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() - (weeks * 7 - 1 - i)); return { k: dayKey(d), n: s.activity[dayKey(d)] || 0 }; });
  const activeDays = Object.keys(s.activity).length;
  return (
    <div className="page"><div className="page-inner stagger">
      <div className="page-head"><div><div className="eyebrow">Your learning</div><h1>Progress</h1><p className="sub">Completion is earned by passing checks, quizzes and projects — not by clicking Next.</p></div></div>
      <div className="card level-card">
        <Ring value={app.level.pct} size={108}><div className="level-ring"><b>{app.level.level}</b><span>level</span></div></Ring>
        <div style={{ flex: 1, minWidth: 220 }}>
          <div className="eyebrow" style={{ margin: 0 }}>{app.level.title}</div>
          <h2 style={{ margin: '2px 0 8px' }}>{app.level.xp.toLocaleString()} XP</h2>
          <div className="level-track"><i style={{ width: `${Math.round(app.level.pct * 100)}%` }} /></div>
          <div className="muted small" style={{ marginTop: 6 }}>{(app.level.need - app.level.into).toLocaleString()} XP to level {app.level.level + 1}{levelTitle(app.level.level + 1) !== app.level.title ? ` · ${levelTitle(app.level.level + 1)}` : ''}</div>
        </div>
        <div className="level-earn">
          <b>How you earn XP</b>
          <span>Lesson or prediction <i>+10</i></span><span>Quiz, fill-in or debug <i>+15–20</i></span><span>Challenge <i>+40</i></span><span>Project step <i>+50</i></span><span>Final assessment <i>+100</i></span><span>Review answer <i>+2</i></span><span>Achievement <i>+25</i></span><span>Certificate <i>+250</i></span>
        </div>
      </div>
      <div className="grid cols-3" style={{ marginBottom: 16 }}>
        <div className="card row" style={{ gap: 18 }}><Ring value={Math.min(1, completed / Math.max(1, app.catalog.courses.reduce((a, c) => a + (s.courses[c.id] ? c.lessonCount : 0), 0)))} size={84}><b>{completed}</b></Ring><div className="stat"><b>{completed}</b><span>learning tasks completed</span></div></div>
        <div className="card"><div className="stat"><b>{streak(s.activity)} day{streak(s.activity) === 1 ? '' : 's'}</b><span>current streak · {activeDays} active day{activeDays === 1 ? '' : 's'} in total</span></div></div>
        <div className="card"><div className="stat"><b>{attempts}</b><span>code checks run · {noHint} solved without hints</span></div></div>
      </div>
      <div className="card" style={{ marginBottom: 16 }}>
        <h2>Activity</h2>
        <div style={{ display: 'grid', gridTemplateColumns: `repeat(${weeks}, 13px)`, gridTemplateRows: 'repeat(7, 13px)', gridAutoFlow: 'column', gap: 4 }} className="heat" aria-label={`Activity over the last ${weeks} weeks`}>
          {days.map(d => <i key={d.k} title={`${d.k}: ${d.n} task(s)`} className={d.n >= 5 ? 'l3' : d.n >= 2 ? 'l2' : d.n ? 'l1' : ''} />)}
        </div>
      </div>
      <div className="grid cols-2">
        <div className="card">
          <h2>Courses</h2>
          <div className="stack">
            {app.catalog.courses.map(c => {
              const st = courseStats(c, s.courses[c.id]);
              return (
                <button key={c.id} className="row" style={{ background: 'none', border: 0, cursor: 'pointer', textAlign: 'left', padding: 0 }} onClick={() => app.go({ name: 'course', courseId: c.id })}>
                  <LangBadge l={app.language(c.language)!} sm /><div style={{ flex: 1 }}><div className="row"><span style={{ flex: 1 }}>{c.title}</span><span className="muted small">{st.done}/{st.total}</span></div><Bar value={st.pct} /></div>
                </button>
              );
            })}
          </div>
        </div>
        <div className="card">
          <h2>Achievements <span className="muted small">{Object.keys(s.achievements).length}/{ACHIEVEMENTS.length}</span></h2>
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 10 }}>
            {ACHIEVEMENTS.map(a => {
              const got = s.achievements[a.id];
              return (
                <div key={a.id} className="row" style={{ alignItems: 'flex-start', opacity: got ? 1 : 0.55, padding: 10, borderRadius: 10, background: 'var(--panel-2)' }}>
                  <span style={{ color: got ? 'var(--warn)' : 'var(--text-3)' }}>{got ? <IconTrophy size={20} /> : <IconLock size={20} />}</span>
                  <div><b>{a.title}</b><div className="muted small">{a.desc}</div>{got && <div className="muted small">{new Date(got).toLocaleDateString()}</div>}</div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div></div>
  );
}
