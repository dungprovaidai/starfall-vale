// The wider realm: Highcrest, the Watch, Starwatch, the Sunken Court, Moonspire, Willowbrook,
// Mirrormere, Goldfields, Ember Fort, Elderwood and the country in between.
import * as THREE from 'three';
import { TAU, noise2, fbm } from '../core/utils.js';
import {
  DWELLINGS, LAKE, ISLE, HIGHCREST, WATCH, VIADUCT, STARWATCH, COURT, ABBEY, FORT, SHRINE, SILOS, WHEAT, WILLOW_GREEN,
  LANDMARKS, PATHS, riverZ, pathDistance, inClearing, inWheat, PLAY,
} from './layout.js';
import { Structure, wall, roundTower, discFloor, coneRoof, gableRoof, tree, crateStack, barrels, lamp, fence, stall, rr, rpick, rng, yawQ, X, Z } from './builders.js';
import {
  dwelling, column, arch, obelisk, statue, dome, watchtower, brokenTower, stoneCircle, brokenChapel, ruinedArches,
  torii, pagoda, giantTree, silo, hayBales, tent, well, palisade, woodTower, dock, boat,
} from './architecture.js';

const turnZ = (a) => new THREE.Quaternion().setFromAxisAngle(Z, a);
const D = Math.PI / 180;

// ------------------------------------------------------------------ Highcrest
function highcrest(map, terrain) {
  const { x: cx, z: cz, y } = HIGHCREST;
  const R = 21;
  const angles = [-48, 12, 84, 144, 204, 264].map((a) => a * D);
  const pts = angles.map((a) => [cx + Math.cos(a) * R, cz + Math.sin(a) * R]);
  const stone = 0xa9a4c4, dark = 0x8a84aa, slate = 0x5a4a8c;
  for (let i = 0; i < pts.length; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % pts.length];
    const s = new Structure(map, 'castle', { y });
    const len = Math.hypot(bx - ax, bz - az);
    const ux = (bx - ax) / len, uz = (bz - az) / len;
    const gate = i === 0 || i === 2; // east gate to the viaduct, south gate to the ramp
    const t0 = 2.7;
    const a0 = [ax + ux * t0, az + uz * t0], b0 = [bx - ux * t0, bz - uz * t0];
    const inner = len - t0 * 2;
    wall(s, { ax: a0[0], az: a0[1], bx: b0[0], bz: b0[1], rows: 7, bh: 0.74, bl: 1.7, thick: 1.0, color: stone, sink: 0.4,
      openings: gate ? [{ u0: inner / 2 - 2.1, u1: inner / 2 + 2.1, y0: -1, y1: 4.4 }] : [{ u0: inner / 2 - 0.4, u1: inner / 2 + 0.4, y0: 2.2, y1: 3.7, fill: 'window' }] });
    const q = yawQ(Math.atan2(-uz, ux));
    const merlons = Math.floor(inner / 1.7);
    for (let k = 0; k < merlons; k++) {
      const f = (k + 0.5) / merlons;
      s.add('stone', a0[0] + (b0[0] - a0[0]) * f, 7 * 0.74 + 0.36, a0[1] + (b0[1] - a0[1]) * f, 0.85, 0.72, 1.0, dark, { q });
    }
    if (gate) {
      const mx = (a0[0] + b0[0]) / 2, mz = (a0[1] + b0[1]) / 2;
      for (let k = 0; k <= 8; k++) {
        const a = Math.PI * (k / 8);
        const off = Math.cos(a) * 2.15;
        s.add('stone', mx + ux * off, 2.35 + Math.sin(a) * 2.0, mz + uz * off, 0.92, 0.7, 1.2, 0xcfc4dc, { q: q.clone().multiply(turnZ(a - Math.PI / 2)), span: 9 });
      }
      for (const side of [-1, 1]) {
        const px = mx + ux * side * 2.75, pz = mz + uz * side * 2.75;
        s.add('cloth', px - uz * -0.62, 3.1, pz + ux * -0.62, 0.9, 2.2, 0.09, 0x3f62b8, { q });
        s.add('window', px - uz * -0.6, 4.7, pz + ux * -0.6, 0.45, 0.65, 0.14, 0xffb85c, { q });
      }
    }
  }
  pts.forEach(([tx, tz], i) => {
    const s = new Structure(map, 'tower', { x: tx, y, z: tz });
    const tall = i % 3 === 0 ? 16 : 12;
    const face = Math.atan2(tz - cz, tx - cx);
    const h = roundTower(s, { radius: 2.7, y0: -0.4, rows: tall, bh: 0.76, bl: 1.2, thick: 0.6, color: stone,
      windows: [{ a: face, r: 5 }, { a: face, r: tall - 3 }, { a: face + Math.PI / 2, r: tall - 3 }, { a: face - Math.PI / 2, r: tall - 3 }] });
    discFloor(s, { y: 5, radius: 2.55 });
    discFloor(s, { y: h + 0.07, radius: 2.75 });
    coneRoof(s, { y0: h + 0.16, radius: 3.3, height: i % 3 === 0 ? 5.6 : 4.2, color: slate, tile: 1.2, rowLen: 1.0 });
  });
  // keep with turrets
  const kx = cx - 5.5, kz = cz - 3;
  const keep = new Structure(map, 'keep', { x: kx, y, z: kz, yaw: -18 * D });
  const kw = 12, kd = 10, hw = kw / 2, hd = kd / 2;
  const win = (u, row) => ({ u0: u - 0.55, u1: u + 0.55, y0: row * 0.76, y1: (row + 2) * 0.76, fill: 'window' });
  const opts = { rows: 14, bh: 0.76, bl: 1.6, thick: 0.7, color: 0xbcb4d2, sink: 0.4 };
  wall(keep, { ax: -hw, az: hd, bx: hw, bz: hd, ...opts, openings: [{ u0: hw - 1.4, u1: hw + 1.4, y0: -1, y1: 3.1 }, win(2.2, 3), win(kw - 2.2, 3), win(2.2, 8), win(hw, 8), win(kw - 2.2, 8), win(hw, 11)] });
  wall(keep, { ax: -hw, az: -hd, bx: hw, bz: -hd, ...opts, openings: [win(2.4, 4), win(kw - 2.4, 4), win(hw, 9)] });
  wall(keep, { ax: -hw, az: -hd + 0.35, bx: -hw, bz: hd - 0.35, ...opts, openings: [win(2.6, 4), win(kd - 3.3, 9)] });
  wall(keep, { ax: hw, az: -hd + 0.35, bx: hw, bz: hd - 0.35, ...opts, openings: [win(2.6, 9), win(kd - 3.3, 4)] });
  for (const fy of [3.9, 7.7]) {
    for (let i = 0; i < 10; i++) keep.add('wood', -hw + ((i + 0.5) * kw) / 10, fy, 0, kw / 10 - 0.03, 0.2, kd - 0.2, 0x7a5040, { span: 7 });
  }
  const kh = 14 * 0.76;
  for (let i = 0; i < 10; i++) keep.add('wood', -hw + ((i + 0.5) * kw) / 10, kh + 0.12, 0, kw / 10 - 0.02, 0.24, kd + 0.4, 0x6a463a, { span: 8 });
  gableRoof(keep, { y0: kh + 0.24, w: kw - 0.6, d: kd - 1.2, rise: 4.2, color: slate, gable: 0xbcb4d2, overhang: 0.3 });
  for (const sx of [-1, 1]) {
    const t = roundTower(keep, { x: sx * hw, z: hd, y0: kh - 1.6, radius: 1.35, rows: 6, bh: 0.7, bl: 0.95, thick: 0.4, color: 0xcbc2dc, windows: [{ a: Math.PI / 2, r: 3, h: 2 }] });
    coneRoof(keep, { x: sx * hw, z: hd, y0: t, radius: 1.75, height: 3.4, color: 0x8a4ea8, tile: 0.95, rowLen: 0.8 });
  }
  // courtyard
  dwelling(map, { kind: 'long', x: cx + 4, z: cz + 9.5, yaw: Math.PI + 0.2, w: 8.4, d: 4.6, roof: 0x5a4a8c, wall: 0x84604c }, terrain);
  well(map, cx + 6, y, cz - 3);
  stall(map, cx - 6, y, cz + 10, 2.6, 0x4a86d8);
  crateStack(map, cx + 10, y, cz + 3, 5);
  barrels(map, cx - 10, y, cz + 7, 4);
  for (const [lx, lz] of [[cx + 14, cz - 3], [cx + 13, cz - 9], [cx - 4, cz + 15], [cx + 2, cz + 15]]) lamp(map, lx, y, lz, 0x9ad0ff);
}

function viaduct(map, terrain) {
  const { ax, az, bx, bz, y } = VIADUCT;
  const L = Math.hypot(bx - ax, bz - az);
  const ux = (bx - ax) / L, uz = (bz - az) / L;
  const q = yawQ(Math.atan2(-uz, ux));
  const s = new Structure(map, 'bridge');
  const place = (u, v, py, sx, sy, sz, c, extra = {}) => {
    const x = ax + ux * u - uz * v, z = az + uz * u + ux * v;
    s.add(extra.mat || 'stone', x, py, z, sx, sy, sz, c, { span: 9, ...extra, q: extra.q ? q.clone().multiply(extra.q) : q });
  };
  const bays = 4, bay = L / bays, width = 4.2, pierL = 1.5;
  const clear = bay - pierL;
  const rise = clear / 2;
  const spring = y - 0.75 - rise;
  const stone = 0xbeb2cc, dark = 0x9a8eb0;
  for (let k = 0; k <= bays; k++) {
    const u = k * bay;
    for (const v of [-1, 1]) {
      const x = ax + ux * u - uz * v, z = az + uz * u + ux * v;
      const base = terrain.height(x, z) - 0.4;
      const top = spring;
      if (top - base > 0.3) {
        const n = Math.max(1, Math.round((top - base) / 0.85));
        const bh = (top - base) / n;
        for (let r = 0; r < n; r++) place(u, v * 1.0, base + (r + 0.5) * bh, pierL + (r < 2 ? 0.35 : 0), bh - 0.02, 1.98 + (r < 2 ? 0.3 : 0), r % 4 === 3 ? 0xd6cade : dark, { ground: r === 0, span: 30 });
      }
      // pier head up to the deck
      for (let h = Math.max(top, base); h < y - 0.5; h += 0.8) place(u, v, h + 0.4, pierL, 0.78, 1.98, stone, { span: 20, ground: h <= base + 0.1 });
    }
  }
  for (let k = 0; k < bays; k++) {
    const mid = (k + 0.5) * bay;
    const seg = 9;
    for (let i = 1; i < seg; i++) {
      const a = Math.PI * (i / seg);
      for (const v of [-1, 1]) place(mid + Math.cos(a) * (clear / 2), v, spring + Math.sin(a) * rise, (Math.PI * (clear / 2)) / seg + 0.12, 0.62, 1.98, 0xdacee0, { q: turnZ(a - Math.PI / 2), span: 12 });
    }
  }
  const n = Math.round(L / 1.15);
  for (let i = 0; i < n; i++) {
    const u = ((i + 0.5) * L) / n;
    for (const v of [-1.05, 1.05]) place(u, v, y - 0.22, L / n - 0.02, 0.44, 2.08, stone);
    for (const v of [-width / 2 + 0.17, width / 2 - 0.17]) {
      place(u, v, y + 0.32, L / n - 0.04, 0.62, 0.34, dark);
      if (i % 5 === 2) {
        place(u, v, y + 1.02, 0.14, 0.8, 0.14, 0x6c5a88, { mat: 'metal' });
        place(u, v, y + 1.62, 0.34, 0.42, 0.34, 0xffd890, { mat: 'window' });
      }
    }
  }
}

function watchAndStarwatch(map, terrain) {
  watchtower(map, WATCH.x + 3, WATCH.y, WATCH.z - 2, { radius: 3, rows: 17, color: 0xc0b4cc, beacon: true });
  crateStack(map, WATCH.x - 3, WATCH.y, WATCH.z + 5, 4);
  barrels(map, WATCH.x - 5, WATCH.y, WATCH.z - 5, 3);

  const { x, z } = STARWATCH;
  const y = terrain.height(x, z);
  const s = new Structure(map, 'tower', { x, y, z });
  const h = roundTower(s, { radius: 4.2, y0: -0.4, rows: 10, bh: 0.76, bl: 1.35, thick: 0.65, color: 0xd4cce4, doorAngle: Math.PI / 4,
    windows: [0, 1, 2, 3, 4, 5].map((i) => ({ a: (i * TAU) / 6, r: 4, h: 3 })) });
  discFloor(s, { y: 3.9, radius: 3.9 });
  discFloor(s, { y: h + 0.07, radius: 4.35 });
  dome(s, { y0: h + 0.16, radius: 4.3, color: 0x44579c, rows: 6 });
  // great telescope poking through the dome
  const tq = turnZ(-0.85);
  for (let k = 0; k < 4; k++) s.add('metal', 2.6 + k * 1.15, h + 3.1 + k * 0.98, 0, 1.15 - k * 0.08, 1.55, 1.15 - k * 0.08, k === 3 ? 0xffd27a : 0xb4a0d8, { g: 'cylinder', q: tq, span: 20 });
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + 0.4;
    const px = x + Math.cos(a) * 8.4, pz = z + Math.sin(a) * 8.4;
    obelisk(map, px, terrain.height(px, pz), pz, 4.6);
  }
}

// ------------------------------------------------------------------ the Sunken Court
function sunkenCourt(map, terrain) {
  const { x: cx, z: cz, y } = COURT;
  const marble = 0xded6e6;
  // great colonnade
  const hall = new Structure(map, 'ruin', { x: cx, y: terrain.height(cx, cz), z: cz });
  const step = 4.6;
  for (let i = 0; i < 7; i++) {
    for (const side of [-1, 1]) {
      const px = (i - 3) * step, pz = side * 6;
      const broken = (i === 5 && side > 0) || (i === 1 && side < 0) ? 0.45 : 0;
      column(hall, px, pz, { h: 6.4, r: 0.55, color: marble, broken });
      const next = i < 6 && !broken && !((i + 1 === 5 && side > 0) || (i + 1 === 1 && side < 0));
      if (next) {
        hall.add('stone', px + step * 0.25, 6.7, pz, step / 2 - 0.02, 0.62, 1.3, marble, { span: 9 });
        hall.add('stone', px + step * 0.75, 6.7, pz, step / 2 - 0.02, 0.62, 1.3, marble, { span: 9 });
        if (rng() < 0.6) hall.add('roof', px + step * 0.5, 7.14, pz, step * 0.94, 0.26, 1.7, 0x8a7cb0, { span: 10 });
      }
    }
  }
  // pediment over the western end
  for (let k = 0; k < 4; k++) {
    const w = 13.6 * (1 - k / 4.4);
    for (let i = 0; i < 4 - k; i++) hall.add('stone', -3 * step, 7.4 + k * 0.7, -w / 2 + ((i + 0.5) * w) / (4 - k), 1.1, 0.68, w / (4 - k) - 0.02, marble, { span: 14 });
  }
  for (let i = 0; i < 8; i++) hall.add('stone', -3 * step, 6.7, -6 + (i + 0.5) * 1.5, 1.25, 0.62, 1.48, marble, { span: 12 });
  // altar with a floating shard
  hall.add('stone', step * 2.2, 0.4, 0, 2.6, 0.9, 2.6, 0x9a90b4, { ground: true });
  hall.add('stone', step * 2.2, 1.1, 0, 1.6, 0.5, 1.6, 0xb4aac8);
  hall.add('window', step * 2.2, 2.3, 0, 0.9, 1.9, 0.9, 0x9ae8ff, { g: 'crystal', span: 8 });

  // domed rotunda
  const rx = cx + 29, rz = cz + 13;
  const rot = new Structure(map, 'ruin', { x: rx, y: terrain.height(rx, rz), z: rz });
  const RR = 5.4, n = 10;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    column(rot, Math.cos(a) * RR, Math.sin(a) * RR, { h: 5.2, r: 0.46, color: marble });
    for (let k = 0; k < 3; k++) {
      const am = a + ((k + 0.5) / 3) * (TAU / n);
      rot.add('stone', Math.cos(am) * RR, 5.5, Math.sin(am) * RR, (TAU * RR) / n / 3 + 0.04, 0.62, 1.1, marble, { q: yawQ(-am - Math.PI / 2), span: 9 });
    }
  }
  dome(rot, { y0: 5.85, radius: RR + 0.2, color: 0x6a8ab4, rows: 6 });

  // aqueduct marching across the north
  const aq = new Structure(map, 'ruin', { y: 0 });
  const ay = cz - 28;
  const bay = 6.4;
  for (let k = 0; k <= 11; k++) {
    const px = cx - 36 + k * bay;
    const g = terrain.height(px, ay);
    const spring = 6.6 + y - g;
    const rows = Math.max(2, Math.round(spring / 0.85));
    for (let r = 0; r < rows; r++) aq.add('stone', px, g - 0.2 + (r + 0.5) * ((spring + 0.2) / rows), ay, 1.4, (spring + 0.2) / rows - 0.02, 1.8, r % 5 === 4 ? 0xd2c8dc : 0xaca2bc, { ground: r === 0, span: 30 });
    if (k === 11) break;
    if (k === 7) continue; // a bay long since fallen
    const mx = px + bay / 2, rad = (bay - 1.4) / 2;
    const sy = y + 6.6;
    for (let i = 0; i <= 9; i++) {
      const a = Math.PI * (i / 9);
      aq.add('stone', mx + Math.cos(a) * rad, sy + Math.sin(a) * rad, ay, 0.96, 0.66, 1.7, 0xd6ccdc, { q: turnZ(a - Math.PI / 2), span: 12 });
    }
    const top = sy + rad + 0.62;
    for (let i = 0; i < 5; i++) {
      const u = px + (i + 0.5) * (bay / 5);
      aq.add('stone', u, top, ay, bay / 5 - 0.02, 0.5, 2.0, 0xbcb2cc, { span: 10 });
      for (const side of [-0.85, 0.85]) aq.add('stone', u, top + 0.6, ay + side, bay / 5 - 0.04, 0.66, 0.3, 0xaca2bc, { span: 10 });
    }
    for (const side of [-1, 1]) aq.add('stone', mx + side * (bay / 2 - 0.7), sy + rad * 0.78, ay, 1.2, 0.9, 1.6, 0xb2a8c2, { span: 12 });
  }

  statue(map, cx - 24, terrain.height(cx - 24, cz + 18), cz + 18, 0.25);
  statue(map, cx + 12, terrain.height(cx + 12, cz + 22), cz + 22, -0.2);
  for (const [dx, dz] of [[-30, -12], [24, -14], [-12, 16], [38, -4]]) obelisk(map, cx + dx, terrain.height(cx + dx, cz + dz), cz + dz, rr(5.5, 8));
  // amphitheatre
  const ax = cx - 30, az = cz + 2;
  const amp = new Structure(map, 'ruin', { x: ax, y: terrain.height(ax, az), z: az });
  for (let row = 0; row < 3; row++) {
    const R = 6 + row * 1.5;
    const m = Math.round((Math.PI * R) / 1.4);
    for (let i = 0; i <= m; i++) {
      if (rng() < 0.12) continue;
      const a = Math.PI / 2 + (i / m) * Math.PI;
      for (let k = 0; k <= row; k++) amp.add('stone', Math.cos(a) * R, 0.25 + k * 0.5, Math.sin(a) * R, (Math.PI * R) / m - 0.03, 0.48, 1.4, 0xbab0c8, { q: yawQ(-a - Math.PI / 2), ground: k === 0 });
    }
  }
  // fallen drums and broken walls
  for (const [dx, dz, yaw] of [[8, -12, 0.3], [-6, -14, -0.2], [20, 2, 1.4], [-18, -4, 1.7]]) {
    const s = new Structure(map, 'ruin', { x: cx + dx, y: terrain.height(cx + dx, cz + dz), z: cz + dz, yaw });
    wall(s, { ax: -3, az: 0, bx: 3, bz: 0, rows: 4, bh: 0.62, bl: 1.2, thick: 0.62, color: 0xb0a8be, sink: 0.25, openings: [{ u0: rr(0.5, 2), u1: rr(3, 4), y0: 1.3, y1: 4 }, { u0: 4.8, u1: 6, y0: 1.9, y1: 4 }] });
    for (let i = 0; i < 3; i++) s.add('stone', -2 + i * 1.5, 0.45, 1.8 + rr(-0.3, 0.3), 0.95, 1.1, 0.95, marble, { g: 'cylinder', q: turnZ(Math.PI / 2), ground: true });
  }
}

// ------------------------------------------------------------------ Moonspire Abbey
function abbey(map, terrain) {
  const { x, z, y } = ABBEY;
  const stone = 0xc6bcd8, dark = 0x9c92b6, roof = 0x3f4f96;
  const nave = new Structure(map, 'keep', { x: x + 3, y, z, yaw: 0 });
  const w = 20, d = 10.5, hw = w / 2, hd = d / 2;
  const tall = (u) => ({ u0: u - 0.6, u1: u + 0.6, y0: 1.48, y1: 5.92, fill: 'window', color: 0x8ec8ff });
  const rose = (u) => ({ u0: u - 0.6, u1: u + 0.6, y0: 2.96, y1: 5.92, fill: 'window', color: 0xff9ac0 });
  const opts = { rows: 10, bh: 0.74, bl: 1.5, thick: 0.65, color: stone, sink: 0.4 };
  for (const side of [-1, 1]) {
    wall(nave, { ax: -hw, az: side * hd, bx: hw, bz: side * hd, ...opts, openings: [tall(3), tall(6.8), tall(10.6), tall(14.4), tall(17.6)] });
    for (const bx of [-hw + 1.1, -hw + 4.9, -hw + 8.7, -hw + 12.5, -hw + 16, hw - 0.5]) {
      for (let k = 0; k < 6; k++) nave.add('stone', bx, 0.45 + k * 0.9, side * (hd + 0.62 - k * 0.04), 0.7, 0.9, 0.7 - k * 0.06, dark, { ground: k === 0 });
      nave.add('roof', bx, 6.3, side * (hd + 0.5), 0.8, 1.0, 0.8, roof, { g: 'pine' });
    }
  }
  wall(nave, { ax: hw, az: -hd + 0.33, bx: hw, bz: hd - 0.33, ...opts, openings: [rose(d / 2 - 0.33), tall(2), tall(d - 2.7)] });
  gableRoof(nave, { y0: 7.4, w, d, rise: 5.4, color: roof, gable: stone, overhang: 0.35, col: 1.4, rowLen: 0.85 });
  for (let i = 0; i < 4; i++) for (const side of [-1.9, 1.9]) column(nave, -hw + 4 + i * 4, side, { h: 6.6, r: 0.38, color: 0xd8d0e6 });
  // bell tower at the western front
  const bt = new Structure(map, 'tower', { x: x - 10, y, z });
  const S = 3.4;
  const bopts = { rows: 22, bh: 0.74, bl: 1.4, thick: 0.65, color: stone, sink: 0.4 };
  const belfry = (u) => ({ u0: u - 0.9, u1: u + 0.9, y0: 17 * 0.74, y1: 21 * 0.74 });
  const slit = (u, r) => ({ u0: u - 0.45, u1: u + 0.45, y0: r * 0.74, y1: (r + 2) * 0.74, fill: 'window', color: 0xffc873 });
  wall(bt, { ax: -S, az: S, bx: S, bz: S, ...bopts, openings: [belfry(S), slit(S, 8), slit(S, 13)] });
  wall(bt, { ax: -S, az: -S, bx: S, bz: -S, ...bopts, openings: [belfry(S), slit(S, 8), slit(S, 13)] });
  wall(bt, { ax: -S, az: -S + 0.33, bx: -S, bz: S - 0.33, ...bopts, openings: [{ u0: S - 1.6, u1: S + 0.9, y0: -1, y1: 3.4 }, belfry(S - 0.33), slit(S - 0.33, 8)] });
  wall(bt, { ax: S, az: -S + 0.33, bx: S, bz: S - 0.33, ...bopts, openings: [belfry(S - 0.33), slit(S - 0.33, 13)] });
  const th = 22 * 0.74;
  for (const fy of [5.5, 11.8, 12.4]) for (let i = 0; i < 6; i++) bt.add('wood', -S + ((i + 0.5) * S * 2) / 6, fy, 0, (S * 2) / 6 - 0.03, 0.22, S * 2 - 0.3, 0x6e4a40, { span: 7 });
  bt.add('metal', 0, 14.2, 0, 1.7, 1.9, 1.7, 0xffcf70, { g: 'barrel', span: 12 });
  bt.add('wood', 0, 15.35, 0, S * 2 - 0.4, 0.3, 0.3, 0x5a3b30, { span: 12 });
  for (let i = 0; i < 6; i++) bt.add('wood', -S + ((i + 0.5) * S * 2) / 6, th + 0.1, 0, (S * 2) / 6 - 0.02, 0.2, S * 2, 0x6a463a, { span: 8 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) bt.add('roof', sx * S * 0.9, th + 1.2, sz * S * 0.9, 1.1, 2.2, 1.1, roof, { g: 'pine', span: 12 });
  coneRoof(bt, { y0: th + 0.2, radius: S + 0.4, height: 10.5, color: roof, tile: 1.3, rowLen: 1.05 });
  // cloister walk
  const cl = new Structure(map, 'ruin', { x: x + 2, y, z: z + 11.5 });
  for (let i = 0; i < 7; i++) {
    column(cl, -9 + i * 3, 0, { h: 3.2, r: 0.28, color: 0xd8d0e6 });
    if (i < 6) {
      cl.add('stone', -7.5 + i * 3, 3.45, 0, 2.98, 0.5, 0.7, stone, { span: 7 });
      cl.add('roof', -7.5 + i * 3, 3.9, 0.35, 2.98, 0.18, 1.5, roof, { span: 8, q: new THREE.Quaternion().setFromAxisAngle(X, 0.35) });
    }
  }
  // graveyard
  for (let i = 0; i < 22; i++) {
    const px = x - 10 + (i % 8) * 2.4 + rr(-0.4, 0.4), pz = z - 12 - Math.floor(i / 8) * 2.4 + rr(-0.3, 0.3);
    const s = new Structure(map, 'props', { x: px, y: terrain.height(px, pz), z: pz, yaw: rr(-0.2, 0.2) });
    s.add('stone', 0, 0.45, 0, rr(0.5, 0.8), rr(0.8, 1.15), 0.2, rpick([0x9a92ae, 0x8a849c, 0xaaa2b8]), { ground: true });
  }
  for (const [lx, lz] of [[x - 16, z + 4], [x - 16, z - 4], [x + 2, z + 17]]) lamp(map, lx, terrain.height(lx, lz), lz, 0x9ad0ff);
}

// ------------------------------------------------------------------ villages
function willowbrook(map, terrain) {
  const h = (x, z) => terrain.height(x, z);
  well(map, WILLOW_GREEN.x, h(WILLOW_GREEN.x, WILLOW_GREEN.z), WILLOW_GREEN.z);
  stall(map, -127, h(-127, 37), 37, 0.7, 0x4d8f6a);
  stall(map, -115, h(-115, 47.5), 47.5, -2.3, 0xd89a3c);
  for (const [x, z, n] of [[-114, 27, 4], [-133, 51, 3], [-100, 36, 5]]) crateStack(map, x, h(x, z), z, n);
  for (const [x, z, n] of [[-129, 24, 3], [-117, 62, 4], [-143, 36, 2]]) barrels(map, x, h(x, z), z, n);
  for (const [x, z] of [[-115, 20], [-109, 36], [-130, 43], [-118, 51]]) lamp(map, x, h(x, z), z);
  fence(map, -150, 34, -146, 49, h);
  fence(map, -132, 66, -114, 68, h);
  fence(map, -99, 52, -97, 66, h);
}

function mirrormere(map, terrain) {
  const h = (x, z) => terrain.height(x, z);
  // lighthouse on the island, reached by a long footbridge
  const s = new Structure(map, 'tower', { x: ISLE.x + 1, y: h(ISLE.x + 1, ISLE.z), z: ISLE.z });
  const white = 0xf0e8ee;
  let top = -0.3;
  for (let band = 0; band < 5; band++) {
    top = roundTower(s, { radius: 3 - band * 0.24, taper: 0.22, y0: top, rows: 4, bh: 0.72, bl: 1.2, thick: 0.55, color: band % 2 ? 0xc8506a : white,
      doorAngle: band === 0 ? Math.PI : null, windows: band % 2 ? [{ a: Math.PI, r: 1 }, { a: 0, r: 1 }] : [] });
    discFloor(s, { y: top - 0.07, radius: 2.7 - band * 0.24 });
  }
  discFloor(s, { y: top + 0.1, radius: 2.6 });
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    s.add('metal', Math.cos(a) * 1.75, top + 1.15, Math.sin(a) * 1.75, 0.18, 1.9, 0.18, 0x5a5a8c, { span: 20 });
    s.add('window', Math.cos(a + TAU / 16) * 1.7, top + 1.15, Math.sin(a + TAU / 16) * 1.7, 1.2, 1.7, 0.08, 0xcfefff, { q: yawQ(-(a + TAU / 16) - Math.PI / 2), span: 20 });
  }
  s.add('window', 0, top + 1.2, 0, 1.1, 1.5, 1.1, 0xffe8a0, { g: 'crystal', span: 20 });
  coneRoof(s, { y0: top + 2.2, radius: 2.4, height: 2.6, color: 0x3a5a9c, tile: 1.0, rowLen: 0.85 });

  dock(map, 87, 50.2, ISLE.x - ISLE.r + 1.5, ISLE.z + 0.4, terrain, 2.4);
  dock(map, 88.5, 40.5, 100.5, 37, terrain, 2.0);
  dock(map, 89, 68, 101, 70.5, terrain, 2.0);
  dock(map, 118, 90, 117, 78, terrain, 2.2);
  boat(map, 103, 33.5, 0.5, 0xfff0da);
  boat(map, 104, 67, -0.9, 0xff9ab0);
  boat(map, 121, 76, 1.9, 0x9ad0ff);
  boat(map, 140, 66, 2.4, 0xfff0da);
  stall(map, 80, h(80, 45), 45, 1.6, 0x4a86d8);
  stall(map, 81, h(81, 57.5), 57.5, 1.5, 0xd84a6a);
  well(map, 76, h(76, 60), 60);
  for (const [x, z, n] of [[84, 36, 4], [84, 71, 5], [99, 92, 3]]) crateStack(map, x, h(x, z), z, n);
  for (const [x, z, n] of [[85, 46, 3], [87, 77, 4], [115, 92, 3], [70, 42, 3]]) barrels(map, x, h(x, z), z, n);
  for (const [x, z] of [[79, 29], [79, 50], [80, 64], [93, 86], [110, 90], [75, 20]]) lamp(map, x, h(x, z), z, 0x9fe0ff);
  fence(map, 64, 28, 66, 46, h);
  fence(map, 62, 60, 66, 74, h);
}

function goldfields(map, terrain) {
  const h = (x, z) => terrain.height(x, z);
  for (const s of SILOS) silo(map, s.x, h(s.x, s.z), s.z);
  for (const f of WHEAT) {
    const c = Math.cos(f.yaw), s = Math.sin(f.yaw);
    const corner = (u, v) => [f.x + u * c + v * s, f.z - u * s + v * c];
    const hw = f.w / 2 + 0.9, hd = f.d / 2 + 0.9;
    const [ax, az] = corner(-hw, -hd), [bx, bz] = corner(hw, -hd);
    const [cx, cz] = corner(hw, hd), [dx, dz] = corner(-hw, hd);
    if (pathDistance((ax + bx) / 2, (az + bz) / 2) > 2.5) fence(map, ax, az, bx, bz, h);
    if (pathDistance((cx + dx) / 2, (cz + dz) / 2) > 2.5) fence(map, cx, cz, dx, dz, h);
  }
  for (const [x, z, n] of [[18, 119, 5], [-12, 140, 3], [40, 141, 4], [-2, 152, 3], [30, 127, 2], [-28, 126, 4], [50, 124, 3]]) hayBales(map, x, h(x, z), z, n);
  for (const [x, z, n] of [[-3, 117, 3], [19, 139, 4], [-33, 129, 2]]) barrels(map, x, h(x, z), z, n);
  for (const [x, z, n] of [[14, 107, 5], [41, 127, 3]]) crateStack(map, x, h(x, z), z, n);
  for (const [x, z] of [[-1, 100], [5, 118], [21, 125], [-22, 119]]) lamp(map, x, h(x, z), z);
  // scarecrows
  for (const [x, z] of [[8, 129], [44, 156], [-36, 155]]) {
    const s = new Structure(map, 'props', { x, y: h(x, z), z, yaw: rr(0, TAU) });
    s.add('wood', 0, 1.0, 0, 0.16, 2.1, 0.16, 0x6e4430, { ground: true });
    s.add('wood', 0, 1.55, 0, 1.6, 0.13, 0.13, 0x6e4430);
    s.add('cloth', 0, 1.3, 0.1, 0.7, 0.8, 0.08, 0x8a58c8);
    s.add('wood', 0, 2.3, 0, 0.48, 0.5, 0.48, 0xe8c87a, { g: 'barrel' });
    s.add('roof', 0, 2.8, 0, 0.9, 0.55, 0.9, 0x7a4a30, { g: 'pine' });
  }
}

function emberFort(map, terrain) {
  const { x, z, y } = FORT;
  const h = (px, pz) => terrain.height(px, pz);
  const R = 17;
  palisade(map, x - R + 2, z - R, x + R - 2, z - R, h);
  palisade(map, x - R + 2, z + R, x + R - 2, z + R, h);
  palisade(map, x + R, z - R + 2, x + R, z + R - 2, h);
  palisade(map, x - R, z - R + 2, x - R, z - 3.4, h);
  palisade(map, x - R, z + 3.4, x - R, z + R - 2, h);
  for (const sx of [-R, R]) for (const sz of [-R, R]) woodTower(map, x + sx, h(x + sx, z + sz), z + sz);
  // gate frame
  const gate = new Structure(map, 'castle', { x: x - R, y, z });
  for (const side of [-3.1, 3.1]) for (let k = 0; k < 4; k++) gate.add('trunk', 0, 0.7 + k * 1.4 - (k ? 0 : 0.2), side, 0.95, 1.4 + (k ? 0 : 0.4), 0.95, 0x6e4634, { g: 'cylinder', ground: k === 0, span: 20 });
  gate.add('wood', 0, 5.8, 0, 0.8, 0.5, 7.6, 0x5e3c2e, { span: 20 });
  gate.add('cloth', -0.5, 4.5, 0, 0.1, 1.9, 2.0, 0xd84a5c, { span: 20 });
  dwelling(map, { kind: 'long', x: x + 3, z: z - 9.5, yaw: 0, w: 11, d: 5.6, roof: 0x7a4a3a, wall: 0x8a5c40 }, terrain);
  dwelling(map, { kind: 'tall', x: x + 10, z: z + 4, yaw: -Math.PI / 2, w: 5, d: 5, roof: 0x8a3c3c, wall: 0xd8c2a4 }, terrain);
  // forge
  const f = new Structure(map, 'house', { x: x + 4, y, z: z + 11 });
  for (const sx of [-2, 2]) for (const sz of [-1.6, 1.6]) f.add('wood', sx, 1.35, sz, 0.28, 2.7, 0.28, 0x6e4430, { ground: true });
  gableRoof(f, { y0: 2.8, w: 4.2, d: 3.4, rise: 1.3, color: 0x6e4a40, overhang: 0.4 });
  for (let k = 0; k < 7; k++) f.add('stone', -1.2, 0.35 + k * 0.68, -0.7, 1.1 - (k > 1 ? 0.35 : 0), 0.68, 1.1 - (k > 1 ? 0.35 : 0), 0x8a7c8c, { ground: k === 0, span: 12 });
  f.add('window', -0.55, 0.8, -0.7, 0.18, 0.55, 0.55, 0xff6a2a);
  f.add('metal', 0.9, 0.55, 0.3, 0.9, 0.3, 0.45, 0x707488);
  f.add('wood', 0.9, 0.2, 0.3, 0.45, 0.45, 0.4, 0x6e4430, { ground: true });
  tent(map, x - 8, y, z + 9, 0.5, 0xd84a5c);
  tent(map, x - 4, y, z - 3, 1.7, 0x4a86d8);
  tent(map, x - 11, y, z - 8, -0.4, 0xd89a3c);
  crateStack(map, x - 12, y, z + 3, 5);
  crateStack(map, x + 12, y, z - 4, 4);
  barrels(map, x - 2, y, z + 13, 4);
  barrels(map, x + 12, y, z + 13, 3);
  for (const [px, pz] of [[x - R - 2, z - 4.5], [x - R - 2, z + 4.5], [x, z + 2]]) lamp(map, px, h(px, pz), pz, 0xffa050);
}

function elderwood(map, terrain) {
  const h = (x, z) => terrain.height(x, z);
  giantTree(map, SHRINE.x - 9, h(SHRINE.x - 9, SHRINE.z + 6), SHRINE.z + 6);
  pagoda(map, -96, h(-96, 134), 134, -2.5);
  torii(map, -90, h(-90, 112), 112, Math.PI / 2 - 0.2);
  torii(map, -99, h(-99, 114.5), 114.5, Math.PI / 2 - 0.35);
  torii(map, -108, h(-108, 118), 118, Math.PI / 2 - 0.5, 1.15);
  for (const [x, z] of [[-86, 108.5], [-95, 109.5], [-103, 111.5], [-109, 113.5], [-92, 117], [-101, 120.5]]) {
    const s = new Structure(map, 'lamp', { x, y: h(x, z), z });
    s.add('stone', 0, 0.2, 0, 0.7, 0.45, 0.7, 0x8f86a4, { ground: true });
    s.add('stone', 0, 0.8, 0, 0.28, 0.8, 0.28, 0x9c93b0);
    s.add('window', 0, 1.42, 0, 0.48, 0.42, 0.48, 0xffb8d8);
    s.add('stone', 0, 1.78, 0, 0.85, 0.28, 0.85, 0x8f86a4, { g: 'pine' });
  }
  stoneCircle(map, terrain, SHRINE.x, SHRINE.z, 8.5);
}

function landmarks(map, terrain) {
  for (const l of LANDMARKS) {
    const y = terrain.height(l.x, l.z);
    if (l.kind === 'brokenTower') brokenTower(map, l.x, y, l.z);
    else if (l.kind === 'stones') stoneCircle(map, terrain, l.x, l.z, l.r);
    else if (l.kind === 'brokenChapel') brokenChapel(map, l.x, y, l.z, l.yaw);
    else ruinedArches(map, l.x, y, l.z, l.yaw);
  }
}

// lanterns, milestones and carts' leftovers keep the long roads from feeling empty
function roadside(map, terrain, taken) {
  let odo = 0;
  for (const path of PATHS.slice(8)) {
    for (let i = 0; i < path.length - 1; i++) {
      const [ax, az] = path[i], [bx, bz] = path[i + 1];
      const len = Math.hypot(bx - ax, bz - az);
      for (let u = 7; u < len; u += 21) {
        const side = odo++ % 2 ? 2.4 : -2.4;
        const x = ax + ((bx - ax) * u) / len - ((bz - az) / len) * side, z = az + ((bz - az) * u) / len + ((bx - ax) / len) * side;
        const y = terrain.height(x, z);
        if (y < -0.4 || Math.abs(z - riverZ(x)) < 8 || inClearing(x, z, 1.5) || inWheat(x, z, 1)) continue;
        taken.push([x, z]);
        const roll = rng();
        if (roll < 0.55) lamp(map, x, y, z, rpick([0xffd890, 0xffb8d8, 0x9fe0ff]));
        else if (roll < 0.7) barrels(map, x, y, z, 2);
        else if (roll < 0.82) crateStack(map, x, y, z, 2);
        else {
          const s = new Structure(map, 'ruin', { x, y, z, yaw: rr(0, TAU) });
          s.add('stone', 0, 0.45, 0, 0.55, 1.1, 0.4, 0x9a92b0, { ground: true });
          s.add('window', 0, 0.7, 0.23, 0.14, 0.32, 0.06, 0x8ab8ff);
        }
      }
    }
  }
}

export function forestsAndRocks(map, terrain, taken) {
  const slope = (x, z) => Math.hypot(terrain.height(x + 1, z) - terrain.height(x - 1, z), terrain.height(x, z + 1) - terrain.height(x, z - 1)) / 2;
  const grid = new Map();
  const key = (x, z) => Math.floor(x / 5) * 1000 + Math.floor(z / 5);
  const remember = (x, z) => {
    if (!grid.has(key(x, z))) grid.set(key(x, z), []);
    grid.get(key(x, z)).push([x, z]);
  };
  for (const [x, z] of taken) remember(x, z);
  const crowded = (x, z, r) => {
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        for (const [tx, tz] of grid.get(key(x + i * 5, z + j * 5)) || []) if (Math.hypot(x - tx, z - tz) < r) return true;
      }
    }
    return false;
  };
  const landmarksNear = (x, z) => LANDMARKS.some((l) => Math.hypot(x - l.x, z - l.z) < (l.r || 6) + 4);
  const clear = (x, z, r) => {
    if (Math.abs(x) > PLAY - 6 || Math.abs(z) > PLAY - 6) return false;
    if (Math.abs(z - riverZ(x)) < 7.5 || Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r + 5) return false;
    if (terrain.height(x, z) < -0.5 || slope(x, z) > 0.75) return false;
    if (pathDistance(x, z) < 3.2 || inClearing(x, z, 3.5) || inWheat(x, z, 2.5) || landmarksNear(x, z)) return false;
    return !crowded(x, z, r);
  };
  const plant = (type, x, z, s) => {
    remember(x, z);
    tree(map, type, x, terrain.height(x, z), z, s);
  };
  const grove = (cx, cz, rad, count, types, gap = 3.6) => {
    let n = 0;
    for (let i = 0; i < count * 10 && n < count; i++) {
      const a = rng() * TAU, d = Math.sqrt(rng()) * rad;
      const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
      if (!clear(x, z, gap)) continue;
      plant(rpick(types), x, z, rr(0.85, 1.3));
      n++;
    }
  };
  // Elderwood: the great forest
  grove(-118, 122, 44, 80, ['oak', 'oak', 'pine', 'sakura', 'maple', 'birch', 'dead']);
  grove(-146, 140, 24, 24, ['pine', 'pine', 'oak']);
  grove(-84, 142, 22, 20, ['willow', 'oak', 'sakura']);
  // highland pines
  grove(-150, -66, 22, 20, ['pine']);
  grove(-100, -128, 24, 20, ['pine']);
  grove(-150, -112, 22, 16, ['pine']);
  grove(-40, -150, 28, 18, ['pine', 'pine', 'oak']);
  // around the settlements
  grove(-156, 34, 16, 12, ['willow', 'birch', 'sakura']);
  grove(-92, 40, 14, 8, ['sakura']);
  grove(-120, 80, 20, 14, ['maple', 'pine', 'birch']);
  grove(58, 52, 14, 11, ['sakura', 'willow', 'oak']);
  grove(150, 24, 18, 12, ['sakura']);
  grove(160, 80, 18, 15, ['cypress', 'pine', 'oak']);
  grove(96, -128, 22, 15, ['maple', 'sakura', 'birch']);
  grove(156, -92, 22, 18, ['pine']);
  grove(82, -100, 18, 12, ['pine', 'oak']);
  grove(84, -48, 22, 15, ['pine']);
  grove(150, 134, 20, 12, ['pine']);
  grove(90, 162, 20, 10, ['oak', 'pine']);
  grove(-60, 156, 18, 10, ['oak']);
  grove(-62, 96, 20, 10, ['pine', 'oak']);
  grove(-96, -34, 22, 14, ['birch', 'maple', 'pine']);
  grove(110, -20, 20, 12, ['willow', 'sakura', 'cypress']);
  grove(8, -96, 18, 8, ['pine', 'oak']);
  // lone trees and small stands so no stretch of country is bare
  for (let gx = -170; gx <= 170; gx += 21) {
    for (let gz = -170; gz <= 170; gz += 21) {
      if (Math.hypot(gx, gz) < 74) continue;
      const x = gx + rr(-8, 8), z = gz + rr(-8, 8);
      const v = fbm(x * 0.05 + 12, z * 0.05 - 3);
      if (v > 0.47 && clear(x, z, 4)) {
        const type = terrain.height(x, z) > 9 ? 'pine' : rpick(['oak', 'maple', 'pine', 'sakura', 'birch', 'cypress', 'dead']);
        plant(type, x, z, rr(0.85, 1.35));
        const bx = x + rr(2.5, 4.5), bz = z + rr(-4, 4);
        if (v > 0.55 && clear(bx, bz, 3)) plant(type, bx, bz, rr(0.65, 0.95));
      } else if (v < 0.4 && clear(x, z, 3)) {
        // boulders
        const s = new Structure(map, 'props', { x, y: terrain.height(x, z), z, yaw: rr(0, TAU) });
        const n = 2 + Math.floor(rng() * 3);
        for (let i = 0; i < n; i++) {
          const size = i ? rr(0.5, 1.1) : rr(1.2, 2.2);
          const ox = i ? rr(-1.8, 1.8) : 0, oz = i ? rr(-1.8, 1.8) : 0;
          s.add('stone', ox, terrain.height(x + ox, z + oz) - terrain.height(x, z) + size * 0.25, oz, size * rr(0.9, 1.3), size * 0.8, size, rpick([0x8a82a8, 0x9a8ea8, 0x7e7898]), { g: 'chunk', ground: true });
        }
        remember(x, z);
      }
    }
  }
}

export function buildRealm(map, terrain) {
  for (const d of DWELLINGS) dwelling(map, d, terrain);
  highcrest(map, terrain);
  viaduct(map, terrain);
  watchAndStarwatch(map, terrain);
  sunkenCourt(map, terrain);
  abbey(map, terrain);
  willowbrook(map, terrain);
  mirrormere(map, terrain);
  goldfields(map, terrain);
  emberFort(map, terrain);
  elderwood(map, terrain);
  landmarks(map, terrain);
}

export { roadside, noise2 };
