import { P } from '../fx/particles.js';
import * as THREE from 'three';
import { NOISE } from '../render/glsl.js';
import { shared } from '../render/materials.js';
import { rand, clamp, TAU } from '../core/utils.js';

export const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const ZERO = v3();

export function additiveShader(params) {
  return new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, ...params });
}

const BALL_VS = /* glsl */ `
uniform float uTime, uWobble, uFreq;
varying vec3 vP, vN, vV;
${NOISE}
void main(){
  vec3 p = position;
  float n = fbm3(p*uFreq + vec3(0.0, -uTime*3.0, uTime));
  p += normal*(n - 0.45)*uWobble;
  vP = position;
  vec4 mv = modelViewMatrix*vec4(p, 1.0);
  vN = normalize(normalMatrix*normal);
  vV = -mv.xyz;
  gl_Position = projectionMatrix*mv;
}
`;

// cel-banded plasma used for fireballs and stars
export function plasmaMaterial(core, mid, edge, { wobble = 0.35, freq = 2.4, additive = false, alpha = 1, intensity = 1 } = {}) {
  const m = new THREE.ShaderMaterial({
    vertexShader: BALL_VS,
    fragmentShader: /* glsl */ `
      uniform vec3 uCore, uMid, uEdge;
      uniform float uTime, uAlpha, uFreq;
      varying vec3 vP, vN, vV;
      ${NOISE}
      void main(){
        float facing = abs(dot(normalize(vN), normalize(vV)));
        float n = fbm3(vP*uFreq*1.7 + vec3(uTime*0.7, -uTime*2.6, 0.0));
        float h = facing*0.75 + (n - 0.5)*1.5;
        vec3 col = mix(uEdge, uMid, smoothstep(0.18, 0.24, h));
        col = mix(col, uCore, smoothstep(0.62, 0.68, h));
        float a = uAlpha*smoothstep(-0.05, 0.25, h);
        gl_FragColor = vec4(col, a);
      }`,
    uniforms: {
      uTime: shared.uTime,
      uWobble: { value: wobble },
      uFreq: { value: freq },
      uAlpha: { value: alpha },
      uCore: { value: new THREE.Color(core).multiplyScalar(2.6 * intensity) },
      uMid: { value: new THREE.Color(mid).multiplyScalar(2.0 * intensity) },
      uEdge: { value: new THREE.Color(edge).multiplyScalar(1.3 * intensity) },
    },
    transparent: true,
    depthWrite: false,
  });
  if (additive) m.blending = THREE.AdditiveBlending;
  return m;
}

// glowing rim shell
export function shellMaterial(color, power = 2.5, intensity = 2) {
  return additiveShader({
    side: THREE.DoubleSide,
    uniforms: { uColor: { value: new THREE.Color(color).multiplyScalar(intensity) }, uAlpha: { value: 1 }, uTime: shared.uTime, uPow: { value: power } },
    vertexShader: 'varying vec3 vN, vV, vP; void main(){ vP = position; vec4 mv = modelViewMatrix*vec4(position,1.0); vN = normalize(normalMatrix*normal); vV = -mv.xyz; gl_Position = projectionMatrix*mv; }',
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uAlpha, uTime, uPow;
      varying vec3 vN, vV, vP;
      ${NOISE}
      void main(){
        float f = max(1.0 - abs(dot(normalize(vN), normalize(vV))), 0.0);
        float n = vnoise(vP*5.0 + vec3(0.0, uTime*2.0, 0.0));
        float a = pow(f, uPow)*(0.65 + 0.7*n)*uAlpha;
        gl_FragColor = vec4(uColor, a);
      }`,
  });
}

export const SPHERE = new THREE.IcosahedronGeometry(1, 4);
export const SPHERE_LOW = new THREE.IcosahedronGeometry(1, 3);

export function mesh(scene, geometry, material, order = 12) {
  const m = new THREE.Mesh(geometry, material);
  m.renderOrder = order;
  m.frustumCulled = false;
  scene.add(m);
  return m;
}

export function remove(scene, ...meshes) {
  for (const m of meshes) {
    scene.remove(m);
    m.material?.dispose?.();
  }
}

/**
 * Everything a detonation does to the world: shatters and throws pieces, digs a crater,
 * shoves the player and plays the visuals.
 */
export function detonate(game, point, {
  radius = 3, power = 1, color = 0xff8a3a, fire = 0, frost = 0, crater = 1, shake = 0.4,
  sound = 'explosion', smoke = true, up = 0.45, visuals = true, maxBreak = 130, knock = 1,
  wave = false, element = null,
} = {}) {
  const p = v3(point.x, point.y, point.z);
  if (visuals) game.fx.blast(p, radius, color, { shake, smoke, sound });
  game.spells.interactions.blast(p, radius, element || (fire > 0 ? 'fire' : frost > 0 ? 'frost' : 'force'));
  // very large blasts break things as their front arrives rather than all at once
  if (wave) game.pieces.shockwave(p, radius, power, 24 + radius * 2.2, { fire, frost, up, maxBreak: maxBreak * 2, maxThrow: 420 });
  else game.pieces.explode(p, radius, power, { fire, frost, up, maxBreak });
  const ground = game.terrain.height(p.x, p.z);
  const clearance = p.y - ground;
  if (crater > 0 && clearance < radius * 0.8) {
    const k = clamp(1 - clearance / (radius * 0.8), 0.2, 1);
    const cr = Math.min(18, radius * 0.66 * crater);
    const depth = Math.min(5.5, radius * 0.2 * Math.sqrt(power) * k * crater);
    game.terrain.crater(p.x, p.z, cr, depth, { scorch: frost ? 0 : 1, heat: fire > 0 });
    game.pieces.disturb(v3(p.x, ground, p.z), cr + 0.5);
    const dirt = v3(p.x, ground + 0.2, p.z);
    game.particles.chips(dirt, 0x8a5a3c, 22 * Math.min(2, radius / 3), 6 + radius, 0.16);
    game.particles.groundRing(dirt, radius * 0.8, 0xc4a8b4, 26, (x, z) => game.terrain.height(x, z));
    spawnRocks(game, dirt, cr, Math.min(14, Math.round(depth * 7)), 6 + radius * 0.8);
  }
  if (game.water && p.y < game.terrain.waterLevel + radius * 0.6 && ground < game.terrain.waterLevel) {
    game.water.ripple(p.x, p.z, 2);
    game.particles.splash(v3(p.x, game.terrain.waterLevel, p.z), Math.min(3, radius * 0.6));
    game.audio.play('splash', { pos: p, volume: 0.9, rate: 0.7 });
    // a column of spray that rains back down over the banks
    const surface = v3(p.x, game.terrain.waterLevel, p.z);
    for (let i = 0; i < 4; i++) game.particles.splash(v3(p.x + rand(-1, 1) * radius * 0.5, surface.y, p.z + rand(-1, 1) * radius * 0.5), Math.min(2.6, radius * 0.45));
    game.particles.smoke(surface, 0xdff4ff, Math.min(3, radius * 0.4), 10, 6);
    if (element !== 'shock') game.fire?.douse(p.x, p.z, Math.min(18, radius * 1.7 + 3), { seconds: 22 });
  }
  if (frost > 0) game.fire?.douse(p.x, p.z, radius * 1.2, { seconds: 14, puddles: false });
  // nearby treetops shed leaves as the blast front reaches them
  let shed = 0;
  for (const leaf of game.pieces.query(p, Math.min(20, radius * 2.2))) {
    if ((leaf.mat !== 'leaf' && leaf.mat !== 'pine') || Math.random() > 0.35) continue;
    game.particles.leaves(leaf.pos, leaf.color, 4, v3().subVectors(leaf.pos, p).setLength(5), leaf.size.x * 0.4);
    if (++shed > 14) break;
  }
  if (fire > 0.3 && visuals) {
    for (let i = 0; i < Math.min(40, radius * 6); i++) {
      const a = rand(0, TAU), d = Math.sqrt(Math.random()) * radius;
      game.particles.emit(P.spark, v3(p.x + Math.cos(a) * d, p.y + rand(0, 1), p.z + Math.sin(a) * d), v3(rand(-1.5, 1.5), rand(2, 8), rand(-1.5, 1.5)), { life: rand(1.2, 3), size: rand(0.05, 0.1), color: 0xff9a30, intensity: 3, drag: 0.7, gravity: -0.8 });
    }
  }
  const eye = game.eye;
  const dist = eye.distanceTo(p);
  if (dist < radius * 1.7 && knock > 0) {
    const dir = v3().subVectors(eye, p).normalize();
    dir.y = Math.max(dir.y, 0.25);
    game.player.push(dir.multiplyScalar((1 - dist / (radius * 1.7)) * 13 * Math.min(1.6, power) * knock));
  }
}

// clods of earth torn out of the ground
export function spawnRocks(game, center, spread, count, speed) {
  const pieces = game.pieces;
  const budget = Math.min(count, pieces.maxBodies - pieces.activeCount - 40);
  for (let i = 0; i < budget; i++) {
    const a = Math.random() * Math.PI * 2, d = Math.random() * spread * 0.7;
    const pos = v3(center.x + Math.cos(a) * d, 0, center.z + Math.sin(a) * d);
    pos.y = game.terrain.height(pos.x, pos.z) + 0.4;
    const s = rand(0.18, 0.46);
    const color = new THREE.Color(Math.random() < 0.35 ? 0x77687f : 0x7a5038).multiplyScalar(rand(0.8, 1.15));
    const p = pieces.create('stone', 'chunk', pos, null, v3(s * rand(0.8, 1.3), s * rand(0.6, 1), s * rand(0.8, 1.3)), color);
    if (!p) break;
    p.gen = 2;
    pieces.makeBody(p, v3(Math.cos(a) * rand(0.2, 0.7) * speed, rand(0.5, 1) * speed, Math.sin(a) * rand(0.2, 0.7) * speed), v3(rand(-8, 8), rand(-8, 8), rand(-8, 8)));
  }
}

const columnGeo = (() => {
  const g = new THREE.CylinderGeometry(1, 1, 1, 28, 24, true);
  g.translate(0, 0.5, 0);
  return g;
})();

// a standing pillar of flame or light
export function columnMaterial(color, color2, speed = 3) {
  return additiveShader({
    side: THREE.DoubleSide,
    uniforms: { uTime: shared.uTime, uColor: { value: new THREE.Color(color) }, uColor2: { value: new THREE.Color(color2) }, uAlpha: { value: 1 }, uSpeed: { value: speed } },
    vertexShader: /* glsl */ `
      uniform float uTime; varying vec2 vUv; varying vec3 vN, vV;
      void main(){
        vUv = uv;
        vec3 p = position;
        p.xz *= (1.0 + 0.16*sin(uv.y*17.0 - uTime*13.0) + exp(-uv.y*11.0)*0.9)*(1.0 - 0.3*uv.y);
        vec4 mv = modelViewMatrix*vec4(p, 1.0);
        vN = normalize(normalMatrix*normal); vV = -mv.xyz;
        gl_Position = projectionMatrix*mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime, uAlpha, uSpeed;
      uniform vec3 uColor, uColor2;
      varying vec2 vUv; varying vec3 vN, vV;
      ${NOISE}
      void main(){
        float a = vUv.x*6.28318 + vUv.y*4.0;
        float n = fbm3(vec3(cos(a)*2.0, sin(a)*2.0, vUv.y*6.0 - uTime*uSpeed));
        float facing = abs(dot(normalize(vN), normalize(vV)));
        float body = smoothstep(0.36, 0.62, n + (1.0 - vUv.y)*0.18);
        vec3 col = mix(uColor, uColor2, smoothstep(0.55, 0.75, n))*2.1;
        float fade = smoothstep(0.0, 0.04, vUv.y)*(1.0 - smoothstep(0.55, 1.0, vUv.y));
        gl_FragColor = vec4(col, (body*0.85 + 0.12)*fade*(0.3 + 0.7*facing)*uAlpha);
      }`,
  });
}

export class Column {
  constructor(game, pos, { radius = 1.6, height = 12, color = 0xff5a14, color2 = 0xffd070, life = 2, speed = 3 } = {}) {
    this.game = game;
    this.pos = v3().copy(pos);
    this.radius = radius;
    this.height = height;
    this.life = life;
    this.t = 0;
    this.outer = mesh(game.scene, columnGeo, columnMaterial(color, color2, speed), 15);
    this.inner = mesh(game.scene, columnGeo, columnMaterial(color2, 0xffffff, speed * 1.7), 16);
    this.update(0);
  }

  move(pos) { this.pos.copy(pos); }

  update(dt) {
    this.t += dt;
    const k = clamp(this.t / 0.18, 0, 1) * clamp((this.life - this.t) / 0.45, 0, 1);
    for (const [m, w] of [[this.outer, 1], [this.inner, 0.5]]) {
      m.position.copy(this.pos);
      m.scale.set(this.radius * w * (0.4 + 0.6 * k), this.height * (0.35 + 0.65 * clamp(this.t / 0.3, 0, 1)), this.radius * w * (0.4 + 0.6 * k));
      m.material.uniforms.uAlpha.value = k * (w < 1 ? 0.75 : 0.9);
    }
    return this.t < this.life;
  }

  dispose() { remove(this.game.scene, this.outer, this.inner); }
}
