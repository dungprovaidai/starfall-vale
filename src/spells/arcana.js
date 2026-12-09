// Shared machinery for the second tome: hauling loose rubble about, wrenching chunks out of
// buildings, releasing elements into the world and a few common visuals.
import * as THREE from 'three';
import { v3, additiveShader, spawnRocks } from './common.js';
import { Bolt } from './lightning.js';
import { P } from '../fx/particles.js';
import { STATIC, FROZEN } from '../world/pieces.js';
import { NOISE } from '../render/glsl.js';
import { shared } from '../render/materials.js';
import { rand, clamp, TAU } from '../core/utils.js';

export const ELEMENT = {
  fire: 0xff7a24, frost: 0x9fe8ff, water: 0x2f8cff, shock: 0xbfa8ff, wind: 0x5cffb8, void: 0x9a44ff, stone: 0xd89a50, force: 0xfff0d8,
};
export const ELEMENT_NAME = { fire: 'Fire', frost: 'Frost', water: 'Water', shock: 'Storm', wind: 'Wind', void: 'Void', stone: 'Stone' };

const to = v3(), nv = v3();

// every loose body within reach: fn(obj, body, position)
export function eachLoose(game, center, radius, fn) {
  const r2 = radius * radius;
  game.pieces.touch(center.x, center.z, Math.min(40, radius + 4));
  for (const p of [...game.pieces.dynamic]) {
    if (p.body && p.pos.distanceToSquared(center) < r2) fn(p, p.body, p.pos);
  }
  for (const c of [...game.pieces.compounds]) {
    const t = c.body.translation();
    const dx = t.x - center.x, dy = t.y - center.y, dz = t.z - center.z;
    if (dx * dx + dy * dy + dz * dz < r2) fn(c, c.body, t);
  }
}

// take over a body's motion for a moment: no gravity, no settling, no impact breaking
export function drive(obj, body, vel, blend = 1, hold = 0.2) {
  obj.held = hold;
  obj.rest = 0;
  obj.age = Math.min(obj.age, 1);
  body.setGravityScale(0, false);
  const v = body.linvel();
  nv.set(v.x + (vel.x - v.x) * blend, v.y + (vel.y - v.y) * blend, v.z + (vel.z - v.z) * blend);
  body.setLinvel(nv, true);
  obj.pv?.copy(nv);
}

// hand a body back to the world with a new velocity
export function fling(obj, body, vel, spin = 8) {
  obj.held = 0;
  obj.rest = 0;
  obj.age = 0;
  body.setGravityScale(1, true);
  body.setLinvel(vel, true);
  body.setAngvel({ x: rand(-spin, spin), y: rand(-spin, spin), z: rand(-spin, spin) }, true);
  obj.pv?.copy(vel);
}

// tear standing or settled pieces free near a point, within the physics budget
export function tear(game, center, radius, count, velocity, maxVolume = 8) {
  const room = game.pieces.maxBodies - game.pieces.activeCount - 40;
  return room > 0 ? game.pieces.rip(center, radius, Math.min(count, room), velocity, maxVolume) : 0;
}

// wrench a connected lump of a building loose as one rigid chunk
export function wrench(game, seed, count, vel = v3()) {
  const pieces = game.pieces;
  if (seed.state === FROZEN) pieces.wake(seed, vel);
  if (seed.state !== STATIC) return seed.body ? { obj: seed, body: seed.body, parts: [seed] } : seed.comp ? { obj: seed.comp, body: seed.comp.body, parts: seed.comp.pieces } : null;
  const struct = seed.struct;
  const group = [seed], seen = new Set(group);
  for (let i = 0; i < group.length && group.length < count; i++) {
    for (const n of group[i].neighbors || []) {
      if (group.length >= count) break;
      if (!seen.has(n) && n.state === STATIC && n.struct === struct) {
        seen.add(n);
        group.push(n);
      }
    }
  }
  if (struct) struct.broken = true;
  pieces.touch(seed.pos.x, seed.pos.z, 12);
  for (const p of group) pieces.removeStatic(p);
  if (group.length === 1 || pieces.compounds.size > 44) {
    for (const p of group) pieces.makeBody(p, vel, v3());
    return { obj: seed, body: seed.body, parts: group };
  }
  const c = pieces.makeCompound(group, vel, v3(rand(-1, 1), rand(-1, 1), rand(-1, 1)), struct?.type);
  return { obj: c, body: c.body, parts: group };
}

// distinct standing pieces spread through a region, best candidates first
export function targetsNear(game, center, radius, count, spacing = 2) {
  const list = game.pieces.query(center, radius).filter((p) => p.state === STATIC && p.mat !== 'leaf' && p.mat !== 'pine');
  list.sort((a, b) => a.distanceTo(center) + Math.random() * radius * 0.6 - b.distanceTo(center) - Math.random() * radius * 0.6);
  const out = [];
  for (const p of list) {
    if (out.length >= count) break;
    if (out.every((o) => o.pos.distanceToSquared(p.pos) > spacing * spacing)) out.push(p);
  }
  return out;
}

export const groundAt = (game, x, z) => Math.max(game.terrain.height(x, z), game.terrain.waterLevel);

// an arc of lightning that the interaction system animates and cleans up
export function zap(game, from, end, color = 0xb8c8ff, width = 0.09, life = 0.22) {
  const list = game.spells.interactions.bolts;
  if (list.length < 40) list.push(new Bolt(game, v3().copy(from), v3().copy(end), { width, branches: 3, life, color }));
}

// let an element loose on the world around a point
export function imprint(game, at, radius, element, power = 1) {
  const pieces = game.pieces;
  const low = at.y - game.terrain.height(at.x, at.z) < radius;
  const color = ELEMENT[element] || ELEMENT.force;
  if (element === 'fire') {
    for (const p of pieces.query(at, radius)) if (Math.random() < 0.3) pieces.ignite(p);
    for (const p of pieces.dynamic) if (p.pos.distanceTo(at) < radius && Math.random() < 0.4) pieces.ignite(p);
    if (low) game.fire.ignite(at.x, at.z, radius * 0.8, 0.45);
    game.particles.blaze(at, radius * 0.6, 18);
    game.spells.interactions.boil(at, radius);
    game.audio.play('fire', { pos: at, volume: 0.7, rate: rand(0.8, 1.1), throttle: 0.15 });
  } else if (element === 'frost') {
    for (const p of pieces.query(at, radius)) {
      pieces.extinguish(p);
      p.frost = Math.min(1, p.frost + 0.75);
      pieces.writeFx(p);
    }
    if (low) {
      game.terrain.paint(at.x, at.z, radius, 'frost', 0.85);
      game.fire.douse(at.x, at.z, radius, { seconds: 16, puddles: false });
    }
    for (let i = 0; i < 24; i++) {
      to.set(at.x + rand(-1, 1) * radius * 0.7, at.y + rand(-0.5, 1) * radius * 0.5, at.z + rand(-1, 1) * radius * 0.7);
      game.particles.emit(P.snow, to, nv.set(rand(-2, 2), rand(-0.5, 2), rand(-2, 2)), { life: rand(0.8, 1.8), size: rand(0.1, 0.24), color: 0xe4f6ff, intensity: 1.8, additive: true });
    }
    game.audio.play('shatter', { pos: at, volume: 0.5, rate: 1.6, throttle: 0.15 });
  } else if (element === 'water') {
    game.fire.douse(at.x, at.z, radius * 1.2, { seconds: 24 });
    game.particles.splash(at, Math.min(3, radius * 0.5));
    game.particles.smoke(at, 0xe6f4ff, Math.min(2.4, radius * 0.35), 6, 4);
    game.audio.play('splash', { pos: at, volume: 0.8, rate: 0.9, throttle: 0.15 });
  } else if (element === 'shock') {
    for (let i = 0; i < 6; i++) {
      const a = rand(0, TAU), d = rand(radius * 0.4, radius * 1.3);
      to.set(at.x + Math.cos(a) * d, 0, at.z + Math.sin(a) * d);
      to.y = Math.max(game.terrain.height(to.x, to.z), at.y - radius);
      zap(game, at, to, color);
    }
    pieces.explode(at, radius * 0.7, 0.8 * power, { maxBreak: 18 });
    game.spells.interactions.strike(v3().copy(at), true);
    game.audio.play('zap', { pos: at, volume: 0.7, rate: rand(0.9, 1.4), throttle: 0.1 });
  } else if (element === 'void') {
    eachLoose(game, at, radius * 1.6, (o, body, p) => drive(o, body, to.set(at.x - p.x, at.y - p.y, at.z - p.z).multiplyScalar(2.4), 0.85, 0.45));
    game.particles.gather(at, radius, color, 36, 0.14, 0.6);
  } else if (element === 'wind') {
    eachLoose(game, at, radius * 1.5, (o, body, p) => fling(o, body, to.set(-(p.z - at.z) * 2, 11, (p.x - at.x) * 2).clampLength(0, 24)));
    game.vegetation.wave(at, radius * 3, 1.1);
    game.particles.leaves(at, 0x8fd06a, 20, nv.set(0, 6, 0), radius);
  } else if (element === 'stone') {
    spawnRocks(game, at, radius * 0.6, 8, 9);
    pieces.explode(at, radius * 0.7, 0.9 * power, { maxBreak: 20 });
    game.particles.chips(at, 0x9a7458, 20, 10, 0.2);
  }
  game.particles.sparks(at, color, 16, 9, 0.1, -3);
}

// flowing energy over any mesh
export function energyMaterial(color, color2, { speed = 2, scale = 3, alpha = 1, rim = 1.6, side = THREE.FrontSide } = {}) {
  return additiveShader({
    side,
    uniforms: {
      uTime: shared.uTime, uAlpha: { value: alpha }, uSpeed: { value: speed }, uScale: { value: scale }, uRim: { value: rim },
      uColor: { value: new THREE.Color(color) }, uColor2: { value: new THREE.Color(color2) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vP, vN, vV;
      void main(){
        vec4 local = vec4(position, 1.0);
        vec3 n = normal;
        #ifdef USE_INSTANCING
          local = instanceMatrix*local;
          n = mat3(instanceMatrix)*n;
        #endif
        vP = (modelMatrix*local).xyz;
        vec4 mv = modelViewMatrix*local;
        vN = normalize(normalMatrix*n); vV = -mv.xyz;
        gl_Position = projectionMatrix*mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime, uAlpha, uSpeed, uScale, uRim;
      uniform vec3 uColor, uColor2;
      varying vec3 vP, vN, vV;
      ${NOISE}
      void main(){
        float facing = abs(dot(normalize(vN), normalize(vV)));
        float n = fbm3(vP*uScale + vec3(0.0, -uTime*uSpeed, uTime*0.4));
        float f = pow(max(1.0 - facing, 0.0), uRim);
        float band = smoothstep(0.5, 0.62, n);
        vec3 col = mix(uColor, uColor2, clamp(band + f*0.6, 0.0, 1.0))*(1.2 + band*1.4 + f);
        gl_FragColor = vec4(col, clamp(0.35 + band*0.5 + f*0.7, 0.0, 1.0)*uAlpha);
      }`,
  });
}

// swirl of motes used by several charge previews
export function ringMotes(game, center, radius, color, n, { rise = 0, spin = 3, size = 0.13, life = 0.6 } = {}) {
  for (let i = 0; i < n; i++) {
    const a = rand(0, TAU);
    to.set(center.x + Math.cos(a) * radius, center.y + rand(0, 0.5), center.z + Math.sin(a) * radius);
    game.particles.emit(P.spark, to, nv.set(-Math.sin(a) * spin, rise * rand(0.4, 1.4), Math.cos(a) * spin), { life, size, color, intensity: 3 });
  }
}

export const fade = (t, life, inT = 0.2, outT = 0.4) => clamp(t / inT, 0, 1) * clamp((life - t) / outT, 0, 1);
