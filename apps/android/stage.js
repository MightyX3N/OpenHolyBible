// Builds www/: the start page, and the Node.js project with the server (no native modules) and the built web app.
const fs = require('node:fs');
const path = require('node:path');
const { execSync } = require('node:child_process');
const repo = path.resolve(__dirname, '../..');
const www = path.join(__dirname, 'www');
const nodeDir = path.join(www, 'nodejs');
const app = path.join(nodeDir, 'app');
fs.rmSync(www, { recursive: true, force: true });
fs.mkdirSync(path.join(app, 'server'), { recursive: true });
fs.copyFileSync(path.join(__dirname, 'src', 'index.html'), path.join(www, 'index.html'));
// the start page's script, with Capacitor's JavaScript and the Node.js plugin bundled in
require('esbuild').buildSync({ entryPoints: [path.join(__dirname, 'src', 'loader.js')], bundle: true, minify: true, format: 'iife', target: 'chrome80', outfile: path.join(www, 'loader.js') });
fs.copyFileSync(path.join(__dirname, 'src', 'main.cjs'), path.join(nodeDir, 'main.cjs'));
fs.writeFileSync(path.join(nodeDir, 'package.json'), JSON.stringify({ name: 'openholybible-node', version: '1.0.0', private: true, main: 'main.cjs' }, null, 2));
fs.cpSync(path.join(repo, 'server', 'src'), path.join(app, 'server', 'src'), { recursive: true });
for (const f of ['package.json', 'package-lock.json']) fs.copyFileSync(path.join(repo, 'server', f), path.join(app, 'server', f));
fs.cpSync(path.join(repo, 'shared'), path.join(app, 'shared'), { recursive: true });
fs.cpSync(path.join(repo, 'server', 'public'), path.join(app, 'public'), { recursive: true });
execSync('npm ci --omit=dev --omit=optional --ignore-scripts --no-audit --no-fund', { cwd: path.join(app, 'server'), stdio: 'inherit' });
// smaller app: source maps, docs and the pdf.js viewer/legacy duplicates are not needed
const drop = (p) => fs.rmSync(p, { recursive: true, force: true });
const nm = path.join(app, 'server', 'node_modules');
for (const d of ['pdfjs-dist/web', 'pdfjs-dist/image_decoders', 'pdfjs-dist/types']) drop(path.join(nm, d));
// tests, examples and docs of the packages are left out (some have file names Android's asset packer can't take)
const walk = (d) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) { if (/^(test|tests|__tests__|fixtures|example|examples|docs|\.github|benchmarks?)$/i.test(e.name)) fs.rmSync(p, { recursive: true, force: true }); else walk(p); }
    else if (/\.(map|md|ts|markdown)$/i.test(e.name) || /[^\x20-\x7e]/.test(e.name)) fs.rmSync(p);
  }
};
walk(nm);
console.log('staged', www);
