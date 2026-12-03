import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '../lib/store';
import type { Course } from '../../shared/types';
import { applySession, MASTERED_BOX, pickSession, poolForCourse, reviewSummary, type ReviewQ } from '../lib/review';
import { ACHIEVEMENTS, newAchievements } from '../lib/progress';
import { Markdown } from '../components/Markdown';
import { Editor } from '../components/Editor';
import { Ring } from '../components/Ring';
import { LangBadge } from '../components/LangDropdown';
import { IconArrowRight, IconCards, IconCheck, IconFlame, IconX, IconBook, IconReset } from '../components/Icons';

const SOURCE_LABEL: Record<ReviewQ['source'], string> = { quiz: 'Quiz question', term: 'Key term', mistake: 'Common mistake' };

/** Loads every course with progress and builds the review question pool. */
export function usePool() {
  const app = useApp();
  const ids = Object.keys(app.state.courses);
  const [courses, setCourses] = useState<Course[] | null>(null);
  useEffect(() => { Promise.all(ids.map(id => app.getCourse(id).catch(() => null))).then(cs => setCourses(cs.filter(Boolean) as Course[])); }, [ids.join(',')]);
  const pool = useMemo(() => (courses ?? []).flatMap(c => poolForCourse(c, app.state.courses[c.id])), [courses, app.state.courses]);
  return { pool, loading: courses === null };
}

export function Review({ courseId }: { courseId?: string }) {
  const app = useApp();
  const { pool, loading } = usePool();
  const [filter, setFilter] = useState<string>(courseId ?? 'all');
  const [session, setSession] = useState<ReviewQ[] | null>(null);
  const [results, setResults] = useState<{ q: ReviewQ; picked: number; correct: boolean }[] | null>(null);

  const scoped = filter === 'all' ? pool : pool.filter(q => q.courseId === filter);
  const sum = reviewSummary(scoped, app.state.review);
  const len = app.state.settings.reviewLength || 10;

  const start = () => { setResults(null); setSession(pickSession(scoped, app.state.review, len)); };
  const finish = useCallback((res: { q: ReviewQ; picked: number; correct: boolean }[]) => {
    setSession(null); setResults(res);
    app.update(s => {
      let next = applySession(s, res.map(r => ({ key: r.q.key, correct: r.correct })));
      const unlocked = newAchievements(next, app.catalog);
      if (unlocked.length) {
        const ach = { ...next.achievements };
        for (const id of unlocked) {
          ach[id] = new Date().toISOString();
          const def = ACHIEVEMENTS.find(a => a.id === id)!;
          setTimeout(() => app.toast({ title: `Achievement unlocked: ${def.title}`, body: def.desc, kind: 'achievement' }), 300);
        }
        next = { ...next, achievements: ach };
      }
      return next;
    });
  }, [app]);

  if (session) return <ReviewSession questions={session} onDone={finish} onQuit={() => setSession(null)} />;
  if (results) return <ReviewResults results={results} onAgain={start} onDone={() => setResults(null)} />;

  const coursesWithQs = app.catalog.courses.filter(c => pool.some(q => q.courseId === c.id));
  const acc = app.state.review.answered ? Math.round(100 * app.state.review.correct / app.state.review.answered) : 0;
  const ready = sum.due + sum.fresh;

  return (
    <div className="page"><div className="page-inner stagger">
      <div className="page-head">
        <div><div className="eyebrow">Keep it fresh</div><h1>Review</h1>
          <p className="sub">Short quizzes on lessons you’ve finished. Questions you get right come back after longer and longer gaps. The ones you miss come back sooner, so they stick.</p></div>
      </div>

      {loading ? <div className="card"><div className="skeleton" style={{ height: 120 }} /></div>
        : pool.length === 0 ? (
          <div className="card empty">
            <div className="empty-ico"><IconCards size={26} /></div>
            <h2 style={{ margin: 0, color: 'var(--text)' }}>Nothing to review yet</h2>
            <p style={{ maxWidth: 460, margin: 0 }}>Review questions come from the quizzes, key terms and common mistakes in lessons you’ve completed. Finish a few lessons and come back.</p>
            <button className="btn primary" onClick={() => app.go({ name: 'home' })}>Continue learning <IconArrowRight size={15} /></button>
          </div>
        ) : (
          <>
            <div className="review-hero card">
              <div className="review-hero-main">
                <div className="review-due">
                  <Ring value={sum.total ? sum.mastered / sum.total : 0} size={112}><div className="review-ring-text"><b>{sum.mastered}</b><span>mastered</span></div></Ring>
                  <div>
                    <h2 style={{ margin: 0 }}>{sum.due > 0 ? `${sum.due} question${sum.due === 1 ? '' : 's'} due` : sum.fresh > 0 ? `${sum.fresh} new question${sum.fresh === 1 ? '' : 's'} ready` : 'All caught up'}</h2>
                    <p className="muted" style={{ margin: '4px 0 14px' }}>{sum.due > 0 ? 'These are ready to be refreshed today.' : sum.fresh > 0 ? 'From lessons you’ve finished but haven’t reviewed yet.' : 'Nothing is due today. You can still practise; questions you know well get pushed further out.'}</p>
                    <div className="row wrap">
                      <button className="btn primary lg" onClick={start}><IconCards size={17} /> Start review · {Math.min(len, scoped.length)} questions</button>
                      <div className="seg" role="group" aria-label="Questions per session">
                        {[5, 10, 20].map(n => <button key={n} className={len === n ? 'on' : ''} onClick={() => app.update(s => ({ ...s, settings: { ...s.settings, reviewLength: n } }))}>{n}</button>)}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
              <div className="review-stats">
                <div><b>{sum.due}</b><span>Due now</span></div>
                <div><b>{sum.fresh}</b><span>New</span></div>
                <div><b>{sum.learning}</b><span>Learning</span></div>
                <div><b>{sum.mastered}</b><span>Mastered</span></div>
              </div>
            </div>

            {coursesWithQs.length > 1 && (
              <div className="row wrap" style={{ margin: '18px 0' }} role="group" aria-label="Choose what to review">
                <button className={`pill-btn ${filter === 'all' ? 'on' : ''}`} onClick={() => setFilter('all')}>All courses <span>{pool.length}</span></button>
                {coursesWithQs.map(c => <button key={c.id} className={`pill-btn ${filter === c.id ? 'on' : ''}`} onClick={() => setFilter(c.id)}><LangBadge l={app.language(c.language)!} sm /> {app.language(c.language)!.name} <span>{pool.filter(q => q.courseId === c.id).length}</span></button>)}
              </div>
            )}

            <div className="grid cols-3" style={{ marginTop: coursesWithQs.length > 1 ? 0 : 18 }}>
              <div className="card"><div className="stat"><b>{app.state.review.sessions}</b><span>review sessions finished</span></div></div>
              <div className="card"><div className="stat"><b>{app.state.review.answered ? `${acc}%` : '–'}</b><span>accuracy across {app.state.review.answered} answers</span></div></div>
              <div className="card review-how">
                <b>How it works</b>
                <div className="boxes">{[1, 2, 3, 4, 5].map(b => <span key={b} className={b >= MASTERED_BOX ? 'm' : ''}>{['1d', '3d', '1w', '2w', '1m'][b - 1]}</span>)}</div>
                <span className="muted small">Each right answer pushes a question to a longer gap. A miss sends it back to the start.</span>
              </div>
            </div>
          </>
        )}
    </div></div>
  );
}

function ReviewSession({ questions, onDone, onQuit }: { questions: ReviewQ[]; onDone: (r: { q: ReviewQ; picked: number; correct: boolean }[]) => void; onQuit: () => void }) {
  const app = useApp();
  const [i, setI] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [res, setRes] = useState<{ q: ReviewQ; picked: number; correct: boolean }[]>([]);
  const [combo, setCombo] = useState(0);
  const q = questions[i];
  const lang = app.language(q.language)!;
  const answered = picked !== null;
  const correct = answered && picked === q.answer;

  const choose = (j: number) => {
    if (answered) return;
    setPicked(j);
    const ok = j === q.answer;
    setCombo(c => ok ? c + 1 : 0);
    setRes(r => [...r, { q, picked: j, correct: ok }]);
  };
  const next = () => {
    if (!answered) return;
    if (i + 1 >= questions.length) { onDone(res); return; }
    setI(i + 1); setPicked(null);
  };
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.('.cm-editor')) return;
      const n = '1234'.indexOf(e.key) >= 0 ? '1234'.indexOf(e.key) : 'abcd'.indexOf(e.key.toLowerCase());
      if (!answered && n >= 0 && n < q.choices.length) { e.preventDefault(); choose(n); }
      else if (answered && (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowRight')) { e.preventDefault(); next(); }
      else if (e.key === 'Escape') onQuit();
    };
    window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h);
  });

  return (
    <div className="page review-page"><div className="page-inner" style={{ maxWidth: 820 }}>
      <div className="review-top">
        <button className="btn ghost sm" onClick={onQuit}><IconX size={15} /> End review</button>
        <div className="review-progress" aria-label={`Question ${i + 1} of ${questions.length}`}>
          {questions.map((_, k) => <i key={k} className={k < res.length ? (res[k].correct ? 'ok' : 'bad') : k === i ? 'cur' : ''} />)}
        </div>
        <span className={`review-combo ${combo >= 2 ? 'on' : ''}`}><IconFlame size={15} /> {combo}</span>
      </div>

      <div className="review-card" key={q.key}>
        <div className="row wrap" style={{ marginBottom: 12 }}>
          <span className={`chip ${q.source === 'quiz' ? 'early' : q.source === 'term' ? 'full' : 'development'}`}>{SOURCE_LABEL[q.source]}</span>
          <span className="muted small row" style={{ gap: 6 }}><LangBadge l={lang} sm /> {q.lessonTitle}</span>
          <span className="spacer" />
          <span className="muted small">{i + 1} / {questions.length}</span>
        </div>
        <div className="review-q"><Markdown text={q.q} /></div>
        {q.code && <div className="example" style={{ margin: '10px 0 4px' }}><div style={{ height: Math.min(30 + q.code.split('\n').length * 21, 300) }}><Editor value={q.code} mode={lang.editor} theme={app.state.settings.theme} fontSize={13} readOnly autocomplete={false} /></div></div>}
        <div className="review-choices" role="radiogroup">
          {q.choices.map((c, j) => {
            const cls = answered ? (j === q.answer ? 'right' : j === picked ? 'wrong' : 'dim') : '';
            return (
              <button key={j} className={`choice review-choice ${cls}`} role="radio" aria-checked={picked === j} onClick={() => choose(j)} disabled={answered && j !== q.answer && j !== picked}>
                <span className="key">{j + 1}</span><Markdown text={c} className="prose-inline" />
                {answered && j === q.answer && <span className="mark ok"><IconCheck size={16} /></span>}
                {answered && j === picked && j !== q.answer && <span className="mark bad"><IconX size={16} /></span>}
              </button>
            );
          })}
        </div>
        {answered && (
          <div className={`review-feedback ${correct ? 'ok' : 'bad'}`}>
            <div className="review-feedback-head">{correct ? <><IconCheck size={18} /> Correct!</> : <><IconX size={18} /> Not quite</>}</div>
            <Markdown text={q.explain} className="prose-inline" />
            <div className="row" style={{ marginTop: 12 }}>
              {!correct && <button className="btn sm ghost" onClick={() => app.go({ name: 'lesson', courseId: q.courseId, lessonId: q.lessonId })}><IconBook size={14} /> Revisit the lesson</button>}
              <span className="spacer" />
              <button className="btn primary" onClick={next} autoFocus>{i + 1 >= questions.length ? 'See results' : 'Next'} <IconArrowRight size={15} /> <kbd>↵</kbd></button>
            </div>
          </div>
        )}
        {!answered && <div className="muted small" style={{ marginTop: 12 }}>Tip: press 1–{q.choices.length} to answer, Enter for the next question.</div>}
      </div>
    </div></div>
  );
}

function ReviewResults({ results, onAgain, onDone }: { results: { q: ReviewQ; picked: number; correct: boolean }[]; onAgain: () => void; onDone: () => void }) {
  const app = useApp();
  const right = results.filter(r => r.correct).length;
  const pct = results.length ? right / results.length : 0;
  const missed = results.filter(r => !r.correct);
  const msg = pct === 1 ? 'Perfect score!' : pct >= 0.8 ? 'Great memory!' : pct >= 0.5 ? 'Good work. Keep going!' : 'Tough round. The ones you missed will come back soon.';
  return (
    <div className="page"><div className="page-inner stagger" style={{ maxWidth: 820 }}>
      <div className="card review-result">
        <Ring value={pct} size={140}><div className="review-ring-text"><b>{right}/{results.length}</b><span>correct</span></div></Ring>
        <div>
          <div className="eyebrow">Session complete</div>
          <h1 style={{ margin: '0 0 6px' }}>{msg}</h1>
          <p className="muted" style={{ margin: '0 0 16px' }}>Each question has been rescheduled. Ones you got right come back later; missed ones come back sooner. This session counts toward today’s goal.</p>
          <div className="row wrap">
            <button className="btn primary" onClick={onAgain}><IconReset size={15} /> Another round</button>
            <button className="btn" onClick={onDone}>Done</button>
          </div>
        </div>
      </div>
      {missed.length > 0 && (
        <div className="card" style={{ marginTop: 16 }}>
          <h2>To look at again</h2>
          <div className="stack">
            {missed.map(({ q }) => {
              const lang = app.language(q.language)!;
              return (
                <div key={q.key} className="review-missed">
                  <LangBadge l={lang} sm />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <Markdown text={q.q.split('\n')[0]} className="prose-inline" />
                    <div className="muted small">Answer: <Markdown text={q.choices[q.answer]} className="prose-inline" /></div>
                  </div>
                  <button className="btn sm ghost" onClick={() => app.go({ name: 'lesson', courseId: q.courseId, lessonId: q.lessonId })}>Open lesson <IconArrowRight size={14} /></button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div></div>
  );
}

/** Small Home-page card pointing at review questions that are ready. */
export function ReviewNudge() {
  const app = useApp();
  const { pool } = usePool();
  if (!pool.length) return null;
  const sum = reviewSummary(pool, app.state.review);
  const ready = sum.due + sum.fresh;
  return (
    <button className="card review-nudge" onClick={() => app.go({ name: 'review' })}>
      <span className="stat-ico"><IconCards /></span>
      <div style={{ flex: 1, textAlign: 'left' }}>
        <b>{ready ? `${ready} question${ready === 1 ? '' : 's'} ready to review` : 'Review: all caught up'}</b>
        <div className="muted small">{ready ? 'A quick quiz on lessons you’ve finished keeps them in your head.' : `${sum.mastered} of ${sum.total} questions mastered. Practise any time.`}</div>
      </div>
      <span className="btn sm primary">Review <IconArrowRight size={14} /></span>
    </button>
  );
}
