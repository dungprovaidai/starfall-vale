// Turns what the player is doing into a pose: breathing idle, walk and run cycles whose feet
// stay planted, jump, fall and landing, hover and cruising flight, then charging and casting
// laid over the top. Casting reads the same clock as the first-person view, so the spell
// leaves the staff on the same frame the mage strikes.
import { F, SIZE, UPPER, pose, IDLE, SPELL_POSES, HIGH } from './magePose.js';
import { clamp, damp, lerp, smooth, noise2, TAU } from '../core/utils.js';

const ramp = (x, a, b) => smooth(a, b, x);
const mix = (out, a, b, t, from = 0, to = SIZE) => {
  for (let i = from; i < to; i++) out[i] = a[i] + (b[i] - a[i]) * t;
  return out;
};
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

const RISE = pose(IDLE, {
  footR: [0.11, 0.17, 0.12, -0.15], footL: [-0.1, 0.42, -0.14, 0.12], toeR: -0.75, toeL: -0.35, chestRot: [0.08, 0, 0], head: [0.08, 0],
  grip: [0.36, -0.04, -0.12], aim: [0.26, 0.92, 0.28], lHand: [-0.42, -0.02, -0.14], lFinger: [-0.7, 0.1, -0.7], lPalm: [0, -1, 0], spread: 0.8, curl: 0.15,
});
const FALL = pose(IDLE, {
  footR: [0.15, 0.1, -0.05, -0.2], footL: [-0.16, 0.22, 0.1, 0.25], toeR: -0.35, toeL: -0.55, chestRot: [-0.06, 0, 0], head: [-0.15, 0],
  grip: [0.42, 0.09, -0.08], aim: [0.34, 0.92, 0.15], lHand: [-0.46, 0.16, -0.02], lFinger: [-0.9, 0.35, -0.2], lPalm: [0, -1, 0], spread: 1, curl: 0.1,
});
const HOVER = pose(IDLE, {
  footR: [0.085, 0.21, 0.11, -0.12], footL: [-0.075, 0.09, -0.02, 0.16], toeR: -0.85, toeL: -0.65, chestRot: [0.04, 0, 0],
  grip: [0.37, -0.15, -0.17], aim: [0.34, 0.9, -0.24], lHand: [-0.38, -0.17, -0.12], lFinger: [-0.5, -0.5, -0.7], lPalm: [0.1, -0.9, -0.3], spread: 0.8, curl: 0.15,
});
const CRUISE = pose(IDLE, {
  footR: [0.085, 0.1, 0.07, -0.05], footL: [-0.085, 0.2, 0.22, 0.05], toeR: -1.1, toeL: -1.2, chestRot: [0.16, 0, 0], head: [0.74, 0],
  grip: [0.27, -0.12, -0.2], aim: [0.06, 1, -0.06], rPole: [0.8, -0.4, 0.5], lHand: [-0.25, -0.3, 0.09], lFinger: [-0.1, -1, 0.3], lPalm: [0.8, 0, 0.6], spread: 0.2, curl: 0.25,
});
// staff trailing for the run, flat out behind for the sprint
const RUN = pose(IDLE, { grip: [0.33, -0.17, -0.02], aim: [0.2, 0.6, 0.78], rPole: [0.5, -0.1, 0.9], lPole: [-0.4, -0.1, 0.9], curl: 0.6 });
const SPRINT = pose(IDLE, {
  grip: [0.36, -0.18, 0.08], aim: [0.14, 0.25, 0.96], rPole: [0.7, 0.2, 0.7],
  lHand: [-0.33, -0.17, 0.2], lFinger: [-0.2, -0.45, 0.87], lPalm: [0.7, -0.6, -0.1], lPole: [-0.8, 0.3, 0.5], curl: 0.3, spread: 0.5,
});

export class MageAnimator {
  constructor(game, mage) {
    this.game = game;
    this.mage = mage;
    this.current = Float32Array.from(IDLE);
    this.base = new Float32Array(SIZE);
    this.tmp = new Float32Array(SIZE);
    this.cast = new Float32Array(SIZE);
    this.target = new Float32Array(SIZE);
    this.yaw = 0;
    this.time = 0;
    this.air = 0;
    this.fly = 0;
    this.move = 0;
    this.overlay = 0;
    this.lastClip = null;
    this.blinkAt = 2;
    this.charged = 0;
  }

  // walk and run cycle. Phase comes from the footstep clock, so feet strike as the steps sound
  locomotion(out, speed, mx, mz) {
    const p = this.game.player;
    const run = ramp(speed, 3, 6.5), sprint = ramp(speed, 7, 10.5);
    const phase = p.bobPhase / TAU;
    const freq = (4.2 + speed * (speed < 3.2 ? 1.7 : 0.75)) / TAU;
    const duty = lerp(0.6, 0.34, run);
    const stride = Math.min((speed * duty) / freq, 0.98);
    const forward = clamp(-mz, -1, 1);
    mix(out, IDLE, RUN, run);
    mix(out, out, SPRINT, sprint * Math.max(0, forward));
    for (const [at, toe, sx, offset] of [[F.footR, F.toeR, 1, 0], [F.footL, F.toeL, -1, 0.5]]) {
      const q = (phase + offset + 10) % 1;
      let along, y = 0.06, pitch = 0;
      if (q < duty) {
        const s = q / duty;
        along = stride * (0.5 - s);
        pitch = s < 0.15 ? (0.15 - s) * 2 : s > 0.7 ? -(s - 0.7) * 2.2 : 0;
      } else {
        const s = (q - duty) / (1 - duty);
        along = stride * (-0.5 + ramp(s, 0, 1));
        const lift = Math.sin(Math.PI * s);
        // a runner's heel kicks up behind before the knee drives through
        y += lift * lerp(0.085, 0.2, run) + run * Math.sin(Math.PI * Math.min(1, s * 1.5)) * (0.1 + sprint * 0.08);
        pitch = lerp(-0.75 - run * 0.5, 0.3, ramp(s, 0, 1));
      }
      out[at] = sx * lerp(0.085, 0.07, run) + mx * along;
      out[at + 1] = y;
      out[at + 2] = mz * along - run * forward * 0.04;
      out[at + 3] = -sx * 0.06 - mx * 0.3 * Math.sign(forward || 1);
      out[toe] = pitch * forward;
    }
    const s = Math.sin(phase * TAU), c2 = Math.cos(phase * TAU * 2);
    out[F.hips] = s * 0.018 * (1 - run);
    out[F.hips + 1] = lerp(-0.015 + c2 * -0.018, -0.07 - c2 * 0.032, run) - sprint * 0.03;
    out[F.hipsRot + 1] = Math.cos(phase * TAU) * (0.1 + run * 0.08);
    out[F.hipsRot + 2] = s * 0.045 * (1 - run * 0.6);
    const lean = (0.05 + run * 0.15 + sprint * 0.2) * forward;
    out[F.chestRot] = -lean + c2 * 0.012;
    out[F.chestRot + 1] = -Math.cos(phase * TAU) * (0.16 + run * 0.12);
    out[F.chestRot + 2] = -mx * 0.08;
    out[F.head] = lean * 0.75;
    out[F.head + 1] = -out[F.chestRot + 1] * 0.7;
    // arms counter the legs
    const swing = Math.cos(phase * TAU);
    const free = 1 - sprint * Math.max(0, forward);
    out[F.lHand + 2] += swing * (0.16 + run * 0.1) * free;
    out[F.lHand + 1] += (Math.max(0, -swing) * 0.07 + run * 0.16) * free;
    out[F.lHand] += run * 0.02;
    out[F.lFinger + 2] += (-0.25 + swing * 0.5) * free - run * 0.5 * free;
    out[F.grip + 2] -= swing * (0.05 + run * 0.05);
    out[F.grip + 1] += Math.abs(swing) * 0.015 + run * 0.02;
    return out;
  }

  // everything below the magic: standing, moving, airborne, flying
  basePose(dt, out) {
    const p = this.game.player;
    const v = p.velocity;
    const speed = Math.hypot(v.x, v.z);
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    // velocity in the mage's own frame: x to the right, z backwards
    const lx = v.x * cy - v.z * sy, lz = v.x * sy + v.z * cy;
    const inv = 1 / Math.max(0.01, speed);
    const grounded = p.grounded && !p.flying;
    this.air = damp(this.air, grounded || p.flying ? 0 : 1, grounded ? 16 : 9, dt);
    this.fly = damp(this.fly, p.flying ? 1 : 0, 6, dt);
    this.move = damp(this.move, grounded ? ramp(speed, 0.2, 1.8) : 0, 10, dt);

    // idle: breath, a slow shift of weight, a glance about
    const t = this.time;
    const breath = Math.sin(t * 1.9);
    out.set(IDLE);
    out[F.hips] = Math.sin(t * 0.43) * 0.014;
    out[F.hips + 1] = -0.012 + breath * 0.0035;
    out[F.hipsRot + 2] = Math.sin(t * 0.43) * 0.025;
    out[F.chestRot] = breath * 0.016;
    out[F.chestRot + 1] = Math.sin(t * 0.31) * 0.05;
    out[F.head] = -breath * 0.012;
    out[F.grip + 1] += breath * 0.005;
    out[F.lHand + 1] += breath * 0.006;
    out[F.lHand] -= breath * 0.003;

    if (this.move > 0.002) mix(out, out, this.locomotion(this.tmp, speed, lx * inv, lz * inv), this.move);
    if (this.air > 0.002) mix(out, out, mix(this.tmp, FALL, RISE, ramp(v.y, -4, 3)), this.air);
    if (this.fly > 0.002) {
      const ahead = ramp(-lz, 3, 17);
      mix(this.tmp, HOVER, CRUISE, ahead);
      const q = this.tmp;
      const bob = Math.sin(t * 2.2);
      q[F.hips + 1] += bob * 0.02 * (1 - ahead);
      q[F.footR + 1] += Math.sin(t * 2.2 - 1) * 0.025;
      q[F.footL + 1] += Math.sin(t * 2.2 - 2.1) * 0.025;
      q[F.lHand + 1] += bob * 0.02 * (1 - ahead);
      // legs stream behind a climb, reach down into a dive
      const climb = clamp(v.y / 14, -1, 1);
      q[F.toeR] -= Math.max(0, climb) * 0.3;
      q[F.toeL] -= Math.max(0, climb) * 0.3;
      q[F.lHand + 1] -= climb * 0.12 * (1 - ahead);
      q[F.pitch] = -ahead * 1.12 + clamp(Math.atan2(v.y, speed + 4), -0.8, 0.8) * ahead * 0.85 - clamp(-lz * 0.03, -0.18, 0.18) * (1 - ahead);
      q[F.roll] = clamp(-lx * 0.028 - this.turn * 0.09 * ahead, -0.55, 0.55);
      mix(out, out, q, this.fly);
    }
    // absorb the landing
    const dip = Math.max(0, p.landDip);
    if (dip > 0.001) {
      out[F.hips + 1] -= dip * 0.75;
      out[F.chestRot] -= dip * 0.8;
      out[F.lHand] -= dip * 0.4;
      out[F.grip] += dip * 0.2;
    }
    return speed;
  }

  // the charge or the cast being performed, or null
  spellPose(dt) {
    const g = this.game;
    const vm = g.viewmodel;
    const out = this.cast;
    const clip = vm.clip;
    if (vm.charging) {
      const set = SPELL_POSES[vm.charging];
      const stage = vm.stage, full = vm.chargeAmount, time = vm.chargeTime;
      mix(out, IDLE, set.charge, ramp(time, 0, 0.28));
      // each stage digs in: wider, lower, arms further out, then she rises off the ground
      const k = stage / 4;
      out[F.footR] *= 1 + k * 0.28;
      out[F.footL] *= 1 + k * 0.28;
      out[F.hips + 1] -= k * 0.055;
      out[F.grip] *= 1 + k * 0.14;
      out[F.grip + 1] += k * 0.035;
      out[F.lHand] *= 1 + k * 0.14;
      out[F.chestRot] += (stage >= 3 ? 0.07 : 0) - full * 0.03;
      out[F.chestRot + 1] *= 1 + k * 0.25;
      if (set.motion) {
        const [mx, my, rate] = set.motion;
        const a = time * rate * (1 + k * 0.5), amp = 0.5 + k * 0.7;
        out[F.grip] += Math.cos(a) * mx * amp;
        out[F.grip + 1] += Math.sin(a) * my * amp;
        out[F.aim] += Math.cos(a) * mx * amp * 1.6;
        out[F.lHand + 1] += Math.sin(a + 1.4) * my * amp * 0.5;
        out[F.chestRot + 1] += Math.cos(a) * mx * amp * 0.5;
      }
      const shake = stage >= 2 ? (stage - 1) * 0.0034 : 0;
      for (const at of [F.grip, F.grip + 1, F.lHand, F.lHand + 1, F.hips]) out[at] += (noise2(time * 21, at) - 0.5) * shake * 2;
      this.charged = damp(this.charged, stage >= 4 ? 1 : 0, 3.2, dt);
      if (this.charged > 0.01) {
        const c = this.charged;
        out[F.lift] = c * (0.34 + Math.sin(time * 2.6) * 0.035);
        out[F.footR + 1] += c * 0.06;
        out[F.footL + 1] += c * 0.2;
        out[F.footR] *= 1 - c * 0.45;
        out[F.footL] *= 1 - c * 0.45;
        out[F.toeR] = -c * 0.75;
        out[F.toeL] = -c * 0.9;
        out[F.hips + 1] += c * 0.06;
        out[F.chestRot] += c * 0.1;
      }
      return { rate: 15 };
    }
    this.charged = damp(this.charged, 0, 8, dt);
    if (clip) {
      const set = SPELL_POSES[clip.name];
      const def = clip.def;
      const time = clip.t + dt * clip.speed; // where the clip will be this frame
      const release = def.release;
      const big = clip.stage >= 4;
      const wind = big ? HIGH : set.wind;
      const from = clip.stage > 0 ? set.charge : IDLE;
      const hold = release + Math.min(0.2, (def.duration - release) * 0.35);
      if (time < release * 0.68) mix(out, from, wind, ramp(time, 0, release * 0.68));
      else if (time < release) mix(out, wind, set.cast, ((time - release * 0.68) / (release * 0.32)) ** 1.6);
      else if (set.after) mix(out, set.cast, set.after, ramp(time, release + 0.08, release + 0.34));
      else out.set(set.cast);
      // heavier casts overshoot
      if (time >= release) {
        const punch = Math.exp(-(time - release) * 9) * clip.stage * 0.035;
        out[F.chestRot] -= punch;
        out[F.hips + 2] -= punch * 0.4;
        out[F.hips + 1] -= punch * 0.5;
      }
      const fadeFrom = set.after ? release + 0.42 : hold;
      return { rate: time >= release * 0.68 ? 38 : 20, weight: 1 - ramp(time, fadeFrom, def.duration), snap: !clip.released && time >= release };
    }
    if (vm.sustain > 0) {
      const set = SPELL_POSES.beam;
      out.set(set.cast);
      const s = 0.004 + (vm.sustainPower || 0) * 0.002;
      out[F.grip] += (noise2(this.time * 34, 1) - 0.5) * s * 2;
      out[F.grip + 1] += (noise2(this.time * 34, 7) - 0.5) * s * 2;
      out[F.hips + 2] += (vm.sustainPower || 0) * 0.015;
      return { rate: 26 };
    }
    return null;
  }

  // heading: where she moves, or where you aim while drawing and casting
  heading(dt, aiming, visible) {
    const p = this.game.player;
    const v = p.velocity;
    const speed = Math.hypot(v.x, v.z);
    let want = this.yaw, rate = 11;
    if (!visible) {
      this.yaw = p.yaw;
      this.turn = 0;
      return;
    }
    if (aiming) {
      want = p.yaw;
      rate = 20;
    } else if (speed > (p.flying ? 2.5 : 0.9)) want = Math.atan2(-v.x, -v.z);
    const diff = wrap(want - this.yaw);
    const step = diff * (1 - Math.exp(-rate * dt));
    this.yaw = wrap(this.yaw + step);
    this.turn = damp(this.turn || 0, step / Math.max(dt, 1e-3), 6, dt);
  }

  update(dt, visible) {
    this.time += dt;
    const g = this.game;
    const p = g.player;
    const vm = g.viewmodel;
    const aiming = !!(vm.charging || (vm.clip && vm.clip.t < vm.clip.def.release + 0.4) || vm.sustain > 0);
    this.heading(dt, aiming, visible);
    const speed = this.basePose(dt, this.base);
    const spell = this.spellPose(dt);
    const out = this.target;
    out.set(this.base);
    this.overlay = damp(this.overlay, spell ? spell.weight ?? 1 : 0, spell ? 22 : 8, dt);
    if (spell) this.spellRate = spell.rate;
    if (this.overlay > 0.003) {
      const w = this.overlay;
      // moving or airborne legs keep their own business
      const planted = (1 - this.move) * (1 - this.air) * (1 - this.fly);
      mix(this.tmp, this.base, this.cast, w);
      mix(out, this.base, this.tmp, 1, UPPER, SIZE);
      mix(out, this.base, this.tmp, planted, 0, UPPER);
      out[F.lift] = this.tmp[F.lift];
      out[F.chestRot + 1] += (1 - planted) * w * this.cast[F.hipsRot + 1] * 0.6;
      // stand up out of the flight lean to take aim
      out[F.pitch] = this.base[F.pitch] * (1 - w * 0.75);
      out[F.head] = lerp(out[F.head], this.cast[F.head], w * this.fly);
      const pitch = clamp(p.pitch, -1.1, 1.1) * w;
      out[F.chestRot] += pitch * 0.5;
      out[F.head] += pitch * 0.3;
    } else if (speed < 0.5 && visible) {
      // at rest she looks where you look, if she can without straining
      const diff = wrap(p.yaw - this.yaw);
      const k = Math.abs(diff) < 1.5 ? 1 : 0;
      out[F.head + 1] += clamp(diff, -0.9, 0.9) * k * 0.85;
      out[F.head] += clamp(p.pitch, -0.5, 0.5) * k * 0.6;
    }

    // ease towards the target; feet and releases follow tightly
    const c = this.current;
    const upper = this.overlay > 0.01 ? this.spellRate || 16 : 14;
    const k = 1 - Math.exp(-upper * dt), kl = 1 - Math.exp(-(this.move > 0.3 ? 40 : 15) * dt);
    if (spell?.snap) c.set(out);
    else {
      for (let i = 0; i < UPPER; i++) c[i] += (out[i] - c[i]) * kl;
      for (let i = UPPER; i < SIZE; i++) c[i] += (out[i] - c[i]) * k;
    }
    this.followGround(dt);
    const m = this.mage;
    m.group.position.copy(p.position);
    m.group.rotation.set(0, this.yaw, 0);
    m.apply(this.posed);

    // expression
    this.blinkAt -= dt;
    if (this.blinkAt < -0.12) this.blinkAt = 1.8 + Math.random() * 3.4;
    const mood = (vm.charging && vm.stage >= 2) || (vm.clip && vm.clip.t < vm.clip.def.release + 0.35) || vm.sustain > 0 ? 'fierce' : this.blinkAt < 0 ? 'blink' : 'open';
    if (m.faceMat.map !== m.faces[mood]) m.faceMat.map = m.faces[mood];
  }

  // set each foot on the slope or stair beneath it
  followGround(dt) {
    const g = this.game;
    const p = g.player;
    const posed = (this.posed ||= new Float32Array(SIZE));
    posed.set(this.current);
    const planted = p.grounded && !p.flying;
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    this.footY ||= [0, 0];
    let low = 0;
    [F.footR, F.footL].forEach((at, i) => {
      let rise = 0;
      if (planted) {
        const x = p.position.x + posed[at] * cy + posed[at + 2] * sy;
        const z = p.position.z - posed[at] * sy + posed[at + 2] * cy;
        const d = g.terrain.height(x, z) - p.position.y;
        // only when she is standing on the terrain itself, not on masonry above it
        if (Math.abs(g.terrain.height(p.position.x, p.position.z) - p.position.y) < 0.25) rise = clamp(d, -0.22, 0.24);
      }
      this.footY[i] = damp(this.footY[i], rise, 18, dt);
      posed[at + 1] += this.footY[i];
      low = Math.min(low, this.footY[i]);
    });
    posed[F.hips + 1] += low;
  }
}
