// 三维库和打包工具。第一次用时下载（约 30 MB），放在 ~/.cache/scroll-film-page，之后断网也能用。
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const VERSIONS = { three: '0.169.0', esbuild: '' }; // three 和 assets/explode/index.html 里写的同一版
const cache = path.join(os.homedir(), '.cache', 'scroll-film-page');
const modules = path.join(cache, 'node_modules');

function have(name) {
  const file = path.join(modules, name, 'package.json');
  return fs.existsSync(file) && (!VERSIONS[name] || require(file).version === VERSIONS[name]);
}

function need(...names) {
  const missing = names.filter((name) => !have(name));
  if (missing.length) {
    console.log(`下载 ${missing.join(' 和 ')}……`);
    fs.mkdirSync(cache, { recursive: true });
    if (!fs.existsSync(path.join(cache, 'package.json'))) fs.writeFileSync(path.join(cache, 'package.json'), '{"private":true}');
    const wanted = missing.map((name) => (VERSIONS[name] ? `${name}@${VERSIONS[name]}` : name));
    execFileSync('npm', ['i', '--no-audit', '--no-fund', '--silent', ...wanted], {
      cwd: cache,
      stdio: ['ignore', 'ignore', 'inherit'],
      shell: process.platform === 'win32',
    });
  }
  return modules;
}

module.exports = { need, have, modules };
