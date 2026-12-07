import React, { useMemo, useState } from 'react';
import { useApp } from '../lib/store';
import { LangBadge, STATUS_LABEL } from '../components/LangDropdown';
import { IconSearch } from '../components/Icons';
import { courseStats } from '../lib/progress';
import { Bar, Ring } from '../components/Ring';
import { fmtMinutes } from '../lib/text';

export function Catalog() {
  const app = useApp();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<'all' | 'full' | 'early' | 'development'>('all');
  const [topic, setTopic] = useState<string>('all');
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    const order = { full: 0, early: 1, development: 2 } as const;
    return app.catalog.languages
      .filter(l => filter === 'all' || l.status === filter)
      .filter(l => topic === 'all' || l.goodFor.includes(topic as any))
      .filter(l => !s || [l.name, l.tagline, l.description, ...l.goodFor].join(' ').toLowerCase().includes(s))
      .sort((a, b) => order[a.status] - order[b.status]);
  }, [q, filter, topic]);
  // Featured: the recommended course if not finished, otherwise the first full course not started yet.
  const rec = app.catalog.courses.find(c => c.id === app.state.profile.recommendedCourse);
  const featured = (rec && courseStats(rec, app.state.courses[rec.id]).pct < 1 ? rec : undefined)
    ?? app.catalog.courses.find(c => !app.state.courses[c.id] && app.language(c.language)?.status === 'full') ?? app.catalog.courses[0];
  const fl = featured ? app.language(featured.language) : undefined;
  const fst = featured ? courseStats(featured, app.state.courses[featured.id]) : null;
  const totalLessons = app.catalog.courses.reduce((a, c) => a + c.lessonCount, 0);
  const totalProjects = app.catalog.courses.reduce((a, c) => a + c.projectCount, 0);
  return (
    <div className="page"><div className="page-inner">
      <div className="page-head">
        <div><div className="eyebrow">Catalogue</div><h1 className="display">Pick your next language</h1><p className="sub">{app.catalog.languages.filter(l => l.status !== 'development').length} languages · {totalLessons} lessons · {totalProjects} projects · every exercise runs real code</p></div>
      </div>
      {featured && fl && fst && !q && topic === 'all' && filter === 'all' && (
        <button className="featured" style={{ ['--lc' as any]: fl.color }} onClick={() => app.go({ name: 'course', courseId: featured.id })}>
          <span className="featured-abbr" aria-hidden="true">{fl.abbr}</span>
          <div className="featured-body">
            <div className="tile-label">{rec?.id === featured.id ? 'Recommended for you' : 'Try something new'}</div>
            <div className="row" style={{ gap: 14 }}><LangBadge l={fl} /><h2 className="featured-title">{featured.title}</h2></div>
            <p>{fl.description}</p>
            <div className="featured-meta"><span>{featured.lessonCount} lessons</span><span>{featured.projectCount} projects</span><span>~{fmtMinutes(featured.minutes)}</span>{fl.goodFor.slice(0, 3).map(g => <span key={g} className="featured-tag">{g}</span>)}</div>
          </div>
          <div className="featured-side">
            <Ring value={fst.pct} size={96} stroke={8} color={fl.color}><b style={{ fontSize: 20 }}>{Math.round(fst.pct * 100)}%</b></Ring>
            <span className="btn primary lg featured-go">{fst.done ? 'Continue' : 'Start course'} →</span>
          </div>
        </button>
      )}
      <div className="row wrap" style={{ marginBottom: 20 }}>
        <div style={{ position: 'relative', flex: '1 1 320px', maxWidth: 420 }}>
          <span style={{ position: 'absolute', left: 11, top: 10, color: 'var(--text-3)' }}><IconSearch size={16} /></span>
          <input className="input" style={{ paddingLeft: 34 }} placeholder="Search languages, topics or goals (e.g. “web”, “data”)…" value={q} onChange={e => setQ(e.target.value)} aria-label="Search courses" />
        </div>
        <div className="topic-chips" role="group" aria-label="Filter by goal">
          {[['all', 'Everything'], ['web', 'Web'], ['apps', 'Apps'], ['data', 'Data'], ['games', 'Games'], ['automation', 'Automation']].map(([id, label]) => (
            <button key={id} className={`topic ${topic === id ? 'on' : ''}`} onClick={() => setTopic(id)}>{label}<span>{id === 'all' ? app.catalog.languages.length : app.catalog.languages.filter(l => l.goodFor.includes(id as any)).length}</span></button>
          ))}
        </div>
        <div className="seg" role="group" aria-label="Filter by status">
          {(['all', 'full', 'early', 'development'] as const).map(f => <button key={f} className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>{f === 'all' ? 'All' : STATUS_LABEL[f]}</button>)}
        </div>
      </div>
      <div className="grid cols-3 stagger" key={filter + q + topic}>
        {list.map(l => {
          const course = app.catalog.courses.find(c => c.language === l.id);
          const st = course ? courseStats(course, app.state.courses[course.id]) : null;
          return (
            <button key={l.id} className={`card hover lang-card ${l.status}`} style={{ ['--lc' as any]: l.color }}
              onClick={() => course ? app.go({ name: 'course', courseId: course.id }) : app.go({ name: 'language', langId: l.id })}>
              <div className="lang-card-art" aria-hidden="true"><span>{l.abbr}</span></div>
              <div className="row"><LangBadge l={l} /><div style={{ flex: 1 }}><h3 style={{ margin: 0 }}>{l.name}</h3><div className="muted small">{l.tagline}</div></div>{st && st.done > 0 && <Ring value={st.pct} size={36} stroke={4} color={l.color}><span className="lang-card-pct">{Math.round(st.pct * 100)}</span></Ring>}</div>
              <div className="row wrap"><span className={`chip ${l.status}`}>{STATUS_LABEL[l.status]}</span>{course && <span className="muted small">{course.lessonCount} lessons · {course.projectCount} project{course.projectCount === 1 ? '' : 's'} · ~{fmtMinutes(course.minutes)}</span>}</div>
              <p className="muted small" style={{ margin: 0, color: 'var(--text-2)' }}>{l.description}</p>
              {l.status === 'development' && <div className="muted small">Curriculum planned · code execution not yet available</div>}
            </button>
          );
        })}
      </div>
      {list.length === 0 && <div className="empty"><span className="empty-ico"><IconSearch /></span><b style={{ color: 'var(--text)' }}>No languages match “{q}”</b><span>Try a goal like “web”, “data” or “games”.</span><button className="btn sm" onClick={() => { setQ(''); setFilter('all'); setTopic('all'); }}>Clear search</button></div>}
    </div></div>
  );
}
