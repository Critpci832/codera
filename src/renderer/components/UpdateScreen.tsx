import React, { useEffect, useMemo, useState } from 'react';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { api, type UpdateStatus } from '../api';
import { fmtBytes } from '../lib/text';
import { IconCheck, IconReset, IconArrowRight } from './Icons';

/** Animated CODERA mark: the bracket-C draws itself, then the cyan slash. */
export function AnimatedLogo({ size = 108 }: { size?: number }) {
  return (
    <div className="boot-logo" style={{ width: size, height: size }} aria-hidden>
      <div className="glow" />
      <svg width={size} height={size} viewBox="240 228 552 568">
        <defs>
          <linearGradient id="bl-c" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#60A5FA" /><stop offset="1" stopColor="#2563EB" /></linearGradient>
          <linearGradient id="bl-s" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stopColor="#06B6D4" /><stop offset="1" stopColor="#67E8F9" /></linearGradient>
        </defs>
        <path className="c-path" d="M720 300 H456 L312 444 V580 L456 724 H720" fill="none" stroke="url(#bl-c)" strokeWidth="118" strokeLinecap="round" strokeLinejoin="round" />
        <path className="s-path" d="M588 618 L700 406" fill="none" stroke="url(#bl-s)" strokeWidth="84" strokeLinecap="round" />
      </svg>
    </div>
  );
}

const LABEL: Record<UpdateStatus['phase'], string> = {
  checking: 'Checking for updates…',
  'up-to-date': 'You’re up to date',
  'just-updated': 'Checking for updates…',
  skipped: 'Starting…',
  downloading: 'Downloading update…',
  verifying: 'Verifying update…',
  installing: 'Installing update…',
  restarting: 'Restarting CODERA…',
  offline: 'You’re offline',
  error: 'Update problem',
};

const STEPS = ['Check', 'Download', 'Install', 'Restart'] as const;
function stepIndex(p: UpdateStatus['phase']) {
  if (p === 'downloading') return 1;
  if (p === 'verifying' || p === 'installing') return 2;
  if (p === 'restarting') return 3;
  return 0;
}

/**
 * Full-window startup / update gate. Shown on every launch; the main app is only
 * mounted after the main process reports the gate as open.
 */
export function UpdateScreen({ status, leaving }: { status: UpdateStatus; leaving: boolean }) {
  const s = status;
  const updating = !!s.newVersion && ['downloading', 'verifying', 'installing', 'restarting'].includes(s.phase);
  const problem = s.phase === 'offline' || s.phase === 'error';
  const determinate = s.phase === 'downloading' && !!s.total && s.total > 0;
  const pct = determinate ? Math.min(100, ((s.transferred ?? 0) / (s.total as number)) * 100) : 0;
  const notes = useMemo(() => s.releaseNotes ? DOMPurify.sanitize(marked.parse(s.releaseNotes, { async: false }) as string) : '', [s.releaseNotes]);
  const [busy, setBusy] = useState(false);
  useEffect(() => setBusy(false), [s.phase]);

  return (
    <div className={`boot ${leaving ? 'leaving' : ''}`} role="dialog" aria-modal="true" aria-label="CODERA is starting">
      <div className="boot-grid" />
      <div className="boot-inner">
        <AnimatedLogo />
        <div className="boot-word">COD<span>ERA</span></div>

        <div className="boot-status" aria-live="polite">
          <div className="boot-phase">
            {s.phase === 'up-to-date' ? <span className="ok"><IconCheck size={18} /></span> : !problem && <span className="spinner" />}
            <span>{LABEL[s.phase]}</span>
          </div>

          <div className="boot-versions">
            <span className="v">v{s.currentVersion}</span>
            {s.newVersion && s.newVersion !== s.currentVersion && <><IconArrowRight size={14} /><span className="v new">v{s.newVersion}</span></>}
          </div>

          {updating && (
            <>
              <div className={`boot-bar ${determinate ? '' : 'indeterminate'}`} role="progressbar"
                aria-valuemin={0} aria-valuemax={100} aria-valuenow={determinate ? Math.round(pct) : undefined}
                aria-valuetext={determinate ? `${Math.round(pct)}%` : LABEL[s.phase]}>
                <i style={{ width: `${pct}%` }} />
              </div>
              <div className="boot-meta">
                <span>{s.phase === 'downloading'
                  ? (determinate ? `${fmtBytes(s.transferred ?? 0)} of ${fmtBytes(s.total!)}` : `${fmtBytes(s.transferred ?? 0)} downloaded`)
                  : s.phase === 'installing' ? 'Verified · installing silently' : 'Almost there'}</span>
                <span>{s.phase === 'downloading' && s.bytesPerSecond ? `${fmtBytes(s.bytesPerSecond)}/s` : ''}{determinate ? ` · ${Math.floor(pct)}%` : ''}</span>
              </div>
              <div className="boot-steps" aria-hidden>
                {STEPS.map((label, i) => {
                  const cur = stepIndex(s.phase);
                  return <span key={label} className={i < cur ? 'done' : i === cur ? 'on' : ''}><i />{label}</span>;
                })}
              </div>
            </>
          )}

          {s.phase === 'checking' && <div className="boot-bar indeterminate" aria-hidden><i /></div>}

          {problem && (
            <div className={`boot-error ${s.phase === 'offline' ? 'offline' : ''}`} role="alert">
              <b>{s.message}</b>
              <p>{s.detail}</p>
            </div>
          )}

          {problem && (
            <div className="boot-actions">
              {s.canRetry && <button className="btn primary" disabled={busy} onClick={() => { setBusy(true); api().retryUpdate(); }} autoFocus>{busy ? <span className="spinner" /> : <IconReset size={15} />} Try again</button>}
              {s.canContinue && <button className="btn" onClick={() => api().continueWithoutUpdate()}>Continue with v{s.currentVersion}</button>}
            </div>
          )}

          {notes && (updating || problem) && (
            <div className="boot-notes">
              <div className="t">What’s new in v{s.newVersion}</div>
              <div dangerouslySetInnerHTML={{ __html: notes }} />
            </div>
          )}
        </div>
      </div>
      <div className="boot-foot">
        {updating ? 'Please keep CODERA open — your progress and settings are kept safe during the update.' : `CODERA v${s.currentVersion}`}
      </div>
    </div>
  );
}
