# Automatic updates and releases

CODERA uses **electron-updater** (the updater built for electron-builder apps) with **GitHub Releases** on `Critpci832/codera` as the release feed. The installed app reads `latest.yml` from the newest published release. The repository is public, so no token or secret is shipped inside the app.

## What happens every time CODERA starts

```
Launch → branded update screen ─ check latest.yml (20 s timeout)
   ├─ same version ─────────────────────────────→ "You're up to date" → app opens
   ├─ newer version → download (real progress, size, speed)
   │       → SHA-512 verified against latest.yml (and the code signature, if the app is signed)
   │       → progress saved and child processes stopped → silent NSIS install
   │       → CODERA quits and relaunches the new version → checks again → opens
   ├─ offline / server unreachable → "You're offline": Try again | Continue with vX
   └─ download failed, stalled (60 s) or failed verification → explanation: Try again | Continue with vX
```

- **The main app is locked behind the gate.** Course data and progress aren't served to the window until the gate opens, and nothing can be dismissed while an update is installing.
- **Progress is never invented.** The bar shows real bytes; checking and installing use an indeterminate indicator.
- **No update loops.** Before installing, the app records `{from, to, attempts}` in `update-attempt.json`. On the next launch:
  - If it is running the `to` version, the update worked: the record is cleared and an "Updated to vX" notice is shown.
  - If the same version failed to install twice, it stops retrying automatically and offers *Try again* or *Continue with the current version*.
- **Interrupted updates are safe.** A failed download, a failed verification or a failed install leaves the current installation untouched and usable. Downloads are cached by electron-updater and reused if already complete.
- **Your data is kept.** Progress, saved code, settings and runtimes live in `%APPDATA%\CODERA`, which the installer never touches. The uninstaller is also configured to keep it.
- **If you continue offline, a late update won't interrupt you.** Any update found after you've chosen to continue is ignored until the next launch.
- A log is written to `%APPDATA%\CODERA\logs\updater.log`.

## Publishing a new version

1. Bump `"version"` in `package.json`, for example `1.1.0` → `1.2.0`.
2. Describe the changes in `build/release-notes.md`. This text is shown on the update screen and in the GitHub release.
3. Commit, then tag and push:
   ```bash
   git commit -am "Release 1.2.0"
   git tag v1.2.0
   git push origin main v1.2.0
   ```
4. The **Release** workflow (`.github/workflows/release.yml`) runs the tests, builds on `windows-latest`, and publishes a GitHub Release containing:
   - `CODERA-Setup-1.2.0.exe`: the installer, also used by the updater
   - `CODERA-Setup-1.2.0.exe.blockmap`: lets the updater download only the changed parts
   - `latest.yml`: the feed (version, file, SHA-512, size, release notes)

   The workflow refuses to publish if the tag and `package.json` disagree.
5. Installed copies pick the update up the next time they start.

Releases are published immediately (`releaseType: release`). Don't turn a release into a draft or delete `latest.yml`, or installed copies will see no update.

## Code signing (needs your certificate)

Builds are currently **unsigned**. Updates are still integrity-checked with SHA-512 from `latest.yml`, which is fetched over HTTPS from GitHub. Windows SmartScreen will warn on first install.

To sign:

1. Get a Windows code-signing certificate (OV or EV) as a `.pfx`.
2. In GitHub, go to **Settings → Secrets and variables → Actions** and add:
   - `WIN_CSC_LINK`: the `.pfx` file base64-encoded (`base64 -w0 cert.pfx`), or an HTTPS URL to it
   - `WIN_CSC_KEY_PASSWORD`: its password
3. Release as usual. electron-builder signs the app, installer and uninstaller. It also records the certificate's publisher name in the app, and from then on electron-updater refuses updates that aren't signed by the same publisher.

EV certificates usually live on a hardware token or a cloud HSM. That needs electron-builder's `win.sign` hook or Azure Trusted Signing rather than a `.pfx`; the workflow comment shows where to plug it in. No certificate, key or token is stored in the repository.

## Testing updates locally

`CODERA_UPDATE_FEED=http://127.0.0.1:8777` points any build at a local feed instead of GitHub (development builds skip update checks unless this is set). `tests/e2e-update.mjs` drives these scenarios:

- first launch with no update
- launching after an update (no loop, progress kept)
- offline startup
- a corrupt update
- an interrupted download followed by a retry

See the README for the results.

## Upgrading from 1.0.0

1.0.0 didn't include the updater, so anyone on 1.0.0 needs to install 1.1.0 once by hand. The installer upgrades in place and keeps all progress. Every later version updates automatically.
