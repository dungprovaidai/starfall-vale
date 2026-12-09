// The old heart of Starfall Vale (castle, village, bridges, towers, windmill, ruins, forests),
// followed by the wider realm built in regions.js.
import * as THREE from 'three';
import { TAU } from '../core/utils.js';
import { HOUSES, CASTLE, WIZARD, WINDMILL, PLAZA, SPAWN, FARMMILL, BRIDGES, riverZ, pathDistance } from './layout.js';
import { buildRealm, forestsAndRocks, roadside } from './regions.js';
import { Structure, wall, roundTower, discFloor, coneRoof, house, tree, crateStack, barrels, lamp, fence, stall, rr, rpick, rng, yawQ, X } from './builders.js';

function castle(map) {
  const y = CASTLE.y;
  const { x0, x1, z0, z1 } = CASTLE;
  const stone = 0xbfb3cf, stoneDark = 0xa395b8, roofBlue = 0x4a62b0;
  const walls = new Structure(map, 'castle', { y });
  const rows = 7, bh = 0.74, bl = 1.7, t = 1.1;
  const base = { rows, bh, bl, thick: t, color: stone, sink: 0.35 };
  const gate = 2.7;
  wall(walls, { ax: x0 + 2.6, az: z1, bx: -gate, bz: z1, ...base });
  wall(walls, { ax: gate, az: z1, bx: x1 - 2.6, bz: z1, ...base });
  wall(walls, { ax: x0 + 2.6, az: z0, bx: x1 - 2.6, bz: z0, ...base });
  wall(walls, { ax: x0, az: z0 + 2.6, bx: x0, bz: z1 - 2.6, ...base });
  wall(walls, { ax: x1, az: z0 + 2.6, bx: x1, bz: z1 - 2.6, ...base });
  const top = rows * bh;
  const merlons = (ax, az, bx, bz) => {
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.floor(len / 1.7);
    const q = yawQ(Math.atan2(-(bz - az), bx - ax));
    for (let i = 0; i < n; i++) {
      const f = (i + 0.5) / n;
      walls.add('stone', ax + (bx - ax) * f, top + 0.36, az + (bz - az) * f, 0.85, 0.72, t, stoneDark, { q });
    }
  };
  merlons(x0 + 2.6, z1, -gate - 0.9, z1);
  merlons(gate + 0.9, z1, x1 - 2.6, z1);
  merlons(x0 + 2.6, z0, x1 - 2.6, z0);
  merlons(x0, z0 + 2.6, x0, z1 - 2.6);
  merlons(x1, z0 + 2.6, x1, z1 - 2.6);

  // gatehouse: piers, arch and banners
  for (const side of [-1, 1]) {
    const px = side * (gate + 0.75);
    for (let k = 0; k < 9; k++) walls.add('stone', px, k * 0.74 + 0.37 - (k ? 0 : 0.15), z1 + 0.15, 1.5, 0.72 + (k ? 0 : 0.3), 1.6, stoneDark);
    walls.add('window', px, 4.4, z1 + 1.0, 0.45, 0.7, 0.14, 0xffb85c);
    walls.add('cloth', px, 2.9, z1 + 1.05, 0.9, 2.1, 0.09, 0xb8385c);
    walls.add('roof', px, 9 * 0.74 + 0.5, z1 + 0.15, 1.9, 1.0, 2.0, roofBlue, { g: 'pine', span: 9 });
  }
  const vous = 9;
  for (let i = 0; i <= vous; i++) {
    const a = Math.PI * (i / vous);
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), a - Math.PI / 2);
    walls.add('stone', Math.cos(a) * (gate + 0.05), 2.4 + Math.sin(a) * 2.3, z1, 0.95, 0.75, t + 0.25, 0xd6c9dc, { q, span: 8 });
  }
  for (let i = 0; i < 4; i++) walls.add('stone', -2.1 + i * 1.4, 5.55, z1, 1.38, 0.8, t, stone, { span: 7 });
  walls.add('metal', 0, 5.5, z1 + 0.66, 0.8, 0.9, 0.25, 0xffd27a, { g: 'crystal' });

  // corner towers
  for (const [tx, tz] of [[x0, z1], [x1, z1], [x0, z0], [x1, z0]]) {
    const s = new Structure(map, 'tower', { x: tx, y, z: tz });
    const face = Math.atan2(tz > -56 ? 1 : -1, tx > 0 ? 1 : -1);
    s.add('stone', 0, -0.35, 0, 1.2, 1.1, 1.2, stoneDark, { ground: true });
    const h = roundTower(s, { radius: 2.85, y0: -0.2, rows: 13, bh: 0.76, bl: 1.2, thick: 0.62, color: stone,
      windows: [{ a: face, r: 5 }, { a: face, r: 9 }, { a: Math.PI / 2, r: 9 }, { a: 0, r: 9 }, { a: Math.PI, r: 9 }] });
    discFloor(s, { y: 5.25, radius: 2.7 });
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU;
      s.add('stone', Math.cos(a) * 3.12, h - 0.2, Math.sin(a) * 3.12, 1.5, 0.5, 0.55, stoneDark, { q: yawQ(-a - Math.PI / 2) });
    }
    coneRoof(s, { y0: h + 0.05, radius: 3.55, height: 5, color: roofBlue, tile: 1.2, rowLen: 1.0 });
  }

  // keep
  const keep = new Structure(map, 'keep', { x: 0, y, z: -61 });
  const kw = 15, kd = 11, kr = 13, kbh = 0.76, kt = 0.7;
  const hw = kw / 2, hd = kd / 2;
  const win = (u, row) => ({ u0: u - 0.55, u1: u + 0.55, y0: row * kbh, y1: (row + 2) * kbh, fill: 'window' });
  const opts = { rows: kr, bh: kbh, bl: 1.6, thick: kt, color: 0xcabfd6, sink: 0.35 };
  wall(keep, { ax: -hw, az: hd, bx: hw, bz: hd, ...opts, openings: [{ u0: hw - 1.5, u1: hw + 1.5, y0: -1, y1: 3.2 }, win(2.4, 2), win(kw - 2.4, 2), win(2.4, 7), win(5.2, 7), win(kw - 5.2, 7), win(kw - 2.4, 7), win(hw, 10)] });
  wall(keep, { ax: -hw, az: -hd, bx: hw, bz: -hd, ...opts, openings: [win(3, 7), win(hw, 7), win(kw - 3, 7)] });
  wall(keep, { ax: -hw, az: -hd + kt / 2, bx: -hw, bz: hd - kt / 2, ...opts, openings: [win(2.6, 3), win(kd - 3.3, 3), win(2.6, 8), win(kd - 3.3, 8)] });
  wall(keep, { ax: hw, az: -hd + kt / 2, bx: hw, bz: hd - kt / 2, ...opts, openings: [win(2.6, 3), win(kd - 3.3, 3), win(2.6, 8), win(kd - 3.3, 8)] });
  for (const fy of [3.85, 7.65]) {
    for (let i = 0; i < 12; i++) keep.add('wood', -hw + ((i + 0.5) * kw) / 12, fy, 0, kw / 12 - 0.03, 0.2, kd - 0.2, 0x8a5b3c, { span: 7 });
  }
  const kh = kr * kbh;
  for (let i = 0; i < 12; i++) keep.add('wood', -hw + ((i + 0.5) * kw) / 12, kh + 0.12, 0, kw / 12 - 0.02, 0.24, kd + 0.5, 0x74503a, { span: 8 });
  for (const side of [-1, 1]) {
    for (let i = 0; i < 8; i++) keep.add('stone', -hw + 0.8 + i * ((kw - 1.6) / 7), kh + 0.66, side * hd, 0.9, 0.84, 0.7, stoneDark);
    for (let i = 1; i < 5; i++) keep.add('stone', side * hw, kh + 0.66, -hd + i * (kd / 5), 0.7, 0.84, 0.9, stoneDark);
  }
  // great spire rising out of the keep
  const sh = roundTower(keep, { y0: kh + 0.25, radius: 3, rows: 9, bh: 0.76, bl: 1.25, thick: 0.6, color: 0xd2c6dc,
    windows: [{ a: Math.PI / 2, r: 4, h: 3 }, { a: 0, r: 4 }, { a: Math.PI, r: 4 }, { a: -Math.PI / 2, r: 4 }] });
  coneRoof(keep, { y0: sh, radius: 3.8, height: 6.5, color: 0x8a4ea8, tile: 1.25, rowLen: 1.0 });
  // front steps and braziers
  for (let k = 0; k < 2; k++) keep.add('stone', 0, 0.12 - k * 0.08, hd + 0.75 + k * 0.6, 4.4 + k, 0.26 - k * 0.08, 0.6, stoneDark, { ground: true });
  for (const bx of [-3.2, 3.2]) {
    const s = new Structure(map, 'lamp', { x: bx, y, z: -54.3 });
    s.add('stone', 0, 0.5, 0, 0.7, 1.1, 0.7, stoneDark, { ground: true });
    s.add('window', 0, 1.28, 0, 0.55, 0.45, 0.55, 0xff9a44);
  }
}

function wizardTower(map) {
  const { x, z, y, r } = WIZARD;
  const s = new Structure(map, 'tower', { x, y, z });
  const stone = 0x9d93c4;
  const face = Math.atan2(0.2, -1);
  const windows = [];
  for (let k = 0; k < 10; k++) windows.push({ a: face + k * 1.25, r: 4 + k * 2, h: 2 });
  const h = roundTower(s, { radius: r, taper: 0.7, y0: -0.25, rows: 25, bh: 0.74, bl: 1.15, thick: 0.62, color: stone, doorAngle: face, windows });
  for (const fy of [4.25, 9.4, 14.3]) discFloor(s, { y: fy, radius: r - 0.25 - fy * 0.028 });
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * TAU;
    s.add('wood', Math.cos(a) * 3.25, h + 0.05, Math.sin(a) * 3.25, 1.35, 0.28, 1.8, 0x6e4660, { q: yawQ(-a - Math.PI / 2), span: 6 });
  }
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    s.add('wood', Math.cos(a) * 3.7, h + 0.7, Math.sin(a) * 3.7, 0.18, 1.1, 0.18, 0x5c3a50);
  }
  const top = roundTower(s, { radius: 2.25, y0: h + 0.16, rows: 4, bh: 0.74, bl: 1.15, thick: 0.5, color: 0xb3a8d6,
    windows: [0, 1, 2, 3, 4, 5].map((i) => ({ a: (i * TAU) / 6, r: 1, h: 2 })) });
  coneRoof(s, { y0: top, radius: 3.6, height: 7.2, color: 0x5a3f96, tile: 1.2, rowLen: 0.95 });
}

function windmill(map, { x, z, y, r }, roofColor = 0xb85064) {
  const s = new Structure(map, 'windmill', { x, y, z });
  const h = roundTower(s, { radius: r, taper: 0.75, y0: -0.25, rows: 13, bh: 0.74, bl: 1.2, thick: 0.6, color: 0xe8d9c4,
    doorAngle: Math.PI / 2, windows: [{ a: 0, r: 5 }, { a: Math.PI, r: 7 }, { a: -Math.PI / 2, r: 9 }] });
  discFloor(s, { y: 4.6, radius: r - 0.6 });
  discFloor(s, { y: h + 0.07, radius: r - 0.4 });
  coneRoof(s, { y0: h + 0.16, radius: 3, height: 3.4, color: roofColor, tile: 1.1, rowLen: 0.85 });
  // hub on the east face, looking towards the village
  const hubY = h - 1.4;
  const hx = r - 0.55;
  const axle = s.add('wood', hx + 0.45, hubY, 0, 0.9, 0.7, 0.7, 0x6b4230, { span: 8 });
  const sails = new Structure(map, 'sails', { x: x + hx + 1.15, y: y + hubY, z });
  sails.def.spin = { pivot: [x + hx + 1.15, y + hubY, z], axis: [1, 0, 0], speed: 0.45 };
  sails.add('metal', 0, 0, 0, 0.45, 0.6, 0.6, 0xffd27a).anchorTo = axle;
  for (let b = 0; b < 4; b++) {
    const q = new THREE.Quaternion().setFromAxisAngle(X, (b * Math.PI) / 2 + 0.3);
    const at = (u, v) => new THREE.Vector3(0, u, v).applyQuaternion(q);
    for (let k = 0; k < 4; k++) {
      let p = at(0.95 + k * 1.28, 0);
      sails.add('wood', p.x, p.y, p.z, 0.2, 1.3, 0.2, 0x6b4230, { q, span: 40 });
      if (k > 0) {
        p = at(0.95 + k * 1.28, 0.52);
        sails.add('cloth', p.x + 0.02, p.y, p.z, 0.08, 1.2, 0.85, 0xfff2dc, { q, span: 40 });
      }
    }
  }
}

function stoneBridge(map, terrain, bx) {
  const cz = riverZ(bx);
  const s = new Structure(map, 'bridge', { x: bx, z: cz });
  const stone = 0xc2b4c4, dark = 0x9f90aa;
  const half = 8, width = 4.6;
  const deck = (u) => 0.12 + 0.85 * Math.cos((u / half) * (Math.PI / 2));
  const piers = [-2.35, 2.35];
  const pierHalf = 0.7;
  // arch underside above the water
  const openings = [[-6.4, -3.05], [-1.65, 1.65], [3.05, 6.4]];
  const under = (u) => {
    for (const [a, b] of openings) {
      if (u > a && u < b) {
        const f = (u - (a + b) / 2) / ((b - a) / 2);
        return -1.5 + (deck(u) - 0.45 + 1.5) * Math.sqrt(Math.max(0, 1 - f * f));
      }
    }
    return null;
  };
  // piers down to the river bed
  for (const pu of piers) {
    for (const side of [-1.5, 0, 1.5]) {
      let y = terrain.height(bx + side, cz + pu) - 0.25;
      const top = deck(pu) - 0.34;
      const n = Math.max(1, Math.round((top - y) / 0.72));
      const bh = (top - y) / n;
      for (let k = 0; k < n; k++) s.add('stone', side, y + (k + 0.5) * bh, pu, 1.48, bh - 0.02, pierHalf * 2, dark, { ground: k === 0 });
    }
  }
  // deck
  const seg = 1.0;
  for (let i = 0; i < half * 2; i++) {
    const u = -half + (i + 0.5) * seg;
    const slope = Math.atan((deck(u + 0.5) - deck(u - 0.5)) / seg);
    const q = new THREE.Quaternion().setFromAxisAngle(X, -slope);
    const n = 4;
    for (let j = 0; j < n; j++) {
      const off = i % 2 ? 0.12 : -0.12;
      s.add('stone', -width / 2 + (j + 0.5) * (width / n) + (j === 0 || j === n - 1 ? 0 : off), deck(u) - 0.17, u, width / n - 0.03, 0.36, seg - 0.01, stone, { q, span: 6, ground: Math.abs(u) > 6.8 });
    }
    // parapet
    for (const side of [-1, 1]) {
      s.add('stone', side * (width / 2 - 0.18), deck(u) + 0.3, u, 0.34, 0.56, seg - 0.05, dark, { q, span: 6 });
    }
  }
  // spandrels and voussoirs on both faces
  for (const side of [-1, 1]) {
    for (let u = -half + 0.5; u < half; u += 1) {
      const lo = under(u);
      if (piers.some((p) => Math.abs(u - p) < pierHalf)) continue;
      const bottom = lo ?? Math.max(-1.2, terrain.height(bx + side * 1.9, cz + u) - 0.2);
      const top = deck(u) - 0.36;
      if (top - bottom < 0.18) continue;
      const n = Math.max(1, Math.round((top - bottom) / 0.55));
      const bh = (top - bottom) / n;
      for (let k = 0; k < n; k++) {
        s.add('stone', side * (width / 2 - 0.4), bottom + (k + 0.5) * bh, u, 0.7, bh - 0.02, 0.98, k === 0 ? 0xd8cbd6 : stone, { span: 6, ground: lo === null && k === 0 });
      }
    }
  }
  // lantern posts at both ends
  for (const side of [-1, 1]) {
    for (const u of [-half + 0.7, 0, half - 0.7]) {
      const px = side * (width / 2 - 0.18), py = deck(u) + 0.58;
      s.add('stone', px, py + 0.22, u, 0.46, 0.46, 0.46, dark);
      s.add('metal', px, py + 0.75, u, 0.13, 0.62, 0.13, 0x6c5a88);
      s.add('window', px, py + 1.25, u, 0.36, 0.42, 0.36, 0xffd890);
    }
  }
}

function woodBridge(map, terrain, x) {
  const cz = riverZ(x);
  const s = new Structure(map, 'bridge', { x, z: cz });
  const half = 7.6;
  const deck = (u) => 0.2 + 0.5 * Math.cos((u / half) * (Math.PI / 2));
  for (let u = -4.8; u <= 4.8; u += 2.4) {
    for (const side of [-1.35, 1.35]) {
      const bottom = terrain.height(x + side, cz + u) - 0.4;
      const top = deck(u) - 0.3;
      s.add('trunk', side, (bottom + top) / 2, u, 0.34, top - bottom, 0.34, 0x6a4434, { g: 'cylinder', ground: true });
    }
    s.add('wood', 0, deck(u) - 0.2, u, 3.1, 0.22, 0.3, 0x74503a);
  }
  for (let u = -half + 0.3; u < half; u += 0.6) {
    const slope = Math.atan((deck(u + 0.3) - deck(u - 0.3)) / 0.6);
    const q = new THREE.Quaternion().setFromAxisAngle(X, -slope);
    s.add('wood', rr(-0.05, 0.05), deck(u), u, 3.2, 0.16, 0.57, 0xa87a52, { q, ground: Math.abs(u) > 6.4, span: 6 });
  }
  for (const side of [-1.5, 1.5]) {
    for (let u = -6; u <= 6.1; u += 2) {
      s.add('wood', side, deck(u) + 0.6, u, 0.18, 1.1, 0.18, 0x6a4434);
      if (u < 5.9) {
        const q = new THREE.Quaternion().setFromAxisAngle(X, -Math.atan((deck(u + 2) - deck(u)) / 2));
        s.add('wood', side, (deck(u) + deck(u + 2)) / 2 + 1.08, u + 1, 0.12, 0.14, 2.05, 0x8a5d3e, { q });
      }
    }
  }
}

function plaza(map, terrain) {
  const { x, z } = PLAZA;
  const y = terrain.height(x + 6, z);
  // fountain with a floating star crystal
  const s = new Structure(map, 'fountain', { x: x + 5.2, y, z: z - 0.5 });
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * TAU;
    s.add('stone', Math.cos(a) * 2.2, 0.28, Math.sin(a) * 2.2, 0.76, 0.66, 0.42, 0xd5c8d8, { q: yawQ(-a - Math.PI / 2) });
  }
  s.add('stone', 0, 0.45, 0, 1.2, 1.0, 1.2, 0xbfb0c8);
  s.add('stone', 0, 1.35, 0, 0.6, 0.8, 0.6, 0xd5c8d8);
  s.add('stone', 0, 1.9, 0, 1.4, 0.3, 1.4, 0xbfb0c8);
  s.add('window', 0, 2.55, 0, 0.7, 1.0, 0.7, 0x7fd8ff, { g: 'crystal', span: 5 });
  stall(map, x - 5.5, terrain.height(x - 5.5, z + 5), z + 5, 2.5, 0xd84a6a);
  stall(map, x - 6.5, terrain.height(x - 6.5, z - 4), z - 4, 0.9, 0x4a86d8);
  stall(map, x + 5.5, terrain.height(x + 5.5, z + 6), z + 6, -2.4, 0x8a58c8);
}

function ruins(map, terrain) {
  const stone = 0xb7adc2, moss = 0x9fae9a;
  // broken arches and walls on the south bank, close to the start
  const arch = (x, z, yaw, broken) => {
    const y = terrain.height(x, z);
    const s = new Structure(map, 'ruin', { x, y, z, yaw });
    for (const side of [-1, 1]) {
      const n = broken && side > 0 ? 3 : 5;
      for (let k = 0; k < n; k++) s.add('stone', side * 1.7, 0.32 + k * 0.72 - (k ? 0 : 0.15), 0, 0.95, 0.7 + (k ? 0 : 0.3), 0.95, k % 3 ? stone : moss);
    }
    if (!broken) {
      for (let i = 0; i <= 6; i++) {
        const a = Math.PI * (i / 6);
        const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), a - Math.PI / 2);
        s.add('stone', Math.cos(a) * 1.7, 3.62 + Math.sin(a) * 1.5, 0, 0.82, 0.62, 0.9, stone, { q, span: 7 });
      }
    }
  };
  arch(-8.5, 20, 0.35, false);
  arch(9, 19, -0.3, true);
  const y = terrain.height(10, 33);
  const s = new Structure(map, 'ruin', { x: 10.5, y, z: 32, yaw: -1.15 });
  wall(s, { ax: -3.5, az: 0, bx: 3.5, bz: 0, rows: 5, bh: 0.62, bl: 1.1, thick: 0.6, color: stone, sink: 0.2, openings: [{ u0: 2.6, u1: 4.2, y0: 1.2, y1: 2.6 }, { u0: 5.2, u1: 7.2, y0: 2.4, y1: 4 }, { u0: 0, u1: 1, y0: 1.8, y1: 4 }] });
  const w2 = new Structure(map, 'ruin', { x: -10, y: terrain.height(-10, 34), z: 33.5, yaw: 1.2 });
  wall(w2, { ax: -3, az: 0, bx: 3, bz: 0, rows: 4, bh: 0.62, bl: 1.0, thick: 0.55, color: moss, sink: 0.2, openings: [{ u0: 3.4, u1: 6, y0: 1.8, y1: 3 }] });
  // standing stones on the western rise
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * TAU;
    const px = -40 + Math.cos(a) * 5, pz = 30 + Math.sin(a) * 5;
    const st = new Structure(map, 'ruin', { x: px, y: terrain.height(px, pz), z: pz, yaw: -a });
    st.add('stone', 0, 0.8, 0, 0.7, 2.1, 1.1, 0x8f88ae, { ground: true });
    st.add('stone', 0, 2.5, 0, 0.62, 1.3, 0.95, 0x9a93b8);
    st.add('window', 0.37, 2.4, 0, 0.08, 0.5, 0.3, 0x8ab8ff);
  }
}

function props(map, terrain) {
  const h = (x, z) => terrain.height(x, z);
  const crates = [[-8.5, -24, 5], [9, -4.5, 3], [-19, -9, 4], [20, -16, 5], [5.5, 28, 6], [-6, 27, 3], [-30, -21, 3], [8, -37, 6], [-8, -37.5, 3]];
  for (const [x, z, n] of crates) crateStack(map, x, h(x, z), z, n);
  const kegs = [[-9, -4, 3], [9.5, -24.5, 4], [-20, -22, 3], [20.5, -7, 3], [-5, 31, 3], [35, -17, 3], [-39, -10, 4]];
  for (const [x, z, n] of kegs) barrels(map, x, h(x, z), z, n);
  for (const [x, z] of [[-3.2, 24], [3.4, 19], [-3.6, -5], [3.6, -23], [-3.6, -33], [3.6, -33], [-11, -13], [30, -17], [-30, -5], [3.2, 36]]) lamp(map, x, h(x, z), z);
  fence(map, -26, 31, -13, 33, h);
  fence(map, 24, 33, 13, 33.5, h);
  fence(map, -34, -26, -22, -27, h);
  fence(map, 22, -29, 33, -30, h);
  fence(map, 34, 2, 34, -9, h);
}

function forests(map, terrain, taken) {
  const clear = (x, z, r) => {
    if (Math.abs(z - riverZ(x)) < 7) return false;
    if (pathDistance(x, z) < 2.8) return false;
    for (const hs of HOUSES) if (Math.hypot(x - hs.x, z - hs.z) < 7) return false;
    if (x > CASTLE.x0 - 8 && x < CASTLE.x1 + 8 && z > CASTLE.z0 - 6 && z < CASTLE.z1 + 8) return false;
    if (Math.hypot(x - WIZARD.x, z - WIZARD.z) < 8 || Math.hypot(x - WINDMILL.x - 3, z - WINDMILL.z) < 10) return false;
    if (Math.hypot(x - PLAZA.x, z - PLAZA.z) < 13) return false;
    if (Math.hypot(x - SPAWN.x, z - SPAWN.z) < 9) return false;
    if (Math.hypot(x + 40, z - 30) < 8) return false;
    for (const [tx, tz] of taken) if (Math.hypot(x - tx, z - tz) < r) return false;
    return true;
  };
  const plant = (type, x, z, s) => {
    taken.push([x, z]);
    tree(map, type, x, terrain.height(x, z), z, s);
  };
  // blossom trees framing the village and the river
  for (const [x, z] of [[-6.5, 0.2], [7, 0.6], [14, 2.6], [-20, -2.5], [21, 1], [-8, 17], [9.5, 15.5], [-5.8, -21], [-26, 14], [27, 22], [31, -4], [-22, -29], [23, -29], [13.5, 38], [-14, 40], [-31, 12], [46, -8], [-52, -2]]) {
    if (Math.abs(z - riverZ(x)) > 5.6) plant('sakura', x, z, rr(0.9, 1.15));
  }
  const grove = (cx, cz, rad, count, types) => {
    let n = 0;
    for (let i = 0; i < count * 12 && n < count; i++) {
      const a = rng() * TAU, d = Math.sqrt(rng()) * rad;
      const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
      if (!clear(x, z, 3.2)) continue;
      plant(rpick(types), x, z, rr(0.85, 1.25));
      n++;
    }
  };
  grove(-58, 18, 17, 22, ['pine', 'pine', 'oak', 'birch']);
  grove(55, 22, 18, 23, ['oak', 'maple', 'birch', 'pine']);
  grove(52, -42, 17, 19, ['pine', 'pine', 'cypress', 'dead']);
  grove(-50, -44, 18, 19, ['pine', 'oak', 'maple']);
  grove(24, 44, 14, 11, ['oak', 'sakura', 'willow']);
  grove(-28, 44, 14, 11, ['birch', 'sakura', 'maple']);
  grove(33, -52, 9, 7, ['maple', 'oak']);
  grove(-34, -58, 9, 7, ['birch', 'cypress']);
  grove(0, -87, 24, 8, ['pine']);
}

export function createMap(terrain) {
  const map = { structures: [] };
  castle(map);
  for (const h of HOUSES) house(map, h, terrain.height(h.x, h.z));
  wizardTower(map);
  windmill(map, WINDMILL);
  windmill(map, { x: FARMMILL.x, z: FARMMILL.z, y: terrain.height(FARMMILL.x, FARMMILL.z), r: 3 }, 0xd89a3c);
  for (const b of BRIDGES) (b.kind === 'stone' ? stoneBridge : woodBridge)(map, terrain, b.x);
  plaza(map, terrain);
  ruins(map, terrain);
  props(map, terrain);
  buildRealm(map, terrain);
  const taken = [];
  roadside(map, terrain, taken);
  forests(map, terrain, taken);
  forestsAndRocks(map, terrain, taken);
  return map;
}
