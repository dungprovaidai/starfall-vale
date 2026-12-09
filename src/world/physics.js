import RAPIER from '@dimforge/rapier3d-compat';

export const G = { TERRAIN: 1, STATIC: 2, DEBRIS: 4, PLAYER: 8, FRAG: 16 };
export const groups = (member, filter) => (((member & 0xffff) << 16) | (filter & 0xffff)) >>> 0;
// standing pieces are traced separately (they may not have colliders at the moment)
export const RAY_SOLID = groups(0xffff, G.TERRAIN | G.DEBRIS);

export class Physics {
  constructor() {
    this.statics = null;
    this.create();
  }

  create() {
    this.world = new RAPIER.World({ x: 0, y: -15, z: 0 });
    this.ray_ = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  }

  step(dt) {
    this.world.timestep = dt;
    this.world.step();
  }

  raycast(origin, dir, max, filter = RAY_SOLID) {
    const r = this.ray_;
    r.origin.x = origin.x; r.origin.y = origin.y; r.origin.z = origin.z;
    r.dir.x = dir.x; r.dir.y = dir.y; r.dir.z = dir.z;
    const hit = this.world.castRayAndGetNormal(r, max, true, undefined, filter);
    const standing = this.statics?.raycast(origin, dir, hit ? hit.timeOfImpact : max);
    if (standing) return standing;
    if (!hit) return null;
    const d = hit.timeOfImpact;
    return {
      distance: d,
      point: { x: origin.x + dir.x * d, y: origin.y + dir.y * d, z: origin.z + dir.z * d },
      normal: hit.normal,
    };
  }
}
