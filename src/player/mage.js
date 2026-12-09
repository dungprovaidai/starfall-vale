// The mage herself: a skinned, outlined anime figure with a painted face, layered hair,
// witch's hat, coat, boots, articulated gloves and the Starfall staff. `apply` solves a pose
// (see mageAnim.js) onto the skeleton with two-bone IK for arms and legs.
import * as THREE from 'three';
import { toon } from '../render/materials.js';
import { Hand, handQuaternion } from './hands.js';
import { Staff, CRYSTAL_Y } from './staff.js';
import { F } from './magePose.js';
import { clamp, TAU } from '../core/utils.js';

export const STAFF_SCALE = 1.42;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const C = (h) => new THREE.Color(h);
const Y = V(0, 1, 0);

export const COL = {
  skin: C(0xffd9c6), coat: C(0x3c2976), coatDeep: C(0x2a1c58), lining: C(0xa8326f), gold: C(0xffc766),
  leather: C(0x35203a), tights: C(0x241a3c), blouse: C(0xeee6ff), hairRoot: C(0x9d8be0), hair: C(0xd6ccff), hairTip: C(0xf3e6ff),
};

// bind pose, character space: feet at the origin, facing -Z, right hand towards +X
const BONES = [
  ['hips', null, 0, 0.92, 0], ['spine', 'hips', 0, 0.1, 0], ['chest', 'spine', 0, 0.15, 0], ['neck', 'chest', 0, 0.23, 0], ['head', 'neck', 0, 0.08, 0],
  ['uArmR', 'chest', 0.15, 0.185, 0], ['fArmR', 'uArmR', 0, -0.262, 0], ['handR', 'fArmR', 0, -0.248, 0],
  ['uArmL', 'chest', -0.15, 0.185, 0], ['fArmL', 'uArmL', 0, -0.262, 0], ['handL', 'fArmL', 0, -0.248, 0],
  ['thighR', 'hips', 0.082, -0.02, 0], ['shinR', 'thighR', 0, -0.43, 0], ['footR', 'shinR', 0, -0.41, 0],
  ['thighL', 'hips', -0.082, -0.02, 0], ['shinL', 'thighL', 0, -0.43, 0], ['footL', 'shinL', 0, -0.41, 0],
];
const BI = Object.fromEntries(BONES.map((b, i) => [b[0], i]));
const ARM = [0.262, 0.248], LEG = [0.43, 0.41];

// builds one skinned mesh out of lofted elliptical rings
class Skin {
  constructor() { this.pos = []; this.col = []; this.si = []; this.sw = []; this.idx = []; }

  // rings: {x, y, z, rx, rz, w: {bone: weight} | fn(angle), c: Color | fn(angle), dy?: fn(angle)}
  // angle 0 is the character's right, PI/2 the back, 3PI/2 the front
  loft(rings, seg = 20) {
    const base = this.pos.length / 3;
    for (const r of rings) {
      for (let j = 0; j < seg; j++) {
        const a = (j / seg) * TAU;
        this.pos.push((r.x || 0) + Math.cos(a) * r.rx, r.y + (r.dy ? r.dy(a) : 0), (r.z || 0) + Math.sin(a) * r.rz);
        const c = typeof r.c === 'function' ? r.c(a) : r.c;
        this.col.push(c.r, c.g, c.b);
        const w = Object.entries(typeof r.w === 'function' ? r.w(a) : r.w).slice(0, 4);
        for (let k = 0; k < 4; k++) {
          this.si.push(w[k] ? BI[w[k][0]] : 0);
          this.sw.push(w[k] ? w[k][1] : 0);
        }
      }
    }
    const down = rings.at(-1).y < rings[0].y;
    for (let i = 0; i < rings.length - 1; i++) {
      for (let j = 0; j < seg; j++) {
        const a = base + i * seg + j, b = base + i * seg + ((j + 1) % seg), c = a + seg, d = b + seg;
        if (down) this.idx.push(a, b, c, b, d, c);
        else this.idx.push(a, c, b, b, c, d);
      }
    }
  }

  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.sw, 4));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    return g;
  }
}

const front = (a, half) => Math.abs(Math.atan2(Math.sin(a - Math.PI * 1.5), Math.cos(a - Math.PI * 1.5))) < half;

function buildBody() {
  const s = new Skin();
  const { skin, coat, coatDeep, lining, gold, leather, tights, blouse } = COL;
  const bodice = (a) => (front(a, 0.3) ? blouse : front(a, 0.5) ? gold : coat);
  // torso
  s.loft([
    { y: 0.86, rx: 0.1, rz: 0.075, w: { hips: 1 }, c: tights },
    { y: 0.93, rx: 0.12, rz: 0.092, w: { hips: 1 }, c: coatDeep },
    { y: 1.01, rx: 0.088, rz: 0.068, w: { hips: 0.5, spine: 0.5 }, c: bodice },
    { y: 1.07, rx: 0.086, rz: 0.066, w: { spine: 1 }, c: bodice },
    { y: 1.16, rx: 0.106, rz: 0.08, w: { spine: 0.4, chest: 0.6 }, c: bodice },
    { y: 1.235, rx: 0.12, rz: 0.092, z: -0.006, w: { chest: 1 }, c: bodice },
    { y: 1.31, rx: 0.128, rz: 0.076, w: { chest: 1 }, c: bodice },
    { y: 1.37, rx: 0.118, rz: 0.056, w: { chest: 1 }, c: coat },
    { y: 1.405, rx: 0.045, rz: 0.04, w: { chest: 1 }, c: coat },
  ], 28);
  s.loft([
    { y: 1.38, rx: 0.036, rz: 0.036, w: { chest: 1 }, c: skin },
    { y: 1.44, rx: 0.031, rz: 0.031, w: { neck: 1 }, c: skin },
    { y: 1.54, rx: 0.033, rz: 0.033, w: { neck: 0.3, head: 0.7 }, c: skin },
  ], 16);
  // belt
  s.loft([
    { y: 0.985, rx: 0.097, rz: 0.077, w: { hips: 0.7, spine: 0.3 }, c: gold },
    { y: 0.993, rx: 0.099, rz: 0.079, w: { hips: 0.7, spine: 0.3 }, c: leather },
    { y: 1.03, rx: 0.095, rz: 0.075, w: { hips: 0.5, spine: 0.5 }, c: leather },
    { y: 1.038, rx: 0.093, rz: 0.073, w: { hips: 0.5, spine: 0.5 }, c: gold },
  ], 28);
  // flared skirt of the coat: follows the thighs more towards the hem
  const skirt = (y, rx, rz, t, c) => ({
    y, rx, rz, c,
    dy: (a) => (front(a, 0.7) ? 0.025 * t : 0) + Math.sin(a * 8) * 0.012 * t,
    w: (a) => {
      const r = clamp(0.5 + Math.cos(a) * 0.9, 0, 1), th = 0.78 * t;
      return { hips: 1 - th, thighR: th * r, thighL: th * (1 - r) };
    },
  });
  const panel = (a) => (front(a, 0.2) ? lining : front(a, 0.3) ? gold : coat);
  const fold = (a) => (Math.sin(a * 8) > 0.35 && !front(a, 0.3) ? coatDeep : panel(a));
  s.loft([
    skirt(1.0, 0.099, 0.08, 0, panel), skirt(0.92, 0.14, 0.112, 0.18, fold), skirt(0.82, 0.172, 0.142, 0.45, fold),
    skirt(0.71, 0.205, 0.176, 0.8, fold), skirt(0.655, 0.22, 0.192, 0.95, fold), skirt(0.654, 0.221, 0.193, 0.95, gold), skirt(0.625, 0.23, 0.2, 1, gold),
  ], 48);
  // shoulder capelet
  const cape = (y, rx, rz, c, arm, lift) => ({
    y, rx, rz, c, z: 0.006,
    dy: (a) => lift * Math.max(0, -Math.sin(a)) ** 3,
    w: (a) => {
      const side = Math.abs(Math.cos(a)) ** 3 * arm;
      return { chest: 1 - side, [Math.cos(a) > 0 ? 'uArmR' : 'uArmL']: side };
    },
  });
  s.loft([
    cape(1.425, 0.056, 0.05, coat, 0, 0), cape(1.392, 0.15, 0.09, coat, 0.25, 0.012), cape(1.335, 0.2, 0.118, coat, 0.5, 0.055),
    cape(1.3, 0.215, 0.128, coat, 0.55, 0.07), cape(1.299, 0.216, 0.129, gold, 0.55, 0.07), cape(1.278, 0.22, 0.133, gold, 0.55, 0.072),
  ], 40);

  for (const side of [1, -1]) {
    const R = side > 0 ? 'R' : 'L';
    const u = `uArm${R}`, f = `fArm${R}`, x = 0.15 * side;
    // arm with a puffed shoulder
    s.loft([
      { x: x * 0.9, y: 1.385, rx: 0.036, rz: 0.036, w: { chest: 0.5, [u]: 0.5 }, c: coat },
      { x, y: 1.345, rx: 0.052, rz: 0.052, w: { [u]: 1 }, c: coat },
      { x, y: 1.28, rx: 0.048, rz: 0.048, w: { [u]: 1 }, c: coat },
      { x, y: 1.245, rx: 0.032, rz: 0.032, w: { [u]: 1 }, c: gold },
      { x, y: 1.23, rx: 0.031, rz: 0.031, w: { [u]: 1 }, c: blouse },
      { x, y: 1.14, rx: 0.029, rz: 0.029, w: { [u]: 0.8, [f]: 0.2 }, c: blouse },
      { x, y: 1.093, rx: 0.028, rz: 0.028, w: { [u]: 0.5, [f]: 0.5 }, c: blouse },
      { x, y: 1.045, rx: 0.028, rz: 0.028, w: { [u]: 0.15, [f]: 0.85 }, c: blouse },
      { x, y: 0.93, rx: 0.025, rz: 0.025, w: { [f]: 1 }, c: leather },
      { x, y: 0.845, rx: 0.021, rz: 0.021, w: { [f]: 1 }, c: leather },
    ], 14);
    // long bell sleeve hanging from the elbow
    const hang = (a) => -Math.max(0, Math.sin(a)) * 0.07;
    s.loft([
      { x, y: 1.135, rx: 0.035, rz: 0.035, w: { [u]: 0.7, [f]: 0.3 }, c: coat },
      { x, y: 1.09, rx: 0.04, rz: 0.042, w: { [u]: 0.4, [f]: 0.6 }, c: coat },
      { x, y: 1.0, rx: 0.054, rz: 0.064, z: 0.008, w: { [f]: 1 }, c: coat },
      { x, y: 0.935, rx: 0.07, rz: 0.09, z: 0.02, w: { [f]: 1 }, c: coat, dy: hang },
      { x, y: 0.933, rx: 0.071, rz: 0.091, z: 0.02, w: { [f]: 1 }, c: gold, dy: hang },
      { x, y: 0.91, rx: 0.076, rz: 0.097, z: 0.023, w: { [f]: 1 }, c: gold, dy: hang },
      { x, y: 0.935, rx: 0.064, rz: 0.084, z: 0.02, w: { [f]: 1 }, c: lining, dy: hang },
      { x, y: 1.05, rx: 0.033, rz: 0.035, w: { [u]: 0.2, [f]: 0.8 }, c: lining },
    ], 20);
    // leg and tall boot
    const t = `thigh${R}`, sh = `shin${R}`, lx = 0.082 * side;
    s.loft([
      { x: lx, y: 0.93, rx: 0.062, rz: 0.064, w: { hips: 0.6, [t]: 0.4 }, c: tights },
      { x: lx, y: 0.84, rx: 0.071, rz: 0.072, w: { [t]: 1 }, c: tights },
      { x: lx, y: 0.7, rx: 0.058, rz: 0.06, w: { [t]: 1 }, c: skin },
      { x: lx, y: 0.64, rx: 0.052, rz: 0.054, w: { [t]: 1 }, c: skin },
      { x: lx, y: 0.628, rx: 0.053, rz: 0.055, w: { [t]: 1 }, c: tights },
      { x: lx, y: 0.54, rx: 0.045, rz: 0.047, w: { [t]: 0.85, [sh]: 0.15 }, c: tights },
      { x: lx, y: 0.535, rx: 0.058, rz: 0.06, w: { [t]: 0.8, [sh]: 0.2 }, c: gold },
      { x: lx, y: 0.505, rx: 0.058, rz: 0.062, w: { [t]: 0.65, [sh]: 0.35 }, c: gold },
      { x: lx, y: 0.5, rx: 0.052, rz: 0.056, w: { [t]: 0.6, [sh]: 0.4 }, c: leather },
      { x: lx, y: 0.47, rx: 0.048, rz: 0.052, z: -0.003, w: { [t]: 0.5, [sh]: 0.5 }, c: leather },
      { x: lx, y: 0.41, rx: 0.048, rz: 0.052, z: 0.004, w: { [sh]: 1 }, c: leather },
      { x: lx, y: 0.34, rx: 0.052, rz: 0.057, z: 0.01, w: { [sh]: 1 }, c: leather },
      { x: lx, y: 0.2, rx: 0.037, rz: 0.041, z: 0.004, w: { [sh]: 1 }, c: leather },
      { x: lx, y: 0.1, rx: 0.033, rz: 0.037, w: { [sh]: 1 }, c: leather },
      { x: lx, y: 0.055, rx: 0.036, rz: 0.04, w: { [sh]: 0.4, [`foot${R}`]: 0.6 }, c: leather },
      { x: lx, y: 0.03, rx: 0.02, rz: 0.02, w: { [`foot${R}`]: 1 }, c: leather },
    ], 18);
  }
  return s.geometry();
}

// the painted face: three expressions on a patch that hugs the front of the head
function faceTexture(mood) {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d');
  g.lineCap = g.lineJoin = 'round';
  const stroke = (color, width, fn) => { g.strokeStyle = color; g.lineWidth = width; g.beginPath(); fn(); g.stroke(); };
  const oval = (x, y, rx, ry, fill) => { g.fillStyle = fill; g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, TAU); g.fill(); };
  for (const s of [-1, 1]) {
    const x = 256 + s * 104, y = 272;
    const blush = g.createRadialGradient(x + s * 30, 356, 2, x + s * 30, 356, 46);
    blush.addColorStop(0, 'rgba(255,110,130,0.5)');
    blush.addColorStop(1, 'rgba(255,110,130,0)');
    oval(x + s * 30, 356, 46, 24, blush);
    // brows
    stroke('#7a64b4', 11, () => {
      const inner = mood === 'fierce' ? 214 : 180, outer = mood === 'fierce' ? 178 : 192;
      g.moveTo(x - s * 44, inner);
      g.quadraticCurveTo(x, (inner + outer) / 2 - 14, x + s * 46, outer);
    });
    if (mood === 'blink') {
      stroke('#2a1438', 12, () => { g.moveTo(x - 52, y + 8); g.quadraticCurveTo(x, y + 36, x + 52, y + 8); });
      continue;
    }
    const open = mood === 'fierce' ? 0.8 : 1;
    g.save();
    g.beginPath();
    g.ellipse(x, y + 6, 50, 66 * open, 0, 0, TAU);
    g.clip();
    g.fillStyle = '#fbf6ff';
    g.fillRect(x - 60, y - 80, 120, 170);
    const iris = g.createLinearGradient(0, y - 56, 0, y + 70);
    iris.addColorStop(0, '#241048');
    iris.addColorStop(0.45, '#6a35c8');
    iris.addColorStop(0.8, '#48c8f0');
    iris.addColorStop(1, '#c8fff0');
    oval(x - s * 3, y + 10, 38, 58, '#1c0c34');
    oval(x - s * 3, y + 11, 34, 54, iris);
    oval(x - s * 3, y + 6, 15, 25, '#1a0a30');
    oval(x - 17, y - 22, 14, 18, '#ffffff');
    oval(x + 15, y + 34, 7, 8, '#ffffff');
    g.fillStyle = 'rgba(60,24,90,0.35)';
    g.fillRect(x - 60, y - 80, 120, 80 - 38 * open);
    g.restore();
    // heavy upper lash with a flick, light lower lash
    stroke('#24102f', 16, () => {
      g.moveTo(x - s * 52, y - 24 * open);
      g.quadraticCurveTo(x - s * 4, y - 82 * open, x + s * 50, y - 36 * open);
      g.lineTo(x + s * 66, y - 52 * open);
    });
    stroke('#6a3a60', 5, () => { g.moveTo(x - 24, y + 70 * open); g.quadraticCurveTo(x, y + 78 * open, x + 28, y + 66 * open); });
  }
  stroke('rgba(200,110,100,0.6)', 5, () => { g.moveTo(250, 358); g.lineTo(258, 366); });
  if (mood === 'fierce') {
    oval(256, 430, 26, 20, '#6a1c3a');
    oval(256, 440, 17, 8, '#e8788c');
  } else stroke('#9a3854', 8, () => { g.moveTo(232, 424); g.quadraticCurveTo(256, 440, 280, 424); });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// soften a sphere into an anime head: tapered cheeks and a small pointed chin
function shapeHead(geo, r) {
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (y < 0) {
      const k = -y / r;
      x *= 1 - 0.4 * k * k;
      z *= z < 0 ? 1 - 0.07 * k * k : 1 - 0.42 * k;
      y *= 1.06;
    }
    p.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

// a tapered, flattened lock of hair along a curve
export function hairLock(points, width, thick = 0.35) {
  const curve = new THREE.CatmullRomCurve3(points);
  const n = 12, sides = 6;
  const pos = [], col = [], idx = [];
  const p = V(), t = V(), out = V(), side = V(), c = C(0);
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    curve.getPoint(u, p);
    curve.getTangent(u, t);
    out.copy(p).normalize();
    side.crossVectors(t, out).normalize();
    out.crossVectors(side, t).normalize();
    const w = width * (u < 0.35 ? 0.75 + u * 0.72 : 1 - ((u - 0.35) / 0.65) ** 1.6 * 0.96);
    if (u < 0.5) c.lerpColors(COL.hairRoot, COL.hair, u * 2);
    else c.lerpColors(COL.hair, COL.hairTip, u * 2 - 1);
    for (let j = 0; j < sides; j++) {
      const a = (j / sides) * TAU;
      pos.push(p.x + side.x * Math.cos(a) * w + out.x * Math.sin(a) * w * thick, p.y + side.y * Math.cos(a) * w + out.y * Math.sin(a) * w * thick, p.z + side.z * Math.cos(a) * w + out.z * Math.sin(a) * w * thick);
      col.push(c.r, c.g, c.b);
      if (i < n) {
        const k = i * sides + j, m = i * sides + ((j + 1) % sides);
        idx.push(k, m, k + sides, m, m + sides, k + sides);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function starShape(r) {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * TAU + Math.PI / 2, d = i % 2 ? r * 0.45 : r;
    s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * d, Math.sin(a) * d);
  }
  return new THREE.ExtrudeGeometry(s, { depth: r * 0.28, bevelEnabled: false });
}

export function outlineMaterial(width = 0.0048) {
  const m = new THREE.MeshBasicMaterial({ color: 0x1b0e34, side: THREE.BackSide });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\ntransformed += normalize(normal) * ${width.toFixed(4)};`);
  };
  m.customProgramCacheKey = () => `mage-outline-${width}`;
  return m;
}

const sph = (r, theta, alpha) => V(r * Math.sin(theta) * Math.sin(alpha), r * Math.cos(theta), -r * Math.sin(theta) * Math.cos(alpha));

export class Mage {
  constructor(scene) {
    this.group = new THREE.Group(); // feet position and heading
    this.group.rotation.order = 'YXZ';
    this.body = new THREE.Group(); // pitch and roll about the hips
    this.body.position.y = 0.92;
    this.inner = new THREE.Group(); // character space
    this.inner.position.y = -0.92;
    this.body.add(this.inner);
    this.group.add(this.body);
    scene.add(this.group);
    this.outline = outlineMaterial();
    this.thinOutline = outlineMaterial(0.0026);

    // skeleton
    const bones = BONES.map(([name, , x, y, z]) => {
      const b = new THREE.Bone();
      b.name = name;
      b.position.set(x, y, z);
      return b;
    });
    BONES.forEach(([, parent], i) => parent && bones[BI[parent]].add(bones[i]));
    this.bone = Object.fromEntries(BONES.map((b, i) => [b[0], bones[i]]));
    const geo = buildBody();
    const skinned = new THREE.SkinnedMesh(geo, toon({ vertexColors: true, side: THREE.DoubleSide }, 0.55));
    skinned.add(bones[0]);
    skinned.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton(bones);
    skinned.bind(skeleton, new THREE.Matrix4());
    const line = new THREE.SkinnedMesh(geo, this.outline);
    line.bind(skeleton, new THREE.Matrix4());
    skinned.castShadow = true;
    skinned.frustumCulled = line.frustumCulled = false;
    this.inner.add(skinned, line);

    this.gemMaterial = new THREE.MeshBasicMaterial({ color: 0xff8844 });
    this.mats = {
      skin: toon({ color: COL.skin }, 0.35), hair: toon({ vertexColors: true, side: THREE.DoubleSide }, 0.6), coat: toon({ color: COL.coat, side: THREE.DoubleSide }, 0.6),
      lining: toon({ color: COL.lining, side: THREE.DoubleSide }, 0.4), gold: toon({ color: COL.gold, emissive: 0x4a2c0c }, 0.8), leather: toon({ color: COL.leather }, 0.5), pouch: toon({ color: 0x9a5a3a }, 0.5),
    };
    this.buildHead();
    this.buildTrim();
    this.buildArms();
  }

  part(parent, geo, mat, { p, r, s, line = true, shadow = true } = {}) {
    const m = new THREE.Mesh(geo, mat);
    if (p) m.position.set(...p);
    if (r) m.rotation.set(...r);
    if (s) m.scale.set(...s);
    m.castShadow = shadow;
    m.frustumCulled = false;
    parent.add(m);
    if (line) {
      const o = new THREE.Mesh(geo, line === 'thin' ? this.thinOutline : this.outline);
      o.frustumCulled = false;
      m.add(o);
    }
    return m;
  }

  buildHead() {
    const { mats } = this;
    const head = (this.head = new THREE.Group());
    head.position.set(0, 0.092, -0.004);
    this.bone.head.add(head);
    const R = 0.108;
    this.part(head, shapeHead(new THREE.SphereGeometry(R, 36, 28), R), mats.skin);
    this.faces = { open: faceTexture('open'), blink: faceTexture('blink'), fierce: faceTexture('fierce') };
    this.faceMat = new THREE.MeshBasicMaterial({ map: this.faces.open, transparent: true, depthWrite: false, color: 0xf4eef8, polygonOffset: true, polygonOffsetFactor: -2 });
    this.part(head, shapeHead(new THREE.SphereGeometry(R * 1.006, 28, 28, Math.PI * 1.5 - 0.82, 1.64, Math.PI / 2 - 0.55, 1.15), R * 1.006), this.faceMat, { line: false, shadow: false });

    // hair cap: crown all round, back and sides lower down, with the bright anime sheen
    const paint = (g) => {
      const p = g.attributes.position, col = new Float32Array(p.count * 3), c = C(0);
      for (let i = 0; i < p.count; i++) {
        const y = p.getY(i) / 0.118, a = Math.atan2(p.getX(i), p.getZ(i));
        c.lerpColors(COL.hairRoot, COL.hair, clamp(y * 0.7 + 0.45, 0, 1));
        if (Math.abs(y - 0.62 - Math.sin(a * 14) * 0.05) < 0.09) c.lerp(C(0xffffff), 0.75);
        col.set([c.r, c.g, c.b], i * 3);
      }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      return g;
    };
    this.part(head, paint(new THREE.SphereGeometry(0.118, 40, 14, 0, TAU, 0, Math.PI / 2 - 0.34)), mats.hair, { p: [0, 0.004, 0.005] });
    this.part(head, paint(new THREE.SphereGeometry(0.118, 36, 14, Math.PI * 1.5 + 1.05, TAU - 2.1, Math.PI / 2 - 0.34, 1.1)), mats.hair, { p: [0, 0.004, 0.005] });
    // fringe
    for (const [a, drop, w] of [[-0.86, 1.72, 0.027], [-0.56, 1.52, 0.032], [-0.24, 1.43, 0.03], [0.04, 1.5, 0.027], [0.3, 1.4, 0.03], [0.6, 1.5, 0.032], [0.9, 1.7, 0.027]]) {
      this.part(head, hairLock([sph(0.108, 0.55, a * 0.5), sph(0.128, 1.0, a * 0.9), sph(0.121, 1.3, a * 1.02), sph(0.113, drop, a * 1.08 - 0.07)], w), mats.hair, { line: 'thin' });
    }
    // long side locks framing the face
    this.sideLocks = [-1, 1].map((s) => {
      const g = new THREE.Group();
      this.part(g, hairLock([sph(0.115, 0.85, s * 1.1), V(s * 0.117, -0.03, -0.055), V(s * 0.108, -0.13, -0.062), V(s * 0.118, -0.22, -0.055), V(s * 0.1, -0.31, -0.06)], 0.025), mats.hair, { line: 'thin' });
      head.add(g);
      return g;
    });
    // volume at the back, under the hat
    for (let i = 0; i < 11; i++) {
      const a = Math.PI + (i / 10 - 0.5) * 3.4;
      this.part(head, hairLock([sph(0.11, 0.55, a), sph(0.134, 1.2, a), sph(0.128, 1.85, a + (i % 2 ? 0.06 : -0.06)), sph(0.14 + (i % 3) * 0.008, 2.25, a)], 0.036), mats.hair, { line: 'thin' });
    }
    this.buildHat(head);
  }

  buildHat(head) {
    const { mats } = this;
    const hat = (this.hat = new THREE.Group());
    hat.position.set(0, 0.078, 0.022);
    hat.rotation.set(0.24, 0, -0.07);
    head.add(hat);
    // wavy brim
    const edge = (a, r) => {
      const k = (r - 0.1) / 0.16;
      return V(Math.cos(a) * r, -0.032 * k * k + Math.sin(a * 3 + 0.8) * 0.014 * k, Math.sin(a) * r);
    };
    const brim = new THREE.RingGeometry(0.1, 0.26, 56, 4);
    const p = brim.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i);
      const v = edge(Math.atan2(y, x), Math.hypot(x, y));
      p.setXYZ(i, v.x, v.y, v.z);
    }
    brim.computeVertexNormals();
    this.part(hat, brim, mats.coat, { line: false });
    const rim = new THREE.CatmullRomCurve3(Array.from({ length: 48 }, (_, i) => edge((i / 48) * TAU, 0.26)), true);
    this.part(hat, new THREE.TubeGeometry(rim, 96, 0.0055, 6, true), mats.gold, { line: 'thin' });
    // crown that bends over backwards; the tip is a separate piece so it can sway
    const spine = [[0, 0, 0, 0.113], [0, 0.065, 0.004, 0.094], [0, 0.128, 0.016, 0.07], [0.004, 0.182, 0.047, 0.049], [0.014, 0.214, 0.097, 0.032], [0.03, 0.215, 0.152, 0.017], [0.048, 0.19, 0.196, 0.003]];
    const cone = (list, origin) => {
      const pos = [], idx = [], seg = 24;
      const dir = V(), q = new THREE.Quaternion(), v = V();
      list.forEach(([x, y, z, r], i) => {
        const a = list[Math.max(0, i - 1)], b = list[Math.min(list.length - 1, i + 1)];
        q.setFromUnitVectors(Y, dir.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize());
        for (let j = 0; j < seg; j++) {
          v.set(Math.cos((j / seg) * TAU) * r, 0, Math.sin((j / seg) * TAU) * r).applyQuaternion(q);
          pos.push(x + v.x - origin[0], y + v.y - origin[1], z + v.z - origin[2]);
          if (i < list.length - 1) {
            const k = i * seg + j, m = i * seg + ((j + 1) % seg);
            idx.push(k, k + seg, m, m, k + seg, m + seg);
          }
        }
      });
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      return g;
    };
    this.part(hat, cone(spine.slice(0, 4), [0, 0, 0]), mats.coat);
    this.hatTip = new THREE.Group();
    this.hatTip.position.set(0.004, 0.182, 0.047);
    hat.add(this.hatTip);
    this.part(this.hatTip, cone(spine.slice(3), spine[3]), mats.coat);
    this.hatCharm = new THREE.Group();
    this.hatCharm.position.set(0.044, 0.008, 0.149);
    this.hatTip.add(this.hatCharm);
    this.part(this.hatCharm, new THREE.CylinderGeometry(0.0016, 0.0016, 0.07, 5), mats.gold, { p: [0, -0.035, 0], line: false });
    this.part(this.hatCharm, starShape(0.024), mats.gold, { p: [0, -0.088, -0.003], line: 'thin' });
    this.part(hat, new THREE.CylinderGeometry(0.105, 0.116, 0.036, 32, 1, true), mats.lining, { p: [0, 0.022, 0.001], line: false });
    for (const [y, r] of [[0.004, 0.116], [0.041, 0.104]]) this.part(hat, new THREE.TorusGeometry(r, 0.0036, 6, 40), mats.gold, { p: [0, y, 0.002], r: [Math.PI / 2, 0, 0], line: false });
    this.part(hat, starShape(0.036), mats.gold, { p: [0.062, 0.028, -0.096], r: [0, -0.55, 0.2], line: 'thin' });
    this.part(hat, new THREE.OctahedronGeometry(0.012), this.gemMaterial, { p: [0.067, 0.028, -0.108], line: false });
  }

  buildTrim() {
    const { mats, bone } = this;
    // standing collar, open at the front
    this.part(bone.chest, new THREE.CylinderGeometry(0.07, 0.056, 0.062, 32, 1, true, -Math.PI + 0.62, TAU - 1.24), mats.coat, { p: [0, 0.255, 0.004] });
    this.part(bone.chest, new THREE.TorusGeometry(0.07, 0.0034, 6, 40, TAU - 1.24), mats.gold, { p: [0, 0.286, 0.004], r: [Math.PI / 2, 0, -Math.PI / 2 + 0.62], line: false });
    // brooch and pendant that take the colour of the chosen spell
    this.part(bone.chest, new THREE.TorusGeometry(0.019, 0.0042, 8, 24), mats.gold, { p: [0, 0.188, -0.108], r: [-0.15, 0, 0], line: 'thin' });
    this.part(bone.chest, new THREE.OctahedronGeometry(0.016), this.gemMaterial, { p: [0, 0.188, -0.11], s: [0.9, 1.25, 0.6], line: false });
    this.part(bone.chest, new THREE.OctahedronGeometry(0.0105), this.gemMaterial, { p: [0, 0.142, -0.106], s: [0.7, 1.9, 0.5], line: false });
    // buckle, pouch and a hanging charm
    this.part(bone.hips, new THREE.TorusGeometry(0.022, 0.006, 6, 4), mats.gold, { p: [0, 0.092, -0.079], r: [0, 0, Math.PI / 4], line: 'thin' });
    // satchel with a gold-edged flap, and a potion vial that glows with the chosen spell
    this.part(bone.hips, new THREE.BoxGeometry(0.03, 0.062, 0.07), mats.pouch, { p: [-0.136, 0.035, 0.03], r: [0, 0, -0.16], line: 'thin' });
    this.part(bone.hips, new THREE.BoxGeometry(0.036, 0.026, 0.074), mats.leather, { p: [-0.138, 0.062, 0.03], r: [0, 0, -0.16], line: 'thin' });
    this.part(bone.hips, new THREE.BoxGeometry(0.038, 0.005, 0.076), mats.gold, { p: [-0.14, 0.048, 0.03], r: [0, 0, -0.16], line: false });
    this.part(bone.hips, new THREE.OctahedronGeometry(0.013), this.gemMaterial, { p: [0.12, 0.03, -0.062], s: [0.8, 1.7, 0.8], line: false });
    // boot feet
    for (const side of ['R', 'L']) {
      const foot = bone[`foot${side}`];
      this.part(foot, new THREE.SphereGeometry(0.05, 18, 12), mats.leather, { p: [0, -0.016, -0.034], s: [0.86, 0.72, 1.9] });
      this.part(foot, new THREE.BoxGeometry(0.058, 0.035, 0.044), mats.leather, { p: [0, -0.042, 0.028] });
      this.part(foot, new THREE.SphereGeometry(0.034, 14, 10), mats.gold, { p: [0, -0.028, -0.103], s: [0.95, 0.65, 0.9], line: false });
      this.part(foot, new THREE.TorusGeometry(0.037, 0.0042, 6, 24), mats.gold, { p: [0, 0.035, 0], r: [Math.PI / 2, 0, 0], line: false });
    }
  }

  buildArms() {
    // the same articulated gloves as the first-person view, without their sleeves
    this.hands = [new Hand(1), new Hand(-1)].map((h) => {
      h.arm.visible = false;
      h.group.scale.setScalar(0.86);
      h.mesh.castShadow = true;
      this.inner.add(h.group);
      return h;
    });
    this.hands[0].pose(1, 0);
    this.staff = new Staff();
    this.staff.scale = STAFF_SCALE;
    this.staff.group.scale.setScalar(STAFF_SCALE);
    this.staff.group.traverse((o) => { if (o.isMesh && !o.material.transparent) o.castShadow = true; });
    this.inner.add(this.staff.group);
  }

  setColors(spell) {
    this.staff.setColors(spell.color, spell.color2);
    this.gemMaterial.color.set(spell.color).multiplyScalar(1.7);
  }

  set visible(v) {
    this.group.visible = v;
    for (const r of this.staff.ribbons) r.mesh.visible = r.charm.visible = v;
  }

  get visible() { return this.group.visible; }

  // two-bone solve: returns the middle joint and writes the reachable end into `end`
  solve(root, target, pole, [a, b], end) {
    const dir = t0.subVectors(target, root);
    const dist = dir.length() || 1e-4;
    dir.divideScalar(dist);
    const d = clamp(dist, Math.abs(a - b) + 0.01, a + b - 0.002);
    const perp = t1.copy(pole).addScaledVector(dir, -pole.dot(dir));
    if (perp.lengthSq() < 1e-6) perp.set(0, 0, 1).addScaledVector(dir, -dir.z);
    perp.normalize();
    const cos = clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1);
    end.copy(root).addScaledVector(dir, d);
    return mid.copy(root).addScaledVector(dir, a * cos).addScaledVector(perp, a * Math.sqrt(1 - cos * cos));
  }

  // orientation of a limb segment that hangs down -Y in the bind pose
  aimBone(from, to, bend, out) {
    const y = t0.subVectors(from, to).normalize();
    const z = t1.copy(bend).addScaledVector(y, -bend.dot(y)).normalize();
    const x = t2.crossVectors(y, z);
    return out.setFromRotationMatrix(m4.makeBasis(x, y, z));
  }

  limb(names, root, parentQ, target, pole, lengths, bendSign, end) {
    const joint = this.solve(root, target, pole, lengths, end).clone();
    const bend = t3.subVectors(joint, root);
    // the bend direction is where the middle joint sticks out
    const line = t4.subVectors(end, root).normalize();
    bend.addScaledVector(line, -bend.dot(line));
    if (bend.lengthSq() < 1e-8) bend.copy(pole);
    bend.normalize().multiplyScalar(bendSign);
    const upper = this.aimBone(root, joint, bend, q0);
    this.bone[names[0]].quaternion.copy(q1.copy(parentQ).invert().multiply(upper));
    const lower = this.aimBone(joint, end, bend, q2);
    this.bone[names[1]].quaternion.copy(q1.copy(upper).invert().multiply(lower));
    return { joint, lower };
  }

  // put a pose vector onto the skeleton; also records joint positions for the cloth
  apply(pose) {
    const { bone, joints } = this;
    const v3 = (at, out) => out.set(pose[at], pose[at + 1], pose[at + 2]);
    this.body.position.y = 0.92 + pose[F.lift];
    this.body.rotation.set(pose[F.pitch], 0, pose[F.roll]);

    const hips = joints.hips.set(0, 0.92, 0).add(v3(F.hips, t0));
    bone.hips.position.copy(hips);
    const hipsQ = joints.hipsQ.setFromEuler(e0.set(pose[F.hipsRot], pose[F.hipsRot + 1], pose[F.hipsRot + 2], 'YXZ'));
    bone.hips.quaternion.copy(hipsQ);
    const half = q3.setFromEuler(e0.set(pose[F.chestRot] / 2, pose[F.chestRot + 1] / 2, pose[F.chestRot + 2] / 2, 'YXZ'));
    bone.spine.quaternion.copy(half);
    bone.chest.quaternion.copy(half);
    const spineQ = q4.copy(hipsQ).multiply(half);
    const spine = t5.set(0, 0.1, 0).applyQuaternion(hipsQ).add(hips);
    const chestQ = joints.chestQ.copy(spineQ).multiply(half);
    const chest = joints.chest.set(0, 0.15, 0).applyQuaternion(spineQ).add(spine);
    const look = q3.setFromEuler(e0.set(pose[F.head] / 2, pose[F.head + 1] / 2, 0, 'YXZ'));
    bone.neck.quaternion.copy(look);
    bone.head.quaternion.copy(look);
    const neckQ = q4.copy(chestQ).multiply(look);
    const neck = joints.neck.set(0, 0.23, 0).applyQuaternion(chestQ).add(chest);
    joints.headQ.copy(neckQ).multiply(look);
    joints.head.set(0, 0.08, 0).applyQuaternion(neckQ).add(neck).add(t0.set(0, 0.092, -0.004).applyQuaternion(joints.headQ));

    // staff and staff hand
    const shoulderR = joints.shoulderR.set(0.15, 0.185, 0).applyQuaternion(chestQ).add(chest);
    const grip = v3(F.grip, gripP).applyQuaternion(chestQ).add(chest);
    const axis = v3(F.aim, axisV).normalize().applyQuaternion(chestQ);
    const hy = t0.subVectors(grip, shoulderR);
    hy.addScaledVector(axis, -hy.dot(axis));
    if (hy.lengthSq() < 1e-5) hy.set(0, 0, -1).applyQuaternion(chestQ).addScaledVector(axis, axis.z);
    hy.normalize();
    const [right, left] = this.hands;
    right.group.quaternion.setFromRotationMatrix(m4.makeBasis(axis, hy, t1.crossVectors(axis, hy)));
    const palm = palmV.set(0, 0.075, 0.029).multiplyScalar(0.86).applyQuaternion(right.group.quaternion);
    const wantR = wrist.subVectors(grip, palm);
    const poleR = v3(F.rPole, poleV).applyQuaternion(chestQ);
    this.limb(['uArmR', 'fArmR'], shoulderR, chestQ, wantR, poleR, ARM, 1, endR);
    right.group.position.copy(endR);
    grip.copy(endR).add(palm);
    this.staff.group.position.copy(grip);
    this.staff.group.quaternion.setFromUnitVectors(Y, axis);
    // turn the gem settings towards the follow camera
    t0.set(0, 0, 1).applyQuaternion(chestQ);
    t0.addScaledVector(axis, -t0.dot(axis));
    if (t0.lengthSq() > 1e-4) {
      t1.set(0, 0, 1).applyQuaternion(this.staff.group.quaternion);
      const roll = Math.atan2(t2.crossVectors(t1, t0.normalize()).dot(axis), t1.dot(t0));
      this.staff.group.quaternion.premultiply(q3.setFromAxisAngle(axis, roll));
    }

    // free hand, which may join the staff
    const shoulderL = joints.shoulderL.set(-0.15, 0.185, 0).applyQuaternion(chestQ).add(chest);
    handQuaternion([pose[F.lFinger], pose[F.lFinger + 1], pose[F.lFinger + 2]], [pose[F.lPalm], pose[F.lPalm + 1], pose[F.lPalm + 2]], freeQ).premultiply(chestQ);
    const free = v3(F.lHand, freeP).applyQuaternion(chestQ).add(chest);
    const two = clamp(pose[F.two], 0, 1);
    if (two > 0.01) {
      const hold = t0.copy(grip).addScaledVector(axis, -0.2);
      const x = t1.copy(axis).negate();
      const y = t2.subVectors(hold, shoulderL);
      y.addScaledVector(axis, -y.dot(axis)).normalize();
      gripQ.setFromRotationMatrix(m4.makeBasis(x, y, t3.crossVectors(x, y)));
      freeQ.slerp(gripQ, two);
      hold.sub(t3.set(0, 0.075, 0.029).multiplyScalar(0.86).applyQuaternion(gripQ));
      free.lerp(hold, two);
    }
    left.group.quaternion.copy(freeQ);
    this.limb(['uArmL', 'fArmL'], shoulderL, chestQ, free, v3(F.lPole, poleV).applyQuaternion(chestQ), ARM, 1, endL);
    left.group.position.copy(endL);
    const curl = pose[F.curl] + (1 - pose[F.curl]) * two;
    if (Math.abs(curl - (this.curl ?? -9)) > 0.01 || Math.abs(pose[F.spread] - (this.spread ?? -9)) > 0.02) {
      this.curl = curl;
      this.spread = pose[F.spread];
      left.pose(curl, pose[F.spread] * (1 - two));
    }

    // legs
    for (const [R, sx, at, toe] of [['R', 1, F.footR, F.toeR], ['L', -1, F.footL, F.toeL]]) {
      const hip = joints[`hip${R}`].set(0.082 * sx, -0.02, 0).applyQuaternion(hipsQ).add(hips);
      const target = v3(at, freeP);
      const yaw = pose[at + 3];
      const poleLeg = poleV.set(-Math.sin(yaw) + sx * 0.08, 0.05, -Math.cos(yaw));
      // knees point forwards, so the bone's +Z faces away from the joint
      const { joint, lower } = this.limb([`thigh${R}`, `shin${R}`], hip, hipsQ, target, poleLeg, LEG, -1, joints[`ankle${R}`]);
      joints[`knee${R}`].copy(joint);
      const footQ = q3.setFromEuler(e0.set(pose[toe], yaw, 0, 'YXZ'));
      bone[`foot${R}`].quaternion.copy(q1.copy(lower).invert().multiply(footQ));
    }
  }

  // staff crystal in world space (call after the matrices are current)
  crystal(out) {
    return this.staff.group.localToWorld(out.set(0, CRYSTAL_Y, 0));
  }

  joints = {
    hips: V(), hipsQ: new THREE.Quaternion(), chest: V(), chestQ: new THREE.Quaternion(), neck: V(), head: V(), headQ: new THREE.Quaternion(),
    shoulderR: V(), shoulderL: V(), hipR: V(), hipL: V(), kneeR: V(), kneeL: V(), ankleR: V(), ankleL: V(),
  };
}

const t0 = V(), t1 = V(), t2 = V(), t3 = V(), t4 = V(), t5 = V(), mid = V();
const gripP = V(), axisV = V(), palmV = V(), wrist = V(), poleV = V(), endR = V(), endL = V(), freeP = V();
const q0 = new THREE.Quaternion(), q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), q3 = new THREE.Quaternion(), q4 = new THREE.Quaternion();
const freeQ = new THREE.Quaternion(), gripQ = new THREE.Quaternion();
const e0 = new THREE.Euler();
const m4 = new THREE.Matrix4();
