// 只靠眼睛用的浏览器：只能点画面上看得见的字、填看得见的格子，找不到就是找不到。
// 换身份试用时用它，就不会因为知道网址、看过代码而走捷径。浏览器一直开着，一次一个动作。
//
//   node eyes.cjs open <网址> [--as 名字] [--device phone|pc|tablet|projector] [--lang ja-JP] [--out 文件夹]
//   node eyes.cjs look                     现在画面上看得见什么
//   node eyes.cjs click "字"               点；有好几个一样的就写 "編集#2"
//   node eyes.cjs twice "字"               手快，连点两下
//   node eyes.cjs type "格子的名字" "内容"  填；旁边没写名字的格子写 "#3"（第三格）
//   node eyes.cjs pick "格子的名字" "选项"  从下拉里选；勾选框、单选用 click
//   node eyes.cjs file "格子的名字" <文件>  选一个文件上传
//   node eyes.cjs key Enter                按一个键：Enter、Tab、Escape…
//   node eyes.cjs scroll down|up|top|end   滚一屏
//   node eyes.cjs back | refresh           浏览器的返回、刷新
//   node eyes.cjs answer ok|cancel ["字"]  回答弹窗
//   node eyes.cjs net offline|slow|ok      断网、慢网、恢复
//   node eyes.cjs as 名字 [--device …]     换成另一个人：另一个窗口，登录互不影响
//   node eyes.cjs story                    到现在点了几下、换了几个画面、找不到几次、用了多久
//   node eyes.cjs close                    试完关掉（半小时没动作会自己关）
//
// 每个动作后都会列出看得见的字，并存一张截图。换文件夹（--out）可以同时开几个。
'use strict';
const fs = require('fs');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');

const DEVICES = {
  phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
  tablet: { viewport: { width: 820, height: 1180 }, hasTouch: true },
  pc: { viewport: { width: 1280, height: 800 } },
  projector: { viewport: { width: 1024, height: 768 } },
};

const argv = process.argv.slice(2);
function option(name, fallback) {
  const i = argv.indexOf(`--${name}`);
  return i < 0 ? fallback : argv.splice(i, 2)[1];
}
const outDir = path.resolve(option('out', process.env.EYES_OUT || 'tryout'));
const person = option('as', '');
const device = option('device', '');
const lang = option('lang', '');
const stateFile = path.join(outDir, '.eyes.json');

if (argv[0] === '__serve') serve();
else client();

// ---------- 一次一个动作的命令 ----------

function help() {
  console.log(
    fs
      .readFileSync(__filename, 'utf8')
      .split('\n')
      .slice(0, 23)
      .join('\n')
      .replace(/^\/\/ ?/gm, ''),
  );
}

function send(state, body) {
  return new Promise((resolve, reject) => {
    const request = http.request({ host: '127.0.0.1', port: state.port, method: 'POST', headers: { 'x-key': state.key } }, (response) => {
      let text = '';
      response.on('data', (d) => (text += d));
      response.on('end', () => resolve({ ok: response.statusCode === 200, text }));
    });
    request.on('error', reject);
    request.end(JSON.stringify(body));
  });
}

async function client() {
  const [action, ...rest] = argv;
  if (!action || action === 'help') return help();
  if (device && !DEVICES[device]) return fail(`没有这种设备：${device}。有 ${Object.keys(DEVICES).join('、')}`);
  let state = fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, 'utf8')) : null;
  if (state) await send(state, { action: 'ping' }).catch(() => (state = null));
  if (!state) {
    if (action !== 'open') return fail('还没有打开。先运行：node eyes.cjs open <网址>');
    fs.mkdirSync(outDir, { recursive: true });
    fs.rmSync(stateFile, { force: true });
    const log = fs.openSync(path.join(outDir, 'eyes.log'), 'a');
    spawn(process.execPath, [__filename, '__serve', '--out', outDir], { detached: true, stdio: ['ignore', log, log] }).unref();
    for (let i = 0; i < 150 && !fs.existsSync(stateFile); i++) await new Promise((r) => setTimeout(r, 100));
    if (!fs.existsSync(stateFile)) return fail(`浏览器没有开起来，看 ${path.join(outDir, 'eyes.log')}`);
    state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  }
  const answer = await send(state, { action, rest, person, device, lang });
  console.log(answer.text);
  process.exit(answer.ok ? 0 : 1);
}

function fail(text) {
  console.error(text);
  process.exit(2);
}

// ---------- 一直开着的浏览器 ----------

async function serve() {
  const { launch } = require('./browser.cjs');
  const browser = await launch();
  const people = new Map();
  const lines = new WeakMap(); // 标签页 → 调网速用的连接
  let current = null;
  let home = '';
  let locale = 'ja-JP';
  let timer = null;

  const quit = async () => {
    fs.rmSync(stateFile, { force: true });
    await browser.close().catch(() => {});
    process.exit(0);
  };
  const stayAwake = () => {
    clearTimeout(timer);
    timer = setTimeout(quit, 30 * 60 * 1000);
  };

  async function enter(name, kind) {
    if (people.has(name)) return people.get(name);
    const context = await browser.newContext({ ...DEVICES[kind || 'pc'], locale, acceptDownloads: true });
    const p = {
      name,
      context,
      kind: kind || 'pc',
      page: null,
      dialog: null,
      notes: [],
      errors: 0,
      shot: 0,
      start: Date.now(),
      clicks: 0,
      typed: 0,
      lost: 0,
      backs: 0,
      screens: [],
      folder: path.join(outDir, name),
    };
    fs.mkdirSync(p.folder, { recursive: true });
    const adopt = (page) => {
      if (p.page && p.page !== page) p.notes.push('开了一个新的标签页，现在看的是它。返回会关掉它');
      p.page = page;
      page.on('dialog', (d) => (p.dialog = d));
      page.on('download', async (d) => {
        const file = path.join(p.folder, d.suggestedFilename());
        await d.saveAs(file).catch(() => {});
        p.notes.push(`下载了 ${file}`);
      });
      const log = (text) => {
        p.errors++;
        fs.appendFileSync(path.join(p.folder, '后台报错.txt'), `${new Date().toISOString()} ${text}\n`);
      };
      page.on('pageerror', (e) => log(e.message));
      page.on('console', (m) => m.type() === 'error' && log(m.text()));
    };
    context.on('page', adopt);
    adopt(await context.newPage());
    people.set(name, p);
    return p;
  }

  // 等画面安静下来，再看
  async function settle(p) {
    if (p.dialog) return;
    await p.page.waitForLoadState('domcontentloaded', { timeout: 15000 }).catch(() => {});
    await Promise.race([
      p.page.evaluate(
        () =>
          new Promise((done) => {
            let quiet = setTimeout(done, 350);
            const watch = new MutationObserver(() => {
              clearTimeout(quiet);
              quiet = setTimeout(done, 350);
            });
            watch.observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true });
          }),
      ),
      new Promise((r) => setTimeout(r, 4000)),
    ]).catch(() => {});
  }

  async function report(p, first = '') {
    await settle(p);
    const lines = first ? [first] : [];
    for (const note of p.notes.splice(0)) lines.push(`（${note}）`);
    if (p.dialog) {
      const kind = p.dialog.type() === 'alert' ? '只能按 OK' : '用 answer ok 或 answer cancel 回答';
      return [...lines, `弹窗挡在前面：「${p.dialog.message()}」（${kind}）`].join('\n');
    }
    const view = await p.page.evaluate(seePage);
    if (p.screens.at(-1) !== view.id) p.screens.push(view.id);
    const file = path.join(p.folder, `${String(++p.shot).padStart(3, '0')}.jpg`);
    await p.page.screenshot({ path: file, type: 'jpeg', quality: 80 }).catch(() => {});
    const size = p.page.viewportSize();
    const where = view.screens > 1 ? `第 ${view.at} 屏，共 ${view.screens} 屏` : '一屏就到底';
    lines.push(`【${p.name}，${size.width}×${size.height}】${view.title}（${where}）`, ...view.lines, `截图 ${file}`);
    return lines.join('\n');
  }

  // 在看得见的东西里找；找不到就算迷路一次
  async function find(p, wanted, kind) {
    const found = await p.page.evaluate(findVisible, { wanted, kind });
    if (found.error) {
      p.lost++;
      throw new Error(found.error);
    }
    return found;
  }

  const actions = {
    ping: async () => 'ok',
    async open([url]) {
      if (!url) throw new Error('要写网址：open http://…');
      home = /^[a-z]+:/i.test(url) ? url : `http://${url}`;
      await current.page.goto(home, { waitUntil: 'domcontentloaded', timeout: 45000 });
      return report(current);
    },
    look: async () => report(current),
    async click([wanted]) {
      const spot = await find(current, wanted, 'click');
      current.clicks++;
      await press(current, spot, 1);
      return report(current, `点了「${spot.name}」`);
    },
    async twice([wanted]) {
      const spot = await find(current, wanted, 'click');
      current.clicks += 2;
      await press(current, spot, 2);
      return report(current, `连点两下「${spot.name}」`);
    },
    async type([wanted, text = '']) {
      const spot = await find(current, wanted, 'field');
      current.typed++;
      await press(current, spot, 1);
      await current.page.evaluate(() => document.activeElement?.select?.());
      const special = await current.page.evaluate(() =>
        /^(date|time|month|week|datetime-local|color|range)$/.test(document.activeElement?.type || ''),
      );
      if (special) await current.page.locator('*:focus').fill(text);
      else {
        await current.page.keyboard.press('Delete');
        await current.page.keyboard.type(text, { delay: 8 });
      }
      return report(current, `在「${spot.name}」填了「${text}」`);
    },
    async pick([wanted, choice]) {
      const spot = await find(current, wanted, 'select');
      const box = current.page.locator(`[data-eyes="${spot.mark}"]`);
      const options = await box.locator('option').allTextContents();
      const label = options.find((o) => o.trim() === choice) || options.find((o) => o.includes(choice));
      if (!label) {
        current.lost++;
        throw new Error(`「${spot.name}」里没有「${choice}」。有：${options.map((o) => o.trim()).join('、')}`);
      }
      current.clicks += 2;
      await box.selectOption({ label });
      return report(current, `「${spot.name}」选了「${label.trim()}」`);
    },
    async file([wanted, file]) {
      const spot = await find(current, wanted, 'file');
      current.clicks++;
      await current.page.locator(`[data-eyes="${spot.mark}"]`).setInputFiles(path.resolve(file));
      return report(current, `在「${spot.name}」选了文件 ${path.basename(file)}`);
    },
    async key([name]) {
      await current.page.keyboard.press(name);
      return report(current, `按了 ${name}`);
    },
    async scroll([way = 'down']) {
      await current.page.evaluate(scrollPage, way);
      return report(current);
    },
    async back() {
      current.backs++;
      const pages = current.context.pages();
      const went = await current.page.goBack({ timeout: 10000 }).catch(() => null);
      if (!went && pages.length > 1 && pages.at(-1) === current.page) {
        await current.page.close();
        current.page = pages.at(-2);
      }
      return report(current, '按了返回');
    },
    async refresh() {
      await current.page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
      return report(current, '刷新了');
    },
    async answer([choice, text]) {
      if (!current.dialog) throw new Error('现在没有弹窗');
      const dialog = current.dialog;
      current.dialog = null;
      current.clicks++;
      if (choice === 'cancel') await dialog.dismiss();
      else await dialog.accept(text);
      return report(current, choice === 'cancel' ? '按了取消' : '按了 OK');
    },
    async net([state = 'ok']) {
      const words = { offline: '断了', slow: '很慢', ok: '正常' };
      if (!words[state]) throw new Error('只有 net offline、net slow、net ok');
      const { page, context } = current;
      // 每个标签页只用同一条连接：另开一条的话，前一条设的断网会一直生效
      if (!lines.has(page)) lines.set(page, await context.newCDPSession(page));
      const slow = state === 'slow';
      await context.setOffline(state === 'offline');
      await lines.get(page).send('Network.enable');
      await lines.get(page).send('Network.emulateNetworkConditions', {
        offline: state === 'offline',
        latency: slow ? 400 : 0,
        downloadThroughput: slow ? 50e3 : -1,
        uploadThroughput: slow ? 25e3 : -1,
      });
      return `网络：${words[state]}`;
    },
    async as([name], { device: kind }) {
      current = await enter(name, kind || current?.kind);
      if (current.page.url() === 'about:blank') await current.page.goto(home, { waitUntil: 'domcontentloaded' });
      return report(current, `现在是「${name}」`);
    },
    async story() {
      return [...people.values()]
        .map((p) => {
          const minutes = Math.max(1, Math.round((Date.now() - p.start) / 60000));
          const numbers = `点 ${p.clicks} 下、填 ${p.typed} 格、换画面 ${Math.max(0, p.screens.length - 1)} 次、返回 ${p.backs} 次`;
          return `${p.name}：${numbers}；找不到 ${p.lost} 次；开始后 ${minutes} 分钟；后台报错 ${p.errors} 条${p.errors ? `（${path.join(p.folder, '后台报错.txt')}）` : ''}`;
        })
        .join('\n');
    },
    async close() {
      setTimeout(quit, 100);
      return `关掉了。截图在 ${outDir}`;
    },
  };

  const key = Math.random().toString(36).slice(2) + Date.now().toString(36);
  const server = http.createServer(async (request, response) => {
    if (request.headers['x-key'] !== key) return response.writeHead(403).end();
    let body = '';
    for await (const piece of request) body += piece;
    stayAwake();
    const { action, rest = [], person: who, device: kind, lang: wanted } = JSON.parse(body);
    if (wanted) locale = wanted;
    try {
      if (!Object.hasOwn(actions, action)) throw new Error(`没有「${action}」这个动作。运行 node eyes.cjs help 看有哪些`);
      if (action === 'open' || (who && action !== 'as')) current = await enter(who || current?.name || '第一次来的人', kind);
      if (!current && !['ping', 'close', 'story'].includes(action)) throw new Error('还没有打开网址');
      if (current?.dialog && !['answer', 'story', 'close', 'ping'].includes(action)) throw new Error(await report(current));
      const text = await actions[action](rest, { device: kind });
      response.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' }).end(text);
    } catch (e) {
      response.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' }).end(e.message);
    }
  });
  server.listen(0, '127.0.0.1', () => {
    fs.writeFileSync(stateFile, JSON.stringify({ port: server.address().port, key }), { mode: 0o600 });
    stayAwake();
  });
}

async function press(p, spot, times) {
  const done =
    p.kind === 'phone' && times === 1
      ? p.page.touchscreen.tap(spot.x, spot.y)
      : p.page.mouse.click(spot.x, spot.y, { clickCount: times, delay: 20 });
  // 弹窗出现时点击不会结束，不等它
  await Promise.race([
    done,
    new Promise((r) => {
      const t = setInterval(() => p.dialog && (clearInterval(t), r()), 50);
      setTimeout(() => (clearInterval(t), r()), 8000);
    }),
  ]);
}

// ---------- 在网页里运行 ----------

function scrollPage(way) {
  // 弹出的窗口、侧栏自己会滚时，滚它
  let box = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
  while (box && !(box.scrollHeight > box.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
  box ||= document.scrollingElement;
  const step = box.clientHeight * 0.85;
  if (way === 'top') box.scrollTop = 0;
  else if (way === 'end') box.scrollTop = box.scrollHeight;
  else box.scrollTop += way === 'up' ? -step : step;
}

// 网页里的两段共用：什么叫看得见、一个格子叫什么名字
function eyesTools() {
  const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();
  const visible = (e) => {
    const s = getComputedStyle(e);
    if (s.visibility === 'hidden' || s.display === 'none' || +s.opacity < 0.1) return null;
    const r = e.getBoundingClientRect();
    const left = Math.max(0, r.left);
    const right = Math.min(innerWidth, r.right);
    const top = Math.max(0, r.top);
    const bottom = Math.min(innerHeight, r.bottom);
    if (right - left < 3 || bottom - top < 3) return null;
    return { x: (left + right) / 2, y: (top + bottom) / 2, left, top, right, bottom };
  };
  // 从上到下的几个点里，至少有一个没被别的东西盖住
  const spotOf = (e) => {
    const v = visible(e);
    if (!v) return null;
    for (const [fx, fy] of [
      [0.5, 0.5],
      [0.25, 0.5],
      [0.75, 0.5],
      [0.5, 0.2],
      [0.5, 0.8],
      [0.1, 0.5],
    ]) {
      const x = v.left + (v.right - v.left) * fx;
      const y = v.top + (v.bottom - v.top) * fy;
      const hit = document.elementFromPoint(x, y);
      if (hit && (e.contains(hit) || hit.contains(e) || (e.labels && [...e.labels].some((l) => l.contains(hit))))) return { ...v, x, y };
    }
    return { ...v, covered: true };
  };
  const FIELD =
    'input:not([type=hidden]):not([type=button]):not([type=submit]):not([type=reset]):not([type=image]), textarea, select, [contenteditable=""], [contenteditable=true]';
  const CLICK =
    'a[href], button, input[type=button], input[type=submit], input[type=reset], input[type=checkbox], input[type=radio], summary, label, [role=button], [role=tab], [role=link], [role=menuitem], [role=option], [role=checkbox], [role=switch], [onclick], [tabindex]:not([tabindex="-1"])';
  // 只用眼睛看得到的名字：旁边的标签、提示字、单位；aria-label 只有图标按钮才用（鼠标停上去看得到）
  // 标签把格子包在里面时，只要标签自己的字，不要下拉里的选项
  const labelText = (l) => {
    const copy = l.cloneNode(true);
    for (const inner of copy.querySelectorAll('select, input, textarea, button, script, style, [hidden]')) inner.remove();
    return clean(copy.textContent);
  };
  const fieldName = (e) => {
    const label = clean([...(e.labels || [])].map(labelText).join(' '));
    if (label) return label;
    const by = (e.getAttribute('aria-labelledby') || '')
      .split(' ')
      .map((id) => document.getElementById(id)?.innerText)
      .join(' ');
    if (clean(by)) return clean(by);
    if (e.placeholder) return clean(e.placeholder);
    const cell = e.closest('td');
    if (cell) {
      const head = cell.closest('table')?.querySelectorAll('thead th')[cell.cellIndex];
      if (head && clean(head.innerText)) return clean(head.innerText);
    }
    const before = e.previousElementSibling || e.parentElement?.previousElementSibling;
    const near = clean(before?.innerText || '');
    return near.length && near.length < 30 ? near : '';
  };
  const clickName = (e) =>
    clean(e.innerText) ||
    clean(e.value) ||
    clean(e.getAttribute('title')) ||
    clean(e.getAttribute('aria-label')) ||
    clean(e.querySelector('img')?.alt) ||
    clean(e.querySelector('svg title')?.textContent);
  return { clean, visible, spotOf, FIELD, CLICK, labelText, fieldName, clickName };
}

function seePageBody() {
  const { clean, visible, spotOf, FIELD, CLICK, labelText, fieldName, clickName } = eyesTools();
  const items = [];
  const done = new Set();
  let icons = 0;
  const inside = (e, set) => {
    for (let p = e; p; p = p.parentElement) if (set.has(p)) return true;
    return false;
  };
  let field = 0;
  for (const e of document.querySelectorAll(FIELD)) {
    const v = spotOf(e);
    const n = ++field;
    if (!v || v.covered) continue;
    done.add(e);
    const name = fieldName(e) || `（没写名字，#${n}）`;
    if (e.type === 'checkbox' || e.type === 'radio') {
      items.push([v, `${e.checked ? '☑' : '☐'} ${name}`, e]);
      for (const l of e.labels || []) done.add(l);
      continue;
    }
    const value =
      e.type === 'password'
        ? '•'.repeat(e.value.length)
        : e.type === 'file'
          ? [...e.files].map((f) => f.name).join('、')
          : e.tagName === 'SELECT'
            ? clean(e.selectedOptions[0]?.text)
            : clean(e.value ?? e.innerText);
    items.push([
      v,
      `${name}〔${value || (e.placeholder ? `提示：${clean(e.placeholder)}` : '')}${e.tagName === 'SELECT' ? ' ▾' : ''}〕${e.disabled || e.readOnly ? '（不能改）' : ''}`,
      e,
    ]);
    for (const l of e.labels || []) if (labelText(l) === name) done.add(l);
  }
  for (const e of document.querySelectorAll(CLICK)) {
    if (inside(e, done) || e.tagName === 'LABEL') continue;
    const v = spotOf(e);
    if (!v || v.covered) continue;
    done.add(e);
    const name = clickName(e) || `没有字的图标#${++icons}`;
    items.push([
      v,
      `[${name.slice(0, 80)}]${e.disabled || e.getAttribute('aria-disabled') === 'true' ? '（按不了）' : ''}${e.getAttribute('aria-current') || e.getAttribute('aria-selected') === 'true' ? '（现在这里）' : ''}`,
      e,
    ]);
  }
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const text = clean(node.textContent);
    if (!text || inside(node.parentElement, done) || /^(SCRIPT|STYLE|NOSCRIPT|OPTION|TITLE)$/.test(node.parentElement.tagName)) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const r = [...range.getClientRects()].find(
      (r) => r.bottom > 2 && r.top < innerHeight - 2 && r.right > 2 && r.left < innerWidth - 2 && r.width > 1,
    );
    if (!r || !visible(node.parentElement)) continue;
    const hit = document.elementFromPoint(
      Math.min(innerWidth - 1, Math.max(0, (r.left + r.right) / 2)),
      Math.min(innerHeight - 1, Math.max(0, (r.top + r.bottom) / 2)),
    );
    if (hit && !node.parentElement.contains(hit) && !hit.contains(node.parentElement)) continue; // 被盖住
    items.push([
      { left: r.left, top: r.top, right: r.right, bottom: r.bottom, y: (r.top + r.bottom) / 2 },
      text.slice(0, 200),
      node.parentElement,
    ]);
  }
  // 按看的顺序排：差不多高的放一行，从左到右
  const inRows = (list) => {
    const rows = [];
    for (const item of list.sort((a, b) => a[0].y - b[0].y)) {
      const row = rows.at(-1);
      if (row && Math.abs(row[0][0].y - item[0].y) < 9) row.push(item);
      else rows.push([item]);
    }
    return rows.map((row) => row.sort((a, b) => a[0].left - b[0].left).map((i) => i[1]));
  };
  // 菜单单独一行，不然电脑画面上左边的菜单会和正文混在一起
  const inMenu = (item) => item[2].closest('nav, [role=navigation], aside:has(nav), body > header, div > header:has(nav), .sidebar');
  const menu = inRows(items.filter(inMenu)).flat();
  const lines = inRows(items.filter((item) => !inMenu(item))).map((row) => `  ${row.join('　')}`);
  if (menu.length) lines.unshift(`  菜单：${menu.join('　')}`);
  const page = document.scrollingElement;
  const screens = Math.max(1, Math.ceil((page.scrollHeight - 8) / innerHeight));
  const at = page.scrollTop + innerHeight >= page.scrollHeight - 8 ? screens : 1 + Math.round(page.scrollTop / innerHeight);
  // 有没有换画面：看网址，和最前面那个窗口的标题
  const headings = [
    ...document.querySelectorAll('[role=dialog] h1, [role=dialog] h2, dialog[open] h1, dialog[open] h2, main h1, main h2, h1, h2'),
  ];
  const heading = clean(headings.find((h) => h.offsetParent || h.closest('dialog[open], [role=dialog]')?.offsetHeight)?.innerText);
  return {
    title: heading || document.title || location.pathname,
    id: `${location.href}|${heading}`,
    lines: lines.slice(0, 160),
    at,
    screens,
  };
}

function findVisibleBody({ wanted, kind }) {
  const { clean, spotOf, FIELD, CLICK, fieldName, clickName } = eyesTools();
  const flat = (s) => clean(s).normalize('NFKC').toLowerCase();
  const m = /^(.*?)(?:#(\d+))?$/s.exec(wanted ?? '');
  const text = flat(m[1]);
  const index = m[2] ? +m[2] : 0;
  const wantsField = kind !== 'click';
  const all = [
    ...document.querySelectorAll(
      wantsField ? (kind === 'select' ? 'select' : kind === 'file' ? 'input[type=file]' : FIELD) : `${CLICK}, ${FIELD}`,
    ),
  ];
  const seen = [];
  for (const e of all) {
    // 藏起来的上传格子，看得见的是它的标签
    const v = spotOf(e) || (e.type === 'file' && e.labels?.[0] && spotOf(e.labels[0]));
    if (v && !v.covered) seen.push({ e, v, name: wantsField || e.matches(FIELD) ? fieldName(e) : clickName(e) });
  }
  if (!wantsField) seen.filter((s) => !s.name && s.e.tagName !== 'LABEL').forEach((s) => (s.name = '没有字的图标'));
  let list;
  if (!text && index && wantsField) {
    const e = [...document.querySelectorAll(FIELD)][index - 1];
    list = seen.filter((s) => s.e === e);
  } else {
    const exact = seen.filter((s) => flat(s.name) === text);
    list = exact.length ? exact : seen.filter((s) => text && flat(s.name).includes(text));
    // 点了标签里的字、按钮里面的字，算同一个
    list = list.filter((s) => !list.some((o) => o !== s && (s.e.contains(o.e) || (s.e.tagName === 'LABEL' && s.e.control === o.e))));
  }
  const names = [...new Set(seen.map((s) => s.name).filter(Boolean))].slice(0, 40).join('、');
  if (!list.length) {
    // 没有做成按钮的字也能点，人就是这样试的
    const plain =
      !wantsField &&
      text &&
      [...document.querySelectorAll('body *')]
        .filter((e) => !e.children.length && flat(e.innerText).includes(text))
        .map((e) => ({ e, v: spotOf(e), name: clean(e.innerText) }))
        .find((s) => s.v && !s.v.covered);
    if (plain) list = [plain];
    else
      return {
        error: `画面上找不到「${wanted}」。现在看得见、${wantsField ? '能填的有' : '能点的有'}：${names || '没有'}。下面可能还有，先 scroll down`,
      };
  }
  // 去的是同一个地方，点哪个都一样
  if (list.length > 1 && !index && list[0].e.href && list.every((s) => s.e.href === list[0].e.href)) list = [list[0]];
  if (list.length > 1 && !index)
    return {
      error: `「${wanted}」有 ${list.length} 个，写清是第几个，例如「${m[1]}#1」：${list.map((s, i) => `#${i + 1} ${near(s.e)}`).join('；')}`,
    };
  const chosen = list[index && text ? index - 1 : 0];
  if (!chosen) return { error: `「${m[1]}」只有 ${list.length} 个` };
  const mark = String(Math.random()).slice(2);
  chosen.e.setAttribute('data-eyes', mark);
  return { x: chosen.v.x, y: chosen.v.y, name: chosen.name.slice(0, 60) || `#${index}`, mark };

  function near(e) {
    const row = e.closest('tr, li, article, section, form, [role=row]');
    const y = e.getBoundingClientRect().top / innerHeight;
    return clean(row?.innerText || '').slice(0, 40) || (y < 0.33 ? '在画面上方' : y < 0.66 ? '在画面中间' : '在画面下方');
  }
}

// evaluate 只会带一个函数过去，把共用的部分一起装进去
const seePage = new Function(`${eyesTools}; ${seePageBody}; return seePageBody();`);
const findVisible = new Function('args', `${eyesTools}; ${findVisibleBody}; return findVisibleBody(args);`);
