// World-space marker showing where a charging spell will land and how far it will reach.
// The rings hug the terrain; a faint second pass keeps them readable behind walls.
import * as THREE from 'three';
import { shared } from './../render/materials.js';
import { clamp, TAU } from '../core/utils.js';

const SEG = 96;
const RINGS = 4;
const CHEVRONS = 8;
const up = new THREE.Vector3(0, 1, 0);

function ringMaterial(color, opacity, depthTest) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: { uColor: { value: color }, uOpacity: { value: opacity }, uAlpha: { value: 0 }, uTime: shared.uTime },
    vertexShader: 'attribute vec3 aInfo; varying vec3 vInfo; void main(){ vInfo = aInfo; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uOpacity, uAlpha, uTime;
      varying vec3 vInfo; // x: along ring, y: across (0..1), z: style
      void main(){
        float edge = smoothstep(0.0, 0.25, vInfo.y)*smoothstep(1.0, 0.55, vInfo.y);
        float a = edge;
        if (vInfo.z > 0.5 && vInfo.z < 1.5) a *= step(0.42, fract(vInfo.x*24.0 + uTime*1.4));
        else if (vInfo.z > 1.5 && vInfo.z < 2.5) a *= step(0.7, fract(vInfo.x*60.0 - uTime*2.2));
        else if (vInfo.z > 2.5) a = 1.0;
        else a *= 0.85 + 0.15*sin(vInfo.x*150.0 - uTime*9.0);
        gl_FragColor = vec4(uColor*(1.3 + 0.5*sin(uTime*7.0)*0.3), a*uAlpha*uOpacity);
      }`,
  });
}

export class Targeter {
  constructor(game, scene) {
    this.game = game;
    this.color = new THREE.Color(1, 0.5, 0.2);
    this.group = new THREE.Group();
    scene.add(this.group);

    const verts = RINGS * (SEG + 1) * 2 + CHEVRONS * 3;
    const geo = new THREE.BufferGeometry();
    this.position = new THREE.BufferAttribute(new Float32Array(verts * 3), 3);
    this.info = new THREE.BufferAttribute(new Float32Array(verts * 3), 3);
    this.position.setUsage(THREE.DynamicDrawUsage);
    this.info.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.position);
    geo.setAttribute('aInfo', this.info);
    const index = [];
    for (let r = 0; r < RINGS; r++) {
      const base = r * (SEG + 1) * 2;
      for (let i = 0; i < SEG; i++) {
        const k = base + i * 2;
        index.push(k, k + 1, k + 2, k + 2, k + 1, k + 3);
      }
    }
    const tri = RINGS * (SEG + 1) * 2;
    for (let i = 0; i < CHEVRONS * 3; i++) index.push(tri + i);
    geo.setIndex(index);
    this.geometry = geo;

    this.materials = [ringMaterial(this.color, 0.95, true), ringMaterial(this.color, 0.22, false)];
    for (const [i, m] of this.materials.entries()) {
      const mesh = new THREE.Mesh(geo, m);
      mesh.frustumCulled = false;
      mesh.renderOrder = 21 + i;
      this.group.add(mesh);
    }

    // a low curtain of light on the rim: flat rings all but vanish when seen from eye height
    const curtain = new THREE.BufferGeometry();
    this.wall = new THREE.BufferAttribute(new Float32Array((SEG + 1) * 2 * 3), 3);
    this.wall.setUsage(THREE.DynamicDrawUsage);
    const wallUv = new Float32Array((SEG + 1) * 2 * 2);
    const wallIndex = [];
    for (let i = 0; i <= SEG; i++) {
      wallUv.set([i / SEG, 0, i / SEG, 1], i * 4);
      if (i < SEG) wallIndex.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
    }
    curtain.setAttribute('position', this.wall);
    curtain.setAttribute('uv', new THREE.BufferAttribute(wallUv, 2));
    curtain.setIndex(wallIndex);
    this.wallMaterials = [[0.8, true], [0.16, false]].map(([opacity, depthTest]) => new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: { uColor: { value: this.color }, uAlpha: { value: 0 }, uOpacity: { value: opacity }, uTime: shared.uTime },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: /* glsl */ `
        uniform vec3 uColor; uniform float uAlpha, uOpacity, uTime;
        varying vec2 vUv;
        void main(){
          float h = clamp(vUv.y, 0.0, 1.0);
          float fade = (1.0 - h)*(1.0 - h);
          float ticks = 0.55 + 0.45*step(0.5, fract(vUv.x*48.0 + uTime*0.9 + h*0.8));
          float lip = smoothstep(0.14, 0.0, h);
          gl_FragColor = vec4(uColor*1.7, (fade*ticks*0.7 + lip)*uAlpha*uOpacity);
        }`,
    }));
    for (const [i, m] of this.wallMaterials.entries()) {
      const mesh = new THREE.Mesh(curtain, m);
      mesh.frustumCulled = false;
      mesh.renderOrder = 21 + i;
      this.group.add(mesh);
    }

    // a thin pillar of light standing on the spot
    const pillar = new THREE.CylinderGeometry(1, 1, 1, 12, 1, true);
    pillar.translate(0, 0.5, 0);
    this.pillarMaterial = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: { uColor: { value: this.color }, uAlpha: { value: 0 }, uTime: shared.uTime },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: 'uniform vec3 uColor; uniform float uAlpha, uTime; varying vec2 vUv; void main(){ float a = pow(max(1.0 - vUv.y, 0.0), 1.7)*(0.55 + 0.45*step(0.5, fract(vUv.y*14.0 - uTime*2.0))); gl_FragColor = vec4(uColor*1.5, a*uAlpha); }',
    });
    this.pillar = new THREE.Mesh(pillar, this.pillarMaterial);
    this.pillar.frustumCulled = false;
    this.pillar.renderOrder = 21;
    this.group.add(this.pillar);
    this.group.visible = false;
    this.alpha = 0;
    this.radius = 1;
    this.time = 0;
  }

  setColor(color) { this.color.set(color); }

  // point: where the spell will land; radius: how far it reaches
  update(dt, point, radius, stage, wanted) {
    this.alpha += ((wanted ? 1 : 0) - this.alpha) * Math.min(1, dt * (wanted ? 11 : 16));
    this.group.visible = this.alpha > 0.01;
    if (!this.group.visible || !point) return;
    this.time += dt;
    this.radius += (radius - this.radius) * Math.min(1, dt * 10);
    const R = this.radius;
    const terrain = this.game.terrain;
    const floor = (x, z) => Math.max(terrain.height(x, z), terrain.waterLevel) + 0.16;
    const P = this.position.array, I = this.info.array;
    const dist = this.game.camera.position.distanceTo(point);
    // keep the line visible from far away
    const width = clamp(0.09 + R * 0.012, 0.1, 0.5) * clamp(dist / 28, 1, 3);

    // [radius factor, width factor, pattern]
    const spec = [
      [1, 1.25, 0],
      stage >= 1 ? [0.8, 0.7, 1] : null,
      stage >= 3 ? [1.16, 0.55, 2] : null,
      [clamp(0.5 / R, 0.04, 0.3), 1, 0],
    ];
    let v = 0;
    for (let r = 0; r < RINGS; r++) {
      const s = spec[r];
      for (let i = 0; i <= SEG; i++) {
        const a = (i / SEG) * TAU + this.time * (r % 2 ? -0.35 : 0.25);
        const c = Math.cos(a), sn = Math.sin(a);
        for (let side = 0; side < 2; side++, v++) {
          const rr = s ? R * s[0] + (side - 0.5) * width * s[1] * 2 : 0;
          const x = point.x + c * rr, z = point.z + sn * rr;
          P[v * 3] = x;
          P[v * 3 + 1] = s ? floor(x, z) : -50;
          P[v * 3 + 2] = z;
          I[v * 3] = i / SEG;
          I[v * 3 + 1] = side;
          I[v * 3 + 2] = s ? s[2] : 0;
        }
      }
    }
    // chevrons marching inwards
    const count = stage >= 2 ? 8 : 4;
    const pulse = (this.time * (0.7 + stage * 0.22)) % 1;
    for (let k = 0; k < CHEVRONS; k++) {
      const a = (k / count) * TAU - this.time * 0.35;
      const c = Math.cos(a), sn = Math.sin(a);
      const at = R * (1.34 - pulse * 0.3);
      const len = clamp(R * 0.13, 0.4, 2.2) * (k < count ? 1 : 0);
      const pts = [[at - len, 0], [at, len * 0.5], [at, -len * 0.5]];
      for (const [radial, across] of pts) {
        const x = point.x + c * radial - sn * across, z = point.z + sn * radial + c * across;
        P[v * 3] = x;
        P[v * 3 + 1] = k < count ? floor(x, z) : -50;
        P[v * 3 + 2] = z;
        I[v * 3] = 0;
        I[v * 3 + 1] = 0.5;
        I[v * 3 + 2] = 3;
        v++;
      }
    }
    this.position.needsUpdate = true;
    this.info.needsUpdate = true;
    for (const m of this.materials) m.uniforms.uAlpha.value = this.alpha;

    const rise = clamp(dist * 0.024, 0.3, 1.9) * (1 + stage * 0.12);
    const W = this.wall.array;
    for (let i = 0; i <= SEG; i++) {
      const a = (i / SEG) * TAU;
      const x = point.x + Math.cos(a) * R, z = point.z + Math.sin(a) * R;
      const y = floor(x, z) - 0.1;
      W.set([x, y, z, x, y + rise, z], i * 6);
    }
    this.wall.needsUpdate = true;
    for (const m of this.wallMaterials) m.uniforms.uAlpha.value = this.alpha;

    const ground = floor(point.x, point.z) - 0.1;
    this.pillar.position.set(point.x, Math.max(ground, point.y - 0.1), point.z);
    const girth = clamp(dist * 0.006, 0.07, 0.55) * (1 + stage * 0.15);
    this.pillar.scale.set(girth, 3.5 + stage * 3, girth);
    this.pillar.quaternion.setFromUnitVectors(up, up);
    this.pillarMaterial.uniforms.uAlpha.value = this.alpha * 0.75;
  }

  hide() {
    this.alpha = 0;
    this.group.visible = false;
  }
}
