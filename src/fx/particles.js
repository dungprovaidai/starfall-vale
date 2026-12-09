// GPU particles: motion is computed analytically in the vertex shader, so the CPU only
// writes a particle once when it is born. Time is simulation time, so slow motion just works.
import * as THREE from 'three';
import { rand, randomDir, TAU } from '../core/utils.js';
import { NOISE } from '../render/glsl.js';

export const P = { glow: 0, smoke: 1, spark: 2, flame: 3, chip: 4, leaf: 5, snow: 6, star: 7, ring: 8, implode: 9 };

const VS = /* glsl */ `
attribute vec3 aStart, aVel;
attribute vec4 aTime, aColor, aExtra;
uniform float uTime;
varying vec2 vUv;
varying vec4 vColor;
varying float vType, vLife, vSeed;
void main(){
  float age = uTime - aTime.x;
  float t = age / aTime.y;
  if (t < 0.0 || t >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float type = aExtra.x, drag = aExtra.y, grav = aExtra.z, seed = aExtra.w;
  vec3 p, vel;
  if (type > 8.5) {
    // spiral into a point stored in aVel
    vec3 off = aStart - aVel;
    float k = 1.0 - t*t;
    float a = t*t*(4.0 + seed*3.0);
    float c = cos(a), s = sin(a);
    off.xz = mat2(c, -s, s, c)*off.xz;
    p = aVel + off*k;
    vel = -off*2.0*t/aTime.y;
  } else {
    float f = drag > 0.001 ? (1.0 - exp(-drag*age))/drag : age;
    p = aStart + aVel*f;
    p.y += 0.5*grav*age*age;
    vel = aVel*exp(-drag*age);
    vel.y += grav*age;
    if (type > 4.5 && type < 6.5) {
      p.x += sin(age*3.0 + seed*40.0)*0.35*min(age, 1.0);
      p.z += cos(age*2.3 + seed*17.0)*0.35*min(age, 1.0);
    }
  }
  float size = mix(aTime.z, aTime.w, sqrt(t));
  vec4 mv = viewMatrix * vec4(p, 1.0);
  vec2 corner = position.xy;
  if (abs(type - 2.0) < 0.5 || type > 8.5) {
    vec2 d = (viewMatrix * vec4(vel, 0.0)).xy;
    float sp = length(d);
    d = sp > 0.001 ? d/sp : vec2(0.0, 1.0);
    float stretch = clamp(length(vel)*0.11, 1.0, 7.0);
    mv.xy += d*corner.y*size*stretch + vec2(-d.y, d.x)*corner.x*size*0.32;
  } else {
    float spin = (type == 1.0 || type == 4.0 || type == 5.0 || type == 6.0) ? age*(seed - 0.5)*5.0 : 0.0;
    float a = (type == 7.0 || type == 3.0) ? (seed - 0.5)*0.5 : seed*6.283 + spin;
    float c = cos(a), s = sin(a);
    vec2 q = mat2(c, s, -s, c)*corner;
    if (type == 5.0) q.x *= 0.35 + 0.65*abs(sin(age*5.0 + seed*30.0));
    mv.xy += q*size;
  }
  gl_Position = projectionMatrix * mv;
  vUv = corner*2.0;
  vColor = aColor;
  vType = type;
  vLife = t;
  vSeed = seed;
}
`;

const FS = /* glsl */ `
uniform float uTime;
varying vec2 vUv;
varying vec4 vColor;
varying float vType, vLife, vSeed;
${NOISE}
void main(){
  vec2 uv = vUv;
  float r = length(uv);
  vec3 col = vColor.rgb;
  float a = vColor.a;
  float t = vLife;
  float fade = smoothstep(0.0, 0.08, t) * (1.0 - smoothstep(0.55, 1.0, t));
  if (vType < 0.5) {
    a *= exp(-r*r*4.5) * fade;
    col *= 1.0 + exp(-r*r*18.0)*0.8;
  } else if (vType < 1.5) {
    // two-tone cel smoke that erodes away
    float n = vnoise(vec3(uv*2.3 + vSeed*31.0, t*1.6));
    float n2 = vnoise(vec3(uv*5.0 + vSeed*11.0, t*2.0));
    float edge = r + (n - 0.5)*0.75 + (n2 - 0.5)*0.25;
    float body = smoothstep(0.92, 0.78, edge);
    float erode = smoothstep(t*1.15 - 0.45, t*1.15 - 0.25, n);
    a *= body * erode * (1.0 - smoothstep(0.7, 1.0, t));
    float lit = smoothstep(-0.08, 0.08, uv.y*0.55 + (n - 0.5) - 0.02);
    col *= mix(0.55, 1.08, lit);
  } else if (vType < 2.5 || vType > 8.5) {
    float d = abs(uv.x) + uv.y*uv.y*0.35;
    a *= smoothstep(1.0, 0.0, d) * (1.0 - smoothstep(0.6, 1.0, t));
    col = mix(col, vec3(max(col.r, max(col.g, col.b))), smoothstep(0.45, 0.0, d)*0.75);
  } else if (vType < 3.5) {
    // anime flame tongue: hard-edged bands from white core to deep tint
    vec2 q = uv;
    q.x *= 1.0 + max(q.y, 0.0)*1.3;
    float n = vnoise(vec3(q.x*2.4 + vSeed*17.0, q.y*2.0 - t*4.0, vSeed*9.0));
    float d = length(q*vec2(1.15, 0.9)) + (n - 0.5)*0.9;
    float body = smoothstep(0.95 - t*0.5, 0.8 - t*0.5, d);
    float core = smoothstep(0.5 - t*0.6, 0.4 - t*0.6, d + uv.y*0.25);
    a *= body * (1.0 - smoothstep(0.65, 1.0, t));
    vec3 hot = vec3(max(col.r, max(col.g, col.b))) * 1.25;
    col = mix(col*mix(1.0, 0.3, t), hot, core);
  } else if (vType < 4.5) {
    float d = max(abs(uv.x)*1.1 + uv.y*0.45, -uv.y*1.1);
    if (d > 0.72) discard;
    col *= uv.x > 0.0 ? 1.1 : 0.7;
    a *= 1.0 - smoothstep(0.75, 1.0, t);
  } else if (vType < 5.5) {
    float d = length(uv*vec2(1.7, 1.0)) + abs(uv.x)*0.5;
    if (d > 0.95) discard;
    col *= abs(uv.x) < 0.06 ? 0.7 : (uv.x > 0.0 ? 1.12 : 0.9);
    a *= 1.0 - smoothstep(0.7, 1.0, t);
  } else if (vType < 6.5) {
    float an = atan(uv.y, uv.x);
    float arm = pow(abs(cos(an*3.0)), 12.0);
    a *= (smoothstep(0.35, 0.1, r) + arm*smoothstep(1.0, 0.2, r)) * fade;
  } else if (vType < 7.5) {
    float s = max(0.0, 1.0 - abs(uv.x)*9.0 - abs(uv.y)) + max(0.0, 1.0 - abs(uv.y)*9.0 - abs(uv.x));
    s += exp(-r*r*14.0);
    a *= s * (0.65 + 0.35*sin(uTime*18.0 + vSeed*60.0)) * fade;
  } else {
    float w = 0.05 + t*0.05;
    a *= smoothstep(w*2.0, 0.0, abs(r - 0.82)) * (1.0 - t);
  }
  if (a < 0.004) discard;
  gl_FragColor = vec4(col, a);
}
`;

class Layer {
  constructor(scene, capacity, blending, timeUniform, viewSpace) {
    const base = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = base.index;
    geo.setAttribute('position', base.attributes.position);
    this.attr = {};
    for (const [name, size] of [['aStart', 3], ['aVel', 3], ['aTime', 4], ['aColor', 4], ['aExtra', 4]]) {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(capacity * size), size);
      a.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute(name, a);
      this.attr[name] = a;
    }
    this.attr.aTime.array.fill(-100);
    geo.instanceCount = capacity;
    const params = { vertexShader: VS, fragmentShader: FS, uniforms: { uTime: timeUniform }, transparent: true, depthWrite: false };
    if (blending === 'add') {
      params.blending = viewSpace ? THREE.CustomBlending : THREE.AdditiveBlending;
      if (viewSpace) Object.assign(params, { blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
    }
    this.mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial(params));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = blending === 'add' ? 20 : 10;
    scene.add(this.mesh);
    this.capacity = capacity;
    this.head = 0;
    this.from = 0;
    this.written = 0;
  }

  write(time, pos, vel, life, s0, s1, color, alpha, type, drag, gravity) {
    const i = this.head;
    this.head = (i + 1) % this.capacity;
    this.written++;
    const A = this.attr;
    A.aStart.array[i * 3] = pos.x; A.aStart.array[i * 3 + 1] = pos.y; A.aStart.array[i * 3 + 2] = pos.z;
    A.aVel.array[i * 3] = vel.x; A.aVel.array[i * 3 + 1] = vel.y; A.aVel.array[i * 3 + 2] = vel.z;
    const k = i * 4;
    A.aTime.array[k] = time; A.aTime.array[k + 1] = life; A.aTime.array[k + 2] = s0; A.aTime.array[k + 3] = s1;
    A.aColor.array[k] = color.r; A.aColor.array[k + 1] = color.g; A.aColor.array[k + 2] = color.b; A.aColor.array[k + 3] = alpha;
    A.aExtra.array[k] = type; A.aExtra.array[k + 1] = drag; A.aExtra.array[k + 2] = gravity; A.aExtra.array[k + 3] = Math.random();
  }

  flush() {
    if (!this.written) return;
    for (const a of Object.values(this.attr)) {
      a.clearUpdateRanges();
      if (this.written < this.capacity && this.from + this.written <= this.capacity) a.addUpdateRange(this.from * a.itemSize, this.written * a.itemSize);
      a.needsUpdate = true;
    }
    this.from = this.head;
    this.written = 0;
  }

  clear() {
    this.attr.aTime.array.fill(-100);
    this.attr.aTime.clearUpdateRanges();
    this.attr.aTime.needsUpdate = true;
    this.written = 0;
    this.from = this.head;
  }
}

const c = new THREE.Color();
const v = new THREE.Vector3();
const pt = new THREE.Vector3();

export class Particles {
  constructor(scene, { add = 7000, alpha = 4500, viewSpace = false } = {}) {
    this.time = { value: 0 };
    this.add = new Layer(scene, add, 'add', this.time, viewSpace);
    this.alpha = new Layer(scene, alpha, 'normal', this.time, viewSpace);
    this.density = 1;
  }

  update(dt) {
    this.time.value += dt;
    this.add.flush();
    this.alpha.flush();
  }

  clear() {
    this.add.clear();
    this.alpha.clear();
  }

  // generic emitter. `intensity` pushes additive colours into bloom range.
  emit(type, pos, vel, { life = 1, size = 0.3, end = null, color = 0xffffff, alpha = 1, drag = 0, gravity = 0, intensity = 1, additive = null, delay = 0 } = {}) {
    const isAdd = additive ?? (type === P.glow || type === P.spark || type === P.star || type === P.ring || type === P.implode || type === P.flame);
    c.set(color).multiplyScalar(intensity);
    (isAdd ? this.add : this.alpha).write(this.time.value + delay, pos, vel, life, size, end ?? size, c, alpha, type, drag, gravity);
  }

  count(n) { return Math.max(1, Math.round(n * this.density)); }

  // ---- ready-made effects -------------------------------------------------
  dust(pos, color = 0xbfb0c8, scale = 1, n = 3) {
    for (let i = 0; i < this.count(n); i++) {
      randomDir(v).multiplyScalar(rand(0.4, 1.8) * scale);
      v.y = Math.abs(v.y) * 0.5 + 0.25;
      pt.set(pos.x + rand(-0.35, 0.35) * scale, pos.y + rand(-0.2, 0.3) * scale, pos.z + rand(-0.35, 0.35) * scale);
      this.emit(P.smoke, pt, v, { life: rand(1.1, 2.4), size: rand(0.35, 0.7) * scale, end: rand(1.2, 2.1) * scale, color, alpha: 0.72, drag: 1.6, gravity: -0.15 });
    }
  }

  smoke(pos, color = 0x4a3a58, scale = 1, n = 6, rise = 2.2) {
    for (let i = 0; i < this.count(n); i++) {
      randomDir(v).multiplyScalar(rand(0.2, 1.1) * scale);
      v.y = rand(0.4, 1) * rise;
      pt.set(pos.x + rand(-0.4, 0.4) * scale, pos.y + rand(-0.2, 0.4) * scale, pos.z + rand(-0.4, 0.4) * scale);
      this.emit(P.smoke, pt, v, { life: rand(1.8, 3.6), size: rand(0.5, 1) * scale, end: rand(1.7, 3) * scale, color, alpha: 0.85, drag: 0.7, gravity: 0.25, delay: Math.random() * 0.15 });
    }
  }

  sparks(pos, color, n = 20, speed = 10, size = 0.12, gravity = -12, intensity = 3) {
    for (let i = 0; i < this.count(n); i++) {
      randomDir(v).multiplyScalar(rand(0.3, 1) * speed);
      v.y += speed * 0.2;
      this.emit(P.spark, pos, v, { life: rand(0.35, 1.1), size: size * rand(0.7, 1.5), end: size * 0.4, color, drag: 1.4, gravity, intensity });
    }
  }

  stars(pos, color, n = 10, spread = 1, size = 0.25, intensity = 2.5) {
    for (let i = 0; i < this.count(n); i++) {
      randomDir(v);
      pt.copy(v).multiplyScalar(Math.random() * spread).add(pos);
      v.multiplyScalar(rand(0.1, 0.8));
      this.emit(P.star, pt, v, { life: rand(0.4, 1.2), size: size * rand(0.6, 1.4), end: size * 0.2, color, intensity, delay: Math.random() * 0.2 });
    }
  }

  fire(pos, radius, height, n = 3, color = 0xff7326, scale = 1) {
    for (let i = 0; i < this.count(n); i++) {
      pt.set(pos.x + rand(-radius, radius), pos.y + rand(-height, height), pos.z + rand(-radius, radius));
      v.set(rand(-0.3, 0.3), rand(0.8, 2.2), rand(-0.3, 0.3));
      this.emit(P.flame, pt, v, { life: rand(0.45, 0.9), size: rand(0.55, 1.05) * scale, end: 0.2 * scale, color, intensity: 2.2, alpha: 0.85 });
      if (Math.random() < 0.25) this.emit(P.spark, pt, v.set(rand(-1, 1), rand(2, 5), rand(-1, 1)), { life: rand(0.6, 1.4), size: 0.05, color: 0xffc060, intensity: 3, drag: 0.5 });
    }
  }

  // radial fireball burst
  blaze(pos, radius, n, color = 0xff6a1e, intensity = 2.4) {
    for (let i = 0; i < this.count(n); i++) {
      randomDir(v);
      pt.copy(v).multiplyScalar(rand(0, radius * 0.35)).add(pos);
      v.multiplyScalar(rand(0.6, 2.6) * radius);
      v.y = Math.abs(v.y) * 0.8 + 0.5;
      this.emit(P.flame, pt, v, { life: rand(0.4, 0.95), size: rand(0.5, 0.9) * radius * 0.55, end: rand(0.8, 1.4) * radius * 0.5, color, intensity, drag: 3.6, delay: Math.random() * 0.07 });
    }
  }

  chips(pos, color, n = 8, speed = 5, size = 0.12, base = null) {
    for (let i = 0; i < this.count(n); i++) {
      randomDir(v).multiplyScalar(rand(0.3, 1) * speed);
      v.y = Math.abs(v.y) + 1;
      if (base) v.addScaledVector(base, 0.45);
      this.emit(P.chip, pos, v, { life: rand(0.7, 1.7), size: size * rand(0.6, 2), color, drag: 0.5, gravity: -14 });
    }
  }

  leaves(pos, color, n = 10, base = null, spread = 0.6) {
    for (let i = 0; i < this.count(n); i++) {
      randomDir(v);
      pt.copy(v).multiplyScalar(spread).add(pos);
      v.multiplyScalar(rand(1, 5));
      if (base) v.addScaledVector(base, 0.35);
      this.emit(P.leaf, pt, v, { life: rand(2, 4.2), size: rand(0.14, 0.28), color, drag: 1.5, gravity: -1.1 });
    }
  }

  splash(pos, scale = 1) {
    for (let i = 0; i < this.count(14 * scale); i++) {
      v.set(rand(-2, 2) * scale, rand(2, 7) * scale, rand(-2, 2) * scale);
      this.emit(P.spark, pos, v, { life: rand(0.4, 0.9), size: 0.09 * scale, color: 0xcdf4ff, intensity: 1.3, gravity: -16 });
    }
    for (let i = 0; i < 3; i++) {
      v.set(rand(-0.6, 0.6), rand(0.5, 1.5), rand(-0.6, 0.6));
      this.emit(P.smoke, pos, v, { life: rand(0.6, 1.1), size: 0.4 * scale, end: 1.3 * scale, color: 0xdff6ff, alpha: 0.75, drag: 1.5, gravity: -2 });
    }
  }

  // energy streaming into a point
  gather(center, radius, color, n = 6, size = 0.07, life = 0.6, intensity = 3) {
    for (let i = 0; i < this.count(n); i++) {
      randomDir(v).multiplyScalar(radius * rand(0.6, 1.2)).add(center);
      this.emit(P.implode, v, center, { life: life * rand(0.7, 1.3), size, end: size * 0.5, color, intensity });
    }
  }

  // ring of dust racing outwards over the ground
  groundRing(pos, radius, color, n = 28, heightAt = null) {
    for (let i = 0; i < this.count(n); i++) {
      const a = (i / n) * TAU + rand(-0.1, 0.1);
      v.set(Math.cos(a), 0.08, Math.sin(a));
      pt.copy(v).multiplyScalar(radius * 0.25).add(pos);
      if (heightAt) pt.y = heightAt(pt.x, pt.z) + 0.35;
      v.multiplyScalar(radius * rand(1.9, 2.6));
      this.emit(P.smoke, pt, v, { life: rand(0.9, 1.7), size: radius * 0.14, end: radius * 0.42, color, alpha: 0.8, drag: 2.6, gravity: 0.1 });
    }
  }
}
