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
  c: { 'main.c': '#include <stdio.h>\n\nint main(void) {\n    char name[50];\n    printf("What is your name? ");\n    scanf("%49s", name);\n    printf("Hello, %s!\\n", name);\n    return 0;\n}\n' },
  cpp: { 'main.cpp': '#include <iostream>\n#include <string>\n\nint main() {\n    std::string name;\n    std::cout << "What is your name? ";\n    std::getline(std::cin, name);\n    std::cout << "Hello, " << name << "!\\n";\n}\n' },
  csharp: { 'Program.cs': 'Console.Write("What is your name? ");\nstring name = Console.ReadLine() ?? "";\nConsole.WriteLine($"Hello, {name}!");\n' },
  dart: { 'main.dart': "import 'dart:io';\n\nvoid main() {\n  stdout.write('What is your name? ');\n  final name = stdin.readLineSync() ?? '';\n  print('Hello, $name!');\n}\n" },
  go: { 'main.go': 'package main\n\nimport (\n\t"bufio"\n\t"fmt"\n\t"os"\n\t"strings"\n)\n\nfunc main() {\n\treader := bufio.NewReader(os.Stdin)\n\tfmt.Print("What is your name? ")\n\tname, _ := reader.ReadString(\'\\n\')\n\tfmt.Printf("Hello, %s!\\n", strings.TrimSpace(name))\n}\n' },
  java: { 'Main.java': 'import java.util.Scanner;\n\npublic class Main {\n    public static void main(String[] args) {\n        Scanner in = new Scanner(System.in);\n        System.out.print("What is your name? ");\n        String name = in.nextLine();\n        System.out.println("Hello, " + name + "!");\n    }\n}\n' },
  kotlin: { 'main.kt': 'fun main() {\n    print("What is your name? ")\n    val name = readln()\n    println("Hello, $name!")\n}\n' },
  lua: { 'main.lua': 'io.write("What is your name? ")\nlocal name = io.read()\nprint("Hello, " .. name .. "!")\n' },
  php: { 'main.php': '<?php\necho "What is your name? ";\n$name = trim(fgets(STDIN));\necho "Hello, $name!\\n";\n' },
  powershell: { 'main.ps1': '$name = Read-Host "What is your name"\nWrite-Output "Hello, $name!"\n' },
  r: { 'main.R': 'cat("What is your name? ")\nname <- readLines(file("stdin"), n = 1)\ncat("Hello, ", name, "!\\n", sep = "")\n' },
  ruby: { 'main.rb': 'print "What is your name? "\nname = gets.chomp\nputs "Hello, #{name}!"\n' },
  rust: { 'main.rs': 'use std::io::{self, Write};\n\nfn main() {\n    print!("What is your name? ");\n    io::stdout().flush().unwrap();\n    let mut name = String::new();\n    io::stdin().read_line(&mut name).unwrap();\n    println!("Hello, {}!", name.trim());\n}\n' },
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
