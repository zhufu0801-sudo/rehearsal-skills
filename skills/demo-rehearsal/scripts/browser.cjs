// 找到能用的 Playwright 和 Chrome。找不到时说清楚怎么装，不自己去装。
'use strict';
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

function loadPlaywright() {
  const places = [process.env.PW, 'playwright', 'playwright-core', '@playwright/test'];
  places.push(path.join(process.cwd(), 'node_modules', 'playwright'));
  try {
    const root = execSync('npm root -g', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
    places.push(path.join(root, 'playwright'), path.join(root, 'playwright-core'));
  } catch {
    /* 没有 npm 就算了 */
  }
  for (const place of places.filter(Boolean)) {
    try {
      const found = require(place);
      if (found.chromium) return found;
    } catch {
      /* 试下一个 */
    }
  }
  console.error(
    '没有找到 Playwright。先运行：npm i -g playwright && npx playwright install chromium\n已经装在别处的，用环境变量 PW 指过去。',
  );
  process.exit(2);
}

function chromePath() {
  const places = [
    process.env.CHROME,
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  ];
  return places.find((p) => p && fs.existsSync(p));
}

async function launch(options = {}) {
  const { chromium } = loadPlaywright();
  const args = ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', ...(options.args || [])];
  if (!process.env.CHROME) {
    try {
      return await chromium.launch({ ...options, args });
    } catch {
      /* 没下载自带的浏览器，改用电脑上的 */
    }
  }
  const executablePath = chromePath();
  if (!executablePath) {
    console.error('没有找到浏览器。运行 npx playwright install chromium，或用环境变量 CHROME 指到 Chrome。');
    process.exit(2);
  }
  return chromium.launch({ ...options, executablePath, args });
}

module.exports = { launch };
