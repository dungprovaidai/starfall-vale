// The living ground: grass, flowers, bushes, ferns, reeds, mushrooms and pebbles, instanced per
// chunk. It sways with the wind, bends to blast waves, chars where fire passes and is stripped
// away by craters.
import * as THREE from 'three';
import { toonRamp, shared } from '../render/materials.js';
import { seeded, noise2, fbm, TAU, UP } from '../core/utils.js';
import { HALF, SPAWN, WATER_Y, riverZ, pathDistance, inClearing, inWheat, inRiver } from './layout.js';
import { cellIndex, CELL, GRID } from './fire.js';

function finish(pos, nor, col, keep, idx) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aKeep', new THREE.Float32BufferAttribute(keep, 1));
  g.setIndex(idx);
  return g;
}

// gathers little solid shapes into one geometry; `own` colours ignore the instance tint
function assembler() {
  const pos = [], nor = [], col = [], keep = [], idx = [];
  return {
    add(geo, [x, y, z], [sx, sy, sz], color, own = 0) {
      const n = pos.length / 3;
      const p = geo.attributes.position, q = geo.attributes.normal;
      for (let i = 0; i < p.count; i++) {
        pos.push(x + p.getX(i) * sx, y + p.getY(i) * sy, z + p.getZ(i) * sz);
        nor.push(q.getX(i), q.getY(i), q.getZ(i));
        const shade = 0.82 + 0.34 * Math.max(0, q.getY(i));
        col.push(color[0] * shade, color[1] * shade, color[2] * shade);
        keep.push(own);
      }
      if (geo.index) for (let i = 0; i < geo.index.count; i++) idx.push(n + geo.index.getX(i));
      else for (let i = 0; i < p.count; i++) idx.push(n + i);
    },
    done: () => finish(pos, nor, col, keep, idx),
  };
}

function tuftGeometry(blades, height, width, rng, spread = 0.16) {
  const pos = [], nor = [], col = [], keep = [], idx = [];
  const base = new THREE.Color(0.55, 0.62, 0.55), tip = new THREE.Color(1.45, 1.5, 1.1);
  for (let b = 0; b < blades; b++) {
    const a = rng() * TAU, r = rng() * spread;
    const ox = Math.cos(a) * r, oz = Math.sin(a) * r;
    const yaw = rng() * Math.PI;
    const dx = Math.cos(yaw) * width, dz = Math.sin(yaw) * width;
    const h = height * (0.65 + rng() * 0.6);
    const lx = (rng() - 0.5) * 0.2, lz = (rng() - 0.5) * 0.2;
    const n = pos.length / 3;
    pos.push(ox - dx, 0, oz - dz, ox + dx, 0, oz + dz,
      ox - dx * 0.6 + lx * 0.4, h * 0.55, oz - dz * 0.6 + lz * 0.4, ox + dx * 0.6 + lx * 0.4, h * 0.55, oz + dz * 0.6 + lz * 0.4,
      ox + lx, h, oz + lz);
    for (let i = 0; i < 5; i++) { nor.push(0, 1, 0); keep.push(0); }
    const mid = base.clone().lerp(tip, 0.45);
    for (const c of [base, base, mid, mid, tip]) col.push(c.r, c.g, c.b);
    idx.push(n, n + 1, n + 2, n + 2, n + 1, n + 3, n + 2, n + 3, n + 4);
  }
  return finish(pos, nor, col, keep, idx);
}

function flowerGeometry() {
  const pos = [], nor = [], col = [], keep = [], idx = [];
  for (let f = 0; f < 5; f++) {
    const cx = Math.cos(f * 1.9) * 0.085 * f, cz = Math.sin(f * 1.9) * 0.085 * f;
    const y = 0.2 + (f % 3) * 0.07;
    const n = pos.length / 3;
    pos.push(cx, y + 0.014, cz);
    nor.push(0, 1, 0);
    col.push(2.2, 1.9, 0.7);
    keep.push(0);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * TAU;
      const r = i % 2 ? 0.04 : 0.1;
      pos.push(cx + Math.cos(a) * r, y + (i % 2 ? 0 : 0.024), cz + Math.sin(a) * r);
      nor.push(0, 1, 0);
      col.push(1.28, 1.28, 1.28);
      keep.push(0);
    }
    for (let i = 0; i < 10; i++) idx.push(n, n + 1 + ((i + 1) % 10), n + 1 + i);
  }
  return finish(pos, nor, col, keep, idx);
}

// twenty faces shaded as if round: bushes are numerous, so they stay light
const blob = new THREE.IcosahedronGeometry(1, 0);
blob.attributes.normal.copy(blob.attributes.position);
const pebble = new THREE.DodecahedronGeometry(1, 0);
const bead = new THREE.TetrahedronGeometry(1.25, 0);
const stem = new THREE.CylinderGeometry(0.6, 1, 1, 3, 1, true).translate(0, 0.5, 0);
const cap = new THREE.SphereGeometry(1, 6, 3, 0, TAU, 0, Math.PI / 2);
const GREEN = [0.1, 0.24, 0.09];

// tall flower spikes (lupin, foxglove)
function spikeGeometry(rng) {
  const a = assembler();
  for (let s = 0; s < 3; s++) {
    const x = (rng() - 0.5) * 0.3, z = (rng() - 0.5) * 0.3, h = 0.42 + rng() * 0.3;
    a.add(stem, [x, 0, z], [0.016, h, 0.016], GREEN, 1);
    for (let k = 0; k < 5; k++) a.add(bead, [x + (rng() - 0.5) * 0.03, h * 0.62 + k * h * 0.11, z + (rng() - 0.5) * 0.03], [0.055 - k * 0.008, 0.05, 0.055 - k * 0.008], [1.1 + k * 0.1, 1.1 + k * 0.1, 1.1 + k * 0.1]);
  }
  return a.done();
}

function bushGeometry(rng, dot) {
  const a = assembler();
  const parts = [[0, 0.34, 0, 0.44], [0.34, 0.24, 0.08, 0.3], [-0.31, 0.26, -0.1, 0.32], [0.05, 0.23, 0.33, 0.29], [-0.06, 0.22, -0.34, 0.28], [0.05, 0.62, 0.02, 0.26]];
  for (const [x, y, z, r] of parts) {
    const k = 0.82 + rng() * 0.4;
    a.add(blob, [x, y, z], [r, r * 0.86, r], [k, k, k]);
  }
  for (let i = 0; i < 14; i++) {
    const [x, y, z, r] = parts[Math.floor(rng() * parts.length)];
    const u = rng() * TAU, v = rng() * 0.9 + 0.1;
    const s = Math.sqrt(1 - v * v);
    a.add(bead, [x + Math.cos(u) * s * r, y + v * r * 0.86, z + Math.sin(u) * s * r], [0.05, 0.05, 0.05], dot, 1);
  }
  return a.done();
}

function fernGeometry(rng) {
  const pos = [], nor = [], col = [], keep = [], idx = [];
  for (let f = 0; f < 7; f++) {
    const yaw = (f / 7) * TAU + rng() * 0.5, len = 0.45 + rng() * 0.25;
    const cx = Math.cos(yaw), cz = Math.sin(yaw);
    const n = pos.length / 3;
    const spine = [[0, 0.02, 0.012], [len * 0.45, 0.34, 0.11], [len * 0.8, 0.33, 0.075], [len * 1.1, 0.17, 0]];
    spine.forEach(([d, y, w], i) => {
      for (const side of [-1, 1]) {
        pos.push(cx * d - cz * w * side, y, cz * d + cx * w * side);
        nor.push(0, 1, 0);
        const k = 0.7 + i * 0.22;
        col.push(k, k, k);
        keep.push(0);
      }
    });
    for (let i = 0; i < 3; i++) idx.push(n + i * 2, n + i * 2 + 1, n + i * 2 + 2, n + i * 2 + 2, n + i * 2 + 1, n + i * 2 + 3);
  }
  return finish(pos, nor, col, keep, idx);
}

function rockGeometry() {
  const a = assembler();
  a.add(pebble, [0, 0.07, 0], [0.24, 0.16, 0.2], [1, 1, 1]);
  a.add(pebble, [0.26, 0.04, 0.12], [0.11, 0.09, 0.13], [0.86, 0.86, 0.9]);
  a.add(pebble, [-0.18, 0.03, 0.2], [0.08, 0.06, 0.07], [1.12, 1.1, 1.1]);
  return a.done();
}

function mushroomGeometry() {
  const a = assembler();
  for (const [x, z, s] of [[0, 0, 1], [0.13, 0.07, 0.62], [-0.07, 0.13, 0.46]]) {
    a.add(stem, [x, 0, z], [0.035 * s, 0.15 * s, 0.035 * s], [0.75, 0.68, 0.55], 1);
    a.add(cap, [x, 0.13 * s, z], [0.11 * s, 0.075 * s, 0.11 * s], [1, 1, 1]);
    a.add(bead, [x + 0.04 * s, 0.19 * s, z], [0.018 * s, 0.012 * s, 0.018 * s], [0.95, 0.92, 0.85], 1);
  }
  return a.done();
}

// `sway` is how far it bends, `shrink` how much of it burns away
function plantMaterial({ sway, shrink, flat }) {
  const m = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: toonRamp(), side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = shared.uTime;
    sh.uniforms.uWind = shared.uWind;
    sh.uniforms.uPush = shared.uPush;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime; uniform vec3 uWind; uniform vec4 uPush[4]; attribute float aBurn, aKeep; varying float vBurn, vGlow;')
      .replace('#include <color_vertex>', '#include <color_vertex>\nif (aKeep > 0.5) vColor.rgb = color.rgb;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 ip = instanceMatrix[3].xyz;
        float since = uTime - aBurn;
        float burnt = aBurn > 0.0 ? clamp(since/3.2, 0.0, 1.0) : 0.0;
        vBurn = burnt;
        vGlow = aBurn > 0.0 ? smoothstep(0.0, 0.7, since)*(1.0 - smoothstep(2.0, 7.5, since))*(0.45 + 0.55*sin(uTime*7.0 + ip.x*5.0 + transformed.y*19.0)) : 0.0;
        transformed.y *= 1.0 - burnt*${shrink.toFixed(2)};
        transformed.xz *= 1.0 - burnt*${(shrink * 0.45).toFixed(2)};
        float bend = transformed.y*transformed.y*${sway.toFixed(2)}*(1.0 - burnt*0.8);
        // gusts roll across the meadow along the wind
        float along = dot(ip.xz, uWind.xy), across = ip.x*uWind.y - ip.z*uWind.x;
        float gust = sin(uTime*2.1 - along*0.23 + sin(across*0.12)*1.7);
        float flutter = sin(uTime*5.3 + ip.x*1.7 + ip.z*1.3);
        vec2 off = uWind.xy*(0.1 + 0.1*gust + 0.022*flutter)*uWind.z*bend*1.35 + vec2(flutter, -flutter)*0.014*bend;
        for (int i=0;i<4;i++){
          vec4 p = uPush[i];
          if (p.w <= 0.0) continue;
          vec2 d = ip.xz - p.xy;
          float r = length(d);
          float fq = (r - p.z)/2.2; float front = exp(-fq*fq);
          off += d/max(r, 0.1)*front*p.w*bend*1.4;
        }
        // offsets are in world space; instances only rotate around y
        vec3 ax = normalize(instanceMatrix[0].xyz), az = normalize(instanceMatrix[2].xyz);
        transformed.x += dot(vec2(ax.x, ax.z), off);
        transformed.z += dot(vec2(az.x, az.z), off);
        transformed.y -= min(length(off), transformed.y*0.6)*0.35;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vBurn, vGlow;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.030,0.022,0.026), smoothstep(0.0, 0.75, vBurn)*0.95);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(2.3,0.55,0.05)*max(vGlow, 0.0);');
    // light blades from above regardless of which side faces the camera
    if (flat) sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n  normal = normalize((viewMatrix*vec4(0.0,1.0,0.0,0.0)).xyz);');
  };
  m.customProgramCacheKey = () => `plant-${sway}-${shrink}-${flat}`;
  return m;
}

const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const CHUNK = 32;
const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), at = new THREE.Vector3();
// how much of each kind is drawn nearby, further off and in the distance
const LOD = {
  grass: [1, 0.4, 0.2], tall: [1, 0.7, 0.4], flower: [1, 0.75, 0.45], spike: [1, 0.75, 0.4], wheat: [1, 0.8, 0.55],
  bush: [1, 1, 0.6], bloom: [1, 1, 0.6], fern: [1, 0.65, 0.25], rock: [1, 0.7, 0.35], mushroom: [1, 0.4, 0], reed: [1, 0.8, 0.5],
};

// one instanced patch of one plant type inside a chunk
class Patch {
  constructor(scene, kind, geometry, material, items, fire) {
    const geo = new THREE.BufferGeometry();
    geo.index = geometry.index;
    for (const [name, attribute] of Object.entries(geometry.attributes)) geo.setAttribute(name, attribute);
    this.burnAttr = new THREE.InstancedBufferAttribute(new Float32Array(items.length), 1);
    geo.setAttribute('aBurn', this.burnAttr);
    this.mesh = new THREE.InstancedMesh(geo, material, items.length);
    this.mesh.receiveShadow = true;
    this.mesh.matrixAutoUpdate = false;
    this.kind = kind;
    this.items = items;
    this.cells = new Map();
    const burns = kind !== 'rock';
    items.forEach((it, i) => {
      m.compose(at.set(it.x, it.y, it.z), q.setFromAxisAngle(UP, it.yaw), sc.setScalar(it.s));
      this.mesh.setMatrixAt(i, m);
      this.mesh.setColorAt(i, it.color);
      if (!burns) return;
      const k = cellIndex(it.x, it.z);
      let list = this.cells.get(k);
      if (!list) this.cells.set(k, (list = []));
      list.push(i);
      if (fire?.state[k]) this.burnAttr.array[i] = fire.born[k];
    });
    this.original = this.mesh.instanceMatrix.array.slice();
    this.mesh.computeBoundingSphere();
    this.full = items.length;
    this.touched = false;
    this.charred = !!fire && this.burnAttr.array.some((v) => v > 0);
    scene.add(this.mesh);
  }

  burn(cell, time) {
    const list = this.cells.get(cell);
    if (!list) return;
    for (const i of list) this.burnAttr.array[i] = time + Math.random() * 0.8;
    this.burnAttr.needsUpdate = true;
    this.charred = true;
  }

  clear(x, z, r) {
    let changed = false;
    for (let i = 0; i < this.items.length; i++) {
      const it = this.items[i];
      if ((it.x - x) ** 2 + (it.z - z) ** 2 < r * r) {
        this.mesh.setMatrixAt(i, ZERO);
        changed = true;
      }
    }
    if (changed) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.touched = true;
    }
  }

  reset() {
    if (this.charred) {
      this.burnAttr.array.fill(0);
      this.burnAttr.needsUpdate = true;
      this.charred = false;
    }
    if (!this.touched) return;
    this.mesh.instanceMatrix.array.set(this.original);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.touched = false;
  }
}

export class Vegetation {
  constructor(terrain, scene, fire = null) {
    this.terrain = terrain;
    this.scene = scene;
    this.fire = fire;
    const rng = seeded(77);
    const blade = plantMaterial({ sway: 2.4, shrink: 0.66, flat: true });
    const stemmed = plantMaterial({ sway: 1.1, shrink: 0.6, flat: false });
    const shrub = plantMaterial({ sway: 0.28, shrink: 0.42, flat: false });
    const still = plantMaterial({ sway: 0, shrink: 0, flat: false });
    this.types = {
      grass: [tuftGeometry(5, 0.36, 0.032, rng), blade],
      tall: [tuftGeometry(7, 0.68, 0.028, rng, 0.2), blade],
      flower: [flowerGeometry(), blade],
      spike: [spikeGeometry(rng), stemmed],
      wheat: [tuftGeometry(7, 0.82, 0.024, rng), blade],
      reed: [tuftGeometry(6, 1.35, 0.03, rng, 0.28), blade],
      fern: [fernGeometry(rng), blade],
      bush: [bushGeometry(rng, [0.55, 0.04, 0.1]), shrub],
      bloom: [bushGeometry(rng, [1.2, 0.7, 0.85]), shrub],
      rock: [rockGeometry(), still],
      mushroom: [mushroomGeometry(), still],
    };
    this.chunks = new Map();
    this.scars = []; // cleared circles, applied to chunks created later
    this.waves = [];
    this.density = 1;
    this.range = 70;
    this.focus = null;
    this.prime(SPAWN.x, SPAWN.z);
  }

  blocked(x, z) {
    const terrain = this.terrain;
    if (Math.abs(x) > HALF - 2 || Math.abs(z) > HALF - 2) return true;
    const h = terrain.height(x, z);
    if (h < -0.75 || h > 24) return true;
    if (terrain.isPaved(x, z) > 0.3) return true;
    if (pathDistance(x, z) < 1.7) return true;
    if (inRiver(x, z) && h < -0.45) return true;
    if (Math.abs(x) < 3 && Math.abs(z - riverZ(0)) < 8.5) return true;
    return inClearing(x, z, -0.2) && terrain.isPaved(x, z) > 0.05;
  }

  indoors(x, z) {
    return inClearing(x, z, -1.2);
  }

  grow(cx, cz) {
    const rng = seeded(((cx + 40) * 7919 + (cz + 40) * 104729) >>> 0);
    const ox = cx * CHUNK, oz = cz * CHUNK;
    const grassA = new THREE.Color(0x5aa457), grassB = new THREE.Color(0x92c361), grassC = new THREE.Color(0x469072);
    const dry = new THREE.Color(0x9aa86a), deep = new THREE.Color(0x2f7462);
    const petals = [0xffffff, 0xffa8cc, 0xffe07a, 0xb9a2ff, 0x9fd8ff, 0xff7a62, 0xff9c3c, 0xe86ad8];
    const lists = {};
    const place = (kind, count, scale, color, filter, lift = -0.03) => {
      const list = (lists[kind] ||= []);
      for (let i = 0; i < count; i++) {
        const x = ox + rng() * CHUNK, z = oz + rng() * CHUNK;
        const yaw = rng() * TAU, s = scale();
        if (filter ? !filter(x, z) : this.blocked(x, z)) continue;
        list.push({ x, y: this.terrain.height(x, z) + lift, z, yaw, s, color: color(x, z) });
      }
    };
    const meadow = (x, z) => !this.blocked(x, z) && !inWheat(x, z, 0.8) && !this.indoors(x, z);
    const wild = (x, z) => meadow(x, z) && pathDistance(x, z) > 2.7 && !inClearing(x, z, 1.2) && Math.hypot(x - SPAWN.x, z - SPAWN.z) > 4;
    const green = (x, z) => {
      const c = grassA.clone().lerp(grassB, Math.min(1, Math.max(0, (fbm(x * 0.07, z * 0.07) - 0.42) * 5)));
      c.lerp(grassC, Math.min(1, Math.max(0, (fbm(x * 0.045 + 20, z * 0.045 - 11) - 0.5) * 5.5)));
      if (this.terrain.height(x, z) > 9) c.lerp(dry, 0.55);
      if (x < -76 && z > 84) c.lerp(deep, 0.5);
      return c;
    };
    const petal = (x, z) => new THREE.Color(petals[Math.floor(noise2(x * 0.09, z * 0.09) * 21.9) % petals.length]);
    const leafy = [0x4f9c52, 0x3d8a60, 0x6aac48, 0x35785a].map((h) => new THREE.Color(h));

    place('grass', 2500, () => 0.75 + rng() * 0.8, green, meadow);
    place('tall', 260, () => 0.7 + rng() * 0.6, (x, z) => green(x, z).multiplyScalar(1.08), (x, z) => noise2(x * 0.11 - 4, z * 0.11 + 9) > 0.54 && meadow(x, z));
    place('flower', 330, () => 0.8 + rng() * 0.75, petal, (x, z) => noise2(x * 0.14 + 7, z * 0.14) > 0.47 && meadow(x, z));
    place('spike', 110, () => 0.75 + rng() * 0.65, (x, z) => petal(x + 31, z - 17), (x, z) => noise2(x * 0.12 - 13, z * 0.12 + 5) > 0.6 && wild(x, z));
    place('bush', 44, () => 0.55 + rng() * 0.85, () => leafy[Math.floor(rng() * leafy.length)].clone(), (x, z) => noise2(x * 0.075 + 3, z * 0.075 - 8) > 0.5 && wild(x, z));
    place('bloom', 22, () => 0.55 + rng() * 0.65, () => leafy[Math.floor(rng() * leafy.length)].clone(), (x, z) => noise2(x * 0.06 - 21, z * 0.06 + 2) > 0.57 && wild(x, z));
    place('fern', 90, () => 0.65 + rng() * 0.8, () => leafy[Math.floor(rng() * leafy.length)].clone().multiplyScalar(1.2), (x, z) => noise2(x * 0.08 + 50, z * 0.08) > 0.58 && wild(x, z));
    place('rock', 34, () => 0.35 + rng() * rng() * 2, () => new THREE.Color(rng() < 0.5 ? 0x8a82a8 : 0x9c928c), (x, z) => meadow(x, z) && noise2(x * 0.1, z * 0.1 + 40) > 0.45);
    place('mushroom', 26, () => 0.6 + rng() * 0.9, () => new THREE.Color([0xe0483c, 0xf0a040, 0xb070e0, 0xe8d8b8][Math.floor(rng() * 4)]), (x, z) => noise2(x * 0.19, z * 0.19 - 60) > 0.66 && wild(x, z));
    // reeds stand in the shallows
    place('reed', 260, () => 0.7 + rng() * 0.6, () => new THREE.Color(0x7aa858).lerp(new THREE.Color(0xc0b060), rng() * 0.6), (x, z) => {
      const h = this.terrain.height(x, z);
      return inRiver(x, z) && h > WATER_Y - 0.35 && h < WATER_Y + 0.45 && noise2(x * 0.22, z * 0.22) > 0.52 && Math.abs(x) > 4 && Math.abs(x) < HALF - 2 && Math.abs(z) < HALF - 2;
    });

    let any = false;
    for (const [px, pz] of [[0.2, 0.2], [0.5, 0.5], [0.8, 0.8], [0.2, 0.8], [0.8, 0.2], [0.5, 0.1], [0.1, 0.5], [0.9, 0.5], [0.5, 0.9]]) any = any || inWheat(ox + px * CHUNK, oz + pz * CHUNK, 4);
    if (any) {
      const gold = new THREE.Color(0xf0c04a), pale = new THREE.Color(0xe8d878);
      place('wheat', 2600, () => 0.8 + rng() * 0.45, (x, z) => gold.clone().lerp(pale, noise2(x * 0.3, z * 0.9)), (x, z) => !this.blocked(x, z) && inWheat(x, z));
    }
    const patches = [];
    for (const [kind, list] of Object.entries(lists)) {
      if (!list.length) continue;
      const [geometry, material] = this.types[kind];
      const patch = new Patch(this.scene, kind, geometry, material, list, this.fire);
      for (const scar of this.scars) patch.clear(scar.x, scar.z, scar.r);
      patches.push(patch);
    }
    const chunk = { patches, x: ox + CHUNK / 2, z: oz + CHUNK / 2, lod: 0 };
    this.chunks.set(`${cx},${cz}`, chunk);
    this.applyDensity(chunk);
    return chunk;
  }

  prime(x, z) {
    const r = this.range;
    for (let cx = Math.floor((x - r) / CHUNK); cx <= Math.floor((x + r) / CHUNK); cx++) {
      for (let cz = Math.floor((z - r) / CHUNK); cz <= Math.floor((z + r) / CHUNK); cz++) {
        if (!this.chunks.has(`${cx},${cz}`)) this.grow(cx, cz);
      }
    }
  }

  applyDensity(chunk) {
    const d = this.density;
    for (const p of chunk.patches) {
      const quality = p.kind === 'grass' || p.kind === 'tall' ? d : Math.max(0.55, d);
      p.mesh.count = Math.floor(p.full * quality * LOD[p.kind][chunk.lod]);
    }
  }

  setDensity(f) {
    this.density = f;
    for (const c of this.chunks.values()) this.applyDensity(c);
  }

  // show the chunks around the viewer, growing new ones a little at a time
  stream(pos) {
    const reach = this.range + (pos.y > 14 ? 24 : 0);
    let built = 0;
    const r = reach;
    for (let cx = Math.floor((pos.x - r) / CHUNK); cx <= Math.floor((pos.x + r) / CHUNK) && built < 1; cx++) {
      for (let cz = Math.floor((pos.z - r) / CHUNK); cz <= Math.floor((pos.z + r) / CHUNK) && built < 1; cz++) {
        if (this.chunks.has(`${cx},${cz}`)) continue;
        if (Math.hypot((cx + 0.5) * CHUNK - pos.x, (cz + 0.5) * CHUNK - pos.z) > reach + 22) continue;
        this.grow(cx, cz);
        built++;
      }
    }
    const height = Math.max(0, pos.y - this.terrain.height(pos.x, pos.z) - 4);
    for (const c of this.chunks.values()) {
      const d = Math.hypot(c.x - pos.x, c.z - pos.z);
      const visible = d < reach + 16;
      for (const p of c.patches) p.mesh.visible = visible;
      if (!visible) continue;
      const eff = Math.hypot(d, height);
      const lod = eff < 36 ? 0 : eff < 58 ? 1 : 2;
      if (lod !== c.lod) {
        c.lod = lod;
        this.applyDensity(c);
      }
    }
  }

  // fire has reached one cell of its grid
  burn(cell, time) {
    const i = cell % GRID, j = (cell - i) / GRID;
    const chunk = this.chunks.get(`${Math.floor((i * CELL + 1 - HALF) / CHUNK)},${Math.floor((j * CELL + 1 - HALF) / CHUNK)}`);
    if (chunk) for (const p of chunk.patches) p.burn(cell, time);
  }

  clear(x, z, r) {
    this.scars.push({ x, z, r });
    if (this.scars.length > 600) this.scars.shift();
    for (const c of this.chunks.values()) {
      if (Math.abs(c.x - x) > r + CHUNK / 2 || Math.abs(c.z - z) > r + CHUNK / 2) continue;
      for (const p of c.patches) p.clear(x, z, r);
    }
  }

  // undo scorched and flattened patches around a point
  regrow(x, z, r) {
    this.scars = this.scars.filter((s) => Math.hypot(s.x - x, s.z - z) > r);
    for (const c of this.chunks.values()) {
      if (Math.abs(c.x - x) > r + CHUNK / 2 || Math.abs(c.z - z) > r + CHUNK / 2) continue;
      for (const p of c.patches) p.reset();
    }
  }

  wave(pos, radius, strength) {
    this.waves.push({ x: pos.x, z: pos.z, r: 0.5, max: radius, w: strength });
    if (this.waves.length > 4) this.waves.shift();
  }

  update(dt, pos) {
    if (pos) this.stream(pos);
    for (let i = this.waves.length - 1; i >= 0; i--) {
      const w = this.waves[i];
      w.r += dt * 26;
      if (w.r > w.max) this.waves.splice(i, 1);
    }
    const push = shared.uPush.value;
    for (let i = 0; i < 4; i++) {
      const w = this.waves[i];
      if (w) push[i].set(w.x, w.z, w.r, w.w * (1 - w.r / w.max));
      else push[i].set(0, 0, 0, 0);
    }
  }

  reset() {
    this.scars.length = 0;
    for (const c of this.chunks.values()) for (const p of c.patches) p.reset();
    this.waves.length = 0;
  }
}
