// Spell selection, hold-to-charge casting and the lifetime of active spell effects.
// Left button: hold to gather, release to cast. Right button: let the magic go.
import * as THREE from 'three';
import fireball from './fireball.js';
import meteor from './meteor.js';
import blackhole from './blackhole.js';
import beam from './beam.js';
import lightning from './lightning.js';
import icestorm from './icestorm.js';
import tornado from './tornado.js';
import supernova from './supernova.js';
import rift from './rift.js';
import chains from './chains.js';
import crystal from './crystal.js';
import blades from './blades.js';
import prison from './prison.js';
import serpent from './serpent.js';
import portal from './portal.js';
import rewind from './rewind.js';
import mimic from './mimic.js';
import collapse from './collapse.js';
import { Interactions } from './interactions.js';
import { STAGES, POWER, RADIUS, THRESHOLDS, stageAt, progressAt } from './stages.js';
import { Targeter } from '../fx/targeter.js';
import { ChargeFx } from '../fx/chargeFx.js';
import { clamp } from '../core/utils.js';

export const SPELLS = [fireball, meteor, blackhole, beam, lightning, icestorm, tornado, supernova, rift, chains, crystal, blades, prison, serpent, portal, rewind, mimic, collapse];
// Tab turns between two grimoires: eight spells, then ten, each on the number keys
export const PAGES = [[0, 8], [8, 10]];
export const pageOf = (i) => (i < PAGES[1][0] ? 0 : 1);
// how many of each may be alive at once
const LIMIT = { fireball: 14, meteor: 3, blackhole: 3, beam: 2, lightning: 6, icestorm: 3, tornado: 3, supernova: 2, rift: 3, chains: 2, crystal: 3, blades: 3, prison: 2, serpent: 2, portal: 1, rewind: 2, mimic: 2, collapse: 2 };

export class SpellSystem {
  constructor(game) {
    this.game = game;
    this.index = 0;
    this.effects = [];
    this.charging = false;
    this.charge = 0; // 0..1 across the four stage-ups
    this.stage = 0;
    this.time = 0;
    this.queued = 0;
    this.targeter = new Targeter(game, game.scene);
    this.chargeFx = new ChargeFx(game);
    this.interactions = new Interactions(game);
    this.chargeSound = null;
    this.target = new THREE.Vector3();
    this.reach = 3;
    this.selected = false;
    this.kept = [0, PAGES[1][0]];
  }

  get spell() { return SPELLS[this.index]; }
  get stageName() { return STAGES[this.stage]; }

  select(i) {
    i = (i + SPELLS.length) % SPELLS.length;
    if (i === this.index && this.selected) return;
    this.selected = true;
    this.cancelCharge();
    this.index = i;
    this.kept[pageOf(i)] = i;
    const s = this.spell;
    this.game.viewmodel.setSpell(s);
    this.targeter.setColor(s.color);
    this.game.hud?.select(i);
    this.game.audio.play('chime', { volume: 0.28, rate: 0.8 + i * 0.07, reverb: 0.3 });
  }

  // what the crosshair is looking at
  aim(max = 200) {
    const dir = this.game.player.forward();
    // along the crosshair, starting level with the caster
    const from = this.game.third.aimOrigin(dir, new THREE.Vector3());
    const hit = this.game.physics.raycast(from, dir, max);
    if (hit) {
      return { point: new THREE.Vector3().copy(hit.point), normal: new THREE.Vector3().copy(hit.normal), dir, distance: hit.distance, hit: true };
    }
    // open sky: aim at a point ahead
    const p = from.addScaledVector(dir, 70);
    return { point: p, normal: new THREE.Vector3(0, 1, 0), dir, distance: 70, hit: false };
  }

  // where the selected spell would land, and how far it would reach
  locate(spell, aim, stage) {
    const g = this.game;
    const size = g.settings.radius;
    const radius = Math.min(size * RADIUS[stage], 3.6);
    const point = spell.locate ? spell.locate(g, aim, stage, size) : aim.point.clone();
    if (!spell.locate && !aim.hit) point.y = g.terrain.height(point.x, point.z);
    return { point, reach: spell.area(stage, size, radius), radius, size };
  }

  beginCharge() {
    this.charging = true;
    this.time = 0;
    this.charge = 0;
    this.stage = 0;
    this.chargeSound = this.game.audio.play('charge', { loop: true, volume: 0.05, rate: 0.55 });
    this.chargeFx.begin(this.spell);
  }

  endCharge(released) {
    this.charging = false;
    this.charge = 0;
    this.chargeSound?.stop(0.1);
    this.chargeSound = null;
    this.chargeFx.end(released);
    this.game.player.charging = 0;
  }

  cancelCharge(audible = false) {
    this.queued = 0;
    if (!this.charging) return;
    this.endCharge(false);
    this.stage = 0;
    this.game.viewmodel.setCharge(null);
    if (audible) {
      this.game.audio.play('whoosh', { volume: 0.4, rate: 0.55 });
      this.game.hud.message('Charge released', 0.9);
    }
  }

  cast(stage = 0) {
    const spell = this.spell;
    const vm = this.game.viewmodel;
    if (vm.busy) return false;
    if (spell.voice) this.game.audio.play(spell.voice, { volume: 0.32, rate: 1.3 - stage * 0.1, reverb: 0.3 });
    else if (spell.id === 'supernova' && stage === 0) this.game.audio.play('riser', { volume: 0.4, rate: 2.6 });
    else if (spell.id !== 'fireball') this.game.audio.play('chime', { volume: 0.3, rate: 0.6 + this.index * 0.08 });
    vm.play(spell.id, () => this.release(spell, stage), { stage });
    return true;
  }

  release(spell, stage) {
    const g = this.game;
    const origin = g.viewmodel.worldOrigin(g.camera, new THREE.Vector3());
    const aim = this.aim();
    const dir = aim.point.clone().sub(origin).normalize();
    // very close targets would otherwise send projectiles sideways
    if (aim.distance < 3) dir.copy(aim.dir);
    const { point, radius, size } = this.locate(spell, aim, stage);
    const power = g.settings.power * POWER[stage];
    const effect = spell.cast(g, { origin, aim, dir, target: point, power, radius, size, stage, charge: stage / 4 });
    if (effect) this.add(spell.id, effect);
    g.player.fovKick = Math.min(11, g.player.fovKick + 1.5 + stage * 2);
    g.fx.shake(0.06 + stage * 0.1);
    g.third.staffFx.sparks(g.viewmodel.crystalPos, spell.color2, 20 + stage * 14, 0.55 + stage * 0.12, 0.007, -0.6, 3);
    if (stage >= 2) {
      g.fx.shockwave(origin, 5 + stage * 3, { strength: 0.25 + stage * 0.15, duration: 0.45, color: spell.color2, ground: false });
      g.audio.play('whoosh', { volume: 0.35 + stage * 0.15, rate: 0.9 - stage * 0.1, reverb: 0.4 });
    }
    if (stage >= 3) {
      g.fx.flash(spell.color2, 0.2 + (stage - 3) * 0.2, 5);
      g.fx.aberr = Math.max(g.fx.aberr, 0.02 + stage * 0.006);
      g.audio.play('explosion', { volume: 0.5, rate: 1.1 - (stage - 3) * 0.4 });
      // the recoil of something that large pushes the caster back
      g.player.push(aim.dir.clone().multiplyScalar(-(stage - 2) * 3.5).setY(0.5));
    }
    this.casts = (this.casts || 0) + 1;
  }

  add(id, effect) {
    effect.spellId = id;
    this.effects.push(effect);
    // bound the cost of spamming huge spells
    const same = this.effects.filter((e) => e.spellId === id);
    if (same.length > (LIMIT[id] || 8)) this.drop(same[0]);
    return effect;
  }

  drop(effect) {
    const i = this.effects.indexOf(effect);
    if (i < 0) return;
    this.effects.splice(i, 1);
    effect.dispose();
  }

  handleInput(input, realDt) {
    const g = this.game;
    if (input.interrupted) this.cancelCharge();
    if (input.hit('Tab')) this.select(this.kept[1 - pageOf(this.index)]);
    const [first, count] = PAGES[pageOf(this.index)];
    for (let i = 0; i < count; i++) {
      const digit = (i + 1) % 10;
      if (input.hit(`Digit${digit}`) || input.hit(`Numpad${digit}`)) this.select(first + i);
    }
    if (input.wheel) {
      // in third person the wheel zooms; hold the right button to turn spells with it
      if (g.third.active && !input.mouse[2]) g.third.wheel(input.wheel);
      else this.select(this.index + Math.sign(input.wheel));
    }

    if (input.clicked[2] && (this.charging || this.queued > 0)) {
      this.cancelCharge(true);
      return;
    }
    // a press made while the staff is still finishing a cast is remembered
    if (input.clicked[0] && !this.charging) this.queued = 0.5;
    if (this.queued > 0 && !this.charging) {
      if (!g.viewmodel.busy) {
        this.queued = 0;
        this.beginCharge();
      } else if (!input.mouse[0]) this.queued -= realDt;
    }
    if (!this.charging) return;

    this.time += realDt;
    const stage = stageAt(this.time);
    if (stage > this.stage) {
      this.stage = stage;
      this.chargeFx.stageUp(stage);
    }
    this.charge = progressAt(this.time);
    const k = clamp(this.time / THRESHOLDS[4], 0, 1);
    this.chargeSound?.setRate(0.55 + this.stage * 0.2 + k * 0.5);
    this.chargeSound?.setVolume(clamp((this.time - 0.1) * 0.8, 0, 0.2 + this.stage * 0.09));
    g.player.charging = k;
    g.viewmodel.setCharge(this.spell.id, this.time, this.stage);
    if (!input.mouse[0] || input.released[0]) {
      const released = this.stage;
      this.endCharge(true);
      g.viewmodel.setCharge(null);
      this.cast(released);
    }
  }

  // after the camera has moved: the target marker and everything around the charge
  updateMarkers(realDt, dt) {
    const show = this.charging && this.time > 0.12;
    if (this.charging) {
      const { point, reach } = this.locate(this.spell, this.aim(), this.stage);
      this.target.copy(point);
      this.reach = reach;
      this.chargeFx.update(realDt, dt, this.time, this.target, reach);
    }
    this.targeter.update(realDt, this.target, this.reach, this.stage, show);
  }

  update(dt) {
    this.interactions.update(dt);
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const e = this.effects[i];
      if (!e) continue;
      if (e.update(dt) === false) {
        const j = this.effects.indexOf(e);
        if (j >= 0) {
          this.effects.splice(j, 1);
          e.dispose();
        }
      }
    }
  }

  clear() {
    this.cancelCharge();
    this.stage = 0;
    for (const e of this.effects) e.dispose();
    this.effects.length = 0;
    this.interactions.clear();
    this.targeter.hide();
  }
}
