// Node.js side of the Android app: starts the OpenHolyBible server for this phone only (127.0.0.1)
// and tells the app's page where it is.
const { app, channel } = require('bridge');
const path = require('node:path');
const net = require('node:net');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');

let info = null;
channel.on('where', () => { if (info) channel.post('server', info); });

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
    s.on('error', reject);
  });
}

(async () => {
  try {
    const port = await freePort();
    const key = crypto.randomBytes(24).toString('base64url');
    const root = path.join(__dirname, 'app');
    Object.assign(process.env, {
      OHB_APP: '1', OHB_APP_KEY: key, PORT: String(port),
      DATA_DIR: path.join(app.datadir(), 'openholybible'),
      PUBLIC_DIR: path.join(root, 'public'),
      OHB_SQLITE: 'node', OHB_HASH: 'scrypt',
    });
    await import(pathToFileURL(path.join(root, 'server', 'src', 'index.js')).href);
    info = { port, key };
    channel.post('server', info);
  } catch (e) {
    channel.post('failed', String((e && e.stack) || e).slice(0, 400));
  }
})();
