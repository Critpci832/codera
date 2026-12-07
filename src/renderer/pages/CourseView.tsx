import { LANGUAGE_RUNTIME } from '../../shared/types';
import React, { useEffect, useState } from 'react';
import { useApp } from '../lib/store';
import type { Course } from '../../shared/types';
import { LangBadge, STATUS_LABEL } from '../components/LangDropdown';
import { Bar, Ring } from '../components/Ring';
import { courseStats, nextLesson, placementInfo } from '../lib/progress';
import { IconAward, IconCheck, IconChevron, IconDownload, IconPlay, IconReset } from '../components/Icons';
import { fmtMinutes } from '../lib/text';
import { api } from '../api';

const KIND_SHORT: Record<string, string> = { lesson: 'Lesson', predict: 'Predict', debug: 'Debug', complete: 'Complete', challenge: 'Challenge', review: 'Review', quiz: 'Quiz', project: 'Project', assessment: 'Assessment' };

export function CourseView({ courseId }: { courseId: string }) {
  const app = useApp();
  const [course, setCourse] = useState<Course | null>(null);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [confirmReset, setConfirmReset] = useState(false);
  useEffect(() => { app.getCourse(courseId).then(setCourse); }, [courseId]);
  const summary = app.catalog.courses.find(c => c.id === courseId)!;
  if (!course || !summary) return <div className="page"><div className="page-inner stack"><div className="skeleton" style={{ height: 210, borderRadius: 22 }} />{[0, 1, 2, 3].map(i => <div key={i} className="skeleton" style={{ height: 68, borderRadius: 16 }} />)}</div></div>;
  const lang = app.language(course.language)!;
  const cp = app.state.courses[course.id];
  const st = courseStats(summary, cp);
  const start = app.state.profile.recommendedCourse === course.id ? app.state.profile.recommendedLesson : undefined;
  const next = nextLesson(summary, cp, start);
  const nextModule = course.modules.find(m => m.lessons.some(l => l.id === next))?.id;
  const placed = placementInfo(summary, cp, app.state.profile);
  const cert = app.state.certificates?.[course.id];
  const isOpen = (id: string) => open[id] ?? id === nextModule;

  const exportProjects = async () => {
    const files: Record<string, string> = {};
    course.modules.forEach((m, mi) => m.lessons.forEach((l, li) => {
      const lp = cp?.lessons[l.id];
      const f = lp?.files ?? (lp?.taskFiles ? undefined : undefined);
      const folder = `${String(mi + 1).padStart(2, '0')}-${m.id}/${String(li + 1).padStart(2, '0')}-${l.id}`;
      if (f) for (const [n, v] of Object.entries(f)) files[`${folder}/${n}`] = v;
      if (lp?.taskFiles) for (const [ti, tf] of Object.entries(lp.taskFiles)) for (const [n, v] of Object.entries(tf)) files[`${folder}/task-${Number(ti) + 1}/${n}`] = v;
    }));
    if (!Object.keys(files).length) { app.toast({ title: 'Nothing to export yet', body: 'Your saved exercise and project files will be exported once you write some code.' }); return; }
    files['README.txt'] = `Exported from CODERA — ${course.title}\n${new Date().toISOString()}\nEach folder is one lesson or project; open the files in any editor.\n`;
    const r = await api().exportCourse({ courseTitle: course.title, files });
    if (r.ok) app.toast({ title: 'Projects exported', body: r.path });
  };
  const resetCourse = () => {
    app.update(s => { const c = { ...s.courses }; delete c[course.id]; return { ...s, courses: c }; });
    setConfirmReset(false);
    app.toast({ title: 'Course reset', body: 'Your progress and saved code for this course were cleared.' });
  };
  const startOrContinue = async () => {
    { const rt = lang.runtime && LANGUAGE_RUNTIME[lang.runtime]; if (rt) await app.ensureRuntime(rt); }
    if (next) app.go({ name: 'lesson', courseId: course.id, lessonId: next });
  };

  return (
    <div className="page"><div className="page-inner">
      <div className="course-hero" style={{ ['--lc' as any]: lang.color }}>
        <div className="course-hero-art" aria-hidden="true">{lang.abbr}</div>
        <div className="row" style={{ alignItems: 'flex-start', gap: 16 }}>
          <LangBadge l={lang} />
          <div style={{ flex: 1 }}>
            <div className="row wrap"><h1>{course.title}</h1><span className={`chip ${lang.status}`}>{STATUS_LABEL[lang.status]}</span></div>
            <p className="sub">{course.description}</p>
            <div className="muted small" style={{ marginTop: 6 }}>{summary.moduleCount} modules · {summary.lessonCount} lessons · {summary.projectCount} project{summary.projectCount === 1 ? '' : 's'} · about {fmtMinutes(summary.minutes)}{lang.runtimeNote ? ` · ${lang.runtimeNote}` : ''}</div>
          </div>
        </div>
        <div className="grid cols-2" style={{ marginTop: 18, alignItems: 'end' }}>
          <div>
            <h3>You will be able to</h3>
            <ul style={{ margin: 0, paddingLeft: 18, color: 'var(--text-2)' }}>{course.outcomes.map(o => <li key={o}>{o}</li>)}</ul>
          </div>
          <div className="stack">
            <div className="row" style={{ gap: 16 }}>
              <Ring value={st.pct} size={76} stroke={7} color={lang.color}><b style={{ fontSize: 18 }}>{Math.round(st.pct * 100)}%</b></Ring>
              <div style={{ flex: 1 }}><div className="muted small" style={{ marginBottom: 6 }}>{st.done} of {st.total} complete</div><Bar value={st.pct} lg /></div>
            </div>
            {placed && <div className="placed-note">Recommended start: lesson {placed.lessonNo}, because {placed.why}. Lessons 1–{placed.lessonNo - 1} cover the basics if you want them.</div>}
            <div className="row wrap">
              {next && <button className="btn primary lg" onClick={startOrContinue}><IconPlay size={15} /> {st.done ? 'Continue' : placed ? `Start at lesson ${placed.lessonNo}` : 'Start course'}</button>}
              {placed && <button className="btn" onClick={() => app.go({ name: 'lesson', courseId: course.id, lessonId: placed.firstId })}>Start from lesson 1</button>}
              {!next && cert && <button className="btn primary lg" onClick={() => app.go({ name: 'certificates', courseId: course.id })}><IconAward size={15} /> View certificate</button>}
              <button className="btn" onClick={exportProjects}><IconDownload size={15} /> Export my code</button>
              {cp && (!confirmReset
                ? <button className="btn ghost" onClick={() => setConfirmReset(true)}><IconReset size={15} /> Reset course</button>
                : <span className="row small">Erase all progress and code for this course? <button className="btn sm danger" onClick={resetCourse}>Reset</button><button className="btn sm ghost" onClick={() => setConfirmReset(false)}>Cancel</button></span>)}
            </div>
          </div>
        </div>
      </div>

      <h2>Roadmap</h2>
      <div className="roadmap stagger">
        {course.modules.map((m, mi) => {
          const done = m.lessons.filter(l => cp?.lessons[l.id]?.status === 'completed').length;
          const complete = done === m.lessons.length;
          return (
            <div className={`module ${complete ? 'complete' : ''} ${next && m.lessons.some(l => l.id === next) ? 'current' : ''}`} key={m.id} style={{ ['--lc' as any]: lang.color }}>
              <button className="module-head" onClick={() => setOpen(o => ({ ...o, [m.id]: !isOpen(m.id) }))} aria-expanded={isOpen(m.id)}>
                <span className={`module-num ${complete ? 'done' : ''}`}>{complete ? <IconCheck size={16} /> : mi + 1}</span>
                <div style={{ flex: 1 }}>
                  <div className="row wrap"><b>{m.title}</b><span className={`chip ${m.level}`}>{m.level}</span></div>
                  <div className="muted small">{m.summary}</div>
                </div>
                <div className="module-progress"><Bar value={done / m.lessons.length} /></div>
                <span className="muted small" style={{ width: 40, textAlign: 'right' }}>{done}/{m.lessons.length}</span>
                <span className="chev" style={{ transform: isOpen(m.id) ? 'rotate(180deg)' : undefined }}><IconChevron size={16} /></span>
              </button>
              {isOpen(m.id) && <div className="module-body">{m.lessons.map(l => {
                const lp = cp?.lessons[l.id];
                return (
                  <button key={l.id} className={`lesson-row ${l.id === next ? 'next' : ''}`} onClick={() => app.go({ name: 'lesson', courseId: course.id, lessonId: l.id })}>
                    <span className={`status-dot ${lp?.status === 'completed' ? 'done' : lp ? 'started' : ''}`}>{lp?.status === 'completed' && <IconCheck size={12} />}</span>
                    <span className="kind">{KIND_SHORT[l.kind]}</span>
                    <span style={{ flex: 1 }}>{l.title}</span>
                    {l.id === next && <span className="chip early">Up next</span>}
                    <span className="muted small">{l.minutes ?? 10} min</span>
                  </button>
                );
              })}</div>}
            </div>
          );
        })}
      </div>
    </div></div>
  );
}

export function LanguageView({ langId }: { langId: string }) {
  const app = useApp();
  const l = app.language(langId);
  if (!l) return <div className="page"><div className="empty">Unknown language.</div></div>;
  return (
    <div className="page"><div className="page-inner" style={{ maxWidth: 900 }}>
      <div className="row" style={{ gap: 16 }}><LangBadge l={l} /><div><h1>{l.name}</h1><div className="muted">{l.tagline}</div></div></div>
      <div className="card" style={{ marginTop: 20, borderColor: 'rgba(251,191,36,.4)', background: 'var(--warn-soft)' }}>
        <b>In development — not available yet.</b>
        <div style={{ color: 'var(--text-2)', marginTop: 4 }}>The {l.name} course is planned but its lessons and its in-app {l.name} environment aren't finished, so there is nothing to run here yet. Below is the curriculum we're building{l.plannedRuntime ? ` and how its code will run` : ''}.</div>
      </div>
      <p style={{ color: 'var(--text-2)', marginTop: 20 }}>{l.description}</p>
      {l.plannedRuntime && <p className="muted small"><b>Planned runtime:</b> {l.plannedRuntime}</p>}
      <h2 style={{ marginTop: 24 }}>Planned curriculum</h2>
      <div className="roadmap">
        {(l.plannedOutline ?? []).map((m, i) => (
          <div className="module" key={i} style={{ padding: '14px 20px' }}>
            <div className="row"><span className="module-num">{i + 1}</span><b style={{ flex: 1 }}>{m.title}</b><span className={`chip ${m.level}`}>{m.level}</span></div>
            <div className="muted small" style={{ marginTop: 8, paddingLeft: 48 }}>{m.topics.join(' · ')}</div>
          </div>
        ))}
      </div>
      <p className="muted small" style={{ marginTop: 20 }}>Courses available now: {app.catalog.languages.filter(x => x.status !== 'development').map(x => x.name).join(', ')}.</p>
    </div></div>
  );
}
