import * as THREE from 'three';
import { NOISE } from './glsl.js';

let ramp = null;
export function toonRamp() {
  if (ramp) return ramp;
  const w = 64, data = new Uint8Array(w * 4);
  const s = (a, b, x) => Math.min(1, Math.max(0, (x - a) / (b - a)));
  for (let i = 0; i < w; i++) {
    const x = i / (w - 1);
    const v = 0.2 + 0.52 * s(0.49, 0.55, x) + 0.28 * s(0.72, 0.79, x);
    data.set([v * 255, v * 255, v * 255, 255], i * 4);
  }
  ramp = new THREE.DataTexture(data, w, 1);
  ramp.minFilter = ramp.magFilter = THREE.LinearFilter;
  ramp.needsUpdate = true;
  return ramp;
}

export const shared = {
  uTime: { value: 0 },
  uRim: { value: new THREE.Color(0x8f86ff) },
  uWind: { value: new THREE.Vector3(1, 0, 0.6) }, // direction x, z and strength
  uPush: { value: Array.from({ length: 4 }, () => new THREE.Vector4()) }, // blast waves
};

const RIM = /* glsl */ `
  {
    float rimF = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0);
    outgoingLight += uRim * rimF * RIM_STRENGTH * (0.35 + diffuseColor.rgb);
  }
`;

export function toon(params = {}, rim = 0.25) {
  // MeshToonMaterial has no flatShading constructor parameter, so it is set afterwards
  const { flatShading, ...rest } = params;
  const m = new THREE.MeshToonMaterial({ gradientMap: toonRamp(), ...rest });
  if (flatShading) m.flatShading = true;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uRim = shared.uRim;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform vec3 uRim;\n#define RIM_STRENGTH ${rim.toFixed(3)}`)
      .replace('#include <opaque_fragment>', `${RIM}\n#include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => `toon-rim-${rim}`;
  return m;
}

// Material for every destructible piece. Surface detail is painted in the shader so that
// thousands of differently sized blocks can share one instanced draw call.
export const KIND = { stone: 0, wood: 1, roof: 2, plaster: 3, window: 4, chunk: 5, leaf: 6, trunk: 7, ice: 8, metal: 9, pine: 10, cloth: 11 };

export function pieceMaterial(kind) {
  const params = { gradientMap: toonRamp(), color: 0xffffff };
  const m = new THREE.MeshToonMaterial(params);
  const flat = kind === 'chunk';
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uRim = shared.uRim;
    sh.uniforms.uWind = shared.uWind;
    sh.uniforms.uPush = shared.uPush;
    sh.uniforms.uTime = shared.uTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec4 aFx;
        varying vec4 vFx;
        varying vec3 vLocal;
        varying vec3 vHalf;
        varying vec3 vObjN;
        uniform float uTime;
        uniform vec3 uWind;
        uniform vec4 uPush[4];`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 iscale = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        vFx = aFx;
        vLocal = position * iscale;
        vHalf = iscale * 0.5;
        vObjN = normal;
        ${kind === 'leaf' || kind === 'pine' ? `
        // canopies lean with the wind and shudder as a blast wave passes
        vec3 wp = instanceMatrix[3].xyz;
        float gust = sin(uTime*1.8 - dot(wp.xz, uWind.xy)*0.19 + wp.y*0.35);
        vec3 off = vec3(uWind.x, 0.0, uWind.y)*(0.07 + 0.09*gust)*uWind.z + vec3(sin(uTime*3.1 + aFx.w*40.0 + position.y*3.0), 0.0, cos(uTime*2.7 + aFx.w*23.0))*0.03;
        for (int i=0;i<4;i++){
          vec4 pw = uPush[i];
          if (pw.w <= 0.0) continue;
          vec2 d = wp.xz - pw.xy;
          float r = length(d);
          float fq = (r - pw.z)/2.6;
          off.xz += d/max(r, 0.1)*exp(-fq*fq)*pw.w*0.75;
        }
        off *= 0.65 + position.y;
        vec3 ax = instanceMatrix[0].xyz, az = instanceMatrix[2].xyz;
        transformed.x += dot(ax, off)/max(dot(ax, ax), 0.01);
        transformed.z += dot(az, off)/max(dot(az, az), 0.01);` : ''}`);

    const pattern = {
      stone: `
        float n = fbm3(vLocal*2.6 + vFx.w*31.0);
        diffuseColor.rgb *= 0.80 + n*0.42;
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb*vec3(0.82,0.98,0.80), smoothstep(0.56,0.70,vnoise(vLocal*1.1+vFx.w*9.0))*0.7);
        EDGE(0.055, 0.56)`,
      wood: `
        vec3 g = vLocal; vec3 hs = vHalf;
        if (hs.x >= hs.y && hs.x >= hs.z) g.x *= 0.12; else if (hs.y >= hs.z) g.y *= 0.12; else g.z *= 0.12;
        float gr = vnoise(g*17.0 + vFx.w*11.0);
        diffuseColor.rgb *= 0.78 + 0.28*step(0.42, gr) + 0.12*vnoise(g*41.0);
        EDGE(0.035, 0.6)`,
      roof: `
        float row = vLocal.z*3.6 + vFx.w*3.0;
        float col = vLocal.x*3.0 + floor(row)*0.5;
        float tile = h13(vec3(floor(row), floor(col), vFx.w*7.0));
        diffuseColor.rgb *= 0.82 + tile*0.34;
        diffuseColor.rgb *= mix(0.62, 1.0, smoothstep(0.0, 0.16, fract(row)));
        diffuseColor.rgb *= mix(0.8, 1.0, smoothstep(0.0, 0.08, abs(fract(col)-0.5)));
        EDGE(0.04, 0.65)`,
      plaster: `
        float n = fbm3(vLocal*1.7 + vFx.w*17.0);
        diffuseColor.rgb *= 0.9 + n*0.2;
        EDGE(0.03, 0.82)`,
      window: `
        float fx_ = abs(fract(vLocal.x*2.2+0.5)-0.5), fy_ = abs(fract(vLocal.y*2.2+0.5)-0.5), fz_ = abs(fract(vLocal.z*2.2+0.5)-0.5);
        float frame = step(0.07, fx_)*step(0.07, fy_)*step(0.07, fz_);
        totalEmissiveRadiance += diffuseColor.rgb * (1.25 + 0.15*sin(uTime*2.0 + vFx.w*50.0)) * frame * (1.0 - vFx.z);
        diffuseColor.rgb *= 0.25;
        EDGE(0.05, 0.3)`,
      chunk: `
        float n = fbm3(vLocal*4.0 + vFx.w*31.0);
        diffuseColor.rgb *= 0.76 + n*0.5;`,
      leaf: `
        float n = vnoise(vLocal*3.4 + vFx.w*13.0);
        diffuseColor.rgb *= 0.82 + 0.36*step(0.5, n) + 0.28*smoothstep(-0.2, 0.9, vObjN.y) - 0.12;`,
      pine: `
        float n = vnoise(vLocal*4.2 + vFx.w*13.0);
        diffuseColor.rgb *= 0.78 + 0.3*step(0.52, n) + 0.3*smoothstep(-0.2, 0.9, vObjN.y) - 0.08;`,
      trunk: `
        float gr = vnoise(vec3(vLocal.x*14.0, vLocal.y*2.2, vLocal.z*14.0) + vFx.w*5.0);
        diffuseColor.rgb *= 0.7 + 0.5*step(0.46, gr);`,
      ice: `
        float n = fbm3(vLocal*2.0 + vFx.w*3.0);
        diffuseColor.rgb *= 0.85 + n*0.3;
        totalEmissiveRadiance += vec3(0.10,0.28,0.55) * (0.35 + 0.65*n);`,
      metal: `
        diffuseColor.rgb *= 0.85 + 0.3*vnoise(vLocal*6.0);
        EDGE(0.03, 0.7)`,
      cloth: `
        diffuseColor.rgb *= mix(1.0, 1.9, step(0.34, abs(fract(vLocal.x*1.6)-0.5))*0.35) * (0.9 + 0.2*vnoise(vLocal*9.0));`,
    }[kind];

    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform vec3 uRim;
        uniform float uTime;
        varying vec4 vFx;
        varying vec3 vLocal;
        varying vec3 vHalf;
        varying vec3 vObjN;
        ${NOISE}
        #define EDGE(w, dark) { vec3 dd = vHalf - abs(vLocal); float md = dd.x+dd.y+dd.z - max(max(dd.x,dd.y),dd.z) - min(min(dd.x,dd.y),dd.z); diffuseColor.rgb *= mix(dark, 1.0, smoothstep(w*0.35, w, md)); diffuseColor.rgb *= 1.0 + 0.28*smoothstep(w, w*1.25, md)*(1.0-smoothstep(w*1.5, w*2.1, md)); }
        #define RIM_STRENGTH ${kind === 'ice' ? '1.6' : kind === 'leaf' || kind === 'pine' ? '0.38' : '0.2'}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        // vFx: x heat, y frost, z char, w seed
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.030,0.022,0.024), vFx.z*0.88);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        ${pattern}
        if (vFx.y > 0.001) {
          float fn = vnoise(vLocal*5.0 + vFx.w*19.0);
          float fm = clamp(vFx.y*(0.6+fn), 0.0, 1.0);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.55,0.76,1.0), fm*0.85);
          totalEmissiveRadiance += vec3(0.05,0.14,0.30)*fm + vec3(1.4)*step(0.93, vnoise(vLocal*23.0))*fm*0.5;
        }
        if (vFx.x > 0.001) {
          float cr = fbm3(vLocal*4.0 + vec3(0.0, -uTime*0.6, 0.0) + vFx.w*7.0);
          float glow = smoothstep(0.42, 0.62, cr);
          totalEmissiveRadiance += mix(vec3(0.9,0.12,0.02), vec3(3.6,1.5,0.25), glow) * vFx.x * (0.25 + glow);
        }`)
      .replace('#include <opaque_fragment>', `${RIM}\n#include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => `piece-${kind}`;
  if (flat) m.flatShading = true;
  return m;
}
