// Copies the server (without native modules) and the built web app into ./stage for packaging.
const fs = require('node:fs');
const path = require('node:path');
const { execSync } = require('node:child_process');
const repo = path.resolve(__dirname, '../..');
const out = path.join(__dirname, 'stage');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, 'server'), { recursive: true });
fs.cpSync(path.join(repo, 'server', 'src'), path.join(out, 'server', 'src'), { recursive: true });
fs.copyFileSync(path.join(repo, 'server', 'package.json'), path.join(out, 'server', 'package.json'));
fs.copyFileSync(path.join(repo, 'server', 'package-lock.json'), path.join(out, 'server', 'package-lock.json'));
fs.cpSync(path.join(repo, 'shared'), path.join(out, 'shared'), { recursive: true });
fs.cpSync(path.join(repo, 'server', 'public'), path.join(out, 'public'), { recursive: true });
// production modules only, and none of the optional native ones (better-sqlite3, argon2, tree-sitter)
execSync('npm ci --omit=dev --omit=optional --ignore-scripts --no-audit --no-fund', { cwd: path.join(out, 'server'), stdio: 'inherit' });
console.log('staged', out);
