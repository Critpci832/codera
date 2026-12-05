import React, { useEffect, useRef, useState } from 'react';
import { useApp } from '../lib/store';
import { api } from '../api';
import { IconThumbUp, IconThumbDown } from './Icons';

/** Thumbs up / down for a completed lesson; thumbs down asks what could be better. */
export function RateLesson({ courseId, lessonId }: { courseId: string; lessonId: string }) {
  const app = useApp();
  const lp = app.lessonProgress(courseId, lessonId);
  const [open, setOpen] = useState(false);
  const [comment, setComment] = useState(lp?.ratingComment ?? '');
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    window.addEventListener('mousedown', h); return () => window.removeEventListener('mousedown', h);
  }, [open]);

  const send = (rating: 1 | -1 | 0, text = '') => {
    app.patchLesson(courseId, lessonId, { rating: rating === 0 ? undefined : rating, ratingComment: text || undefined });
    api().rateLesson({ course: courseId, lesson: lessonId, rating, comment: text }).catch(() => {});
  };
  const up = () => { if (lp?.rating === 1) send(0); else { send(1); app.toast({ title: 'Thanks for the feedback!', kind: 'success' }); } setOpen(false); };
  const down = () => { if (lp?.rating === -1 && !open) { send(0); return; } setOpen(true); };

  return (
    <div className="rate" ref={box}>
      <span className="rate-label">Rate</span>
      <button className={`rate-btn ${lp?.rating === 1 ? 'on up' : ''}`} onClick={up} aria-pressed={lp?.rating === 1} title="This lesson was good"><IconThumbUp size={15} /></button>
      <button className={`rate-btn ${lp?.rating === -1 ? 'on down' : ''}`} onClick={down} aria-pressed={lp?.rating === -1} title="This lesson could be better"><IconThumbDown size={15} /></button>
      {open && (
        <form className="rate-pop" onSubmit={e => { e.preventDefault(); send(-1, comment.trim()); setOpen(false); app.toast({ title: 'Thanks, that helps improve CODERA', kind: 'success' }); }}>
          <b>What could be better?</b>
          <textarea className="input" rows={3} maxLength={500} autoFocus value={comment} placeholder="Optional: what was confusing, wrong or too hard?" onChange={e => setComment(e.target.value)} />
          <div className="row"><button className="btn sm primary" type="submit">Send</button><button className="btn sm ghost" type="button" onClick={() => setOpen(false)}>Cancel</button></div>
        </form>
      )}
    </div>
  );
}
