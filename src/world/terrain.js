import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { toonRamp, shared } from '../render/materials.js';
import { NOISE } from '../render/glsl.js';
import { fbm, noise2, smooth, clamp } from '../core/utils.js';
import {
  HALF, WATER_Y, PLAZA, CASTLE, LAKE, HIGHCREST, WATCH, STARWATCH, COURT, ABBEY, FORT, SHRINE, WILLOW_GREEN,
  baseHeight, pathDistance, riverZ, inWheat,
} from './layout.js';
import { G, groups } from './physics.js';

const N = HALF * 2; // cells per side, 1 m each
const V = N + 1;
const CHUNK = 32;
const CN = N / CHUNK;
const CV = CHUNK + 1;
const LOD_STEPS = [1, 2, 4];
const SKIRT = 3;

// grid triangles at a given step, plus a skirt that hides cracks between detail levels
function lodIndex(step, skirt) {
  const index = [];
  for (let z = 0; z < CHUNK; z += step) {
    for (let x = 0; x < CHUNK; x += step) {
      const a = z * CV + x, b = (z + step) * CV + x, c = z * CV + x + step, d = (z + step) * CV + x + step;
      index.push(a, b, c, c, b, d);
    }
  }
  if (skirt) {
    const base = CV * CV;
    const edges = [(i) => i, (i) => CHUNK * CV + i, (i) => i * CV, (i) => i * CV + CHUNK];
    const flip = [false, true, true, false];
    edges.forEach((at, e) => {
      for (let i = 0; i < CHUNK; i += step) {
        const a = at(i), b = at(i + step), sa = base + e * CV + i, sb = base + e * CV + i + step;
        if (flip[e]) index.push(a, b, sa, sa, b, sb);
        else index.push(a, sa, b, b, sa, sb);
      }
    });
  }
  return new Uint32Array(index);
}

export class Terrain {
  constructor(game, scene) {
    this.game = game;
    this.heights = new Float32Array(V * V);
    this.initial = new Float32Array(V * V);
    this.baseColor = new Float32Array(V * V * 3);
    this.mask = new Float32Array(V * V * 4); // paved, scorch, frost, heat time
    this.paved = new Float32Array(V * V);
    for (let j = 0; j < V; j++) {
      for (let i = 0; i < V; i++) {
        this.initial[j * V + i] = baseHeight(i - HALF, j - HALF);
      }
    }
    this.heights.set(this.initial);
    this.paint0();

    const mat = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: toonRamp() });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = shared.uTime;
      sh.uniforms.uRim = shared.uRim;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec4 aMask; varying vec4 vMask; varying vec3 vW;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMask = aMask; vW = position;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>\nuniform float uTime; varying vec4 vMask; varying vec3 vW;\n${NOISE}`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          float tn = vnoise(vW*0.42), tn2 = vnoise(vW*2.4);
          diffuseColor.rgb *= 0.86 + 0.22*smoothstep(0.42,0.58,tn) + 0.09*step(0.62,tn2) - 0.06*step(tn2,0.25);
          if (vMask.x > 0.01) {
            vec2 g = vW.xz*1.5 + vec2(vnoise(vW*1.1), vnoise(vW.zyx*1.1))*0.35;
            g.x += step(1.0, mod(g.y, 2.0))*0.5;
            vec2 c = floor(g); vec2 f = abs(fract(g) - 0.5);
            float id = h13(vec3(c, 3.0));
            float d = length(max(f - 0.3, 0.0)) + max(f.x, f.y)*0.55;
            float edge = smoothstep(0.34, 0.27, d);
            vec3 st = mix(vec3(0.30,0.23,0.27), vec3(0.47,0.39,0.45), id);
            vec3 cob = mix(diffuseColor.rgb*0.55, st, edge);
            diffuseColor.rgb = mix(diffuseColor.rgb, cob, smoothstep(0.25, 0.75, vMask.x + (tn2-0.5)*0.5));
          }
          float sc = clamp(vMask.y*(0.55 + 0.9*vnoise(vW*1.7)), 0.0, 1.0);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.030,0.020,0.028), sc*0.86);
          float fr = clamp(vMask.z*(0.6+0.8*vnoise(vW*1.3)), 0.0, 1.0);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.50,0.72,0.98), fr*0.82);`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          if (vMask.w > 0.001) {
            float heat = exp(-max(uTime - vMask.w, 0.0)*0.17);
            float cr = abs(vnoise(vW*1.5) - 0.5);
            totalEmissiveRadiance += (vec3(3.4,0.95,0.12)*smoothstep(0.075, 0.0, cr) + vec3(0.35,0.05,0.0)*vMask.y*vMask.y) * heat * smoothstep(0.1, 0.7, vMask.y);
          }
          totalEmissiveRadiance += vec3(0.9,1.3,1.8)*step(0.94, vnoise(vW*9.0))*fr*0.35;`);
    };
    mat.customProgramCacheKey = () => 'terrain';
    this.material = mat;

    this.chunks = [];
    this.index = lodIndex(1, false);
    this.lodIndices = LOD_STEPS.map((step) => new THREE.BufferAttribute(lodIndex(step, true), 1));
    const verts = CV * CV + CV * 4;
    for (let cz = 0; cz < CN; cz++) {
      for (let cx = 0; cx < CN; cx++) {
        const geo = new THREE.BufferGeometry();
        geo.setIndex(this.lodIndices[0]);
        for (const [name, size] of [['position', 3], ['normal', 3], ['color', 3], ['aMask', 4]]) {
          geo.setAttribute(name, new THREE.BufferAttribute(new Float32Array(verts * size), size));
        }
        const mesh = new THREE.Mesh(geo, mat);
        mesh.receiveShadow = true;
        mesh.castShadow = false;
        mesh.matrixAutoUpdate = false;
        scene.add(mesh);
        this.chunks.push({ cx, cz, mesh, collider: null, dirty: true, physDirty: true, lod: 0, modified: false, deformed: false });
      }
    }
    this.initialMask = this.mask.slice();

    // height texture used by the water for depth colour and shore foam
    this.heightData = new Uint16Array(V * V);
    this.heightTexture = new THREE.DataTexture(this.heightData, V, V, THREE.RedFormat, THREE.HalfFloatType);
    this.heightTexture.minFilter = this.heightTexture.magFilter = THREE.LinearFilter;
    this.syncHeightTexture();
    this.flush();
  }

  paint0() {
    const col = new THREE.Color();
    const C = (hex) => new THREE.Color(hex);
    const grassA = C(0x5fa95c), grassB = C(0x95c764), grassC = C(0x4a9576);
    const sand = C(0xdcc198), bed = C(0x6d6a8c), rock = C(0x8a80a6), cliff = C(0x77698f);
    const snow = C(0xeee9ff), dirt = C(0xc69a72), stone = C(0xa99cae), soil = C(0xb98a52), gold = C(0xd9b45a);
    const elder = C(0x2f6e60), highland = C(0x8f9a72), meadow = C(0xb4c866), moss = C(0x76987a);
    this.mask.fill(0);
    const near = (x, z, p, r0, r1) => smooth(r1, r0, Math.hypot(x - p.x, z - p.z));
    for (let j = 0; j < V; j++) {
      for (let i = 0; i < V; i++) {
        const k = j * V + i;
        const x = i - HALF, z = j - HALF, h = this.initial[k];
        const slope = Math.hypot(
          this.initial[j * V + Math.min(i + 1, N)] - this.initial[j * V + Math.max(i - 1, 0)],
          this.initial[Math.min(j + 1, N) * V + i] - this.initial[Math.max(j - 1, 0) * V + i],
        ) / 2;
        const n = noise2(x * 0.6, z * 0.6);
        col.copy(grassA).lerp(grassB, smooth(0.42, 0.62, fbm(x * 0.07, z * 0.07)));
        col.lerp(grassC, smooth(0.5, 0.68, fbm(x * 0.045 + 20, z * 0.045 - 11)));
        // each part of the realm has its own ground
        col.lerp(elder, near(x, z, { x: -116, z: 122 }, 30, 62) * 0.75);
        col.lerp(highland, near(x, z, HIGHCREST, 34, 70) * 0.65);
        col.lerp(meadow, near(x, z, { x: 6, z: 134 }, 50, 80) * 0.6);
        col.lerp(moss, near(x, z, COURT, 30, 58) * 0.6);
        col.lerp(rock, smooth(0.75, 1.2, slope));
        col.lerp(cliff, smooth(1.2, 2.0, slope));
        col.lerp(rock, smooth(19, 25, h) * 0.85);
        col.lerp(snow, smooth(26, 30, h + noise2(x * 0.2, z * 0.2) * 5));
        const rd = Math.abs(z - riverZ(x));
        const ld = Math.hypot(x - LAKE.x, z - LAKE.z);
        if (rd < 8 || ld < LAKE.r + 8) {
          col.lerp(sand, smooth(-0.15, -0.75, h));
          col.lerp(bed, smooth(-1.6, -2.4, h));
        }
        if (inWheat(x, z)) col.copy(soil).lerp(gold, smooth(0.35, 0.65, noise2(x * 0.5, z * 1.7)));
        const pd = pathDistance(x, z) + (n - 0.5) * 0.9;
        const onBridge = rd < 6.5 && (Math.abs(x) < 3 || Math.abs(x + 112) < 3 || Math.abs(x - 152) < 3);
        let paved = 0;
        if (!onBridge && h > -0.6) col.lerp(dirt, smooth(2.2, 1.2, pd));
        const jag = (noise2(x * 0.7, z * 0.7) - 0.5) * 1.5;
        const disc = (p, r) => smooth(r, r - 1.4, Math.hypot(x - p.x, z - p.z) + jag);
        paved = Math.max(paved, disc(PLAZA, PLAZA.r), disc(WILLOW_GREEN, 4.5), disc(HIGHCREST, 20), disc(WATCH, 6), disc(STARWATCH, 8));
        // old flagstones, broken up
        const patch = smooth(0.4, 0.6, fbm(x * 0.14 + 31, z * 0.14));
        paved = Math.max(paved, disc(COURT, 26) * patch, disc(ABBEY, 19) * Math.max(0.35, patch), disc(SHRINE, 9) * patch);
        if (disc(FORT, 17) > 0) col.lerp(dirt, disc(FORT, 17) * 0.85);
        if (x > CASTLE.x0 && x < CASTLE.x1 && z > CASTLE.z0 && z < CASTLE.z1) paved = 1;
        if (Math.abs(x) < 3.2 && z < -23 && z > CASTLE.z1 - 1) paved = Math.max(paved, smooth(2.8, 1.8, Math.abs(x)));
        col.lerp(stone, paved * 0.7);
        this.paved[k] = paved;
        this.mask[k * 4] = paved;
        this.baseColor[k * 3] = col.r;
        this.baseColor[k * 3 + 1] = col.g;
        this.baseColor[k * 3 + 2] = col.b;
      }
    }
  }

  syncHeightTexture(range) {
    const [i0, i1, j0, j1] = range || [0, N, 0, N];
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const k = j * V + i;
        this.heightData[k] = THREE.DataUtils.toHalfFloat(this.heights[k]);
      }
    }
    this.heightTexture.needsUpdate = true;
  }

  height(x, z) {
    const fx = clamp(x + HALF, 0, N - 1e-4), fz = clamp(z + HALF, 0, N - 1e-4);
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
    const h = this.heights, a = h[j * V + i], b = h[(j + 1) * V + i], c = h[j * V + i + 1], d = h[(j + 1) * V + i + 1];
    return u + v <= 1 ? a + (c - a) * u + (b - a) * v : d + (b - d) * (1 - u) + (c - d) * (1 - v);
  }

  normal(x, z, out = new THREE.Vector3()) {
    return out.set(this.height(x - 0.6, z) - this.height(x + 0.6, z), 1.2, this.height(x, z - 0.6) - this.height(x, z + 0.6)).normalize();
  }

  isPaved(x, z) {
    const i = clamp(Math.round(x + HALF), 0, N), j = clamp(Math.round(z + HALF), 0, N);
    return this.paved[j * V + i];
  }

  forRange(x, z, r, fn) {
    const i0 = Math.max(0, Math.floor(x - r + HALF)), i1 = Math.min(N, Math.ceil(x + r + HALF));
    const j0 = Math.max(0, Math.floor(z - r + HALF)), j1 = Math.min(N, Math.ceil(z + r + HALF));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const d = Math.hypot(i - HALF - x, j - HALF - z);
        if (d <= r) fn(j * V + i, d, i - HALF, j - HALF);
      }
    }
    return [i0, i1, j0, j1];
  }

  mark([i0, i1, j0, j1], physics) {
    const lo = (v) => clamp(Math.floor((v - 1) / CHUNK), 0, CN - 1);
    const hi = (v) => clamp(Math.floor((v + 1) / CHUNK), 0, CN - 1);
    for (let cz = lo(j0); cz <= hi(j1); cz++) {
      for (let cx = lo(i0); cx <= hi(i1); cx++) {
        const c = this.chunks[cz * CN + cx];
        c.dirty = c.modified = true;
        if (physics) c.physDirty = c.deformed = true;
      }
    }
  }

  grow(range) {
    const d = this.textureRange;
    if (!d) this.textureRange = [...range];
    else {
      d[0] = Math.min(d[0], range[0]); d[1] = Math.max(d[1], range[1]);
      d[2] = Math.min(d[2], range[2]); d[3] = Math.max(d[3], range[3]);
    }
  }

  // bowl with a raised, broken rim and radiating cracks; repeated hits dig deeper up to a limit
  crater(x, z, radius, depth, { scorch = 1, heat = true, cracks = true } = {}) {
    if (radius <= 0.2) return;
    const time = shared.uTime.value;
    const big = cracks && radius > 3;
    const seed = Math.random() * 10;
    const arms = 5 + Math.floor(Math.random() * 4);
    const reach = radius * (big ? 2.1 : 1.55);
    const range = this.forRange(x, z, reach, (k, d, wx, wz) => {
      const dug = this.initial[k] - this.heights[k];
      const room = clamp(1 - dug / 8, 0, 1);
      const rough = 0.8 + noise2(wx * 0.9, wz * 0.9) * 0.4;
      const q = d / radius;
      // huge or repeated blasts stop at a floor instead of opening a pit with no way out
      if (q < 1) this.heights[k] = Math.max(this.initial[k] - 8, this.heights[k] - depth * (1 - q * q) * rough * room);
      const rim = Math.exp(-(((d - radius * 1.08) / (radius * 0.22)) ** 2));
      if (dug < 1.2 && rim > 0.02) this.heights[k] += depth * 0.2 * rim * rough * (0.6 + noise2(wx * 0.5 + seed, wz * 0.5) * 0.9);
      if (big && q > 0.9) {
        // fissures splitting outwards from the bowl
        const a = Math.atan2(wz - z, wx - x) + (noise2(d * 0.35, seed) - 0.5) * 0.9;
        const off = Math.abs((((a / (Math.PI * 2)) * arms + seed) % 1 + 1) % 1 - 0.5) * ((Math.PI * 2 * d) / arms);
        if (off < 0.75) {
          const f = (1 - off / 0.75) * smooth(reach, radius, d);
          this.heights[k] = Math.max(this.initial[k] - 8, this.heights[k] - f * Math.min(1.1, depth * 0.45));
          this.mask[k * 4 + 1] = Math.max(this.mask[k * 4 + 1], f * 0.9);
          if (heat && f > 0.45) this.mask[k * 4 + 3] = Math.max(0.01, time);
        }
      }
      if (scorch > 0) this.mask[k * 4 + 1] = Math.max(this.mask[k * 4 + 1], scorch * smooth(radius * 1.55, radius * 0.55, d));
      if (heat && q < 1.1) this.mask[k * 4 + 3] = Math.max(0.01, time);
      if (q < 0.9) this.mask[k * 4] *= 0.25;
    });
    this.mark(range, true);
    this.grow(range);
    this.game.vegetation?.clear(x, z, radius * 1.15);
    // searing heat sets the ground around the bowl alight
    if (heat) this.game.fire?.ignite(x, z, radius * 1.6 + 1, 0.3, radius * 0.8);
  }

  // a gouge along a segment (beams, dragged objects)
  trench(ax, az, bx, bz, width, depth) {
    const len = Math.hypot(bx - ax, bz - az);
    const steps = Math.max(1, Math.ceil(len / (width * 0.8)));
    for (let i = 0; i <= steps; i++) {
      this.crater(ax + ((bx - ax) * i) / steps, az + ((bz - az) * i) / steps, width, depth / 1.6, { cracks: false });
    }
  }

  // what the ground is like at one spot
  sample(x, z) {
    const k = clamp(Math.round(z + HALF), 0, N) * V + clamp(Math.round(x + HALF), 0, N);
    return { dug: this.initial[k] - this.heights[k], scorch: this.mask[k * 4 + 1], frost: this.mask[k * 4 + 2] };
  }

  // melt the frost within a circle
  thaw(x, z, radius) {
    this.mark(this.forRange(x, z, radius, (k) => { this.mask[k * 4 + 2] *= 0.15; }), false);
  }

  paint(x, z, radius, channel, amount, heat = false, own = false) {
    const ch = channel === 'frost' ? 2 : 1;
    const range = this.forRange(x, z, radius, (k, d) => {
      const a = amount * smooth(radius, radius * 0.45, d);
      this.mask[k * 4 + ch] = Math.min(1, this.mask[k * 4 + ch] + a);
      if (ch === 2) this.mask[k * 4 + 1] *= 1 - a * 0.8;
      else this.mask[k * 4 + 2] *= 1 - a;
      if (ch === 2) this.mask[k * 4 + 3] = 0;
      if (heat && a > 0.2) this.mask[k * 4 + 3] = Math.max(0.01, shared.uTime.value);
    });
    this.mark(range, false);
    if (heat && !own && ch === 1) this.game.fire?.ignite(x, z, radius * 0.85, 0.16);
  }

  rebuild(c) {
    const geo = c.mesh.geometry;
    const pos = geo.attributes.position.array, nor = geo.attributes.normal.array;
    const col = geo.attributes.color.array, msk = geo.attributes.aMask.array;
    const h = this.heights;
    let n = 0;
    const dirtC = [0.2, 0.105, 0.07], rockC = [0.17, 0.14, 0.2];
    for (let z = 0; z <= CHUNK; z++) {
      for (let x = 0; x <= CHUNK; x++, n++) {
        const i = c.cx * CHUNK + x, j = c.cz * CHUNK + z, k = j * V + i;
        pos[n * 3] = i - HALF;
        pos[n * 3 + 1] = h[k];
        pos[n * 3 + 2] = j - HALF;
        const nx = h[j * V + Math.max(i - 1, 0)] - h[j * V + Math.min(i + 1, N)];
        const nz = h[Math.max(j - 1, 0) * V + i] - h[Math.min(j + 1, N) * V + i];
        const len = Math.hypot(nx, 2, nz);
        nor[n * 3] = nx / len;
        nor[n * 3 + 1] = 2 / len;
        nor[n * 3 + 2] = nz / len;
        const dug = this.initial[k] - h[k];
        const e = smooth(0.12, 0.55, dug), r = smooth(1.4, 2.8, dug);
        for (let a = 0; a < 3; a++) {
          let v = this.baseColor[k * 3 + a];
          v += (dirtC[a] - v) * e;
          v += (rockC[a] - v) * r;
          col[n * 3 + a] = v;
        }
        for (let a = 0; a < 4; a++) msk[n * 4 + a] = this.mask[k * 4 + a];
      }
    }
    // skirt: edge vertices repeated, pushed down
    const edges = [(i) => i, (i) => CHUNK * CV + i, (i) => i * CV, (i) => i * CV + CHUNK];
    for (const at of edges) {
      for (let i = 0; i <= CHUNK; i++, n++) {
        const s = at(i);
        for (let a = 0; a < 3; a++) {
          pos[n * 3 + a] = pos[s * 3 + a] - (a === 1 ? SKIRT : 0);
          nor[n * 3 + a] = nor[s * 3 + a];
          col[n * 3 + a] = col[s * 3 + a];
        }
        for (let a = 0; a < 4; a++) msk[n * 4 + a] = msk[s * 4 + a];
      }
    }
    for (const a of Object.values(geo.attributes)) a.needsUpdate = true;
    geo.computeBoundingSphere();
    c.dirty = false;

    if (c.physDirty) {
      const world = this.game.physics.world;
      if (c.collider) world.removeCollider(c.collider, true);
      c.collider = world.createCollider(
        RAPIER.ColliderDesc.trimesh(new Float32Array(pos.subarray(0, CV * CV * 3)), this.index)
          .setCollisionGroups(groups(G.TERRAIN, 0xffff))
          .setFriction(0.9),
      );
      c.physDirty = false;
    }
  }

  updateLOD(camera) {
    for (const c of this.chunks) {
      const x = (c.cx + 0.5) * CHUNK - HALF, z = (c.cz + 0.5) * CHUNK - HALF;
      const d = Math.hypot(camera.position.x - x, camera.position.z - z);
      const lod = d < 92 ? 0 : d < 176 ? 1 : 2;
      if (lod !== c.lod) {
        c.lod = lod;
        c.mesh.geometry.setIndex(this.lodIndices[lod]);
      }
    }
  }

  flush() {
    for (const c of this.chunks) if (c.dirty) this.rebuild(c);
    if (this.textureRange) {
      this.syncHeightTexture(this.textureRange);
      this.textureRange = null;
    }
  }

  // put the land back; only the chunks that were touched are rebuilt
  // ease the ground back toward how it was first made (Time Reversal)
  heal(x, z, radius, k) {
    const range = this.forRange(x, z, radius, (i) => {
      this.heights[i] += (this.initial[i] - this.heights[i]) * k;
      for (let c = i * 4; c < i * 4 + 4; c++) this.mask[c] += (this.initialMask[c] - this.mask[c]) * k;
    });
    this.mark(range, true);
    this.grow(range);
  }

  reset() {
    for (const c of this.chunks) {
      if (!c.modified) continue;
      for (let z = 0; z <= CHUNK; z++) {
        const j = c.cz * CHUNK + z, a = j * V + c.cx * CHUNK, b = a + CHUNK + 1;
        this.heights.set(this.initial.subarray(a, b), a);
        this.mask.set(this.initialMask.subarray(a * 4, b * 4), a * 4);
      }
      c.dirty = true;
      c.physDirty = c.deformed;
      c.modified = c.deformed = false;
      this.grow([c.cx * CHUNK, (c.cx + 1) * CHUNK, c.cz * CHUNK, (c.cz + 1) * CHUNK]);
    }
    this.flush();
  }

  get waterLevel() { return WATER_Y; }
}
