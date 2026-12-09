import * as THREE from 'three';
import { mesh, additiveShader, v3, detonate } from './common.js';
import { P } from '../fx/particles.js';
import { rand, randomDir, TAU, UP } from '../core/utils.js';

// Lightning. One bolt, then forked chains, a cluster, a field of crawling charge, and at full
// charge a storm of thirty strikes ending in one colossal bolt.

// jagged polyline by midpoint displacement
function jagged(a, b, offset, depth = 5) {
  let pts = [a.clone(), b.clone()];
  for (let d = 0; d < depth; d++) {
    const next = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const mid = v3().addVectors(pts[i], pts[i + 1]).multiplyScalar(0.5);
      randomDir(tmp).multiplyScalar(offset);
      tmp.y *= 0.4;
      mid.add(tmp);
      next.push(mid, pts[i + 1]);
    }
    pts = next;
    offset *= 0.55;
  }
  return pts;
}

const tmp = v3(), side = v3(), view = v3(), seg = v3();

function ribbon(paths, camera, width) {
  const pos = [], uv = [], idx = [];
  for (const { pts, scale } of paths) {
    const base = pos.length / 3;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      seg.subVectors(pts[Math.min(i + 1, pts.length - 1)], pts[Math.max(i - 1, 0)]).normalize();
      view.subVectors(camera.position, p).normalize();
      side.crossVectors(seg, view).normalize();
      const taper = 1 - (i / pts.length) * (scale < 1 ? 0.85 : 0.25);
      const w = width * scale * taper;
      pos.push(p.x - side.x * w, p.y - side.y * w, p.z - side.z * w, p.x + side.x * w, p.y + side.y * w, p.z + side.z * w);
      uv.push(0, i / pts.length, 1, i / pts.length);
      if (i < pts.length - 1) {
        const k = base + i * 2;
        idx.push(k, k + 1, k + 2, k + 2, k + 1, k + 3);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

const boltMaterial = (color, intensity, sharp) => additiveShader({
  side: THREE.DoubleSide,
  uniforms: { uColor: { value: new THREE.Color(color).multiplyScalar(intensity) }, uAlpha: { value: 1 }, uSharp: { value: sharp } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
  fragmentShader: 'uniform vec3 uColor; uniform float uAlpha, uSharp; varying vec2 vUv; void main(){ float x = abs(vUv.x - 0.5)*2.0; gl_FragColor = vec4(uColor, pow(max(1.0 - x, 0.0), uSharp)*uAlpha); }',
});

export class Bolt {
  constructor(game, from, to, { width = 0.3, branches = 7, life = 0.3, color = 0x6a8cff } = {}) {
    this.game = game;
    this.from = from.clone();
    this.to = to.clone();
    this.width = width;
    this.branches = branches;
    this.life = life;
    this.t = 0;
    this.glow = mesh(game.scene, new THREE.BufferGeometry(), boltMaterial(color, 1.8, 2.2), 18);
    this.core = mesh(game.scene, new THREE.BufferGeometry(), boltMaterial(0xf2f6ff, 3.6, 0.7), 19);
    this.regen = 0;
    this.shape();
  }

  shape() {
    const len = this.from.distanceTo(this.to);
    const main = jagged(this.from, this.to, len * 0.09);
    const paths = [{ pts: main, scale: 1 }];
    for (let i = 0; i < this.branches; i++) {
      const at = 2 + Math.floor(Math.random() * (main.length - 6));
      const start = main[at];
      const end = v3().subVectors(this.to, this.from).normalize().multiplyScalar(len * rand(0.1, 0.28));
      end.x += rand(-1, 1) * len * 0.13;
      end.y += rand(-0.4, 1) * len * 0.05;
      end.z += rand(-1, 1) * len * 0.13;
      end.add(start);
      paths.push({ pts: jagged(start, end, len * 0.035, 4), scale: rand(0.3, 0.55) });
    }
    this.glow.geometry.dispose();
    this.core.geometry.dispose();
    this.glow.geometry = ribbon(paths, this.game.camera, this.width * 3.4);
    this.core.geometry = ribbon(paths, this.game.camera, this.width * 0.55);
  }

  update(dt) {
    this.t += dt;
    this.regen += dt;
    if (this.regen > 0.07) {
      this.regen = 0;
      this.shape();
    }
    const k = 1 - this.t / this.life;
    const flicker = Math.sin(this.t * 95) > -0.3 ? 1 : 0.35;
    this.glow.material.uniforms.uAlpha.value = Math.max(0, k) * flicker;
    this.core.material.uniforms.uAlpha.value = Math.min(1, Math.max(0, k * 1.8)) * flicker;
    if (this.t >= this.life) {
      this.dispose();
      return false;
    }
    return true;
  }

  dispose() {
    for (const m of [this.glow, this.core]) {
      this.game.scene.remove(m);
      m.geometry.dispose();
      m.material.dispose();
    }
  }
}

// bolts per stage and how far they scatter
const STRIKES = [1, 1, 5, 10, 30];
const SPREAD = [0, 0, 6, 9, 15];
const CHAINS = [0, 4, 3, 3, 2];

export default {
  id: 'lightning', name: 'Lightning Strike', color: '#5a7cff', color2: '#fff2a0', points: 7,

  area(stage, size) { return [2.8, 6.5, 8.5, 12, 18][stage] * size; },

  cast(game, { origin, target, power, radius, size, stage }) {
    const bolts = [];
    const queue = [];
    const strikes = STRIKES[stage];
    const storm = stage === 4;
    for (let i = 0; i < strikes; i++) {
      const a = i * 2.4 + rand(-0.3, 0.3);
      const d = i === 0 ? 0 : (storm ? Math.sqrt(i / strikes) : rand(0.35, 1)) * SPREAD[stage] * size;
      const when = i === 0 ? 0.1 : storm ? 0.25 + (i / strikes) * 2.5 : 0.22 + i * 0.13;
      queue.push({ t: when, p: v3(target.x + Math.cos(a) * d, target.y, target.z + Math.sin(a) * d), kind: i === 0 && !storm ? 'main' : 'minor' });
    }
    if (storm) queue.push({ t: 3.35, p: target.clone(), kind: 'colossal' });
    const end = queue[queue.length - 1].t;
    let t = 0;
    let fieldLeft = stage === 3 ? 2.6 : storm ? 4.6 : 0;
    let fieldClock = end;
    game.sky.stormTarget = 1 + stage * 0.08;
    // spark leaping from the staff into the clouds
    bolts.push(new Bolt(game, origin, v3(target.x * 0.4 + origin.x * 0.6, origin.y + 22, target.z * 0.4 + origin.z * 0.6), { width: 0.05 + stage * 0.025, branches: 3 + stage, life: 0.22 + stage * 0.06 }));
    game.audio.play('zap', { volume: 0.6, rate: 1.5 - stage * 0.18 });
    const gy = () => game.terrain.height(target.x, target.z) + 0.2;
    const mark = this.area(stage, size);
    game.circles.spawn(v3(target.x, gy(), target.z), UP, { color: 0x6a88ff, points: 7, radius: mark * 0.9, duration: end + 0.5, spin: 3 - stage * 0.5, intensity: 2.2 - stage * 0.2, fadeIn: 0.1 });
    if (stage >= 3) game.circles.spawn(v3(target.x, target.y + 24, target.z), v3(0, -1, 0), { color: 0xa0b0ff, points: 8, radius: mark * 1.1, duration: end + 0.8, spin: -0.8, intensity: 2.4, variant: 1 });
    if (storm) {
      game.audio.play('thunder', { volume: 0.9, rate: 0.45, reverb: 0.7 });
      game.audio.play('riser', { volume: 0.5, rate: 0.95 });
    }

    const arcTo = (from, p, dmg) => {
      const at = p.pos.clone();
      bolts.push(new Bolt(game, from, at, { width: 0.05, branches: 2, life: rand(0.2, 0.42) }));
      game.particles.sparks(at, 0xbcd0ff, 8, 7, 0.05);
      game.pieces.ignite(p);
      game.pieces.damage(p, dmg, v3(rand(-3, 3), rand(2, 6), rand(-3, 3)));
    };

    // fall straight down onto whatever is there (roofs, treetops, ground)
    const surface = (point) => {
      const high = v3(point.x, Math.min(110, point.y + 45), point.z);
      const down = game.physics.raycast(high, v3(0, -1, 0), 130);
      return down ? v3(point.x, down.point.y, point.z) : v3(point.x, game.terrain.height(point.x, point.z), point.z);
    };

    const strike = (point, kind) => {
      const hit = surface(point);
      const main = kind === 'main';
      const colossal = kind === 'colossal';
      if ((main || colossal) && Math.abs(hit.y - point.y) > 6) hit.copy(point);
      const sky = v3(hit.x + rand(-9, 9), hit.y + 46 + (colossal ? 30 : 0), hit.z + rand(-9, 9));
      const big = colossal ? 3.4 : main ? 1 + stage * 0.15 : 0.72;
      bolts.push(new Bolt(game, sky, hit, { width: 0.36 * big * Math.sqrt(size), branches: colossal ? 22 : main ? 11 : 6, life: colossal ? 0.9 : 0.38 }));
      bolts.push(new Bolt(game, sky.clone().add(v3(rand(-4, 4), 0, rand(-4, 4))), hit, { width: 0.12 * big, branches: 3, life: colossal ? 0.7 : 0.24 }));
      if (colossal) {
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * TAU;
          bolts.push(new Bolt(game, sky.clone().add(v3(Math.cos(a) * 18, 0, Math.sin(a) * 18)), hit, { width: 0.28, branches: 5, life: 0.65 }));
        }
      }
      game.sky.bolt = 1;
      game.sky.stormTarget = 1.2;
      game.fx.flash(0xc8d8ff, colossal ? 1 : main ? 0.55 : 0.22, colossal ? 3 : 9);
      if (main || colossal) game.fx.impact(colossal ? 0.3 : 0.1 + stage * 0.03, 0x2a3cff);
      game.lights.flash(hit.clone().setY(hit.y + 1.5), 0xa8c0ff, 520 * Math.min(big, 2.4), 45 * Math.min(big, 2), 0.45);
      const blast = colossal ? 12 * size : (main ? 2.7 * radius * 1.15 : 2.5 * size);
      detonate(game, hit.clone().setY(hit.y + 0.25), {
        radius: blast, power: (colossal ? 3 : main ? 1.4 * power : 1.2 + stage * 0.15), color: 0x7898ff, fire: 0.85, element: 'shock',
        crater: colossal ? 0.9 : 0.8, shake: colossal ? 1 : main ? 0.65 : 0.26, sound: colossal ? 'bigboom' : 'pop', smoke: colossal, maxBreak: colossal ? 220 : 60, wave: colossal,
      });
      game.spells.interactions.strike(hit);
      game.particles.sparks(hit, 0xdfe8ff, 55 * Math.min(2, big), 18, 0.08);
      game.particles.sparks(hit, 0xffe080, 16, 10, 0.1);
      game.particles.smoke(hit, 0x37305a, 1.2, colossal ? 14 : 4);
      game.particles.emit(P.star, hit, v3(), { life: 0.25, size: 9 * big, end: 14 * big, color: 0xbfd0ff, intensity: 2.4 });
      game.audio.play('zap', { pos: hit, volume: 1, rate: rand(0.75, 1.1) * (colossal ? 0.5 : 1), reverb: 0.4, throttle: 0.06 });
      game.audio.play('thunder', { pos: hit, volume: main || colossal ? 1 : 0.55, rate: colossal ? 0.6 : rand(0.85, 1.15), reverb: 0.5, delay: Math.min(0.5, game.camera.position.distanceTo(hit) / 240), throttle: 0.18 });
      if (colossal) {
        game.fx.shockwave(hit, 34 * size, { strength: 1.8, duration: 1, color: 0xb0c0ff });
        game.fx.godRays(hit, 0.7, 0.8);
        game.audio.play('bigboom', { volume: 1, rate: 0.7, delay: 0.1 });
      }

      // arcs jump to neighbouring objects
      const near = game.pieces.query(hit, 7 * radius).filter((p) => p.distanceTo(hit) > blast * 0.8);
      for (const p of game.pieces.dynamic) if (p.pos.distanceTo(hit) < 7 * radius && Math.random() < 0.3) near.push(p);
      const arcs = Math.min(near.length, colossal ? 16 : 2 + stage);
      for (let i = 0; i < arcs; i++) {
        const p = near.splice(Math.floor(Math.random() * near.length), 1)[0];
        if (!p || p.state === 0) continue;
        arcTo(hit.clone().setY(hit.y + 0.4), p, 55 * Math.min(power, 2.4));
      }
      // forked chains hop from the strike point to the ground further out
      if ((main || (kind === 'minor' && stage >= 3 && Math.random() < 0.3)) && CHAINS[stage]) {
        let from = hit;
        let angle = rand(0, TAU);
        for (let i = 0; i < CHAINS[stage]; i++) {
          angle += rand(-1, 1) + (main && stage === 1 ? TAU / CHAINS[stage] : 0);
          const start = stage === 1 ? hit : from;
          const d = rand(2.4, 4.4) * size;
          const next = surface(v3(start.x + Math.cos(angle) * d, hit.y, start.z + Math.sin(angle) * d));
          queue.push({ t: t + 0.09 * (i + 1), kind: 'chain', from: start.clone(), p: next });
          from = next;
        }
        queue.sort((a, b) => a.t - b.t);
      }
    };

    const chain = (from, to) => {
      bolts.push(new Bolt(game, from.clone().setY(from.y + 0.5), to.clone().setY(to.y + 0.3), { width: 0.13, branches: 3, life: 0.32 }));
      detonate(game, to.clone().setY(to.y + 0.25), { radius: 1.8 * size, power: 1.1, color: 0x7898ff, fire: 0.6, element: 'shock', crater: 0.5, shake: 0.14, sound: 'pop', smoke: false, maxBreak: 20, knock: 0 });
      game.spells.interactions.strike(to);
      game.particles.sparks(to, 0xdfe8ff, 24, 11, 0.07);
      game.audio.play('zap', { pos: to, volume: 0.7, rate: rand(1.2, 1.7), throttle: 0.05 });
    };

    // lingering charge crawling over the ground
    const field = (dt) => {
      fieldClock -= dt;
      if (fieldClock > 0) return;
      fieldClock = 0.07;
      const R = SPREAD[stage] * size;
      const spot = () => {
        const a = rand(0, TAU), d = Math.sqrt(Math.random()) * R;
        const v = v3(target.x + Math.cos(a) * d, 0, target.z + Math.sin(a) * d);
        v.y = Math.max(game.terrain.height(v.x, v.z), game.terrain.waterLevel) + 0.25;
        return v;
      };
      const a = spot();
      const b = a.clone().add(v3(rand(-4, 4), rand(-0.2, 1.4), rand(-4, 4)));
      bolts.push(new Bolt(game, a, b, { width: 0.04, branches: 2, life: 0.16 }));
      game.particles.sparks(a, 0xa8c0ff, 3, 5, 0.05);
      game.terrain.paint(a.x, a.z, 1.4, 'scorch', 0.18);
      const near = game.pieces.query(a, 3.5);
      if (near.length) arcTo(a, near[Math.floor(Math.random() * near.length)], 20 * power);
      if (Math.random() < 0.2) game.audio.play('zap', { pos: a, volume: 0.3, rate: rand(1.6, 2.2), throttle: 0.12 });
    };

    return {
      kind: 'shock',
      update(dt) {
        t += dt;
        game.sky.stormTarget = Math.max(game.sky.stormTarget, queue.length ? 1.1 + stage * 0.05 : 0.4);
        if (stage >= 4 && queue.length) {
          game.sky.omenColor(0x3040c0);
          game.sky.omenTarget = Math.max(game.sky.omenTarget, 0.75);
        }
        while (queue.length && t >= queue[0].t) {
          const s = queue.shift();
          if (s.kind === 'chain') chain(s.from, s.p);
          else strike(s.p, s.kind);
        }
        if (t >= end && fieldLeft > 0) {
          fieldLeft -= dt;
          fieldClock = Math.min(fieldClock, 0.07);
          field(dt);
        }
        for (let i = bolts.length - 1; i >= 0; i--) if (!bolts[i].update(dt)) bolts.splice(i, 1);
        return queue.length > 0 || bolts.length > 0 || fieldLeft > 0;
      },
      dispose() {
        for (const b of bolts) b.dispose();
        bolts.length = 0;
      },
    };
  },
};
