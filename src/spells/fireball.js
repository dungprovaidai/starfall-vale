// Fireball. 0: one bolt. 1: a heavier one. 2: a fan of three. 3: five that curve in and leave
// pillars of flame. 4: an inferno sun that burns the land it passes over and erupts.
import * as THREE from 'three';
import { mesh, remove, plasmaMaterial, shellMaterial, columnMaterial, Column, SPHERE, SPHERE_LOW, v3, detonate } from './common.js';
import { P } from '../fx/particles.js';
import { rand, randomDir, TAU, UP } from '../core/utils.js';

const tmp = new THREE.Vector3(), side = new THREE.Vector3(), up2 = new THREE.Vector3(), next = new THREE.Vector3(), dir = new THREE.Vector3();
const ringGeo = new THREE.TorusGeometry(1, 0.055, 8, 56);

export default {
  id: 'fireball', name: 'Fireball', color: '#ff6a1f', color2: '#ffd56a', points: 6,

  area(stage, size, radius) {
    return [3.2 * radius, 3.5 * radius, 2.8 * radius + 3 * size, 2.8 * radius + 5 * size, 7.2 * radius][stage];
  },

  cast(game, { origin, dir: aimDir, target, power, radius, size, stage }) {
    const orbs = [];
    const columns = [];
    const flat = v3(aimDir.x, 0, aimDir.z).normalize();
    const right = v3(-flat.z, 0, flat.x);
    const S = Math.sqrt(size);
    let t = 0;
    const light = game.lights.hold(0xff7a2a, 26, 14 + stage * 7);

    const orb = (o) => {
      const item = {
        pos: origin.clone(), vel: v3(), size: 0.3, blast: 3.2 * radius, power, homing: null, speed: 40, delay: 0, gravity: 0,
        t: 0, kind: 'bolt', ...o,
      };
      item.core = mesh(game.scene, SPHERE, plasmaMaterial(0xfff6c0, 0xff8a1c, 0xc4200a, { wobble: 0.45, freq: 2.2 }));
      item.halo = mesh(game.scene, SPHERE_LOW, shellMaterial(0xff5a14, 1.6, item.kind === 'sun' ? 1.2 : 1.8), 13);
      item.core.visible = item.halo.visible = false;
      orbs.push(item);
      return item;
    };

    // where the others land around the marked point, snapped to what is there
    const spot = (x, z) => {
      const p = v3(target.x + right.x * x + flat.x * z, 0, target.z + right.z * x + flat.z * z);
      p.y = x || z ? Math.max(game.terrain.height(p.x, p.z), Math.min(target.y, game.terrain.height(p.x, p.z) + 6)) : target.y;
      return p;
    };

    if (stage === 0) orb({ vel: aimDir.clone().multiplyScalar(42), size: 0.3 * S, speed: 42 });
    else if (stage === 1) orb({ vel: aimDir.clone().multiplyScalar(40), size: 0.62 * S, speed: 40, blast: 3.5 * radius });
    else if (stage === 2) {
      [0, -1, 1].forEach((k, i) => {
        const goal = spot(k * 3.4 * size, 0);
        orb({ vel: aimDir.clone().multiplyScalar(30).addScaledVector(right, k * 13).addScaledVector(UP, 3), size: 0.55 * S, speed: 38, homing: goal, blast: 2.8 * radius, delay: i * 0.06 });
      });
    } else if (stage === 3) {
      [[0, 0], [-4.6, 0.5], [4.6, 0.5], [-2.2, 4.4], [2.2, -4.2]].forEach(([x, z], i) => {
        const goal = spot(x * size, z * size);
        const a = (i / 5) * TAU;
        orb({ vel: aimDir.clone().multiplyScalar(18).addScaledVector(right, Math.cos(a) * 16).addScaledVector(UP, Math.sin(a) * 11 + 6), size: 0.7 * S, speed: 36, homing: goal, blast: 2.8 * radius, delay: i * 0.09, pillar: true });
      });
    } else {
      const sun = orb({ vel: aimDir.clone().multiplyScalar(14).addScaledVector(UP, 5), size: 2.5 * S, speed: 24, homing: target.clone(), blast: 7.2 * radius, kind: 'sun' });
      sun.rings = [0, 1, 2].map((i) => {
        const r = mesh(game.scene, ringGeo, columnMaterial(0xff5010, 0xffd060, 4), 16);
        r.rotation.set(i * 1.1, i * 0.7, 0);
        return r;
      });
      game.audio.play('riser', { volume: 0.5, rate: 2 });
    }

    game.audio.play('whoosh', { volume: 0.7 + stage * 0.07, rate: 0.95 - stage * 0.11 });
    game.audio.play('fire', { volume: 0.55, rate: 1.1 - stage * 0.1 });
    game.particles.sparks(origin, 0xffa040, 18 + stage * 8, 5 + stage, 0.04);

    const pillar = (at, r, h, life) => {
      const base = v3(at.x, Math.max(game.terrain.height(at.x, at.z), game.terrain.waterLevel) - 0.2, at.z);
      const c = new Column(game, base, { radius: r, height: h, life, speed: 4 });
      c.tick = 0;
      columns.push(c);
      game.audio.play('fire', { pos: base, volume: 1, rate: 0.75, throttle: 0.08 });
      game.pieces.explode(tmp.copy(base).setY(base.y + 1), r * 2, power * 0.55, { fire: 0.9, up: 1.6, maxBreak: 30 });
      game.terrain.paint(base.x, base.z, r * 2.2, 'scorch', 0.7, true);
      game.vegetation.clear(base.x, base.z, r * 1.8);
    };

    const delayed = [];

    const impact = (o, point) => {
      if (o.kind === 'sun') {
        detonate(game, point, { radius: o.blast, power: power * 1.05, color: 0xff7426, fire: 0.75, crater: 0.9, shake: 1, sound: 'bigboom', up: 0.7, wave: true, maxBreak: 200 });
        game.fx.flash(0xffe0b0, 0.9, 3.5);
        game.fx.impact(0.24, 0xff5014);
        game.fx.godRays(point, 0.8, 0.7);
        game.fx.shockwave(point, o.blast * 2.4, { strength: 1.7, duration: 1.1, color: 0xffa040 });
        game.particles.blaze(point, o.blast * 0.7, 80, 0xff6a14, 2.6);
        game.particles.sparks(point, 0xffc050, 160, 30, 0.2);
        game.audio.play('thunder', { volume: 0.7, rate: 0.6, delay: 0.2 });
        const gy = game.terrain.height(point.x, point.z);
        columns.push(new Column(game, v3(point.x, gy - 0.5, point.z), { radius: o.blast * 0.24, height: o.blast * 2.2, life: 3, speed: 4.5 }));
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * TAU;
          delayed.push({ t: 0.25 + i * 0.07, run: () => pillar(v3(point.x + Math.cos(a) * o.blast * 0.85, 0, point.z + Math.sin(a) * o.blast * 0.85), 1.5 * S, 15, 2.6) });
        }
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * TAU + rand(-0.2, 0.2), v = rand(9, 17) * S;
          const b = orb({ vel: v3(Math.cos(a) * v, rand(13, 22), Math.sin(a) * v), size: 0.42, speed: 0, blast: 3.4 * size, power: power * 0.45, gravity: -22, kind: 'bomblet', delay: 0.1 + i * 0.02 });
          b.pos.set(point.x, point.y + 2, point.z);
        }
        return;
      }
      detonate(game, point, { radius: o.blast, power: o.power, color: 0xff7426, fire: 0.55, crater: 1, shake: 0.3 + stage * 0.12, maxBreak: o.kind === 'bomblet' ? 25 : 130 });
      game.particles.blaze(point, o.blast * 0.72, 22 + stage * 7);
      if (o.kind !== 'bomblet') {
        game.particles.sparks(point, 0xffb040, 36 + stage * 14, 15, 0.09);
        game.particles.stars(point, 0xffe080, 8 + stage * 3, o.blast * 0.6, 0.35);
      }
      if (stage >= 2 && o.kind !== 'bomblet') game.fx.impact(0.09, 0xff5a1c);
      if (o.pillar) pillar(point, 1.25 * S, 11, 2);
    };

    const effect = {
      kind: 'fire',
      // exposed so other magic can bend or swallow the projectiles
      get projectiles() { return orbs.filter((o) => o.core.visible); },
      consume(o) {
        o.dead = true;
      },
      update(dt) {
        t += dt;
        for (let i = orbs.length - 1; i >= 0; i--) {
          const o = orbs[i];
          if (o.dead) {
            this.drop(o);
            orbs.splice(i, 1);
            continue;
          }
          if (o.delay > 0) {
            o.delay -= dt;
            continue;
          }
          o.t += dt;
          if (o.homing && !o.captured) {
            dir.copy(o.homing).sub(o.pos);
            const d = dir.length();
            if (d < o.speed * dt + o.size * 0.7) {
              impact(o, o.homing.clone());
              this.drop(o);
              orbs.splice(i, 1);
              continue;
            }
            dir.multiplyScalar(o.speed / d);
            o.vel.lerp(dir, 1 - Math.exp(-(1.6 + o.t * (o.kind === 'sun' ? 2.5 : 8)) * dt));
          }
          o.vel.y += o.gravity * dt;
          const speed = o.vel.length();
          dir.copy(o.vel).divideScalar(speed || 1);
          next.copy(o.pos).addScaledVector(o.vel, dt);
          const hit = game.physics.raycast(o.pos, dir, speed * dt + o.size * 0.6);
          const ground = game.terrain.height(next.x, next.z);
          const water = next.y < game.terrain.waterLevel && ground < game.terrain.waterLevel;
          if (hit && o.kind === 'sun' && o.t < 4 && hit.piece) {
            // the sun burns straight through anything small on its way
            game.pieces.explode(o.pos, o.size * 1.5, power, { fire: 0.9, up: 0.3, maxBreak: 30 });
          }
          if ((hit && o.kind !== 'sun') || next.y < ground + (o.kind === 'sun' ? o.size * 0.5 : 0) || o.t > (o.kind === 'sun' ? 7 : 3.4) || water) {
            const point = hit && o.kind !== 'sun' ? v3(hit.point.x, hit.point.y, hit.point.z).addScaledVector(dir, -0.35) : next.clone();
            point.y = Math.max(point.y, ground + 0.2);
            impact(o, point);
            this.drop(o);
            orbs.splice(i, 1);
            continue;
          }
          o.pos.copy(next);
          this.draw(o, dt, dir);
        }
        for (let i = delayed.length - 1; i >= 0; i--) {
          delayed[i].t -= dt;
          if (delayed[i].t <= 0) {
            delayed[i].run();
            delayed.splice(i, 1);
          }
        }
        for (let i = columns.length - 1; i >= 0; i--) {
          const c = columns[i];
          const alive = c.update(dt);
          c.tick = (c.tick ?? 0) - dt;
          if (c.tick <= 0 && c.t < c.life - 0.5) {
            c.tick = 0.22;
            game.pieces.damageSegment(c.pos, tmp.copy(c.pos).setY(c.pos.y + c.height * 0.6).clone(), c.radius * 1.25, 20 * power, 6, 10);
            for (const p of game.pieces.dynamic) {
              if (Math.hypot(p.pos.x - c.pos.x, p.pos.z - c.pos.z) < c.radius * 2) {
                const v = p.body.linvel();
                p.body.setLinvel({ x: v.x, y: Math.min(14, v.y + 5), z: v.z }, true);
                game.pieces.ignite(p);
              }
            }
          }
          if (Math.random() < dt * 40) {
            tmp.set(c.pos.x + rand(-1, 1) * c.radius, c.pos.y + rand(0, 2), c.pos.z + rand(-1, 1) * c.radius);
            game.particles.emit(P.spark, tmp, v3(rand(-1, 1), rand(6, 16), rand(-1, 1)), { life: rand(0.6, 1.3), size: rand(0.08, 0.18), color: 0xffb040, intensity: 3 });
          }
          if (!alive) {
            c.dispose();
            columns.splice(i, 1);
          }
        }
        const lead = orbs[0];
        if (lead) light.set(lead.pos, (lead.kind === 'sun' ? 260 : 28) + Math.sin(t * 40) * 6, lead.kind === 'sun' ? 45 : 14 + stage * 6);
        else if (columns[0]) light.set(tmp.copy(columns[0].pos).setY(columns[0].pos.y + 4), 90, 30);
        else light.set(origin, 0);
        return orbs.length > 0 || columns.length > 0 || delayed.length > 0;
      },

      draw(o, dt, heading) {
        const grow = Math.min(1, 0.35 + o.t * (o.kind === 'sun' ? 1.6 : 5));
        const s = o.size * grow;
        o.core.visible = o.halo.visible = true;
        o.core.position.copy(o.pos);
        o.core.scale.setScalar(s);
        o.core.rotation.set(o.t * 5, o.t * 7, 0);
        o.halo.position.copy(o.pos);
        o.halo.scale.setScalar(s * (o.kind === 'sun' ? 1.65 : 2.1));
        const sun = o.kind === 'sun';
        const count = sun ? 9 : o.kind === 'bomblet' ? 1 : 3;
        for (let i = 0; i < count; i++) {
          const back = tmp.copy(o.pos).addScaledVector(o.vel, -dt * (i / count));
          randomDir(side).multiplyScalar(s * (sun ? 1 : 0.5));
          back.add(side);
          game.particles.emit(P.flame, back, side.set(rand(-0.6, 0.6), rand(0, 1.2), rand(-0.6, 0.6)), { life: rand(0.22, sun ? 0.9 : 0.5), size: s * rand(1.2, sun ? 1.8 : 2.6), end: s * 0.25, color: 0xff6a18, intensity: 2.2, alpha: 0.9 });
        }
        if (o.kind !== 'bomblet') {
          // spiralling embers
          side.set(-heading.z, 0, heading.x).normalize();
          up2.crossVectors(side, heading);
          for (let k = 0; k < (sun ? 6 : 2); k++) {
            const a = o.t * (sun ? 9 : 26) + (k / (sun ? 6 : 2)) * TAU;
            tmp.copy(o.pos).addScaledVector(side, Math.cos(a) * s * 2).addScaledVector(up2, Math.sin(a) * s * 2);
            game.particles.emit(P.glow, tmp, v3(), { life: sun ? 0.7 : 0.3, size: s * 0.4, end: 0.02, color: 0xffd060, intensity: 3 });
          }
        }
        if (Math.random() < 0.5) game.particles.emit(P.smoke, o.pos, side.set(rand(-0.4, 0.4), rand(0.3, 0.9), rand(-0.4, 0.4)), { life: rand(0.8, 1.6), size: s * 1.2, end: s * 3, color: 0x43304c, alpha: 0.5 });
        if (!sun) return;
        o.rings.forEach((r, i) => {
          r.position.copy(o.pos);
          r.scale.setScalar(s * (1.7 + i * 0.35));
          r.rotation.x += dt * (1.5 + i);
          r.rotation.y += dt * (2.2 - i);
        });
        game.sky.omenColor(0xff6a20);
        game.sky.omenTarget = Math.max(game.sky.omenTarget, 0.7);
        game.fx.shake(dt * 0.8, o.pos);
        o.burn = (o.burn ?? 0) - dt;
        if (o.burn <= 0) {
          o.burn = 0.14;
          const gy = game.terrain.height(o.pos.x, o.pos.z);
          const low = o.pos.y - gy;
          if (low < 14) {
            tmp.set(o.pos.x, gy, o.pos.z);
            game.terrain.paint(o.pos.x, o.pos.z, 4.5, 'scorch', 0.55, true);
            game.vegetation.clear(o.pos.x, o.pos.z, 3.5);
            game.vegetation.wave(tmp, 14, 0.8);
            let n = 0;
            for (const p of game.pieces.query(tmp.setY(gy + Math.min(6, low * 0.5)), 6.5)) {
              game.pieces.ignite(p);
              p.heat = Math.min(1, p.heat + 0.3);
              game.pieces.writeFx(p);
              if (++n > 40) break;
            }
            tmp.set(o.pos.x + rand(-3, 3), gy + 0.4, o.pos.z + rand(-3, 3));
            game.particles.fire(tmp, 1.6, 0.4, 8);
          }
        }
      },

      drop(o) {
        remove(game.scene, o.core, o.halo);
        if (o.rings) remove(game.scene, ...o.rings);
      },

      dispose() {
        for (const o of orbs) this.drop(o);
        for (const c of columns) c.dispose();
        orbs.length = columns.length = delayed.length = 0;
        light.release();
      },
    };
    return effect;
  },
};
