import path from 'node:path';
import os from 'node:os';
import { runChecks } from '../electron/runner/engine';
const cfg: any = { harnessDir: '', sandboxRoot: path.join(os.tmpdir(), 'cs'), pythonExe: () => null, nodeExe: process.execPath, nodeEnv: {},
  toolDir: (id: string) => process.env[`CODERA_TOOLDIR_${id.toUpperCase()}`] || null, bundledToolsDir: path.resolve('resources/tools') };
const P: Record<string, { entry: string; code: string; test: string; bad: string }> = {
  c: { entry: 'main.c', code: '#include <stdio.h>\nint add(int a, int b) { return a + b; }\nint main(void) { char n[50]; printf("Name? "); scanf("%49s", n); printf("Hi %s %d\\n", n, add(2,3)); return 0; }\n', test: 'verify(add(2, 3) == 5, "add(2,3) should be 5");', bad: 'int main(void) { int x = 1 return 0; }' },
  cpp: { entry: 'main.cpp', code: '#include <iostream>\n#include <string>\nint add(int a, int b) { return a + b; }\nint main() { std::string n; std::cout << "Name? "; std::cin >> n; std::cout << "Hi " << n << " " << add(2,3) << "\\n"; }\n', test: 'verify(add(2, 3) == 5, "add(2,3) should be 5");', bad: 'int main() { int x = 1 return 0; }' },
  csharp: { entry: 'Program.cs', code: 'class Program {\n  public static int Add(int a, int b) => a + b;\n  static void Main() { Console.Write("Name? "); var n = Console.ReadLine(); Console.WriteLine($"Hi {n} {Add(2,3)}"); }\n}\n', test: 'Verify(Program.Add(2, 3) == 5, "Add(2,3) should be 5");', bad: 'class P { static void Main() { int x = 1 } }' },
  go: { entry: 'main.go', code: 'package main\n\nimport "fmt"\n\nfunc add(a, b int) int { return a + b }\n\nfunc main() {\n\tvar n string\n\tfmt.Print("Name? ")\n\tfmt.Scanln(&n)\n\tfmt.Println("Hi", n, add(2, 3))\n}\n', test: 'verify(add(2, 3) == 5, "add(2,3) should be 5")', bad: 'package main\nfunc main() { x := 1 }' },
  java: { entry: 'Main.java', code: 'import java.util.Scanner;\npublic class Main {\n  static int add(int a, int b) { return a + b; }\n  public static void main(String[] args) { Scanner s = new Scanner(System.in); System.out.print("Name? "); String n = s.nextLine(); System.out.println("Hi " + n + " " + add(2,3)); }\n}\n', test: 'verify(Main.add(2, 3) == 5, "add(2,3) should be 5");', bad: 'public class Main { public static void main(String[] a) { int x = 1 } }' },
  kotlin: { entry: 'main.kt', code: 'fun add(a: Int, b: Int) = a + b\nfun main() { print("Name? "); val n = readln(); println("Hi $n ${add(2,3)}") }\n', test: 'verify(add(2, 3) == 5, "add(2,3) should be 5")', bad: 'fun main() { val x: Int = "a" }' },
  lua: { entry: 'main.lua', code: 'local function add(a, b) return a + b end\nio.write("Name? ")\nlocal n = io.read()\nprint("Hi " .. n .. " " .. add(2,3))\n', test: 'verify(add(2, 3) == 5, "add(2,3) should be 5")', bad: 'if x then print(1)' },
  php: { entry: 'main.php', code: '<?php\nfunction add($a, $b) { return $a + $b; }\necho "Name? ";\n$n = trim(fgets(STDIN) ?: "");\necho "Hi $n " . add(2,3) . "\\n";\n', test: 'verify(add(2, 3) === 5, "add(2,3) should be 5");', bad: '<?php\necho "x"\necho "y";' },
  powershell: { entry: 'main.ps1', code: 'function Add-Numbers($a, $b) { $a + $b }\n$n = Read-Host "Name?"\nWrite-Output "Hi $n $(Add-Numbers 2 3)"\n', test: 'verify ((Add-Numbers 2 3) -eq 5) "Add-Numbers 2 3 should be 5"', bad: 'function f( { }' },
  r: { entry: 'main.R', code: 'add <- function(a, b) a + b\ncat("Name? ")\nn <- readLines(file("stdin"), n = 1)\ncat("Hi", n, add(2, 3), "\\n")\n', test: 'verify(add(2, 3) == 5, "add(2,3) should be 5")', bad: 'x <- (1 + ' },
  ruby: { entry: 'main.rb', code: 'def add(a, b) = a + b\nprint "Name? "\nn = gets&.chomp\nputs "Hi #{n} #{add(2, 3)}"\n', test: 'verify(add(2, 3) == 5, "add(2,3) should be 5")', bad: 'def f\n  puts 1\n' },
  rust: { entry: 'main.rs', code: 'use std::io::{self, Write};\nfn add(a: i32, b: i32) -> i32 { a + b }\nfn main() { print!("Name? "); io::stdout().flush().unwrap(); let mut n = String::new(); io::stdin().read_line(&mut n).unwrap(); println!("Hi {} {}", n.trim(), add(2, 3)); }\n', test: 'verify(add(2, 3) == 5, "add(2,3) should be 5");', bad: 'fn main() { let x = 1; x = 2; }' },
};
const only = process.argv.slice(2);
for (const [lang, p] of Object.entries(P)) {
  if (only.length && !only.includes(lang)) continue;
  const t0 = Date.now();
  try {
    const ok = await runChecks(cfg, lang, { [p.entry]: p.code }, p.entry, [
      { type: 'output', name: 'out', stdin: 'Ada\n', expect: 'Name? Hi Ada 5', match: 'contains' } as any,
      { type: 'test', name: 'test', code: p.test } as any,
    ]);
    const bad = await runChecks(cfg, lang, { [p.entry]: p.bad }, p.entry, [{ type: 'output', name: 'out', expect: 'x' } as any]);
    const wrongTest = await runChecks(cfg, lang, { [p.entry]: p.code.replace(/a \+ b/, 'a - b').replace(/\$a \+ \$b/, '$a - $b') }, p.entry, [{ type: 'test', name: 'test', code: p.test } as any]);
    console.log(`${lang.padEnd(10)} ${ok.passed ? 'PASS' : 'FAIL'}  bad-compile:${bad.passed ? 'WRONG' : 'ok'}(${bad.friendly?.title}@${bad.friendly?.line ?? '-'})  wrong-test:${wrongTest.passed ? 'WRONG' : 'ok'}(${wrongTest.results[0].message})  ${Date.now() - t0}ms`);
    if (!ok.passed) console.log('   ', JSON.stringify(ok.results).slice(0, 700), ok.compileError?.slice(0, 400));
  } catch (e: any) { console.log(lang, 'ERROR', e.message); }
}
