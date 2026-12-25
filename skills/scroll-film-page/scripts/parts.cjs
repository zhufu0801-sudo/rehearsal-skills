#!/usr/bin/env node
// 看一个三维模型里有哪些块：每块在整台里标成橙色，旁边再单独放大，下面写编号。
// 从设计软件导出的模型常常没有名字，不看图就不知道哪一块是什么。
//
//   node parts.cjs <模型.glb> [输出文件夹]
//
// 输出 parts-1.jpg（块多时有好几张）和 parts.txt（编号、名字、位置、大小）。
// 编号直接写进 config.js 的 parts：'#12'；几块合成一个零件：nodes: ['#12', '#15']。
'use strict';
const fs = require('fs');
const http = require('http');
const path = require('path');
const { launch } = require('./browser.cjs');
const { need } = require('./libs.cjs');

const [model, out = 'model-parts'] = process.argv.slice(2);
if (!model || !fs.existsSync(model)) {
  console.error('用法：node parts.cjs <模型.glb> [输出文件夹]');
  process.exit(2);
}

// 在浏览器里跑：读模型，算每块的位置和大小，画总表
async function look() {
  const THREE = await import('three');
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  const { listNodes } = await import('/nodes.js');
  const gltf = await new GLTFLoader().loadAsync('/model');
  const model = gltf.scene;
  model.updateMatrixWorld(true);

  const pieces = [];
  const whole = new THREE.Box3();
  const at = new THREE.Vector3();
  const nodes = listNodes(gltf);
  const known = new Set(nodes.map((n) => n.object));
  const nameOf = new Map(nodes.map((n) => [n.object, n.name]));
  for (const { id, name, object: o } of nodes) {
    const meshes = o.isMesh ? [o] : o.children.filter((c) => c.isMesh && !known.has(c));
    if (!meshes.length) continue;
    const box = new THREE.Box3();
    let points = 0;
    for (const mesh of meshes) {
      const position = mesh.geometry.attributes.position;
      points += position.count;
      for (let i = 0; i < position.count; i++) box.expandByPoint(at.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld));
    }
    whole.union(box);
    const parents = [];
    for (let p = o.parent; p; p = p.parent) if (nameOf.get(p)) parents.unshift(nameOf.get(p));
    pieces.push({ id, name, parents, meshes, box, points, carries: o.children.some((c) => known.has(c)) });
  }
  if (!pieces.length) return { pieces: [], sheets: [] };

  const size = whole.getSize(new THREE.Vector3());
  const center = whole.getCenter(new THREE.Vector3());
  const unit = Math.max(size.x, size.y, size.z);
  const round = (v) => v.toArray().map((x) => Math.round((x / unit) * 1000) / 1000);
  for (const p of pieces) {
    p.size = round(p.box.getSize(new THREE.Vector3()));
    p.center = round(p.box.getCenter(new THREE.Vector3()).sub(center));
  }
  // 点数和大小都一样的，当成同一种零件（螺丝、滚珠）
  const kinds = new Map();
  for (const p of pieces) {
    const key = `${p.points}|${[...p.size].sort().join()}`;
    if (!kinds.has(key)) kinds.set(key, []);
    kinds.get(key).push(p);
  }
  const volume = ([p]) => p.size[0] * p.size[1] * p.size[2];
  const list = [...kinds.values()].sort((a, b) => volume(b) - volume(a));

  const S = 220; // 一格里每张小图多大
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(S, S);
  renderer.setClearColor('#f4f3f0');
  const scene = new THREE.Scene();
  scene.add(model, new THREE.HemisphereLight('#ffffff', '#9a958c', 2.2));
  const sun = new THREE.DirectionalLight('#ffffff', 2.4);
  sun.position.set(1, 2, 1.5);
  scene.add(sun);
  const both = { side: THREE.DoubleSide };
  const ghost = new THREE.MeshStandardMaterial({ color: '#7d8790', transparent: true, opacity: 0.1, depthWrite: false, ...both });
  const hot = new THREE.MeshStandardMaterial({ color: '#ec6a1c', roughness: 0.55, transparent: true, ...both });
  const camera = new THREE.PerspectiveCamera(28, 1, unit / 1000, unit * 50);
  const direction = new THREE.Vector3(0.7, 0.55, 1).normalize();
  const right = new THREE.Vector3(0, 1, 0).cross(direction).normalize();
  const up = direction.clone().cross(right);
  const tan = Math.tan((camera.fov * Math.PI) / 360);
  const shoot = (box) => {
    const target = box.getCenter(new THREE.Vector3());
    const half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
    // 八个角都在画面里的最近距离
    let distance = 0;
    for (let i = 0; i < 8; i++) {
      at.set(i & 1 ? half.x : -half.x, i & 2 ? half.y : -half.y, i & 4 ? half.z : -half.z);
      distance = Math.max(distance, at.dot(direction) + Math.max(Math.abs(at.dot(right)), Math.abs(at.dot(up))) / tan);
    }
    camera.position.copy(target).addScaledVector(direction, distance * 1.05 || unit / 100);
    camera.lookAt(target);
    renderer.render(scene, camera);
    return renderer.domElement;
  };
  const meshes = pieces.flatMap((p) => p.meshes);

  const COLUMNS = 4;
  const PER_SHEET = 40;
  const [w, h] = [S * 2 + 12, S + 44];
  const sheets = [];
  for (let from = 0; from < list.length; from += PER_SHEET) {
    const some = list.slice(from, from + PER_SHEET);
    const sheet = document.createElement('canvas');
    sheet.width = COLUMNS * w;
    sheet.height = Math.ceil(some.length / COLUMNS) * h;
    const c = sheet.getContext('2d');
    c.fillStyle = '#ffffff';
    c.fillRect(0, 0, sheet.width, sheet.height);
    for (const [i, kind] of some.entries()) {
      const x = (i % COLUMNS) * w;
      const y = Math.floor(i / COLUMNS) * h;
      const mine = new Set(kind.flatMap((p) => p.meshes));
      for (const mesh of meshes) {
        mesh.material = mine.has(mesh) ? hot : ghost;
        mesh.renderOrder = mine.has(mesh) ? 1 : 0;
        mesh.visible = true;
        mesh.layers.enable(0);
      }
      c.drawImage(shoot(whole), x, y + 34, S, S);
      const first = new Set(kind[0].meshes);
      for (const mesh of meshes) if (!first.has(mesh)) mesh.layers.disable(0);
      c.drawImage(shoot(kind[0].box), x + S, y + 34, S, S);
      c.fillStyle = '#1d1c1a';
      c.font = 'bold 22px sans-serif';
      const title = `${kind[0].id}${kind.length > 1 ? ` ×${kind.length}` : ''}`;
      c.fillText(title, x + 8, y + 25);
      const shift = c.measureText(title).width + 20;
      c.font = '16px sans-serif';
      c.fillStyle = '#5a564f';
      c.fillText(kind[0].name || kind[0].parents.at(-1) || '', x + shift, y + 24, w - shift - 12);
    }
    sheets.push(sheet.toDataURL('image/jpeg', 0.88));
  }
  const plain = list.map((kind) =>
    kind.map(({ id, name, parents, size, center, carries }) => ({ id, name, parents, size, center, carries })),
  );
  return { sheets, kinds: plain, count: pieces.length, size: round(size) };
}

function text({ kinds, count, size }) {
  const longest = ['左右', '上下', '前后'][size.indexOf(Math.max(...size))];
  const lines = [
    `${path.basename(model)}：${count} 块，${kinds.length} 种形状，最长的是${longest}方向。整台大小 [${size}]`,
    '位置和大小：[左右, 上下, 前后]，整台中心是 0，整台最长边是 1，和 config.js 里 explode 的单位一样。',
    '',
  ];
  for (const kind of kinds) {
    const [p] = kind;
    const more = kind.length > 1 ? ` ×${kind.length}` : '';
    lines.push(`${p.id}${more}${p.name ? `　名字：${p.name}` : ''}${p.parents.length ? `　在「${p.parents.join(' / ')}」里` : ''}`);
    lines.push(
      `    大小 [${p.size}]　位置 ${kind
        .slice(0, 12)
        .map((x) => `[${x.center}]`)
        .join(' ')}${kind.length > 12 ? ' ……' : ''}`,
    );
    if (kind.length > 1) lines.push(`    nodes: [${kind.map((x) => `'${x.id}'`).join(', ')}]`);
    const carries = kind.filter((x) => x.carries);
    if (carries.length) lines.push(`    ${carries.map((x) => x.id).join('、')} 下面还挂着别的块，动它时会一起动`);
  }
  return `${lines.join('\n')}\n`;
}

async function main() {
  const three = path.join(need('three'), 'three');
  const files = { '/model': model, '/nodes.js': path.join(__dirname, '../assets/explode/nodes.js') };
  const imports = { three: '/three/build/three.module.js', 'three/addons/': '/three/examples/jsm/' };
  const page = `<!doctype html><meta charset="utf-8"><script type="importmap">${JSON.stringify({ imports })}</script>`;
  const server = http.createServer((request, response) => {
    const url = decodeURIComponent(request.url.split('?')[0]);
    if (url === '/') return response.writeHead(200, { 'content-type': 'text/html' }).end(page);
    const file = files[url] || path.join(three, url.replace(/^\/three\//, '/'));
    if (!files[url] && (!file.startsWith(three) || !fs.existsSync(file))) return response.writeHead(404).end();
    response.writeHead(200, { 'content-type': url === '/model' ? 'model/gltf-binary' : 'text/javascript' });
    return fs.createReadStream(file).pipe(response);
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const browser = await launch();
  try {
    const tab = await browser.newPage();
    await tab.goto(`http://127.0.0.1:${server.address().port}/`);
    const result = await tab.evaluate(look);
    if (!result.count) throw new Error('模型里没有能显示的块');
    fs.mkdirSync(out, { recursive: true });
    result.sheets.forEach((s, i) => fs.writeFileSync(path.join(out, `parts-${i + 1}.jpg`), Buffer.from(s.split(',')[1], 'base64')));
    fs.writeFileSync(path.join(out, 'parts.txt'), text(result));
    console.log(
      `${result.count} 块，${result.kinds.length} 种形状。图：${result.sheets.map((_, i) => path.join(out, `parts-${i + 1}.jpg`)).join('、')}　清单：${path.join(out, 'parts.txt')}`,
    );
    if (result.count === 1) console.log('整个模型只有一块，拆不开：回到建模软件里分开，或者改用 A 连续画面。');
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((e) => {
  const draco = /DRACO/i.test(e.message);
  console.error(`✗ ${draco ? '模型用了 Draco 压缩，读不了。在建模软件里重新导出，关掉压缩' : e.message.split('\n')[0]}`);
  process.exit(1);
});
