// Dusk sky with painted clouds, plus the scenery beyond the playable valley.
import * as THREE from 'three';
import { NOISE } from './glsl.js';
import { shared, toon } from './materials.js';
import { seeded, fbm, TAU } from '../core/utils.js';

export const SUN_DIR = new THREE.Vector3(-0.62, 0.2, -0.76).normalize();
export const MOON_DIR = new THREE.Vector3(0.55, 0.52, -0.65).normalize();

const VS = /* glsl */ `
varying vec3 vDir;
void main(){
  vDir = position;
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww;
}
`;

const FS = /* glsl */ `
uniform float uTime, uStorm, uBolt, uOmen;
uniform vec3 uSun, uMoon, uOmenColor;
varying vec3 vDir;
${NOISE}
void main(){
  vec3 d = normalize(vDir);
  float y = d.y;
  vec3 horizon = vec3(1.0, 0.46, 0.34), mid = vec3(0.30, 0.20, 0.56), zenith = vec3(0.020, 0.040, 0.19);
  vec3 col = mix(horizon, mid, smoothstep(0.0, 0.26, y));
  col = mix(col, zenith, smoothstep(0.2, 0.75, y));
  col = mix(col, vec3(0.55, 0.27, 0.42), smoothstep(0.0, -0.15, y));
  float sd = max(dot(d, uSun), 0.0);
  col += vec3(1.0, 0.42, 0.18)*pow(sd, 7.0)*0.55 + vec3(1.4, 0.8, 0.4)*pow(sd, 90.0)*0.8;
  col += vec3(5.0, 3.2, 1.7)*smoothstep(0.99925, 0.99945, sd);

  // stars
  vec3 sp = d*220.0;
  float sh = h13(floor(sp));
  float star = step(0.9935, sh)*smoothstep(0.42, 0.05, length(fract(sp) - 0.5));
  col += vec3(1.6, 1.7, 2.3)*star*smoothstep(0.18, 0.55, y)*(0.6 + 0.4*sin(uTime*2.5 + sh*400.0));

  // large soft moon with a ring
  float md = dot(d, uMoon);
  if (md > 0.9) {
    vec3 t = normalize(cross(uMoon, vec3(0.0, 1.0, 0.0))), b = cross(t, uMoon);
    vec2 m = vec2(dot(d, t), dot(d, b))/0.062;
    float r = length(m);
    float disc = smoothstep(1.0, 0.97, r);
    float crater = smoothstep(0.52, 0.62, fbm3(vec3(m*2.1, 3.0)));
    float lit = smoothstep(-0.25, 0.25, m.x*0.7 + m.y*0.4 + 0.35);
    vec3 moonCol = mix(vec3(0.45, 0.40, 0.72), vec3(1.35, 1.2, 1.45), lit)*(1.0 - crater*0.2);
    col = mix(col, moonCol, disc);
    vec2 e = mat2(0.94, -0.34, 0.34, 0.94)*m;
    float er = length(e*vec2(1.0, 3.6));
    float ring = smoothstep(0.07, 0.0, abs(er - 1.75)) + smoothstep(0.04, 0.0, abs(er - 2.05))*0.6;
    col += vec3(1.0, 0.75, 0.9)*ring*(1.0 - disc*step(0.0, e.y));
    col += vec3(0.35, 0.28, 0.6)*exp(-r*r*0.18);
  }

  // two layers of cel-shaded cloud
  if (y > -0.02) {
    vec2 uv = d.xz/(y*1.4 + 0.2);
    for (int layer = 0; layer < 2; layer++) {
      float fl = float(layer);
      vec2 p = uv*(1.1 + fl*1.7) + vec2(uTime*0.006*(1.0 + fl), fl*13.0);
      float n = fbm3(vec3(p.x*0.9, p.y*1.9, fl*5.0 + uTime*0.004));
      float cover = (layer == 0 ? 0.50 : 0.56) - uStorm*0.16;
      float body = smoothstep(cover, cover + 0.045, n);
      float n2 = fbm3(vec3(p.x*0.9 - uSun.x*0.14, p.y*1.9 - uSun.z*0.22, fl*5.0 + uTime*0.004));
      float rim = body*smoothstep(0.012, 0.05, n - n2);
      vec3 shade = mix(vec3(0.20, 0.12, 0.38), vec3(0.62, 0.26, 0.45), smoothstep(0.32, 0.0, y));
      vec3 light = mix(vec3(1.05, 0.55, 0.55), vec3(1.5, 0.92, 0.62), pow(sd, 3.0));
      vec3 cc = mix(shade, light, clamp(rim + smoothstep(cover + 0.11, cover, n)*0.25, 0.0, 1.0));
      cc = mix(cc, vec3(0.035, 0.03, 0.085) + vec3(0.1, 0.09, 0.2)*rim, uStorm);
      cc += vec3(0.5, 0.65, 1.2)*uBolt*smoothstep(cover + 0.2, cover, n);
      col = mix(col, cc, body*smoothstep(-0.01, 0.1, y)*(0.94 - fl*0.3));
    }
  }
  col = mix(col, col*vec3(0.22, 0.2, 0.4), uStorm*0.75);
  col += vec3(0.25, 0.3, 0.6)*uBolt*0.5;
  // a great spell stains the whole sky with its colour
  col = mix(col, col*(0.25 + uOmenColor*0.9) + uOmenColor*(0.05 + 0.16*smoothstep(0.35, 0.0, abs(y))), uOmen);
  gl_FragColor = vec4(col, 1.0);
}
`;

function mountainRing(radius, base, amp, seed, low, high, snow) {
  const segs = 220, levels = 6;
  const pos = [], col = [], idx = [];
  const cl = new THREE.Color(low), ch = new THREE.Color(high), cs = new THREE.Color(snow), c = new THREE.Color();
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * TAU;
    const nx = Math.cos(a) * 5 + seed, nz = Math.sin(a) * 5 + seed;
    const ridge = 1 - Math.abs(fbm(nx * 1.3, nz * 1.3, 5) * 2 - 1);
    const peak = base + Math.pow(ridge, 2.4) * amp;
    for (let l = 0; l <= levels; l++) {
      const f = l / levels;
      const r = radius + (1 - f) * -34 + (fbm(nx * 4 + f * 3, nz * 4, 3) - 0.5) * 12 * f;
      const y = -6 + (peak + 6) * f + (fbm(nx * 9, nz * 9 + f * 7, 3) - 0.5) * 6 * f;
      pos.push(Math.cos(a) * r, y, Math.sin(a) * r);
      c.copy(cl).lerp(ch, f);
      const facet = fbm(nx * 11, nz * 11 + l * 1.7, 2);
      if (y > base + amp * 0.42 + facet * 10) c.copy(cs);
      c.multiplyScalar(facet > 0.5 ? 1.12 : 0.86);
      col.push(c.r, c.g, c.b);
      if (i < segs && l < levels) {
        const a0 = i * (levels + 1) + l, b0 = a0 + levels + 1;
        idx.push(a0, a0 + 1, b0, b0, a0 + 1, b0 + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
}

export class Sky {
  constructor(scene, terrain) {
    this.material = new THREE.ShaderMaterial({
      vertexShader: VS,
      fragmentShader: FS,
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: { uTime: shared.uTime, uStorm: { value: 0 }, uBolt: { value: 0 }, uOmen: { value: 0 }, uOmenColor: { value: new THREE.Color(1, 0.3, 0.2) }, uSun: { value: SUN_DIR }, uMoon: { value: MOON_DIR } },
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(600, 32, 20), this.material);
    this.dome.renderOrder = -10;
    this.dome.frustumCulled = false;
    scene.add(this.dome);

    this.far = new THREE.Group();
    this.far.add(mountainRing(318, 20, 78, 3.2, 0x4a3f78, 0x8a6aa8, 0xe8c8e8));
    this.far.add(mountainRing(440, 36, 140, 11.7, 0x7a5c9a, 0xa884b8, 0xffd8e0));
    scene.add(this.far);

    this.islands = [];
    const rng = seeded(5);
    const rock = toon({ color: 0x74609a, flatShading: true }, 0.5);
    const grass = toon({ color: 0x6fb58a, flatShading: true }, 0.4);
    const crystal = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x7fd4ff).multiplyScalar(2.4) });
    const spots = [[-62, 38, -78, 7], [70, 48, -60, 9], [24, 66, -185, 14], [-150, 52, 30, 10], [150, 40, 30, 7], [-40, 70, -170, 8], [180, 62, -130, 12], [-190, 58, 130, 9], [60, 56, 200, 10], [-90, 44, 76, 5], [96, 52, 140, 6]];
    for (const [x, y, z, s] of spots) {
      const g = new THREE.Group();
      const under = new THREE.Mesh(new THREE.ConeGeometry(s, s * 1.5, 9, 3), rock);
      const pos = under.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const k = 1 + Math.sin(pos.getX(i) * 3.1 + pos.getZ(i) * 2.3) * 0.16;
        pos.setXYZ(i, pos.getX(i) * k, pos.getY(i) * k, pos.getZ(i) * k);
      }
      under.geometry.computeVertexNormals();
      under.rotation.x = Math.PI;
      under.position.y = -s * 0.75;
      const top = new THREE.Mesh(new THREE.CylinderGeometry(s * 1.05, s * 0.95, s * 0.28, 9), grass);
      g.add(under, top);
      for (let i = 0; i < 4; i++) {
        const c = new THREE.Mesh(new THREE.OctahedronGeometry(s * (0.1 + rng() * 0.12)), crystal);
        c.scale.y = 2.6;
        c.position.set((rng() - 0.5) * s * 1.3, s * 0.4 + rng() * s * 0.2, (rng() - 0.5) * s * 1.3);
        c.rotation.z = (rng() - 0.5) * 0.5;
        g.add(c);
      }
      g.position.set(x, y, z);
      g.userData = { y, phase: rng() * TAU };
      scene.add(g);
      this.islands.push(g);
    }

    // distant forest on the valley walls (scenery only)
    const cone = new THREE.ConeGeometry(1.5, 4.6, 7);
    cone.translate(0, 2.1, 0);
    const forest = new THREE.InstancedMesh(cone, toon({ color: 0xffffff }, 0.3), 1300);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), col = new THREE.Color();
    let n = 0;
    for (let guard = 0; n < 1300 && guard < 16000; guard++) {
      // along the rim mountains, beyond where anyone can walk
      const along = (rng() * 2 - 1) * 191, out = 181 + rng() * 10.5;
      const side = Math.floor(rng() * 4);
      const x = side < 2 ? along : side === 2 ? out : -out;
      const z = side < 2 ? (side === 0 ? out : -out) : along;
      const h = terrain.height(x, z);
      if (h < -0.3 || h > 30) continue;
      const k = 0.8 + rng() * 1.2;
      m.compose(p.set(x, h - 0.4, z), q, s.set(k, k * (0.85 + rng() * 0.4), k));
      forest.setMatrixAt(n, m);
      forest.setColorAt(n, col.set(rng() < 0.08 ? 0xd889b4 : rng() < 0.5 ? 0x2f6f68 : 0x3f8468));
      n++;
    }
    forest.count = n;
    scene.add(forest);
    this.storm = 0;
    this.stormTarget = 0;
    this.bolt = 0;
    this.omen = 0;
    this.omenTarget = 0;
  }

  omenColor(color) { this.material.uniforms.uOmenColor.value.set(color); }

  update(dt, camera) {
    this.omen += (this.omenTarget - this.omen) * Math.min(1, dt * 2.5);
    this.omenTarget = Math.max(0, this.omenTarget - dt * 0.6);
    this.material.uniforms.uOmen.value = this.omen;
    this.dome.position.copy(camera.position);
    this.storm += (this.stormTarget - this.storm) * Math.min(1, dt * 3);
    this.stormTarget = Math.max(0, this.stormTarget - dt * 0.45);
    this.bolt *= Math.exp(-dt * 9);
    this.material.uniforms.uStorm.value = this.storm;
    this.material.uniforms.uBolt.value = this.bolt;
    const t = shared.uTime.value;
    for (const g of this.islands) {
      g.position.y = g.userData.y + Math.sin(t * 0.35 + g.userData.phase) * 1.4;
      g.rotation.y = t * 0.02 + g.userData.phase;
    }
  }
}
