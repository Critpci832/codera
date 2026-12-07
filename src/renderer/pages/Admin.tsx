import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useApp } from '../lib/store';
import { api } from '../api';
import type { Course } from '../../shared/types';
import { ACHIEVEMENTS } from '../lib/progress';
import { Bar } from '../components/Ring';
import { LangBadge } from '../components/LangDropdown';
import { IconArrowLeft, IconCheck, IconReset, IconX, IconUser, IconAward, IconCards, IconFlame, IconShield, IconChevron, IconThumbUp, IconThumbDown, IconGift, IconCopy, IconSearch } from '../components/Icons';
import { levelOf } from '../lib/xp';

const ago = (iso?: string) => {
  if (!iso) return '—';
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (s < 90) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  if (s < 86400 * 30) return `${Math.round(s / 86400)} days ago`;
  return new Date(iso).toLocaleDateString();
};
const initials = (t: string) => (t || '?').replace(/@.*/, '').split(/[\s._-]+/).filter(Boolean).map(w => w[0]).join('').slice(0, 2).toUpperCase() || '?';
const DiscordLogo = () => <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20.3 4.4A19.6 19.6 0 0 0 15.4 3l-.6 1.3a18.2 18.2 0 0 0-5.6 0L8.6 3a19.5 19.5 0 0 0-4.9 1.4C.6 9 .1 13.6.3 18.1a19.7 19.7 0 0 0 6 3l1.3-2.1a12.8 12.8 0 0 1-2-1l.5-.4a14 14 0 0 0 11.8 0l.5.4c-.6.4-1.3.7-2 1l1.3 2.1a19.6 19.6 0 0 0 6-3c.4-5.2-.7-9.7-3.4-13.7zM8.5 15.4c-1.2 0-2.1-1.1-2.1-2.4s.9-2.4 2.1-2.4 2.2 1.1 2.1 2.4c0 1.3-.9 2.4-2.1 2.4zm7 0c-1.2 0-2.1-1.1-2.1-2.4s.9-2.4 2.1-2.4 2.2 1.1 2.1 2.4c0 1.3-.9 2.4-2.1 2.4z" /></svg>;

// Shared signed-in state, so the sidebar can show "Admin" while you're signed in.
let adminWho: string | null = null;
const adminListeners = new Set<() => void>();
const setAdmin = (who: string | null) => { adminWho = who; adminListeners.forEach(f => f()); };
let adminChecked = false;
export function useAdminSignedIn() {
  const [, force] = useState(0);
  useEffect(() => {
    const f = () => force(n => n + 1);
    adminListeners.add(f);
    if (!adminChecked) { adminChecked = true; api().adminStatus().then(s => setAdmin(s.signedIn ? s.who : null)); }
    return () => { adminListeners.delete(f); };
  }, []);
  return adminWho;
}
const signOut = async () => { await api().adminLogout(); setAdmin(null); };

/** Settings → Admin: sign in here, then open the dashboard. */
export function AdminSection() {
  const app = useApp();
  const who = useAdminSignedIn();
  if (!who) return <AdminLogin compact onDone={w => { setAdmin(w); app.go({ name: 'admin' } as any); }} />;
  return (
    <div className="admin-gate">
      <span className="admin-gate-ico"><IconShield size={22} /></span>
      <div style={{ flex: 1 }}><b>Signed in as {who}</b><div className="muted small">The admin dashboard shows every user, their progress and lesson feedback.</div></div>
      <button className="btn ghost" onClick={signOut}>Sign out</button>
      <button className="btn primary" onClick={() => app.go({ name: 'admin' } as any)}>Open dashboard</button>
    </div>
  );
}

/** The full-screen admin dashboard. */
export function AdminPage() {
  const app = useApp();
  const who = useAdminSignedIn();
  const [tab, setTab] = useState<'users' | 'feedback'>('users');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState<string>();
  const [selected, setSelected] = useState<string | null>(null);
  const [gift, setGift] = useState(false);
  const load = async () => {
    setErr(undefined);
    const r = await api().adminUsers();
    if (r?.code === 'unauthorized') return setAdmin(null);
    if (r?.ok) setRows(r.users); else setErr(r?.message || 'Couldn’t load users.');
  };
  useEffect(() => { if (who) load(); }, [who]);
  if (!who) return <div className="page"><div className="admin-login-page"><AdminLogin onDone={w => setAdmin(w)} /></div></div>;

  const week = Date.now() - 7 * 86400000;
  const all = rows ?? [];
  const kpis = [
    { n: all.length, l: 'Users', ico: <IconUser size={16} /> },
    { n: all.filter(u => u.lastSeen && Date.parse(u.lastSeen) > week).length, l: 'Active this week', ico: <IconFlame size={16} /> },
    { n: all.filter(u => u.type === 'purchase').length, l: 'Paid', ico: <IconCheck size={16} /> },
    { n: all.filter(u => u.type === 'gift').length, l: 'Gift codes', ico: <IconGift size={16} /> },
    { n: all.reduce((a, u) => a + (u.done ?? 0), 0), l: 'Tasks completed', ico: <IconCards size={16} /> },
  ];
  return (
    <div className="page admin-page"><div className="page-inner admin-inner">
      <header className="admin-header">
        <div>
          <div className="eyebrow">CODERA team</div>
          <h1 className="display">Admin</h1>
        </div>
        <div className="admin-header-right">
          <span className="admin-who"><IconShield size={14} /> {who}</span>
          <button className="btn ghost" onClick={() => { setRows(null); load(); }}><IconReset size={14} /> Refresh</button>
          <button className="btn ghost" onClick={signOut}>Sign out</button>
          <button className="btn primary" onClick={() => setGift(true)}><IconGift size={15} /> New gift code</button>
        </div>
      </header>

      <div className="admin-kpis">
        {kpis.map(k => <div key={k.l} className="admin-kpi"><span className="admin-kpi-ico">{k.ico}</span><b>{rows ? k.n.toLocaleString() : '–'}</b><span>{k.l}</span></div>)}
      </div>

      <div className="admin-tabbar" role="tablist">
        <button role="tab" className={tab === 'users' ? 'on' : ''} onClick={() => setTab('users')}>Users <span>{rows?.length ?? ''}</span></button>
        <button role="tab" className={tab === 'feedback' ? 'on' : ''} onClick={() => setTab('feedback')}>Lesson feedback</button>
      </div>

      {err && <div className="admin-err">{err}</div>}
      {tab === 'users' ? (
        <div className="admin-split">
          <AdminUserList rows={rows} selected={selected} onSelect={setSelected} />
          <div className="admin-detail">
            {selected ? <AdminUser key={selected} purchase={selected} onBack={() => { setSelected(null); load(); }} onChanged={load} onSignedOut={() => setAdmin(null)} />
              : <div className="admin-empty"><span className="admin-empty-ico"><IconUser size={26} /></span><b>Select a user</b><span>Their progress, activity and admin actions appear here.</span></div>}
          </div>
        </div>
      ) : <AdminFeedback onSignedOut={() => setAdmin(null)} />}

      {gift && <GiftModal onClose={() => setGift(false)} onCreated={load} />}
    </div></div>
  );
}

function AdminLogin({ onDone, compact }: { onDone: (who: string) => void; compact?: boolean }) {
  const [user, setUser] = useState('');
  const [pass, setPass] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState<'pw' | 'discord' | null>(null);
  const [err, setErr] = useState<string>();
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !pass) return;
    setBusy('pw'); setErr(undefined);
    const r = await api().adminLogin(user, pass);
    setBusy(null);
    if (r.ok) onDone(r.who || user); else { setErr(r.message || 'Sign-in failed.'); setPass(''); }
  };
  const discord = async () => {
    setBusy('discord'); setErr(undefined);
    const r = await api().adminDiscord();
    setBusy(null);
    if (r.ok) onDone(r.who || 'Discord'); else if (r.message !== 'Cancelled.') setErr(r.message);
  };
  return (
    <div className={`admin-login ${compact ? 'compact' : ''}`}>
      <div className="admin-login-card">
        <div className="admin-login-ico"><IconShield size={26} /></div>
        <h3>Admin sign-in</h3>
        <p className="muted small">For the CODERA team only. Your details are checked by the CODERA server.</p>
        <form onSubmit={submit} className="stack" style={{ gap: 12 }}>
          <label className="field"><span>Username</span><input className="input" autoComplete="username" value={user} onChange={e => setUser(e.target.value)} disabled={!!busy} /></label>
          <label className="field"><span>Password</span>
            <div className="pw-wrap">
              <input className="input" type={show ? 'text' : 'password'} autoComplete="current-password" value={pass} onChange={e => setPass(e.target.value)} disabled={!!busy} />
              <button type="button" className="pw-toggle" onClick={() => setShow(!show)}>{show ? 'Hide' : 'Show'}</button>
            </div>
          </label>
          {err && <div className="admin-err"><IconX size={14} /> {err}</div>}
          <button className="btn primary lg" type="submit" disabled={!!busy || !user || !pass}>{busy === 'pw' ? <span className="spinner" /> : null} Sign in</button>
        </form>
        <div className="admin-or"><span>or</span></div>
        {busy === 'discord' ? (
          <div className="admin-wait"><span className="spinner" /> Finish signing in to Discord in your browser…<button className="btn sm ghost" onClick={() => api().adminDiscordCancel()}>Cancel</button></div>
        ) : (
          <button className="btn lg discord-btn" onClick={discord} disabled={!!busy}><DiscordLogo /> Sign in with Discord</button>
        )}
      </div>
    </div>
  );
}

type Row = { banned?: boolean; giftExpires?: string | null; purchase: string; type: 'purchase' | 'gift'; email?: string; name?: string; giftName?: string; giftActive?: boolean; activated?: boolean; activatedAt?: string; lastSeen?: string; version?: string; done?: number; courses?: number; country?: string; synced?: boolean };

function AdminUserList({ rows, selected, onSelect }: { rows: Row[] | null; selected: string | null; onSelect: (id: string) => void }) {
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<'all' | 'purchase' | 'gift' | 'active'>('all');
  const week = Date.now() - 7 * 86400000;
  const shown = (rows ?? []).filter(u => {
    if (filter === 'purchase' && u.type !== 'purchase') return false;
    if (filter === 'gift' && u.type !== 'gift') return false;
    if (filter === 'active' && !(u.lastSeen && Date.parse(u.lastSeen) > week)) return false;
    return `${u.name ?? ''} ${u.email ?? ''} ${u.giftName ?? ''} ${u.purchase}`.toLowerCase().includes(q.toLowerCase());
  });
  return (
    <div className="admin-list-panel">
      <div className="admin-search"><IconSearch size={15} /><input placeholder="Search name, email or code" value={q} onChange={e => setQ(e.target.value)} /></div>
      <div className="admin-filters">
        {(['all', 'purchase', 'gift', 'active'] as const).map(f => <button key={f} className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>{{ all: 'All', purchase: 'Paid', gift: 'Gifts', active: 'Active' }[f]}</button>)}
      </div>
      <div className="admin-list">
        {rows === null ? [0, 1, 2].map(i => <div key={i} className="skeleton" style={{ height: 58, borderRadius: 12 }} />)
          : shown.length === 0 ? <div className="muted small" style={{ padding: 20, textAlign: 'center' }}>{rows.length ? 'No users match.' : 'No users yet.'}</div>
          : shown.map(u => {
            const title = u.name || u.giftName || u.email || u.purchase;
            const status = u.banned ? 'banned' : u.type === 'gift' && u.giftActive === false ? 'off' : u.lastSeen && Date.parse(u.lastSeen) > week ? 'active' : u.activated ? 'idle' : 'unused';
            return (
              <button key={u.purchase} className={`admin-row ${selected === u.purchase ? 'sel' : ''} ${status === 'off' || status === 'banned' ? 'off' : ''}`} onClick={() => onSelect(u.purchase)}>
                <span className="admin-avatar">{initials(title)}<i className={`st ${status}`} /></span>
                <span className="admin-row-main">
                  <b>{title}</b>
                  <span>{u.type === 'gift' ? 'Gift' : 'Paid'} · {u.done ?? 0} tasks{u.banned ? ' · banned' : status === 'off' ? ' · off' : ''}</span>
                </span>
                <span className="admin-row-when">{u.lastSeen ? ago(u.lastSeen) : u.activated ? 'activated' : 'not used'}</span>
              </button>
            );
          })}
      </div>
    </div>
  );
}

function AdminUser({ purchase, onBack, onSignedOut, onChanged }: { purchase: string; onBack: () => void; onSignedOut: () => void; onChanged?: () => void }) {
  const app = useApp();
  const [d, setD] = useState<any>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [course, setCourse] = useState<Course | null>(null);
  const [banOpen, setBanOpen] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const load = async () => {
    const r = await api().adminUser(purchase);
    if (r?.code === 'unauthorized') return onSignedOut();
    setD(r);
  };
  useEffect(() => { load(); }, [purchase]);
  useEffect(() => { setCourse(null); if (open) app.getCourse(open).then(setCourse).catch(() => {}); }, [open]);
  const p = d?.progress;
  const act = async (action: string, confirmText?: string, why?: string, days?: number) => {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(action);
    const r = await api().adminAction(purchase, action, why, days);
    if (r?.ok && action === 'ban') { setBanOpen(false); setReason(''); }
    if (r?.ok && action === 'gift_rename') setRenaming(null);
    if (r?.ok && action === 'gift_delete') { setBusy(null); app.toast({ title: 'Gift code deleted', kind: 'success' }); onBack(); return; }
    setBusy(null);
    if (r?.ok) { app.toast({ title: 'Done', kind: 'success' }); load(); onChanged?.(); } else app.toast({ title: 'Couldn’t do that', body: r?.message });
  };
  const days = useMemo(() => {
    const out: { d: string; n: number }[] = [];
    for (let i = 83; i >= 0; i--) { const dt = new Date(Date.now() - i * 86400000); const k = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`; out.push({ d: k, n: p?.activity?.[k] ?? 0 }); }
    return out;
  }, [p]);
  if (!d) return <div className="stack" style={{ gap: 12 }}><div className="skeleton" style={{ height: 96, borderRadius: 16 }} /><div className="skeleton" style={{ height: 44 }} /><div className="skeleton" style={{ height: 180, borderRadius: 16 }} /></div>;
  if (!d.ok) return <div className="admin-err">{d.message}</div>;
  const isGift = purchase.startsWith('gift_');
  const title = p?.name || d.gift?.name || d.email || 'Unknown user';
  const courses = Object.entries(p?.courses ?? {}) as [string, any][];
  const totalDone = courses.reduce((a, [, c]) => a + (c.done?.length ?? 0), 0);
  const achievements = Object.keys(p?.achievements ?? {});
  const acc = p?.review?.answered ? Math.round(100 * p.review.correct / p.review.answered) : null;
  let streak = 0;
  for (let i = days.length - 1; i >= 0; i--) { if (days[i].n > 0) streak++; else if (i < days.length - 1) break; }

  return (
    <div className="admin-user">
      <div className="admin-user-head">
        <span className="admin-avatar lg">{initials(title)}</span>
        <div style={{ flex: 1, minWidth: 0 }}>
          {renaming !== null ? (
            <form className="row" style={{ gap: 6, marginBottom: 4 }} onSubmit={e => { e.preventDefault(); if (renaming.trim()) act('gift_rename', undefined, renaming.trim()); }}>
              <input className="input" autoFocus maxLength={60} value={renaming} onChange={e => setRenaming(e.target.value)} placeholder="Who it’s for" />
              <button className="btn sm primary" type="submit" disabled={!renaming.trim() || !!busy}>Save</button>
              <button className="btn sm ghost" type="button" onClick={() => setRenaming(null)}>Cancel</button>
            </form>
          ) : (
            <h3>{title}{isGift && <button className="btn sm ghost" style={{ marginLeft: 8, verticalAlign: 'middle' }} onClick={() => setRenaming(d.gift?.name || '')}>Rename</button>}</h3>
          )}
          <div className="muted small">{d.email || (isGift ? 'Gift code' : '')}{p?.experience ? ` · ${p.experience}` : ''}{p?.goals?.length ? ` · wants: ${p.goals.join(', ')}` : ''}</div>
          <div className="mono small muted" style={{ marginTop: 4, wordBreak: 'break-all' }}>{isGift ? purchase.slice(5) : purchase}</div>
        <div className="admin-chips">
          {d.ban && <span className="chip development">Banned</span>}
          {isGift && <span className={`chip ${d.gift?.active === false ? 'development' : 'full'}`}>{d.gift?.active === false ? 'Switched off' : 'Gift active'}</span>}
          {isGift && <span className={`chip ${d.gift?.expires && Date.parse(d.gift.expires) < Date.now() ? 'development' : ''}`}>{d.gift?.expires ? `${Date.parse(d.gift.expires) < Date.now() ? 'Expired' : 'Expires'} ${new Date(d.gift.expires).toLocaleDateString()}` : 'Never expires'}</span>}
          {p?.xp !== undefined && <span className="chip early">Level {levelOf(p.xp).level} · {p.xp.toLocaleString()} XP</span>}
          <span className={`chip ${d.activated ? 'full' : ''}`}>{d.activated ? `Activated ${ago(d.activatedAt)}` : 'Not activated'}</span>
          {p?.server?.lastSeen && <span className="admin-seen">Last seen {ago(p.server.lastSeen)} · v{p.version}{p.server.country ? ` · ${p.server.country}` : ''}</span>}
        </div>
        </div>
      </div>

      <div className="admin-actions">
        {isGift && (d.gift?.active === false
          ? <button className="btn" disabled={!!busy} onClick={() => act('gift_on')}><IconCheck size={14} /> Turn gift back on</button>
          : <button className="btn danger" disabled={!!busy} onClick={() => act('gift_off', 'Switch off this gift code? They’ll be locked out next time CODERA checks in (within a few hours).')}><IconX size={14} /> Revoke access</button>)}
        {isGift && <button className="btn" disabled={!!busy} onClick={() => act('gift_extend', undefined, undefined, 30)}>+30 days</button>}
        {isGift && d.gift?.expires && <button className="btn ghost" disabled={!!busy} onClick={() => act('gift_extend', 'Remove the expiry date? The code will work until you revoke it.', undefined, 0)}>Never expire</button>}
        {d.activated && <button className="btn" disabled={!!busy} onClick={() => act('reset_computer', 'Free this licence from its computer? It can then be activated on any computer (for example after a new PC). The current computer will lock at its next check-in.')}>Reset computer</button>}
        {d.moves && <button className="btn ghost" disabled={!!busy} onClick={() => act('reset_moves')}>Reset moves ({d.moves.count} used)</button>}
        <span className="spacer" />
        {isGift && <button className="btn danger" disabled={!!busy} onClick={() => act('gift_delete', d.activated
          ? 'Delete this gift code? Someone has activated it, so they will be locked out. This can’t be undone (you can make a new code).'
          : 'Delete this gift code? It hasn’t been used yet. This can’t be undone.')}>Delete code</button>}
        {d.ban ? <button className="btn" disabled={!!busy} onClick={() => act('unban', 'Lift this ban? They can use CODERA again straight away.')}><IconCheck size={14} /> Lift ban</button>
          : !banOpen && <button className="btn danger" disabled={!!busy} onClick={() => setBanOpen(true)}>Ban…</button>}
      </div>

      {d.ban && (
        <div className="admin-ban-note">
          <b>Banned {ago(d.ban.at)}{d.ban.by ? ` by ${d.ban.by.replace(/^\w+:/, '')}` : ''}</b>
          <div>They see: “Your CODERA access has been suspended. Reason: {d.ban.reason}”</div>
        </div>
      )}

      {banOpen && (
        <form className="admin-ban" onSubmit={e => { e.preventDefault(); if (reason.trim()) act('ban', undefined, reason.trim()); }}>
          <b>Ban {title}</b>
          <label className="field">
            <span>Reason (they’ll see this)</span>
            <textarea className="input" rows={3} maxLength={300} autoFocus value={reason} placeholder="e.g. Sharing your licence with other people" onChange={e => setReason(e.target.value)} />
          </label>
          <div className="muted small">Locks them out within a few hours (straight away when they next open CODERA). {isGift ? '' : 'This is a paid purchase: consider refunding it in Stripe, since banning doesn’t give their money back.'}</div>
          <div className="row">
            <button className="btn danger solid" type="submit" disabled={!reason.trim() || !!busy}>{busy === 'ban' ? <span className="spinner" /> : null} Ban</button>
            <button className="btn ghost" type="button" onClick={() => { setBanOpen(false); setReason(''); }}>Cancel</button>
            <span className="muted small" style={{ marginLeft: 'auto' }}>{reason.length}/300</span>
          </div>
        </form>
      )}

      {!p ? (
        <div className="settings-callout" style={{ marginTop: 14 }}><IconUser size={18} /><div><b>No progress received yet</b><div className="muted small">Progress appears once they open CODERA 1.6.0 or later while online.</div></div></div>
      ) : (
        <>
          <div className="admin-tiles" style={{ marginTop: 14 }}>
            <div><b>{totalDone}</b><span>tasks completed</span></div>
            <div><b>{courses.length}</b><span>courses started</span></div>
            <div><b>{streak}</b><span>day streak</span></div>
            <div><b>{achievements.length}/{ACHIEVEMENTS.length}</b><span>achievements</span></div>
            <div><b>{Object.keys(p.certificates ?? {}).length}</b><span>certificates</span></div>
            <div><b>{acc === null ? '—' : `${acc}%`}</b><span>review accuracy</span></div>
          </div>

          <h4 className="admin-h"><IconFlame size={14} /> Activity · last 12 weeks</h4>
          <div className="admin-heat">{days.map(x => <i key={x.d} title={`${x.d}: ${x.n}`} className={x.n === 0 ? '' : x.n < 3 ? 'l1' : x.n < 6 ? 'l2' : 'l3'} />)}</div>

          <h4 className="admin-h">Courses</h4>
          <div className="stack" style={{ gap: 8 }}>
            {courses.length === 0 && <div className="muted small">No courses started.</div>}
            {courses.map(([id, c]) => {
              const sum = app.catalog.courses.find(x => x.id === id);
              const lang = sum ? app.language(sum.language) : undefined;
              const done = new Map<string, any[]>((c.done ?? []).map((x: any[]) => [x[0], x]));
              const pct = sum ? done.size / sum.lessonCount : 0;
              const isOpen = open === id;
              return (
                <div key={id} className="admin-course">
                  <button className="admin-course-head" onClick={() => setOpen(isOpen ? null : id)}>
                    {lang && <LangBadge l={lang} sm />}
                    <span style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
                      <b>{sum?.title ?? id}</b>
                      <Bar value={pct} />
                    </span>
                    <span className="muted small" style={{ minWidth: 90, textAlign: 'right' }}>{done.size}/{sum?.lessonCount ?? '?'} · {Math.round(pct * 100)}%</span>
                    {p.certificates?.[id] && <span title="Certificate earned"><IconAward size={16} /></span>}
                    <span className={`chev ${isOpen ? 'open' : ''}`}><IconChevron size={16} /></span>
                  </button>
                  {isOpen && (
                    <div className="admin-course-body">
                      <div className="muted small" style={{ marginBottom: 8 }}>Started {ago(c.startedAt)}{c.lastLessonId ? ` · last opened: ${c.lastLessonId}` : ''}</div>
                      {!course ? <div className="skeleton" style={{ height: 80 }} /> : course.modules.map(m => (
                        <div key={m.id} className="admin-module">
                          <div className="admin-module-title">{m.title} <span className="muted small">{m.lessons.filter(l => done.has(l.id)).length}/{m.lessons.length}</span></div>
                          {m.lessons.map(l => {
                            const x = done.get(l.id);
                            const started = (c.started ?? []).includes(l.id);
                            return (
                              <div key={l.id} className={`admin-lesson ${x ? 'done' : started ? 'started' : ''}`}>
                                <span className="dot">{x ? <IconCheck size={11} /> : null}</span>
                                <span style={{ flex: 1 }}>{l.title}</span>
                                {x && <span className="muted small">{x[2] ? `${x[2]} tries` : ''}{x[3] ? ` · ${x[3]} hints` : ''}{x[4] ? ' · viewed solution' : ''}{c.scores?.[l.id] !== undefined ? ` · score ${c.scores[l.id]}` : ''} · {ago(x[1])}</span>}
                                {!x && started && <span className="muted small">in progress</span>}
                              </div>
                            );
                          })}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <h4 className="admin-h"><IconAward size={14} /> Achievements</h4>
          <div className="row wrap">
            {achievements.length === 0 && <span className="muted small">None yet.</span>}
            {achievements.map(id => <span key={id} className="pill-btn on" title={ACHIEVEMENTS.find(a => a.id === id)?.desc}>{ACHIEVEMENTS.find(a => a.id === id)?.title ?? id}</span>)}
          </div>

          <h4 className="admin-h"><IconCards size={14} /> Review</h4>
          <div className="muted small">{p.review?.sessions ?? 0} sessions · {p.review?.answered ?? 0} answers · {p.review?.mastered ?? 0} questions mastered</div>
        </>
      )}
    </div>
  );
}

/** Makes a new gift code on the server and shows it, ready to copy. */
function GiftModal({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const app = useApp();
  const [name, setName] = useState('');
  const [days, setDays] = useState(0);
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<{ code: string; expires?: string } | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  useEffect(() => { const t = setTimeout(() => nameRef.current?.focus(), 60); const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', h); return () => { clearTimeout(t); window.removeEventListener('keydown', h); }; }, []);
  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const r = await api().adminGiftCreate(name.trim(), days);
    setBusy(false);
    if (r?.ok) { setMade({ code: r.code, expires: r.gift?.expires }); onCreated(); }
    else app.toast({ title: 'Couldn’t create the code', body: r?.message });
  };
  const copy = (t: string) => { navigator.clipboard.writeText(t).then(() => app.toast({ title: 'Copied', kind: 'success' })); };
  return createPortal(
    <div className="backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal gift-modal" role="dialog" aria-modal="true" aria-label="New gift code">
        <div className="gift-modal-head"><span className="gift-modal-ico"><IconGift size={20} /></span><div><h2>{made ? 'Gift code ready' : 'New gift code'}</h2><div className="muted small">{made ? (name ? `For ${name}` : 'Share it with the person') : 'Free access you can switch off any time.'}</div></div></div>
        {made ? (
          <>
            <div className="gift-code"><span className="mono">{made.code}</span><button className="btn sm" onClick={() => copy(made.code)}><IconCopy size={14} /> Copy</button></div>
            <p className="muted small" style={{ margin: 0 }}>{made.expires ? `Works until ${new Date(made.expires).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}.` : 'Works until you revoke it.'} They enter it on the verification screen instead of an order ID, and it works on one computer.</p>
            <div className="row" style={{ justifyContent: 'flex-end' }}><button className="btn" onClick={() => { setMade(null); setName(''); setTimeout(() => nameRef.current?.focus(), 50); }}>Make another</button><button className="btn primary" onClick={onClose}>Done</button></div>
          </>
        ) : (
          <form onSubmit={create} className="stack" style={{ gap: 14 }}>
            <label className="field"><span>Who it’s for</span><input ref={nameRef} className="input" maxLength={60} placeholder="e.g. Sam (tester)" value={name} onChange={e => setName(e.target.value)} /></label>
            <div className="field"><span>Lasts</span>
              <div className="gift-days">{[[7, '7 days'], [30, '30 days'], [90, '90 days'], [0, 'Forever']].map(([d, l]) => <button type="button" key={d} className={days === d ? 'on' : ''} onClick={() => setDays(d as number)}>{l}</button>)}</div>
            </div>
            <div className="row" style={{ justifyContent: 'flex-end' }}><button className="btn ghost" type="button" onClick={onClose}>Cancel</button><button className="btn primary" type="submit" disabled={busy}>{busy ? <span className="spinner" /> : <IconGift size={14} />} Create code</button></div>
          </form>
        )}
      </div>
    </div>,
    document.body,
  );
}

/** Thumbs up / down per lesson, worst first, with what people wrote. */
function AdminFeedback({ onSignedOut }: { onSignedOut: () => void }) {
  const app = useApp();
  const [rows, setRows] = useState<any[] | null>(null);
  const [err, setErr] = useState<string>();
  const [titles, setTitles] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<string | null>(null);
  const [onlyBad, setOnlyBad] = useState(false);
  useEffect(() => {
    api().adminRatings().then(async r => {
      if (r?.code === 'unauthorized') return onSignedOut();
      if (!r?.ok) { setErr(r?.message || 'Couldn’t load feedback.'); return; }
      setRows(r.lessons);
      const t: Record<string, string> = {};
      for (const cid of [...new Set<string>(r.lessons.map((l: any) => l.course))]) {
        try { const c = await app.getCourse(cid); for (const m of c.modules) for (const l of m.lessons) t[`${cid}:${l.id}`] = l.title; } catch { /* course not available */ }
      }
      setTitles(t);
    });
  }, []);
  if (err) return <div className="admin-err" style={{ marginTop: 14 }}>{err}</div>;
  if (!rows) return <div className="skeleton" style={{ height: 220, marginTop: 14 }} />;
  const sorted = [...rows].filter(l => !onlyBad || l.down > 0).sort((a, b) => (b.down - b.up) - (a.down - a.up) || b.down - a.down);
  const up = rows.reduce((a, l) => a + l.up, 0), down = rows.reduce((a, l) => a + l.down, 0);
  return (
    <>
      <div className="admin-tiles">
        <div><b>{rows.length}</b><span>lessons rated</span></div>
        <div><b>{up}</b><span>thumbs up</span></div>
        <div><b>{down}</b><span>thumbs down</span></div>
        <div><b>{rows.reduce((a, l) => a + l.comments.length, 0)}</b><span>comments</span></div>
      </div>
      <div className="row" style={{ margin: '12px 0' }}>
        <button className={`pill-btn ${!onlyBad ? 'on' : ''}`} onClick={() => setOnlyBad(false)}>All rated lessons</button>
        <button className={`pill-btn ${onlyBad ? 'on' : ''}`} onClick={() => setOnlyBad(true)}>Has thumbs down</button>
      </div>
      {sorted.length === 0 ? <div className="muted" style={{ padding: 20, textAlign: 'center' }}>No ratings yet. They appear when learners rate a lesson they’ve finished.</div> : (
        <div className="stack" style={{ gap: 6 }}>
          {sorted.map(l => {
            const id = `${l.course}:${l.lesson}`;
            const sum = app.catalog.courses.find(c => c.id === l.course);
            const lang = sum ? app.language(sum.language) : undefined;
            const total = l.up + l.down;
            return (
              <div key={id} className="admin-course">
                <button className="admin-course-head" onClick={() => setOpen(open === id ? null : id)}>
                  {lang && <LangBadge l={lang} sm />}
                  <span style={{ flex: 1, minWidth: 0, textAlign: 'left' }}><b>{titles[id] ?? l.lesson}</b><div className="muted small">{sum?.title ?? l.course}{l.last ? ` · last rated ${ago(l.last)}` : ''}</div></span>
                  <span className="rate-count up"><IconThumbUp size={14} /> {l.up}</span>
                  <span className="rate-count down"><IconThumbDown size={14} /> {l.down}</span>
                  <span className="rate-bar" title={`${Math.round((l.up / Math.max(1, total)) * 100)}% positive`}><i style={{ width: `${(l.up / Math.max(1, total)) * 100}%` }} /></span>
                  {l.comments.length > 0 && <span className={`chev ${open === id ? 'open' : ''}`}><IconChevron size={16} /></span>}
                </button>
                {open === id && (
                  <div className="admin-course-body">
                    {l.comments.length === 0 ? <div className="muted small">No comments.</div> : l.comments.map((c: any, i: number) => (
                      <div key={i} className="admin-comment">
                        <span className={`rate-count ${c.r === 1 ? 'up' : 'down'}`}>{c.r === 1 ? <IconThumbUp size={13} /> : <IconThumbDown size={13} />}</span>
                        <div style={{ flex: 1 }}><div>{c.c}</div><div className="muted small">{c.n || 'Someone'} · {ago(c.at)}</div></div>
                      </div>
                    ))}
                    <button className="btn sm ghost" style={{ marginTop: 8 }} onClick={() => app.go({ name: 'lesson', courseId: l.course, lessonId: l.lesson })}>Open this lesson</button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
