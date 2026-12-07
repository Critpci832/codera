import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isCheckShortcut } from '../lib/keys';
import { useApp } from '../lib/store';
import type { CheckReport, Course, Exercise, FileMap, Language, Lesson, Module, ProjectStep } from '../../shared/types';
import { Markdown } from '../components/Markdown';
import { CodeWorkspace, useSplit } from '../components/CodeWorkspace';
import { Editor, modeForFile } from '../components/Editor';
import { evaluate, entryFor, solutionFiles, starterFiles } from '../lib/checker';
import { api } from '../api';
import { normalize } from '../lib/text';
import { IconArrowLeft, IconArrowRight, IconBulb, IconCheck, IconTarget, IconX, IconFlask, IconPlay } from '../components/Icons';
import { ExplainButton } from '../components/ExplainError';
import { xpForKind } from '../lib/xp';
import { RateLesson } from '../components/RateLesson';

const KIND_LABEL: Record<string, string> = {
  lesson: 'Lesson', predict: 'Predict the output', debug: 'Debugging', complete: 'Code completion', challenge: 'Challenge',
  review: 'Review', quiz: 'Quiz', project: 'Project', assessment: 'Final assessment',
};

export function LessonView({ courseId, lessonId }: { courseId: string; lessonId: string }) {
  const app = useApp();
  const [course, setCourse] = useState<Course | null>(null);
  useEffect(() => { app.getCourse(courseId).then(setCourse); }, [courseId]);
  if (!course) return <LessonSkeleton />;
  const all = course.modules.flatMap(m => m.lessons.map(l => ({ l, m })));
  const idx = all.findIndex(x => x.l.id === lessonId);
  if (idx < 0) return <div className="page"><div className="empty">Lesson not found.</div></div>;
  const { l, m } = all[idx];
  const lang = app.language(course.language)!;
  const nav = {
    prev: idx > 0 ? all[idx - 1].l : null,
    next: idx < all.length - 1 ? all[idx + 1].l : null,
    index: idx, total: all.length,
  };
  return <LessonInner key={l.id} course={course} module={m} lesson={l} lang={lang} nav={nav} />;
}

interface Nav { prev: Lesson | null; next: Lesson | null; index: number; total: number }
interface InnerProps { course: Course; module: Module; lesson: Lesson; lang: Language; nav: Nav }

function LessonInner(p: InnerProps) {
  const app = useApp();
  useEffect(() => {
    const lp = app.lessonProgress(p.course.id, p.lesson.id);
    app.patchLesson(p.course.id, p.lesson.id, { lastOpened: new Date().toISOString(), status: lp?.status ?? 'started' });
  }, []);
  switch (p.lesson.kind) {
    case 'predict': return <PredictLesson {...p} />;
    case 'quiz': return <QuizLesson {...p} />;
    case 'project': return <ProjectLesson {...p} />;
    case 'assessment': return <AssessmentLesson {...p} />;
    default: return <ExerciseLesson {...p} />;
  }
}

// ---------------------------------------------------------------- shared bits
export function LessonSkeleton() {
  return (
    <div className="ws" aria-busy="true" aria-label="Loading lesson">
      <div className="ws-left"><div className="lesson-body stack" style={{ gap: 14 }}>
        <div className="skeleton" style={{ width: 160, height: 20 }} /><div className="skeleton" style={{ width: '70%', height: 34 }} />
        <div className="skeleton" style={{ height: 64 }} /><div className="skeleton" style={{ height: 14 }} /><div className="skeleton" style={{ height: 14, width: '92%' }} /><div className="skeleton" style={{ height: 14, width: '80%' }} />
        <div className="skeleton" style={{ height: 160, marginTop: 10 }} />
      </div></div>
      <div className="splitter" /><div className="ws-right" style={{ gridTemplateRows: 'auto 1fr' }}><div className="toolbar" /><div /></div>
    </div>
  );
}

const BURST_COLOURS = ['#34D399', '#60A5FA', '#22D3EE', '#FBBF24', '#A78BFA'];
/** Lesson-completion celebration: a check that draws itself and a small burst. */
export function Celebrate() {
  const bits = React.useMemo(() => Array.from({ length: 14 }, (_, i) => {
    const a = (i / 14) * Math.PI * 2;
    const d = 34 + Math.random() * 26;
    return { dx: `${Math.cos(a) * d}px`, dy: `${Math.sin(a) * d}px`, c: BURST_COLOURS[i % BURST_COLOURS.length], delay: Math.random() * 80 };
  }), []);
  return (
    <span className="success-check" aria-hidden>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M4 12.5 9.5 18 20 6.5" /></svg>
      <span className="burst">{bits.map((b, i) => <i key={i} style={{ background: b.c, ['--dx' as any]: b.dx, ['--dy' as any]: b.dy, animationDelay: `${b.delay}ms` }} />)}</span>
    </span>
  );
}

function TopBar({ course, module, lesson, nav }: InnerProps) {
  const app = useApp();
  const done = app.lessonProgress(course.id, lesson.id)?.status === 'completed';
  return (
    <div className="lesson-top">
      <span className="lesson-top-progress" style={{ width: `${((nav.index + 1) / nav.total) * 100}%` }} aria-hidden />
      <button className="btn sm ghost" onClick={() => app.go({ name: 'course', courseId: course.id })} title="Back to course roadmap"><IconArrowLeft size={15} /> {course.title}</button>
      <div className="spacer" />
      <span className="muted small" style={{ whiteSpace: 'nowrap' }}>{nav.index + 1} / {nav.total}</span>
      {done && <RateLesson courseId={course.id} lessonId={lesson.id} />}
      {done && <span className="chip full"><IconCheck size={12} /> Done</span>}
      <button className="btn sm ghost" disabled={!nav.prev} onClick={() => nav.prev && app.go({ name: 'lesson', courseId: course.id, lessonId: nav.prev.id })} aria-label="Previous lesson"><IconArrowLeft size={15} /></button>
      <button className="btn sm ghost" disabled={!nav.next} onClick={() => nav.next && app.go({ name: 'lesson', courseId: course.id, lessonId: nav.next.id })} aria-label="Next lesson"><IconArrowRight size={15} /></button>
    </div>
  );
}

function Header({ module, lesson }: { module: Module; lesson: Lesson }) {
  return (
    <>
      <div className="row wrap" style={{ gap: 8 }}>
        <span className={`chip ${module.level}`}>{module.level}</span>
        <span className="chip">{KIND_LABEL[lesson.kind]}</span>
        <span className="muted small">{module.title}{lesson.minutes ? ` · ~${lesson.minutes} min` : ''}</span>
      </div>
      <h1 style={{ marginTop: 10 }}>{lesson.title}</h1>
      <div className="objective"><IconTarget size={20} /><div><b>Objective</b><div className="muted" style={{ color: 'var(--text-2)' }}>{lesson.objective}</div></div></div>
    </>
  );
}

function Teaching({ lesson, lang, onTryExample }: { lesson: Lesson; lang: Language; onTryExample?: () => void }) {
  const { state } = useApp();
  return (
    <>
      <Markdown text={lesson.body} />
      {lesson.example && (
        <div className="section">
          <div className="section-title">Worked example</div>
          <div className="example">
            <div style={{ height: Math.min(28 + lesson.example.code.split('\n').length * 22, 420) }}>
              <Editor value={lesson.example.code} mode={lang.editor} theme={state.settings.theme} fontSize={Math.max(12, state.settings.editorFontSize - 1)} readOnly autocomplete={false} ariaLabel="Example code" />
            </div>
            <div className="example-foot">
              {lesson.example.caption && <span className="muted small" style={{ flex: 1 }}>{lesson.example.caption}</span>}
              {onTryExample && <button className="btn sm" onClick={onTryExample}><IconFlask size={14} /> Open in editor &amp; run</button>}
            </div>
          </div>
        </div>
      )}
      {lesson.terms && lesson.terms.length > 0 && (
        <div className="section"><div className="section-title">Key terms</div>
          <dl className="terms">{lesson.terms.map(t => <React.Fragment key={t.term}><dt>{t.term}</dt><dd>{t.meaning}</dd></React.Fragment>)}</dl>
        </div>
      )}
      {lesson.mistakes && lesson.mistakes.length > 0 && (
        <div className="section"><div className="section-title">Common mistakes</div>
          {lesson.mistakes.map((m, i) => <div className="mistake" key={i}><b>✗ </b><Markdown text={m.mistake} className="prose-inline" /><div style={{ marginTop: 4 }}><span style={{ color: 'var(--ok)' }}>✓ </span><Markdown text={m.fix} className="prose-inline" /></div></div>)}
        </div>
      )}
    </>
  );
}

export function CheckResults({ report, error, files }: { report: CheckReport | null; error?: string | null; lang?: Language; files?: FileMap }) {
  if (error) return <div className="friendly"><b>Couldn't check your code</b><div>{error}</div></div>;
  if (!report) return <div className="muted">Press <b>Check</b> (Ctrl+Shift+Enter) to test your solution.</div>;
  return (
    <div className="results">
      {report.compileError && (
        <div className="friendly">
          <b>{report.friendly?.title || 'Compile error'}{report.friendly?.line ? ` (line ${report.friendly.line})` : ''}</b>
          {report.friendly && <div>{report.friendly.explanation}</div>}
          <pre className="mono small" style={{ whiteSpace: 'pre-wrap', margin: '6px 0 0' }}>{report.compileError}</pre>
          <div style={{ marginTop: 8 }}><ExplainButton small input={{ friendly: report.friendly, raw: report.compileError, files, compile: true }} /></div>
        </div>
      )}
      {report.results.map((r, i) => (
        <div key={i} className={`result ${r.passed ? 'pass' : 'fail'}`}>
          <span className="ico">{r.passed ? <IconCheck size={16} /> : <IconX size={16} />}</span>
          <div>
            <div style={{ fontWeight: 500 }}>{r.name}</div>
            {!r.passed && r.message && <div className="muted" style={{ color: 'var(--text-2)' }}>{r.message}</div>}
            {!r.passed && r.friendly && <div className="friendly" style={{ marginTop: 6 }}><b>{r.friendly.title}{r.friendly.line ? ` — line ${r.friendly.line}` : ''}</b><div>{r.friendly.explanation}</div>{r.friendly.suggestion && <div>💡 {r.friendly.suggestion}</div>}</div>}
            {!r.passed && (r.expected !== undefined) && (
              <div className="diff"><div><div className="muted small">Expected</div><pre>{r.expected || '(nothing)'}</pre></div><div><div className="muted small">Your program</div><pre>{r.actual || '(nothing)'}</pre></div></div>
            )}
            {!r.passed && r.expected === undefined && r.actual && <details style={{ marginTop: 4 }}><summary className="muted small">What your program printed</summary><pre className="mono small" style={{ whiteSpace: 'pre-wrap' }}>{r.actual}</pre></details>}
            {!r.passed && r.error && <details style={{ marginTop: 4 }}><summary className="muted small">Original error message</summary><pre className="mono small" style={{ whiteSpace: 'pre-wrap' }}>{r.error}</pre></details>}
            {!r.passed && (r.error || r.friendly) && !report.compileError && <div style={{ marginTop: 8 }}><ExplainButton small input={{ friendly: r.friendly, raw: r.error || '', files }} /></div>}
          </div>
        </div>
      ))}
      <div className="muted small">{report.results.filter(r => r.passed).length} of {report.results.length} checks passed · {(report.durationMs / 1000).toFixed(1)}s</div>
    </div>
  );
}

function Hints({ hints, used, onUse, solution, solutionViewed, onSolution, lang }: { hints: string[]; used: number; onUse: () => void; solution: FileMap; solutionViewed?: boolean; onSolution: () => void; lang: Language }) {
  const { state } = useApp();
  const [confirm, setConfirm] = useState(false);
  return (
    <div style={{ marginTop: 14 }}>
      {hints.slice(0, used).map((h, i) => <div className="hint" key={i}><b>Hint {i + 1}:</b> <Markdown text={h} className="prose-inline" /></div>)}
      <div className="row wrap" style={{ marginTop: 10 }}>
        {used < hints.length && <button className="btn sm" onClick={onUse}><IconBulb size={14} /> {used === 0 ? 'Show a hint' : `Next hint (${used + 1} of ${hints.length})`}</button>}
        {used >= hints.length && !solutionViewed && !confirm && <button className="btn sm ghost" onClick={() => setConfirm(true)}>Show worked solution</button>}
        {confirm && !solutionViewed && <span className="row small">Try once more with the hints? <button className="btn sm danger" onClick={onSolution}>Show it anyway</button><button className="btn sm ghost" onClick={() => setConfirm(false)}>Keep trying</button></span>}
      </div>
      {solutionViewed && (
        <div className="section">
          <div className="section-title">Worked solution</div>
          <p className="muted small" style={{ marginTop: -4 }}>Read it, then close it and write your own version — your code still has to pass the checks. Other correct approaches are accepted too.</p>
          {Object.entries(solution).filter(([n]) => !n.startsWith('.')).map(([n, code]) => (
            <div key={n} className="example" style={{ marginBottom: 8 }}>
              <div className="muted small" style={{ padding: '6px 12px' }}>{n}</div>
              <div style={{ height: Math.min(30 + code.split('\n').length * 22, 380) }}><Editor value={code} mode={modeForFile(n, lang.editor)} theme={state.settings.theme} fontSize={13} readOnly autocomplete={false} /></div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function NextButton({ course, nav }: { course: Course; nav: Nav }) {
  const app = useApp();
  return nav.next
    ? <button className="btn primary" onClick={() => app.go({ name: 'lesson', courseId: course.id, lessonId: nav.next!.id })}>Next: {nav.next.title} <IconArrowRight size={15} /></button>
    : <button className="btn primary" onClick={() => app.go({ name: 'course', courseId: course.id })}>Back to the course <IconArrowRight size={15} /></button>;
}

function useLeftSplit() {
  return useSplit('x', 0.42, 0.25, 0.65);
}

function Layout({ left, right }: { left: React.ReactNode; right: React.ReactNode }) {
  const split = useLeftSplit();
  return (
    <div className="ws" ref={split.ref} style={{ ['--left' as any]: `${Math.round(split.ratio * 100)}%` }}>
      <div className="ws-left">{left}</div>
      <div className={`splitter ${split.drag ? 'drag' : ''}`} {...split.handle} aria-label="Resize instructions panel" />
      {right}
    </div>
  );
}

// ---------------------------------------------------------------- exercise lessons
function useExercise(p: InnerProps, ex: Exercise, slot?: { get: () => FileMap | undefined; set: (f: FileMap) => void }) {
  const app = useApp();
  const lp = app.lessonProgress(p.course.id, p.lesson.id);
  const saved = slot ? slot.get() : lp?.files;
  const [files, setFiles] = useState<FileMap>(saved ?? starterFiles(p.lang, ex));
  const [report, setReport] = useState<CheckReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [bump, setBump] = useState(0);
  const save = useRef<number>();
  const onFiles = (f: FileMap) => {
    setFiles(f);
    clearTimeout(save.current);
    save.current = window.setTimeout(() => slot ? slot.set(f) : app.patchLesson(p.course.id, p.lesson.id, { files: f }), 300);
  };
  const reset = () => { const f = starterFiles(p.lang, ex); setFiles(f); slot ? slot.set(f) : app.patchLesson(p.course.id, p.lesson.id, { files: f }); setReport(null); };
  const check = useCallback(async (): Promise<boolean> => {
    if (checking) return false;
    setChecking(true); setError(null); setBump(b => b + 1);
    try {
      const r = await evaluate(p.lang, ex, files, app.ensureRuntime);
      const cur = app.lessonProgress(p.course.id, p.lesson.id);
      app.patchLesson(p.course.id, p.lesson.id, { attempts: (cur?.attempts ?? 0) + 1 });
      if ('error' in r) { setError(r.error); setReport(null); return false; }
      setReport(r);
      return r.passed;
    } finally { setChecking(false); }
  }, [files, checking]);
  return { files, onFiles, reset, report, error, checking, check, bump };
}

function ExerciseLesson(p: InnerProps) {
  const app = useApp();
  const ex = p.lesson.exercise!;
  const lp = app.lessonProgress(p.course.id, p.lesson.id);
  const done = lp?.status === 'completed';
  const e = useExercise(p, ex);
  const [mode, setMode] = useState<'exercise' | 'example'>('exercise');
  const exEntry = entryFor(p.lang, ex);
  const [exampleFiles, setExampleFiles] = useState<FileMap>({ [p.lang.runtime === 'browser' ? 'index.html' : exEntry]: p.lesson.example?.code ?? '' });
  const [justPassed, setJustPassed] = useState(false);
  const exerciseRef = useRef<HTMLDivElement>(null);

  const doCheck = async () => {
    setMode('exercise');
    const ok = await e.check();
    if (ok) {
      app.completeLesson(p.course.id, p.lesson.id, { files: e.files });
      setJustPassed(true);
    } else setJustPassed(false);   // a later failing check must not keep showing "All checks passed"
  };
  useCheckShortcut(doCheck, e.checking);

  const left = (
    <>
      <TopBar {...p} />
      <div className="lesson-body">
        <Header module={p.module} lesson={p.lesson} />
        <Teaching lesson={p.lesson} lang={p.lang} onTryExample={p.lesson.example ? () => setMode('example') : undefined} />
        <div className="section" ref={exerciseRef}>
          <div className="section-title">{p.lesson.kind === 'debug' ? 'Fix the bug' : p.lesson.kind === 'complete' ? 'Complete the code' : p.lesson.kind === 'challenge' ? 'Challenge' : p.lesson.kind === 'review' ? 'Review exercise' : 'Your turn'}</div>
          <div className="exercise-box">
            <Markdown text={ex.prompt} />
            <div className="row wrap" style={{ marginTop: 6 }}>
              <button className="btn ok" onClick={doCheck} disabled={e.checking}>{e.checking ? <span className="spinner" /> : <IconCheck size={15} />} {e.checking ? 'Checking…' : 'Check my code'} <kbd>Ctrl+⇧+↵</kbd></button>
              {mode === 'example' && <button className="btn sm ghost" onClick={() => setMode('exercise')}>Back to the exercise code</button>}
            </div>
            {(justPassed || (done && !(e.report && !e.report.passed))) && (
              <div className="success-banner" style={{ marginTop: 14 }}>
                {justPassed ? <Celebrate /> : <span className="success-check"><IconCheck size={18} /></span>}
                <div style={{ flex: 1 }}><b>{justPassed ? 'All checks passed — nicely done!' : 'You have completed this lesson.'}</b>{justPassed && <span className="xp-gain">+{xpForKind(p.lesson.kind)} XP</span>}<div className="muted small">{justPassed ? 'Your solution is saved. You can keep experimenting or move on.' : 'Feel free to retry: edit your code and check again any time.'}</div></div>
                <NextButton course={p.course} nav={p.nav} />
              </div>
            )}
            <div style={{ marginTop: 14 }}><CheckResults report={e.report} error={e.error} lang={p.lang} files={e.files} /></div>
            <Hints hints={ex.hints} used={lp?.hintsUsed ?? 0} lang={p.lang}
              onUse={() => app.patchLesson(p.course.id, p.lesson.id, { hintsUsed: (lp?.hintsUsed ?? 0) + 1 })}
              solution={solutionFiles(p.lang, ex)} solutionViewed={lp?.solutionViewed}
              onSolution={() => app.patchLesson(p.course.id, p.lesson.id, { solutionViewed: true })} />
          </div>
        </div>
      </div>
    </>
  );

  const firstFail = e.report?.results.find(r => !r.passed && r.friendly?.line);
  const right = mode === 'exercise'
    ? <CodeWorkspace language={p.lang} files={e.files} onFiles={e.onFiles} entry={exEntry} onReset={e.reset} sqlSetup={ex.setup}
        sessionKey={`${p.course.id}:${p.lesson.id}`} showChecks={e.bump}
        errorLine={firstFail ? { line: firstFail.friendly!.line, file: firstFail.friendly!.file } : e.report?.friendly?.line ? { line: e.report.friendly.line, file: e.report.friendly.file } : null}
        checksPanel={<CheckResults report={e.report} error={e.error} lang={p.lang} files={e.files} />}
        toolbarExtra={<><span className="chip">Exercise</span><button className="btn sm ok" onClick={doCheck} disabled={e.checking}><IconCheck size={14} /> Check</button></>} />
    : <CodeWorkspace language={p.lang} files={exampleFiles} onFiles={setExampleFiles} entry={Object.keys(exampleFiles)[0]} sqlSetup={ex.setup}
        sessionKey={`${p.course.id}:${p.lesson.id}:example`}
        onReset={() => setExampleFiles({ [Object.keys(exampleFiles)[0]]: p.lesson.example?.code ?? '' })}
        toolbarExtra={<><span className="chip early">Example sandbox</span><button className="btn sm" onClick={() => setMode('exercise')}>Exercise →</button></>} />;
  return <Layout left={left} right={right} />;
}

// ---------------------------------------------------------------- predict the output
function PredictLesson(p: InnerProps) {
  const app = useApp();
  const pr = p.lesson.predict!;
  const lp = app.lessonProgress(p.course.id, p.lesson.id);
  const [guess, setGuess] = useState(lp?.prediction ?? '');
  const [result, setResult] = useState<{ actual: string; correct: boolean; error?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const entry = entryFor(p.lang);

  const submit = async () => {
    setBusy(true);
    try {
      // The code is genuinely executed; the real output is compared with the prediction.
      const r = await evaluate(p.lang, { checks: [{ type: 'output', name: 'run', expect: '', stdin: pr.stdin }], solution: pr.code }, { [entry]: pr.code }, app.ensureRuntime);
      if ('error' in r) { setResult({ actual: '', correct: false, error: r.error }); return; }
      const res = r.results[0];
      const actual = res.actual ?? '';
      const correct = normalize(actual) === normalize(guess);
      setResult({ actual, correct, error: res.error });
      app.patchLesson(p.course.id, p.lesson.id, { prediction: guess, attempts: (lp?.attempts ?? 0) + 1 });
      if (correct) app.completeLesson(p.course.id, p.lesson.id, { prediction: guess });
    } finally { setBusy(false); }
  };

  const left = (
    <>
      <TopBar {...p} />
      <div className="lesson-body">
        <Header module={p.module} lesson={p.lesson} />
        <Teaching lesson={p.lesson} lang={p.lang} />
        <div className="section">
          <div className="section-title">Predict the output</div>
          <div className="exercise-box">
            <p style={{ marginTop: 0 }}>Read the program on the right <b>without running it</b>. Type exactly what you think it will print, one line per printed line{pr.stdin ? `. It will receive this input: ${pr.stdin.trim().split('\n').map(s => `"${s}"`).join(', ')}` : ''}.</p>
            <textarea className="input mono" rows={6} value={guess} onChange={e => setGuess(e.target.value)} aria-label="Your prediction" placeholder="Your prediction…" />
            <div className="row" style={{ marginTop: 10 }}>
              <button className="btn ok" onClick={submit} disabled={busy || !guess.trim()}><IconPlay size={14} /> {busy ? 'Running…' : 'Run it and compare'}</button>
            </div>
            {result && (
              <div style={{ marginTop: 14 }}>
                {result.error && <div className="friendly"><b>Error</b><pre className="mono small">{result.error}</pre></div>}
                <div className={result.correct ? 'success-banner' : 'friendly'} style={{ marginBottom: 10 }}>
                  {result.correct ? <><Celebrate /><div style={{ flex: 1 }}><b>Correct prediction!</b></div><NextButton course={p.course} nav={p.nav} /></> : <div><b>Not quite.</b> Compare your prediction with the real output, read the explanation, then try again.</div>}
                </div>
                <div className="diff"><div><div className="muted small">Your prediction</div><pre>{normalize(guess) || '(empty)'}</pre></div><div><div className="muted small">Actual output</div><pre>{normalize(result.actual) || '(nothing)'}</pre></div></div>
                {!result.correct && <div className="section"><div className="section-title">Why</div><Markdown text={pr.explain} /></div>}
              </div>
            )}
            {lp?.status === 'completed' && !result && <div className="success-banner" style={{ marginTop: 12 }}><IconCheck size={18} /><div style={{ flex: 1 }}>You predicted this one correctly.</div><NextButton course={p.course} nav={p.nav} /></div>}
          </div>
        </div>
      </div>
    </>
  );
  const right = (
    <div className="ws-right" style={{ gridTemplateRows: 'auto 1fr' }}>
      <div className="toolbar"><span className="tab active">{entry}</span><div className="spacer" /><span className="chip">Read-only</span></div>
      <Editor value={pr.code} mode={p.lang.editor} theme={app.state.settings.theme} fontSize={app.state.settings.editorFontSize} readOnly autocomplete={false} />
    </div>
  );
  return <Layout left={left} right={right} />;
}

// ---------------------------------------------------------------- quiz
function QuizBlock({ questions, answers, setAnswers, submitted, lang }: { questions: NonNullable<Lesson['quiz']>; answers: Record<number, number>; setAnswers: (a: Record<number, number>) => void; submitted: boolean; lang: Language }) {
  const { state } = useApp();
  return (
    <>
      {questions.map((q, i) => (
        <div className="quiz-q" key={i} role="radiogroup" aria-label={`Question ${i + 1}`}>
          <div className="row" style={{ alignItems: 'flex-start' }}><b style={{ flex: 'none' }}>{i + 1}.</b><Markdown text={q.q} /></div>
          {q.code && <div className="example" style={{ margin: '8px 0' }}><div style={{ height: Math.min(30 + q.code.split('\n').length * 21, 320) }}><Editor value={q.code} mode={lang.editor} theme={state.settings.theme} fontSize={13} readOnly autocomplete={false} /></div></div>}
          {q.choices.map((c, j) => {
            const sel = answers[i] === j;
            const cls = submitted ? (j === q.answer ? 'right' : sel ? 'wrong' : '') : sel ? 'sel' : '';
            return (
              <div key={j} className={`choice ${cls}`} role="radio" aria-checked={sel} tabIndex={0}
                onClick={() => !submitted && setAnswers({ ...answers, [i]: j })}
                onKeyDown={(e) => { if (!submitted && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); setAnswers({ ...answers, [i]: j }); } }}>
                <span className="mono" style={{ color: 'var(--text-3)' }}>{String.fromCharCode(65 + j)}</span><Markdown text={c} className="prose-inline" />
              </div>
            );
          })}
          {submitted && <div className="hint" style={{ background: answers[i] === q.answer ? 'var(--ok-soft)' : 'var(--warn-soft)' }}><Markdown text={q.explain} className="prose-inline" /></div>}
        </div>
      ))}
    </>
  );
}

function scoreOf(qs: NonNullable<Lesson['quiz']>, a: Record<number, number>) {
  return Math.round(100 * qs.filter((q, i) => a[i] === q.answer).length / qs.length);
}

function QuizLesson(p: InnerProps) {
  const app = useApp();
  const qs = p.lesson.quiz!;
  const lp = app.lessonProgress(p.course.id, p.lesson.id);
  const [answers, setAnswers] = useState<Record<number, number>>(lp?.quizAnswers ?? {});
  const [submitted, setSubmitted] = useState(!!lp?.quizSubmitted);
  const pass = p.lesson.passMark ?? 70;
  const score = scoreOf(qs, answers);
  const submit = () => {
    setSubmitted(true);
    app.patchLesson(p.course.id, p.lesson.id, { quizAnswers: answers, quizSubmitted: true, score, attempts: (lp?.attempts ?? 0) + 1 });
    if (score >= pass) app.completeLesson(p.course.id, p.lesson.id, { score });
  };
  const retry = () => { setAnswers({}); setSubmitted(false); app.patchLesson(p.course.id, p.lesson.id, { quizAnswers: {}, quizSubmitted: false }); };
  return (
    <div className="page"><TopBar {...p} />
      <div className="page-inner" style={{ maxWidth: 820 }}>
        <Header module={p.module} lesson={p.lesson} />
        <Markdown text={p.lesson.body} />
        <QuizBlock questions={qs} answers={answers} setAnswers={setAnswers} submitted={submitted} lang={p.lang} />
        {!submitted
          ? <button className="btn primary lg" disabled={Object.keys(answers).length < qs.length} onClick={submit}>Submit answers</button>
          : <div className={score >= pass ? 'success-banner' : 'friendly'} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <div style={{ flex: 1 }}><b>You scored {score}%.</b> {score >= pass ? 'Passed!' : `You need ${pass}% to pass — review the explanations and try again.`}</div>
              <button className="btn" onClick={retry}>Retry</button>
              {score >= pass && <NextButton course={p.course} nav={p.nav} />}
            </div>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- project
function ProjectLesson(p: InnerProps) {
  const app = useApp();
  const proj = p.lesson.project!;
  const lp = app.lessonProgress(p.course.id, p.lesson.id);
  const stepIndex = Math.min(lp?.stepIndex ?? 0, proj.steps.length - 1);
  const allDone = lp?.status === 'completed';
  const [viewStep, setViewStep] = useState(allDone ? proj.steps.length - 1 : stepIndex);
  const step: ProjectStep = proj.steps[viewStep];
  const pseudoEx: Exercise = { prompt: step.instructions, checks: step.checks, hints: step.hints, solution: step.solution, files: proj.files, entry: proj.entry, setup: proj.setup };
  const e = useExercise(p, { ...pseudoEx, files: proj.files });
  const [hintsUsed, setHintsUsed] = useState(0);
  const [showSol, setShowSol] = useState(false);
  useEffect(() => { setHintsUsed(0); setShowSol(false); }, [viewStep]);

  const doCheck = async () => {
    const ok = await e.check();
    if (!ok) return;
    if (viewStep >= stepIndex) {
      const next = viewStep + 1;
      if (next >= proj.steps.length) {
        app.completeLesson(p.course.id, p.lesson.id, { files: e.files, stepIndex: proj.steps.length - 1 });
        app.toast({ title: 'Project complete!', body: `${p.lesson.title} is finished. You can export it from the course page.` });
      } else {
        app.patchLesson(p.course.id, p.lesson.id, { stepIndex: next, files: e.files });
        app.toast({ title: `Step ${viewStep + 1} complete`, body: `Next: ${proj.steps[next].title}` });
        setViewStep(next);
      }
    }
  };
  useCheckShortcut(doCheck, e.checking);
  const left = (
    <>
      <TopBar {...p} />
      <div className="lesson-body">
        <Header module={p.module} lesson={p.lesson} />
        <Markdown text={proj.brief} />
        <div className="section"><div className="section-title">Milestones</div>
          <div className="steps">
            {proj.steps.map((s, i) => {
              const isDone = allDone || i < stepIndex;
              const locked = !allDone && i > stepIndex;
              return (
                <button key={i} className={`step ${i === viewStep ? 'current' : ''}`} style={{ border: 0, background: i === viewStep ? undefined : 'none', cursor: locked ? 'not-allowed' : 'pointer', textAlign: 'left' }} disabled={locked} onClick={() => setViewStep(i)}>
                  <span className={`status-dot ${isDone ? 'done' : i === stepIndex ? 'started' : ''}`}>{isDone && <IconCheck size={12} />}</span>
                  <span style={{ opacity: locked ? .5 : 1 }}>{i + 1}. {s.title}</span>
                </button>
              );
            })}
          </div>
        </div>
        <div className="section">
          <div className="section-title">Step {viewStep + 1}: {step.title}</div>
          <div className="exercise-box">
            <Markdown text={step.instructions} />
            <button className="btn ok" onClick={doCheck} disabled={e.checking}><IconCheck size={15} /> {e.checking ? 'Checking…' : 'Check this step'} <kbd>Ctrl+⇧+↵</kbd></button>
            {allDone && <div className="success-banner" style={{ marginTop: 14 }}><Celebrate /><div style={{ flex: 1 }}><b>Project complete.</b> <span className="muted">Keep improving it — your files are saved.</span></div><NextButton course={p.course} nav={p.nav} /></div>}
            <div style={{ marginTop: 14 }}><CheckResults report={e.report} error={e.error} lang={p.lang} files={e.files} /></div>
            <Hints hints={step.hints} used={hintsUsed} lang={p.lang} onUse={() => { setHintsUsed(h => h + 1); app.patchLesson(p.course.id, p.lesson.id, { hintsUsed: (lp?.hintsUsed ?? 0) + 1 }); }}
              solution={step.solution} solutionViewed={showSol} onSolution={() => { setShowSol(true); app.patchLesson(p.course.id, p.lesson.id, { solutionViewed: true }); }} />
          </div>
        </div>
      </div>
    </>
  );
  const right = <CodeWorkspace language={p.lang} files={e.files} onFiles={e.onFiles} entry={entryFor(p.lang, proj)} onReset={e.reset} resetLabel="Reset project files" sqlSetup={proj.setup}
    sessionKey={`${p.course.id}:${p.lesson.id}`} showChecks={e.bump} allowNewFiles={p.lang.runtime !== "sqljs"}
    checksPanel={<CheckResults report={e.report} error={e.error} lang={p.lang} files={e.files} />}
    toolbarExtra={<><span className="chip">Project</span><button className="btn sm ok" onClick={doCheck} disabled={e.checking}><IconCheck size={14} /> Check step</button></>} />;
  return <Layout left={left} right={right} />;
}

/**
 * Ctrl+Shift+Enter (Cmd+Shift+Enter on a Mac) runs the same check as the Check button, from anywhere on the
 * page, including inside the code editor. Listens in the capture phase so the editor can't swallow it, ignores
 * key-repeat and does nothing while a check is already running.
 */
function useCheckShortcut(run: () => unknown, busy: boolean) {
  const ref = useRef({ run, busy });
  ref.current = { run, busy };
  useEffect(() => {
    const h = (ev: KeyboardEvent) => {
      if (!isCheckShortcut(ev)) return;
      ev.preventDefault();
      ev.stopPropagation();
      if (ev.repeat || ref.current.busy) return;
      ref.current.run();
    };
    window.addEventListener('keydown', h, true);
    return () => window.removeEventListener('keydown', h, true);
  }, []);
}

// ---------------------------------------------------------------- assessment
function AssessmentLesson(p: InnerProps) {
  const app = useApp();
  const L = p.lesson;
  const tasks = L.tasks ?? [];
  const lp = app.lessonProgress(p.course.id, p.lesson.id);
  const [phase, setPhase] = useState<'quiz' | number>(lp?.quizSubmitted && (lp.score ?? 0) >= (L.passMark ?? 70) ? 0 : 'quiz');
  const [answers, setAnswers] = useState<Record<number, number>>(lp?.quizAnswers ?? {});
  const [submitted, setSubmitted] = useState(!!lp?.quizSubmitted);
  const pass = L.passMark ?? 70;
  const passed = new Set(lp?.tasksPassed ?? []);
  const quizOk = submitted && scoreOf(L.quiz ?? [], answers) >= pass;
  const finishIfDone = (tp: number[]) => {
    if (quizOk && tasks.every((_, i) => tp.includes(i))) app.completeLesson(p.course.id, p.lesson.id, { tasksPassed: tp });
  };

  if (phase === 'quiz') {
    const score = scoreOf(L.quiz ?? [], answers);
    return (
      <div className="page"><TopBar {...p} />
        <div className="page-inner" style={{ maxWidth: 820 }}>
          <Header module={p.module} lesson={L} />
          <Markdown text={L.body} />
          <div className="section-title">Part 1 — Knowledge check ({(L.quiz ?? []).length} questions, pass mark {pass}%)</div>
          <QuizBlock questions={L.quiz ?? []} answers={answers} setAnswers={setAnswers} submitted={submitted} lang={p.lang} />
          {!submitted
            ? <button className="btn primary lg" disabled={Object.keys(answers).length < (L.quiz ?? []).length} onClick={() => { setSubmitted(true); app.patchLesson(p.course.id, L.id, { quizAnswers: answers, quizSubmitted: true, score }); }}>Submit</button>
            : <div className={score >= pass ? 'success-banner' : 'friendly'} style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                <div style={{ flex: 1 }}><b>{score}%</b> — {score >= pass ? 'passed. Now for the coding tasks.' : `you need ${pass}%. Review and retry.`}</div>
                <button className="btn" onClick={() => { setAnswers({}); setSubmitted(false); }}>Retry</button>
                {score >= pass && <button className="btn primary" onClick={() => setPhase(0)}>Part 2: coding tasks <IconArrowRight size={15} /></button>}
              </div>}
        </div>
      </div>
    );
  }
  const ti = phase;
  const task = tasks[ti];
  return <AssessmentTask key={ti} p={p} task={task} ti={ti} total={tasks.length} passed={passed} setPhase={setPhase}
    onPassed={() => { const tp = Array.from(new Set([...(lp?.tasksPassed ?? []), ti])); app.patchLesson(p.course.id, L.id, { tasksPassed: tp }); finishIfDone(tp); }} />;
}

function AssessmentTask({ p, task, ti, total, passed, setPhase, onPassed }: { p: InnerProps; task: Exercise & { title: string }; ti: number; total: number; passed: Set<number>; setPhase: (x: 'quiz' | number) => void; onPassed: () => void }) {
  const app = useApp();
  const lp = app.lessonProgress(p.course.id, p.lesson.id);
  const slot = {
    get: () => app.lessonProgress(p.course.id, p.lesson.id)?.taskFiles?.[ti],
    set: (f: FileMap) => app.patchLesson(p.course.id, p.lesson.id, { taskFiles: { ...(app.lessonProgress(p.course.id, p.lesson.id)?.taskFiles ?? {}), [ti]: f } }),
  };
  const e = useExercise(p, task, slot);
  const [hints, setHints] = useState(0);
  const [sol, setSol] = useState(false);
  const doCheck = async () => { if (await e.check()) onPassed(); };
  useCheckShortcut(doCheck, e.checking);
  const done = lp?.status === 'completed';
  const left = (
    <>
      <TopBar {...p} />
      <div className="lesson-body">
        <div className="row wrap"><span className="chip">Final assessment</span><span className="muted small">Task {ti + 1} of {total}</span></div>
        <h1 style={{ marginTop: 10 }}>{task.title}</h1>
        <div className="row wrap" style={{ margin: '12px 0' }}>
          <button className="btn sm ghost" onClick={() => setPhase('quiz')}>Quiz ✓</button>
          {Array.from({ length: total }, (_, i) => <button key={i} className={`btn sm ${i === ti ? 'primary' : ''}`} onClick={() => setPhase(i)}>{passed.has(i) ? '✓ ' : ''}Task {i + 1}</button>)}
        </div>
        <div className="exercise-box">
          <Markdown text={task.prompt} />
          <button className="btn ok" onClick={doCheck} disabled={e.checking}><IconCheck size={15} /> {e.checking ? 'Checking…' : 'Check'} <kbd>Ctrl+⇧+↵</kbd></button>
          {passed.has(ti) && <div className="success-banner" style={{ marginTop: 12 }}><IconCheck size={18} /><div style={{ flex: 1 }}>Task passed.</div>{ti < total - 1 ? <button className="btn primary" onClick={() => setPhase(ti + 1)}>Next task <IconArrowRight size={15} /></button> : done ? <NextButton course={p.course} nav={p.nav} /> : null}</div>}
          {done && ti === total - 1 && <div className="success-banner" style={{ marginTop: 12 }}><b>🎓 Assessment passed. Congratulations!</b></div>}
          <div style={{ marginTop: 14 }}><CheckResults report={e.report} error={e.error} lang={p.lang} files={e.files} /></div>
          <Hints hints={task.hints} used={hints} lang={p.lang} onUse={() => setHints(h => h + 1)} solution={solutionFiles(p.lang, task)} solutionViewed={sol} onSolution={() => setSol(true)} />
        </div>
      </div>
    </>
  );
  const right = <CodeWorkspace language={p.lang} files={e.files} onFiles={e.onFiles} entry={entryFor(p.lang, task)} onReset={e.reset} sqlSetup={task.setup}
    sessionKey={`${p.course.id}:${p.lesson.id}:t${ti}`} showChecks={e.bump} checksPanel={<CheckResults report={e.report} error={e.error} lang={p.lang} files={e.files} />}
    toolbarExtra={<button className="btn sm ok" onClick={doCheck} disabled={e.checking}><IconCheck size={14} /> Check</button>} />;
  return <Layout left={left} right={right} />;
}
