// Reality Collapse. A region of the world stops obeying itself, then falls into a point.
// Stages: a quick implosion; matter floats and stutters first; the scene is pulled apart into
// hanging fragments; one collapse echoes into three; the sky cracks, gravity inverts, and the
// singularity rebounds, splitting the ground into glowing fissures.
import * as THREE from 'three';
import { v3, mesh, remove, additiveShader, detonate, SPHERE } from './common.js';
import { ELEMENT, ELEMENT_NAME, eachLoose, drive, fling, tear, imprint, zap, groundAt } from './arcana.js';
import { NOISE } from '../render/glsl.js';
import { shared } from '../render/materials.js';
import { P } from '../fx/particles.js';
import { rand, randomDir, clamp, ease, TAU, UP } from '../core/utils.js';

const RADIUS = [3.5, 5.5, 7.5, 8, 14];
const WARP = [0.8, 1.35, 2.1, 1.5, 3.3];
const tmp = v3(), vel = v3();

// a dome whose own grid tears and jumps
function domeMaterial() {
  return additiveShader({
    side: THREE.DoubleSide,
    uniforms: { uTime: shared.uTime, uAlpha: { value: 0 }, uWarp: { value: 0 }, uColor: { value: new THREE.Color(0xff2e6a) }, uColor2: { value: new THREE.Color(0x30e8ff) } },
    vertexShader: /* glsl */ `
      uniform float uTime, uWarp;
      varying vec3 vP, vN, vV;
      ${NOISE}
      void main(){
        vec3 p = position;
        float n = fbm3(p*2.2 + vec3(uTime*1.7));
        float slice = step(0.72, vnoise(vec3(floor(p.y*9.0), floor(uTime*13.0), 0.0)));
        p *= 1.0 + (n - 0.5)*uWarp*0.55;
        p.x += slice*uWarp*0.16*sin(uTime*40.0);
        vP = position;
        vec4 mv = modelViewMatrix*vec4(p, 1.0);
        vN = normalize(normalMatrix*normal); vV = -mv.xyz;
        gl_Position = projectionMatrix*mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime, uAlpha, uWarp; uniform vec3 uColor, uColor2;
      varying vec3 vP, vN, vV;
      ${NOISE}
      void main(){
        vec3 g = abs(fract(vP*(4.0 + 2.0*uWarp) + vnoise(vP*3.0 + uTime)*uWarp) - 0.5);
        float grid = 1.0 - smoothstep(0.0, 0.05, min(min(g.x, g.y), g.z));
        float f = pow(max(1.0 - abs(dot(normalize(vN), normalize(vV))), 0.0), 2.0);
        float block = step(0.8, h13(floor(vP*7.0) + floor(uTime*11.0)))*uWarp;
        float shift = step(0.5, fract(vP.y*3.0 - uTime*1.9));
        vec3 col = mix(uColor, uColor2, shift)*(1.4 + uWarp);
        gl_FragColor = vec4(col, (grid*(0.2 + f*0.6) + f*0.55 + block*0.3)*uAlpha);
      }`,
  });
}

export default {
  id: 'collapse', name: 'Reality Collapse', color: '#ff3d74', color2: '#4af0ff', points: 8, art: 'collapse', voice: 'glitch', omen: 0x8a0a30,

  area(stage, size) { return RADIUS[stage] * Math.sqrt(size); },

  locate(game, aim, stage, size) {
    const R = RADIUS[stage] * Math.sqrt(size);
    const p = v3().copy(aim.point);
    if (!aim.hit) p.y = groundAt(game, p.x, p.z);
    p.y = Math.max(p.y, groundAt(game, p.x, p.z) + R * 0.4);
    return p;
  },

  motes(V, pos, cp, a, size, v) {
    // square-edged jitter: points snap around a cube
    pos.set(cp.x + Math.round(rand(-2, 2)) * 0.045, cp.y + Math.round(rand(-2, 2)) * 0.045, cp.z);
    V.emit(P.spark, pos, v.set(0, 0, 0), { life: rand(0.05, 0.16), size: size * 1.7, color: Math.random() < 0.5 ? 0xff3d74 : 0x4af0ff, intensity: 3.2 });
  },

  preview(game, dt, target, reach, stage) {
    if (Math.random() < dt * (14 + stage * 12)) {
      tmp.set(target.x + rand(-reach, reach), target.y + rand(-1, reach * 0.8), target.z + rand(-reach, reach));
      game.particles.emit(P.spark, tmp, v3(0, 0, 0), { life: rand(0.06, 0.2), size: rand(0.2, 0.55), color: Math.random() < 0.5 ? 0xff3d74 : 0x4af0ff, intensity: 3 });
    }
    if (stage >= 2 && Math.random() < dt * stage * 2) {
      const a = randomDir(v3()).multiplyScalar(reach).add(target);
      zap(game, a, v3().copy(a).add(v3(rand(-3, 3), rand(-3, 3), rand(-3, 3))), 0xffd0e0, 0.05, 0.1);
      game.fx.aberr = Math.max(game.fx.aberr, 0.008 * stage);
    }
  },

  cast(game, { target, power, size, stage }) {
    const S = Math.sqrt(size);
    const R = RADIUS[stage] * S;
    const zones = [];
    let t = 0, element = null;

    const makeZone = (center, r, delay, warp, main) => zones.push({ center: center.clone(), r, delay, warp, main, t: 0, rip: 0, crack: 0, jolt: 0, done: false, view: null, homes: new Map() });
    makeZone(target, R, 0, WARP[stage], true);
    if (stage === 3) {
      const f = game.player.forward().setY(0).normalize();
      for (const turn of [1, -1]) {
        const at = target.clone().add(v3(-f.z * turn * R * 1.7, 0, f.x * turn * R * 1.7)).addScaledVector(f, R * 0.8);
        at.y = groundAt(game, at.x, at.z) + R * 0.4;
        makeZone(at, R * 0.75, WARP[3] + (turn > 0 ? 0.55 : 1.15), 0.8, false);
      }
    }

    const open = (z) => {
      const dome = mesh(game.scene, SPHERE, domeMaterial(), 16);
      const lens = { pos: z.center, radius: z.r * 0.7, strength: 0 };
      const unlens = game.fx.addHole(lens);
      z.view = { dome, lens, unlens };
      game.circles.spawn(v3(z.center.x, groundAt(game, z.center.x, z.center.z) + 0.2, z.center.z), UP, { color: 0xff3d74, points: 8, art: 'collapse', radius: z.r * 1.15, duration: z.warp + 0.7, spin: 1.8, intensity: 1.8 });
      game.circles.spawn(z.center.clone().setY(z.center.y + z.r), UP, { color: 0x4af0ff, points: 8, art: 'collapse', radius: z.r * 0.7, duration: z.warp + 0.4, spin: -3, intensity: 1.5 });
      game.audio.play('glitch', { pos: z.center, volume: 0.9, rate: 1.1 - stage * 0.1, reverb: 0.4 });
      game.audio.play('warp', { pos: z.center, volume: 1, rate: 0.8 - stage * 0.07 });
      if (z.main && stage >= 4) {
        for (let i = 0; i < 3; i++) game.circles.spawn(z.center, randomDir(v3()), { color: i ? 0xff3d74 : 0xffffff, points: 8, art: 'collapse', radius: z.r * (1.3 + i * 0.25), duration: z.warp + 0.3, spin: 2 - i * 1.7, intensity: 0.7 });
        game.audio.play('riser', { volume: 0.7, rate: 1.1 });
      }
    };

    const close = (z) => {
      if (!z.view) return;
      remove(game.scene, z.view.dome);
      z.view.unlens();
      z.view = null;
    };

    const collapse = (z) => {
      z.done = true;
      const c = z.center;
      const speed = (z.main ? 12 + stage * 5 : 15);
      eachLoose(game, c, z.r * 1.6, (o, body, p) => {
        vel.set(p.x - c.x, p.y - c.y, p.z - c.z);
        if (vel.lengthSq() < 0.4) randomDir(vel);
        vel.setLength(speed * rand(0.4, 1.2));
        vel.y = Math.abs(vel.y) * 0.8 + 2;
        fling(o, body, vel, 14);
      });
      detonate(game, c.clone(), { radius: z.r * 1.15, power: power * (z.main ? 1.15 : 0.85), color: element ? ELEMENT[element] : 0xff3d74, crater: stage >= 4 ? 1.2 : 0.9, shake: 0.45 + stage * 0.2, sound: stage >= 2 ? 'bigboom' : 'explosion', wave: stage >= 2, up: 0.55, element: element || 'force', fire: element === 'fire' ? 0.7 : 0, frost: element === 'frost' ? 0.8 : 0 });
      game.fx.shockwave(c, z.r * 3.2, { strength: 1 + stage * 0.18, duration: 0.8, color: 0x4af0ff });
      game.fx.impact(0.07 + stage * 0.045, 0x700030);
      game.fx.aberr = Math.max(game.fx.aberr, 0.04 + stage * 0.012);
      game.particles.sparks(c, 0xff80a8, 40 + stage * 20, 24, 0.14, 0);
      game.particles.stars(c, 0x80f4ff, 20 + stage * 10, z.r, 0.55);
      game.audio.play('glitch', { pos: c, volume: 1, rate: 0.45 });
      if (element) imprint(game, c.clone(), z.r * 1.3, element, power);
      if (stage >= 4) {
        game.fx.flash(0xffe0ec, 0.7, 3);
        game.fx.godRays(c, 0.9, 0.6);
        // the ground splits open in every direction
        const gy = groundAt(game, c.x, c.z);
        for (let i = 0; i < 10; i++) {
          let a = (i / 10) * TAU + rand(-0.2, 0.2);
          let x = c.x + Math.cos(a) * z.r * 0.5, zz = c.z + Math.sin(a) * z.r * 0.5;
          for (let k = 0; k < 3; k++) {
            a += rand(-0.45, 0.45);
            const nx = x + Math.cos(a) * z.r * 0.4, nz = zz + Math.sin(a) * z.r * 0.4;
            game.terrain.trench(x, zz, nx, nz, 1.5 - k * 0.35, 1.8 - k * 0.45);
            const at = v3(nx, game.terrain.height(nx, nz) + 0.4, nz);
            zap(game, v3(x, game.terrain.height(x, zz) + 0.3, zz), at, i % 2 ? 0xff5080 : 0x60f0ff, 0.3, 1.1);
            game.pieces.explode(at, 2.6, power * 0.9, { up: 1.3, maxBreak: 16 });
            game.particles.blaze(at, 1.4, 4, i % 2 ? 0xff3d74 : 0x4af0ff, 2);
            x = nx;
            zz = nz;
          }
        }
        game.vegetation.clear(c.x, c.z, z.r * 1.3);
        for (let i = 0; i < 16; i++) {
          const a = (i / 16) * TAU;
          zap(game, c, v3(c.x + Math.cos(a) * z.r * 2.4, gy + rand(2, 18), c.z + Math.sin(a) * z.r * 2.4), 0xffffff, 0.22, 0.4);
        }
      }
      close(z);
    };

    const step = (z, dt) => {
      const c = z.center;
      const { dome, lens } = z.view;
      const crushAt = z.warp, crushing = z.t > crushAt;
      const k = clamp(z.t / z.warp, 0, 1);
      const crush = crushing ? clamp((z.t - crushAt) / 0.3, 0, 1) : 0;
      const radius = z.r * ease.back(clamp(z.t / 0.3, 0, 1)) * (1 - ease.in(crush) * 0.96);
      dome.position.copy(c);
      dome.scale.setScalar(Math.max(0.01, radius));
      dome.rotation.y += dt * (0.4 + k * 2);
      const u = dome.material.uniforms;
      u.uAlpha.value = clamp(z.t * 4, 0, 1) * (0.32 + k * 0.3);
      u.uWarp.value = k;
      lens.radius = radius * (0.5 + Math.sin(z.t * 17) * 0.12 * k);
      lens.strength = Math.sin(z.t * (9 + k * 14)) * (0.25 + k * 0.6) + crush * 0.9;
      game.fx.aberr = Math.max(game.fx.aberr, k * 0.006 * (1 + stage) * clamp(1 - game.camera.position.distanceTo(c) / (z.r * 6), 0, 1));

      z.rip -= dt;
      if (z.rip <= 0 && !crushing) {
        z.rip = 0.16;
        tear(game, c, z.r * k + 1.5, 3 + stage * 3, () => v3(rand(-1, 1), rand(1, 3), rand(-1, 1)), 7);
        game.pieces.disturb(c, z.r * k);
        game.vegetation.wave(c, z.r * 2, rand(-1, 1));
      }
      z.jolt -= dt;
      const jolt = z.jolt <= 0 && stage >= 1;
      if (jolt) z.jolt = 0.13;
      eachLoose(game, c, z.r * 1.4, (o, body, p) => {
        if (crushing) {
          drive(o, body, vel.set(c.x - p.x, c.y - p.y, c.z - p.z).multiplyScalar(9), 0.9, 0.2);
          return;
        }
        let home = z.homes.get(o);
        if (!home) z.homes.set(o, (home = v3(p.x, p.y, p.z)));
        if (stage >= 2) {
          // exploded view: everything slides out along its own line and hangs there
          const spread = 1 + ease.inOut(k) * 0.6;
          vel.copy(home).sub(c).multiplyScalar(spread).add(c);
          vel.y += k * (stage >= 4 ? z.r * 0.55 : 1.6);
          vel.y = Math.max(vel.y, groundAt(game, vel.x, vel.z) + 0.8);
          vel.sub(p).multiplyScalar(3.2).clampLength(0, 16);
        } else vel.set(Math.sin(z.t * 11 + home.x) * 0.8, 1.2, Math.cos(z.t * 13 + home.z) * 0.8);
        drive(o, body, vel, 1 - Math.exp(-6 * dt), 0.2);
        // stutter: matter skips to somewhere else and back
        if (jolt && Math.random() < 0.16 * k) {
          tmp.set(p.x + rand(-0.7, 0.7), p.y + rand(-0.4, 0.7), p.z + rand(-0.7, 0.7));
          body.setTranslation(tmp, true);
          game.particles.emit(P.spark, tmp, vel.set(0, 0, 0), { life: 0.12, size: 0.5, color: Math.random() < 0.5 ? 0xff3d74 : 0x4af0ff, intensity: 3 });
        }
      });
      z.crack -= dt;
      if (z.crack <= 0 && stage >= 2 && !crushing) {
        z.crack = stage >= 4 ? 0.07 : 0.2;
        // cracks run across the skin of the world
        const a = randomDir(v3()), b = a.clone().add(randomDir(v3()).multiplyScalar(0.8)).normalize();
        a.multiplyScalar(radius * (stage >= 4 ? 1.25 : 1)).add(c);
        b.multiplyScalar(radius * (stage >= 4 ? 1.7 : 1.1)).add(c);
        zap(game, a, b, Math.random() < 0.5 ? 0xffffff : 0xff6090, 0.06 + stage * 0.025, stage >= 4 ? 0.55 : 0.2);
        if (stage >= 4) game.fx.shake(0.1 + k * 0.2, c);
      }
      if (stage >= 4 && z.main) {
        game.sky.omenColor(0x500018);
        game.sky.omenTarget = Math.max(game.sky.omenTarget, k);
        game.sky.stormTarget = Math.max(game.sky.stormTarget, k * 0.9);
        const eye = game.eye;
        if (eye.distanceTo(c) < z.r * 1.5) game.player.push(v3(0, dt * 15 * k, 0));
      }
      for (const e of game.spells.effects) {
        if (!e.projectiles || e.spellId === 'collapse') continue;
        for (const shot of e.projectiles) {
          if (shot.pos.distanceTo(c) > radius) continue;
          e.consume(shot);
          effect.react(e.kind === 'fire' || e.kind === 'meteor' ? 'fire' : 'force');
        }
      }
      if (Math.random() < dt * (20 + k * 60)) {
        randomDir(tmp).multiplyScalar(radius * rand(1, 1.7)).add(c);
        game.particles.emit(P.implode, tmp, c, { life: 0.45, size: 0.16, color: Math.random() < 0.5 ? 0xff5088 : 0x60f0ff, intensity: 3 });
      }
      if (crushing && !z.sucked) {
        z.sucked = true;
        game.fx.shockwave(c, z.r * 2.6, { strength: -1.4, duration: 0.32, color: 0xff3d74, ground: false });
        game.audio.play('warp', { pos: c, volume: 1, rate: 2.4 });
        game.particles.gather(c, z.r * 1.4, 0xffffff, 60, 0.18, 0.28);
      }
      if (crush >= 1) collapse(z);
    };

    const effect = {
      kind: 'warp',
      anchor: zones[0].center,
      span: R * 1.2,
      react(next) {
        if (next === 'force' || next === 'light' || next === element) return;
        element = next;
        for (const z of zones) z.view?.dome.material.uniforms.uColor.value.set(ELEMENT[next]);
        game.spells.interactions.note(`${ELEMENT_NAME[next] || 'Strange'} collapse`);
      },
      update(dt) {
        t += dt;
        let busy = false;
        for (const z of zones) {
          if (z.done) continue;
          busy = true;
          if (t < z.delay) continue;
          if (!z.view) open(z);
          z.t += dt;
          step(z, dt);
        }
        return busy;
      },
      dispose() {
        for (const z of zones) close(z);
      },
    };
    return effect;
  },
};
