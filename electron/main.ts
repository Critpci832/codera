// CODERA — Electron main process.
import { app, BrowserWindow, ipcMain, dialog, shell, net, session, nativeTheme, Menu } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import { Readable } from 'node:stream';
import { zipSync, strToU8 } from 'fflate';
import { ContentStore } from './content';
import { decryptPack, packReader } from './contentpack';
import { StateStore, merge as mergeState } from './store';
import { startRun, runChecks, RuntimeMissingError, type EngineConfig } from './runner/engine';
import { killAll, sweepOldWorkspaces } from './runner/process';
import { RuntimeManager, setBundledToolsDir, type Fetcher } from './runtimes/manager';
import { UpdateGate } from './updater';
import { LicenseManager, BUY_URL } from './license';
import { admin, progressSnapshot } from './admin';
import { DiscordPresence } from './discord';
import type { AppState, CheckRequest, RunRequest } from '../src/shared/types';

const isDev = !app.isPackaged;
const resources = isDev ? path.resolve(__dirname, '..') : process.resourcesPath;
const contentDir = (isDev && process.env.CODERA_CONTENT_DIR) || path.join(resources, 'content');
const contentPack = path.join(contentDir, 'content.pack');
const packMode = fs.existsSync(contentPack);

declare const __CODERA_DISCORD_APP_ID__: string;
const BUILT_DISCORD_ID = typeof __CODERA_DISCORD_APP_ID__ === 'string' ? __CODERA_DISCORD_APP_ID__ : '';
const discord = new DiscordPresence(BUILT_DISCORD_ID || (isDev ? process.env.CODERA_DISCORD_APP_ID || '' : ''));

// Release builds refuse to start with debugging switches, so the running app can't be inspected or scripted.
// (NODE_OPTIONS and --inspect are also switched off in the Electron binary itself; see scripts/harden.cjs.)
const DEBUG_SWITCHES = /^--(inspect|inspect-brk|inspect-port|debug|debug-brk|remote-debugging-port|remote-debugging-pipe|remote-allow-origins|js-flags)\b/;
if (!isDev && (process.argv.some(a => DEBUG_SWITCHES.test(a)) || app.commandLine.hasSwitch('remote-debugging-port') || app.commandLine.hasSwitch('remote-debugging-pipe'))) {
  app.exit(1);
}
const harnessDir = path.join(resources, isDev ? 'resources/harness' : 'harness');
const toolsDir = path.join(resources, isDev ? 'resources/tools' : 'tools');
setBundledToolsDir(toolsDir);

if (process.env.CODERA_USER_DATA) app.setPath('userData', process.env.CODERA_USER_DATA);
const userData = app.getPath('userData');
const sandboxRoot = path.join(userData, 'sandbox');

let win: BrowserWindow | null = null;
const content = new ContentStore(packMode ? packReader(contentPack, () => license?.contentKey()) : contentDir);
let store: StateStore;
let runtimes: RuntimeManager;
let gate: UpdateGate;
const runs = new Map<string, ReturnType<typeof startRun>>();
let gateIsOpen = false;
let license: LicenseManager;
/** Course data and progress are only served once the app is up to date AND the purchase is verified. */
const ready = async () => { await gate.whenOpen(); await license.whenLicensed(); };

// Downloads go through Chromium's network stack so system proxy settings are honoured.
const electronFetcher: Fetcher = (url, headers, signal) => new Promise((resolve, reject) => {
  const req = net.request({ url, redirect: 'follow', session: session.defaultSession });
  for (const [k, v] of Object.entries(headers)) req.setHeader(k, v);
  const onAbort = () => { req.abort(); const e = new Error('Cancelled'); e.name = 'AbortError'; reject(e); };
  signal.addEventListener('abort', onAbort, { once: true });
  req.on('response', (res) => {
    const stream = new Readable({ read() {} });
    res.on('data', (c) => stream.push(c));
    res.on('end', () => stream.push(null));
    res.on('error', (e: Error) => stream.destroy(e));
    (res as any).on('aborted', () => stream.destroy(new Error('The connection was interrupted.')));
    resolve({ status: res.statusCode, headers: res.headers as any, body: stream as AsyncIterable<Buffer> });
  });
  req.on('error', (e) => reject(e));
  req.end();
});

function engineConfig(): EngineConfig {
  return {
    harnessDir,
    sandboxRoot,
    pythonExe: () => process.env.CODERA_PYTHON || runtimes.exePath('python'),
    nodeExe: process.execPath,
    nodeEnv: { ELECTRON_RUN_AS_NODE: '1', ELECTRON_NO_ATTACH_CONSOLE: '1' },
    tsLibDir: isDev ? undefined : path.join(resources, 'tslib'),
    toolDir: (id: string) => process.env[`CODERA_TOOLDIR_${id.toUpperCase()}`] || runtimes.toolDir(id),
    bundledToolsDir: toolsDir,
  };
}

function send(channel: string, payload: unknown) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function createWindow() {
  const state = store.get();
  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 980, minHeight: 640,
    title: 'CODERA',
    backgroundColor: state.settings.theme === 'light' ? '#F6F8FC' : '#0A0F1C',
    icon: path.join(resources, isDev ? 'build/icon.png' : 'icon.png'),
    show: false,
    autoHideMenuBar: true,
    // CODERA draws its own macOS-style title bar. On macOS keep the real traffic lights.
    ...(process.platform === 'darwin' ? { titleBarStyle: 'hiddenInset' as const } : { frame: false }),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      devTools: isDev,
    },
  });
  win.once('ready-to-show', () => win?.show());
  const pushWinState = () => { if (win && !win.isDestroyed()) win.webContents.send('window:state', winState()); };
  for (const ev of ['maximize', 'unmaximize', 'focus', 'blur', 'enter-full-screen', 'leave-full-screen'] as const) win.on(ev as any, pushWinState);
  // Never let lesson content navigate the app window or open popups.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file:') && !url.startsWith('http://localhost:5173')) e.preventDefault(); });
  if (process.env.VITE_DEV_SERVER) win.loadURL(process.env.VITE_DEV_SERVER);
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
}

function winState() {
  return { maximized: !!win?.isMaximized(), focused: !!win?.isFocused(), fullscreen: !!win?.isFullScreen() };
}

function registerIpc() {
  ipcMain.handle('window:state', () => winState());
  ipcMain.on('window:control', (_e, action: string) => {
    if (!win) return;
    if (action === 'minimize') win.minimize();
    else if (action === 'maximize') { if (win.isFullScreen()) win.setFullScreen(false); else if (win.isMaximized()) win.unmaximize(); else win.maximize(); }
    else if (action === 'close') win.close();
  });
  // Course data and progress are only served once the update gate has opened.
  ipcMain.handle('catalog:get', async () => { await ready(); return content.getCatalog(); });
  ipcMain.handle('course:get', async (_e, id: string) => { await ready(); return content.getCourse(id); });
  ipcMain.handle('state:get', async () => { await ready(); return store.get(); });
  ipcMain.on('state:set', (_e, s: AppState) => { if (gateIsOpen && license.isLicensed()) { store.set(s); scheduleSync(); } });
  ipcMain.handle('lesson:rate', (_e, p: any) => license.rateLesson({ course: String(p?.course || ''), lesson: String(p?.lesson || ''), rating: Number(p?.rating) || 0, comment: String(p?.comment || '').slice(0, 500), name: String(store.get().profile.name || '').slice(0, 40) }));
  ipcMain.handle('admin:giftCreate', (_e, name: string, days: number) => admin.giftCreate(String(name || ''), Number(days) || 0));
  ipcMain.handle('admin:ratings', () => admin.ratings());
  ipcMain.on('presence:set', (_e, p: any) => {
    if (!p || typeof p !== 'object') return;
    discord.setEnabled(p.enabled !== false);
    if (p.enabled !== false) discord.update({ details: p.details, state: p.state, smallImage: typeof p.smallImage === 'string' && /^[a-z0-9_-]{1,32}$/.test(p.smallImage) ? p.smallImage : undefined, smallText: p.smallText });
  });
  ipcMain.handle('admin:status', () => admin.status());
  ipcMain.handle('admin:login', (_e, u: string, p: string) => admin.login(u, p));
  let discordCancel = false;
  ipcMain.handle('admin:discord', () => { discordCancel = false; return admin.discord(() => discordCancel); });
  ipcMain.on('admin:discord-cancel', () => { discordCancel = true; });
  ipcMain.handle('admin:logout', () => admin.logout());
  ipcMain.handle('admin:users', () => admin.users());
  ipcMain.handle('admin:user', (_e, id: string) => admin.user(String(id)));
  ipcMain.handle('admin:action', (_e, id: string, action: string, reason?: string, days?: number) => admin.action(String(id), String(action), reason ? String(reason) : undefined, days === undefined ? undefined : Number(days)));

  ipcMain.handle('license:status', async () => { await gate.whenOpen(); return license.status(); });
  ipcMain.handle('license:verify', (_e, query: string) => license.verify(String(query || '').slice(0, 200)));
  ipcMain.handle('license:info', () => license.info());
  ipcMain.handle('license:deactivate', async () => {
    const res = await license.deactivate();
    if (res.ok) { store.flush(); setTimeout(() => app.quit(), 1800); }   // progress is kept; the app asks again on next launch
    return res;
  });
  ipcMain.handle('license:buy', () => shell.openExternal(BUY_URL));

  ipcMain.handle('update:status', () => ({ ...gate.current, open: gateIsOpen }));
  ipcMain.on('update:retry', () => gate.retry());
  ipcMain.on('update:continue', () => gate.continueOffline());
  ipcMain.handle('app:info', () => ({ discord: discord.available, version: app.getVersion(), platform: process.platform, arch: process.arch, userData, contentDir: packMode ? 'built-in (encrypted)' : contentDir, electron: process.versions.electron }));
  ipcMain.handle('app:openData', () => shell.openPath(userData));
  ipcMain.on('theme:set', (_e, t: 'dark' | 'light') => { nativeTheme.themeSource = t; win?.setBackgroundColor(t === 'light' ? '#F6F8FC' : '#0A0F1C'); });
  ipcMain.handle('app:openExternal', (_e, url: string) => { if (/^https:\/\//.test(url)) shell.openExternal(url); });

  ipcMain.handle('run:start', async (_e, req: RunRequest) => {
    try {
      const r = startRun(engineConfig(), req.runId, req.language, req.files, req.entry, (stream, data) => send('run:data', { runId: req.runId, stream, data }));
      runs.set(req.runId, r);
      r.done.then((exit) => { runs.delete(req.runId); send('run:exit', exit); });
      return { ok: true };
    } catch (e) {
      if (e instanceof RuntimeMissingError) return { ok: false, runtimeMissing: e.runtimeId };
      return { ok: false, error: String((e as Error).message) };
    }
  });
  ipcMain.on('run:stdin', (_e, { runId, data }: { runId: string; data: string }) => runs.get(runId)?.handle?.write(data));
  ipcMain.on('run:eof', (_e, runId: string) => runs.get(runId)?.handle?.closeStdin());
  ipcMain.on('run:stop', (_e, runId: string) => runs.get(runId)?.handle?.stop());

  ipcMain.handle('check:run', async (_e, req: CheckRequest) => {
    try { return { ok: true, report: await runChecks(engineConfig(), req.language, req.files, req.entry, req.checks) }; }
    catch (e) {
      if (e instanceof RuntimeMissingError) return { ok: false, runtimeMissing: e.runtimeId };
      return { ok: false, error: String((e as Error).message) };
    }
  });

  ipcMain.handle('runtime:status', () => runtimes.status());
  ipcMain.handle('runtime:install', async (_e, id: string) => {
    try { await runtimes.install(id); return { ok: true }; }
    catch (e) { return { ok: false, error: String((e as Error).message) }; }
  });
  ipcMain.on('runtime:cancel', (_e, id: string) => runtimes.cancel(id));
  ipcMain.handle('runtime:remove', async (_e, id: string) => { await runtimes.remove(id); return runtimes.status(); });

  ipcMain.handle('cert:export', async (_e, p: { svg: string; format: 'pdf' | 'png'; fileName: string }) => {
    const ext = p.format === 'pdf' ? 'pdf' : 'png';
    const res = await dialog.showSaveDialog(win!, {
      title: 'Save your certificate',
      defaultPath: path.join(app.getPath('documents'), `${String(p.fileName).replace(/[^\w -]/g, '').slice(0, 80) || 'CODERA certificate'}.${ext}`),
      filters: [p.format === 'pdf' ? { name: 'PDF document', extensions: ['pdf'] } : { name: 'PNG image', extensions: ['png'] }],
    });
    if (res.canceled || !res.filePath) return { ok: false };
    const scale = p.format === 'png' ? 1.5 : 1;
    const w = Math.round(1600 * scale), h = Math.round(1131 * scale);
    // The certificate is static SVG: render it in a hidden window with scripts switched off.
    const doc = `<!doctype html><html><head><meta charset="utf-8"><style>@page{size:A4 landscape;margin:0}html,body{margin:0;padding:0;background:#fff}svg{display:block;width:${p.format === 'pdf' ? '297mm' : w + 'px'};height:${p.format === 'pdf' ? '210mm' : h + 'px'}}</style></head><body>${String(p.svg)}</body></html>`;
    const off = new BrowserWindow({ show: false, width: w, height: h, useContentSize: true, webPreferences: { javascript: false, sandbox: true } });
    try {
      await off.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(doc));
      await new Promise(r => setTimeout(r, 250));
      if (p.format === 'pdf') {
        const pdf = await off.webContents.printToPDF({ pageSize: 'A4', landscape: true, printBackground: true, margins: { top: 0, bottom: 0, left: 0, right: 0 } });
        fs.writeFileSync(res.filePath, pdf);
      } else {
        const img = await off.webContents.capturePage({ x: 0, y: 0, width: w, height: h });
        fs.writeFileSync(res.filePath, img.toPNG());
      }
    } finally { off.destroy(); }
    shell.showItemInFolder(res.filePath);
    return { ok: true, path: res.filePath };
  });
  ipcMain.handle('state:export', async () => {
    store.flush();
    const stamp = new Date().toISOString().slice(0, 10);
    const res = await dialog.showSaveDialog(win!, {
      title: 'Back up your progress',
      defaultPath: path.join(app.getPath('documents'), `CODERA backup ${stamp}.json`),
      filters: [{ name: 'CODERA backup', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePath) return { ok: false };
    fs.writeFileSync(res.filePath, JSON.stringify({ codera: 'backup', version: app.getVersion(), exportedAt: new Date().toISOString(), state: store.get() }, null, 2));
    shell.showItemInFolder(res.filePath);
    return { ok: true, path: res.filePath };
  });
  ipcMain.handle('state:import', async () => {
    const res = await dialog.showOpenDialog(win!, { title: 'Restore a CODERA backup', properties: ['openFile'], filters: [{ name: 'CODERA backup', extensions: ['json'] }] });
    if (res.canceled || !res.filePaths[0]) return { ok: false };
    try {
      const raw = JSON.parse(fs.readFileSync(res.filePaths[0], 'utf8'));
      const st = raw?.codera === 'backup' ? raw.state : raw;
      if (!st || typeof st !== 'object' || typeof st.courses !== 'object' || typeof st.settings !== 'object') return { ok: false, error: 'That file isn’t a CODERA backup.' };
      const merged = mergeState(st);
      store.set(merged); store.flush();
      return { ok: true, state: merged };
    } catch { return { ok: false, error: 'That file couldn’t be read. Choose a backup made from Settings → Your data.' }; }
  });
  ipcMain.handle('export:course', async (_e, payload: { courseTitle: string; files: Record<string, string> }) => {
    const res = await dialog.showSaveDialog(win!, {
      title: 'Export your projects',
      defaultPath: path.join(app.getPath('documents'), `${payload.courseTitle.replace(/[^\w -]/g, '')} - CODERA projects.zip`),
      filters: [{ name: 'Zip archive', extensions: ['zip'] }],
    });
    if (res.canceled || !res.filePath) return { ok: false };
    const entries: Record<string, Uint8Array> = {};
    for (const [k, v] of Object.entries(payload.files)) entries[k] = strToU8(v);
    fs.writeFileSync(res.filePath, zipSync(entries, { level: 6 }));
    shell.showItemInFolder(res.filePath);
    return { ok: true, path: res.filePath };
  });
}

// Progress summary for the admin dashboard: sent within a minute of changes, and soon after startup.
let syncTimer: NodeJS.Timeout | null = null;
function scheduleSync(delay = 60000) {
  if (syncTimer) return;   // one send per minute at most, however often progress is saved
  syncTimer = setTimeout(() => {
    syncTimer = null;
    if (license?.isLicensed()) license.sendProgress(progressSnapshot(store.get(), app.getVersion(), `${process.platform}-${process.arch}`));
  }, delay);
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    // Build check: proves a packaged build starts (and, given the key, that its lessons decrypt).
    if (process.argv.includes('--codera-selftest')) {
      let out = `CODERA_SELFTEST_OK pack=${packMode}`;
      try {
        if (packMode && process.env.CODERA_SELFTEST_KEY) out += ` files=${Object.keys(decryptPack(fs.readFileSync(contentPack), process.env.CODERA_SELFTEST_KEY)).length}`;
      } catch (e) { out = `CODERA_SELFTEST_FAIL ${(e as Error).message}`; }
      fs.writeFileSync(path.join(app.getPath('temp'), 'codera-selftest.txt'), out);
      console.log(out);
      app.exit(out.startsWith('CODERA_SELFTEST_OK') ? 0 : 2);
      return;
    }
    if (!isDev) app.on('web-contents-created', (_e, wc) => wc.on('devtools-opened', () => wc.closeDevTools()));
    store = new StateStore(userData);
    // Development builds skip the purchase check unless CODERA_LICENSE_TEST=1.
    license = new LicenseManager(userData, isDev && process.env.CODERA_LICENSE_TEST !== '1', packMode);
    license.whenLicensed().then(() => { scheduleSync(15000); discord.start(); });
    app.on('before-quit', () => discord.stop());
    // Check in every few hours while open: a refunded order or switched-off gift code locks the app.
    setInterval(async () => {
      if (await license.recheck().catch(() => false)) { store.flush(); app.relaunch(); app.exit(0); }
    }, (isDev && Number(process.env.CODERA_RECHECK_MS)) || 4 * 3600 * 1000);
    nativeTheme.themeSource = store.get().settings.theme;
    runtimes = new RuntimeManager(path.join(userData, 'runtimes'), electronFetcher, (p) => send('runtime:progress', p));
    if (process.env.HTTPS_PROXY && process.env.CODERA_USE_ENV_PROXY) {
      await session.defaultSession.setProxy({ proxyRules: process.env.HTTPS_PROXY.replace(/^https?:\/\//, '') });
    }
    sweepOldWorkspaces(sandboxRoot, 0);
    gate = new UpdateGate(userData, () => {
      killAll();
      store.flush();
      // Let the freshly installed version start even if this process is still shutting down.
      app.releaseSingleInstanceLock();
    });
    gate.onChange((st) => send('update:status', st));
    gate.whenOpen().then(() => { gateIsOpen = true; send('update:status', { ...gate.current, open: true }); });
    registerIpc();
    createWindow();
    win!.webContents.once('did-finish-load', () => gate.start());
  });
  app.on('before-quit', () => { killAll(); store?.flush(); });
  app.on('window-all-closed', () => app.quit());
}
