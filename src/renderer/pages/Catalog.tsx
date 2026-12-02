import React, { useMemo, useState } from 'react';
import { useApp } from '../lib/store';
import { LangBadge, STATUS_LABEL } from '../components/LangDropdown';
import { IconSearch } from '../components/Icons';
import { courseStats } from '../lib/progress';
import { Bar } from '../components/Ring';
import { fmtMinutes } from '../lib/text';

export function Catalog() {
  const app = useApp();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<'all' | 'full' | 'early' | 'development'>('all');
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    const order = { full: 0, early: 1, development: 2 } as const;
    return app.catalog.languages
      .filter(l => filter === 'all' || l.status === filter)
      .filter(l => !s || [l.name, l.tagline, l.description, ...l.goodFor].join(' ').toLowerCase().includes(s))
      .sort((a, b) => order[a.status] - order[b.status]);
  }, [q, filter]);
  return (
    <div className="page"><div className="page-inner">
      <div className="page-head">
        <div><div className="eyebrow">Catalogue</div><h1>Courses</h1><p className="sub">{app.catalog.languages.filter(l => l.status !== 'development').length} languages with runnable courses · {app.catalog.languages.filter(l => l.status === 'development').length} in development</p></div>
      </div>
      <div className="row wrap" style={{ marginBottom: 20 }}>
        <div style={{ position: 'relative', flex: '1 1 320px', maxWidth: 420 }}>
          <span style={{ position: 'absolute', left: 11, top: 10, color: 'var(--text-3)' }}><IconSearch size={16} /></span>
          <input className="input" style={{ paddingLeft: 34 }} placeholder="Search languages, topics or goals (e.g. “web”, “data”)…" value={q} onChange={e => setQ(e.target.value)} aria-label="Search courses" />
        </div>
        <div className="seg" role="group" aria-label="Filter by status">
          {(['all', 'full', 'early', 'development'] as const).map(f => <button key={f} className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>{f === 'all' ? 'All' : STATUS_LABEL[f]}</button>)}
        </div>
      </div>
      <div className="grid cols-3 stagger" key={filter + q}>
        {list.map(l => {
          const course = app.catalog.courses.find(c => c.language === l.id);
          const st = course ? courseStats(course, app.state.courses[course.id]) : null;
          return (
            <button key={l.id} className="card hover" style={{ textAlign: 'left', display: 'flex', flexDirection: 'column', gap: 10, opacity: l.status === 'development' ? 0.85 : 1 }}
              onClick={() => course ? app.go({ name: 'course', courseId: course.id }) : app.go({ name: 'language', langId: l.id })}>
              <div className="row"><LangBadge l={l} /><div style={{ flex: 1 }}><h3 style={{ margin: 0 }}>{l.name}</h3><div className="muted small">{l.tagline}</div></div></div>
              <div className="row wrap"><span className={`chip ${l.status}`}>{STATUS_LABEL[l.status]}</span>{course && <span className="muted small">{course.lessonCount} lessons · {course.projectCount} project{course.projectCount === 1 ? '' : 's'} · ~{fmtMinutes(course.minutes)}</span>}</div>
              <p className="muted small" style={{ margin: 0, color: 'var(--text-2)' }}>{l.description}</p>
              {st && st.done > 0 && <div className="row" style={{ width: '100%' }}><div style={{ flex: 1 }}><Bar value={st.pct} /></div><span className="muted small">{Math.round(st.pct * 100)}%</span></div>}
              {l.status === 'development' && <div className="muted small">Curriculum planned · code execution not yet available</div>}
            </button>
          );
        })}
      </div>
      {list.length === 0 && <div className="empty"><span className="empty-ico"><IconSearch /></span><b style={{ color: 'var(--text)' }}>No languages match “{q}”</b><span>Try a goal like “web”, “data” or “games”.</span><button className="btn sm" onClick={() => { setQ(''); setFilter('all'); }}>Clear search</button></div>}
    </div></div>
  );
}
