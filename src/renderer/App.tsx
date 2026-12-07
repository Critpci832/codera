import React, { useEffect, useState } from 'react';
import { AppProvider, useApp, type Route } from './lib/store';
import { api, type LicenseStatus } from './api';
import { VerifyScreen } from './components/VerifyScreen';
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
import { Ring } from './components/Ring';
import { courseStats } from './lib/progress';
import { TitleBar } from './components/TitleBar';
import { UpdateScreen } from './components/UpdateScreen';
import type { UpdateStatus } from './api';
import { IconTrophy, IconCheck, IconBulb, IconCards, IconAward } from './components/Icons';
import { Review } from './pages/Review';
import { Certificates } from './pages/Certificates';

let appVersion = '';
function routeKey(r: Route) { if (r.name === 'certificates') return `certs:${r.courseId ?? ''}`; return r.name === 'lesson' ? `lesson:${r.courseId}:${r.lessonId}` : r.name === 'course' ? `course:${r.courseId}` : r.name === 'language' ? `lang:${r.langId}` : r.name; }

function Shell() {
  const app = useApp();
  const r = app.route;
  usePresence();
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
    { r: { name: 'review' }, label: 'Review', icon: <IconCards />, match: ['review'] },
    { r: { name: 'progress' }, label: 'Progress', icon: <IconChart />, match: ['progress'] },
    { r: { name: 'certificates' }, label: 'Certificates', icon: <IconAward />, match: ['certificates'] },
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
          const pct = courseStats(c, app.state.courses[c.id]).pct;
          return <button key={c.id} className={`nav-btn course-nav ${active ? 'active' : ''}`} style={{ ['--lc' as any]: l.color }} onClick={() => app.go({ name: 'course', courseId: c.id })} title={`${c.title} · ${Math.round(pct * 100)}%`}><LangBadge l={l} sm /><span className="label" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>{l.name}</span><span className="label course-nav-ring"><Ring value={pct} size={18} stroke={3} color={l.color} /></span></button>;
        })}
        <div className="side-foot">
          <button className="level-chip" onClick={() => app.go({ name: 'progress' })} title={`Level ${app.level.level} · ${app.level.title} · ${app.level.into}/${app.level.need} XP to the next level`}>
            <span className="level-num">{app.level.level}</span>
            <span className="label level-info"><b>{app.level.title}</b><span className="level-bar"><i style={{ width: `${Math.round(app.level.pct * 100)}%` }} /></span><span className="level-xp">{app.level.xp.toLocaleString()} XP</span></span>
          </button>
          <button className={`nav-btn ${r.name === 'settings' ? 'active' : ''}`} onClick={() => app.go({ name: 'settings' })} title="Settings"><IconSettings /><span className="label">Settings</span></button>
          <button className="nav-btn" onClick={() => setCollapsed(c => !c)} title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-label="Toggle sidebar"><IconMenu /><span className="label">{collapsed ? 'Expand' : 'Collapse'}</span></button>
          <div className="side-version">CODERA v{appVersion}</div>
        </div>
      </nav>
      <main className="main">
        <div className="route" key={routeKey(r)}>
        {r.name === 'home' && <Home />}
        {r.name === 'catalog' && <CatalogPage />}
        {r.name === 'course' && <CourseView key={r.courseId} courseId={r.courseId} />}
        {r.name === 'language' && <LanguageView langId={r.langId} />}
        {r.name === 'lesson' && <LessonView key={r.lessonId} courseId={r.courseId} lessonId={r.lessonId} />}
        {r.name === 'progress' && <Progress />}
        {r.name === 'settings' && <Settings />}
        {r.name === 'review' && <Review courseId={r.courseId} />}
        {r.name === 'certificates' && <Certificates courseId={r.courseId} />}
        {r.name === 'playground' && <Playground language={r.language} />}
        </div>
      </main>
      <RuntimeModal />
      <Toasts />
    </div>
  );
}

function Toasts() {
  const { toasts } = useApp();
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map(t => (
        <div key={t.id} className={`toast ${t.kind ?? ''}`} role="status">
          <span className="toast-ico">{t.kind === 'achievement' ? <IconTrophy size={16} /> : t.kind === 'success' ? <IconCheck size={16} /> : <IconBulb size={16} />}</span>
          <div style={{ minWidth: 0 }}><b>{t.title}</b>{t.body && <div className="muted small" style={{ overflowWrap: 'anywhere' }}>{t.body}</div>}</div>
          <span className="life" />
        </div>
      ))}
    </div>
  );
}

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export function App() {
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  const [boot, setBoot] = useState<{ state: AppState; catalog: Catalog } | null>(null);
  const [minDone, setMinDone] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [gone, setGone] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [lic, setLic] = useState<LicenseStatus | null>(null);
  const [verified, setVerified] = useState(false);
  const needsVerify = !!lic && !lic.licensed && !verified;

  useEffect(() => {
    // Short branded intro; never holds the app back longer than this.
    const t = setTimeout(() => setMinDone(true), reducedMotion() ? 0 : 1200);
    api().updateStatus().then(s => { setStatus(s); appVersion = s.currentVersion; });
    const off = api().onUpdateStatus(s => setStatus(prev => ({ ...prev, ...s })));
    return () => { clearTimeout(t); off(); };
  }, []);

  // After the update gate: check the purchase (re-checked online; works offline once verified).
  useEffect(() => {
    if (!status?.open || lic) return;
    api().licenseStatus().then(setLic).catch(e => setErr(String(e?.message || e)));
  }, [status?.open]);

  // The main process only serves course data and progress once both gates are open.
  useEffect(() => {
    if (!status?.open || boot || !(lic?.licensed || verified)) return;
    Promise.all([api().getState(), api().catalog()]).then(([state, catalog]) => {
      document.documentElement.dataset.theme = state.settings.theme;
      document.documentElement.dataset.motion = state.settings.reduceMotion ? 'reduce' : 'full';
      setBoot({ state, catalog });
    }).catch(e => setErr(String(e?.message || e)));
  }, [status?.open, lic, verified]);

  useEffect(() => {
    if ((boot || needsVerify) && minDone && !leaving) {
      setLeaving(true);
      setTimeout(() => setGone(true), reducedMotion() ? 0 : 420);
    }
  }, [boot, needsVerify, minDone]);

  return (
    <>
      <TitleBar />
      <div className="window-body">
        {err && <div className="empty"><h2>CODERA couldn’t start</h2><p>{err}</p></div>}
        {boot && <AppProvider initial={boot.state} catalog={boot.catalog}><Shell /><UpdatedNotice from={status?.updatedFrom} /></AppProvider>}
        {needsVerify && lic && <VerifyScreen initial={lic} onGranted={() => setVerified(true)} />}
        {!gone && status && <UpdateScreen status={status} leaving={leaving} />}
      </div>
    </>
  );
}

function UpdatedNotice({ from }: { from?: string }) {
  const app = useApp();
  useEffect(() => {
    if (from) setTimeout(() => app.toast({ title: `Updated to CODERA v${appVersion}`, body: `Your progress, code and settings were kept (previous version: v${from}).`, kind: 'success' }), 600);
  }, []);
  return null;
}

/** Tells Discord what the learner is doing (Settings → Profile can turn this off). */
function usePresence() {
  const app = useApp();
  const r = app.route;
  const enabled = app.state.settings.discordPresence !== false;
  useEffect(() => {
    if (!enabled) { api().setPresence({ enabled: false }); return; }
    let cancelled = false;
    (async () => {
      const lvl = `Level ${app.level.level} · ${app.level.title}`;
      let details = 'Learning to code', state = lvl, smallImage: string | undefined, smallText: string | undefined;
      const courseId = (r as any).courseId as string | undefined;
      const sum = courseId ? app.catalog.courses.find(c => c.id === courseId) : undefined;
      const lang = sum ? app.language(sum.language) : undefined;
      if (lang) { smallImage = lang.id.replace(/[^a-z0-9_-]/g, ''); smallText = lang.name; }
      if (r.name === 'lesson' && sum) {
        details = `Learning ${lang?.name ?? sum.title}`;
        const c = await app.getCourse(sum.id).catch(() => null);
        const all = c?.modules.flatMap(m => m.lessons) ?? [];
        const i = all.findIndex(l => l.id === (r as any).lessonId);
        if (i >= 0) state = `${all[i].title} (${i + 1}/${all.length})`;
      } else if (r.name === 'course' && sum) { details = `Learning ${lang?.name ?? sum.title}`; state = `Planning the next lesson · ${lvl}`; }
      else if (r.name === 'playground') { details = 'Experimenting in the Playground'; }
      else if (r.name === 'review') { details = 'Reviewing what they’ve learned'; }
      else if (r.name === 'certificates') { details = `${Object.keys(app.state.certificates).length} certificate${Object.keys(app.state.certificates).length === 1 ? '' : 's'} earned`; }
      else if (r.name === 'progress') { details = 'Checking their progress'; }
      else if (r.name === 'catalog' || r.name === 'language') { details = 'Choosing a course'; }
      if (!cancelled) api().setPresence({ enabled: true, details, state, smallImage, smallText });
    })();
    return () => { cancelled = true; };
  }, [r, enabled, app.level.level]);
}
