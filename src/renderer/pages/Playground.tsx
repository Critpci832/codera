import React, { useState } from 'react';
import { useApp } from '../lib/store';
import { LangDropdown } from '../components/LangDropdown';
import { CodeWorkspace } from '../components/CodeWorkspace';
import { DEFAULT_ENTRY, type FileMap } from '../../shared/types';

const STARTERS: Record<string, FileMap> = {
  python: { 'main.py': 'name = input("What is your name? ")\nprint(f"Hello, {name}!")\n' },
  javascript: { 'main.js': 'const name = prompt("What is your name? ");\nconsole.log(`Hello, ${name}!`);\n' },
  typescript: { 'main.ts': 'function greet(name: string): string {\n  return `Hello, ${name}!`;\n}\n\nconsole.log(greet("TypeScript"));\n' },
  sql: { 'query.sql': "CREATE TABLE notes (id INTEGER PRIMARY KEY, text TEXT NOT NULL);\nINSERT INTO notes (text) VALUES ('first'), ('second');\nSELECT * FROM notes;\n" },
  html: { 'index.html': '<!DOCTYPE html>\n<html>\n<head>\n  <link rel="stylesheet" href="style.css">\n</head>\n<body>\n  <h1>Hello!</h1>\n  <button id="btn">Click me</button>\n  <script src="script.js"></script>\n</body>\n</html>\n', 'style.css': 'body { font-family: system-ui, sans-serif; padding: 2rem; }\nh1 { color: #2563eb; }\n', 'script.js': "document.getElementById('btn').addEventListener('click', () => {\n  console.log('clicked!');\n});\n" },
};

export function Playground({ language }: { language?: string }) {
  const app = useApp();
  const langs = app.catalog.languages.filter(l => l.status !== 'development' && l.runtime);
  const [id, setId] = useState(language && langs.some(l => l.id === language) ? language : (app.state.lastCourseId ? app.catalog.courses.find(c => c.id === app.state.lastCourseId)?.language : undefined) ?? 'python');
  const lang = app.language(id)!;
  const files = app.state.playground[id] ?? STARTERS[id] ?? { [DEFAULT_ENTRY[lang.runtime!]]: '' };
  const setFiles = (f: FileMap) => app.update(s => ({ ...s, playground: { ...s.playground, [id]: f } }));
  return (
    <div style={{ display: 'grid', gridTemplateRows: 'auto 1fr', height: '100%' }}>
      <div className="toolbar" style={{ padding: '10px 16px' }}>
        <b>Playground</b><span className="muted small">Free-form code. Saved automatically.</span><div className="spacer" />
        <div style={{ width: 280 }}><LangDropdown languages={langs} value={id} onChange={setId} /></div>
      </div>
      <div style={{ minHeight: 0, display: 'grid' }}>
        <CodeWorkspace key={id} language={lang} files={files} onFiles={setFiles} entry={DEFAULT_ENTRY[lang.runtime!]} sessionKey={`playground:${id}`} allowNewFiles={lang.runtime !== 'sqljs'}
          onReset={() => setFiles(STARTERS[id])} />
      </div>
    </div>
  );
}
