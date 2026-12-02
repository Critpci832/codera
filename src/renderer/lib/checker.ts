// Renderer-side exercise evaluation: routes to the right engine for each runtime.
import { api } from '../api';
import { sqlCall } from './sql';
import { checkHtml } from './html';
import { explainSqlError } from '../../shared/sqlcheck';
import type { CheckReport, Exercise, FileMap, Language } from '../../shared/types';
import { DEFAULT_ENTRY } from '../../shared/types';

export function entryFor(lang: Language, ex?: { entry?: string }) {
  return ex?.entry || DEFAULT_ENTRY[lang.runtime!];
}

export function starterFiles(lang: Language, ex: Exercise): FileMap {
  if (ex.files) return { ...ex.files };
  return { [entryFor(lang, ex)]: ex.starter ?? '' };
}

export function solutionFiles(lang: Language, ex: { solution: string | FileMap; entry?: string; files?: FileMap }): FileMap {
  if (typeof ex.solution === 'string') return { ...(ex.files || {}), [entryFor(lang, ex)]: ex.solution };
  return { ...(ex.files || {}), ...ex.solution };
}

export async function evaluate(
  lang: Language, ex: Pick<Exercise, 'checks' | 'entry' | 'setup' | 'solution' | 'files'>, files: FileMap,
  ensureRuntime: (id: string) => Promise<boolean>,
): Promise<CheckReport | { error: string }> {
  const t0 = performance.now();
  const entry = entryFor(lang, ex);
  if (lang.runtime === 'sqljs') {
    const sol = solutionFiles(lang, ex)[entry];
    const r = await sqlCall({ op: 'check', setup: ex.setup || '', learner: files[entry] || '', solution: sol, checks: ex.checks }, 8000);
    if (!r.ok) return { passed: false, results: ex.checks.map(c => ({ name: c.name, passed: false, message: r.error })), durationMs: performance.now() - t0 };
    const fe = r.error ? explainSqlError(r.error) : null;
    return { passed: r.results.every((x: any) => x.passed), results: r.results, friendly: fe, durationMs: performance.now() - t0 };
  }
  if (lang.runtime === 'browser') {
    const results = await checkHtml(files, entry, ex.checks);
    return { passed: results.every(r => r.passed), results, durationMs: performance.now() - t0 };
  }
  let res = await api().check({ language: lang.id, files, entry, checks: ex.checks });
  if (!res.ok && res.runtimeMissing) {
    const ok = await ensureRuntime(res.runtimeMissing);
    if (!ok) return { error: `The ${lang.name} runtime needs to be installed before your code can be checked.` };
    res = await api().check({ language: lang.id, files, entry, checks: ex.checks });
  }
  if (!res.ok || !res.report) return { error: res.error || 'Checking failed.' };
  return res.report;
}
