// 滚动大片：提前做好的连续画面，跟着页面滚动播放。画面由 scripts/pack.py 打包。
//
//   ScrollFilm(元素, {
//     screens: 6,                                 // 整段要滚几屏
//     bg: '#000',                                 // 底色，和画面边缘一致
//     fit: { wide: 'cover', tall: 'contain' },    // cover 铺满（会裁边）；contain 整张都看得到；数字是在 contain 上再放大几倍
//     fx: { wide: .5 }, fy: { tall: .4 },         // 画面靠左右、上下的位置，0～1
//     map: [[0, 0], [.3, 80], [.4, 80], [1, 259]],// 滚到哪里 → 第几张。同一张写两次就停在那里，留时间看字
//     rest: 1,                                    // 写 2：停手后只落在第 0、2、4… 张（奇数张是补出来的画面时用）
//     captions: [{ at: [0, .12], html: '<h1>…</h1><p>…</p>', place: 'top right' }],
//     marks: [{ at: [.3, .4], x: .5, y: .4, side: 'left', html: '名称<small>型号</small>' }],
//   })
//
//   at 都是滚动进度 0～1。marks 的 x、y 是在电脑版画面里的位置 0～1，手机版自动换算；side 写 left、up、down 换方向。
//   没铺满时，画面上下边会化进底色。返回 { debug(), destroy() }。

self.ScrollFilm = (root, options = {}) => {
  const data = options.data || self.FILM_DATA;
  const base = options.base || '';
  const count = data.count;
  const map = options.map || [
    [0, 0],
    [1, count - 1],
  ];
  const bg = options.bg || '#000';
  const rest = options.rest || 1;
  const fit = { wide: 'cover', tall: 'cover', ...options.fit };
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const saveData = navigator.connection?.saveData === true;

  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const ease = (x) => x * x * (3 - 2 * x);

  // ---- 页面结构 ----
  root.classList.add('film');
  root.style.setProperty('--screens', options.screens || 6);
  root.innerHTML = `<div class="film-stage">
    <canvas aria-hidden="true"></canvas>
    <div class="film-marks" aria-hidden="true"></div>
    <div class="film-text"></div>
    <i class="film-load"></i>
  </div>`;
  const $ = (s) => root.querySelector(s);
  const stage = $('.film-stage');
  const canvas = $('canvas');
  const bar = $('.film-load');
  const g = canvas.getContext('2d', { alpha: false });

  const captions = (options.captions || []).map((c) => {
    const el = document.createElement('div');
    el.className = `film-cap ${c.place || ''}`;
    el.innerHTML = c.html;
    $('.film-text').append(el);
    return { ...c, el };
  });
  const marks = (options.marks || []).map((m) => {
    const el = document.createElement('span');
    const label = document.createElement('b');
    el.className = `film-mark ${m.side || ''}`;
    if (m.html) label.innerHTML = m.html;
    else label.textContent = m.text;
    el.append(label);
    $('.film-marks').append(el);
    return { ...m, el, label, width: 0 };
  });

  // ---- 状态 ----
  let name = ''; // 现在用的是 wide 还是 tall
  let set; // 这一套画面的信息
  let run = 0; // 换一套画面就加 1，旧的下载自己停
  let blobs = []; // 下载好、还没解码的画面
  let bitmaps = new Map(); // 解码好的画面，只留眼前这几张
  let decoding = new Set();
  let keep = 20;
  let got = 0;
  let total = 0;
  let preview = null;
  let alive = true;
  let visible = true;
  let dirty = true;
  let W = 0;
  let H = 0;
  let box = [0, 0, 1, 1]; // 画面在屏幕上的位置：左、上、宽、高
  let pos = 0; // 带一点惯性的当前位置
  let shown = 0; // 应该显示第几张
  let drawn = -1; // 实际画的是第几张
  let last = 0;
  let lastKey = '';

  // ---- 下载：每个包边下边拆，先到的先用 ----
  const which = () => (innerWidth / innerHeight < 0.85 && data.sets.tall ? 'tall' : 'wide');

  function open() {
    name = which();
    set = data.sets[name];
    run++;
    for (const b of bitmaps.values()) b.close();
    blobs = new Array(count);
    bitmaps = new Map();
    decoding = new Set();
    got = 0;
    bar.style.opacity = '';
    keep = clamp(Math.floor(130e6 / (set.w * set.h * 4)), 8, 26);
    // 减少动态效果、省流量时只取一半的画面
    const list = data.packs.map((_, k) => k).slice(0, still || saveData ? data.half : undefined);
    total = list.reduce((n, k) => n + data.packs[k].length, 0);
    preview = new Image();
    preview.onload = () => (dirty = true);
    preview.src = set.lq;
    for (let k = 0; k < 4; k++) download(list, run);
  }

  async function download(list, me) {
    while (list.length && alive && me === run) {
      const k = list.shift();
      for (let attempt = 1; attempt <= 4 && me === run; attempt++) {
        try {
          await unpack(k, me);
          break;
        } catch {
          await new Promise((r) => setTimeout(r, 700 * attempt));
        }
      }
    }
  }

  // 双击打开的网页不能用 fetch，改读 pack.py --double-click 写出的 .js
  function fromScript(path) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = path.replace(/webp$/, 'js');
      s.onload = () => {
        const text = self.FILM_FILES[path];
        delete self.FILM_FILES[path];
        s.remove();
        resolve(new Response(Uint8Array.from(atob(text), (c) => c.charCodeAt(0))));
      };
      s.onerror = () => {
        s.remove();
        console.warn('双击打开时读不到画面：打包时加 --double-click，或者用本地服务器打开');
        reject();
      };
      document.head.append(s);
    });
  }

  function addPicture(index, bytes) {
    if (blobs[index]) return;
    const head = new Uint8Array(12);
    const view = new DataView(head.buffer);
    view.setUint32(0, 0x52494646); // RIFF
    view.setUint32(4, 4 + bytes.length, true);
    view.setUint32(8, 0x57454250); // WEBP
    blobs[index] = new Blob([head, bytes], { type: 'image/webp' });
    got++;
    dirty = true;
    bar.style.transform = `scaleX(${got / total})`;
    if (got === total) bar.style.opacity = 0;
  }

  async function unpack(k, me) {
    const path = `${base}${set.dir}/${String(k).padStart(2, '0')}.webp`;
    const response = await (location.protocol === 'file:' ? fromScript(path) : fetch(path));
    if (!response.ok) throw response.status;
    const reader = response.body.getReader();
    let buffer = new Uint8Array(0);
    let skip = 12; // 文件头
    let n = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (me !== run) {
        reader.cancel().catch(() => {});
        return;
      }
      if (done) break;
      const joined = new Uint8Array(buffer.length + value.length);
      joined.set(buffer);
      joined.set(value, buffer.length);
      buffer = joined;
      if (buffer.length < skip) continue;
      const view = new DataView(buffer.buffer);
      let p = skip;
      while (buffer.length - p >= 8) {
        const size = view.getUint32(p + 4, true);
        const end = p + 8 + size + (size & 1);
        if (end > buffer.length) break;
        const isFrame = view.getUint32(p) === 0x414e4d46; // ANMF
        if (isFrame) addPicture(data.packs[k][n++], buffer.slice(p + 24, p + 8 + size));
        p = end;
      }
      buffer = buffer.slice(p);
      skip = 0;
    }
    if (n < data.packs[k].length) throw new Error('没有下载完');
  }

  // ---- 解码：眼前和前方的几张先解，离得远的丢掉 ----
  function nearest(i) {
    for (let d = 0; d < count; d++) {
      if (blobs[i - d]) return i - d;
      if (blobs[i + d]) return i + d;
    }
    return -1;
  }

  function need(i) {
    i = nearest(clamp(i, 0, count - 1));
    if (i < 0 || bitmaps.has(i) || decoding.has(i) || decoding.size > 5) return;
    const me = run;
    decoding.add(i);
    createImageBitmap(blobs[i])
      .then((bitmap) => {
        if (me !== run) return bitmap.close();
        bitmaps.set(i, bitmap);
        dirty = true;
        while (bitmaps.size > keep) {
          let far = null;
          for (const k of bitmaps.keys()) {
            if (k !== i && (far === null || Math.abs(k - shown) > Math.abs(far - shown))) far = k;
          }
          bitmaps.get(far).close();
          bitmaps.delete(far);
        }
      })
      .catch(() => {})
      .finally(() => me === run && decoding.delete(i));
  }

  const closestBitmap = (i) => {
    let best = null;
    for (const k of bitmaps.keys()) if (best === null || Math.abs(k - i) < Math.abs(best - i)) best = k;
    return best;
  };

  // ---- 画 ----
  function resize() {
    if (which() !== name) open();
    const rect = stage.getBoundingClientRect();
    W = rect.width;
    H = rect.height;
    const f = fit[name];
    const whole = Math.min(W / set.w, H / set.h);
    const k = f === 'cover' ? Math.max(W / set.w, H / set.h) : whole * (typeof f === 'number' ? f : 1);
    const w = set.w * k;
    const h = set.h * k;
    box = [(W - w) * (options.fx?.[name] ?? 0.5), (H - h) * (options.fy?.[name] ?? 0.5), w, h];
    // 屏幕再清楚，也不画得比画面本身更细
    const sharp = Math.min(devicePixelRatio || 1, 3, (set.w * 1.15) / w);
    canvas.width = Math.round(W * sharp);
    canvas.height = Math.round(H * sharp);
    dirty = true;
  }

  // 没铺满时，让画面的上下边化进底色
  function fadeEdge(edge, direction, s) {
    const y = edge * s;
    const h = box[3] * 0.16 * s * direction;
    const shade = g.createLinearGradient(0, y, 0, y + h);
    shade.addColorStop(0, bg);
    shade.addColorStop(1, 'transparent');
    g.fillStyle = shade;
    g.fillRect(0, Math.min(y - direction, y + h), canvas.width, Math.abs(h) + 1);
  }

  function paint(picture) {
    const s = canvas.width / W;
    g.fillStyle = bg;
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.drawImage(picture, box[0] * s, box[1] * s, box[2] * s, box[3] * s);
    if (box[1] > 1) fadeEdge(box[1], 1, s);
    if (box[1] + box[3] < H - 1) fadeEdge(box[1] + box[3], -1, s);
  }

  // ---- 滚动 ----
  const progress = () => {
    const rect = root.getBoundingClientRect();
    return clamp(-rect.top / Math.max(1, rect.height - H));
  };

  function frameAt(p) {
    let frame = map.at(-1)[1];
    for (let k = 1; k < map.length; k++) {
      if (p > map[k][0]) continue;
      const [a, x] = map[k - 1];
      const [b, y] = map[k];
      frame = x + (y - x) * clamp((p - a) / Math.max(1e-6, b - a));
      break;
    }
    return rest > 1 ? Math.round(frame / rest) * rest : frame;
  }

  function fade(el, at, p, soft) {
    const fadeIn = at[0] <= 0 ? 1 : ease(clamp((p - at[0]) / soft));
    const fadeOut = at[1] >= 1 ? 1 : ease(clamp((at[1] - p) / soft));
    const v = Math.min(fadeIn, fadeOut);
    el.style.opacity = v;
    el.style.visibility = v > 0.01 ? '' : 'hidden';
    return v;
  }

  function placeMark(m, p) {
    const cut = set.cut; // 手机版是从电脑版裁出来的：[裁的宽, 每一张的左边界…]
    const x = box[0] + (cut ? (m.x - cut[shown + 1]) / cut[0] : m.x) * box[2];
    const inside = x > 8 && x < W - 8;
    fade(m.el, inside ? m.at : [2, 2], p, 0.012);
    m.width ||= m.label.offsetWidth;
    if (/up|down/.test(m.side)) {
      const half = m.width / 2 + 10;
      m.label.style.transform = `translateX(${clamp(x, half, W - half) - x}px)`; // 靠边时把字推回屏幕里
    }
    m.el.style.left = `${x}px`;
    m.el.style.top = `${box[1] + m.y * box[3]}px`;
  }

  function tick(now) {
    if (!alive) return;
    requestAnimationFrame(tick);
    if (!visible) return;
    const dt = Math.min(0.05, (now - last) / 1000 || 0);
    last = now;
    const p = progress();
    const target = frameAt(p);
    const gap = target - pos;
    pos = still || Math.abs(gap) < 0.02 ? target : pos + gap * (1 - Math.exp(-dt * 9));

    const i = clamp(Math.round(pos), 0, count - 1);
    const direction = i >= shown ? 1 : -1;
    shown = i;
    need(i);
    for (let k = 1; k < 8; k++) need(i + k * direction);

    for (const c of captions) {
      const v = fade(c.el, c.at, p, 0.02);
      c.el.style.transform = still ? '' : `translateY(${(1 - v) * 14}px)`;
    }
    for (const m of marks) placeMark(m, p);

    const best = closestBitmap(i);
    const key = `${best}|${W}|${H}`;
    if (key === lastKey && !dirty) return;
    lastKey = key;
    dirty = false;
    if (best !== null) {
      paint(bitmaps.get(best));
      drawn = best;
    } else if (preview.complete && preview.naturalWidth) {
      paint(preview);
    }
  }

  const onResize = () => {
    for (const m of marks) m.width = 0;
    resize();
  };
  const watcher = new IntersectionObserver((e) => (visible = e[0].isIntersecting));
  addEventListener('resize', onResize);
  watcher.observe(root);
  resize();
  pos = frameAt(progress());
  requestAnimationFrame(tick);

  root.film = {
    debug: () => ({ p: progress(), want: frameAt(progress()), pos, shown, drawn, got, total, bitmaps: bitmaps.size, set: name }),
    destroy() {
      alive = false;
      run++;
      removeEventListener('resize', onResize);
      watcher.disconnect();
    },
  };
  return root.film;
};
