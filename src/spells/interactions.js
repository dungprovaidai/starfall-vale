// Spells that meet each other: vortices take on elements, the void drinks other magic,
// fire boils ice, lightning shatters it and runs through water, a supernova consumes the rest.
import { Bolt } from './lightning.js';
import { v3 } from './common.js';
import { P } from '../fx/particles.js';
import { rand, TAU, clamp } from '../core/utils.js';

const tmp = v3(), dir = v3();

export class Interactions {
  constructor(game) {
    this.game = game;
    this.bolts = [];
    this.pending = [];
    this.cool = {};
    this.time = 0;
    this.count = {};
  }

  // announce a combination, but not over and over
  note(name, key = name) {
    this.count[key] = (this.count[key] || 0) + 1;
    if (this.time - (this.cool[key] ?? -99) < 6) return;
    this.cool[key] = this.time;
    this.game.hud.message(name, 2);
    this.game.audio.play('chime', { volume: 0.5, rate: 1.35, reverb: 0.5 });
  }

  of(kind) {
    return this.game.spells.effects.filter((e) => e.kind === kind);
  }

  update(dt) {
    this.time += dt;
    for (let i = this.bolts.length - 1; i >= 0; i--) if (!this.bolts[i].update(dt)) this.bolts.splice(i, 1);
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const p = this.pending[i];
      p.t -= dt;
      if (p.t <= 0) {
        this.pending.splice(i, 1);
        p.run();
      }
    }
    const effects = this.game.spells.effects;
    if (!effects.length) return;
    this.sense(dt, effects);
    const holes = this.of('void').filter((h) => h.live);
    const winds = this.of('wind').filter((w) => w.live);

    // the void pulls in fireballs and meteors
    for (const hole of holes) {
      for (const e of effects) {
        if (!e.projectiles) continue;
        for (const shot of e.projectiles) {
          tmp.subVectors(hole.center, shot.pos);
          const d = tmp.length();
          if (d > hole.reach * 1.5) continue;
          if (d < hole.core * 1.7 + (shot.size || 0.4)) {
            e.consume(shot);
            hole.grow(Math.min(0.35, (shot.size || 0.4) * 0.16));
            this.game.particles.sparks(shot.pos, 0xffa060, 26, 9, 0.1, 0);
            this.game.audio.play('whoosh', { pos: shot.pos, volume: 0.7, rate: 0.5, throttle: 0.1 });
            this.note('Devoured by the void');
            continue;
          }
          tmp.divideScalar(d);
          const pull = clamp(1.6 - d / (hole.reach * 1.5), 0.2, 1.4);
          if (shot.vel) {
            const speed = shot.vel.length();
            shot.vel.addScaledVector(tmp, pull * 150 * dt).setLength(speed);
            shot.captured = d < hole.reach;
            shot.t = Math.min(shot.t, 2);
          } else {
            shot.dir.addScaledVector(tmp, pull * 4.5 * dt).normalize();
            shot.t = Math.min(shot.t, 2);
          }
        }
      }
      // a beam passing close bends into it
      for (const beam of this.of('beam')) {
        tmp.subVectors(hole.center, beam.origin);
        const along = tmp.dot(beam.dir);
        const off = Math.sqrt(Math.max(0, tmp.lengthSq() - along * along));
        const caught = along > 2 && along < Math.max(beam.length, 4) + hole.reach && off < hole.reach * (beam.bend ? 0.75 : 0.5);
        if (caught) {
          beam.bend = hole.center;
          beam.bentBy = hole;
          hole.grow(dt * 0.12);
          if (Math.random() < dt * 30) this.game.particles.sparks(hole.center, 0x80c8ff, 4, 12, 0.09, 0);
          this.note('The beam bends');
        } else if (beam.bentBy === hole) beam.bend = null;
      }
    }
    for (const beam of this.of('beam')) {
      if (beam.bentBy && !beam.bentBy.live) beam.bend = beam.bentBy = null;
    }

    for (const wind of winds) {
      for (const hole of holes) {
        const d = Math.hypot(wind.pos.x - hole.center.x, wind.pos.z - hole.center.z);
        if (d > hole.reach + wind.reach) continue;
        wind.drift(hole.center, dt, 6);
        if (wind.infuse('void')) this.note('Void vortex');
      }
      // meteors and fireballs crossing the funnel set it alight
      for (const e of effects) {
        if (e.kind !== 'fire' && e.kind !== 'meteor') continue;
        for (const shot of e.projectiles) {
          if (this.within(shot.pos, wind, 1.2) && wind.infuse('fire')) this.note('Fire vortex');
        }
      }
      for (const ice of this.of('frost')) {
        if (ice.live && Math.hypot(wind.pos.x - ice.center.x, wind.pos.z - ice.center.z) < ice.area + wind.reach && wind.infuse('frost')) this.note('Blizzard vortex');
      }
      // so will a grass fire in its path
      wind.grassCheck = (wind.grassCheck ?? 0) - dt;
      if (wind.grassCheck <= 0 && wind.element === 'wind') {
        wind.grassCheck = 0.4;
        if (this.game.fire.burningNear(wind.pos.x, wind.pos.z, wind.reach * 1.5) > 3 && wind.infuse('fire')) this.note('Fire vortex');
      }
      // burning wreckage carried aloft will do it too
      wind.burnCheck = (wind.burnCheck ?? 0) - dt;
      if (wind.burnCheck <= 0 && wind.element === 'wind') {
        wind.burnCheck = 0.4;
        let burning = 0;
        for (const p of this.game.pieces.burning) if (p.burn > 0 && this.within(p.pos, wind, 1.1)) burning++;
        if (burning > 6 && wind.infuse('fire')) this.note('Fire vortex');
      }
    }
  }

  within(point, wind, slack) {
    return Math.hypot(point.x - wind.pos.x, point.z - wind.pos.z) < wind.reach * slack && point.y < wind.pos.y + wind.height && point.y > wind.pos.y - 3;
  }

  // pass an element on to any lasting spell it touches
  feel(element, point, radius = 0) {
    for (const e of [...this.game.spells.effects]) {
      if (!e.react) continue;
      const reach = radius + (e.span || 3);
      if ((e.anchor && e.anchor.distanceTo(point) < reach) || (e.anchor2 && e.anchor2.distanceTo(point) < reach)) e.react(element, point);
    }
  }

  // elements that linger: vortices, voids, storms, wildfire, water, light
  sense(dt, effects) {
    this.senseClock = (this.senseClock ?? 0) - dt;
    if (this.senseClock > 0) return;
    this.senseClock = 0.25;
    const { fire, terrain } = this.game;
    const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
    for (const e of [...effects]) {
      if (!e.react) continue;
      const span = e.span || 3;
      // standing water only counts where the spell is cast, not in the holes it digs itself
      const first = !e.sensed;
      e.sensed = true;
      for (const at of [e.anchor, e.anchor2]) {
        if (!at) continue;
        // a lasting source counts once, except light and anything pouring through a portal
        const give = (element, from) => {
          e.felt ||= new Set();
          if (element !== 'light' && e.kind !== 'portal' && e.felt.has(element)) return;
          e.felt.add(element);
          e.react(element, from);
        };
        for (const o of effects) {
          if (o === e) continue;
          if (o.kind === 'wind' && o.live && flat(o.pos, at) < o.reach + span * 0.6) give(o.element, o.pos);
          else if (o.kind === 'void' && o.live && o.center.distanceTo(at) < o.reach + span * 0.5) give('void', o.center);
          else if (o.kind === 'frost' && o.live && flat(o.center, at) < o.area + span * 0.5) give('frost', o.center);
          else if (o.kind === 'nova' && o.center.distanceTo(at) < span + 8) give('fire', o.center);
          else if (o.kind === 'beam') {
            tmp.subVectors(at, o.origin);
            const along = clamp(tmp.dot(o.dir), 0, o.length);
            if (tmp.addScaledVector(o.dir, -along).length() < Math.min(6, span)) give('light', o.origin);
          }
        }
        const ground = terrain.height(at.x, at.z);
        if (at.y - ground < 8) {
          if (fire.burningNear(at.x, at.z, Math.min(10, span)) > 3) give('fire', at);
          if (first && ground < terrain.waterLevel - 0.15) give('water', at);
        }
      }
    }
  }

  // called by every detonation
  blast(point, radius, element) {
    const game = this.game;
    game.third.push(point, game.settings.power * 3, radius);
    this.feel(element, point, radius * 0.6);
    if (element === 'fire') {
      for (const wind of this.of('wind')) {
        if (wind.live && Math.hypot(point.x - wind.pos.x, point.z - wind.pos.z) < wind.reach + radius * 0.6 && wind.infuse('fire')) this.note('Fire vortex');
      }
      this.boil(point, radius);
      const ground = game.terrain.height(point.x, point.z);
      if (point.y - ground < radius && game.terrain.sample(point.x, point.z).frost > 0.25) this.melt(point, radius);
    }
  }

  // fire on frozen ground: a cloud of steam, and meltwater left behind
  melt(point, radius) {
    const game = this.game;
    this.note('Steam burst');
    game.terrain.thaw(point.x, point.z, radius * 1.2);
    game.fire.douse(point.x, point.z, radius * 1.2, { seconds: 26 });
    this.steamCloud(point, radius);
  }

  steamCloud(point, radius) {
    const game = this.game;
    const n = Math.min(14, 4 + Math.round(radius));
    for (let i = 0; i < n; i++) {
      const a = rand(0, TAU), d = Math.sqrt(Math.random()) * radius;
      const at = v3(point.x + Math.cos(a) * d, 0, point.z + Math.sin(a) * d);
      at.y = Math.max(game.terrain.height(at.x, at.z), game.terrain.waterLevel) + 0.5;
      game.particles.smoke(at, 0xf2f8ff, 2, 4, 5);
    }
    game.audio.play('whoosh', { pos: point, volume: 1, rate: 1.8, reverb: 0.5 });
  }

  // fire meeting ice flashes it to steam
  boil(point, radius) {
    const game = this.game;
    const ice = game.pieces.query(point, radius * 1.2).filter((p) => p.mat === 'ice');
    for (const p of game.pieces.dynamic) if (p.mat === 'ice' && p.pos.distanceTo(point) < radius * 1.2) ice.push(p);
    if (ice.length < 2) return;
    this.note('Steam burst');
    let n = 0;
    for (const p of ice) {
      if (p.state === 0 || n >= 40) break;
      n++;
      const at = p.pos.clone();
      game.particles.smoke(at, 0xf0f8ff, 1.2 + p.size.y * 0.25, 4, 4);
      game.pieces.destroy(p);
    }
    game.fire.douse(point.x, point.z, radius * 1.15, { seconds: 24 });
    const at = v3().copy(point);
    game.particles.smoke(at, 0xffffff, 3, 22, 5);
    game.audio.play('shatter', { pos: at, volume: 0.9, rate: 0.5 });
    game.audio.play('whoosh', { pos: at, volume: 1, rate: 1.7, reverb: 0.5 });
    game.pieces.explode(at, radius * 1.15, 0.8, { up: 1.2, maxBreak: 24 });
    const eye = game.eye;
    const d = eye.distanceTo(at);
    if (d < radius * 2.5) game.player.push(v3().subVectors(eye, at).normalize().multiplyScalar((1 - d / (radius * 2.5)) * 12));
  }

  // called where each lightning bolt lands
  strike(point, echo = false) {
    const game = this.game;
    if (!echo) this.feel('shock', point, 3);
    for (const wind of this.of('wind')) {
      if (wind.live && Math.hypot(point.x - wind.pos.x, point.z - wind.pos.z) < wind.reach * 2.2 && wind.infuse('shock')) this.note('Charged vortex');
    }
    // ice shatters in a chain
    const ice = game.pieces.query(point, 9).filter((p) => p.mat === 'ice');
    if (ice.length > 1) {
      this.note('Shatter chain');
      ice.sort((a, b) => a.pos.distanceToSquared(point) - b.pos.distanceToSquared(point));
      let from = v3().copy(point);
      ice.slice(0, 14).forEach((p, i) => {
        const start = from, end = p.pos.clone();
        from = end;
        this.pending.push({
          t: 0.06 * (i + 1),
          run: () => {
            if (p.state === 0) return;
            this.bolts.push(new Bolt(game, start, end, { width: 0.09, branches: 2, life: 0.22, color: 0x70d0ff }));
            game.particles.chips(end, 0xd8f4ff, 10, 11, 0.16);
            game.pieces.fracture(p, v3(rand(-6, 6), rand(3, 9), rand(-6, 6)), 4);
            game.audio.play('shatter', { pos: end, volume: 0.6, rate: rand(1, 1.5), throttle: 0.05 });
          },
        });
      });
    }
    // water carries the charge: along the river and lake, and from puddle to puddle
    const level = game.terrain.waterLevel;
    if (game.terrain.height(point.x, point.z) < level - 0.1 && point.y < level + 1.5) this.conductWater(point, level);
    else this.conductPuddles(point);
  }

  conductWater(point, level) {
    const game = this.game;
    this.note('Electrified water');
    const from = v3(point.x, level + 0.15, point.z);
    game.water.shock(from.x, from.z, 20);
    this.zapPlayer(from, 17);
    for (let i = 0; i < 22; i++) {
      this.pending.push({
        t: i * 0.06,
        run: () => {
          const a = rand(0, TAU), d = rand(3, 18);
          const end = v3(from.x + Math.cos(a) * d, level + 0.1, from.z + Math.sin(a) * d);
          if (game.terrain.height(end.x, end.z) > level) return;
          this.bolts.push(new Bolt(game, from, end, { width: 0.09, branches: 4, life: 0.22 }));
          game.water.ripple(end.x, end.z, 1.2);
          game.particles.sparks(end, 0xc0d8ff, 8, 7, 0.07);
          if (i % 4 === 0) game.particles.smoke(end, 0xeaf4ff, 0.8, 2, 3);
          game.pieces.explode(end, 2.4, 0.7, { maxBreak: 6 });
        },
      });
    }
  }

  conductPuddles(point) {
    const game = this.game;
    const puddles = game.fire.puddles;
    let rest = puddles.wet();
    const reached = [];
    let front = [{ x: point.x, z: point.z }];
    while (front.length && reached.length < 22) {
      const next = [];
      for (const from of front) {
        rest = rest.filter((p) => {
          if (Math.hypot(p.x - from.x, p.z - from.z) > (reached.length ? 6 : 4.5) + p.r) return true;
          next.push({ ...p, puddle: p, from });
          return false;
        });
      }
      reached.push(...next);
      front = next;
    }
    if (!reached.length) return;
    this.note('Electrified water');
    reached.slice(0, 22).forEach((p, i) => {
      this.pending.push({
        t: 0.05 * i,
        run: () => {
          const end = v3(p.x, game.terrain.height(p.x, p.z) + 0.15, p.z);
          const from = v3(p.from.x, game.terrain.height(p.from.x, p.from.z) + 0.3, p.from.z);
          this.bolts.push(new Bolt(game, from, end, { width: 0.07, branches: 3, life: 0.3, color: 0x80c8ff }));
          puddles.shock(p.puddle);
          game.particles.sparks(end, 0xc0d8ff, 10, 7, 0.07);
          game.pieces.explode(end, 2, 0.8, { maxBreak: 8 });
          this.zapPlayer(end, p.r + 0.8);
          game.audio.play('zap', { pos: end, volume: 0.5, rate: rand(1.1, 1.8), throttle: 0.07 });
        },
      });
    });
  }

  // standing in charged water throws you clear
  zapPlayer(at, radius) {
    const game = this.game;
    const p = game.player.position;
    if (Math.hypot(p.x - at.x, p.z - at.z) > radius || p.y - game.terrain.height(p.x, p.z) > 2.2 || this.time - (this.zapped ?? -9) < 2) return;
    this.zapped = this.time;
    game.player.push(v3(rand(-3, 3), 9, rand(-3, 3)));
    game.fx.flash(0xb8d0ff, 0.35, 5);
    game.fx.shake(0.6);
  }

  // a supernova swallows whatever else is going on within it
  nova(center, radius) {
    let ate = 0;
    for (const e of this.game.spells.effects) {
      if (e.kind === 'void' && e.live && e.center.distanceTo(center) < radius) {
        e.collapse();
        ate++;
      } else if (e.kind === 'wind' && e.live && Math.hypot(e.pos.x - center.x, e.pos.z - center.z) < radius) {
        e.infuse('fire');
        ate++;
      }
    }
    if (ate) {
      this.note('Consumed by the supernova');
      this.game.particles.stars(center, 0xc890ff, 60, radius * 0.6, 0.9);
      this.game.fx.shockwave(center, radius * 3.2, { strength: 1.4, duration: 1.4, color: 0xc890ff });
    }
  }

  clear() {
    for (const b of this.bolts) b.dispose();
    this.bolts.length = 0;
    this.pending.length = 0;
    this.cool = {};
    this.count = {};
  }
}
