// Shared geography of Starfall Vale. +x east, -z north. The player starts on the south bank.
import { fbm, noise2, smooth, lerp, clamp } from '../core/utils.js';
import {
  HOUSES, DWELLINGS, LAKE, ISLE, CASTLE, WIZARD, WINDMILL, PLAZA, HIGHCREST, WATCH, STARWATCH, COURT, ABBEY, FORT,
  SHRINE, FARMMILL, SILOS, PATHS, CLEARINGS, WHEAT, WILLOW_GREEN,
} from './sites.js';

export * from './sites.js';

export const HALF = 192;
export const PLAY = 180; // how far the player and the spells may wander
export const WATER_Y = -1.15;
export const SPAWN = { x: 1.5, z: 33, yaw: 0 };

export const riverZ = (x) => 8 + Math.sin(x * 0.045) * 4 + Math.sin(x * 0.013) * 3;
export const inLake = (x, z) => (x - LAKE.x) ** 2 + (z - LAKE.z) ** 2 < (LAKE.r + 2) ** 2;
export const inRiver = (x, z) => Math.abs(z - riverZ(x)) < 11 || inLake(x, z) || (Math.abs(x - 122) < 6 && z > 0 && z < 30);

const segDist = (x, z, ax, az, bx, bz) => {
  const dx = bx - ax, dz = bz - az;
  const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
  return [Math.hypot(x - ax - dx * t, z - az - dz * t), t];
};

// paths are looked up for every terrain vertex and grass blade, so they are bucketed
const BUCKET = 16;
const pathGrid = new Map();
for (const path of PATHS) {
  for (let i = 0; i < path.length - 1; i++) {
    const [ax, az] = path[i], [bx, bz] = path[i + 1];
    const seg = [ax, az, bx, bz];
    for (let gx = Math.floor((Math.min(ax, bx) - 6) / BUCKET); gx <= Math.floor((Math.max(ax, bx) + 6) / BUCKET); gx++) {
      for (let gz = Math.floor((Math.min(az, bz) - 6) / BUCKET); gz <= Math.floor((Math.max(az, bz) + 6) / BUCKET); gz++) {
        const k = gx * 1000 + gz;
        if (!pathGrid.has(k)) pathGrid.set(k, []);
        pathGrid.get(k).push(seg);
      }
    }
  }
}

export function pathDistance(x, z) {
  const list = pathGrid.get(Math.floor(x / BUCKET) * 1000 + Math.floor(z / BUCKET));
  let best = 99;
  if (list) for (const [ax, az, bx, bz] of list) best = Math.min(best, segDist(x, z, ax, az, bx, bz)[0]);
  return best;
}

// flat tops that settlements are built on
const FLATS = [
  { ...HIGHCREST, blend: 13 },
  { ...WATCH, blend: 12 },
  { x: COURT.x, z: COURT.z - 4, y: COURT.y, r: 36, blend: 18 },
  { ...ABBEY, r: 25, blend: 22 },
  { x: -123, z: 44, y: 0.6, r: 30, blend: 16 },
  { x: 6, z: 134, y: 0.5, r: 54, blend: 24 },
  { ...FORT, r: 23, blend: 18 },
  { ...SHRINE, r: 15, blend: 16 },
  { x: -96, z: 134, y: 1.6, r: 7, blend: 9 },
];

const BUMPS = [
  [84, -48, 20, 11], [-62, 96, 20, 8], [172, -34, 34, 22], [60, 92, 16, 6], [-174, -36, 36, 19],
  [-34, -156, 34, 16], [170, 92, 26, 13], [-170, 160, 40, 17], [96, -158, 30, 12], [-70, -66, 14, 6],
  [40, 62, 18, 4.5], [-86, 152, 22, 8], [126, -6, 16, 5],
];

const RAMPS = [
  { a: [-146, -30, 1.2], b: [-131, -60, HIGHCREST.y], w: 4.5 },
  { a: [-32, -91, 2], b: [-57, -99, WATCH.y], w: 4 },
];

function rawHeight(x, z) {
  const village = smooth(34, 52, Math.hypot(x, z + 8));
  let h = (fbm(x * 0.055 + 3.1, z * 0.055 + 7.7) - 0.47) * lerp(0.25, 4.2, village);
  // castle plateau
  const ox = Math.max(0, Math.abs(x) - 24), oz = Math.max(0, z + 38, -77 - z);
  h = lerp(h, CASTLE.y, 1 - smooth(0, 11, Math.hypot(ox, oz)));

  // broad rolling country beyond the old valley
  const wild = smooth(64, 104, Math.hypot(x, (z + 6) * 1.02));
  if (wild > 0) {
    h += wild * (fbm(x * 0.017 - 4.2, z * 0.017 + 9.4) - 0.44) * 17;
    h = Math.max(h, lerp(h, -0.2, wild));
  }
  for (const [bx, bz, r, height] of BUMPS) {
    const d = Math.hypot(x - bx, z - bz);
    if (d < r) {
      const k = 1 - smooth(r * 0.12, r, d);
      h += k * height * (0.72 + fbm(x * 0.085, z * 0.085) * 0.56);
    }
  }
  // Starwatch peak, ridged, with a level summit
  const pd = Math.hypot(x - STARWATCH.x, z - STARWATCH.z);
  if (pd < 56) {
    const k = 1 - smooth(9, 56, pd);
    const ridge = 1 - Math.abs(noise2(x * 0.11, z * 0.11) * 2 - 1);
    h = lerp(h, STARWATCH.y, k) + (ridge - 0.5) * 7 * k * smooth(9, 18, pd);
  }
  for (const f of FLATS) {
    const d = Math.hypot(x - f.x, z - f.z);
    if (d < f.r + f.blend) h = lerp(h, f.y, 1 - smooth(f.r, f.r + f.blend, d));
  }
  // the gorge under the viaduct
  const [gd] = segDist(x, z, -90, -58, -78, -134);
  if (gd < 11) h = lerp(h, 1.2 + noise2(x * 0.3, z * 0.3), 1 - smooth(3, 11, gd));
  for (const r of RAMPS) {
    const [d, t] = segDist(x, z, r.a[0], r.a[1], r.b[0], r.b[1]);
    if (d < r.w + 5) h = lerp(h, lerp(r.a[2], r.b[2], t), 1 - smooth(r.w, r.w + 5, d));
  }
  // mountains close the world in
  const m = Math.max(Math.abs(x), Math.abs(z));
  if (m > 166) {
    const k = (m - 166) / 26;
    h += k * k * 26 + (fbm(x * 0.07, z * 0.07) - 0.4) * 12 * clamp(k * 1.6, 0, 1);
  }
  return h;
}

// buildings stand on level pads; bucketed for speed
const PADS = [];
const padGrid = new Map();
function pad(x, z, r, blend, y) {
  const p = { x, z, r, blend, y: y ?? rawHeight(x, z) };
  const i = PADS.push(p) - 1;
  const reach = r + blend;
  for (let gx = Math.floor((x - reach) / BUCKET); gx <= Math.floor((x + reach) / BUCKET); gx++) {
    for (let gz = Math.floor((z - reach) / BUCKET); gz <= Math.floor((z + reach) / BUCKET); gz++) {
      const k = gx * 1000 + gz;
      if (!padGrid.has(k)) padGrid.set(k, []);
      padGrid.get(k).push(i);
    }
  }
}
for (const h of HOUSES) pad(h.x, h.z, 4.6, 4);
for (const h of DWELLINGS) if (h.kind !== 'stilt') pad(h.x, h.z, Math.max(h.w, h.d) * 0.72, 4);
pad(PLAZA.x, PLAZA.z, 9, 6, 0);
pad(WILLOW_GREEN.x, WILLOW_GREEN.z, 7, 6, 0.6);
pad(WIZARD.x, WIZARD.z, 6, 8, WIZARD.y);
pad(WINDMILL.x, WINDMILL.z, 5.5, 11, WINDMILL.y);
pad(FARMMILL.x, FARMMILL.z, 5, 8, 0.7);
for (const s of SILOS) pad(s.x, s.z, 3, 3, 0.5);
pad(1.5, 33, 6, 6, 0.05);

export function baseHeight(x, z) {
  let h = rawHeight(x, z);
  const near = padGrid.get(Math.floor(x / BUCKET) * 1000 + Math.floor(z / BUCKET));
  if (near) {
    for (const i of near) {
      const p = PADS[i];
      const d = Math.hypot(x - p.x, z - p.z);
      if (d < p.r + p.blend) h = lerp(h, p.y, 1 - smooth(p.r, p.r + p.blend, d));
    }
  }
  // Mirrormere
  const ld = Math.hypot(x - LAKE.x, z - LAKE.z);
  if (ld < LAKE.r + 18) {
    h = lerp(h, 0.35, 1 - smooth(LAKE.r + 4, LAKE.r + 18, ld));
    if (ld < LAKE.r + 3) h = lerp(-3.5 + fbm(x * 0.2, z * 0.2) * 0.6, h, smooth(LAKE.r - 10, LAKE.r + 3, ld));
    const id = Math.hypot(x - ISLE.x, z - ISLE.z);
    if (id < ISLE.r + 6) h = lerp(h, 0.45, 1 - smooth(ISLE.r - 1, ISLE.r + 6, id));
  }
  // river, and the channel that feeds the lake
  let rd = Math.abs(z - riverZ(x));
  if (z > riverZ(x) && z < LAKE.z - LAKE.r + 8) rd = Math.min(rd, Math.abs(x - 122) + 1.2);
  if (rd < 7.2) {
    const bed = -3.1 + fbm(x * 0.3, z * 0.3) * 0.5;
    h = lerp(bed, h, smooth(3.4, 7.2, rd));
  }
  return h;
}

export function inWheat(x, z, margin = 0) {
  for (const f of WHEAT) {
    const c = Math.cos(f.yaw), s = Math.sin(f.yaw);
    const dx = x - f.x, dz = z - f.z;
    if (Math.abs(dx * c - dz * s) < f.w / 2 + margin && Math.abs(dx * s + dz * c) < f.d / 2 + margin) return true;
  }
  return false;
}

export function inClearing(x, z, margin = 0) {
  for (const c of CLEARINGS) {
    if (Math.abs(x - c.x) < c.r + margin && Math.abs(z - c.z) < c.r + margin && Math.hypot(x - c.x, z - c.z) < c.r + margin) return true;
  }
  return x > CASTLE.x0 - margin && x < CASTLE.x1 + margin && z > CASTLE.z0 - margin && z < CASTLE.z1 + margin;
}
