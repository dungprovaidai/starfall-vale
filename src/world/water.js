import * as THREE from 'three';
import { NOISE } from '../render/glsl.js';
import { shared } from '../render/materials.js';
import { HALF, WATER_Y, LAKE, riverZ } from './layout.js';

const VS = /* glsl */ `
varying vec3 vW;
void main(){
  vW = (modelMatrix*vec4(position, 1.0)).xyz;
  gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}
`;

const FS = /* glsl */ `
uniform sampler2D uHeight;
uniform float uTime, uLevel, uHalf;
uniform vec4 uRipple[8];
uniform vec4 uShock;
uniform vec3 uCam;
varying vec3 vW;
${NOISE}
void main(){
  vec2 huv = (vW.xz + uHalf + 0.5)/(uHalf*2.0 + 1.0);
  float depth = uLevel - texture2D(uHeight, huv).r;
  if (depth < -0.05) discard;
  vec3 view = normalize(uCam - vW);
  float fres = pow(1.0 - clamp(view.y, 0.0, 1.0), 3.0);
  vec3 deep = vec3(0.025, 0.075, 0.24), shallow = vec3(0.09, 0.46, 0.50);
  vec3 col = mix(shallow, deep, smoothstep(0.15, 2.0, depth));
  col = mix(col, vec3(0.80, 0.42, 0.52), fres*0.65);
  float flow = uTime*0.85;
  float n1 = vnoise(vec3(vW.x*0.55 - flow, vW.z*1.5, uTime*0.18));
  float n2 = vnoise(vec3(vW.x*1.4 - flow*1.9, vW.z*2.9 + 5.0, uTime*0.3));
  float line = smoothstep(0.045, 0.0, abs(n1 - 0.52))*step(0.45, n2);
  col += vec3(0.55, 0.8, 1.0)*line*0.55;
  float glint = step(0.88, vnoise(vec3(vW.xz*4.0 + vec2(-flow*2.0, 0.0), uTime*1.5)))*fres;
  col += vec3(2.2, 1.5, 1.0)*glint*0.8;
  float ring = 0.0;
  for (int i=0;i<8;i++){
    vec4 r = uRipple[i];
    float age = uTime - r.z;
    if (r.w <= 0.0 || age < 0.0 || age > 2.5) continue;
    float d = length(vW.xz - r.xy);
    ring += smoothstep(0.16, 0.0, abs(d - age*3.2*r.w))*(1.0 - age/2.5);
    ring += smoothstep(0.10, 0.0, abs(d - age*1.9*r.w))*(1.0 - age/2.5)*0.6;
  }
  col += vec3(0.8, 0.95, 1.0)*ring*0.7;
  float since = uTime - uShock.z;
  if (uShock.w > 0.0 && since >= 0.0 && since < 1.8) {
    float d = length(vW.xz - uShock.xy);
    float reach = min(uShock.w, 3.0 + since*40.0);
    float charge = smoothstep(reach, reach*0.35, d)*(1.0 - since/1.8);
    float arc = smoothstep(0.045, 0.0, abs(vnoise(vec3(vW.xz*1.1, floor(uTime*20.0))) - 0.5)) + 0.7*smoothstep(0.05, 0.0, abs(vnoise(vec3(vW.xz*2.9 + 7.0, floor(uTime*24.0))) - 0.5));
    col += (vec3(1.0, 1.8, 4.5)*arc + vec3(0.05, 0.16, 0.5))*charge;
  }
  float wob = vnoise(vec3(vW.xz*2.3, uTime*0.9));
  float foam = step(depth, 0.10 + wob*0.2) + step(abs(depth - 0.42 - 0.12*sin(uTime*1.6 + vW.x*0.7)), 0.035)*step(0.5, wob);
  col = mix(col, vec3(0.86, 0.93, 1.05), clamp(foam, 0.0, 1.0)*0.85);
  gl_FragColor = vec4(col, mix(0.72, 0.93, smoothstep(0.1, 1.5, depth)) + foam*0.2);
}
`;

export class Water {
  constructor(terrain, scene) {
    const pos = [], index = [];
    // a strip of quads; where the ground rises above the water the shader discards it
    const strip = (rows, across, point) => {
      const start = pos.length / 3;
      for (let r = 0; r <= rows; r++) for (let i = 0; i <= across; i++) pos.push(...point(r / rows, i / across));
      for (let r = 0; r < rows; r++) {
        for (let i = 0; i < across; i++) {
          const a = start + r * (across + 1) + i, b = a + across + 1;
          index.push(a, a + 1, b, b, a + 1, b + 1);
        }
      }
    };
    strip(HALF, 8, (u, v) => { const x = -HALF + u * HALF * 2; return [x, WATER_Y, riverZ(x) - 9 + 18 * v]; });
    // lake and the channel that feeds it, a hair above the river to avoid fighting where they meet
    const y = WATER_Y + 0.004;
    const south = (x) => riverZ(x) + 9;
    strip(6, 4, (u, v) => [116 + 12 * v, y, south(122) + (LAKE.z - LAKE.r - 2 - south(122)) * u]);
    const R = LAKE.r + 5;
    strip(24, 48, (u, v) => {
      const r = u * R, a = -v * Math.PI * 2;
      return [LAKE.x + Math.cos(a) * r, y, Math.max(LAKE.z + Math.sin(a) * r, south(LAKE.x + Math.cos(a) * r) - 0.4)];
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(index);
    this.ripples = Array.from({ length: 8 }, () => new THREE.Vector4());
    this.next = 0;
    this.material = new THREE.ShaderMaterial({
      vertexShader: VS,
      fragmentShader: FS,
      transparent: true,
      side: THREE.DoubleSide,
      uniforms: {
        uHeight: { value: terrain.heightTexture },
        uTime: shared.uTime,
        uLevel: { value: WATER_Y },
        uHalf: { value: HALF },
        uRipple: { value: this.ripples },
        uShock: { value: (this.charge = new THREE.Vector4()) },
        uCam: { value: new THREE.Vector3() },
      },
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.renderOrder = 1;
    scene.add(this.mesh);
  }

  shock(x, z, radius) {
    this.charge.set(x, z, shared.uTime.value, radius);
  }

  ripple(x, z, strength = 1) {
    this.ripples[this.next].set(x, z, shared.uTime.value, strength);
    this.next = (this.next + 1) % this.ripples.length;
  }

  update(camera) {
    this.material.uniforms.uCam.value.copy(camera.position);
  }

  clear() {
    for (const r of this.ripples) r.set(0, 0, 0, 0);
    this.charge.set(0, 0, 0, 0);
  }
}
