// Celestial Blades. Swords of light assemble behind you and fly at what you are looking at.
// Stages: three darts; a homing volley; blades that run clean through; blades that pin a seal and
// detonate it; a barrage, a rain of swords and one blade the size of a tower.
import * as THREE from 'three';
import { v3, detonate } from './common.js';
import { ELEMENT, ELEMENT_NAME, targetsNear, imprint, energyMaterial, groundAt, zap } from './arcana.js';
import { P } from '../fx/particles.js';
import { rand, clamp, ease, TAU, UP } from '../core/utils.js';

// a straight sword pointing along +Z
const GEO = (() => {
  const parts = [];
  const tri = [];
  const tip = [0, 0, 1.7], l = [-0.13, 0, 1.25], r = [0.13, 0, 1.25], bl = [-0.095, 0, 0.05], br = [0.095, 0, 0.05];
  for (const y of [0.042, -0.042]) {
    const m0 = [0, y, 0.05], m1 = [0, y, 1.25];
    const faces = [[tip, m1, l], [tip, r, m1], [l, m1, m0], [l, m0, bl], [m1, r, br], [m1, br, m0]];
    for (const f of faces) for (const p of y > 0 ? f : [f[0], f[2], f[1]]) tri.push(...p);
  }
  parts.push(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(tri, 3)));
  parts.push(new THREE.BoxGeometry(0.56, 0.08, 0.09));
  parts.push(new THREE.BoxGeometry(0.07, 0.07, 0.42).translate(0, 0, -0.24));
  parts.push(new THREE.OctahedronGeometry(0.1).translate(0, 0, -0.5));
  const all = [];
  for (const g of parts) all.push(...(g.index ? g.toNonIndexed() : g).attributes.position.array);
  const out = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(all, 3));
  out.computeVertexNormals();
  return out;
})();

const MAX = 90;
const Z = v3(0, 0, 1);
const tmp = v3(), want = v3(), dir = v3(), scl = v3(), q = new THREE.Quaternion(), m = new THREE.Matrix4();
const COUNT = [3, 7, 13, 18, 20];
const SIZE = [0.9, 1, 1.1, 1.2, 1.25];
const REACH = [2.5, 3.5, 5, 6, 11];

export default {
  id: 'blades', name: 'Celestial Blades', color: '#ffc84a', color2: '#e8f6ff', points: 8, art: 'blades', voice: 'blade', omen: 0xc89030,

  area(stage, size) { return REACH[stage] * Math.sqrt(size); },

  motes(V, pos, cp, a, size, v, i) {
    // needles of light standing in a halo
    const k = (i % 8) / 8 * TAU;
    pos.set(cp.x + Math.cos(k) * 0.11, cp.y + Math.sin(k) * 0.11, cp.z);
    V.emit(P.spark, pos, v.set(Math.cos(k) * 0.14, Math.sin(k) * 0.14, 0), { life: 0.2, size: size * 0.9, color: 0xffe090, intensity: 3.4 });
  },

  preview(game, dt, target, reach, stage) {
    // ghost blades assembling over your shoulders
    const f = game.player.forward();
    const side = v3(-f.z, 0, f.x).normalize();
    const n = Math.min(COUNT[stage], 13);
    for (let i = 0; i < n; i++) {
      if (Math.random() > dt * 8) continue;
      const a = n === 1 ? 0 : (i / (n - 1) - 0.5) * 2.4;
      tmp.copy(game.eye).addScaledVector(f, game.third.view ? 2.6 : 4.5).addScaledVector(side, Math.sin(a) * (3 + stage * 0.5)).addScaledVector(UP, Math.cos(a) * (1.6 + stage * 0.3));
      game.particles.emit(P.star, tmp, v3(0, 0.2, 0), { life: 0.35, size: 0.28, color: 0xffd870, intensity: 2.8 });
    }
    if (stage >= 4 && Math.random() < dt * 20) game.particles.emit(P.spark, tmp.set(target.x + rand(-reach, reach), target.y + 24, target.z + rand(-reach, reach)), v3(0, -18, 0), { life: 0.6, size: 0.2, color: 0xffe8b0, intensity: 3 });
  },

  cast(game, { target, power, size, stage }) {
    const S = Math.sqrt(size);
    const reach = REACH[stage] * S;
    const view = game.player.forward().clone();
    const flat = view.clone().setY(0).normalize();
    const side = v3(-flat.z, 0, flat.x);
    const center = target.clone();
    const core = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffc850).multiplyScalar(1.35), side: THREE.DoubleSide });
    const glow = energyMaterial(0xffa820, 0xfff0c0, { speed: 4, scale: 2.5, alpha: 0.2, side: THREE.DoubleSide });
    const make = (mat, order) => {
      const im = new THREE.InstancedMesh(GEO, mat, MAX);
      im.frustumCulled = false;
      im.count = 0;
      im.renderOrder = order;
      game.scene.add(im);
      return im;
    };
    const solid = make(core, 1), halo = make(glow, 14);
    const swords = [];
    const timers = [];
    let t = 0, element = null, sealAt = -1, sealed = false, colossus = null, ended = Infinity;

    const found = targetsNear(game, center, reach + 1.5, 24, 1.1).map((p) => p.pos.clone());
    const pickTarget = (i) => found.length ? found[i % found.length].clone() : center.clone().add(v3(rand(-reach, reach) * 0.5, rand(0, 1.5), rand(-reach, reach) * 0.5));

    const n = COUNT[stage];
    const anchorPos = game.eye.clone().addScaledVector(view, game.third.view ? 3.4 : 6.5);
    for (let i = 0; i < n; i++) {
      const rows = n > 9 ? i % 2 : 0;
      const a = n === 1 ? 0 : (i / (n - 1) - 0.5) * 2.7;
      const rad = (2.6 + stage * 0.55 + rows * 1.3) * (1 + (n > 9 ? 0.15 : 0));
      const pos = anchorPos.clone().addScaledVector(side, Math.sin(a) * rad).addScaledVector(UP, Math.cos(a) * rad * 0.62 - 0.2).addScaledVector(flat, -rows * 0.8);
      swords.push({
        pos, vel: v3(), target: pickTarget(i), state: 'wait', born: i * (stage >= 2 ? 0.025 : 0.06),
        launch: stage === 3 ? 0.75 + i * 0.03 : 0.38 + i * (stage >= 2 ? 0.045 : 0.1), size: SIZE[stage] * S, t: 0, pierce: stage === 2 ? 3 : stage === 4 ? 2 : 0, q: new THREE.Quaternion(),
      });
    }
    game.circles.spawn(anchorPos.clone().addScaledVector(view, 1.4), view.clone().negate(), { color: 0xffc84a, points: 8, art: 'blades', radius: 1.2 + stage * 0.5, duration: 1.3 + stage * 0.2, spin: 2.6, intensity: 0.45 });
    game.circles.spawn(center.clone().setY(center.y + 0.15), UP, { color: 0xffc84a, points: 8, art: 'blades', radius: reach, duration: 1.8 + (stage >= 4 ? 3 : 0), spin: -0.9 });

    const burst = (at, radius, scale = 1) => {
      detonate(game, at, { radius: radius * S, power: power * scale, color: 0xffc850, crater: 0.55, shake: 0.18 + stage * 0.05, sound: 'pop', smoke: false, maxBreak: 30, fire: element === 'fire' ? 0.8 : 0, frost: element === 'frost' ? 0.9 : 0, element: element || 'force' });
      game.particles.stars(at, element ? ELEMENT[element] : 0xffe090, 8, radius, 0.4);
      if (element === 'shock' || element === 'water' || element === 'void' || element === 'wind') imprint(game, at.clone(), radius * 1.2, element, power * 0.6);
    };

    const strikeAt = (s, point) => {
      if (s.rain) {
        burst(point, 2.4, 0.7);
        s.state = 'stuck';
        s.stuckT = 0;
        s.pos.copy(point).addScaledVector(dir.copy(s.vel).normalize(), -0.9 * s.size);
        return;
      }
      if (s.pierce > 1) {
        s.pierce--;
        game.pieces.explode(point, 1.5 * S, power * 0.9, { direction: dir.clone(), maxBreak: 14 });
        game.particles.sparks(point, 0xffe0a0, 18, 14, 0.1, -8);
        game.audio.play('blade', { pos: point, volume: 0.6, rate: rand(1.1, 1.6), throttle: 0.05 });
        // run through: keep going on the same line
        s.target.copy(point).addScaledVector(dir, 7);
        s.pos.copy(point).addScaledVector(dir, 0.6);
        s.skip = 0.07;
        return;
      }
      if (stage === 3) {
        s.state = 'stuck';
        s.pos.copy(point).addScaledVector(dir, -0.8 * s.size);
        game.pieces.explode(point, 0.9, power * 0.5, { maxBreak: 4 });
        game.particles.sparks(point, 0xffe0a0, 12, 8, 0.09);
        game.audio.play('blade', { pos: point, volume: 0.7, rate: rand(0.7, 0.9), throttle: 0.05 });
        return;
      }
      burst(point, 2 + stage * 0.35, 0.75);
      s.state = 'gone';
    };

    const rain = () => {
      const sky = center.clone().setY(center.y + 30);
      game.circles.spawn(sky, UP, { color: 0xffd060, points: 8, art: 'blades', radius: reach * 1.4, duration: 3.6, spin: 0.9, intensity: 2.2, fadeIn: 0.5 });
      game.audio.play('riser', { volume: 0.5, rate: 2.2 });
      for (let i = 0; i < 30; i++) {
        const a = rand(0, TAU), d = Math.sqrt(Math.random()) * reach * 1.1;
        const aim = v3(center.x + Math.cos(a) * d, 0, center.z + Math.sin(a) * d);
        aim.y = groundAt(game, aim.x, aim.z);
        const pos = v3(aim.x + rand(-3, 3), sky.y + rand(-1, 1), aim.z + rand(-3, 3));
        const born = t + 0.25 + i * 0.045;
        swords.push({ pos, vel: v3(), target: aim, state: 'wait', born, launch: born + 0.25, size: 1.7 * S, t: 0, rain: true, pierce: 0, q: new THREE.Quaternion() });
      }
    };

    const summonColossus = () => {
      colossus = { pos: center.clone().setY(center.y + 36), size: 13 * S, t: 0, hit: false };
      game.circles.spawn(center.clone().setY(center.y + 40), UP, { color: 0xffe8a0, points: 8, art: 'blades', radius: 9 * S, duration: 2.6, spin: -2.4, intensity: 2.4 });
      game.audio.play('blade', { volume: 1, rate: 0.35, reverb: 0.8 });
    };

    const cleave = () => {
      const at = center.clone().setY(groundAt(game, center.x, center.z) + 0.8);
      game.pieces.damageSegment(at.clone().addScaledVector(side, -15 * S), at.clone().addScaledVector(side, 15 * S), 2.2, 220 * power, 12, 90);
      game.terrain.trench(center.x - side.x * 15, center.z - side.z * 15, center.x + side.x * 15, center.z + side.z * 15, 2.2, 2.2);
      detonate(game, at, { radius: 10 * S, power: power * 1.05, color: 0xffd060, crater: 0.8, shake: 1.2, sound: 'bigboom', wave: true, up: 0.8, element: element || 'force' });
      game.fx.flash(0xfff0c0, 0.7, 3.5);
      game.fx.impact(0.22, 0xc89020);
      game.fx.godRays(at, 0.8, 0.8);
      for (let s = -14; s <= 14; s += 4) game.particles.stars(tmp.copy(at).addScaledVector(side, s), 0xffe090, 10, 3, 0.6);
    };

    const draw = () => {
      let count = 0;
      const put = (pos, quat, s) => {
        m.compose(pos, quat, scl.setScalar(s));
        solid.setMatrixAt(count, m);
        m.compose(pos, quat, scl.set(s * 1.7, s * 3, s * 1.12));
        halo.setMatrixAt(count, m);
        count++;
      };
      for (const s of swords) {
        if (s.state === 'gone' || t < s.born || count >= MAX - 1) continue;
        const appear = ease.back(clamp((t - s.born) / 0.22, 0, 1));
        const sink = s.state === 'stuck' && s.rain ? clamp(1 - (s.stuckT - 0.9) / 0.5, 0, 1) : 1;
        put(s.pos, s.q, s.size * appear * sink);
      }
      if (colossus && colossus.t < 3.2) {
        q.setFromUnitVectors(Z, tmp.set(0, -1, 0));
        put(colossus.pos, q, colossus.size * ease.back(clamp(colossus.t / 0.5, 0, 1)) * clamp((3.2 - colossus.t) / 0.5, 0, 1));
      }
      solid.count = halo.count = count;
      solid.instanceMatrix.needsUpdate = halo.instanceMatrix.needsUpdate = true;
    };

    const effect = {
      kind: 'blades',
      anchor: center,
      span: reach + 3,
      // other magic can bend, swallow or portal a blade in flight
      get projectiles() { return swords.filter((s) => s.state === 'fly'); },
      consume(s) { s.state = 'gone'; },
      react(next) {
        if (next === 'force' || next === element || next === 'stone') return;
        element = next;
        core.color.set(ELEMENT[next]).multiplyScalar(1.35);
        glow.uniforms.uColor.value.set(ELEMENT[next]);
        game.spells.interactions.note(`${ELEMENT_NAME[next]} blades`);
      },
      update(dt) {
        t += dt;
        let flying = 0, stuck = 0, waiting = 0;
        for (const s of swords) {
          if (s.state === 'gone') continue;
          if (s.state === 'wait') {
            waiting++;
            if (t < s.born) continue;
            if (!s.shown) {
              s.shown = true;
              game.particles.stars(s.pos, 0xffe090, 5, 0.6, 0.3);
              game.audio.play('blade', { pos: s.pos, volume: 0.35, rate: rand(1.2, 1.7), throttle: 0.06 });
            }
            s.q.setFromUnitVectors(Z, dir.subVectors(s.target, s.pos).normalize());
            if (!s.rain) s.pos.y += Math.sin(t * 5 + s.launch * 7) * dt * 0.25;
            if (t >= s.launch) {
              s.state = 'fly';
              s.vel.copy(dir).multiplyScalar(s.rain ? 52 : 46);
              game.audio.play('whoosh', { pos: s.pos, volume: 0.45, rate: rand(1.6, 2.3), throttle: 0.05 });
            }
          } else if (s.state === 'fly') {
            flying++;
            s.t += dt;
            if (!s.captured && s.t < 1.6) {
              want.subVectors(s.target, s.pos).setLength(s.rain ? 55 : 48);
              s.vel.lerp(want, 1 - Math.exp(-11 * dt));
            }
            const speed = s.vel.length();
            dir.copy(s.vel).divideScalar(speed || 1);
            s.q.setFromUnitVectors(Z, dir);
            const step = speed * dt;
            s.skip = (s.skip || 0) - dt;
            const hit = s.skip > 0 ? null : game.physics.raycast(s.pos, dir, step + s.size * 1.5);
            const arrived = !s.captured && s.pos.distanceTo(s.target) < step + 0.4;
            if (hit) strikeAt(s, v3(hit.point.x, hit.point.y, hit.point.z));
            else if (arrived) strikeAt(s, s.target.clone());
            else {
              s.pos.addScaledVector(s.vel, dt);
              if (s.pos.y < game.terrain.height(s.pos.x, s.pos.z) + 0.2 || s.t > 2.4) strikeAt(s, s.pos.clone());
            }
            game.particles.emit(P.spark, s.pos, v3(rand(-1, 1), rand(-1, 1), rand(-1, 1)), { life: 0.22, size: 0.16 * s.size, color: element ? ELEMENT[element] : 0xffd070, intensity: 2.8 });
            if (element === 'shock' && Math.random() < dt * 5) zap(game, s.pos, tmp.copy(s.pos).add(v3(rand(-3, 3), rand(-3, 3), rand(-3, 3))), 0xc8b0ff, 0.05, 0.1);
            // flying through flame or water picks it up
            if (!element && Math.random() < dt * 6) {
              if (game.fire.burningNear(s.pos.x, s.pos.z, 2.5) > 1 && s.pos.y - game.terrain.height(s.pos.x, s.pos.z) < 4) this.react('fire');
            }
          } else if (s.state === 'stuck') {
            stuck++;
            s.stuckT = (s.stuckT || 0) + dt;
            if (s.rain && s.stuckT > 1.4) s.state = 'gone';
          }
        }
        // the seal: every embedded blade answers at once
        if (stage === 3 && !sealed && stuck && !waiting && (!flying || t > 3)) {
          sealed = true;
          sealAt = t + 0.75;
          const mid = v3();
          const pins = swords.filter((s) => s.state === 'stuck');
          for (const s of pins) mid.addScaledVector(s.pos, 1 / pins.length);
          for (const s of pins) zap(game, s.pos, mid, 0xffd870, 0.07, 0.7);
          for (const normal of [UP, flat]) game.circles.spawn(mid, normal, { color: 0xffe0a0, points: 8, art: 'blades', radius: reach * 0.9, duration: 1.1, spin: 5, intensity: 2.4, fadeIn: 0.15 });
          game.audio.play('crystal', { pos: mid, volume: 0.9, rate: 1.4 });
          pins.forEach((s, i) => timers.push({
            at: sealAt + i * 0.035,
            run: () => { if (s.state === 'stuck') { burst(s.pos.clone(), 3, 0.8); s.state = 'gone'; } },
          }));
          timers.push({
            at: sealAt + pins.length * 0.035 + 0.1,
            run: () => {
              detonate(game, mid, { radius: reach * 1.1, power, color: 0xffd060, crater: 0.7, shake: 0.8, sound: 'bigboom', wave: true, element: element || 'force' });
              game.fx.flash(0xfff0c0, 0.4, 4);
            },
          });
        }
        if (stage === 4) {
          if (t > 1.5 && !this.rained) { this.rained = true; rain(); }
          if (t > 3.3 && !colossus) summonColossus();
          if (colossus) {
            colossus.t += dt;
            if (!colossus.hit) {
              if (colossus.t > 0.9) colossus.pos.y -= dt * (20 + (colossus.t - 0.9) * 260);
              game.particles.gather(colossus.pos, 5, 0xffd870, Math.random() < dt * 40 ? 3 : 0, 0.18, 0.4);
              const floor = groundAt(game, center.x, center.z) + colossus.size * 1.25;
              if (colossus.pos.y <= floor) {
                colossus.pos.y = floor - colossus.size * 0.25;
                colossus.hit = true;
                colossus.t = 1.6;
                cleave();
              } else if (colossus.t > 1) game.pieces.explode(tmp.copy(colossus.pos).setY(colossus.pos.y - colossus.size * 1.6), 2.5, power, { maxBreak: 10 });
            }
          }
        }
        for (let i = timers.length - 1; i >= 0; i--) {
          if (t >= timers[i].at) timers.splice(i, 1)[0].run();
        }
        draw();
        const busy = flying || waiting || timers.length || (stage === 3 && stuck) || (stage === 4 && (!colossus || colossus.t < 3.2)) || (stage === 4 && stuck);
        if (!busy && ended === Infinity) ended = t + 0.2;
        return t < ended && t < 14;
      },
      dispose() {
        for (const im of [solid, halo]) {
          game.scene.remove(im);
          im.dispose();
        }
        core.dispose();
        glow.dispose();
      },
    };
    return effect;
  },
};
