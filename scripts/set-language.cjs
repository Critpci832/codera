// Updates one language entry in content/languages.yaml in place (keeps comments/formatting elsewhere).
//   node scripts/set-language.cjs <id> key=value ...   (value "-" deletes the key)
const fs = require('fs');
const path = require('path');
const file = path.join(__dirname, '..', 'content', 'languages.yaml');
const [id, ...pairs] = process.argv.slice(2);
const lines = fs.readFileSync(file, 'utf8').split('\n');
const start = lines.findIndex(l => l === `- id: ${id}`);
if (start < 0) throw new Error(`no language ${id}`);
let end = lines.findIndex((l, i) => i > start && l.startsWith('- id: '));
if (end < 0) end = lines.length;
let block = lines.slice(start, end);
for (const p of pairs) {
  const [k, ...rest] = p.split('=');
  const v = rest.join('=');
  // drop the key and any indented continuation lines that belong to it
  const i = block.findIndex(l => l.startsWith(`  ${k}:`));
  if (i >= 0) { let j = i + 1; while (j < block.length && /^ {4,}|^  - /.test(block[j])) j++; block.splice(i, j - i); }
  if (v !== '-') { const val = /^[\[{"']/.test(v) || !/: |#|^[>|&*!%@`]/.test(v) ? v : JSON.stringify(v); let at = block.length; while (at > 0 && block[at - 1].trim() === '') at--; block.splice(at, 0, `  ${k}: ${val}`); }
}
lines.splice(start, end - start, ...block);
fs.writeFileSync(file, lines.join('\n'));
