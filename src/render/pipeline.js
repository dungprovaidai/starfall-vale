import * as THREE from 'three';

const VS = /* glsl */ `
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const COMBINE = /* glsl */ `
precision highp float;
uniform sampler2D tWorld, tDepth, tView;
uniform float uNear, uFar, uAspect, uOutline, uFog;
uniform vec2 uTexel;
uniform vec3 uFogColor;
uniform vec4 uShock[8];
uniform vec4 uHole[3];
varying vec2 vUv;

float lin(vec2 uv){
  float z = texture2D(tDepth, uv).x * 2.0 - 1.0;
  return (2.0*uNear*uFar) / (uFar + uNear - z*(uFar - uNear));
}

void main(){
  vec2 uv = vUv;
  vec2 asp = vec2(uAspect, 1.0);
  float ring = 0.0;
  for (int i=0;i<8;i++){
    vec4 s = uShock[i];
    if (s.w == 0.0) continue;
    vec2 d = (vUv - s.xy)*asp;
    float r = length(d);
    float th = 0.018 + s.z*0.13;
    float bq = (r - s.z)/th;
    float band = exp(-bq*bq);
    uv -= (d/max(r,1e-4))*band*s.w/asp;
    ring += band*abs(s.w);
  }
  float dim = 0.0, halo = 0.0;
  for (int i=0;i<3;i++){
    vec4 h = uHole[i];
    if (h.w == 0.0) continue;
    vec2 d = (vUv - h.xy)*asp;
    float r = length(d);
    float R = h.z;
    float fall = smoothstep(R*7.0, R*1.2, r);
    float bend = h.w * R*R / max(r, R*0.55) * fall;
    vec2 dir = d/max(r,1e-4);
    // swirl the sampled background around the singularity
    vec2 tang = vec2(-dir.y, dir.x);
    uv -= (dir*bend*1.15 + tang*bend*0.55)/asp;
    dim = max(dim, smoothstep(R*3.2, R*0.9, r)*0.65*h.w);
    float hq = (r - R*1.28)/(R*0.13);
    halo += exp(-hq*hq)*h.w;
  }
  uv = clamp(uv, vec2(0.001), vec2(0.999));
  vec3 col = texture2D(tWorld, uv).rgb;
  float raw = texture2D(tDepth, uv).x;
  if (raw < 0.99999) {
    float c = lin(uv);
    if (uOutline > 0.0) {
      float l = lin(uv - vec2(uTexel.x,0.0)), r = lin(uv + vec2(uTexel.x,0.0));
      float u = lin(uv + vec2(0.0,uTexel.y)), d = lin(uv - vec2(0.0,uTexel.y));
      float e = (abs(l + r - 2.0*c) + abs(u + d - 2.0*c)) / c;
      float edge = smoothstep(0.012, 0.045, e) * (1.0 - smoothstep(35.0, 120.0, c));
      col *= 1.0 - edge*uOutline;
    }
    float f = 1.0 - exp(-pow(max(c - 25.0, 0.0)*uFog, 1.4));
    col = mix(col, uFogColor, clamp(f, 0.0, 0.92));
  }
  col *= 1.0 - dim;
  col += vec3(1.3,0.55,2.4)*halo*0.8;
  col += col*ring*5.0;
  vec4 v = texture2D(tView, vUv);
  col = col*(1.0 - clamp(v.a, 0.0, 1.0)) + v.rgb;
  gl_FragColor = vec4(col, 1.0);
}
`;

const BRIGHT = /* glsl */ `
uniform sampler2D tSrc;
uniform vec2 uTexel;
uniform float uThreshold;
varying vec2 vUv;
vec3 pre(vec2 uv){
  vec3 c = texture2D(tSrc, uv).rgb;
  if (any(isnan(c))) return vec3(0.0);
  c = min(c, vec3(40.0));
  float l = max(c.r, max(c.g, c.b));
  float soft = clamp(l - uThreshold + 0.35, 0.0, 0.7);
  soft = soft*soft/1.4;
  float k = max(soft, l - uThreshold)/max(l, 1e-4);
  return c*k;
}
void main(){
  vec3 s = pre(vUv + uTexel*vec2(-1,-1)) + pre(vUv + uTexel*vec2(1,-1)) + pre(vUv + uTexel*vec2(-1,1)) + pre(vUv + uTexel*vec2(1,1));
  gl_FragColor = vec4(s*0.25, 1.0);
}
`;

const DOWN = /* glsl */ `
uniform sampler2D tSrc;
uniform vec2 uTexel;
varying vec2 vUv;
void main(){
  vec3 s = texture2D(tSrc, vUv).rgb*4.0;
  s += texture2D(tSrc, vUv + uTexel*vec2(-1,-1)).rgb;
  s += texture2D(tSrc, vUv + uTexel*vec2(1,-1)).rgb;
  s += texture2D(tSrc, vUv + uTexel*vec2(-1,1)).rgb;
  s += texture2D(tSrc, vUv + uTexel*vec2(1,1)).rgb;
  gl_FragColor = vec4(s/8.0, 1.0);
}
`;

const UPS = /* glsl */ `
uniform sampler2D tSrc;
uniform vec2 uTexel;
varying vec2 vUv;
void main(){
  vec3 s = texture2D(tSrc, vUv + uTexel*vec2(-2,0)).rgb + texture2D(tSrc, vUv + uTexel*vec2(2,0)).rgb
         + texture2D(tSrc, vUv + uTexel*vec2(0,2)).rgb + texture2D(tSrc, vUv + uTexel*vec2(0,-2)).rgb;
  s += 2.0*(texture2D(tSrc, vUv + uTexel*vec2(-1,1)).rgb + texture2D(tSrc, vUv + uTexel*vec2(1,1)).rgb
         + texture2D(tSrc, vUv + uTexel*vec2(-1,-1)).rgb + texture2D(tSrc, vUv + uTexel*vec2(1,-1)).rgb);
  gl_FragColor = vec4(s/12.0, 1.0);
}
`;

const FINAL = /* glsl */ `
uniform sampler2D tSrc, tBloom;
uniform float uBloom, uTime, uAberr, uImpact, uSpeed, uSlow, uRays, uDark, uExposure, uAspect;
uniform vec4 uFlash;
uniform vec2 uRayPos;
uniform vec3 uImpactTint;
varying vec2 vUv;

float hash(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1)))*43758.5453); }

vec3 toSRGB(vec3 c){ return mix(c*12.92, 1.055*pow(c, vec3(1.0/2.4)) - 0.055, step(0.0031308, c)); }

vec3 shoulder(vec3 c){
  vec3 k = vec3(0.72);
  vec3 hi = k + (1.0-k)*(1.0 - exp(-(c - k)/(1.0-k)));
  vec3 m = mix(c, hi, step(k, c));
  float peak = max(c.r, max(c.g, c.b));
  return mix(m, vec3(1.0), smoothstep(2.5, 11.0, peak)*0.8);
}

void main(){
  vec2 uv = vUv;
  vec2 cen = uv - 0.5;
  vec2 off = cen*dot(cen,cen)*uAberr;
  vec3 col;
  col.r = texture2D(tSrc, uv + off).r;
  col.g = texture2D(tSrc, uv).g;
  col.b = texture2D(tSrc, uv - off).b;
  col += texture2D(tBloom, uv).rgb * uBloom;
  if (uRays > 0.001) {
    vec2 d = (uRayPos - uv)/28.0;
    vec2 p = uv + d*hash(uv*917.0 + uTime);
    vec3 acc = vec3(0.0);
    float w = 1.0;
    for (int i=0;i<28;i++){ acc += texture2D(tBloom, clamp(p, 0.0, 1.0)).rgb*w; p += d; w *= 0.94; }
    col += acc*uRays*0.09;
  }
  float lum = dot(col, vec3(0.299,0.587,0.114));
  col *= 1.0 - uDark*0.42*(1.0 - smoothstep(0.6, 1.6, lum));
  col *= uExposure;
  col = shoulder(col);
  // gentle anime grade: lift shadows toward violet, keep colours rich
  float l2 = dot(col, vec3(0.299,0.587,0.114));
  col = mix(vec3(l2), col, 1.12);
  col += vec3(0.012,0.006,0.034)*(1.0 - smoothstep(0.0, 0.45, l2));
  if (uSlow > 0.001) {
    vec3 s = mix(vec3(l2), col, 0.55)*vec3(0.86,0.95,1.18);
    col = mix(col, s, uSlow);
  }
  vec2 ac = cen*vec2(uAspect,1.0);
  float ang = atan(ac.y, ac.x);
  float rad = length(ac);
  if (uSpeed > 0.001) {
    float n = hash(vec2(floor(ang*90.0), floor(uTime*24.0)));
    float line = step(0.82, n)*smoothstep(0.38 + n*0.3, 0.95, rad);
    col += vec3(0.85,0.9,1.0)*line*uSpeed*0.55;
  }
  if (uImpact > 0.001) {
    float n = hash(vec2(floor(ang*120.0), floor(uTime*30.0)));
    float lines = step(0.7, n)*smoothstep(0.16 + n*0.34, 0.8, rad);
    float v = smoothstep(0.22, 0.52, dot(col, vec3(0.333)));
    vec3 ink = mix(uImpactTint*0.12, vec3(1.0), 1.0 - v);
    ink = mix(ink, vec3(0.02,0.0,0.05), lines);
    col = mix(col, ink, uImpact);
  }
  col = mix(col, uFlash.rgb, clamp(uFlash.a, 0.0, 1.0));
  col *= 1.0 - smoothstep(0.55, 1.25, rad)*0.38;
  col = toSRGB(clamp(col, 0.0, 1.0));
  col += (hash(uv*vec2(1231.0, 773.0) + fract(uTime)) - 0.5)/255.0;
  gl_FragColor = vec4(col, 1.0);
}
`;

function pass(fragmentShader, uniforms, extra = {}) {
  return new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader, uniforms, depthTest: false, depthWrite: false, ...extra });
}

export const QUALITY = {
  high: { scale: 1, maxPR: 1.5, samples: 4, shadow: 2048, bodies: 750, debris: 9000, grass: 1, bloomLevels: 5 },
  medium: { scale: 1, maxPR: 1.0, samples: 2, shadow: 1536, bodies: 480, debris: 6000, grass: 0.6, bloomLevels: 5 },
  low: { scale: 0.75, maxPR: 1.0, samples: 0, shadow: 1024, bodies: 260, debris: 3500, grass: 0.3, bloomLevels: 4 },
};

export class Pipeline {
  constructor(canvas) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.autoClear = false;
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.quad.frustumCulled = false;
    this.quadScene = new THREE.Scene();
    this.emptyScene = new THREE.Scene();
    this.quadScene.add(this.quad);
    this.quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quality = QUALITY.high;
    this.autoScale = 1;

    const t = { value: null };
    this.combine = pass(COMBINE, {
      tWorld: { ...t }, tDepth: { ...t }, tView: { ...t },
      uNear: { value: 0.1 }, uFar: { value: 900 }, uAspect: { value: 1 }, uOutline: { value: 0.42 },
      uFog: { value: 0.0036 }, uTexel: { value: new THREE.Vector2() }, uFogColor: { value: new THREE.Color(0xd5a6bd) },
      uShock: { value: Array.from({ length: 8 }, () => new THREE.Vector4()) },
      uHole: { value: Array.from({ length: 3 }, () => new THREE.Vector4()) },
    });
    this.bright = pass(BRIGHT, { tSrc: { ...t }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 1.18 } });
    this.down = pass(DOWN, { tSrc: { ...t }, uTexel: { value: new THREE.Vector2() } });
    this.up = pass(UPS, { tSrc: { ...t }, uTexel: { value: new THREE.Vector2() } }, { blending: THREE.AdditiveBlending, transparent: true });
    this.final = pass(FINAL, {
      tSrc: { ...t }, tBloom: { ...t }, uBloom: { value: 0.52 }, uTime: { value: 0 }, uAberr: { value: 0.003 },
      uImpact: { value: 0 }, uSpeed: { value: 0 }, uSlow: { value: 0 }, uRays: { value: 0 }, uDark: { value: 0 },
      uExposure: { value: 1.0 }, uAspect: { value: 1 }, uFlash: { value: new THREE.Vector4(1, 1, 1, 0) },
      uRayPos: { value: new THREE.Vector2(0.5, 0.5) }, uImpactTint: { value: new THREE.Color(0x6a4cff) },
    });
    this.targets = [];
  }

  setQuality(name) {
    this.quality = QUALITY[name] || QUALITY.high;
    this.autoScale = 1;
    this.resize();
  }

  resize() {
    const q = this.quality;
    const w = window.innerWidth, h = window.innerHeight;
    const pr = Math.min(window.devicePixelRatio || 1, q.maxPR) * q.scale * this.autoScale;
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(Math.floor(w * pr), Math.floor(h * pr), false);
    this.renderer.domElement.style.width = `${w}px`;
    this.renderer.domElement.style.height = `${h}px`;
    const W = Math.max(2, Math.floor(w * pr)), H = Math.max(2, Math.floor(h * pr));
    for (const rt of this.targets) rt.dispose();
    const hdr = { type: THREE.HalfFloatType, depthBuffer: false };
    const depth = new THREE.DepthTexture(W, H);
    this.rtWorld = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: q.samples, depthTexture: depth });
    this.rtView = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: q.samples });
    this.rtComp = new THREE.WebGLRenderTarget(W, H, hdr);
    this.mips = [];
    let mw = W, mh = H;
    for (let i = 0; i < q.bloomLevels; i++) {
      mw = Math.max(2, mw >> 1);
      mh = Math.max(2, mh >> 1);
      this.mips.push(new THREE.WebGLRenderTarget(mw, mh, hdr));
    }
    this.targets = [this.rtWorld, this.rtView, this.rtComp, ...this.mips];
    this.combine.uniforms.uTexel.value.set(1 / W, 1 / H);
    this.combine.uniforms.uAspect.value = W / H;
    this.final.uniforms.uAspect.value = W / H;
    this.width = W;
    this.height = H;
  }

  blit(material, target, clear = true) {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    if (clear) this.renderer.clear();
    this.renderer.render(this.quadScene, this.quadCam);
  }

  render(scene, camera, viewScene, viewCamera) {
    const r = this.renderer;
    r.setRenderTarget(this.rtWorld);
    r.setClearColor(0x000000, 1);
    r.clear();
    r.render(scene, camera);

    r.setRenderTarget(this.rtView);
    r.setClearColor(0x000000, 0);
    r.clear();
    // always draw something, otherwise the multisample target keeps its last resolve
    r.render(viewScene || this.emptyScene, viewScene ? viewCamera : this.quadCam);
    r.setClearColor(0x000000, 1);

    const c = this.combine.uniforms;
    c.tWorld.value = this.rtWorld.texture;
    c.tDepth.value = this.rtWorld.depthTexture;
    c.tView.value = this.rtView.texture;
    c.uNear.value = camera.near;
    c.uFar.value = camera.far;
    this.blit(this.combine, this.rtComp);

    let src = this.rtComp;
    for (let i = 0; i < this.mips.length; i++) {
      const m = i === 0 ? this.bright : this.down;
      m.uniforms.tSrc.value = src.texture;
      m.uniforms.uTexel.value.set(0.75 / src.width, 0.75 / src.height);
      this.blit(m, this.mips[i]);
      src = this.mips[i];
    }
    for (let i = this.mips.length - 1; i > 0; i--) {
      this.up.uniforms.tSrc.value = this.mips[i].texture;
      this.up.uniforms.uTexel.value.set(0.5 / this.mips[i].width, 0.5 / this.mips[i].height);
      this.blit(this.up, this.mips[i - 1], false);
    }
    this.final.uniforms.tSrc.value = this.rtComp.texture;
    this.final.uniforms.tBloom.value = this.mips[0].texture;
    this.blit(this.final, null);
  }
}
