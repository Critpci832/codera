// Narrow, typed bridge between the renderer and the main process.
import { contextBridge, ipcRenderer } from 'electron';

const on = (channel: string) => (cb: (payload: any) => void) => {
  const fn = (_e: unknown, p: any) => cb(p);
  ipcRenderer.on(channel, fn);
  return () => ipcRenderer.removeListener(channel, fn);
};

contextBridge.exposeInMainWorld('codera', {
  catalog: () => ipcRenderer.invoke('catalog:get'),
  course: (id: string) => ipcRenderer.invoke('course:get', id),
  getState: () => ipcRenderer.invoke('state:get'),
  setState: (s: unknown) => ipcRenderer.send('state:set', s),
  info: () => ipcRenderer.invoke('app:info'),
  openDataFolder: () => ipcRenderer.invoke('app:openData'),
  openExternal: (url: string) => ipcRenderer.invoke('app:openExternal', url),
  setTheme: (t: string) => ipcRenderer.send('theme:set', t),
  run: (req: unknown) => ipcRenderer.invoke('run:start', req),
  stdin: (runId: string, data: string) => ipcRenderer.send('run:stdin', { runId, data }),
  eof: (runId: string) => ipcRenderer.send('run:eof', runId),
  stop: (runId: string) => ipcRenderer.send('run:stop', runId),
  onRunData: on('run:data'),
  onRunExit: on('run:exit'),
  check: (req: unknown) => ipcRenderer.invoke('check:run', req),
  runtimeStatus: () => ipcRenderer.invoke('runtime:status'),
  installRuntime: (id: string) => ipcRenderer.invoke('runtime:install', id),
  cancelRuntime: (id: string) => ipcRenderer.send('runtime:cancel', id),
  removeRuntime: (id: string) => ipcRenderer.invoke('runtime:remove', id),
  onRuntimeProgress: on('runtime:progress'),
  exportCourse: (payload: unknown) => ipcRenderer.invoke('export:course', payload),
  exportCertificate: (payload: unknown) => ipcRenderer.invoke('cert:export', payload),
  exportState: () => ipcRenderer.invoke('state:export'),
  adminStatus: () => ipcRenderer.invoke('admin:status'),
  adminLogin: (u: string, p: string) => ipcRenderer.invoke('admin:login', u, p),
  adminDiscord: () => ipcRenderer.invoke('admin:discord'),
  adminDiscordCancel: () => ipcRenderer.send('admin:discord-cancel'),
  adminLogout: () => ipcRenderer.invoke('admin:logout'),
  adminUsers: () => ipcRenderer.invoke('admin:users'),
  adminUser: (id: string) => ipcRenderer.invoke('admin:user', id),
  adminAction: (id: string, action: string, reason?: string) => ipcRenderer.invoke('admin:action', id, action, reason),
  importState: () => ipcRenderer.invoke('state:import'),
  updateStatus: () => ipcRenderer.invoke('update:status'),
  onUpdateStatus: on('update:status'),
  retryUpdate: () => ipcRenderer.send('update:retry'),
  continueWithoutUpdate: () => ipcRenderer.send('update:continue'),
  licenseStatus: () => ipcRenderer.invoke('license:status'),
  verifyLicense: (query: string) => ipcRenderer.invoke('license:verify', query),
  licenseInfo: () => ipcRenderer.invoke('license:info'),
  deactivateLicense: () => ipcRenderer.invoke('license:deactivate'),
  buyLicense: () => ipcRenderer.invoke('license:buy'),
  platform: process.platform,
  windowControl: (action: 'minimize' | 'maximize' | 'close') => ipcRenderer.send('window:control', action),
  windowState: () => ipcRenderer.invoke('window:state'),
  onWindowState: on('window:state'),
});
