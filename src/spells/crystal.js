// Crystal Eruption. Prismatic spires burst from the earth, lifting and splitting what stands on them.
// Stages: a cluster; a marching seam; crystals that branch from inside; a crown with a lifting spire;
// a crystal cathedral that rings, then shatters into a storm of shards.
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { v3, detonate, spawnRocks } from './common.js';
import { ELEMENT, eachLoose, drive, imprint, zap, groundAt, ringMotes } from './arcana.js';
import { STATIC } from '../world/pieces.js';
import { G, groups } from '../world/physics.js';
import { shared } from '../render/materials.js';
import { P } from '../fx/particles.js';
import { rand, clamp, ease, TAU, UP } from '../core/utils.js';

// hexagonal prism with a pointed cap, base at the origin, one unit tall
const GEO = (() => {
  const body = new THREE.CylinderGeometry(0.4, 0.5, 0.74, 6, 1, true).translate(0, 0.37, 0).toNonIndexed();
  const tip = new THREE.ConeGeometry(0.4, 0.26, 6, 1, true).translate(0, 0.87, 0).toNonIndexed();
  const pos = new Float32Array(body.attributes.position.count * 3 + tip.attributes.position.count * 3);
  pos.set(body.attributes.position.array);
  pos.set(tip.attributes.position.array, body.attributes.position.count * 3);
  return new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(pos, 3));
})();

function crystalMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    uniforms: { uTime: shared.uTime, uPulse: { value: 0 }, uTint: { value: new THREE.Color(0x35d8c8) } },
    vertexShader: /* glsl */ `
      varying vec3 vW; varying float vH, vSeed;
      void main(){
        vec4 w = modelMatrix*instanceMatrix*vec4(position, 1.0);
        vW = w.xyz; vH = position.y; vSeed = fract(instanceMatrix[3].x*0.37 + instanceMatrix[3].z*0.53);
        gl_Position = projectionMatrix*viewMatrix*w;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime, uPulse; uniform vec3 uTint;
      varying vec3 vW; varying float vH, vSeed;
      void main(){
        vec3 n = normalize(cross(dFdx(vW), dFdy(vW)));
        vec3 V = normalize(cameraPosition - vW);
        float f = pow(max(1.0 - abs(dot(n, V)), 0.0), 2.0);
        float lit = max(dot(n, normalize(vec3(0.45, 0.75, 0.35))), 0.0);
        float band = floor(lit*3.0 + 0.5)/3.0;
        vec3 irid = 0.5 + 0.5*cos(6.2831*(f*0.7 + vH*0.45 + vSeed + vec3(0.0, 0.33, 0.67)));
        float streak = step(0.93, fract(dot(vW, vec3(0.31, 0.57, 0.23)) - uTime*0.35));
        vec3 col = uTint*(0.28 + band*0.85) + irid*(f*0.9 + 0.12) + vec3(streak*0.7);
        col += uTint*pow(max(vH, 0.0), 3.0)*(0.8 + uPulse*3.5) + vec3(uPulse*uPulse*0.8);
        gl_FragColor = vec4(col, 0.9 + f*0.1);
      }`,
  });
}

const MAX = 90;
const tmp = v3(), tip = v3(), vel = v3(), scl = v3(), q = new THREE.Quaternion(), m = new THREE.Matrix4();
const REACH = [4, 6, 7, 10, 15];
const LIFE = [7, 8, 9, 11, 4.4];

export default {
  id: 'crystal', name: 'Crystal Eruption', color: '#34e8d2', color2: '#ffd2f4', points: 6, art: 'crystal', voice: 'crystal', omen: 0x17a0b8,

  area(stage, size) { return REACH[stage] * Math.sqrt(size); },

  locate(game, aim) {
    const p = v3().copy(aim.point);
    p.y = game.terrain.height(p.x, p.z);
    return p;
  },

  motes(V, pos, cp, a, size, v) {
    pos.set(cp.x + Math.cos(a) * 0.08, cp.y - rand(0.03, 0.12), cp.z + Math.sin(a) * 0.05);
    V.emit(P.star, pos, v.set(0, rand(0.1, 0.22), 0), { life: rand(0.3, 0.6), size: size * 2.2, color: Math.random() < 0.6 ? 0x60ffe8 : 0xffb0e8, intensity: 2.6 });
  },

  preview(game, dt, target, reach, stage) {
    if (Math.random() < dt * (8 + stage * 8)) {
      const a = rand(0, TAU), d = Math.sqrt(Math.random()) * reach;
      tmp.set(target.x + Math.cos(a) * d, 0, target.z + Math.sin(a) * d);
      tmp.y = game.terrain.height(tmp.x, tmp.z);
      game.particles.emit(P.star, tmp, v3(0, rand(2, 5), 0), { life: 0.7, size: 0.35, color: 0x60ffe8, intensity: 3 });
      if (stage >= 2) game.particles.chips(tmp, 0x8a6a5c, 2, 3, 0.1);
    }
    if (stage >= 3 && Math.random() < dt * 5) ringMotes(game, target, reach * 0.7, 0xffb0e8, 4, { rise: 4, spin: -3 });
  },

  cast(game, { target, power, size, stage }) {
    const S = Math.sqrt(size);
    const reach = REACH[stage] * S;
    const center = target.clone();
    const material = crystalMaterial();
    const inst = new THREE.InstancedMesh(GEO, material, MAX);
    inst.frustumCulled = false;
    inst.count = 0;
    inst.renderOrder = 6;
    game.scene.add(inst);
    const list = [];
    const colliders = [];
    let t = 0, tick = 0, fxClock = 0, element = null, surge = 0, surgeClock = 0, refract = 0, shattered = false, rings = 0, grow = 1;

    const add = (base, dirV, height, width, delay, opts = {}) => {
      if (list.length >= MAX) return null;
      const c = { base: base.clone(), dir: dirV.clone().normalize(), height: height * S, width: width * S, delay, g: 0, time: 0.38, ...opts };
      c.quat = new THREE.Quaternion().setFromUnitVectors(UP, c.dir).multiply(new THREE.Quaternion().setFromAxisAngle(UP, rand(0, TAU)));
      list.push(c);
      return c;
    };
    const ground = (x, z) => v3(x, game.terrain.height(x, z) - 0.5, z);
    const cluster = (x, z, height, width, count, delay, opts) => {
      add(ground(x, z), v3(rand(-0.08, 0.08), 1, rand(-0.08, 0.08)), height, width, delay, opts);
      for (let i = 0; i < count; i++) {
        const a = (i / count) * TAU + rand(-0.3, 0.3);
        add(ground(x + Math.cos(a) * width * 0.7 * S, z + Math.sin(a) * width * 0.7 * S), v3(Math.cos(a) * 0.65, 1, Math.sin(a) * 0.65), height * rand(0.4, 0.65), width * 0.55, delay + 0.06 + i * 0.03, opts?.branch ? { branch: i % 2 === 0 } : {});
      }
    };
    const seam = (delayStep) => {
      const from = game.player.position;
      const dx = center.x - from.x, dz = center.z - from.z, len = Math.hypot(dx, dz);
      const steps = Math.min(16, Math.floor((len - 4) / 2.2));
      for (let i = 0; i < steps; i++) {
        const k = (3.5 + i * 2.2) / len;
        add(ground(from.x + dx * k + rand(-0.6, 0.6), from.z + dz * k + rand(-0.6, 0.6)), v3(dx / len * 0.5 + rand(-0.25, 0.25), 1, dz / len * 0.5 + rand(-0.25, 0.25)), 1.4 + i * 0.22, 0.7 + i * 0.05, i * delayStep, { time: 0.2 });
      }
      return Math.max(0, steps) * delayStep;
    };

    if (stage === 0) cluster(center.x, center.z, 5.5, 1.5, 5, 0);
    else if (stage === 1) cluster(center.x, center.z, 7.5, 2, 6, seam(0.07));
    else if (stage === 2) cluster(center.x, center.z, 9.5, 2.4, 7, 0.05, { branch: true, time: 0.7 });
    else {
      const wait = stage === 4 ? seam(0.045) : 0;
      const ring = (n, r, h, w, delay, opts) => {
        for (let i = 0; i < n; i++) {
          const a = (i / n) * TAU;
          add(ground(center.x + Math.cos(a) * r, center.z + Math.sin(a) * r), v3(Math.cos(a) * 0.4, 1, Math.sin(a) * 0.4), h * rand(0.8, 1.2), w, delay + i * 0.035, opts);
        }
      };
      ring(stage === 4 ? 9 : 12, reach * 0.55, stage === 4 ? 11 : 6.5, stage === 4 ? 2.4 : 1.6, wait + 0.1, { branch: stage === 4 });
      if (stage === 4) ring(15, reach * 0.95, 7, 1.8, wait + 0.5);
      cluster(center.x, center.z, stage === 4 ? 25 : 17, stage === 4 ? 5 : 3.4, 6, wait + 0.6, { time: 1.15, spire: true, branch: stage === 4 });
    }
    const life = LIFE[stage] + (stage === 4 ? list.reduce((a, c) => Math.max(a, c.delay), 0) * 0.3 : 0);
    game.circles.spawn(center.clone().setY(center.y + 0.3), UP, { color: 0x34e8d2, points: 6, art: 'crystal', radius: reach, duration: 2.4 + stage * 0.4, spin: 0.7, intensity: 2 });
    if (stage >= 3) game.circles.spawn(center.clone().setY(center.y + 0.5), UP, { color: 0xff9ae4, points: 6, art: 'crystal', radius: reach * 0.5, duration: 3.4, spin: -1.5, intensity: 1.8 });

    const erupt = (c) => {
      const b = c.base;
      game.terrain.crater(b.x, b.z, Math.min(4, c.width * 0.9), 0.35, { scorch: 0.15, heat: false, cracks: stage >= 2 });
      game.vegetation.clear(b.x, b.z, c.width);
      tmp.copy(b).setY(b.y + 0.8);
      game.pieces.touch(b.x, b.z, c.height + 6);
      game.pieces.disturb(tmp, c.width + 1);
      spawnRocks(game, tmp, c.width * 1.4, Math.round(c.width * 1.5), 6 + stage);
      game.particles.dust(tmp, 0xcbb0c8, 0.8 + c.width * 0.3, 5);
      game.particles.stars(tmp, element ? ELEMENT[element] : 0x80ffe8, 6, c.width, 0.3);
      game.audio.play('crystal', { pos: b, volume: 0.65, rate: clamp(2.2 - c.width * 0.35, 0.55, 2), throttle: 0.07 });
      game.audio.play('thud', { pos: b, volume: 0.9, rate: 0.6, throttle: 0.12 });
      game.fx.shake(Math.min(0.5, c.width * 0.1), b);
      const pl = game.player.position;
      if (Math.hypot(pl.x - b.x, pl.z - b.z) < c.width + 1 && pl.y - b.y < c.height) game.player.push(v3(pl.x - b.x, 0, pl.z - b.z).setLength(8).setY(11));
    };

    // everything the growing tips meet is split off and carried upward
    const lift = (c, h) => {
      tip.copy(c.base).addScaledVector(c.dir, h);
      let budget = 9 + stage * 2;
      for (const probe of [tip, tmp.copy(c.base).addScaledVector(c.dir, h * 0.6)]) {
        for (const p of game.pieces.query(probe, c.width * 0.55 + 0.5)) {
          if (p.state !== STATIC) continue;
          if (budget-- <= 0) return;
          vel.copy(c.dir).multiplyScalar(rand(7, 13));
          vel.x += rand(-3, 3); vel.z += rand(-3, 3);
          if (p.struct) p.struct.blast.set(vel.x, 0, vel.z).normalize();
          if (Math.random() < 0.3 + stage * 0.07) game.pieces.fracture(p, vel.clone(), 2.5);
          else game.pieces.detach(p, vel.clone());
        }
      }
      eachLoose(game, tip, c.width + (c.spire ? 2.5 : 1), (o, body) => {
        vel.copy(c.dir).multiplyScalar(c.spire ? (c.height / c.time) * 1.1 : 11);
        drive(o, body, vel, c.spire ? 0.7 : 0.45, c.spire ? 0.3 : 0.08);
      });
    };

    const shatter = () => {
      shattered = true;
      const room = Math.max(0, game.pieces.maxBodies - game.pieces.activeCount - 60);
      const per = Math.min(stage === 4 ? 4 : 2, Math.max(1, Math.floor(Math.min(room, 140) / Math.max(1, list.length))));
      let made = 0;
      for (const c of list) {
        if (!c.g) continue;
        for (let i = 0; i < per && made < room && made < 140; i++, made++) {
          tmp.copy(c.base).addScaledVector(c.dir, c.height * rand(0.25, 1));
          const s = rand(0.25, 0.6) * Math.sqrt(c.width);
          const p = game.pieces.create('ice', 'crystal', tmp, null, v3(s * 0.7, s * 1.8, s * 0.7), material.uniforms.uTint.value);
          p.gen = 2;
          vel.subVectors(tmp, center).setY(rand(-1, 6)).setLength(rand(9, 20) * (stage === 4 ? 1.5 : 1));
          game.pieces.makeBody(p, vel, v3(rand(-9, 9), rand(-9, 9), rand(-9, 9)));
        }
        tmp.copy(c.base).addScaledVector(c.dir, c.height * 0.6);
        game.particles.chips(tmp, 0xbafff4, 14, 13, 0.22);
        game.particles.stars(tmp, Math.random() < 0.5 ? 0x70ffe8 : 0xffa8e8, 6, c.width * 1.6, 0.5);
      }
      for (const col of colliders.splice(0)) game.physics.world.removeCollider(col, false);
      inst.visible = false;
      game.audio.play('shatter', { pos: center, volume: 1, rate: 0.45, reverb: 0.6 });
      game.audio.play('crystal', { pos: center, volume: 1, rate: 0.5, reverb: 0.7 });
      if (stage === 4) {
        const heart = center.clone().setY(center.y + 4);
        detonate(game, heart, { radius: reach * 0.9, power: power * 1.1, color: 0x50ffe0, crater: 0.6, shake: 1.1, sound: 'bigboom', wave: true, up: 0.8, element: element || 'force', fire: element === 'fire' ? 0.7 : 0, frost: element === 'frost' ? 0.8 : 0 });
        game.fx.flash(0xe0fff8, 0.65, 3.5);
        game.fx.impact(0.2, 0x10b0a0);
        game.fx.godRays(heart, 0.7, 0.8);
        for (let i = 0; i < 14; i++) {
          const a = (i / 14) * TAU;
          zap(game, heart, tmp.set(center.x + Math.cos(a) * reach * 1.2, center.y + rand(0, 9), center.z + Math.sin(a) * reach * 1.2), i % 2 ? 0xff90e0 : 0x60ffe8, 0.2, 0.45);
        }
      } else {
        game.pieces.explode(center.clone().setY(center.y + 2), reach * 0.7, power * 0.5, { maxBreak: 25 });
      }
    };

    const draw = () => {
      let n = 0;
      for (const c of list) {
        if (!c.g) continue;
        const k = ease.back(c.g) * grow;
        m.compose(c.base, c.quat, scl.set(c.width * (0.45 + 0.55 * c.g) * grow, Math.max(0.01, c.height * k), c.width * (0.45 + 0.55 * c.g) * grow));
        inst.setMatrixAt(n++, m);
      }
      inst.count = n;
      inst.instanceMatrix.needsUpdate = true;
    };
    const randomTip = () => {
      const grown = list.filter((c) => c.g > 0.8);
      const c = grown[Math.floor(Math.random() * grown.length)];
      return c ? c.base.clone().addScaledVector(c.dir, c.height * grow) : null;
    };

    const effect = {
      kind: 'crystal',
      anchor: center,
      span: reach + 2,
      react(next) {
        if (shattered) return;
        const note = (s) => game.spells.interactions.note(s);
        if (next === 'light') {
          if (refract > 0) return;
          refract = 0.22;
          const from = randomTip();
          if (!from) return;
          note('Prismatic refraction');
          for (let i = 0; i < 5; i++) {
            const a = rand(0, TAU);
            const end = from.clone().add(v3(Math.cos(a) * rand(10, 22), rand(-9, 3), Math.sin(a) * rand(10, 22)));
            zap(game, from, end, [0xff5a8c, 0xffc040, 0x60ff80, 0x40c8ff, 0xb070ff][i], 0.14, 0.25);
            game.pieces.damageSegment(from.clone().lerp(end, 0.2), end, 0.7, 34 * power, 7, 6);
          }
        } else if (next === 'shock') {
          if (surge <= 0) note('Conductive lattice');
          surge = 1.4;
        } else if (next === 'fire' || next === 'frost') {
          if (element === next) return;
          element = next;
          material.uniforms.uTint.value.set(next === 'fire' ? 0xff6a28 : 0x9ad8ff);
          if (next === 'frost') grow = 1.22;
          note(next === 'fire' ? 'Molten crystal' : 'Frost-fed crystal');
        } else if (next === 'force' && stage < 4 && t > 2.5) shatter();
      },
      update(dt) {
        t += dt;
        refract -= dt;
        tick -= dt;
        const working = tick <= 0;
        if (working) tick = 0.07;
        for (let i = 0; i < list.length; i++) {
          const c = list[i];
          if (t < c.delay || c.done) continue;
          if (!c.g) erupt(c);
          c.g = clamp((t - c.delay) / c.time, 0.001, 1);
          if (!shattered && working) lift(c, c.height * ease.back(c.g) * grow);
          if (c.g < 1) continue;
          c.done = true;
          if (c.branch) {
            // secondary spikes split out sideways from inside the stem
            c.branch = false;
            for (const turn of [1, -1]) {
              const from = c.base.clone().addScaledVector(c.dir, c.height * rand(0.35, 0.6));
              const out = v3(-c.dir.z, 0, c.dir.x).normalize();
              if (out.lengthSq() < 0.5) out.set(Math.cos(i), 0, Math.sin(i));
              add(from, c.dir.clone().multiplyScalar(0.45).addScaledVector(out, turn), (c.height / S) * 0.5, (c.width / S) * 0.45, t + 0.25 + Math.random() * 0.25, { time: 0.3 });
            }
          }
          // the great ones stay solid: rubble settles on them and you can climb them
          const pl = game.player.position;
          if (c.height > 4 && !shattered && Math.hypot(pl.x - c.base.x, pl.z - c.base.z) > c.width + 1.5) {
            const half = c.height * 0.4;
            const mid = c.base.clone().addScaledVector(c.dir, half);
            colliders.push(game.physics.world.createCollider(RAPIER.ColliderDesc.cylinder(half, c.width * 0.32)
              .setTranslation(mid.x, mid.y, mid.z).setRotation(c.quat).setCollisionGroups(groups(G.STATIC, G.DEBRIS | G.PLAYER | G.FRAG))));
          }
        }
        if (!shattered) {
          draw();
          const resonating = stage === 4 && t > life - 1.7;
          if (resonating) {
            const k = (t - (life - 1.7)) / 1.7;
            material.uniforms.uPulse.value = k * (0.6 + 0.4 * Math.sin(t * (14 + k * 30)));
            if (t > life - 1.7 + rings * 0.3) {
              rings++;
              game.audio.play('crystal', { pos: center, volume: 0.9, rate: 0.7 + rings * 0.16, reverb: 0.6 });
              game.fx.shockwave(center.clone().setY(center.y + 3), reach * (0.6 + rings * 0.22), { strength: 0.3 + rings * 0.12, duration: 0.5, color: 0x60ffe8 });
              game.fx.shake(0.12 + rings * 0.07, center);
              eachLoose(game, center, reach * 1.3, (o, body) => drive(o, body, vel.set(rand(-3, 3), rand(1, 6), rand(-3, 3)), 0.5, 0.25));
              const a = randomTip(), b = randomTip();
              if (a && b) zap(game, a, b, 0xc0fff0, 0.12);
            }
          } else material.uniforms.uPulse.value = Math.max(0, Math.sin(t * 2.4)) * 0.15;
          if (surge > 0) {
            surge -= dt;
            surgeClock -= dt;
            if (surgeClock <= 0) {
              surgeClock = 0.11;
              const a = randomTip(), b = randomTip();
              if (a && b) {
                zap(game, a, b, 0xd0b8ff, 0.14);
                imprint(game, b, 3, 'shock', power * 0.7);
              }
            }
          }
          fxClock -= dt;
          if (fxClock <= 0) {
            fxClock = element === 'fire' ? 0.08 : 0.16;
            const a = randomTip();
            if (a) {
              if (element === 'fire') {
                game.particles.blaze(a, 1.2, 4);
                if (Math.random() < 0.18) imprint(game, a.clone().add(v3(rand(-3, 3), rand(-4, 0), rand(-3, 3))), 2.4, 'fire');
              } else game.particles.emit(P.star, a.add(v3(rand(-1, 1), rand(-3, 0), rand(-1, 1))), v3(0, rand(0.4, 1.4), 0), { life: 0.9, size: 0.3, color: element ? ELEMENT[element] : 0x90fff0, intensity: 2.4 });
            }
          }
        }
        if (stage === 4) {
          if (!shattered && t >= life) shatter();
          return t < life + 0.4;
        }
        if (!shattered && t >= life) shatter();
        return !shattered || t < 0.5;
      },
      dispose() {
        for (const col of colliders.splice(0)) game.physics.world.removeCollider(col, false);
        game.scene.remove(inst);
        inst.dispose();
        material.dispose();
      },
    };
    return effect;
  },
};
