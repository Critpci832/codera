import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Editor, modeForFile } from './Editor';
import { api } from '../api';
import { useApp } from '../lib/store';
import { sqlCall } from '../lib/sql';
import { buildPreview } from '../../shared/htmlcheck';
import { explainSqlError, type ResultSet } from '../../shared/sqlcheck';
import type { FileMap, FriendlyError, Language } from '../../shared/types';
import { IconPlay, IconStop, IconReset, IconTerminal, IconEye, IconDb, IconPlus, IconX } from './Icons';
import { ExplainButton } from './ExplainError';

type Line = { stream: 'stdout' | 'stderr' | 'system' | 'stdin'; text: string };

export interface WorkspaceProps {
  language: Language;
  files: FileMap;
  onFiles: (f: FileMap) => void;
  entry?: string;
  onReset?: () => void;
  resetLabel?: string;
  sqlSetup?: string;
  sessionKey: string;                  // identifies the SQL session / preview
  toolbarExtra?: React.ReactNode;
  checksPanel?: React.ReactNode;        // shown in a "Checks" tab when provided
  showChecks?: number;                 // bump to switch to the Checks tab
  errorLine?: { file?: string; line?: number } | null;
  readOnly?: boolean;
  allowNewFiles?: boolean;
  onRan?: () => void;
  bottomHeight?: string;
}

export function useSplit(axis: 'x' | 'y', initial: number, min = 0.2, max = 0.8) {
  const [ratio, setRatio] = useState(initial);
  const [drag, setDrag] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const onDown = (e: React.PointerEvent) => {
    e.preventDefault(); setDrag(true);
    const el = ref.current!; const rect = el.getBoundingClientRect();
    const move = (ev: PointerEvent) => {
      const r = axis === 'x' ? (ev.clientX - rect.left) / rect.width : 1 - (ev.clientY - rect.top) / rect.height;
      setRatio(Math.max(min, Math.min(max, r)));
    };
    const up = () => { setDrag(false); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };
  const onKey = (e: React.KeyboardEvent) => {
    const d = (axis === 'x' ? (e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0) : (e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0)) * 0.03;
    if (d) { e.preventDefault(); setRatio(r => Math.max(min, Math.min(max, r + d))); }
  };
  return { ratio, ref, drag, handle: { onPointerDown: onDown, onKeyDown: onKey, tabIndex: 0, role: 'separator', 'aria-orientation': axis === 'x' ? 'vertical' : 'horizontal' } as any };
}

export function CodeWorkspace(p: WorkspaceProps) {
  const { state, ensureRuntime } = useApp();
  const s = state.settings;
  const runtime = p.language.runtime!;
  const names = Object.keys(p.files).filter(n => !n.startsWith('.'));
  const [active, setActive] = useState(p.entry && p.files[p.entry] !== undefined ? p.entry : names[0]);
  useEffect(() => { if (!(active in p.files)) setActive(p.entry && p.files[p.entry] !== undefined ? p.entry : names[0]); }, [p.files, p.entry]);
  const [lines, setLines] = useState<Line[]>([]);
  const [running, setRunning] = useState(false);
  const [runId, setRunId] = useState<string | null>(null);
  const [friendly, setFriendly] = useState<FriendlyError | null>(null);
  const [failure, setFailure] = useState<{ key: number; compile: boolean } | null>(null);
  const [jump, setJump] = useState<{ file?: string; line: number } | null>(null);
  const [tab, setTab] = useState<string>(runtime === 'browser' ? 'preview' : runtime === 'sqljs' ? 'results' : 'console');
  const [stdinText, setStdinText] = useState('');
  const [previewDoc, setPreviewDoc] = useState('');
  const [sqlSets, setSqlSets] = useState<{ sets: ResultSet[]; changes?: number; ms?: number } | null>(null);
  const [schema, setSchema] = useState<Record<string, string[]>>({});
  const consoleRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const split = useSplit('y', 0.36, 0.15, 0.8);

  useEffect(() => { if (p.showChecks) setTab('checks'); }, [p.showChecks]);
  useEffect(() => { consoleRef.current?.scrollTo({ top: consoleRef.current.scrollHeight }); }, [lines]);

  // Is the program waiting for input? A prompt printed without a newline (Python's input("n: ")) is a clear sign;
  // a quiet pause is a likely one (input() with no prompt).
  const last = lines[lines.length - 1];
  const prompted = running && !!last && last.stream === 'stdout' && !last.text.endsWith('\n');
  const [quiet, setQuiet] = useState(false);
  useEffect(() => {
    setQuiet(false);
    if (!running) return;
    const t = setTimeout(() => setQuiet(true), 700);
    return () => clearTimeout(t);
  }, [running, lines]);
  const waiting: 'prompt' | 'quiet' | null = prompted ? 'prompt' : running && quiet ? 'quiet' : null;
  useEffect(() => {
    if (!waiting) return;
    const el = inputRef.current;
    if (el && document.activeElement !== el) el.focus({ preventScroll: true });
  }, [waiting]);

  // Stream output for the current process run.
  useEffect(() => {
    if (!runId) return;
    const offData = api().onRunData(d => {
      if (d.runId !== runId) return;
      setLines(ls => {
        const last = ls[ls.length - 1];
        if (last && last.stream === d.stream && ls.length < 4000) return [...ls.slice(0, -1), { ...last, text: last.text + d.data }];
        return [...ls, { stream: d.stream, text: d.data }];
      });
    });
    const offExit = api().onRunExit(x => {
      if (x.runId !== runId) return;
      setRunning(false); setRunId(null);
      const secs = (x.durationMs / 1000).toFixed(2);
      let msg = x.stopped ? 'Program stopped.' : x.timedOut ? 'Stopped: the program ran for 30 seconds without finishing (or without receiving input). Look for an infinite loop.'
        : x.outputLimited ? 'Stopped: the program produced too much output (over 256 KB). This usually means an infinite loop with a print.'
          : x.compileError ? 'Fix the errors above, then run again.' : `Program finished in ${secs}s${x.code ? ` with exit code ${x.code}` : ''}.`;
      setLines(ls => [...ls, { stream: 'system', text: `\n${msg}\n` }]);
      setFriendly(x.friendly ?? null);
      setFailure(!x.stopped && (x.compileError || (x.code !== 0 && x.code !== null) || x.friendly) ? { key: Date.now(), compile: !!x.compileError } : null);
      p.onRan?.();
    });
    return () => { offData(); offExit(); };
  }, [runId]);

  const sqlSessionKey = p.sessionKey;
  useEffect(() => {
    if (runtime !== 'sqljs') return;
    sqlCall({ op: 'open', key: sqlSessionKey, setup: p.sqlSetup || '' }).then(r => { if (r.schema) setSchema(r.schema); });
  }, [sqlSessionKey, p.sqlSetup]);

  useEffect(() => {
    if (runtime === 'browser') setPreviewDoc(buildPreview(p.files, p.entry || 'index.html'));
    // eslint-disable-next-line
  }, [p.sessionKey]);

  useEffect(() => {
    if (runtime !== 'browser') return;
    const onMsg = (e: MessageEvent) => {
      if (e.data?.__codera === 'console') setLines(ls => [...ls, { stream: e.data.kind === 'error' ? 'stderr' : 'stdout', text: e.data.text + '\n' }]);
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [runtime]);

  const run = useCallback(async () => {
    if (running) return;
    setFriendly(null); setFailure(null); setJump(null);
    if (runtime === 'browser') {
      setLines([]);
      setPreviewDoc(buildPreview(p.files, p.entry || 'index.html') + `<!-- ${Date.now()} -->`);
      if (tab !== 'console') setTab('preview');
      p.onRan?.();
      return;
    }
    if (runtime === 'sqljs') {
      setTab('results');
      const sql = p.files[p.entry || 'query.sql'] ?? '';
      const r = await sqlCall({ op: 'exec', key: sqlSessionKey, sql, setup: p.sqlSetup || '' });
      if (r.schema) setSchema(r.schema);
      if (r.ok) { setSqlSets({ sets: r.sets, changes: r.changes, ms: r.ms }); setLines([]); }
      else {
        setSqlSets(null);
        setLines([{ stream: 'stderr', text: r.error + '\n' }]);
        const fe = explainSqlError(r.error || '');
        setFriendly(fe ? { ...fe } : null);
        setFailure({ key: Date.now(), compile: false });
        if (r.timedOut) sqlCall({ op: 'open', key: sqlSessionKey, setup: p.sqlSetup || '' }).then(x => x.schema && setSchema(x.schema));
      }
      p.onRan?.();
      return;
    }
    setTab('console');
    const id = crypto.randomUUID();
    setLines([{ stream: 'system', text: `▶ Running ${p.entry || active}…\n` }]);
    setRunning(true); setRunId(id);
    let res = await api().run({ runId: id, language: p.language.id, files: p.files, entry: p.entry });
    if (!res.ok && res.runtimeMissing) {
      const ok = await ensureRuntime(res.runtimeMissing);
      if (ok) res = await api().run({ runId: id, language: p.language.id, files: p.files, entry: p.entry });
      else { setRunning(false); setRunId(null); setLines([{ stream: 'system', text: `The ${p.language.name} runtime isn't installed yet. Install it from this prompt or from Settings → Runtimes.\n` }]); return; }
    }
    if (!res.ok) { setRunning(false); setRunId(null); setLines(ls => [...ls, { stream: 'stderr', text: (res.error || 'Could not run.') + '\n' }]); }
    setTimeout(() => inputRef.current?.focus(), 50);
  }, [running, runtime, p.files, p.entry, p.language, active, tab, sqlSessionKey, p.sqlSetup]);

  const stop = () => { if (runId) api().stop(runId); };
  const sendInput = () => {
    if (!runId) return;
    api().stdin(runId, stdinText + '\n');
    setLines(ls => [...ls, { stream: 'stdin', text: stdinText + '\n' }]);
    setStdinText('');
  };
  const resetDb = async () => {
    const r = await sqlCall({ op: 'reset', key: sqlSessionKey, setup: p.sqlSetup || '' });
    if (r.schema) setSchema(r.schema);
    setSqlSets(null); setLines([{ stream: 'system', text: 'Database reset to the lesson\'s starting data.\n' }]); setTab('results');
  };

  const [newName, setNewName] = useState<string | null>(null);
  const addFile = () => {
    const name = (newName || '').trim();
    setNewName(null);
    if (!name || !/^[\w.-]+\.[\w]+$/.test(name) || name in p.files) return;
    p.onFiles({ ...p.files, [name]: '' }); setActive(name);
  };
  const removeFile = (n: string) => {
    if (n === p.entry) return;
    if (!window.confirm(`Delete ${n}?`)) return;
    const f = { ...p.files }; delete f[n]; p.onFiles(f);
  };

  const errLine = jump && (!jump.file || jump.file === active) ? jump.line : p.errorLine && (!p.errorLine.file || p.errorLine.file === active || (p.errorLine.file.replace(/\.js$/, '.ts') === active)) ? p.errorLine.line ?? null : (friendly?.line && (!friendly.file || friendly.file === active) ? friendly.line : null);
  const rawError = lines.filter(l => l.stream === 'stderr').map(l => l.text).join('') || lines.filter(l => l.stream === 'stdout').map(l => l.text).join('').slice(-4000);
  const goToLine = (file: string | undefined, line: number) => { const f = file && file in p.files ? file : active; setActive(f); setJump({ file: f, line }); };
  const mode = modeForFile(active || '', p.language.editor);

  const bottomTabs = useMemo(() => {
    const t: { id: string; label: string; icon: React.ReactNode }[] = [];
    if (runtime === 'browser') t.push({ id: 'preview', label: 'Preview', icon: <IconEye size={15} /> });
    if (runtime === 'sqljs') { t.push({ id: 'results', label: 'Results', icon: <IconDb size={15} /> }); t.push({ id: 'schema', label: 'Schema', icon: <IconDb size={15} /> }); }
    t.push({ id: 'console', label: runtime === 'sqljs' ? 'Messages' : 'Console', icon: <IconTerminal size={15} /> });
    if (p.checksPanel) t.push({ id: 'checks', label: 'Checks', icon: <span aria-hidden>✓</span> });
    return t;
  }, [runtime, !!p.checksPanel]);

  return (
    <div className="ws-right" ref={split.ref} style={{ ['--bottom' as any]: `${Math.round(split.ratio * 100)}%` }}>
      <div className="toolbar">
        <div className="tabs" role="tablist" aria-label="Files">
          {names.map(n => (
            <button key={n} role="tab" aria-selected={n === active} className={`tab ${n === active ? 'active' : ''}`} onClick={() => setActive(n)}>
              {n}
              {p.allowNewFiles && n !== p.entry && <span role="button" aria-label={`Delete ${n}`} onClick={(e) => { e.stopPropagation(); removeFile(n); }} style={{ opacity: .6 }}><IconX size={12} /></span>}
            </button>
          ))}
          {p.allowNewFiles && (newName === null
            ? <button className="tab" onClick={() => setNewName('')} aria-label="New file" title="New file"><IconPlus size={14} /></button>
            : <form onSubmit={(e) => { e.preventDefault(); addFile(); }}><input autoFocus className="input" style={{ width: 150, padding: '4px 8px' }} placeholder="name.ext" value={newName} onChange={e => setNewName(e.target.value)} onBlur={addFile} onKeyDown={e => { if (e.key === 'Escape') setNewName(null); }} aria-label="New file name" /></form>)}
        </div>
        <div className="spacer" />
        {running && <span className="run-pill" role="status"><i /> Running</span>}
        {running
          ? <button className="btn sm danger" onClick={stop} title="Stop"><IconStop size={14} /> Stop</button>
          : <button className="btn sm primary" onClick={run} title="Run (Ctrl+Enter)" disabled={p.readOnly && runtime === 'sqljs'}><IconPlay size={14} /> Run <kbd>Ctrl+↵</kbd></button>}
        {runtime === 'sqljs' && <button className="btn sm" onClick={resetDb} title="Reset the database to the lesson's data"><IconDb size={14} /> Reset DB</button>}
        {p.onReset && <button className="btn sm ghost" onClick={() => { if (window.confirm('Reset the code to the starting version? Your changes in this exercise will be lost.')) p.onReset!(); }} title={p.resetLabel || 'Reset code'}><IconReset size={14} /> Reset</button>}
        {p.toolbarExtra}
      </div>
      <Editor
        key={`${p.sessionKey}:${active}`}
        value={p.files[active] ?? ''}
        onChange={(v) => p.onFiles({ ...p.files, [active]: v })}
        mode={mode}
        theme={s.theme}
        fontSize={s.editorFontSize}
        wordWrap={s.wordWrap}
        autocomplete={s.autocomplete}
        readOnly={p.readOnly}
        errorLine={errLine}
        schema={runtime === 'sqljs' ? Object.fromEntries(Object.entries(schema).map(([k, v]) => [k, v.map(c => c.split(' ')[0])])) : undefined}
        onRun={run}
        ariaLabel={`Editor: ${active}`}
      />
      <div className={`splitter h ${split.drag ? 'drag' : ''}`} {...split.handle} aria-label="Resize output panel" />
      <div className="bottom">
        <div className="toolbar" style={{ minHeight: 40, padding: '4px 10px' }}>
          <div className="tabs" role="tablist" aria-label="Output">
            {bottomTabs.map(t => <button key={t.id} role="tab" aria-selected={tab === t.id} className={`tab ${tab === t.id ? 'active' : ''}`} onClick={() => setTab(t.id)}>{t.icon} {t.label}</button>)}
          </div>
          <div className="spacer" />
          {tab === 'console' && <button className="btn sm ghost" onClick={() => { setLines([]); setFriendly(null); setFailure(null); }}>Clear</button>}
        </div>
        {tab === 'preview' && runtime === 'browser' && (
          <iframe className="preview-frame" title="Live preview" sandbox="allow-scripts allow-modals allow-forms" srcDoc={previewDoc} />
        )}
        {tab === 'results' && runtime === 'sqljs' && <SqlResults data={sqlSets} />}
        {tab === 'schema' && runtime === 'sqljs' && (
          <div className="sql-grid schema">
            {Object.keys(schema).length === 0 && <div className="muted">No tables yet.</div>}
            {Object.entries(schema).map(([t, cols]) => <details key={t} open><summary>{t}</summary><div style={{ paddingLeft: 16 }}>{cols.map(c => <div key={c}>{c}</div>)}</div></details>)}
          </div>
        )}
        {tab === 'console' && (
          <>
            <div className="console" ref={consoleRef} role="log" aria-live="polite">
              {lines.length === 0 && <span className="system">{runtime === 'browser' ? 'console.log() output from your page appears here.' : runtime === 'sqljs' ? 'Errors and messages appear here.' : 'Press Run (Ctrl+Enter) to execute your code. Output appears here.'}</span>}
              {lines.map((l, i) => <span key={i} className={l.stream}>{l.text}</span>)}
              {(friendly || failure) && (
                <div className="friendly explain-inline" style={{ marginTop: 10, fontFamily: 'Inter, sans-serif', whiteSpace: 'normal' }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <b>{friendly?.title ?? (failure?.compile ? 'Your code didn’t compile' : 'Your program stopped with an error')}{friendly?.line ? ` (line ${friendly.line})` : ''}</b>
                    {friendly && <div>{friendly.explanation}</div>}
                  </div>
                  <ExplainButton key={failure?.key ?? 0} small autoOpen={!!failure && s.explainAuto} onGoToLine={goToLine}
                    input={{ friendly, raw: rawError, files: p.files, compile: failure?.compile }} />
                </div>
              )}
            </div>
            {runtime !== 'sqljs' && runtime !== 'browser' && (
              <form className={`console-input ${running ? 'live' : ''} ${waiting ? 'waiting' : ''}`} onSubmit={(e) => { e.preventDefault(); sendInput(); }}>
                <label className="console-input-label" htmlFor={`stdin-${p.sessionKey ?? 'pg'}`} aria-live="polite">
                  <i aria-hidden="true" />
                  {waiting === 'prompt' ? 'Your program is waiting for input: type below and press Enter'
                    : waiting === 'quiet' ? 'If your program is waiting for input, type it below and press Enter'
                    : running ? 'Program input' : 'Program input (available while your program runs)'}
                </label>
                <div className="console-input-row">
                  <span className="console-input-caret" aria-hidden="true">›</span>
                  <input id={`stdin-${p.sessionKey ?? 'pg'}`} ref={inputRef} className="input" placeholder={running ? 'Type here, then press Enter' : 'Press Run first'} value={stdinText} onChange={e => setStdinText(e.target.value)} disabled={!running} autoComplete="off" spellCheck={false} />
                  <button className="btn sm" disabled={!running}>Send</button>
                </div>
              </form>
            )}
          </>
        )}
        {tab === 'checks' && <div style={{ overflow: 'auto', padding: 12, flex: 1 }}>{p.checksPanel}</div>}
      </div>
    </div>
  );
}

function SqlResults({ data }: { data: { sets: ResultSet[]; changes?: number; ms?: number } | null }) {
  if (!data) return <div className="sql-grid muted">Run your SQL to see results here. The database keeps your changes until you press Reset DB.</div>;
  return (
    <div className="sql-grid">
      {data.sets.length === 0 && <div className="muted">Statement executed. {data.changes ? `${data.changes} row(s) changed.` : 'No rows returned.'}</div>}
      {data.sets.map((s, i) => (
        <div key={i}>
          <div className="muted small" style={{ marginBottom: 4 }}>{s.values.length} row(s){data.sets.length > 1 ? ` — result ${i + 1}` : ''}</div>
          <table><thead><tr>{s.columns.map((c, j) => <th key={j}>{c}</th>)}</tr></thead>
            <tbody>{s.values.slice(0, 500).map((r, k) => <tr key={k}>{r.map((v, j) => <td key={j} className={v === null ? 'null' : ''}>{v === null ? 'NULL' : String(v)}</td>)}</tr>)}</tbody></table>
        </div>
      ))}
    </div>
  );
}
