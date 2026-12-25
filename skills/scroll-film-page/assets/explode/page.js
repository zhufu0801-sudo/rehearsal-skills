// 能转的三维拆解：往下滚就一层层拆开，停在哪里都能转着看。要改的都在 config.js。
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { Exploder, Labels, Xray, Section, Picker } from './explode.js';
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

// ---- 模型 ----
async function loadModel() {
  if (!PAGE.model) return (await import('./sample-motor.js')).motor;
  // 打成一个文件以后，模型就在网页里（见 scripts/bundle.cjs）
  const inside = globalThis.__embeddedModel;
  const loader = new GLTFLoader();
  const { scene } = await (inside ? loader.parseAsync(inside.slice().buffer, '') : loader.loadAsync(PAGE.model));
  scene.updateMatrixWorld(true);
  const byName = new Map();
  scene.traverse((o) => {
    const name = o.userData.name || o.name; // 名字里有空格或点时，原来的名字在 userData 里
    if (name && !byName.has(name)) byName.set(name, o);
  });
  const assembly = new THREE.Group();
  for (const [key, part] of Object.entries(PAGE.parts)) {
    const group = new THREE.Group();
    group.name = key;
    assembly.add(group);
    for (const n of part.nodes || [key]) {
      if (byName.has(n)) group.attach(byName.get(n));
      else console.error(`模型里没有「${n}」。模型里有：${[...byName.keys()].join('、')}`);
    }
  }
  assembly.add(scene); // 没写进 config 的部分留在原地
  // 每个零件用自己的材质，透视和点选时才不会一起变
  for (const group of assembly.children) {
    const own = new Map();
    const copy = (m) => own.get(m) || own.set(m, m.clone()).get(m);
    group.traverse((o) => {
      if (!o.isMesh) return;
      o.material = Array.isArray(o.material) ? o.material.map(copy) : copy(o.material);
      if (!o.geometry.attributes.normal) o.geometry = toCreasedNormals(o.geometry, 0.6); // 模型没带法线时，圆的地方会一格一格的
    });
    if (PAGE.srgbColors) for (const m of own.values()) m.color?.convertSRGBToLinear();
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
  const light = new THREE.DirectionalLight('#fff6ea', 2.2);
  light.position.set(1.2, 2.4, 1.6);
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
  const exploder = new Exploder(assembly, { parts, overlap: PAGE.overlap ?? 0.5 });
  const xray = new Xray(assembly);
  const section = new Section(assembly, PAGE.cutNormal);
  const labels = new Labels($('#explode .labels'), camera, canvas);
  for (const group of parts) {
    const part = PAGE.parts[group.name];
    if (!part.name) continue;
    assembly.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(group);
    const [x, y, z] = part.anchor || [0.5, 0.95, 0.5];
    const point = new THREE.Vector3(x, y, z).multiply(b.getSize(new THREE.Vector3())).add(b.min);
    const item = labels.add(group, part.name, { note: part.note || '', anchor: group.worldToLocal(point).toArray() });
    Object.assign(item, { side: part.side, name: part.name, stage: part.stage || 0 });
  }

  // 手机：零件上放编号，名单排在画面下面
  const dots = $('#explode .dots');
  const names = $('#explode .names');
  const order = [...new Set([...labels.items].sort((a, b) => a.stage - b.stage).map((item) => item.name))];
  const mark = (parent, tag, html) => {
    const el = document.createElement(tag);
    el.innerHTML = html;
    parent.append(el);
    return el;
  };
  const rows = order.map((name, i) => mark(names, 'li', `<i>${i + 1}</i><span>${name}</span>`));
  for (const item of labels.items) item.dot = mark(dots, 'i', order.indexOf(item.name) + 1);
  function placeDots() {
    for (const item of labels.items) {
      const v = item.object.localToWorld(item.anchor.clone()).project(camera);
      item.dot.style.transform = `translate(${((v.x + 1) / 2) * W}px, ${((1 - v.y) / 2) * H}px)`;
    }
  }

  const chip = $('#explode .chip');
  let named = false; // 标注或名单已经在画面上时，不用再弹名字
  function tell(group) {
    const part = group && PAGE.parts[group.name];
    for (const item of labels.items) {
      item.focus = item.object === group;
      item.dot.classList.toggle('focus', item.focus);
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
    return { ...c, el };
  });

  // ---- 镜头：拆得越开，退得越远，拆到一半时也不会有零件跑出屏幕 ----
  const STEPS = 12;
  const samples = Array.from({ length: STEPS + 1 }, (_, i) => {
    exploder.set(i / STEPS);
    assembly.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(assembly);
    return { center: b.getCenter(new THREE.Vector3()), size: b.getSize(new THREE.Vector3()), distance: 1 };
  });
  const closed = samples[0];
  let W = 0;
  let H = 0;
  let shape = '';
  function resize() {
    W = canvas.clientWidth;
    H = canvas.clientHeight;
    renderer.setSize(W, H, false);
    camera.aspect = W / H;
    camera.updateProjectionMatrix();
    const now = W / H < 0.85 ? 'tall' : 'wide';
    if (now !== shape) camera.position.copy(controls.target).add(new THREE.Vector3(...PAGE.view[now])); // 竖屏换一个斜一点的角度，更满
    shape = now;

    const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const direction = camera.position.clone().sub(controls.target).normalize();
    const right = new THREE.Vector3(0, 1, 0).cross(direction).normalize();
    const up = direction.clone().cross(right);
    const extent = (size, axis) => (Math.abs(axis.x) * size.x + Math.abs(axis.y) * size.y + Math.abs(axis.z) * size.z) / 2;
    // 竖屏时把零件往上挪，让开下面的名单
    const below = shape === 'tall' && PAGE.labels ? names.offsetHeight : 0;
    if (below) camera.setViewOffset(W, H, 0, below / 2, W, H);
    else camera.clearViewOffset();
    const need = samples.map(({ size }, i) => {
      const side = shape === 'wide' && i > STEPS / 2 ? 1.4 : 1.12; // 横屏两边留出放标注的地方
      const height = (extent(size, up) * 1.35) / tan / (1 - below / H);
      return Math.max((extent(size, right) * side) / (tan * camera.aspect), height) + extent(size, direction);
    });
    samples.forEach((s, i) => (s.distance = Math.max(need[i], need[i - 1] || 0, need[i + 1] || 0)));
    dirty = true;
  }
  const sampleAt = (t) => {
    const x = clamp(t) * STEPS;
    const i = Math.min(STEPS - 1, Math.floor(x));
    return [samples[i], samples[i + 1], x - i];
  };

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
    const keys = PAGE.keys;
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
    const moved = controls.update() || now !== before || p !== frame.p;
    frame.p = p;
    if (!moved && !dirty) return; // 没有变化就不画，手机不发热
    dirty = false;

    exploder.set(now);
    xray.set(within(PAGE.xray, p, 0.04));
    const cut = within(PAGE.cut, p, 0.06);
    const half = closed.size.length() / 2;
    section.set(cut > 0.001 ? half * (1 - cut) : null);

    const away = camera.position.clone().sub(controls.target); // 保留用户转过的角度
    const [a, b, k] = sampleAt(now);
    controls.target.lerpVectors(a.center, b.center, k);
    away.setLength(THREE.MathUtils.lerp(a.distance, b.distance, k));
    camera.position.copy(controls.target).add(away);
    camera.lookAt(controls.target);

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
