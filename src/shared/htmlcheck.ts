// Builds the live-preview document for HTML/CSS/JS lessons and the in-page check runner.
// The preview runs in an iframe sandboxed WITHOUT same-origin access, so it reports to
// the app only via postMessage.
import type { Check, FileMap } from './types';

const CONSOLE_SHIM = `<script>(function(){
  function send(kind, args){ try { parent.postMessage({ __codera: 'console', kind: kind, text: Array.prototype.map.call(args, function(a){ try { return typeof a === 'string' ? a : JSON.stringify(a); } catch(e) { return String(a); } }).join(' ') }, '*'); } catch(e){} }
  ['log','info','warn','error'].forEach(function(k){ var o = console[k]; console[k] = function(){ send(k, arguments); o.apply(console, arguments); }; });
  window.addEventListener('error', function(e){ send('error', [e.message + (e.lineno ? ' (line ' + e.lineno + ')' : '')]); });
})();<\/script>`;

export function buildPreview(files: FileMap, entry = 'index.html', opts: { checks?: Check[]; consoleShim?: boolean } = {}): string {
  let doc = files[entry] ?? '<p>No index.html</p>';
  // Inline local stylesheets and scripts so the sandboxed frame needs no file access.
  doc = doc.replace(/<link\b[^>]*href=["']([^"']+)["'][^>]*>/gi, (tag, href) => {
    if (!/stylesheet/i.test(tag) || !(href in files)) return tag;
    return `<style data-file="${href}">\n${files[href]}\n</style>`;
  });
  doc = doc.replace(/<script\b([^>]*)src=["']([^"']+)["']([^>]*)><\/script>/gi, (tag, a, src, b) => {
    if (!(src in files)) return tag;
    const attrs = (a + b).replace(/\s+/g, ' ');
    return `<script${attrs} data-file="${src}">\n${files[src].replace(/<\/script/gi, '<\\/script')}\n<\/script>`;
  });
  const head = opts.consoleShim !== false ? CONSOLE_SHIM : '';
  const tail = opts.checks ? checkRunner(opts.checks) : '';
  if (/<head[^>]*>/i.test(doc)) doc = doc.replace(/<head[^>]*>/i, (m) => m + head);
  else doc = head + doc;
  if (/<\/body>/i.test(doc)) doc = doc.replace(/<\/body>(?![\s\S]*<\/body>)/i, () => tail + '</body>');
  else doc = doc + tail;
  return doc;
}

function checkRunner(checks: Check[]): string {
  const list = checks.filter(c => c.type === 'dom').map(c => ({ name: c.name, code: (c as any).code }));
  return `<script>(function(){
  var checks = ${JSON.stringify(list).replace(/</g, '\\u003c')};
  function $(s){ return document.querySelector(s); }
  function $$(s){ return Array.prototype.slice.call(document.querySelectorAll(s)); }
  function css(el, prop){ if (typeof el === 'string') el = $(el); if (!el) throw new Error('Element not found'); return getComputedStyle(el).getPropertyValue(prop).trim(); }
  function text(s){ var el = typeof s === 'string' ? $(s) : s; return el ? el.textContent.replace(/\\s+/g, ' ').trim() : ''; }
  function assert(c, msg){ if (!c) { var e = new Error(msg || 'A check did not pass.'); e.isAssert = true; throw e; } }
  function rgb(c){ var d = document.createElement('div'); d.style.color = c; document.body.appendChild(d); var v = getComputedStyle(d).color; d.remove(); return v; }
  function sleep(ms){ return new Promise(function(r){ setTimeout(r, ms); }); }
  async function run(){
    var results = [];
    for (var i = 0; i < checks.length; i++) {
      try {
        var fn = new Function('$','$$','css','text','assert','rgb','sleep', 'return (async function(){\\n' + checks[i].code + '\\n})();');
        await fn($,$$,css,text,assert,rgb,sleep);
        results.push({ name: checks[i].name, passed: true });
      } catch (e) {
        results.push({ name: checks[i].name, passed: false, message: e && e.isAssert ? e.message : 'Check error: ' + (e && e.message) });
      }
    }
    var payload = { __codera: 'checks', results: results };
    try { parent.postMessage(payload, '*'); } catch(e){}
    try { console.log('CODERA_DOM_RESULT ' + JSON.stringify(results)); } catch(e){}
  }
  if (document.readyState === 'complete') setTimeout(run, 30); else window.addEventListener('load', function(){ setTimeout(run, 30); });
})();<\/script>`;
}
