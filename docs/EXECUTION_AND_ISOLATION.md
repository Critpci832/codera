# Code execution and isolation

CODERA runs **the learner's own code** on **the learner's own machine**. The threat model is mistakes, not malice: infinite loops, runaway output, accidental file writes, fork bombs from a typo. The aim is that nothing a learner writes can hang the app, fill the disk, leave stray processes or touch their personal files by accident.

## What is enforced

| Control | How |
|---|---|
| **Wall-clock timeouts** | 8 s per check run. Interactive runs get 30 s, and the timer resets whenever the learner sends input, so waiting at an `input()` prompt is fine but a silent infinite loop is stopped. |
| **Output cap** | 256 KB per run. The process is killed as soon as the cap is reached, and the learner is told why. |
| **Process-tree cleanup** | Windows: `taskkill /PID <pid> /T /F` (synchronous) kills the program *and anything it started*. POSIX: the child is a process-group leader and the whole group gets `SIGKILL`. All live processes are killed on Stop, on timeout, after every exit and when the app quits. |
| **Disposable workspaces** | Each run and each check gets a fresh directory under `%APPDATA%\CODERA\sandbox\`. It contains only the lesson's files, and the program's working directory, `HOME`/`USERPROFILE` and `TEMP` all point inside it. It's deleted afterwards (with retries for Windows file locks), and leftovers are swept on startup. |
| **Scrubbed environment** | Children don't inherit the user's environment: no tokens, keys or proxy credentials. `PATH` contains only the runtime's folder and System32. Python gets `PYTHONNOUSERSITE`, `PYTHONDONTWRITEBYTECODE` and UTF-8 I/O. |
| **File-name safety** | Learner file names are normalised. `..`, absolute paths and Windows-reserved characters are rejected, so files can't be written outside the workspace by name. |
| **No shell** | Programs are started with `spawn(exe, args)`, never through a shell, so file names can't inject commands. |
| **Renderer isolation** | The UI runs with `contextIsolation`, `sandbox: true` and no Node integration, through a narrow preload API. Lesson markdown is sanitised with DOMPurify. The window can't navigate away or open popups; external https links go to the system browser. |
| **HTML preview** | Runs in an `<iframe sandbox="allow-scripts …">` without `allow-same-origin`. The learner's page can't touch the app, its storage or IPC; it can only `postMessage` console output and check results. |
| **SQL** | Runs inside a Web Worker on an in-memory WASM database, with no file or network access. A query running longer than 6 s terminates the worker, which is then recreated. |

## What is *not* enforced (by design, and documented to users)

- **Not a security sandbox against hostile code.** A Python or JS program can still read files the user can read, make network requests, or write files outside the workspace by absolute path. Locking this down on Windows properly needs AppContainer or a VM. That's a heavy dependency for a learning app where the person running the code wrote it.
- **No CPU or memory quotas** beyond the time limit. Windows Job Objects (memory caps, kill-on-close) would be the next step. The current design keeps that change local to `electron/runner/process.ts`.

## Runtime downloads

| Property | Implementation |
|---|---|
| Trusted sources | URLs are pinned to an exact release of python-build-standalone on GitHub (the relocatable CPython builds used by `uv`). |
| Integrity | SHA-256 is pinned in source code and verified **before** extraction. On a mismatch, the file is deleted and the user sees an error. |
| Interrupted downloads | Data streams to a `.part` file. Retrying or resuming sends `Range: bytes=N-`; if the server ignores the range it restarts cleanly. |
| Retries | Up to 5 attempts with exponential backoff for network errors and 5xx/408/429 responses. 4xx errors fail immediately. |
| Genuine progress | Bytes received, total, speed, phase (connecting / downloading / verifying / extracting / testing) and retry attempts are streamed to the UI. Pause keeps the partial file. |
| Atomic install | Archives extract into `<name>.staging`, the runtime is smoke-tested by actually running Python, and only then is it renamed into place with a `codera-runtime.json` marker. |
| Proxies | Downloads use Chromium's network stack (`net.request`), so Windows/system proxy settings apply. |
| Minimal footprint | Only what the learner needs. Choosing JavaScript downloads nothing, and Python is fetched only when a Python course or lesson is first used. Runtimes can be removed in Settings. |
