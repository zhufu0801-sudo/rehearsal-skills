#!/usr/bin/env node
// 上线前把网页逐页查一遍：排版、露出来的字、每个人都用得了、速度、搜得到和转发。
//
//   node page-check.cjs <网址> <输出文件夹> [页面,页面…] [选项]
//
//   页面写 /path 或 #hash；不写就从导航里的链接找，最多 12 页
//   --widths=390,600,768,1024,1280   查哪几种宽度
//   --state=登录状态.json            Playwright 的 storageState，查要登录的页面
//   --no-speed                       不测速度（最费时间的一步）
//   --internal                       公司内部用的，不查搜索和转发
//
// 只看不改，不会点按钮，也不会提交表单。结果印在屏幕上，另存 report.json、截图和拼好的总图。
'use strict';
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { launch } = require('./browser.cjs');
const probes = require('./probes.cjs');

const flags = Object.fromEntries(
  process.argv
    .slice(2)
    .filter((a) => a.startsWith('--'))
    .map((a) => {
      const [k, ...v] = a.slice(2).split('=');
      return [k, v.join('=') || true];
    }),
);
const [base, out, list] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
if (!base || !out) {
  console.error('用法：node page-check.cjs <网址> <输出文件夹> [页面,页面…] [--widths=…] [--state=…] [--no-speed] [--internal]');
  process.exit(2);
}
const WIDTHS = String(flags.widths || '390,600,768,1024,1280')
  .split(',')
  .map(Number);
const PHONE = Math.min(...WIDTHS),
  DESK = Math.max(...WIDTHS);
const local = /^(localhost|127\.|\[::1\]|192\.168\.|10\.)/.test(new URL(base).hostname);

// 每种毛病：[轻重, 归哪类, 怎么说, 怎么改]。1 必须修，2 建议修，3 知道就行
const KINDS = {
  'not-open': [1, '打不开', '页面打不开', ''],
  'http-error': [1, '打不开', '文件或接口出错', '补上文件，或改掉地址'],
  'script-error': [1, '打不开', '脚本报错', ''],
  'broken-link': [1, '打不开', '链接点了打不开', '改成对的地址，或先拿掉'],
  'dead-form': [1, '打不开', '表单填了也送不出去', '接上收的地方；还没有就先放邮箱地址'],
  'dead-button': [1, '打不开', '按钮按了没有反应', '接上要做的事，或先拿掉'],
  'field-not-sent': [1, '打不开', '格子没有 name，填了也不会一起送出去', '给每一格写 name'],
  'dead-link': [2, '打不开', '链接哪里也不去', '写上地址，或改成普通的字'],
  'console-error': [2, '打不开', '控制台报错', ''],
  secret: [1, '安全', '网页文件里有像密钥的东西', '拿掉，去对应网站作废，改成由服务器去调用'],
  overflow: [1, '排版', '整页可以左右拖动', '找到最宽的那个，改成会换行或会缩小'],
  'menu-outside': [1, '排版', '菜单跑到画面外', '窄画面收成一个按钮，或让菜单换行'],
  squeezed: [1, '排版', '字被挤成好几行', '加宽这一格，或让它不换行'],
  'side-scroll': [3, '排版', '有一块要横着滑', '是表格就让人看得出还能滑；不是故意的就改'],
  'code-leak': [1, '文字', '露出程序里的字', ''],
  placeholder: [1, '文字', '占位的字没换掉', ''],
  'chinese-in-japanese': [1, '文字', '日语页面里混进中文的字', '换成日语的写法；中国公司名不用改'],
  'local-address': [1, '文字', '链接指向自己的电脑', '换成正式地址或相对路径'],
  'field-no-name': [1, '每个人都用得了', '输入框没有名字', '加 <label>，只有占位字的，一打字就看不到了'],
  'no-name': [1, '每个人都用得了', '按钮或链接没有名字', '只有图标的加 aria-label'],
  'low-contrast': [1, '每个人都用得了', '字的颜色太淡', '字加深，或底色加深'],
  'weak-contrast': [2, '每个人都用得了', '字的颜色稍微淡了一点', '再深一点就够'],
  'mouse-only': [1, '每个人都用得了', '只有鼠标点得到，键盘到不了', '改成 <button> 或 <a href>'],
  'focus-trap': [1, '每个人都用得了', '按 Tab 键出不来', ''],
  'focus-hidden': [2, '每个人都用得了', '按 Tab 键走到的地方被盖住', '给它加 scroll-margin，让开固定的横条'],
  'focus-invisible': [2, '每个人都用得了', '按 Tab 键时看不出走到哪', '加 :focus-visible 的外框'],
  'no-zoom': [1, '每个人都用得了', '手机上不让放大', '去掉 user-scalable=no 和 maximum-scale'],
  'no-viewport': [
    1,
    '每个人都用得了',
    '没有写 viewport，手机上字会很小',
    '加 <meta name="viewport" content="width=device-width, initial-scale=1">',
  ],
  'no-lang': [2, '每个人都用得了', '没写页面是什么语言', '在 <html> 加 lang，读屏软件和翻译靠它'],
  'img-no-alt': [2, '每个人都用得了', '图片没有说明', '加 alt；只是装饰的写 alt=""'],
  'small-target': [2, '每个人都用得了', '手机上按钮太小又挤在一起', '至少 24×24，常按的做到 44×44'],
  'field-small-font': [2, '每个人都用得了', '输入框的字小于 16px，iPhone 一点就放大画面', '手机上改成 16px'],
  motion: [2, '每个人都用得了', '系统设了减少动态效果，动画还在动', '用 prefers-reduced-motion 停掉'],
  'no-h1': [2, '每个人都用得了', '没有大标题（h1）', ''],
  'heading-skip': [3, '每个人都用得了', '标题跳级', ''],
  'text-on-picture': [3, '每个人都用得了', '有字压在图片或渐变上，颜色够不够要自己看截图', ''],
  slow: [2, '速度', '主要内容出来得慢', ''],
  'very-slow': [1, '速度', '主要内容出来得非常慢', ''],
  unfinished: [1, '速度', '手机慢网下，半分钟还没下完', '看是哪个文件，压小或去掉'],
  jumpy: [2, '速度', '画面会跳', '给图片、广告、晚到的内容先留好位置'],
  busy: [2, '速度', '开头一段时间点了没反应', '把脚本拆小，不急的晚点跑'],
  heavy: [2, '速度', '页面太重', ''],
  'not-compressed': [2, '速度', '文字类文件没有压缩', '服务器打开 gzip 或 br'],
  'big-image': [2, '速度', '图片比画面上大很多', '按显示的大小出图，用 WebP 或 AVIF'],
  'big-font': [2, '速度', '字体文件很大', '只留用到的字（子集），或用系统字体'],
  'lcp-lazy': [2, '速度', '第一眼的大图写了 loading="lazy"', '去掉，改成 fetchpriority="high"'],
  'no-title': [1, '搜得到、好转发', '网页标题没写', ''],
  'same-title': [2, '搜得到、好转发', '好几页的标题一样', '每页写自己的'],
  'no-description': [2, '搜得到、好转发', '没有一句话介绍（description）', ''],
  'no-share-card': [2, '搜得到、好转发', '转发时没有图和标题', '加 og:title、og:image（1200×630，写完整网址）'],
  'share-image-relative': [2, '搜得到、好转发', '转发用的图写的不是完整网址，对方看不到', '写成 https:// 开头'],
  'share-image-broken': [1, '搜得到、好转发', '转发用的图打不开', ''],
  'no-icon': [3, '搜得到、好转发', '没有标签页小图标', ''],
  'canonical-elsewhere': [1, '搜得到、好转发', 'canonical 指到别的网站', ''],
  noindex: [3, '搜得到、好转发', '写了不让搜索引擎收录', '确认是故意的'],
  'robots-block': [2, '搜得到、好转发', 'robots.txt 不让搜索引擎进来', '确认是故意的'],
  'bad-json-ld': [2, '搜得到、好转发', '结构化数据写坏了', ''],
  'no-header': [3, '安全', '网站没有送这些保护用的设定', '在服务器上加'],
  outside: [3, '安全', '会连到这些外面的网站', '断网或公司网络挡住时会缺；不想依赖就把文件放到自己这里'],
};
const ORDER = ['打不开', '安全', '排版', '文字', '每个人都用得了', '速度', '搜得到、好转发'];
const issues = [];
const report = (code, page, where, at = '', more = '') => issues.push({ code, page, where, at, more });
const outside = new Set(); // 网页会连到的外面的网站
const links = new Map(); // 自己网站里的链接 → 在哪一页看到的

const contextOptions = (extra) => ({
  locale: 'ja-JP',
  timezoneId: 'Asia/Tokyo',
  ...(flags.state && { storageState: flags.state }),
  ...extra,
});
const go = async (page, url) => {
  await page.goto(url, { waitUntil: 'load', timeout: 45000 });
  await page.waitForTimeout(1200);
};
const fileName = (page) => page.replace(/[^\w-]+/g, '_').replace(/^_+|_+$/g, '') || 'top';
const KEYS =
  /sk-(?:ant-|proj-)?[A-Za-z0-9_-]{24,}|AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{36}|xox[baprs]-[A-Za-z0-9-]{12,}|-----BEGIN (?:\w+ )?PRIVATE KEY-----/;

async function findPages(browser) {
  if (list) return list.split(',').filter(Boolean);
  const page = await browser.newPage(contextOptions({ viewport: { width: DESK, height: 900 } }));
  await go(page, base);
  const links = (scope) =>
    page.$$eval(
      scope,
      (all, origin) => [
        ...new Set(
          all
            .filter((a) => a.origin === origin && !/\.(pdf|zip|png|jpe?g|mp4)$/i.test(a.pathname))
            .map((a) => a.pathname + a.search + (/^#\/?\w/.test(a.hash) && !document.getElementById(a.hash.slice(1)) ? a.hash : '')),
        ),
      ],
      new URL(base).origin,
    );
  let pages = await links('nav a[href], aside a[href], header a[href]');
  if (pages.length < 2) pages = await links('a[href]');
  await page.close();
  const start = new URL(base);
  return [...new Set([start.pathname + start.search + start.hash, ...pages])].slice(0, 12);
}

// 排版、文字、无障碍：每种宽度各开一个窗口，同时进行
async function look(browser, pages, width, dark) {
  const context = await browser.newContext(
    contextOptions({ viewport: { width, height: 900 }, ...(dark && { colorScheme: 'dark', reducedMotion: 'reduce' }) }),
  );
  const where = dark ? '深色' : `${width}px`;
  const shared = [];
  for (const name of pages) {
    const page = await context.newPage();
    if (!dark) {
      page.on('request', (r) => {
        const host = new URL(r.url()).hostname;
        if (/^https?:/.test(r.url()) && host !== new URL(base).hostname) outside.add(host);
      });
      page.on('pageerror', (e) => report('script-error', name, where, e.message.split('\n')[0]));
      page.on(
        'console',
        (m) =>
          m.type() === 'error' &&
          !/favicon|Failed to load resource/.test(m.text() + m.location().url) &&
          report('console-error', name, where, m.text().slice(0, 140)),
      );
      page.on('response', async (r) => {
        if (r.status() >= 400 && !/favicon/.test(r.url())) report('http-error', name, where, `${r.status()} ${r.url().slice(0, 100)}`);
        if (width !== DESK || !/script|document|fetch|xhr/.test(r.request().resourceType())) return;
        const key = KEYS.exec(await r.text().catch(() => ''));
        if (key) report('secret', name, where, `${key[0].slice(0, 7)}… 在 ${new URL(r.url()).pathname}`);
      });
    }
    try {
      await go(page, new URL(name, base).href);
      await page.evaluate(probes.helpers);
      if (dark) {
        const changed = await page.evaluate(
          () =>
            getComputedStyle(document.documentElement).colorScheme.includes('dark') ||
            [...document.styleSheets].some((s) => {
              try {
                return [...s.cssRules].some((r) => /prefers-color-scheme:\s*dark/.test(r.conditionText || r.media?.mediaText || ''));
              } catch {
                return false;
              }
            }),
        );
        for (const x of await page.evaluate(probes.access, true))
          if ((changed && /contrast/.test(x.code)) || x.code === 'motion') report(x.code, name, where, x.at, x.more);
      } else {
        for (const x of await page.evaluate(probes.layout)) report(x.code, name, where, x.at, x.more);
        for (const x of await page.evaluate(probes.words)) report(x.code, name, where, x.at, x.more);
        if (width === PHONE || width === DESK)
          for (const x of await page.evaluate(probes.access, width === PHONE)) report(x.code, name, where, x.at, x.more);
        const height = await page.evaluate(() => document.documentElement.scrollHeight);
        await page.screenshot({
          path: path.join(out, `${width}-${fileName(name)}.png`),
          fullPage: true,
          clip: { x: 0, y: 0, width, height: Math.min(height, 2400) },
        });
        if (width === DESK) {
          shared.push({ name, ...(await page.evaluate(probes.share)) });
          for (const x of await deadControls(context, page)) report(x.code, name, '', x.at, x.more);
          for (const url of await page.$$eval('a[href]', (all) => all.map((a) => a.href.split('#')[0])))
            if (url.startsWith(new URL(base).origin + '/') && !links.has(url)) links.set(url, name);
          await keyboard(page, name);
        }
      }
    } catch (e) {
      report('not-open', name, where, e.message.split('\n')[0].slice(0, 120));
    }
    await page.close();
  }
  if (width === DESK && !dark) await followLinks(context);
  await context.close();
  return shared;
}

// 自己网站里的链接都打开看看，带着同样的登录状态。退出、删除之类的不碰，要登录的也不算坏
async function followLinks(context) {
  const queue = [...links].filter(([url]) => !/log-?out|sign-?out|delete|remove|unsubscribe|cancel/i.test(url)).slice(0, 150);
  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const [url, page] = next;
      const r = await context.request.get(url, { failOnStatusCode: false, timeout: 15000 }).catch(() => null);
      if (r && (r.status() < 400 || /^(401|403|429)$/.test(r.status()))) continue;
      report('broken-link', page, '', decodeURI(url.slice(new URL(base).origin.length)), r ? String(r.status()) : '没有回应');
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
}

// 有没有人在听点击和提交，网页自己查不到，要问浏览器
async function deadControls(context, page) {
  const cdp = await context.newCDPSession(page);
  const heard = [];
  for (const expression of ['window', 'document']) {
    const { result } = await cdp.send('Runtime.evaluate', { expression });
    const { listeners } = await cdp.send('DOMDebugger.getEventListeners', { objectId: result.objectId, depth: -1, pierce: true });
    for (const l of listeners) {
      if (!/^(click|submit|mousedown|mouseup|pointerdown|pointerup|touchstart|touchend)$/.test(l.type)) continue;
      if (expression === 'window') heard.push({ objectId: result.objectId });
      else heard.push({ objectId: (await cdp.send('DOM.resolveNode', { backendNodeId: l.backendNodeId })).object.objectId });
    }
  }
  const { result } = await cdp.send('Runtime.evaluate', { expression: 'window' });
  const answer = await cdp.send('Runtime.callFunctionOn', {
    objectId: result.objectId,
    functionDeclaration: `function (...heard) { return (${probes.dead})(heard); }`,
    arguments: heard,
    returnByValue: true,
  });
  await cdp.detach();
  if (answer.exceptionDetails) throw new Error(answer.exceptionDetails.exception?.description || '查按钮时出错');
  return answer.result.value;
}

// 只用 Tab 键走一遍
async function keyboard(page, name) {
  await page.addStyleTag({ content: '*{transition:none!important;scroll-behavior:auto!important}' });
  await page.evaluate(() => {
    const read = (el) =>
      [el, el.parentElement]
        .filter(Boolean)
        .map((e) => {
          const s = getComputedStyle(e),
            b = getComputedStyle(e, '::before'),
            a = getComputedStyle(e, '::after');
          return [
            s.outlineStyle === 'none' ? '' : s.outline,
            s.boxShadow,
            s.border,
            s.backgroundColor,
            s.color,
            s.textDecorationLine,
            b.outline + b.border + b.opacity,
            a.outline + a.border + a.opacity,
          ].join('|');
        })
        .join('||');
    const before = new WeakMap();
    for (const el of document.querySelectorAll('a[href], button, input, select, textarea, summary, [tabindex]')) before.set(el, read(el));
    window.__focus = () => {
      const el = document.activeElement;
      if (!el || el === document.body || el === document.documentElement) return null;
      const box = el.getBoundingClientRect();
      const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      return {
        at: window.__pc.label(el),
        iframe: el.tagName === 'IFRAME',
        shown: !before.has(el) || before.get(el) !== read(el),
        small: box.width < 3 || box.height < 3,
        cover:
          top && top !== el && !el.contains(top) && !top.contains(el) && !top.closest('label')?.contains(el) ? window.__pc.label(top) : '',
      };
    };
  });
  await page.evaluate(() => {
    scrollTo(0, 0);
    document.activeElement?.blur?.();
  });
  // 日期框里按 Tab 会先走年、月、日，所以连着八次没动才算出不来
  let last = '',
    same = 0;
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press('Tab');
    const now = await page.evaluate(() => {
      const f = window.__focus();
      if (f) {
        f.id = [...document.querySelectorAll('*')].indexOf(document.activeElement);
      }
      return f;
    });
    if (!now || now.iframe) break;
    same = now.id === last ? same + 1 : 0;
    last = now.id;
    if (same >= 8) {
      report('focus-trap', name, '键盘', now.at);
      break;
    }
    if (same) continue;
    if (!now.shown && !now.small) report('focus-invisible', name, '键盘', now.at);
    if (now.cover && !now.small) report('focus-hidden', name, '键盘', now.at, `被 ${now.cover} 盖住`);
  }
}

// 手机、慢 4G、处理器慢 4 倍、什么都没存过：和 Lighthouse 的手机条件一样
async function speed(browser, name) {
  const context = await browser.newContext(
    contextOptions({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }),
  );
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 150,
    downloadThroughput: 1.6 * 131072,
    uploadThroughput: 0.75 * 131072,
  });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const files = new Map();
  const waiting = new Map(); // 已经开始、还没下完的
  cdp.on('Network.requestWillBeSent', (e) => /^https?:/.test(e.request.url) && waiting.set(e.requestId, e.request.url));
  cdp.on('Network.loadingFailed', (e) => waiting.delete(e.requestId));
  const header = (e, key) => Object.entries(e.response.headers).find(([k]) => k.toLowerCase() === key)?.[1] || '';
  cdp.on('Network.responseReceived', (e) =>
    files.set(e.requestId, {
      url: e.response.url,
      type: e.type,
      mime: e.response.mimeType,
      encoding: header(e, 'content-encoding'),
      size: +header(e, 'content-length') || 0,
    }),
  );
  cdp.on('Network.loadingFinished', (e) => {
    waiting.delete(e.requestId);
    const f = files.get(e.requestId);
    if (f) f.size = e.encodedDataLength;
  });
  await page.addInitScript(probes.watchSpeed);
  let late = false;
  await page.goto(new URL(name, base).href, { waitUntil: 'load', timeout: 30000 }).catch(() => {
    late = true;
  });
  const unfinished = [...waiting.values()];
  await page.waitForTimeout(2500);
  const result = await page.evaluate(() => window.__speed).catch(() => null);
  const images = await page.evaluate(probes.bigImages).catch(() => []);
  await context.close();
  const all = [...files.values()].filter((f) => /^https?:/.test(f.url));
  return (
    result && {
      ...result,
      late,
      waiting: unfinished,
      images: images.map((i) => ({ ...i, size: all.find((f) => f.url === i.url)?.size || 0 })),
      files: all,
      total: all.reduce((n, f) => n + f.size, 0),
    }
  );
}
async function measure(browser, name) {
  const runs = [await speed(browser, name)].filter(Boolean);
  if (!runs.length) return null;
  // 第一次就明显很快的不再测；靠近或超过标准的测三次取中间，免得被一次偶然的慢骗了
  if (!runs[0].late && (runs[0].lcp > 2000 || runs[0].blocked > 150 || runs[0].cls > 0.08))
    for (let i = 0; i < 2; i++) {
      const r = await speed(browser, name);
      if (r) runs.push(r);
    }
  const middle = (key) => runs.map((r) => r[key]).sort((a, b) => a - b)[Math.floor(runs.length / 2)];
  const s = { ...runs[0], lcp: middle('lcp'), cls: middle('cls'), blocked: middle('blocked'), runs: runs.length };
  const where = '手机慢网',
    kb = (n) => (n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.round(n / 1024) + ' KB');
  const short = (u) => decodeURIComponent(new URL(u).pathname.split('/').pop() || '/').slice(0, 40);
  if (s.lcp > 2500)
    report(s.lcp > 4000 ? 'very-slow' : 'slow', name, where, s.lcpAt, `${(s.lcp / 1000).toFixed(1)} 秒，好的标准是 2.5 秒以内`);
  if (s.late) report('unfinished', name, where, s.waiting.map(short).slice(0, 4).join('、'));
  if (s.lcpLazy) report('lcp-lazy', name, where, s.lcpAt);
  if (s.cls > 0.1) report('jumpy', name, where, [...new Set(s.moved)].slice(0, 3).join(' '), `${s.cls.toFixed(2)}，好的标准是 0.1 以内`);
  if (s.blocked > 200) report('busy', name, where, '', `共 ${Math.round(s.blocked)} 毫秒，好的标准是 200 以内`);
  if (s.total > 1.5 * 1048576)
    report(
      'heavy',
      name,
      where,
      s.files
        .slice()
        .sort((a, b) => b.size - a.size)
        .slice(0, 4)
        .map((f) => `${short(f.url)} ${kb(f.size)}`)
        .join('、'),
      `共 ${kb(s.total)}`,
    );
  const plain = s.files.filter((f) => /javascript|css|html|json|svg/.test(f.mime) && !f.encoding && f.size > 20480);
  if (plain.length)
    report(
      'not-compressed',
      name,
      where,
      plain
        .slice(0, 4)
        .map((f) => `${short(f.url)} ${kb(f.size)}`)
        .join('、'),
      local ? '本机的程序常常不压缩，看正式网站的' : '',
    );
  for (const i of s.images.filter((i) => i.size > 80 * 1024))
    report('big-image', name, where, short(i.url), `图宽 ${i.natural}，画面上最多用到 ${i.need}，${kb(i.size)}`);
  const fonts = s.files.filter((f) => f.type === 'Font'),
    fontSize = fonts.reduce((n, f) => n + f.size, 0);
  if (fontSize > 500 * 1024)
    report(
      'big-font',
      name,
      where,
      fonts
        .map((f) => `${short(f.url)} ${kb(f.size)}`)
        .slice(0, 3)
        .join('、'),
      `共 ${kb(fontSize)}`,
    );
  return {
    page: name,
    lcp: Math.round(s.lcp),
    lcpAt: s.lcpAt,
    cls: +s.cls.toFixed(3),
    blocked: Math.round(s.blocked),
    total: s.total,
    runs: s.runs,
  };
}

async function site(browser, shared) {
  const context = await browser.newContext(contextOptions({}));
  const get = (url) => context.request.get(url, { failOnStatusCode: false, timeout: 15000 }).catch(() => null);
  const main = await get(base);
  if (!local && base.startsWith('https:') && main) {
    const have = main.headers(),
      missing = [];
    if (!have['strict-transport-security']) missing.push('HSTS');
    if (!have['x-content-type-options']) missing.push('nosniff');
    if (!have['content-security-policy']) missing.push('CSP');
    if (missing.length) report('no-header', '整个网站', '', missing.join('、'));
  }
  if (outside.size) report('outside', '整个网站', '', [...outside].slice(0, 12).join('、'));
  if (!flags.internal) {
    for (const s of shared) for (const x of s.found) report(x.code, s.name, '', x.at, x.more);
    const byTitle = Map.groupBy ? Map.groupBy(shared, (s) => s.title) : new Map();
    for (const [title, group] of byTitle)
      if (title && new Set(group.map((s) => new URL(s.name, base).pathname)).size > 1)
        report('same-title', group.map((s) => s.name).join(' '), '', `「${title}」`);
    for (const url of new Set(shared.map((s) => s.image).filter((u) => /^https?:/.test(u)))) {
      const r = await get(url);
      if (!r || r.status() >= 400) report('share-image-broken', '整个网站', '', url.slice(0, 80));
    }
    if (shared.length && !shared[0].icon) {
      const r = await get(new URL('/favicon.ico', base).href);
      if (!r || r.status() >= 400) report('no-icon', '整个网站', '');
    }
    const robots = await get(new URL('/robots.txt', base).href);
    if (
      robots?.ok() &&
      /user-agent:\s*\*\s*(?:\r?\n(?!\s*user-agent)[^\n]*)*?\r?\n?\s*disallow:\s*\/\s*(?:\r?\n|$)/i.test(await robots.text())
    )
      report('robots-block', '整个网站', '', 'Disallow: /');
  }
  await context.close();
}

async function sheets(browser, pages) {
  const made = [];
  for (const width of [PHONE, WIDTHS.find((w) => w >= 700 && w < 1000), DESK].filter((w, i, all) => w && all.indexOf(w) === i)) {
    const shots = pages
      .map((name) => ({ name, file: path.join(out, `${width}-${fileName(name)}.png`) }))
      .filter((s) => fs.existsSync(s.file));
    if (!shots.length) continue;
    const show = width < 500 ? 260 : width < 1000 ? 380 : 560;
    const file = path.join(out, 'sheet.html');
    fs.writeFileSync(
      file,
      `<meta charset="utf-8"><style>body{margin:16px;background:#d8dcdf;font:14px sans-serif;display:flex;flex-wrap:wrap;gap:16px;align-items:flex-start}figure{margin:0;width:${show}px}figcaption{padding:4px 0}img{width:100%;display:block;background:#fff}</style>${shots.map((s) => `<figure><figcaption>${width}　${s.name.replace(/[<&]/g, '')}</figcaption><img src="${pathToFileURL(path.resolve(s.file)).href}"></figure>`).join('')}`,
    );
    const page = await browser.newPage({ viewport: { width: Math.min(1700, (show + 16) * Math.min(shots.length, 6) + 40), height: 800 } });
    await page.goto(pathToFileURL(path.resolve(file)).href);
    await page.screenshot({ path: path.join(out, `sheet-${width}.jpg`), type: 'jpeg', quality: 80, fullPage: true });
    await page.close();
    fs.rmSync(file);
    made.push(`sheet-${width}.jpg`);
  }
  return made;
}

function print(pages, speeds, made) {
  const groups = new Map();
  for (const x of issues) {
    if (!groups.has(x.code)) groups.set(x.code, new Map());
    const byAt = groups.get(x.code),
      key = x.at + '\u0000' + x.more;
    if (!byAt.has(key)) byAt.set(key, { ...x, places: new Map() });
    const p = byAt.get(key).places;
    if (!p.has(x.page)) p.set(x.page, new Set());
    if (x.where) p.get(x.page).add(x.where);
  }
  console.log(`查了 ${pages.length} 页、${WIDTHS.length} 种宽度：${pages.join('  ')}`);
  if (speeds.length)
    console.log(
      '手机慢网下的速度：' +
        speeds.map((s) => `${s.page} 主要内容 ${(s.lcp / 1000).toFixed(1)} 秒、跳动 ${s.cls}、${Math.round(s.total / 1024)} KB`).join('；'),
    );
  for (const [level, title] of [
    [1, '必须修'],
    [2, '建议修'],
    [3, '知道就行'],
  ]) {
    const codes = [...groups.keys()]
      .filter((c) => KINDS[c][0] === level)
      .sort((a, b) => ORDER.indexOf(KINDS[a][1]) - ORDER.indexOf(KINDS[b][1]));
    if (!codes.length) continue;
    console.log(`\n■ ${title}（${codes.length} 种）`);
    for (const code of codes) {
      const [, group, say, fix] = KINDS[code],
        all = [...groups.get(code).values()];
      console.log(`・[${group}] ${say}${all.length > 1 ? `，${all.length} 处` : ''}${fix ? `  → ${fix}` : ''}`);
      for (const x of all.slice(0, 5)) {
        const places = [...x.places].map(
          ([p, w]) => `${p}${w.size ? ' ' + [...w].sort((a, b) => parseInt(a) - parseInt(b)).join('/') : ''}`,
        );
        console.log(
          `    ${[x.at, x.more].filter(Boolean).join('，')}  ← ${places.slice(0, 3).join('；')}${places.length > 3 ? ` 等 ${places.length} 页` : ''}`,
        );
      }
      if (all.length > 5) console.log(`    还有 ${all.length - 5} 处，见 report.json`);
    }
  }
  if (!issues.length) console.log('\n没有查到问题。');
  console.log(`\n接着自己看：${made.join('、')}（在 ${path.resolve(out)}）。好不好看、字有没有叠在一起、图对不对，程序看不出来。`);
}

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const browser = await launch();
  try {
    const pages = await findPages(browser);
    const results = await Promise.all([...WIDTHS.map((w) => look(browser, pages, w)), look(browser, pages, PHONE, true)]);
    const speeds = [];
    if (!flags['no-speed']) {
      const seen = new Set();
      for (const name of pages) {
        const url = new URL(name, base);
        if (seen.has(url.pathname + url.search) || seen.size >= 5) continue;
        seen.add(url.pathname + url.search);
        const s = await measure(browser, name);
        if (s) speeds.push(s);
      }
    }
    await site(browser, results.flat());
    const made = await sheets(browser, pages);
    fs.writeFileSync(
      path.join(out, 'report.json'),
      JSON.stringify(
        {
          base,
          date: new Date().toISOString(),
          pages,
          speeds,
          issues: issues.map((x) => ({
            level: KINDS[x.code][0],
            group: KINDS[x.code][1],
            say: KINDS[x.code][2],
            fix: KINDS[x.code][3],
            ...x,
          })),
        },
        null,
        1,
      ),
    );
    print(pages, speeds, made);
    process.exitCode = issues.some((x) => KINDS[x.code][0] === 1) ? 1 : 0;
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 2;
});
