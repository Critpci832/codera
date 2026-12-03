import { LANGUAGE_RUNTIME } from '../../shared/types';
import React, { useMemo, useState } from 'react';
import { useApp } from '../lib/store';
import { LogoMark } from '../components/Logo';
import { LangBadge, STATUS_LABEL } from '../components/LangDropdown';
import { IconArrowRight, IconArrowLeft, IconCheck } from '../components/Icons';
import { fmtMinutes } from '../lib/text';

export const LEVELS = [
  { id: 'beginner', title: 'Complete beginner', desc: "I've never written code, or only copied a few lines." },
  { id: 'some', title: 'Some experience', desc: "I've written small programs and know what a variable or loop is." },
  { id: 'experienced', title: 'Experienced', desc: 'I code in another language and want to pick up a new one quickly.' },
] as const;
export const GOALS = [
  { id: 'web', title: 'Websites & web apps', desc: 'Pages, interactive sites, front-ends' },
  { id: 'data', title: 'Data & analysis', desc: 'Working with data, reports, databases' },
  { id: 'automation', title: 'Automate tasks', desc: 'Scripts that save time on repetitive work' },
  { id: 'apps', title: 'Apps & back-ends', desc: 'Larger programs, tools, servers' },
  { id: 'games', title: 'Games', desc: 'Game logic and interactive programs' },
  { id: 'general', title: 'Not sure yet', desc: 'I want solid foundations first' },
];

const BY_GOAL = (exp: string): Record<string, string[]> => ({
  web: exp === 'beginner' ? ['html', 'javascript'] : ['javascript', 'typescript', 'html'],
  data: ['python', 'sql'],
  automation: ['python', 'javascript'],
  apps: exp === 'experienced' ? ['typescript', 'python'] : ['python', 'javascript'],
  games: ['python', 'javascript'],
  general: ['python', 'javascript'],
});

/** Ranks languages across every chosen goal: languages that serve more goals, and rank higher within them, come first. */
export function recommend(goals: string | string[], exp: string): string[] {
  const list = (Array.isArray(goals) ? goals : [goals]).filter(Boolean);
  const m = BY_GOAL(exp);
  if (!list.length) return ['python'];
  const score = new Map<string, number>();
  list.forEach(g => (m[g] ?? ['python']).forEach((id, i) => score.set(id, (score.get(id) ?? 0) + 10 - i * 3)));
  return [...score.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
}

export function Onboarding() {
  const app = useApp();
  const [step, setStep] = useState(0);
  const [name, setName] = useState(app.state.profile.name ?? '');
  const [exp, setExp] = useState<string>(app.state.profile.experience ?? '');
  const [goals, setGoals] = useState<string[]>(app.state.profile.goals ?? (app.state.profile.goal ? [app.state.profile.goal] : []));
  const toggleGoal = (id: string) => { setChoice(''); setGoals(g => g.includes(id) ? g.filter(x => x !== id) : [...g, id]); };
  const recs = useMemo(() => recommend(goals, exp).filter(id => app.catalog.courses.some(c => c.language === id)), [goals, exp]);
  const [choice, setChoice] = useState<string>('');
  const lang = app.language(choice || recs[0]);
  const course = app.catalog.courses.find(c => c.language === lang?.id);

  const startLesson = () => {
    if (!course) return null;
    // Place learners sensibly: experienced learners skip ahead to the first intermediate module.
    if (exp === 'experienced') return (course.modules.find(m => m.level === 'intermediate') ?? course.modules[0]).lessonIds[0];
    if (exp === 'some') return (course.modules[1] ?? course.modules[0]).lessonIds[0];
    return course.modules[0].lessonIds[0];
  };
  const finish = async () => {
    if (!course) return;
    const first = startLesson()!;
    app.update(s => ({ ...s, profile: { ...s.profile, onboarded: true, name: name.trim() || undefined, experience: exp as any, goal: goals[0], goals, recommendedCourse: course.id, recommendedLesson: first }, lastCourseId: course.id }));
    app.go({ name: 'course', courseId: course.id });
    { const rt = lang?.runtime && LANGUAGE_RUNTIME[lang.runtime]; if (rt) app.ensureRuntime(rt); }
  };

  return (
    <div className="onboard">
      <div className="card onboard-card">
        <div className="row" style={{ marginBottom: 22 }}><LogoMark size={34} /><b style={{ letterSpacing: '.06em', fontSize: 18 }}>CODERA</b><div className="spacer" /><div className="dots" aria-label={`Step ${step + 1} of 4`}>{[0, 1, 2, 3].map(i => <i key={i} className={i <= step ? 'on' : ''} />)}</div></div>
        {step === 0 && (
          <>
            <h1>Welcome to CODERA</h1>
            <p className="sub">A coding school on your desktop: structured courses, a real code editor and real code execution — all offline once set up. A few quick questions so we can suggest where to start.</p>
            <label className="stack" style={{ marginTop: 24, gap: 6 }}><span>What should we call you? <span className="muted">(optional)</span></span>
              <input className="input" value={name} onChange={e => setName(e.target.value)} placeholder="Your first name" autoFocus onKeyDown={e => e.key === 'Enter' && setStep(1)} /></label>
          </>
        )}
        {step === 1 && (
          <>
            <h1>How much coding have you done?</h1>
            <p className="sub">This sets your starting point. You can always revisit earlier lessons.</p>
            <div className="option-grid">{LEVELS.map(l => <button key={l.id} className={`option ${exp === l.id ? 'sel' : ''}`} onClick={() => setExp(l.id)} aria-pressed={exp === l.id}><b>{l.title}</b><span>{l.desc}</span></button>)}</div>
          </>
        )}
        {step === 2 && (
          <>
            <h1>What would you like to build?</h1>
            <p className="sub">Pick as many as you like. We'll recommend a language and course that fits them all.</p>
            <div className="option-grid">{GOALS.map(g => {
              const on = goals.includes(g.id);
              return <button key={g.id} className={`option multi ${on ? 'sel' : ''}`} onClick={() => toggleGoal(g.id)} aria-pressed={on}>
                <span className="option-check" aria-hidden>{on && <IconCheck size={12} />}</span><b>{g.title}</b><span>{g.desc}</span></button>;
            })}</div>
            <div className="muted small" style={{ marginTop: -8 }}>{goals.length === 0 ? 'Choose at least one.' : `${goals.length} selected`}</div>
          </>
        )}
        {step === 3 && lang && course && (
          <>
            <h1>Your recommended start</h1>
            <p className="sub">Based on your answers{recs.length > 1 ? `, ${app.language(recs[0])?.name} is the best first step${recs[1] ? `; ${app.language(recs[1])?.name} is a great follow-on` : ''}` : ''}.</p>
            <div className="card" style={{ marginTop: 18, background: 'var(--panel-2)' }}>
              <div className="row"><LangBadge l={lang} /><div style={{ flex: 1 }}><h2 style={{ margin: 0 }}>{course.title}</h2><div className="muted small">{course.moduleCount} modules · {course.lessonCount} lessons · {course.projectCount} project{course.projectCount === 1 ? '' : 's'} · about {fmtMinutes(course.minutes)}</div></div></div>
              <p style={{ marginBottom: 0 }}>{course.description}</p>
              <p className="muted small" style={{ marginBottom: 0 }}>{exp === 'experienced' ? 'You will start at the first intermediate module; the fundamentals remain available for a quick review.' : exp === 'some' ? 'You will start at module 2; module 1 is there for a refresher.' : 'You will start from the very first lesson.'}</p>
            </div>
            <div style={{ marginTop: 18 }}>
              <div className="muted small" style={{ marginBottom: 8 }}>Or pick a different language:</div>
              <div className="lang-pick" role="radiogroup" aria-label="Language">
                {app.catalog.languages.filter(l => l.status !== 'development').map(l => (
                  <button key={l.id} role="radio" aria-checked={l.id === lang.id} className={`lang-pick-item ${l.id === lang.id ? 'sel' : ''}`} onClick={() => setChoice(l.id)}>
                    <LangBadge l={l} sm />
                    <span className="lang-pick-text"><b>{l.name}</b><span>{recs.includes(l.id) ? '★ Recommended' : STATUS_LABEL[l.status]}</span></span>
                  </button>
                ))}
              </div>
            </div>
          </>
        )}
        <div className="row" style={{ marginTop: 28 }}>
          {step > 0 && <button className="btn ghost" onClick={() => setStep(s => s - 1)}><IconArrowLeft size={15} /> Back</button>}
          <div className="spacer" />
          {step === 0 && <button className="btn ghost" onClick={() => { app.update(s => ({ ...s, profile: { ...s.profile, onboarded: true } })); app.go({ name: 'catalog' }); }}>Skip — I'll browse</button>}
          {step < 3 && <button className="btn primary" disabled={(step === 1 && !exp) || (step === 2 && goals.length === 0)} onClick={() => setStep(s => s + 1)}>Continue <IconArrowRight size={15} /></button>}
          {step === 3 && <button className="btn primary lg" onClick={finish}>Start learning <IconArrowRight size={15} /></button>}
        </div>
      </div>
    </div>
  );
}
