// Everything the world does while a spell is being drawn: elemental motes at the staff,
// magic circles that multiply with every stage, stirring grass, floating stones, a darkening sky.
import * as THREE from 'three';
import { MagicCircle } from './magicCircle.js';
import { P } from './particles.js';
import { Bolt } from '../spells/lightning.js';
import { THRESHOLDS } from '../spells/stages.js';
import { rand, randomDir, clamp, TAU, UP } from '../core/utils.js';

const tmp = new THREE.Vector3(), vel = new THREE.Vector3(), fwd = new THREE.Vector3(), at = new THREE.Vector3();

const OMEN = {
  fireball: 0xff7a3a, meteor: 0xff3a30, blackhole: 0x5a28c0, beam: 0x2868e0,
  lightning: 0x3a4ac0, icestorm: 0x50b8e0, tornado: 0x2a9a80, supernova: 0xd02a80,
};

export class ChargeFx {
  constructor(game) {
    this.game = game;
    this.circles = null;
    this.active = false;
    this.stones = [];
    this.stage = 0;
    this.column = null;
  }

  begin(spell) {
    this.end(false);
    this.spell = spell;
    this.active = true;
    this.stage = 0;
    this.time = 0;
    this.clock = 0;
    this.waveClock = 0;
    this.stoneClock = 0;
    const scene = this.game.scene;
    const make = (radius, spin, variant = 0, intensity = 1.6, art = undefined) => {
      const c = new MagicCircle(scene, { color: spell.color, points: spell.points, radius, intensity, spin, variant, art });
      c.set(0, 0);
      c.alpha = 0;
      return c;
    };
    this.circles = {
      feet: make(1.9, -1.1, 1, 1.4, spell.art),
      under: make(3.2, 0.55, 0, 1.1),
      stack: [make(0.32, 2.2, 0, 1.5), make(0.55, -1.7, 1, 1.3), make(0.9, 1.2, 0, 1.1)],
      target: make(1, 0.6, 0, 1.2, spell.art),
      sky: make(1, -0.45, 1, 1.5, spell.art),
      orbit: [make(1.4, 2.5, 1, 1.8), make(1.4, -2.5, 0, 1.8), make(1.4, 2, 1, 1.8)],
    };
  }

  all() {
    const c = this.circles;
    return c ? [c.feet, c.under, ...c.stack, c.target, c.sky, ...c.orbit] : [];
  }

  // a burst each time a new stage is reached
  stageUp(stage) {
    this.stage = stage;
    const g = this.game;
    const spell = this.spell;
    const vm = g.viewmodel;
    g.third.staffFx.sparks(vm.crystalPos, spell.color2, 10 + stage * 8, 0.35 + stage * 0.12, 0.006, -0.1, 3);
    vm.pulse = 1;
    g.audio.play('chime', { volume: 0.25 + stage * 0.12, rate: 0.7 + stage * 0.22, reverb: 0.35 });
    if (spell.voice) g.audio.play(spell.voice, { volume: 0.14 + stage * 0.09, rate: 0.75 + stage * 0.2, reverb: 0.4 });
    if (stage >= 2) g.audio.play('whoosh', { volume: 0.2 + stage * 0.08, rate: 1.5 - stage * 0.2 });
    const p = g.player.position;
    const ground = g.terrain.height(p.x, p.z);
    if (p.y - ground < 4) {
      if (g.third.view) {
        // a ring of light instead of dust, which would hide the mage's stance
        const n = 14 + stage * 8;
        for (let i = 0; i < n; i++) {
          const a = (i / n) * TAU, r = 0.8 + stage * 0.2;
          g.particles.emit(P.glow, tmp.set(p.x + Math.cos(a) * r, ground + 0.08, p.z + Math.sin(a) * r), vel.set(Math.cos(a) * (1.5 + stage), rand(0.3, 1.6), Math.sin(a) * (1.5 + stage)), { life: rand(0.35, 0.8), size: rand(0.06, 0.13), end: 0.01, color: spell.color2, intensity: 2.4, drag: 2.2 });
        }
      } else g.particles.groundRing(tmp.set(p.x, ground, p.z), 1.2 + stage * 0.9, 0xd8c8e0, 8 + stage * 6, (x, z) => g.terrain.height(x, z));
      g.vegetation.wave(p, 4 + stage * 4, 0.3 + stage * 0.22);
    }
    if (stage === 4) {
      g.fx.flash(spell.color2, 0.28, 3);
      g.audio.play('riser', { volume: 0.55, rate: 2.4 });
      this.drone = g.audio.play('drone', { loop: true, volume: 0.6, rate: 1.1, reverb: 0.3 });
    }
  }

  // `target` is the landing point, `reach` its radius
  update(realDt, dt, time, target, reach) {
    if (!this.active) return;
    this.time = time;
    this.clock += realDt;
    const g = this.game;
    const spell = this.spell;
    const stage = this.stage;
    const vm = g.viewmodel;
    const show = clamp((time - 0.12) / 0.2, 0, 1);
    const p = g.player.position;
    const ground = g.terrain.height(p.x, p.z);
    const grounded = p.y - ground < 3.5;

    this.staffMotes(realDt, show);

    // circles escalate stage by stage
    const c = this.circles;
    const k = (from) => clamp((time - from) / 0.35, 0, 1);
    const set = (circle, wanted, scale = 1, spinBoost = 1) => {
      circle.alpha += (wanted - circle.alpha) * Math.min(1, realDt * 10);
      circle.set(realDt * spinBoost, circle.alpha, clamp(circle.alpha * 2, 0, 1), scale);
    };
    const boost = 1 + stage * 0.7;
    // in the air the circles sit lower and fainter, so they never wash out the view below
    const feetY = grounded ? Math.max(p.y, ground) + 0.07 : p.y - 2.2;
    const faint = grounded ? 1 : 0.4;
    c.feet.orient(tmp.set(p.x, feetY, p.z), UP);
    set(c.feet, faint * show * (stage >= 2 ? 0.75 : stage >= 1 ? 0.45 : 0), 0.7 + stage * 0.17, boost);
    c.under.orient(tmp.set(p.x, feetY - 0.02, p.z), UP);
    set(c.under, stage >= 3 ? 0.48 * faint : 0, 0.9 + (stage - 3) * 0.35, boost);

    // circles stacked down the line of aim: small and faint enough to see through
    g.player.forward(fwd);
    const third = g.third.view;
    const cam = third ? g.third.crystalWorld : g.camera.position;
    const wantStack = [stage >= 2 ? 0.42 : 0, stage >= 3 ? 0.34 : 0, stage >= 4 ? 0.26 : 0];
    c.stack.forEach((circle, i) => {
      const dist = third ? 0.85 + i * 1.5 : 2.6 + i * 1.7;
      at.copy(cam).addScaledVector(fwd, dist);
      if (!third) at.y -= 0.12;
      circle.orient(at, tmp.copy(fwd).negate());
      set(circle, wantStack[i] * k(THRESHOLDS[2 + i]), 1, boost);
    });

    // the destination
    const gy = Math.max(g.terrain.height(target.x, target.z), g.terrain.waterLevel);
    c.target.orient(tmp.set(target.x, gy + 0.22, target.z), UP);
    set(c.target, stage >= 3 ? 0.55 : 0, reach * 0.62, 0.6 + stage * 0.25);
    c.sky.orient(tmp.set(target.x, gy + 14 + reach * 0.8, target.z), at.set(0, -1, 0));
    set(c.sky, stage >= 4 ? 0.85 : 0, reach * 0.95, 1.4);
    c.orbit.forEach((circle, i) => {
      const a = this.clock * 1.5 + (i / 3) * TAU;
      at.set(target.x + Math.cos(a) * reach * 0.9, gy + 3 + Math.sin(this.clock * 2 + i * 2) * 1.2, target.z + Math.sin(a) * reach * 0.9);
      circle.orient(at, tmp.set(target.x - at.x, 2, target.z - at.z).normalize());
      set(circle, stage >= 4 ? 0.8 : 0, 1 + reach * 0.07, 1.6);
    });

    if (stage >= 4) {
      // light pours down on the target
      for (let i = 0; i < 3; i++) {
        const a = rand(0, TAU), r = rand(0, reach * 0.5);
        tmp.set(target.x + Math.cos(a) * r, gy + rand(0, 1), target.z + Math.sin(a) * r);
        g.particles.emit(P.spark, tmp, vel.set(0, rand(9, 22), 0), { life: rand(0.6, 1.2), size: rand(0.15, 0.4), color: i ? spell.color : spell.color2, intensity: 2.6 });
      }
      this.omen(0.85);
    } else if (stage >= 2) this.omen(stage === 3 ? 0.45 : 0.18);

    // stirring grass, drifting motes, loose stones
    this.waveClock -= realDt;
    if (stage >= 1 && this.waveClock <= 0 && grounded) {
      this.waveClock = 0.75 - stage * 0.12;
      g.vegetation.wave(p, 3 + stage * 3.2, 0.18 + stage * 0.13);
    }
    if (stage >= 1) {
      for (let i = 0; i < stage; i++) {
        if (Math.random() > realDt * 14) continue;
        const a = rand(0, TAU), r = rand(1.2, 2.5 + stage * 1.2);
        tmp.set(p.x + Math.cos(a) * r, 0, p.z + Math.sin(a) * r);
        tmp.y = g.terrain.height(tmp.x, tmp.z) + 0.1;
        if (grounded) g.particles.emit(P.glow, tmp, vel.set(-Math.cos(a) * 0.5, rand(1, 2.8), -Math.sin(a) * 0.5), { life: rand(0.6, 1.2), size: rand(0.06, 0.14), end: 0.01, color: spell.color2, intensity: 2.4 });
        if (stage >= 2 && grounded && Math.random() < 0.6) g.particles.emit(P.chip, tmp, vel.set(0, rand(0.5, 1.4), 0), { life: rand(0.9, 1.6), size: rand(0.05, 0.11), color: 0x8a6a64, drag: 0.4, gravity: 0.2 });
      }
    }
    if (stage >= 2) {
      // the target stirs too
      if (Math.random() < realDt * 9 * stage) {
        const a = rand(0, TAU), r = Math.sqrt(Math.random()) * reach;
        tmp.set(target.x + Math.cos(a) * r, 0, target.z + Math.sin(a) * r);
        tmp.y = g.terrain.height(tmp.x, tmp.z) + 0.15;
        g.particles.emit(P.smoke, tmp, vel.set(0, rand(0.4, 1.6), 0), { life: rand(0.8, 1.6), size: 0.4, end: 1.3, color: 0xc8b4c8, alpha: 0.45, drag: 0.8 });
        g.particles.emit(P.chip, tmp, vel.set(0, rand(1, 4), 0), { life: rand(0.8, 1.4), size: rand(0.1, 0.2), color: 0x7a5a58, gravity: -3 });
      }
    }
    if (stage >= 3) this.levitate(realDt, target, reach);
    if (stage >= 1) this.elements(realDt, target, reach);
    g.fx.shake(realDt * stage * stage * 0.028);
    if (this.drone) this.drone.setVolume(0.6);
  }

  // the world answers in kind: embers, frost, static, whirling leaves, lifting motes
  elements(dt, target, reach) {
    const g = this.game;
    const id = this.spell.id;
    const stage = this.stage;
    const p = g.player.position;
    const spot = (out, centre, radius, lift) => {
      const a = rand(0, TAU), r = Math.sqrt(Math.random()) * radius;
      out.set(centre.x + Math.cos(a) * r, 0, centre.z + Math.sin(a) * r);
      out.y = Math.max(g.terrain.height(out.x, out.z), g.terrain.waterLevel) + lift;
      return out;
    };
    let n = dt * stage * 16 + Math.random();
    for (; n >= 1; n--) {
      const near = Math.random() < 0.4;
      const centre = near ? p : target;
      const radius = near ? 3 + stage : reach;
      spot(tmp, centre, radius, 0.1);
      if (id === 'fireball' || id === 'meteor' || id === 'supernova') {
        g.particles.emit(P.spark, tmp, vel.set(rand(-0.6, 0.6), rand(1.5, 4.5), rand(-0.6, 0.6)), { life: rand(0.7, 1.6), size: rand(0.04, 0.09), color: id === 'supernova' ? 0xff70b0 : 0xff8a30, intensity: 3, drag: 0.4 });
      } else if (id === 'icestorm') {
        tmp.y += rand(1, 6);
        g.particles.emit(P.snow, tmp, vel.set(rand(-1.5, 1.5), -rand(0.6, 1.6), rand(-1.5, 1.5)), { life: rand(1, 2.2), size: rand(0.06, 0.18), color: 0xe4f6ff, intensity: 1.6, additive: true });
        if (Math.random() < 0.2) g.particles.emit(P.smoke, tmp.setY(tmp.y - 5), vel.set(0, 0.2, 0), { life: 1.4, size: 0.5, end: 2, color: 0xd8f0ff, alpha: 0.4, drag: 1 });
      } else if (id === 'tornado') {
        const dx = tmp.x - centre.x, dz = tmp.z - centre.z, d = Math.hypot(dx, dz) || 1;
        g.particles.emit(P.leaf, tmp, vel.set((-dz / d) * 6, rand(0.8, 3), (dx / d) * 6), { life: rand(0.8, 1.8), size: rand(0.1, 0.22), color: Math.random() < 0.7 ? 0x8fd06a : 0xffb8d4, drag: 0.6, gravity: -0.5 });
      } else if (id === 'blackhole') {
        g.particles.emit(P.implode, tmp, at.set(target.x, target.y + 4 + reach * 0.3, target.z), { life: rand(0.8, 1.4), size: rand(0.08, 0.16), color: 0xa060ff, intensity: 3 });
      } else {
        g.particles.emit(P.glow, tmp, vel.set(0, rand(1, 3), 0), { life: rand(0.5, 1.1), size: rand(0.07, 0.15), end: 0.01, color: this.spell.color2, intensity: 2.6 });
      }
    }
    if (id === 'lightning' && Math.random() < dt * stage * 4) {
      const centre = Math.random() < 0.35 ? p : target;
      const from = spot(new THREE.Vector3(), centre, centre === p ? 5 : reach, 0.05);
      if (from.distanceTo(g.camera.position) > 3) {
        g.spells.interactions.bolts.push(new Bolt(g, from, from.clone().add(at.set(rand(-1, 1), rand(1, 2.5), rand(-1, 1))), { width: 0.035, branches: 2, life: 0.14 }));
      }
    }
    this.spell.preview?.(g, dt, target, reach, stage);
    this.ringClock = (this.ringClock || 0) - dt;
    if (stage >= 2 && this.ringClock <= 0) {
      this.ringClock = 1.1 - stage * 0.13;
      g.vegetation.wave(target, reach * 1.4 + 4, 0.2 + stage * 0.12);
    }
  }

  omen(amount) {
    const sky = this.game.sky;
    sky.omenColor(OMEN[this.spell.id] ?? this.spell.omen);
    sky.omenTarget = Math.max(sky.omenTarget, amount);
    sky.stormTarget = Math.max(sky.stormTarget, amount * 0.7);
  }

  // elemental particles gathering around the staff crystal (view space)
  staffMotes(dt, show) {
    const vm = this.game.viewmodel;
    const spell = this.spell;
    const cp = vm.crystalPos;
    const V = this.game.third.staffFx;
    const stage = this.stage;
    const n = dt * (24 + stage * 26) * show + Math.random();
    for (let i = 1; i < n; i++) {
      const a = rand(0, TAU), r = rand(0.07, 0.12 + stage * 0.025);
      tmp.set(cp.x + Math.cos(a) * r, cp.y + rand(-0.08, 0.08), cp.z + Math.sin(a) * r * 0.6);
      const size = rand(0.006, 0.012) * (1 + stage * 0.12);
      if (spell.motes) {
        spell.motes(V, tmp, cp, a, size, vel, i);
        continue;
      }
      switch (spell.id) {
        case 'fireball':
          V.emit(P.flame, tmp.lerp(cp, 0.45), vel.set(rand(-0.04, 0.04), rand(0.08, 0.24), 0), { life: rand(0.2, 0.45), size: size * 3.2, end: 0.004, color: 0xff6a18, intensity: 1.8, alpha: 0.75 });
          break;
        case 'meteor':
          tmp.y += 0.16;
          V.emit(P.spark, tmp, vel.copy(cp).sub(tmp).multiplyScalar(2.6), { life: 0.34, size, color: Math.random() < 0.5 ? 0xff7030 : 0xffc060, intensity: 3 });
          break;
        case 'blackhole':
          V.emit(P.implode, tmp, cp, { life: rand(0.35, 0.65), size: size * 1.2, color: Math.random() < 0.5 ? 0x8a50ff : 0xff80e0, intensity: 3 });
          break;
        case 'beam':
          vel.copy(cp).sub(tmp).multiplyScalar(3.4);
          V.emit(P.spark, tmp, vel, { life: 0.27, size: size * 0.8, color: Math.random() < 0.6 ? 0x60c0ff : 0xe0f4ff, intensity: 3.2 });
          break;
        case 'lightning':
          V.emit(P.spark, tmp.lerp(cp, 0.4), vel.set(rand(-1, 1), rand(-1, 1), rand(-0.4, 0.4)).multiplyScalar(0.5), { life: rand(0.05, 0.14), size: size * 1.1, color: Math.random() < 0.7 ? 0xb8c8ff : 0xfff2a0, intensity: 3.6 });
          break;
        case 'icestorm':
          V.emit(P.snow, tmp, vel.set(-Math.sin(a) * 0.22, rand(-0.03, 0.05), Math.cos(a) * 0.12), { life: rand(0.35, 0.8), size: size * 1.3, color: 0xe0f6ff, intensity: 1.8, additive: true });
          break;
        case 'tornado':
          V.emit(i % 3 ? P.glow : P.leaf, tmp, vel.set(-Math.sin(a) * 0.42, rand(0.04, 0.14), Math.cos(a) * 0.24), { life: rand(0.25, 0.55), size: size * 1.2, end: 0.003, color: i % 3 ? 0x60ffc0 : 0x8fd06a, intensity: i % 3 ? 2 : 1 });
          break;
        default:
          if (i % 2) V.emit(P.implode, tmp, cp, { life: rand(0.3, 0.6), size, color: Math.random() < 0.5 ? 0xff60b0 : 0xffe080, intensity: 3 });
          else V.emit(P.star, tmp, vel.set(0, 0.04, 0), { life: rand(0.25, 0.55), size: size * 2, color: 0xfff0c0, intensity: 2.6 });
      }
    }
  }

  // pebbles tear free of the ground around the target and hang in the air
  levitate(dt, target, reach) {
    const g = this.game;
    const pieces = g.pieces;
    this.stoneClock -= dt;
    if (this.stoneClock <= 0 && this.stones.length < 8 + this.stage * 6 && pieces.activeCount < pieces.maxBodies - 120 && pieces.fragments < pieces.maxDebris) {
      this.stoneClock = 0.09;
      const a = rand(0, TAU), r = Math.sqrt(Math.random()) * reach * 0.9;
      const x = target.x + Math.cos(a) * r, z = target.z + Math.sin(a) * r;
      const y = g.terrain.height(x, z);
      if (y > g.terrain.waterLevel) {
        const s = rand(0.14, 0.38);
        const color = new THREE.Color(Math.random() < 0.4 ? 0x77687f : 0x7a5038).multiplyScalar(rand(0.85, 1.15));
        const p = pieces.create('stone', 'chunk', new THREE.Vector3(x, y + 0.35, z), null, new THREE.Vector3(s, s * rand(0.6, 1), s * rand(0.8, 1.2)), color);
        p.gen = 2;
        p.fragment = true;
        pieces.fragments++;
        pieces.makeBody(p, vel.set(0, rand(0.9, 2), 0), tmp.set(rand(-1.5, 1.5), rand(-1.5, 1.5), rand(-1.5, 1.5)));
        p.body.setGravityScale(0, true);
        p.held = 0.3;
        this.stones.push(p);
      }
    }
    for (const p of this.stones) {
      if (p.state !== 3) continue;
      p.held = 0.3;
      p.body.setGravityScale(0, true);
      const v = p.body.linvel();
      const lift = g.terrain.height(p.pos.x, p.pos.z) + 1.4 + p.seed * (2 + this.stage);
      p.body.setLinvel({ x: v.x * 0.95, y: clamp((lift - p.pos.y) * 1.2, -1, 2), z: v.z * 0.95 }, true);
    }
  }

  // `released`: the spell is on its way (rather than cancelled)
  end(released) {
    if (!this.active) return;
    this.active = false;
    for (const circle of this.all()) circle.dispose();
    if (!released) {
      // a fizzle where the circles were
      const vm = this.game.viewmodel;
      this.game.third.staffFx.sparks(vm.crystalPos, 0xc8c0e0, 14, 0.25, 0.005, -0.8, 1.6);
    }
    this.circles = null;
    for (const p of this.stones) {
      if (p.state !== 3) continue;
      p.held = 0;
      p.body.setGravityScale(1, true);
    }
    this.stones.length = 0;
    this.drone?.stop(0.25);
    this.drone = null;
    this.stage = 0;
  }
}
