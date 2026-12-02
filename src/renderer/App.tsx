import React, { useEffect, useState } from 'react';
import { AppProvider, useApp, type Route } from './lib/store';
import { api } from './api';
import type { AppState, Catalog } from '../shared/types';
import { LogoMark, Wordmark } from './components/Logo';
import { IconHome, IconGrid, IconChart, IconSettings, IconCode, IconMenu, IconBook } from './components/Icons';
import { Home } from './pages/Home';
import { Catalog as CatalogPage } from './pages/Catalog';
import { CourseView, LanguageView } from './pages/CourseView';
import { LessonView } from './pages/LessonView';
import { Progress } from './pages/Progress';
import { Settings } from './pages/Settings';
import { Playground } from './pages/Playground';
import { Onboarding } from './pages/Onboarding';
import { RuntimeModal } from './components/RuntimeModal';
import { LangBadge } from './components/LangDropdown';

function Shell() {
  const app = useApp();
  const r = app.route;
  const [collapsed, setCollapsed] = useState(false);
  const lessonOpen = r.name === 'lesson' || r.name === 'playground';
  useEffect(() => { setCollapsed(lessonOpen); }, [lessonOpen]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.altKey && e.key === 'ArrowLeft') { e.preventDefault(); app.back(); } };
    window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h);
  }, []);
  if (!app.state.profile.onboarded) return <><Onboarding /><RuntimeModal /><Toasts /></>;
  const nav: { r: Route; label: string; icon: React.ReactNode; match: string[] }[] = [
    { r: { name: 'home' }, label: 'Home', icon: <IconHome />, match: ['home'] },
    { r: { name: 'catalog' }, label: 'Courses', icon: <IconGrid />, match: ['catalog', 'language'] },
    { r: { name: 'playground' }, label: 'Playground', icon: <IconCode />, match: ['playground'] },
    { r: { name: 'progress' }, label: 'Progress', icon: <IconChart />, match: ['progress'] },
  ];
  const myCourses = app.catalog.courses.filter(c => app.state.courses[c.id]);
  return (
    <div className={`app ${collapsed ? 'collapsed' : ''}`}>
      <nav className="sidebar" aria-label="Main">
        <div className="brand"><LogoMark size={28} /><Wordmark /></div>
        {nav.map(n => <button key={n.label} className={`nav-btn ${n.match.includes(r.name) ? 'active' : ''}`} onClick={() => app.go(n.r)} title={n.label}>{n.icon}<span className="label">{n.label}</span></button>)}
        {myCourses.length > 0 && <div className="side-section">My courses</div>}
        {myCourses.map(c => {
          const l = app.language(c.language)!;
          const active = (r.name === 'course' || r.name === 'lesson') && r.courseId === c.id;
          return <button key={c.id} className={`nav-btn ${active ? 'active' : ''}`} onClick={() => app.go({ name: 'course', courseId: c.id })} title={c.title}><LangBadge l={l} sm /><span className="label" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{l.name}</span></button>;
        })}
        <div className="side-foot">
          <button className={`nav-btn ${r.name === 'settings' ? 'active' : ''}`} onClick={() => app.go({ name: 'settings' })} title="Settings"><IconSettings /><span className="label">Settings</span></button>
          <button className="nav-btn" onClick={() => setCollapsed(c => !c)} title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-label="Toggle sidebar"><IconMenu /><span className="label">Collapse</span></button>
        </div>
      </nav>
      <main className="main">
        {r.name === 'home' && <Home />}
        {r.name === 'catalog' && <CatalogPage />}
        {r.name === 'course' && <CourseView key={r.courseId} courseId={r.courseId} />}
        {r.name === 'language' && <LanguageView langId={r.langId} />}
        {r.name === 'lesson' && <LessonView key={r.lessonId} courseId={r.courseId} lessonId={r.lessonId} />}
        {r.name === 'progress' && <Progress />}
        {r.name === 'settings' && <Settings />}
        {r.name === 'playground' && <Playground language={r.language} />}
      </main>
      <RuntimeModal />
      <Toasts />
    </div>
  );
}

function Toasts() {
  const { toasts } = useApp();
  return <div className="toasts" aria-live="polite">{toasts.map(t => <div key={t.id} className={`toast ${t.kind ?? ''}`}><b>{t.title}</b>{t.body && <div className="muted small">{t.body}</div>}</div>)}</div>;
}

export function App() {
  const [boot, setBoot] = useState<{ state: AppState; catalog: Catalog } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    Promise.all([api().getState(), api().catalog()]).then(([state, catalog]) => {
      document.documentElement.dataset.theme = state.settings.theme;
      setBoot({ state, catalog });
    }).catch(e => setErr(String(e?.message || e)));
  }, []);
  if (err) return <div className="empty"><h2>CODERA couldn't start</h2><p>{err}</p></div>;
  if (!boot) return <div className="onboard"><div className="row"><LogoMark size={40} /><IconBook /></div></div>;
  return <AppProvider initial={boot.state} catalog={boot.catalog}><Shell /></AppProvider>;
}
