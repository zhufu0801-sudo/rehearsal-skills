// 在网页里运行的检查。每个函数返回 [{ code, at, more }]，at 是哪个元素，more 是数字或例子。
'use strict';

// 每个检查都会用到的小工具，先注入网页，挂在 window.__pc 上
function helpers() {
  if (window.__pc) return;
  const visible = (el) => {
    if (!el.checkVisibility({ visibilityProperty: true, contentVisibilityAuto: true, opacityProperty: true })) return false;
    if (el.closest('details:not([open]) > :not(summary)')) return false;
    const box = el.getBoundingClientRect();
    return box.width > 0 && box.height > 0;
  };
  // 只给读屏软件的文字：故意裁成 1px 的
  const clipped = (el) => {
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      const box = e.getBoundingClientRect();
      const css = getComputedStyle(e);
      if ((box.width <= 2 || box.height <= 2) && css.overflow !== 'visible') return true;
      if (/inset\(50%|rect\((0|1)px/.test(css.clipPath + css.clip)) return true;
    }
    return false;
  };
  const name = (el) => {
    const ids = (el.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean);
    const byId = ids
      .map((id) => document.getElementById(id)?.textContent || '')
      .join(' ')
      .trim();
    const inside = el.innerText?.trim() || el.textContent.trim();
    const images = [...el.querySelectorAll('img[alt], svg title, [aria-label]')]
      .map((x) => x.getAttribute('alt') || x.getAttribute('aria-label') || x.textContent)
      .join(' ')
      .trim();
    return byId || el.getAttribute('aria-label')?.trim() || inside || images || el.getAttribute('title')?.trim() || '';
  };
  const label = (el) => {
    const text = (
      el.innerText ||
      el.value ||
      el.getAttribute('aria-label') ||
      el.getAttribute('alt') ||
      el.getAttribute('placeholder') ||
      ''
    )
      .trim()
      .replace(/\s+/g, ' ')
      .slice(0, 24);
    const id = el.id ? '#' + el.id : el.classList.length ? '.' + el.classList[0] : '';
    return `<${el.tagName.toLowerCase()}${id}>${text ? `「${text}」` : ''}`;
  };
  // 任何写法的颜色都交给画布换成 0～255 的红绿蓝和透明度
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const pen = canvas.getContext('2d', { willReadFrequently: true });
  const known = new Map();
  const rgba = (color) => {
    if (!known.has(color)) {
      pen.clearRect(0, 0, 1, 1);
      pen.fillStyle = '#000';
      pen.fillStyle = color;
      pen.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = pen.getImageData(0, 0, 1, 1).data;
      known.set(color, [r, g, b, a / 255]);
    }
    return known.get(color);
  };
  const over = (top, under) => {
    const a = top[3];
    return [0, 1, 2].map((i) => top[i] * a + under[i] * (1 - a)).concat(1);
  };
  const light = (color) => {
    const [r, g, b] = color.map((v) => {
      const s = v / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a, b) => {
    const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  const ownText = (el) =>
    [...el.childNodes]
      .filter((n) => n.nodeType === 3)
      .map((n) => n.data.trim())
      .join(' ')
      .trim();
  window.__pc = { visible, clipped, name, label, rgba, over, contrast, ownText };
}

// 一、排版：每种宽度都查
function layout() {
  const { visible, clipped, label } = window.__pc;
  const found = [];
  const add = (code, at, more) => found.push({ code, at, more });
  const wide = document.documentElement.clientWidth;
  const extra = document.documentElement.scrollWidth - wide;
  if (extra > 1) {
    const culprit = [...document.querySelectorAll('body *')]
      .filter(visible)
      .map((el) => ({ el, right: el.getBoundingClientRect().right + scrollX }))
      .filter((x) => x.right > wide + 1 && getComputedStyle(x.el).position !== 'fixed')
      .sort((a, b) => b.right - a.right)[0];
    add('overflow', culprit ? label(culprit.el) : '', `${extra}px`);
  }
  for (const el of document.querySelectorAll('nav a, nav button')) {
    const box = el.getBoundingClientRect();
    if (visible(el) && !clipped(el) && (box.left >= wide || box.right > wide + 1)) add('menu-outside', label(el));
  }
  for (const el of document.querySelectorAll('body *')) {
    if (!visible(el) || clipped(el)) continue;
    const css = getComputedStyle(el);
    if (/auto|scroll/.test(css.overflowX) && el.scrollWidth > el.clientWidth + 1)
      add('side-scroll', label(el), `多 ${el.scrollWidth - el.clientWidth}px`);
  }
  for (const el of document.querySelectorAll('td, th, button, h1, h2, h3, h4, label, dt')) {
    const text = el.textContent.trim();
    if (text.length < 4 || el.children.length > 1 || !visible(el) || clipped(el)) continue;
    if (el.firstElementChild && el.firstElementChild.getBoundingClientRect().width < 3) continue;
    const range = document.createRange();
    range.selectNodeContents(el);
    const rows = [...range.getClientRects()]
      .filter((b) => b.width > 2)
      .map((b) => b.top + b.height / 2)
      .sort((a, b) => a - b)
      .reduce(([n, last], y) => (y - last > 9 ? [n + 1, y] : [n, last]), [0, -99])[0];
    if (rows > 2 && text.length / rows < 5) add('squeezed', label(el), `挤成 ${rows} 行`);
  }
  return found;
}

// 二、露出来的字
function words() {
  const PLACEHOLDER = new RegExp(
    [
      'lorem ipsum|^(TODO|FIXME)\\b',
      '(テキスト){2,}|(ダミー|サンプル)(テキスト|文章)',
      '(文章|説明|見出し|タイトル|テキスト|本文|コピー|会社名|写真|画像)(が|を)(ここに)?(入り|入れ)ます',
      'ここに.{0,12}(入り|入れ|書き)',
      '(这里|此处)(填|放|写|输入).{0,10}(内容|文字|说明|标题)|占位',
      '[〇○]{2}(株式会社|会社|様|町|市)|(株式会社|会社)[〇○]{2}',
    ].join('|'),
    'i',
  );
  const { visible, ownText } = window.__pc;
  const found = [];
  const add = (code, at, more) => found.push({ code, at, more });
  const texts = [...document.querySelectorAll('body *')]
    .filter(
      (el) => !/^(SCRIPT|STYLE|CODE|PRE|TEXTAREA|NOSCRIPT)$/.test(el.tagName) && !el.closest('code, pre') && ownText(el) && visible(el),
    )
    .map(ownText);
  for (const text of texts) {
    const leak = /\bundefined\b|\bNaN\b|\[object \w+\]|Invalid Date|^null$|\{\{\s*\w|^[a-z]\w*(\.[a-z]\w*)+$/.exec(text);
    const file = /\.(com|jp|net|org|top|io|dev|app|html?|c?js|json|csv|pdf|png|jpe?g|webp|svg|zip|md|txt|xlsx|env)$/i.test(text);
    if (leak && !file) add('code-leak', `「${text.slice(0, 40)}」`);
    if (PLACEHOLDER.test(text)) add('placeholder', `「${text.slice(0, 40)}」`);
  }
  if (/^ja/i.test(document.documentElement.lang)) {
    const decoder = new TextDecoder('shift_jis');
    const ok = new Set();
    for (let hi = 0x81; hi < 0xfd; hi++) {
      if (hi >= 0xa0 && hi <= 0xdf) continue;
      for (let lo = 0x40; lo < 0xfd; lo++) for (const c of decoder.decode(new Uint8Array([hi, lo]))) ok.add(c);
    }
    for (const text of texts) {
      const odd = [...new Set([...text].filter((c) => /\p{Script=Han}/u.test(c) && !ok.has(c)))];
      if (odd.length && !/公司|集团|大学/.test(text)) add('chinese-in-japanese', `「${text.slice(0, 24)}」`, odd.join(''));
    }
  }
  for (const el of document.querySelectorAll('[href], [src], [action]')) {
    const url = el.getAttribute('href') || el.getAttribute('src') || el.getAttribute('action') || '';
    const mine = /^(https?:)?\/\/(localhost|127\.|192\.168\.|10\.\d)|^file:|^[A-Za-z]:\\/.test(url);
    // 对着本机的副本查时，指向副本自己的不算
    if (mine && URL.parse?.(url, location.href)?.host !== location.host) add('local-address', url.slice(0, 60));
  }
  return found;
}

// 三、每个人都用得了（WCAG 2.2 的 A、AA 里机器看得出的）
function access(phone) {
  const { visible, clipped, name, label, rgba, over, contrast, ownText } = window.__pc;
  const found = [];
  const add = (code, at, more) => found.push({ code, at, more });
  const all = [...document.querySelectorAll('body *')];
  if (!document.documentElement.lang) add('no-lang', '<html>');
  const viewport = document.querySelector('meta[name=viewport]')?.content || '';
  if (!viewport) add('no-viewport', '<head>');
  if (/user-scalable\s*=\s*(no|0)|maximum-scale\s*=\s*1(\.0+)?\b/.test(viewport)) add('no-zoom', viewport.slice(0, 60));
  for (const el of document.querySelectorAll('img:not([alt])'))
    if (visible(el)) add('img-no-alt', el.currentSrc.startsWith('data:') ? '内嵌的图' : el.currentSrc.split('/').pop().slice(0, 40));
  for (const el of document.querySelectorAll('input, select, textarea')) {
    if (/^(hidden|submit|button|reset|image)$/.test(el.type) || !visible(el)) continue;
    const named =
      [...(el.labels || [])].some((x) => x.textContent.trim()) ||
      el.getAttribute('aria-label') ||
      el.getAttribute('aria-labelledby') ||
      el.title;
    if (!named) add('field-no-name', label(el), el.placeholder ? '只有占位字' : '');
    if (phone && !/^(checkbox|radio|range|color|file)$/.test(el.type) && parseFloat(getComputedStyle(el).fontSize) < 16)
      add('field-small-font', label(el), getComputedStyle(el).fontSize);
  }
  const targets = all.filter(
    (el) =>
      el.matches(
        'a[href], button, input:not([type=hidden]), select, textarea, summary, [role=button], [role=link], [role=tab], [role=checkbox], [role=switch]',
      ) &&
      visible(el) &&
      !clipped(el),
  );
  for (const el of targets) if (el.matches('a, button, [role=button], [role=link], [role=tab]') && !name(el)) add('no-name', label(el));
  if (phone) {
    // 24×24 以内，而且画一个直径 24 的圆会碰到别的按钮，才算太小；文字中间的链接不算
    const boxes = targets.map((el) => ({ el, box: el.getBoundingClientRect() }));
    for (const { el, box } of boxes) {
      if ((box.width >= 24 && box.height >= 24) || el.disabled) continue;
      const inText = el.matches('a') && getComputedStyle(el).display.startsWith('inline') && ownText(el.parentElement);
      const hidden = el.matches('input') && el.closest('label')?.getBoundingClientRect().height >= 24;
      if (inText || hidden) continue;
      const x = box.x + box.width / 2,
        y = box.y + box.height / 2;
      const crowded = boxes.some(
        (o) =>
          o.el !== el &&
          !o.el.contains(el) &&
          !el.contains(o.el) &&
          Math.hypot(Math.max(o.box.x - x, 0, x - o.box.right), Math.max(o.box.y - y, 0, y - o.box.bottom)) < 12,
      );
      if (crowded) add('small-target', label(el), `${Math.round(box.width)}×${Math.round(box.height)}`);
    }
  }
  // 看起来能点（手形光标），键盘却到不了
  for (const el of all) {
    if (el.matches('thead *, tr:not(:has(td))')) continue;
    if (getComputedStyle(el).cursor !== 'pointer' || (el.parentElement && getComputedStyle(el.parentElement).cursor === 'pointer'))
      continue;
    const reachable = 'a[href], button, input, select, textarea, summary, label, [tabindex]:not([tabindex="-1"]), [contenteditable]';
    if (visible(el) && !el.closest(reachable) && !el.querySelector(reachable) && !el.closest('[aria-hidden=true], [inert]'))
      add('mouse-only', label(el));
  }
  const heads = [...document.querySelectorAll('h1,h2,h3,h4,h5,h6')].filter(visible);
  if (!heads.some((h) => h.tagName === 'H1') && !document.querySelector('[role=heading][aria-level="1"]')) add('no-h1', '');
  heads.reduce((last, h) => {
    const n = +h.tagName[1];
    if (last && n > last + 1) add('heading-skip', label(h), `h${last} 后面直接是 h${n}`);
    return n;
  }, 0);

  // 对比度：背景是纯色的才算；压在图片、视频、渐变上的交给人看图
  const pictures = all
    .filter((el) => el.matches('img, video, canvas, picture, svg, iframe') || /url\(|gradient/.test(getComputedStyle(el).backgroundImage))
    .filter(visible)
    .map((el) => ({ el, box: el.getBoundingClientRect() }));
  let onPicture = 0;
  const seen = new Set();
  for (const el of all) {
    const text = ownText(el);
    if (
      !text ||
      !/[\p{L}\p{N}]/u.test(text) ||
      !visible(el) ||
      clipped(el) ||
      el.closest('[aria-hidden=true], svg') ||
      el.closest(':disabled, [aria-disabled=true]')
    )
      continue;
    const css = getComputedStyle(el),
      box = el.getBoundingClientRect();
    const cx = box.x + box.width / 2,
      cy = box.y + box.height / 2;
    if (
      /text/.test(css.webkitBackgroundClip) ||
      pictures.some(
        (p) => (p.el === el || !el.contains(p.el)) && cx > p.box.left && cx < p.box.right && cy > p.box.top && cy < p.box.bottom,
      )
    ) {
      onPicture++;
      continue;
    }
    const layers = [];
    let faded = 1;
    for (let e = el; e; e = e.parentElement) {
      const c = getComputedStyle(e);
      faded *= parseFloat(c.opacity);
      const bg = rgba(c.backgroundColor);
      if (bg[3] > 0) layers.push(bg);
      if (bg[3] === 1) break;
    }
    const page =
      matchMedia('(prefers-color-scheme: dark)').matches && /dark/.test(getComputedStyle(document.documentElement).colorScheme)
        ? [18, 18, 18, 1]
        : [255, 255, 255, 1];
    const back = layers.reverse().reduce((under, top) => over(top, under), page);
    const ink = rgba(css.color);
    const ratio = contrast(over([ink[0], ink[1], ink[2], ink[3] * faded], back), back);
    const size = parseFloat(css.fontSize),
      big = size >= 24 || (size >= 18.66 && +css.fontWeight >= 700);
    const need = big ? 3 : 4.5;
    const key = css.color + back.join() + need;
    if (ratio < need - 0.02 && !seen.has(key)) {
      seen.add(key);
      add(ratio < need * 0.8 ? 'low-contrast' : 'weak-contrast', label(el), `${ratio.toFixed(1)}:1，要 ${need}:1`);
    }
  }
  if (onPicture) add('text-on-picture', '', `${onPicture} 处`);
  const endless = document.getAnimations().filter((a) => a.playState === 'running' && a.effect?.getTiming().iterations === Infinity);
  if (matchMedia('(prefers-reduced-motion: reduce)').matches && endless.length)
    add('motion', label(endless[0].effect.target || document.body), `${endless.length} 个`);
  return found;
}

// 四、别人搜得到、转发时好看（公开的网页才需要）
function share() {
  const found = [];
  const add = (code, at, more) => found.push({ code, at, more });
  const meta = (key) => document.querySelector(`meta[name="${key}"], meta[property="${key}"]`)?.content?.trim() || '';
  const title = document.title.trim();
  if (!title || /^(page|home|index|untitled|document|vite \+ \w+|react app)$/i.test(title)) add('no-title', title || '空的');
  if (!meta('description')) add('no-description', '');
  if (!meta('og:title') || !meta('og:image'))
    add('no-share-card', '', [!meta('og:title') && 'og:title', !meta('og:image') && 'og:image'].filter(Boolean).join('、'));
  else if (!/^https?:\/\//.test(meta('og:image'))) add('share-image-relative', meta('og:image').slice(0, 60));
  if (/noindex/i.test(meta('robots'))) add('noindex', meta('robots'));
  const canonical = document.querySelector('link[rel=canonical]')?.href;
  if (canonical && new URL(canonical).origin !== location.origin && !/^(localhost|127\.)/.test(location.hostname))
    add('canonical-elsewhere', canonical);
  for (const el of document.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      JSON.parse(el.textContent);
    } catch (e) {
      add('bad-json-ld', el.textContent.trim().slice(0, 40), e.message.slice(0, 60));
    }
  }
  return {
    found,
    title,
    description: meta('description'),
    icon: document.querySelector('link[rel~=icon]')?.href || '',
    image: meta('og:image'),
  };
}

// 五、速度：在页面开始之前就装上，记下最大画面、乱跳、卡住的时间
function watchSpeed() {
  const s = (window.__speed = { lcp: 0, lcpAt: '', lcpLazy: false, cls: 0, moved: [], blocked: 0, fcp: 0 });
  const say = (el) =>
    el && el.tagName ? `<${el.tagName.toLowerCase()}${el.id ? '#' + el.id : el.classList?.length ? '.' + el.classList[0] : ''}>` : '';
  const watch = (type, fn) => {
    try {
      new PerformanceObserver((list) => list.getEntries().forEach(fn)).observe({ type, buffered: true });
    } catch {
      /* 这个浏览器不支持 */
    }
  };
  watch('largest-contentful-paint', (e) => {
    s.lcp = e.startTime;
    s.lcpAt = say(e.element) + (e.url ? ' ' + e.url.split('/').pop().slice(0, 40) : '');
    s.lcpLazy = e.element?.loading === 'lazy';
  });
  watch('paint', (e) => {
    if (e.name === 'first-contentful-paint') s.fcp = e.startTime;
  });
  // 间隔不到 1 秒的算同一阵，取最厉害的一阵
  let sum = 0,
    first = 0,
    last = 0;
  watch('layout-shift', (e) => {
    if (e.hadRecentInput) return;
    if (e.startTime - last > 1000 || e.startTime - first > 5000) {
      sum = 0;
      first = e.startTime;
    }
    last = e.startTime;
    sum += e.value;
    if (sum > s.cls) s.cls = sum;
    if (e.value > 0.01) s.moved.push(...(e.sources || []).map((x) => say(x.node)).filter(Boolean));
  });
  watch('longtask', (e) => {
    s.blocked += Math.max(0, e.duration - 50);
  });
}

// 六、图片有没有比画面大太多
function bigImages() {
  return [...document.images]
    .filter((i) => i.complete && i.naturalWidth && i.getBoundingClientRect().width > 0 && !/^data:|\.svg/.test(i.currentSrc))
    .map((i) => ({ url: i.currentSrc, natural: i.naturalWidth, need: Math.ceil(i.getBoundingClientRect().width * devicePixelRatio) }))
    .filter((i) => i.natural > i.need * 1.8);
}

// 七、按了没有反应的按钮、表单和链接。heard 是有人在听点击或提交的那些元素（由外面的程序查好传进来）
function dead(heard) {
  const { visible, label } = window.__pc;
  const listening = new Set(heard);
  const found = [];
  const add = (code, at, more) => found.push({ code, at, more });
  const answered = (el, inline) => {
    if (listening.has(window) || listening.has(document)) return true;
    for (let e = el; e; e = e.parentElement) if (listening.has(e) || inline.some((name) => e.hasAttribute(name))) return true;
    return false;
  };
  const CLICK = ['onclick', 'onmousedown', 'onmouseup', 'onpointerdown'];
  for (const el of document.querySelectorAll('button, input[type=button], input[type=submit], [role=button]')) {
    if (!visible(el) || el.disabled || el.closest('[aria-disabled=true]')) continue;
    if (el.form && /^(submit|image|reset)$/.test(el.type)) continue; // 看它的表单
    if (['popovertarget', 'commandfor', 'data-bs-toggle', 'data-toggle'].some((name) => el.hasAttribute(name))) continue;
    if (el.closest('a[href], summary, label')) continue;
    if (!answered(el, CLICK)) add('dead-button', label(el));
  }
  for (const form of document.querySelectorAll('form')) {
    const fields = [...form.elements].filter((e) => /^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName) && !/^(submit|button|reset)$/.test(e.type));
    if (!fields.some(visible)) continue;
    const handled = answered(form, ['onsubmit', ...CLICK]) || [...form.elements].some((e) => answered(e, CLICK));
    const personal = fields.some((e) => e.tagName === 'TEXTAREA' || /^(email|tel)$/.test(e.type));
    const goes = form.getAttribute('action') || form.method === 'post' || form.method === 'dialog';
    if (!handled && !goes && personal) add('dead-form', label(form).slice(0, 40), '没有写送到哪里，也没有程序接');
    const silent = fields.filter((e) => !e.name && visible(e));
    if (!handled && goes && silent.length) add('field-not-sent', silent.slice(0, 4).map(label).join('、'));
  }
  for (const el of document.querySelectorAll('a[href]')) {
    const href = el.getAttribute('href').trim();
    if (visible(el) && /^(#|javascript:(void\(0\))?;?)?$/i.test(href) && !answered(el, CLICK)) add('dead-link', label(el));
  }
  return found;
}

module.exports = { helpers, layout, words, access, share, watchSpeed, bigImages, dead };
