// Black hole. Grows from a snatching marble to a ringed devourer with arcs, and at full charge
// an event horizon that drags the ground into the sky and ends in a white hole.
import * as THREE from 'three';
import { mesh, remove, additiveShader, shellMaterial, plasmaMaterial, SPHERE, v3, detonate, spawnRocks } from './common.js';
import { Bolt } from './lightning.js';
import { NOISE } from '../render/glsl.js';
import { shared } from '../render/materials.js';
import { P } from '../fx/particles.js';
import { rand, randomDir, clamp, ease, TAU, UP } from '../core/utils.js';

const diskGeo = new THREE.RingGeometry(1.15, 3.4, 96, 6);

function diskMaterial(alpha) {
  return additiveShader({
    side: THREE.DoubleSide,
    uniforms: { uTime: shared.uTime, uAlpha: { value: alpha }, uSpin: { value: 1 } },
    vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: /* glsl */ `
      uniform float uTime, uAlpha, uSpin;
      varying vec2 vP;
      ${NOISE}
      void main(){
        float r = length(vP);
        float a = atan(vP.y, vP.x);
        float swirl = a + r*1.9 - uTime*(5.5/r)*uSpin;
        float n = fbm3(vec3(cos(swirl)*2.6, sin(swirl)*2.6, r*2.8));
        float t = clamp((r - 1.15)/2.25, 0.0, 1.0);
        float band = smoothstep(0.42, 0.72, n + (1.0 - t)*0.28);
        vec3 col = mix(vec3(3.6, 2.4, 4.2), vec3(1.2, 0.25, 2.6), smoothstep(0.0, 0.45, t));
        col = mix(col, vec3(0.2, 0.15, 1.3), smoothstep(0.4, 1.0, t));
        float edge = smoothstep(0.0, 0.07, t)*(1.0 - smoothstep(0.55, 1.0, t));
        gl_FragColor = vec4(col, (band*0.9 + 0.12)*edge*uAlpha);
      }`,
  });
}

const tmp = v3(), vel = v3(), toC = v3(), tang = v3();
const REACH = [5, 8, 11, 15, 22];
const LIFE = [2.6, 3.8, 5, 6.5, 8.5];
const CORE = [0.45, 0.72, 1.0, 1.4, 2.2];

export default {
  id: 'blackhole', name: 'Black Hole', color: '#8a46ff', color2: '#ff8ae8', points: 8,

  area(stage, size) { return REACH[stage] * size; },

  locate(game, aim, stage, size) {
    const core = CORE[stage] * Math.sqrt(size);
    const target = v3().copy(aim.point).addScaledVector(v3().copy(aim.normal), 1.4 + core * 1.8);
    // never open on top of the caster
    const eye = game.eye;
    const keep = 7 + core * 4;
    if (target.distanceTo(eye) < keep) target.copy(eye).addScaledVector(game.player.forward(), keep + 2);
    target.y = Math.max(target.y, game.terrain.height(target.x, target.z) + 1.6 + core * 1.9);
    return target;
  },

  cast(game, { origin, target, power, size, stage }) {
    let core = CORE[stage] * Math.sqrt(size);
    let reach = REACH[stage] * size;
    let life = LIFE[stage];
    let grown = 0;
    const normal = v3(rand(-0.25, 0.25), 1, rand(-0.25, 0.25)).normalize();
    const center0 = target.clone();

    const group = new THREE.Group();
    group.position.copy(origin);
    game.scene.add(group);
    const horizon = mesh(group, SPHERE, new THREE.MeshBasicMaterial({ color: 0x000000 }), 2);
    const rim = mesh(group, SPHERE, shellMaterial(0xa860ff, 2.2, 3), 14);
    const aura = mesh(group, SPHERE, shellMaterial(0x4a28c8, 1.2, 1.1), 13);
    const disks = [];
    const addDisk = (scale, alpha, quat, spin) => {
      const d = mesh(group, diskGeo, diskMaterial(alpha), 14);
      d.quaternion.copy(quat);
      disks.push({ d, scale, spin });
      return d;
    };
    const flatQ = new THREE.Quaternion().setFromUnitVectors(v3(0, 0, 1), normal);
    addDisk(stage >= 2 ? 1.15 : 1, 1, flatQ, 0.6);
    if (stage >= 3) {
      addDisk(1.5, 0.6, new THREE.Quaternion().setFromUnitVectors(v3(0, 0, 1), v3(0.9, 0.5, 0.2).normalize()), -0.45);
    }
    if (stage >= 4) {
      addDisk(1.9, 0.45, new THREE.Quaternion().setFromUnitVectors(v3(0, 0, 1), v3(-0.5, 0.45, 0.8).normalize()), 0.35);
      addDisk(2.9, 0.35, flatQ, -0.2);
    }
    const halo = mesh(group, diskGeo, diskMaterial(stage >= 2 ? 0.45 : 0.25), 14);

    const lens = { pos: group.position, radius: core, strength: 0 };
    const unlens = game.fx.addHole(lens);
    const light = game.lights.hold(0x9a50ff, 40, 22 + stage * 6);
    const drone = game.audio.play('drone', { pos: target, loop: true, volume: 0.7 + stage * 0.1, rate: 1.35 - stage * 0.17, reverb: 0.3 });
    game.audio.play('whoosh', { volume: 0.7, rate: 0.6 - stage * 0.06 });

    let t = 0, ripClock = 0, digClock = 0.6, arcClock = 0.3, liftClock = 0.5, phase = 0, phaseT = 0, circle = null;
    const start = origin.clone();
    const bolts = [];
    let white = null, whiteT = 0;

    const attract = (obj, body, center, k, dt) => {
      const p = body.translation();
      toC.set(center.x - p.x, center.y - p.y, center.z - p.z);
      const d = toC.length();
      if (d > reach * 1.35) return d;
      toC.divideScalar(Math.max(d, 0.01));
      obj.held = 0.25;
      obj.rest = 0;
      body.setGravityScale(0, false);
      const v = body.linvel();
      vel.set(v.x, v.y, v.z);
      tang.crossVectors(normal, toC).normalize();
      const orbit = core * 2.6;
      const strength = clamp(1.35 - d / (reach * 1.35), 0.15, 1);
      const inward = d > orbit ? (4 + 13 * strength) * k * (1 + stage * 0.12) : (d - orbit * 0.7) * 3;
      tmp.copy(toC).multiplyScalar(inward).addScaledVector(tang, (3 + 11 * strength) * k);
      // settle into the plane of the disk
      tmp.addScaledVector(normal, ((center.x - p.x) * normal.x + (center.y - p.y) * normal.y + (center.z - p.z) * normal.z) * 1.4);
      vel.lerp(tmp, 1 - Math.exp(-2.6 * strength * dt - 0.4 * dt));
      body.setLinvel(vel, true);
      return d;
    };

    const effect = {
      kind: 'void',
      center: group.position,
      get reach() { return reach; },
      get core() { return core; },
      get live() { return phase === 1; },
      // swallowing other magic feeds it
      grow(amount) {
        if (phase !== 1 || grown > 1) return;
        grown += amount;
        core *= 1 + amount * 0.3;
        reach *= 1 + amount * 0.18;
        life += amount * 1.6;
        game.fx.shockwave(group.position, reach * 0.7, { strength: -0.5, duration: 0.5, color: 0xc890ff, ground: false });
      },
      collapse() {
        if (phase < 2) { phase = 2; phaseT = 0; }
      },

      update(dt) {
        t += dt;
        phaseT += dt;
        let scale = 1;
        if (white) return this.fadeWhite(dt);
        if (phase === 0) {
          const k = Math.min(1, phaseT / 0.55);
          group.position.lerpVectors(start, center0, ease.out(k));
          scale = 0.15 + 0.85 * ease.back(k);
          if (k >= 1) {
            phase = 1;
            phaseT = 0;
            game.fx.shockwave(center0, reach * 0.8, { strength: -0.8, duration: 0.7, color: 0x9a60ff, ground: false });
            const gy = game.terrain.height(center0.x, center0.z);
            circle = game.circles.spawn(v3(center0.x, gy + 0.2, center0.z), UP, { color: 0x8a46ff, points: 8, radius: reach * 0.55, duration: life, spin: -1.3, intensity: 1.5 });
            if (stage >= 3) game.circles.spawn(v3(center0.x, center0.y + core * 5, center0.z), v3(0, -1, 0), { color: 0xff70e0, points: 7, radius: reach * 0.4, duration: life, spin: 1.8, intensity: 1.6, variant: 1 });
            if (stage >= 4) {
              game.circles.spawn(v3(center0.x, gy + 0.3, center0.z), UP, { color: 0xc060ff, points: 6, radius: reach * 1.05, duration: life, spin: 0.5, intensity: 1.3, variant: 1 });
              game.audio.play('riser', { pos: center0, volume: 0.8, rate: 0.6 });
            }
          }
        } else if (phase === 1) {
          scale = 1 + Math.sin(t * 7) * 0.035 + Math.min(0.35, phaseT * 0.07);
          if (phaseT > life) { phase = 2; phaseT = 0; drone?.stop(0.4); game.audio.play('riser', { pos: group.position, volume: 0.7, rate: 5 - stage * 0.6 }); }
        } else {
          const k = Math.min(1, phaseT / (0.45 + stage * 0.08));
          scale = (1.35 + Math.sin(k * Math.PI) * 0.25) * (1 - ease.in(k));
          if (k >= 1) {
            this.burst();
            return stage >= 4;
          }
        }
        const center = group.position;
        const r = core * Math.max(0.02, scale);
        horizon.scale.setScalar(r);
        rim.scale.setScalar(r * 1.15);
        aura.scale.setScalar(r * (2 + Math.sin(t * 5) * 0.08));
        for (const disk of disks) {
          disk.d.scale.setScalar(r * disk.scale);
          disk.d.rotateZ(dt * disk.spin);
        }
        halo.scale.setScalar(r * 0.75);
        halo.quaternion.copy(game.camera.quaternion);
        lens.radius = r * 1.1;
        lens.strength = Math.min(1, t * 2);
        light.set(center, 40 + stage * 12 + Math.sin(t * 23) * 8, reach * 2);
        drone?.setPos(center);

        // streaks and dust spiralling inwards
        for (let i = 0; i < 2 + stage * 2; i++) {
          randomDir(tmp);
          tmp.addScaledVector(normal, -tmp.dot(normal) * 0.7).multiplyScalar(rand(core * 3, reach * 0.8)).add(center);
          game.particles.emit(P.implode, tmp, center, { life: rand(0.6, 1.1), size: rand(0.06, 0.16) * (1 + stage * 0.25), color: Math.random() < 0.4 ? 0xff8ae8 : 0x8a60ff, intensity: 3 });
        }
        if (Math.random() < 0.2 + stage * 0.15) {
          randomDir(tmp).multiplyScalar(reach * 0.5).add(center);
          const g = game.terrain.height(tmp.x, tmp.z);
          tmp.y = Math.max(g + 0.2, tmp.y - reach * 0.3);
          vel.subVectors(center, tmp).multiplyScalar(0.7);
          game.particles.emit(P.smoke, tmp, vel, { life: 1.1, size: 1 + stage * 0.3, end: 0.2, color: 0x5c3e8c, alpha: 0.5 });
        }

        if (stage >= 3 && phase === 1) {
          arcClock -= dt;
          if (arcClock <= 0) {
            arcClock = stage >= 4 ? 0.09 : 0.2;
            const a = rand(0, TAU), d = rand(core * 3, reach * 0.8);
            const end = v3(center.x + Math.cos(a) * d, 0, center.z + Math.sin(a) * d);
            end.y = game.terrain.height(end.x, end.z);
            bolts.push(new Bolt(game, center.clone().addScaledVector(v3().subVectors(end, center).normalize(), r * 1.2), end, { width: 0.08 + stage * 0.02, branches: 3, life: 0.22, color: 0xa050ff }));
            game.particles.sparks(end, 0xd090ff, 8, 8, 0.08);
            if (Math.random() < 0.3) {
              game.pieces.explode(end, 2.2, 0.8 * power, { up: 1.2, maxBreak: 10 });
              game.audio.play('zap', { pos: end, volume: 0.5, rate: 0.6, throttle: 0.15 });
            }
          }
          game.sky.omenColor(0x6028c0);
          game.sky.omenTarget = Math.max(game.sky.omenTarget, stage >= 4 ? 0.85 : 0.45);
        }
        for (let i = bolts.length - 1; i >= 0; i--) if (!bolts[i].update(dt)) bolts.splice(i, 1);

        if (phase >= 1) {
          const k = phase === 2 ? 1.9 : Math.min(1, 0.35 + phaseT * 0.5);
          ripClock -= dt;
          if (ripClock <= 0 && phase === 1) {
            ripClock = 0.09;
            const grab = reach * clamp(0.35 + phaseT * 0.22, 0.35, 1);
            if (game.pieces.activeCount < game.pieces.maxBodies - 60) {
              game.pieces.rip(center, grab, Math.ceil((1 + stage * 0.8) * Math.sqrt(power) * 1.5), (p) => {
                const out = v3().subVectors(center, p.pos).normalize().multiplyScalar(5);
                out.y += 2.5;
                return out;
              }, 4 + stage * 3);
            }
          }
          digClock -= dt;
          const gy = game.terrain.height(center.x, center.z);
          if (digClock <= 0 && center.y - gy < reach * 0.6 && phase === 1) {
            digClock = 0.55;
            const cr = clamp(reach * 0.3, 1.5, 8) * Math.min(1, 0.5 + phaseT * 0.25);
            const at = v3(center.x + rand(-1.5, 1.5), gy, center.z + rand(-1.5, 1.5));
            game.terrain.crater(at.x, at.z, cr, 0.14 + stage * 0.07, { scorch: 0.35, heat: false, cracks: stage >= 3 });
            game.pieces.disturb(at, cr);
            spawnRocks(game, at, cr, 3 + stage * 2, 3.5);
          }
          if (stage >= 4 && phase === 1) {
            // slabs of earth torn up from far out and drawn in
            liftClock -= dt;
            if (liftClock <= 0) {
              liftClock = 0.18;
              const a = rand(0, TAU), d = rand(reach * 0.25, reach * 0.85);
              const at = v3(center.x + Math.cos(a) * d, 0, center.z + Math.sin(a) * d);
              at.y = game.terrain.height(at.x, at.z);
              if (at.y > game.terrain.waterLevel) {
                game.terrain.crater(at.x, at.z, rand(1.6, 3), 0.6, { scorch: 0.2, heat: false });
                game.pieces.disturb(at, 3);
                spawnRocks(game, at, 2, 5, 9);
                game.particles.dust(at, 0xb89cc8, 1.6, 4);
              }
            }
            game.vegetation.wave(v3(center.x, 0, center.z), reach, -0.9);
          }
          for (const c of game.pieces.compounds) {
            const p = c.body.translation();
            if ((p.x - center.x) ** 2 + (p.y - center.y) ** 2 + (p.z - center.z) ** 2 < reach * reach) game.pieces.breakCompound(c, 0.3);
          }
          let swallowed = 0;
          for (const p of game.pieces.dynamic) {
            const d = attract(p, p.body, center, k, dt);
            // only crumbs are swallowed; everything larger keeps orbiting
            if (d < r * 1.25 && p.volume < 0.02 + stage * 0.012 && swallowed < 6) {
              swallowed++;
              game.particles.sparks(p.pos, 0xb080ff, 3, 3, 0.05, 0);
              game.pieces.destroy(p);
            }
          }
          const eye = game.eye;
          const pd = eye.distanceTo(center);
          if (pd < reach && phase === 1) {
            vel.subVectors(center, eye).normalize().multiplyScalar((1 - pd / reach) * (10 + stage * 3) * dt);
            game.player.push(vel);
          }
          game.fx.shake(dt * (0.25 + stage * 0.2), center);
        }
        return true;
      },

      burst() {
        const center = group.position.clone();
        game.fx.flash(0xe8d0ff, 0.45 + stage * 0.13, 5 - stage * 0.5);
        if (stage >= 1) game.fx.impact(0.1 + stage * 0.04, 0x7a30ff);
        game.fx.godRays(center, 0.4 + stage * 0.15, 1.1);
        detonate(game, center, { radius: reach * 0.65, power: 0.8 * power, color: 0xa860ff, crater: 0.8, shake: 0.35 + stage * 0.17, sound: stage >= 2 ? 'bigboom' : 'explosion', up: 0.8, maxBreak: 60 + stage * 30, wave: stage >= 3 });
        game.fx.shockwave(center, reach * 2, { strength: 0.8 + stage * 0.3, duration: 0.9, color: 0xc890ff });
        game.particles.sparks(center, 0xd0a0ff, 40 + stage * 40, 18 + stage * 4, 0.12, -3);
        game.particles.stars(center, 0xff9ae8, 14 + stage * 14, 4 + stage, 0.5);
        for (const p of game.pieces.dynamic) {
          const d = p.pos.distanceTo(center);
          if (d > reach) continue;
          p.held = 0;
          p.body.setGravityScale(1, true);
          // close enough that the rubble rains back down around the crater
          vel.subVectors(p.pos, center).normalize().multiplyScalar((1 - d / reach) * 9 * Math.sqrt(power) + 3);
          vel.y += 3 + stage;
          p.body.setLinvel(vel, true);
          p.pv.copy(vel);
          p.age = 0;
        }
        drone?.stop(0.1);
        if (stage >= 4) {
          // what went in comes back out as light
          horizon.visible = rim.visible = aura.visible = halo.visible = false;
          for (const disk of disks) disk.d.visible = false;
          lens.strength = 0;
          white = mesh(game.scene, SPHERE, plasmaMaterial(0xffffff, 0xe8d0ff, 0x9060ff, { wobble: 0.1, freq: 2, additive: true, alpha: 0.8 }), 18);
          white.position.copy(center);
          for (let i = 0; i < 200; i++) {
            randomDir(vel).multiplyScalar(rand(20, 55));
            game.particles.emit(P.spark, center, vel, { life: rand(0.8, 2), size: rand(0.15, 0.4), color: Math.random() < 0.5 ? 0xffffff : 0xc880ff, intensity: 3, drag: 1.2 });
          }
          game.audio.play('thunder', { volume: 0.9, rate: 0.5, reverb: 0.6, delay: 0.1 });
        }
      },

      fadeWhite(dt) {
        whiteT += dt;
        const k = Math.min(1, whiteT / 1.1);
        white.scale.setScalar(1 + ease.out(k) * reach * 0.8);
        white.material.uniforms.uAlpha.value = (1 - k) * 0.8;
        light.set(group.position, 400 * (1 - k), reach * 3);
        for (let i = bolts.length - 1; i >= 0; i--) if (!bolts[i].update(dt)) bolts.splice(i, 1);
        return k < 1;
      },

      dispose() {
        remove(group, horizon, rim, aura, halo, ...disks.map((d) => d.d));
        if (white) remove(game.scene, white);
        for (const b of bolts) b.dispose();
        bolts.length = 0;
        game.scene.remove(group);
        unlens();
        light.release();
        drone?.stop(0.2);
        if (circle) circle.duration = Math.min(circle.duration, circle.age + 0.3);
      },
    };
    return effect;
  },
};
