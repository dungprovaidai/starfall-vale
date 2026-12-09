// Where everything stands. Pure data, shared by the terrain, the builders and the vegetation.
// +x east, -z north. The original village sits at the origin; the wider realm surrounds it.

export const HOUSES = [
  { x: -13.5, z: -7.5, yaw: Math.PI / 2, w: 6.2, d: 5, roof: 0xc4586a, wall: 0xf2e3c6 },
  { x: -14, z: -19.5, yaw: Math.PI / 2, w: 5.6, d: 5, roof: 0x4f6fb5, wall: 0xf6ead4 },
  { x: 13.5, z: -7.5, yaw: -Math.PI / 2, w: 6, d: 5, roof: 0x7a58a8, wall: 0xf4e6d8 },
  { x: 14.5, z: -20.5, yaw: -Math.PI / 2, w: 6.6, d: 5.2, roof: 0xc96a4e, wall: 0xefe2c4 },
  { x: -25.5, z: -15, yaw: Math.PI / 2, w: 5.4, d: 4.6, roof: 0x3f8f8c, wall: 0xf3e4ca },
  { x: 25.5, z: -11, yaw: -Math.PI / 2, w: 5.4, d: 4.6, roof: 0xc4586a, wall: 0xf8ecd6 },
  { x: -12.5, z: -29.5, yaw: 0, w: 5.8, d: 4.4, roof: 0x7a58a8, wall: 0xf1e1c8 },
  { x: 12.5, z: -29.5, yaw: 0, w: 5.8, d: 4.4, roof: 0x4f6fb5, wall: 0xf4e8cc },
  { x: -17, z: 25, yaw: Math.PI / 2 + 0.25, w: 5.6, d: 4.6, roof: 0xc96a4e, wall: 0xf5e7cf },
  { x: 18, z: 25.5, yaw: -Math.PI / 2 - 0.2, w: 5.2, d: 4.6, roof: 0x3f8f8c, wall: 0xf2e5cd },
];

// Buildings of the outer villages. `kind` picks the builder.
export const DWELLINGS = [
  // Willowbrook, on the western bank
  { kind: 'cottage', x: -135, z: 29, yaw: 0.55, w: 6, d: 4.8, roof: 0x4d8f6a, wall: 0xcdbfae },
  { kind: 'house', x: -120.5, z: 24.5, yaw: 0.12, w: 6.6, d: 5, roof: 0x3f8f8c, wall: 0xf4ecd2 },
  { kind: 'tall', x: -106, z: 29.5, yaw: -0.55, w: 4.8, d: 4.8, roof: 0x2f6f7a, wall: 0xefe0c8 },
  { kind: 'cottage', x: -140, z: 44, yaw: 1.5, w: 5.4, d: 4.6, roof: 0x8a8f4a, wall: 0xc9b6b2 },
  { kind: 'house', x: -103.5, z: 44.5, yaw: -1.42, w: 5.8, d: 4.8, roof: 0x4d8f6a, wall: 0xf6e8d0 },
  { kind: 'long', x: -128, z: 58.5, yaw: 2.95, w: 9.4, d: 5.2, roof: 0x7a8a46, wall: 0x9a6a48 },
  { kind: 'cottage', x: -110, z: 59, yaw: -2.45, w: 5.6, d: 4.4, roof: 0x3f8f8c, wall: 0xd4c4b4 },
  { kind: 'chapel', x: -149, z: 59, yaw: 2.25, w: 6, d: 9, roof: 0x45628f, wall: 0xcfc4d6 },
  // Mirrormere, around the lake
  { kind: 'stilt', x: 91.5, z: 40, yaw: Math.PI / 2, w: 5.4, d: 4.8, roof: 0x4a86d8, wall: 0xb9895f },
  { kind: 'stilt', x: 89.5, z: 61, yaw: Math.PI / 2 + 0.15, w: 5.8, d: 4.6, roof: 0x5a6fc0, wall: 0xc2946a },
  { kind: 'stilt', x: 97, z: 76, yaw: 2.35, w: 5, d: 4.6, roof: 0x3f7fb0, wall: 0xaf7f58 },
  { kind: 'house', x: 74, z: 34, yaw: 1.3, w: 6.2, d: 5, roof: 0x4a86d8, wall: 0xf6f1e4 },
  { kind: 'cottage', x: 72, z: 51, yaw: 1.75, w: 5.4, d: 4.4, roof: 0x6a78b8, wall: 0xe0d8d4 },
  { kind: 'tall', x: 76, z: 68.5, yaw: 2.0, w: 4.6, d: 4.6, roof: 0x35629a, wall: 0xf2eee2 },
  { kind: 'house', x: 89, z: 93, yaw: 2.7, w: 6, d: 4.8, roof: 0x5a6fc0, wall: 0xf4ecdc },
  { kind: 'cottage', x: 108, z: 96.5, yaw: Math.PI, w: 5.8, d: 4.6, roof: 0x3f7fb0, wall: 0xd8d0d6 },
  { kind: 'long', x: 66, z: 84, yaw: 2.35, w: 8.6, d: 5, roof: 0x44649c, wall: 0x93664a },
  { kind: 'house', x: 128, z: 98, yaw: -2.9, w: 5.6, d: 4.6, roof: 0x4a86d8, wall: 0xf3e9d8 },
  // Goldfields farmsteads
  { kind: 'house', x: -8, z: 111, yaw: 0.35, w: 6.4, d: 5, roof: 0xd8a844, wall: 0xf6e4c2 },
  { kind: 'cottage', x: -37, z: 135, yaw: 1.25, w: 6, d: 4.8, roof: 0xc8943c, wall: 0xcbb59a },
  { kind: 'house', x: 25, z: 144, yaw: -2.75, w: 6, d: 4.8, roof: 0xd89a3c, wall: 0xf5e6cc },
  { kind: 'barn', x: 23, z: 112, yaw: -0.4, w: 9, d: 7, roof: 0x8a4a3c, wall: 0xb0563f },
  { kind: 'barn', x: -17, z: 147, yaw: 1.7, w: 8, d: 6.4, roof: 0x6e5a48, wall: 0xa86a42 },
  { kind: 'barn', x: 46, z: 133, yaw: 2.35, w: 8.4, d: 6.6, roof: 0x82483a, wall: 0x9c5a3e },
];

export const WHEAT = [
  { x: 4, z: 127, w: 24, d: 15, yaw: 0.08 },
  { x: 42, z: 154, w: 24, d: 16, yaw: -0.2 },
  { x: -34, z: 157, w: 24, d: 14, yaw: 0.25 },
  { x: 7, z: 164, w: 28, d: 11, yaw: -0.04 },
  { x: 54, z: 109, w: 17, d: 18, yaw: 0.5 },
  { x: -42, z: 116, w: 16, d: 12, yaw: -0.35 },
];

export const LAKE = { x: 122, z: 54, r: 32 };
export const ISLE = { x: 129, z: 50, r: 7.5 };

export const CASTLE = { y: 3, x0: -18, x1: 18, z0: -72, z1: -41 };
export const WIZARD = { x: 40, z: -22, y: 1.8, r: 3.1 };
export const WINDMILL = { x: -44, z: -17, y: 3.4, r: 3 };
export const PLAZA = { x: 0, z: -14, r: 10.5 };

export const HIGHCREST = { x: -122, z: -80, y: 15, r: 27 };
export const WATCH = { x: -62, z: -100, y: 15, r: 11 };
export const VIADUCT = { ax: -97.5, az: -87.8, bx: -71.5, bz: -96.2, y: 15 };
export const STARWATCH = { x: -146, z: -148, y: 34 };
export const COURT = { x: 40, z: -132, y: 2.2 };
export const ABBEY = { x: 128, z: -108, y: 9 };
export const FORT = { x: 122, z: 134, y: 5 };
export const SHRINE = { x: -114, z: 120, y: 1.4 };
export const FARMMILL = { x: -33, z: 106 };
export const SILOS = [{ x: 33, z: 106.5 }, { x: 38.5, z: 111 }];
export const WILLOW_GREEN = { x: -121, z: 42, r: 8 };

export const BRIDGE_X = 0;
export const WOODBRIDGE_X = -36;
export const BRIDGES = [
  { x: 0, kind: 'stone' },
  { x: -36, kind: 'wood' },
  { x: -112, kind: 'stone' },
  { x: 76, kind: 'wood' },
  { x: 152, kind: 'stone' },
];

// small landmarks in the country between settlements
export const LANDMARKS = [
  { kind: 'brokenTower', x: 62, z: -72 },
  { kind: 'stones', x: -72, z: -34, r: 6 },
  { kind: 'brokenChapel', x: -66, z: 62, yaw: 0.5 },
  { kind: 'arches', x: 52, z: 66, yaw: 0.9 },
  { kind: 'brokenTower', x: -24, z: 82 },
  { kind: 'stones', x: 62, z: 108, r: 5 },
  { kind: 'arches', x: -150, z: 12, yaw: -0.4 },
  { kind: 'brokenTower', x: 150, z: -150 },
  { kind: 'stones', x: -160, z: 96, r: 7 },
  { kind: 'brokenChapel', x: 150, z: -40, yaw: -1.1 },
  { kind: 'arches', x: 70, z: 164, yaw: 0.2 },
  { kind: 'brokenChapel', x: -40, z: -128, yaw: 2.4 },
  { kind: 'brokenTower', x: 100, z: -60 },
  { kind: 'stones', x: 2, z: -108, r: 6 },
  { kind: 'arches', x: -84, z: 84, yaw: 1.9 },
  { kind: 'brokenTower', x: 160, z: 160 },
];

export const REGIONS = [
  { name: 'Starfall Village', x: 0, z: -16, r: 32 },
  { name: 'Castle Aurel', x: 0, z: -58, r: 22 },
  { name: 'Highcrest', x: -122, z: -80, r: 34 },
  { name: 'The Watch', x: -62, z: -100, r: 18 },
  { name: 'Starwatch Peak', x: -146, z: -148, r: 32 },
  { name: 'Sunken Court', x: 40, z: -136, r: 42 },
  { name: 'Moonspire Abbey', x: 128, z: -108, r: 32 },
  { name: 'Willowbrook', x: -124, z: 42, r: 32 },
  { name: 'Mirrormere', x: 108, z: 60, r: 52 },
  { name: 'Goldfields', x: 6, z: 132, r: 52 },
  { name: 'Ember Fort', x: 122, z: 134, r: 28 },
  { name: 'Elderwood', x: -116, z: 122, r: 44 },
];

export const PATHS = [
  [[1, 40], [0, 24], [0, 17]],
  [[0, 0], [0, -14], [0, -30], [0, -41]],
  [[0, -14], [-14, -13.5], [-24, -6], [-36, -9], [-36, 1]],
  [[0, -14], [16, -14], [28, -19], [37, -22]],
  [[-36, -9], [-41, -16]],
  [[0, 25], [-13, 25]],
  [[0, 25], [14, 25.5]],
  [[-36, 16], [-22, 22], [0, 25]],
  // west to Willowbrook
  [[-36, -9], [-60, -6], [-88, -5], [-112, -1]],
  [[-112, 17], [-114, 30], [-121, 42]],
  [[-121, 42], [-135, 36]], [[-121, 42], [-107, 40]], [[-121, 42], [-124, 55]], [[-121, 42], [-143, 56]],
  // up to Highcrest
  [[-112, -1], [-132, -12], [-146, -30], [-132, -58], [-122, -66]],
  // the Watch and the viaduct
  [[-24, -78], [-34, -92], [-59, -99]],
  [[-71.5, -96.2], [-97.5, -87.8], [-108, -84]],
  // north to the Sunken Court
  [[28, -19], [32, -48], [34, -86], [40, -116]],
  [[40, -132], [74, -128], [100, -116], [120, -108]],
  // east to Mirrormere
  [[37, -22], [58, -22], [76, -9]],
  [[76, 25], [80, 42], [82, 62], [96, 88], [118, 94]],
  [[80, 50], [90, 50]],
  // south road
  [[1, 40], [2, 62], [-2, 90], [2, 112], [4, 140]],
  [[2, 118], [23, 120], [44, 128], [74, 134], [104, 134]],
  [[2, 112], [-26, 122], [-58, 118], [-92, 112], [-108, 118]],
  [[96, 88], [106, 112], [108, 130]],
  [[-121, 55], [-118, 82], [-112, 106]],
];

// rectangles and circles that grass, flowers and loose trees keep clear of
export const CLEARINGS = [
  ...HOUSES.map((h) => ({ x: h.x, z: h.z, r: Math.max(h.w, h.d) * 0.62 })),
  ...DWELLINGS.map((h) => ({ x: h.x, z: h.z, r: Math.max(h.w, h.d) * 0.66 })),
  { x: PLAZA.x, z: PLAZA.z, r: PLAZA.r },
  { x: WIZARD.x, z: WIZARD.z, r: 4 },
  { x: WINDMILL.x, z: WINDMILL.z, r: 4 },
  { x: FARMMILL.x, z: FARMMILL.z, r: 4.5 },
  ...SILOS.map((s) => ({ x: s.x, z: s.z, r: 3 })),
  { x: HIGHCREST.x, z: HIGHCREST.z, r: 22 },
  { x: WATCH.x, z: WATCH.z, r: 5 },
  { x: STARWATCH.x, z: STARWATCH.z, r: 9 },
  { x: COURT.x, z: COURT.z, r: 20 },
  { x: ABBEY.x, z: ABBEY.z, r: 18 },
  { x: FORT.x, z: FORT.z, r: 18 },
  { x: SHRINE.x, z: SHRINE.z, r: 11 },
  { x: -96, z: 134, r: 6 },
  { x: WILLOW_GREEN.x, z: WILLOW_GREEN.z, r: WILLOW_GREEN.r },
];
