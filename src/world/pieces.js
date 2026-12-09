// Everything breakable in the world is a "piece": one instance in an instanced mesh that is either
// part of a standing structure, falling (rigid body or part of a compound chunk), or settled rubble.
//
// To keep a large world cheap, pieces are drawn in per-region batches with two levels of detail,
// and standing pieces only own a physics collider while something is near them.
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { pieceMaterial } from '../render/materials.js';
import { pieceGeometries, lowGeometries } from './geometries.js';
import { G, groups } from './physics.js';
import { HALF, WATER_Y, inRiver } from './layout.js';
import { rand, clamp, pick } from '../core/utils.js';

export const MAT = {
  stone: { density: 2.1, hp: 120, span: 3.6, flammable: 0, dust: 0xc3b5cc, sound: 'crumble', frag: 'chunk' },
  plaster: { density: 1.3, hp: 70, span: 3.9, flammable: 0, dust: 0xf0e2cc, sound: 'crumble', frag: 'chunk' },
  wood: { density: 0.7, hp: 80, span: 5.5, flammable: 1, burnTime: 15, dust: 0xb08c66, sound: 'wood', frag: 'splinter' },
  roof: { density: 1.1, hp: 45, span: 6, flammable: 0.45, burnTime: 17, dust: 0xd09098, sound: 'crumble', frag: 'splinter' },
  window: { density: 1.0, hp: 10, span: 3.4, flammable: 0, dust: 0xffe6b0, sound: 'shatter', frag: 'glass' },
  trunk: { density: 0.8, hp: 140, span: 24, flammable: 0.65, burnTime: 22, dust: 0xa07a58, sound: 'wood', frag: 'splinter' },
  leaf: { density: 0.1, hp: 28, span: 10, flammable: 1, burnTime: 6, dust: 0x8fcc70, sound: 'wood', frag: 'leaves' },
  pine: { density: 0.12, hp: 32, span: 10, flammable: 1, burnTime: 7, dust: 0x55947a, sound: 'wood', frag: 'leaves' },
  ice: { density: 0.9, hp: 50, span: 7, flammable: 0, dust: 0xd4f2ff, sound: 'shatter', frag: 'chunk' },
  metal: { density: 3.2, hp: 220, span: 6, flammable: 0, dust: 0xe0c080, sound: 'crumble', frag: 'chunk' },
  cloth: { density: 0.25, hp: 18, span: 5, flammable: 1, burnTime: 4.5, dust: 0xd86878, sound: 'wood', frag: 'splinter' },
};

export const STATIC = 1, PENDING = 2, DYNAMIC = 3, COMPOUND = 4, FROZEN = 5, DEAD = 0;
const CELL = 3; // lookup grid
const REGION = 64; // render batches
const PCELL = 24; // collider streaming
const STATIC_GROUPS = groups(G.STATIC, G.DEBRIS | G.PLAYER | G.FRAG);
const DEBRIS_GROUPS = groups(G.DEBRIS, G.TERRAIN | G.STATIC | G.DEBRIS | G.PLAYER);
const FRAG_GROUPS = groups(G.FRAG, G.TERRAIN | G.STATIC);

const m4 = new THREE.Matrix4();
const v1 = new THREE.Vector3();
const v2 = new THREE.Vector3();
const q1 = new THREE.Quaternion();
const qr = new THREE.Quaternion();
const lo = new THREE.Vector3();
const ld = new THREE.Vector3();
const col = new THREE.Color();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const IDENTITY = { x: 0, y: 0, z: 0, w: 1 };

class Piece {
  constructor() {
    this.pos = new THREE.Vector3();
    this.quat = new THREE.Quaternion();
    this.size = new THREE.Vector3();
    this.half = new THREE.Vector3();
    this.color = new THREE.Color();
    this.neighbors = null;
    this.stamp = 0;
  }

  updateBounds() {
    m4.makeRotationFromQuaternion(this.quat);
    const e = m4.elements, hx = this.size.x / 2, hy = this.size.y / 2, hz = this.size.z / 2;
    this.half.set(
      Math.abs(e[0]) * hx + Math.abs(e[4]) * hy + Math.abs(e[8]) * hz,
      Math.abs(e[1]) * hx + Math.abs(e[5]) * hy + Math.abs(e[9]) * hz,
      Math.abs(e[2]) * hx + Math.abs(e[6]) * hy + Math.abs(e[10]) * hz,
    );
  }

  get minY() { return this.pos.y - this.half.y; }
  get maxY() { return this.pos.y + this.half.y; }
  get volume() { return this.size.x * this.size.y * this.size.z; }

  distanceTo(p) {
    const dx = Math.max(Math.abs(p.x - this.pos.x) - this.half.x, 0);
    const dy = Math.max(Math.abs(p.y - this.pos.y) - this.half.y, 0);
    const dz = Math.max(Math.abs(p.z - this.pos.z) - this.half.z, 0);
    return Math.hypot(dx, dy, dz);
  }
}

// One instanced mesh. Region batches hold map pieces and are frustum culled; the shared
// debris batches hold everything created later and grow when they fill up.
class Batch {
  constructor(scene, base, material, capacity, culled) {
    this.scene = scene;
    this.base = base; // [high, low]
    this.material = material;
    this.culled = culled;
    this.box = new THREE.Box3();
    this.lod = 0;
    this.free = [];
    this.build(Math.max(1, capacity));
  }

  build(capacity) {
    const old = this.mesh;
    const fx = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    fx.setUsage(THREE.DynamicDrawUsage);
    if (old) fx.array.set(this.fx.array);
    this.fx = fx;
    this.geometry = this.base.map((source) => {
      const g = new THREE.BufferGeometry();
      g.setIndex(source.index);
      for (const name in source.attributes) g.setAttribute(name, source.attributes[name]);
      g.setAttribute('aFx', fx);
      return g;
    });
    const mesh = new THREE.InstancedMesh(this.geometry[this.lod], this.material, capacity);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    mesh.frustumCulled = this.culled;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.count = 0;
    if (old) {
      mesh.instanceMatrix.array.set(old.instanceMatrix.array);
      mesh.instanceColor.array.set(old.instanceColor.array);
      mesh.count = old.count;
      this.scene.remove(old);
      old.dispose();
      this.slots.length = capacity;
      this.slots.fill(null, this.capacity);
    } else this.slots = new Array(capacity).fill(null);
    if (this.culled) mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1);
    this.mesh = mesh;
    this.capacity = capacity;
    this.scene.add(mesh);
  }

  alloc(piece) {
    let i;
    if (this.free.length) i = this.free.pop();
    else {
      if (this.mesh.count >= this.capacity) this.build(Math.ceil(this.capacity * 1.6) + 64);
      i = this.mesh.count++;
    }
    this.slots[i] = piece;
    return i;
  }

  release(i) {
    this.slots[i] = null;
    this.mesh.setMatrixAt(i, ZERO);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.free.push(i);
  }

  include(p) {
    const b = this.box, r = Math.max(p.size.x, p.size.y, p.size.z) * 0.8;
    const x = p.pos.x, y = p.pos.y, z = p.pos.z;
    if (x - r >= b.min.x && x + r <= b.max.x && y - r >= b.min.y && y + r <= b.max.y && z - r >= b.min.z && z + r <= b.max.z) return;
    b.min.x = Math.min(b.min.x, x - r); b.min.y = Math.min(b.min.y, y - r); b.min.z = Math.min(b.min.z, z - r);
    b.max.x = Math.max(b.max.x, x + r); b.max.y = Math.max(b.max.y, y + r); b.max.z = Math.max(b.max.z, z + r);
    b.getBoundingSphere(this.mesh.boundingSphere);
  }

  setLod(lod) {
    if (lod === this.lod) return;
    this.lod = lod;
    this.mesh.geometry = this.geometry[lod];
  }

  clear() {
    this.slots.fill(null);
    this.free.length = 0;
    this.mesh.count = 0;
  }
}

export class PieceSystem {
  constructor(game, scene) {
    this.game = game;
    this.scene = scene;
    this.geoms = pieceGeometries();
    this.lows = lowGeometries(this.geoms);
    this.materials = new Map();
    this.batches = new Map();
    this.maxBodies = 750;
    this.maxDebris = 9000;
    this.hash = new Map();
    this.cells = new Map();
    this.dynamic = new Set();
    this.compounds = new Set();
    this.burning = new Set();
    this.structures = [];
    this.release_ = [];
    this.dirty = new Set();
    this.spinners = [];
    this.waves = [];
    this.dusters = [];
    this.queryStamp = 1;
    this.streamClock = 0;
    this.viewClock = 0;
    this.clock = 0;
    this.frame = 0;
    this.destroyed = 0;
    this.fragments = 0;
    this.splitBudget = 70;
    this.spare = []; // retired rigid bodies
  }

  get world() { return this.game.physics.world; }

  // Removing a rigid body gets slow with many colliders around, so bodies are
  // switched off and reused instead.
  takeBody(x, y, z, rotation, vel, ang, linDamping, angDamping) {
    let body = this.spare.pop();
    if (!body) body = this.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setCanSleep(true));
    else body.setEnabled(true);
    body.setTranslation({ x, y, z }, false);
    body.setRotation(rotation || IDENTITY, false);
    body.setLinvel(vel, false);
    body.setAngvel(ang, false);
    body.setLinearDamping(linDamping);
    body.setAngularDamping(angDamping);
    body.setGravityScale(1, false);
    body.wakeUp();
    return body;
  }

  retireBody(body) {
    body.setEnabled(false);
    this.spare.push(body);
  }

  // ---------------------------------------------------------------- batches
  batchKey(mat, geom, pos) {
    const kind = geom === 'chunk' ? 'chunk' : mat;
    if (!pos) return `d|${kind}|${geom}`;
    return `${Math.floor(pos[0] / REGION)},${Math.floor(pos[2] / REGION)}|${kind}|${geom}`;
  }

  batchFor(key, mat, geom, culled, capacity) {
    let b = this.batches.get(key);
    if (!b) {
      const kind = geom === 'chunk' ? 'chunk' : mat;
      if (!this.materials.has(kind)) this.materials.set(kind, pieceMaterial(kind));
      b = new Batch(this.scene, [this.geoms[geom], this.lows[geom]], this.materials.get(kind), capacity, culled);
      this.batches.set(key, b);
    }
    return b;
  }

  // ---------------------------------------------------------------- building the map
  build(map) {
    this.counts = new Map();
    for (const def of map.structures) {
      for (const sp of def.pieces) {
        const key = this.batchKey(sp.m, sp.g || 'box', sp.p);
        this.counts.set(key, (this.counts.get(key) || 0) + 1);
      }
    }
    this.unsupportedAtBuild = 0;
    map.structures.forEach((def, index) => {
      const s = this.newStructure(def.type, def);
      s.index = index;
      this.raise(s);
    });
    this.flushInstances();
  }

  // stand a structure up from its definition (first build, and again on restore)
  raise(s) {
    const def = s.def;
    for (const sp of def.pieces) {
      const geom = sp.g || 'box';
      const key = this.batchKey(sp.m, geom, sp.p);
      const batch = this.batchFor(key, sp.m, geom, true, this.counts.get(key));
      const p = this.create(sp.m, geom, sp.p, sp.q, sp.d, sp.c, sp.span, batch);
      p.ground = !!sp.ground;
      p.float = !!sp.float;
      p.branch = sp.branch || 0;
      p.struct = s;
      p.home = s;
      s.pieces.add(p);
      s.originals.push(p);
      batch.include(p);
      this.addStatic(p);
      sp.ref = p;
      if (sp.anchorTo?.ref) {
        p.anchorTo = sp.anchorTo.ref;
        p.anchorTo.holds = (p.anchorTo.holds || []).filter((o) => o !== s);
        p.anchorTo.holds.push(s);
      }
    }
    this.link(s);
    this.validate(s);
    if (def.spin) this.addSpinner(s, def.spin);
    s.damaged = false;
  }

  // ---- piece-by-piece rebuilding (Time Reversal)
  intact(s, i) {
    const p = s.originals[i];
    return !!p && p.state === STATIC && p.struct === s;
  }

  // lift an original out of the world, wherever it ended up
  unseat(s, i) {
    const p = s.originals[i];
    if (p && p.state !== DEAD && p.batch.slots[p.slot] === p) this.discard(p);
  }

  reseat(s, i) {
    const sp = s.def.pieces[i];
    const geom = sp.g || 'box';
    const key = this.batchKey(sp.m, geom, sp.p);
    const batch = this.batchFor(key, sp.m, geom, true, this.counts.get(key));
    const old = s.originals[i];
    const p = this.create(sp.m, geom, sp.p, sp.q, sp.d, sp.c, sp.span, batch);
    // keep the support values that were tuned when the structure was first raised
    p.span = old ? old.span : p.span;
    p.ground = old ? old.ground : !!sp.ground;
    p.float = !!sp.float;
    p.branch = sp.branch || 0;
    p.struct = p.home = s;
    p.neighbors = [];
    s.pieces.add(p);
    s.originals[i] = p;
    batch.include(p);
    this.addStatic(p);
    sp.ref = p;
    return p;
  }

  // stitch a rebuilt structure back into one supported whole
  finishRebuild(s) {
    s.pieces = new Set(s.originals.filter((p) => p.state === STATIC && p.struct === s));
    this.link(s);
    this.validate(s);
    s.def.pieces.forEach((sp, i) => {
      const p = s.originals[i];
      if (!sp.anchorTo?.ref || p.state !== STATIC) return;
      p.anchorTo = sp.anchorTo.ref;
      p.anchorTo.holds = (p.anchorTo.holds || []).filter((o) => o !== s);
      p.anchorTo.holds.push(s);
    });
    // others that hang from this one must hold on to the new stones
    const mine = new Set(s.def.pieces);
    for (const o of this.structures) {
      if (o === s || !o.def) continue;
      o.def.pieces.forEach((sp, i) => {
        if (!sp.anchorTo || !mine.has(sp.anchorTo) || o.originals[i]?.state !== STATIC) return;
        o.originals[i].anchorTo = sp.anchorTo.ref;
        sp.anchorTo.ref.holds = (sp.anchorTo.ref.holds || []).filter((x) => x !== o);
        sp.anchorTo.ref.holds.push(o);
      });
    }
    this.dirty.delete(s);
    if (s.def.spin) {
      this.spinners = this.spinners.filter((sp) => sp.s !== s);
      this.addSpinner(s, s.def.spin);
    }
    s.damaged = s.broken = false;
  }

  newStructure(type, def = null) {
    const s = { type, def, pieces: new Set(), originals: [], timer: 0, blast: new THREE.Vector3(), damaged: false, broken: false };
    this.structures.push(s);
    return s;
  }

  mark(p) { if (p.home) p.home.damaged = true; }

  create(mat, geom, pos, quat, size, color, span, into = null) {
    const batch = into || this.batchFor(this.batchKey(mat, geom), mat, geom, false, 192);
    const p = new Piece();
    p.batch = batch;
    p.slot = batch.alloc(p);
    p.mat = mat;
    p.geom = geom;
    if (Array.isArray(pos)) p.pos.fromArray(pos); else p.pos.copy(pos);
    if (quat) { if (Array.isArray(quat)) p.quat.fromArray(quat); else p.quat.copy(quat); }
    if (Array.isArray(size)) p.size.fromArray(size); else p.size.copy(size);
    if (color && color.isColor) p.color.copy(color); else p.color.set(color);
    p.state = DEAD;
    p.body = p.collider = p.comp = p.cell = p.home = null;
    p.hp = MAT[mat].hp * clamp(0.35 + p.volume * 1.4, 0.45, 1.6);
    p.span = span ?? MAT[mat].span;
    p.heat = p.frost = p.char = p.burn = 0;
    p.seed = Math.random();
    p.gen = 0;
    p.age = 0;
    p.rest = 0;
    p.wet = false;
    p.damp = 0;
    p.branch = 0;
    p.held = 0;
    p.solid = false;
    p.fragment = false;
    p.struct = null;
    p.anchorTo = p.holds = null;
    p.updateBounds();
    batch.mesh.setColorAt(p.slot, p.color);
    batch.mesh.instanceColor.needsUpdate = true;
    this.writeFx(p);
    this.writeMatrix(p);
    return p;
  }

  writeMatrix(p) {
    m4.compose(p.pos, p.quat, p.size);
    const b = p.batch;
    b.mesh.setMatrixAt(p.slot, m4);
    b.mesh.instanceMatrix.needsUpdate = true;
    if (b.culled) b.include(p);
  }

  writeFx(p) {
    p.batch.fx.setXYZW(p.slot, p.heat, p.frost, p.char, p.seed);
    p.batch.fx.needsUpdate = true;
    if (p.heat || p.frost || p.char) this.mark(p);
  }

  flushInstances() {
    for (const b of this.batches.values()) {
      b.mesh.instanceMatrix.needsUpdate = true;
      b.mesh.instanceColor.needsUpdate = true;
      b.fx.needsUpdate = true;
    }
  }

  // distant regions use simpler shapes and stop casting shadows
  updateView(camera, dt) {
    this.viewClock -= dt;
    if (this.viewClock > 0) return;
    this.viewClock = 0.2;
    for (const b of this.batches.values()) {
      if (!b.culled) continue;
      const s = b.mesh.boundingSphere;
      const d = Math.max(0, camera.position.distanceTo(s.center) - s.radius * 0.7);
      b.setLod(d > (b.lod ? 58 : 72) ? 1 : 0);
      b.mesh.castShadow = d < 58;
    }
  }

  // ---------------------------------------------------------------- colliders & lookup
  colliderDesc(p, moving = false) {
    const s = p.size;
    let d;
    // thin falling timber is boxed: rolling cylinders are far costlier to simulate
    switch (moving && p.geom === 'cylinder' && s.x < 0.5 ? 'box' : p.geom) {
      case 'leaf': d = RAPIER.ColliderDesc.ball(Math.min(s.x, s.y, s.z) * 0.4); break;
      case 'crystal': d = RAPIER.ColliderDesc.ball(Math.min(s.x, s.y, s.z) * 0.45); break;
      case 'cylinder':
      case 'barrel': d = RAPIER.ColliderDesc.cylinder(Math.max(0.03, s.y / 2 - 0.015), s.x * 0.48); break;
      case 'pine': d = RAPIER.ColliderDesc.cylinder(s.y * 0.36, s.x * 0.36); break;
      case 'spike': d = RAPIER.ColliderDesc.cylinder(s.y * 0.42, s.x * 0.28); break;
      case 'chunk': d = RAPIER.ColliderDesc.cuboid(s.x * 0.43, s.y * 0.43, s.z * 0.43); break;
      default: d = RAPIER.ColliderDesc.cuboid(Math.max(0.02, s.x / 2 - 0.012), Math.max(0.02, s.y / 2 - 0.012), Math.max(0.02, s.z / 2 - 0.012));
    }
    return d.setDensity(MAT[p.mat].density).setFriction(p.mat === 'ice' ? 0.15 : 0.75).setRestitution(0.08);
  }

  solidify(p) {
    if (p.collider || !p.solid) return;
    p.collider = this.world.createCollider(
      this.colliderDesc(p)
        .setTranslation(p.pos.x, p.pos.y, p.pos.z)
        .setRotation(p.quat)
        .setCollisionGroups(STATIC_GROUPS),
    );
  }

  dropCollider(p) {
    if (!p.collider) return;
    this.world.removeCollider(p.collider, true);
    p.collider = null;
  }

  physicsCell(ix, iz) {
    const k = (ix + 64) * 256 + iz + 64;
    let c = this.cells.get(k);
    if (!c) this.cells.set(k, (c = { set: new Set(), live: false, t: 0 }));
    return c;
  }

  cellAdd(p) {
    const c = this.physicsCell(Math.floor(p.pos.x / PCELL), Math.floor(p.pos.z / PCELL));
    c.set.add(p);
    p.cell = c;
    if (c.live) this.solidify(p);
  }

  cellRemove(p) {
    p.cell?.set.delete(p);
    p.cell = null;
  }

  // make everything within reach of this spot solid for a while
  touch(x, z, r) {
    const x0 = Math.floor((x - r) / PCELL), x1 = Math.floor((x + r) / PCELL);
    const z0 = Math.floor((z - r) / PCELL), z1 = Math.floor((z + r) / PCELL);
    for (let i = x0; i <= x1; i++) {
      for (let j = z0; j <= z1; j++) {
        const c = this.physicsCell(i, j);
        c.t = this.clock;
        if (c.live) continue;
        c.live = true;
        for (const p of c.set) this.solidify(p);
      }
    }
  }

  stream(dt) {
    this.streamClock += dt;
    if (this.streamClock < 0.8) return;
    this.streamClock = 0;
    for (const c of this.cells.values()) {
      if (!c.live || this.clock - c.t < 5) continue;
      c.live = false;
      for (const p of c.set) this.dropCollider(p);
    }
  }

  cellKey(ix, iy, iz) { return (ix + 512) * 1048576 + (iy + 512) * 1024 + (iz + 512); }

  hashInsert(p) {
    p.cells = [];
    const x0 = Math.floor((p.pos.x - p.half.x) / CELL), x1 = Math.floor((p.pos.x + p.half.x) / CELL);
    const y0 = Math.floor((p.pos.y - p.half.y) / CELL), y1 = Math.floor((p.pos.y + p.half.y) / CELL);
    const z0 = Math.floor((p.pos.z - p.half.z) / CELL), z1 = Math.floor((p.pos.z + p.half.z) / CELL);
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        for (let z = z0; z <= z1; z++) {
          const k = this.cellKey(x, y, z);
          let set = this.hash.get(k);
          if (!set) this.hash.set(k, (set = new Set()));
          set.add(p);
          p.cells.push(k);
        }
      }
    }
  }

  hashRemove(p) {
    if (!p.cells) return;
    for (const k of p.cells) this.hash.get(k)?.delete(p);
    p.cells = null;
  }

  // standing and settled pieces whose bounds come within `radius` of `center`
  query(center, radius, out = []) {
    const stamp = ++this.queryStamp;
    const x0 = Math.floor((center.x - radius) / CELL), x1 = Math.floor((center.x + radius) / CELL);
    const y0 = Math.floor(Math.max(-15, center.y - radius) / CELL), y1 = Math.floor(Math.min(90, center.y + radius) / CELL);
    const z0 = Math.floor((center.z - radius) / CELL), z1 = Math.floor((center.z + radius) / CELL);
    for (let x = x0; x <= x1; x++) {
      for (let z = z0; z <= z1; z++) {
        for (let y = y0; y <= y1; y++) {
          const set = this.hash.get(this.cellKey(x, y, z));
          if (!set) continue;
          for (const p of set) {
            if (p.stamp === stamp) continue;
            p.stamp = stamp;
            if (p.distanceTo(center) <= radius) out.push(p);
          }
        }
      }
    }
    return out;
  }

  // distance along the ray to a piece's oriented box, or null
  rayPiece(o, d, p, max) {
    const hx = p.size.x * 0.5, hy = p.size.y * 0.5, hz = p.size.z * 0.5;
    const rx = p.pos.x - o.x, ry = p.pos.y - o.y, rz = p.pos.z - o.z;
    const along = rx * d.x + ry * d.y + rz * d.z;
    const rad2 = hx * hx + hy * hy + hz * hz;
    if (along < -Math.sqrt(rad2) || along > max + Math.sqrt(rad2)) return null;
    if (rx * rx + ry * ry + rz * rz - along * along > rad2) return null;
    qr.copy(p.quat).invert();
    lo.set(-rx, -ry, -rz).applyQuaternion(qr);
    ld.set(d.x, d.y, d.z).applyQuaternion(qr);
    const soft = p.geom === 'leaf' ? 0.78 : p.geom === 'pine' || p.geom === 'spike' ? 0.6 : 1;
    let t0 = 0, t1 = max, axis = -1, sign = 1;
    for (let a = 0; a < 3; a++) {
      const h = (a === 0 ? hx : a === 1 ? hy : hz) * (a === 1 ? 1 : soft);
      const oa = lo.getComponent(a), da = ld.getComponent(a);
      if (Math.abs(da) < 1e-8) {
        if (Math.abs(oa) > h) return null;
        continue;
      }
      let near = (-h - oa) / da, far = (h - oa) / da;
      if (near > far) { const s = near; near = far; far = s; }
      if (near > t0) { t0 = near; axis = a; sign = da > 0 ? -1 : 1; }
      if (far < t1) t1 = far;
      if (t0 > t1) return null;
    }
    this.hitAxis = axis;
    this.hitSign = sign;
    return t0;
  }

  // ray against standing and settled pieces, whether or not they currently have colliders
  raycast(origin, dir, max) {
    const stamp = ++this.queryStamp;
    let ix = Math.floor(origin.x / CELL), iy = Math.floor(origin.y / CELL), iz = Math.floor(origin.z / CELL);
    const sx = dir.x > 0 ? 1 : -1, sy = dir.y > 0 ? 1 : -1, sz = dir.z > 0 ? 1 : -1;
    const ax = Math.abs(dir.x) || 1e-9, ay = Math.abs(dir.y) || 1e-9, az = Math.abs(dir.z) || 1e-9;
    let tx = (dir.x > 0 ? (ix + 1) * CELL - origin.x : origin.x - ix * CELL) / ax;
    let ty = (dir.y > 0 ? (iy + 1) * CELL - origin.y : origin.y - iy * CELL) / ay;
    let tz = (dir.z > 0 ? (iz + 1) * CELL - origin.z : origin.z - iz * CELL) / az;
    let best = max, hit = null, axis = -1, sign = 1, t = 0;
    while (t <= best) {
      const set = this.hash.get(this.cellKey(ix, iy, iz));
      if (set) {
        for (const p of set) {
          if (p.stamp === stamp) continue;
          p.stamp = stamp;
          const at = this.rayPiece(origin, dir, p, best);
          if (at !== null && at < best) { best = at; hit = p; axis = this.hitAxis; sign = this.hitSign; }
        }
      }
      if (tx < ty && tx < tz) { t = tx; tx += CELL / ax; ix += sx; } else if (ty < tz) { t = ty; ty += CELL / ay; iy += sy; } else { t = tz; tz += CELL / az; iz += sz; }
    }
    if (!hit) return null;
    const normal = new THREE.Vector3(-dir.x, -dir.y, -dir.z);
    if (axis >= 0) normal.set(0, 0, 0).setComponent(axis, sign).applyQuaternion(hit.quat);
    return {
      distance: best,
      point: { x: origin.x + dir.x * best, y: origin.y + dir.y * best, z: origin.z + dir.z * best },
      normal,
      piece: hit,
    };
  }

  addStatic(p) {
    p.state = STATIC;
    p.solid = true;
    this.hashInsert(p);
    this.cellAdd(p);
  }

  // ---------------------------------------------------------------- support
  link(s) {
    const list = [...s.pieces].sort((a, b) => a.pos.x - a.half.x - (b.pos.x - b.half.x));
    for (const p of list) p.neighbors = [];
    const m = 0.07;
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      const right = a.pos.x + a.half.x + m;
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        if (b.pos.x - b.half.x > right) break;
        const ox = a.half.x + b.half.x - Math.abs(a.pos.x - b.pos.x);
        const oy = a.half.y + b.half.y - Math.abs(a.pos.y - b.pos.y);
        const oz = a.half.z + b.half.z - Math.abs(a.pos.z - b.pos.z);
        if (ox < -m || oy < -m || oz < -m) continue;
        if ((ox > 0.04) + (oy > 0.04) + (oz > 0.04) < 2) continue;
        a.neighbors.push(b);
        b.neighbors.push(a);
      }
    }
  }

  anchored(p) {
    if (p.anchorTo) return p.anchorTo.state === STATIC;
    if (p.float) return true;
    const t = this.game.terrain;
    const hx = p.half.x * 0.8, hz = p.half.z * 0.8;
    const h = Math.max(
      t.height(p.pos.x, p.pos.z),
      t.height(p.pos.x - hx, p.pos.z - hz), t.height(p.pos.x + hx, p.pos.z + hz),
      t.height(p.pos.x - hx, p.pos.z + hz), t.height(p.pos.x + hx, p.pos.z - hz),
    );
    return p.minY <= h + (p.ground ? 0.8 : 0.32);
  }

  linkCost(a, b) {
    if (b.minY >= a.maxY - 0.2) return 0.001; // b rests on a
    if (b.maxY <= a.minY + 0.2) return (a.pos.y - b.pos.y) * 2.5; // b hangs below a
    return Math.hypot(b.pos.x - a.pos.x, b.pos.z - a.pos.z);
  }

  // shortest "unsupported distance" from the ground to every piece of a structure
  supportMap(s, unlimited = false) {
    const dist = new Map();
    const heap = [];
    const push = (d, p) => {
      heap.push([d, p]);
      let i = heap.length - 1;
      while (i > 0) {
        const up = (i - 1) >> 1;
        if (heap[up][0] <= heap[i][0]) break;
        [heap[up], heap[i]] = [heap[i], heap[up]];
        i = up;
      }
    };
    const pop = () => {
      const top = heap[0], last = heap.pop();
      if (heap.length) {
        heap[0] = last;
        let i = 0;
        for (;;) {
          const l = i * 2 + 1, r = l + 1;
          let m = i;
          if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
          if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
          if (m === i) break;
          [heap[m], heap[i]] = [heap[i], heap[m]];
          i = m;
        }
      }
      return top;
    };
    for (const p of s.pieces) {
      if (p.state === STATIC && this.anchored(p)) {
        dist.set(p, 0);
        push(0, p);
      }
    }
    while (heap.length) {
      const [d, a] = pop();
      if (d > dist.get(a)) continue;
      for (const b of a.neighbors) {
        if (b.state !== STATIC || b.struct !== s) continue;
        const nd = d + this.linkCost(a, b);
        if (!unlimited && nd > b.span) continue;
        const old = dist.get(b);
        if (old === undefined || nd < old) {
          dist.set(b, nd);
          push(nd, b);
        }
      }
    }
    return dist;
  }

  // make sure nothing collapses before the player touches it
  validate(s) {
    let dist = this.supportMap(s);
    if (dist.size === s.pieces.size) return;
    const all = this.supportMap(s, true);
    for (const p of s.pieces) {
      if (!all.has(p)) {
        this.unsupportedAtBuild++;
        p.ground = true;
        // tie a stray piece to its closest supported relative
        let best = null, bd = 1e9;
        for (const o of all.keys()) {
          const d = p.pos.distanceTo(o.pos);
          if (d < bd) { bd = d; best = o; }
        }
        if (best && bd < 2.5) {
          p.neighbors.push(best);
          best.neighbors.push(p);
          p.span = Math.max(p.span, 8);
          p.ground = false;
        }
      }
    }
    for (let pass = 0; pass < 6; pass++) {
      dist = this.supportMap(s);
      if (dist.size === s.pieces.size) break;
      const reach = this.supportMap(s, true);
      for (const p of s.pieces) if (!dist.has(p) && reach.has(p)) p.span = Math.max(p.span, reach.get(p) * 1.15 + 0.4);
    }
  }

  countUnsupported() {
    let n = 0;
    for (const s of this.structures) {
      const d = this.supportMap(s);
      for (const p of s.pieces) if (p.state === STATIC && !d.has(p)) n++;
    }
    return n;
  }

  markDirty(s, delay = 0.07) {
    if (!s) return;
    if (!this.dirty.has(s)) s.timer = delay;
    this.dirty.add(s);
  }

  // whatever lost its support comes down: tall sections topple whole, the rest crumbles
  solve(s) {
    const dist = this.supportMap(s);
    const loose = [];
    for (const p of s.pieces) if (p.state === STATIC && !dist.has(p)) loose.push(p);
    if (!loose.length) return;
    s.broken = true;
    s.damaged = true;
    const looseSet = new Set(loose);
    loose.sort((a, b) => a.pos.y - b.pos.y);
    const taken = new Set();
    const tree = s.type === 'tree';
    let low = loose[0].pos.y, high = low;
    for (const p of loose) high = Math.max(high, p.pos.y);
    const toppling = loose.length >= 26 && high - low > 4 && this.compounds.size < 50;
    let delay = 0;
    for (const start of loose) {
      if (taken.has(start)) continue;
      const max = tree ? 90 : toppling ? 70 + Math.floor(Math.random() * 50) : 5 + Math.floor(Math.random() * 16);
      const group = [start];
      taken.add(start);
      for (let i = 0; i < group.length && group.length < max; i++) {
        for (const n of group[i].neighbors) {
          if (group.length >= max) break;
          if (looseSet.has(n) && !taken.has(n)) {
            taken.add(n);
            group.push(n);
          }
        }
      }
      for (const p of group) p.state = PENDING;
      this.release_.push({ t: delay + Math.random() * 0.06, group, struct: s });
      delay += tree ? 0 : toppling && group.length > 24 ? 0.16 : 0.035;
    }
    if (toppling) {
      // a lingering cloud at the foot of a falling building
      const c = loose[0].pos;
      this.dusters.push({ pos: new THREE.Vector3(c.x, low, c.z), radius: 3 + Math.min(5, loose.length * 0.02), time: 2.6, color: MAT[loose[0].mat].dust });
      this.game.audio.play('crumble', { pos: c, volume: 1, rate: 0.6, reverb: 0.5, throttle: 0.4 });
      this.game.fx.shake(0.25, c);
    }
  }

  releaseGroup({ group, struct }) {
    const live = group.filter((p) => p.state === PENDING);
    if (!live.length) return;
    for (const p of live) this.removeStatic(p);
    const first = live[0];
    this.game.particles.dust(first.pos, MAT[first.mat].dust, 1.1 + live.length * 0.04, live.length > 24 ? 8 : 4);
    this.game.audio.play(MAT[first.mat].sound, { pos: first.pos, volume: 0.55, rate: rand(0.7, 1.05), throttle: 0.12 });
    const tree = struct.type === 'tree';
    if (live.length === 1) {
      this.makeBody(first, v1.set(rand(-0.4, 0.4), -0.5, rand(-0.4, 0.4)), v2.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)));
    } else {
      const lean = struct.blast;
      const big = live.length > 24;
      const vel = new THREE.Vector3(lean.x * (tree ? 1.4 : big ? 1.0 : 0.6), -0.3, lean.z * (tree ? 1.4 : big ? 1.0 : 0.6));
      const ang = new THREE.Vector3(lean.z, 0, -lean.x).multiplyScalar(tree ? 0.55 : big ? 0.42 : 0.25);
      ang.x += rand(-0.2, 0.2);
      ang.z += rand(-0.2, 0.2);
      this.makeCompound(live, vel, ang, struct.type);
    }
  }

  removeStatic(p) {
    this.dropCollider(p);
    this.hashRemove(p);
    this.cellRemove(p);
    this.mark(p);
    const s = p.struct;
    if (s) {
      s.pieces.delete(p);
      p.struct = null;
      this.markDirty(s);
    }
    p.state = DEAD;
    p.solid = false;
    if (p.holds) for (const held of p.holds) this.markDirty(held);
    p.anchorTo = null;
    this.wakeAbove(p);
  }

  wakeAbove(p) {
    const at = new THREE.Vector3(p.pos.x, p.maxY + 0.45, p.pos.z);
    const near = this.query(at, Math.max(p.half.x, p.half.z) + 0.25);
    for (const o of near) if (o.state === FROZEN) this.wake(o);
  }

  // ---------------------------------------------------------------- bodies
  // Over the body budget, debris is put to rest early. Nothing is ever deleted for it.
  trim() {
    let n = 0;
    for (const p of this.dynamic) {
      if (n >= 64) break;
      if (p.held > 0 || p.age < 1) continue;
      if (p.pv.lengthSq() < 12) { this.freeze(p); n++; }
    }
    if (n >= 24) return;
    for (const p of this.dynamic) {
      if (n >= 24) break;
      if (p.held > 0) continue;
      p.updateBounds();
      p.pos.y = this.game.terrain.height(p.pos.x, p.pos.z) + p.half.y * 0.8;
      this.freeze(p);
      n++;
    }
  }

  makeBody(p, vel, ang) {
    if (this.dynamic.size + this.compounds.size >= this.maxBodies) this.trim();
    this.touch(p.pos.x, p.pos.z, 6);
    const drag = p.mat === 'leaf' || p.mat === 'pine' || p.mat === 'cloth' ? 0.9 : 0.08;
    const body = this.takeBody(p.pos.x, p.pos.y, p.pos.z, p.quat, vel, ang, drag, 0.25);
    const small = p.volume < 0.07;
    p.collider = this.world.createCollider(this.colliderDesc(p, true).setCollisionGroups(small ? FRAG_GROUPS : DEBRIS_GROUPS), body);
    p.body = body;
    p.state = DYNAMIC;
    p.solid = false;
    p.age = 0;
    p.rest = 0;
    p.pv = p.pv || new THREE.Vector3();
    p.pv.copy(vel);
    this.dynamic.add(p);
    this.mark(p);
  }

  makeCompound(list, vel, ang, type) {
    const center = new THREE.Vector3();
    let w = 0;
    for (const p of list) {
      const m = p.volume * MAT[p.mat].density + 0.01;
      center.addScaledVector(p.pos, m);
      w += m;
    }
    center.divideScalar(w);
    let spread = 0;
    for (const p of list) spread = Math.max(spread, p.pos.distanceTo(center));
    this.touch(center.x, center.z, spread + 5);
    const body = this.takeBody(center.x, center.y, center.z, null, vel, ang, 0, 0.15);
    const c = { body, pieces: [], age: 0, rest: 0, type, pv: new THREE.Vector3().copy(vel), mass: w, held: 0, reach: spread + 3 };
    for (const p of list) {
      p.local = p.pos.clone().sub(center);
      p.localQuat = p.quat.clone();
      const desc = this.colliderDesc(p, true)
        .setTranslation(p.local.x, p.local.y, p.local.z)
        .setRotation(p.localQuat)
        .setCollisionGroups(DEBRIS_GROUPS);
      p.collider = this.world.createCollider(desc, body);
      p.comp = c;
      p.state = COMPOUND;
      p.solid = false;
      c.pieces.push(p);
    }
    this.compounds.add(c);
    return c;
  }

  leaveCompound(p) {
    const c = p.comp;
    if (!c) return;
    this.dropCollider(p);
    const i = c.pieces.indexOf(p);
    if (i >= 0) c.pieces.splice(i, 1);
    p.comp = null;
    p.state = DEAD;
    if (!c.pieces.length) {
      this.retireBody(c.body);
      this.compounds.delete(c);
    }
  }

  // velocity of each member of a compound at this instant
  memberVelocities(c, scatter) {
    const v = c.body.linvel(), w = c.body.angvel(), t = c.body.translation();
    const out = new Map();
    for (const p of c.pieces) {
      const rx = p.pos.x - t.x, ry = p.pos.y - t.y, rz = p.pos.z - t.z;
      out.set(p, new THREE.Vector3(
        v.x + w.y * rz - w.z * ry + rand(-scatter, scatter),
        v.y + w.z * rx - w.x * rz + rand(0, scatter),
        v.z + w.x * ry - w.y * rx + rand(-scatter, scatter),
      ));
    }
    return { out, spin: new THREE.Vector3(w.x, w.y, w.z) };
  }

  breakCompound(c, scatter = 0.6) {
    if (!this.compounds.has(c)) return;
    const { out, spin } = this.memberVelocities(c, scatter);
    for (const [p, vel] of out) {
      this.leaveCompound(p);
      this.makeBody(p, vel, v2.set(spin.x + rand(-2, 2), spin.y + rand(-2, 2), spin.z + rand(-2, 2)));
    }
  }

  // a big section first cracks into lumps, which break again where they land
  splitCompound(c) {
    if (!this.compounds.has(c)) return;
    const { out, spin } = this.memberVelocities(c, 1.2);
    const type = c.type;
    const members = new Set(out.keys());
    const groups_ = [];
    for (const start of out.keys()) {
      if (!members.has(start)) continue;
      const max = 4 + Math.floor(Math.random() * 9);
      const group = [start];
      members.delete(start);
      for (let i = 0; i < group.length && group.length < max; i++) {
        for (const n of group[i].neighbors || []) {
          if (group.length >= max) break;
          if (members.delete(n)) group.push(n);
        }
      }
      groups_.push(group);
    }
    for (const p of out.keys()) this.leaveCompound(p);
    for (const group of groups_) {
      const vel = out.get(group[0]);
      if (group.length < 3) for (const p of group) this.makeBody(p, out.get(p), v2.set(rand(-4, 4), rand(-4, 4), rand(-4, 4)));
      else this.makeCompound(group, vel, v2.set(spin.x + rand(-1.5, 1.5), spin.y + rand(-1.5, 1.5), spin.z + rand(-1.5, 1.5)), type);
    }
  }

  freeze(p) {
    if (p.state === DYNAMIC) {
      this.dynamic.delete(p);
      this.dropCollider(p);
      this.retireBody(p.body);
      p.body = null;
    } else if (p.state === COMPOUND) this.leaveCompound(p);
    p.state = FROZEN;
    p.updateBounds();
    p.solid = p.volume > 0.11;
    this.hashInsert(p);
    this.cellAdd(p);
    this.writeMatrix(p);
  }

  wake(p, vel, ang) {
    if (p.state !== FROZEN) return;
    this.dropCollider(p);
    this.hashRemove(p);
    this.cellRemove(p);
    p.state = DEAD;
    this.makeBody(p, vel || v1.set(0, 0, 0), ang || v2.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)));
  }

  // turn any piece into a free flying one
  detach(p, vel, ang) {
    const spin = ang || new THREE.Vector3(rand(-6, 6), rand(-6, 6), rand(-6, 6));
    switch (p.state) {
      case STATIC:
      case PENDING: {
        const s = p.struct;
        if (s) s.broken = true;
        this.removeStatic(p);
        this.makeBody(p, vel, spin);
        break;
      }
      case FROZEN: this.wake(p, vel, spin); break;
      case COMPOUND: this.leaveCompound(p); this.makeBody(p, vel, spin); break;
      case DYNAMIC: {
        p.body.setLinvel(vel, true);
        p.body.setAngvel(spin, true);
        p.pv.copy(vel);
        p.rest = 0;
        break;
      }
      default: break;
    }
  }

  // remove a piece with no side effects on its surroundings
  discard(p) {
    if (p.state === DYNAMIC) {
      this.dynamic.delete(p);
      this.dropCollider(p);
      this.retireBody(p.body);
      p.body = null;
    } else if (p.state === COMPOUND) this.leaveCompound(p);
    else if (p.state !== DEAD) {
      this.dropCollider(p);
      this.hashRemove(p);
      this.cellRemove(p);
    } else return;
    p.state = DEAD;
    p.struct?.pieces.delete(p);
    p.struct = null;
    this.burning.delete(p);
    if (p.fragment) this.fragments--;
    p.batch.release(p.slot);
  }

  destroy(p) {
    if (p.state === DEAD) return;
    if (p.state === STATIC || p.state === PENDING) {
      if (p.struct) p.struct.broken = true;
      this.removeStatic(p);
      p.state = FROZEN; // let discard() release the slot
      this.discard(p);
    } else {
      this.mark(p);
      this.discard(p);
    }
  }

  // ---------------------------------------------------------------- breaking
  fracture(p, vel, spread = 2) {
    if (p.state === DEAD) return;
    const info = MAT[p.mat];
    const P = this.game.particles;
    const size = p.size;
    const vol = p.volume;
    const shatters = info.frag === 'leaves' || info.frag === 'glass' || vol <= 0.04;
    const canSplit = !shatters && p.gen < 2 && this.fragments < this.maxDebris && this.splitBudget > 0;
    this.mark(p);
    if (!shatters && !canSplit) {
      // already small rubble (or there is plenty lying about): it stays whole and is flung
      p.hp = info.hp * 0.45;
      if (p.state === DYNAMIC) {
        if (vel) { p.body.setLinvel(vel, true); p.pv.copy(vel); }
      } else {
        P.dust(p.pos, info.dust, 0.6, 1);
        this.detach(p, vel || new THREE.Vector3(rand(-2, 2), rand(0, 2), rand(-2, 2)));
      }
      return;
    }
    this.destroyed++;
    const pos = p.pos.clone(), quat = p.quat.clone();
    const color = p.color.clone();
    const { mat, gen, heat, frost, char } = p;
    const burning = this.burning.has(p);
    this.destroy(p);

    if (info.frag === 'leaves') {
      P.leaves(pos, color, Math.min(18, 6 + vol * 4), vel, size.x * 0.4);
    } else if (info.frag === 'glass') {
      P.sparks(pos, 0xffe2a0, 10, 6, 0.09);
      P.chips(pos, color, 8, 4, 0.09, vel);
    } else {
      P.chips(pos, color, Math.min(7, 2 + Math.floor(vol * 5)), 4.5, 0.1, vel);
      P.dust(pos, info.dust, 0.55 + Math.min(1.4, vol * 0.7), vol > 0.3 ? 3 : 1);
    }
    this.game.audio.play(info.sound, { pos, volume: 0.5, rate: rand(0.85, 1.3), throttle: 0.08 });
    if (shatters) return;
    this.splitBudget--;

    const axes = [0, 1, 2].sort((a, b) => size.getComponent(b) - size.getComponent(a));
    const [a0, a1] = axes;
    const long = size.getComponent(a0), mid = size.getComponent(a1);
    const n0 = long > mid * 2.4 && long > 1.2 ? 3 : 2;
    const n1 = mid > 0.45 && vol > 0.22 && this.dynamic.size < this.maxBodies * 0.7 && this.fragments < this.maxDebris * 0.6 ? 2 : 1;
    const geom = info.frag === 'chunk' ? 'chunk' : mat === 'trunk' ? 'cylinder' : 'splinter';
    for (let i = 0; i < n0; i++) {
      for (let j = 0; j < n1; j++) {
        const d = size.clone();
        d.setComponent(a0, (long / n0) * rand(0.72, 0.98));
        d.setComponent(a1, (mid / n1) * rand(0.72, 0.98));
        const off = new THREE.Vector3();
        off.setComponent(a0, ((i + 0.5) / n0 - 0.5) * long);
        off.setComponent(a1, ((j + 0.5) / n1 - 0.5) * mid);
        off.applyQuaternion(quat);
        const q = quat.clone().multiply(q1.setFromAxisAngle(v1.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize(), rand(-0.25, 0.25)));
        if (geom === 'cylinder') { d.x = size.x * rand(0.8, 0.98); d.z = size.z * rand(0.8, 0.98); d.y = size.y / n0 / (j + 1); }
        col.copy(color).multiplyScalar(rand(0.85, 1.12));
        const f = this.create(mat, geom, pos.clone().add(off), q, d, col);
        f.gen = gen + 1;
        f.fragment = true;
        this.fragments++;
        f.hp = info.hp * 0.5;
        f.heat = heat; f.frost = frost; f.char = char;
        this.writeFx(f);
        const fv = (vel ? vel.clone() : new THREE.Vector3()).multiplyScalar(rand(0.7, 1.2));
        off.normalize();
        fv.addScaledVector(off, rand(0.4, 1) * spread);
        fv.y += rand(0, spread * 0.6);
        this.makeBody(f, fv, v2.set(rand(-8, 8), rand(-8, 8), rand(-8, 8)));
        if (burning && Math.random() < 0.5) this.ignite(f);
      }
    }
  }

  damage(p, amount, vel) {
    if (p.state === DEAD) return false;
    p.hp -= amount * (1 + p.frost * 1.3 + p.char * 0.8);
    this.mark(p);
    if (p.hp <= 0) {
      this.fracture(p, vel);
      return true;
    }
    return false;
  }

  // one piece caught by a blast; returns what happened to it
  strike(p, c, radius, reach, power, o, counts) {
    const d = p.distanceTo(c);
    const k = clamp(1 - d / reach, 0, 1);
    const dir = v1.copy(p.pos).sub(c);
    if (o.direction) dir.addScaledVector(o.direction, radius * 0.6);
    dir.y += radius * o.up * 0.5;
    dir.normalize();
    const speed = (5 + 15 * k) * Math.sqrt(power) * o.push * (p.mat === 'stone' ? 0.8 : 1);
    const vel = dir.clone().multiplyScalar(speed * rand(0.75, 1.2));
    const dmg = power * 190 * Math.pow(k, 1.6);
    if (p.struct) p.struct.blast.set(p.pos.x - c.x, 0, p.pos.z - c.z).normalize();
    this.mark(p);
    if (o.frost) { p.frost = Math.min(1, p.frost + o.frost * (0.4 + k)); this.writeFx(p); this.extinguish(p); }
    if (o.fire && Math.random() < o.fire * (0.25 + k)) this.ignite(p);
    if (d > radius) return;
    const eff = dmg * (1 + p.frost * 1.3 + p.char * 0.8);
    if (eff >= p.hp && counts.broken < o.maxBreak) {
      counts.broken++;
      this.fracture(p, vel, 3 * Math.sqrt(power));
    } else if (d < radius * 0.82 && counts.thrown < o.maxThrow && eff > p.hp * 0.22) {
      counts.thrown++;
      p.hp -= eff * 0.5;
      this.detach(p, vel);
    } else {
      p.hp -= eff * 0.5;
    }
  }

  shove(c, radius, power, o, from = 0) {
    const dir = v1;
    const vel = new THREE.Vector3();
    for (const p of this.dynamic) {
      const d = p.pos.distanceTo(c);
      if (d > radius * 1.7 || d < from) continue;
      const k = 1 - d / (radius * 1.7);
      dir.copy(p.pos).sub(c);
      dir.y += radius * o.up * 0.5;
      dir.normalize();
      const v = p.body.linvel();
      const s = (3 + 14 * k) * Math.sqrt(power) * o.push * (p.mat === 'leaf' || p.mat === 'cloth' ? 1.3 : 1);
      if (p.age > 0.05) {
        vel.set(v.x + dir.x * s, v.y + dir.y * s, v.z + dir.z * s);
        const len = vel.length();
        if (len > 40) vel.multiplyScalar(40 / len);
        p.body.setLinvel(vel, true);
        p.pv.copy(vel);
        p.rest = 0;
      }
      if (o.fire && Math.random() < o.fire * 0.3 * k) this.ignite(p);
    }
    // settled rubble is picked up again by a strong enough blast
    if (power > 0.8) {
      let woken = 0;
      for (const p of this.query(c, radius)) {
        if (p.state !== FROZEN || woken >= 90 || this.dynamic.size > this.maxBodies * 0.8) continue;
        dir.copy(p.pos).sub(c);
        dir.y += radius * 0.4;
        this.wake(p, dir.clone().normalize().multiplyScalar(rand(4, 11) * Math.sqrt(power)));
        woken++;
      }
    }
  }

  options(o) {
    return { fire: 0, frost: 0, up: 0.45, maxBreak: 130, maxThrow: 220, push: 1, direction: null, ...o };
  }

  /**
   * Radial blast. `power` 1 is a fireball; pieces close in are shattered, the rest of the
   * radius is torn loose and thrown, and anything further out is only shoved.
   */
  explode(center, radius, power, opts = {}) {
    const o = this.options(opts);
    const reach = radius * 1.25;
    const c = new THREE.Vector3(center.x, center.y, center.z);
    this.touch(c.x, c.z, reach + 14);
    for (const comp of [...this.compounds]) {
      if (comp.pieces.some((p) => p.distanceTo(c) < radius)) this.breakCompound(comp, 1);
    }
    this.shove(c, radius, power, o);
    const list = this.query(c, reach);
    list.sort((a, b) => a.distanceTo(c) - b.distanceTo(c));
    const counts = { broken: 0, thrown: 0 };
    for (const p of list) if (p.state !== DEAD) this.strike(p, c, radius, reach, power, o, counts);
    return counts.broken + counts.thrown;
  }

  // a blast whose front travels outwards, breaking things as it reaches them
  shockwave(center, radius, power, speed = 45, opts = {}) {
    const c = new THREE.Vector3(center.x, center.y, center.z);
    this.touch(c.x, c.z, radius + 14);
    const list = this.query(c, radius).map((p) => [p.distanceTo(c), p]).sort((a, b) => a[0] - b[0]);
    this.waves.push({ c, radius, power, speed, o: this.options(opts), list, i: 0, r: 0, counts: { broken: 0, thrown: 0 } });
  }

  updateWaves(dt) {
    for (let w = this.waves.length - 1; w >= 0; w--) {
      const wave = this.waves[w];
      wave.r += wave.speed * dt;
      let done = 0;
      while (wave.i < wave.list.length && wave.list[wave.i][0] <= wave.r && done < 260) {
        const p = wave.list[wave.i++][1];
        if (p.state === DEAD) continue;
        // the front weakens with distance, but more gently than a point blast
        this.strike(p, wave.c, wave.radius, wave.radius * 1.5, wave.power, wave.o, wave.counts);
        done++;
      }
      if (wave.i >= wave.list.length || wave.r > wave.radius) this.waves.splice(w, 1);
    }
  }

  // damage everything touching a capsule (used by the beam)
  damageSegment(a, b, radius, amount, push, budget = 40) {
    const seg = new THREE.Vector3().copy(b).sub(a);
    const len = seg.length();
    if (len < 0.01) return;
    const dir = seg.clone().divideScalar(len);
    const step = Math.max(0.6, radius * 0.9);
    const seen = new Set();
    const probe = new THREE.Vector3();
    let hits = 0;
    for (let t = 0; t <= len && hits < budget; t += step) {
      probe.copy(a).addScaledVector(dir, t);
      for (const p of this.query(probe, radius)) {
        if (seen.has(p) || hits >= budget) continue;
        seen.add(p);
        hits++;
        this.touch(p.pos.x, p.pos.z, 8);
        if (p.struct) p.struct.blast.set(dir.x, 0, dir.z).normalize();
        const vel = dir.clone().multiplyScalar(push * rand(0.5, 1.2));
        vel.x += rand(-3, 3); vel.y += rand(0, 4); vel.z += rand(-3, 3);
        if (MAT[p.mat].flammable && Math.random() < 0.25) this.ignite(p);
        p.heat = Math.min(1, p.heat + 0.35);
        this.writeFx(p);
        p.hot = 2;
        this.burning.add(p);
        this.damage(p, amount, vel);
      }
      for (const p of this.dynamic) {
        if (p.age > 0.2 && p.pos.distanceToSquared(probe) < radius * radius) {
          this.damage(p, amount * 0.5, dir.clone().multiplyScalar(push * 0.6));
          break;
        }
      }
      for (const c of this.compounds) {
        const t0 = c.body.translation();
        if (Math.hypot(t0.x - probe.x, t0.y - probe.y, t0.z - probe.z) > c.reach + radius) continue;
        if (c.pieces.some((p) => p.distanceTo(probe) < radius * 0.7)) { this.breakCompound(c, 2); break; }
      }
    }
  }

  // tear up to `count` standing pieces loose (black hole, tornado)
  rip(center, radius, count, velocity, maxVolume = 8) {
    this.touch(center.x, center.z, radius + 8);
    const list = this.query(center, radius).filter((p) => (p.state === STATIC || p.state === FROZEN) && p.volume < maxVolume);
    if (!list.length) return 0;
    list.sort((a, b) => a.distanceTo(center) - b.distanceTo(center));
    let n = 0;
    while (n < count && list.length) {
      const i = Math.floor(Math.pow(Math.random(), 2) * list.length);
      const p = list.splice(i, 1)[0];
      if (p.state === DEAD) continue;
      if (p.struct) p.struct.blast.set(center.x - p.pos.x, 0, center.z - p.pos.z).normalize();
      this.detach(p, velocity(p));
      n++;
    }
    for (const c of [...this.compounds]) {
      if (c.pieces.some((p) => p.distanceTo(center) < radius)) this.breakCompound(c, 0.5);
    }
    return n;
  }

  // ---------------------------------------------------------------- fire & frost
  ignite(p) {
    if (p.state === DEAD || !MAT[p.mat].flammable || p.char > 0.95 || p.frost > 0.5 || this.burning.size > 460) return;
    if (p.damp && p.damp > (this.game.fire?.time ?? 0)) return;
    if (p.burn > 0) return;
    p.burn = 0.01;
    p.hot = 0;
    this.burning.add(p);
    this.mark(p);
  }

  extinguish(p) {
    if (p.burn > 0) {
      p.burn = 0;
      p.heat = 0;
      this.burning.delete(p);
      this.writeFx(p);
    }
  }

  // ---------------------------------------------------------------- per frame
  addSpinner(s, spin) {
    const pivot = new THREE.Vector3(...spin.pivot);
    const axis = new THREE.Vector3(...spin.axis).normalize();
    this.spinners.push({
      s, pivot, axis, speed: spin.speed, angle: 0,
      items: [...s.pieces].map((p) => ({ p, off: p.pos.clone().sub(pivot), quat: p.quat.clone() })),
    });
  }

  updateSpinners(dt) {
    for (let i = this.spinners.length - 1; i >= 0; i--) {
      const sp = this.spinners[i];
      if (sp.s.broken || sp.items.some((it) => it.p.state !== STATIC)) {
        // damaged sails seize where they are; re-index them at their current pose
        for (const { p } of sp.items) {
          if (p.state === STATIC) { this.hashRemove(p); p.updateBounds(); this.hashInsert(p); }
        }
        sp.s.damaged = true;
        this.spinners.splice(i, 1);
        continue;
      }
      sp.angle += sp.speed * dt;
      q1.setFromAxisAngle(sp.axis, sp.angle);
      for (const { p, off, quat } of sp.items) {
        p.pos.copy(off).applyQuaternion(q1).add(sp.pivot);
        p.quat.copy(q1).multiply(quat);
        if (p.collider) {
          p.collider.setTranslation(p.pos);
          p.collider.setRotation(p.quat);
        }
        this.writeMatrix(p);
      }
      sp.tick = (sp.tick || 0) + dt;
      if (sp.tick > 0.25) {
        sp.tick = 0;
        for (const { p } of sp.items) { this.hashRemove(p); p.updateBounds(); this.hashInsert(p); }
      }
    }
  }

  // read a body after the step; returns the speed change not explained by gravity
  motion(obj, dt) {
    const v = obj.body.linvel();
    const dx = v.x - obj.pv.x, dy = v.y - obj.pv.y + 15 * dt * obj.body.gravityScale(), dz = v.z - obj.pv.z;
    obj.pv.set(v.x, v.y, v.z);
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  }

  buoyancy(obj, y, x, z, dt, light) {
    if (y > WATER_Y || !inRiver(x, z)) return;
    const v = obj.body.linvel();
    if (!obj.wet) {
      obj.wet = true;
      const speed = Math.abs(v.y);
      if (speed > 1.5) {
        this.game.particles.splash(v1.set(x, WATER_Y, z), Math.min(2.2, 0.4 + speed * 0.1));
        this.game.water?.ripple(x, z);
        this.game.audio.play('splash', { pos: v1, volume: 0.5, rate: rand(0.8, 1.3), throttle: 0.09 });
      }
    }
    const drag = Math.exp(-2.4 * dt);
    const lift = light ? Math.min(1.2, WATER_Y - y + 0.15) * 34 * dt : 9 * dt;
    obj.body.setLinvel({ x: v.x * drag + (light ? 0.9 * dt : 0), y: v.y * drag + lift, z: v.z * drag }, true);
    if (light) obj.rest = 0;
  }

  sync(dt) {
    const terrain = this.game.terrain;
    const edge = HALF + 6;
    let impacts = 0, hits = 0;
    const refresh = ++this.frame % 4 === 0;
    for (const c of [...this.compounds]) {
      if (!this.compounds.has(c)) continue;
      const body = c.body;
      c.age += dt;
      const sleeping = body.isSleeping();
      const t = body.translation(), q = body.rotation();
      q1.set(q.x, q.y, q.z, q.w);
      for (const p of c.pieces) {
        p.pos.copy(p.local).applyQuaternion(q1);
        p.pos.x += t.x; p.pos.y += t.y; p.pos.z += t.z;
        p.quat.copy(q1).multiply(p.localQuat);
        p.updateBounds();
        this.writeMatrix(p);
      }
      if (refresh) this.touch(t.x, t.z, c.reach);
      const dv = this.motion(c, dt);
      const speed = c.pv.length();
      if (dv > 4.2 && c.age > 0.12 && impacts < 4 && c.held <= 0) {
        impacts++;
        this.crash(c, dv);
        continue;
      }
      this.buoyancy(c, t.y, t.x, t.z, dt, c.type === 'tree');
      if (t.y < terrain.height(t.x, t.z) - 2.5) {
        body.setTranslation({ x: t.x, y: terrain.height(t.x, t.z) + 1.5, z: t.z }, true);
        body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      }
      if (c.held > 0) { c.held -= dt; if (c.held <= 0) body.setGravityScale(1, true); continue; }
      c.rest = speed < 0.3 ? c.rest + dt : 0;
      if (sleeping || c.rest > 1.4 || c.age > 14) for (const p of [...c.pieces]) this.freeze(p);
    }

    for (const p of [...this.dynamic]) {
      if (p.state !== DYNAMIC) continue;
      const body = p.body;
      p.age += dt;
      const sleeping = body.isSleeping();
      if (!sleeping) {
        const t = body.translation(), q = body.rotation();
        p.pos.set(t.x, t.y, t.z);
        p.quat.set(q.x, q.y, q.z, q.w);
        this.writeMatrix(p);
        if (refresh) this.touch(p.pos.x + p.pv.x * 0.2, p.pos.z + p.pv.z * 0.2, 5);
      }
      if (p.held > 0) {
        p.held -= dt;
        p.pv.copy(body.linvel());
        if (p.held <= 0) body.setGravityScale(1, true);
        continue;
      }
      if (sleeping) { this.freeze(p); continue; }
      const speed = p.pv.length();
      const dv = this.motion(p, dt);
      if (dv > 6 && p.age > 0.1) {
        // secondary impact: heavy, fast debris damages whatever it strikes
        if (dv > 8 && speed > 9 && p.volume > 0.12 && hits < 6) {
          hits++;
          p.updateBounds();
          const near = this.query(p.pos, Math.max(p.half.x, p.half.y, p.half.z) + 0.4);
          let k = 0;
          for (const o of near) {
            if (o.state !== STATIC || k++ > 2) continue;
            this.damage(o, Math.min(90, dv * p.volume * MAT[p.mat].density * 9), new THREE.Vector3(p.pv.x * 0.4, 2, p.pv.z * 0.4));
          }
          if (k) this.game.particles.dust(p.pos, MAT[p.mat].dust, 1, 3);
        }
        if (dv > 9 && Math.random() < 0.45 && impacts < 8) {
          impacts++;
          p.updateBounds();
          this.fracture(p, p.pv.clone().multiplyScalar(0.6), 2);
          if (p.state !== DYNAMIC) continue;
        }
        if (p.volume > 0.12) {
          this.game.particles.dust(p.pos, MAT[p.mat].dust, 0.6, 2);
          this.game.audio.play('thud', { pos: p.pos, volume: Math.min(0.7, p.volume), rate: rand(0.8, 1.4), throttle: 0.08 });
        }
      }
      const wasWet = p.wet;
      this.buoyancy(p, p.pos.y, p.pos.x, p.pos.z, dt, MAT[p.mat].density < 1);
      if (wasWet && this.burning.has(p)) this.extinguish(p);
      const ground = terrain.height(p.pos.x, p.pos.z);
      if (p.pos.y < ground - 1.2) {
        body.setTranslation({ x: p.pos.x, y: ground + 0.6, z: p.pos.z }, true);
        body.setLinvel({ x: 0, y: 0, z: 0 }, true);
        p.pv.set(0, 0, 0);
      }
      if (Math.abs(p.pos.x) > edge || Math.abs(p.pos.z) > edge) { this.destroy(p); continue; }
      p.rest = p.pv.lengthSq() < 0.09 ? p.rest + dt : 0;
      if (p.rest > 1 || p.age > 16) this.freeze(p);
    }
  }

  // a falling chunk hits something: it breaks up, damages what it lands on and dents the ground
  crash(c, dv) {
    const low = c.pieces.reduce((a, b) => (a.pos.y < b.pos.y ? a : b));
    const at = low.pos.clone();
    const info = MAT[low.mat];
    const n = c.pieces.length;
    const game = this.game;
    game.particles.dust(at, info.dust, 1.4 + Math.min(2.8, n * 0.08), 6 + Math.min(8, n >> 3));
    game.audio.play('crumble', { pos: at, volume: Math.min(1, 0.45 + n * 0.03), rate: rand(0.7, 1), throttle: 0.15 });
    game.fx.shake(Math.min(0.45, n * 0.012), at);
    const ground = game.terrain.height(at.x, at.z);
    const heavy = c.mass > 9 && at.y - ground < 2;
    if (heavy) {
      const r = Math.min(7, 2 + c.mass * 0.07);
      const floor = new THREE.Vector3(at.x, ground + 0.15, at.z);
      game.particles.groundRing(floor, r, info.dust, Math.min(34, 10 + (c.mass >> 1)), (x, z) => game.terrain.height(x, z));
      game.audio.play('thud', { pos: at, volume: 1, rate: 0.55, reverb: 0.4, throttle: 0.2 });
      game.vegetation?.wave(floor, r * 2.4, Math.min(1.2, c.mass * 0.03));
      if (c.mass > 22 && c.type !== 'tree') {
        game.terrain.crater(at.x, at.z, Math.min(2.8, 0.9 + c.mass * 0.018), Math.min(0.45, c.mass * 0.005), { scorch: 0, heat: false, cracks: false });
        game.fx.shockwave(floor, r * 1.5, { strength: 0.25, duration: 0.45, color: 0xd8c0c8, ground: true, screen: false });
      }
    }
    const victims = this.query(at, 1.2 + Math.min(2, n * 0.03)).filter((p) => p.state === STATIC);
    let k = 0;
    for (const v of victims) {
      if (k++ > 6 + (n >> 3)) break;
      this.damage(v, dv * Math.min(12, 2 + c.mass * 0.4), new THREE.Vector3(rand(-2, 2), -2, rand(-2, 2)));
    }
    if (!this.compounds.has(c)) return;
    if (c.type === 'tree' && dv < 10) {
      c.age = 0;
      return;
    }
    if (c.pieces.length > 14) this.splitCompound(c);
    else this.breakCompound(c, 1.2);
  }

  updateDusters(dt) {
    for (let i = this.dusters.length - 1; i >= 0; i--) {
      const d = this.dusters[i];
      d.time -= dt;
      if (d.time <= 0) { this.dusters.splice(i, 1); continue; }
      d.tick = (d.tick || 0) - dt;
      if (d.tick > 0) continue;
      d.tick = 0.12;
      const a = rand(0, Math.PI * 2), r = rand(0.3, 1) * d.radius;
      v1.set(d.pos.x + Math.cos(a) * r, 0, d.pos.z + Math.sin(a) * r);
      v1.y = this.game.terrain.height(v1.x, v1.z) + 0.5;
      this.game.particles.dust(v1, d.color, rand(1.4, 2.4), 2);
    }
  }

  update(dt) {
    this.clock += dt;
    this.splitBudget = 70;
    for (let i = this.release_.length - 1; i >= 0; i--) {
      const r = this.release_[i];
      r.t -= dt;
      if (r.t <= 0) {
        this.release_.splice(i, 1);
        this.releaseGroup(r);
      }
    }
    let solved = 0;
    for (const s of this.dirty) {
      s.timer -= dt;
      if (s.timer > 0) continue;
      this.dirty.delete(s);
      this.solve(s);
      if (++solved >= 4) break;
    }
    this.updateWaves(dt);
    this.updateSpinners(dt);
    this.updateDusters(dt);
    this.stream(dt);
  }

  // terrain moved under these structures
  disturb(center, radius) {
    this.touch(center.x, center.z, radius + 4);
    const near = this.query(center, radius + 1);
    for (const p of near) {
      if (p.state === STATIC && p.struct) this.markDirty(p.struct);
      else if (p.state === FROZEN) this.wake(p);
    }
  }

  get activeCount() { return this.dynamic.size + this.compounds.size; }

  // put the world back: only what changed is rebuilt
  restore() {
    this.release_.length = 0;
    this.dirty.clear();
    this.dusters.length = 0;
    this.waves.length = 0;
    for (const [key, b] of this.batches) {
      if (!key.startsWith('d|')) continue;
      for (let i = 0; i < b.mesh.count; i++) if (b.slots[i]) this.discard(b.slots[i]);
      b.clear();
    }
    const redo = new Set(this.structures.filter((s) => s.def && s.damaged));
    for (const s of redo) for (const p of s.originals) if (p.holds) for (const held of p.holds) redo.add(held);
    for (const s of redo) for (const p of s.originals) this.discard(p);
    for (const s of redo) {
      s.pieces.clear();
      s.originals.length = 0;
      s.broken = false;
    }
    this.spinners = this.spinners.filter((sp) => !redo.has(sp.s));
    for (const s of [...redo].sort((a, b) => a.index - b.index)) this.raise(s);
    this.structures = this.structures.filter((s) => s.def);
    this.burning.clear();
    this.fragments = 0;
    return redo.size;
  }
}
