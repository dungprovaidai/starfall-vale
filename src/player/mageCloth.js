// The cloak and the long back hair: small particle simulations that ride along with the mage.
// Everything is integrated relative to her, with her own speed felt as wind, so they stay
// stable even at the highest flight speeds.
import * as THREE from 'three';
import { toon } from '../render/materials.js';
import { COL } from './mage.js';
import { clamp, TAU } from '../core/utils.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const COLS = 11, ROWS = 14, FINE_C = 21, FINE_R = 27;

// ---- rest shape in character space
const cloakRest = (u, v) => {
  const s = u - 0.5, wrapIn = 4 * s * s;
  return V(s * (0.33 + v * 0.55), 1.385 - v * 1.04 - wrapIn * 0.03 * (1 - v), 0.092 + v * 0.17 - wrapIn * (0.075 * (1 - v) - 0.02 * v));
};

function cloakTexture(lining) {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 512);
  for (const [at, col] of lining ? [[0, '#6a1f52'], [1, '#c2417c']] : [[0, '#433084'], [0.55, '#33236c'], [1, '#1e1450']]) grad.addColorStop(at, col);
  g.fillStyle = grad;
  g.fillRect(0, 0, 512, 512);
  const gold = '#ffcf6e';
  const star = (x, y, r, color) => {
    g.fillStyle = color;
    g.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU, d = i % 2 ? r * 0.28 : r;
      g[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * d, y + Math.sin(a) * d * 1.15);
    }
    g.fill();
  };
  g.strokeStyle = gold;
  // folds painted in as soft vertical shadows
  for (let i = 0; i < 6; i++) {
    const f = g.createLinearGradient(i * 85 + 10, 0, i * 85 + 80, 0);
    f.addColorStop(0, 'rgba(0,0,0,0)');
    f.addColorStop(0.5, 'rgba(10,0,40,0.28)');
    f.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = f;
    g.fillRect(i * 85 + 10, 90, 70, 420);
  }
  if (!lining) {
    // constellations drifting up from the hem
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let k = 0; k < 7; k++) {
      let x = 50 + rnd() * 400, y = 210 + rnd() * 200;
      g.lineWidth = 1.5;
      g.globalAlpha = 0.65;
      for (let i = 0; i < 4; i++) {
        const nx = clamp(x + (rnd() - 0.5) * 110, 30, 480), ny = clamp(y + (rnd() - 0.5) * 70, 170, 430);
        g.beginPath(); g.moveTo(x, y); g.lineTo(nx, ny); g.stroke();
        star(x, y, 5 + rnd() * 6, '#fff0b8');
        x = nx; y = ny;
      }
      g.globalAlpha = 1;
    }
    // great seal across the shoulders
    g.lineWidth = 4;
    for (const r of [58, 46]) { g.beginPath(); g.arc(256, 175, r, 0, TAU); g.stroke(); }
    star(256, 175, 44, gold);
    star(256, 175, 16, '#fff6d0');
    // hem band
    g.fillStyle = '#8c2c68';
    g.fillRect(0, 444, 512, 44);
    for (let i = 0; i < 16; i++) star(i * 32 + 16, 466, 13, gold);
    g.fillStyle = gold;
    for (const y of [436, 444, 488, 497]) g.fillRect(0, y, 512, y === 497 ? 15 : 5);
    g.fillRect(0, 0, 13, 512);
    g.fillRect(499, 0, 13, 512);
    g.fillRect(20, 0, 3, 440);
    g.fillRect(489, 0, 3, 440);
  } else {
    g.fillStyle = gold;
    g.fillRect(0, 492, 512, 20);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

const catmull = (a, b, c, d, t) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);

export class Cloak {
  constructor(scene) {
    this.rest = [];
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) this.rest.push(cloakRest(c / (COLS - 1), r / (ROWS - 1)));
    this.p = this.rest.map((v) => v.clone());
    this.prev = this.rest.map((v) => v.clone());
    this.links = [];
    const link = (a, b, k) => this.links.push([a, b, this.rest[a].distanceTo(this.rest[b]), k]);
    const at = (r, c) => r * COLS + c;
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        if (c + 1 < COLS) link(at(r, c), at(r, c + 1), 0.9);
        if (r + 1 < ROWS) link(at(r, c), at(r + 1, c), 1);
        if (r + 1 < ROWS && c + 1 < COLS) { link(at(r, c), at(r + 1, c + 1), 0.25); link(at(r, c + 1), at(r + 1, c), 0.25); }
        if (c + 2 < COLS) link(at(r, c), at(r, c + 2), 0.12);
        if (r + 2 < ROWS) link(at(r, c), at(r + 2, c), 0.14);
      }
    }
    // a finer surface is drawn through the simulated points
    const geo = (this.geo = new THREE.BufferGeometry());
    const uv = [], idx = [];
    for (let r = 0; r < FINE_R; r++) {
      for (let c = 0; c < FINE_C; c++) {
        uv.push(c / (FINE_C - 1), 1 - r / (FINE_R - 1));
        if (r + 1 < FINE_R && c + 1 < FINE_C) {
          const k = r * FINE_C + c;
          idx.push(k, k + FINE_C, k + 1, k + 1, k + FINE_C, k + FINE_C + 1);
        }
      }
    }
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(FINE_C * FINE_R * 3), 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    this.meshes = [[false, THREE.FrontSide], [true, THREE.BackSide]].map(([lining, side]) => {
      const m = new THREE.Mesh(geo, toon({ map: cloakTexture(lining), side }, 0.5));
      m.frustumCulled = false;
      m.castShadow = !lining;
      m.receiveShadow = false;
      scene.add(m);
      return m;
    });
  }

  set visible(v) { for (const m of this.meshes) m.visible = v; }

  // `frame`: character-space to world for the chest; used for pins and the resting drape
  reset(frame) {
    this.p.forEach((p, i) => {
      p.copy(this.rest[i]).applyMatrix4(frame);
      this.prev[i].copy(p);
    });
  }

  step(dt, w) {
    const { p, prev } = this;
    // pinned collar
    for (let c = 0; c < COLS; c++) {
      p[c].copy(this.rest[c]).applyMatrix4(w.chestFrame);
      prev[c].copy(p[c]);
    }
    const dt2 = dt * dt;
    for (let r = 1; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const i = r * COLS + c, a = p[i], b = prev[i];
        vel.subVectors(a, b).divideScalar(dt);
        // air pushes on the face of the cloth
        n.subVectors(p[r * COLS + Math.min(COLS - 1, c + 1)], p[r * COLS + Math.max(0, c - 1)]);
        t.subVectors(p[Math.min(ROWS - 1, r + 1) * COLS + c], p[(r - 1) * COLS + c]);
        n.cross(t).normalize();
        const flutter = Math.sin(w.time * 7.3 + r * 0.9 + c * 0.7) * (0.35 + w.gust * 1.6);
        t.copy(w.air).sub(vel);
        acc.copy(n).multiplyScalar((t.dot(n) + flutter) * 2.3).addScaledVector(t, 0.55);
        acc.clampLength(0, 75);
        acc.y += -10.5 + w.up * 11 * (r / ROWS);
        t.subVectors(a, b).multiplyScalar(0.965).clampLength(0, 0.14);
        b.copy(a);
        a.add(t).addScaledVector(acc, dt2);
      }
    }
    for (let it = 0; it < 4; it++) {
      for (const [a, b, len, k] of this.links) {
        t.subVectors(p[b], p[a]);
        const d = t.length() || 1e-5;
        // stretch is corrected firmly, compression only gently so folds can form
        const s = ((d - len) / d) * k * (d > len ? 0.5 : 0.22);
        const pa = a < COLS ? 0 : 1, pb = b < COLS ? 0 : 1;
        if (!pa && !pb) continue;
        p[a].addScaledVector(t, s * pa * (pb ? 1 : 2));
        p[b].addScaledVector(t, -s * pb * (pa ? 1 : 2));
      }
      if (it % 2) this.collide(w);
    }
  }

  collide(w) {
    for (let i = COLS; i < this.p.length; i++) {
      const p = this.p[i];
      for (const [a, b, r] of w.capsules) pushOut(p, a, b, r);
      // never through to the front of the body
      const row = (i / COLS) | 0;
      const frame = row < 6 ? w.chestFrame : w.hipsFrame, inverse = row < 6 ? w.chestInverse : w.hipsInverse;
      t.copy(p).applyMatrix4(inverse);
      const back = row < 6 ? 0.088 : 0.07;
      if (t.z < back && Math.abs(t.x) < 0.26) {
        t.z = back;
        p.copy(t).applyMatrix4(frame);
      }
      if (p.y < w.floor) p.y = w.floor;
    }
  }

  draw() {
    const pos = this.geo.attributes.position.array;
    const p = this.p;
    const column = [V(), V(), V(), V()];
    for (let r = 0; r < FINE_R; r++) {
      const fr = (r / (FINE_R - 1)) * (ROWS - 1), r0 = Math.min(ROWS - 2, fr | 0), tr = fr - r0;
      for (let c = 0; c < FINE_C; c++) {
        const fc = (c / (FINE_C - 1)) * (COLS - 1), c0 = Math.min(COLS - 2, fc | 0), tc = fc - c0;
        for (let k = 0; k < 4; k++) {
          const row = clamp(r0 + k - 1, 0, ROWS - 1) * COLS;
          const a = p[row + Math.max(0, c0 - 1)], b = p[row + c0], d = p[row + c0 + 1], e = p[row + Math.min(COLS - 1, c0 + 2)];
          column[k].set(catmull(a.x, b.x, d.x, e.x, tc), catmull(a.y, b.y, d.y, e.y, tc), catmull(a.z, b.z, d.z, e.z, tc));
        }
        const [a, b, d, e] = column;
        const o = (r * FINE_C + c) * 3;
        pos[o] = catmull(a.x, b.x, d.x, e.x, tr);
        pos[o + 1] = catmull(a.y, b.y, d.y, e.y, tr);
        pos[o + 2] = catmull(a.z, b.z, d.z, e.z, tr);
      }
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.computeVertexNormals();
  }
}

// ---------------------------------------------------------------- hair
const NODES = 8, SIDES = 5;

export class Hair {
  constructor(scene, outline) {
    this.strands = [];
    const add = (angle, radius, y, length, width) => {
      // anchors are relative to the centre of the head; angle 0 is straight back
      const anchor = V(Math.sin(angle) * radius, y, Math.cos(angle) * radius);
      const dir = V(Math.sin(angle) * 0.22, -1, Math.cos(angle) * 0.34).normalize();
      this.strands.push({ anchor, dir, seg: length / (NODES - 1), width, p: Array.from({ length: NODES }, () => V()), prev: Array.from({ length: NODES }, () => V()), phase: angle * 5 });
    };
    for (let i = 0; i < 9; i++) {
      const a = (i / 8 - 0.5) * 2.7;
      add(a, 0.108, -0.045 - (i % 2) * 0.012, 0.62 - Math.abs(a) * 0.13 + (i % 2) * 0.07, 0.036);
    }
    for (let i = 0; i < 6; i++) add((i / 5 - 0.5) * 2.1, 0.09, -0.07, 0.5 + (i % 3) * 0.08, 0.03);
    const count = this.strands.length * NODES * SIDES;
    const geo = (this.geo = new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    const col = new Float32Array(count * 3), idx = [], c = new THREE.Color();
    this.strands.forEach((_, s) => {
      for (let i = 0; i < NODES; i++) {
        const u = i / (NODES - 1);
        if (u < 0.5) c.lerpColors(COL.hairRoot, COL.hair, u * 2);
        else c.lerpColors(COL.hair, COL.hairTip, u * 2 - 1);
        for (let j = 0; j < SIDES; j++) {
          const k = (s * NODES + i) * SIDES + j, m = (s * NODES + i) * SIDES + ((j + 1) % SIDES);
          col.set([c.r, c.g, c.b], k * 3);
          if (i < NODES - 1) idx.push(k, k + SIDES, m, m, k + SIDES, m + SIDES);
        }
      }
    });
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setIndex(idx);
    this.meshes = [toon({ vertexColors: true, side: THREE.DoubleSide }, 0.6), outline].map((mat, i) => {
      const m = new THREE.Mesh(geo, mat);
      m.frustumCulled = false;
      m.castShadow = i === 0;
      scene.add(m);
      return m;
    });
  }

  set visible(v) { for (const m of this.meshes) m.visible = v; }

  reset(w) {
    for (const s of this.strands) {
      s.p[0].copy(s.anchor).applyQuaternion(w.headQ).add(w.head);
      for (let i = 1; i < NODES; i++) s.p[i].copy(s.p[i - 1]).y -= s.seg;
      s.p.forEach((p, i) => s.prev[i].copy(p));
    }
  }

  step(dt, w) {
    const dt2 = dt * dt;
    for (const s of this.strands) {
      const { p, prev } = s;
      p[0].copy(s.anchor).applyQuaternion(w.headQ).add(w.head);
      restDir.copy(s.dir).applyQuaternion(w.headQ);
      for (let i = 1; i < NODES; i++) {
        vel.subVectors(p[i], prev[i]).divideScalar(dt);
        acc.copy(w.air).sub(vel).multiplyScalar(1.7).clampLength(0, 60);
        const gust = (0.6 + w.gust * 2.4) * (i / NODES);
        acc.x += Math.sin(w.time * 4.1 + s.phase + i * 0.8) * gust;
        acc.z += Math.cos(w.time * 3.3 + s.phase * 1.7 + i * 0.6) * gust;
        acc.y += -10.5 + w.up * 12 * (i / NODES);
        t.subVectors(p[i], prev[i]).multiplyScalar(0.95).clampLength(0, 0.12);
        prev[i].copy(p[i]);
        p[i].add(t).addScaledVector(acc, dt2);
      }
      for (let it = 0; it < 3; it++) {
        for (let i = 1; i < NODES; i++) {
          // roots keep their styled direction, tips hang free
          if (i < 3) p[i].lerp(t.copy(p[i - 1]).addScaledVector(restDir, s.seg), i === 1 ? 0.3 : 0.07);
          for (const [a, b, r] of w.capsules) pushOut(p[i], a, b, r + 0.022);
          pushOut(p[i], w.head, w.head, 0.126);
          if (i > 1) {
            t.copy(p[i]).applyMatrix4(w.chestInverse);
            if (t.z < 0.11 && t.y < 0.22 && Math.abs(t.x + 0) < 0.2) { t.z = 0.11; p[i].copy(t).applyMatrix4(w.chestFrame); }
          }
          t.subVectors(p[i], p[i - 1]);
          p[i].copy(p[i - 1]).addScaledVector(t, s.seg / (t.length() || 1e-5));
        }
      }
    }
  }

  draw(head) {
    const pos = this.geo.attributes.position.array, nor = this.geo.attributes.normal.array;
    let k = 0;
    for (const s of this.strands) {
      for (let i = 0; i < NODES; i++) {
        const u = i / (NODES - 1);
        t.subVectors(s.p[Math.min(NODES - 1, i + 1)], s.p[Math.max(0, i - 1)]).normalize();
        n.set(s.p[i].x - head.x, 0, s.p[i].z - head.z).normalize();
        side.crossVectors(t, n).normalize();
        n.crossVectors(side, t).normalize();
        const w = s.width * (u < 0.3 ? 0.8 + u * 0.66 : Math.max(0.04, 1 - ((u - 0.3) / 0.7) ** 1.7));
        for (let j = 0; j < SIDES; j++) {
          const a = (j / SIDES) * TAU, x = Math.cos(a), y = Math.sin(a);
          const nx = side.x * x * 0.4 + n.x * y, ny = side.y * x * 0.4 + n.y * y, nz = side.z * x * 0.4 + n.z * y;
          const len = Math.hypot(nx, ny, nz) || 1;
          pos[k] = s.p[i].x + side.x * x * w + n.x * y * w * 0.36;
          pos[k + 1] = s.p[i].y + side.y * x * w + n.y * y * w * 0.36;
          pos[k + 2] = s.p[i].z + side.z * x * w + n.z * y * w * 0.36;
          nor[k] = nx / len;
          nor[k + 1] = ny / len;
          nor[k + 2] = nz / len;
          k += 3;
        }
      }
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.normal.needsUpdate = true;
  }
}

function pushOut(p, a, b, r) {
  ab.subVectors(b, a);
  const len = ab.lengthSq();
  const u = len > 1e-8 ? clamp(ap.subVectors(p, a).dot(ab) / len, 0, 1) : 0;
  ap.copy(a).addScaledVector(ab, u);
  ab.subVectors(p, ap);
  const d = ab.length();
  if (d < r && d > 1e-5) p.copy(ap).addScaledVector(ab, r / d);
}

const vel = V(), n = V(), t = V(), acc = V(), side = V(), restDir = V(), ab = V(), ap = V();
