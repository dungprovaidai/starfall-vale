// Mimic Orb. It drinks the elements around it (flames, water, frost, storms, rubble, other spells)
// and throws them back combined, along your aim.
// Stages: one element; two fused; each element strikes on its own; sweeping elemental beams;
// the orb ascends and rains every element it holds before folding them into one blast.
import * as THREE from 'three';
import { v3, mesh, remove, plasmaMaterial, shellMaterial, detonate, SPHERE, SPHERE_LOW } from './common.js';
import { ELEMENT, ELEMENT_NAME, eachLoose, imprint, targetsNear, energyMaterial, zap, groundAt, ringMotes } from './arcana.js';
import { P } from '../fx/particles.js';
import { rand, clamp, ease, TAU, UP } from '../core/utils.js';

const RADIUS = [8, 11, 14, 18, 24];
const DRINK = [0.9, 1.3, 1.7, 2.1, 2.6];
const BEAM = new THREE.CylinderGeometry(1, 1, 1, 12, 1, true).translate(0, 0.5, 0);
const tmp = v3(), vel = v3(), scl = v3();

const COMBOS = {
  'fire+water': 'Steam eruption', 'fire+wind': 'Firestorm', 'fire+frost': 'Thermal shock', 'fire+stone': 'Magma burst',
  'frost+shock': 'Shatter nova', 'shock+water': 'Storm flood', 'frost+water': 'Glacial surge', 'fire+shock': 'Plasma burst',
  'stone+wind': 'Sandstorm', 'fire+void': 'Dark star',
};
const comboName = (a, b) => COMBOS[[a, b].sort().join('+')] || (a === 'void' || b === 'void' ? 'Singularity' : `${ELEMENT_NAME[a]} and ${ELEMENT_NAME[b].toLowerCase()}`);

export default {
  id: 'mimic', name: 'Mimic Orb', color: '#ff5fa8', color2: '#7dffe0', points: 6, art: 'mimic', voice: 'mimic', omen: 0xa82a6a,

  area(stage, size) { return RADIUS[stage] * Math.sqrt(size); },

  locate(game, aim) {
    const p = v3().copy(aim.point).addScaledVector(v3().copy(aim.normal), 1.5);
    const eye = game.eye;
    if (p.distanceTo(eye) > 26) p.copy(eye).addScaledVector(game.player.forward(), 22);
    p.y = Math.max(p.y, groundAt(game, p.x, p.z) + 3);
    return p;
  },

  motes(V, pos, cp, a, size) {
    const colors = [0xff7a24, 0x9fe8ff, 0xbfa8ff, 0x5cffb8, 0xff5fa8];
    pos.set(cp.x + Math.cos(a) * 0.13, cp.y + rand(-0.12, 0.12), cp.z + Math.sin(a) * 0.07);
    V.emit(P.implode, pos, cp, { life: rand(0.35, 0.65), size: size * 1.4, color: colors[Math.floor(Math.random() * colors.length)], intensity: 3 });
  },

  preview(game, dt, target, reach) {
    if (Math.random() < dt * 22) {
      const a = rand(0, TAU), d = rand(0.4, 1) * reach;
      tmp.set(target.x + Math.cos(a) * d, 0, target.z + Math.sin(a) * d);
      tmp.y = groundAt(game, tmp.x, tmp.z) + rand(0.2, 3);
      const colors = [0xff7a24, 0x9fe8ff, 0x2f8cff, 0x5cffb8, 0xd89a50];
      game.particles.emit(P.implode, tmp, target, { life: 0.9, size: 0.16, color: colors[Math.floor(Math.random() * colors.length)], intensity: 3 });
    }
    if (Math.random() < dt * 4) ringMotes(game, target, 1.4, 0xff5fa8, 6, { spin: 5 });
  },

  cast(game, { origin, target, power, size, stage }) {
    const S = Math.sqrt(size);
    const reach = RADIUS[stage] * S;
    const center = target.clone();
    const gain = {};
    const satellites = [];
    const shots = [];
    const beams = [];
    const timers = [];
    let t = 0, drinkClock = 0, released = -1, end = Infinity, stormClock = 0, stormN = 0, beamClock = 0, baseR = 0.5 + stage * 0.16;

    const group = new THREE.Group();
    group.position.copy(origin);
    game.scene.add(group);
    const core = mesh(group, SPHERE, plasmaMaterial(0xffffff, 0xff7ac0, 0x6a2ad0, { wobble: 0.28, freq: 2.6 }), 13);
    const shell = mesh(group, SPHERE, shellMaterial(0x7dffe0, 2, 2.2), 15);
    const light = game.lights.hold(0xff70b0, 50, 24);
    const rings = [UP, v3(1, 0, 0), v3(0, 0, 1)].map((n, i) => game.circles.spawn(center, n, {
      color: i ? 0x7dffe0 : 0xff5fa8, points: 6, art: 'mimic', radius: baseR * (2.4 + i * 0.7), duration: DRINK[stage] + 0.6, spin: (i % 2 ? -3 : 2.4), intensity: 1.4,
      follow: (c) => c.group.position.copy(group.position),
    }));
    game.audio.play('mimic', { pos: center, volume: 1, rate: 1.1 - stage * 0.08, reverb: 0.4 });

    const stream = (from, element) => {
      const color = ELEMENT[element];
      for (let i = 0; i < 6; i++) {
        tmp.set(from.x + rand(-0.8, 0.8), from.y + rand(-0.2, 0.8), from.z + rand(-0.8, 0.8));
        game.particles.emit(P.implode, tmp, group.position, { life: rand(0.5, 0.9), size: rand(0.16, 0.3), color, intensity: 3.2, delay: i * 0.03 });
      }
    };

    const take = (element, amount, from) => {
      if (!ELEMENT_NAME[element] || released >= 0) return;
      const fresh = !gain[element];
      gain[element] = (gain[element] || 0) + amount;
      if (from) stream(from, element);
      if (!fresh) return;
      const orb = mesh(game.scene, SPHERE_LOW, plasmaMaterial(0xffffff, ELEMENT[element], ELEMENT[element], { wobble: 0.3, freq: 3 }), 14);
      satellites.push({ element, orb, a: rand(0, TAU) });
      game.audio.play('mimic', { pos: center, volume: 0.7, rate: 1.2 + satellites.length * 0.22 });
      game.hud.message(`Absorbed ${ELEMENT_NAME[element].toLowerCase()}`, 1.1);
      game.fx.shockwave(group.position, 4, { strength: 0.35, duration: 0.35, color: ELEMENT[element], ground: false });
    };

    // search the surroundings for something to drink
    const drink = () => {
      const { pieces, fire, terrain } = game;
      const c = center;
      let lit = 0;
      for (const p of pieces.burning) {
        if (p.burn <= 0 || p.pos.distanceTo(c) > reach) continue;
        take('fire', 0.5, lit < 3 ? p.pos : null);
        pieces.extinguish(p);
        if (++lit > 8) break;
      }
      if (fire.burningNear(c.x, c.z, reach) > 0) {
        take('fire', 1.5, tmp.set(c.x + rand(-4, 4), terrain.height(c.x, c.z) + 0.5, c.z + rand(-4, 4)).clone());
        fire.douse(c.x, c.z, reach * 0.7, { seconds: 5, puddles: false });
      }
      for (let i = 0; i < 6; i++) {
        const a = rand(0, TAU), d = Math.sqrt(Math.random()) * reach;
        const x = c.x + Math.cos(a) * d, z = c.z + Math.sin(a) * d;
        if (terrain.height(x, z) < terrain.waterLevel - 0.15) {
          const at = v3(x, terrain.waterLevel + 0.2, z);
          take('water', 0.6, at);
          game.water.ripple(x, z, 1.5);
          game.particles.splash(at, 0.9);
        } else if (terrain.sample(x, z).frost > 0.25) {
          take('frost', 0.7, v3(x, terrain.height(x, z) + 0.2, z));
          terrain.thaw(x, z, 3);
        }
      }
      for (const p of fire.puddles.wet()) {
        if (Math.hypot(p.x - c.x, p.z - c.z) < reach) { take('water', 0.4, v3(p.x, terrain.height(p.x, p.z) + 0.2, p.z)); break; }
      }
      let ice = 0, leaves = 0;
      for (const p of pieces.query(c, reach)) {
        if (p.state === 0) continue;
        if (p.mat === 'ice' && ice < 4) {
          ice++;
          take('frost', 0.5, p.pos);
          pieces.destroy(p);
        } else if ((p.mat === 'leaf' || p.mat === 'pine') && leaves < 3 && Math.random() < 0.2) {
          leaves++;
          take('wind', 0.3, p.pos);
          game.particles.leaves(p.pos, p.color, 6, v3().subVectors(group.position, p.pos).multiplyScalar(1.1), 0.5);
          pieces.destroy(p);
        }
      }
      let rubble = 0;
      eachLoose(game, c, reach, (o) => {
        if (rubble >= 3 || !o.mat || o.volume > 1 || Math.random() > 0.25) return;
        rubble++;
        take('stone', 0.35, o.pos);
        pieces.destroy(o);
      });
      for (const e of game.spells.effects) {
        if (e === effect) continue;
        if (e.projectiles) {
          for (const shot of e.projectiles) {
            if (shot.pos.distanceTo(c) > reach) continue;
            const element = e.kind === 'meteor' ? 'stone' : e.kind === 'fire' ? 'fire' : 'force';
            take(element === 'force' ? 'stone' : element, 9, shot.pos);
            if (element === 'stone') take('fire', 6, shot.pos);
            e.consume(shot);
          }
          continue;
        }
        const at = e.anchor || e.center || e.pos;
        if (!at || at.distanceTo(c) > reach + 6) continue;
        const kind = { void: 'void', frost: 'frost', shock: 'shock', nova: 'fire', rift: 'void', prison: 'void', warp: 'void', serpent: 'stone', crystal: 'stone', wind: e.element, afterglow: 'fire' }[e.kind];
        if (kind) take(kind, 1.2, at);
      }
    };

    const ranked = () => Object.keys(gain).sort((a, b) => gain[b] - gain[a]);

    // what each element does where it lands
    const impact = (at, elements, radius, scale = 1) => {
      const main = elements[0] || 'force';
      detonate(game, at.clone(), { radius: radius * S, power: power * scale, color: ELEMENT[main], crater: 0.7, shake: 0.2 + stage * 0.1, sound: radius > 6 ? 'bigboom' : 'explosion', wave: radius > 6, fire: elements.includes('fire') ? 0.7 : 0, frost: elements.includes('frost') ? 0.85 : 0, element: elements.includes('fire') ? 'fire' : elements.includes('shock') ? 'shock' : main });
      for (const el of elements) imprint(game, at.clone(), radius * 0.9 * S, el, power * scale);
      if (elements.includes('fire') && elements.includes('water')) {
        game.spells.interactions.steamCloud(at, radius * 1.6);
        game.pieces.explode(at, radius * 1.4 * S, power * 0.5, { up: 1.6, maxBreak: 20 });
      }
      if (elements.includes('frost') && elements.includes('shock')) {
        timers.push({ at: t + 0.35, run: () => game.pieces.explode(at, radius * 1.3 * S, power * 1.4, { maxBreak: 120 }) });
      }
      if (elements.includes('fire') && elements.includes('wind')) {
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * TAU;
          timers.push({ at: t + 0.15 + i * 0.08, run: () => imprint(game, v3(at.x + Math.cos(a) * radius, at.y + 1, at.z + Math.sin(a) * radius), 3, 'fire') });
        }
      }
      if (elements.includes('void')) game.fx.shockwave(at, radius * 2.6, { strength: -1, duration: 0.6, color: ELEMENT.void });
      game.particles.stars(at, ELEMENT[elements[1] || main], 24, radius, 0.5);
    };

    const launch = (from, to, elements, radius, scale, big = 0.45) => {
      const orb = mesh(game.scene, SPHERE_LOW, plasmaMaterial(0xffffff, ELEMENT[elements[0]] || ELEMENT.force, ELEMENT[elements[1] || elements[0]] || ELEMENT.void, { wobble: 0.4, freq: 3 }), 14);
      orb.position.copy(from);
      orb.scale.setScalar(big * S);
      const dir = to.clone().sub(from);
      shots.push({ pos: orb.position, vel: dir.normalize().multiplyScalar(34), size: big * S, t: 0, orb, elements, radius, scale });
      game.audio.play('whoosh', { pos: from, volume: 0.8, rate: 1.2, throttle: 0.05 });
    };

    const aimPoint = () => {
      const aim = game.spells.aim();
      if (aim.point.distanceTo(group.position) < 4) return v3(group.position.x, groundAt(game, group.position.x, group.position.z), group.position.z);
      return aim.point;
    };

    const release = () => {
      // at full charge the chimera is filled out, so the sky always has something of each kind
      if (stage >= 4) for (const el of ['fire', 'frost', 'shock', 'stone']) if (Object.keys(gain).length < 4 && !gain[el]) take(el, 0.1);
      released = t;
      const list = ranked();
      if (!list.length) list.push('force');
      const at = aimPoint();
      game.audio.play('mimic', { pos: center, volume: 1, rate: 0.55, reverb: 0.6 });
      game.fx.flash(ELEMENT[list[0]], 0.25 + stage * 0.07, 5);
      if (list.length > 1 && stage >= 1) game.spells.interactions.note(comboName(list[0], list[1]));
      else if (list[0] !== 'force') game.spells.interactions.note(`${ELEMENT_NAME[list[0]]} lance`);
      else game.spells.interactions.note('Arcane lance');
      if (stage <= 1) {
        launch(group.position, at, list.slice(0, stage + 1), 4 + stage * 1.6, 1, 0.55 + stage * 0.25);
        end = t + 2.2;
      } else if (stage === 2) {
        const seeds = targetsNear(game, at, 13, 5, 5).map((p) => p.pos.clone());
        const mimicked = list.slice(0, 4);
        while (mimicked.length < 3) mimicked.push('force');
        mimicked.forEach((el, i) => timers.push({
          at: t + 0.15 + i * 0.2,
          run: () => launch(satellites.find((s) => s.element === el)?.orb.position || group.position, seeds[i] || at.clone().add(v3(rand(-7, 7), 0, rand(-7, 7))), [el], 3.6, 0.8, 0.45),
        }));
        timers.push({ at: t + 0.35 + mimicked.length * 0.2, run: () => launch(group.position, at, list.slice(0, 2), 6.5, 1, 1) });
        end = t + 3.4;
      } else if (stage === 3) {
        const mimicked = list.slice(0, 4);
        while (mimicked.length < 3) mimicked.push(mimicked.length % 2 ? 'force' : list[0]);
        mimicked.forEach((el, i) => {
          const material = energyMaterial(ELEMENT[el], ELEMENT[el], { speed: 9, scale: 0.8, rim: 0.7, side: THREE.DoubleSide });
          const beam = mesh(game.scene, BEAM, material, 16);
          beams.push({ element: el, beam, material, a: (i / mimicked.length) * TAU, end: v3() });
        });
        game.audio.play('beam', { pos: center, volume: 1, rate: 0.9 });
        timers.push({ at: t + 2.7, run: () => impact(v3(group.position.x, groundAt(game, group.position.x, group.position.z) + 1, group.position.z), list.slice(0, 3), 7.5, 1) });
        end = t + 2.9;
      } else {
        game.circles.spawn(center.clone().setY(center.y + 19), UP, { color: 0xff5fa8, points: 6, art: 'mimic', radius: 14 * S, duration: 5.4, spin: 1.4, intensity: 2.2, fadeIn: 0.8 });
        game.circles.spawn(center.clone().setY(center.y + 23), UP, { color: 0x7dffe0, points: 8, radius: 9 * S, duration: 5.4, spin: -2, intensity: 1.8, fadeIn: 1 });
        game.audio.play('riser', { volume: 0.7, rate: 1.6 });
        timers.push({
          at: t + 4.2,
          run: () => {
            const heart = center.clone().setY(groundAt(game, center.x, center.z) + 2);
            for (const s of satellites) zap(game, group.position, heart, ELEMENT[s.element], 0.4, 0.5);
            impact(heart, ranked().slice(0, 4), 12, 1.15);
            game.fx.flash(0xffe0f0, 0.7, 3);
            game.fx.impact(0.22, 0x80105a);
            game.fx.godRays(heart, 0.8, 0.7);
            for (const s of satellites) s.orb.visible = false;
            group.visible = false;
          },
        });
        end = t + 5;
      }
    };

    const effect = {
      kind: 'mimic',
      anchor: center,
      span: reach,
      react(next) { take(next === 'light' ? 'shock' : next, 4); },
      update(dt) {
        t += dt;
        const drinking = t < DRINK[stage];
        if (t < 0.35) group.position.lerpVectors(origin, center, ease.out(t / 0.35));
        else if (stage >= 4 && released >= 0) group.position.lerp(tmp.copy(center).setY(center.y + 17), 1 - Math.exp(-2.6 * dt));
        else group.position.copy(center).y += Math.sin(t * 2.4) * 0.25;
        drinkClock -= dt;
        if (drinking && t > 0.3 && drinkClock <= 0) {
          drinkClock = 0.2;
          drink();
        }
        if (!drinking && released < 0) release();

        const grown = baseR * (1 + Math.min(1.1, Object.values(gain).reduce((a, b) => a + b, 0) * 0.025));
        const fading = released >= 0 && stage < 3 ? clamp(1 - (t - released) * 2.4, 0, 1) : clamp((end - t) / 0.3, 0, 1);
        const pulse = 1 + Math.sin(t * 11) * 0.06;
        core.scale.setScalar(Math.max(0.001, grown * pulse * fading));
        shell.scale.setScalar(Math.max(0.001, grown * 1.5 * (2 - pulse) * fading));
        const top = ranked();
        if (top[0]) {
          core.material.uniforms.uMid.value.set(ELEMENT[top[0]]).multiplyScalar(2);
          core.material.uniforms.uEdge.value.set(ELEMENT[top[1] || top[0]]).multiplyScalar(1.3);
        }
        light.set(group.position, fading, 26);
        satellites.forEach((s, i) => {
          s.a += dt * (2.4 + i * 0.3);
          const r = grown * (2.1 + (i % 3) * 0.35) * (stage >= 4 && released >= 0 ? 3.4 : 1);
          s.orb.position.set(group.position.x + Math.cos(s.a) * r, group.position.y + Math.sin(s.a * 1.7 + i) * r * 0.45, group.position.z + Math.sin(s.a) * r);
          s.orb.scale.setScalar(Math.max(0.001, (0.17 + Math.min(0.2, gain[s.element] * 0.015)) * (1 + stage * 0.12) * (released >= 0 && stage < 3 ? fading : 1)));
          if (Math.random() < dt * 20) game.particles.emit(P.spark, s.orb.position, v3(0, 0, 0), { life: 0.3, size: 0.14, color: ELEMENT[s.element], intensity: 3 });
        });

        for (const b of beams) {
          if (t > end - 0.2) { b.beam.visible = false; continue; }
          const k = t - released;
          b.a += dt * (0.7 + k * 0.9);
          const tilt = -0.5 + Math.sin(k * 3.4 + b.a) * 0.28;
          const dir = v3(Math.cos(b.a) * Math.cos(tilt), Math.sin(tilt), Math.sin(b.a) * Math.cos(tilt));
          const hit = game.physics.raycast(tmp.copy(group.position).addScaledVector(dir, 1.5), dir, 34);
          b.end.copy(hit ? hit.point : tmp.copy(group.position).addScaledVector(dir, 35));
          const len = b.end.distanceTo(group.position);
          const w = (0.42 + Math.sin(t * 40) * 0.08) * S * clamp(k / 0.2, 0, 1);
          b.beam.position.copy(group.position);
          b.beam.quaternion.setFromUnitVectors(UP, dir);
          b.beam.scale.set(w, len, w);
        }
        if (beams.length && t < end - 0.25) {
          beamClock -= dt;
          if (beamClock <= 0) {
            beamClock = 0.09;
            beams.forEach((b, i) => {
              const dir = tmp.subVectors(b.end, group.position).normalize().clone();
              game.pieces.damageSegment(group.position.clone().addScaledVector(dir, 2), b.end, 1.1 * S, 42 * power, 9, 12);
              game.particles.sparks(b.end, ELEMENT[b.element], 5, 9, 0.12);
              if (b.element !== 'force' && Math.random() < 0.28) imprint(game, b.end.clone(), 2.4, b.element, power * 0.6);
              if (i === 0 && Math.random() < 0.4) game.terrain.crater(b.end.x, b.end.z, 1.5, 0.3, { scorch: 0.7, heat: b.element === 'fire' });
            });
          }
        }

        if (stage >= 4 && released >= 0 && t > released + 0.7 && t < released + 4) {
          stormClock -= dt;
          if (stormClock <= 0) {
            stormClock = 0.13;
            const el = top[stormN++ % Math.max(1, Math.min(5, top.length))] || 'force';
            const a = rand(0, TAU), d = Math.sqrt(Math.random()) * 13 * S;
            const to = v3(center.x + Math.cos(a) * d, 0, center.z + Math.sin(a) * d);
            to.y = groundAt(game, to.x, to.z);
            if (el === 'shock') {
              zap(game, group.position, to, 0xd8c0ff, 0.35, 0.3);
              impact(to.clone().setY(to.y + 0.5), ['shock'], 2.8, 0.6);
            } else launch(group.position, to, [el], 3, 0.65, 0.5);
          }
        }

        for (let i = shots.length - 1; i >= 0; i--) {
          const s = shots[i];
          s.t += dt;
          const speed = s.vel.length();
          const dir = tmp.copy(s.vel).divideScalar(speed || 1).clone();
          const hit = s.dead ? null : game.physics.raycast(s.pos, dir, speed * dt + s.size);
          s.pos.addScaledVector(s.vel, dt);
          s.orb.rotation.x += dt * 7;
          game.particles.emit(P.glow, s.pos, vel.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)), { life: 0.35, size: s.size * 1.5, end: 0.05, color: ELEMENT[s.elements[stormN % s.elements.length]] || ELEMENT.force, intensity: 2 });
          const low = s.pos.y < groundAt(game, s.pos.x, s.pos.z) + 0.3;
          if (s.dead || hit || low || s.t > 2.5) {
            if (!s.dead) impact(hit ? v3(hit.point.x, hit.point.y, hit.point.z) : s.pos.clone().setY(Math.max(s.pos.y, groundAt(game, s.pos.x, s.pos.z) + 0.3)), s.elements, s.radius, s.scale);
            remove(game.scene, s.orb);
            shots.splice(i, 1);
          }
        }
        for (let i = timers.length - 1; i >= 0; i--) if (t >= timers[i].at) timers.splice(i, 1)[0].run();
        return t < end || shots.length > 0 || timers.length > 0;
      },
      get projectiles() { return shots.filter((s) => !s.dead); },
      consume(s) { s.dead = true; },
      dispose() {
        game.scene.remove(group);
        remove(group, core, shell);
        for (const s of satellites) remove(game.scene, s.orb);
        for (const s of shots) remove(game.scene, s.orb);
        for (const b of beams) remove(game.scene, b.beam);
        light.release();
      },
    };
    return effect;
  },
};
