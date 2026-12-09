// Arcane beam. A needle, then a sustained ray, then braided rays, then a cannon that carves a
// trench, and at full charge a judgement: pillars from the sky closing on the mark.
import * as THREE from 'three';
import { mesh, remove, additiveShader, shellMaterial, Column, SPHERE_LOW, v3, spawnRocks, detonate } from './common.js';
import { NOISE } from '../render/glsl.js';
import { shared } from '../render/materials.js';
import { P } from '../fx/particles.js';
import { rand, randomDir, clamp, TAU, UP } from '../core/utils.js';
import { HALF } from '../world/layout.js';

const tube = new THREE.CylinderGeometry(1, 1, 1, 24, 160, true);
tube.translate(0, 0.5, 0);

function beamMaterial(color, intensity, alpha, speed, bands, start, taper) {
  return additiveShader({
    side: THREE.DoubleSide,
    uniforms: { uTime: shared.uTime, uColor: { value: new THREE.Color(color).multiplyScalar(intensity) }, uAlpha: { value: alpha }, uLen: { value: 10 }, uSpeed: { value: speed }, uBands: { value: bands }, uStart: { value: start }, uTaper: { value: taper } },
    vertexShader: 'varying vec2 vUv; varying vec3 vN, vV, vA; uniform float uTime, uLen, uStart, uTaper; void main(){ vUv = uv; vec3 p = position; float w = 1.0 + 0.12*sin(uv.y*uLen*2.6 - uTime*38.0); w *= mix(uStart, 1.0, clamp(uv.y*uLen/uTaper, 0.0, 1.0)); p.xz *= w; vec4 mv = modelViewMatrix*vec4(p,1.0); vN = normalize(normalMatrix*normal); vV = -mv.xyz; vA = normalize(mat3(modelViewMatrix)*vec3(0.0,1.0,0.0)); gl_Position = projectionMatrix*mv; }',
    fragmentShader: /* glsl */ `
      uniform float uTime, uAlpha, uLen, uSpeed, uBands;
      uniform vec3 uColor;
      varying vec2 vUv; varying vec3 vN, vV, vA;
      ${NOISE}
      void main(){
        // soft edges measured across the beam, so it stays solid even seen almost end on
        vec3 across = normalize(vV - vA*dot(vV, vA));
        float facing = abs(dot(normalize(vN), across));
        float y = vUv.y*uLen;
        float a = vUv.x*6.28318;
        float n = vnoise(vec3(cos(a)*1.8, sin(a)*1.8, y*0.55 - uTime*uSpeed));
        float streak = uBands > 0.5 ? smoothstep(0.38, 0.72, n)*1.3 + 0.25 : 1.0;
        float alpha = uAlpha*streak*pow(facing, uBands > 0.5 ? 0.8 : 1.6);
        gl_FragColor = vec4(uColor, alpha);
      }`,
  });
}

const tmp = v3(), side = v3(), up = v3(), a0 = v3(), b0 = v3();
const WIDTH = [0.11, 0.21, 0.28, 0.72, 1.35];
const TIME = [0.32, 1.1, 1.8, 2.5, 3.6];
const BRAIDS = [0, 0, 2, 4, 5];
const AREA = [1.4, 1.9, 2.8, 4.2, 12];

export default {
  id: 'beam', name: 'Arcane Beam', color: '#38b8ff', color2: '#c8a4ff', points: 6,

  area(stage, size) { return AREA[stage] * size; },

  cast(game, { power, size, stage }) {
    const mega = stage >= 3; // pierces everything
    const width = WIDTH[stage] * Math.sqrt(size);
    // the beam starts as a needle at the staff and swells with distance, so it never blinds the caster
    const start = mega ? 0.05 : stage ? 0.25 : 0.4, reach = mega ? 38 : stage ? 8 : 2.5;
    const taper = (d) => start + (1 - start) * clamp(d / reach, 0, 1);
    const duration = TIME[stage];
    const core = mesh(game.scene, tube, beamMaterial(0xeaf8ff, mega ? 1.5 : 3.2, mega ? 0.9 : 1, 22, 0, start, reach), 17);
    const mid = mesh(game.scene, tube, beamMaterial(mega ? 0x0868ff : 0x38a8ff, mega ? 1.1 : 2.6, mega ? 0.62 : 0.85, 14, 1, start, reach), 16);
    const outer = mesh(game.scene, tube, beamMaterial(0x8a28ff, mega ? 1.0 : 1.5, 0.55, 9, 1, start, reach), 15);
    const braids = Array.from({ length: BRAIDS[stage] }, (_, i) => mesh(game.scene, tube, beamMaterial(i % 2 ? 0x9a50ff : 0x40c0ff, mega ? 1.4 : 2.4, 0.75, 18, 1, start, reach), 16));
    const flare = mesh(game.scene, SPHERE_LOW, shellMaterial(0x70c8ff, 1.0, 2.6), 17);
    const muzzle = mesh(game.scene, SPHERE_LOW, shellMaterial(0xb090ff, 1.0, 2.2), 17);
    const rings = Array.from({ length: [0, 1, 2, 4, 6][stage] }, (_, i) => game.circles.spawn(v3(), UP, { color: i % 2 ? 0x8a60ff : 0x48b8ff, points: i % 2 ? 6 : 8, radius: (stage >= 3 ? [0.4, 0.75, 1.3, 2.1, 3, 4] : [0.35, 0.55])[i], duration: duration + 0.2, spin: i % 2 ? -2.5 : 2.5, intensity: 2, fadeIn: 0.1 + i * 0.05 }));
    const light = game.lights.hold(0x58b0ff, 40, 18 + stage * 4);
    const hum = game.audio.play('beam', { loop: true, volume: 0.7 + stage * 0.09, rate: 1.3 - stage * 0.15, reverb: 0.2 });
    game.audio.play('zap', { volume: 0.5, rate: 0.85 - stage * 0.1 });
    if (mega) {
      game.audio.play('explosion', { volume: 0.7, rate: 1.4 - (stage - 3) * 0.6 });
      game.fx.flash(0xd8ecff, 0.55, 7);
      game.fx.impact(0.1, 0x2a60ff);
    }

    let t = 0, tick = 0, dig = 0, fade = 1, ending = false, finished = false;
    const origin = v3(), dir = v3(), end = v3(), q = new THREE.Quaternion();
    const mark = v3();

    // orbital pillars of the final stage
    const pillars = [];
    if (stage >= 4) {
      for (let i = 0; i < 6; i++) pillars.push({ column: null, angle: (i / 6) * TAU });
      game.audio.play('riser', { volume: 0.6, rate: 0.9 });
    }

    const effect = {
      kind: 'beam',
      origin, dir,
      length: 0,
      bend: null, // set by interactions when a black hole takes hold of the ray
      update(dt) {
        t += dt;
        if (t >= duration) ending = true;
        if (ending) fade -= dt * (stage >= 3 ? 3 : 5);
        if (fade <= 0) {
          if (stage >= 4) return this.judge(dt);
          return false;
        }
        game.viewmodel.sustain = ending ? 0 : 0.2;
        game.viewmodel.sustainPower = stage;

        game.viewmodel.worldOrigin(game.camera, origin, mega ? 2.2 : 1.5);
        const aim = game.spells.aim(180);
        dir.copy(aim.point).sub(origin).normalize();
        mark.copy(aim.point);
        let length, hit = null;
        if (this.bend) {
          dir.copy(this.bend).sub(origin);
          length = dir.length();
          dir.divideScalar(length);
          end.copy(this.bend);
        } else if (mega) {
          length = 140;
          end.copy(origin).addScaledVector(dir, length);
        } else {
          hit = game.physics.raycast(origin, dir, 140);
          length = hit ? hit.distance : 140;
          end.copy(origin).addScaledVector(dir, length);
        }
        this.length = length;
        q.setFromUnitVectors(UP, dir);
        const grow = Math.min(1, t * 9) * Math.max(0, fade);
        const flicker = 1 + Math.sin(t * 60) * 0.06 + rand(-0.04, 0.04);
        for (const [m, w] of [[core, mega ? 0.26 : 0.42], [mid, mega ? 0.85 : 1], [outer, mega ? 1.7 : 1.75]]) {
          m.position.copy(origin);
          m.quaternion.copy(q);
          m.scale.set(width * w * grow * flicker, length, width * w * grow * flicker);
          m.material.uniforms.uLen.value = length;
        }
        side.crossVectors(dir, UP).normalize();
        up.crossVectors(side, dir);
        // smaller rays corkscrewing around the main one, meeting it at the far end
        braids.forEach((m, i) => {
          const a = t * 7 + (i / braids.length) * TAU;
          const off = width * (mega ? 3.2 : 3.6);
          a0.copy(origin).addScaledVector(side, Math.cos(a) * off * 0.35).addScaledVector(up, Math.sin(a) * off * 0.35);
          b0.copy(origin).addScaledVector(dir, Math.min(length, 70)).addScaledVector(side, Math.cos(a + 2.4) * off).addScaledVector(up, Math.sin(a + 2.4) * off);
          tmp.subVectors(b0, a0);
          const l = tmp.length();
          m.position.copy(a0);
          m.quaternion.setFromUnitVectors(UP, tmp.divideScalar(l));
          m.scale.set(width * 0.22 * grow, l, width * 0.22 * grow);
          m.material.uniforms.uLen.value = l;
        });
        muzzle.position.copy(origin);
        muzzle.scale.setScalar((mega ? 0.11 + stage * 0.02 : 0.065 + stage * 0.012) * grow * flicker);
        flare.position.copy(end);
        flare.scale.setScalar(width * (mega ? 3 : 4.5) * grow * flicker);
        flare.visible = !mega && !!hit;
        light.set(tmp.copy(end).addScaledVector(dir, -1), 42 * grow, 18 + stage * 4);
        rings.forEach((r, i) => {
          const at = [4, 8, 14, 22, 31, 42][i] + ((t * 3) % 1) * 1.2;
          r.c.orient(tmp.copy(origin).addScaledVector(dir, Math.min(at, length)), dir);
        });

        // twin helices winding along the beam
        const n = 5 + stage * 3;
        for (let i = 0; i < n; i++) {
          const d = ((i + Math.random()) / n) * Math.min(length, 50);
          const a = d * 1.7 - t * 22 + (i % 2) * Math.PI;
          const w = width * taper(d);
          tmp.copy(origin).addScaledVector(dir, d).addScaledVector(side, Math.cos(a) * w * 2.1).addScaledVector(up, Math.sin(a) * w * 2.1);
          game.particles.emit(i % 5 === 0 ? P.star : P.glow, tmp, v3().copy(dir).multiplyScalar(6), { life: rand(0.15, 0.4), size: w * (mega ? rand(0.16, 0.34) : rand(0.4, 0.8)), end: 0.02, color: i % 2 ? 0x40b0ff : 0x9050ff, intensity: 2.2 });
        }

        if (stage >= 4) this.orbit(dt);
        if (ending) return true;
        tick -= dt;
        dig -= dt;
        if (mega) {
          game.fx.shake(dt * (1.2 + (stage - 3) * 1.1));
          game.fx.aberr = Math.max(game.fx.aberr, 0.018);
          if (tick <= 0) {
            tick = 0.07;
            game.pieces.damageSegment(tmp.copy(origin).addScaledVector(dir, 2).clone(), end, (stage >= 4 ? 3.2 : 1.8) * Math.sqrt(size), 55 * power, 9 * Math.sqrt(power), stage >= 4 ? 90 : 60);
          }
          // carve a molten trench where the beam meets the land
          if (dig <= 0) {
            dig = 0.14;
            let first = null, last = null;
            for (let d = 4; d < Math.min(length, 120); d += 1.5) {
              tmp.copy(origin).addScaledVector(dir, d);
              if (Math.abs(tmp.x) > HALF - 3 || Math.abs(tmp.z) > HALF - 3) break;
              if (tmp.y < game.terrain.height(tmp.x, tmp.z) + width * 1.1) {
                if (!first) first = tmp.clone();
                last = tmp.clone();
                if (first.distanceTo(last) > width * 6) break;
              }
            }
            if (first) {
              const cr = width * (stage >= 4 ? 2.3 : 2.4);
              game.terrain.trench(first.x, first.z, last.x, last.z, cr, 0.22 + (stage - 3) * 0.2);
              for (const at of [first, last]) {
                at.y = game.terrain.height(at.x, at.z) + 0.4;
                game.pieces.disturb(at, cr);
                game.particles.blaze(at, 1.4 + (stage - 3), 5, 0x58a8ff);
                game.particles.smoke(at, 0x42305c, 1.3 + (stage - 3), 3);
                spawnRocks(game, at, cr, 2, 9);
              }
              game.vegetation.wave(first, 14, 0.8);
            }
          }
        } else if (hit) {
          if (tick <= 0) {
            tick = 0.06;
            const a = v3().copy(end).addScaledVector(dir, -0.3), b = v3().copy(end).addScaledVector(dir, 0.9 + stage * 0.6);
            game.pieces.damageSegment(a, b, (0.65 + stage * 0.22) * size, 17 * power, 8 * Math.sqrt(power), 10 + stage * 6);
          }
          game.particles.sparks(end, 0x90d8ff, 3 + stage * 2, 9 + stage, 0.07);
          if (Math.random() < 0.35) game.particles.smoke(end, 0x3c2c52, 0.45 + stage * 0.2, 1);
          if (Math.random() < 0.15) game.particles.emit(P.ring, end, v3(), { life: 0.3, size: 0.4, end: (2.6 + stage) * size, color: 0x80c0ff, intensity: 2 });
          const g = game.terrain.height(end.x, end.z);
          if (end.y - g < 0.3 && dig <= 0) {
            dig = 0.16;
            game.terrain.crater(end.x, end.z, (1.1 + stage * 0.35) * size, 0.2 + stage * 0.06, { scorch: 1, heat: true, cracks: false });
            game.pieces.disturb(end, (1.4 + stage * 0.35) * size);
            spawnRocks(game, end, 1, 1 + stage, 6);
          }
          // each braid scorches its own spot
          if (braids.length && Math.random() < dt * 12) {
            tmp.copy(end).add(v3(rand(-1.5, 1.5), rand(-0.5, 1), rand(-1.5, 1.5)).multiplyScalar(size));
            game.pieces.explode(tmp, 1.6, 0.5 * power, { fire: 0.4, maxBreak: 8 });
            game.particles.sparks(tmp, 0xc0a0ff, 10, 8, 0.07);
          }
          game.fx.shake(dt * (0.4 + stage * 0.3));
        }
        if (Math.random() < 0.3) {
          randomDir(tmp).multiplyScalar(width * start * 4).add(origin);
          game.particles.emit(P.spark, tmp, v3().copy(dir).multiplyScalar(rand(10, 26)), { life: 0.4, size: 0.05, color: 0xbfe4ff, intensity: 3 });
        }
        return true;
      },

      // six pillars wheel around the mark and close in
      orbit(dt) {
        const k = clamp(t / duration, 0, 1);
        const radius = 13 * size * (1 - k * 0.92);
        game.sky.omenColor(0x2870ff);
        game.sky.omenTarget = Math.max(game.sky.omenTarget, 0.8);
        pillars.forEach((p, i) => {
          if (t < 0.15 + i * 0.12) return;
          const a = p.angle + t * (0.8 + k * 1.8);
          tmp.set(mark.x + Math.cos(a) * radius, 0, mark.z + Math.sin(a) * radius);
          tmp.y = game.terrain.height(tmp.x, tmp.z) - 0.3;
          if (!p.column) {
            p.column = new Column(game, tmp, { radius: 0.85 * size, height: 46, color: 0x1860ff, color2: 0x90e0ff, life: 99, speed: -5 });
            game.audio.play('zap', { pos: tmp, volume: 0.8, rate: 0.5 });
          }
          p.column.move(tmp);
          p.column.update(dt);
          p.tick = (p.tick ?? 0) - dt;
          if (p.tick <= 0) {
            p.tick = 0.24;
            const at = tmp.clone().setY(tmp.y + 1);
            game.pieces.explode(at, 2.6 * size, 0.7 * power, { fire: 0.2, up: 0.9, maxBreak: 14 });
            game.terrain.crater(at.x, at.z, 1.8 * size, 0.18, { scorch: 0.8, heat: true, cracks: false });
            game.pieces.disturb(at, 2);
            game.particles.sparks(at, 0x90d0ff, 12, 10, 0.1);
          }
        });
        mark.y = Math.max(mark.y, game.terrain.height(mark.x, mark.z));
      },

      judge() {
        if (finished) return false;
        finished = true;
        const at = mark.clone();
        at.y = Math.max(at.y, game.terrain.height(at.x, at.z)) + 0.6;
        // the mark may be far off or in open sky: bring the verdict to the ground
        if (at.y - game.terrain.height(at.x, at.z) > 12) at.y = game.terrain.height(at.x, at.z) + 1;
        detonate(game, at, { radius: 15 * size, power: power * 0.9, color: 0x58a8ff, fire: 0.3, crater: 0.8, shake: 1, sound: 'bigboom', up: 0.8, wave: true, maxBreak: 200 });
        game.fx.flash(0xe0f0ff, 0.95, 3.5);
        game.fx.impact(0.26, 0x2050ff);
        game.fx.godRays(at, 0.8, 0.7);
        game.fx.shockwave(at, 36 * size, { strength: 1.8, duration: 1.1, color: 0x90d0ff });
        game.particles.sparks(at, 0xc0e8ff, 150, 30, 0.2);
        game.particles.blaze(at, 8, 50, 0x3880ff, 2);
        game.audio.play('thunder', { volume: 1, rate: 0.6, reverb: 0.6 });
        const spell = new Column(game, v3(at.x, game.terrain.height(at.x, at.z) - 1, at.z), { radius: 4.5 * size, height: 70, color: 0x1860ff, color2: 0xc0f0ff, life: 1.5, speed: -7 });
        for (const p of pillars) p.column?.dispose();
        pillars.length = 0;
        game.spells.add('afterglow', {
          kind: 'afterglow',
          update: (dt) => spell.update(dt),
          dispose: () => spell.dispose(),
        });
        return false;
      },

      dispose() {
        remove(game.scene, core, mid, outer, flare, muzzle, ...braids);
        for (const p of pillars) p.column?.dispose();
        for (const r of rings) r.duration = Math.min(r.duration, r.age + 0.2);
        light.release();
        hum?.stop(0.25);
        game.viewmodel.sustain = 0;
      },
    };
    return effect;
  },
};
