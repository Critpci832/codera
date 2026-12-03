import React, { useMemo, useState } from 'react';
import { useApp } from '../lib/store';
import { api } from '../api';
import { certData, certificateSvg } from '../lib/certificate';
import { courseStats } from '../lib/progress';
import { Bar } from '../components/Ring';
import { LangBadge } from '../components/LangDropdown';
import { IconArrowLeft, IconArrowRight, IconAward, IconDownload, IconFile, IconLock, IconCheck } from '../components/Icons';

export function Certificates({ courseId }: { courseId?: string }) {
  const app = useApp();
  const certs = app.state.certificates ?? {};
  if (courseId && certs[courseId]) return <CertificateView courseId={courseId} />;

  const earned = app.catalog.courses.filter(c => certs[c.id]);
  const inProgress = app.catalog.courses.filter(c => !certs[c.id] && app.state.courses[c.id])
    .map(c => ({ c, st: courseStats(c, app.state.courses[c.id]) }))
    .sort((a, b) => b.st.pct - a.st.pct);

  return (
    <div className="page"><div className="page-inner stagger">
      <div className="page-head">
        <div><div className="eyebrow">Your achievements</div><h1>Certificates</h1>
          <p className="sub">Finish every lesson in a course, including its projects and final assessment, to earn a certificate you can save as a PDF or image and share.</p></div>
      </div>

      {earned.length > 0 ? (
        <div className="cert-grid" style={{ marginBottom: 28 }}>
          {earned.map(c => {
            const cert = certs[c.id];
            const lang = app.language(c.language)!;
            return (
              <button key={c.id} className="cert-card" onClick={() => app.go({ name: 'certificates', courseId: c.id })}>
                <div className="cert-thumb" dangerouslySetInnerHTML={{ __html: certificateSvg(certData(cert, c, lang, app.state.profile.name)) }} />
                <div className="cert-meta">
                  <LangBadge l={lang} sm />
                  <div style={{ flex: 1, minWidth: 0, textAlign: 'left' }}><b>{c.title}</b><div className="muted small">Earned {new Date(cert.issuedAt).toLocaleDateString()} · {cert.id}</div></div>
                  <IconArrowRight size={16} />
                </div>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="card cert-empty" style={{ marginBottom: 28 }}>
          <div className="cert-empty-ico"><IconAward size={30} /></div>
          <div><h2 style={{ margin: 0 }}>No certificates yet</h2><p className="muted" style={{ margin: '4px 0 0' }}>Your first one appears here the moment you finish a course.</p></div>
        </div>
      )}

      {inProgress.length > 0 && (
        <>
          <h2 style={{ marginBottom: 12 }}>On the way</h2>
          <div className="grid cols-2">
            {inProgress.map(({ c, st }) => {
              const lang = app.language(c.language)!;
              const left = st.total - st.done;
              return (
                <button key={c.id} className="card cert-locked" onClick={() => app.go({ name: 'course', courseId: c.id })}>
                  <span className="cert-lock"><IconLock size={18} /></span>
                  <div style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
                    <div className="row"><LangBadge l={lang} sm /><b style={{ flex: 1 }}>{c.title}</b><span className="muted small">{Math.round(st.pct * 100)}%</span></div>
                    <Bar value={st.pct} />
                    <div className="muted small" style={{ marginTop: 6 }}>{left} lesson{left === 1 ? '' : 's'} to go until your certificate</div>
                  </div>
                </button>
              );
            })}
          </div>
        </>
      )}
    </div></div>
  );
}

function CertificateView({ courseId }: { courseId: string }) {
  const app = useApp();
  const cert = app.state.certificates[courseId];
  const course = app.catalog.courses.find(c => c.id === courseId)!;
  const lang = app.language(course.language)!;
  const [name, setName] = useState(cert.name || app.state.profile.name || '');
  const [busy, setBusy] = useState<'pdf' | 'png' | null>(null);
  const svg = useMemo(() => certificateSvg(certData({ ...cert, name: name.trim() }, course, lang)), [cert, name, course, lang]);
  const dirty = name.trim() !== (cert.name || '');

  const saveName = () => app.update(s => ({
    ...s,
    certificates: { ...s.certificates, [courseId]: { ...s.certificates[courseId], name: name.trim() } },
    profile: s.profile.name ? s.profile : { ...s.profile, name: name.trim() },
  }));
  const exportAs = async (format: 'pdf' | 'png') => {
    if (dirty) saveName();
    setBusy(format);
    try {
      const r = await api().exportCertificate({ svg, format, fileName: `CODERA certificate - ${course.title}` });
      if (r.ok) app.toast({ title: format === 'pdf' ? 'Certificate saved as PDF' : 'Certificate saved as an image', body: r.path, kind: 'success' });
    } finally { setBusy(null); }
  };

  return (
    <div className="page"><div className="page-inner" style={{ maxWidth: 1180 }}>
      <button className="btn ghost sm" style={{ marginBottom: 14 }} onClick={() => app.go({ name: 'certificates' })}><IconArrowLeft size={15} /> All certificates</button>
      <div className="cert-view">
        <div className="cert-stage"><div className="cert-paper" dangerouslySetInnerHTML={{ __html: svg }} /></div>
        <aside className="card cert-side">
          <div className="row"><LangBadge l={lang} /><div><div className="eyebrow" style={{ margin: 0 }}>Certificate</div><b>{course.title}</b></div></div>
          <div className="cert-facts">
            <div><span>Earned</span><b>{new Date(cert.issuedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}</b></div>
            <div><span>Certificate ID</span><b className="mono">{cert.id}</b></div>
            <div><span>Course</span><b>{course.lessonCount} lessons · {course.projectCount} project{course.projectCount === 1 ? '' : 's'}</b></div>
          </div>
          <label className="field">
            <span>Name on the certificate</span>
            <input className="input" value={name} maxLength={48} placeholder="Your full name" onChange={e => setName(e.target.value)} onBlur={() => dirty && saveName()} />
          </label>
          {dirty && <button className="btn sm" onClick={saveName}><IconCheck size={14} /> Save name</button>}
          <div className="stack" style={{ gap: 8 }}>
            <button className="btn primary lg" disabled={!!busy} onClick={() => exportAs('pdf')}>{busy === 'pdf' ? <span className="spinner" /> : <IconFile size={16} />} Save as PDF</button>
            <button className="btn lg" disabled={!!busy} onClick={() => exportAs('png')}>{busy === 'png' ? <span className="spinner" /> : <IconDownload size={16} />} Save as image</button>
          </div>
          <p className="muted small" style={{ margin: 0 }}>The PDF is A4 landscape, ready to print. The image works well for LinkedIn, Discord or your portfolio.</p>
        </aside>
      </div>
    </div></div>
  );
}
