import React, { useEffect, useState } from 'react';
import { useApp } from '../lib/store';
import { api, type UpdateStatus } from '../api';
import type { RuntimeStatus, Settings as S } from '../../shared/types';
import { DEFAULT_STATE } from '../../shared/types';
import { RuntimeProgressView, useRuntimeInstall } from '../components/RuntimeModal';
import { Editor } from '../components/Editor';
import { LogoMark } from '../components/Logo';
import { GOALS, LEVELS } from './Onboarding';
import { AdminSection } from './Admin';
import { completedCount, placementStart, today } from '../lib/progress';
import {
  IconUser, IconPalette, IconCode, IconTarget, IconBox, IconShield, IconFolder, IconInfo, IconCheck,
  IconDownload, IconUpload, IconReset, IconKeyboard, IconAward, IconCards, IconBulb, IconFlame, IconLock,
} from '../components/Icons';

type SectionId = 'profile' | 'appearance' | 'editor' | 'learning' | 'runtimes' | 'licence' | 'data' | 'about' | 'admin';
const SECTIONS: { id: SectionId; label: string; icon: React.ReactNode; desc: string }[] = [
  { id: 'profile', label: 'Profile', icon: <IconUser size={17} />, desc: 'Your name, experience and goals' },
  { id: 'appearance', label: 'Appearance', icon: <IconPalette size={17} />, desc: 'Theme and motion' },
  { id: 'editor', label: 'Code editor', icon: <IconCode size={17} />, desc: 'Font size, wrapping and suggestions' },
  { id: 'learning', label: 'Learning', icon: <IconTarget size={17} />, desc: 'Daily goal, review and help' },
  { id: 'runtimes', label: 'Runtimes', icon: <IconBox size={17} />, desc: 'Compilers and interpreters' },
  { id: 'licence', label: 'Licence', icon: <IconShield size={17} />, desc: 'Your purchase on this computer' },
  { id: 'data', label: 'Your data', icon: <IconFolder size={17} />, desc: 'Backups and reset' },
  { id: 'about', label: 'About', icon: <IconInfo size={17} />, desc: 'Version, updates and shortcuts' },
  { id: 'admin', label: 'Admin', icon: <IconLock size={17} />, desc: 'Team sign-in and users' },
];

function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return <button className={`switch ${on ? 'on' : ''}`} role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} />;
}

function Row({ title, desc, children, icon }: { title: React.ReactNode; desc?: React.ReactNode; children?: React.ReactNode; icon?: React.ReactNode }) {
  return (
    <div className="setting">
      <div className="setting-text">{icon && <span className="setting-ico">{icon}</span>}<div><b>{title}</b>{desc && <div className="muted small">{desc}</div>}</div></div>
      {children && <div className="setting-control">{children}</div>}
    </div>
  );
}

export function Settings() {
  const [section, setSection] = useState<SectionId>('profile');
  const current = SECTIONS.find(s => s.id === section)!;
  return (
    <div className="page"><div className="page-inner" style={{ maxWidth: 1120 }}>
      <div className="page-head"><div><div className="eyebrow">Preferences</div><h1 className="display">Settings</h1><p className="sub">Changes save automatically.</p></div></div>
      <div className="settings-layout">
        <nav className="settings-nav" aria-label="Settings sections">
          {SECTIONS.map((s, i) => (<React.Fragment key={s.id}>
            {(i === 4 || i === 8) && <div className="settings-nav-sep" />}
            <button className={`settings-tab ${section === s.id ? 'active' : ''}`} onClick={() => setSection(s.id)} aria-current={section === s.id ? 'page' : undefined}>
              <span className="settings-tab-ico">{s.icon}</span>
              <span className="settings-tab-text"><b>{s.label}</b></span>
            </button>
          </React.Fragment>))}
        </nav>
        <div className="settings-content" key={section}>
          <div className="settings-content-head"><h2>{current.label}</h2><p>{current.desc}</p></div>
          {section === 'profile' && <ProfileSection />}
          {section === 'appearance' && <AppearanceSection />}
          {section === 'editor' && <EditorSection />}
          {section === 'learning' && <LearningSection />}
          {section === 'runtimes' && <RuntimesSection />}
          {section === 'licence' && <LicenseSection />}
          {section === 'data' && <DataSection />}
          {section === 'about' && <AboutSection />}
          {section === 'admin' && <AdminSection />}
        </div>
      </div>
    </div></div>
  );
}

function useSettings() {
  const app = useApp();
  const set = (patch: Partial<S>) => app.update(st => ({ ...st, settings: { ...st.settings, ...patch } }));
  return { s: app.state.settings, set, app };
}

// ---------------------------------------------------------------- profile
function ProfileSection() {
  const app = useApp();
  const p = app.state.profile;
  const setProfile = (patch: Partial<typeof p>) => app.update(st => ({ ...st, profile: { ...st.profile, ...patch } }));
  // A new experience level moves the suggested starting lesson, but only while nothing in that course is finished.
  // Once a lesson has been opened, "Continue" follows the learner's own place, so nobody is moved.
  const changeExperience = (exp: string) => app.update(st => {
    const c = app.catalog.courses.find(x => x.id === st.profile.recommendedCourse);
    const untouched = c && completedCount(st.courses[c.id]) === 0;
    return { ...st, profile: { ...st.profile, experience: exp as any, ...(c && untouched ? { recommendedLesson: placementStart(c, exp) } : {}) } };
  });
  const goals = p.goals ?? (p.goal ? [p.goal] : []);
  const done = Object.values(app.state.courses).reduce((a, c) => a + completedCount(c), 0);
  const since = Object.values(app.state.courses).map(c => c.startedAt).sort()[0];
  const initials = (p.name || '?').trim().split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase() || '?';
  return (
    <>
      <div className="profile-card">
        <div className="avatar">{initials}</div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <label className="field">
            <span>Your name</span>
            <input className="input" value={p.name ?? ''} maxLength={48} placeholder="Your name" onChange={e => setProfile({ name: e.target.value })} />
          </label>
          <div className="muted small" style={{ marginTop: 6 }}>Used in greetings and printed on new certificates.</div>
        </div>
        <div className="profile-stats">
          <div><b>{done}</b><span>tasks done</span></div>
          <div><b>{Object.keys(app.state.certificates).length}</b><span>certificates</span></div>
          <div><b>{since ? new Date(since).toLocaleDateString(undefined, { month: 'short', year: 'numeric' }) : '–'}</b><span>learning since</span></div>
        </div>
      </div>

      <h3 className="settings-sub">Experience</h3>
      <div className="choice-cards">
        {LEVELS.map(l => (
          <button key={l.id} className={`choice-card ${p.experience === l.id ? 'on' : ''}`} onClick={() => changeExperience(l.id)} aria-pressed={p.experience === l.id}>
            <span className="tick">{p.experience === l.id && <IconCheck size={12} />}</span><b>{l.title}</b><span className="muted small">{l.desc}</span>
          </button>
        ))}
      </div>

      <h3 className="settings-sub">What you want to build</h3>
      <div className="row wrap">
        {GOALS.map(g => {
          const on = goals.includes(g.id);
          return <button key={g.id} className={`pill-btn ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => { const next = on ? goals.filter(x => x !== g.id) : [...goals, g.id]; setProfile({ goals: next, goal: next[0] }); }}>{on && <IconCheck size={13} />} {g.title}</button>;
        })}
      </div>

      <DiscordRow />

      <div className="settings-callout" style={{ marginTop: 22 }}>
        <IconBulb size={18} />
        <div style={{ flex: 1 }}><b>Want a new recommendation?</b><div className="muted small">Answer the welcome questions again to get a course suggested for you.</div></div>
        <button className="btn" onClick={() => app.update(st => ({ ...st, profile: { ...st.profile, onboarded: false } }))}>Retake the questions</button>
      </div>
    </>
  );
}

// ---------------------------------------------------------------- appearance
function ThemePreview({ theme }: { theme: 'dark' | 'light' }) {
  return (
    <div className={`theme-preview tp-${theme}`} aria-hidden="true">
      <div className="tp-side"><i className="tp-logo" /><i /><i className="on" /><i /><i /></div>
      <div className="tp-main"><i className="tp-h" /><div className="tp-hero" /><div className="tp-row"><i /><i /><i /></div></div>
    </div>
  );
}

function AppearanceSection() {
  const { s, set } = useSettings();
  return (
    <>
      <h3 className="settings-sub" style={{ marginTop: 0 }}>Theme</h3>
      <div className="theme-cards">
        {(['dark', 'light'] as const).map(t => (
          <button key={t} className={`theme-card ${s.theme === t ? 'on' : ''}`} onClick={() => set({ theme: t })} aria-pressed={s.theme === t}>
            <ThemePreview theme={t} />
            <div className="row"><span className="tick">{s.theme === t && <IconCheck size={12} />}</span><b>{t === 'dark' ? 'Dark' : 'Light'}</b><span className="muted small">{t === 'dark' ? 'Easy on the eyes for long sessions' : 'Better in bright rooms'}</span></div>
          </button>
        ))}
      </div>
      <h3 className="settings-sub">Motion</h3>
      <Row title="Reduce motion" desc="Turns off animations such as page transitions, confetti and moving backgrounds.">
        <Switch on={s.reduceMotion} onChange={v => set({ reduceMotion: v })} label="Reduce motion" />
      </Row>
    </>
  );
}

// ---------------------------------------------------------------- editor
const SAMPLE = `# A quick preview of your editor
def greet(name):
    message = f"Hello, {name}! Welcome to CODERA — this line is long so you can see what word wrap does."
    return message

for learner in ["Ada", "Linus", "Grace"]:
    print(greet(learner))
`;

function EditorSection() {
  const { s, set, app } = useSettings();
  return (
    <>
      <div className="editor-preview">
        <div className="editor-preview-bar"><span className="dots"><i /><i /><i /></span><span className="mono small">preview.py</span><span className="muted small">{s.editorFontSize}px</span></div>
        <div style={{ height: 230 }}><Editor value={SAMPLE} mode="python" theme={app.state.settings.theme} fontSize={s.editorFontSize} wordWrap={s.wordWrap} readOnly autocomplete={false} /></div>
      </div>
      <Row title="Font size" desc="Applies to every code editor in the app.">
        <div className="row" style={{ gap: 10 }}>
          <button className="btn sm" aria-label="Smaller" onClick={() => set({ editorFontSize: Math.max(11, s.editorFontSize - 1) })}>A−</button>
          <input type="range" className="range" min={11} max={24} value={s.editorFontSize} onChange={e => set({ editorFontSize: Number(e.target.value) })} aria-label="Editor font size" style={{ ['--pct' as any]: `${((s.editorFontSize - 11) / 13) * 100}%` }} />
          <button className="btn sm" aria-label="Larger" onClick={() => set({ editorFontSize: Math.min(24, s.editorFontSize + 1) })}>A+</button>
        </div>
      </Row>
      <Row title="Word wrap" desc="Long lines wrap onto the next line instead of scrolling sideways."><Switch on={s.wordWrap} onChange={v => set({ wordWrap: v })} label="Word wrap" /></Row>
      <Row title="Autocomplete suggestions" desc="Turn off if you’d rather type everything yourself while learning."><Switch on={s.autocomplete} onChange={v => set({ autocomplete: v })} label="Autocomplete" /></Row>
    </>
  );
}

// ---------------------------------------------------------------- learning
function LearningSection() {
  const { s, set, app } = useSettings();
  const todayDone = app.state.activity[today()] ?? 0;
  return (
    <>
      <Row icon={<IconFlame size={17} />} title="Daily goal" desc="Learning tasks per day: lessons, exercises, quizzes, project steps and review sessions.">
        <div className="seg" role="group" aria-label="Daily goal">{[0, 1, 3, 5, 10].map(n => <button key={n} className={s.dailyGoal === n ? 'on' : ''} onClick={() => set({ dailyGoal: n })}>{n === 0 ? 'Off' : n}</button>)}</div>
      </Row>
      <Row icon={<IconCards size={17} />} title="Review session length" desc="How many questions each Review session asks.">
        <div className="seg" role="group" aria-label="Review session length">{[5, 10, 20].map(n => <button key={n} className={s.reviewLength === n ? 'on' : ''} onClick={() => set({ reviewLength: n })}>{n}</button>)}</div>
      </Row>
      <Row icon={<IconBulb size={17} />} title="Open “Explain my error” automatically" desc="When your program fails, show the step-by-step explanation straight away instead of waiting for you to click.">
        <Switch on={s.explainAuto} onChange={v => set({ explainAuto: v })} label="Explain errors automatically" />
      </Row>
      <Row icon={<IconAward size={17} />} title="Certificates" desc={`${Object.keys(app.state.certificates).length} earned. Finish every lesson in a course to earn its certificate.`}>
        <button className="btn" onClick={() => app.go({ name: 'certificates' })}>View certificates</button>
      </Row>
      {s.dailyGoal > 0 && <div className="muted small" style={{ marginTop: 10 }}>Today: {Math.min(todayDone, s.dailyGoal)} of {s.dailyGoal} tasks.</div>}
    </>
  );
}

// ---------------------------------------------------------------- runtimes
function RuntimeRow({ r, refresh }: { r: RuntimeStatus; refresh: () => void }) {
  const inst = useRuntimeInstall(r.id);
  return (
    <div className="runtime-row">
      <div className="row">
        <span className={`rt-dot ${r.installed ? 'on' : ''}`} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <b>{r.name}</b> <span className={`chip ${r.installed ? 'full' : r.supported ? '' : 'development'}`}>{r.installed ? 'Installed' : r.supported ? 'Not installed' : 'Not available for this system'}</span>
          <div className="muted small">{r.kind === 'bundled' ? `Built in · version ${r.version}` : `Version ${r.version} · about ${r.sizeMB} MB · ${r.source}`}</div>
        </div>
        {r.kind === 'download' && r.supported && (r.installed
          ? <button className="btn sm ghost danger" onClick={async () => { if (window.confirm(`Remove ${r.name}? You can download it again later.`)) { await api().removeRuntime(r.id); refresh(); } }}>Remove</button>
          : inst.busy ? <button className="btn sm" onClick={inst.cancel}>Pause</button>
            : <button className="btn sm primary" onClick={async () => { await inst.install(); refresh(); }}>{inst.progress?.phase === 'cancelled' ? 'Resume' : inst.progress?.phase === 'error' ? 'Retry' : 'Install'}</button>)}
      </div>
      <RuntimeProgressView p={inst.progress} />
    </div>
  );
}

function RuntimesSection() {
  const [rts, setRts] = useState<RuntimeStatus[] | null>(null);
  const refresh = () => api().runtimeStatus().then(setRts);
  useEffect(() => { refresh(); }, []);
  const installed = rts?.filter(r => r.installed) ?? [];
  const mb = installed.filter(r => r.kind === 'download').reduce((a, r) => a + (r.sizeMB ?? 0), 0);
  return (
    <>
      <div className="settings-summary">
        <div><b>{installed.length}</b><span>of {rts?.length ?? '…'} installed</span></div>
        <div><b>{mb ? `~${mb >= 1000 ? (mb / 1000).toFixed(1) + ' GB' : mb + ' MB'}` : '0 MB'}</b><span>downloaded</span></div>
        <p className="muted small">CODERA only downloads the tools for languages you use. Downloads come from pinned, trusted sources and are checked with SHA-256 before use. Interrupted downloads pick up where they left off.</p>
      </div>
      {rts === null ? <div className="skeleton" style={{ height: 160 }} /> : rts.map(r => <RuntimeRow key={r.id} r={r} refresh={refresh} />)}
    </>
  );
}

// ---------------------------------------------------------------- licence
function LicenseSection() {
  const [lic, setLic] = useState<{ email: string; verifiedAt: string } | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string>();
  useEffect(() => { api().licenseInfo().then(setLic); }, []);
  async function deactivate() {
    if (!window.confirm('Deactivate CODERA on this computer?\n\nYour purchase can then be activated on one other computer. Moves are limited to one every 30 days (3 in total), so only do this if you are switching computers.\n\nCODERA will close and ask for your order ID next time it opens here.')) return;
    setBusy(true);
    const res = await api().deactivateLicense();
    setBusy(false);
    if (res.ok) { setMsg('Deactivated. CODERA is closing. It will ask for your order ID next time it starts here.'); setLic(null); }
    else setMsg(res.message || 'Couldn’t deactivate. Check your internet connection.');
  }
  return (
    <>
      <div className={`licence-card ${lic ? 'ok' : ''}`}>
        <span className="licence-seal">{lic ? <IconShield size={26} /> : <LogoMark size={26} />}</span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <b>{lic ? 'CODERA is activated on this computer' : lic === undefined ? 'Checking…' : 'Not activated'}</b>
          <div className="muted small">{lic ? <>Licensed to <b>{lic.email || 'your purchase'}</b> · verified {new Date(lic.verifiedAt).toLocaleDateString()}</> : msg || 'Development build: no purchase check.'}</div>
        </div>
        {lic && <span className="chip full"><IconCheck size={12} /> Active</span>}
      </div>
      <Row title="Move to another computer" desc="Your purchase is locked to this computer’s hardware. To switch computers, deactivate here first, then enter your order ID or email on the new one. Moves are limited to one every 30 days, 3 in total.">
        <button className="btn" disabled={busy || !lic} onClick={deactivate}>{busy ? <span className="spinner" /> : null} Deactivate this computer</button>
      </Row>
      {lic && msg && <div className="muted small">{msg}</div>}
    </>
  );
}

// ---------------------------------------------------------------- data
function DataSection() {
  const app = useApp();
  const [info, setInfo] = useState<any>(null);
  const [confirmAll, setConfirmAll] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => { api().info().then(setInfo); }, []);
  const backup = async () => {
    setBusy('export');
    try { const r = await api().exportState(); if (r.ok) app.toast({ title: 'Backup saved', body: r.path, kind: 'success' }); } finally { setBusy(null); }
  };
  const restore = async () => {
    if (!window.confirm('Restore from a backup? Your current progress on this computer will be replaced by the backup.')) return;
    setBusy('import');
    try {
      const r = await api().importState();
      if (r.ok && r.state) { const st = r.state; app.update(() => st); app.toast({ title: 'Backup restored', body: 'Your progress, code and settings were loaded from the backup.', kind: 'success' }); }
      else if (r.error) app.toast({ title: 'Couldn’t restore', body: r.error });
    } finally { setBusy(null); }
  };
  return (
    <>
      <Row icon={<IconDownload size={17} />} title="Back up your progress" desc="Saves your progress, code, certificates and settings to a file. Use it to move to a new computer or keep a safe copy.">
        <button className="btn primary" disabled={!!busy} onClick={backup}>{busy === 'export' ? <span className="spinner" /> : null} Save backup…</button>
      </Row>
      <Row icon={<IconUpload size={17} />} title="Restore from a backup" desc="Loads a backup file made with “Save backup”. It replaces the progress on this computer.">
        <button className="btn" disabled={!!busy} onClick={restore}>{busy === 'import' ? <span className="spinner" /> : null} Restore…</button>
      </Row>
      <Row icon={<IconShield size={17} />} title="Progress shared with CODERA" desc="While you’re online, CODERA sends a summary of your progress to the CODERA server: courses, which lessons you’ve finished and when, achievements, certificates and review stats, plus your name, app version and country. Code you write is never sent. It’s used to support you and improve the courses." />
      <Row icon={<IconFolder size={17} />} title="Data folder" desc={<span className="mono" style={{ wordBreak: 'break-all' }}>{info?.userData}</span>}>
        <button className="btn" onClick={() => api().openDataFolder()}>Open folder</button>
      </Row>
      <div className="danger-zone">
        <div style={{ flex: 1 }}><b>Reset all progress</b><div className="muted small">Clears every course’s progress, saved code, review history, certificates and achievements. Your settings are kept. Make a backup first if you might want it back.</div></div>
        {!confirmAll ? <button className="btn danger" onClick={() => setConfirmAll(true)}><IconReset size={15} /> Reset everything…</button>
          : <span className="row"><button className="btn danger solid" onClick={() => { app.update(st => ({ ...structuredClone(DEFAULT_STATE), settings: st.settings, profile: { ...st.profile } })); setConfirmAll(false); app.toast({ title: 'All progress was reset' }); }}>Yes, erase it</button><button className="btn ghost" onClick={() => setConfirmAll(false)}>Cancel</button></span>}
      </div>
    </>
  );
}

// ---------------------------------------------------------------- about
const UPDATE_TEXT: Record<string, string> = {
  'up-to-date': 'Up to date', 'just-updated': 'Just updated', skipped: 'Dev build: checks off', offline: 'Offline at launch',
  error: 'Last check failed', checking: 'Checking…', downloading: 'Updating…', verifying: 'Updating…', installing: 'Updating…', restarting: 'Updating…',
};
const SHORTCUTS: [string[], string][] = [
  [['Ctrl', 'Enter'], 'Run your code'],
  [['Ctrl', 'Shift', 'Enter'], 'Check your solution'],
  [['Ctrl', 'F'], 'Find in the editor'],
  [['Tab'], 'Indent'],
  [['Shift', 'Tab'], 'Un-indent'],
  [['Alt', '←'], 'Go back'],
  [['1–4'], 'Answer in Review'],
  [['Enter'], 'Next question in Review'],
];

function AboutSection() {
  const [info, setInfo] = useState<any>(null);
  const [upd, setUpd] = useState<UpdateStatus | null>(null);
  useEffect(() => { api().info().then(setInfo); api().updateStatus().then(setUpd); }, []);
  const ok = upd?.phase === 'up-to-date' || upd?.phase === 'just-updated';
  return (
    <>
      <div className="about-card">
        <LogoMark size={52} />
        <div style={{ flex: 1 }}>
          <div className="about-name">CODERA <span className="muted">v{info?.version ?? '…'}</span></div>
          <div className="muted small">Electron {info?.electron} · {info?.platform}-{info?.arch}</div>
        </div>
        <span className={`chip ${ok ? 'full' : upd?.phase === 'offline' || upd?.phase === 'error' ? 'development' : ''}`}>{upd ? UPDATE_TEXT[upd.phase] ?? upd.phase : '…'}</span>
      </div>
      <Row title="Automatic updates" desc="CODERA checks for a new version every time it starts. Updates download, are verified with SHA-512 and install before the app opens. Your progress, code and settings are kept." />
      <h3 className="settings-sub"><IconKeyboard size={16} /> Keyboard shortcuts</h3>
      <div className="shortcuts">
        {SHORTCUTS.map(([keys, what]) => <div key={what}><span>{what}</span><span>{keys.map(k => <kbd key={k}>{k}</kbd>)}</span></div>)}
      </div>
      <div className="muted small" style={{ marginTop: 14 }}>Course content: <span className="mono">{info?.contentDir}</span></div>
    </>
  );
}

function DiscordRow() {
  const app = useApp();
  const [available, setAvailable] = useState<boolean | null>(null);
  useEffect(() => { api().info().then((i: any) => setAvailable(!!i?.discord)); }, []);
  if (!available) return null;
  const on = app.state.settings.discordPresence !== false;
  return (
    <>
      <h3 className="settings-sub">Discord</h3>
      <Row title="Show what I’m learning on Discord" desc="Your Discord profile shows the language and lesson you’re on, while the Discord app is open on this computer.">
        <Switch on={on} onChange={v => app.update(st => ({ ...st, settings: { ...st.settings, discordPresence: v } }))} label="Discord status" />
      </Row>
    </>
  );
}
