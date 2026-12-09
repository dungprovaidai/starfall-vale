// Sun, ambient light and a fixed pool of point lights (a fixed count avoids shader rebuilds).
import * as THREE from 'three';

export const SUN_LIGHT_DIR = new THREE.Vector3(-0.5, 0.66, 0.56).normalize();

export class Lights {
  constructor(scene) {
    this.hemi = new THREE.HemisphereLight(0xa9b4ff, 0x8a5a6e, 1.55);
    this.sun = new THREE.DirectionalLight(0xffd0a6, 2.7);
    this.sun.castShadow = true;
    const sh = this.sun.shadow;
    sh.mapSize.set(2048, 2048);
    sh.camera.near = 1;
    sh.camera.far = 150;
    sh.camera.left = sh.camera.bottom = -38;
    sh.camera.right = sh.camera.top = 38;
    sh.bias = -0.0004;
    sh.normalBias = 0.04;
    this.fill = new THREE.DirectionalLight(0x7f8cff, 0.7);
    this.fill.position.set(0.7, 0.25, -0.6);
    scene.add(this.hemi, this.sun, this.sun.target, this.fill);
    this.pool = [];
    for (let i = 0; i < 6; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 20, 1.6);
      scene.add(l);
      this.pool.push({ light: l, held: false, t: 0, dur: 0, peak: 0 });
    }
    this.storm = 0;
  }

  setShadowSize(size) {
    const sh = this.sun.shadow;
    if (sh.mapSize.x === size) return;
    sh.mapSize.set(size, size);
    sh.map?.dispose();
    sh.map = null;
  }

  slot() {
    let best = null;
    for (const s of this.pool) {
      if (s.held) continue;
      const remaining = s.dur ? (1 - s.t / s.dur) * s.peak : 0;
      if (!best || remaining < best.remaining) best = { s, remaining };
    }
    return best?.s || null;
  }

  flash(pos, color, intensity = 80, distance = 25, duration = 0.5) {
    const s = this.slot();
    if (!s) return;
    s.light.position.copy(pos);
    s.light.color.set(color);
    s.light.distance = distance;
    s.peak = intensity;
    s.t = 0;
    s.dur = duration;
    s.light.intensity = intensity;
  }

  // a light that follows an effect until released
  hold(color, intensity, distance) {
    const s = this.slot();
    if (!s) return { set() {}, release() {} };
    s.held = true;
    s.dur = 0;
    s.light.color.set(color);
    s.light.distance = distance;
    s.light.intensity = intensity;
    return {
      set(pos, k = intensity, d) {
        s.light.position.copy(pos);
        s.light.intensity = k;
        if (d) s.light.distance = d;
      },
      release() {
        s.held = false;
        s.peak = s.light.intensity;
        s.t = 0;
        s.dur = 0.35;
      },
    };
  }

  update(dt, focus, storm) {
    for (const s of this.pool) {
      if (s.held || !s.dur) continue;
      s.t += dt;
      const k = Math.max(0, 1 - s.t / s.dur);
      s.light.intensity = s.peak * k * k;
      if (k === 0) s.dur = 0;
    }
    // follow the player, snapped to shadow texels to avoid shimmering edges
    const texel = 76 / this.sun.shadow.mapSize.x;
    const x = Math.round(focus.x / texel) * texel, z = Math.round(focus.z / texel) * texel;
    this.sun.target.position.set(x, 0, z);
    this.sun.position.set(x, 0, z).addScaledVector(SUN_LIGHT_DIR, 70);
    this.sun.intensity = 2.7 * (1 - storm * 0.72);
    this.hemi.intensity = 1.55 * (1 - storm * 0.45);
  }

  clear() {
    for (const s of this.pool) {
      s.held = false;
      s.dur = 0;
      s.light.intensity = 0;
    }
  }
}
