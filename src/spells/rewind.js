// Time Reversal. Debris lifts off the ground and flies home until the buildings stand again.
// Stages: mends the spot you point at; whole structures, flames undone; the earth heals too;
// everything in the field stops while greenery returns; a sky clock rewinds the whole district.
import * as THREE from 'three';
import { v3 } from './common.js';
import { eachLoose, drive, groundAt, energyMaterial, ringMotes } from './arcana.js';
import { MagicCircle } from '../fx/magicCircle.js';
import { toon } from '../render/materials.js';
import { P } from '../fx/particles.js';
import { rand, clamp, ease, TAU, UP } from '../core/utils.js';

const REACH = [5, 10, 15, 22, 75];
const SPREAD = [0.9, 1.8, 2.4, 3, 4.6];
const FLIGHT = 0.85;
const MAXGHOST = 480;
const BOX = new THREE.BoxGeometry(1, 1, 1);
const HAND = new THREE.BoxGeometry(0.035, 1, 0.012).translate(0, 0.42, 0);
const tmp = v3(), scl = v3(), q = new THREE.Quaternion(), m = new THREE.Matrix4();

const boundsOf = (s) => {
  if (s.bounds) return s.bounds;
  const box = new THREE.Box3();
  for (const sp of s.def.pieces) box.expandByPoint(tmp.fromArray(sp.p));
  const center = box.getCenter(v3());
  return (s.bounds = { center, radius: Math.hypot(box.max.x - box.min.x, box.max.z - box.min.z) / 2 + 1 });
};

export default {
  id: 'rewind', name: 'Time Reversal', color: '#ffd36a', color2: '#bff4ff', points: 6, art: 'time', voice: 'chrono', omen: 0xb89028,

  area(stage, size) { return Math.min(40, REACH[stage] * Math.sqrt(size)); },

  motes(V, pos, cp, a, size, v) {
    // motes turning anticlockwise, falling upward
    pos.set(cp.x + Math.cos(a) * 0.1, cp.y + Math.sin(a) * 0.1, cp.z);
    V.emit(P.spark, pos, v.set(Math.sin(a) * 0.34, -Math.cos(a) * 0.34, 0), { life: 0.3, size: size * 0.9, color: Math.random() < 0.6 ? 0xffd36a : 0xbff4ff, intensity: 3 });
  },

  preview(game, dt, target, reach, stage) {
    const a = -performance.now() * 0.004;
    if (Math.random() < dt * 30) {
      for (let k = 0.2; k <= 1; k += 0.2) {
        tmp.set(target.x + Math.cos(a) * reach * k, 0, target.z + Math.sin(a) * reach * k);
        tmp.y = groundAt(game, tmp.x, tmp.z) + 0.3;
        game.particles.emit(P.spark, tmp, v3(0, 0.5 + stage * 0.4, 0), { life: 0.5, size: 0.14, color: 0xffd36a, intensity: 3 });
      }
    }
    if (stage >= 2 && Math.random() < dt * 5) ringMotes(game, target, reach * 0.6, 0xbff4ff, 4, { rise: 5, spin: -4 });
  },

  cast(game, { target, size, stage }) {
    const pieces = game.pieces;
    const S = Math.sqrt(size);
    const reach = REACH[stage] * S;
    const center = target.clone();
    const jobs = [];
    const works = [];
    let t = 0, healClock = 0, heals = 0, finished = false;

    // find what has been broken
    const busy = new Set();
    for (const e of game.spells.effects) if (e.kind === 'rewind') for (const w of e.works) busy.add(w.s);
    const damaged = pieces.structures.filter((s) => {
      if (!s.def || busy.has(s)) return false;
      const b = boundsOf(s);
      return Math.hypot(b.center.x - center.x, b.center.z - center.z) < reach + b.radius && s.def.pieces.some((_, i) => !pieces.intact(s, i) || s.originals[i].char > 0.05 || s.originals[i].frost > 0.05);
    });
    damaged.sort((a, b) => boundsOf(a).center.distanceToSquared(center) - boundsOf(b).center.distanceToSquared(center));

    for (const s of damaged) {
      const work = { s, left: 0, partial: false, pool: null, done: false };
      const all = !!s.def.spin;
      for (let i = 0; i < s.def.pieces.length; i++) {
        const sp = s.def.pieces[i];
        const inRange = stage > 0 || Math.hypot(sp.p[0] - center.x, sp.p[2] - center.z) < reach * 1.3;
        if (!all && pieces.intact(s, i)) {
          const p = s.originals[i];
          if (stage >= 1 && (p.char || p.frost || p.heat)) {
            pieces.extinguish(p);
            p.char = p.frost = p.heat = 0;
            pieces.writeFx(p);
          }
          continue;
        }
        if (!inRange) { work.partial = true; continue; }
        jobs.push({ work, i, home: v3().fromArray(sp.p), quat: sp.q ? new THREE.Quaternion().fromArray(sp.q) : new THREE.Quaternion(), size: v3().fromArray(sp.d), color: new THREE.Color(sp.c), from: null, fromQ: null, k: 0, done: false });
        work.left++;
      }
      if (work.left) {
        if (all) pieces.spinners = pieces.spinners.filter((sp) => sp.s !== s);
        works.push(work);
      }
    }
    // built again from the ground up
    jobs.sort((a, b) => a.home.y + Math.random() * 0.8 - b.home.y - Math.random() * 0.8);
    const spread = SPREAD[stage];
    jobs.forEach((j, i) => { j.delay = 0.35 + (i / Math.max(1, jobs.length)) * spread; });
    const total = 0.35 + spread + FLIGHT + 0.3;

    if (!jobs.length) game.hud.message('Nothing here to undo', 1.6);

    const ghostMat = toon({ color: 0xffffff, emissive: 0x6a4a10 }, 0.8);
    const ghosts = new THREE.InstancedMesh(BOX, ghostMat, MAXGHOST);
    ghosts.frustumCulled = false;
    ghosts.count = 0;
    ghosts.setColorAt(0, new THREE.Color(1, 1, 1));
    game.scene.add(ghosts);

    // a clock standing over the field, its hands running backwards
    const facing = game.player.forward().setY(0).normalize().negate();
    const height = stage >= 4 ? 34 : 6 + stage * 2.2;
    const dialR = stage >= 4 ? 22 : 1.8 + stage * 1.1;
    const dialAt = center.clone().setY(center.y + height);
    const dialN = stage >= 4 ? UP.clone() : facing;
    const dial = new MagicCircle(game.scene, { color: 0xffd36a, points: 6, art: 'time', radius: dialR, intensity: 1.7, spin: -0.25 });
    dial.orient(dialAt, dialN);
    const handMat = energyMaterial(0xffc040, 0xfff4d0, { speed: 1, alpha: 0.9, side: THREE.DoubleSide });
    const hands = [1, 0.66].map((len) => {
      const pivot = new THREE.Group();
      pivot.position.copy(dialAt).addScaledVector(dialN, 0.2);
      pivot.quaternion.copy(dial.group.quaternion);
      const hand = new THREE.Mesh(HAND, handMat);
      hand.scale.set(dialR * (len < 1 ? 1.6 : 1), dialR * len, dialR);
      pivot.add(hand);
      game.scene.add(pivot);
      return hand;
    });
    game.circles.spawn(center.clone().setY(groundAt(game, center.x, center.z) + 0.25), UP, { color: 0xffd36a, points: 6, art: 'time', radius: Math.min(34, reach), duration: total + 0.4, spin: -1.3, intensity: 1.6, fadeIn: 0.6 });
    if (stage >= 4) game.circles.spawn(center.clone().setY(center.y + 40), UP, { color: 0xbff4ff, points: 8, radius: 36, duration: total + 0.6, spin: 0.5, intensity: 1.2, fadeIn: 1 });
    game.audio.play('chrono', { volume: 1, rate: 1.25 - stage * 0.14, reverb: 0.6 });
    game.fx.shockwave(center, reach, { strength: -0.5, duration: 0.8, color: 0xffd36a });
    if (stage >= 1) game.fire.douse(center.x, center.z, Math.min(reach, 40), { seconds: 3, puddles: false });
    if (stage >= 3) game.spells.interactions.note('Time stands still');

    const debrisPool = (s) => {
      const b = boundsOf(s);
      const out = [];
      const fit = (p) => (p.fragment || (p.gen > 0 && !p.struct)) && p.pos.distanceTo(b.center) < b.radius + 11;
      for (const p of pieces.query(b.center, b.radius + 11)) if (fit(p)) out.push(p);
      for (const p of pieces.dynamic) if (fit(p)) out.push(p);
      return out;
    };

    const start = (j) => {
      const { s } = j.work;
      s.damaged = true;
      const old = s.originals[j.i];
      if (old && old.state !== 0 && old.batch.slots[old.slot] === old) {
        j.from = old.pos.clone();
        j.fromQ = old.quat.clone();
        pieces.unseat(s, j.i);
        return;
      }
      j.work.pool ||= debrisPool(s);
      while (j.work.pool.length && !j.from) {
        const d = j.work.pool.pop();
        if (d.state === 0 || d.batch.slots[d.slot] !== d) continue;
        j.from = d.pos.clone();
        j.fromQ = d.quat.clone();
        pieces.discard(d);
      }
      if (!j.from) {
        j.from = j.home.clone().add(v3(rand(-5, 5), 0, rand(-5, 5)));
        j.from.y = groundAt(game, j.from.x, j.from.z) + 0.2;
        j.fromQ = new THREE.Quaternion().random();
      }
    };

    const arrive = (j) => {
      j.done = true;
      const { work } = j;
      pieces.unseat(work.s, j.i);
      pieces.reseat(work.s, j.i);
      if (Math.random() < 0.12) game.particles.stars(j.home, 0xffe090, 2, 0.8, 0.28);
      game.audio.play('thud', { pos: j.home, volume: 0.25, rate: rand(1.8, 2.6), throttle: 0.07 });
      if (--work.left === 0) finish(work);
    };

    const finish = (work) => {
      if (work.done) return;
      work.done = true;
      const b = boundsOf(work.s);
      pieces.finishRebuild(work.s);
      if (work.partial) work.s.damaged = true;
      else for (const p of debrisPool(work.s)) {
        if (p.batch.slots[p.slot] !== p || Math.random() > 0.85) continue;
        if (Math.random() < 0.15) game.particles.stars(p.pos, 0xffe090, 1, 0.3, 0.2);
        pieces.discard(p);
      }
      game.fx.shockwave(b.center, b.radius * 1.8, { strength: 0.2, duration: 0.5, color: 0xffd36a, ground: true });
    };

    const effect = {
      kind: 'rewind',
      works,
      anchor: center,
      span: Math.min(30, reach),
      react(next) {
        if (next === 'fire') {
          game.fire.douse(center.x, center.z, Math.min(reach, 30), { seconds: 4, puddles: false });
          game.spells.interactions.note('Flames run backwards');
        }
      },
      update(dt) {
        t += dt;
        let n = 0;
        for (const w of works) pieces.dirty.delete(w.s);
        for (const j of jobs) {
          if (j.done || t < j.delay) continue;
          if (!j.from) start(j);
          j.k += dt / FLIGHT;
          if (j.k >= 1) { arrive(j); continue; }
          if (n >= MAXGHOST) continue;
          const e = ease.inOut(j.k);
          tmp.lerpVectors(j.from, j.home, e);
          tmp.y += Math.sin(Math.PI * e) * (1.5 + (j.i % 7) * 0.4);
          // a little spiral on the way home
          tmp.x += Math.cos(j.k * 9 + j.i) * (1 - e) * 0.8;
          tmp.z += Math.sin(j.k * 9 + j.i) * (1 - e) * 0.8;
          q.slerpQuaternions(j.fromQ, j.quat, e);
          m.compose(tmp, q, scl.copy(j.size).multiplyScalar(0.55 + 0.45 * e));
          ghosts.setMatrixAt(n, m);
          ghosts.setColorAt(n, j.color);
          n++;
          if (Math.random() < dt * 1.6) game.particles.emit(P.spark, tmp, v3(0, 0.2, 0), { life: 0.5, size: 0.14, color: 0xffd36a, intensity: 3 });
        }
        ghosts.count = n;
        ghosts.instanceMatrix.needsUpdate = true;
        ghosts.instanceColor.needsUpdate = true;

        const open = ease.back(clamp(t / 0.5, 0, 1)) * clamp((total + 0.4 - t) / 0.4, 0, 1);
        dial.set(dt, open * 0.85, 1, Math.max(0.01, open));
        hands[0].rotation.z += dt * (3 + t * 3.4);
        hands[1].rotation.z += dt * (0.6 + t * 0.6);
        handMat.uniforms.uAlpha.value = open;

        // time stops for loose matter and slows for spells
        if (stage >= 3 && t < total - 0.5) {
          const field = Math.min(45, reach);
          eachLoose(game, center, field, (o, body) => drive(o, body, tmp.set(0, 0.12, 0), 1 - Math.exp(-14 * dt), 0.2));
          for (const e of game.spells.effects) {
            if (!e.projectiles) continue;
            for (const shot of e.projectiles) {
              if (shot.pos.distanceTo(center) > field) continue;
              shot.vel?.multiplyScalar(Math.exp(-7 * dt));
              shot.homing = null;
              shot.captured = true;
              if (shot.t !== undefined) shot.t = Math.min(shot.t, 1);
            }
          }
        }
        healClock -= dt;
        if (stage >= 2 && healClock <= 0 && heals < 6) {
          healClock = Math.max(0.3, total / 7);
          heals++;
          game.terrain.heal(center.x, center.z, Math.min(reach, 55), heals < 6 ? 0.36 : 1);
        }
        if (Math.random() < dt * (20 + stage * 18)) {
          const a = rand(0, TAU), d = Math.sqrt(Math.random()) * Math.min(reach, 40);
          tmp.set(center.x + Math.cos(a) * d, 0, center.z + Math.sin(a) * d);
          tmp.y = groundAt(game, tmp.x, tmp.z);
          game.particles.emit(P.star, tmp, v3(0, rand(2, 6), 0), { life: rand(0.8, 1.8), size: 0.3, color: Math.random() < 0.7 ? 0xffd36a : 0xbff4ff, intensity: 2.4 });
        }

        if (!finished && t >= total) {
          finished = true;
          if (stage >= 2) {
            game.fire.revive(center.x, center.z, Math.min(reach, 55));
            for (const p of pieces.dynamic) if (p.mat === 'ice' && p.pos.distanceTo(center) < reach) pieces.destroy(p);
          }
          if (stage >= 3) game.vegetation.regrow(center.x, center.z, Math.min(reach, 55));
          game.audio.play('restore', { volume: 0.9, rate: 1.1 - stage * 0.08 });
          game.fx.shockwave(center, Math.min(60, reach * 1.6), { strength: 0.6 + stage * 0.2, duration: 0.9, color: 0xffe090 });
          if (stage >= 3) game.fx.flash(0xfff0c0, 0.35, 3);
          if (stage >= 4) {
            game.fx.godRays(center.clone().setY(center.y + 20), 0.7, 0.5);
            for (let i = 0; i < 40; i++) {
              const a = rand(0, TAU), d = rand(3, 40);
              tmp.set(center.x + Math.cos(a) * d, 0, center.z + Math.sin(a) * d);
              tmp.y = groundAt(game, tmp.x, tmp.z) + rand(1, 6);
              game.particles.leaves(tmp, i % 2 ? 0xffb0d0 : 0xfff0a0, 6, v3(0, 3, 0), 1.5);
              game.particles.stars(tmp, 0xffe090, 3, 2, 0.4);
            }
          }
        }
        return t < total + 0.45;
      },
      dispose() {
        // if cut short, everything still in the air snaps home
        for (const j of jobs) if (!j.done && j.from) arrive(j);
        for (const w of works) {
          if (w.done) continue;
          w.partial = true;
          finish(w);
        }
        game.scene.remove(ghosts);
        ghosts.dispose();
        ghostMat.dispose();
        dial.dispose();
        for (const h of hands) game.scene.remove(h.parent);
        handMat.dispose();
      },
    };
    return effect;
  },
};
