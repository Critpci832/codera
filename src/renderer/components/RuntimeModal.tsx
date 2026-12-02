import React, { useEffect, useState } from 'react';
import { api } from '../api';
import { useApp } from '../lib/store';
import type { RuntimeProgress, RuntimeStatus } from '../../shared/types';
import { Bar } from './Ring';
import { fmtBytes } from '../lib/text';
import { IconDownload } from './Icons';

export function useRuntimeInstall(id: string) {
  const [progress, setProgress] = useState<RuntimeProgress | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => api().onRuntimeProgress(p => { if (p.id === id) setProgress(p); }), [id]);
  const install = async () => {
    setBusy(true); setProgress({ id, phase: 'connecting' });
    const r = await api().installRuntime(id);
    setBusy(false);
    return r.ok;
  };
  return { progress, busy, install, cancel: () => api().cancelRuntime(id) };
}

export function RuntimeProgressView({ p }: { p: RuntimeProgress | null }) {
  if (!p) return null;
  const label: Record<string, string> = {
    connecting: 'Connecting to the download server…', downloading: 'Downloading', verifying: 'Verifying the download (SHA-256)…',
    extracting: 'Unpacking…', testing: 'Testing the runtime…', done: 'Ready!', error: 'Something went wrong', cancelled: 'Paused', retrying: 'Connection problem',
  };
  const pct = p.total ? (p.received ?? 0) / p.total : 0;
  return (
    <div className="stack" style={{ gap: 8, marginTop: 14 }} aria-live="polite">
      <div className="row"><b>{label[p.phase]}</b><div className="spacer" />{p.phase === 'downloading' && p.total ? <span className="muted small">{fmtBytes(p.received ?? 0)} / {fmtBytes(p.total)}{p.bytesPerSec ? ` · ${fmtBytes(p.bytesPerSec)}/s` : ''}</span> : null}</div>
      {p.phase === 'downloading' && p.total ? <Bar value={pct} lg /> : null}
      {(p.phase === 'connecting' || p.phase === 'retrying' || p.phase === 'verifying' || p.phase === 'extracting' || p.phase === 'testing' || (p.phase === 'downloading' && !p.total)) && <div className="bar lg indeterminate" aria-hidden><i /></div>}
      {p.message && <div className={p.phase === 'error' ? 'friendly' : 'muted small'}>{p.message}</div>}
    </div>
  );
}

export function RuntimeModal() {
  const app = useApp();
  const req = app.runtimeRequest;
  const [status, setStatus] = useState<RuntimeStatus | null>(null);
  const inst = useRuntimeInstall(req?.id ?? '');
  useEffect(() => { if (req) api().runtimeStatus().then(s => setStatus(s.find(x => x.id === req.id) ?? null)); }, [req]);
  if (!req) return null;
  const phase = inst.progress?.phase;
  const start = async () => {
    const ok = await inst.install();
    if (ok) setTimeout(() => app.closeRuntimeRequest(true), 600);
  };
  return (
    <div className="backdrop" role="dialog" aria-modal="true" aria-labelledby="rt-title">
      <div className="modal">
        <div className="row" style={{ gap: 14 }}><span className="modal-ico"><IconDownload size={22} /></span><h2 id="rt-title" style={{ margin: 0 }}>Set up {status?.name ?? req.id}</h2></div>
        {status && !status.supported ? (
          <p>This runtime isn't available for your system yet.</p>
        ) : (
          <>
            <p className="sub">To run {status?.name} code, CODERA needs its runtime. This is a one-time download of about <b>{status?.sizeMB ?? '?'} MB</b>; nothing else is installed on your system, and you won't need to change any settings.</p>
            <p className="muted small">Source: {status?.source}. The file's SHA-256 checksum is verified before it's used. Once installed it works offline.</p>
          </>
        )}
        <RuntimeProgressView p={inst.progress} />
        <div className="row" style={{ marginTop: 20, justifyContent: 'flex-end' }}>
          {inst.busy
            ? <button className="btn" onClick={inst.cancel}>Pause</button>
            : <button className="btn ghost" onClick={() => app.closeRuntimeRequest(false)}>Not now</button>}
          {!inst.busy && phase !== 'done' && status?.supported !== false && <button className="btn primary" onClick={start}>{phase === 'error' ? 'Try again' : phase === 'cancelled' ? 'Resume download' : `Download ${status?.name ?? ''}`}</button>}
          {phase === 'done' && <button className="btn primary" onClick={() => app.closeRuntimeRequest(true)}>Continue</button>}
        </div>
      </div>
    </div>
  );
}
