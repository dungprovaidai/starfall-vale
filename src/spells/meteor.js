// Meteor shower. 3 stones, then 7, then 14, then 26 and a boulder, and finally waves of 40
// followed by a mountain falling out of a red sky.
import * as THREE from 'three';
import { mesh, plasmaMaterial, shellMaterial, SPHERE_LOW, v3, detonate } from './common.js';
import { NOISE } from '../render/glsl.js';
import { shared } from '../render/materials.js';
import { P } from '../fx/particles.js';
import { rand, TAU, UP } from '../core/utils.js';

const rockGeo = (() => {
  const g = new THREE.IcosahedronGeometry(1, 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 1 + Math.sin(x * 4.1 + y * 2.3) * 0.14 + Math.cos(z * 5.2 - y * 3.1) * 0.13 + Math.sin(x * 9 + z * 7) * 0.05;
    p.setXYZ(i, x * k, y * k, z * k);
  }
  g.computeVertexNormals();
  return g;
})();

const rockMaterial = new THREE.ShaderMaterial({
  uniforms: { uTime: shared.uTime },
  vertexShader: 'varying vec3 vP, vN; void main(){ vP = position; vN = normalize(mat3(modelMatrix)*normal); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
  fragmentShader: /* glsl */ `
    uniform float uTime; varying vec3 vP, vN;
    ${NOISE}
    void main(){
      float n = fbm3(vP*2.4 + vec3(0.0, uTime*0.4, 0.0));
      float crack = smoothstep(0.075, 0.01, abs(n - 0.5));
      float lit = step(0.2, dot(normalize(vN), normalize(vec3(-0.4, 0.7, 0.5))));
      vec3 col = mix(vec3(0.035, 0.015, 0.03), vec3(0.14, 0.06, 0.07), lit);
      col += vec3(4.5, 1.4, 0.2)*crack + vec3(1.6, 0.35, 0.05)*smoothstep(0.2, -0.7, vN.y);
      gl_FragColor = vec4(col, 1.0);
    }`,
});

const tmp = v3();
const COUNT = [3, 7, 14, 26, 40];
const AREA = [3.6, 5.5, 7.5, 9.5, 13];
const GAP = [0.2, 0.17, 0.13, 0.1, 0.07];

export default {
  id: 'meteor', name: 'Meteor Shower', color: '#ff4d4d', color2: '#ffb45e', points: 5,

  area(stage, size) { return AREA[stage] * size; },

  cast(game, { target, power, size, stage }) {
    const center = target.clone();
    const area = AREA[stage] * size;
    const count = COUNT[stage];
    const S = Math.sqrt(size);
    const view = game.player.forward().setY(0).normalize();
    // meteors streak in from behind and above the caster
    const fall = v3(view.x * 0.55, -1, view.z * 0.55).add(v3(-view.z, 0, view.x).multiplyScalar(rand(-0.35, 0.35))).normalize();
    const high = stage >= 4 ? 52 : 30 + stage * 3;
    const skyAt = center.clone().addScaledVector(fall, -high);
    const gap = GAP[stage];
    // the largest storm arrives in three waves
    const when = Array.from({ length: count }, (_, i) => i * gap + (stage === 4 ? Math.floor(i / 14) * 0.7 : 0));
    const finale = stage >= 3 ? when[count - 1] + (stage === 4 ? 1.0 : 0.35) : -1;
    const total = Math.max(when[count - 1], finale) + (stage === 4 ? 4.2 : 2.2);
    const ground = () => v3(center.x, game.terrain.height(center.x, center.z) + 0.18, center.z);
    game.circles.spawn(ground(), UP, { color: 0xff5a3c, points: 5, radius: area * 1.05, duration: total, spin: 0.35, intensity: 1.1 });
    if (stage >= 1) game.circles.spawn(skyAt, fall.clone().negate(), { color: 0xff7038, points: 7, radius: Math.max(6 + stage * 2, area * 1.1), duration: total, spin: -0.5, variant: 1, intensity: 2.4, fadeIn: 0.45 });
    if (stage >= 2) game.circles.spawn(skyAt.clone().addScaledVector(fall, 2.5), fall.clone().negate(), { color: 0xffc060, points: 5, radius: area * 0.6, duration: total, spin: 1.2, intensity: 2.4, fadeIn: 0.6 });
    if (stage >= 3) game.circles.spawn(skyAt.clone().addScaledVector(fall, -4), fall.clone().negate(), { color: 0xff4020, points: 8, radius: area * 1.6, duration: total, spin: 0.22, intensity: 1.8, fadeIn: 0.9 });
    if (stage >= 4) {
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * TAU;
        game.circles.spawn(skyAt.clone().add(v3(Math.cos(a) * area * 1.5, rand(-4, 4), Math.sin(a) * area * 1.5)), fall.clone().negate(), { color: i % 2 ? 0xff9040 : 0xff3828, points: 6, radius: area * 0.4, duration: total - 0.4, spin: i % 2 ? 2 : -2, intensity: 2.2, fadeIn: 0.5 + i * 0.12 });
      }
      game.audio.play('thunder', { volume: 0.8, rate: 0.55 });
    }
    game.audio.play('riser', { volume: 0.35, rate: 2.2 - stage * 0.25 });

    const rocks = [];
    let spawned = 0, clock = -0.35, boulder = stage >= 3;

    const launch = (big) => {
      const a = Math.random() * TAU, d = spawned === 0 || big ? 0 : Math.sqrt(Math.random()) * area;
      const to = v3(center.x + Math.cos(a) * d, 0, center.z + Math.sin(a) * d);
      to.y = game.terrain.height(to.x, to.z);
      if (d === 0) to.y = Math.max(to.y, center.y);
      const dir = fall.clone().add(v3(rand(-0.08, 0.08), 0, rand(-0.08, 0.08))).normalize();
      const colossal = big && stage === 4;
      const dist = big ? (colossal ? 78 : 42) : rand(30, 36) + stage * 2;
      const pos = to.clone().addScaledVector(dir, -dist);
      const r = colossal ? 6.5 * S : big ? 2.5 * S : rand(0.45, 0.8) * S * (1 + stage * 0.07);
      const body = mesh(game.scene, rockGeo, rockMaterial, 0);
      body.scale.setScalar(r);
      const glow = mesh(game.scene, SPHERE_LOW, shellMaterial(0xff5a18, 1.4, 1.6), 13);
      glow.scale.setScalar(r * (colossal ? 1.4 : 1.7));
      const head = mesh(game.scene, SPHERE_LOW, plasmaMaterial(0xfff0b0, 0xff7a1c, 0xc01c08, { wobble: 0.6, freq: 2.6, additive: true, alpha: colossal ? 0.35 : 0.6 }), 12);
      head.scale.setScalar(r * (colossal ? 1.22 : 1.45));
      rocks.push({ pos, dir, speed: colossal ? 26 : big ? 30 : rand(36, 46), size: r, body, glow, head, big, colossal, t: 0, spin: v3(rand(-5, 5), rand(-5, 5), rand(-5, 5)).multiplyScalar(colossal ? 0.15 : 1) });
      game.audio.play('whistle', { pos: to, volume: big ? 1 : 0.3, rate: colossal ? 0.4 : big ? 0.6 : rand(0.9, 1.4), throttle: 0.2 });
    };

    const drop = (r) => {
      game.scene.remove(r.body, r.glow, r.head);
      r.glow.material.dispose();
      r.head.material.dispose();
    };

    const land = (r, point) => {
      const blast = (r.colossal ? 8.2 : r.big ? 5.2 : 2.5 + stage * 0.25) * size * (r.colossal ? 2.1 : r.big ? 1.6 : 1.1);
      const strength = power * (r.colossal ? 0.95 : r.big ? 0.8 : 1.05 / (1 + stage * 0.16));
      detonate(game, point, {
        radius: blast, power: strength, color: 0xff6a24, fire: 0.4, crater: r.colossal ? 0.85 : 0.95,
        shake: r.colossal ? 1 : r.big ? 0.8 : 0.24, sound: r.big ? 'bigboom' : 'explosion',
        smoke: r.big || stage < 3 || Math.random() < 0.4, maxBreak: r.big ? 200 : stage >= 3 ? 40 : 70, wave: r.colossal,
      });
      game.particles.blaze(point, blast * 0.55, r.big ? 46 : 8, 0xff5a14, 1.7);
      game.particles.sparks(point, 0xffa838, r.big ? 90 : 18, r.big ? 22 : 13, 0.11);
      if (r.big) {
        game.fx.impact(0.22, 0xff4020);
        game.fx.flash(0xffd0a0, 0.8, 4);
      }
      if (r.colossal) {
        game.fx.godRays(point, 0.8, 0.6);
        game.fx.shockwave(point, blast * 2.4, { strength: 2, duration: 1.2, color: 0xff8040 });
        game.audio.play('bigboom', { volume: 1.2, rate: 0.55, reverb: 0.6, delay: 0.08 });
        for (let i = 0; i < 40; i++) {
          const a = rand(0, TAU), d = rand(0, blast * 0.5);
          tmp.set(point.x + Math.cos(a) * d, point.y + rand(0, 3), point.z + Math.sin(a) * d);
          game.particles.emit(P.smoke, tmp, v3(Math.cos(a) * rand(1, 6), rand(5, 16), Math.sin(a) * rand(1, 6)), { life: rand(2.5, 5), size: 2.5, end: 7, color: i % 3 ? 0x51334c : 0xc8584c, alpha: 0.85, drag: 0.8 });
        }
      }
    };

    return {
      kind: 'meteor',
      get projectiles() { return rocks; },
      consume(r) { r.dead = true; },
      update(dt) {
        clock += dt;
        while (spawned < count && clock >= when[spawned]) {
          launch(false);
          spawned++;
        }
        if (boulder && clock >= finale) {
          boulder = false;
          launch(true);
        }
        if (stage >= 3) {
          game.sky.omenColor(0xff3a28);
          game.sky.omenTarget = Math.max(game.sky.omenTarget, stage === 4 ? 0.95 : 0.55);
          game.sky.stormTarget = Math.max(game.sky.stormTarget, 0.5);
        }
        for (let i = rocks.length - 1; i >= 0; i--) {
          const r = rocks[i];
          r.t += dt;
          if (r.dead) {
            drop(r);
            rocks.splice(i, 1);
            continue;
          }
          const step = r.speed * dt;
          const hit = r.colossal ? null : game.physics.raycast(r.pos, r.dir, step + r.size * 0.7);
          r.pos.addScaledVector(r.dir, step);
          const ground = game.terrain.height(r.pos.x, r.pos.z);
          if (hit || r.pos.y < ground + r.size * 0.4 || r.t > 5) {
            land(r, hit ? v3(hit.point.x, hit.point.y, hit.point.z) : v3(r.pos.x, Math.max(r.pos.y, ground), r.pos.z));
            drop(r);
            rocks.splice(i, 1);
            continue;
          }
          r.body.position.copy(r.pos);
          r.body.rotation.x += r.spin.x * dt;
          r.body.rotation.y += r.spin.y * dt;
          r.glow.position.copy(r.pos);
          r.head.position.copy(r.pos).addScaledVector(r.dir, r.size * 0.25);
          for (let k = 0; k < (r.big ? 7 : stage >= 3 ? 2 : 3); k++) {
            tmp.copy(r.pos).addScaledVector(r.dir, -r.size * (0.8 + k * 0.5));
            tmp.x += rand(-0.4, 0.4) * r.size;
            tmp.y += rand(-0.4, 0.4) * r.size;
            tmp.z += rand(-0.4, 0.4) * r.size;
            game.particles.emit(P.flame, tmp, v3(rand(-1, 1), rand(-1, 1), rand(-1, 1)), { life: rand(0.2, 0.55), size: r.size * rand(1.5, 2.4), end: r.size * 0.3, color: 0xff5c14, intensity: 2.2, alpha: 0.85 });
          }
          if (Math.random() < 0.7) game.particles.emit(P.smoke, tmp, v3(rand(-0.5, 0.5), rand(-0.3, 0.6), rand(-0.5, 0.5)), { life: rand(1, 2), size: r.size * 1.2, end: r.size * 3, color: 0x48304c, alpha: 0.6 });
          if (r.colossal) {
            game.fx.shake(dt * 1.2);
            game.vegetation.wave(v3(r.pos.x, 0, r.pos.z), 26, 0.7);
          }
        }
        return spawned < count || rocks.length > 0 || boulder;
      },
      dispose() {
        for (const r of rocks) drop(r);
        rocks.length = 0;
      },
    };
  },
};
