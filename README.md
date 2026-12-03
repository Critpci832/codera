# CODERA

A desktop coding school for Windows: structured courses, a real code editor, real code execution, projects and saved progress, all in one app. It updates itself automatically from GitHub Releases.

**Download:** the latest installer is on the [Releases page](https://github.com/Critpci832/codera/releases/latest).

| | |
|---|---|
| **Stack** | Electron 33 · React 18 · TypeScript · CodeMirror 6 · electron-builder (NSIS) |
| **Courses** | 17 complete courses — Python · JavaScript · HTML & CSS · SQL · Java · C · C++ · C# · Go · Rust · Kotlin · Dart · Ruby · PHP · Lua · R · PowerShell — plus TypeScript (early access) |
| **Content** | 654 lessons in 145 modules, including 33 multi-step projects and 17 final assessments |
| **Updates** | electron-updater + GitHub Releases, checked on every launch behind a branded update screen (see [docs/UPDATES.md](docs/UPDATES.md)) |
| **Execution** | Real toolchains: Python 3.12, JDK 21, Kotlin 2.5, Zig/Clang (C, C++), .NET 10 SDK, Go, Rust, Dart, PHP 8, Ruby 3.4, R 4.6 and PowerShell 7 — each downloaded once on first use and checksum-verified · bundled Node.js, TypeScript, Lua 5.4, SQLite/WASM and Chromium live preview |

---

## Screenshots

| | |
|---|---|
| ![Home](docs/screenshots/01-home.png) | ![Catalogue](docs/screenshots/02-catalog.png) |
| ![Python lesson with feedback](docs/screenshots/wrong-answer-feedback.png) | ![SQL workspace](docs/screenshots/06-sql-results.png) |
| ![HTML/CSS live preview](docs/screenshots/08-html-preview.png) | ![Runtime download](docs/screenshots/runtime-download.png) |

## What's in the app

- **Onboarding.** Asks about your experience and what you want to build, recommends a course and a starting point. Experienced learners skip ahead to the intermediate material.
- **Home dashboard.** Continue where you left off, what to learn next, a daily goal ring, your streak, a 28-day activity map, your courses and recent achievements.
- **Course catalogue.** Searchable, filterable by status, with every language's full course.
- **Roadmap.** Modules by level (beginner, intermediate, advanced), the status of every lesson, and the next lesson highlighted. Each course can be reset or its code exported as a zip.
- **Lesson workspace.** Instructions sit on the left; the editor, console, preview and checks sit on the right, with resizable splitters. A lesson has:
  - an objective
  - an explanation
  - a worked example you can open and run in an example sandbox
  - key terms and common mistakes
  - an exercise with automated checks
  - progressive hints, then a worked solution behind a "try once more?" confirmation
- **Lesson kinds.** Lessons, predict-the-output (your prediction is compared with the *real* output), debugging, code completion, challenges, review exercises, quizzes, multi-step projects and final assessments (quiz plus coding tasks).
- **Editor.** Syntax highlighting, autocomplete (language-aware plus words in the file; SQL also completes table names from the live schema), line numbers, bracket matching and auto-closing, indentation, search, multiple files and tabs, and a highlighted error line.
- **Run, Stop and Reset.** Interactive input goes through the console's input box: `input()` in Python, `prompt()` in JS and TS.
- **Error explanations.** Errors are explained in plain English next to the original message for Python, JS, TS and SQL.
- **SQL database workspace.** Results grid, schema browser, a persistent session database and Reset DB.
- **HTML/CSS live preview.** A sandboxed iframe, with a console tab for `console.log` output.
- **Playground.** Free coding in any runnable language, saved automatically.
- **Progress.** Totals, streak, an 18-week activity heatmap, per-course progress and 14 achievements.
- **Settings.** Dark and light themes, editor font size, word wrap, autocomplete and reduced motion. Also a daily goal, your name, retaking onboarding, runtime management (install, pause/resume, remove), opening the data folder and resetting all progress.
- **Keyboard shortcuts.**
  - Ctrl+Enter: run
  - Ctrl+Shift+Enter: check
  - Ctrl+F: find
  - Alt+←: back
  - Tab: moves focus everywhere; the splitters can be resized with the arrow keys.

Completion is earned only by passing checks, quizzes, project milestones and assessments. Nothing is marked done by clicking Next. Progress, code, project files, quiz answers and settings are saved automatically, and you resume exactly where you left off.

The core experience needs no account, subscription or API key. Once a runtime is installed, everything works offline.

## Releasing a new version

Bump the version in `package.json`, update `build/release-notes.md`, then `git tag vX.Y.Z && git push origin main vX.Y.Z`. GitHub Actions tests, builds and publishes the release, and installed copies update themselves on their next launch. Full details are in [docs/UPDATES.md](docs/UPDATES.md).

## Building the Windows installer

On Windows 10 or 11 (x64) with Node.js 20 or later:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\build-win.ps1
# or double-click scripts\build-win.cmd
```

This runs `npm ci`, generates the icons and installer art, type-checks, runs the engine tests and content validation, then builds:

- `release\CODERA-Setup-1.0.0.exe`: the installer
- `release\win-unpacked\CODERA.exe`: the unpacked app

The installer is an NSIS "assisted" installer. It has the CODERA branding, icon and sidebar art, a welcome page, a choice of folder, an optional desktop shortcut page, a progress bar and a **Launch CODERA** checkbox on the final page. It installs per-user by default, so no admin rights are needed, and adds a Start menu shortcut. It also registers a standard uninstaller (Apps & Features). Uninstalling keeps your progress unless you delete `%APPDATA%\CODERA`.

The installer isn't code-signed, so Windows SmartScreen may warn on first run ("More info → Run anyway"). To sign it, set `CSC_LINK` and `CSC_KEY_PASSWORD` before building (electron-builder signs automatically).

### Cross-building from Linux/macOS

`npm run dist:win` works without Wine (see `scripts/build-win.mjs`):

- The exe icon and version resources are written with the pure-JS `resedit` library.
- The NSIS uninstaller is extracted with electron-builder's own `UninstallerReader` instead of running the installer under Wine.

The installer shipped with this project was produced this way.

## Development

```bash
npm install
npm start                 # build + launch the app
npm run typecheck
npm test                  # engine, checker and downloader tests (vitest)
npm run validate          # runs every lesson's solution/alternatives/wrong answers through the real checkers
npm run validate -- sql   # one course
npm run test:e2e          # full UI journey under Xvfb (Linux), including the real Python download
```

`CODERA_USER_DATA=<dir>` uses a separate profile, `CODERA_CONTENT_DIR=<dir>` loads content from elsewhere, and `CODERA_PYTHON=<exe>` uses a specific Python (handy in development).

## Project layout

```
content/                 Course content (YAML) and sample databases: no code required to add lessons
  languages.yaml         All 18 languages, status, runtime, planned curricula
  courses/<id>/          course.yaml + one YAML file per module (+ .sql datasets)
electron/                Main process
  main.ts, preload.ts    Window, IPC bridge (contextIsolation, sandboxed renderer)
  content.ts, store.ts   Content loader; atomic JSON progress store with backup
  runner/                process.ts (limits, cleanup), engine.ts (run/check), tsc.ts, errors.ts
  runtimes/manager.ts    Verified, resumable runtime downloads
resources/harness/       Python and JS check harnesses that run inside the learner's process
src/shared/              Types, SQL checker, HTML preview/check builder (shared with tooling)
src/renderer/            React UI: pages/, components/, lib/ (store, checker, SQL worker)
scripts/                 build-main, build-win (.mjs/.ps1/.cmd), icons, installer art, content validator
tests/                   vitest engine tests, Playwright-Electron end-to-end journeys
build/                   Logo SVG, icons, installer bitmaps, NSIS include
docs/                    Architecture, execution and isolation, content authoring guide
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/EXECUTION_AND_ISOLATION.md](docs/EXECUTION_AND_ISOLATION.md) and [docs/CONTENT_GUIDE.md](docs/CONTENT_GUIDE.md).

## What was tested, and how

All of this ran in a Linux build environment:

- **Content validation:** 1,566 executions, 0 problems on Linux, plus the full set on real Windows in CI (the `Runtimes` workflow installs every toolchain through CODERA's own runtime manager). For every one of the 654 lessons the validator checks that:
  - the reference solution passes,
  - every listed alternative correct solution passes,
  - every listed known-wrong attempt fails,
  - the starter code fails.

  Python runs through CPython, JavaScript through Node, TypeScript through the real compiler in strict mode, SQL through sql.js, HTML DOM checks in Electron's Chromium (a fresh page each), and every other language through its real compiler or interpreter.
- **Engine tests:** 21 vitest tests covering:
  - timeouts, output caps, process-tree kill and environment scrubbing
  - path sanitising
  - Python, JS and TS checks, including async code, compile errors and the packaged TypeScript-library layout
  - interactive stdin
  - SQL result comparison and the HTML builder
  - error explanations
  - the downloader against a local server: progress events, resume after a dropped connection (HTTP Range), retry of 503 errors, SHA-256 mismatch clean-up, and no retry on 404
- **End-to-end UI journeys:** Playwright driving the built Electron app under Xvfb:
  - first launch and onboarding, then the recommendation
  - a **real** Python download from GitHub with SHA-256 verification, extraction and a smoke test
  - a lesson: Run produces real output, a wrong answer is rejected with an expected/actual diff, and an alternative correct solution is accepted
  - interactive `input()`, Stop on an infinite loop, and a plain-English explanation of an error
  - closing and reopening the app, with progress and an unfinished draft restored
  - a second tour covering:
    - catalogue search and an in-development language (no Run button)
    - an SQL query with its results grid, an alternative correct query and the schema view
    - the CSS live preview with its DOM checks, and a JS lesson
    - hints and then the solution, a quiz, a project and predict-the-output
    - the progress page, settings, the light theme and the playground
- **Packaged build:** both end-to-end runs were repeated against the *packaged* app (electron-builder output with asar and extra resources, built for Linux from the same config). This caught two packaging bugs that dev mode hid, both now fixed: TypeScript's standard library was being stripped from the package, and off-screen preview frames were being throttled.
- **Installer:** built by electron-builder with NSIS. Its contents were extracted and inspected:
  - the app archive, uninstaller and plugins (nsDialogs for the shortcut page)
  - the exe's icon group (7 sizes) and version strings
  - the bundled course content, harnesses and TypeScript library files

## Limitations (honest list)

- **I could not run the Windows installer or the Windows build.** Wine crashes inside the sandbox this was built in, so neither the installer nor `CODERA.exe` has been executed on Windows. The same code paths were exercised on Linux, with the same Electron version, the same app code and the same packaging, and the installer was built and inspected statically. Run `scripts\build-win.ps1` on a real Windows machine and do a manual install, launch and uninstall pass before distributing.
- **Windows-specific code paths are written but untested on Windows.** These are the `taskkill /T /F` process-tree cleanup, the Windows Python build (`python/python.exe` from the pinned `x86_64-pc-windows-msvc` archive), Electron-as-Node for JS on Windows, and the NSIS custom shortcut page.
- **TypeScript is smaller than the other courses** (12 lessons, marked *Early access*). Every other language is a complete beginner-to-advanced course with projects and a final assessment.
- **Toolchains are large downloads on first use** (for example ~190 MB for the JDK, ~250 MB for Rust). Each is downloaded once, verified and reused; PHP and R toolchains are offered for Windows only.
- **Isolation is process-level, not a security sandbox.** Learners run their own code; see the isolation doc for what's enforced and what isn't.
- **JavaScript lessons use a CODERA-provided synchronous `prompt()`,** mirroring the browser function, for console input. Real Node programs use `readline`; the course says so.
- **Python is ~21 MB and downloaded on first use.** All other runtimes are bundled, so the installer is about 86 MB.
- **Code signing needs your certificate** (see docs/UPDATES.md). Until then, SmartScreen warns on first install. Updates are still SHA-512 verified.
