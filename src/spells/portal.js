// Void Portal. First cast opens the way in, the second the way out; whatever crosses one
// leaves the other: rubble, chunks of buildings, spells and you.
// Stages: a linked pair; it draws things in; the exit fires them like a cannon; the entrance tears
// walls apart to feed it; matter and beams come out three times over and the pair ends in implosion.
import * as THREE from 'three';
import { v3, mesh, remove, detonate } from './common.js';
import { ELEMENT, eachLoose, drive, tear, imprint, zap, groundAt, ringMotes } from './arcana.js';
import { MagicCircle } from '../fx/magicCircle.js';
import { NOISE } from '../render/glsl.js';
import { shared } from '../render/materials.js';
import { P } from '../fx/particles.js';
import { rand, clamp, ease, TAU, UP } from '../core/utils.js';

const RADIUS = [1.5, 2, 2.5, 3.1, 4];
const LIFE = [14, 17, 20, 22, 26];
const DISC = new THREE.CircleGeometry(1, 48);
const RIM = new THREE.TorusGeometry(1.02, 0.055, 8, 64);
const COLORS = [0x2ea8ff, 0xff8a2a];
const tmp = v3(), vel = v3(), local = v3(), Z = v3(0, 0, 1);

function vortexMaterial(color, flow) {
  return new THREE.ShaderMaterial({
    transparent: true,
    side: THREE.DoubleSide,
    uniforms: { uTime: shared.uTime, uColor: { value: new THREE.Color(color) }, uFlow: { value: flow }, uAlpha: { value: 1 }, uFlash: { value: 0 } },
    vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: /* glsl */ `
      uniform float uTime, uFlow, uAlpha, uFlash; uniform vec3 uColor;
      varying vec2 vP;
      ${NOISE}
      void main(){
        float r = length(vP), a = atan(vP.y, vP.x);
        float tw = a*3.0 + 3.2/(r + 0.22) - uTime*4.0*uFlow;
        float arms = fbm3(vec3(cos(tw)*1.5, sin(tw)*1.5, r*3.0 - uTime*uFlow));
        // rings receding into the throat
        float depth = 0.4/(r + 0.07) + uTime*1.3*uFlow;
        float band = smoothstep(0.16, 0.0, abs(fract(depth) - 0.5))*smoothstep(0.05, 0.5, r);
        vec3 col = vec3(0.015, 0.005, 0.05) + uColor*smoothstep(0.42, 0.78, arms)*r*2.2 + uColor*band*0.8;
        col += vec3(1.6)*step(0.985, h13(floor(vec3(a*22.0, depth*9.0, 1.0))))*r;
        float rim = smoothstep(0.78, 0.99, r);
        col += mix(uColor, vec3(1.0), 0.35)*rim*3.0 + uColor*uFlash*2.0;
        gl_FragColor = vec4(col, uAlpha*(1.0 - smoothstep(0.985, 1.0, r)));
      }`,
  });
}

// where a gate stands and which way it faces
function placement(game, aim, stage, size, exit) {
  const R = RADIUS[stage] * Math.sqrt(size);
  const f = game.player.forward().setY(0).normalize();
  const n = v3().copy(aim.normal);
  const pos = v3().copy(aim.point);
  if (aim.hit && Math.abs(n.y) < 0.65) {
    pos.addScaledVector(n, 0.5);
    n.setY(0).normalize();
  } else {
    if (aim.hit) n.copy(exit ? f : f.clone().negate()).setY(exit ? 0.3 : 0).normalize();
    else if (exit) n.set(f.x * 0.45, -1, f.z * 0.45).normalize();
    else n.copy(f).negate();
  }
  pos.y = Math.max(pos.y + (aim.hit ? R * 0.9 : 0), groundAt(game, pos.x, pos.z) + R * 0.9);
  return { pos, normal: n, R };
}

export default {
  id: 'portal', name: 'Void Portal', color: '#2ea8ff', color2: '#ff9a3c', points: 7, art: 'portal', voice: 'portal', omen: 0x164a9a,

  area(stage, size) { return RADIUS[stage] * Math.sqrt(size); },

  locate(game, aim, stage, size) {
    const waiting = game.spells.effects.some((e) => e.spellId === 'portal' && e.waiting);
    return placement(game, aim, stage, size, waiting).pos;
  },

  motes(V, pos, cp, a, size, v, i) {
    // two counter-turning rings, one for each end
    const turn = i % 2 ? 1 : -1;
    pos.set(cp.x + turn * 0.07 + Math.cos(a) * 0.055, cp.y + Math.sin(a) * 0.075, cp.z);
    V.emit(P.spark, pos, v.set(-Math.sin(a) * turn * 0.2, Math.cos(a) * turn * 0.2, 0), { life: 0.24, size: size * 0.9, color: turn > 0 ? 0xff9a3c : 0x2ea8ff, intensity: 3.4 });
  },

  preview(game, dt, target, reach, stage) {
    const waiting = game.spells.effects.some((e) => e.spellId === 'portal' && e.waiting);
    if (Math.random() < dt * 20) ringMotes(game, tmp.copy(target).setY(target.y - reach), reach, waiting ? 0xff9a3c : 0x2ea8ff, 2, { rise: 3 + stage, spin: waiting ? -4 : 4 });
  },

  cast(game, { aim, power, size, stage }) {
    const pending = game.spells.effects.find((e) => e.spellId === 'portal' && e.waiting);
    if (pending) {
      pending.openExit(aim, stage);
      return null;
    }

    let t = 0, level = stage, life = 30, element = null, ripClock = 0.5, fxClock = 0, beamClock = 0, copies = 0;
    const gates = [null, null];
    const jets = [];
    const passed = new WeakMap();

    const openGate = (index, place, s) => {
      const color = COLORS[index];
      const group = new THREE.Group();
      group.position.copy(place.pos);
      group.quaternion.setFromUnitVectors(Z, place.normal);
      game.scene.add(group);
      const disc = mesh(group, DISC, vortexMaterial(color, index ? -1 : 1), 11);
      const rim = mesh(group, RIM, new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(2.6) }), 12);
      const rings = [0, 1].map((i) => {
        const ring = new MagicCircle(game.scene, { color, points: 7, art: 'portal', radius: place.R * (1.35 + i * 0.35), intensity: 1.3 - i * 0.4, spin: (i ? -0.8 : 1.4) * (index ? -1 : 1), variant: i });
        ring.orient(place.pos.clone().addScaledVector(place.normal, -0.1 - i * 0.12), place.normal);
        return ring;
      });
      const light = game.lights.hold(color, 40, place.R * 7);
      gates[index] = { ...place, group, disc, rim, rings, light, born: t, flash: 1, stage: s };
      game.audio.play('portal', { pos: place.pos, volume: 1, rate: (index ? 0.8 : 1.1) - s * 0.07, reverb: 0.5 });
      game.fx.shockwave(place.pos, place.R * 3, { strength: 0.6, duration: 0.5, color, ground: false });
      game.particles.sparks(place.pos, color, 30 + s * 10, 10 + s * 2, 0.12, 0);
      // the opening itself cuts away whatever was standing there
      game.pieces.explode(place.pos, place.R * 0.9, 0.45 + s * 0.12, { maxBreak: 10 + s * 5 });
    };

    openGate(0, placement(game, aim, stage, size, false), stage);
    game.hud.message('Way in opened. Cast again to place the way out', 3.2);

    // move something from the way in to the way out
    const carry = (pos, v, A, B, turn) => {
      local.subVectors(pos, A.pos);
      local.addScaledVector(A.normal, -local.dot(A.normal)).applyQuaternion(turn).multiplyScalar(Math.min(1, B.R / A.R));
      pos.copy(B.pos).add(local).addScaledVector(B.normal, 1.3);
      v.applyQuaternion(turn);
      const boost = level >= 2 ? 1.9 : 1;
      v.multiplyScalar(boost);
      const least = level >= 2 ? 24 : 9;
      const out = v.dot(B.normal);
      if (out < least) v.addScaledVector(B.normal, least - out);
      v.clampLength(0, 52);
      A.flash = B.flash = 1;
    };

    const inside = (pos, A, slab) => {
      local.subVectors(pos, A.pos);
      const d = local.dot(A.normal);
      return Math.abs(d) < slab && local.addScaledVector(A.normal, -d).length() < A.R;
    };

    const whoosh = (A, B) => {
      game.particles.sparks(B.pos, COLORS[1], 8, 9, 0.1, 0);
      game.particles.sparks(A.pos, COLORS[0], 6, 5, 0.09, 0);
      game.audio.play('pop', { pos: B.pos, volume: 0.5, rate: rand(1.5, 2.2), throttle: 0.07 });
    };

    const transport = (dt) => {
      const [A, B] = gates;
      const turn = new THREE.Quaternion().setFromUnitVectors(A.normal.clone().negate(), B.normal);
      const suction = level >= 1;
      eachLoose(game, A.pos, A.R * (suction ? 3.6 : 1.6), (o, body, p) => {
        if (t - (passed.get(o) ?? -9) < 0.9) return;
        const v = body.linvel();
        const pos = v3(p.x, p.y, p.z);
        if (inside(pos, A, Math.max(1.1, Math.hypot(v.x, v.y, v.z) * dt * 1.5))) {
          passed.set(o, t);
          const out = v3(v.x, v.y, v.z);
          carry(pos, out, A, B, turn);
          game.pieces.touch(pos.x, pos.z, 14);
          body.setTranslation(pos, true);
          o.pos?.copy(pos);
          o.held = 0;
          o.age = 0;
          o.rest = 0;
          body.setGravityScale(1, true);
          body.setLinvel(out, true);
          o.pv?.copy(out);
          if (element === 'fire' && o.mat) game.pieces.ignite(o);
          if (level >= 4 && o.mat && copies < 140 && game.pieces.activeCount < game.pieces.maxBodies - 80) {
            for (let i = 0; i < 2; i++) {
              copies++;
              const c = game.pieces.create(o.mat, o.geom, tmp.copy(pos).add(vel.set(rand(-1, 1), rand(-1, 1), rand(-1, 1))), o.quat, o.size.clone().multiplyScalar(0.85), o.color);
              c.gen = 2;
              passed.set(c, t);
              game.pieces.makeBody(c, vel.copy(out).add(v3(rand(-6, 6), rand(-3, 6), rand(-6, 6))), v3(rand(-8, 8), rand(-8, 8), rand(-8, 8)));
            }
          }
          whoosh(A, B);
        } else if (suction) {
          tmp.subVectors(A.pos, pos);
          const d = tmp.length();
          if (tmp.dot(A.normal) < 0.3) drive(o, body, tmp.multiplyScalar((10 + level * 3) / Math.max(d, 0.1)), 1 - Math.exp(-4 * dt), 0.15);
        }
      });
      // spells in flight go through as well
      for (const e of game.spells.effects) {
        if (!e.projectiles || e.spellId === 'portal') continue;
        for (const shot of e.projectiles) {
          if (t - (passed.get(shot) ?? -9) < 0.7) continue;
          const speed = shot.vel ? shot.vel.length() : 45;
          if (!inside(shot.pos, A, Math.max(1.2, speed * dt * 1.3))) continue;
          passed.set(shot, t);
          const heading = shot.vel ? shot.vel.clone() : shot.dir.clone().multiplyScalar(30);
          carry(shot.pos, heading, A, B, turn);
          if (shot.vel) shot.vel.copy(heading);
          shot.dir?.copy(heading).normalize();
          shot.homing = null;
          shot.captured = true;
          shot.target?.copy(shot.pos).addScaledVector(heading, 1);
          if (shot.t !== undefined) shot.t = Math.min(shot.t, 0.4);
          whoosh(A, B);
          game.spells.interactions.note('Through the portal');
        }
      }
      // so can the caster
      const player = game.player;
      const chest = v3(player.position.x, player.position.y + 1, player.position.z);
      if (t - (passed.get(player) ?? -9) > 1.2 && inside(chest, A, 0.9)) {
        passed.set(player, t);
        const out = player.velocity.clone();
        carry(chest, out, A, B, turn);
        out.clampLength(0, 22);
        chest.y = Math.max(chest.y - 1, groundAt(game, chest.x, chest.z) + 0.1);
        player.teleport(chest, out, B.normal);
        game.fx.flash(0x8ac8ff, 0.4, 5);
        game.audio.play('portal', { volume: 0.8, rate: 1.6 });
      }
      // a beam that enters comes out of the far side
      beamClock -= dt;
      if (beamClock <= 0) {
        for (const beam of game.spells.effects) {
          if (beam.kind !== 'beam' || !beam.origin) continue;
          const facing = beam.dir.dot(A.normal);
          if (Math.abs(facing) < 0.1) continue;
          const along = tmp.subVectors(A.pos, beam.origin).dot(A.normal) / facing;
          if (along < 0 || along > Math.max(beam.length, 8) + 3) continue;
          if (tmp.copy(beam.origin).addScaledVector(beam.dir, along).distanceTo(A.pos) > A.R * 1.2) continue;
          beamClock = 0.12;
          const heading = beam.dir.clone().applyQuaternion(turn);
          const splits = level >= 4 ? 3 : 1;
          for (let i = 0; i < splits; i++) {
            const d = heading.clone().applyAxisAngle(UP, (i - (splits - 1) / 2) * 0.3);
            const end = B.pos.clone().addScaledVector(d, 55);
            const hit = game.physics.raycast(B.pos.clone().addScaledVector(d, 1), d, 55);
            if (hit) end.copy(hit.point);
            zap(game, B.pos, end, 0xffb060, 0.34, 0.16);
            game.pieces.damageSegment(B.pos.clone().addScaledVector(d, 2), end, 1.2, 48 * power, 10, 14);
            game.particles.sparks(end, 0xffc080, 8, 10, 0.1);
          }
          game.spells.interactions.note('Beam redirected');
        }
      }
    };

    const shut = (i) => {
      const g = gates[i];
      if (!g) return;
      game.scene.remove(g.group);
      remove(g.group, g.disc, g.rim);
      for (const r of g.rings) r.dispose();
      g.light.release();
      gates[i] = null;
    };

    const effect = {
      kind: 'portal',
      waiting: true,
      anchor: gates[0].pos,
      anchor2: null,
      span: gates[0].R * 2,
      openExit(aim2, s) {
        this.waiting = false;
        level = Math.max(level, s);
        const place = placement(game, aim2, level, size, true);
        openGate(1, place, level);
        this.anchor2 = gates[1].pos;
        life = t + LIFE[level];
        zap(game, gates[0].pos, gates[1].pos, 0xc0a0ff, 0.2, 0.5);
        game.spells.interactions.note('Portals linked');
      },
      react(next, from) {
        if (!gates[1] || next === 'force' || next === 'light') return;
        if (from && from.distanceTo(gates[0].pos) > from.distanceTo(gates[1].pos)) return;
        const jet = jets.find((j) => j.element === next);
        if (jet) jet.t = Math.max(jet.t, 0.8);
        else {
          jets.push({ element: next, t: 1.8, clock: 0 });
          element = next;
          game.spells.interactions.note('Element through the portal');
        }
      },
      update(dt) {
        t += dt;
        for (let i = 0; i < 2; i++) {
          const g = gates[i];
          if (!g) continue;
          const open = ease.back(clamp((t - g.born) / 0.4, 0, 1)) * clamp((life - t) / 0.45, 0.001, 1);
          g.group.scale.setScalar(g.R * Math.max(0.001, open));
          g.flash = Math.max(0, g.flash - dt * 4);
          g.disc.material.uniforms.uFlash.value = g.flash;
          for (const r of g.rings) r.set(dt, open * (0.75 + g.flash * 0.25), 1, open);
          g.light.set(g.pos, 0.7 + g.flash, g.R * 7);
          if (Math.random() < dt * (14 + level * 6)) {
            const a = rand(0, TAU);
            tmp.set(Math.cos(a) * g.R * 1.5, Math.sin(a) * g.R * 1.5, i ? 0.2 : 1.6).applyQuaternion(g.group.quaternion).add(g.pos);
            if (i === 0) game.particles.emit(P.implode, tmp, g.pos, { life: 0.5, size: 0.12, color: COLORS[0], intensity: 3 });
            else game.particles.emit(P.spark, tmp, vel.copy(g.normal).multiplyScalar(rand(3, 8)), { life: 0.5, size: 0.12, color: COLORS[1], intensity: 3 });
          }
        }
        if (gates[1] && t < life - 0.3) {
          transport(dt);
          const A = gates[0], B = gates[1];
          ripClock -= dt;
          if (ripClock <= 0 && level >= 3 && t < B.born + 9) {
            ripClock = 0.24;
            tear(game, A.pos, A.R * 3.4, 3 + level, (p) => v3().subVectors(A.pos, p.pos).setLength(15), 5);
          }
          for (let i = jets.length - 1; i >= 0; i--) {
            const j = jets[i];
            j.t -= dt;
            j.clock -= dt;
            fxClock -= dt;
            if (fxClock <= 0) {
              fxClock = 0.02;
              game.particles.emit(j.element === 'fire' ? P.flame : P.glow, B.pos, vel.copy(B.normal).multiplyScalar(rand(14, 26)).add(v3(rand(-3, 3), rand(-3, 3), rand(-3, 3))), { life: 0.55, size: 0.5, end: 1.6, color: ELEMENT[j.element], intensity: 2.2 });
            }
            if (j.clock <= 0) {
              j.clock = 0.22;
              const at = B.pos.clone().addScaledVector(B.normal, rand(4, 14)).add(v3(rand(-1.5, 1.5), rand(-1.5, 1.5), rand(-1.5, 1.5)));
              at.y = Math.max(at.y, groundAt(game, at.x, at.z) + 0.5);
              if (j.element === 'shock') zap(game, B.pos, at, 0xc8b0ff, 0.16);
              imprint(game, at, 2.6, j.element, power * 0.7);
            }
            if (j.t <= 0) jets.splice(i, 1);
          }
        }
        if (t >= life) {
          if (level >= 4 && gates[1]) {
            for (const g of gates) detonate(game, g.pos.clone(), { radius: g.R * 2.2, power, color: 0xa070ff, crater: 0.8, shake: 0.8, sound: 'bigboom', wave: true, element: element || 'force' });
          }
          for (const g of gates) if (g) game.fx.shockwave(g.pos, g.R * 3, { strength: -0.7, duration: 0.4, color: 0xa070ff, ground: false });
          return false;
        }
        return true;
      },
      dispose() {
        shut(0);
        shut(1);
      },
    };
    return effect;
  },
};
