// The first-person layer: hands, staff, casting animation and the magic gathering around them.
import * as THREE from 'three';
import { Hand, handQuaternion } from './hands.js';
import { Staff, CRYSTAL_Y } from './staff.js';
import { POSES, CLIPS, CHARGE_POSE, CHARGE_MOTION, CHARGED_START, TWO_HANDS, SLAM } from './animations.js';
import { progressAt } from '../spells/stages.js';
import { Particles, P } from '../fx/particles.js';
import { MagicCircle, circleTextures } from '../fx/magicCircle.js';
import { clamp, damp, ease, TAU, rand } from '../core/utils.js';

const UP = new THREE.Vector3(0, 1, 0);

function staffQuat(d, out = new THREE.Quaternion()) {
  const y = new THREE.Vector3(...d).normalize();
  const z = new THREE.Vector3(0, 0, 1);
  z.addScaledVector(y, -z.dot(y)).normalize();
  const x = new THREE.Vector3().crossVectors(y, z);
  return out.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}

const solve = (r, l) => ({
  rp: new THREE.Vector3(...r.p), rq: staffQuat(r.d),
  lp: new THREE.Vector3(...l.p), lq: handQuaternion(l.f, l.n), lc: l.c, ls: l.s,
});

const blank = () => ({ rp: new THREE.Vector3(), rq: new THREE.Quaternion(), lp: new THREE.Vector3(), lq: new THREE.Quaternion(), lc: 0, ls: 0 });

function mix(a, b, t, out) {
  out.rp.lerpVectors(a.rp, b.rp, t);
  out.rq.slerpQuaternions(a.rq, b.rq, t);
  out.lp.lerpVectors(a.lp, b.lp, t);
  out.lq.slerpQuaternions(a.lq, b.lq, t);
  out.lc = a.lc + (b.lc - a.lc) * t;
  out.ls = a.ls + (b.ls - a.ls) * t;
  return out;
}

export class Viewmodel {
  constructor(game) {
    this.game = game;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(55, 16 / 9, 0.03, 10);
    this.scene.add(new THREE.HemisphereLight(0xc4ccff, 0x6a4260, 1.9));
    const key = new THREE.DirectionalLight(0xffd8b4, 2.3);
    key.position.set(-0.7, 0.9, 0.5);
    const rim = new THREE.DirectionalLight(0x8f7cff, 1.5);
    rim.position.set(0.9, 0.1, -0.7);
    this.scene.add(key, rim);
    this.glow = new THREE.PointLight(0xff8844, 0.2, 2.2, 1.7);
    this.scene.add(this.glow);

    // staff hand
    this.rig = new THREE.Group();
    this.staff = new Staff();
    this.right = new Hand(1);
    const hq = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, -1), new THREE.Vector3(-1, 0, 0)));
    hq.premultiply(new THREE.Quaternion().setFromAxisAngle(UP, 0.62));
    this.right.group.quaternion.copy(hq);
    this.right.group.position.set(0, 0.075, 0.029).applyQuaternion(hq).negate();
    this.right.pose(1, 0);
    this.rig.add(this.staff.group, this.right.group);
    this.scene.add(this.rig);
    this.staff.attachRibbons(this.scene);

    // free hand with a small elemental wisp above the palm
    this.left = new Hand(-1);
    this.scene.add(this.left.group);

    this.particles = new Particles(this.scene, { add: 900, alpha: 60, viewSpace: true });
    this.circle = new MagicCircle(this.scene, { color: 0xff8844, points: 6, radius: 0.12, intensity: 1.8, viewSpace: true, spin: 1.4 });
    this.circle.set(0, 0);

    const tex = circleTextures();
    this.runes = Array.from({ length: 18 }, (_, i) => {
      const m = new THREE.SpriteMaterial({
        map: tex.runes[i % 8], transparent: true, depthWrite: false, opacity: 0, blending: THREE.CustomBlending,
        blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      });
      const s = new THREE.Sprite(m);
      s.scale.setScalar(0.03);
      this.scene.add(s);
      return s;
    });

    this.poses = {};
    for (const k in POSES) this.poses[k] = solve(...POSES[k]);
    this.clips = {};
    for (const k in CLIPS) this.clips[k] = { ...CLIPS[k], keys: CLIPS[k].keys.map((q) => ({ t: q.t, e: q.e, pose: solve(q.r, q.l) })) };
    this.chargePoses = {};
    for (const k in CHARGE_POSE) this.chargePoses[k] = solve(CHARGE_POSE[k].r, CHARGE_POSE[k].l);

    this.twoHands = solve(TWO_HANDS.r, TWO_HANDS.l);
    this.slam = { ...SLAM, keys: SLAM.keys.map((q) => ({ t: q.t, e: q.e, pose: solve(q.r, q.l) })) };
    // extra circles that open around the staff head as the charge deepens
    this.halos = [];

    this.current = mix(this.poses.idle, this.poses.idle, 0, blank());
    this.target = blank();
    this.tmp = blank();
    this.clip = null;
    this.chargeAmount = 0;
    this.chargeTime = 0;
    this.charging = null;
    this.stage = 0;
    this.pulse = 0;
    this.recoil = 0;
    this.grip = 0;
    this.sustain = 0;
    this.time = 0;
    this.lag = new THREE.Vector2();
    this.moveBlend = 0;
    this.sprintBlend = 0;
    this.flyBlend = 0;
    this.runeAlpha = 0;
    this.color = new THREE.Color(0xff8844);
    this.color2 = new THREE.Color(0xffd070);
    this.crystalPos = new THREE.Vector3();
  }

  setSpell(spell) {
    this.color.set(spell.color);
    this.color2.set(spell.color2);
    this.staff.setColors(spell.color, spell.color2);
    this.glow.color.set(spell.color);
    this.right.gemMaterial.color.set(spell.color).multiplyScalar(1.8);
    this.left.gemMaterial.color.copy(this.right.gemMaterial.color);
    for (const r of this.runes) r.material.color.set(spell.color2).multiplyScalar(2);
    this.scene.remove(this.circle.group);
    this.circle.dispose();
    this.circle = new MagicCircle(this.scene, { color: spell.color, points: spell.points, art: spell.art, radius: 0.12, intensity: 1.8, viewSpace: true, spin: 1.4 });
    this.circle.set(0, 0);
    for (const h of this.halos) h.dispose();
    this.halos = [[0.15, -0.9, 1, 8, 0.9], [0.2, 0.5, 0, 5, 0.7]].map(([radius, spin, variant, points, intensity]) => {
      const c = new MagicCircle(this.scene, { color: spell.color2, points, radius, intensity, spin, variant, viewSpace: true });
      c.set(0, 0);
      c.alpha = 0;
      return c;
    });
    this.switchKick = 1;
  }

  get busy() { return this.clip && !this.clip.released; }

  // start a casting clip; `onRelease` fires when the staff delivers the spell
  play(name, onRelease, { stage = 0 } = {}) {
    const slam = stage >= 4 && name !== 'beam';
    const def = slam ? this.slam : this.clips[name];
    let t = stage > 0 && !slam ? CHARGED_START[name] : 0;
    // keep repeated casts fluid by skipping part of the wind-up
    if (stage === 0 && this.clip && this.clip.name === name) t = def.release * 0.35;
    this.clip = { def, name, t, speed: stage === 3 ? 0.85 : 1, onRelease, released: false, stage };
    this.charging = null;
    this.chargeAmount = 0;
    this.stage = 0;
  }

  setCharge(name, time = 0, stage = 0) {
    this.charging = name;
    this.chargeTime = time;
    this.chargeAmount = name ? progressAt(time) : 0;
    this.stage = name ? stage : 0;
    if (name) this.clip = null;
  }

  evaluate(dt, player) {
    const T = this.target;
    this.sprintBlend = damp(this.sprintBlend, player.sprinting && !player.flying ? 1 : 0, 8, dt);
    this.flyBlend = damp(this.flyBlend, player.flying ? 1 : 0, 5, dt);
    this.grip = damp(this.grip, this.charging && this.stage >= 3 ? 1 : 0, 7, dt);
    this.pulse = Math.max(0, this.pulse - dt * 3.4);
    this.recoil = Math.max(0, this.recoil - dt * (2.2 + this.recoil * 2));
    mix(this.poses.idle, this.poses.sprint, this.sprintBlend, this.tmp);
    mix(this.tmp, this.poses.fly, this.flyBlend, T);
    let energy = 0.08;
    let follow = 12;
    // a held beam never swallows another cast or charge made while it burns
    if (this.sustain > 0 && !this.charging && !(this.clip && !this.clip.released)) {
      const k = this.clips.beam.keys[2].pose;
      mix(k, k, 0, T);
      const shudder = 0.003 + (this.sustainPower || 0) * 0.0016;
      T.rp.x += rand(-shudder, shudder);
      T.rp.y += rand(-shudder, shudder);
      T.rp.z += rand(-0.002, shudder + 0.001);
      energy = 1;
      follow = 22;
      this.clip = null;
    } else if (this.charging) {
      const time = this.chargeTime, full = this.chargeAmount;
      // draw the staff into position, then bring in the second hand
      mix(T, this.chargePoses[this.charging], ease.out(clamp(time / 0.3, 0, 1)), this.tmp);
      mix(this.tmp, this.twoHands, this.grip, T);
      const j = full * full * 0.0046;
      const sway = Math.sin(time * (3 + full * 6));
      T.rp.x += rand(-j, j);
      T.rp.y += rand(-j, j) + full * 0.022 + sway * 0.004 * full;
      T.rp.z += full * 0.03;
      T.lp.x += rand(-j, j) + this.grip * Math.cos(time * 5) * 0.006;
      T.lp.y += rand(-j, j) + this.grip * sway * 0.008;
      CHARGE_MOTION[this.charging]?.(T, time, ease.out(clamp(time / 0.5, 0, 1)) * (1 - this.grip * 0.6));
      energy = 0.3 + full * 0.85 + this.pulse * 0.5;
      follow = 14;
    } else if (this.clip) {
      const clip = this.clip, def = clip.def;
      clip.t += dt * clip.speed;
      const keys = def.keys;
      let i = 0;
      while (i < keys.length - 2 && clip.t > keys[i + 1].t) i++;
      const a = keys[i], b = keys[i + 1];
      const u = b.e(clamp((clip.t - a.t) / (b.t - a.t), 0, 1));
      mix(a.pose, b.pose, u, T);
      follow = 30;
      const toRelease = def.release - clip.t;
      energy = toRelease > 0 ? 0.35 + (1 - clamp(toRelease / def.release, 0, 1)) * 0.65 : clamp(1 + toRelease * 2.5, 0.1, 1);
      energy *= 1 + clip.stage * 0.12;
      if (!clip.released && clip.t >= def.release) {
        clip.released = true;
        // make sure the staff is where the clip says before the spell leaves it
        mix(this.current, T, 0.85, this.current);
        this.place(player);
        clip.onRelease?.();
        this.recoil = 0.25 + clip.stage * 0.19;
      }
      if (clip.t >= def.duration) this.clip = null;
    }
    mix(this.current, T, 1 - Math.exp(-follow * dt), this.current);
    return energy;
  }

  // apply the pose plus all the small motion layers
  place(player, dt = 0) {
    const c = this.current;
    const t = this.time;
    const bob = player.bobPhase;
    const amp = this.moveBlend * (1 + this.sprintBlend * 0.9);
    const bx = Math.cos(bob) * 0.011 * amp;
    const by = -Math.abs(Math.sin(bob)) * 0.015 * amp + 0.006 * amp;
    const air = clamp(-player.velocity.y * 0.0032, -0.035, 0.045) * (player.grounded ? 0 : 1) * (1 - this.flyBlend * 0.6);
    const dip = player.landDip * 0.09;
    const breathe = Math.sin(t * 1.7);
    const float = this.flyBlend * Math.sin(t * 2.3) * 0.012;
    const kick = this.switchKick || 0;
    // keep both hands on screen on narrower displays
    const narrow = clamp(this.camera.aspect / 1.6, 0.62, 1.12);
    // the jolt of a new charge stage, and the kick of a release
    const pulse = this.pulse * this.pulse;
    const recoil = this.recoil * this.recoil;
    const shove = recoil * 0.1 + pulse * 0.022;
    this.rig.position.set(c.rp.x * narrow + bx + this.lag.x, c.rp.y + by + air - dip + breathe * 0.0042 + this.lag.y + float - kick * 0.07 + pulse * 0.012 + recoil * 0.025, c.rp.z + shove);
    this.rig.quaternion.copy(c.rq);
    this.rig.rotateZ(this.lag.x * 1.6 - bx * 1.2 + Math.sin(t * 0.9) * 0.012);
    this.rig.rotateX(this.lag.y * -1.4 + breathe * 0.008 + by * 0.7 + kick * 0.25 + pulse * 0.07 + recoil * 0.28);
    this.left.group.position.set(c.lp.x * narrow + bx * 0.8 + this.lag.x * 0.8, c.lp.y - by * 0.5 + air - dip + Math.sin(t * 1.7 + 1.3) * 0.0055 + this.lag.y * 0.8 + float + pulse * 0.01, c.lp.z + by * 0.4 + shove * 0.7);
    this.left.group.quaternion.copy(c.lq);
    this.left.group.rotateZ(this.lag.x * -1.1 + Math.sin(t * 1.1) * 0.03);
    this.rig.updateMatrixWorld(true);
    this.right.aimArm(SHOULDER_R.set(0.6 * narrow, -0.88, -0.2));
    this.left.aimArm(SHOULDER_L.set(-0.6 * narrow, -0.88, -0.2));
  }

  update(dt, player, input) {
    this.time += dt;
    const speed = Math.hypot(player.velocity.x, player.velocity.z);
    this.moveBlend = damp(this.moveBlend, player.grounded && !player.flying ? clamp(speed / 5.5, 0, 1) : 0, 9, dt);
    this.lag.x = damp(this.lag.x, clamp(-input.lookX * 0.00055, -0.045, 0.045), 9, dt);
    this.lag.y = damp(this.lag.y, clamp(input.lookY * 0.00048, -0.035, 0.035), 9, dt);
    this.switchKick = Math.max(0, (this.switchKick || 0) - dt * 3.5);
    const energy = this.evaluate(dt, player);
    this.place(player);
    this.left.pose(this.current.lc, this.current.ls, this.clip || this.charging ? 0.015 : 0.05, this.time);
    this.staff.update(dt, energy, this.charging ? this.stage : this.clip && !this.clip.released ? this.clip.stage : 0, this.charging ? this.chargeAmount : 0);
    this.staff.simulateRibbons(dt);

    this.staff.group.localToWorld(this.crystalPos.set(0, CRYSTAL_Y, 0));
    this.glow.position.copy(this.crystalPos).z += 0.06;
    this.glow.intensity = 0.04 + Math.min(energy, 1) * 0.14;

    // gathering energy: motes, orbiting runes and circles at the tip
    const stage = this.charging ? this.stage : 0;
    const gathering = this.charging ? this.chargeAmount * 0.8 + 0.2 : this.sustain > 0 ? 0.7 : this.clip && !this.clip.released ? 0.65 : 0;
    this.runeAlpha = damp(this.runeAlpha, gathering, gathering > this.runeAlpha ? 18 : 7, dt);
    const g = this.runeAlpha;
    const cp = this.crystalPos;
    if (g > 0.05 && Math.random() < dt * 90 * g) this.particles.gather(cp, 0.17 + g * 0.05 + stage * 0.012, this.color2, 2, 0.0038, 0.42, 2);
    if (Math.random() < dt * 5) {
      this.particles.emit(P.star, tmpA.set(cp.x + rand(-0.06, 0.06), cp.y + rand(-0.06, 0.08), cp.z + 0.02), tmpB.set(0, 0.05, 0), { life: rand(0.3, 0.8), size: rand(0.012, 0.026), color: this.color2, intensity: 2.5 });
    }
    // one orbit of runes at first, a second wider one from the third stage
    const inner = 7 + Math.min(stage, 2) * 2;
    this.runes.forEach((r, i) => {
      const second = i >= 11;
      const shown = second ? stage >= 3 && i < 11 + (stage - 2) * 3.5 : i < inner;
      const k = ((i % 11) / (second ? 7 : inner) + this.time * (second ? -0.22 : 0.38) + 10) % 1;
      const a = k * TAU * (second ? 1 : 2.2) + i * 2.3 + this.time * (second ? -0.9 : 1.5 + stage * 0.4);
      const rad = second ? 0.255 : 0.2 - k * 0.085;
      r.position.set(cp.x + Math.cos(a) * rad, cp.y + (second ? Math.sin(a * 2 + this.time) * 0.05 : -0.17 + k * 0.28), cp.z + Math.sin(a) * rad * 0.7);
      r.material.opacity = shown ? Math.min(1, g * 1.4) * (second ? 0.8 : Math.sin(k * Math.PI)) : 0;
      r.scale.setScalar(0.03 + g * 0.014 + (second ? 0.008 : 0));
      r.visible = r.material.opacity > 0.01;
    });
    const face = tmpB.set(-cp.x * 0.5, -cp.y * 0.5, 1).normalize();
    this.circle.group.position.set(cp.x - 0.012, cp.y + 0.008, cp.z - 0.09);
    this.circle.group.quaternion.setFromUnitVectors(tmpA.set(0, 0, 1), face);
    this.circle.set(dt * (1 + stage * 0.45), g * (0.62 - stage * 0.07), clamp(g * 1.5, 0, 1), 0.6 + g * 0.55 + stage * 0.03 + this.pulse * 0.16);
    this.halos.forEach((h, i) => {
      const wanted = stage >= (i ? 4 : 2) ? (i ? 0.2 : 0.28) : 0;
      h.alpha = damp(h.alpha, wanted, wanted > h.alpha ? 9 : 14, dt);
      h.group.position.set(cp.x - 0.012, cp.y + 0.008, cp.z - 0.11 - i * 0.03);
      h.group.quaternion.setFromUnitVectors(tmpA.set(0, 0, 1), face);
      h.set(dt * (1 + stage * 0.3), h.alpha, clamp(h.alpha * 3, 0, 1), 0.8 + h.alpha * 0.4 + this.pulse * 0.12);
    });
    // arcs of raw power jumping off the crystal at the highest stages
    if (stage >= 3 && Math.random() < dt * (stage - 2) * 26) {
      const a = rand(0, TAU), b = rand(-1, 1);
      for (let i = 1; i <= 5; i++) {
        tmpA.set(cp.x + Math.cos(a) * i * 0.022 + rand(-0.008, 0.008), cp.y + b * i * 0.018 + rand(-0.008, 0.008), cp.z + Math.sin(a) * i * 0.012);
        this.particles.emit(P.glow, tmpA, tmpB.set(0, 0, 0), { life: 0.09, size: 0.016 - i * 0.0018, color: i % 2 ? this.color2 : 0xffffff, intensity: 3 });
      }
    }

    // wisp hovering over the free hand
    if (!this.clip || this.charging) {
      if (Math.random() < dt * 26) {
        tmpA.set(-0.004, 0.072, 0.05).applyQuaternion(this.left.group.quaternion).add(this.left.group.position);
        tmpA.x += rand(-0.008, 0.008);
        tmpA.y += rand(-0.006, 0.006);
        this.particles.emit(P.glow, tmpA, tmpB.set(rand(-0.012, 0.012), rand(0.02, 0.06), 0), { life: rand(0.35, 0.7), size: rand(0.014, 0.03), end: 0.004, color: Math.random() < 0.4 ? this.color2 : this.color, intensity: 1.7, alpha: 0.7 });
      }
    }
    this.particles.update(dt);
  }

  // world position matching where the crystal appears on screen
  worldOrigin(camera, out, distance = 1.25) {
    const third = this.game.third;
    if (third?.view) return out.copy(third.crystalWorld).addScaledVector(this.game.player.forward(tmpB), Math.max(0, distance - 1.25) + 0.12);
    const ndc = tmpA.copy(this.crystalPos).project(this.camera);
    out.set(clamp(ndc.x, -0.8, 0.8), clamp(ndc.y, -0.7, 0.8), 0.5).unproject(camera).sub(camera.position).normalize();
    return out.multiplyScalar(distance).add(camera.position);
  }

  resize(aspect) {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld(true);
  }
}

const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const SHOULDER_R = new THREE.Vector3();
const SHOULDER_L = new THREE.Vector3();
