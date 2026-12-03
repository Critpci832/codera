import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import type { FileMap, FriendlyError } from '../../shared/types';
import { buildExplanation, excerpt } from '../lib/explain';
import { IconBulb, IconCheck, IconX, IconArrowRight } from './Icons';

export interface ExplainInput {
  friendly?: FriendlyError | null;
  raw: string;
  files?: FileMap;
  compile?: boolean;
}

/** Button that opens the step-by-step "Explain my error" panel. */
export function ExplainButton({ input, onGoToLine, small, autoOpen }: { input: ExplainInput; onGoToLine?: (file: string | undefined, line: number) => void; small?: boolean; autoOpen?: boolean }) {
  const [open, setOpen] = useState(!!autoOpen);
  return (
    <>
      <button className={`btn explain-btn ${small ? 'sm' : ''}`} onClick={() => setOpen(true)}><IconBulb size={15} /> Explain my error</button>
      {open && <ExplainModal input={input} onClose={() => setOpen(false)} onGoToLine={onGoToLine} />}
    </>
  );
}

export function ExplainModal({ input, onClose, onGoToLine }: { input: ExplainInput; onClose: () => void; onGoToLine?: (file: string | undefined, line: number) => void }) {
  const ex = useMemo(() => buildExplanation(input.friendly, input.raw, input.files, input.compile), [input]);
  const snip = useMemo(() => excerpt(input.files, ex.file, ex.line), [input.files, ex]);
  const [ticked, setTicked] = useState<Set<number>>(new Set());
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h);
  }, []);
  const rawLines = (input.raw || '').replace(/\s+$/, '').split('\n');
  let step = 0;
  return createPortal(
    <div className="backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal explain" role="dialog" aria-modal="true" aria-labelledby="explain-title">
        <div className="explain-head">
          <span className="modal-ico explain-ico"><IconBulb size={22} /></span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="eyebrow" style={{ marginBottom: 2 }}>Explain my error</div>
            <h2 id="explain-title">{ex.title}</h2>
          </div>
          <button className="btn ghost sm" onClick={onClose} aria-label="Close"><IconX size={16} /></button>
        </div>

        <div className="explain-body">
          <section className="explain-step" style={{ animationDelay: `${step++ * 70}ms` }}>
            <div className="explain-num">1</div>
            <div className="explain-content">
              <h3>What happened</h3>
              <p>{ex.explanation}</p>
              <p className="muted small">{ex.kind === 'compile' ? 'This is a compile error: the code was checked before running and something didn’t fit the rules of the language, so nothing ran.' : 'This error happened while your program was running, so any output above it was produced before it stopped.'}</p>
            </div>
          </section>

          {ex.line && (
            <section className="explain-step" style={{ animationDelay: `${step++ * 70}ms` }}>
              <div className="explain-num">2</div>
              <div className="explain-content">
                <h3>Where</h3>
                <p>Line <b>{ex.line}</b>{snip ? <> of <span className="mono">{snip.file}</span></> : ex.file ? <> of <span className="mono">{ex.file}</span></> : null}.</p>
                {snip && (
                  <pre className="explain-code">{snip.lines.map(l => <div key={l.n} className={l.hit ? 'hit' : ''}><span className="ln">{l.n}</span>{l.text || ' '}</div>)}</pre>
                )}
                {onGoToLine && <button className="btn sm" style={{ marginTop: 8 }} onClick={() => { onGoToLine(snip?.file ?? ex.file, ex.line!); onClose(); }}>Show it in the editor <IconArrowRight size={14} /></button>}
              </div>
            </section>
          )}

          <section className="explain-step" style={{ animationDelay: `${step++ * 70}ms` }}>
            <div className="explain-num">{ex.line ? 3 : 2}</div>
            <div className="explain-content">
              <h3>How to fix it</h3>
              {ex.suggestion && <div className="explain-tip"><IconBulb size={15} /> {ex.suggestion}</div>}
              <ul className="explain-checklist">
                {ex.steps.map((s, i) => (
                  <li key={i}>
                    <button className={ticked.has(i) ? 'on' : ''} onClick={() => setTicked(t => { const n = new Set(t); n.has(i) ? n.delete(i) : n.add(i); return n; })} aria-pressed={ticked.has(i)}>
                      <span className="box">{ticked.has(i) && <IconCheck size={12} />}</span><span>{s}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </section>

          {input.raw?.trim() && (
            <section className="explain-step" style={{ animationDelay: `${step++ * 70}ms` }}>
              <div className="explain-num">{ex.line ? 4 : 3}</div>
              <div className="explain-content">
                <h3>Reading the original message</h3>
                <p className="muted small">Error messages look scary, but usually only one line matters. It’s highlighted below. Look for the error’s name, a short description and a line number.</p>
                <pre className="explain-raw">{rawLines.map((l, i) => <div key={i} className={ex.keyLine && l.trim() === ex.keyLine ? 'key' : ''}>{l || ' '}</div>)}</pre>
              </div>
            </section>
          )}
        </div>

        <div className="explain-foot">
          <span className="muted small">Still stuck? The lesson’s hints are in the panel on the left.</span>
          <button className="btn primary" onClick={onClose}>Got it</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
