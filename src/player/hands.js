// Anime-styled gloved hands: a signed distance field is meshed with surface nets and
// skinned to a skeleton so every finger can curl, spread and grip.
import * as THREE from 'three';
import { toon } from '../render/materials.js';
import { smooth, clamp, lerp } from '../core/utils.js';

const FINGERS = [
  // thumb first, then index → pinky
  { base: [0.028, 0.026, 0.006], dir: [0.55, 0.8, 0.18], lens: [0.04, 0.032, 0.027], radii: [0.0188, 0.0132, 0.0113, 0.0092] },
  { base: [0.029, 0.09, 0.0], dir: [0.03, 1, 0], lens: [0.04, 0.027, 0.023], radii: [0.0114, 0.01, 0.0092, 0.0078] },
  { base: [0.0078, 0.095, 0.001], dir: [0, 1, 0], lens: [0.044, 0.03, 0.024], radii: [0.0117, 0.0103, 0.0094, 0.008] },
  { base: [-0.013, 0.091, 0.0], dir: [-0.02, 1, 0], lens: [0.041, 0.028, 0.023], radii: [0.0112, 0.0098, 0.009, 0.0077] },
  { base: [-0.032, 0.082, -0.001], dir: [-0.05, 1, 0], lens: [0.033, 0.022, 0.02], radii: [0.01, 0.0087, 0.008, 0.0068] },
];

const norm = (a) => {
  const l = Math.hypot(...a);
  return a.map((v) => v / l);
};

function chain(f) {
  const d = norm(f.dir);
  const pts = [f.base];
  let acc = 0;
  for (const len of f.lens) {
    acc += len;
    pts.push([f.base[0] + d[0] * acc, f.base[1] + d[1] * acc, f.base[2] + d[2] * acc]);
  }
  return pts;
}

const CHAINS = FINGERS.map(chain);

// capsule with a radius that varies from a to b; returns distance and projection
function cone(x, y, z, a, b, ra, rb) {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2];
  const px = x - a[0], py = y - a[1], pz = z - a[2];
  const t = clamp((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz), 0, 1);
  return Math.hypot(px - bx * t, py - by * t, pz - bz * t) - (ra + (rb - ra) * t);
}

const smin = (a, b, k) => {
  const h = clamp(0.5 + (0.5 * (b - a)) / k, 0, 1);
  return lerp(b, a, h) - k * h * (1 - h);
};

function palmSDF(x, y, z) {
  const fz = z * 1.38;
  let d = cone(x, y, z * 1.08, [0, -0.05, 0], [0, 0.008, 0], 0.029, 0.0285);
  const heel = [[0.014, 0.012, 0.002], [-0.016, 0.012, 0]];
  for (let i = 1; i <= 4; i++) {
    const base = FINGERS[i].base;
    const from = i <= 2 ? heel[0] : heel[1];
    d = smin(d, cone(x, y, fz, [from[0], from[1], 0], [base[0], base[1] - 0.004, 0], 0.0175, 0.0138), 0.012);
  }
  d = smin(d, cone(x, y, z * 1.12, [0.012, 0.012, 0.007], [0.03, 0.044, 0.011], 0.019, 0.0125), 0.014);
  d = smin(d, cone(x, y, fz, [-0.022, 0.016, 0.004], [-0.031, 0.062, 0.002], 0.016, 0.0115), 0.012);
  return d;
}

function fingerSDF(i, x, y, z) {
  const f = FINGERS[i], c = CHAINS[i];
  let d = 1;
  for (let s = 0; s < 3; s++) d = Math.min(d, cone(x, y, z, c[s], c[s + 1], f.radii[s], f.radii[s + 1]));
  return d;
}

function handSDF(x, y, z) {
  const p = palmSDF(x, y, z);
  let d = p;
  for (let i = 0; i < 5; i++) d = Math.min(d, smin(p, fingerSDF(i, x, y, z), i === 0 ? 0.013 : 0.0075));
  return d;
}

function surfaceNets(sdf, min, max, cell) {
  const n = [0, 1, 2].map((a) => Math.ceil((max[a] - min[a]) / cell) + 1);
  const [nx, ny, nz] = n;
  const vals = new Float32Array(nx * ny * nz);
  const at = (i, j, k) => i + nx * (j + ny * k);
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) vals[at(i, j, k)] = sdf(min[0] + i * cell, min[1] + j * cell, min[2] + k * cell);
  const cellVert = new Int32Array(nx * ny * nz).fill(-1);
  const pos = [];
  const corners = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const v = new Array(8);
  for (let k = 0; k < nz - 1; k++) {
    for (let j = 0; j < ny - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        let mask = 0;
        for (let c = 0; c < 8; c++) {
          const o = corners[c];
          v[c] = vals[at(i + o[0], j + o[1], k + o[2])];
          if (v[c] < 0) mask |= 1 << c;
        }
        if (mask === 0 || mask === 255) continue;
        let sx = 0, sy = 0, sz = 0, count = 0;
        for (const [a, b] of edges) {
          if ((v[a] < 0) === (v[b] < 0)) continue;
          const t = v[a] / (v[a] - v[b]);
          sx += corners[a][0] + (corners[b][0] - corners[a][0]) * t;
          sy += corners[a][1] + (corners[b][1] - corners[a][1]) * t;
          sz += corners[a][2] + (corners[b][2] - corners[a][2]) * t;
          count++;
        }
        cellVert[at(i, j, k)] = pos.length / 3;
        pos.push(min[0] + (i + sx / count) * cell, min[1] + (j + sy / count) * cell, min[2] + (k + sz / count) * cell);
      }
    }
  }
  const index = [];
  const quad = (a, b, c, d, flip) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) index.push(a, c, b, a, d, c);
    else index.push(a, b, c, a, c, d);
  };
  for (let k = 1; k < nz - 1; k++) {
    for (let j = 1; j < ny - 1; j++) {
      for (let i = 1; i < nx - 1; i++) {
        const s = vals[at(i, j, k)] < 0;
        if (s !== (vals[at(i + 1, j, k)] < 0)) quad(cellVert[at(i, j - 1, k - 1)], cellVert[at(i, j, k - 1)], cellVert[at(i, j, k)], cellVert[at(i, j - 1, k)], !s);
        if (s !== (vals[at(i, j + 1, k)] < 0)) quad(cellVert[at(i - 1, j, k - 1)], cellVert[at(i - 1, j, k)], cellVert[at(i, j, k)], cellVert[at(i, j, k - 1)], !s);
        if (s !== (vals[at(i, j, k + 1)] < 0)) quad(cellVert[at(i - 1, j - 1, k)], cellVert[at(i, j - 1, k)], cellVert[at(i, j, k)], cellVert[at(i - 1, j, k)], !s);
      }
    }
  }
  return { pos, index };
}

let cached = null;

function buildHandData() {
  if (cached) return cached;
  const { pos, index } = surfaceNets(handSDF, [-0.058, -0.056, -0.034], [0.108, 0.212, 0.05], 0.0027);
  const count = pos.length / 3;
  const normals = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const skinIndex = new Uint16Array(count * 4);
  const skinWeight = new Float32Array(count * 4);
  const e = 0.0012;
  const skin = new THREE.Color(0xffd3bd), skinDeep = new THREE.Color(0xf2ae9c), nail = new THREE.Color(0xffc2c4);
  const leather = new THREE.Color(0x35275c), leatherDark = new THREE.Color(0x241a42), gold = new THREE.Color(0xffc766);
  const c = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    const nx = handSDF(x + e, y, z) - handSDF(x - e, y, z);
    const ny = handSDF(x, y + e, z) - handSDF(x, y - e, z);
    const nz = handSDF(x, y, z + e) - handSDF(x, y, z - e);
    const l = Math.hypot(nx, ny, nz) || 1;
    normals.set([nx / l, ny / l, nz / l], i * 3);

    // nearest finger and distance along it
    let fi = -1, fd = 1;
    for (let f = 0; f < 5; f++) {
      const d = fingerSDF(f, x, y, z);
      if (d < fd) { fd = d; fi = f; }
    }
    const f = FINGERS[fi];
    const dir = norm(f.dir);
    const s = (x - f.base[0]) * dir[0] + (y - f.base[1]) * dir[1] + (z - f.base[2]) * dir[2];
    const onFinger = fd < palmSDF(x, y, z) + 0.0035 && s > -0.012;
    const [l0, l1] = f.lens;
    const bone = (j) => 1 + fi * 3 + j;
    let a = 0, b = 0, w = 0;
    if (onFinger) {
      const edge = fi === 0 ? 0.018 : 0.011;
      if (s < edge) { a = 0; b = bone(0); w = smooth(-0.012, edge, s); }
      else if (s < l0 - 0.008) { a = b = bone(0); w = 1; }
      else if (s < l0 + 0.008) { a = bone(0); b = bone(1); w = smooth(l0 - 0.008, l0 + 0.008, s); }
      else if (s < l0 + l1 - 0.007) { a = b = bone(1); w = 1; }
      else { a = bone(1); b = bone(2); w = smooth(l0 + l1 - 0.007, l0 + l1 + 0.007, s); }
    }
    skinIndex.set([a, b, 0, 0], i * 4);
    skinWeight.set([1 - w, w, 0, 0], i * 4);

    // fingerless leather glove
    const cut = fi === 0 ? l0 * 1.05 : l0 * 0.6;
    if (onFinger && s > cut) {
      c.copy(skin);
      const tip = smooth(l0 + l1 + 0.006, l0 + l1 + f.lens[2], s);
      c.lerp(skinDeep, tip * 0.45);
      if (s > l0 + l1 + 0.006 && s < l0 + l1 + f.lens[2] + 0.002 && nz / l < -0.7) c.copy(nail);
      if (z > f.base[2] + 0.002 && Math.abs(s - l0) < 0.0022) c.lerp(skinDeep, 0.8);
      if (s < cut + 0.0045) c.copy(gold);
    } else {
      c.copy(leather);
      if (nz / l > 0.2) c.copy(leatherDark);
      // golden stitching and a back-of-hand sigil
      if (nz / l < -0.5) {
        const r = Math.hypot(x, (y - 0.045) * 0.85);
        if (Math.abs(r - 0.019) < 0.0022 || r < 0.0045) c.copy(gold);
      }
      if (y < -0.034) c.copy(gold);
    }
    colors.set([c.r, c.g, c.b], i * 3);
  }
  // make every triangle face outward
  const tri = new THREE.Vector3(), u = new THREE.Vector3(), v = new THREE.Vector3();
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, d] = [index[i], index[i + 1], index[i + 2]];
    u.set(pos[b * 3] - pos[a * 3], pos[b * 3 + 1] - pos[a * 3 + 1], pos[b * 3 + 2] - pos[a * 3 + 2]);
    v.set(pos[d * 3] - pos[a * 3], pos[d * 3 + 1] - pos[a * 3 + 1], pos[d * 3 + 2] - pos[a * 3 + 2]);
    tri.crossVectors(u, v);
    const dot = tri.x * normals[a * 3] + tri.y * normals[a * 3 + 1] + tri.z * normals[a * 3 + 2];
    if (dot < 0) { index[i + 1] = d; index[i + 2] = b; }
  }
  cached = { pos: new Float32Array(pos), normals, colors, skinIndex, skinWeight, index };
  return cached;
}

const GRIP_CURL = [null, [0.9, 1.22, 1.05], [0.98, 1.25, 1.05], [1.04, 1.28, 1.0], [1.12, 1.3, 1.0]];
const THUMB_OPEN = [[0.58, 0.78, 0.22], [0.42, 0.88, 0.22], [0.3, 0.93, 0.2]];
const THUMB_GRIP = [[0.36, 0.55, 0.75], [-0.28, 0.74, 0.6], [-0.62, 0.74, 0.22]];

const armTmp = new THREE.Vector3();
const armQ = new THREE.Quaternion();

export class Hand {
  constructor(side = 1) {
    this.side = side; // +1 right, -1 left
    const data = buildHandData();
    const geo = new THREE.BufferGeometry();
    const pos = data.pos.slice(), nor = data.normals.slice(), index = data.index.slice();
    if (side < 0) {
      for (let i = 0; i < pos.length; i += 3) { pos[i] *= -1; nor[i] *= -1; }
      for (let i = 0; i < index.length; i += 3) [index[i + 1], index[i + 2]] = [index[i + 2], index[i + 1]];
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(data.colors, 3));
    geo.setAttribute('skinIndex', new THREE.BufferAttribute(data.skinIndex, 4));
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(data.skinWeight, 4));
    geo.setIndex(index);

    const wrist = new THREE.Bone();
    const bones = [wrist];
    this.fingers = FINGERS.map((f) => {
      const dir = norm(f.dir);
      const list = [];
      let parent = wrist;
      for (let j = 0; j < 3; j++) {
        const b = new THREE.Bone();
        if (j === 0) b.position.set(f.base[0] * side, f.base[1], f.base[2]);
        else b.position.set(dir[0] * f.lens[j - 1] * side, dir[1] * f.lens[j - 1], dir[2] * f.lens[j - 1]);
        parent.add(b);
        parent = b;
        list.push(b);
        bones.push(b);
      }
      return list;
    });
    const mesh = new THREE.SkinnedMesh(geo, toon({ vertexColors: true }, 0.42));
    mesh.add(wrist);
    mesh.updateMatrixWorld(true);
    mesh.bind(new THREE.Skeleton(bones));
    mesh.frustumCulled = false;
    this.mesh = mesh;
    this.group = new THREE.Group();
    this.group.add(mesh);
    this.buildSleeve();
    this.curl = -1;
    this.pose(0, 0);
  }

  buildSleeve() {
    const s = this.side;
    const dir = new THREE.Vector3(-0.36 * s, -0.93, -0.03).normalize();
    const arm = new THREE.Group();
    arm.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    arm.position.set(0, -0.022, 0);
    const leather = toon({ color: 0x2c2150 }, 0.5);
    const robe = toon({ color: 0x4a2f86, side: THREE.DoubleSide }, 0.55);
    const inner = toon({ color: 0x8a2f6a, side: THREE.BackSide }, 0.2);
    const gold = toon({ color: 0xffc766, emissive: 0x50300c }, 0.8);
    const lathe = (pts, mat, seg = 28) => new THREE.Mesh(new THREE.LatheGeometry(pts.map((p) => new THREE.Vector2(...p)), seg), mat);
    arm.add(lathe([[0.0295, 0.0], [0.031, 0.03], [0.0355, 0.08], [0.04, 0.13], [0.042, 0.2]], leather));
    for (const [y, r] of [[0.012, 0.0312], [0.028, 0.0318], [0.108, 0.0388]]) {
      const t = new THREE.Mesh(new THREE.TorusGeometry(r, 0.0028, 8, 36), gold);
      t.rotation.x = Math.PI / 2;
      t.position.y = y;
      arm.add(t);
    }
    // flared robe sleeve with trim
    const cuffPts = [[0.055, 0.112], [0.056, 0.14], [0.052, 0.2], [0.062, 0.3], [0.082, 0.44], [0.09, 0.62]];
    arm.add(lathe(cuffPts, robe));
    arm.add(lathe(cuffPts.map(([r, y]) => [r - 0.0035, y]), inner));
    for (const [y, r, w] of [[0.114, 0.0556, 0.0042], [0.15, 0.0562, 0.0022]]) {
      const t = new THREE.Mesh(new THREE.TorusGeometry(r, w, 8, 40), gold);
      t.rotation.x = Math.PI / 2;
      t.position.y = y;
      arm.add(t);
    }
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.0058), gold);
      gem.scale.set(1, 1.7, 0.4);
      gem.position.set(Math.cos(a) * 0.056, 0.132, Math.sin(a) * 0.056);
      gem.rotation.y = -a + Math.PI / 2;
      arm.add(gem);
    }
    this.gemMaterial = new THREE.MeshBasicMaterial({ color: 0xff8844 });
    const stone = new THREE.Mesh(new THREE.OctahedronGeometry(0.0105), this.gemMaterial);
    stone.scale.set(1, 1.5, 0.7);
    stone.position.set(0, 0.062, -0.036);
    arm.add(stone);
    const setting = new THREE.Mesh(new THREE.TorusGeometry(0.012, 0.0024, 8, 24), gold);
    setting.scale.y = 1.4;
    setting.position.set(0, 0.062, -0.035);
    arm.add(setting);
    this.group.add(arm);
    this.arm = arm;
    this.armRest = dir;
    this.armRestQ = arm.quaternion.clone();
  }

  // swing the forearm back towards the shoulder so it never enters from the top of the screen
  aimArm(shoulder, weight = 0.9) {
    this.group.updateWorldMatrix(true, false);
    const want = armTmp.set(0, -0.022, 0).applyMatrix4(this.group.matrixWorld).sub(shoulder).negate().normalize();
    this.group.getWorldQuaternion(armQ).invert();
    want.applyQuaternion(armQ);
    want.lerpVectors(this.armRest, want, weight).normalize();
    this.arm.quaternion.setFromUnitVectors(this.armRest, want).multiply(this.armRestQ);
  }

  // curl 0 = open, 1 = closed around a staff; spread fans the fingers
  pose(curl, spread = 0, wiggle = 0, time = 0) {
    const s = this.side;
    for (let f = 1; f < 5; f++) {
      const bones = this.fingers[f];
      const w = wiggle ? Math.sin(time * 2.2 + f * 0.9) * wiggle : 0;
      const c = clamp(curl + w + (curl < 0.6 ? (f - 2.5) * 0.04 : 0), 0, 1.15);
      for (let j = 0; j < 3; j++) bones[j].rotation.x = GRIP_CURL[f][j] * c + (j === 0 ? 0.04 : 0.1) * (1 - c);
      bones[0].rotation.z = -spread * (2.4 - f) * 0.14 * s * (1 - c * 0.7);
    }
    const t = clamp(curl, 0, 1);
    const parentQ = new THREE.Quaternion();
    const rest = new THREE.Vector3(...norm(FINGERS[0].dir));
    rest.x *= s;
    const target = new THREE.Vector3(), local = new THREE.Vector3(), open = new THREE.Vector3(), grip = new THREE.Vector3();
    for (let j = 0; j < 3; j++) {
      open.fromArray(norm(THUMB_OPEN[j]));
      grip.fromArray(norm(THUMB_GRIP[j]));
      open.x += spread * 0.25;
      target.copy(open).normalize().lerp(grip, t).normalize();
      target.x *= s;
      local.copy(target).applyQuaternion(parentQ.clone().invert());
      const q = this.fingers[0][j].quaternion.setFromUnitVectors(rest, local);
      parentQ.multiply(q);
    }
  }
}

// orientation from the direction the fingers point and the direction the palm faces
export function handQuaternion(fingerDir, palmDir, out = new THREE.Quaternion()) {
  const y = new THREE.Vector3(...fingerDir).normalize();
  const z = new THREE.Vector3(...palmDir);
  z.addScaledVector(y, -z.dot(y)).normalize();
  const x = new THREE.Vector3().crossVectors(y, z);
  return out.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}
