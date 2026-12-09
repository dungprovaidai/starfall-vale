// Fire that lives in the world. It creeps through grass on a 2 m grid, climbs trees and timber
// block by block, leans and jumps with the wind, and goes out only when it runs out of fuel or
// meets water. All flames are one instanced draw call; wet ground shows as puddles.
import * as THREE from 'three';
import { shared } from '../render/materials.js';
import { NOISE } from '../render/glsl.js';
import { P } from '../fx/particles.js';
import { MAT, DEAD, STATIC, PENDING } from './pieces.js';
import { HALF, WATER_Y, pathDistance, inWheat, inClearing } from './layout.js';
import { rand, noise2, smooth, clamp, TAU } from '../core/utils.js';

export const CELL = 2;
export const GRID = Math.ceil((HALF * 2) / CELL);
export const cellIndex = (x, z) => clamp(Math.floor((z + HALF) / CELL), 0, GRID - 1) * GRID + clamp(Math.floor((x + HALF) / CELL), 0, GRID - 1);

const MAX_CELLS = 620;
const FALLING = 70; // fire stops shedding rigid timber while this much is already in motion
const STEP = 0.1;
const SPREAD = 0.27; // chance per second of lighting each neighbouring cell in still air
const NEAR = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];
const hash = (k, s) => { const v = Math.sin(k * 12.9898 + s * 78.233) * 43758.5453; return v - Math.floor(v); };
const tmp = new THREE.Vector3(), vel = new THREE.Vector3(), mat = new THREE.Matrix4(), quat = new THREE.Quaternion(), scl = new THREE.Vector3();
const up = new THREE.Vector3(0, 1, 0), normal = new THREE.Vector3();

class Flames {
  constructor(scene, capacity) {
    const base = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = base.index;
    geo.setAttribute('position', base.attributes.position);
    this.base = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    this.size = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 2), 2);
    this.base.setUsage(THREE.DynamicDrawUsage);
    this.size.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aBase', this.base);
    geo.setAttribute('aSize', this.size);
    geo.instanceCount = 0;
    const material = new THREE.ShaderMaterial({
      uniforms: { uTime: shared.uTime, uWind: shared.uWind },
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        attribute vec4 aBase; attribute vec2 aSize;
        uniform float uTime; uniform vec3 uWind;
        varying vec2 vUv; varying float vSeed;
        void main(){
          vSeed = aBase.w;
          vUv = position.xy;
          vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
          float flick = 0.92 + 0.28*sin(uTime*(5.0 + fract(vSeed*13.0)*5.0) + vSeed*43.0)*sin(uTime*3.1 + vSeed*17.0) + 0.14*sin(uTime*17.0 + vSeed*91.0);
          vec3 p = aBase.xyz + right*position.x*aSize.x + vec3(0.0, position.y*aSize.y*flick, 0.0);
          float h = position.y*position.y;
          p.xz += uWind.xy*uWind.z*h*aSize.y*0.38 + vec2(sin(uTime*5.1 + vSeed*17.0), cos(uTime*4.3 + vSeed*29.0))*h*0.14;
          gl_Position = projectionMatrix*viewMatrix*vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uTime; varying vec2 vUv; varying float vSeed;
        ${NOISE}
        void main(){
          vec2 uv = vUv;
          float n = vnoise(vec3(uv.x*5.0 + vSeed*17.0, uv.y*3.0 - uTime*3.2, vSeed*7.0 + uTime*0.4));
          float n2 = vnoise(vec3(uv.x*11.0 - vSeed*5.0, uv.y*6.5 - uTime*6.0, vSeed*3.0));
          float sway = (vnoise(vec3(uv.y*2.6 - uTime*2.7, vSeed*23.0, 1.0)) - 0.5)*0.42*uv.y;
          float d = length(vec2((uv.x + sway)*2.35*(1.0 + uv.y*1.5), (uv.y - 0.26)*1.4)) + (n - 0.5)*1.45*(uv.y + 0.12) + (n2 - 0.5)*0.65*uv.y;
          float body = smoothstep(0.9, 0.82, d);
          if (body < 0.01) discard;
          float mid = smoothstep(0.6, 0.53, d + uv.y*0.2);
          float core = smoothstep(0.32, 0.26, d + uv.y*0.45);
          vec3 col = mix(vec3(0.62, 0.045, 0.035), vec3(1.5, 0.3, 0.015), mid);
          col = mix(col, vec3(1.9, 1.05, 0.2), core);
          col *= 0.78 + 0.34*fract(vSeed*7.31);
          float a = body*mix(0.62, 0.92, mid)*smoothstep(0.0, 0.2, uv.y)*(1.0 - smoothstep(0.82, 1.0, uv.y));
          gl_FragColor = vec4(col, a);
        }`,
    });
    this.mesh = new THREE.Mesh(geo, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 12;
    scene.add(this.mesh);
    this.capacity = capacity;
    this.n = 0;
  }

  push(x, y, z, seed, w, h) {
    if (this.n >= this.capacity) return;
    const i = this.n++;
    const b = this.base.array, s = this.size.array;
    b[i * 4] = x; b[i * 4 + 1] = y; b[i * 4 + 2] = z; b[i * 4 + 3] = seed;
    s[i * 2] = w; s[i * 2 + 1] = h;
  }

  commit() {
    this.mesh.geometry.instanceCount = this.n;
    this.mesh.visible = this.n > 0;
    if (!this.n) return;
    for (const [a, size] of [[this.base, 4], [this.size, 2]]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.n * size);
      a.needsUpdate = true;
    }
  }
}

// water lying on the ground: left by melted ice and drenching, and it carries lightning
class Puddles {
  constructor(scene, capacity = 160) {
    const geo = new THREE.CircleGeometry(1, 22).rotateX(-Math.PI / 2);
    this.state = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3); // born, dries, struck
    geo.setAttribute('aState', this.state);
    const material = new THREE.ShaderMaterial({
      uniforms: { uTime: shared.uTime },
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      vertexShader: /* glsl */ `
        attribute vec3 aState; varying vec3 vW; varying vec2 vUv; varying vec3 vState;
        void main(){
          vUv = position.xz; vState = aState;
          vec4 w = modelMatrix*instanceMatrix*vec4(position, 1.0);
          vW = w.xyz;
          gl_Position = projectionMatrix*viewMatrix*w;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uTime; varying vec3 vW; varying vec2 vUv; varying vec3 vState;
        ${NOISE}
        void main(){
          float edge = length(vUv) + (vnoise(vW*1.6) - 0.5)*0.7;
          float a = smoothstep(0.95, 0.72, edge)*smoothstep(0.0, 1.0, uTime - vState.x)*(1.0 - smoothstep(vState.y - 4.0, vState.y, uTime));
          if (a < 0.01) discard;
          vec3 view = normalize(cameraPosition - vW);
          float fres = pow(1.0 - clamp(view.y, 0.0, 1.0), 2.0);
          vec3 col = mix(vec3(0.05, 0.16, 0.34), vec3(0.62, 0.55, 0.85), fres);
          col += vec3(0.7, 0.85, 1.1)*smoothstep(0.05, 0.0, abs(vnoise(vec3(vW.xz*2.1, uTime*0.7)) - 0.5))*0.35;
          float zap = max(0.0, 1.0 - (uTime - vState.z)*0.8)*step(0.001, vState.z);
          if (zap > 0.0) {
            float arc = smoothstep(0.07, 0.0, abs(vnoise(vec3(vW.xz*3.2, floor(uTime*18.0))) - 0.5));
            col += vec3(1.2, 1.9, 4.0)*arc*zap + vec3(0.1, 0.2, 0.6)*zap;
          }
          gl_FragColor = vec4(col, a*0.8);
        }`,
    });
    this.mesh = new THREE.InstancedMesh(geo, material, capacity);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    scene.add(this.mesh);
    this.list = [];
    this.capacity = capacity;
    this.next = 0;
  }

  add(terrain, x, z, r, seconds) {
    const t = shared.uTime.value;
    // a second soaking of the same spot just keeps it wet longer
    const near = this.list.find((p) => p && Math.hypot(p.x - x, p.z - z) < r * 0.7 && p.dries > t);
    if (near) {
      near.dries = Math.max(near.dries, t + seconds);
      this.state.setY(near.i, near.dries);
      this.state.needsUpdate = true;
      return;
    }
    const i = this.next;
    this.next = (this.next + 1) % this.capacity;
    this.list[i] = { i, x, z, r, dries: t + seconds };
    terrain.normal(x, z, normal);
    quat.setFromUnitVectors(up, normal);
    mat.compose(tmp.set(x, terrain.height(x, z) + 0.07, z), quat, scl.set(r, 1, r));
    this.mesh.setMatrixAt(i, mat);
    this.mesh.count = Math.max(this.mesh.count, i + 1);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.state.setXYZ(i, t, t + seconds, 0);
    this.state.needsUpdate = true;
  }

  wet() {
    const t = shared.uTime.value;
    return this.list.filter((p) => p && p.dries > t);
  }

  shock(p) {
    this.state.setZ(p.i, shared.uTime.value);
    this.state.needsUpdate = true;
  }

  clear() {
    this.list.length = 0;
    this.next = 0;
    this.mesh.count = 0;
  }
}

export class FireSystem {
  constructor(game, scene) {
    this.game = game;
    const cells = GRID * GRID;
    this.state = new Uint8Array(cells); // 0 fresh, 1 burning, 2 burnt
    this.born = new Float32Array(cells);
    this.age = new Float32Array(cells);
    this.life = new Float32Array(cells);
    this.damp = new Float32Array(cells); // wet until
    this.active = [];
    this.burnt = [];
    this.weak = []; // charred timbers about to give way
    this.scorch = [];
    this.flames = new Flames(scene, 2200);
    this.puddles = new Puddles(scene);
    this.wind = { x: 1, z: 0, s: 0.6 };
    this.vortices = [];
    this.time = 0;
    this.clock = 0;
    this.scorchClock = 0;
    this.noise = 0;
    this.light = null;
    this.perCell = 3; // flame sprites per burning cell nearby, lowered with graphics quality
  }

  // ---------------------------------------------------------------- wind
  updateWind() {
    const t = this.time;
    const a = 0.5 + Math.sin(t * 0.031) * 1.4 + Math.sin(t * 0.011) * 0.9;
    this.wind.x = Math.cos(a);
    this.wind.z = Math.sin(a);
    this.wind.s = 0.62 + 0.28 * Math.sin(t * 0.19) + 0.12 * Math.sin(t * 0.71);
    shared.uWind.value.set(this.wind.x, this.wind.z, this.wind.s);
    this.vortices = this.game.spells.effects.filter((e) => e.kind === 'wind' && e.live);
  }

  // the breeze, overruled near a tornado by its inward spiral
  windAt(x, z, out) {
    out.x = this.wind.x;
    out.z = this.wind.z;
    out.s = this.wind.s;
    for (const v of this.vortices) {
      const dx = v.pos.x - x, dz = v.pos.z - z;
      const d = Math.hypot(dx, dz) || 1, far = v.reach * 3.6;
      if (d > far) continue;
      const k = 1 - d / far;
      out.x = (dx * 0.8 - dz * 0.6) / d;
      out.z = (dz * 0.8 + dx * 0.6) / d;
      out.s = 1 + k * 2.4;
    }
    return out;
  }

  // ---------------------------------------------------------------- ground fire
  fuel(x, z) {
    if (Math.abs(x) > HALF - 4 || Math.abs(z) > HALF - 4) return 0;
    const t = this.game.terrain;
    const h = t.height(x, z);
    if (h < WATER_Y + 0.25 || h > 24 || t.isPaved(x, z) > 0.3) return 0;
    const g = t.sample(x, z);
    if (g.dug > 0.7 || g.frost > 0.3) return 0;
    let f = 0.6 + noise2(x * 0.13, z * 0.13) * 0.85;
    if (pathDistance(x, z) < 1.4) f *= 0.1;
    if (inClearing(x, z, -1)) f *= 0.35;
    if (inWheat(x, z)) f = 1.6;
    return f;
  }

  lightCell(i, j) {
    if (i < 0 || j < 0 || i >= GRID || j >= GRID || this.active.length >= MAX_CELLS) return false;
    const k = j * GRID + i;
    if (this.state[k] !== 0 || this.damp[k] > this.time) return false;
    const x = (i + 0.5) * CELL - HALF, z = (j + 0.5) * CELL - HALF;
    const f = this.fuel(x, z);
    if (Math.random() > f) return false;
    this.state[k] = 1;
    this.age[k] = 0;
    this.life[k] = rand(6.5, 11) * (f > 1.4 ? 0.75 : 1);
    this.born[k] = shared.uTime.value;
    this.active.push(k);
    this.scorch.push(k);
    this.game.vegetation.burn(k, this.born[k]);
    return true;
  }

  // set the grass alight around a point; `inner` leaves the middle of a crater alone
  ignite(x, z, radius = 1, chance = 1, inner = 0) {
    const r = Math.min(radius, 20);
    for (let j = Math.floor((z - r + HALF) / CELL); j <= Math.floor((z + r + HALF) / CELL); j++) {
      for (let i = Math.floor((x - r + HALF) / CELL); i <= Math.floor((x + r + HALF) / CELL); i++) {
        const d = Math.hypot((i + 0.5) * CELL - HALF - x, (j + 0.5) * CELL - HALF - z);
        if (d > Math.max(r, CELL * 0.75) || d < inner || Math.random() > chance) continue;
        this.lightCell(i, j);
      }
    }
  }

  burningNear(x, z, radius) {
    let n = 0;
    for (const k of this.active) {
      const i = k % GRID, j = (k - i) / GRID;
      if (Math.hypot((i + 0.5) * CELL - HALF - x, (j + 0.5) * CELL - HALF - z) < radius) n++;
    }
    return n;
  }

  // make burnt ground around a point fresh again
  revive(x, z, radius) {
    this.douse(x, z, radius, { seconds: 1, puddles: false });
    for (let j = Math.max(0, Math.floor((z - radius + HALF) / CELL)); j <= Math.min(GRID - 1, Math.floor((z + radius + HALF) / CELL)); j++) {
      for (let i = Math.max(0, Math.floor((x - radius + HALF) / CELL)); i <= Math.min(GRID - 1, Math.floor((x + radius + HALF) / CELL)); i++) {
        if (Math.hypot((i + 0.5) * CELL - HALF - x, (j + 0.5) * CELL - HALF - z) > radius) continue;
        if (this.state[j * GRID + i] === 2) this.state[j * GRID + i] = 0;
      }
    }
    this.burnt.length = 0;
  }

  // ---------------------------------------------------------------- water
  // drench a circle: flames die with a hiss and the spot will not catch again until it dries
  douse(x, z, radius, { seconds = 18, puddles = true } = {}) {
    const game = this.game;
    const until = this.time + seconds;
    let out = 0;
    for (let j = Math.max(0, Math.floor((z - radius + HALF) / CELL)); j <= Math.min(GRID - 1, Math.floor((z + radius + HALF) / CELL)); j++) {
      for (let i = Math.max(0, Math.floor((x - radius + HALF) / CELL)); i <= Math.min(GRID - 1, Math.floor((x + radius + HALF) / CELL)); i++) {
        const cx = (i + 0.5) * CELL - HALF, cz = (j + 0.5) * CELL - HALF;
        if (Math.hypot(cx - x, cz - z) > radius) continue;
        const k = j * GRID + i;
        this.damp[k] = Math.max(this.damp[k], until);
        if (this.state[k] !== 1) continue;
        this.state[k] = 2;
        if (out++ < 14) this.steam(tmp.set(cx, game.terrain.height(cx, cz) + 0.4, cz), 1);
      }
    }
    const pieces = game.pieces;
    for (const p of [...pieces.burning]) {
      if (p.burn <= 0 || Math.hypot(p.pos.x - x, p.pos.z - z) > radius) continue;
      pieces.extinguish(p);
      p.damp = until;
      if (out++ < 30) this.steam(p.pos, 0.8);
    }
    for (const p of pieces.query(tmp.set(x, game.terrain.height(x, z) + 2, z), radius)) p.damp = until;
    if (puddles) {
      const n = Math.min(14, 1 + Math.floor(radius * 0.8));
      for (let k = 0; k < n; k++) {
        const a = rand(0, TAU), d = k ? Math.sqrt(Math.random()) * radius * 0.85 : 0;
        const px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
        if (game.terrain.height(px, pz) > WATER_Y + 0.15) this.puddles.add(game.terrain, px, pz, rand(1.1, 2.4), seconds);
      }
    }
    if (out) game.audio.play('whoosh', { pos: tmp.set(x, game.terrain.height(x, z), z), volume: Math.min(0.9, 0.25 + out * 0.03), rate: 1.9, throttle: 0.2 });
    return out;
  }

  steam(pos, scale = 1) {
    this.game.particles.smoke(pos, 0xeef6ff, scale * 1.1, 3, 3.6);
  }

  // ---------------------------------------------------------------- stepping
  update(dt) {
    this.time += dt;
    this.clock += dt;
    if (this.clock >= STEP) {
      const step = Math.min(0.25, this.clock);
      this.clock = 0;
      this.updateWind();
      this.updateCells(step);
      this.updatePieces(step);
      this.updateWeak(step);
      this.emit(step);
    }
    this.scorchClock += dt;
    if (this.scorchClock > 0.45 && this.scorch.length) {
      this.scorchClock = 0;
      for (const k of this.scorch.splice(0, 90)) {
        const i = k % GRID, j = (k - i) / GRID;
        this.game.terrain.paint((i + 0.5) * CELL - HALF + rand(-0.5, 0.5), (j + 0.5) * CELL - HALF + rand(-0.5, 0.5), 2.1, 'scorch', 0.55, true, true);
      }
    }
    this.draw();
  }

  updateCells(step) {
    const w = { x: 0, z: 0, s: 0 };
    const terrain = this.game.terrain;
    const pieces = this.game.pieces;
    for (let a = this.active.length - 1; a >= 0; a--) {
      const k = this.active[a];
      if (this.state[k] === 1) {
        const i = k % GRID, j = (k - i) / GRID;
        const x = (i + 0.5) * CELL - HALF, z = (j + 0.5) * CELL - HALF;
        const before = this.age[k];
        const age = (this.age[k] += step);
        if (age > 0.8 && age < this.life[k] * 0.85) {
          this.windAt(x, z, w);
          for (let n = 0; n < 2; n++) {
            const [dx, dz] = NEAR[Math.floor(Math.random() * 8)];
            const along = ((dx * w.x + dz * w.z) / Math.hypot(dx, dz)) * w.s;
            const bias = along > 0 ? 1 + along * 2.2 : Math.max(0.22, 1 + along * 0.75);
            if (Math.random() < SPREAD * bias * step * 4) this.lightCell(i + dx, j + dz);
          }
          // sparks carried on a strong wind start fires some way ahead
          if (Math.random() < step * 0.014 * w.s * w.s) {
            const far = rand(2, 3.5) * w.s;
            this.lightCell(i + Math.round(w.x * far), j + Math.round(w.z * far));
          }
        }
        // anything standing in the flames catches
        if (before < 2.2 && age >= 2.2) {
          for (const p of pieces.query(tmp.set(x, terrain.height(x, z) + 0.9, z), 1.5)) {
            if (Math.random() < MAT[p.mat].flammable * 0.42) pieces.ignite(p);
          }
        }
        if (age < this.life[k]) continue;
        this.state[k] = 2;
        this.burnt.push(k);
        if (this.burnt.length > 220) this.burnt.shift();
      }
      this.active[a] = this.active[this.active.length - 1];
      this.active.pop();
    }
  }

  updatePieces(step) {
    const game = this.game;
    const pieces = game.pieces;
    const parts = game.particles;
    const w = { x: 0, z: 0, s: 0 };
    let reached = 0;
    for (const p of [...pieces.burning]) {
      if (p.state === DEAD) { pieces.burning.delete(p); continue; }
      if (p.burn <= 0) {
        // residual glow left by the beam or a blast
        p.heat = Math.max(0, p.heat - step * 0.45);
        pieces.writeFx(p);
        if (p.heat <= 0) pieces.burning.delete(p);
        continue;
      }
      const info = MAT[p.mat];
      p.burn += step;
      const t = p.burn / info.burnTime;
      p.char = Math.max(p.char, Math.min(1, t * 1.15));
      p.heat = Math.min(0.85, p.burn * 1.2) * (1 - t * 0.55);
      pieces.writeFx(p);
      // burnt-through boughs break off and fall, still alight
      if (p.branch && t > p.branch && (p.state === STATIC || p.state === PENDING) && pieces.dynamic.size < FALLING) {
        pieces.detach(p, vel.set(rand(-1.4, 1.4), rand(-0.5, 0.8), rand(-1.4, 1.4)).clone(), tmp.set(rand(-2, 2), rand(-2, 2), rand(-2, 2)).clone());
        parts.sparks(p.pos, 0xffa040, 12, 3.5, 0.06);
        game.audio.play('wood', { pos: p.pos, volume: 0.5, rate: rand(0.7, 1), throttle: 0.1 });
        if (p.state === DEAD) continue;
      }
      if (p.neighbors && p.burn > 1 && Math.random() < step * 0.55) {
        const n = p.neighbors[Math.floor(Math.random() * p.neighbors.length)];
        if (n && Math.random() < MAT[n.mat].flammable) pieces.ignite(n);
      }
      if (reached < 12 && p.burn > 1.2 && Math.random() < step * 0.5) {
        reached++;
        this.radiate(p, w);
      }
      if (Math.random() < step * 0.16 && p.minY - game.terrain.height(p.pos.x, p.pos.z) < 2.4) this.ignite(p.pos.x + rand(-1.2, 1.2), p.pos.z + rand(-1.2, 1.2), 1, 0.8);
      if (t >= 1) {
        if (info.frag === 'leaves') {
          parts.smoke(p.pos, 0x4a3a50, p.size.x * 0.7, 2);
          parts.sparks(p.pos, 0xff9040, 6, 2, 0.07);
          pieces.destroy(p);
        } else {
          p.burn = 0;
          p.heat = 0.3;
          p.char = 1;
          p.hp *= 0.25;
          pieces.writeFx(p);
          this.weak.push({ p, t: rand(0.5, 9) });
        }
      }
    }
  }

  // heat reaching across gaps, mostly downwind and upward
  radiate(p, w) {
    const pieces = this.game.pieces;
    this.windAt(p.pos.x, p.pos.z, w);
    tmp.copy(p.pos);
    tmp.x += w.x * w.s * 1.3;
    tmp.z += w.z * w.s * 1.3;
    tmp.y += 0.6;
    let lit = 0, seen = 0;
    for (const o of pieces.query(tmp, Math.max(p.half.x, p.half.y, p.half.z) + 0.9 + w.s * 0.3)) {
      if (o === p || seen++ > 18) continue;
      if (MAT[o.mat].flammable) {
        if (lit < 2 && o.burn <= 0 && Math.random() < MAT[o.mat].flammable * 0.28) {
          pieces.ignite(o);
          lit++;
        }
      } else if (o.mat === 'ice') {
        pieces.damage(o, 16, null);
        this.steam(o.pos, 0.7);
      } else if (o.char < 0.55) {
        // soot blackens stone and plaster; hot glass gives way
        o.char = Math.min(0.55, o.char + 0.09);
        pieces.writeFx(o);
        if (o.mat === 'window' && o.char > 0.3) pieces.damage(o, 40, null);
        else if (o.mat === 'plaster') pieces.damage(o, 3, null);
      }
    }
  }

  updateWeak(step) {
    for (let i = this.weak.length - 1; i >= 0; i--) {
      const e = this.weak[i];
      e.t -= step;
      if (e.t > 0) continue;
      this.weak.splice(i, 1);
      const p = e.p;
      if (p.state === DEAD || Math.random() < 0.35) continue; // some stay as blackened ruins
      const pieces = this.game.pieces;
      this.game.particles.sparks(p.pos, 0xff8030, 8, 2.5, 0.05);
      this.game.particles.smoke(p.pos, 0x55485c, 0.8, 2);
      if (pieces.dynamic.size < FALLING && p.volume > 0.12 && Math.random() < 0.55) {
        pieces.detach(p, vel.set(rand(-1, 1), rand(-1, 0.5), rand(-1, 1)).clone());
      } else {
        this.game.particles.chips(p.pos, 0x2a2024, 6, 2.5, 0.1);
        pieces.destroy(p);
      }
    }
  }

  // smoke columns, drifting embers, the crackle and the glow
  emit(step) {
    const game = this.game;
    const parts = game.particles;
    const pieces = [...game.pieces.burning].filter((p) => p.burn > 0);
    const total = this.active.length + pieces.length;
    const w = this.wind;
    const source = (out) => {
      const r = Math.floor(Math.random() * total);
      if (r < this.active.length) {
        const k = this.active[r];
        const i = k % GRID, j = (k - i) / GRID;
        out.set((i + 0.5) * CELL - HALF + rand(-1, 1), 0, (j + 0.5) * CELL - HALF + rand(-1, 1));
        out.y = game.terrain.height(out.x, out.z) + 0.6;
      } else {
        const p = pieces[r - this.active.length];
        out.set(p.pos.x, p.maxY, p.pos.z);
      }
      return out;
    };
    if (total) {
      this.noise += step * Math.min(48, 4 + total * 0.22);
      for (; this.noise >= 1; this.noise--) {
        source(tmp);
        tmp.y += 0.7;
        parts.emit(P.smoke, tmp, vel.set(w.x * w.s * 2.4 + rand(-0.4, 0.4), rand(1.8, 3.4), w.z * w.s * 2.4 + rand(-0.4, 0.4)),
          { life: rand(3.5, 6.5), size: rand(0.9, 1.7), end: rand(3.5, 6.5), color: Math.random() < 0.5 ? 0x3d3048 : 0x5c4a5e, alpha: 0.6, drag: 0.25, gravity: 0.15 });
      }
      const embers = Math.min(7, Math.ceil(total / 14));
      for (let n = 0; n < embers; n++) {
        source(tmp);
        parts.emit(P.spark, tmp, vel.set(w.x * w.s * 3 + rand(-1.4, 1.4), rand(2, 5.5), w.z * w.s * 3 + rand(-1.4, 1.4)),
          { life: rand(0.8, 2.4), size: rand(0.035, 0.075), color: Math.random() < 0.5 ? 0xffb040 : 0xff6a20, intensity: 3.2, drag: 0.45, gravity: -0.4 });
      }
    }
    // dying embers where the fire has passed
    if (this.burnt.length && Math.random() < step * Math.min(10, this.burnt.length * 0.08)) {
      const k = this.burnt[Math.floor(Math.random() * this.burnt.length)];
      const i = k % GRID, j = (k - i) / GRID;
      const x = (i + 0.5) * CELL - HALF, z = (j + 0.5) * CELL - HALF;
      tmp.set(x, game.terrain.height(x, z) + 0.2, z);
      parts.emit(P.smoke, tmp, vel.set(w.x * w.s, rand(0.7, 1.5), w.z * w.s), { life: rand(2, 3.5), size: 0.3, end: 1.6, color: 0x8a7c90, alpha: 0.35, drag: 0.4 });
    }
    // one flickering light and the roar, at the nearest part of the blaze
    const eye = game.camera.position;
    let n = 0, near = Infinity;
    const at = this.heart || (this.heart = new THREE.Vector3());
    for (let s = 0; s < Math.min(24, total); s++) {
      source(tmp);
      const d = tmp.distanceTo(eye);
      if (d < near) { near = d; at.copy(tmp); n++; }
    }
    if (n && near < 70) {
      if (!this.light) this.light = game.lights.hold(0xff7a28, 0, 22);
      this.light.set(tmp.copy(at).setY(at.y + 1.6), Math.min(34, 8 + total * 0.22) * rand(0.8, 1.15), 24);
      game.audio.play('fire', { pos: at, volume: Math.min(0.75, 0.25 + total * 0.006), rate: rand(0.75, 1.25), throttle: 0.26 });
    } else if (this.light) {
      this.light.release();
      this.light = null;
    }
  }

  draw() {
    const flames = this.flames;
    const terrain = this.game.terrain;
    const eye = this.game.camera.position;
    flames.n = 0;
    for (const k of this.active) {
      if (this.state[k] !== 1) continue;
      const i = k % GRID, j = (k - i) / GRID;
      const cx = (i + 0.5) * CELL - HALF, cz = (j + 0.5) * CELL - HALF;
      const far = Math.hypot(cx - eye.x, cz - eye.z);
      const age = this.age[k];
      const e = smooth(0, 1, age) * (1 - smooth(0.68, 1, age / this.life[k]) * 0.92);
      const count = far > 70 ? 1 : this.perCell;
      for (let n = 0; n < count; n++) {
        const x = cx + (hash(k, n) - 0.5) * CELL * 1.55, z = cz + (hash(k, n + 3) - 0.5) * CELL * 1.55;
        // one tall tongue among smaller licks, so a burning field never looks planted in rows
        const big = count === 1 ? 1.7 : n === 0 ? 0.75 + hash(k, 7) * hash(k, 9) * 1.5 : 0.4 + hash(k, n + 7) * 0.45;
        flames.push(x, terrain.height(x, z) - 0.12, z, hash(k, n + 11), 1.15 * e * big, 1.3 * e * big * (0.75 + hash(k, n + 5) * 0.6));
      }
    }
    for (const p of this.game.pieces.burning) {
      if (p.burn <= 0 || p.state === DEAD) continue;
      const t = p.burn / MAT[p.mat].burnTime;
      const e = smooth(0, 1.4, p.burn) * (1 - smooth(0.72, 1, t) * 0.7);
      const wide = Math.max(p.half.x, p.half.z);
      // sit the flame on the side facing the viewer, not buried inside the block
      let dx = eye.x - p.pos.x, dz = eye.z - p.pos.z;
      const d = Math.hypot(dx, dz) || 1;
      const out = Math.min(wide, 1.1) * 0.75;
      const x = p.pos.x + (dx / d) * out, z = p.pos.z + (dz / d) * out;
      const w = clamp(wide * 1.9, 0.55, 2.5) * e, h = clamp(p.half.y * 1.8 + 0.8, 0.9, 2.8) * e;
      flames.push(x, p.pos.y - p.half.y * 0.8, z, p.seed, w, h);
      if (wide > 0.8) flames.push(x + (dz / d) * wide * 0.6, p.pos.y, z - (dx / d) * wide * 0.6, p.seed + 0.37, w * 0.7, h * 0.75);
    }
    flames.commit();
  }

  get burningCount() { return this.active.length + this.game.pieces.burning.size; }

  reset() {
    this.state.fill(0);
    this.damp.fill(0);
    this.active.length = 0;
    this.burnt.length = 0;
    this.weak.length = 0;
    this.scorch.length = 0;
    this.flames.n = 0;
    this.flames.commit();
    this.puddles.clear();
    this.light = null; // game.lights.clear() has already freed it
    this.time += 60; // anything still damp from before is now dry
  }
}
