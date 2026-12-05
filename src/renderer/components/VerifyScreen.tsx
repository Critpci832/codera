import React, { useEffect, useRef, useState } from 'react';
import { api, type LicenseStatus, type VerifyResult } from '../api';
import { AnimatedLogo } from './UpdateScreen';
import { IconCheck, IconArrowRight } from './Icons';

type Step = { label: string; state: 'run' | 'ok' | 'bad' };
type Phase = 'form' | 'working' | 'granted' | 'denied';

const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

const DENY: Record<string, string> = {
  not_found: 'No paid order matches that order ID or email.',
  refunded: 'This order was refunded, so it can no longer unlock CODERA.',
  revoked: 'This licence has been switched off.',
  banned: 'Your CODERA access has been suspended.',
  in_use: 'This purchase is already activated on another computer. Each purchase works on one computer.',
  move_limit: 'This purchase can’t be moved to another computer right now.',
  offline_too_long: 'CODERA needs to check your licence online. Connect to the internet and verify again.',
  rate_limited: 'Too many attempts. Please wait a minute and try again.',
  stripe_error: 'The payment provider couldn’t be reached. Please try again shortly.',
  network: 'Couldn’t reach the verification server. Check your internet connection.',
  bad_request: 'That didn’t look right. Check what you entered and try again.',
};

/**
 * Customer verification gate, shown after the update check until a purchase is verified.
 * The steps animate while the real check runs on the licence server; the outcome is the server's answer.
 */
export function VerifyScreen({ initial, onGranted }: { initial: LicenseStatus; onGranted: () => void }) {
  const [query, setQuery] = useState('');
  const [phase, setPhase] = useState<Phase>('form');
  const [steps, setSteps] = useState<Step[]>([]);
  const [denial, setDenial] = useState<{ title: string; body: string } | null>(
    initial.revoked ? { title: initial.revoked.code === 'offline_too_long' ? 'Time to check in' : initial.revoked.code === 'banned' ? 'Access suspended' : 'Licence no longer valid', body: initial.revoked.message || DENY[initial.revoked.code] } : null,
  );
  const [email, setEmail] = useState<string>();
  const [leaving, setLeaving] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => { input.current?.focus(); }, [phase]);

  const push = (s: Step) => setSteps(prev => [...prev, s]);
  const settle = (state: Step['state']) => setSteps(prev => prev.map((s, i) => (i === prev.length - 1 ? { ...s, state } : s)));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const q = query.trim();
    if (!q || phase === 'working') return;
    setDenial(null);
    setSteps([]);
    setPhase('working');

    const request: Promise<VerifyResult> = api().verifyLicense(q);
    push({ label: 'Verifying server…', state: 'run' });
    const [res] = await Promise.all([request, wait(1100)]);
    settle(res.code === 'network' ? 'bad' : 'ok');

    if (res.ok) {
      await wait(250);
      push({ label: 'Contacting provider…', state: 'run' });
      await wait(1200);
      settle('ok');
      await wait(300);
      setEmail(res.email);
      setPhase('granted');
      await wait(1700);
      setLeaving(true);
      await wait(450);
      onGranted();
      return;
    }

    if (res.code !== 'network') {
      await wait(250);
      push({ label: 'Establishing connection with Stripe…', state: 'run' });
      await wait(1300);
      settle('bad');
    }
    await wait(300);
    setDenial({ title: res.code === 'network' ? 'Connection failed' : res.code === 'banned' ? 'Access suspended' : 'Access denied', body: res.message || DENY[res.code || 'not_found'] });
    setPhase('denied');
  }

  const busy = phase === 'working';

  return (
    <div className={`verify ${leaving ? 'leaving' : ''} ${phase}`} role="dialog" aria-modal="true" aria-label="Customer verification">
      <div className="verify-bg" aria-hidden>
        <div className="boot-grid" />
        <div className="orb a" /><div className="orb b" /><div className="orb c" />
        <div className="scan" />
      </div>

      <div className="verify-card">
        <div className="verify-head">
          <AnimatedLogo size={64} />
          <div>
            <div className="verify-kicker"><span className="dot" /> Secure licence check</div>
            <h1>Customer Verification</h1>
          </div>
        </div>

        {phase === 'granted' ? (
          <div className="verify-result ok" role="status">
            <div className="seal"><IconCheck size={34} /></div>
            <h2>Access granted</h2>
            <p>{email ? <>Licensed to <b>{email}</b>. </> : null}Welcome to CODERA!</p>
          </div>
        ) : (
          <>
            <p className="verify-lead">Enter the <b>order ID</b> from your Stripe receipt, or the <b>email</b> you paid with, to unlock CODERA on this computer.</p>

            <form onSubmit={submit} className="verify-form">
              <label className={`verify-field ${denial && phase !== 'working' ? 'error' : ''}`}>
                <span className="sr-only">Order ID or email</span>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <rect x="3" y="11" width="18" height="10" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" />
                </svg>
                <input
                  ref={input}
                  value={query}
                  onChange={e => setQuery(e.target.value)}
                  placeholder="Order ID or email address"
                  spellCheck={false}
                  autoComplete="off"
                  disabled={busy}
                  maxLength={200}
                />
              </label>
              <button className="btn primary verify-btn" type="submit" disabled={busy || !query.trim()}>
                {busy ? <span className="spinner" /> : <IconArrowRight size={16} />}
                {busy ? 'Verifying…' : phase === 'denied' ? 'Try again' : 'Verify purchase'}
              </button>
            </form>

            {steps.length > 0 && (
              <ol className="verify-steps" aria-live="polite">
                {steps.map((s, i) => (
                  <li key={i} className={s.state}>
                    <span className="mark">{s.state === 'run' ? <span className="spinner" /> : s.state === 'ok' ? '✓' : '✕'}</span>
                    {s.label}
                  </li>
                ))}
              </ol>
            )}

            {denial && phase !== 'working' && (
              <div className="verify-deny" role="alert">
                <div className="x" aria-hidden>✕</div>
                <div><b>{denial.title}</b><p>{denial.body}</p></div>
              </div>
            )}

            <div className="verify-foot">
              <span>Your order ID is on the receipt Stripe emailed you. Got a gift code? Enter it here.</span>
              <button type="button" className="linkish" onClick={() => api().buyLicense()}>Don’t have CODERA yet? Buy it here</button>
            </div>
          </>
        )}
      </div>

      <div className="verify-legal">Payments are processed by Stripe. One purchase unlocks one computer.</div>
    </div>
  );
}
