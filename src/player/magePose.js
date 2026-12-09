// Pose layout and the casting poses of all eighteen spells.
// A pose is one flat array so that any two can be blended. Hand positions and directions are
// relative to the chest (forward is -Z, the staff hand is +X); feet are relative to the ground.
export const F = {};
const LAYOUT = [
  // lower body
  ['hips', 3], ['hipsRot', 3], ['footR', 4], ['footL', 4], ['toeR', 1], ['toeL', 1], ['lift', 1], ['pitch', 1], ['roll', 1],
  // upper body
  ['chestRot', 3], ['head', 2], ['grip', 3], ['aim', 3], ['rPole', 3], ['lHand', 3], ['lFinger', 3], ['lPalm', 3], ['lPole', 3], ['curl', 1], ['spread', 1], ['two', 1],
];
let n = 0;
for (const [name, size] of LAYOUT) {
  F[name] = n;
  n += size;
}
export const SIZE = n;
export const UPPER = F.chestRot;
const SIZES = Object.fromEntries(LAYOUT);

// copy of `base` with the named fields replaced
export function pose(base, fields = {}) {
  const out = base ? Float32Array.from(base) : new Float32Array(SIZE);
  for (const key in fields) {
    const v = fields[key];
    if (SIZES[key] === 1) out[F[key]] = v;
    else out.set(v, F[key]);
  }
  return out;
}

export const IDLE = pose(null, {
  footR: [0.098, 0.06, 0.035, -0.14], footL: [-0.098, 0.06, -0.045, 0.2],
  grip: [0.285, -0.17, -0.13], aim: [0.1, 1, -0.07], rPole: [0.7, -0.3, 0.55],
  lHand: [-0.225, -0.31, -0.015], lFinger: [0.05, -1, -0.12], lPalm: [1, 0, 0.15], lPole: [-0.55, -0.2, 0.75], curl: 0.28, spread: 0.12,
});

// ---- free-hand shapes: [position, finger direction, palm direction, curl, spread]
const hand = (p, f, nrm, curl = 0.2, spread = 0.3) => ({ lHand: p, lFinger: f, lPalm: nrm, curl, spread });
const push = (p = [-0.12, 0.17, -0.45]) => hand(p, [0.05, 1, -0.15], [0, 0.1, -1], 0.05, 0.9);
const sky = (p = [-0.3, 0.55, -0.08]) => hand(p, [-0.15, 1, -0.05], [0.1, 0, -1], 0.08, 0.8);
const claw = (p = [-0.1, 0.13, -0.44]) => hand(p, [0.1, 0.75, -0.65], [0, -0.55, -0.83], 0.55, 1);
const cup = (p = [-0.06, 0.07, -0.34]) => hand(p, [0.7, 0.15, -0.7], [0.15, 1, 0.1], 0.32, 0.5);
const fist = (p) => hand(p, [0.1, 0.5, -0.86], [1, 0.1, 0], 1, 0);
const back = (p = [-0.34, -0.08, 0.17]) => hand(p, [-0.35, -0.55, 0.75], [0.3, -0.8, -0.4], 0.12, 0.7);
const wide = (p = [-0.5, 0.2, -0.06]) => hand(p, [-1, 0.25, -0.2], [0, 0.1, -1], 0.08, 1);
const low = (p = [-0.36, -0.17, -0.2]) => hand(p, [-0.2, -0.15, -1], [0, -1, 0.1], 0.15, 0.9);

// ---- stances
const bladed = { footR: [0.17, 0.06, 0.2, -0.6], footL: [-0.14, 0.06, -0.2, 0.12] };
const braced = { footR: [0.26, 0.06, 0.07, -0.42], footL: [-0.26, 0.06, -0.08, 0.42] };
const lunge = { footR: [0.15, 0.06, 0.34, -0.5], footL: [-0.14, 0.06, -0.34, 0.05] };
const tall = { footR: [0.09, 0.06, 0.05, -0.2], footL: [-0.09, 0.06, -0.04, 0.2] };

const make = (...parts) => pose(IDLE, Object.assign({}, ...parts));
const body = (yaw, pitch = 0, drop = 0, headPitch = 0) => ({ chestRot: [pitch, yaw, 0], hipsRot: [0, yaw * 0.35, 0], hips: [0, -drop, 0], head: [headPitch, -yaw * 0.6] });
const staff = (grip, aim, rPole = [0.8, -0.4, 0.4]) => ({ grip, aim, rPole });

// charge: held while gathering · wind: just before release · cast: at release · after: follow-through
// motion: small repeating movement of the staff while charging (x, y circle radius and speed)
export const SPELL_POSES = {
  fireball: {
    charge: make(bladed, body(-0.45, 0, 0.06), staff([0.35, 0.1, 0.1], [0.25, 0.85, 0.45]), hand([-0.08, 0.13, -0.45], [0.05, 0.2, -1], [0, -1, -0.1], 0.1, 0.6)),
    wind: make(bladed, body(-0.72, 0.08, 0.07), staff([0.36, 0.27, 0.2], [0.2, 0.75, 0.65]), claw([-0.12, 0.16, -0.42])),
    cast: make(lunge, body(0.38, -0.22, 0.11), staff([0.1, 0.12, -0.47], [-0.05, 0.3, -1]), back()),
  },
  meteor: {
    charge: make(braced, body(0, 0.14, 0.03, 0.34), staff([0.13, 0.48, -0.1], [0, 1, 0.12], [1, -0.2, 0.2]), sky(), { lPole: [-1, -0.2, 0.2] }),
    wind: make(braced, body(0, 0.28, 0, 0.42), staff([0.1, 0.55, 0.04], [0, 0.9, 0.45]), sky([-0.2, 0.57, 0.02])),
    cast: make(lunge, body(0.1, -0.45, 0.17, 0.15), staff([0.14, -0.02, -0.45], [0, 0.3, -1]), claw([-0.2, -0.14, -0.42])),
    motion: [0.015, 0.025, 2.2],
  },
  blackhole: {
    charge: make(braced, body(-0.1, -0.1, 0.11), staff([0.24, 0.01, -0.34], [-0.42, 0.75, -0.5]), claw()),
    wind: make(braced, body(-0.3, 0.05, 0.08), staff([0.33, 0.28, -0.2], [0.35, 0.85, -0.35]), claw([-0.3, 0.2, -0.36])),
    cast: make(braced, body(0.05, -0.2, 0.15), staff([0.13, 0.08, -0.45], [-0.5, 0.6, -0.62]), fist([-0.07, 0.11, -0.45])),
    motion: [0.05, 0.045, 3.4],
  },
  beam: {
    charge: make(lunge, body(-0.34, -0.06, 0.11), staff([0.22, -0.07, -0.16], [-0.13, 0.12, -1], [0.9, -0.5, 0.2]), cup(), { two: 1, lPole: [-0.9, -0.5, 0] }),
    wind: make(lunge, body(-0.45, 0.04, 0.09), staff([0.28, -0.03, -0.04], [-0.1, 0.16, -1]), { two: 1 }),
    cast: make(lunge, body(-0.16, -0.17, 0.14), staff([0.13, 0.03, -0.38], [-0.02, 0.05, -1], [0.9, -0.5, 0.1]), { two: 1, lPole: [-0.9, -0.5, 0] }),
  },
  lightning: {
    charge: make(tall, body(-0.1, 0.1, 0, 0.3), staff([0.23, 0.5, -0.1], [0.02, 1, -0.02], [1, 0, 0.3]), back([-0.38, -0.14, 0.1])),
    wind: make(tall, body(-0.28, 0.22, -0.02, 0.4), staff([0.22, 0.56, 0.07], [0.05, 0.9, 0.4]), back([-0.42, -0.06, 0.06])),
    cast: make(lunge, body(0.22, -0.24, 0.09), staff([0.12, 0.09, -0.48], [-0.02, -0.04, -1]), claw([-0.3, 0.02, -0.28])),
    motion: [0.006, 0.014, 13],
  },
  icestorm: {
    charge: make(braced, body(0.52, -0.04, 0.07), staff([-0.01, 0.05, -0.31], [-0.9, 0.45, 0.02]), cup([-0.22, 0.02, -0.27])),
    wind: make(braced, body(0.74, 0.02, 0.09), staff([-0.08, 0.1, -0.24], [-0.95, 0.2, 0.25]), cup([-0.3, 0.06, -0.16])),
    cast: make(braced, body(-0.46, -0.1, 0.08), staff([0.48, 0.1, -0.2], [1, 0.14, -0.22]), wide([-0.46, 0.08, -0.2])),
    motion: [0.03, 0.01, 2.6],
  },
  tornado: {
    charge: make(tall, body(0, 0.06, 0.01, 0.2), staff([0.18, 0.47, -0.1], [0.35, 0.9, -0.2], [1, -0.2, 0.2]), sky([-0.36, 0.2, -0.2])),
    wind: make(braced, body(-0.5, 0.05, 0.05), staff([0.36, 0.38, 0.02], [0.75, 0.65, 0.15]), wide([-0.44, 0.1, -0.1])),
    cast: make(braced, body(0.28, -0.12, 0.07), staff([0.2, 0.17, -0.42], [-0.1, 0.8, -0.6]), sky([-0.3, 0.4, -0.24])),
    motion: [0.12, 0.05, 6],
  },
  supernova: {
    charge: make(tall, body(0, 0.09, 0, 0.12), staff([0.14, 0.09, -0.33], [-0.18, 0.95, -0.22], [0.9, -0.5, 0.2]), cup([-0.09, 0.3, -0.34]), { lPole: [-0.9, -0.5, 0.2] }),
    wind: make(tall, body(0, 0.24, -0.02, 0.3), staff([0.47, 0.28, -0.08], [0.45, 0.9, 0]), wide([-0.47, 0.28, -0.08])),
    cast: make(lunge, body(0, -0.25, 0.1), staff([0.15, 0.17, -0.47], [-0.05, 0.45, -0.9]), push()),
    motion: [0.018, 0.018, 2],
  },
  rift: {
    charge: make(bladed, body(-0.55, 0.04, 0.09), staff([0.34, 0.36, 0.04], [0.5, 0.78, 0.38]), claw([-0.14, 0.1, -0.43])),
    wind: make(bladed, body(-0.78, 0.14, 0.07), staff([0.36, 0.44, 0.14], [0.45, 0.7, 0.55]), claw([-0.2, 0.2, -0.4])),
    cast: make(lunge, body(0.65, -0.3, 0.17), staff([-0.14, -0.15, -0.36], [-0.86, -0.18, -0.46], [0.6, -0.8, 0]), back()),
  },
  chains: {
    charge: make(bladed, body(-0.38, -0.05, 0.08), staff([0.35, -0.14, 0.08], [0.2, 0.62, 0.76]), fist([-0.12, 0.1, -0.45])),
    wind: make(bladed, body(-0.6, 0.1, 0.07), staff([0.34, 0.04, 0.16], [0.2, 0.7, 0.68]), fist([-0.16, 0.02, -0.24])),
    cast: make(lunge, body(0.35, -0.26, 0.12), staff([0.12, 0.1, -0.47], [-0.1, 0.32, -0.94]), claw([-0.18, 0.14, -0.46])),
    after: make(lunge, body(-0.55, 0.16, 0.17), staff([0.34, -0.08, 0.13], [0.25, 0.78, 0.58]), fist([-0.2, -0.03, -0.06]), { hips: [0, -0.17, 0.1], lPole: [-1, 0, 0.4] }),
  },
  crystal: {
    charge: make(braced, body(0, -0.24, 0.23, -0.05), staff([0.13, -0.02, -0.36], [0, 1, -0.03], [1, -0.3, 0.2]), { two: 1, lPole: [-1, -0.3, 0.2] }),
    wind: make(braced, body(0, 0.1, 0.05, 0.1), staff([0.12, 0.28, -0.28], [0, 1, 0.05]), { two: 1 }),
    cast: make(braced, body(0, -0.45, 0.36, 0.05), staff([0.11, -0.09, -0.4], [0, 1, -0.1]), { two: 1 }),
    after: make(braced, body(-0.15, 0.12, 0.05, 0.25), staff([0.24, -0.04, -0.34], [0.02, 1, -0.05]), sky([-0.3, 0.36, -0.28])),
    motion: [0, 0.035, 5],
  },
  blades: {
    charge: make(tall, body(0, 0.1, 0.01, 0.12), staff([0.46, 0.24, -0.08], [0.5, 0.86, -0.05]), wide([-0.46, 0.22, -0.08])),
    wind: make(braced, body(-0.2, 0.2, 0.04, 0.2), staff([0.36, 0.45, 0.04], [0.2, 0.9, 0.38]), sky([-0.4, 0.4, -0.04])),
    cast: make(lunge, body(0.2, -0.24, 0.12), staff([0.14, 0.14, -0.49], [-0.05, 0.08, -1]), wide([-0.4, 0.06, -0.24])),
    motion: [0.05, 0.015, 2.6],
  },
  prison: {
    charge: make(braced, body(0.12, -0.06, 0.09), staff([0.33, -0.04, -0.16], [0.08, 1, -0.1]), claw([-0.12, 0.16, -0.46])),
    wind: make(braced, body(0.3, -0.14, 0.13), staff([0.3, -0.1, -0.2], [0.05, 1, -0.2]), claw([-0.08, 0.02, -0.46])),
    cast: make(braced, body(-0.12, 0.12, 0.04, 0.2), staff([0.24, 0.12, -0.32], [-0.1, 0.98, -0.15]), fist([-0.1, 0.34, -0.4])),
  },
  serpent: {
    charge: make(braced, body(-0.12, -0.38, 0.27, 0.2), staff([0.3, -0.1, -0.3], [-0.15, -0.82, -0.55], [1, 0.1, 0.4]), low()),
    wind: make(braced, body(0.25, -0.55, 0.34, 0.3), staff([0.12, -0.18, -0.36], [-0.35, -0.85, -0.4]), low([-0.3, -0.24, -0.28])),
    cast: make(lunge, body(-0.15, 0.2, 0.02, 0.22), staff([0.21, 0.48, -0.18], [0, 1, -0.12], [1, -0.2, 0.2]), sky([-0.28, 0.48, -0.22])),
    motion: [0.11, 0.02, 3.4],
  },
  portal: {
    charge: make(bladed, body(-0.15, 0, 0.05), staff([0.19, 0.14, -0.4], [0, 0.72, -0.7]), cup([-0.12, 0.0, -0.3])),
    wind: make(bladed, body(-0.4, 0.1, 0.05), staff([0.34, 0.26, -0.2], [0.35, 0.85, -0.4]), cup([-0.14, 0.08, -0.26])),
    cast: make(lunge, body(0.15, -0.18, 0.09), staff([0.17, 0.13, -0.48], [-0.08, 0.5, -0.86]), push()),
    motion: [0.11, 0.11, 4.6],
  },
  rewind: {
    charge: make(tall, body(0.05, 0.06, 0.02, 0.1), staff([0.06, 0.03, -0.37], [0, 1, -0.05], [0.9, -0.5, 0.2]), push([-0.28, 0.18, -0.3])),
    wind: make(tall, body(-0.2, 0.05, 0.03), staff([0.34, 0.2, -0.24], [0.4, 0.9, -0.2]), push([-0.34, 0.1, -0.26])),
    cast: make(tall, body(0, 0.18, -0.02, 0.35), staff([0.17, 0.5, -0.14], [0, 1, 0], [1, -0.2, 0.2]), wide([-0.45, 0.32, -0.16])),
    motion: [-0.1, 0.1, 3],
  },
  mimic: {
    charge: make(braced, body(-0.08, -0.12, 0.09, -0.05), staff([0.23, -0.02, -0.33], [-0.38, 0.86, -0.32]), cup([-0.16, 0.01, -0.36])),
    wind: make(braced, body(0, 0.06, 0.1), staff([0.17, -0.01, -0.25], [-0.5, 0.82, -0.25]), cup([-0.09, 0.02, -0.24])),
    cast: make(lunge, body(0.12, -0.18, 0.1), staff([0.23, 0.11, -0.41], [-0.2, 0.7, -0.68]), cup([-0.09, 0.16, -0.5])),
    motion: [0.025, 0.02, 2.3],
  },
  collapse: {
    charge: make(braced, body(0, 0.12, 0.05, -0.08), staff([0.51, 0.19, -0.02], [0.82, 0.56, -0.05]), wide([-0.51, 0.19, -0.02])),
    wind: make(braced, body(0, 0.3, 0, 0.25), staff([0.45, 0.4, 0.06], [0.7, 0.7, 0.15]), wide([-0.45, 0.4, 0.06])),
    cast: make(braced, body(0, -0.24, 0.16, -0.1), staff([0.09, 0.11, -0.4], [-0.55, 0.83, -0.05], [1, -0.5, 0]), fist([-0.06, 0.12, -0.4])),
    motion: [0.012, 0.012, 17],
  },
};

// at full charge every release begins with the staff thrown high
export const HIGH = make(braced, body(0, 0.24, 0, 0.32), staff([0.14, 0.54, -0.02], [0, 0.95, 0.35], [1, -0.2, 0.2]), sky([-0.2, 0.52, -0.04]), { lPole: [-1, -0.2, 0.2] });
