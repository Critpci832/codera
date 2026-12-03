// Course certificates: issued automatically when every lesson in a course is complete,
// drawn as a self-contained SVG (shown in the app and exported to PDF or PNG).
import type { AppState, Catalog, Certificate, CourseSummary, Language } from '../../shared/types';
import { completedCount } from './progress';

export function isCourseComplete(s: AppState, c: CourseSummary) {
  return c.lessonCount > 0 && completedCount(s.courses[c.id]) >= c.lessonCount;
}

function newId() {
  const hex = Array.from(crypto.getRandomValues(new Uint8Array(4)), b => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  return `CDR-${hex.slice(0, 4)}-${hex.slice(4)}`;
}

/** Issues certificates for any completed course that doesn't have one yet. */
export function issueCertificates(s: AppState, cat: Catalog): { state: AppState; issued: string[] } {
  const issued: string[] = [];
  let certs = s.certificates ?? {};
  for (const c of cat.courses) {
    if (certs[c.id] || !isCourseComplete(s, c)) continue;
    const dates = Object.values(s.courses[c.id]?.lessons ?? {}).map(l => l.completedAt).filter(Boolean) as string[];
    const issuedAt = dates.sort().pop() ?? new Date().toISOString();
    const cert: Certificate = { id: newId(), courseId: c.id, name: (s.profile.name ?? '').trim(), issuedAt };
    certs = { ...certs, [c.id]: cert };
    issued.push(c.id);
  }
  return { state: issued.length ? { ...s, certificates: certs } : s, issued };
}

const esc = (t: string) => t.replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]!));

export interface CertData {
  name: string;
  courseTitle: string;
  language: Language;
  issuedAt: string;
  id: string;
  lessons: number;
  projects: number;
  hours: number;
}

export function certData(cert: Certificate, course: CourseSummary, lang: Language, fallbackName?: string): CertData {
  return {
    name: cert.name || fallbackName || 'CODERA Learner',
    courseTitle: course.title, language: lang, issuedAt: cert.issuedAt, id: cert.id,
    lessons: course.lessonCount, projects: course.projectCount, hours: Math.max(1, Math.round(course.minutes / 60)),
  };
}

const W = 1600, H = 1131;
const SANS = `Inter, 'Segoe UI', 'Helvetica Neue', Arial, sans-serif`;
const SERIF = `Georgia, 'Times New Roman', serif`;

/** The certificate as a standalone SVG document (no external resources). */
export function certificateSvg(d: CertData): string {
  const date = new Date(d.issuedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  const nameSize = d.name.length <= 20 ? 92 : Math.max(52, Math.round(92 - (d.name.length - 20) * 2.6));
  const titleSize = d.courseTitle.length <= 30 ? 46 : Math.max(30, Math.round(46 - (d.courseTitle.length - 30) * 0.9));
  const ring = 'CODERA · VERIFIED · CODERA · VERIFIED · ';
  const mark = (x: number, y: number, s: number) => `<g transform="translate(${x} ${y}) scale(${s}) translate(-240 -228)">
      <path d="M720 300 H456 L312 444 V580 L456 724 H720" fill="none" stroke="url(#gc)" stroke-width="118" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M588 618 L700 406" fill="none" stroke="url(#gs)" stroke-width="84" stroke-linecap="round"/></g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
  <defs>
    <linearGradient id="gc" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3B82F6"/><stop offset="1" stop-color="#1D4ED8"/></linearGradient>
    <linearGradient id="gs" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#06B6D4"/><stop offset="1" stop-color="#67E8F9"/></linearGradient>
    <linearGradient id="band" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#1D4ED8"/><stop offset=".55" stop-color="#3B82F6"/><stop offset="1" stop-color="#22D3EE"/></linearGradient>
    <radialGradient id="glow" cx=".5" cy="0" r=".9"><stop offset="0" stop-color="#E7EFFF"/><stop offset="1" stop-color="#FFFFFF"/></radialGradient>
    <path id="ringPath" d="M 0,-77 a 77,77 0 1,1 -0.1,0"/>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#glow)"/>
  <rect x="34" y="34" width="${W - 68}" height="${H - 68}" rx="18" fill="none" stroke="#0F1E46" stroke-width="3"/>
  <rect x="50" y="50" width="${W - 100}" height="${H - 100}" rx="12" fill="none" stroke="#3B82F6" stroke-opacity=".35" stroke-width="1.5"/>
  <rect x="34" y="34" width="${W - 68}" height="14" rx="7" fill="url(#band)"/>
  <g opacity=".05">${mark(W - 580, H - 590, 0.82)}</g>

  ${mark(W / 2 - 34, 118, 0.125)}
  <text x="${W / 2}" y="232" text-anchor="middle" font-family="${SANS}" font-weight="800" font-size="34" letter-spacing="12" fill="#0F1E46">COD<tspan fill="#2563EB">ERA</tspan></text>
  <text x="${W / 2}" y="318" text-anchor="middle" font-family="${SANS}" font-weight="700" font-size="22" letter-spacing="9" fill="#2563EB">CERTIFICATE OF COMPLETION</text>
  <line x1="${W / 2 - 60}" y1="346" x2="${W / 2 + 60}" y2="346" stroke="#22D3EE" stroke-width="3" stroke-linecap="round"/>

  <text x="${W / 2}" y="420" text-anchor="middle" font-family="${SANS}" font-size="24" fill="#5B6785">This certifies that</text>
  <text x="${W / 2}" y="${520 + (92 - nameSize) * 0.2}" text-anchor="middle" font-family="${SERIF}" font-style="italic" font-size="${nameSize}" fill="#0B1630">${esc(d.name)}</text>
  <line x1="${W / 2 - 420}" y1="556" x2="${W / 2 + 420}" y2="556" stroke="#C9D5EE" stroke-width="2"/>
  <text x="${W / 2}" y="616" text-anchor="middle" font-family="${SANS}" font-size="24" fill="#5B6785">has successfully completed the course</text>
  <text x="${W / 2}" y="${690 - (46 - titleSize) * 0.3}" text-anchor="middle" font-family="${SANS}" font-weight="800" font-size="${titleSize}" fill="#0F1E46">${esc(d.courseTitle)}</text>
  <g transform="translate(${W / 2} 742)">
    <rect x="-120" y="-24" width="240" height="44" rx="22" fill="${esc(d.language.color)}" fill-opacity=".12" stroke="${esc(d.language.color)}" stroke-opacity=".5"/>
    <text x="0" y="6" text-anchor="middle" font-family="${SANS}" font-weight="700" font-size="19" letter-spacing="1" fill="#1E2A4A">${esc(d.language.name)}</text>
  </g>
  <text x="${W / 2}" y="818" text-anchor="middle" font-family="${SANS}" font-size="21" fill="#5B6785">${d.lessons} lessons · ${d.projects} project${d.projects === 1 ? '' : 's'} · about ${d.hours} hour${d.hours === 1 ? '' : 's'} of hands-on coding · every exercise checked by running real code</text>

  <g font-family="${SANS}">
    <line x1="190" y1="960" x2="530" y2="960" stroke="#0F1E46" stroke-width="2"/>
    <text x="360" y="940" text-anchor="middle" font-size="30" font-weight="700" fill="#0F1E46">${esc(date)}</text>
    <text x="360" y="994" text-anchor="middle" font-size="17" letter-spacing="3" fill="#5B6785">DATE COMPLETED</text>
    <line x1="${W - 530}" y1="960" x2="${W - 190}" y2="960" stroke="#0F1E46" stroke-width="2"/>
    <text x="${W - 360}" y="940" text-anchor="middle" font-size="28" font-weight="700" letter-spacing="2" fill="#0F1E46" font-family="Consolas, 'Courier New', monospace">${esc(d.id)}</text>
    <text x="${W - 360}" y="994" text-anchor="middle" font-size="17" letter-spacing="3" fill="#5B6785">CERTIFICATE ID</text>
  </g>

  <g transform="translate(${W / 2} 962)">
    <circle r="100" fill="#FFFFFF" stroke="url(#band)" stroke-width="5"/>
    <circle r="88" fill="none" stroke="#2563EB" stroke-opacity=".3" stroke-width="1.5"/>
    <text font-family="${SANS}" font-size="13" font-weight="700" letter-spacing="2.6" fill="#2563EB"><textPath href="#ringPath">${ring}</textPath></text>
    <circle r="56" fill="#0F1E46"/>
    ${mark(-23, -28, 0.088)}
  </g>
</svg>`;
}
