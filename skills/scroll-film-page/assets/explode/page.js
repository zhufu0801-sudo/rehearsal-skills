// 能转的三维拆解：往下滚就一层层拆开，停在哪里都能转着看。要改的都在 config.js。
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { Exploder, Labels, Xray, Section, Picker } from './explode.js';
import { listNodes } from './nodes.js';
import { PAGE } from './config.js';

const $ = (s) => document.querySelector(s);
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ease = (x) => x * x * (3 - 2 * x);
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const root = $('#explode');
const canvas = $('#explode canvas');
root.style.setProperty('--screens', PAGE.screens);
document.documentElement.style.setProperty('--bg', PAGE.bg);
document.documentElement.toggleAttribute('data-dark', !!PAGE.dark);

// 一批一批拆（config 的 oneByOne）：每批动完停一下，说明可以跟着批走
const stages = [...new Set(Object.values(PAGE.parts).map((part) => part.stage || 0))].sort((a, b) => a - b);
const [first, opened] = PAGE.oneByOne || [0, 0];
const each = (opened - first) / stages.length;
const steps = stages.flatMap((_, i) => [i + 0.75, i + 1].map((n) => [first + each * n, (i + 1) / stages.length]));
const keys = PAGE.oneByOne ? [[0, 0], [first, 0], ...steps, ...PAGE.keys.filter(([p]) => p > opened)] : PAGE.keys;
const during = (stage) => [0.05, 0.98].map((n) => first + each * (stages.indexOf(stage) + n));

// ---- 模型 ----
async function loadModel() {
  if (!PAGE.model) return (await import('./sample-motor.js')).motor;
  // 打成一个文件以后，模型就在网页里（见 scripts/bundle.cjs）
  const inside = globalThis.__embeddedModel;
  const loader = new GLTFLoader();
  const gltf = await (inside ? loader.parseAsync(inside.slice().buffer, '') : loader.loadAsync(PAGE.model));
  const { scene } = gltf;
  scene.updateMatrixWorld(true);
  const byName = new Map();
  for (const { id, name, object } of listNodes(gltf)) {
    byName.set(id, object);
    if (name && !byName.has(name)) byName.set(name, object);
  }
  const assembly = new THREE.Group();
  for (const [key, part] of Object.entries(PAGE.parts)) {
    const group = new THREE.Group();
    group.name = key;
    assembly.add(group);
    for (const n of part.nodes || [key]) {
      if (byName.has(n)) group.attach(byName.get(n));
      else {
        const named = [...byName.keys()].filter((name) => name[0] !== '#');
        console.error(
          `模型里没有「${n}」。${named.length ? `有名字的：${named.join('、')}` : '里面的块都没有名字'}。用 scripts/parts.cjs 看每一块长什么样`,
        );
      }
    }
  }
  assembly.add(scene); // 没写进 config 的部分留在原地
  // 每个零件用自己的材质，透视和点选时才不会一起变
  for (const group of assembly.children) {
    const own = new Map();
    const copy = (m) => own.get(m) || own.set(m, m.clone()).get(m);
    group.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = o.receiveShadow = true;
      o.material = Array.isArray(o.material) ? o.material.map(copy) : copy(o.material);
      if (!o.geometry.attributes.normal) o.geometry = toCreasedNormals(o.geometry, 0.6); // 模型没带法线时，圆的地方会一格一格的
    });
    const part = PAGE.parts[group.name] || {};
    for (const m of own.values()) {
      if (PAGE.srgbColors) m.color?.convertSRGBToLinear();
      if (part.color) Object.assign(m, { color: new THREE.Color(part.color), map: null, vertexColors: false });
      if (part.metal !== undefined) m.metalness = part.metal;
      if (part.rough !== undefined) m.roughness = part.rough;
    }
  }
  return assembly;
}

async function loadAssembly() {
  const assembly = await loadModel();
  const size = new THREE.Box3().setFromObject(assembly).getSize(new THREE.Vector3());
  const k = 1 / Math.max(size.x, size.y, size.z); // 最长边变成 1，config 里的数字才好写
  for (const group of assembly.children) {
    group.position.multiplyScalar(k);
    group.scale.multiplyScalar(k);
  }
  return assembly;
}

async function main() {
  const assembly = await loadAssembly();
  const box = new THREE.Box3().setFromObject(assembly);
  assembly.position.sub(box.getCenter(new THREE.Vector3()));
  for (const group of assembly.children) Object.assign(group.userData, PAGE.parts[group.name]);
  const parts = assembly.children.filter((g) => PAGE.parts[g.name]);

  // ---- 场景：棚拍的光，底色和网页一样 ----
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: !!window.__recording });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setClearColor(PAGE.bg, 1);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.localClippingEnabled = true;

  const scene = new THREE.Scene();
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.9;
  scene.add(assembly);
  const light = new THREE.DirectionalLight('#fff6ea', 2.2); // 位置在 resize 里：跟着看的方向走，正面才不会背光
  light.castShadow = true;
  light.shadow.mapSize.set(2048, 2048);
  Object.assign(light.shadow.camera, { left: -1.4, right: 1.4, top: 1.4, bottom: -1.4, near: 0.5, far: 6 });
  light.shadow.bias = -0.0004;
  light.shadow.radius = 4;
  scene.add(light);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), new THREE.ShadowMaterial({ opacity: 0.16 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -box.getSize(new THREE.Vector3()).y / 2 - 0.002;
  floor.receiveShadow = true;
  scene.add(floor);

  const camera = new THREE.PerspectiveCamera(30, 1, 0.01, 60);
  const controls = new OrbitControls(camera, canvas);
  controls.enableZoom = false; // 滚轮留给网页滚动
  controls.enablePan = false;
  controls.enableDamping = !still;
  controls.maxPolarAngle = 1.5;
  canvas.style.touchAction = 'pan-y'; // 手机上竖着划是滚动，横着划是转

  // ---- 拆开、透视、剖开、标注、点选 ----
  const exploder = new Exploder(assembly, { parts, overlap: PAGE.oneByOne ? 0 : (PAGE.overlap ?? 0.5) });
  const xray = new Xray(assembly);
  const [vx, , vz] = PAGE.view.wide;
  const front = Math.abs(vx) > Math.abs(vz) ? [-Math.sign(vx), 0, 0] : [0, 0, -Math.sign(vz)]; // 切掉对着镜头的那一半
  const section = new Section(assembly, PAGE.cutNormal || front);
  const labels = new Labels($('#explode .labels'), camera, canvas);
  for (const group of parts) {
    const part = PAGE.parts[group.name];
    if (!part.name || part.label === false) continue;
    assembly.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(group);
    const [x, y, z] = part.anchor || [0.5, 0.95, 0.5];
    const point = new THREE.Vector3(x, y, z).multiply(b.getSize(new THREE.Vector3())).add(b.min);
    const item = labels.add(group, part.name, { note: part.note || '', anchor: group.worldToLocal(point).toArray() });
    item.el.dataset.part = item.line.dataset.part = group.name;
    Object.assign(item, { side: part.side, at: part.at, small: part.small, name: part.name, stage: part.stage || 0 });
  }

  // 手机：零件上放编号，名单排在画面下面
  const dots = $('#explode .dots');
  const names = $('#explode .names');
  const numbered = labels.items.filter((item) => !item.small);
  const order = [...new Set([...numbered].sort((a, b) => a.stage - b.stage).map((item) => item.name))];
  const mark = (parent, tag, html) => {
    const el = document.createElement(tag);
    el.innerHTML = html;
    parent.append(el);
    return el;
  };
  const rows = order.map((name, i) => mark(names, 'li', `<i>${i + 1}</i><span>${name}</span>`));
  for (const item of numbered) item.dot = mark(dots, 'i', order.indexOf(item.name) + 1);
  function placeDots() {
    for (const item of numbered) {
      const v = item.object.localToWorld(item.anchor.clone()).project(camera);
      item.dot.style.transform = `translate(${((v.x + 1) / 2) * W}px, ${((1 - v.y) / 2) * H}px)`;
    }
  }

  const chip = $('#explode .chip');
  let named = false; // 标注或名单已经在画面上时，不用再弹名字
  function tell(group) {
    const part = group && PAGE.parts[group.name];
    for (const item of labels.items) {
      item.focus = !!part?.name && item.name === part.name;
      item.dot?.classList.toggle('focus', item.focus);
    }
    rows.forEach((row, i) => row.classList.toggle('focus', order[i] === part?.name));
    chip.hidden = !part?.name || named;
    if (part?.name) chip.textContent = part.note ? `${part.name}：${part.note}` : part.name;
    dirty = true;
  }
  let picker = null;

  const captions = PAGE.captions.map((c) => {
    const el = document.createElement('div');
    el.className = `cap ${c.place || ''}`;
    el.innerHTML = c.html;
    $('#explode .caps').append(el);
    return { ...c, at: c.at || during(c.stage), el };
  });

  // ---- 镜头：退到所有零件刚好放得下。拆到一半、用户转到别的角度时，也不会有零件跑出屏幕 ----
  const half = box.getSize(new THREE.Vector3()).length() / 2;
  const corners = assembly.children.flatMap((group) => {
    const b = new THREE.Box3().setFromObject(group);
    if (b.isEmpty()) return [];
    const home = group.position.clone();
    const ends = [b.min, b.max];
    return [0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
      const corner = new THREE.Vector3(ends[i & 1].x, ends[(i >> 1) & 1].y, ends[i >> 2].z);
      return { group, offset: corner.sub(home), point: new THREE.Vector3() };
    });
  });
  const UP = new THREE.Vector3(0, 1, 0);
  const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const center = new THREE.Vector3();
  const right = new THREE.Vector3();
  const up = new THREE.Vector3();
  // 文字在上面，手机的名单在下面，机器放在剩下的地方。说明和标注同时出现时，两边都要让
  const together = !!PAGE.labels && captions.some((c) => c.at[0] < PAGE.labels[1] && c.at[1] > PAGE.labels[0]);
  let W = 0;
  let H = 0;
  let shape = '';
  let home = null; // 原来从哪个方向看
  let above = 0;
  let below = 0;
  let columns = true; // 两边有没有标注
  function resize() {
    W = canvas.clientWidth;
    H = canvas.clientHeight;
    renderer.setSize(W, H, false);
    camera.aspect = W / H;
    const now = W / H < 0.85 ? 'tall' : 'wide';
    if (now !== shape) {
      shape = now;
      home = new THREE.Vector3(...PAGE.view[shape]).normalize(); // 竖屏换一个斜一点的角度，更满
      camera.position.copy(controls.target).add(home);
      light.position.set(0.46, 2.4, 1.95).applyAxisAngle(UP, Math.atan2(home.x, home.z)); // 从看的人右上方照过来
    }
    const texts = captions.filter((c) => c.el.offsetTop < H / 2);
    above = Math.min(H * 0.4, Math.max(0, ...texts.map((c) => c.el.offsetTop + c.el.offsetHeight)));
    below = names.offsetHeight && PAGE.labels ? H - names.offsetTop : 0;
    columns = getComputedStyle($('#explode .labels')).display !== 'none';
    dirty = true;
  }
  function far(direction, wide, high) {
    right.crossVectors(UP, direction).normalize();
    up.crossVectors(direction, right);
    let most = 0;
    for (const { point } of corners) {
      const near = point.dot(direction);
      most = Math.max(most, near + Math.abs(point.dot(right)) / wide, near + Math.abs(point.dot(up)) / high);
    }
    return most / (PAGE.zoom || 1);
  }
  function aim(direction, p) {
    const reach = new THREE.Box3();
    for (const { group, offset, point } of corners) reach.expandByPoint(point.addVectors(group.position, offset));
    reach.getCenter(center);
    for (const { point } of corners) point.sub(center);

    const list = within(PAGE.labels, p, 0.05); // 标注出来时文字已经收走，机器往上回到中间
    const top = above * (together ? 1 : 1 - list);
    const bottom = below * list;
    const side = columns ? 1 + (PAGE.room ?? 0.28) * ease(clamp((now - 0.3) / 0.7)) : 1; // 两边留出放标注的地方
    const wide = (tan * camera.aspect) / side / 1.1;
    const high = (tan * (H - top - bottom)) / H / 1.18;
    // 转到更占地方的角度时才往后退，平时转动大小不变
    const distance = Math.max(far(home, wide, high), far(direction, wide, high));
    controls.target.copy(center);
    camera.position.copy(center).addScaledVector(direction, distance);
    camera.lookAt(center);
    camera.setViewOffset(W, H, 0, (bottom - top) / 2, W, H);
  }

  // ---- 滚动 ----
  let dirty = true;
  let visible = true;
  let now = 0; // 拆开多少，带一点惯性
  let last = 0;
  const forced = new URLSearchParams(location.search).get('p'); // ?p=0.6 直接看某个位置，截图用
  const progress = () => {
    if (window.__p !== undefined) return window.__p;
    if (forced !== null) return +forced;
    const r = root.getBoundingClientRect();
    return clamp(-r.top / Math.max(1, r.height - innerHeight));
  };
  function openness(p) {
    for (let k = 1; k < keys.length; k++) {
      if (p > keys[k][0]) continue;
      const [a, x] = keys[k - 1];
      const [b, y] = keys[k];
      return x + (y - x) * ease(clamp((p - a) / Math.max(1e-6, b - a)));
    }
    return keys.at(-1)[1];
  }
  const within = (range, p, soft = 0.02) => {
    if (!range) return 0;
    const a = range[0] <= 0 ? 1 : ease(clamp((p - range[0]) / soft));
    const b = range[1] >= 1 ? 1 : ease(clamp((range[1] - p) / soft));
    return Math.min(a, b);
  };

  function frame(time) {
    requestAnimationFrame(frame);
    if (!visible) return;
    const dt = Math.min(0.05, (time - last) / 1000 || 0);
    last = time;
    const p = progress();
    const target = openness(p);
    const before = now;
    now = still || Math.abs(target - now) < 1e-4 ? target : now + (target - now) * (1 - Math.exp(-dt * 8));
    const scrolled = frame.p !== undefined && p !== frame.p;
    const moved = controls.update() || now !== before || p !== frame.p;
    frame.p = p;
    if (!moved && !dirty) return; // 没有变化就不画，手机不发热
    dirty = false;

    exploder.set(now);
    xray.set(within(PAGE.xray, p, 0.04));
    const cut = within(PAGE.cut, p, 0.06);
    section.set(cut > 0.001 ? half * (1 - cut) : null);

    const away = camera.position.clone().sub(controls.target).normalize(); // 用户转过的角度
    if (scrolled) {
      // 再往下滚时慢慢转回原来的方向，不然最后剖开了，却停在看不见里面的角度
      const at = new THREE.Spherical().setFromVector3(away);
      const to = new THREE.Spherical().setFromVector3(home);
      const back = still ? 1 : 1 - Math.exp(-dt * 5);
      at.theta += Math.atan2(Math.sin(to.theta - at.theta), Math.cos(to.theta - at.theta)) * back;
      at.phi += (to.phi - at.phi) * back;
      away.setFromSpherical(at);
    }
    aim(away, p);

    renderer.render(scene, camera);
    const show = within(PAGE.labels, p);
    named = show > 0.5;
    if (named) chip.hidden = true;
    for (const layer of ['.labels', '.dots', '.names']) $(`#explode ${layer}`).style.opacity = show;
    labels.update();
    placeDots();
    for (const c of captions) {
      const v = within(c.at, p);
      c.el.style.opacity = v;
      c.el.style.visibility = v > 0.01 ? '' : 'hidden';
    }
    picker ||= new Picker(canvas, camera, parts, { onHover: tell, onPick: tell }); // 画出第一张以后才认鼠标
    window.__ready = true;
  }

  new ResizeObserver(resize).observe(canvas);
  new IntersectionObserver((e) => (visible = e[0].isIntersecting)).observe(root);
  resize();
  requestAnimationFrame(frame);

  // 检查和录像用：每个零件现在占屏幕哪一块
  window.__explode = {
    progress,
    get open() {
      return now;
    },
    settled: () => Math.abs(openness(progress()) - now) < 0.002,
    // 不等惯性，直接到位
    jump() {
      now = openness(progress());
      dirty = true;
    },
    // 现在的方向离原来的方向多少度
    turned: () => THREE.MathUtils.radToDeg(camera.position.clone().sub(controls.target).angleTo(home)),
    // 屏幕上这一点是哪个零件
    at(x, y) {
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2((x / W) * 2 - 1, 1 - (y / H) * 2), camera);
      let hit = ray.intersectObjects(parts, true)[0]?.object;
      while (hit && !parts.includes(hit)) hit = hit.parent;
      return hit?.name;
    },
    screen: () =>
      parts.map((g) => {
        const b = new THREE.Box3().setFromObject(g);
        const xs = [];
        const ys = [];
        for (const x of [b.min.x, b.max.x])
          for (const y of [b.min.y, b.max.y])
            for (const z of [b.min.z, b.max.z]) {
              const v = new THREE.Vector3(x, y, z).project(camera);
              xs.push((v.x + 1) / 2);
              ys.push((1 - v.y) / 2);
            }
        return { name: g.name, x: [Math.min(...xs), Math.max(...xs)], y: [Math.min(...ys), Math.max(...ys)] };
      }),
  };
}

main().catch((e) => {
  console.error(e);
  $('#explode .caps').innerHTML = '<div class="cap"><p>3D を読み込めませんでした。</p></div>';
});
