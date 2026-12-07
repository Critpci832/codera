import React, { useEffect, useRef } from 'react';
import { EditorState, Compartment, type Extension } from '@codemirror/state';
import {
  EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter,
  drawSelection, dropCursor, rectangularSelection, highlightSpecialChars,
} from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import {
  bracketMatching, foldGutter, foldKeymap, indentOnInput, syntaxHighlighting, HighlightStyle,
  indentUnit, StreamLanguage,
} from '@codemirror/language';
import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap, completeAnyWord } from '@codemirror/autocomplete';
import { searchKeymap, highlightSelectionMatches } from '@codemirror/search';
import { tags as t } from '@lezer/highlight';
import { python } from '@codemirror/lang-python';
import { javascript } from '@codemirror/lang-javascript';
import { html } from '@codemirror/lang-html';
import { css } from '@codemirror/lang-css';
import { sql, SQLite } from '@codemirror/lang-sql';
import { lua } from '@codemirror/legacy-modes/mode/lua';
import { c as cMode, cpp as cppMode, csharp as csMode, java as javaMode, kotlin as ktMode, dart as dartMode, clike } from '@codemirror/legacy-modes/mode/clike';
import { go as goMode } from '@codemirror/legacy-modes/mode/go';
import { rust as rustMode } from '@codemirror/legacy-modes/mode/rust';
import { ruby as rubyMode } from '@codemirror/legacy-modes/mode/ruby';
import { r as rMode } from '@codemirror/legacy-modes/mode/r';
import { powerShell } from '@codemirror/legacy-modes/mode/powershell';

const words = (s: string) => Object.fromEntries(s.split(' ').map(w => [w, true]));
// PHP code (no embedded HTML in CODERA's lessons): C-like tokens plus $variables.
const phpMode = clike({
  name: 'php',
  keywords: words('abstract and array as break callable case catch class clone const continue declare default do echo else elseif empty enddeclare endfor endforeach endif endswitch endwhile enum extends final finally fn for foreach function global goto if implements include include_once instanceof insteadof interface isset list match namespace new or print private protected public readonly require require_once return static switch throw trait try unset use var while xor yield'),
  atoms: words('true false null TRUE FALSE NULL'),
  builtin: words('strlen count implode explode str_repeat strtoupper strtolower array_map array_filter array_sum printf sprintf number_format round intval floatval trim fgets str_contains in_array array_keys array_values sort usort'),
  hooks: {
    '$': (stream: any) => { stream.eatWhile(/[\w$_]/); return 'variableName.special'; },
    '#': (stream: any) => { stream.skipToEnd(); return 'comment'; },
    '<': (stream: any) => { if (stream.match('?php')) return 'meta'; return false; },
    '?': (stream: any) => { if (stream.eat('>')) return 'meta'; return false; },
  },
});

export function modeForFile(name: string, fallback: string): string {
  const ext = name.split('.').pop()?.toLowerCase();
  const map: Record<string, string> = { c: 'c', h: 'c', cpp: 'cpp', cc: 'cpp', hpp: 'cpp', cs: 'csharp', dart: 'dart', go: 'go', java: 'java', kt: 'kotlin', php: 'php', ps1: 'powershell', r: 'r', rb: 'ruby', rs: 'rust', py: 'python', js: 'javascript', mjs: 'javascript', ts: 'typescript', html: 'html', htm: 'html', css: 'css', sql: 'sql', lua: 'lua', txt: 'text', csv: 'text', json: 'javascript', md: 'text' };
  return (ext && map[ext]) || fallback;
}

function languageExt(mode: string, schema?: Record<string, string[]>): Extension {
  switch (mode) {
    case 'python': return python();
    case 'javascript': return javascript();
    case 'typescript': return javascript({ typescript: true });
    case 'html': return html({ autoCloseTags: true });
    case 'css': return css();
    case 'sql': return sql({ dialect: SQLite, schema, upperCaseKeywords: true });
    case 'lua': return StreamLanguage.define(lua);
    case 'c': return StreamLanguage.define(cMode);
    case 'cpp': return StreamLanguage.define(cppMode);
    case 'csharp': return StreamLanguage.define(csMode);
    case 'java': return StreamLanguage.define(javaMode);
    case 'kotlin': return StreamLanguage.define(ktMode);
    case 'dart': return StreamLanguage.define(dartMode);
    case 'go': return StreamLanguage.define(goMode);
    case 'rust': return StreamLanguage.define(rustMode);
    case 'ruby': return StreamLanguage.define(rubyMode);
    case 'r': return StreamLanguage.define(rMode);
    case 'powershell': return StreamLanguage.define(powerShell);
    case 'php': return StreamLanguage.define(phpMode);
    default: return [];
  }
}

const darkHL = HighlightStyle.define([
  { tag: [t.keyword, t.controlKeyword, t.moduleKeyword, t.operatorKeyword], color: '#C4A6FF' },
  { tag: [t.definitionKeyword, t.modifier], color: '#C4A6FF' },
  { tag: [t.string, t.special(t.string), t.regexp], color: '#9EE6B0' },
  { tag: [t.number, t.bool, t.null, t.atom], color: '#FFB86B' },
  { tag: [t.comment, t.lineComment, t.blockComment], color: '#5C5C68', fontStyle: 'italic' },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: '#7CC4FF' },
  { tag: [t.definition(t.variableName), t.definition(t.function(t.variableName))], color: '#F4F4F6' },
  { tag: [t.className, t.typeName, t.namespace], color: '#5EEAD4' },
  { tag: [t.propertyName, t.attributeName], color: '#B9C8FF' },
  { tag: [t.tagName], color: '#F38BA8' },
  { tag: [t.operator, t.punctuation, t.bracket], color: '#8E8E9A' },
  { tag: [t.self, t.special(t.variableName)], color: '#F38BA8' },
  { tag: t.invalid, color: '#F87171' },
]);
const lightHL = HighlightStyle.define([
  { tag: [t.keyword, t.controlKeyword, t.moduleKeyword, t.operatorKeyword, t.definitionKeyword, t.modifier], color: '#7C3AED' },
  { tag: [t.string, t.special(t.string), t.regexp], color: '#15803D' },
  { tag: [t.number, t.bool, t.null, t.atom], color: '#B45309' },
  { tag: [t.comment, t.lineComment, t.blockComment], color: '#6B7280', fontStyle: 'italic' },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: '#1D4ED8' },
  { tag: [t.className, t.typeName, t.namespace], color: '#0E7490' },
  { tag: [t.propertyName, t.attributeName], color: '#1E40AF' },
  { tag: [t.tagName], color: '#BE123C' },
  { tag: [t.self, t.special(t.variableName)], color: '#BE123C' },
  { tag: [t.operator, t.punctuation, t.bracket], color: '#475569' },
]);

function themeExt(theme: 'dark' | 'light', fontSize: number): Extension {
  const dark = theme === 'dark';
  return [
    EditorView.theme({
      '&': { height: '100%', fontSize: `${fontSize}px`, backgroundColor: 'var(--code-bg)', color: 'var(--text)' },
      '.cm-scroller': { fontFamily: "'JetBrains Mono Variable', 'JetBrains Mono', Consolas, monospace", lineHeight: '1.6', fontVariantLigatures: 'none', fontFeatureSettings: '"liga" 0, "calt" 0' },
      '.cm-content': { caretColor: dark ? '#93C5FD' : '#1D4ED8', padding: '10px 0' },
      '.cm-gutters': { backgroundColor: 'var(--code-bg)', color: 'var(--text-3)', border: 'none', paddingLeft: '6px' },
      '.cm-activeLine': { backgroundColor: dark ? 'rgba(255,255,255,0.035)' : 'rgba(10,10,13,0.035)' },
      '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--text)' },
      '.cm-selectionBackground, &.cm-focused .cm-selectionBackground, ::selection': { backgroundColor: dark ? 'rgba(91,140,255,0.28) !important' : 'rgba(63,111,240,0.16) !important' },
      '.cm-matchingBracket': { backgroundColor: dark ? 'rgba(34,211,238,0.18)' : 'rgba(8,145,178,0.15)', outline: '1px solid rgba(34,211,238,0.5)' },
      '.cm-tooltip': { backgroundColor: 'var(--panel)', border: '1px solid var(--border)', borderRadius: '8px' },
      '.cm-tooltip-autocomplete > ul > li[aria-selected]': { backgroundColor: 'var(--accent-strong)', color: '#fff' },
      '.cm-errorLine': { backgroundColor: 'rgba(248,113,113,0.12)' },
      '&.cm-focused': { outline: 'none' },
      '.cm-panels': { backgroundColor: 'var(--panel)', color: 'var(--text)' },
    }, { dark }),
    syntaxHighlighting(dark ? darkHL : lightHL),
  ];
}

import { StateEffect, StateField } from '@codemirror/state';
import { Decoration, type DecorationSet } from '@codemirror/view';
const setErrorLine = StateEffect.define<number | null>();
const errorLineField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    deco = deco.map(tr.changes);
    for (const e of tr.effects) if (e.is(setErrorLine)) {
      if (e.value == null || e.value < 1 || e.value > tr.state.doc.lines) deco = Decoration.none;
      else deco = Decoration.set([Decoration.line({ class: 'cm-errorLine' }).range(tr.state.doc.line(e.value).from)]);
    }
    if (tr.docChanged) deco = Decoration.none;
    return deco;
  },
  provide: f => EditorView.decorations.from(f),
});

export interface EditorProps {
  value: string;
  onChange?: (v: string) => void;
  mode: string;
  theme: 'dark' | 'light';
  fontSize: number;
  readOnly?: boolean;
  wordWrap?: boolean;
  autocomplete?: boolean;
  errorLine?: number | null;
  schema?: Record<string, string[]>;
  onRun?: () => void;
  onCheck?: () => void;
  ariaLabel?: string;
}

export function Editor(p: EditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const comp = useRef({ lang: new Compartment(), theme: new Compartment(), ro: new Compartment(), wrap: new Compartment(), ac: new Compartment() });
  const cb = useRef(p);
  cb.current = p;

  useEffect(() => {
    const c = comp.current;
    const state = EditorState.create({
      doc: p.value,
      extensions: [
        lineNumbers(), highlightActiveLineGutter(), highlightSpecialChars(), history(), foldGutter(),
        drawSelection(), dropCursor(), EditorState.allowMultipleSelections.of(true), indentOnInput(),
        bracketMatching(), closeBrackets(), rectangularSelection(), highlightActiveLine(), highlightSelectionMatches(),
        indentUnit.of(['html', 'css', 'javascript', 'typescript', 'ruby', 'dart', 'r', 'lua'].includes(p.mode) ? '  ' : '    '),
        EditorState.tabSize.of(4),
        errorLineField,
        keymap.of([
          { key: 'Mod-Enter', run: () => { cb.current.onRun?.(); return true; } },
          { key: 'Mod-Shift-Enter', run: () => { cb.current.onCheck?.(); return true; } },
          ...closeBracketsKeymap, ...defaultKeymap, ...searchKeymap, ...historyKeymap, ...foldKeymap, ...completionKeymap, indentWithTab,
        ]),
        c.lang.of(languageExt(p.mode, p.schema)),
        c.theme.of(themeExt(p.theme, p.fontSize)),
        c.ro.of([EditorState.readOnly.of(!!p.readOnly), EditorView.editable.of(!p.readOnly)]),
        c.wrap.of(p.wordWrap ? EditorView.lineWrapping : []),
        c.ac.of(p.autocomplete === false ? [] : autocompletion({ override: undefined, activateOnTyping: true })),
        EditorState.languageData.of(() => [{ autocomplete: completeAnyWord }]),
        EditorView.contentAttributes.of({ 'aria-label': p.ariaLabel || 'Code editor' }),
        EditorView.updateListener.of((u) => { if (u.docChanged) cb.current.onChange?.(u.state.doc.toString()); }),
      ],
    });
    view.current = new EditorView({ state, parent: host.current! });
    return () => { view.current?.destroy(); view.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const v = view.current; if (!v) return;
    if (v.state.doc.toString() !== p.value) v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: p.value } });
  }, [p.value]);
  useEffect(() => { view.current?.dispatch({ effects: comp.current.lang.reconfigure(languageExt(p.mode, p.schema)) }); }, [p.mode, JSON.stringify(p.schema)]);
  useEffect(() => { view.current?.dispatch({ effects: comp.current.theme.reconfigure(themeExt(p.theme, p.fontSize)) }); }, [p.theme, p.fontSize]);
  useEffect(() => { view.current?.dispatch({ effects: comp.current.ro.reconfigure([EditorState.readOnly.of(!!p.readOnly), EditorView.editable.of(!p.readOnly)]) }); }, [p.readOnly]);
  useEffect(() => { view.current?.dispatch({ effects: comp.current.wrap.reconfigure(p.wordWrap ? EditorView.lineWrapping : []) }); }, [p.wordWrap]);
  useEffect(() => { view.current?.dispatch({ effects: comp.current.ac.reconfigure(p.autocomplete === false ? [] : autocompletion()) }); }, [p.autocomplete]);
  useEffect(() => {
    const v = view.current; if (!v) return;
    v.dispatch({ effects: setErrorLine.of(p.errorLine ?? null) });
    if (p.errorLine && p.errorLine <= v.state.doc.lines) {
      v.dispatch({ effects: EditorView.scrollIntoView(v.state.doc.line(p.errorLine).from, { y: 'center' }) });
    }
  }, [p.errorLine]);

  return <div ref={host} className="editor-host" style={{ height: '100%' }} />;
}

export function CodeBlock({ code, mode, theme }: { code: string; mode: string; theme: 'dark' | 'light' }) {
  // Lightweight read-only highlighted block for lesson text.
  return <div style={{ maxHeight: 420 }}><Editor value={code} mode={mode} theme={theme} fontSize={13} readOnly autocomplete={false} /></div>;
}
