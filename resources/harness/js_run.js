// CODERA JavaScript runner for interactive "Run".
// Adds a synchronous prompt() (like a browser's) that reads one line from the console.
'use strict';
const fs = require('fs');
const path = require('path');
const entry = path.resolve(process.argv[2]);

function readLineSync() {
  const buf = Buffer.alloc(1);
  let line = '';
  for (;;) {
    let n = 0;
    try { n = fs.readSync(0, buf, 0, 1, null); }
    catch (e) {
      if (e.code === 'EAGAIN') { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20); continue; }
      if (e.code === 'EOF') return line.length ? line : null;
      throw e;
    }
    if (n === 0) return line.length ? line : null;
    const ch = buf.toString('utf8', 0, n);
    if (ch === '\n') return line.replace(/\r$/, '');
    line += ch;
  }
}
globalThis.prompt = function prompt(question = '') {
  if (question) process.stdout.write(String(question));
  const v = readLineSync();
  return v;
};
process.argv = [process.argv[0], entry];
require(entry);
