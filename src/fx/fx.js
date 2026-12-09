// Screen-level feedback: shockwaves, lensing, flashes, impact frames and camera shake.
import * as THREE from 'three';
import { clamp, ease } from '../core/utils.js';

const v = new THREE.Vector3();
const ringGeo = new THREE.RingGeometry(0.82, 1, 72, 1);
ringGeo.rotateX(-Math.PI / 2);

const ringMat = (color) => new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  side: THREE.DoubleSide,
  blending: THREE.AdditiveBlending,
  uniforms: { color: { value: new THREE.Color(color) }, k: { value: 1 } },
  vertexShader: 'varying float vR; varying float vA; void main(){ vR = length(position.xz); vA = atan(position.z, position.x); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
  fragmentShader: 'uniform vec3 color; uniform float k; varying float vR; varying float vA; void main(){ float t = clamp((vR - 0.82)/0.18, 0.0, 1.0); float streak = 0.75 + 0.25*sin(vA*46.0) * sin(vA*17.0 + 2.0); gl_FragColor = vec4(color*(1.0 + pow(t, 6.0)), pow(t, 2.2)*k*streak); }',
});

export class Effects {
  constructor(game, scene) {
    this.game = game;
    this.scene = scene;
    this.shocks = [];
    this.rings = [];
    this.holes = new Set();
    this.trauma = 0;
    this.flashColor = new THREE.Color(1, 1, 1);
    this.flashA = 0;
    this.flashDecay = 5;
    this.impactT = 0;
    this.impactDur = 0;
    this.aberr = 0;
    this.rays = 0;
    this.raysDecay = 1;
    this.rayWorld = new THREE.Vector3();
    this.pool = [];
  }

  // `pos` makes the shake fall off with distance
  shake(amount, pos = null) {
    if (pos) {
      const d = this.game.camera.position.distanceTo(pos);
      amount *= clamp(1.25 - d / 70, 0.12, 1);
    }
    this.trauma = Math.min(1, this.trauma + amount);
  }

  flash(color, alpha, decay = 5) {
    if (alpha < this.flashA) return;
    this.flashColor.set(color);
    this.flashA = alpha;
    this.flashDecay = decay;
  }

  impact(duration = 0.14, tint = 0x6a4cff) {
    if (this.game.settings.flashes === false) return;
    this.impactT = this.impactDur = duration;
    this.game.pipeline.final.uniforms.uImpactTint.value.set(tint);
  }

  godRays(pos, strength, decay = 0.8) {
    this.rayWorld.copy(pos);
    this.rays = strength;
    this.raysDecay = decay;
  }

  // expanding distortion wave plus a bright ring on the ground
  shockwave(pos, radius, { strength = 1, duration = 0.6, color = 0xffc890, ground = true, screen = true } = {}) {
    if (screen) this.shocks.push({ pos: new THREE.Vector3().copy(pos), radius, strength, t: 0, duration });
    if (this.shocks.length > 8) this.shocks.shift();
    if (ground) {
      const gy = this.game.terrain.height(pos.x, pos.z);
      if (pos.y - gy < radius * 0.8) {
        const mesh = this.pool.pop() || new THREE.Mesh(ringGeo, ringMat(color));
        mesh.material.uniforms.color.value.set(color).multiplyScalar(1.8);
        mesh.position.set(pos.x, Math.max(gy, -1.1) + 0.25, pos.z);
        mesh.renderOrder = 16;
        this.scene.add(mesh);
        this.rings.push({ mesh, radius, t: 0, duration: duration * 0.9 });
      }
      this.game.vegetation.wave(pos, radius * 2.4, Math.min(1.4, strength));
    }
  }

  addHole(hole) {
    this.holes.add(hole);
    return () => this.holes.delete(hole);
  }

  // combined effect for a typical detonation
  blast(pos, radius, color, { shake = 0.4, smoke = true, sound = 'explosion', volume = 1 } = {}) {
    const G = this.game;
    const P = G.particles;
    G.lights.flash(pos, color, 30 * radius, radius * 7, 0.55);
    this.shake(shake, pos);
    this.shockwave(pos, radius * 2.2, { strength: Math.min(1.5, radius / 4), color });
    this.aberr = Math.max(this.aberr, 0.02);
    P.emit(0, pos, v.set(0, 0, 0), { life: 0.18, size: radius * 1.3, end: radius * 2.4, color: 0xfff2d8, intensity: 1.5 });
    P.emit(7, pos, v.set(0, 0, 0), { life: 0.22, size: radius * 2.6, end: radius * 4.2, color, intensity: 2 });
    P.emit(8, pos, v.set(0, 0, 0), { life: 0.4, size: radius, end: radius * 4.4, color, intensity: 1.4 });
    if (smoke) P.smoke(pos, 0x3d2c4c, radius * 0.62, Math.min(22, 6 + radius * 2.5), 2.5);
    G.audio.play(sound, { pos, volume, rate: clamp(1.35 - radius * 0.07, 0.55, 1.35), reverb: 0.45, throttle: 0.05 });
  }

  update(dt, realDt) {
    const u = this.game.pipeline.combine.uniforms;
    const cam = this.game.camera;
    const f = this.game.pipeline.final.uniforms;
    for (let i = this.shocks.length - 1; i >= 0; i--) {
      this.shocks[i].t += dt;
      if (this.shocks[i].t >= this.shocks[i].duration) this.shocks.splice(i, 1);
    }
    const halfTan = Math.tan((cam.fov * Math.PI) / 360);
    for (let i = 0; i < 8; i++) {
      const s = this.shocks[i];
      u.uShock.value[i].set(0, 0, 0, 0);
      if (!s) continue;
      v.copy(s.pos).applyMatrix4(cam.matrixWorldInverse);
      const dist = -v.z;
      if (dist < -s.radius) continue;
      const k = s.t / s.duration;
      const worldR = s.radius * ease.out(k);
      const screenR = clamp(worldR / (Math.max(dist, 2.5) * halfTan * 2), 0, 1.6);
      v.copy(s.pos).project(cam);
      if (dist < 0.5) v.set(0, 0, 0);
      u.uShock.value[i].set(v.x * 0.5 + 0.5, v.y * 0.5 + 0.5, screenR, 0.045 * s.strength * (1 - k) * (1 - k) * clamp(25 / Math.max(dist, 1), 0.25, 1));
    }
    let h = 0;
    for (const hole of this.holes) {
      if (h >= 3) break;
      v.copy(hole.pos).applyMatrix4(cam.matrixWorldInverse);
      const dist = -v.z;
      if (dist < 0.8) continue;
      v.copy(hole.pos).project(cam);
      const r = hole.radius / (dist * halfTan * 2);
      u.uHole.value[h++].set(v.x * 0.5 + 0.5, v.y * 0.5 + 0.5, Math.min(r, 0.5), hole.strength);
    }
    for (; h < 3; h++) u.uHole.value[h].set(0, 0, 0, 0);

    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.t += dt;
      const k = Math.min(1, r.t / r.duration);
      const s = r.radius * ease.out(k);
      r.mesh.scale.set(s, 1, s);
      r.mesh.material.uniforms.k.value = (1 - k) * 0.9;
      if (k >= 1) {
        this.scene.remove(r.mesh);
        this.pool.push(r.mesh);
        this.rings.splice(i, 1);
      }
    }

    this.trauma = Math.max(0, this.trauma - realDt * 1.35);
    this.flashA = Math.max(0, this.flashA - this.flashA * this.flashDecay * realDt - realDt * 0.08);
    this.impactT = Math.max(0, this.impactT - realDt);
    this.aberr = Math.max(0, this.aberr - this.aberr * 4 * realDt);
    this.rays = Math.max(0, this.rays - this.raysDecay * dt);

    const flashScale = this.game.settings.flashes === false ? 0.25 : 1;
    f.uFlash.value.set(this.flashColor.r, this.flashColor.g, this.flashColor.b, this.flashA * flashScale);
    f.uImpact.value = this.impactT > 0 ? Math.min(1, (this.impactT / this.impactDur) * 1.8) : 0;
    f.uAberr.value = 0.004 + this.aberr * flashScale;
    f.uRays.value = 0;
    if (this.rays > 0.001) {
      v.copy(this.rayWorld).project(cam);
      if (v.z < 1 && Math.abs(v.x) < 1.6 && Math.abs(v.y) < 1.6) {
        f.uRayPos.value.set(v.x * 0.5 + 0.5, v.y * 0.5 + 0.5);
        f.uRays.value = this.rays;
      }
    }
  }

  clear() {
    this.shocks.length = 0;
    for (const r of this.rings) {
      this.scene.remove(r.mesh);
      this.pool.push(r.mesh);
    }
    this.rings.length = 0;
    this.holes.clear();
    this.trauma = this.flashA = this.impactT = this.aberr = this.rays = 0;
  }
}
