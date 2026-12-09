// Turns architectural descriptions into lists of breakable pieces.
import * as THREE from 'three';
import { seeded, TAU, UP } from '../core/utils.js';

const Y = new THREE.Vector3(0, 1, 0);
const X = new THREE.Vector3(1, 0, 0);
const Z = new THREE.Vector3(0, 0, 1);

export const rng = seeded(1207);
export const rr = (a, b) => a + rng() * (b - a);
export const rpick = (list) => list[Math.floor(rng() * list.length)];

export function shade(hex, amount = 0.1) {
  const c = new THREE.Color(hex);
  c.multiplyScalar(1 + (rng() - 0.5) * amount * 2);
  return c;
}

export const yawQ = (yaw) => new THREE.Quaternion().setFromAxisAngle(Y, yaw);

export class Structure {
  constructor(map, type, { x = 0, y = 0, z = 0, yaw = 0 } = {}) {
    this.def = { type, pieces: [] };
    map.structures.push(this.def);
    this.origin = new THREE.Vector3(x, y, z);
    this.q = yawQ(yaw);
  }

  // add a piece given in the structure's local frame
  add(m, x, y, z, sx, sy, sz, color, { q = null, g = null, span = null, ground = false, float = false, vary = 0.1, branch = 0 } = {}) {
    const p = new THREE.Vector3(x, y, z).applyQuaternion(this.q).add(this.origin);
    const quat = this.q.clone();
    if (q) quat.multiply(q);
    const piece = {
      m,
      g: g || (m === 'stone' ? 'stone' : null),
      p: [p.x, p.y, p.z],
      q: [quat.x, quat.y, quat.z, quat.w],
      d: [sx, sy, sz],
      c: color && color.isColor ? color : shade(color, vary),
      ground,
    };
    if (span !== null) piece.span = span;
    if (float) piece.float = true;
    if (branch) piece.branch = branch;
    this.def.pieces.push(piece);
    return piece;
  }
}

const GAP = 0.02;

/**
 * Running-bond wall from (ax,az) to (bx,bz) in local space.
 * openings: [{ u0, u1, y0, y1, fill: 'window' | null }] with u measured along the wall.
 */
export function wall(s, { ax, az, bx, bz, y0 = 0, rows, bh, bl, thick, mat = 'stone', color, openings = [], vary = 0.13, ground = false, span = null, sink = 0 }) {
  const dx = bx - ax, dz = bz - az;
  const len = Math.hypot(dx, dz);
  const yaw = Math.atan2(-dz, dx);
  const q = yawQ(yaw);
  const ux = dx / len, uz = dz / len;
  const place = (u0, u1, y, h, m, c, t, extra = {}) => {
    const u = (u0 + u1) / 2;
    s.add(m, ax + ux * u, y, az + uz * u, u1 - u0 - GAP, h - GAP, t, c, { q, span, ...extra });
  };
  for (let r = 0; r < rows; r++) {
    const yb = y0 + r * bh - (r === 0 ? sink : 0), yt = y0 + (r + 1) * bh;
    let u = r % 2 ? -bl / 2 : 0;
    while (u < len - 0.05) {
      let a = Math.max(0, u), b = Math.min(len, u + bl);
      u += bl;
      if (b - a < 0.28) continue;
      if (len - b < 0.28) { b = len; u = len; }
      let parts = [[a, b]];
      for (const o of openings) {
        const cy = (y0 + r * bh + yt) / 2;
        if (cy < o.y0 || cy > o.y1) continue;
        const next = [];
        for (const [p0, p1] of parts) {
          if (p1 <= o.u0 || p0 >= o.u1) { next.push([p0, p1]); continue; }
          if (o.u0 - p0 > 0.12) next.push([p0, o.u0]);
          if (p1 - o.u1 > 0.12) next.push([o.u1, p1]);
        }
        parts = next;
      }
      for (const [p0, p1] of parts) place(p0, p1, (yb + yt) / 2, yt - yb, mat, color, thick, { vary, ground: ground && r === 0 });
    }
  }
  for (const o of openings) {
    if (o.fill !== 'window') continue;
    const rowY0 = y0 + Math.ceil((o.y0 - y0) / bh - 0.5) * bh;
    const rowY1 = y0 + (Math.floor((o.y1 - y0) / bh - 0.5) + 1) * bh;
    if (rowY1 - rowY0 < 0.2) continue;
    place(o.u0, o.u1, (rowY0 + rowY1) / 2, rowY1 - rowY0, 'window', o.color ?? 0xffc873, thick * 0.55, { vary: 0.08 });
  }
}

/** Hollow round tower built from tangential blocks. */
export function roundTower(s, { x = 0, z = 0, y0 = 0, radius, taper = 0, rows, bh, bl = 1.1, thick = 0.6, color, doorAngle = null, windows = [], mat = 'stone', vary = 0.13 }) {
  const n = Math.max(7, Math.round((TAU * radius) / bl));
  for (let r = 0; r < rows; r++) {
    const rad = radius - (taper * r) / rows;
    const arc = (TAU * rad) / n;
    for (let i = 0; i < n; i++) {
      const a = ((i + (r % 2) * 0.5) / n) * TAU;
      const cy = y0 + (r + 0.5) * bh;
      if (doorAngle !== null && r < Math.ceil(2.3 / bh)) {
        const diff = Math.abs(Math.atan2(Math.sin(a - doorAngle), Math.cos(a - doorAngle)));
        if (diff * rad < 0.85) continue;
      }
      let isWindow = false;
      for (const w of windows) {
        const diff = Math.abs(Math.atan2(Math.sin(a - w.a), Math.cos(a - w.a)));
        if (r >= w.r && r < w.r + (w.h || 2) && diff < Math.PI / n + 0.01) isWindow = true;
      }
      const q = yawQ(-a - Math.PI / 2);
      const px = x + Math.cos(a) * rad, pz = z + Math.sin(a) * rad;
      if (isWindow) s.add('window', px, cy, pz, arc * 0.9, bh - GAP, thick * 0.5, 0xffc873, { q, vary: 0.08 });
      else s.add(mat, px, cy, pz, arc - 0.015, bh - GAP, thick, color, { q, vary });
    }
  }
  return y0 + rows * bh;
}

/** Disc-shaped wooden floor made of planks. */
export function discFloor(s, { x = 0, z = 0, y, radius, color = 0x8c5f40, plank = 0.7 }) {
  for (let u = -radius + plank / 2; u < radius; u += plank) {
    const half = Math.sqrt(Math.max(0, radius * radius - u * u));
    if (half < 0.5) continue;
    s.add('wood', x + u, y, z, plank - GAP, 0.14, half * 2, color);
  }
}

/** Conical roof of tilted tiles. */
export function coneRoof(s, { x = 0, z = 0, y0, radius, height, color, tile = 0.95, rowLen = 0.8, finial = true }) {
  const slant = Math.hypot(radius, height);
  const rows = Math.max(3, Math.round(slant / rowLen));
  const pitch = Math.atan2(height, radius);
  for (let k = 0; k < rows; k++) {
    const f = (k + 0.5) / rows;
    const r = radius * (1 - f);
    const y = y0 + height * f;
    const m = Math.max(5, Math.round((TAU * Math.max(r, 0.2)) / tile));
    for (let i = 0; i < m; i++) {
      const a = ((i + (k % 2) * 0.5) / m) * TAU;
      const q = yawQ(Math.PI / 2 - a).multiply(new THREE.Quaternion().setFromAxisAngle(X, pitch));
      const arc = (TAU * (r + radius / rows / 2)) / m;
      s.add('roof', x + Math.cos(a) * r, y, z + Math.sin(a) * r, arc * 0.98, 0.16, (slant / rows) * 1.18, color, { q, vary: 0.14, span: 9 });
    }
  }
  if (finial) {
    s.add('metal', x, y0 + height + 0.25, z, 0.22, 0.8, 0.22, 0xffd27a, { vary: 0.03 });
    s.add('metal', x, y0 + height + 0.85, z, 0.5, 0.62, 0.5, 0xffd27a, { g: 'crystal', vary: 0.03 });
  }
}

/** Gable roof with its ridge running along local x. */
export function gableRoof(s, { x = 0, z = 0, y0, w, d, rise, color, overhang = 0.45, col = 1.25, rowLen = 0.68, gable = null, gableThick = 0.3 }) {
  const run = d / 2 + overhang;
  const drop = (rise * overhang) / (d / 2);
  const slant = Math.hypot(run, rise + drop);
  const rows = Math.max(3, Math.round(slant / rowLen));
  const pitch = Math.atan2(rise + drop, run);
  const cols = Math.max(2, Math.round((w + overhang * 2) / col));
  const cw = (w + overhang * 2) / cols;
  for (const side of [1, -1]) {
    const q = new THREE.Quaternion().setFromAxisAngle(X, pitch * side);
    for (let k = 0; k < rows; k++) {
      const f = (k + 0.5) / rows;
      for (let i = 0; i < cols; i++) {
        s.add('roof', x - w / 2 - overhang + (i + 0.5) * cw, y0 - drop + (rise + drop) * f + 0.08, z + side * run * (1 - f),
          cw - 0.015, 0.15, (slant / rows) * 1.2, color, { q, vary: 0.13 });
      }
    }
  }
  s.add('wood', x, y0 + rise + 0.14, z, w + overhang * 2 + 0.1, 0.24, 0.3, 0x6b4230);
  if (gable !== null) {
    const gr = Math.max(2, Math.round(rise / 0.6));
    const gh = rise / gr;
    for (const side of [-1, 1]) {
      for (let k = 0; k < gr; k++) {
        const width = d * (1 - (k + 0.35) / gr);
        const n = Math.max(1, Math.round(width / 1.3));
        for (let i = 0; i < n; i++) {
          s.add('plaster', x + side * (w / 2 - gableThick / 2), y0 + (k + 0.5) * gh, z - width / 2 + ((i + 0.5) * width) / n,
            gableThick, gh - GAP, width / n - GAP, gable, { vary: 0.05 });
        }
      }
    }
  }
}

export function house(map, spec, y) {
  const { x, z, yaw, w, d, roof, wall: wallColor } = spec;
  const s = new Structure(map, 'house', { x, y, z, yaw });
  const stone = rpick([0xb3a6bd, 0xc0afb4, 0xa8a4bf, 0xbcb0a8]);
  const t = 0.4;
  const hw = w / 2, hd = d / 2;
  const win = (u, y0, y1) => ({ u0: u - 0.45, u1: u + 0.45, y0, y1, fill: 'window' });
  // ground floor: front (+z) with door
  const ground = { rows: 4, bh: 0.62, bl: 1.15, thick: t, color: stone, sink: 0.2 };
  wall(s, { ax: -hw, az: hd - t / 2, bx: hw, bz: hd - t / 2, ...ground, openings: [{ u0: hw - 0.65, u1: hw + 0.65, y0: -1, y1: 2.1 }, win(1.05, 0.62, 1.86), win(w - 1.05, 0.62, 1.86)] });
  wall(s, { ax: -hw, az: -hd + t / 2, bx: hw, bz: -hd + t / 2, ...ground, openings: [win(hw, 0.62, 1.86)] });
  wall(s, { ax: -hw + t / 2, az: -hd + t, bx: -hw + t / 2, bz: hd - t, ...ground, openings: [win(hd - t, 0.62, 1.86)] });
  wall(s, { ax: hw - t / 2, az: -hd + t, bx: hw - t / 2, bz: hd - t, ...ground, openings: [] });
  s.add('wood', 0, 1.05, hd - t / 2 - 0.06, 1.24, 2.1, 0.14, 0x7a4a30);
  const gy = 4 * 0.62;
  // floor / jetty
  const planks = Math.round(w / 0.9);
  for (let i = 0; i < planks; i++) {
    s.add('wood', -hw + ((i + 0.5) * w) / planks, gy + 0.09, 0, w / planks - GAP, 0.18, d + 0.34, 0x8a5b3c);
  }
  // upper floor
  const uy = gy + 0.18, ur = 3, ubh = 0.76;
  const e = 0.14, tw = 0.3;
  const upper = { y0: uy, rows: ur, bh: ubh, bl: 1.35, thick: tw, mat: 'plaster', color: wallColor, vary: 0.04 };
  wall(s, { ax: -hw - e, az: hd + e - tw / 2, bx: hw + e, bz: hd + e - tw / 2, ...upper, openings: [win(w * 0.3, uy + 0.6, uy + 1.7), win(w * 0.72, uy + 0.6, uy + 1.7)] });
  wall(s, { ax: -hw - e, az: -hd - e + tw / 2, bx: hw + e, bz: -hd - e + tw / 2, ...upper, openings: [win(w * 0.5, uy + 0.6, uy + 1.7)] });
  wall(s, { ax: -hw - e + tw / 2, az: -hd - e + tw, bx: -hw - e + tw / 2, bz: hd + e - tw, ...upper, openings: [win(hd, uy + 0.6, uy + 1.7)] });
  wall(s, { ax: hw + e - tw / 2, az: -hd - e + tw, bx: hw + e - tw / 2, bz: hd + e - tw, ...upper, openings: [win(hd, uy + 0.6, uy + 1.7)] });
  const top = uy + ur * ubh;
  const timber = 0x6e4430;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      s.add('wood', sx * (hw + e), (uy + top) / 2, sz * (hd + e), 0.26, top - uy, 0.26, timber);
      s.add('wood', sx * (hw - 0.02), gy / 2 - 0.05, sz * (hd - 0.02), 0.22, gy + 0.1, 0.22, timber);
    }
  }
  for (const sz of [-1, 1]) {
    s.add('wood', 0, top + 0.1, sz * (hd + e - 0.08), w + 0.5, 0.2, 0.26, timber);
    s.add('wood', 0, uy + 0.07, sz * (hd + e + 0.02), w + 0.4, 0.14, 0.14, timber);
    s.add('wood', 0, (uy + top) / 2, sz * (hd + e + 0.02), 0.16, top - uy, 0.1, timber);
  }
  for (const sx of [-1, 1]) {
    s.add('wood', sx * (hw + e - 0.08), top + 0.1, 0, 0.26, 0.2, d + 0.02, timber);
    // diagonal braces
    for (const sz of [-1, 1]) {
      const q = new THREE.Quaternion().setFromAxisAngle(X, sz * 0.62);
      s.add('wood', sx * (hw + e + 0.02), uy + 1.1, sz * (hd - 0.55), 0.1, 2.1, 0.14, timber, { q });
    }
  }
  const rise = d * 0.5;
  gableRoof(s, { y0: top + 0.16, w: w + e * 2, d: d + e * 2, rise, color: roof, gable: wallColor });
  // chimney
  const cx = hw * 0.5, cz = -hd * 0.45;
  for (let k = 0; k < 4; k++) s.add('stone', cx, top + 0.55 + k * 0.52, cz, 0.62, 0.5, 0.62, 0x9d8c96);
  s.add('stone', cx, top + 0.55 + 4 * 0.52 - 0.18, cz, 0.8, 0.18, 0.8, 0x7d6f80);
  // hanging banner and flower boxes
  if (rng() < 0.6) s.add('cloth', hw - 0.5, gy + 1.0, hd + e + 0.12, 0.55, 1.4, 0.07, roof);
  s.add('wood', -hw + 1.05, 0.52, hd + 0.1, 1.0, 0.2, 0.26, 0x8a5b3c);
  s.add('leaf', -hw + 1.05, 0.72, hd + 0.12, 0.95, 0.3, 0.34, rpick([0xff8fb0, 0xffc45c, 0xb48cff]), { g: 'leaf' });
}

// a tapering bough from one point to another
function bough(s, ax, ay, az, bx, by, bz, width, color) {
  const dir = new THREE.Vector3(bx - ax, by - ay, bz - az);
  const len = dir.length();
  const q = new THREE.Quaternion().setFromUnitVectors(UP, dir.divideScalar(len));
  s.add('trunk', (ax + bx) / 2, (ay + by) / 2, (az + bz) / 2, width, len, width, color, { g: 'cylinder', q, branch: rr(0.25, 0.7) });
}

const FOLIAGE = {
  oak: [[0x6fbf5a, 0x57ad5c, 0x8cd162], [0x4fa874, 0x68bd72, 0x3f9a78], [0x86c44e, 0xa6d660, 0x66b04a]],
  sakura: [[0xffb3d1, 0xff9ec4, 0xffcbe0, 0xf78fbb]],
  maple: [[0xe9704c, 0xf0954c, 0xd9524a], [0xe9a24c, 0xf0bd58, 0xd9824a], [0xc8486a, 0xe0607a, 0xa83a68]],
  birch: [[0xb6dc5a, 0xcfe870, 0x9acb58], [0xe8d858, 0xf4e87a, 0xd0c048]],
  willow: [[0x8ccf86, 0xa8dc92, 0x74bc80]],
};

export function tree(map, type, x, y, z, scale = 1) {
  const s = new Structure(map, 'tree', { x, y, z, yaw: rr(0, TAU) });
  const S = scale;
  if (type === 'pine' || type === 'cypress') {
    const slim = type === 'cypress';
    const th = 0.9 * S;
    s.add('trunk', 0, th * 0.5 - 0.12, 0, 0.5 * S, th + 0.24, 0.5 * S, 0x6d4a38, { g: 'cylinder' });
    s.add('trunk', 0, th * 1.5, 0, 0.4 * S, th, 0.4 * S, 0x6d4a38, { g: 'cylinder' });
    const col = slim ? rpick([0x2f6a52, 0x3d7a50]) : rpick([0x2f7d68, 0x3a8a62, 0x2c6f72, 0x4a8a58]);
    const tiers = slim ? 5 : 4;
    for (let k = 0; k < tiers; k++) {
      const w = (slim ? 1.9 - k * 0.27 : 3.4 - k * 0.65) * S, h = 1.75 * S;
      s.add('pine', 0, th + 0.7 * S + k * 1.02 * S, 0, w, h, w, new THREE.Color(col).multiplyScalar(1 + k * 0.1), { g: 'pine' });
    }
    return;
  }
  const trunk = { sakura: 0x6a4450, birch: 0xe4dcd2, willow: 0x6e5a40, dead: 0x6a5650 }[type] ?? 0x74503a;
  const sakura = type === 'sakura', birch = type === 'birch', dead = type === 'dead', willow = type === 'willow';
  const seg = (sakura ? 0.95 : birch ? 1.35 : 1.15) * S;
  let ox = 0, oz = 0;
  const lean = sakura ? 0.2 : willow ? 0.12 : 0.05;
  const dirx = rr(-1, 1), dirz = rr(-1, 1);
  for (let k = 0; k < 3; k++) {
    const w = (0.62 - k * 0.1) * S * (birch ? 0.65 : willow ? 1.25 : 1);
    s.add('trunk', ox, seg * (k + 0.5) - (k === 0 ? 0.12 : 0), oz, w, seg + (k === 0 ? 0.24 : 0), w, trunk, { g: 'cylinder' });
    ox += dirx * lean * S * 0.5;
    oz += dirz * lean * S * 0.5;
  }
  const topY = seg * 3;
  if (dead) {
    // a bare, forked snag
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + rr(-0.5, 0.5), h = topY - rr(0, 1.4) * S;
      bough(s, ox * 0.8, h - 0.2 * S, oz * 0.8, ox + Math.cos(a) * rr(0.8, 1.5) * S, h + rr(0.4, 1.2) * S, oz + Math.sin(a) * rr(0.8, 1.5) * S, 0.2 * S, trunk);
    }
    return;
  }
  const palette = rpick(FOLIAGE[type] || FOLIAGE.oak);
  const clump = (cx, cy, cz, size, tall = 0.78) => s.add('leaf', cx, cy, cz, size * S, size * tall * S, size * S, rpick(palette), { g: 'leaf', vary: 0.08 });
  clump(ox, topY + 0.55 * S, oz, rr(2.4, 2.9) * (birch ? 0.75 : 1));
  if (birch) {
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + rr(-0.4, 0.4);
      clump(ox + Math.cos(a) * 0.8 * S, topY + rr(-0.6, 0.3) * S, oz + Math.sin(a) * 0.8 * S, rr(1.2, 1.6), 1);
    }
    clump(ox, topY + 1.6 * S, oz, rr(1.2, 1.5), 1.1);
    return;
  }
  const n = sakura || willow ? 6 : 5;
  const spread = sakura ? 1.2 : willow ? 1.15 : type === 'maple' ? 1.1 : 1;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + rr(-0.3, 0.3);
    const r = rr(1.0, 1.55) * S * spread;
    const cx = ox + Math.cos(a) * r, cz = oz + Math.sin(a) * r, cy = topY + rr(-0.3, 0.7) * S;
    clump(cx, cy, cz, rr(1.5, 2.1));
    if (i % 2 === 0) bough(s, ox * 0.9, topY - 0.7 * S, oz * 0.9, cx, cy - 0.25 * S, cz, 0.22 * S, trunk);
    // long fronds hanging from a willow
    if (willow) clump(cx + Math.cos(a) * 0.55 * S, cy - 1.35 * S, cz + Math.sin(a) * 0.55 * S, rr(0.85, 1.1), 2.4);
  }
  clump(ox + rr(-0.4, 0.4), topY + 1.55 * S, oz + rr(-0.4, 0.4), rr(1.5, 1.9));
}

export function crateStack(map, x, y, z, count = 3) {
  const s = new Structure(map, 'props', { x, y, z, yaw: rr(-0.5, 0.5) });
  const c = 0x9a6a42;
  const size = 0.8;
  let n = 0;
  for (let level = 0; level < 3 && n < count; level++) {
    const row = Math.max(1, 3 - level - (count < 4 ? 1 : 0));
    for (let i = 0; i < row && n < count; i++, n++) {
      s.add('wood', (i - (row - 1) / 2) * (size + 0.02), size / 2 + level * size, rr(-0.04, 0.04), size, size, size, c, { q: yawQ(rr(-0.08, 0.08)) });
    }
  }
}

export function barrels(map, x, y, z, count = 3) {
  const s = new Structure(map, 'props', { x, y, z, yaw: rr(0, TAU) });
  const spots = [[0, 0], [0.78, 0.1], [0.34, 0.72], [-0.7, 0.35]];
  for (let i = 0; i < count; i++) {
    const [px, pz] = spots[i % spots.length];
    s.add('wood', px, 0.5, pz, 0.72, 1.0, 0.72, 0x8b5436, { g: 'barrel' });
  }
}

export function lamp(map, x, y, z, color = 0xffd890) {
  const s = new Structure(map, 'lamp', { x, y, z });
  s.add('stone', 0, 0.12, 0, 0.5, 0.34, 0.5, 0x8f84a0);
  s.add('wood', 0, 1.0, 0, 0.18, 1.45, 0.18, 0x5a3b30);
  s.add('wood', 0, 2.4, 0, 0.16, 1.35, 0.16, 0x5a3b30);
  s.add('window', 0, 3.27, 0, 0.28, 0.4, 0.28, color);
  s.add('metal', 0, 3.54, 0, 0.42, 0.16, 0.42, 0x8a6a9a);
}

export function fence(map, ax, az, bx, bz, height) {
  const s = new Structure(map, 'fence');
  const len = Math.hypot(bx - ax, bz - az);
  const n = Math.max(1, Math.round(len / 1.7));
  const yaw = yawQ(Math.atan2(-(bz - az), bx - ax));
  for (let i = 0; i <= n; i++) {
    const x = ax + ((bx - ax) * i) / n, z = az + ((bz - az) * i) / n;
    s.add('wood', x, height(x, z) + 0.5, z, 0.2, 1.2, 0.2, 0x8a5d3e, { q: yaw, ground: true });
  }
  for (let i = 0; i < n; i++) {
    const x = ax + ((bx - ax) * (i + 0.5)) / n, z = az + ((bz - az) * (i + 0.5)) / n;
    for (const h of [0.55, 0.92]) s.add('wood', x, height(x, z) + h, z, len / n, 0.13, 0.09, 0xa5774e, { q: yaw, ground: true });
  }
}

export function stall(map, x, y, z, yaw, cloth) {
  const s = new Structure(map, 'stall', { x, y, z, yaw });
  for (const px of [-1.2, 1.2]) {
    for (const pz of [-0.6, 0.6]) s.add('wood', px, 1.15, pz, 0.14, 2.3, 0.14, 0x7a5138);
  }
  s.add('wood', 0, 0.95, 0.45, 2.55, 0.16, 0.8, 0xa87850);
  s.add('wood', 0, 0.45, 0.45, 2.3, 0.84, 0.3, 0x8f6243);
  const q = new THREE.Quaternion().setFromAxisAngle(X, 0.28);
  for (let i = 0; i < 5; i++) s.add('cloth', -1.1 + i * 0.55, 2.38, 0, 0.55, 0.09, 1.8, i % 2 ? cloth : 0xfff0da, { q });
  for (let i = 0; i < 6; i++) {
    s.add('leaf', -1 + i * 0.4, 1.15, 0.45, 0.3, 0.26, 0.3, rpick([0xff6a4c, 0xffc44a, 0x8ad05a, 0xb77cff]), { g: 'leaf' });
  }
}

export { X, Y, Z };
