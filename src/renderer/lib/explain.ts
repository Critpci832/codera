// "Explain my error": turns a friendly error (from the runner) plus the raw message into
// a step-by-step explanation: what happened, where, how to fix it, and how to read the message.
import type { FileMap, FriendlyError } from '../../shared/types';

export interface Explanation {
  title: string;
  explanation: string;
  suggestion?: string;
  file?: string;
  line?: number;
  steps: string[];
  keyLine?: string;          // the most important line of the raw message
  kind: 'compile' | 'runtime' | 'unknown';
}

interface Recipe { test: RegExp; steps: string[] }

// Fix checklists, picked by the explanation's title (and, failing that, the raw message).
const RECIPES: Recipe[] = [
  { test: /unknown (name|function|command)|undefined variable|unknown attribute|no such (method|member)|calling something that (is not|does not)/i, steps: [
    'Compare the spelling with the place where it is created. Capital letters count: total and Total are different names.',
    'Make sure it is created (assigned, declared or defined) above the line that uses it.',
    'If it is meant to be text, put it in quotes.',
    'If it comes from a library, check the import, include or using line at the top of the file.',
  ] },
  { test: /missing semicolon/i, steps: [
    'Look at the end of the highlighted line and the line just above it.',
    'Add a ; at the end of the statement.',
    'Lines that open a block with { don’t need one; statements inside it do.',
  ] },
  { test: /unclosed bracket|missing \)|missing keyword|unfinished string|missing colon|missing symbol/i, steps: [
    'Count the opening and closing brackets ( ) [ ] { } on the highlighted line and the lines above.',
    'Put the cursor next to a bracket: the editor highlights its partner, so a missing one stands out.',
    'Check every string has a closing quote, and every block has its ending (end, }, or a colon in Python).',
  ] },
  { test: /type|incompatible|mismatch|conversion|joining text|maths on text|arithmetic on|mixing types|not a whole number|invalid value/i, steps: [
    'Work out what type each value really is. Printing it (or its type) just before the line helps.',
    'Convert explicitly: text to a number before doing maths, a number to text before joining it to text.',
    'Remember that input typed by the user always arrives as text.',
  ] },
  { test: /index|out of range/i, steps: [
    'Positions start at 0, so the last item of a list of length n is at position n − 1.',
    'Print the length and the index just before this line to see which one is wrong.',
    'In loops, check the end condition: < length, not <= length.',
  ] },
  { test: /null|nil|none|undefined|indexing nil|reading a property/i, steps: [
    'Find the line where this value should have been given a value. Was it ever set?',
    'Print the value just before the line that fails.',
    'Check that functions you call actually return something.',
  ] },
  { test: /changing a (const|val)|immutable|assign twice/i, steps: [
    'This variable was declared so that it can’t change.',
    'If it really needs to change, declare it as changeable (let, var or mut depending on the language).',
    'Otherwise, store the new value in a new variable.',
  ] },
  { test: /moved|borrow/i, steps: [
    'A value can only have one owner. Passing it somewhere else moves it.',
    'Borrow it with & instead of moving it, or call .clone() if you need two copies.',
  ] },
  { test: /missing return/i, steps: [
    'Follow every path through the function: each one must end with a return.',
    'Check the else branch, and what happens after a loop finishes.',
  ] },
  { test: /unused (variable|import)/i, steps: [
    'Use the variable or import, or delete it.',
    'Go treats unused names as errors to keep code tidy.',
  ] },
  { test: /recursion/i, steps: [
    'Every recursive function needs a base case that returns without calling itself.',
    'Check each call moves closer to the base case (for example n - 1).',
  ] },
  { test: /division by zero/i, steps: [
    'Find the value you are dividing by and print it.',
    'Check it isn’t zero before dividing.',
  ] },
  { test: /no more input/i, steps: [
    'Count how many times your program reads input, and compare with what the exercise gives.',
    'Read input only as many times as the task describes.',
  ] },
  { test: /syntax|didn.t compile|unexpected/i, steps: [
    'The real mistake is often on the line before the one highlighted.',
    'Check colons, brackets, quotes and commas near the highlighted line.',
    'Compare the shape of your line with the example in the lesson.',
  ] },
];

const GENERIC = [
  'Read the first error in the message. Later errors are often caused by the first one.',
  'Go to the line it points to, and look at the line above it too.',
  'Undo your most recent change and run again to narrow down where the problem started.',
  'Still stuck? Open a hint in the lesson panel.',
];

const LINE_PATTERNS = [
  /File "(?:.*[\\/])?([^"\\/]+)", line (\d+)/,
  /([\w.-]+\.\w+):(\d+):\d+/,
  /([\w.-]+\.\w+)\((\d+),\d+\)/,
  /([\w.-]+\.\w+) on line (\d+)/,
  /([\w.-]+\.\w+):(\d+)/,
];

export function keyLineOf(raw: string): string | undefined {
  const lines = raw.split('\n').map(l => l.trim()).filter(Boolean);
  return lines.find(l => /\b(error|exception|panic|panicked|traceback)\b/i.test(l) && !/^traceback/i.test(l))
    ?? lines.reverse().find(l => /error|exception/i.test(l));
}

export function buildExplanation(friendly: FriendlyError | null | undefined, raw: string, files?: FileMap, compile?: boolean): Explanation {
  const kind: Explanation['kind'] = compile ? 'compile' : raw ? 'runtime' : 'unknown';
  const key = keyLineOf(raw || '');
  const base = friendly ?? {
    title: compile ? 'Your code didn’t compile' : 'Your program stopped with an error',
    explanation: key ? `The key part of the message is: “${key}”.` : 'Something went wrong while your code was running. The message below names the problem and usually the line.',
  };
  let { file, line } = base as FriendlyError;
  if (!line && raw) {
    const names = files ? Object.keys(files) : [];
    for (const re of LINE_PATTERNS) {
      const m = raw.match(re);
      if (m && (!names.length || names.includes(m[1]))) { file = m[1]; line = Number(m[2]); break; }
    }
  }
  const recipe = RECIPES.find(r => r.test.test(base.title)) ?? RECIPES.find(r => r.test.test(key || ''));
  return { title: base.title, explanation: base.explanation, suggestion: (base as FriendlyError).suggestion, file, line, steps: recipe?.steps ?? GENERIC, keyLine: key, kind };
}

/** The lines around the error, for showing in the explanation. */
export function excerpt(files: FileMap | undefined, file: string | undefined, line: number | undefined, around = 2) {
  if (!files || !line) return null;
  const name = file && files[file] !== undefined ? file : Object.keys(files).length === 1 ? Object.keys(files)[0] : undefined;
  if (!name) return null;
  const all = files[name].split('\n');
  if (line > all.length) return null;
  const from = Math.max(1, line - around), to = Math.min(all.length, line + around);
  return { file: name, lines: all.slice(from - 1, to).map((text, i) => ({ n: from + i, text, hit: from + i === line })) };
}
