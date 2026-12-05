import React, { useEffect, useMemo, useState } from 'react';
import { useApp } from '../lib/store';
import { api } from '../api';
import type { Course } from '../../shared/types';
import { ACHIEVEMENTS } from '../lib/progress';
import { Bar } from '../components/Ring';
import { LangBadge } from '../components/LangDropdown';
import { IconArrowLeft, IconCheck, IconReset, IconX, IconUser, IconAward, IconCards, IconFlame, IconShield, IconChevron } from '../components/Icons';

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

export function AdminSection() {
  const [st, setSt] = useState<{ signedIn: boolean; who: string | null } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  useEffect(() => { api().adminStatus().then(setSt); }, []);
  if (!st) return <div className="skeleton" style={{ height: 200, marginTop: 14 }} />;
  if (!st.signedIn) return <AdminLogin onDone={who => setSt({ signedIn: true, who })} />;
  const signOut = async () => { await api().adminLogout(); setSt({ signedIn: false, who: null }); setSelected(null); };
  return (
    <div className="admin">
      <div className="admin-bar">
        <span className="admin-who"><IconShield size={15} /> Signed in as <b>{st.who}</b></span>
        <button className="btn sm ghost" onClick={signOut}>Sign out</button>
      </div>
      {selected ? <AdminUser purchase={selected} onBack={() => setSelected(null)} onSignedOut={() => setSt({ signedIn: false, who: null })} />
        : <AdminUsers onOpen={setSelected} onSignedOut={() => setSt({ signedIn: false, who: null })} />}
    </div>
  );
}

function AdminLogin({ onDone }: { onDone: (who: string) => void }) {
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
    <div className="admin-login">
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

type Row = { banned?: boolean; purchase: string; type: 'purchase' | 'gift'; email?: string; name?: string; giftName?: string; giftActive?: boolean; activated?: boolean; activatedAt?: string; lastSeen?: string; version?: string; done?: number; courses?: number; country?: string; synced?: boolean };

function AdminUsers({ onOpen, onSignedOut }: { onOpen: (id: string) => void; onSignedOut: () => void }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState<string>();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<'all' | 'purchase' | 'gift' | 'active'>('all');
  const load = async () => {
    setErr(undefined);
    const r = await api().adminUsers();
    if (r?.code === 'unauthorized') return onSignedOut();
    if (r?.ok) setRows(r.users); else setErr(r?.message || 'Couldn’t load users.');
  };
  useEffect(() => { load(); }, []);
  const week = Date.now() - 7 * 86400000;
  const shown = (rows ?? []).filter(u => {
    if (filter === 'purchase' && u.type !== 'purchase') return false;
    if (filter === 'gift' && u.type !== 'gift') return false;
    if (filter === 'active' && !(u.lastSeen && Date.parse(u.lastSeen) > week)) return false;
    const t = `${u.name ?? ''} ${u.email ?? ''} ${u.giftName ?? ''} ${u.purchase}`.toLowerCase();
    return t.includes(q.toLowerCase());
  });
  const total = rows?.length ?? 0;
  const active = rows?.filter(u => u.lastSeen && Date.parse(u.lastSeen) > week).length ?? 0;
  const gifts = rows?.filter(u => u.type === 'gift').length ?? 0;
  const lessons = rows?.reduce((a, u) => a + (u.done ?? 0), 0) ?? 0;
  return (
    <>
      <div className="admin-tiles">
        <div><b>{total}</b><span>users</span></div>
        <div><b>{active}</b><span>active this week</span></div>
        <div><b>{gifts}</b><span>gift codes</span></div>
        <div><b>{lessons}</b><span>tasks completed</span></div>
      </div>
      <div className="row wrap" style={{ margin: '14px 0 10px' }}>
        <input className="input" style={{ flex: 1, minWidth: 200 }} placeholder="Search name, email or code" value={q} onChange={e => setQ(e.target.value)} />
        <button className="btn" onClick={() => { setRows(null); load(); }}><IconReset size={14} /> Refresh</button>
      </div>
      <div className="row wrap" style={{ marginBottom: 12 }}>
        {(['all', 'purchase', 'gift', 'active'] as const).map(f => <button key={f} className={`pill-btn ${filter === f ? 'on' : ''}`} onClick={() => setFilter(f)}>{{ all: 'All', purchase: 'Paid', gift: 'Gift codes', active: 'Active this week' }[f]}</button>)}
      </div>
      {err && <div className="admin-err">{err}</div>}
      {rows === null && !err ? <div className="skeleton" style={{ height: 220 }} />
        : shown.length === 0 ? <div className="muted" style={{ padding: 20, textAlign: 'center' }}>{total ? 'No users match.' : 'No users yet.'}</div>
        : (
          <div className="admin-list">
            {shown.map(u => {
              const title = u.name || u.giftName || u.email || u.purchase;
              const off = (u.type === 'gift' && u.giftActive === false) || !!u.banned;
              return (
                <button key={u.purchase} className={`admin-row ${off ? 'off' : ''}`} onClick={() => onOpen(u.purchase)}>
                  <span className="admin-avatar">{initials(title)}</span>
                  <span className="admin-row-main">
                    <b>{title}</b>
                    <span className="muted small">{u.type === 'gift' ? u.purchase.slice(5) : u.email || u.purchase.slice(0, 18) + '…'}</span>
                  </span>
                  {u.banned && <span className="chip development">Banned</span>}
                  <span className={`chip ${u.type === 'gift' ? (u.giftActive === false ? 'development' : 'early') : 'full'}`}>{u.type === 'gift' ? (u.giftActive === false ? 'Gift · off' : 'Gift') : 'Paid'}</span>
                  <span className="admin-row-stat"><b>{u.done ?? 0}</b><span>tasks</span></span>
                  <span className="admin-row-stat"><b>{u.lastSeen ? ago(u.lastSeen) : u.activated ? 'activated' : 'not used'}</b><span>{u.lastSeen ? `v${u.version || '?'}${u.country ? ' · ' + u.country : ''}` : u.activatedAt ? ago(u.activatedAt) : ''}</span></span>
                </button>
              );
            })}
          </div>
        )}
    </>
  );
}

function AdminUser({ purchase, onBack, onSignedOut }: { purchase: string; onBack: () => void; onSignedOut: () => void }) {
  const app = useApp();
  const [d, setD] = useState<any>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [course, setCourse] = useState<Course | null>(null);
  const [banOpen, setBanOpen] = useState(false);
  const [reason, setReason] = useState('');
  const load = async () => {
    const r = await api().adminUser(purchase);
    if (r?.code === 'unauthorized') return onSignedOut();
    setD(r);
  };
  useEffect(() => { load(); }, [purchase]);
  useEffect(() => { setCourse(null); if (open) app.getCourse(open).then(setCourse).catch(() => {}); }, [open]);
  const p = d?.progress;
  const act = async (action: string, confirmText?: string, why?: string) => {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(action);
    const r = await api().adminAction(purchase, action, why);
    if (r?.ok && action === 'ban') { setBanOpen(false); setReason(''); }
    setBusy(null);
    if (r?.ok) { app.toast({ title: 'Done', kind: 'success' }); load(); } else app.toast({ title: 'Couldn’t do that', body: r?.message });
  };
  const days = useMemo(() => {
    const out: { d: string; n: number }[] = [];
    for (let i = 83; i >= 0; i--) { const dt = new Date(Date.now() - i * 86400000); const k = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`; out.push({ d: k, n: p?.activity?.[k] ?? 0 }); }
    return out;
  }, [p]);
  if (!d) return <div className="skeleton" style={{ height: 300 }} />;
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
      <button className="btn ghost sm" onClick={onBack} style={{ marginBottom: 10 }}><IconArrowLeft size={14} /> All users</button>
      <div className="admin-user-head">
        <span className="admin-avatar lg">{initials(title)}</span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <h3>{title}</h3>
          <div className="muted small">{d.email || (isGift ? 'Gift code' : '')}{p?.experience ? ` · ${p.experience}` : ''}{p?.goals?.length ? ` · wants: ${p.goals.join(', ')}` : ''}</div>
          <div className="mono small muted" style={{ marginTop: 4, wordBreak: 'break-all' }}>{isGift ? purchase.slice(5) : purchase}</div>
        </div>
        <div className="stack" style={{ gap: 6, alignItems: 'flex-end' }}>
          {d.ban && <span className="chip development">Banned</span>}
          {isGift && <span className={`chip ${d.gift?.active === false ? 'development' : 'full'}`}>{d.gift?.active === false ? 'Switched off' : 'Gift active'}</span>}
          <span className={`chip ${d.activated ? 'full' : ''}`}>{d.activated ? `Activated ${ago(d.activatedAt)}` : 'Not activated'}</span>
          {p?.server?.lastSeen && <span className="muted small">Last seen {ago(p.server.lastSeen)} · v{p.version}{p.server.country ? ` · ${p.server.country}` : ''}</span>}
        </div>
      </div>

      <div className="admin-actions">
        {isGift && (d.gift?.active === false
          ? <button className="btn" disabled={!!busy} onClick={() => act('gift_on')}><IconCheck size={14} /> Turn gift back on</button>
          : <button className="btn danger" disabled={!!busy} onClick={() => act('gift_off', 'Switch off this gift code? They’ll be locked out next time CODERA checks in (within a few hours).')}><IconX size={14} /> Revoke access</button>)}
        {d.activated && <button className="btn" disabled={!!busy} onClick={() => act('reset_computer', 'Free this licence from its computer? It can then be activated on any computer (for example after a new PC). The current computer will lock at its next check-in.')}>Reset computer</button>}
        {d.moves && <button className="btn ghost" disabled={!!busy} onClick={() => act('reset_moves')}>Reset moves ({d.moves.count} used)</button>}
        <span className="spacer" />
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

          <h4 className="settings-sub"><IconFlame size={14} /> Activity (last 12 weeks)</h4>
          <div className="admin-heat">{days.map(x => <i key={x.d} title={`${x.d}: ${x.n}`} className={x.n === 0 ? '' : x.n < 3 ? 'l1' : x.n < 6 ? 'l2' : 'l3'} />)}</div>

          <h4 className="settings-sub">Courses</h4>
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

          <h4 className="settings-sub"><IconAward size={14} /> Achievements</h4>
          <div className="row wrap">
            {achievements.length === 0 && <span className="muted small">None yet.</span>}
            {achievements.map(id => <span key={id} className="pill-btn on" title={ACHIEVEMENTS.find(a => a.id === id)?.desc}>{ACHIEVEMENTS.find(a => a.id === id)?.title ?? id}</span>)}
          </div>

          <h4 className="settings-sub"><IconCards size={14} /> Review</h4>
          <div className="muted small">{p.review?.sessions ?? 0} sessions · {p.review?.answered ?? 0} answers · {p.review?.mastered ?? 0} questions mastered</div>
        </>
      )}
    </div>
  );
}
