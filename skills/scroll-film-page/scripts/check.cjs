// 检查做好的网页：滚动大片（film-data.js + scroll-film.js）和能转的三维拆解（page.js + config.js）都用这一个。
//
//   node check.cjs <网页文件夹，或打成一个文件的 .html> [输出文件夹] [--at 0,.1,.25,…]
//
// 改到一半想快点看，用 --at 只看几个位置，例如 --at 0,.5,1。交付前不带 --at 完整跑一次。
// 电脑和手机各滚一遍，拼成一张总图。滚动大片再测慢网、慢手机、窗口变形；三维拆解再测零件有没有跑出屏幕、
// 标注有没有叠在一起、手机上点和转行不行。两种都测「减少动态效果」和双击打开。有问题时退出码是 1。
// 用过 parts.cjs 或 bundle.cjs 以后，三维库已经在电脑上，不联网也能检查。
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');
const { pathToFileURL } = require('url');
const { launch } = require('./browser.cjs');
const { have, modules } = require('./libs.cjs');

const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.glb': 'model/gltf-binary',
  '.wasm': 'application/wasm',
};
const PC = { viewport: { width: 1440, height: 900 } };
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };

const args = process.argv.slice(2);
const k = args.indexOf('--at');
const quick = k >= 0; // 带了 --at：只滚一遍看总图，别的不测
const positions = k < 0 ? Array.from({ length: 15 }, (_, i) => i / 14) : args.splice(k, 2)[1].split(',').map(Number);
const [target, out = 'film-check'] = args;
const single = /\.html?$/i.test(target || ''); // 打成一个文件的
const root = single ? path.dirname(path.resolve(target)) : target;
const entry = single ? path.basename(target) : 'index.html';
if (!root || !fs.existsSync(path.join(root, entry))) {
  console.log(
    fs
      .readFileSync(__filename, 'utf8')
      .split('\n')
      .slice(0, 9)
      .join('\n')
      .replace(/^\/\/ ?/gm, ''),
  );
  process.exit(2);
}

let bad = 0;
const say = (ok, text) => {
  if (!ok) bad++;
  console.log((ok ? '✓ ' : '✗ ') + text);
};

const server = http.createServer((request, response) => {
  const file = path.join(root, decodeURIComponent(request.url.split('?')[0]).replace(/\/$/, '/index.html'));
  if (!file.startsWith(path.normalize(root)) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    response.writeHead(404);
    return response.end();
  }
  response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(response);
});

let browser;
let address;
const isFilm = !single && fs.existsSync(path.join(root, 'film-data.js'));
const area = isFilm ? '.film' : '#explode';
const isReady = isFilm ? () => document.querySelector('.film')?.film : () => window.__ready;

async function open(device, { url = address, slowNet = false } = {}) {
  const context = await browser.newContext(device);
  const three = [path.join(root, 'node_modules', 'three'), have('three') && path.join(modules, 'three')].find((p) => p && fs.existsSync(p));
  if (three) {
    await context.route(/cdn\.jsdelivr\.net\/npm\/three@[^/]+\//, (route) => {
      const file = path.join(
        three,
        route
          .request()
          .url()
          .replace(/^.*?three@[^/]+\//, ''),
      );
      return route.fulfill({ path: file, contentType: 'text/javascript' });
    });
  }
  const page = await context.newPage();
  const errors = new Set();
  page.on('pageerror', (e) => errors.add(e.message));
  page.on('console', (e) => {
    if (e.type() === 'error' && !/favicon/.test(e.location().url)) errors.add(e.text());
  });
  if (slowNet) {
    const session = await context.newCDPSession(page);
    const speed = { offline: false, latency: 150, downloadThroughput: 1.6e6 / 8, uploadThroughput: 75e3 };
    await session.send('Network.emulateNetworkConditions', speed);
  }
  await page.goto(url, { waitUntil: 'commit' });
  await page.waitForFunction(isReady, null, { timeout: 60000 }).catch(() => {
    throw new Error(`网页没有跑起来：${[...errors].slice(0, 3).join('；') || '没有报错信息'}`);
  });
  return { context, page, errors };
}

const scrollTo_ = (page, p) =>
  page.evaluate(
    ([selector, p]) => {
      const e = document.querySelector(selector);
      scrollTo(0, e.getBoundingClientRect().top + scrollY + (e.offsetHeight - innerHeight) * p);
    },
    [area, p],
  );

const settled = (page) =>
  page.waitForFunction(
    (film) => {
      if (!film) return window.__explode.settled();
      const d = document.querySelector('.film').film.debug();
      return Math.abs(d.pos - d.want) < 0.5 && d.drawn === d.shown;
    },
    isFilm,
    { timeout: 20000 },
  );

const debug = (page) => page.evaluate(() => document.querySelector('.film').film.debug());
const allLoaded = (page) =>
  page.waitForFunction(
    () => {
      const d = document.querySelector('.film').film.debug();
      return d.got === d.total;
    },
    null,
    { timeout: 120000 },
  );

// 外层有 overflow: hidden 时，画面不会停住
const stickyBroken = () => {
  for (let e = document.querySelector('.film, #explode').parentElement; e && e !== document.documentElement; e = e.parentElement) {
    if (e !== document.body && /hidden|auto|scroll/.test(getComputedStyle(e).overflow)) return `${e.tagName}.${e.className}`;
  }
  return '';
};

// 样板里的字忘了换
const leftovers = () => {
  const label = document.querySelector('canvas[aria-label]')?.getAttribute('aria-label') || '';
  const found = [];
  if (!document.title || /^标题$/.test(document.title)) found.push('网页标题（title）');
  if (/^这里写/.test(label)) found.push('画面说明（canvas 的 aria-label）');
  for (const e of document.querySelectorAll('h1, h2, p'))
    if (/^(大标题|一句话。|停住时讲的事|一两句说明。|结尾|接下来的内容|画面不是实拍时，在这里写明。)$/.test(e.textContent.trim()))
      found.push(`「${e.textContent.trim()}」`);
  return found;
};

// 三维拆解：零件跑出屏幕、标注叠在一起或出边、手机上的名单盖住零件
const partsProblem = () => {
  const shown =
    +getComputedStyle(document.querySelector('.labels')).opacity > 0.5 &&
    getComputedStyle(document.querySelector('.labels')).display !== 'none';
  const off = window.__explode.screen().filter((s) => s.x[0] < -0.01 || s.x[1] > 1.01 || s.y[0] < -0.01 || s.y[1] > 1.01);
  const labels = shown
    ? [...document.querySelectorAll('.label')]
        .filter((e) => e.style.display !== 'none')
        .map((e) => [e.textContent, e.getBoundingClientRect()])
    : [];
  const hit = [];
  labels.forEach(([name, a], i) => {
    if (a.left < 0 || a.right > innerWidth || a.top < 0 || a.bottom > innerHeight) hit.push(`标注「${name}」出了屏幕`);
    for (const [other, b] of labels.slice(i + 1)) {
      if (a.left < b.right && b.left < a.right && a.top < b.bottom - 1 && b.top < a.bottom - 1)
        hit.push(`标注「${name}」和「${other}」叠在一起`);
    }
  });
  const names = document.querySelector('.names');
  if (names && +getComputedStyle(names).opacity > 0.5 && getComputedStyle(names).display !== 'none') {
    const top = names.getBoundingClientRect().top / innerHeight;
    for (const s of window.__explode.screen()) if ((s.y[0] + s.y[1]) / 2 > top) hit.push(`零件「${s.name}」被下面的名单盖住`);
  }
  return [...off.map((s) => `零件「${s.name}」跑出屏幕`), ...hit];
};

// 标注的字压在零件上，看不清；标注的线从别的零件上穿过去，里面的零件躲不开，所以线只提醒
const labelsOverParts = () => {
  const box = document.querySelector('.labels');
  if (+getComputedStyle(box).opacity < 0.9 || getComputedStyle(box).display === 'none') return null;
  const texts = [];
  const boxes = window.__explode
    .screen()
    .map((s) => [s.x[0] * innerWidth, s.x[1] * innerWidth, s.y[0] * innerHeight, s.y[1] * innerHeight]);
  for (const e of document.querySelectorAll('.label')) {
    if (e.style.display === 'none') continue;
    const r = e.getBoundingClientRect();
    if (!boxes.some((b) => r.left < b[1] && r.right > b[0] && r.top < b[3] && r.bottom > b[2])) continue;
    const under = {};
    for (let i = 0; i < 30; i++)
      for (let j = 1; j < 6; j++) {
        const part = window.__explode.at(r.left + (r.width * i) / 30, r.top + (r.height * j) / 6);
        if (part) under[part] = (under[part] || 0) + 1;
      }
    for (const [part, n] of Object.entries(under)) if (n > 2) texts.push(`标注「${e.firstChild.textContent}」的字压在零件「${part}」上`);
  }
  const lines = [];
  for (const line of document.querySelectorAll('.labels .leader')) {
    if (line.style.display === 'none') continue;
    const [, , bx, by, x, y] = line
      .getAttribute('d')
      .match(/-?[\d.]+/g)
      .map(Number);
    const count = Math.ceil(Math.hypot(x - bx, y - by) / 12);
    const over = {};
    for (let i = 0; i < count; i++) {
      const part = window.__explode.at(bx + ((x - bx) * i) / count, by + ((y - by) * i) / count);
      if (part && part !== line.dataset.part) over[part] = (over[part] || 0) + 1;
    }
    for (const [part, n] of Object.entries(over)) if (n / count > 0.08) lines.push([`${line.dataset.part} → ${part}`, n / count]);
  }
  return { texts, lines };
};

async function walk(name, label, device, columns, width) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'film-'));
  const { context, page, errors } = await open(device);
  if (isFilm) await allLoaded(page);
  const problems = new Map();
  let crossed = null;
  let widest = [-1, 0];
  console.log(`· ${label}上从头滚到尾，看 ${positions.length} 个位置……`);
  for (const [i, p] of positions.entries()) {
    await scrollTo_(page, p);
    if (!isFilm) await page.evaluate(() => new Promise((next) => setTimeout(() => next(window.__explode.jump()), 60)));
    await settled(page).catch(() => say(false, `${label} 滚到 ${p.toFixed(2)} 时画面没有跟上`));
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${tmp}/${String(i).padStart(3, '0')}.jpg`, type: 'jpeg', quality: 85 });
    if (isFilm) continue;
    const open = await page.evaluate(() => window.__explode.open);
    if (open > widest[0]) widest = [open, p];
    for (const text of await page.evaluate(partsProblem)) problems.set(text, p);
    const over = await page.evaluate(labelsOverParts);
    if (!over) continue;
    crossed ||= over.lines;
    for (const text of over.texts) problems.set(text, p);
  }
  const rows = Math.ceil(positions.length / columns);
  const sheet = path.join(out, `${name}.jpg`);
  const filter = `scale=${width}:-2,tile=${columns}x${rows}:padding=6`;
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-y',
    '-framerate',
    '1',
    '-i',
    `${tmp}/%03d.jpg`,
    '-vf',
    filter,
    '-frames:v',
    '1',
    '-q:v',
    '3',
    sheet,
  ]);
  fs.rmSync(tmp, { recursive: true });

  const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  const cut = await page.evaluate(stickyBroken);
  say(!errors.size && over <= 0 && !cut, `${label}：总图 ${sheet}，要自己看一遍`);
  for (const e of [...errors].slice(0, 3)) console.log(`    报错：${e}`);
  if (over > 0) console.log(`    横向多出 ${over} 像素`);
  if (cut) console.log(`    外层 ${cut} 有 overflow，画面停不住，改用 overflow-x: clip`);
  if (!isFilm)
    say(
      !problems.size,
      `${label}：${
        problems.size
          ? [...problems]
              .slice(0, 6)
              .map(([t, p]) => `${t}（滚到 ${p.toFixed(2)}）`)
              .join('；')
          : '零件都在屏幕里，标注没有叠在一起，也没有压在零件上'
      }`,
    );
  if (crossed?.length) {
    const worst = crossed.sort((a, b) => b[1] - a[1]).slice(0, 5);
    console.log(
      `    标注的线从别的零件上穿过去：${worst.map(([text, share]) => `${text}（${Math.round(share * 100)}% 的线）`).join('、')}。看总图，碍眼就调 side、anchor、at`,
    );
  }
  return { context, page, errors, widest: widest[1] };
}

// 三维拆解：全拆开时转到侧面，零件还在屏幕里；再往下滚，会转回原来的方向
async function turnTest(page, label, p) {
  await scrollTo_(page, p);
  await page.waitForTimeout(100);
  await page.evaluate(() => window.__explode.jump());
  const { width, height } = page.viewportSize();
  await page.mouse.move(width * 0.7, height * 0.55);
  await page.mouse.down();
  const lost = new Set();
  let most = 0;
  for (let i = 1; i <= 5; i++) {
    await page.mouse.move(width * (0.7 - 0.09 * i), height * 0.55);
    await page.waitForTimeout(150);
    for (const text of await page.evaluate(partsProblem)) if (/跑出屏幕/.test(text)) lost.add(text);
    most = Math.max(most, await page.evaluate(() => window.__explode.turned()));
  }
  await page.mouse.up();
  await page.waitForTimeout(400);
  for (let i = 0; i < 40 && (await page.evaluate(() => window.__explode.turned())) > 3; i++) {
    await page.mouse.wheel(0, p > 0.9 ? -12 : 12);
    await page.waitForTimeout(60);
  }
  const left = await page.evaluate(() => window.__explode.turned());
  const bad =
    most < 10
      ? '拖了却没有转'
      : lost.size
        ? [...lost].slice(0, 3).join('；')
        : left > 3
          ? `再滚动时没有转回来，还差 ${left.toFixed(0)} 度`
          : '';
  say(!bad, `${label}：拆开后转 ${most.toFixed(0)} 度，${bad || '零件都还在屏幕里，再滚动会转回来'}`);
}

async function resizeTest(page, errors) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(200);
  if (isFilm) await allLoaded(page);
  await page.setViewportSize(PC.viewport);
  if (isFilm) await allLoaded(page);
  await page.waitForTimeout(300);
  const drawn = isFilm ? (await debug(page)).drawn >= 0 : true;
  say(!errors.size && drawn, '窗口从宽变窄再变宽，画面还在');
}

async function slowPhone(context, page) {
  const session = await context.newCDPSession(page);
  await session.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const result = await page.evaluate(
    () =>
      new Promise((done) => {
        const e = document.querySelector('.film');
        const top = e.getBoundingClientRect().top + scrollY;
        const gaps = [];
        const start = performance.now();
        const length = 9000;
        let last = start;
        let behind = 0;
        const step = (now) => {
          gaps.push(now - last);
          last = now;
          const u = (now - start) / length;
          const p = u < 0.6 ? u / 0.6 : 1 - (u - 0.6) / 0.4; // 先滚到底，再滚回来
          scrollTo(0, top + (e.offsetHeight - innerHeight) * Math.max(0, p));
          const d = e.film.debug();
          if (Math.abs(d.drawn - d.shown) > 6) behind++;
          if (u < 1) return requestAnimationFrame(step);
          gaps.sort((a, b) => a - b);
          done({ p95: gaps[Math.floor(gaps.length * 0.95)], behind: behind / gaps.length });
        };
        requestAnimationFrame(step);
      }),
  );
  await session.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  const ok = result.p95 < 60 && result.behind < 0.1;
  say(
    ok,
    `慢手机（处理器放慢 4 倍）来回滚 9 秒：95% 的画面间隔在 ${Math.round(result.p95)} 毫秒以内，跟不上的占 ${Math.round(result.behind * 100)}%`,
  );
}

async function slowNetwork() {
  const start = Date.now();
  const seconds = () => ((Date.now() - start) / 1000).toFixed(1);
  const { context, page } = await open(PHONE, { slowNet: true });
  await page.waitForFunction(() => document.querySelector('.film').film.debug().drawn >= 0, null, { timeout: 60000 });
  const first = seconds();
  await page.waitForFunction(() => document.querySelector('.film').film.debug().got >= 40, null, { timeout: 90000 }).catch(() => {});
  say(first < 5, `慢网（1.6 Mbps）：${first} 秒看到第一张，${seconds()} 秒可以从头滚到尾`);
  await context.close();
}

async function touchTest(page) {
  await scrollTo_(page, 0);
  await settled(page);
  const spot = await page.evaluate(() => {
    const largest = window.__explode
      .screen()
      .sort((a, b) => (b.x[1] - b.x[0]) * (b.y[1] - b.y[0]) - (a.x[1] - a.x[0]) * (a.y[1] - a.y[0]))[0];
    return [((largest.x[0] + largest.x[1]) / 2) * innerWidth, ((largest.y[0] + largest.y[1]) / 2) * innerHeight];
  });
  await page.touchscreen.tap(...spot);
  await page.waitForTimeout(300);
  const chip = await page.evaluate(() => (document.querySelector('.chip').hidden ? '' : document.querySelector('.chip').textContent));
  const pan = await page.evaluate(() => getComputedStyle(document.querySelector('#explode canvas')).touchAction);
  say(!!chip && pan === 'pan-y', chip ? `手机：点零件出现「${chip}」，竖着划还是滚动网页` : '手机：点零件没有出现名称');
}

async function calmTest() {
  const { context, page, errors } = await open({ ...PC, reducedMotion: 'reduce' });
  if (isFilm) await page.waitForFunction(() => document.querySelector('.film').film.debug().drawn >= 0);
  await scrollTo_(page, 0.5);
  await page.waitForTimeout(700);
  const p = isFilm ? (await debug(page)).p : await page.evaluate(() => window.__explode.progress());
  say(!errors.size && Math.abs(p - 0.5) < 0.01, '「减少动态效果」打开时也能看');
  await context.close();
}

async function doubleClick() {
  const ready = single || (isFilm && fs.existsSync(path.join(root, 'film/wide/00.js')));
  const how = isFilm ? '打包时加 --double-click' : '用 bundle.cjs 打成一个文件';
  if (!ready) return console.log(`· 双击 index.html 会打不开。要发给别人时，${how}`);
  const url = pathToFileURL(path.resolve(root, entry)).href;
  const { context, page, errors } = await open(PC, { url });
  if (isFilm) await allLoaded(page).catch(() => {});
  const ok = isFilm ? (await debug(page)).got > 0 : true;
  say(ok && !errors.size, `双击打开${ok && !errors.size ? '正常' : `不行：${[...errors][0] || '没有画面'}`}`);
  await context.close();
}

(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  address = `http://127.0.0.1:${server.address().port}/${single ? encodeURIComponent(entry) : ''}`;
  browser = await launch();
  fs.mkdirSync(out, { recursive: true });

  const pc = await walk('pc', '电脑', PC, 3, 640);
  const left = await pc.page.evaluate(leftovers);
  if (left.length) say(false, `样板里的字还没换：${left.join('、')}`);
  if (!isFilm && !quick) await turnTest(pc.page, '电脑', pc.widest);
  if (!quick) await resizeTest(pc.page, pc.errors);
  await pc.context.close();
  const phone = await walk('phone', '手机', PHONE, 8, 240);
  if (!quick && isFilm) await slowPhone(phone.context, phone.page);
  if (!quick && !isFilm) {
    await turnTest(phone.page, '手机', phone.widest);
    await touchTest(phone.page);
  }
  await phone.context.close();
  if (quick) console.log('· 只看了这几个位置。交付前不带 --at 再完整跑一次');
  else {
    if (isFilm) await slowNetwork();
    await calmTest();
    await doubleClick();
  }

  await browser.close();
  server.close();
  process.exit(bad ? 1 : 0);
})().catch((e) => {
  console.error(`✗ ${e.message}`);
  process.exit(1);
});
