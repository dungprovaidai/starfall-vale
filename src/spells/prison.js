// Gravity Prison. A floating cage that gathers the world into itself, crushes it, and lets go.
// Stages: a pocket cage; it tears walls apart to feed; the load fuses into red-hot shrapnel;
// you steer it with your aim; it bursts into a ring of cages that chain-detonate and reconverge.
import * as THREE from 'three';
import { v3, mesh, remove, additiveShader, detonate, SPHERE } from './common.js';
import { ELEMENT, ELEMENT_NAME, eachLoose, drive, fling, tear, imprint, zap, groundAt, ringMotes } from './arcana.js';
import { MagicCircle } from '../fx/magicCircle.js';
import { NOISE } from '../render/glsl.js';
import { shared } from '../render/materials.js';
import { P } from '../fx/particles.js';
import { rand, randomDir, clamp, ease, TAU } from '../core/utils.js';

const RADIUS = [2.6, 3.5, 4.4, 5, 6.4];
const GRAB = [0.9, 1.2, 1.5, 3.4, 1.5];
const SQUEEZE = [0.55, 0.7, 1.15, 0.9, 1.1];
const FEED = [3, 6, 9, 10, 13];
const tmp = v3(), vel = v3(), tang = v3();

// a lattice of hexagonal wards
function cageMaterial() {
  return additiveShader({
    side: THREE.DoubleSide,
    uniforms: { uTime: shared.uTime, uAlpha: { value: 1 }, uTight: { value: 0 }, uColor: { value: new THREE.Color(0x7a5cff) } },
    vertexShader: 'varying vec3 vP, vN, vV; void main(){ vP = position; vec4 mv = modelViewMatrix*vec4(position,1.0); vN = normalize(normalMatrix*normal); vV = -mv.xyz; gl_Position = projectionMatrix*mv; }',
    fragmentShader: /* glsl */ `
      uniform float uTime, uAlpha, uTight; uniform vec3 uColor;
      varying vec3 vP, vN, vV;
      ${NOISE}
      float hex(vec2 p){
        vec2 s = vec2(1.0, 1.732);
        vec2 a = mod(p, s) - s*0.5, b = mod(p - s*0.5, s) - s*0.5;
        vec2 g = dot(a, a) < dot(b, b) ? a : b;
        g = abs(g);
        return 0.5 - max(g.x, dot(g, s*0.5));
      }
      void main(){
        vec3 n = normalize(vP);
        vec2 uv = vec2(atan(n.z, n.x)*3.8197, asin(clamp(n.y, -1.0, 1.0))*5.5);
        float edge = 1.0 - smoothstep(0.0, 0.07 + uTight*0.08, hex(uv));
        float f = pow(max(1.0 - abs(dot(normalize(vN), normalize(vV))), 0.0), 1.8);
        float sweep = pow(max(sin(n.y*9.0 - uTime*(5.0 + uTight*14.0)), 0.0), 8.0);
        float cell = step(0.86, vnoise(vec3(uv*0.9, uTime*2.5)));
        vec3 col = uColor*(1.6 + uTight*1.8) + vec3(edge*uTight);
        gl_FragColor = vec4(col, (edge*(0.35 + f*0.65) + f*0.45 + sweep*0.2 + cell*0.14)*uAlpha);
      }`,
  });
}

export default {
  id: 'prison', name: 'Gravity Prison', color: '#7a6cff', color2: '#ffc0f0', points: 7, art: 'prison', voice: 'warp', omen: 0x3a2ab8,

  area(stage, size) { return RADIUS[stage] * Math.sqrt(size); },

  locate(game, aim, stage, size) {
    const r = RADIUS[stage] * Math.sqrt(size);
    const p = v3().copy(aim.point).addScaledVector(v3().copy(aim.normal), r * 0.55);
    p.y = Math.max(p.y, groundAt(game, p.x, p.z) + r * 0.8);
    return p;
  },

  motes(V, pos, cp, a, size) {
    pos.set(cp.x + Math.cos(a) * 0.11, cp.y + rand(-0.11, 0.11), cp.z + Math.sin(a) * 0.07);
    pos.sub(cp).setLength(0.12).add(cp);
    V.emit(P.implode, pos, cp, { life: rand(0.4, 0.7), size: size * 1.1, color: Math.random() < 0.6 ? 0x8870ff : 0xffb0ec, intensity: 3 });
  },

  preview(game, dt, target, reach, stage) {
    if (Math.random() < dt * (10 + stage * 8)) {
      randomDir(tmp).multiplyScalar(reach).add(target);
      game.particles.emit(P.implode, tmp, target, { life: 0.7, size: 0.13, color: 0x9880ff, intensity: 3 });
    }
    if (stage >= 2 && Math.random() < dt * 8) ringMotes(game, target, reach, 0xffb0ec, 3, { spin: stage % 2 ? 6 : -6 });
  },

  cast(game, { target, power, size, stage }) {
    const S = Math.sqrt(size);
    const R = RADIUS[stage] * S;
    const cells = [];
    const stored = new Set();
    let t = 0, element = null;

    const makeCell = (at, r, delay, grab, squeeze, main) => {
      const cell = { center: at.clone(), r, delay, grab, squeeze, main, t: 0, feed: 0, fused: 0, done: false, meshes: null };
      cells.push(cell);
      return cell;
    };

    const open = (c) => {
      const cage = mesh(game.scene, SPHERE, cageMaterial(), 15);
      const heart = mesh(game.scene, SPHERE, new THREE.MeshBasicMaterial({ color: 0x0c0420 }), 2);
      heart.scale.setScalar(0.01);
      // three rings turning on different axes, like a gyroscope
      const rings = [0, 1, 2].map((i) => {
        const ring = new MagicCircle(game.scene, { color: i === 1 ? 0xffb0ec : 0x7a6cff, points: 7, art: 'prison', radius: c.r * (1.12 + i * 0.1), intensity: 1.2, spin: i % 2 ? -1.4 : 1.1, variant: i });
        ring.orient(c.center, randomDir(v3()));
        return ring;
      });
      const light = c.main ? game.lights.hold(0x8060ff, 60, c.r * 6) : null;
      c.meshes = { cage, heart, rings, light };
      game.audio.play('warp', { pos: c.center, volume: 1, rate: clamp(1.5 - c.r * 0.12, 0.6, 1.6), reverb: 0.4 });
      game.fx.shockwave(c.center, c.r * 2, { strength: -0.5, duration: 0.5, color: 0x8070ff, ground: false });
      if (element) paint(c);
    };

    const paint = (c) => c.meshes?.cage.material.uniforms.uColor.value.set(ELEMENT[element]);

    const close = (c) => {
      if (!c.meshes) return;
      const { cage, heart, rings, light } = c.meshes;
      remove(game.scene, cage, heart);
      for (const r of rings) r.dispose();
      light?.release();
      c.meshes = null;
    };

    const burst = (c, speed, scale) => {
      const pos = c.center;
      let n = 0;
      eachLoose(game, pos, c.r * 1.8, (o, body, p) => {
        vel.set(p.x - pos.x, p.y - pos.y, p.z - pos.z);
        if (vel.lengthSq() < 0.1) randomDir(vel);
        vel.setLength(speed * rand(0.7, 1.25));
        vel.y += speed * 0.18;
        fling(o, body, vel, 12);
        if (element === 'fire' && o.mat) game.pieces.ignite(o);
        if (element === 'frost' && o.mat) { o.frost = 1; game.pieces.writeFx(o); }
        n++;
      });
      stored.clear();
      // what was fused under pressure flies out glowing
      const room = game.pieces.maxBodies - game.pieces.activeCount - 50;
      const shards = Math.min(room, Math.min(50, Math.round(c.fused * 0.5) + (stage >= 2 && c.main ? 14 : 0)));
      for (let i = 0; i < shards; i++) {
        const d = randomDir(v3());
        d.y = Math.abs(d.y) * 0.8;
        const s = rand(0.35, 0.75);
        const p = game.pieces.create('stone', 'chunk', tmp.copy(pos).addScaledVector(d, 0.8), null, v3(s, s * 0.8, s * 0.9), 0x2a1838);
        p.gen = 2;
        p.heat = 1;
        game.pieces.writeFx(p);
        p.hot = 3;
        game.pieces.burning.add(p);
        game.pieces.makeBody(p, vel.copy(d).multiplyScalar(speed * rand(1.1, 1.6)), v3(rand(-9, 9), rand(-9, 9), rand(-9, 9)));
      }
      detonate(game, pos.clone(), { radius: c.r * 1.35, power: power * scale, color: 0x9070ff, crater: 0.75, shake: 0.35 + stage * 0.14, sound: stage >= 2 && c.main ? 'bigboom' : 'explosion', wave: stage >= 2, up: 0.6, element: element || 'force', fire: element === 'fire' ? 0.7 : 0, frost: element === 'frost' ? 0.8 : 0, knock: 1.3 });
      game.particles.sparks(pos, 0xc0a0ff, 40 + stage * 16, 22, 0.14, -4);
      game.particles.stars(pos, 0xffb0ec, 20 + stage * 6, c.r, 0.5);
      if (stage >= 2 && c.main) {
        game.fx.flash(0xd8c8ff, 0.45, 4);
        game.fx.impact(0.16, 0x4020c0);
      }
      if (element) imprint(game, pos.clone(), c.r * 1.4, element, power);
    };

    const step = (c, dt) => {
      const m = c.meshes;
      const squeezing = c.t > c.grab;
      const k = squeezing ? clamp((c.t - c.grab) / c.squeeze, 0, 1) : 0;
      const grow = ease.back(clamp(c.t / 0.25, 0, 1));
      const radius = c.r * grow * (1 - ease.inOut(k) * 0.72);
      // the steerable cage chases the crosshair
      if (stage === 3 && !squeezing) {
        const aim = game.spells.aim();
        tmp.copy(aim.point).addScaledVector(aim.normal, c.r * 0.6);
        tmp.y = Math.max(tmp.y, groundAt(game, tmp.x, tmp.z) + c.r * 0.9);
        const gap = tmp.sub(c.center);
        const move = Math.min(gap.length(), dt * 13);
        c.center.addScaledVector(gap.normalize(), move);
      }
      c.feed -= dt;
      if (c.feed <= 0 && !squeezing) {
        c.feed = 0.14;
        tear(game, c.center, c.r * 1.3, FEED[stage] * (c.main ? 1 : 0.4), (p) => v3().subVectors(c.center, p.pos).setLength(10), 6);
        const gy = game.terrain.height(c.center.x, c.center.z);
        if (c.center.y - gy < c.r * 1.8 && Math.random() < 0.25) {
          game.terrain.crater(c.center.x + rand(-2, 2), c.center.z + rand(-2, 2), c.r * 0.45, 0.25, { scorch: 0.15, heat: false });
          game.particles.dust(v3(c.center.x, gy + 0.3, c.center.z), 0xb8a0c8, 2, 4);
        }
        game.vegetation.wave(c.center, c.r * 2.4, -0.6);
      }
      let fused = 0;
      eachLoose(game, c.center, c.r * 1.8, (o, body, p) => {
        tmp.set(c.center.x - p.x, c.center.y - p.y, c.center.z - p.z);
        const d = tmp.length();
        tmp.divideScalar(Math.max(d, 0.01));
        stored.add(o);
        const orbit = radius * 0.62;
        tang.set(-tmp.z, 0.25, tmp.x);
        vel.copy(tmp).multiplyScalar(squeezing ? d * 5 + 3 : clamp((d - orbit) * 3.2, -6, 15)).addScaledVector(tang, squeezing ? 4 + k * 10 : 6);
        drive(o, body, vel, 1 - Math.exp(-7 * dt), 0.2);
        if (squeezing && stage >= 2 && k > 0.45 && d < radius * 0.7 && o.mat && fused < 3 && Math.random() < dt * 12) {
          fused++;
          c.fused++;
          game.particles.sparks(p, 0xffa0d0, 5, 4, 0.09, 0);
          game.pieces.destroy(o);
        }
      });
      // fireballs and meteors are trapped as well
      for (const e of game.spells.effects) {
        if (!e.projectiles || e.spellId === 'prison') continue;
        for (const shot of e.projectiles) {
          if (shot.pos.distanceTo(c.center) > radius * 1.2) continue;
          e.consume(shot);
          effect.react(e.kind === 'fire' || e.kind === 'meteor' ? 'fire' : 'force');
          game.spells.interactions.note('Imprisoned magic');
        }
      }
      const shake = k > 0.8 ? (k - 0.8) * 0.8 : 0;
      m.cage.position.copy(c.center).add(v3(rand(-shake, shake), rand(-shake, shake), rand(-shake, shake)));
      m.cage.scale.setScalar(Math.max(0.01, radius));
      m.cage.rotation.y += dt * (0.8 + k * 9);
      m.cage.material.uniforms.uTight.value = k;
      m.cage.material.uniforms.uAlpha.value = grow;
      m.heart.position.copy(c.center);
      m.heart.scale.setScalar(Math.max(0.01, radius * (k * 0.75 + c.fused * 0.004)));
      m.rings.forEach((ring, i) => {
        ring.group.position.copy(c.center);
        ring.group.rotateOnAxis(tmp.set(i === 0 ? 1 : 0, i === 1 ? 1 : 0, i === 2 ? 1 : 0), dt * (1.1 + k * 7));
        ring.set(dt, grow * (0.5 + k * 0.5), 1, (radius / c.r) * 0.9 + 0.1);
      });
      m.light?.set(c.center, 0.6 + k, c.r * 7);
      if (Math.random() < dt * (12 + k * 40)) {
        randomDir(tmp).multiplyScalar(radius * 1.8).add(c.center);
        game.particles.emit(P.implode, tmp, c.center, { life: 0.4, size: 0.12, color: element ? ELEMENT[element] : 0xb098ff, intensity: 3 });
      }
      if (element === 'shock' && Math.random() < dt * 14) zap(game, c.center, randomDir(v3()).multiplyScalar(radius).add(c.center), 0xd8c8ff, 0.07, 0.12);
      // a caster standing too close is drawn in
      const eye = game.eye;
      const away = eye.distanceTo(c.center);
      if (squeezing && away < c.r * 1.8) game.player.push(v3().subVectors(c.center, eye).setLength(dt * 14));
      if (k >= 1 && !c.hold) {
        c.hold = 0.22;
        game.audio.play('warp', { pos: c.center, volume: 0.8, rate: 2.2 });
        game.fx.shockwave(c.center, c.r * 1.8, { strength: -0.9, duration: 0.25, color: 0xc0a0ff, ground: false });
      }
      if (c.hold) {
        c.hold -= dt;
        if (c.hold <= 0) {
          c.done = true;
          burst(c, (c.main ? 17 + stage * 4.5 : 16), c.main ? 1 : 0.6);
          close(c);
        }
      }
    };

    const main = makeCell(target, R, 0, GRAB[stage], SQUEEZE[stage], true);
    if (stage === 3) game.hud.message('Steer the prison with your aim', 2.4);
    if (stage === 4) {
      const after = main.grab + main.squeeze + 0.25;
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU;
        const at = v3(target.x + Math.cos(a) * R * 2.1, 0, target.z + Math.sin(a) * R * 2.1);
        at.y = groundAt(game, at.x, at.z) + R * 0.55;
        makeCell(at, R * 0.48, after + i * 0.16, 0.75, 0.4, false);
      }
      makeCell(target.clone().setY(target.y + R * 0.4), R * 1.25, after + 2.35, 0.9, 0.8, true);
    }

    const effect = {
      kind: 'prison',
      anchor: main.center,
      span: R * 1.5,
      react(next) {
        if (next === 'force' || next === element) return;
        element = next;
        for (const c of cells) paint(c);
        game.spells.interactions.note(`${ELEMENT_NAME[next] || 'Charged'} prison`);
      },
      update(dt) {
        t += dt;
        let busy = false;
        for (const c of cells) {
          if (c.done) continue;
          busy = true;
          if (t < c.delay) continue;
          if (!c.meshes) {
            open(c);
            // arcs leap from the heart to each new cage
            if (stage === 4 && !c.main) zap(game, main.center, c.center, 0xc8a8ff, 0.2, 0.4);
          }
          c.t += dt;
          step(c, dt);
        }
        return busy;
      },
      dispose() {
        for (const c of cells) close(c);
      },
    };
    return effect;
  },
};
