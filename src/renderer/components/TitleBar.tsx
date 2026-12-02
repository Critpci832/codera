import React, { useEffect, useState } from 'react';
import { api, type WindowState } from '../api';
import { LogoMark } from './Logo';

/** macOS-style title bar: traffic-light controls on the left, centred title, draggable everywhere else. */
export function TitleBar({ title }: { title?: string }) {
  const mac = api().platform === 'darwin';
  const [st, setSt] = useState<WindowState>({ maximized: false, focused: true, fullscreen: false });
  useEffect(() => {
    api().windowState().then(setSt).catch(() => {});
    return api().onWindowState(setSt);
  }, []);
  if (st.fullscreen) return null;
  const ctl = (a: 'minimize' | 'maximize' | 'close') => () => api().windowControl(a);
  return (
    <header className={`titlebar ${st.focused ? '' : 'blurred'} ${mac ? 'mac' : ''}`} onDoubleClick={e => { if (e.target === e.currentTarget || (e.target as HTMLElement).closest('.titlebar-title')) ctl('maximize')(); }}>
      {!mac && (
        <div className="traffic" role="group" aria-label="Window controls">
          <button className="light close" onClick={ctl('close')} aria-label="Close" title="Close">
            <svg viewBox="0 0 10 10"><path d="M2.6 2.6l4.8 4.8M7.4 2.6L2.6 7.4" /></svg>
          </button>
          <button className="light min" onClick={ctl('minimize')} aria-label="Minimise" title="Minimise">
            <svg viewBox="0 0 10 10"><path d="M2.2 5h5.6" /></svg>
          </button>
          <button className="light max" onClick={ctl('maximize')} aria-label={st.maximized ? 'Restore' : 'Maximise'} title={st.maximized ? 'Restore' : 'Maximise'}>
            {st.maximized
              ? <svg viewBox="0 0 10 10"><path className="fill" d="M2 5.2V2h3.2zM8 4.8V8H4.8z" /></svg>
              : <svg viewBox="0 0 10 10"><path className="fill" d="M2.4 6.6V2.4h4.2zM7.6 3.4v4.2H3.4z" /></svg>}
          </button>
        </div>
      )}
      <div className="titlebar-title"><LogoMark size={15} /><span>CODERA</span>{title && <><span className="titlebar-sep">—</span><span className="titlebar-page">{title}</span></>}</div>
    </header>
  );
}
