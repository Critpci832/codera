// CODERA JavaScript check harness. Runs the learner's entry file with fed input,
// captures console output, waits for async work to finish, then runs the test block.
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const util = require('util');
const { createRequire } = require('module');
const assertLib = require('assert');

const MARK = '\x1eCODERA_RESULT\x1e';
const spec = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const entry = path.resolve(spec.entry);
const workdir = path.dirname(entry);
const realWrite = process.stdout.write.bind(process.stdout);
let out = '';
let inputLines = (spec.stdin || '').split(/\r?\n/);
if (inputLines.length && inputLines[inputLines.length - 1] === '') inputLines.pop();

function describe(err) {
  if (!(err instanceof Error)) return { type: 'Error', message: String(err), traceback: String(err) };
  const stack = String(err.stack || err.message);
  let line = null, file = null;
  const re = /([^\s()]+\.(?:js|ts|mjs|cjs)):(\d+):(\d+)/g;
  let m;
  while ((m = re.exec(stack))) {
    const f = path.resolve(m[1]);
    if (f.startsWith(workdir) && !f.includes('js_check.js')) { line = Number(m[2]); file = path.basename(f); break; }
  }
  const lines = stack.split('\n').filter(l => !l.includes('js_check.js') && !l.includes('node:internal'));
  return { type: err.name || 'Error', message: err.message, line, file, traceback: lines.join('\n') };
}

const fmt = (...a) => util.formatWithOptions({ colors: false, depth: 4 }, ...a) + '\n';
const capture = { active: null };
function emit(s) { if (capture.active !== null) capture.active += s; else out += s; }
console.log = console.info = console.debug = (...a) => emit(fmt(...a));
console.warn = console.error = (...a) => emit(fmt(...a));
console.table = (d) => emit(fmt(d));
process.stdout.write = (s) => { emit(String(s)); return true; };

globalThis.prompt = function prompt() {
  if (!inputLines.length) throw new Error('The program asked for more input than this check provides.');
  return inputLines.shift();
};

const result = { stdout: '', error: null };
let userError = null;
process.on('uncaughtException', (e) => { if (!userError) userError = describe(e); });
process.on('unhandledRejection', (e) => { if (!userError) userError = describe(e); });

const userRequire = createRequire(entry);
globalThis.require = userRequire;
globalThis.module = { exports: {} };
globalThis.exports = globalThis.module.exports;
globalThis.__filename = entry;
globalThis.__dirname = workdir;

let compiled = spec.compiled ? path.resolve(spec.compiled) : entry;
try {
  const src = fs.readFileSync(compiled, 'utf8');
  new vm.Script(src, { filename: compiled }).runInThisContext();
} catch (e) {
  userError = describe(e);
}

let finished = false;
process.on('beforeExit', async () => {
  if (finished) return;
  finished = true;
  result.stdout = out;
  result.error = userError;
  if (spec.test != null && !userError) {
    const lines = out.trim().split('\n').map(l => l.replace(/\s+$/, ''));
    const helpers = {
      output: out,
      lines,
      source: fs.readFileSync(entry, 'utf8'),
      assert(cond, msg) { if (!cond) throw new assertLib.AssertionError({ message: msg || 'A check did not pass.' }); },
      assertEqual(actual, expected, msg) {
        if (!util.isDeepStrictEqual(actual, expected)) {
          throw new assertLib.AssertionError({ message: (msg ? msg + ' — ' : '') + `expected ${util.inspect(expected)}, got ${util.inspect(actual)}` });
        }
      },
      capture(fn) { const prev = capture.active; capture.active = ''; let r; try { r = fn(); } finally { var printed = capture.active; capture.active = prev; } return [r, printed]; },
      exports: globalThis.module.exports,
    };
    Object.assign(globalThis, helpers);
    try {
      const fn = new vm.Script(`(async () => {\n${spec.test}\n})()`, { filename: 'check.js' }).runInThisContext();
      await fn;
      result.test = { passed: true };
    } catch (e) {
      if (e && e.name === 'AssertionError') result.test = { passed: false, message: e.message };
      else {
        const d = describe(e);
        if (d.file) result.test = { passed: false, message: `Your code threw ${d.type}: ${d.message}`, error: d };
        else if (e instanceof ReferenceError) result.test = { passed: false, message: `Couldn't find ${String(e.message).split(' ')[0]} — check the spelling of your function or variable name.` };
        else result.test = { passed: false, message: `${(e && e.name) || 'Error'}: ${e && e.message}` };
      }
    }
  }
  realWrite('\n' + MARK + JSON.stringify(result) + '\n');
});
