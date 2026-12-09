// Supernova. A quick star-pop, a nova, a ringed nova, a triple detonation, and at full charge
// Genesis: the sky goes dark, a sun swells over the land and unmakes it.
import * as THREE from 'three';
import { mesh, remove, plasmaMaterial, shellMaterial, columnMaterial, Column, SPHERE, v3, detonate } from './common.js';
import { P } from '../fx/particles.js';
import { rand, randomDir, clamp, ease, TAU, UP } from '../core/utils.js';

const tmp = v3(), vel = v3();
const BLAST = [6, 10, 15, 21, 31];
const SIZE = [0.8, 1.2, 1.5, 1.9, 3.4];
const RISE = [0.3, 0.55, 0.7, 0.75, 0.9];
const SWELL = [0.25, 0.6, 1.0, 1.1, 2.2];
const COLLAPSE = [0.14, 0.24, 0.32, 0.36, 0.6];
const torusGeo = new THREE.TorusGeometry(1, 0.035, 8, 96);

export default {
  id: 'supernova', name: 'Supernova', color: '#ff3fa4', color2: '#fff0a8', points: 8,

  area(stage, size) { return BLAST[stage] * Math.pow(size, 0.8); },

  // the star detonates in the air above the aim point, a safe distance from the caster
  locate(game, aim, stage, size) {
    const blast = BLAST[stage] * Math.pow(size, 0.8);
    const target = v3().copy(aim.point);
    if (!aim.hit) target.y = game.terrain.height(target.x, target.z);
    const eye = game.eye;
    const flat = v3(target.x - eye.x, 0, target.z - eye.z);
    const d = flat.length();
    if (d < blast * 0.9) {
      const f = d > 1 ? flat.normalize() : game.player.forward().setY(0).normalize();
      target.set(eye.x + f.x * blast * 0.95, 0, eye.z + f.z * blast * 0.95);
      target.y = game.terrain.height(target.x, target.z);
    }
    return target;
  },

  cast(game, { origin, target, power, size, stage }) {
    const blast = BLAST[stage] * Math.pow(size, 0.8);
    const eye = game.eye;
    const ground = Math.max(game.terrain.height(target.x, target.z), target.y);
    const hover = v3(target.x, ground + 2.5 + stage * 1.2 + (stage === 4 ? 6 : 0), target.z);
    const genesis = stage === 4;

    const core = mesh(game.scene, SPHERE, plasmaMaterial(0xfff0d0, 0xffb040, 0xe0107a, { wobble: 0.22, freq: 2, intensity: 0.8 }));
    const corona = mesh(game.scene, SPHERE, shellMaterial(0xff50b0, 1.5, 1.6), 14);
    const outer = mesh(game.scene, SPHERE, shellMaterial(0xffc050, 2.8, 1.0), 14);
    const light = game.lights.hold(0xffb0d0, 50, 30 + stage * 8);
    const riser = game.audio.play('riser', { volume: 0.6 + stage * 0.1, rate: [3, 2.2, 1.6, 1.45, 0.82][stage] });
    game.audio.play('whoosh', { volume: 0.8, rate: 0.6 - stage * 0.05 });
    const rings = [];
    const orbits = Array.from({ length: stage >= 2 ? stage : 0 }, (_, i) => {
      const m = mesh(game.scene, torusGeo, columnMaterial(i % 2 ? 0xffc050 : 0xff3fa4, 0xfff0c0, 3), 16);
      m.rotation.set(i * 0.9, i * 1.7, 0);
      m.visible = false;
      return m;
    });
    let t = 0, phase = 0, phaseT = 0, wave = 0, shell = null, flashShell = null, mushroom = 0, column = null;
    const S = SIZE[stage] * Math.sqrt(size);
    const novaRings = [];
    const pulses = stage === 3 ? [0.55, 1.1] : genesis ? [0.7, 1.4] : [];
    let pulse = 0;

    const set = (pos, s) => {
      core.position.copy(pos);
      core.scale.setScalar(s);
      corona.position.copy(pos);
      corona.scale.setScalar(s * 1.55);
      outer.position.copy(pos);
      outer.scale.setScalar(s * 2.4);
      for (const [i, m] of orbits.entries()) {
        m.visible = phase === 1;
        m.position.copy(pos);
        m.scale.setScalar(s * (2 + i * 0.55));
      }
    };

    const effect = {
      kind: 'nova',
      center: hover,
      blast,
      get ignited() { return phase >= 3; },
      update(dt) {
        t += dt;
        phaseT += dt;
        if (stage >= 3 && phase < 3) {
          // day turns to night around the swelling star
          game.sky.omenColor(genesis ? 0x401040 : 0x90206a);
          game.sky.omenTarget = Math.max(game.sky.omenTarget, genesis ? 1 : 0.55);
          game.sky.stormTarget = Math.max(game.sky.stormTarget, genesis ? 1.35 : 0.8);
        }
        orbits.forEach((m, i) => {
          m.rotation.x += dt * (1.2 + i * 0.5);
          m.rotation.y += dt * (2.4 - i * 0.7);
        });
        if (phase === 0) {
          const k = Math.min(1, phaseT / RISE[stage]);
          tmp.lerpVectors(origin, hover, ease.inOut(k));
          tmp.y += Math.sin(k * Math.PI) * 3;
          set(tmp, 0.2 + k * S * 0.45);
          light.set(tmp, 50);
          game.particles.stars(tmp, 0xffe0a0, 1 + stage, 0.8, 0.3);
          game.particles.emit(P.glow, tmp, v3(), { life: 0.4, size: S * k + 0.4, end: 0.1, color: 0xff60b0, intensity: 2 });
          if (k >= 1) {
            phase = 1;
            phaseT = 0;
            const gy = game.terrain.height(hover.x, hover.z);
            const life = SWELL[stage] + COLLAPSE[stage] + 0.5;
            const face = v3(eye.x - hover.x, 0, eye.z - hover.z).normalize();
            rings.push(game.circles.spawn(v3(hover.x, gy + 0.3, hover.z), UP, { color: 0xff4fa8, points: 8, radius: blast * 0.7, duration: life, spin: 1.6, intensity: 1.8, fadeIn: 0.6 }));
            if (stage >= 1) rings.push(game.circles.spawn(hover, face, { color: 0xffd070, points: 7, radius: S * 4, duration: life - 0.4, spin: -2.4, variant: 1, intensity: 2 }));
            if (stage >= 2) rings.push(game.circles.spawn(hover, v3(0.5, 1, 0.2).normalize(), { color: 0xff80c8, points: 6, radius: S * 3, duration: life - 0.4, spin: 3, intensity: 2 }));
            if (stage >= 3) rings.push(game.circles.spawn(v3(hover.x, hover.y + S * 4, hover.z), v3(0, -1, 0), { color: 0xffe0a0, points: 5, radius: blast * 0.45, duration: life, spin: -0.7, intensity: 2, fadeIn: 0.8 }));
            if (genesis) {
              rings.push(game.circles.spawn(v3(hover.x, gy + 0.35, hover.z), UP, { color: 0xffc060, points: 6, radius: blast * 1.1, duration: life, spin: -0.5, intensity: 1.4, variant: 1, fadeIn: 1.2 }));
              for (let i = 0; i < 6; i++) {
                const a = (i / 6) * TAU;
                const at = v3(hover.x + Math.cos(a) * blast * 0.65, hover.y + 3, hover.z + Math.sin(a) * blast * 0.65);
                rings.push(game.circles.spawn(at, v3(hover.x - at.x, 3, hover.z - at.z).normalize(), { color: i % 2 ? 0xff50b0 : 0xffd060, points: 7, radius: 3.5, duration: life, spin: i % 2 ? 2 : -2, intensity: 2.2, fadeIn: 0.4 + i * 0.15 }));
              }
              game.audio.play('thunder', { volume: 0.9, rate: 0.42, reverb: 0.7 });
            }
          }
        } else if (phase === 1) {
          // swelling star drinking in light
          const k = Math.min(1, phaseT / SWELL[stage]);
          set(hover, S * (0.7 + ease.out(k) * 0.9) * (1 + Math.sin(phaseT * 38) * 0.035 * k));
          light.set(hover, 40 + k * (60 + stage * 35), 45 + stage * 8);
          game.particles.gather(hover, blast * 0.55, 0xffd0f0, 2 + stage * 2, 0.13, 0.7);
          game.particles.gather(hover, blast * 0.3, 0xfff0a0, 1 + stage, 0.2, 0.5);
          game.fx.godRays(hover, 0.08 + k * 0.2, 0.6);
          game.fx.shake(dt * 0.2 * stage * k, hover);
          if (stage >= 3) {
            game.vegetation.wave(v3(hover.x, 0, hover.z), blast, -0.5);
            // loose things are drawn up towards it
            for (const p of game.pieces.dynamic) {
              if (p.pos.distanceTo(hover) > blast * 0.7) continue;
              const v = p.body.linvel();
              tmp.subVectors(hover, p.pos).normalize().multiplyScalar(9 * dt);
              p.body.setLinvel({ x: v.x + tmp.x, y: v.y + tmp.y + 14 * dt, z: v.z + tmp.z }, true);
            }
          }
          if (k >= 1) { phase = 2; phaseT = 0; riser?.stop(0.05); }
        } else if (phase === 2) {
          // held breath: collapse to a pinpoint
          const k = Math.min(1, phaseT / COLLAPSE[stage]);
          set(hover, Math.max(0.12, S * 1.6 * (1 - ease.in(k))));
          if (stage >= 2) game.sky.stormTarget = 1.3;
          if (k >= 1) {
            phase = 3;
            phaseT = 0;
            this.ignite();
          }
        } else {
          const span = 0.55 + stage * 0.14;
          const k = Math.min(1, phaseT / span);
          const r = blast * ease.out(k);
          shell.scale.setScalar(Math.max(0.5, r));
          shell.material.uniforms.uAlpha.value = (1 - k) * (0.65 - stage * 0.08);
          flashShell.scale.setScalar(Math.max(0.5, r * 0.62));
          flashShell.material.uniforms.uAlpha.value = Math.max(0, 1 - k * 2.8) * (1 - stage * 0.14);
          light.set(hover, (450 - stage * 75) * Math.max(0, 1 - phaseT * 1.5) ** 2, blast * 3);
          for (const ring of novaRings) {
            const u = clamp((phaseT - ring.delay) / ring.span, 0, 1);
            ring.m.visible = u > 0 && u < 1;
            ring.m.scale.setScalar(Math.max(0.1, blast * ring.reach * ease.out(u)));
            ring.m.material.uniforms.uAlpha.value = 1 - u;
          }
          // further detonations follow in the larger stages
          if (pulse < pulses.length && phaseT >= pulses[pulse]) {
            pulse++;
            const high = v3(hover.x, hover.y + pulse * blast * 0.22, hover.z);
            game.fx.flash(0xfff0d0, 0.35, 7);
            game.fx.shake(0.8);
            game.fx.shockwave(high, blast * (1.8 + pulse * 0.4), { strength: 1.4, duration: 0.9, color: pulse > 1 ? 0xffe090 : 0xff80c0 });
            game.particles.blaze(high, blast * 0.28, 24, pulse > 1 ? 0xffb040 : 0xff4890, 1.3);
            game.particles.stars(high, 0xffffff, 30, blast * 0.4, 0.8);
            game.audio.play('bigboom', { volume: 1, rate: 0.7 + pulse * 0.2, reverb: 0.5 });
            const ang = rand(0, TAU), d = blast * 0.4;
            const side = v3(hover.x + Math.cos(ang) * d, 0, hover.z + Math.sin(ang) * d);
            side.y = game.terrain.height(side.x, side.z) + 1;
            detonate(game, side, { radius: blast * 0.4, power: 0.9 * power, color: 0xff90c0, fire: 0.5, crater: 0.7, shake: 0.3, visuals: true, maxBreak: 80, wave: true });
          }
          // damage front sweeps outwards
          if (wave === 0 && phaseT > 0.03) {
            wave = 1;
            game.pieces.explode(hover, blast * 0.36, 2.4 * Math.min(power, 2), { fire: 0.4, up: 0.6, maxBreak: 90, push: 1.25 });
            game.pieces.shockwave(hover, blast * 1.05, 1.1 * Math.min(power, 2.4), blast * 1.5 + 8, { fire: 0.35, up: 0.65, maxBreak: 140 + stage * 80, maxThrow: 260 + stage * 90, push: 1.25 });
          }
          mushroom += dt;
          if (stage >= 1 && phaseT < 1 + stage * 0.45 && mushroom > 0.05) {
            mushroom = 0;
            const h = phaseT * (4 + stage * 1.5);
            const w = blast / 14;
            tmp.set(hover.x + rand(-2, 2) * w, ground + h * rand(0.2, 0.7), hover.z + rand(-2, 2) * w);
            game.particles.emit(P.smoke, tmp, v3(rand(-0.8, 0.8), rand(4, 8) * Math.sqrt(w), rand(-0.8, 0.8)), { life: rand(2.4, 3.6), size: 2 * w, end: 4.4 * w, color: 0x57305c, alpha: 0.85, drag: 0.5 });
            for (let i = 0; i < 3; i++) {
              const a = rand(0, TAU);
              tmp.set(hover.x + Math.cos(a) * 2 * w, ground + 3 + h, hover.z + Math.sin(a) * 2 * w);
              game.particles.emit(P.smoke, tmp, v3(Math.cos(a) * rand(3, 7) * w, rand(0.5, 3), Math.sin(a) * rand(3, 7) * w), { life: rand(2.2, 3.4), size: 2 * w, end: 5 * w, color: i ? 0x6a3a68 : 0xd8607a, alpha: 0.88, drag: 0.9 });
            }
            if (phaseT < 1.1) {
              tmp.set(hover.x + rand(-3, 3) * w, ground + h * 0.5 + rand(0, 4), hover.z + rand(-3, 3) * w);
              game.particles.blaze(tmp, 3 * w, 5, 0xff5878, 1.8);
            }
          }
          if (column && !column.update(dt)) {
            column.dispose();
            column = null;
          }
          game.sky.stormTarget = Math.max(game.sky.stormTarget, 1 - phaseT * 0.4);
          if (genesis) {
            game.sky.omenColor(0xff70a0);
            game.sky.omenTarget = Math.max(game.sky.omenTarget, clamp(1 - phaseT * 0.25, 0, 1));
          }
          if (phaseT > 1.4 + stage * 0.4) return false;
        }
        return true;
      },

      ignite() {
        core.visible = corona.visible = outer.visible = false;
        for (const m of orbits) m.visible = false;
        shell = mesh(game.scene, SPHERE, shellMaterial(0xff60a8, 1.8, 2), 18);
        flashShell = mesh(game.scene, SPHERE, plasmaMaterial(0xffffff, 0xfff0c0, 0xff70b0, { wobble: 0.12, freq: 3, additive: true, alpha: 0.45 }), 17);
        shell.position.copy(hover);
        flashShell.position.copy(hover);
        game.spells.interactions.nova(hover, blast);
        game.fx.flash(0xfff4f8, 0.5 + stage * 0.08, 6);
        if (stage >= 1) game.fx.impact(0.12 + stage * 0.06, 0xd0207a);
        game.fx.godRays(hover, 0.28 + stage * 0.05, 1.4);
        game.fx.shake(0.4 + stage * 0.2);
        game.fx.aberr = 0.02 + stage * 0.015;
        game.fx.shockwave(hover, blast * 2.6, { strength: 0.8 + stage * 0.35, duration: 0.8 + stage * 0.12, color: 0xffa0d0 });
        if (stage >= 2) game.fx.shockwave(hover, blast * 1.6, { strength: 1.2, duration: 0.7, color: 0xfff0a0, screen: true });
        game.audio.play('bigboom', { volume: 0.7 + stage * 0.15, rate: 1.1 - stage * 0.12, reverb: 0.55 });
        game.audio.play('bigboom', { pos: hover, volume: 1, rate: 1.1, delay: 0.12 });
        if (stage >= 2) game.audio.play('thunder', { volume: 0.8, rate: 0.7, delay: 0.25 });
        // horizontal and tilted shock rings
        const count = [0, 0, 1, 2, 4][stage];
        for (let i = 0; i < count; i++) {
          const m = mesh(game.scene, torusGeo, columnMaterial(i % 2 ? 0xffd060 : 0xff50b0, 0xffffff, 2), 19);
          m.position.copy(hover);
          if (i === 0) m.rotation.x = Math.PI / 2;
          else m.rotation.set(Math.PI / 2 + (i % 2 ? 0.55 : -0.45) * (i * 0.6), i * 1.3, 0);
          m.visible = false;
          novaRings.push({ m, delay: i * 0.14, span: 0.9 + i * 0.12, reach: 1.25 + i * 0.12 });
        }
        // crater and debris at the heart
        const gy = game.terrain.height(hover.x, hover.z);
        const cr = clamp(blast * 0.5, 3, 18);
        if (hover.y - gy < blast) {
          detonate(game, v3(hover.x, gy + 0.6, hover.z), { radius: cr, power: 1.4 * Math.min(power, 2), color: 0xff70a0, fire: 0.5, crater: 1, shake: 0.6, visuals: false, maxBreak: 60, knock: 1.4 });
          game.terrain.paint(hover.x, hover.z, blast * 0.85, 'scorch', 0.75);
          game.vegetation.clear(hover.x, hover.z, blast * 0.7);
        }
        for (let i = 0; i < 50 + stage * 55; i++) {
          randomDir(vel).multiplyScalar(rand(0.6, 1.6) * (blast + 10));
          vel.y = Math.abs(vel.y) * 0.7;
          game.particles.emit(P.spark, hover, vel, { life: rand(0.6, 1.8), size: rand(0.1, 0.18 + stage * 0.07), color: Math.random() < 0.5 ? 0xffe090 : 0xff60b0, intensity: 3, drag: 1.5, gravity: -5 });
        }
        game.particles.stars(hover, 0xffffff, 20 + stage * 16, blast * 0.5, 0.8);
        game.particles.blaze(hover, blast * 0.4, 24 + stage * 6, 0xff5a80, 1.4);
        game.particles.groundRing(v3(hover.x, gy, hover.z), blast * 0.8, 0xe0a8c0, 54, (x, z) => game.terrain.height(x, z));
        if (genesis) column = new Column(game, v3(hover.x, gy - 1, hover.z), { radius: blast * 0.1, height: 110, color: 0xff3890, color2: 0xffe0a0, life: 2.8, speed: -4 });
      },

      dispose() {
        remove(game.scene, core, corona, outer, ...orbits, ...novaRings.map((r) => r.m));
        if (shell) remove(game.scene, shell, flashShell);
        column?.dispose();
        for (const r of rings) r.duration = Math.min(r.duration, r.age + 0.2);
        light.release();
        riser?.stop(0.1);
      },
    };
    return effect;
  },
};
