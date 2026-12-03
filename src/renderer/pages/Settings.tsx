import React, { useEffect, useState } from 'react';
import { useApp } from '../lib/store';
import { api, type UpdateStatus } from '../api';
import type { RuntimeStatus, Settings as S } from '../../shared/types';
import { RuntimeProgressView, useRuntimeInstall } from '../components/RuntimeModal';
import { DEFAULT_STATE } from '../../shared/types';

function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return <button className={`switch ${on ? 'on' : ''}`} role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} />;
}

function RuntimeRow({ r, refresh }: { r: RuntimeStatus; refresh: () => void }) {
  const inst = useRuntimeInstall(r.id);
  return (
    <div className="setting" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
      <div className="row">
        <div style={{ flex: 1 }}>
          <b>{r.name}</b> <span className={`chip ${r.installed ? 'full' : 'development'}`}>{r.installed ? 'Installed' : r.supported ? 'Not installed' : 'Not available for this system'}</span>
          <div className="muted small">{r.kind === 'bundled' ? `Bundled — version ${r.version}` : `Version ${r.version} · ~${r.sizeMB} MB · ${r.source}`}</div>
          {r.path && <div className="muted small mono" style={{ wordBreak: 'break-all' }}>{r.path}</div>}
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

export function Settings() {
  const app = useApp();
  const s = app.state.settings;
  const set = (patch: Partial<S>) => app.update(st => ({ ...st, settings: { ...st.settings, ...patch } }));
  const [rts, setRts] = useState<RuntimeStatus[]>([]);
  const [info, setInfo] = useState<any>(null);
  const [confirmAll, setConfirmAll] = useState(false);
  const [upd, setUpd] = useState<UpdateStatus | null>(null);
  useEffect(() => { api().updateStatus().then(setUpd); }, []);
  const refresh = () => api().runtimeStatus().then(setRts);
  useEffect(() => { refresh(); api().info().then(setInfo); }, []);
  return (
    <div className="page"><div className="page-inner" style={{ maxWidth: 1080 }}>
      <div className="page-head"><div><div className="eyebrow">Preferences</div><h1>Settings</h1></div></div>
      <div className="settings-layout">
      <nav className="settings-nav" aria-label="Settings sections">
        {[['s-app', 'Appearance'], ['s-learn', 'Learning'], ['s-rt', 'Runtimes'], ['s-data', 'Your data'], ['s-about', 'About & updates']].map(([id, label]) => (
          <button key={id} className="nav-btn" onClick={() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}><span className="label">{label}</span></button>
        ))}
      </nav>
      <div className="stagger">

      <section className="card" style={{ marginBottom: 16, scrollMarginTop: 16 }} aria-labelledby="s-app">
        <h2 id="s-app">Appearance</h2>
        <div className="setting"><div><b>Theme</b><div className="muted small">Dark is easier on the eyes for long sessions; light is better in bright rooms.</div></div>
          <div className="seg" role="group" aria-label="Theme">{(['dark', 'light'] as const).map(t => <button key={t} className={s.theme === t ? 'on' : ''} onClick={() => set({ theme: t })}>{t === 'dark' ? 'Dark' : 'Light'}</button>)}</div></div>
        <div className="setting"><div><b>Editor font size</b><div className="muted small">Applies to every code editor in the app.</div></div>
          <div className="row"><button className="btn sm" aria-label="Smaller" onClick={() => set({ editorFontSize: Math.max(11, s.editorFontSize - 1) })}>A−</button><b style={{ width: 40, textAlign: 'center' }}>{s.editorFontSize}px</b><button className="btn sm" aria-label="Larger" onClick={() => set({ editorFontSize: Math.min(24, s.editorFontSize + 1) })}>A+</button></div></div>
        <div className="setting"><div><b>Word wrap in the editor</b></div><Switch on={s.wordWrap} onChange={v => set({ wordWrap: v })} label="Word wrap" /></div>
        <div className="setting"><div><b>Autocomplete suggestions</b><div className="muted small">Turn off if you prefer to type everything yourself while learning.</div></div><Switch on={s.autocomplete} onChange={v => set({ autocomplete: v })} label="Autocomplete" /></div>
        <div className="setting"><div><b>Reduce motion</b></div><Switch on={s.reduceMotion} onChange={v => set({ reduceMotion: v })} label="Reduce motion" /></div>
      </section>

      <section className="card" style={{ marginBottom: 16, scrollMarginTop: 16 }} aria-labelledby="s-learn">
        <h2 id="s-learn">Learning</h2>
        <div className="setting"><div><b>Daily goal</b><div className="muted small">Number of learning tasks (lessons, exercises, quizzes, project steps) per day.</div></div>
          <div className="seg" role="group" aria-label="Daily goal">{[0, 1, 3, 5, 10].map(n => <button key={n} className={s.dailyGoal === n ? 'on' : ''} onClick={() => set({ dailyGoal: n })}>{n === 0 ? 'Off' : n}</button>)}</div></div>
        <div className="setting"><div><b>Your name</b></div><input className="input" style={{ width: 220 }} value={app.state.profile.name ?? ''} onChange={e => app.update(st => ({ ...st, profile: { ...st.profile, name: e.target.value } }))} /></div>
        <div className="setting"><div><b>Course recommendation</b><div className="muted small">Answer the welcome questions again.</div></div><button className="btn" onClick={() => app.update(st => ({ ...st, profile: { ...st.profile, onboarded: false } }))}>Retake onboarding</button></div>
      </section>

      <section className="card" style={{ marginBottom: 16, scrollMarginTop: 16 }} aria-labelledby="s-rt">
        <h2 id="s-rt">Runtimes</h2>
        <p className="muted small" style={{ marginTop: -6 }}>Only the tools for languages you use are downloaded. Downloads come from pinned, trusted sources and are verified with SHA-256 before use. Interrupted downloads resume automatically.</p>
        {rts.map(r => <RuntimeRow key={r.id} r={r} refresh={refresh} />)}
      </section>

      <LicenseSection />

      <section className="card" style={{ marginBottom: 16, scrollMarginTop: 16 }} aria-labelledby="s-data">
        <h2 id="s-data">Your data</h2>
        <div className="setting"><div><b>Data folder</b><div className="muted small mono" style={{ wordBreak: 'break-all' }}>{info?.userData}</div></div><button className="btn" onClick={() => api().openDataFolder()}>Open folder</button></div>
        <div className="setting"><div><b>Reset all progress</b><div className="muted small">Clears every course's progress, saved code and achievements. Settings are kept.</div></div>
          {!confirmAll ? <button className="btn danger" onClick={() => setConfirmAll(true)}>Reset everything…</button>
            : <span className="row"><button className="btn danger" onClick={() => { app.update(st => ({ ...DEFAULT_STATE, settings: st.settings, profile: { ...st.profile } })); setConfirmAll(false); app.toast({ title: 'All progress was reset' }); }}>Yes, erase it</button><button className="btn ghost" onClick={() => setConfirmAll(false)}>Cancel</button></span>}
        </div>
      </section>

      <section className="card" aria-labelledby="s-about">
        <h2 id="s-about">About & updates</h2>
        <div className="setting"><div><b>CODERA v{info?.version}</b><div className="muted small">Electron {info?.electron} · {info?.platform}-{info?.arch}</div></div><span className={`chip ${upd?.phase === 'up-to-date' ? 'full' : upd?.phase === 'offline' || upd?.phase === 'error' ? 'development' : ''}`}>{upd ? UPDATE_TEXT[upd.phase] ?? upd.phase : '…'}</span></div>
        <div className="setting"><div><b>Automatic updates</b><div className="muted small">CODERA checks GitHub Releases every time it starts. New versions download, are verified (SHA-512) and install automatically before the app opens. Your progress, code and settings are kept.</div></div></div>
        <div className="muted small">Course content: <span className="mono">{info?.contentDir}</span></div>
        <div className="muted small" style={{ marginTop: 8 }}>Keyboard: Ctrl+Enter run · Ctrl+Shift+Enter check · Ctrl+F find in editor · Tab/Shift+Tab indent · Alt+← back</div>
      </section>
      </div>
      </div>
    </div></div>
  );
}

const UPDATE_TEXT: Record<string, string> = {
  'up-to-date': 'Up to date', 'just-updated': 'Just updated', skipped: 'Dev build: checks off', offline: 'Offline at launch',
  error: 'Last check failed', checking: 'Checking…', downloading: 'Updating…', verifying: 'Updating…', installing: 'Updating…', restarting: 'Updating…',
};

function LicenseSection() {
  const [lic, setLic] = useState<{ email: string; verifiedAt: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string>();
  useEffect(() => { api().licenseInfo().then(setLic); }, []);
  async function deactivate() {
    if (!window.confirm('Deactivate CODERA on this computer? You can then activate your purchase on another computer. CODERA will close and ask for your order ID next time it opens here.')) return;
    setBusy(true);
    const res = await api().deactivateLicense();
    setBusy(false);
    if (res.ok) { setMsg('Deactivated. CODERA is closing — it will ask for your order ID next time it starts here.'); setLic(null); }
    else setMsg(res.message || 'Couldn’t deactivate. Check your internet connection.');
  }
  return (
    <section className="card" style={{ marginBottom: 16, scrollMarginTop: 16 }} aria-labelledby="s-licence">
      <h2 id="s-licence">Licence</h2>
      <div className="setting">
        <div>
          <b>{lic ? 'Activated on this computer' : 'Not activated'}</b>
          <div className="muted small">{lic ? <>Licensed to {lic.email || 'your purchase'} · verified {new Date(lic.verifiedAt).toLocaleDateString()}</> : msg || 'Development build — no purchase check.'}</div>
        </div>
        {lic && <button className="btn" disabled={busy} onClick={deactivate}>{busy ? <span className="spinner" /> : null} Move to another computer</button>}
      </div>
      {lic && msg && <div className="muted small">{msg}</div>}
    </section>
  );
}
