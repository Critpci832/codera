# Architecture

## Why Electron + React + TypeScript

- **Real execution without installs.** Electron ships Chromium and Node.js. Running the app binary with `ELECTRON_RUN_AS_NODE=1` gives a full Node runtime for JavaScript and TypeScript lessons, so learners need no separate install. Chromium renders the HTML/CSS live preview, and SQLite runs as WebAssembly (sql.js). Only Python has to be downloaded.
- **One codebase for UI and tooling.** The checkers in `electron/runner` and `src/shared` are plain TypeScript. The content validator, the unit tests and the app all use the same code, so content is checked exactly as learners experience it.
- **Mature Windows packaging.** electron-builder produces an NSIS installer with shortcuts, an uninstaller and a launch-on-finish option.
- **CodeMirror 6** is a modular editor with first-class language packages, autocomplete and accessibility.

## Processes

```
┌──────────────────────── Renderer (sandboxed, contextIsolation) ────────────────────────┐
│ React UI · CodeMirror · SQL Web Worker (sql.js/WASM) · sandboxed preview/check iframes │
└──────────────── window.codera (preload, narrow typed IPC) ─────────────────────────────┘
                                   │
┌──────────────────────────────── Main process ──────────────────────────────────────────┐
│ ContentStore (YAML) · StateStore (atomic JSON) · Engine (run/check) · RuntimeManager   │
└────────────────────────────────────┬───────────────────────────────────────────────────┘
                                     │ spawn (scrubbed env, temp workspace, limits)
                     ┌───────────────┴─────────────────┐
                     │ python.exe -u main.py           │  ← learner programs and
                     │ CODERA.exe (as Node) js_run.js  │    check harnesses
                     └─────────────────────────────────┘
```

## Runtimes per language

| Language | Runtime | Where it runs | Checks |
|---|---|---|---|
| Python | CPython 3.12.8 (python-build-standalone), downloaded on first use | child process | `py_check.py` harness: output comparisons and Python test blocks |
| JavaScript | Bundled Node (Electron as Node) | child process | `js_check.js` harness: output, plus test blocks after async work completes |
| TypeScript | Bundled `typescript` compiler (strict), then Node | compile in main, run in child | type errors block running; then as JS |
| SQL | sql.js (SQLite WASM) | renderer Web Worker | result-set equality with the reference solution on fresh databases, plus `verify` queries for changes |
| HTML/CSS | Chromium | sandboxed iframe (`allow-scripts`, no same-origin) | DOM/computed-style assertions, each in a fresh page |

## Checking philosophy: behaviour, not text

Exercises are never checked by comparing source code to an answer.

- **Output checks** run the program with given input and compare normalised output (trailing whitespace ignored). The match can be exact, `contains`, `regex` or unordered lines.
- **Test checks** run assertions against the learner's functions and classes with fresh inputs, including hidden edge cases. They can re-run the program with other input (`run_program`) or capture printed output.
- **SQL checks** compare the learner's result set with the reference solution's on a fresh copy of the database, so any equivalent query passes. Row order counts only when `ordered: true`.
- **DOM checks** inspect the rendered page and computed styles, and simulate clicks and input.
- **Source checks** are rare, targeted rules such as "use a for loop" or "no `!important`".

Each check runs in a fresh process (or fresh page or database) with a fresh copy of the workspace, so state can't leak between checks.

## Content

Everything a learner reads or does lives in `content/` as YAML, so lessons can be reviewed and expanded without touching code. See CONTENT_GUIDE.md.

`languages.yaml` drives the catalogue. Each language has a status:

- `full`: a complete, runnable course
- `early`: runnable, but the course is still growing
- `development`: a planned curriculum only

If a course fails to load or has no lessons, the loader downgrades it to `development`, so an empty course or a dead Run button is never shown.

## Persistence

`StateStore` keeps one JSON document in `%APPDATA%\CODERA\codera-progress.json`. It holds the profile, settings, per-lesson status, attempts, hints used, saved files, project milestone, quiz answers, activity per day, achievements and playground files. Writes are debounced, written to a temp file then renamed (atomic), and the previous version is kept as `.bak`. On load, a corrupt file falls back to the backup. The renderer autosaves 250 ms after every change and flushes on close.

## Adding a language

1. Add a runtime:
   - **Bundled:** reuse Node or the browser.
   - **Download:** add an entry to `RUNTIMES` in `electron/runtimes/manager.ts` with the URL, SHA-256, size and exe path per platform, plus a smoke test.
2. Teach `engine.ts` how to run and check it, typically with a small harness in `resources/harness/` that emits a JSON result after the `\x1eCODERA_RESULT\x1e` marker.
3. Add the editor mode in `components/Editor.tsx`.
4. Write `content/courses/<id>/` and set the language's `status` and `courseId` in `languages.yaml`.
5. Run `npm run validate -- <id>`.
