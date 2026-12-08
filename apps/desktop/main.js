// OpenHolyBible desktop: runs the OpenHolyBible server for this computer only (127.0.0.1) and shows it in a window.
// Everything works without a server; a server can be connected from the app for the AI helper, voices and sync.
const { app, BrowserWindow, shell, Menu } = require('electron');
const path = require('node:path');
const net = require('node:net');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');

// the server and web app are copied next to the app (see stage.js)
const root = app.isPackaged ? path.join(process.resourcesPath, 'app') : path.join(__dirname, 'stage');

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
    s.on('error', reject);
  });
}

let win = null;
const single = app.requestSingleInstanceLock();
if (!single) app.quit();
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

app.whenReady().then(async () => {
  const port = await freePort();
  const key = crypto.randomBytes(24).toString('base64url');
  Object.assign(process.env, {
    OHB_APP: '1', OHB_APP_KEY: key, PORT: String(port),
    DATA_DIR: path.join(app.getPath('userData'), 'data'),
    PUBLIC_DIR: path.join(root, 'public'),
    // no native modules inside the app: Node's own SQLite, scrypt for PINs, the WebAssembly USFM parser
    OHB_SQLITE: 'node', OHB_HASH: 'scrypt', NODE_NO_WARNINGS: '1',
  });
  await import(pathToFileURL(path.join(root, 'server', 'src', 'index.js')).href);

  win = new BrowserWindow({
    width: 1280, height: 860, minWidth: 360, minHeight: 520, backgroundColor: '#F6F0E4', title: 'OpenHolyBible',
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: { contextIsolation: true, sandbox: true, preload: path.join(__dirname, 'preload.js') },
  });
  Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'viewMenu' }, { role: 'windowMenu' }]) : null);
  const local = `http://127.0.0.1:${port}`;
  // links to other sites open in the browser
  win.webContents.setWindowOpenHandler(({ url }) => { if (!url.startsWith(local)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(local)) { e.preventDefault(); shell.openExternal(url); } });
  await win.loadURL(`${local}/app/open?k=${encodeURIComponent(key)}`);
});

app.on('window-all-closed', () => app.quit());
