// First-person movement: walk, sprint, jump and free flight with a kinematic capsule.
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { G, groups } from '../world/physics.js';
import { SPAWN, PLAY } from '../world/layout.js';
import { clamp, damp, rand, noise2 } from '../core/utils.js';

const HALF_HEIGHT = 0.5, RADIUS = 0.38;
const CENTER = HALF_HEIGHT + RADIUS;
export const EYE = 1.66;
const FILTER = groups(G.PLAYER, G.TERRAIN | G.STATIC | G.DEBRIS);
const CEILING = 150;
const FLY_BASE = 16; // metres per second at ×1
export const FLY_LEVELS = [0.5, 0.75, 1, 1.5, 2, 3, 4];

export class Player {
  constructor(game, camera) {
    this.game = game;
    this.camera = camera;
    this.camera.rotation.order = 'YXZ';
    this.position = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.knock = new THREE.Vector3();
    this.reset();
    this.createBody();
  }

  reset() {
    const y = this.game.terrain.height(SPAWN.x, SPAWN.z);
    this.position.set(SPAWN.x, y + 0.05, SPAWN.z);
    this.velocity.set(0, 0, 0);
    this.knock.set(0, 0, 0);
    this.yaw = SPAWN.yaw;
    this.pitch = 0.05;
    this.flying = false;
    this.grounded = true;
    this.sprinting = false;
    this.bobPhase = 0;
    this.landDip = 0;
    this.landVel = 0;
    this.fov = 76;
    this.fovKick = 0;
    this.lastSpace = -1;
    this.coyote = 0;
    this.jumpBuffer = 0;
    this.time = 0;
    this.roll = 0;
    this.bank = 0;
    this.lastYaw = this.yaw;
    this.hover = 0;
    this.windClock = 0;
    this.charging = 0; // 0..1, set by the spell system while a spell is being drawn
  }

  createBody() {
    const world = this.game.physics.world;
    this.body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(this.position.x, this.position.y + CENTER, this.position.z));
    this.collider = world.createCollider(RAPIER.ColliderDesc.capsule(HALF_HEIGHT, RADIUS).setCollisionGroups(FILTER), this.body);
    const c = (this.controller = world.createCharacterController(0.02));
    c.setUp({ x: 0, y: 1, z: 0 });
    c.enableAutostep(0.55, 0.15, false);
    c.setMaxSlopeClimbAngle((52 * Math.PI) / 180);
    c.setMinSlopeSlideAngle((60 * Math.PI) / 180);
    c.setApplyImpulsesToDynamicBodies(true);
    c.setCharacterMass(120);
  }

  // after a map restore the player may be standing inside a rebuilt wall
  unstick() {
    const world = this.game.physics.world;
    const shape = new RAPIER.Capsule(HALF_HEIGHT, RADIUS * 0.9);
    const p = this.position;
    let lifted = false;
    for (let i = 0; i < 80; i++) {
      const hit = world.intersectionWithShape({ x: p.x, y: p.y + CENTER + 0.08, z: p.z }, { x: 0, y: 0, z: 0, w: 1 }, shape, undefined, groups(G.PLAYER, G.STATIC), this.collider);
      if (!hit) break;
      p.y += 0.4;
      lifted = true;
    }
    if (lifted) this.flying = true;
  }

  toggleFlight() {
    this.flying = !this.flying;
    if (this.flying) {
      this.velocity.y = Math.max(this.velocity.y, 3.5);
      this.game.audio.play('whoosh', { volume: 0.5, rate: 0.8 });
      this.game.particles.groundRing(this.position, 2.2, 0xd8d0ff, 18);
    }
  }

  // step through a portal: arrive at `pos` moving with `vel`, facing the way out
  teleport(pos, vel, normal) {
    this.position.copy(pos);
    this.velocity.copy(vel);
    this.knock.set(0, 0, 0);
    this.grounded = false;
    if (Math.hypot(normal.x, normal.z) > 0.3) this.yaw = Math.atan2(-normal.x, -normal.z);
    const at = { x: pos.x, y: pos.y + CENTER, z: pos.z };
    this.body.setTranslation(at, true);
    this.collider.setTranslation(at);
  }

  push(vel) {
    this.knock.add(vel);
    this.knock.clampLength(0, 22);
  }

  look(input, sensitivity, invert) {
    this.yaw -= input.dx * sensitivity;
    this.pitch = clamp(this.pitch - input.dy * sensitivity * (invert ? -1 : 1), -1.52, 1.52);
  }

  forward(out = new THREE.Vector3()) {
    const cp = Math.cos(this.pitch);
    return out.set(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
  }

  get flightSpeed() { return FLY_BASE * (this.game.settings.fly ?? 1); }

  update(dt, input) {
    this.time += dt;
    const fwd = (input.down('KeyW') || input.down('ArrowUp') ? 1 : 0) - (input.down('KeyS') || input.down('ArrowDown') ? 1 : 0);
    const side = (input.down('KeyD') || input.down('ArrowRight') ? 1 : 0) - (input.down('KeyA') || input.down('ArrowLeft') ? 1 : 0);
    const shift = input.down('ShiftLeft') || input.down('ShiftRight');
    this.sprinting = shift && (fwd !== 0 || side !== 0);

    if (input.hit('KeyF')) this.toggleFlight();
    if (input.hit('KeyC') && !this.flying) {
      this.walking = !this.walking;
      this.game.hud.message(this.walking ? 'Walking' : 'Running', 0.8);
    }
    if (input.hit('Space')) {
      if (this.time - this.lastSpace < 0.28) {
        this.toggleFlight();
        this.lastSpace = -1;
      } else {
        this.lastSpace = this.time;
        this.jumpBuffer = 0.14;
      }
    }

    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    const wish = new THREE.Vector3(-sy * fwd + cy * side, 0, -cy * fwd - sy * side);
    if (wish.lengthSq() > 1) wish.normalize();
    const v = this.velocity;
    // drawing a great spell slows the feet a little, never stops them
    const burden = 1 - this.charging * 0.22;

    if (this.flying) {
      const speed = this.flightSpeed * (shift ? 2.2 : 1) * burden;
      // fly where you look
      if (fwd) {
        const cp = Math.cos(this.pitch);
        wish.set(-sy * cp * fwd + cy * side, Math.sin(this.pitch) * fwd, -cy * cp * fwd - sy * side);
      }
      if (input.down('Space')) wish.y += 0.9;
      if (input.down('KeyC') || input.down('ControlLeft')) wish.y -= 0.9;
      if (wish.lengthSq() > 1) wish.normalize();
      const k = wish.lengthSq() > 0.01 ? 4.2 : 5.5;
      v.x = damp(v.x, wish.x * speed, k, dt);
      v.y = damp(v.y, wish.y * speed, k, dt);
      v.z = damp(v.z, wish.z * speed, k, dt);
    } else {
      const speed = (this.sprinting ? 11 : this.walking ? 2.4 : 5.8) * burden;
      // quick to start, quicker to stop; momentum is kept in the air
      const accel = this.grounded ? (wish.lengthSq() > 0.01 ? 11 : 16) : wish.lengthSq() > 0.01 ? 2.8 : 0.5;
      v.x = damp(v.x, wish.x * speed, accel, dt);
      v.z = damp(v.z, wish.z * speed, accel, dt);
      this.coyote = this.grounded ? 0.12 : this.coyote - dt;
      this.jumpBuffer -= dt;
      if (this.jumpBuffer > 0 && this.coyote > 0) {
        v.y = 8.4;
        this.jumpBuffer = this.coyote = 0;
        this.grounded = false;
        this.game.audio.play('whoosh', { volume: 0.16, rate: 1.6, reverb: 0 });
      }
      // hold Space for a higher, floatier jump; let go to drop sooner
      const gravity = v.y > 0 ? (input.down('Space') ? 19 : 34) : 25;
      v.y = Math.max(v.y - gravity * dt, -42);
    }

    const p = this.position;
    const pieces = this.game.pieces;
    pieces.touch(p.x, p.z, 20);
    pieces.touch(p.x + v.x * 0.35, p.z + v.z * 0.35, 12);

    this.knock.multiplyScalar(Math.exp(-3.2 * dt));
    const total = { x: (v.x + this.knock.x) * dt, y: (v.y + this.knock.y) * dt, z: (v.z + this.knock.z) * dt };
    const c = this.controller;
    if (!this.flying && v.y <= 0) c.enableSnapToGround(0.42);
    else c.disableSnapToGround();
    const was = this.grounded;
    // sweep fast movement in short steps so high flight speeds cannot tunnel
    const steps = Math.min(4, Math.ceil(Math.hypot(total.x, total.y, total.z) / 0.9) || 1);
    let movedY = 0;
    for (let i = 0; i < steps; i++) {
      c.computeColliderMovement(this.collider, { x: total.x / steps, y: total.y / steps, z: total.z / steps }, undefined, FILTER);
      const m = c.computedMovement();
      this.grounded = c.computedGrounded();
      p.x += m.x; p.y += m.y; p.z += m.z;
      movedY += m.y;
      if (steps > 1) this.body.setTranslation({ x: p.x, y: p.y + CENTER, z: p.z }, true);
      if (steps > 1) this.collider.setTranslation({ x: p.x, y: p.y + CENTER, z: p.z });
    }

    if (!this.flying) {
      if (v.y > 0 && movedY < total.y * 0.4) v.y = 0;
      if (this.grounded && v.y < 0) {
        if (!was && v.y < -8) {
          const hard = -v.y;
          this.landVel = Math.min(3, hard * 0.12);
          this.game.audio.play('thud', { volume: Math.min(0.9, hard * 0.03), rate: hard > 22 ? 0.7 : 1.1, reverb: 0.1 });
          this.game.particles.dust(p, 0xcbb8c8, 0.7 + hard * 0.02, 5);
          if (hard > 20) {
            this.game.particles.groundRing(p, 3.5, 0xcbb8c8, 22, (x, z) => this.game.terrain.height(x, z));
            this.game.vegetation.wave(p, 9, 0.8);
            this.game.fx.shake((hard - 18) * 0.02, p);
          }
        }
        v.y = -1;
      }
    } else if (this.grounded && v.y < -5 && !shift) this.flying = false;

    // bounds and safety
    p.x = clamp(p.x, -PLAY, PLAY);
    p.z = clamp(p.z, -PLAY, PLAY);
    p.y = Math.min(p.y, CEILING);
    const ground = this.game.terrain.height(p.x, p.z);
    if (p.y < ground - 0.35) {
      p.y = ground + 0.02;
      v.y = 0;
      this.grounded = true;
    }
    this.body.setTranslation({ x: p.x, y: p.y + CENTER, z: p.z }, true);

    // stride, bob and footsteps
    const horizontal = Math.hypot(v.x, v.z);
    if (this.grounded && !this.flying && horizontal > 0.8) {
      const before = Math.floor(this.bobPhase / Math.PI);
      this.bobPhase += dt * (4.2 + horizontal * (horizontal < 3.2 ? 1.7 : 0.75));
      if (Math.floor(this.bobPhase / Math.PI) !== before) {
        this.game.audio.play('step', { volume: 0.22 + horizontal * 0.012, rate: rand(0.85, 1.2), reverb: 0.06 });
      }
    }
    this.flightEffects(dt, ground);
    this.landVel -= this.landDip * 90 * dt + this.landVel * 11 * dt;
    this.landDip += this.landVel * dt * 5;
    this.updateCamera(dt, side);
  }

  // rushing air, and the wake that fast low flight leaves in the grass
  flightEffects(dt, ground) {
    const speed = this.velocity.length();
    const audio = this.game.audio;
    const rush = this.flying || speed > 18 ? clamp((speed - 6) / 50, 0, 1) : 0;
    if (rush > 0.02 && !this.wind) this.wind = audio.play('wind', { loop: true, volume: 0, rate: 1.2, reverb: 0 });
    if (this.wind) {
      this.wind.setVolume(rush * 0.55);
      this.wind.setRate(0.9 + rush * 1.1);
      if (rush <= 0.02) { this.wind.stop(0.4); this.wind = null; }
    }
    this.windClock -= dt;
    if (this.flying && speed > 14 && this.position.y - ground < 4 && this.windClock <= 0) {
      this.windClock = 0.22;
      this.game.vegetation.wave(this.position, 7, clamp(speed / 40, 0.3, 1));
      this.game.particles.dust({ x: this.position.x, y: ground + 0.2, z: this.position.z }, 0xd8c8d0, 0.9, 3);
      if (ground < this.game.terrain.waterLevel) this.game.water.ripple(this.position.x, this.position.z, 1.4);
    }
  }

  updateCamera(dt, side) {
    const cam = this.camera;
    const moving = this.grounded && !this.flying ? clamp(Math.hypot(this.velocity.x, this.velocity.z) / 6, 0, 1.5) : 0;
    const bob = Math.abs(Math.sin(this.bobPhase)) * 0.06 * moving;
    const speed = this.velocity.length();
    this.hover = damp(this.hover, this.flying ? clamp(1 - speed / 8, 0, 1) : 0, 3, dt);
    const float = Math.sin(this.time * 1.7) * 0.06 * this.hover;
    cam.position.set(this.position.x, this.position.y + EYE + bob + float - 0.03 * moving - this.landDip * 0.35, this.position.z);
    this.game.eye.copy(cam.position); // where the caster is, whichever view is used
    const shake = this.game.fx.trauma ** 2 * (this.game.settings.shake ?? 1);
    const t = this.time * 31;
    const n = (o) => noise2(t, o) * 2 - 1;
    // lean into strafes and, in flight, into turns
    const turn = Math.atan2(Math.sin(this.yaw - this.lastYaw), Math.cos(this.yaw - this.lastYaw)) / Math.max(dt, 1e-3);
    this.lastYaw = this.yaw;
    this.bank = damp(this.bank, this.flying ? clamp(turn * 0.022, -0.09, 0.09) * clamp(speed / 14, 0, 1) : 0, 5, dt);
    this.roll = damp(this.roll, -side * (this.flying ? 0.045 : 0.014), 6, dt);
    cam.rotation.set(
      this.pitch + n(3.1) * shake * 0.05,
      this.yaw + n(11.7) * shake * 0.05,
      this.roll + this.bank + Math.cos(this.bobPhase) * 0.0035 * moving + n(23.9) * shake * 0.06,
    );
    cam.position.x += n(41.3) * shake * 0.12;
    cam.position.y += n(57.1) * shake * 0.12;
    const base = this.game.settings.fov ?? 76;
    const targetFov = base + (this.sprinting && !this.flying ? 7 : 0) + (this.flying ? clamp((speed - 12) * 0.3, 0, 18) : 0) - this.charging * 4;
    this.fov = damp(this.fov, targetFov, 7, dt);
    this.fovKick = damp(this.fovKick, 0, 6, dt);
    const fov = this.fov + this.fovKick;
    if (Math.abs(cam.fov - fov) > 0.01) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
    cam.updateMatrixWorld(true);
  }
}
