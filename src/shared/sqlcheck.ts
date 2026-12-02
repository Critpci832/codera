// SQL exercise evaluation, shared by the app (sql.js in a Web Worker) and the content validator (sql.js in Node).
// A learner's query is correct when it produces the same result as the reference solution
// on a fresh copy of the lesson database — so any equivalent query is accepted.
import type { Check, CheckResult } from './types';

export interface ResultSet { columns: string[]; values: unknown[][] }
export interface SqlDb { exec(sql: string): ResultSet[]; close(): void }
export type MakeDb = () => SqlDb;

export function lastResult(sets: ResultSet[]): ResultSet | null {
  return sets.length ? sets[sets.length - 1] : null;
}

function norm(v: unknown): string {
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(Math.round(v * 1e6) / 1e6);
  if (v === null || v === undefined) return 'NULL';
  return String(v);
}

export function sameResult(a: ResultSet | null, b: ResultSet | null, ordered: boolean): { ok: boolean; why?: string } {
  if (!a && !b) return { ok: true };
  if (!a) return { ok: false, why: 'Your SQL did not return any rows. Make sure it ends with a SELECT that returns the requested data.' };
  if (!b) return { ok: false, why: 'This check expects no result set.' };
  if (a.columns.length !== b.columns.length) return { ok: false, why: `Your result has ${a.columns.length} column(s) but ${b.columns.length} are expected (${b.columns.join(', ')}).` };
  if (a.values.length !== b.values.length) return { ok: false, why: `Your result has ${a.values.length} row(s) but ${b.values.length} are expected.` };
  const ra = a.values.map(r => r.map(norm).join('\u0001'));
  const rb = b.values.map(r => r.map(norm).join('\u0001'));
  if (!ordered) { ra.sort(); rb.sort(); }
  for (let i = 0; i < ra.length; i++) {
    if (ra[i] !== rb[i]) return { ok: false, why: ordered ? `Row ${i + 1} is different — check your filtering and ORDER BY.` : 'The rows returned are different from the expected rows. Check your filters and calculations.' };
  }
  return { ok: true };
}

export function preview(r: ResultSet | null, max = 8): string {
  if (!r) return '(no rows)';
  const lines = [r.columns.join(' | ')];
  for (const row of r.values.slice(0, max)) lines.push(row.map(norm).join(' | '));
  if (r.values.length > max) lines.push(`… ${r.values.length - max} more row(s)`);
  return lines.join('\n');
}

export function runSqlChecks(makeDb: MakeDb, setup: string, learnerSql: string, solutionSql: string, checks: Check[]): { results: CheckResult[]; error?: string } {
  const results: CheckResult[] = [];
  let learnerSets: ResultSet[] = [];
  let learnerErr: string | undefined;
  const dbA = makeDb();
  const dbB = makeDb();
  try {
    if (setup) { dbA.exec(setup); dbB.exec(setup); }
    try { learnerSets = dbA.exec(learnerSql); } catch (e: any) { learnerErr = String(e?.message || e); }
    const solSets = dbB.exec(solutionSql);
    for (const c of checks) {
      if (learnerErr) { results.push({ name: c.name, passed: false, message: 'Your SQL has an error.', error: learnerErr }); continue; }
      if (c.type === 'source') {
        const found = new RegExp(c.pattern, 'im').test(learnerSql.replace(/--.*$/gm, ''));
        const passed = c.absent ? !found : found;
        results.push({ name: c.name, passed, message: passed ? undefined : c.message });
      } else if (c.type === 'query') {
        let a: ResultSet | null, b: ResultSet | null;
        if (c.verify) {
          try { a = lastResult(dbA.exec(c.verify)) ?? { columns: [], values: [] }; }
          catch (e: any) { results.push({ name: c.name, passed: false, message: `The database isn't in the expected state yet (${String(e?.message || e)}).` }); continue; }
          b = lastResult(dbB.exec(c.verify)) ?? { columns: [], values: [] };
        } else { a = lastResult(learnerSets); b = lastResult(solSets); }
        const r = sameResult(a, b, !!c.ordered);
        results.push({ name: c.name, passed: r.ok, message: r.why, actual: r.ok ? undefined : preview(a), expected: r.ok ? undefined : preview(b) });
      } else {
        results.push({ name: c.name, passed: false, message: `Unsupported check type for SQL: ${c.type}` });
      }
    }
  } finally { dbA.close(); dbB.close(); }
  return { results, error: learnerErr };
}

export function explainSqlError(msg: string): { title: string; explanation: string } | null {
  const rules: [RegExp, string, (m: RegExpMatchArray) => string][] = [
    [/no such table: (\w+)/, 'Unknown table', m => `There is no table called "${m[1]}". Check the Schema panel for the exact table names.`],
    [/no such column: ([\w.]+)/, 'Unknown column', m => `There is no column "${m[1]}" in the tables you're querying. Check spelling, and that the table containing it is in your FROM/JOIN.`],
    [/near "(.+?)": syntax error/, 'Syntax error', m => `SQLite didn't expect "${m[1]}" at that point. Look for a missing comma between columns, a misspelled keyword, or clauses in the wrong order (SELECT … FROM … WHERE … GROUP BY … HAVING … ORDER BY … LIMIT).`],
    [/incomplete input/, 'Incomplete statement', () => 'The statement ended too early — perhaps a missing closing bracket or quote.'],
    [/ambiguous column name: (\w+)/, 'Ambiguous column', m => `"${m[1]}" exists in more than one joined table. Prefix it with the table name or alias, e.g. o.${m[1]}.`],
    [/misuse of aggregate/, 'Aggregate in the wrong place', () => 'Aggregate functions like COUNT() or SUM() can\'t be used in WHERE. Use HAVING to filter on aggregates after GROUP BY.'],
    [/UNIQUE constraint failed: ([\w.]+)/, 'Duplicate value', m => `${m[1]} must be unique, and a row with that value already exists.`],
    [/NOT NULL constraint failed: ([\w.]+)/, 'Missing required value', m => `${m[1]} can't be empty (NULL). Provide a value for it.`],
    [/FOREIGN KEY constraint failed/, 'Broken reference', () => 'The value you used doesn\'t match an existing row in the referenced table.'],
    [/(\d+) values for (\d+) columns/, 'Column/value count mismatch', m => `You supplied ${m[1]} values for ${m[2]} columns in an INSERT.`],
  ];
  for (const [re, title, f] of rules) { const m = msg.match(re); if (m) return { title, explanation: f(m) }; }
  return null;
}
