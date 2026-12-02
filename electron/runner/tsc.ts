// In-process TypeScript type-checking and compilation using the bundled compiler.
import ts from 'typescript';
import path from 'node:path';
import fs from 'node:fs';

const AMBIENT = `
declare function prompt(question?: string): string | null;
interface Console { log(...data: any[]): void; error(...data: any[]): void; warn(...data: any[]): void; info(...data: any[]): void; table(data: any): void; }
declare var console: Console;
declare function setTimeout(handler: (...args: any[]) => void, timeout?: number, ...args: any[]): number;
declare function clearTimeout(id: number | undefined): void;
declare function setInterval(handler: (...args: any[]) => void, timeout?: number, ...args: any[]): number;
declare function clearInterval(id: number | undefined): void;
declare function require(id: string): any;
declare var module: { exports: any };
declare var exports: any;
declare function structuredClone<T>(value: T): T;
`;

export interface TsDiagnostic { file: string; line: number; col: number; code: number; message: string }

export function compileTypeScript(dir: string, files: string[], libDir?: string): { ok: boolean; diagnostics: TsDiagnostic[]; text: string } {
  const ambientPath = path.join(dir, '__codera_env.d.ts');
  fs.writeFileSync(ambientPath, AMBIENT);
  const options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.CommonJS,
    lib: ['lib.es2022.d.ts'],
    strict: true,
    esModuleInterop: true,
    skipLibCheck: true,
    types: [],
    noEmitOnError: true,
    sourceMap: false,
    outDir: dir,
    rootDir: dir,
    newLine: ts.NewLineKind.LineFeed,
    moduleDetection: ts.ModuleDetectionKind.Force,
  };
  const roots = files.filter(f => f.endsWith('.ts')).map(f => path.join(dir, f));
  const host = ts.createCompilerHost(options);
  if (libDir) {
    // Packaged builds ship TypeScript's lib.*.d.ts files as an extra resource
    // (electron-builder strips .d.ts files from node_modules).
    host.getDefaultLibLocation = () => libDir;
    host.getDefaultLibFileName = (o) => path.join(libDir, ts.getDefaultLibFileName(o));
  }
  const program = ts.createProgram({ rootNames: [...roots, ambientPath], options, host });
  const emit = program.emit();
  const all = ts.getPreEmitDiagnostics(program).concat(emit.diagnostics);
  const diagnostics: TsDiagnostic[] = all
    .filter(d => d.category === ts.DiagnosticCategory.Error)
    .map(d => {
      const msg = ts.flattenDiagnosticMessageText(d.messageText, '\n');
      if (d.file && d.start !== undefined) {
        const { line, character } = d.file.getLineAndCharacterOfPosition(d.start);
        return { file: path.basename(d.file.fileName), line: line + 1, col: character + 1, code: d.code, message: msg };
      }
      return { file: '', line: 0, col: 0, code: d.code, message: msg };
    });
  const text = diagnostics.map(d => `${d.file}:${d.line}:${d.col} - error TS${d.code}: ${d.message}`).join('\n');
  return { ok: diagnostics.length === 0, diagnostics, text };
}
