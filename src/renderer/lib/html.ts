import { buildPreview } from '../../shared/htmlcheck';
import type { Check, CheckResult, FileMap } from '../../shared/types';
// Runs DOM checks in a hidden sandboxed iframe and collects results via postMessage.
export function checkHtml(files: FileMap, entry: string, checks: Check[]): Promise<CheckResult[]> {
  const dom = checks.filter(c => c.type === 'dom');
  const src = checks.filter(c => c.type === 'source') as Extract<Check, { type: 'source' }>[];
  const srcResults: CheckResult[] = src.map(c => {
    const text = files[c.file || entry] ?? '';
    const found = new RegExp(c.pattern, 'im').test(text);
    const passed = c.absent ? !found : found;
    return { name: c.name, passed, message: passed ? undefined : c.message };
  });
  if (!dom.length) return Promise.resolve(srcResults);
  // Each DOM check runs in its own freshly loaded page so checks can't affect each other.
  // Run them one at a time to keep layout timing stable.
  return (async () => {
    const res: CheckResult[] = [];
    for (const c of dom) res.push(await runOne(files, entry, c));
    return [...srcResults, ...res];
  })();
}

function runOne(files: FileMap, entry: string, check: Check): Promise<CheckResult> {
  return new Promise((resolve) => {
    const frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-scripts allow-forms');
    // Kept inside the viewport (but invisible and non-interactive): Chromium throttles
    // rendering of off-screen cross-origin frames, which would make layout checks unreliable.
    frame.style.cssText = 'position:fixed;left:0;top:0;width:1024px;height:768px;border:0;opacity:0;pointer-events:none;z-index:-1;';
    frame.setAttribute('aria-hidden', 'true');
    frame.tabIndex = -1;
    const done = (r: CheckResult) => { window.removeEventListener('message', onMsg); clearTimeout(timer); frame.remove(); resolve(r); };
    const onMsg = (e: MessageEvent) => { if (e.source === frame.contentWindow && e.data?.__codera === 'checks') done(e.data.results[0]); };
    const timer = window.setTimeout(() => done({ name: check.name, passed: false, message: 'The page took too long to load (possible infinite loop in your script).' }), 6000);
    window.addEventListener('message', onMsg);
    frame.srcdoc = buildPreview(files, entry, { checks: [check] });
    document.body.appendChild(frame);
  });
}
