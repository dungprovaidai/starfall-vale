// Headless sanity check of the map: piece counts and anything unsupported at build time.
import * as esbuild from 'esbuild';
import { writeFileSync } from 'node:fs';

const entry = `
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { Physics } from './src/world/physics.js';
import { Terrain } from './src/world/terrain.js';
import { PieceSystem } from './src/world/pieces.js';
import { createMap } from './src/world/map.js';
await RAPIER.init();
const noop = () => {};
const stub = () => new Proxy({}, { get: () => noop });
const game = { physics: new Physics(), particles: stub(), audio: stub(), fx: stub(), lights: stub(), vegetation: stub(), water: stub(), camera: new THREE.PerspectiveCamera(), sky: stub() };
const scene = new THREE.Scene();
game.terrain = new Terrain(game, scene);
const pieces = new PieceSystem(game, scene);
game.pieces = pieces;
const map = createMap(game.terrain);
const byType = {};
for (const s of map.structures) byType[s.type] = (byType[s.type] || 0) + s.pieces.length;
const total = map.structures.reduce((a, s) => a + s.pieces.length, 0);
console.log('pieces', total, byType);
let t = performance.now();
pieces.build(map);
console.log('build ms', (performance.now() - t).toFixed(0), 'stray', pieces.unsupportedAtBuild, 'unsupported', pieces.countUnsupported());
console.log('batches', pieces.batches.size);
const bad = {};
for (const st of pieces.structures) {
  const d = pieces.supportMap(st);
  for (const p of st.pieces) if (!d.has(p)) {
    const k = st.type + ':' + p.mat + ':' + p.geom;
    (bad[k] ||= { n: 0, at: [], gap: [] }).n++;
    if (bad[k].at.length < 3) { bad[k].at.push([+p.pos.x.toFixed(1), +p.pos.y.toFixed(1), +p.pos.z.toFixed(1)].join(' ')); bad[k].gap.push((p.minY - game.terrain.height(p.pos.x, p.pos.z)).toFixed(2)); }
  }
}
console.log('unsupported by kind', bad);
game.physics.step(1/60);
t = performance.now();
for (let i = 0; i < 120; i++) { pieces.update(1/60); game.physics.step(1/60); pieces.sync(1/60); }
console.log('idle step ms', ((performance.now() - t) / 120).toFixed(2), 'dynamic', pieces.dynamic.size, 'compounds', pieces.compounds.size, 'standing unsupported', pieces.countUnsupported());
// blast a house and a castle tower
for (const [x, y, z] of [[-13.5, 2, -7.5], [18, 5, -41]]) pieces.explode(new THREE.Vector3(x, y, z), 5, 1.5);
let worst = 0, sum = 0;
for (let i = 0; i < 480; i++) {
  const a = performance.now();
  pieces.update(1/60); game.physics.step(1/60); pieces.sync(1/60);
  const d = performance.now() - a; sum += d; worst = Math.max(worst, d);
  if (i % 60 === 59) console.log('t', (i+1)/60, 'dyn', pieces.dynamic.size, 'comp', pieces.compounds.size, 'avg ms', (sum/60).toFixed(2), 'worst', worst.toFixed(1)), sum = 0, worst = 0;
}
`;
await esbuild.build({ stdin: { contents: entry, resolveDir: process.cwd(), loader: 'js' }, bundle: true, format: 'esm', platform: 'node', outfile: '/tmp/mapcheck.mjs', logLevel: 'error' });
await import('/tmp/mapcheck.mjs');
