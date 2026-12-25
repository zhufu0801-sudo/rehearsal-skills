// 演示彩排：在副本上把演示流程真的点一遍，核对每一步该出现的字，截图，并做成断网也能讲的 PDF。
//
//   node rehearse.cjs <步骤.cjs> <输出文件夹> [选项]
//
//   --day 2027-01-29   再走一遍，时钟拨到上台那天，列出两天不一样的字（--at 10:00 是那天几点）
//   --short            只走没标 skip 的步骤，看时间不够时的短版接不接得上
//   --again            走完不清数据再走一遍，看能不能连着演示两次
//   --offline          真的挡住外面的网站，看断网时缺什么
//
// 后三种的结果放在输出文件夹里各自的小文件夹，不盖掉完整的那份。
// 步骤文件写要开哪些程序、每一步点什么、该看到什么，写法见 assets/example/steps.cjs。
// 程序的数据放临时文件夹，走完就删；只关自己开的程序。有一步不对，退出码是 1。
'use strict';
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { pathToFileURL } = require('url');
const { launch } = require('./browser.cjs');

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i < 0 ? fallback : args.splice(i, 2)[1];
};
const flag = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args.splice(i, 1).length > 0;
};
const day = option('day');
const hour = option('at', '10:00');
const [short, again, offline] = ['short', 'again', 'offline'].map(flag);
const [stepsFile, folder] = args;
if (!stepsFile || !folder || (day && !/^\d{4}-\d\d-\d\d$/.test(day))) {
  console.error(
    fs
      .readFileSync(__filename, 'utf8')
      .split('\n')
      .slice(0, 10)
      .join('\n')
      .replace(/^\/\/ ?/gm, ''),
  );
  process.exit(2);
}
const out = path.join(folder, [short && 'short', again && 'again', offline && 'offline'].filter(Boolean).join('-'));
const plan = require(path.resolve(stepsFile));
const planFolder = path.dirname(path.resolve(stepsFile));
const lang = plan.lang || 'ja-JP';
const zone = plan.timezone || 'Asia/Tokyo';
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'rehearse-'));
const started = [];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- 把「现在」挪到那一天：网页和 Node 程序用同一段 ----

const clockCode = (offset) => `(() => {
  const Real = Date, offset = ${offset};
  if (!offset) return;
  const Shifted = function (...a) {
    if (!new.target) return new Real(Real.now() + offset).toString();
    return a.length ? new Real(...a) : new Real(Real.now() + offset);
  };
  Shifted.prototype = Real.prototype;
  Shifted.now = () => Real.now() + offset;
  Shifted.UTC = Real.UTC;
  Shifted.parse = Real.parse;
  globalThis.Date = Shifted;
})();`;

function dayOffset() {
  // 当地时间的那一天那一刻，离现在差多少
  const guess = new Date(`${day}T${hour}:00Z`);
  const shown = new Date(guess.toLocaleString('en-US', { timeZone: zone, hour12: false }).replace(', 24:', ', 00:') + ' UTC');
  return guess.getTime() - (shown - guess) - Date.now();
}

// ---- 开程序 ----

const freePort = () =>
  new Promise((resolve) => {
    const server = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });

// 网址，或者和步骤文件放在一起的网页文件，例如 index.html?lang=ja
function toUrl(text) {
  if (/^[a-z][a-z0-9+.-]+:/i.test(text)) return text;
  const [, file, rest] = text.match(/^([^?#]*)(.*)$/);
  const full = path.resolve(planFolder, file);
  if (!fs.existsSync(full)) throw new Error(`找不到网页文件 ${full}`);
  return pathToFileURL(full).href + rest;
}

async function startApps(run, offset) {
  const apps = {};
  for (const [name, app] of Object.entries(plan.apps)) {
    apps[name] = { port: await freePort(), tmp: path.join(temp, `${run}-${name}`) };
    fs.mkdirSync(apps[name].tmp, { recursive: true });
    apps[name].url = toUrl(String(app.url).replaceAll('{port}', apps[name].port));
  }
  for (const [name, app] of Object.entries(plan.apps)) {
    if (!app.start) continue; // 已经开着的，或者公开的网站
    const fill = (text) =>
      String(text)
        .replaceAll('{port}', apps[name].port)
        .replaceAll('{tmp}', apps[name].tmp)
        .replace(/\{(\w+)\.url\}/g, (_, other) => apps[other].url);
    const clock = path.join(temp, `clock-${run}.cjs`);
    fs.writeFileSync(clock, clockCode(offset));
    const env = { ...process.env, NODE_OPTIONS: `${process.env.NODE_OPTIONS || ''} --require "${clock.replaceAll('\\', '/')}"` };
    for (const [key, value] of Object.entries(app.env || {})) env[key] = fill(value);
    let command = fill(app.start);
    if (offset && !/^(node|npm|npx|pnpm|yarn)\b/.test(command)) {
      const has = spawnSync('faketime', ['--version']).status === 0;
      if (has) command = `faketime -f '+${Math.round(offset / 1000)}s' ${command}`;
      else console.log(`· ${name} 不是 Node 程序，只有浏览器的时钟拨到了那天。装上 faketime 就能一起拨`);
    }
    const child = spawn(command, {
      cwd: path.resolve(planFolder, app.cwd || '.'),
      env,
      shell: true,
      detached: process.platform !== 'win32',
    });
    started.push(child);
    let log = '';
    child.stdout.on('data', (d) => (log += d));
    child.stderr.on('data', (d) => (log += d));
    await waitUntilUp(name, apps[name].url, child, () => log);
  }
  return apps;
}

async function waitUntilUp(name, url, child, log) {
  for (let i = 0; i < 200; i++) {
    if (child.exitCode !== null) break;
    try {
      await fetch(url, { signal: AbortSignal.timeout(2000) });
      return;
    } catch {
      await wait(150);
    }
  }
  throw new Error(`${name} 没有开起来：${log().slice(-600)}`);
}

function stopApps() {
  for (const child of started) {
    try {
      if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f']);
      else process.kill(-child.pid);
    } catch {
      /* 已经关了 */
    }
  }
}

// ---- 走一遍 ----

// 画面上看得见的字，含打开的对话框和提示。下拉里没选的选项、透明的和缩到没有的字不算
const readPage = (page) =>
  page.evaluate(() => {
    const unseen = (e) => {
      const style = getComputedStyle(e);
      const { width, height } = e.getBoundingClientRect();
      return +style.opacity < 0.1 || (style.overflow !== 'visible' && Math.min(width, height) <= 2);
    };
    const read = (root) => {
      if (!root.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return '';
      const copy = root.cloneNode(true);
      const real = [root, ...root.querySelectorAll('*')];
      for (const [i, e] of [copy, ...copy.querySelectorAll('*')].entries()) {
        if (real[i].matches(':popover-open')) e.removeAttribute('popover');
        if (e.matches('option, script, style, svg, noscript') || unseen(real[i])) e.remove();
      }
      copy.style.position = 'fixed';
      document.body.append(copy);
      const text = copy.innerText;
      copy.remove();
      return text;
    };
    const main = document.querySelector('main') || document.body;
    const boxes = 'dialog[open], [role=dialog], [role=alertdialog], [role=alert], [role=status], [popover]:popover-open';
    const others = [...document.querySelectorAll(boxes)].filter((box) => !main.contains(box));
    return [main, ...others].map(read).join('\n');
  });

// 给步骤用的几个动作。要点的东西在画面外时记下来：上台的人得先滚动
function helpers(apps, app, scroll) {
  const { page, url } = app;
  // 弹窗开着时先在弹窗里找，后面同名的按钮点不到
  const find = async (make) => {
    const dialog = page.locator('dialog[open]:visible, [role=dialog]:visible, [role=alertdialog]:visible').last();
    return ((await dialog.count()) && (await make(dialog).count()) ? make(dialog) : make(page)).first();
  };
  const hidden = (target) =>
    target.evaluate(
      (e) =>
        new Promise((done) => {
          new IntersectionObserver(([{ intersectionRect: seen, boundingClientRect: all }], watch) => {
            watch.disconnect();
            const enough = seen.height >= Math.min(all.height, innerHeight) / 2 && seen.width >= Math.min(all.width, innerWidth) / 2;
            done(enough ? '' : all.top < 0 ? '往上滚' : all.left > innerWidth ? '往右滚' : '往下滚');
          }).observe(e);
        }),
    );
  const act = async (text, make, run) => {
    const target = await find(make);
    await target.waitFor().catch(() => {
      throw new Error(`画面上没有「${text}」`);
    });
    const way = await hidden(target);
    if (way) scroll.push([text, way]);
    await run(target);
  };
  const field = (label) => (where) => where.getByLabel(label).or(where.getByPlaceholder(label));
  const tools = {
    page,
    url,
    wait,
    click: (text) =>
      act(
        text,
        (where) =>
          where
            .getByRole('button', { name: text })
            .or(where.getByRole('link', { name: text }))
            .or(where.getByText(text, { exact: true })),
        (target) => target.click(),
      ),
    fill: (label, value) => act(label, field(label), (target) => target.fill(value)),
    choose: (label, option) =>
      act(
        label,
        (where) => where.getByLabel(label),
        (target) => target.selectOption({ label: option }),
      ),
    async show(text) {
      await page.getByText(text).first().waitFor();
      await wait(300); // 画面可能还在重画
      const target = page.getByText(text).first();
      const way = await hidden(target);
      if (way) scroll.push([text, way]);
      await target.evaluate((e) => e.scrollIntoView({ block: 'center' }));
    },
    // 点会开新标签页的链接。写了另一个程序的名字，那个程序以后的步骤就在新开的页里走
    async openTab(text, name) {
      const [next] = await Promise.all([page.context().waitForEvent('page'), tools.click(text)]);
      await next.waitForLoadState();
      if (name) {
        await apps[name].page.close();
        apps[name].page = next;
      }
      return next;
    },
  };
  return tools;
}

async function walk(run, offset, keep) {
  const apps = await startApps(run, offset);
  const browser = await launch();
  const walked = { results: [], pages: [] };
  try {
    const size = plan.size || { width: 1440, height: 810 };
    const context = await browser.newContext({ viewport: size, deviceScaleFactor: keep ? 2 : 1, locale: lang, timezoneId: zone });
    context.setDefaultTimeout(15000);
    await context.addInitScript(clockCode(offset));
    const errors = [];
    const outside = new Set();
    const own = new Set(['', 'localhost', '127.0.0.1', ...Object.values(apps).map((a) => new URL(a.url).hostname)]);
    context.on('request', (r) => {
      const host = new URL(r.url()).hostname;
      if (!own.has(host)) outside.add(host);
    });
    if (offline)
      await context.route(
        (url) => !own.has(url.hostname),
        (route) => route.abort('internetdisconnected'),
      );
    context.on('page', (page) => page.on('pageerror', (e) => errors.push(e.message)));

    const openAll = async () => {
      for (const app of Object.values(apps)) {
        await app.page?.close();
        app.page = await context.newPage();
        await app.page.goto(app.url);
        await wait(500);
      }
    };
    await openAll();
    walked.results = await takeSteps(run, apps, errors, keep);
    walked.pages = await readOthers(apps);
    if (again) {
      await openAll();
      const second = await takeSteps(`${run}·第二遍`, apps, errors, false);
      const fine = new Set(walked.results.filter((r) => !r.bad.length).map((r) => r.no));
      walked.again = second.filter((r) => r.bad.length && fine.has(r.no)).map((r) => r.no);
    }
    if (outside.size)
      console.log(
        `${run} ！有请求发到外面${offline ? '，这次都挡住了，看截图里缺了什么' : '，断网那天会缺，用 --offline 试'}：${[...outside].join('、')}`,
      );
    if (keep) await backupPdf(context, walked.results, offset);
  } finally {
    await browser.close();
  }
  return walked;
}

async function takeSteps(run, apps, errors, keep) {
  const results = [];
  for (const [i, step] of plan.steps.entries()) {
    if (short && step.skip) continue;
    const app = apps[step.app || Object.keys(apps)[0]];
    const result = { no: i + 1, step, bad: [], text: '', scroll: [] };
    const tools = helpers(apps, app, result.scroll);
    let page = app.page;
    errors.length = 0;
    await page.bringToFront();
    try {
      const other = await step.do(tools);
      if (other?.screenshot) page = other; // do 交回别的页面时，看的就是那一页
      await wait(step.wait ?? 700);
      for (const until = Date.now() + (step.within ?? 8000); ; await wait(300)) {
        result.text = await readPage(page);
        result.bad = [
          ...(step.see || []).filter((word) => !matches(result.text, word)).map((word) => `没看到「${word}」`),
          ...(step.gone || []).filter((word) => matches(result.text, word)).map((word) => `不该还在：「${word}」`),
        ];
        if (!result.bad.length || Date.now() > until) break;
      }
    } catch (e) {
      const covered = /intercepts pointer events/.test(e.message);
      result.bad.push(covered ? '要点的东西被盖在上面的弹窗挡住了：先关掉弹窗，或者点弹窗里的那个' : e.message.split('\n')[0]);
      result.text = await readPage(page).catch(() => '');
    }
    if (keep) {
      result.image = path.join(out, `step${String(i + 1).padStart(2, '0')}.jpg`);
      await page.screenshot({ path: result.image, type: 'jpeg', quality: 82 });
    }
    try {
      await step.after?.(tools);
    } catch (e) {
      result.bad.push(`收尾没做成：${e.message.split('\n')[0]}`);
    }
    if (errors.length) result.bad.push(`页面报错：${errors.join(' / ').slice(0, 200)}`);
    results.push(result);
    console.log(`${run} ${result.bad.length ? '✗' : '✓'} ${result.no} ${step.title}`);
    for (const line of result.bad) console.log(`      ${line}`);
    for (const [text, way] of result.scroll) console.log(`      · 「${text}」在画面外，上台时要先${way}`);
  }
  return results;
}

// 演示时没走到、但可能被要求点开的页，只读字，拿来比两天
async function readOthers(apps) {
  const pages = [];
  for (const [name, paths] of Object.entries(plan.pages || {}))
    for (const where of paths) {
      const base = apps[name].url;
      await apps[name].page.goto(new URL(base.startsWith('file:') ? where.replace(/^\//, '') : where, base).href);
      await wait(900);
      pages.push({ name: `没走到的 ${name} ${where}`, text: await readPage(apps[name].page) });
    }
  return pages;
}

const matches = (text, word) => (word instanceof RegExp ? word.test(text) : text.includes(word));

// ---- 断网也能讲的 PDF ----

async function backupPdf(context, results, offset) {
  const escape = (s) => String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
  const when = new Date(Date.now() + offset).toLocaleDateString(lang, {
    timeZone: zone,
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
  const pages = results.map(({ no, step, image }, i) => {
    const picture = fs.readFileSync(image).toString('base64');
    return `<section><h2><b>${no}</b>${escape(step.title)}</h2><p>${escape(step.say)}</p>
      <img src="data:image/jpeg;base64,${picture}"><small>${escape(plan.note)}　${i + 1} / ${results.length}</small></section>`;
  });
  const html = `<!doctype html><html lang="${lang.slice(0, 2)}"><meta charset="utf-8"><title>${escape(plan.title)}</title><style>
    @page { size: 1280px 720px; margin: 0 }
    * { box-sizing: border-box; margin: 0 }
    body { font-family: "Noto Sans JP", "Noto Sans CJK JP", "Hiragino Sans", "Yu Gothic", "Microsoft YaHei", sans-serif; color: #16242b }
    section { width: 1280px; height: 720px; padding: 26px 48px 0; break-after: page; position: relative; overflow: hidden }
    h1 { font-size: 44px; line-height: 1.5; margin-top: 220px }
    h2 { font-size: 28px; line-height: 1.4 }
    h2 b { color: #b8430f; margin-right: 14px }
    p { font-size: 19px; margin: 4px 0 12px }
    img { display: block; max-width: 1184px; max-height: 566px; margin: 0 auto; border: 1px solid #c9d2d6; border-radius: 6px }
    small { position: absolute; right: 48px; bottom: 10px; font-size: 13px; color: #5b6b73 }
  </style><section><h1>${escape(plan.title)}</h1><p>${escape(plan.subtitle)}</p><small>${when}　${escape(plan.note)}</small></section>${pages.join('')}`;
  const page = await context.newPage();
  await page.setContent(html, { waitUntil: 'load' });
  await page.pdf({ path: path.join(out, 'offline-backup.pdf'), preferCSSPageSize: true, printBackground: true });
  await page.close();
}

// ---- 两天哪里不一样 ----

// 日期和时刻本来就每天不同，这种单独数，不混进来
const DATES =
  /(?:令和|R)?\s*\d{1,4}\s*[-/年.]\s*\d{1,2}\s*[-/月.]\s*\d{1,2}\s*日?|\d{1,2}\s*[/月]\s*\d{1,2}\s*日?|\d{1,2}:\d{2}(?::\d{2})?|[(（][日月火水木金土一二三四五六][)）]/g;

function compareDays(first, second) {
  const lines = (text) => {
    const all = text.split('\n').map((s) => s.trim());
    return all.filter((s) => /\d/.test(s));
  };
  const rows = [];
  const onlyDates = new Set();
  const name = (r) => r.name || `第 ${r.no} 步`;
  const pick = (from, others) => {
    const exact = new Set(others);
    const shape = new Set(others.map((s) => s.replace(DATES, '◇')));
    const changed = [...new Set(from)].filter((s) => !exact.has(s));
    for (const s of changed) if (shape.has(s.replace(DATES, '◇'))) onlyDates.add(s);
    return changed.filter((s) => !shape.has(s.replace(DATES, '◇'))).slice(0, 6);
  };
  for (const a of [...first.results, ...first.pages]) {
    const b = [...second.results, ...second.pages].find((r) => name(r) === name(a));
    const today = pick(lines(a.text), lines(b.text));
    const then = pick(lines(b.text), lines(a.text));
    if (today.length || then.length)
      rows.push(`${name(a)}　今天：${today.join('｜') || '（没有）'}\n　　　　那天：${then.join('｜') || '（没有）'}`);
  }
  console.log(rows.length ? `\n两天显示不一样的地方，别背这些数字：\n${rows.join('\n')}` : '\n除了日期，两天显示一样');
  if (onlyDates.size) console.log(`只有日期、时刻不同的 ${onlyDates.size} 行没列，例如：${[...onlyDates].slice(0, 3).join('｜')}`);
}

// ---- 每步讲到几分几秒，和讲稿的草稿 ----

function timeline() {
  const clock = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
  // 没写 seconds 的按台词算：日语每分钟约 280 字，再加 5 秒点画面
  const length = (step) => step.seconds ?? Math.round((step.say || '').length / (280 / 60)) + 5;
  let at = 0;
  let without = 0;
  const rows = [];
  for (const [i, step] of plan.steps.entries()) {
    if (short && step.skip) continue;
    rows.push(`${clock(at)}　${i + 1} ${step.title}${step.skip ? '（时间不够就跳过）' : ''}`);
    at += length(step);
    if (!step.skip) without += length(step);
  }
  const shorter = without < at ? `，跳过标出来的是 ${clock(without)}` : '';
  return { total: `全部讲完 ${clock(at)}${shorter}`, rows };
}

// 交给 talk-page.cjs 的稿子，先把已经知道的填好，其余由写稿的人补
function draft(results) {
  const { total, rows } = timeline();
  const parts = [
    `title: ${plan.title}`,
    'tip: 看着画面说。会变的数字不背，指着画面讲。',
    `# 时间表（${total}）`,
    ...rows.map((r) => `- ${r}`),
  ];
  for (const { no, step, scroll } of results) {
    const sentences = (step.say || '').match(/[^。！？!?]+[。！？!?]?/g) || ['＿＿'];
    parts.push(`# ${no} ${step.title} {hide}`, `-- 点：${step.action || '＿＿（写清点哪里）'}`);
    parts.push(...sentences.map((s, i) => `${i + 1}. ${s.trim()} | ＿＿`));
    if (step.see?.length) parts.push(`※ 画面上要出现：${step.see.map((w) => (w instanceof RegExp ? w.source : w)).join('、')}`);
    for (const [text, way] of scroll) parts.push(`※ 先${way}，才看得到「${text}」`);
    parts.push('※ 小心：＿＿', 'Q ＿＿ | 对方可能会问', 'A ＿＿ | ＿＿');
  }
  const file = path.join(out, 'talk-draft.txt');
  const text = parts.join('\n') + '\n';
  if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') === text) return void fs.writeFileSync(file, text);
  // 上次的可能已经填过了
  fs.writeFileSync(path.join(out, 'talk-draft-new.txt'), text);
  console.log('\n已经有 talk-draft.txt，没有动它，新的写在 talk-draft-new.txt');
}

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const begin = Date.now();
  const runs = day ? await Promise.all([walk('今天', 0, false), walk(day, dayOffset(), true)]) : [await walk('今天', 0, true)];
  if (day) compareDays(...runs);
  const { total, rows } = timeline();
  console.log(`\n时间表（${total}）：\n${rows.join('\n')}`);
  draft(runs[0].results);
  if (again) {
    const changed = runs[0].again;
    console.log(
      changed.length
        ? `\n不清数据再演示一次，第 ${changed.join('、')} 步和第一次不同：两次之间要清数据，或换一件东西演示`
        : '\n不清数据也能连着演示两次',
    );
  }
  const bad = runs.flatMap((r) => r.results).filter((r) => r.bad.length).length;
  const seconds = Math.round((Date.now() - begin) / 1000);
  console.log(`\n${bad ? `有 ${bad} 步不对` : '全部走通'}，用时 ${seconds} 秒。备份 PDF、截图、讲稿草稿在 ${path.resolve(out)}`);
  process.exitCode = bad ? 1 : 0;
})()
  .catch((e) => {
    console.error(`✗ ${e.message}`);
    process.exitCode = 1;
  })
  .finally(() => {
    stopApps();
    fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });
