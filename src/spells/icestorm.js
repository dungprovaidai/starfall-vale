import * as THREE from 'three';
import { v3 } from './common.js';
import { toon } from '../render/materials.js';
import { P } from '../fx/particles.js';
import { rand, TAU, UP, clamp, ease } from '../core/utils.js';

const shardGeo = new THREE.OctahedronGeometry(1, 0);
shardGeo.scale(0.17, 1, 0.17);
const MAX = 170;
const AREA = [3.2, 6, 8.2, 11, 14];
const TIME = [0.8, 2.8, 3.6, 4.4, 5.6];
const RATE = [28, 22, 34, 48, 58];
const CLUSTERS = [2, 6, 10, 15, 14];
const SPIKE = [1.5, 2.2, 2.8, 3.8, 4];
const tmp = v3(), q = new THREE.Quaternion(), s = v3(), m = new THREE.Matrix4();

const iceColor = () => new THREE.Color([0x9fdcff, 0xbfeaff, 0x7fc0ff, 0xd6f4ff][Math.floor(Math.random() * 4)]);

// Ice storm. A volley of shards, then a blizzard that raises crystals, then giants, and at full
// charge absolute zero: a freeze front and a crystal flower that finally shatters.
export default {
  id: 'icestorm', name: 'Ice Storm', color: '#38d8ff', color2: '#e8fcff', points: 6,

  area(stage, size) { return stage === 4 ? 22 * size : AREA[stage] * size; },

  cast(game, { target, power, size, stage }) {
    const center = target.clone();
    center.y = Math.max(center.y, game.terrain.height(center.x, center.z));
    const area = AREA[stage] * size;
    const duration = TIME[stage];
    const rate = RATE[stage];
    const S = Math.sqrt(size);
    const material = toon({ color: 0xbfe8ff, emissive: 0x2a6ac0, flatShading: true }, 1.4);
    const shards = new THREE.InstancedMesh(shardGeo, material, MAX);
    shards.frustumCulled = false;
    shards.count = 0;
    game.scene.add(shards);
    const live = [];
    const wind = v3(rand(-1, 1), 0, rand(-1, 1)).normalize().multiplyScalar(6);

    game.circles.spawn(v3(center.x, game.terrain.height(center.x, center.z) + 0.2, center.z), UP, { color: 0x58d8ff, points: 6, radius: area, duration: duration + 0.8, spin: 0.7, intensity: 1.8 });
    if (stage >= 1) game.circles.spawn(v3(center.x, center.y + 17, center.z), v3(0, -1, 0), { color: 0x90e8ff, points: 6, radius: area * 0.85, duration: duration + 0.5, spin: -0.9, variant: 1, intensity: 2 });
    if (stage >= 3) game.circles.spawn(v3(center.x, center.y + 22, center.z), v3(0, -1, 0), { color: 0xd8f8ff, points: 8, radius: area * 1.25, duration: duration + 0.5, spin: 0.4, intensity: 1.6 });
    const wail = game.audio.play('wind', { pos: center, loop: true, volume: 1, rate: 1.55 });
    game.audio.play('ice', { volume: 0.7, rate: 0.8, reverb: 0.4 });
    const light = game.lights.hold(0x70d0ff, 25, area * 3);

    // ice crystals that grow from the ground and stay as breakable geometry
    const pieces = game.pieces;
    const growing = [];
    const erupt = (x, z, height, width, tilt, delay) => growing.push({ x, z, height, width, tilt, t: -delay, piece: null });
    const clusters = CLUSTERS[stage];
    for (let c = 0; c < clusters; c++) {
      const a = c * 2.4 + rand(-0.3, 0.3), d = Math.sqrt((c + 0.5) / clusters) * area * 0.92;
      const cx = center.x + Math.cos(a) * d, cz = center.z + Math.sin(a) * d;
      const out = v3(Math.cos(a), 0, Math.sin(a));
      const main = SPIKE[stage] * rand(0.7, 1.3) * S;
      const delay = 0.25 + (d / area) * 1.3 + rand(0, 0.3);
      erupt(cx, cz, main, main * 0.34, v3(out.x * 0.28, 1, out.z * 0.28), delay);
      for (let i = 0; i < 3; i++) {
        const b = rand(0, TAU);
        erupt(cx + Math.cos(b) * 0.6, cz + Math.sin(b) * 0.6, main * rand(0.4, 0.65), main * 0.2, v3(Math.cos(b) * 0.7, 1, Math.sin(b) * 0.7), delay + 0.05 * i);
      }
    }
    if (stage === 3) {
      // giants around the heart of the storm
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU + 0.4, d = area * 0.42;
        erupt(center.x + Math.cos(a) * d, center.z + Math.sin(a) * d, rand(6, 8) * S, 2 * S, v3(Math.cos(a) * 0.35, 1, Math.sin(a) * 0.35), 1.3 + i * 0.09);
      }
    }
    if (stage === 2) {
      erupt(center.x, center.z, 5.5 * S, 1.6 * S, v3(0, 1, 0), 1.1);
    }
    // the flower of absolute zero
    const flower = [];
    if (stage === 4) {
      const bloom = (x, z, height, width, tilt, delay) => {
        erupt(x, z, height, width, tilt, delay);
        flower.push(growing[growing.length - 1]);
      };
      bloom(center.x, center.z, 15 * S, 4 * S, v3(0, 1, 0), 1.25);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU;
        bloom(center.x + Math.cos(a) * 2.2 * S, center.z + Math.sin(a) * 2.2 * S, 10.5 * S, 2.7 * S, v3(Math.cos(a) * 0.75, 1, Math.sin(a) * 0.75), 1.4 + i * 0.045);
      }
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * TAU + 0.26;
        bloom(center.x + Math.cos(a) * 4.6 * S, center.z + Math.sin(a) * 4.6 * S, 5.5 * S, 1.6 * S, v3(Math.cos(a) * 1.3, 1, Math.sin(a) * 1.3), 1.7 + i * 0.03);
      }
    }
    const iceStructure = pieces.newStructure('ice');

    const begin = (g) => {
      const dir = g.tilt.clone().normalize();
      const quat = new THREE.Quaternion().setFromUnitVectors(UP, dir);
      const base = v3(g.x, game.terrain.height(g.x, g.z) - 0.25, g.z);
      const at = base.clone().addScaledVector(dir, g.height / 2);
      const p = pieces.create('ice', 'spike', at, quat, v3(g.width, g.height, g.width), iceColor());
      if (!p) return false;
      Object.assign(g, { piece: p, dir, base });
      p.frost = 0.35;
      p.state = -1; // growing: rendered but not yet solid
      pieces.writeFx(p);
      pieces.explode(tmp.copy(base).setY(base.y + 0.6), 0.9 + g.width, 0.6 * power, { frost: 0.8, up: 1.4, maxBreak: 12 });
      game.particles.chips(base, 0xcfefff, 6, 5, 0.1);
      game.particles.dust(base, 0xdff4ff, 0.8, 2);
      game.audio.play('shatter', { pos: base, volume: 0.75, rate: rand(0.7, 1.4), throttle: 0.07 });
      game.fx.shake(0.05, base);
      return true;
    };

    const finish = (g) => {
      const p = g.piece;
      p.updateBounds();
      p.struct = iceStructure;
      p.ground = true;
      p.neighbors = [];
      iceStructure.pieces.add(p);
      pieces.addStatic(p);
      pieces.writeMatrix(p);
    };

    let t = 0, spawn = 0, frostClock = 0;

    // absolute zero: a front of cold races outwards, freezing everything it passes
    const zero = 22 * size;
    let front = stage === 4 ? 0 : -1, shattered = stage !== 4;
    if (stage === 4) {
      game.fx.flash(0xd0f4ff, 0.7, 3);
      game.fx.shockwave(center, zero * 1.5, { strength: -1.2, duration: 1.1, color: 0xb0ecff });
      game.audio.play('shatter', { volume: 1, rate: 0.4, reverb: 0.7 });
      game.audio.play('riser', { volume: 0.5, rate: 0.7 });
      game.circles.spawn(v3(center.x, game.terrain.height(center.x, center.z) + 0.3, center.z), UP, { color: 0xc0f4ff, points: 6, radius: zero, duration: 5, spin: 0.25, intensity: 1.3, variant: 1, fadeIn: 1 });
    }

    const smother = (radius) => {
      if (!game.fire.douse(center.x, center.z, radius, { seconds: 22, puddles: false })) return;
      game.spells.interactions.note('Steam burst');
      game.spells.interactions.steamCloud(center, Math.min(radius, 12));
    };

    const freeze = (dt) => {
      const before = front;
      front += dt * zero * 0.9;
      game.terrain.paint(center.x, center.z, front, 'frost', 0.28);
      smother(front);
      for (const p of pieces.query(tmp.copy(center).setY(center.y + 4), front)) {
        if (p.mat === 'ice' || p.distanceTo(tmp) < before) continue;
        p.frost = 1;
        pieces.extinguish(p);
        pieces.writeFx(p);
      }
      for (const p of pieces.dynamic) {
        if (p.pos.distanceTo(center) < front) {
          p.frost = 1;
          pieces.writeFx(p);
          const v = p.body.linvel();
          p.body.setLinvel({ x: v.x * 0.85, y: v.y * 0.85, z: v.z * 0.85 }, true);
        }
      }
      for (let i = 0; i < 18; i++) {
        const a = (i / 18) * TAU + rand(-0.15, 0.15);
        tmp.set(center.x + Math.cos(a) * front, 0, center.z + Math.sin(a) * front);
        tmp.y = game.terrain.height(tmp.x, tmp.z) + 0.4;
        game.particles.emit(P.smoke, tmp, v3(Math.cos(a) * 5, 1, Math.sin(a) * 5), { life: 1, size: 1, end: 3, color: 0xe0f8ff, alpha: 0.6, drag: 2 });
        game.particles.emit(P.star, tmp, v3(0, rand(1, 4), 0), { life: 0.7, size: 0.5, color: 0xc0ecff, intensity: 2.4 });
      }
      if (front >= zero) front = -1;
    };

    const shatter = () => {
      shattered = true;
      const at = center.clone().setY(game.terrain.height(center.x, center.z) + 3);
      for (const g of flower) {
        const p = g.piece;
        if (!p || p.state !== 1) continue;
        const out = p.pos.clone().sub(at).setY(rand(2, 7)).normalize().multiplyScalar(rand(8, 18));
        game.particles.chips(p.pos, 0xd8f4ff, 14, 14, 0.22);
        pieces.fracture(p, out, 6);
      }
      // frozen things are brittle
      pieces.shockwave(at, zero * 0.7, 0.75 * power, 34, { frost: 1, up: 0.8, maxBreak: 220, maxThrow: 300 });
      game.fx.flash(0xe8fcff, 0.9, 4);
      game.fx.impact(0.2, 0x2090d0);
      game.fx.shake(0.9, at);
      game.fx.godRays(at, 0.6, 0.8);
      game.fx.shockwave(at, zero * 1.4, { strength: 1.6, duration: 1, color: 0xc0f4ff });
      game.particles.sparks(at, 0xd0f4ff, 140, 28, 0.18);
      game.particles.stars(at, 0xffffff, 60, 9, 0.7);
      game.particles.dust(at, 0xe8fcff, 5, 24);
      game.audio.play('shatter', { volume: 1.2, rate: 0.55, reverb: 0.6 });
      game.audio.play('bigboom', { volume: 0.8, rate: 1.1 });
      game.vegetation.clear(center.x, center.z, 8);
    };

    return {
      kind: 'frost',
      center,
      area: stage === 4 ? zero : area,
      get live() { return t < duration; },
      update(dt) {
        t += dt;
        const active = t < duration;
        if (front >= 0) freeze(dt);
        if (stage === 4) {
          game.sky.omenColor(0x50c0f0);
          game.sky.omenTarget = Math.max(game.sky.omenTarget, active ? 0.65 : 0);
          if (!shattered && t > 4.4) shatter();
        }
        if (active) {
          spawn += dt * rate;
          while (spawn >= 1 && live.length < MAX) {
            spawn -= 1;
            const a = rand(0, TAU), d = Math.sqrt(Math.random()) * area;
            const pos = v3(center.x + Math.cos(a) * d - wind.x * 0.55, center.y + rand(15, 19), center.z + Math.sin(a) * d - wind.z * 0.55);
            live.push({ pos, vel: v3(wind.x + rand(-1, 1), rand(-30, -22), wind.z + rand(-1, 1)), size: rand(0.35, 0.95) * (1 + stage * 0.12) });
          }
          // swirling blizzard
          for (let i = 0; i < 2 + stage * 2; i++) {
            const a = rand(0, TAU), d = Math.sqrt(Math.random()) * area * 1.1;
            tmp.set(center.x + Math.cos(a) * d, center.y + rand(0.3, 12), center.z + Math.sin(a) * d);
            game.particles.emit(P.snow, tmp, v3(-Math.sin(a) * 8 + wind.x * 0.4, rand(-3, -1), Math.cos(a) * 8 + wind.z * 0.4), { life: rand(0.8, 1.8), size: rand(0.07, 0.2), color: 0xeaf8ff, drag: 0.2, intensity: 1.4, additive: true });
          }
          if (Math.random() < 0.45) {
            const a = rand(0, TAU), d = rand(0, area);
            tmp.set(center.x + Math.cos(a) * d, 0, center.z + Math.sin(a) * d);
            tmp.y = game.terrain.height(tmp.x, tmp.z) + 0.5;
            game.particles.emit(P.smoke, tmp, v3(-Math.sin(a) * 3, 0.3, Math.cos(a) * 3), { life: rand(1.4, 2.4), size: 1.2, end: 3.4, color: 0xbfe4ff, alpha: 0.34, drag: 0.5 });
          }
        }
        let n = 0;
        for (let i = live.length - 1; i >= 0; i--) {
          const sh = live[i];
          const speed = sh.vel.length();
          tmp.copy(sh.vel).divideScalar(speed);
          const hit = game.physics.raycast(sh.pos, tmp, speed * dt + sh.size);
          sh.pos.addScaledVector(sh.vel, dt);
          if (hit || sh.pos.y < game.terrain.height(sh.pos.x, sh.pos.z)) {
            const at = hit ? v3(hit.point.x, hit.point.y, hit.point.z) : sh.pos.clone().setY(game.terrain.height(sh.pos.x, sh.pos.z));
            game.particles.chips(at, 0xd8f2ff, 4, 5, 0.08);
            game.particles.sparks(at, 0xa0e0ff, 4, 5, 0.05);
            if (Math.random() < 0.3) game.particles.emit(P.ring, at, v3(), { life: 0.3, size: 0.2, end: 1.8, color: 0x90e0ff, intensity: 1.6 });
            for (const p of pieces.query(at, 0.55 * sh.size + 0.25)) {
              if (p.mat === 'ice') continue;
              p.frost = Math.min(1, p.frost + 0.3);
              pieces.writeFx(p);
              pieces.extinguish(p);
              pieces.damage(p, 19 * power * sh.size, v3(sh.vel.x * 0.25, 2, sh.vel.z * 0.25));
            }
            if (Math.random() < 0.18) game.audio.play('shatter', { pos: at, volume: 0.3, rate: rand(1.1, 1.8), throttle: 0.09 });
            live.splice(i, 1);
            continue;
          }
          q.setFromUnitVectors(UP, tmp);
          m.compose(sh.pos, q, s.setScalar(sh.size));
          shards.setMatrixAt(n++, m);
        }
        shards.count = n;
        shards.instanceMatrix.needsUpdate = true;

        for (let i = growing.length - 1; i >= 0; i--) {
          const g = growing[i];
          g.t += dt;
          if (g.t < 0) continue;
          if (!g.piece && !begin(g)) { growing.splice(i, 1); continue; }
          const k = clamp(g.t / 0.22, 0, 1);
          const e = ease.back(k);
          const p = g.piece;
          const h = g.height * Math.max(0.05, e);
          m.compose(tmp.copy(g.base).addScaledVector(g.dir, h / 2), p.quat, s.set(g.width * Math.min(1, k * 2), h, g.width * Math.min(1, k * 2)));
          p.batch.mesh.setMatrixAt(p.slot, m);
          p.batch.mesh.instanceMatrix.needsUpdate = true;
          if (k >= 1) {
            finish(g);
            growing.splice(i, 1);
          }
        }

        frostClock -= dt;
        if (frostClock <= 0 && active) {
          frostClock = 0.28;
          const reach = area * clamp(t / 1.4, 0.25, 1);
          game.terrain.paint(center.x, center.z, reach, 'frost', 0.2);
          smother(reach);
          const list = pieces.query(tmp.copy(center).setY(center.y + 2), reach);
          for (const p of list) {
            if (Math.random() > 0.5 || p.frost >= 1) continue;
            p.frost = Math.min(1, p.frost + 0.22);
            pieces.extinguish(p);
            pieces.writeFx(p);
          }
          for (const p of pieces.dynamic) {
            if (p.pos.distanceTo(center) < area && p.frost < 1) {
              p.frost = Math.min(1, p.frost + 0.25);
              pieces.writeFx(p);
            }
          }
        }
        light.set(tmp.copy(center).setY(center.y + 3), 28 * clamp(duration - t + 0.6, 0, 1));
        game.sky.stormTarget = Math.max(game.sky.stormTarget, active ? 0.55 : 0);
        wail?.setVolume(1 * clamp(duration - t, 0, 1));
        return active || live.length > 0 || growing.length > 0 || !shattered;
      },
      dispose() {
        // finish crystals that were mid-growth so none are left half-solid
        for (const g of growing) if (g.piece && g.piece.state === -1) finish(g);
        game.scene.remove(shards);
        shards.dispose();
        material.dispose();
        light.release();
        wail?.stop(0.5);
      },
    };
  },
};
