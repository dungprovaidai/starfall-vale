// Further building types for the outer realm: homes, halls, temples, ruins and landmarks.
import * as THREE from 'three';
import { TAU } from '../core/utils.js';
import { Structure, wall, roundTower, discFloor, coneRoof, gableRoof, house, rr, rpick, rng, yawQ, X, Y, Z } from './builders.js';

const TIMBER = 0x6e4430;
const turnX = (a) => new THREE.Quaternion().setFromAxisAngle(X, a);
const turnZ = (a) => new THREE.Quaternion().setFromAxisAngle(Z, a);
const win = (u, y0, y1, color) => ({ u0: u - 0.45, u1: u + 0.45, y0, y1, fill: 'window', color });

// four walls of a rectangle, door on +z
function box(s, { w, d, y0 = 0, rows, bh, bl, thick, mat = 'stone', color, door = null, windows = [], vary = 0.12, sink = 0.2 }) {
  const hw = w / 2, hd = d / 2, t = thick;
  const opts = { y0, rows, bh, bl, thick: t, mat, color, vary, sink };
  const wy = windows.map(([u0, u1]) => [u0, u1]);
  const row = (len, extra = []) => [...extra, ...wy.flatMap(([a, b]) => (len > 5.4 ? [win(len * 0.24, y0 + a, y0 + b), win(len * 0.76, y0 + a, y0 + b)] : [win(len * 0.5, y0 + a, y0 + b)]))];
  const front = door ? [{ u0: hw - door[0] / 2, u1: hw + door[0] / 2, y0: y0 - 1, y1: y0 + door[1] }] : [];
  const frontWindows = windows.flatMap(([a, b]) => (w > 4.4 ? [win(1.0, y0 + a, y0 + b), win(w - 1.0, y0 + a, y0 + b)] : []));
  wall(s, { ax: -hw, az: hd - t / 2, bx: hw, bz: hd - t / 2, ...opts, openings: [...front, ...frontWindows] });
  wall(s, { ax: -hw, az: -hd + t / 2, bx: hw, bz: -hd + t / 2, ...opts, openings: row(w) });
  wall(s, { ax: -hw + t / 2, az: -hd + t, bx: -hw + t / 2, bz: hd - t, ...opts, openings: row(d - t * 2) });
  wall(s, { ax: hw - t / 2, az: -hd + t, bx: hw - t / 2, bz: hd - t, ...opts, openings: row(d - t * 2) });
  return y0 + rows * bh;
}

function chimney(s, x, z, base, n = 4) {
  for (let k = 0; k < n; k++) s.add('stone', x, base + 0.26 + k * 0.52, z, 0.62, 0.5, 0.62, 0x9d8c96, { span: 8 });
  s.add('stone', x, base + 0.26 + n * 0.52 - 0.18, z, 0.8, 0.18, 0.8, 0x7d6f80, { span: 8 });
}

function cottage(s, { w, d, roof, wall: color }) {
  const stone = rng() < 0.5;
  const top = box(s, { w, d, rows: 4, bh: 0.62, bl: 1.2, thick: 0.4, mat: stone ? 'stone' : 'plaster', color: stone ? 0xb9aab0 : color, door: [1.2, 2.1], windows: [[0.62, 1.86]], vary: stone ? 0.13 : 0.05 });
  s.add('wood', 0, 1.02, d / 2 - 0.26, 1.18, 2.04, 0.12, 0x6c4030);
  s.add('wood', 0, top + 0.09, d / 2 - 0.2, w, 0.18, 0.4, TIMBER);
  s.add('wood', 0, top + 0.09, -d / 2 + 0.2, w, 0.18, 0.4, TIMBER);
  gableRoof(s, { y0: top + 0.18, w, d, rise: d * rr(0.58, 0.72), color: roof, gable: color, overhang: 0.55 });
  chimney(s, (rng() < 0.5 ? -1 : 1) * w * 0.28, -d * 0.22, top + d * 0.24);
  // porch
  for (const px of [-0.9, 0.9]) s.add('wood', px, 1.1, d / 2 + 0.75, 0.14, 2.2, 0.14, TIMBER, { ground: true });
  s.add('wood', 0, 2.28, d / 2 + 0.45, 2.3, 0.12, 1.1, roof, { q: turnX(0.24), span: 6 });
}

function tallHouse(s, { w, d, roof, wall: color }) {
  let y = box(s, { w, d, rows: 4, bh: 0.64, bl: 1.1, thick: 0.42, color: 0xaea0b8, door: [1.15, 2.15], windows: [[0.64, 1.92]] });
  s.add('wood', 0, 1.05, d / 2 - 0.27, 1.12, 2.1, 0.12, 0x5e3a40);
  let ww = w, dd = d;
  for (let floor = 0; floor < 2; floor++) {
    ww += 0.28; dd += 0.28;
    const planks = Math.round(ww / 0.9);
    for (let i = 0; i < planks; i++) s.add('wood', -ww / 2 + ((i + 0.5) * ww) / planks, y + 0.09, 0, ww / planks - 0.02, 0.18, dd, 0x8a5b3c);
    y += 0.18;
    y = box(s, { w: ww, d: dd, y0: y, rows: 3, bh: 0.72, bl: 1.3, thick: 0.3, mat: 'plaster', color, windows: [[0.7, 1.9]], vary: 0.04, sink: 0 });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) s.add('wood', sx * (ww / 2), y - 1.08, sz * (dd / 2), 0.24, 2.16, 0.24, TIMBER);
    for (const sz of [-1, 1]) s.add('wood', 0, y + 0.09, sz * (dd / 2 - 0.08), ww + 0.3, 0.18, 0.26, TIMBER);
  }
  gableRoof(s, { y0: y + 0.18, w: ww, d: dd, rise: dd * 0.78, color: roof, gable: color, overhang: 0.4 });
  chimney(s, ww * 0.25, -dd * 0.2, y + dd * 0.3, 5);
}

function longHouse(s, { w, d, roof, wall: color }) {
  const top = box(s, { w, d, rows: 5, bh: 0.56, bl: 1.7, thick: 0.34, mat: 'wood', color, door: [1.9, 2.3], windows: [[1.12, 2.24]], vary: 0.16 });
  const posts = Math.max(2, Math.round(w / 2.4));
  for (let i = 0; i <= posts; i++) {
    const x = -w / 2 + (w * i) / posts;
    if (Math.abs(x) < 1.1) continue;
    for (const sz of [-1, 1]) s.add('wood', x, top / 2 - 0.1, sz * (d / 2 + 0.06), 0.24, top + 0.2, 0.2, TIMBER);
  }
  for (const sz of [-1, 1]) s.add('wood', 0, top + 0.1, sz * (d / 2 - 0.16), w + 0.2, 0.22, 0.34, TIMBER);
  gableRoof(s, { y0: top + 0.2, w, d, rise: d * 0.55, color: roof, gable: 0xc9a276, overhang: 0.65 });
  // crossed ridge beams
  for (const sx of [-1, 1]) {
    for (const a of [-0.7, 0.7]) s.add('wood', sx * (w / 2 + 0.72), top + d * 0.55 + 0.3, 0, 0.12, 1.4, 0.14, TIMBER, { q: turnX(a), span: 9 });
  }
}

function barn(s, { w, d, roof, wall: color }) {
  const top = box(s, { w, d, rows: 6, bh: 0.62, bl: 1.9, thick: 0.28, mat: 'wood', color, door: [3.2, 3.0], windows: [[2.48, 3.72]], vary: 0.14 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) s.add('wood', sx * (w / 2), top / 2, sz * (d / 2), 0.34, top, 0.34, 0xfff0da);
  // white door braces
  for (const sx of [-1, 1]) {
    s.add('wood', sx * 0.8, 1.45, d / 2 - 0.1, 1.55, 2.9, 0.1, 0x7a3c30);
    for (const a of [-0.55, 0.55]) s.add('wood', sx * 0.8, 1.45, d / 2, 0.13, 3.1, 0.07, 0xfff0da, { q: turnZ(a) });
  }
  s.add('wood', 0, 3.2, d / 2 - 0.1, 3.5, 0.24, 0.34, 0xfff0da, { span: 8 });
  // gambrel roof: steep lower slopes, shallow upper ones
  const cols = Math.max(4, Math.round((w + 0.8) / 1.35));
  const cw = (w + 0.8) / cols;
  const prof = [[d / 2 + 0.45, top - 0.1], [d * 0.34, top + d * 0.3], [0, top + d * 0.46]];
  for (const side of [-1, 1]) {
    for (let seg = 0; seg < 2; seg++) {
      const [z0, y0] = prof[seg], [z1, y1] = prof[seg + 1];
      const len = Math.hypot(z1 - z0, y1 - y0);
      const pitch = Math.atan2(y1 - y0, z0 - z1);
      const rows = Math.max(2, Math.round(len / 0.8));
      for (let k = 0; k < rows; k++) {
        const f = (k + 0.5) / rows;
        for (let i = 0; i < cols; i++) {
          s.add('roof', -w / 2 - 0.4 + (i + 0.5) * cw, y0 + (y1 - y0) * f + 0.1, side * (z0 + (z1 - z0) * f), cw - 0.015, 0.15, (len / rows) * 1.18, roof, { q: turnX(pitch * side), span: 7 });
        }
      }
    }
  }
  s.add('wood', 0, prof[2][1] + 0.18, 0, w + 0.9, 0.22, 0.3, 0x5a3b30, { span: 8 });
  for (const sx of [-1, 1]) {
    for (let k = 0; k < 3; k++) {
      const width = d * [0.94, 0.68, 0.36][k];
      const n = Math.max(2, Math.round(width / 1.4));
      for (let i = 0; i < n; i++) {
        s.add('wood', sx * (w / 2 - 0.14), top + 0.32 + k * (d * 0.14), -width / 2 + ((i + 0.5) * width) / n, 0.28, d * 0.14 - 0.02, width / n - 0.02, color, { span: 7 });
      }
    }
  }
}

function stiltHouse(s, spec, terrain) {
  const { w, d, roof, wall: color } = spec;
  const deck = 0.55;
  // posts down to the lake bed
  const wp = new THREE.Vector3();
  for (const px of [-w / 2 - 0.3, 0, w / 2 + 0.3]) {
    for (const pz of [-d / 2 - 0.3, d / 2 + 1.1]) {
      wp.set(px, 0, pz).applyQuaternion(s.q).add(s.origin);
      const bottom = terrain.height(wp.x, wp.z) - s.origin.y - 0.3;
      const h = deck - 0.2 - bottom;
      s.add('trunk', px, bottom + h / 2, pz, 0.34, h, 0.34, 0x5e4034, { g: 'cylinder', ground: true });
    }
  }
  const planks = Math.round((w + 1) / 0.7);
  for (let i = 0; i < planks; i++) s.add('wood', -(w + 1) / 2 + ((i + 0.5) * (w + 1)) / planks, deck - 0.1, 0.4, (w + 1) / planks - 0.02, 0.2, d + 1.8, 0x8f6444, { span: 7 });
  const top = box(s, { w, d, y0: deck, rows: 4, bh: 0.6, bl: 1.4, thick: 0.28, mat: 'wood', color, door: [1.2, 2.0], windows: [[0.6, 1.8]], sink: 0 });
  s.add('wood', 0, deck + 1.0, d / 2 - 0.2, 1.16, 2.0, 0.1, 0x4a6a80);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) s.add('wood', sx * (w / 2), deck + 1.2, sz * (d / 2), 0.22, 2.4, 0.22, 0xfff0da);
  gableRoof(s, { y0: top, w, d, rise: d * 0.5, color: roof, gable: 0xf0e4d0, overhang: 0.6 });
  s.add('window', w / 2 + 0.4, deck + 1.85, d / 2 + 0.9, 0.3, 0.4, 0.3, 0x9fe0ff);
  s.add('wood', w / 2 + 0.4, deck + 0.85, d / 2 + 0.9, 0.14, 1.7, 0.14, TIMBER);
}

function chapel(s, { w, d, roof, wall: color }) {
  // nave runs along local z, door on +z
  const top = box(s, { w, d, rows: 7, bh: 0.64, bl: 1.25, thick: 0.5, color, door: [1.5, 2.6], windows: [[1.28, 3.84]] });
  s.add('wood', 0, 1.25, d / 2 - 0.32, 1.44, 2.5, 0.14, 0x5a3a52);
  const rise = w * 0.62;
  // roof ridge along z
  const slant = Math.hypot(w / 2 + 0.4, rise);
  const rows = Math.round(slant / 0.72), cols = Math.round((d + 0.6) / 1.3);
  const pitch = Math.atan2(rise, w / 2 + 0.4);
  for (const side of [-1, 1]) {
    for (let k = 0; k < rows; k++) {
      const f = (k + 0.5) / rows;
      for (let i = 0; i < cols; i++) {
        s.add('roof', side * (w / 2 + 0.4) * (1 - f), top + rise * f + 0.05, -d / 2 - 0.3 + ((i + 0.5) * (d + 0.6)) / cols, (slant / rows) * 1.2, 0.15, (d + 0.6) / cols - 0.015, roof, { q: turnZ(-side * pitch), span: 7 });
      }
    }
  }
  for (const sz of [-1, 1]) {
    for (let k = 0; k < 5; k++) {
      const width = w * (1 - (k + 0.4) / 5);
      s.add(k === 1 && sz > 0 ? 'window' : 'stone', 0, top + (k + 0.5) * (rise / 5), sz * (d / 2 - 0.25), width, rise / 5 - 0.02, 0.45, k === 1 && sz > 0 ? 0xff9ac8 : color, { span: 7 });
    }
  }
  // steeple over the door
  const sy = top + rise;
  const t = roundTower(s, { z: d / 2 - 1.4, y0: sy - 0.9, radius: 1.15, rows: 6, bh: 0.62, bl: 0.9, thick: 0.36, color: 0xd8cde0, windows: [0, 1, 2, 3].map((i) => ({ a: (i * TAU) / 4, r: 3, h: 2 })) });
  coneRoof(s, { z: d / 2 - 1.4, y0: t, radius: 1.5, height: 3.8, color: roof, tile: 0.95, rowLen: 0.8 });
  // buttresses
  for (const sx of [-1, 1]) {
    for (const bz of [-d / 2 + 0.7, 0, d / 2 - 0.7]) {
      for (let k = 0; k < 4; k++) s.add('stone', sx * (w / 2 + 0.34 - k * 0.03), 0.4 + k * 0.8, bz, 0.6 - k * 0.09, 0.8, 0.55, 0xb4a8c4, { ground: k === 0 });
    }
  }
}

const HOMES = { cottage, tall: tallHouse, long: longHouse, barn, chapel };

export function dwelling(map, spec, terrain) {
  if (spec.kind === 'house') { house(map, spec, terrain.height(spec.x, spec.z)); return; }
  const y = spec.kind === 'stilt' ? 0.05 : terrain.height(spec.x, spec.z);
  const s = new Structure(map, 'house', { x: spec.x, y, z: spec.z, yaw: spec.yaw });
  if (spec.kind === 'stilt') stiltHouse(s, spec, terrain);
  else HOMES[spec.kind](s, spec);
}

// ------------------------------------------------------------------ temple parts
export function column(s, x, z, { h = 5.4, r = 0.45, color = 0xd8d0e2, y0 = 0, broken = 0 } = {}) {
  s.add('stone', x, y0 + 0.15, z, r * 2.8, 0.34, r * 2.8, color, { ground: y0 < 0.2 });
  const drum = 0.9;
  const n = Math.max(1, Math.round((h - 0.65) / drum));
  const dh = (h - 0.65) / n;
  const count = broken ? Math.max(1, Math.round(n * broken)) : n;
  for (let k = 0; k < count; k++) {
    s.add('stone', x, y0 + 0.32 + (k + 0.5) * dh, z, r * 2 * (1 - k * 0.02), dh - 0.015, r * 2 * (1 - k * 0.02), color, { g: 'cylinder', span: 9 });
  }
  if (!broken) s.add('stone', x, y0 + h - 0.16, z, r * 2.7, 0.32, r * 2.7, color, { span: 9 });
}

export function arch(s, x, z, { span = 5, pier = 4.2, thick = 1.1, depth = 1.2, color = 0xc4b8d0, yaw = 0, y0 = 0, crown = 7, deck = true } = {}) {
  const q = yawQ(yaw);
  const at = (u, y) => {
    const p = new THREE.Vector3(u, 0, 0).applyQuaternion(q);
    return [x + p.x, y, z + p.z];
  };
  const add = (mat, u, y, sx, sy, sz, c, extra = {}) => {
    const [px, py, pz] = at(u, y);
    s.add(mat, px, py, pz, sx, sy, sz, c, { ...extra, q: extra.q ? q.clone().multiply(extra.q) : q });
  };
  const rad = (span - thick) / 2;
  const rows = Math.max(2, Math.round(pier / 0.8));
  for (const side of [-1, 1]) {
    for (let k = 0; k < rows; k++) add('stone', side * (span / 2), y0 + (k + 0.5) * (pier / rows), thick, pier / rows - 0.02, depth, color, { ground: k === 0 && y0 < 0.2, span: 9 });
  }
  const seg = Math.max(5, Math.round((Math.PI * span) / 1.5));
  for (let i = 0; i <= seg; i++) {
    const a = Math.PI * (i / seg);
    add('stone', Math.cos(a) * (span / 2), y0 + pier + 0.15 + Math.sin(a) * rad, 0.8, (Math.PI * (span / 2 + rad) / 2 / seg) * 1.15, depth, 0xd8ccdc, { q: turnZ(a), span: 10 });
  }
  if (deck) {
    const n = Math.max(2, Math.round(span / 1.3));
    for (let i = 0; i < n; i++) add('stone', -span / 2 + ((i + 0.5) * span) / n, y0 + pier + rad + 0.85, span / n - 0.02, 0.6, depth + 0.1, color, { span: 9 });
    // haunches between arch and deck
    for (const side of [-1, 1]) {
      for (let k = 0; k < Math.floor(rad / 0.7); k++) {
        add('stone', side * (span / 2 - 0.1), y0 + pier + 0.4 + k * 0.7, thick * 0.9, 0.68, depth * 0.9, color, { span: 10 });
      }
    }
  }
  return y0 + pier + rad + 1.15;
}

export function obelisk(map, x, y, z, h = 7) {
  const s = new Structure(map, 'ruin', { x, y, z, yaw: rr(0, 1) });
  s.add('stone', 0, 0.3, 0, 2, 0.7, 2, 0x9c92b2, { ground: true });
  const n = Math.round(h / 1.2);
  for (let k = 0; k < n; k++) {
    const w = 1.15 - (k / n) * 0.55;
    s.add('stone', 0, 0.65 + (k + 0.5) * (h / n), 0, w, h / n - 0.02, w, 0x867ca8, { span: 9 });
    if (k % 2 === 1) s.add('window', 0, 0.65 + (k + 0.5) * (h / n), w / 2 + 0.04, 0.22, 0.6, 0.08, 0x7fe0ff);
  }
  s.add('metal', 0, 0.65 + h + 0.4, 0, 0.75, 0.9, 0.75, 0xffd27a, { g: 'crystal' });
}

export function statue(map, x, y, z, yaw) {
  const s = new Structure(map, 'ruin', { x, y, z, yaw });
  const c = 0xbdb6c8, dark = 0x958cac;
  s.add('stone', 0, 0.5, 0, 4.4, 1.1, 3.2, dark, { ground: true });
  s.add('stone', 0, 1.3, 0, 3.4, 0.5, 2.4, dark);
  for (const sx of [-0.65, 0.65]) for (let k = 0; k < 3; k++) s.add('stone', sx, 2.05 + k, 0, 0.9, 0.98, 1.0, c, { span: 9 });
  s.add('stone', 0, 4.9, 0, 2.3, 0.9, 1.3, c, { span: 9 });
  s.add('stone', 0, 5.8, 0, 2.1, 0.9, 1.2, c, { span: 9 });
  s.add('stone', 0, 6.7, 0, 2.7, 0.9, 1.35, c, { span: 9 });
  s.add('stone', 0, 7.65, 0, 1.0, 1.0, 1.0, c, { span: 9 });
  s.add('metal', 0, 8.45, 0, 1.2, 0.55, 1.2, 0xffd27a, { g: 'crystal', span: 9 });
  for (const sx of [-1, 1]) {
    s.add('stone', sx * 1.65, 6.15, 0.1, 0.7, 1.7, 0.8, c, { q: turnZ(sx * 0.18), span: 9 });
    s.add('stone', sx * 1.75, 4.85, 0.55, 0.62, 1.2, 0.7, c, { q: turnX(-0.5), span: 9 });
  }
  // greatsword held before it
  s.add('metal', 0, 3.7, 1.35, 0.42, 4.2, 0.18, 0xcfd6ee, { span: 9 });
  s.add('metal', 0, 5.5, 1.35, 1.6, 0.26, 0.3, 0xffd27a, { span: 9 });
}

export function dome(s, { x = 0, z = 0, y0, radius, color, rows = 5, finial = true }) {
  for (let k = 0; k < rows; k++) {
    const a0 = (k / rows) * (Math.PI / 2), a1 = ((k + 1) / rows) * (Math.PI / 2);
    const am = (a0 + a1) / 2;
    const r = radius * Math.cos(am), y = y0 + radius * Math.sin(am);
    const m = Math.max(5, Math.round((TAU * r) / 1.2));
    for (let i = 0; i < m; i++) {
      const a = ((i + (k % 2) * 0.5) / m) * TAU;
      const q = yawQ(Math.PI / 2 - a).multiply(turnX(Math.PI / 2 - am));
      s.add('roof', x + Math.cos(a) * r, y, z + Math.sin(a) * r, (TAU * r) / m * 1.04, 0.2, radius * (a1 - a0) * 1.15, color, { q, span: 12, vary: 0.1 });
    }
  }
  if (finial) s.add('metal', x, y0 + radius + 0.35, z, 0.7, 0.9, 0.7, 0xffd27a, { g: 'crystal', span: 12 });
}

export function watchtower(map, x, y, z, { radius = 2.6, rows = 15, color = 0xb6abc6, roof = 0x6a4ea0, beacon = false, yaw = 0 } = {}) {
  const s = new Structure(map, 'tower', { x, y, z, yaw });
  const h = roundTower(s, { radius, taper: 0.3, y0: -0.25, rows, bh: 0.74, bl: 1.2, thick: 0.6, color, doorAngle: Math.PI / 2,
    windows: [{ a: 0, r: 5 }, { a: Math.PI, r: 8 }, { a: Math.PI / 2, r: rows - 4 }, { a: -Math.PI / 2, r: rows - 4 }] });
  discFloor(s, { y: 4.4, radius: radius - 0.35 });
  discFloor(s, { y: h + 0.07, radius });
  if (beacon) {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      s.add('stone', Math.cos(a) * radius * 0.95, h + 0.55, Math.sin(a) * radius * 0.95, 0.7, 0.8, 0.5, 0xa498b8, { q: yawQ(-a - Math.PI / 2) });
    }
    s.add('stone', 0, h + 0.55, 0, 0.9, 0.8, 0.9, 0x8d82a4);
    s.add('window', 0, h + 1.55, 0, 0.9, 1.2, 0.9, 0xffa040, { g: 'crystal' });
  } else coneRoof(s, { y0: h + 0.16, radius: radius + 0.55, height: radius * 1.6, color: roof, tile: 1.1, rowLen: 0.9 });
  return s;
}

export function brokenTower(map, x, y, z) {
  const s = new Structure(map, 'ruin', { x, y, z, yaw: rr(0, TAU) });
  const radius = rr(2.6, 3.2);
  const n = Math.round((TAU * radius) / 1.15);
  const gap = rr(0, TAU);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    const diff = Math.abs(Math.atan2(Math.sin(a - gap), Math.cos(a - gap)));
    const rows = Math.round(2 + diff * 2.6 + rng() * 1.6);
    if (diff < 0.35) continue;
    for (let r = 0; r < rows; r++) {
      s.add('stone', Math.cos(a) * radius, -0.2 + (r + 0.5) * 0.72, Math.sin(a) * radius, (TAU * radius) / n - 0.015, 0.7, 0.62, r % 3 === 2 ? 0x98a898 : 0xada3bc, { q: yawQ(-a - Math.PI / 2), ground: r === 0 });
    }
  }
  for (let i = 0; i < 6; i++) {
    const a = rr(0, TAU), d = radius + rr(0.8, 2.6);
    s.add('stone', Math.cos(a) * d, 0.2, Math.sin(a) * d, rr(0.5, 1.2), rr(0.35, 0.6), rr(0.5, 0.9), 0x9d93ac, { q: yawQ(rr(0, 3)), ground: true });
  }
}

export function stoneCircle(map, terrain, cx, cz, r) {
  const n = Math.round(r * 1.4);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    const px = cx + Math.cos(a) * r, pz = cz + Math.sin(a) * r;
    const st = new Structure(map, 'ruin', { x: px, y: terrain.height(px, pz), z: pz, yaw: -a });
    const tall = rr(0.8, 1.35);
    st.add('stone', 0, 0.8 * tall, 0, 0.7, 2.1 * tall, 1.1, 0x8f88ae, { ground: true });
    if (rng() < 0.75) st.add('stone', 0, 2.5 * tall, 0, 0.62, 1.3 * tall, 0.95, 0x9a93b8);
    st.add('window', 0.37, 1.6 * tall, 0, 0.08, 0.5, 0.3, 0x8ab8ff);
  }
}

export function brokenChapel(map, x, y, z, yaw) {
  const s = new Structure(map, 'ruin', { x, y, z, yaw });
  const opts = { rows: 8, bh: 0.62, bl: 1.15, thick: 0.6, color: 0xaea6bc, sink: 0.25 };
  const hole = (len) => [{ u0: 1.4, u1: 2.6, y0: 1.2, y1: 3.2 }, { u0: len - 2.6, u1: len - 1.4, y0: 1.2, y1: 3.2 }, { u0: len * 0.45, u1: len * 0.45 + rr(1, 2.4), y0: rr(2.2, 3.4), y1: 9 }];
  wall(s, { ax: -3.5, az: -5, bx: -3.5, bz: 5, ...opts, openings: hole(10) });
  wall(s, { ax: 3.5, az: -5, bx: 3.5, bz: 5, ...opts, rows: 5, openings: hole(10) });
  wall(s, { ax: -3.2, az: -5, bx: 3.2, bz: -5, ...opts, rows: 10, openings: [{ u0: 2.4, u1: 4, y0: 2.4, y1: 4.9, fill: 'window', color: 0x9ad8ff }, { u0: 0, u1: 1.2, y0: 4.2, y1: 9 }] });
  for (const bz of [-2, 1.5]) for (const bx of [-1.6, 1.6]) column(s, bx, bz, { h: 4.4, r: 0.34, broken: bz > 0 ? 0.5 : 0 });
}

export function ruinedArches(map, x, y, z, yaw) {
  const s = new Structure(map, 'ruin', { x, y, z, yaw });
  for (let i = -1; i <= 1; i++) arch(s, i * 4.6, 0, { span: 4.6, pier: i === 1 ? 2.4 : 3.6, thick: 0.9, depth: 0.95, color: 0xb2aac0, deck: i === -1 });
}

// ------------------------------------------------------------------ eastern garden
export function torii(map, x, y, z, yaw, scale = 1) {
  const s = new Structure(map, 'shrine', { x, y, z, yaw });
  const red = 0xd8444c, S = scale;
  for (const sx of [-1.9, 1.9]) {
    s.add('stone', sx * S, 0.2, 0, 0.9 * S, 0.5, 0.9 * S, 0x8f86a4, { ground: true });
    for (let k = 0; k < 3; k++) s.add('wood', sx * S, 0.4 + (k + 0.5) * 1.4 * S, 0, 0.44 * S, 1.4 * S - 0.02, 0.44 * S, red, { g: 'cylinder', span: 9 });
  }
  s.add('wood', 0, 0.4 + 3.5 * S, 0, 5.0 * S, 0.3 * S, 0.3 * S, red, { span: 9 });
  s.add('wood', 0, 0.4 + 4.35 * S, 0, 5.8 * S, 0.34 * S, 0.5 * S, red, { span: 9 });
  s.add('roof', 0, 0.4 + 4.66 * S, 0, 6.3 * S, 0.24 * S, 0.72 * S, 0x3a2c4c, { span: 9 });
}

export function pagoda(map, x, y, z, yaw = 0) {
  const s = new Structure(map, 'shrine', { x, y, z, yaw });
  let base = 0;
  s.add('stone', 0, 0.25, 0, 8.4, 0.6, 8.4, 0x9c92ae, { ground: true });
  base = 0.55;
  const tiers = [[6.4, 4], [5.0, 3], [3.7, 3]];
  for (const [w, rows] of tiers) {
    const top = box(s, { w, d: w, y0: base, rows, bh: 0.62, bl: 1.3, thick: 0.28, mat: 'plaster', color: 0xf4e6d6, door: base < 1 ? [1.4, 2.1] : null, windows: [[0.62, 1.86]], vary: 0.04, sink: 0 });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) s.add('wood', sx * (w / 2), (base + top) / 2, sz * (w / 2), 0.3, top - base, 0.3, 0xc8444c, { span: 9 });
    for (let i = 0; i < 6; i++) s.add('wood', -w / 2 + ((i + 0.5) * w) / 6, top + 0.09, 0, w / 6 - 0.02, 0.18, w, 0x7a4a38, { span: 7 });
    // flared eaves on all four sides
    const reach = w / 2 + 1.25;
    for (let side = 0; side < 4; side++) {
      const q = yawQ((side * Math.PI) / 2);
      const n = Math.round((reach * 2) / 1.25);
      for (let r = 0; r < 2; r++) {
        for (let i = 0; i < n; i++) {
          const along = -reach + ((i + 0.5) * reach * 2) / n;
          const out = reach - 0.45 - r * 0.8;
          if (Math.abs(along) > out + 0.5) continue;
          const p = new THREE.Vector3(along, 0, out).applyQuaternion(q);
          s.add('roof', p.x, top + 0.3 + r * 0.36, p.z, (reach * 2) / n - 0.02, 0.16, 0.96, 0x7a3f8c, { q: q.clone().multiply(turnX(0.42)), span: 8 });
        }
      }
    }
    base = top + 0.9;
    for (let i = 0; i < 4; i++) {
      const p = new THREE.Vector3(w * 0.28, 0, w * 0.28).applyAxisAngle(Y, (i * Math.PI) / 2);
      s.add('wood', p.x, base - 0.36, p.z, 0.26, 0.72, 0.26, 0x7a4a38, { span: 9 });
    }
  }
  s.add('wood', 0, base - 0.15, 0, 3.0, 0.3, 3.0, 0x7a4a38, { span: 9 });
  coneRoof(s, { y0: base, radius: 2.4, height: 2.2, color: 0x7a3f8c, tile: 1.0, rowLen: 0.8, finial: false });
  s.add('metal', 0, base + 3.1, 0, 0.12, 2.1, 0.12, 0xffd27a, { g: 'cylinder', span: 12 });
  for (let k = 0; k < 5; k++) s.add('metal', 0, base + 2.3 + k * 0.42, 0, 0.62 - k * 0.08, 0.3, 0.62 - k * 0.08, 0xffd27a, { g: 'cylinder', span: 12 });
}

export function giantTree(map, x, y, z) {
  const s = new Structure(map, 'tree', { x, y, z });
  const bark = 0x6a4452;
  // trunk: rings of logs
  for (let k = 0; k < 8; k++) {
    const r = 2.5 - k * 0.2;
    const n = Math.max(3, 8 - Math.floor(k * 0.7));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + k * 0.4;
      s.add('trunk', Math.cos(a) * r * 0.55, k * 1.55 + 0.7, Math.sin(a) * r * 0.55, r * 0.85, 1.6, r * 0.85, bark, { g: 'cylinder', ground: k === 0, span: 40 });
    }
  }
  // roots
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * TAU;
    s.add('trunk', Math.cos(a) * 2.7, 0.2, Math.sin(a) * 2.7, 0.9, 3.2, 0.9, bark, { g: 'cylinder', q: yawQ(-a).multiply(turnZ(1.1)), ground: true, span: 40 });
  }
  const palette = [0xff9ec4, 0xffbcd8, 0xf585b4, 0xffd2e6, 0xe879c0];
  const clump = (cx, cy, cz, size) => s.add('leaf', cx, cy, cz, size, size * 0.72, size, rpick(palette), { g: 'leaf', vary: 0.07, span: 40 });
  // boughs
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * TAU + rr(-0.2, 0.2);
    const y0 = rr(9, 11.6);
    for (let k = 1; k <= 4; k++) {
      s.add('trunk', Math.cos(a) * k * 1.35, y0 + k * 0.55, Math.sin(a) * k * 1.35, 0.75 - k * 0.09, 1.75, 0.75 - k * 0.09, bark, { g: 'cylinder', q: yawQ(-a).multiply(turnZ(-1.18)), span: 40 });
    }
    clump(Math.cos(a) * 6.4, y0 + 3.2, Math.sin(a) * 6.4, rr(4, 5.2));
    clump(Math.cos(a + 0.45) * 4.6, y0 + 4.4, Math.sin(a + 0.45) * 4.6, rr(3.6, 4.6));
    clump(Math.cos(a - 0.3) * 8.1, y0 + 2.2, Math.sin(a - 0.3) * 8.1, rr(2.6, 3.4));
  }
  for (let i = 0; i < 9; i++) clump(rr(-3.5, 3.5), rr(14, 17.5), rr(-3.5, 3.5), rr(4, 5.4));
}

// ------------------------------------------------------------------ country props
export function silo(map, x, y, z) {
  const s = new Structure(map, 'tower', { x, y, z });
  const h = roundTower(s, { radius: 2.1, y0: -0.25, rows: 11, bh: 0.7, bl: 1.15, thick: 0.45, color: 0xd0b498, doorAngle: Math.PI / 2, windows: [{ a: Math.PI / 2, r: 8 }] });
  discFloor(s, { y: h + 0.07, radius: 1.95 });
  dome(s, { y0: h + 0.1, radius: 2.25, color: 0x9a4c44, rows: 4 });
}

export function hayBales(map, x, y, z, n = 3) {
  const s = new Structure(map, 'props', { x, y, z, yaw: rr(0, TAU) });
  for (let i = 0; i < n; i++) {
    const level = i > 2 ? 1 : 0;
    s.add('wood', (i % 3) * 1.05 - 1 + level * 0.5, 0.45 + level * 0.86, rr(-0.1, 0.1), 0.98, 0.88, 0.98, 0xe8c25a, { g: 'barrel', q: turnX(Math.PI / 2) });
  }
}

export function tent(map, x, y, z, yaw, cloth) {
  const s = new Structure(map, 'stall', { x, y, z, yaw });
  for (const pz of [-1.4, 1.4]) s.add('wood', 0, 1.05, pz, 0.14, 2.1, 0.14, TIMBER, { ground: true });
  s.add('wood', 0, 2.16, 0, 0.14, 0.14, 3.0, TIMBER, { span: 8 });
  for (const side of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      s.add('cloth', side * 0.8, 1.2, -1.2 + i * 0.8, 0.08, 2.35, 0.8, i % 2 ? cloth : 0xfff0da, { q: turnZ(side * 0.68), span: 8 });
    }
  }
}

export function well(map, x, y, z) {
  const s = new Structure(map, 'fountain', { x, y, z });
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU;
    for (let k = 0; k < 2; k++) s.add('stone', Math.cos(a) * 1.1, 0.25 + k * 0.4, Math.sin(a) * 1.1, 0.56, 0.4, 0.32, 0xb8acc0, { q: yawQ(-a - Math.PI / 2), ground: k === 0 });
  }
  for (const sx of [-1.2, 1.2]) s.add('wood', sx, 1.85, 0, 0.2, 3.2, 0.2, TIMBER, { ground: true });
  gableRoof(s, { y0: 2.7, w: 2.4, d: 1.8, rise: 0.8, color: 0x3f8f8c, overhang: 0.25, col: 0.9 });
  s.add('wood', 0, 2.62, 0, 2.7, 0.18, 0.18, TIMBER, { span: 8 });
}

export function palisade(map, ax, az, bx, bz, height) {
  const s = new Structure(map, 'fence');
  const len = Math.hypot(bx - ax, bz - az);
  const n = Math.max(2, Math.round(len / 0.58));
  const yaw = yawQ(Math.atan2(-(bz - az), bx - ax));
  for (let i = 0; i < n; i++) {
    const f = (i + 0.5) / n;
    const x = ax + (bx - ax) * f, z = az + (bz - az) * f;
    const g = height(x, z);
    const tall = 3.4 + (i % 3) * 0.14;
    s.add('trunk', x, g + tall / 2 - 0.3, z, 0.55, tall, 0.55, rpick([0x7a503a, 0x86593e, 0x6e4634]), { g: 'cylinder', ground: true });
    s.add('wood', x, g + tall - 0.12, z, 0.36, 0.5, 0.36, 0x9a6a46, { g: 'pine', span: 8 });
  }
  const rails = Math.max(1, Math.round(len / 3));
  for (let i = 0; i < rails; i++) {
    const f = (i + 0.5) / rails;
    const x = ax + (bx - ax) * f, z = az + (bz - az) * f;
    s.add('wood', x, height(x, z) + 2.2, z, len / rails, 0.2, 0.7, 0x5e3c2e, { q: yaw, ground: true });
  }
}

export function woodTower(map, x, y, z, flag = 0xd84a5c) {
  const s = new Structure(map, 'tower', { x, y, z });
  for (const sx of [-1.4, 1.4]) {
    for (const sz of [-1.4, 1.4]) {
      for (let k = 0; k < 4; k++) s.add('trunk', sx, k * 1.6 + 0.7, sz, 0.42, 1.62, 0.42, 0x6e4836, { g: 'cylinder', ground: k === 0, span: 20 });
    }
  }
  for (const h of [2.4, 4.6]) {
    for (const side of [-1.4, 1.4]) {
      s.add('wood', 0, h, side, 2.8, 0.18, 0.18, TIMBER, { span: 20 });
      s.add('wood', side, h, 0, 0.18, 0.18, 2.8, TIMBER, { span: 20 });
    }
  }
  for (let i = 0; i < 6; i++) s.add('wood', -1.75 + (i + 0.5) * (3.5 / 6), 6.45, 0, 3.5 / 6 - 0.02, 0.2, 3.6, 0x8f6444, { span: 20 });
  for (let side = 0; side < 4; side++) {
    const q = yawQ((side * Math.PI) / 2);
    for (let i = 0; i < 4; i++) {
      const p = new THREE.Vector3(-1.3 + i * 0.87, 0, 1.7).applyQuaternion(q);
      s.add('wood', p.x, 7.0, p.z, 0.8, 0.9, 0.16, 0x9a6c48, { q, span: 20 });
    }
  }
  for (const sx of [-1.4, 1.4]) for (const sz of [-1.4, 1.4]) s.add('wood', sx, 7.65, sz, 0.18, 2.2, 0.18, TIMBER, { span: 20 });
  coneRoof(s, { y0: 8.75, radius: 2.7, height: 2.4, color: 0x7a4a3a, tile: 1.1, rowLen: 0.9, finial: false });
  s.add('wood', 0, 11.9, 0, 0.12, 1.8, 0.12, TIMBER, { span: 20 });
  s.add('cloth', 0.55, 12.35, 0, 1.1, 0.7, 0.07, flag, { span: 20 });
}

export function dock(map, ax, az, bx, bz, terrain, width = 2.4) {
  const s = new Structure(map, 'bridge');
  const len = Math.hypot(bx - ax, bz - az);
  const yaw = Math.atan2(-(bz - az), bx - ax);
  const q = yawQ(yaw);
  const ux = (bx - ax) / len, uz = (bz - az) / len;
  const deck = 0.4;
  const n = Math.round(len / 0.62);
  for (let i = 0; i < n; i++) {
    const u = ((i + 0.5) * len) / n;
    const x = ax + ux * u, z = az + uz * u;
    s.add('wood', x, deck, z, len / n - 0.03, 0.18, width, rpick([0xa87a52, 0x976b48, 0xb4865c]), { q, span: 7, ground: terrain.height(x, z) > deck - 0.35 });
  }
  for (let u = 0.2; u <= len; u += 2.5) {
    for (const side of [-1, 1]) {
      const x = ax + ux * u - uz * side * (width / 2 - 0.1), z = az + uz * u + ux * side * (width / 2 - 0.1);
      const bottom = terrain.height(x, z) - 0.4;
      if (deck - bottom < 0.3) continue;
      s.add('trunk', x, (bottom + deck - 0.1) / 2, z, 0.3, deck - 0.1 - bottom, 0.3, 0x5e4034, { g: 'cylinder', ground: true });
      s.add('wood', x, deck + 0.55, z, 0.16, 0.95, 0.16, 0x6a4434, { q });
    }
  }
}

export function boat(map, x, z, yaw, sail) {
  const s = new Structure(map, 'props', { x, y: -1.15, z, yaw });
  for (let i = -2; i <= 2; i++) {
    const w = 1.6 - Math.abs(i) * 0.34;
    // the hull rests on the water rather than on the lake bed
    s.add('wood', i * 0.85, 0.1, 0, 0.83, 0.34, w, 0x8a5a3c, { float: true });
    for (const side of [-1, 1]) s.add('wood', i * 0.85, 0.42, side * (w / 2), 0.83, 0.38, 0.14, 0xb4764a, { float: true });
  }
  s.add('wood', 0, 1.7, 0, 0.14, 2.9, 0.14, TIMBER, { span: 8 });
  s.add('cloth', -0.62, 2.05, 0, 1.1, 1.8, 0.07, sail, { span: 8 });
}
