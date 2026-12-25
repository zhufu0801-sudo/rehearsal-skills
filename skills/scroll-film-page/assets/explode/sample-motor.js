// 例子用的模型：一台感应电机，全部用代码搭出来，八个零件。换成自己的模型后，这个文件可以删掉。
// 来自 open-3d-skills 的 exploded-view/assets/demo/motor.js（MIT，© 2026 exploraX），只留下搭零件的部分。
import * as THREE from 'three';

// every part gets its own materials, so x-ray and hover highlight touch only that part
const mat = (o) => new THREE.MeshPhysicalMaterial({ roughness: 0.45, metalness: 0.3, ...o });
const PAINT = { color: '#35556e', roughness: 0.42, metalness: 0.25, clearcoat: 0.6, clearcoatRoughness: 0.3 };
const STEEL = { color: '#b9bdc2', roughness: 0.32, metalness: 0.9 };
const COPPER = { color: '#c26b32', roughness: 0.35, metalness: 0.95 };
const ALU = { color: '#d5d8db', roughness: 0.38, metalness: 0.85 };

// lathe around the X axis (the shaft): profile [[radius, x], ...]
function latheX(points, segs = 64) {
  const g = new THREE.LatheGeometry(
    points.map(([r, x]) => new THREE.Vector2(r, x)),
    segs,
  );
  g.rotateZ(-Math.PI / 2);
  return g;
}
const mesh = (g, m) => {
  const o = new THREE.Mesh(g, m);
  o.castShadow = o.receiveShadow = true;
  return o;
};
function ring(geometry, material, n, place) {
  const im = new THREE.InstancedMesh(geometry, material, n);
  const m4 = new THREE.Matrix4(),
    q = new THREE.Quaternion(),
    p = new THREE.Vector3(),
    s = new THREE.Vector3(1, 1, 1);
  let k = 0;
  for (let i = 0; i < n; i++) if (place(i, p, q) !== false) im.setMatrixAt(k++, m4.compose(p, q, s)); // 返回 false 的位置空着
  im.count = k;
  im.castShadow = im.receiveShadow = true;
  return im;
}
const aroundX = (a) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), a);

const motor = new THREE.Group();
const part = (name, opts = {}) => {
  const g = new THREE.Group();
  g.name = name;
  Object.assign(g.userData, opts);
  motor.add(g);
  return g;
};

// housing: finned shell, feet and terminal box
const housing = part('housing', { shell: true, stage: 0, explode: [0, 0.32, 0] });
const hMat = mat(PAINT);
housing.add(
  mesh(
    latheX([
      [0.105, -0.15],
      [0.12, -0.15],
      [0.12, 0.15],
      [0.105, 0.15],
      [0.105, -0.15],
    ]),
    hMat,
  ),
);
housing.add(
  ring(new THREE.BoxGeometry(0.27, 0.018, 0.005), hMat, 26, (i, p, q) => {
    const a = (i / 26) * Math.PI * 2;
    if (Math.abs(Math.sin(a)) > 0.93 && Math.cos(a) < 0) return false;
    q.copy(aroundX(a));
    p.set(0, Math.cos(a) * 0.128, Math.sin(a) * 0.128);
  }),
);
for (const z of [-0.085, 0.085]) {
  const f = mesh(new THREE.BoxGeometry(0.24, 0.05, 0.05), hMat);
  f.position.set(0, -0.138, z);
  housing.add(f);
}
const tbox = mesh(new THREE.BoxGeometry(0.09, 0.05, 0.08), hMat);
tbox.position.set(0.02, 0.145, 0);
housing.add(tbox);
const tlid = mesh(new THREE.BoxGeometry(0.096, 0.008, 0.086), mat(PAINT));
tlid.position.set(0.02, 0.173, 0);
housing.add(tlid);

// stator: laminated core and copper windings
const stator = part('stator', { stage: 1, explode: [0, 0, 0] });
stator.add(
  mesh(
    latheX([
      [0.074, -0.1],
      [0.103, -0.1],
      [0.103, 0.1],
      [0.074, 0.1],
      [0.074, -0.1],
    ]),
    mat({ color: '#6e737a', roughness: 0.55, metalness: 0.7 }),
  ),
);
const cu = mat(COPPER);
for (const x of [-0.108, 0.108])
  stator.add(
    ring(new THREE.TorusGeometry(0.016, 0.0065, 10, 20), cu, 12, (i, p, q) => {
      const a = (i / 12) * Math.PI * 2;
      q.copy(aroundX(a)).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2));
      p.set(x, Math.cos(a) * 0.086, Math.sin(a) * 0.086);
    }),
  );

// rotor with skewed bars, on the shaft
const rotor = part('rotor', { stage: 2, explode: [0.42, 0, 0] });
rotor.add(
  mesh(
    latheX([
      [0.001, -0.095],
      [0.068, -0.095],
      [0.068, 0.095],
      [0.001, 0.095],
    ]),
    mat({ color: '#80868d', roughness: 0.5, metalness: 0.8 }),
  ),
);
rotor.add(
  ring(new THREE.BoxGeometry(0.19, 0.006, 0.01), mat(ALU), 22, (i, p, q) => {
    const a = (i / 22) * Math.PI * 2;
    q.copy(aroundX(a)).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.12));
    p.set(0, Math.cos(a) * 0.069, Math.sin(a) * 0.069);
  }),
);
const shaft = mesh(
  latheX(
    [
      [0.001, -0.24],
      [0.014, -0.24],
      [0.014, 0.3],
      [0.012, 0.31],
      [0.012, 0.34],
      [0.001, 0.34],
    ],
    32,
  ),
  mat(STEEL),
);
rotor.add(shaft);

// bearings: outer race, inner race, balls
function bearing(name, x, explodeX) {
  const b = part(name, { stage: 1, explode: [explodeX, 0, 0] });
  const s = mat(STEEL);
  b.add(
    mesh(
      latheX([
        [0.026, x - 0.008],
        [0.032, x - 0.008],
        [0.032, x + 0.008],
        [0.026, x + 0.008],
        [0.026, x - 0.008],
      ]),
      s,
    ),
  );
  b.add(
    mesh(
      latheX([
        [0.014, x - 0.008],
        [0.019, x - 0.008],
        [0.019, x + 0.008],
        [0.014, x + 0.008],
        [0.014, x - 0.008],
      ]),
      s,
    ),
  );
  b.add(
    ring(new THREE.SphereGeometry(0.0045, 12, 8), s, 9, (i, p) => {
      const a = (i / 9) * Math.PI * 2;
      p.set(x, Math.cos(a) * 0.0225, Math.sin(a) * 0.0225);
    }),
  );
  return b;
}
const frontBearing = bearing('front bearing', 0.16, 0.6);
const rearBearing = bearing('rear bearing', -0.16, -0.22);

// end shields with bolts
function endShield(name, x, dir, explodeX) {
  const e = part(name, { shell: true, stage: 0, explode: [explodeX, 0, 0] });
  const m = mat({ ...PAINT, color: '#3d6079' });
  const prof = [
    [0.033, x],
    [0.12, x],
    [0.12, x + dir * 0.012],
    [0.06, x + dir * 0.022],
    [0.045, x + dir * 0.03],
    [0.033, x + dir * 0.03],
    [0.033, x],
  ];
  e.add(mesh(latheX(dir > 0 ? prof : prof.reverse()), m)); // keep the winding (and normals) outward on both ends
  e.add(
    ring(new THREE.CylinderGeometry(0.006, 0.006, 0.012, 6).rotateZ(Math.PI / 2), mat(STEEL), 4, (i, p) => {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      p.set(x + dir * 0.012, Math.cos(a) * 0.108, Math.sin(a) * 0.108);
    }),
  );
  return e;
}
const frontShield = endShield('front shield', 0.15, 1, 0.84);
const rearShield = endShield('rear shield', -0.15, -1, -0.32);

// cooling fan and its cover
const fan = part('fan', { stage: 1, explode: [-0.46, 0, 0] });
const fm = mat({ color: '#2b2f33', roughness: 0.6, metalness: 0.1 });
fan.add(
  mesh(
    latheX([
      [0.016, -0.215],
      [0.03, -0.215],
      [0.03, -0.195],
      [0.016, -0.195],
    ]),
    fm,
  ),
);
fan.add(
  ring(new THREE.BoxGeometry(0.004, 0.075, 0.03), fm, 10, (i, p, q) => {
    const a = (i / 10) * Math.PI * 2;
    q.copy(aroundX(a)).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.35));
    p.set(-0.205, Math.cos(a) * 0.065, Math.sin(a) * 0.065);
  }),
);
const cover = part('fan cover', { shell: true, stage: 0, explode: [-0.62, 0, 0] });
const cm = mat({ ...PAINT, color: '#2f4b60' });
cover.add(
  mesh(
    latheX([
      [0.118, -0.16],
      [0.12, -0.16],
      [0.12, -0.235],
      [0.1, -0.25],
      [0.05, -0.255],
      [0.048, -0.25],
      [0.098, -0.245],
      [0.116, -0.232],
      [0.118, -0.16],
    ]),
    cm,
  ),
);

export { motor };
