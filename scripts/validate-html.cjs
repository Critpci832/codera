// Electron helper for the content validator: loads each preview document (with its
// DOM checks injected) in a hidden window and collects the reported results.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const file = process.argv[process.argv.length - 1];
const jobs = JSON.parse(fs.readFileSync(file, 'utf8'));
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const out = {};
  const win = new BrowserWindow({ show: false, width: 1024, height: 768, webPreferences: { sandbox: true, javascript: true } });
  for (const job of jobs) {
    out[job.id] = await new Promise((resolve) => {
      const timer = setTimeout(() => { cleanup(); resolve(null); }, 8000);
      const onMsg = (_e, ...args) => { if (process.env.DBG) console.log('M', args[1]);
        // Electron >= 33 passes an event object with .message; older passes (level, message)
        const msg = typeof args[1] === 'string' ? args[1] : (_e && _e.message) || '';
        if (msg.startsWith('CODERA_DOM_RESULT ')) { cleanup(); resolve(JSON.parse(msg.slice(18))); }
      };
      const cleanup = () => { clearTimeout(timer); win.webContents.removeListener('console-message', onMsg); };
      win.webContents.on('console-message', onMsg);
      win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(job.doc));
    });
  }
  fs.writeFileSync(file + '.out', JSON.stringify(out));
  app.quit();
});
