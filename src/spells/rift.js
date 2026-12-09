// Spatial Rift. Space is torn along a blade-like line that parts whatever it crosses and
// drinks the wreckage. Stages: one slash; crossed slashes; a hungry open wound; slashes that
// march forward; a lattice of cuts, a sky-high tear, and everything it swallowed spat back out.
import * as THREE from 'three';
import { v3, additiveShader, mesh, remove, detonate } from './common.js';
import { ELEMENT, ELEMENT_NAME, eachLoose, drive, tear, imprint, zap, groundAt } from './arcana.js';
import { NOISE } from '../render/glsl.js';
import { shared } from '../render/materials.js';
import { P } from '../fx/particles.js';
import { rand, clamp, ease, UP } from '../core/utils.js';

const PLANE = new THREE.PlaneGeometry(1, 1);
const tmp = v3(), vel = v3(), near = v3(), best = v3();
const LEN = [7, 9, 11, 14, 19];
const DEPTH = [3, 4, 5, 6, 8];
const OPEN = [1.3, 2.2, 3.6, 3.2, 5];

function tearMaterial(seed) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: { uTime: shared.uTime, uOpen: { value: 0 }, uSeed: { value: seed }, uEdge: { value: new THREE.Color(0xd060ff) }, uHot: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv*2.0 - 1.0; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: /* glsl */ `
      uniform float uTime, uOpen, uSeed, uHot;
      uniform vec3 uEdge;
      varying vec2 vUv;
      ${NOISE}
      void main(){
        float u = vUv.x, v = vUv.y;
        float jag = (vnoise(vec3(u*5.0 + uSeed, 0.0, 0.0)) - 0.5)*0.55 + (vnoise(vec3(u*19.0 - uSeed, uTime*3.0, 0.0)) - 0.5)*0.16;
        float taper = pow(max(1.0 - u*u, 0.0), 0.85);
        float w = uOpen*taper*(0.2 + 0.3*vnoise(vec3(u*8.0, uSeed, uTime*1.4)));
        float d = abs(v - jag*taper) - w;
        float inside = 1.0 - smoothstep(-0.02, 0.01, d);
        float glow = exp(-max(d, 0.0)*13.0)*taper*min(1.0, uOpen*3.0);
        // the other side: a violet nebula and drifting stars
        float neb = fbm3(vec3(u*4.0 - uTime*0.6, v*7.0, uTime*0.25 + uSeed));
        vec3 deep = vec3(0.012, 0.0, 0.05) + vec3(0.18, 0.03, 0.34)*smoothstep(0.45, 0.8, neb);
        deep += vec3(2.2)*step(0.987, h13(floor(vec3(u*90.0 - uTime*9.0, v*34.0, uSeed))));
        float rim = 1.0 - smoothstep(0.0, 0.05, abs(d));
        vec3 edge = mix(uEdge, vec3(1.0), rim*0.75)*(1.8 + rim*2.2 + uHot);
        vec3 col = mix(edge, deep, inside*(1.0 - rim));
        float a = max(inside, max(rim, glow*0.8));
        if (a < 0.01) discard;
        gl_FragColor = vec4(col, a);
      }`,
  });
}

export default {
  id: 'rift', name: 'Spatial Rift', color: '#c455ff', color2: '#ffd6ff', points: 5, art: 'rift', voice: 'tear', omen: 0x7a1ab0,

  area(stage, size) { return LEN[stage] * 0.55 * Math.sqrt(size); },

  locate(game, aim, stage) {
    const p = v3().copy(aim.point).addScaledVector(v3().copy(aim.normal), 0.8);
    p.y = Math.max(p.y, groundAt(game, p.x, p.z) + 2 + stage * 0.5);
    return p;
  },

  motes(V, at, cp, a, size, v) {
    // motes drawn into a thin slanted line
    at.set(cp.x + Math.cos(a) * 0.14, cp.y + Math.sin(a) * 0.025 + Math.cos(a) * 0.07, cp.z);
    V.emit(P.spark, at, v.copy(cp).sub(at).multiplyScalar(2.4), { life: 0.36, size: size * 0.9, color: Math.random() < 0.5 ? 0xd060ff : 0xffffff, intensity: 3.4 });
  },

  preview(game, dt, target, reach, stage) {
    if (Math.random() > dt * (14 + stage * 10)) return;
    const f = game.player.forward();
    const side = v3(-f.z, 0, f.x).normalize();
    const k = rand(-1, 1);
    tmp.copy(target).addScaledVector(side, k * reach).addScaledVector(UP, -k * reach * 0.45);
    game.particles.emit(P.spark, tmp, v3().copy(side).multiplyScalar(rand(-3, 3)), { life: 0.3, size: 0.16, color: 0xe080ff, intensity: 3.4 });
    if (stage >= 3 && Math.random() < 0.12) zap(game, tmp, v3(tmp.x + rand(-3, 3), tmp.y + rand(-2, 2), tmp.z + rand(-3, 3)), 0xd070ff, 0.05, 0.12);
  },

  cast(game, { target, power, size, stage }) {
    const view = game.player.forward().clone();
    const fwd = v3(view.x, 0, view.z).normalize();
    const right = v3(-fwd.z, 0, fwd.x);
    const S = Math.sqrt(size);
    const L = LEN[stage] * S, D = DEPTH[stage] * S;
    const cuts = [];
    const swallowed = [];
    const center = target.clone();
    let t = 0, ripClock = 0.3, fxClock = 0, element = null, widen = 1, spat = false;

    const addCut = (at, roll, length, delay, great = false) => cuts.push({
      center: at, roll, length, delay, great, age: 0, mesh: null,
      axis: right.clone().multiplyScalar(Math.cos(roll)).addScaledVector(UP, Math.sin(roll)),
    });
    if (stage === 0) addCut(center.clone(), -0.45, L, 0);
    else if (stage <= 2) {
      addCut(center.clone(), -0.6, L, 0);
      addCut(center.clone(), 0.6, L, 0.2);
      if (stage === 2) addCut(center.clone(), 0.02, L * 1.25, 0.42);
    } else if (stage === 3) {
      for (let i = 0; i < 5; i++) addCut(center.clone().addScaledVector(fwd, i * D * 1.25), (i % 2 ? 0.55 : -0.55) + rand(-0.15, 0.15), L * (0.8 + i * 0.09), i * 0.28);
    } else {
      for (let i = 0; i < 9; i++) {
        const at = center.clone().addScaledVector(right, rand(-0.6, 0.6) * L).addScaledVector(fwd, rand(-0.45, 0.55) * L);
        at.y = groundAt(game, at.x, at.z) + rand(1.5, 8);
        addCut(at, rand(-1.4, 1.4), L * rand(0.45, 0.75), i * 0.11);
      }
      addCut(center.clone().setY(center.y + L * 0.28), Math.PI / 2 + 0.07, L * 1.5, 1.35, true);
    }
    const last = Math.max(...cuts.map((c) => c.delay));
    const life = last + OPEN[stage];
    const reach = L * (stage >= 2 ? 0.95 : 0.65);

    const slice = (cut) => {
      const c = cut.center;
      const n = v3().crossVectors(cut.axis, fwd).normalize();
      const half = cut.length / 2;
      const depth = cut.great ? D * 1.5 : D;
      game.pieces.touch(c.x, c.z, half + 12);
      let budget = 70 + stage * 22;
      for (const comp of [...game.pieces.compounds]) {
        if (comp.pieces.some((p) => Math.abs(tmp.subVectors(p.pos, c).dot(n)) < 0.7 && Math.abs(tmp.dot(cut.axis)) < half && Math.abs(tmp.dot(fwd)) < depth)) game.pieces.breakCompound(comp, 0.5);
      }
      for (const p of game.pieces.query(c, Math.max(half, depth) + 1)) {
        tmp.subVectors(p.pos, c);
        const side = tmp.dot(n);
        if (Math.abs(tmp.dot(cut.axis)) > half || Math.abs(tmp.dot(fwd)) > depth) continue;
        if (Math.abs(side) > 0.3 + Math.max(p.half.x, p.half.y, p.half.z) * 0.55 || p.state === 0) continue;
        if (budget-- <= 0) break;
        const push = vel.copy(n).multiplyScalar((Math.sign(side) || 1) * rand(2.5, 6)).addScaledVector(fwd, rand(-1, 2)).clone();
        if (p.struct) p.struct.blast.copy(push).setY(0).normalize();
        if (p.frost > 0.3 || Math.random() < 0.28) game.pieces.fracture(p, push, 2);
        else game.pieces.detach(p, push);
      }
      // the blade bites into the earth where it reaches it
      for (let s = -half; s <= half; s += 1.3) {
        tmp.copy(c).addScaledVector(cut.axis, s);
        if (tmp.y - game.terrain.height(tmp.x, tmp.z) < 1.2) {
          game.terrain.crater(tmp.x, tmp.z, 1.3, 0.45, { scorch: 0.55, heat: false, cracks: false });
          game.vegetation.clear(tmp.x, tmp.z, 1.2);
          game.particles.chips(tmp, 0x8a5a3c, 4, 8, 0.14);
        }
        game.particles.sparks(tmp, 0xf0b0ff, 3, 9, 0.09, 0);
      }
      game.fx.shake(0.16 + stage * 0.06 + (cut.great ? 0.7 : 0), c);
      game.fx.aberr = Math.max(game.fx.aberr, 0.025 + stage * 0.008);
      game.fx.shockwave(c, half, { strength: -0.35 - (cut.great ? 1 : 0), duration: 0.4, color: 0xd070ff, ground: false });
      game.lights.flash(c, 0xc060ff, 90, half * 2.5, 0.4);
      game.audio.play('tear', { pos: c, volume: 1, rate: cut.great ? 0.45 : rand(0.85, 1.15) - stage * 0.05, reverb: 0.4 });
      if (cut.great) {
        game.fx.flash(0xe8c0ff, 0.4, 4);
        game.fx.impact(0.16, 0x7a20c0);
        game.audio.play('bigboom', { volume: 0.7, rate: 0.7 });
      }
    };

    const openCut = (cut) => {
      cut.mesh = mesh(game.scene, PLANE, tearMaterial(rand(0, 20)), 17);
      cut.mesh.position.copy(cut.center);
      const y = v3().crossVectors(fwd.clone().negate(), cut.axis).normalize();
      cut.mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(cut.axis, y, fwd.clone().negate()));
      game.circles.spawn(cut.center, fwd.clone().negate(), { color: 0xc455ff, points: 5, art: 'rift', radius: cut.length * 0.24, duration: 0.9, spin: 2.4, intensity: 1.5 });
      slice(cut);
    };

    // nearest point of any open cut
    const mouth = (pos) => {
      let d = Infinity;
      for (const c of cuts) {
        if (!c.mesh) continue;
        const s = clamp(tmp.copy(pos).sub(c.center).dot(c.axis), -c.length * 0.4, c.length * 0.4);
        near.copy(c.center).addScaledVector(c.axis, s);
        const dd = near.distanceTo(pos);
        if (dd < d) { d = dd; best.copy(near); }
      }
      return d;
    };

    const spit = () => {
      spat = true;
      const room = Math.max(0, game.pieces.maxBodies - game.pieces.activeCount - 60);
      const list = swallowed.slice(0, Math.min(room, 110));
      while (list.length < Math.min(room, 45)) list.push({ mat: 'stone', geom: 'chunk', size: v3(0.5, 0.4, 0.45), color: new THREE.Color(0x7a687f) });
      for (const s of list) {
        const p = game.pieces.create(s.mat, s.geom, tmp.copy(center).add(v3(rand(-1.5, 1.5), rand(-2, 4), rand(-1.5, 1.5))), null, s.size, s.color);
        p.gen = 2;
        vel.set(rand(-1, 1), rand(-0.1, 0.85), rand(-1, 1)).normalize().multiplyScalar(rand(20, 36)).addScaledVector(fwd, 8);
        game.pieces.makeBody(p, vel, v3(rand(-9, 9), rand(-9, 9), rand(-9, 9)));
        if (element === 'fire') game.pieces.ignite(p);
      }
      detonate(game, center.clone(), { radius: 9 * S, power: power * 0.9, color: 0xc455ff, crater: 0.9, shake: 0.9, sound: 'bigboom', wave: true, element: element || 'force' });
      game.fx.flash(0xf0d0ff, 0.55, 4);
      game.particles.stars(center, 0xf0b0ff, 70, 8, 0.6);
    };

    const effect = {
      kind: 'rift',
      anchor: center,
      span: L * 0.5,
      react(next) {
        if (next === 'force' || element === next) return;
        if (next === 'void') {
          if (widen > 1) return;
          widen = 1.4;
          game.spells.interactions.note('Void-fed rift');
          return;
        }
        element = next;
        for (const c of cuts) c.mesh?.material.uniforms.uEdge.value.set(ELEMENT[next]);
        game.spells.interactions.note(`${ELEMENT_NAME[next] || 'Strange'} rift`);
      },
      update(dt) {
        t += dt;
        const closing = t > life - 0.35;
        for (const c of cuts) {
          if (!c.mesh) {
            if (t >= c.delay) openCut(c);
            continue;
          }
          c.age += dt;
          const open = ease.back(clamp(c.age / 0.16, 0, 1)) * clamp((life - t) / 0.35, 0, 1);
          const u = c.mesh.material.uniforms;
          u.uOpen.value = open * (stage >= 2 ? 1 : 0.75) * widen;
          u.uHot.value = Math.max(0, 3 - c.age * 8);
          c.mesh.scale.set(c.length, c.length * (c.great ? 0.5 : 0.3) * widen, 1);
        }
        if (!closing) {
          const pull = (14 + stage * 5) * widen;
          let eaten = 0;
          eachLoose(game, center, reach * widen + (stage >= 4 ? L * 0.6 : 0), (o, body, p) => {
            const d = mouth(p);
            if (d > reach * widen) return;
            const dir = vel.set(best.x - p.x, best.y - p.y, best.z - p.z).multiplyScalar(1 / Math.max(d, 0.1));
            if (d < 1.1 * widen && o.mat && eaten < 5) {
              eaten++;
              if (swallowed.length < 110) swallowed.push({ mat: o.mat, geom: o.geom, size: o.size.clone(), color: o.color.clone() });
              game.particles.sparks(p, 0xe090ff, 6, 6, 0.1, 0);
              game.pieces.destroy(o);
              game.audio.play('pop', { pos: best, volume: 0.35, rate: rand(1.6, 2.4), throttle: 0.08 });
              return;
            }
            if (d < 1.6 && o.pieces) { game.pieces.breakCompound(o, 0.3); return; }
            drive(o, body, dir.multiplyScalar(pull * clamp(1.3 - d / (reach * widen), 0.3, 1)), 1 - Math.exp(-6 * dt), 0.15);
          });
          // other magic is swallowed too
          for (const e of game.spells.effects) {
            if (e === this || !e.projectiles) continue;
            for (const shot of e.projectiles) {
              if (mouth(shot.pos) > 2.4) continue;
              e.consume(shot);
              game.particles.sparks(shot.pos, 0xffc0ff, 24, 11, 0.12, 0);
              game.spells.interactions.note('Swallowed by the rift');
              if (e.kind === 'fire' || e.kind === 'meteor') this.react('fire');
            }
          }
          ripClock -= dt;
          if (ripClock <= 0 && stage >= 1) {
            ripClock = 0.22;
            for (const c of cuts) {
              if (!c.mesh || Math.random() > (stage >= 4 && !c.great ? 0.3 : 1)) continue;
              tear(game, c.center, c.length * 0.42, 1 + stage, (p) => v3().subVectors(c.center, p.pos).setLength(9));
            }
            game.vegetation.wave(center, reach * 1.6, -0.5);
          }
          fxClock -= dt;
          if (fxClock <= 0) {
            fxClock = 0.14;
            const c = cuts[Math.floor(Math.random() * cuts.length)];
            if (c.mesh) {
              tmp.copy(c.center).addScaledVector(c.axis, rand(-0.4, 0.4) * c.length);
              game.particles.gather(tmp, 3, element ? ELEMENT[element] : 0xd070ff, 8, 0.1, 0.4);
              if (element === 'shock') zap(game, tmp, v3(tmp.x + rand(-5, 5), tmp.y + rand(-5, 3), tmp.z + rand(-5, 5)), 0xd8c0ff);
              if (element === 'shock' || element === 'fire') imprint(game, tmp.clone().add(v3(rand(-2, 2), -1, rand(-2, 2))), 2.4, element, 0.7);
            }
          }
        }
        if (stage >= 4 && !spat && t > life - 0.5) spit();
        if (t >= life) {
          if (stage >= 2 && stage < 4) {
            game.fx.shockwave(center, reach * 1.4, { strength: -1, duration: 0.5, color: 0xc455ff });
            detonate(game, center.clone(), { radius: 3.5 + stage, power: power * 0.7, color: 0xc455ff, crater: 0.5, shake: 0.4, element: element || 'force' });
          }
          if (element && element !== 'shock') imprint(game, center.clone(), 5 + stage, element, power);
          game.audio.play('tear', { pos: center, volume: 0.8, rate: 1.8 });
          return false;
        }
        return true;
      },
      dispose() {
        for (const c of cuts) if (c.mesh) remove(game.scene, c.mesh);
      },
    };
    return effect;
  },
};
