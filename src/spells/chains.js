// Phantom Chains. Spectral links bite into a building and haul it apart.
// Stages: one chain that yanks a lump to you; three that drag chunks into the ground; a four-way
// tug of war; torn chunks swung as wrecking balls; sky anchors that hoist whole sections and slam them.
import * as THREE from 'three';
import { v3, detonate } from './common.js';
import { ELEMENT, ELEMENT_NAME, fling, drive, tear, wrench, targetsNear, imprint, zap, groundAt, ringMotes } from './arcana.js';
import { STATIC, DYNAMIC } from '../world/pieces.js';
import { P } from '../fx/particles.js';
import { rand, clamp, ease, TAU, UP } from '../core/utils.js';

const LINK = new THREE.TorusGeometry(0.17, 0.048, 6, 12);
const MAX = 700;
const X = v3(1, 0, 0);
const ROLL = new THREE.Quaternion().setFromAxisAngle(X, Math.PI / 2);
const tmp = v3(), dir = v3(), at = v3(), prev = v3(), scl = v3(), q = new THREE.Quaternion(), m = new THREE.Matrix4();

const REACH = [3, 5, 7, 8, 11];
const COUNT = [1, 3, 4, 4, 6];
const CHUNK = [16, 18, 18, 22, 38];
const THICK = [1.1, 1.25, 1.4, 1.8, 2.7];
const LIFE = [1.9, 2.5, 2.6, 4.6, 4.4];

export default {
  id: 'chains', name: 'Phantom Chains', color: '#2fffcc', color2: '#d5fff4', points: 6, art: 'chains', voice: 'chain', omen: 0x0c8a78,

  area(stage, size) { return REACH[stage] * Math.sqrt(size); },

  motes(V, pos, cp, a, size, v) {
    // little links orbiting the crystal on two rings
    pos.set(cp.x + Math.cos(a) * 0.09, cp.y + Math.sin(a) * (Math.random() < 0.5 ? 0.09 : -0.09), cp.z + Math.sin(a) * 0.04);
    V.emit(P.ring, pos, v.set(0, 0.02, 0), { life: 0.3, size: size * 2.4, color: 0x40ffd0, intensity: 2.6 });
  },

  preview(game, dt, target, reach, stage) {
    const n = COUNT[stage];
    for (let i = 0; i < n; i++) {
      if (Math.random() > dt * 9) continue;
      const a = (i / n) * TAU + game.spells.chargeFx.time * 0.6;
      tmp.set(target.x + Math.cos(a) * reach, target.y, target.z + Math.sin(a) * reach);
      tmp.y = groundAt(game, tmp.x, tmp.z) + 0.1;
      if (stage >= 3) tmp.y += 10;
      game.particles.emit(P.ring, tmp, v3((target.x - tmp.x) * 1.2, (target.y + 1 - tmp.y) * 1.2, (target.z - tmp.z) * 1.2), { life: 0.75, size: 0.3 + stage * 0.07, color: 0x40ffd0, intensity: 2.4 });
    }
    if (stage >= 2 && Math.random() < dt * 6) ringMotes(game, target, reach, 0x2fffcc, 3, { spin: 4 });
  },

  cast(game, { aim, target, power, size, stage }) {
    const S = Math.sqrt(size);
    const reach = REACH[stage] * S;
    const thick = THICK[stage];
    const fwd = game.player.forward().clone().setY(0).normalize();
    const side = v3(-fwd.z, 0, fwd.x);
    const center = target.clone();
    const material = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x24ffc4).multiplyScalar(1.7) });
    const links = new THREE.InstancedMesh(LINK, material, MAX);
    links.frustumCulled = false;
    links.count = 0;
    game.scene.add(links);
    const chains = [];
    const n = COUNT[stage];
    const extend = stage === 4 ? 0.75 : 0.28;
    const tension = stage === 2 ? 0.75 : 0.28;
    let t = 0, surge = 0, surgeClock = 0, smashClock = 0, fxClock = 0, element = null, boost = 1, attached = false, yanked = false, slammed = false;

    const found = targetsNear(game, center, reach + 2, n, 2.4 + stage * 0.4);
    // the sky anchor and wrecking pivot hang above the target
    const apex = center.clone().setY(center.y + (stage === 4 ? 30 : 15));

    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + 0.5;
      const spot = found[i]?.pos.clone() || v3(center.x + Math.cos(a) * reach * 0.5, 0, center.z + Math.sin(a) * reach * 0.5);
      if (!found[i]) spot.y = groundAt(game, spot.x, spot.z) + 0.5;
      const ch = { seed: found[i] || null, spot, from: v3(), tip: v3(), grab: null, goal: v3(), a, landed: false };
      if (stage === 0) game.viewmodel.worldOrigin(game.camera, ch.from);
      else if (stage === 1) {
        ch.from.set(center.x + Math.cos(a) * reach * 1.7, 0, center.z + Math.sin(a) * reach * 1.7);
        ch.from.y = groundAt(game, ch.from.x, ch.from.z) + 0.1;
      } else if (stage === 2) {
        const out = v3().copy(i % 2 ? fwd : side).multiplyScalar((i < 2 ? 1 : -1) * reach * 2.1);
        ch.from.copy(center).add(out);
        ch.from.y = groundAt(game, ch.from.x, ch.from.z) + 4.5;
      } else if (stage === 3) ch.from.copy(apex);
      else ch.from.set(apex.x + Math.cos(a) * reach * 0.7, apex.y, apex.z + Math.sin(a) * reach * 0.7);
      ch.tip.copy(ch.from);
      chains.push(ch);
      if (stage >= 1 && stage <= 2) {
        const normal = stage === 1 ? UP : v3().subVectors(center, ch.from).normalize();
        game.circles.spawn(ch.from.clone(), normal, { color: 0x2fffcc, points: 6, art: 'chains', radius: 1.5 + stage * 0.4, duration: LIFE[stage], spin: i % 2 ? 1.6 : -1.6 });
      }
    }
    if (stage === 3) game.circles.spawn(apex, UP, { color: 0x2fffcc, points: 6, art: 'chains', radius: 5 * S, duration: LIFE[stage], spin: 2.2, intensity: 2 });
    if (stage === 4) {
      game.circles.spawn(apex, UP, { color: 0x2fffcc, points: 6, art: 'chains', radius: reach * 1.5, duration: LIFE[4], spin: 0.7, intensity: 2.2, fadeIn: 0.7 });
      game.circles.spawn(apex.clone().setY(apex.y + 4), UP, { color: 0xd5fff4, points: 8, radius: reach * 0.8, duration: LIFE[4], spin: -1.4, fadeIn: 0.9 });
      game.audio.play('riser', { volume: 0.6, rate: 1.7 });
    }
    game.audio.play('chain', { volume: 1, rate: 1.2 - stage * 0.14, reverb: 0.4 });

    const attach = (ch) => {
      let seed = ch.seed;
      if (!seed || seed.state === 0) seed = targetsNear(game, ch.spot, 3.5, 1)[0] || null;
      if (seed) ch.grab = wrench(game, seed, CHUNK[stage], v3(0, 1, 0));
      if (!ch.grab) {
        // nothing built here: the chain rips a boulder out of the earth instead
        const at0 = v3(ch.spot.x, groundAt(game, ch.spot.x, ch.spot.z) + 1, ch.spot.z);
        const s = (0.9 + stage * 0.3) * S;
        const rock = game.pieces.create('stone', 'chunk', at0, null, v3(s * 1.2, s, s * 1.1), 0x6d5a68);
        rock.gen = 2;
        game.pieces.makeBody(rock, v3(0, 5, 0), v3(2, 1, 2));
        game.terrain.crater(at0.x, at0.z, s * 1.6, 0.7, { scorch: 0.2, heat: false });
        ch.grab = { obj: rock, body: rock.body, parts: [rock] };
      }
      if (element) afflict(ch);
      game.particles.sparks(ch.tip, 0x80ffe0, 30, 11, 0.12, -6);
      game.particles.dust(ch.tip, 0xcbb8c8, 1.5, 6);
      game.circles.spawn(ch.tip.clone(), v3().subVectors(ch.from, ch.tip).normalize(), {
        color: 0x2fffcc, points: 6, art: 'chains', radius: 0.9 + stage * 0.2, duration: 1.1, spin: 4,
        follow: (c) => c.group.position.copy(ch.tip),
      });
      game.audio.play('chain', { pos: ch.tip, volume: 0.9, rate: rand(0.75, 1) - stage * 0.07 });
      game.fx.shake(0.1 + stage * 0.05, ch.tip);
    };

    const alive = (g) => g && (g.obj.pieces ? game.pieces.compounds.has(g.obj) : g.obj.state === DYNAMIC && g.obj.body === g.body);

    const afflict = (ch) => {
      for (const p of ch.grab?.parts || []) {
        if (element === 'fire') game.pieces.ignite(p);
        else if (element === 'frost') { p.frost = 1; game.pieces.writeFx(p); }
      }
    };

    // a swinging chunk batters whatever still stands in its path
    const smash = (pos, r, push) => {
      let budget = 9;
      for (const p of game.pieces.query(pos, r)) {
        if (p.state !== STATIC) continue;
        if (budget-- <= 0) break;
        if (p.struct) p.struct.blast.copy(push).setY(0).normalize();
        if (!game.pieces.damage(p, 42 * power, push) && Math.random() < 0.4) game.pieces.detach(p, push.clone());
      }
      if (budget < 9) {
        game.particles.dust(pos, 0xcbb8c8, 1.4, 4);
        game.audio.play('crumble', { pos, volume: 0.8, rate: rand(0.8, 1.2), throttle: 0.2 });
      }
    };

    const haul = (ch, goal, speed, dt) => {
      if (!alive(ch.grab)) return 99;
      const p = ch.grab.body.translation();
      dir.set(goal.x - p.x, goal.y - p.y, goal.z - p.z);
      const d = dir.length();
      drive(ch.grab.obj, ch.grab.body, dir.multiplyScalar(Math.min(speed * boost, d * 5) / Math.max(d, 0.01)), 1 - Math.exp(-9 * dt), 0.15);
      return d;
    };

    const draw = (width) => {
      let count = 0;
      const shiver = clamp(1 - Math.abs(t - extend - tension * 0.7) * 3, 0, 1);
      for (const ch of chains) {
        const len = ch.from.distanceTo(ch.tip);
        const num = Math.min(110, Math.max(2, Math.ceil(len / (0.33 * thick))));
        const sag = yanked ? 0.2 : 1.1;
        prev.copy(ch.from);
        for (let i = 1; i <= num && count < MAX; i++) {
          const u = i / num, wave = Math.sin(Math.PI * u);
          at.lerpVectors(ch.from, ch.tip, u);
          at.y -= wave * sag * Math.min(2.5, len * 0.08);
          at.x += Math.sin(u * 23 - t * 34) * wave * shiver * 0.28;
          at.y += Math.cos(u * 19 - t * 29) * wave * shiver * 0.28;
          dir.subVectors(at, prev);
          q.setFromUnitVectors(X, dir.normalize());
          if (i % 2) q.multiply(ROLL);
          m.compose(tmp.addVectors(at, prev).multiplyScalar(0.5), q, scl.set(1.45, 1, 1).multiplyScalar(thick * width));
          links.setMatrixAt(count++, m);
          prev.copy(at);
        }
      }
      links.count = count;
      links.instanceMatrix.needsUpdate = true;
    };

    const effect = {
      kind: 'chains',
      anchor: center,
      span: reach + 3,
      react(next) {
        if (next === 'void') {
          if (boost === 1) game.spells.interactions.note('Void-wound chains');
          boost = 1.5;
          return;
        }
        if (next !== 'shock' && next !== 'fire' && next !== 'frost') return;
        if (next === 'shock') surge = 1.3;
        if (element !== next) {
          element = next;
          material.color.set(ELEMENT[next]).multiplyScalar(1.8);
          for (const ch of chains) if (ch.grab) afflict(ch);
          game.spells.interactions.note(`${ELEMENT_NAME[next]} chains`);
        }
      },
      update(dt) {
        t += dt;
        const done = t > LIFE[stage];
        if (stage === 0) game.viewmodel.worldOrigin(game.camera, chains[0].from);
        if (!attached) {
          const k = ease.out(clamp(t / extend, 0, 1));
          for (const ch of chains) ch.tip.lerpVectors(ch.from, ch.spot, k);
          if (t >= extend) {
            attached = true;
            for (const ch of chains) attach(ch);
          }
        } else {
          for (const ch of chains) {
            if (!alive(ch.grab)) continue;
            const p = ch.grab.body.translation();
            ch.tip.set(p.x, p.y, p.z);
          }
        }
        const pulling = attached && t > extend + tension;
        if (attached && !pulling) {
          // the chains draw taut: the caught lumps shudder against their neighbours
          for (const ch of chains) if (alive(ch.grab)) drive(ch.grab.obj, ch.grab.body, tmp.set(rand(-1.5, 1.5), rand(0, 1.2), rand(-1.5, 1.5)), 0.6, 0.15);
        }
        if (pulling && !yanked) {
          yanked = true;
          game.audio.play('chain', { pos: center, volume: 1, rate: 0.6, reverb: 0.5 });
          game.audio.play('whoosh', { pos: center, volume: 1, rate: 0.55 });
          for (const ch of chains) ch.goal.copy(ch.tip);
          if (stage === 2) {
            tear(game, center, reach * 0.6, 40, (p) => v3().subVectors(p.pos, center).setY(1).setLength(rand(9, 17)));
            game.pieces.explode(center, reach * 0.5, power * 0.8, { up: 0.6, maxBreak: 45 });
            game.fx.shockwave(center, reach * 2.4, { strength: 1, duration: 0.6, color: 0x2fffcc });
            game.fx.impact(0.1, 0x0c8a78);
            game.fx.shake(0.7, center);
          }
        }

        if (pulling && !done) {
          const since = t - extend - tension;
          smashClock -= dt;
          const hit = smashClock <= 0;
          if (hit) smashClock = 0.09;
          chains.forEach((ch, i) => {
            if (stage === 0) {
              if (!ch.home) ch.home = game.eye.clone().addScaledVector(fwd, 5).setY(game.eye.y + 0.5);
              haul(ch, ch.home, 26, dt);
            } else if (stage === 1) {
              const d = haul(ch, tmp.copy(ch.from).setY(ch.from.y + 0.6), 30, dt);
              if (d < 3 && !ch.landed && alive(ch.grab)) {
                ch.landed = true;
                fling(ch.grab.obj, ch.grab.body, tmp.set(0, -24, 0));
                detonate(game, ch.from.clone(), { radius: 3.2, power: power * 0.8, color: 0x2fffcc, crater: 0.9, shake: 0.35, sound: 'pop', element: element || 'force' });
                ch.grab = null;
                ch.tip.copy(ch.from);
              }
            } else if (stage === 2) {
              haul(ch, ch.from, 28, dt);
              if (hit && alive(ch.grab)) smash(ch.tip, 1.8, tmp.subVectors(ch.from, center).setLength(12).clone());
            } else if (stage === 3) {
              const spin = ch.a + since * Math.min(3.4, 0.8 + since * 1.2);
              const r = reach * (0.55 + 0.45 * clamp(since, 0, 1));
              ch.goal.set(center.x + Math.cos(spin) * r, groundAt(game, center.x, center.z) + 3.5 + Math.sin(since * 2.3 + i * 1.7) * 2.2, center.z + Math.sin(spin) * r);
              haul(ch, ch.goal, 34, dt);
              if (hit && alive(ch.grab)) smash(ch.tip, 2.4 * S, tmp.set(-Math.sin(spin) * 15, 4, Math.cos(spin) * 15).clone());
            } else if (since < 1.7) {
              ch.goal.set(ch.spot.x, ch.spot.y + 15 + i * 0.8, ch.spot.z);
              haul(ch, ch.goal, 17, dt);
              if (hit && Math.random() < 0.3) game.particles.chips(ch.tip, 0x8a7490, 5, 4, 0.16);
            }
          });
          if (stage === 4 && since >= 1.7 && !slammed) {
            slammed = true;
            game.audio.play('chain', { volume: 1, rate: 0.45 });
            game.audio.play('whoosh', { volume: 1, rate: 0.4 });
            game.fx.flash(0xc8fff0, 0.3, 4);
            for (const ch of chains) if (alive(ch.grab)) fling(ch.grab.obj, ch.grab.body, tmp.set(rand(-3, 3), -42, rand(-3, 3)), 2);
          }
          if (slammed) {
            for (const ch of chains) {
              if (ch.landed || !ch.grab) continue;
              const low = ch.tip.y - groundAt(game, ch.tip.x, ch.tip.z) < 2.6;
              if (!low && alive(ch.grab) && t < LIFE[4] - 0.2) continue;
              ch.landed = true;
              detonate(game, ch.tip.clone().setY(groundAt(game, ch.tip.x, ch.tip.z) + 0.6), { radius: 5.5 * S, power: power * 0.85, color: 0x2fffcc, crater: 1, shake: 0.7, wave: true, element: element || 'force', fire: element === 'fire' ? 0.7 : 0, frost: element === 'frost' ? 0.8 : 0 });
              game.particles.stars(ch.tip, 0x80ffe0, 20, 4, 0.5);
              ch.grab = null;
            }
          }
        }

        if (surge > 0) {
          surge -= dt;
          surgeClock -= dt;
          if (surgeClock <= 0) {
            surgeClock = 0.1;
            const ch = chains[Math.floor(Math.random() * chains.length)];
            zap(game, ch.from, ch.tip, 0xd0b8ff, 0.12);
            if (attached) imprint(game, ch.tip.clone(), 2.6, 'shock', power * 0.7);
          }
        }
        fxClock -= dt;
        if (fxClock <= 0) {
          fxClock = 0.05;
          const ch = chains[Math.floor(Math.random() * chains.length)];
          tmp.lerpVectors(ch.from, ch.tip, Math.random());
          if (element === 'fire') {
            game.particles.emit(P.flame, tmp, v3(0, 2, 0), { life: 0.5, size: 0.7, end: 0.1, color: 0xff7020, intensity: 2 });
            if (Math.random() < 0.08 && attached) game.pieces.explode(ch.tip, 2, 0.15, { fire: 0.9, maxBreak: 0 });
          } else game.particles.emit(P.spark, tmp, v3(rand(-1, 1), rand(0, 2), rand(-1, 1)), { life: 0.5, size: 0.09, color: element ? ELEMENT[element] : 0x60ffd8, intensity: 3 });
        }

        const fadeOut = clamp((LIFE[stage] + 0.35 - t) / 0.35, 0, 1);
        draw(fadeOut);
        if (done && !yanked) return false;
        if (done && stage < 4) {
          for (const ch of chains) {
            if (!alive(ch.grab)) continue;
            const v = ch.grab.body.linvel();
            fling(ch.grab.obj, ch.grab.body, tmp.set(v.x, Math.min(v.y, 2) - 4, v.z).multiplyScalar(stage === 3 ? 1.2 : 0.8), 3);
            ch.grab = null;
          }
        }
        if (t > LIFE[stage] + 0.35) {
          for (const ch of chains) game.particles.sparks(ch.tip, 0x80ffe0, 14, 6, 0.1, -4);
          return false;
        }
        return true;
      },
      dispose() {
        game.scene.remove(links);
        links.dispose();
        material.dispose();
      },
    };
    return effect;
  },
};
