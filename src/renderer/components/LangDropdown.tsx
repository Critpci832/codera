import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Language } from '../../shared/types';
import { IconChevron, IconSearch } from './Icons';

export function LangBadge({ l, sm }: { l: Language; sm?: boolean }) {
  return <span className={`lang-badge ${sm ? 'sm' : ''}`} style={{ background: l.color }} aria-hidden>{l.abbr}</span>;
}
export const STATUS_LABEL = { full: 'Full course', early: 'Early access', development: 'In development' } as const;

/** Searchable, keyboard-navigable language picker. */
export function LangDropdown({ languages, value, onChange, placeholder = 'Choose a language…' }: { languages: Language[]; value?: string; onChange: (id: string) => void; placeholder?: string }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [hi, setHi] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const sel = languages.find(l => l.id === value);
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    const order = { full: 0, early: 1, development: 2 } as const;
    return languages.filter(l => !s || l.name.toLowerCase().includes(s) || l.tagline.toLowerCase().includes(s) || l.id.includes(s))
      .sort((a, b) => order[a.status] - order[b.status]);
  }, [q, languages]);
  useEffect(() => {
    const h = (e: MouseEvent) => { const t = e.target as Node; if (!ref.current?.contains(t) && !popRef.current?.contains(t)) setOpen(false); };
    document.addEventListener('mousedown', h); return () => document.removeEventListener('mousedown', h);
  }, []);
  useEffect(() => setHi(0), [q]);
  // Keep the panel inside the window: open below or above (whichever has more room),
  // size the list to the space available and follow the button on scroll/resize.
  const [place, setPlace] = useState<{ left: number; width: number; top?: number; bottom?: number; maxList: number; up: boolean } | null>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const measure = () => {
      const r = ref.current?.getBoundingClientRect(); if (!r) return;
      const vw = window.innerWidth, vh = window.innerHeight, gap = 8, margin = 12, chrome = 70;
      const below = vh - r.bottom - gap - margin, above = r.top - gap - margin;
      const up = below < 320 && above > below;
      const width = Math.min(Math.max(r.width, 320), vw - margin * 2);
      const left = Math.min(Math.max(margin, r.left), vw - width - margin);
      const space = up ? above : below;
      setPlace({ left, width, up, maxList: Math.max(140, space - chrome), ...(up ? { bottom: vh - r.top + gap } : { top: r.bottom + gap }) });
    };
    measure();
    window.addEventListener('resize', measure); window.addEventListener('scroll', measure, true);
    return () => { window.removeEventListener('resize', measure); window.removeEventListener('scroll', measure, true); };
  }, [open]);
  const pick = (id: string) => { onChange(id); setOpen(false); setQ(''); };
  return (
    <div className="dropdown" ref={ref}>
      <button className="dropdown-btn" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(o => !o)}>
        {sel ? <><LangBadge l={sel} sm /><span style={{ flex: 1 }}>{sel.name}</span><span className={`chip ${sel.status}`}>{STATUS_LABEL[sel.status]}</span></> : <span className="muted" style={{ flex: 1 }}>{placeholder}</span>}
        <span className="chev"><IconChevron size={16} /></span>
      </button>
      {open && createPortal(
        <div ref={popRef} className={`dropdown-pop ${place?.up ? 'up' : ''}`} style={place ? { position: 'fixed', left: place.left, width: place.width, top: place.top, bottom: place.bottom, right: 'auto' } : { visibility: 'hidden' }}>
          <div className="row" style={{ position: 'relative' }}>
            <span style={{ position: 'absolute', left: 10, color: 'var(--text-3)' }}><IconSearch size={15} /></span>
            <input autoFocus className="input" style={{ paddingLeft: 32 }} placeholder="Search languages…" value={q} onChange={e => setQ(e.target.value)} aria-label="Search languages"
              onKeyDown={e => {
                if (e.key === 'ArrowDown') { e.preventDefault(); setHi(h => Math.min(list.length - 1, h + 1)); }
                else if (e.key === 'ArrowUp') { e.preventDefault(); setHi(h => Math.max(0, h - 1)); }
                else if (e.key === 'Enter' && list[hi]) pick(list[hi].id);
                else if (e.key === 'Escape') setOpen(false);
              }} />
          </div>
          <div className="dropdown-list" role="listbox" style={{ maxHeight: place?.maxList }}>
            {list.map((l, i) => (
              <div key={l.id} role="option" aria-selected={i === hi} className="dropdown-item" onMouseEnter={() => setHi(i)} onClick={() => pick(l.id)}>
                <LangBadge l={l} sm /><div style={{ flex: 1, minWidth: 0 }}><div>{l.name}</div><div className="muted small" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{l.tagline}</div></div>
                <span className={`chip ${l.status}`}>{STATUS_LABEL[l.status]}</span>
              </div>
            ))}
            {list.length === 0 && <div className="muted small" style={{ padding: 8 }}>No languages match “{q}”.</div>}
          </div>
        </div>, document.body
      )}
    </div>
  );
}
