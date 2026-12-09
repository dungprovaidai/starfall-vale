import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { seeded } from '../core/utils.js';

// jitter vertices consistently (shared corners move together) so rocks stay watertight
function jitter(geo, amount, seed) {
  const rng = seeded(seed);
  const pos = geo.attributes.position;
  const map = new Map();
  for (let i = 0; i < pos.count; i++) {
    const key = `${pos.getX(i).toFixed(3)},${pos.getY(i).toFixed(3)},${pos.getZ(i).toFixed(3)}`;
    let d = map.get(key);
    if (!d) {
      d = [(rng() - 0.5) * amount, (rng() - 0.5) * amount, (rng() - 0.5) * amount];
      map.set(key, d);
    }
    pos.setXYZ(i, pos.getX(i) + d[0], pos.getY(i) + d[1], pos.getZ(i) + d[2]);
  }
  geo.computeVertexNormals();
  return geo;
}

function blob(detail, radius, amount, seed) {
  let g = new THREE.IcosahedronGeometry(radius, detail);
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  g = mergeVertices(g);
  return jitter(g, amount, seed);
}

export function pieceGeometries() {
  const box = new THREE.BoxGeometry(1, 1, 1);
  const stone = jitter(new THREE.BoxGeometry(1, 1, 1, 2, 2, 2), 0.045, 11);
  const chunk = blob(0, 0.66, 0.34, 3);
  const splinter = jitter(new THREE.BoxGeometry(1, 1, 1), 0.42, 5);
  const leaf = blob(1, 0.6, 0.17, 8);
  const cylinder = new THREE.CylinderGeometry(0.46, 0.55, 1, 9);
  const pine = new THREE.ConeGeometry(0.62, 1, 9, 2);
  jitter(pine, 0.12, 21);
  const barrelPts = [[0, -0.5], [0.4, -0.5], [0.5, -0.2], [0.52, 0], [0.5, 0.2], [0.4, 0.5], [0, 0.5]].map((p) => new THREE.Vector2(...p));
  const barrel = new THREE.LatheGeometry(barrelPts, 12);
  const spike = new THREE.CylinderGeometry(0.02, 0.5, 1, 6, 1);
  jitter(spike, 0.08, 4);
  const crystal = new THREE.OctahedronGeometry(0.6, 0);
  return { box, stone, chunk, splinter, leaf, cylinder, pine, barrel, spike, crystal };
}

// cheaper stand-ins used for distant chunks
export function lowGeometries(high) {
  const leaf = blob(0, 0.62, 0.2, 8);
  const cylinder = new THREE.CylinderGeometry(0.46, 0.55, 1, 5);
  const pine = new THREE.ConeGeometry(0.62, 1, 6, 1);
  const barrelPts = [[0, -0.5], [0.45, -0.45], [0.52, 0], [0.45, 0.45], [0, 0.5]].map((p) => new THREE.Vector2(...p));
  const barrel = new THREE.LatheGeometry(barrelPts, 7);
  return { ...high, stone: high.box, leaf, cylinder, pine, barrel };
}
