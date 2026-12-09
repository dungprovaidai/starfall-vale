// Third-person mode: owns the mage, her cloth and staff magic, the follow camera (orbit,
// zoom, shoulder swap, collision) and the V transition. The first-person view model keeps
// running underneath as the casting clock, so both views release spells identically.
import * as THREE from 'three';
import { Mage } from './mage.js';
import { MageAnimator } from './mageAnim.js';
import { Cloak, Hair } from './mageCloth.js';
import { MagicCircle } from '../fx/magicCircle.js';
import { P } from '../fx/particles.js';
import { G, groups } from '../world/physics.js';
import { clamp, damp, lerp, smooth, noise2 } from '../core/utils.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const PIVOT = 1.42;
const SWITCH = 0.4; // seconds for the V transition
const CAMERA_RAY = groups(0xffff, G.TERRAIN); // loose debris never yanks the camera; standing walls do
const FX_SCALE = 4.2; // the view model is held close to the lens; in the world its magic is this much larger

export class ThirdPerson {
  constructor(game) {
    this.game = game;
    this.mage = new Mage(game.scene);
    this.anim = new MageAnimator(game, this.mage);
    this.cloak = new Cloak(game.scene);
    this.hair = new Hair(game.scene, this.mage.thinOutline);
    this.mage.staff.attachRibbons(game.scene);

    this.active = false; // what the player asked for
    this.blend = 0; // 0 eyes, 1 over the shoulder
    this.zoom = 3.9;
    this.dist = 3.9;
    this.side = 1;
    this.shoulder = 1;
    this.pivotY = null;
    this.circle = null;
    this.ground = null;
    this.circleKey = '';
    this.anchor = V();
    this.last = V();
    this.crystalWorld = V();
    this.gust = V();
    this.gustPower = 0;
    this.frames = { chestFrame: new THREE.Matrix4(), chestInverse: new THREE.Matrix4(), hipsFrame: new THREE.Matrix4(), hipsInverse: new THREE.Matrix4(), head: V(), headQ: new THREE.Quaternion(), air: V(), capsules: [] };
    for (let i = 0; i < 5; i++) this.frames.capsules.push([V(), V(), 0]);
    this.accumulator = 0;
    this.settled = false;
    this.mageShown = false;
    this.show(false);

    // stands in for the view model's private particles, putting the same magic on the staff in the world
    const self = this;
    const map = (p) => V().copy(p).sub(game.viewmodel.crystalPos).multiplyScalar(FX_SCALE).add(self.crystalWorld);
    this.proxy = {
      emit(type, pos, vel, o = {}) {
        const implode = type === P.implode;
        game.particles.emit(type, map(pos), vel && (implode ? map(vel) : V().copy(vel).multiplyScalar(FX_SCALE)), {
          ...o, size: (o.size || 0.02) * FX_SCALE * 0.8, end: o.end === undefined ? undefined : o.end * FX_SCALE * 0.8, gravity: o.gravity === undefined ? undefined : o.gravity * FX_SCALE,
        });
      },
      sparks(pos, color, n, speed, size, gravity, intensity) {
        game.particles.sparks(map(pos), color, n, speed * FX_SCALE * 0.9, size * FX_SCALE * 0.8, (gravity ?? 0) * FX_SCALE, intensity);
      },
      gather(pos, radius, color, n, size = 0.004, life, intensity) {
        game.particles.gather(map(pos), radius * FX_SCALE, color, n, size * FX_SCALE * 0.8, life, intensity);
      },
    };
  }

  // true while the mage, not the first-person hands, is what you see
  get view() { return this.mageShown; }

  // where the little magic on the staff head is drawn
  get staffFx() { return this.mageShown ? this.proxy : this.game.viewmodel.particles; }

  toggle() {
    this.active = !this.active;
    this.game.hud.message(this.active ? 'Third person' : 'First person');
    this.game.audio.play('chime', { volume: 0.18, rate: this.active ? 1.3 : 1 });
  }

  swapShoulder() {
    if (!this.active) return;
    this.side = -this.side;
    this.game.hud.message(this.side > 0 ? 'Right shoulder' : 'Left shoulder', 0.8);
  }

  wheel(delta) {
    this.zoom = clamp(this.zoom * (delta > 0 ? 1.14 : 1 / 1.14), 1.5, 9);
  }

  // a blast tugs at cloak and hair
  push(pos, power, radius) {
    const p = this.game.player.position;
    const d = Math.hypot(pos.x - p.x, pos.y - p.y - 1.2, pos.z - p.z);
    const k = Math.max(0, 1 - d / (radius * 3 + 6)) * Math.min(26, power * 3);
    if (k <= this.gustPower) return;
    this.gustPower = k;
    this.gust.set(p.x - pos.x, p.y + 1.2 - pos.y, p.z - pos.z).normalize().multiplyScalar(k);
  }

  show(v) {
    this.mage.visible = v;
    this.cloak.visible = v;
    this.hair.visible = v;
    if (!v) {
      if (this.circle) this.circle.group.visible = false;
      if (this.ground) this.ground.group.visible = false;
      this.circleAlpha = this.groundAlpha = 0;
    }
  }

  reset() {
    this.gustPower = 0;
    this.gust.set(0, 0, 0);
    this.settled = false;
    this.swing = null;
  }

  // ---------------------------------------------------------------- camera
  // runs right after the player has placed the first-person camera
  placeCamera(dt) {
    const g = this.game;
    const p = g.player;
    const cam = g.camera;
    this.blend = clamp(this.blend + (this.active ? dt : -dt) / SWITCH, 0, 1);
    this.shoulder = damp(this.shoulder, this.side, 9, dt);
    if (this.blend <= 0) {
      this.pivotY = null;
      return;
    }
    const k = smooth(0, 1, this.blend);
    const jumped = this.pivotY === null || Math.abs(p.position.y + PIVOT - this.pivotY) > 4;
    // soften steps and landings, but never trail behind in flight
    this.pivotY = jumped || p.flying ? p.position.y + PIVOT : damp(this.pivotY, p.position.y + PIVOT, p.grounded ? 14 : 22, dt);
    const pivot = pivotV.set(p.position.x, this.pivotY, p.position.z);
    p.forward(fwd);
    right.set(Math.cos(p.yaw), 0, -Math.sin(p.yaw));
    up.crossVectors(right, fwd);
    // aiming draws the camera in a little over the shoulder
    this.aimZoom = damp(this.aimZoom || 0, g.viewmodel.charging ? 1 : 0, 5, dt);
    const want = this.zoom * (1 - this.aimZoom * 0.1);
    offset.set(0, 0, 0)
      .addScaledVector(right, this.shoulder * (0.56 + this.aimZoom * 0.1))
      .addScaledVector(up, 0.24 + want * 0.03)
      .addScaledVector(fwd, -want);
    const length = offset.length();
    offset.divideScalar(length);
    // probe a small bundle of rays so the lens never slips into a wall
    let allowed = length;
    for (const [rx, ry] of PROBES) {
      probe.copy(pivot).addScaledVector(right, rx).addScaledVector(up, ry);
      const hit = g.physics.raycast(probe, offset, length + 0.3, CAMERA_RAY);
      if (hit) allowed = Math.min(allowed, hit.distance - 0.28);
    }
    allowed = clamp(allowed, 0.25, length);
    if (jumped) this.dist = allowed;
    else this.dist = allowed < this.dist ? damp(this.dist, allowed, 40, dt) : damp(this.dist, allowed, 5, dt);
    this.dist = Math.min(this.dist, allowed + 0.12);
    goal.copy(pivot).addScaledVector(offset, this.dist);
    const floor = g.terrain.height(goal.x, goal.z) + 0.28;
    if (goal.y < floor) goal.y = floor;
    // keep the handheld shake the first-person camera already has
    goal.x += (noise2(p.time * 22, 3) - 0.5) * g.fx.trauma * g.fx.trauma * 0.25;
    goal.y += (noise2(p.time * 22, 9) - 0.5) * g.fx.trauma * g.fx.trauma * 0.2;
    cam.position.lerp(goal, k);
    // a slightly longer lens flatters the figure
    cam.fov -= 6 * k;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    this.lens = cam.position.distanceTo(pivot);
  }

  // where aiming rays start: the point of the sight line level with the mage,
  // so nothing between the lens and her can catch a spell
  aimOrigin(dir, out) {
    const g = this.game;
    out.copy(g.camera.position);
    if (this.blend > 0) out.addScaledVector(dir, Math.max(0, tmp.copy(g.eye).sub(out).dot(dir)));
    return out;
  }

  // ---------------------------------------------------------------- per frame
  update(dt) {
    const g = this.game;
    const shown = this.blend > 0.28 && (this.lens ?? 9) > (this.mageShown ? 0.7 : 0.85);
    if (shown !== this.mageShown) {
      this.mageShown = shown;
      this.show(shown);
      this.settled = false;
    }
    this.anim.update(dt, shown);
    this.gustPower *= Math.exp(-2.4 * dt);
    this.gust.multiplyScalar(Math.exp(-2.4 * dt));
    if (!shown) return;
    const mage = this.mage;
    const spell = g.spells.spell;
    if (this.spellId !== spell.id) {
      this.spellId = spell.id;
      mage.setColors(spell);
    }
    mage.group.updateMatrixWorld(true);
    mage.crystal(this.crystalWorld);
    this.simulate(dt);
    this.staffUpdate(dt);
    mage.hatTip.rotation.x = damp(mage.hatTip.rotation.x, clamp(this.trail * 0.035, -0.1, 0.55) + Math.sin(g.player.time * 2.7) * 0.03, 5, dt);
    mage.hatCharm.rotation.x = Math.sin(g.player.time * 3.9) * 0.2 + clamp(this.trail * 0.05, -0.4, 1.1);
    mage.hatCharm.rotation.z = Math.sin(g.player.time * 3.1) * 0.15;
    mage.sideLocks.forEach((lock, i) => {
      lock.rotation.x = damp(lock.rotation.x, clamp(-this.trail * 0.04, -0.9, 0.25) + Math.sin(g.player.time * 2.3 + i * 2) * 0.035, 7, dt);
      lock.rotation.z = Math.sin(g.player.time * 1.8 + i * 3) * 0.03;
    });
  }

  simulate(dt) {
    const g = this.game;
    const p = g.player;
    const mage = this.mage;
    const j = mage.joints;
    const w = this.frames;
    const space = mage.inner.matrixWorld;
    w.chestFrame.compose(j.chest, j.chestQ, one).multiply(m4.makeTranslation(0, -1.17, 0)).premultiply(space);
    w.chestInverse.copy(w.chestFrame).invert();
    w.hipsFrame.compose(j.hips, j.hipsQ, one).multiply(m4.makeTranslation(0, -0.92, 0)).premultiply(space);
    w.hipsInverse.copy(w.hipsFrame).invert();
    w.head.copy(j.head).applyMatrix4(space);
    space.decompose(tmp, spaceQ, tmp2);
    w.headQ.copy(spaceQ).multiply(j.headQ);
    const caps = [[j.hips, j.chest, 0.115], [j.chest, j.neck, 0.09], [j.hipR, j.kneeR, 0.095], [j.hipL, j.kneeL, 0.095], [j.shoulderR, j.shoulderL, 0.075]];
    caps.forEach(([a, b, r], i) => {
      w.capsules[i][0].copy(a).applyMatrix4(space);
      w.capsules[i][1].copy(b).applyMatrix4(space);
      w.capsules[i][2] = r;
    });

    // how far she has travelled; cloth lives in her frame and feels the motion as wind
    this.anchor.copy(p.position);
    const move = tmp.subVectors(this.anchor, this.last);
    const teleported = move.length() > 4 || !this.settled;
    this.last.copy(this.anchor);
    if (teleported) {
      move.set(0, 0, 0);
      this.cloak.reset(w.chestFrame);
      this.hair.reset(w);
      for (const r of mage.staff.ribbons) r.points = null;
      this.settled = true;
    } else {
      for (const list of [this.cloak.p, this.cloak.prev]) for (const q of list) q.add(move);
      for (const s of this.hair.strands) for (const list of [s.p, s.prev]) for (const q of list) q.add(move);
      for (const r of mage.staff.ribbons) for (const list of [r.points, r.prev]) if (list) for (const q of list) q.add(move);
    }

    const wind = g.fire.wind;
    const gusts = 0.75 + 0.5 * noise2(p.time * 0.7, 2.5);
    const air = w.air.set(wind.x * wind.s * 1.9 * gusts, 0, wind.z * wind.s * 1.9 * gusts);
    air.sub(drag.copy(p.velocity).clampLength(0, 22).multiplyScalar(0.78));
    air.add(this.gust);
    const stage = g.viewmodel.charging ? g.viewmodel.stage : 0;
    const casting = g.viewmodel.sustain > 0 ? 1 : 0;
    // gathering power lifts cloak and hair
    w.up = stage * 0.17 + casting * 0.25;
    if (stage || casting) {
      const back = drag.set(Math.sin(this.anim.yaw), 0, Math.cos(this.anim.yaw));
      air.addScaledVector(back, 1.5 + stage * 1.3 + casting * 4);
    }
    w.gust = clamp(this.gustPower / 12 + stage * 0.18, 0, 1);
    // positive when she is moving forwards into the air
    this.trail = -air.x * Math.sin(this.anim.yaw) - air.z * Math.cos(this.anim.yaw);
    this.trail = clamp(-this.trail, -12, 18);
    w.floor = p.flying || !p.grounded ? -1e9 : p.position.y + 0.04;

    this.accumulator = Math.min(this.accumulator + dt, 0.1);
    const step = 1 / 90;
    while (this.accumulator >= step) {
      this.accumulator -= step;
      w.time = (w.time || 0) + step;
      this.cloak.step(step, w);
      this.hair.step(step, w);
    }
    this.cloak.draw();
    this.hair.draw(w.head);
  }

  // crystal glow, ribbons, and the circles that turn about the staff head while casting
  staffUpdate(dt) {
    const g = this.game;
    const vm = g.viewmodel;
    const mage = this.mage;
    const spell = g.spells.spell;
    const clip = vm.clip;
    const charging = vm.charging ? 0.35 + vm.chargeAmount * 0.65 : 0;
    const energy = Math.max(charging, vm.pulse || 0, vm.sustain > 0 ? 1 : 0);
    const stage = vm.charging ? vm.stage : clip ? clip.stage : 0;
    mage.staff.update(dt, energy, stage, vm.chargeAmount);
    mage.staff.simulateRibbons(dt, g.camera.position);

    const key = spell.id;
    if (this.circleKey !== key) {
      this.circle?.dispose();
      this.ground?.dispose();
      const o = { color: spell.color, art: spell.art, points: spell.points || 6 };
      this.circle = new MagicCircle(g.scene, { ...o, radius: 0.42, intensity: 1.35, spin: 1.4 });
      this.ground = new MagicCircle(g.scene, { ...o, radius: 1.15, intensity: 0.95, spin: -0.7 });
      this.circleKey = key;
    }
    const releasing = clip && clip.released ? Math.max(0, 1 - (clip.t - clip.def.release) * 3.2) : 0;
    const winding = clip && !clip.released ? clamp(clip.t / clip.def.release, 0, 1) : 0;
    const show = Math.max(charging, winding, releasing, vm.sustain > 0 ? 1 : 0);
    g.player.forward(fwd);
    // from the first stage on, the charge circles take over underfoot
    const under = vm.charging ? (vm.stage ? 0 : charging) : Math.max(winding * 0.6, releasing * 0.8, vm.sustain > 0 ? 0.8 : 0);
    this.circleAlpha = damp(this.circleAlpha || 0, show, 14, dt);
    this.groundAlpha = damp(this.groundAlpha || 0, under, 10, dt);
    const boost = 1 + stage * 0.6;
    // ahead of the crystal, facing the target
    const front = tmp.copy(this.crystalWorld).addScaledVector(fwd, 0.2);
    this.circle.orient(front, fwd);
    this.circle.set(dt * boost, this.circleAlpha * 0.8, clamp(this.circleAlpha * 2, 0, 1), 0.55 + stage * 0.12 + releasing * 0.9);
    // underfoot while power builds
    const floor = g.terrain.height(g.player.position.x, g.player.position.z);
    const base = tmp2.copy(g.player.position);
    if (!g.player.flying && g.player.grounded) base.y = Math.max(base.y, floor) + 0.05;
    else base.y -= 0.15;
    this.ground.orient(base, up.set(0, 1, 0));
    this.ground.set(dt * boost, this.groundAlpha * 0.75, clamp(this.groundAlpha * 2, 0, 1), 0.75 + stage * 0.2 + releasing * 0.4);

    // power streaming into the crystal
    if (charging && Math.random() < dt * 60 * charging) g.particles.gather(this.crystalWorld, 0.45 + stage * 0.09, spell.color2, 2, 0.028, 0.42, 2);
    if (Math.random() < dt * (3 + energy * 20)) {
      const q = tmp.copy(this.crystalWorld);
      q.x += (Math.random() - 0.5) * 0.24;
      q.y += (Math.random() - 0.5) * 0.24;
      q.z += (Math.random() - 0.5) * 0.24;
      g.particles.emit(P.star, q, tmp2.set(0, 0.2, 0), { life: 0.3 + Math.random() * 0.5, size: 0.035 + Math.random() * 0.05, color: spell.color2, intensity: 2 });
    }

    // a streak follows the crystal through the swing
    if (clip && clip.t < clip.def.release + 0.22) {
      if (this.swing) {
        const n = 5;
        for (let i = 0; i < n; i++) {
          const q = tmp.lerpVectors(this.swing, this.crystalWorld, i / n);
          g.particles.sparks(q, i % 2 ? spell.color : spell.color2, 1, 0.5, 0.055 + clip.stage * 0.012, 0, 2.2);
        }
      }
      (this.swing ||= V()).copy(this.crystalWorld);
    } else this.swing = null;
    // full charge: the ground around her answers
    if (vm.charging && vm.stage >= 2 && g.player.grounded && !g.player.flying && Math.random() < vm.stage * 0.12) {
      const a = Math.random() * Math.PI * 2, r = 0.5 + Math.random() * 1.3;
      const q = tmp.set(g.player.position.x + Math.cos(a) * r, floor + 0.05, g.player.position.z + Math.sin(a) * r);
      g.particles.sparks(q, spell.color, 1, 1.6 + vm.stage * 0.3, 0.07, -2.4, 2);
    }
  }
}

const PROBES = [[0, 0], [0.2, 0], [-0.2, 0], [0, 0.18], [0, -0.18]];
const pivotV = V(), fwd = V(), right = V(), up = V(), offset = V(), probe = V(), goal = V(), tmp = V(), tmp2 = V(), drag = V();
const one = V(1, 1, 1);
const m4 = new THREE.Matrix4();
const spaceQ = new THREE.Quaternion();
