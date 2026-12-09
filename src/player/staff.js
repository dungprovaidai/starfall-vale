// The Starfall staff: twisted wood, gold filigree, a crescent cradle, a living crystal,
// rotating rune bands, orbiting shards and two ribbons that swing with real inertia.
import * as THREE from 'three';
import { toon } from '../render/materials.js';
import { NOISE } from '../render/glsl.js';
import { circleTextures } from '../fx/magicCircle.js';
import { TAU, lerp, smooth } from '../core/utils.js';

export const CRYSTAL_Y = 0.52;

function matcap(stops, spec) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  const grd = g.createLinearGradient(40, 0, 200, 256);
  for (const [o, col] of stops) grd.addColorStop(o, col);
  g.fillStyle = grd;
  g.fillRect(0, 0, 256, 256);
  // hard-edged anime highlights
  g.fillStyle = spec;
  g.beginPath();
  g.ellipse(88, 70, 38, 22, -0.7, 0, TAU);
  g.fill();
  g.globalAlpha = 0.7;
  g.beginPath();
  g.ellipse(182, 196, 44, 9, -0.75, 0, TAU);
  g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function additive(params) {
  return Object.assign(params, {
    transparent: true, depthWrite: false, blending: THREE.CustomBlending,
    blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  });
}

// tube whose radius changes along a curve
function taperedTube(curve, segments, radial, radiusAt, colorAt = null) {
  const frames = curve.computeFrenetFrames(segments, false);
  const pos = [], idx = [], col = [], nor = [];
  const p = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    curve.getPointAt(u, p);
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * TAU;
      n.copy(frames.normals[i]).multiplyScalar(Math.cos(a)).addScaledVector(frames.binormals[i], Math.sin(a));
      const r = radiusAt(u, a);
      pos.push(p.x + n.x * r, p.y + n.y * r, p.z + n.z * r);
      nor.push(n.x, n.y, n.z);
      if (colorAt) {
        const c = colorAt(u, a);
        col.push(c.r, c.g, c.b);
      }
      if (i < segments && j < radial) {
        const k = i * (radial + 1) + j;
        idx.push(k, k + radial + 1, k + 1, k + 1, k + radial + 1, k + radial + 2);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  if (colorAt) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

const V = (x, y, z) => new THREE.Vector3(x, y, z);

const CRYSTAL_VS = /* glsl */ `
varying vec3 vN, vV, vP;
void main(){
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal);
  vV = -mv.xyz;
  vP = position;
  gl_Position = projectionMatrix * mv;
}
`;
const CRYSTAL_FS = /* glsl */ `
uniform vec3 uColor, uColor2;
uniform float uTime, uEnergy;
varying vec3 vN, vV, vP;
${NOISE}
void main(){
  vec3 n = normalize(vN), v = normalize(vV);
  float fres = pow(max(1.0 - abs(dot(n, v)), 0.0), 2.0);
  float swirl = fbm3(vP*58.0 + vec3(0.0, -uTime*1.6, uTime*0.7));
  float vein = smoothstep(0.07, 0.0, abs(swirl - 0.5));
  float facet = dot(n, normalize(vec3(-0.5, 0.7, 0.5)));
  vec3 col = uColor*(0.28 + 0.34*step(0.15, facet) + 0.3*step(0.65, facet));
  col = mix(col, uColor2, smoothstep(0.4, 0.75, swirl));
  col += uColor2*vein*(0.8 + uEnergy*0.9);
  col += vec3(1.0)*fres*0.55 + vec3(1.3)*step(0.93, facet);
  col *= 0.95 + uEnergy*0.55 + 0.1*sin(uTime*3.0);
  gl_FragColor = vec4(col, 1.0);
}
`;

export class Staff {
  constructor() {
    this.group = new THREE.Group();
    const gold = new THREE.MeshMatcapMaterial({ matcap: matcap([[0, '#fff6c8'], [0.32, '#ffc763'], [0.55, '#a05a2e'], [0.7, '#ffb55c'], [1, '#5a2c3c']], '#fffdf0') });
    const silver = new THREE.MeshMatcapMaterial({ matcap: matcap([[0, '#ffffff'], [0.4, '#c9c4f0'], [0.6, '#5d5594'], [0.78, '#b9b0e8'], [1, '#2c2650']], '#ffffff') });
    const wood = toon({ vertexColors: true }, 0.45);
    const leather = toon({ color: 0x7a3558 }, 0.4);
    const g = this.group;
    const add = (geo, mat, y = 0) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.y = y;
      m.frustumCulled = false;
      g.add(m);
      return m;
    };
    const torus = (r, w, y, mat = gold) => {
      const m = add(new THREE.TorusGeometry(r, w, 10, 40), mat, y);
      m.rotation.x = Math.PI / 2;
      return m;
    };

    // twisted rosewood shaft
    const dark = new THREE.Color(0x40202c), light = new THREE.Color(0x8c4c44);
    const spine = new THREE.CatmullRomCurve3([V(0, -0.56, 0), V(0.004, -0.34, 0.002), V(0, -0.1, 0), V(0, 0.09, 0), V(-0.005, 0.24, -0.003), V(0, 0.4, 0)]);
    const groove = (u, a) => Math.sin(a * 3 + u * 46) * 0.5 + 0.5;
    add(taperedTube(spine, 140, 20, (u, a) => {
      const knot = Math.exp(-(((u - 0.3) / 0.025) ** 2)) * 0.004;
      const grip = smooth(0.4, 0.45, u) * smooth(0.68, 0.63, u);
      return lerp(0.0128, 0.0172, u) + groove(u, a) * 0.0028 * (1 - grip) + knot;
    }, (u, a) => dark.clone().lerp(light, Math.pow(groove(u, a), 2))), wood);

    // leather grip wrap
    for (const dir of [1, -1]) {
      const pts = [];
      for (let i = 0; i <= 120; i++) {
        const u = i / 120;
        const a = u * TAU * 7 * dir;
        pts.push(V(Math.cos(a) * 0.0182, -0.072 + u * 0.144, Math.sin(a) * 0.0182));
      }
      add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 260, 0.0036, 6), leather);
    }
    for (const y of [-0.082, 0.082]) {
      add(new THREE.CylinderGeometry(0.0212, 0.0212, 0.016, 28), gold, y);
      torus(0.022, 0.0034, y - 0.009);
      torus(0.022, 0.0034, y + 0.009);
    }
    // golden filigree vines
    for (const phase of [0, Math.PI]) {
      const pts = [];
      for (let i = 0; i <= 80; i++) {
        const u = i / 80;
        const a = phase + u * TAU * 2.4 * (phase ? 1 : 1);
        const r = 0.0205 - u * 0.001 + Math.sin(u * Math.PI) * 0.003;
        pts.push(V(Math.cos(a) * r, 0.098 + u * 0.27, Math.sin(a) * r));
      }
      add(taperedTube(new THREE.CatmullRomCurve3(pts), 200, 7, (u) => 0.0031 * (0.45 + Math.sin(u * Math.PI) * 0.7)), gold);
      for (let k = 0; k < 4; k++) {
        const u = 0.15 + k * 0.22 + (phase ? 0.09 : 0);
        const a = phase + u * TAU * 2.4;
        const leaf = add(new THREE.OctahedronGeometry(0.007), gold, 0.098 + u * 0.27);
        leaf.position.x = Math.cos(a) * 0.0245;
        leaf.position.z = Math.sin(a) * 0.0245;
        leaf.scale.set(0.55, 1.7, 0.55);
        leaf.rotation.set(Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5);
      }
    }
    for (const y of [-0.24, -0.4]) torus(0.0175, 0.003, y);

    // pommel
    add(new THREE.LatheGeometry([[0, -0.05], [0.008, -0.036], [0.02, -0.012], [0.017, 0], [0.022, 0.008], [0.016, 0.022]].map((p) => new THREE.Vector2(...p)), 24), gold, -0.572);
    const lowGem = add(new THREE.OctahedronGeometry(0.014), null, -0.635);
    lowGem.scale.y = 1.9;

    // head: ornate collar, claws and crescent
    add(new THREE.LatheGeometry([[0.017, -0.02], [0.025, -0.012], [0.019, -0.002], [0.021, 0.012], [0.034, 0.028], [0.03, 0.036], [0.018, 0.04], [0.016, 0.055], [0.024, 0.062], [0.008, 0.07]].map((p) => new THREE.Vector2(...p)), 32), gold, 0.384);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + Math.PI / 4;
      const c = Math.cos(a), s = Math.sin(a);
      const curve = new THREE.CatmullRomCurve3([V(c * 0.02, 0.42, s * 0.02), V(c * 0.052, 0.455, s * 0.052), V(c * 0.056, 0.505, s * 0.056), V(c * 0.04, 0.55, s * 0.04), V(c * 0.048, 0.578, s * 0.048)]);
      add(taperedTube(curve, 40, 8, (u) => 0.0062 * (1 - u * 0.82)), gold);
    }
    // crescent moon behind the crystal, facing the player
    const arc = (r, z, from, to, y0) => {
      const pts = [];
      for (let i = 0; i <= 48; i++) {
        const a = lerp(from, to, i / 48);
        pts.push(V(Math.cos(a) * r, y0 + Math.sin(a) * r, z));
      }
      return new THREE.CatmullRomCurve3(pts);
    };
    const big = arc(0.103, -0.018, Math.PI * 0.8, Math.PI * 2.2, CRYSTAL_Y + 0.008);
    add(taperedTube(big, 90, 10, (u) => 0.002 + Math.sin(u * Math.PI) * 0.0105), gold);
    add(taperedTube(arc(0.118, -0.018, Math.PI * 1.02, Math.PI * 1.98, CRYSTAL_Y + 0.012), 60, 8, (u) => 0.001 + Math.sin(u * Math.PI) * 0.0035), silver);
    for (const a of [Math.PI * 0.8, Math.PI * 2.2]) {
      const gem = add(new THREE.OctahedronGeometry(0.0105), null);
      gem.position.set(Math.cos(a) * 0.103, CRYSTAL_Y + 0.008 + Math.sin(a) * 0.103, -0.018);
      gem.scale.y = 1.8;
      (this.tipGems ||= []).push(gem);
    }
    for (let i = 0; i < 5; i++) {
      const a = Math.PI * (1.22 + i * 0.14);
      const spike = add(new THREE.ConeGeometry(0.0055, i === 2 ? 0.05 : 0.03, 6), gold);
      spike.position.set(Math.cos(a) * 0.128, CRYSTAL_Y + 0.012 + Math.sin(a) * 0.128, -0.018);
      spike.rotation.z = a - Math.PI / 2;
    }

    // crystal
    this.uniforms = { uColor: { value: new THREE.Color(0xff6a2a) }, uColor2: { value: new THREE.Color(0xffd070) }, uTime: { value: 0 }, uEnergy: { value: 0 } };
    const crystalMat = new THREE.ShaderMaterial({ vertexShader: CRYSTAL_VS, fragmentShader: CRYSTAL_FS, uniforms: this.uniforms });
    const shape = [[0, -0.062], [0.031, -0.018], [0.036, 0.022], [0, 0.074]].map((p) => new THREE.Vector2(...p));
    let cg = new THREE.LatheGeometry(shape, 6);
    cg = cg.toNonIndexed();
    cg.computeVertexNormals();
    this.crystal = add(cg, crystalMat, CRYSTAL_Y);
    lowGem.material = crystalMat;
    for (const gem of this.tipGems) gem.material = crystalMat;

    // soft glow around it
    this.halo = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.32), new THREE.ShaderMaterial(additive({
      uniforms: { color: this.uniforms.uColor, k: { value: 0.5 }, time: this.uniforms.uTime },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv - 0.5; vec4 c = modelViewMatrix*vec4(0.0,0.0,0.0,1.0); c.xy += position.xy*length(modelMatrix[0].xyz); gl_Position = projectionMatrix*c; }',
      fragmentShader: 'uniform vec3 color; uniform float k, time; varying vec2 vUv; void main(){ float r = length(vUv)*2.0; float a = atan(vUv.y, vUv.x); float g = exp(-r*r*9.0) + exp(-r*r*40.0)*0.6; g += pow(abs(cos(a*2.0 + time*0.7)), 40.0)*exp(-r*3.5)*0.35; gl_FragColor = vec4(color*1.6, g*k*smoothstep(1.0, 0.7, r)); }',
    })));
    this.halo.position.y = CRYSTAL_Y;
    this.halo.renderOrder = 5;
    this.halo.frustumCulled = false;
    g.add(this.halo);

    // six silver petals hinged on the collar; they unfold as power builds
    this.petals = [];
    const petalShape = new THREE.Shape();
    petalShape.moveTo(0, 0);
    petalShape.quadraticCurveTo(0.024, 0.022, 0.012, 0.062);
    petalShape.quadraticCurveTo(0.006, 0.088, 0, 0.108);
    petalShape.quadraticCurveTo(-0.006, 0.088, -0.012, 0.062);
    petalShape.quadraticCurveTo(-0.024, 0.022, 0, 0);
    const petalGeo = new THREE.ExtrudeGeometry(petalShape, { depth: 0.0025, bevelEnabled: true, bevelSize: 0.0018, bevelThickness: 0.0015, bevelSegments: 1, curveSegments: 10 });
    petalGeo.computeVertexNormals();
    const veinGeo = new THREE.OctahedronGeometry(0.0055);
    for (let i = 0; i < 6; i++) {
      const spin = new THREE.Group();
      spin.position.y = 0.424;
      spin.rotation.y = (i / 6) * TAU;
      const hinge = new THREE.Group();
      hinge.position.z = 0.025;
      const leaf = new THREE.Mesh(petalGeo, i % 2 ? gold : silver);
      const vein = new THREE.Mesh(veinGeo, null);
      vein.position.set(0, 0.052, 0.006);
      vein.scale.set(0.7, 2.6, 0.5);
      leaf.frustumCulled = vein.frustumCulled = false;
      hinge.add(leaf, vein);
      spin.add(hinge);
      g.add(spin);
      this.petals.push({ hinge, vein, back: i });
    }

    // five gems set up the shaft: one lights for each charge stage
    this.stageGems = [];
    for (let i = 0; i < 5; i++) {
      const y = 0.13 + i * 0.052;
      const mat = new THREE.MeshBasicMaterial({ color: 0x241c38 });
      const gem = add(new THREE.OctahedronGeometry(0.0078), mat, y);
      gem.position.z = 0.0245;
      gem.scale.set(0.9, 1.35, 0.7);
      const setting = add(new THREE.TorusGeometry(0.0085, 0.0017, 8, 20), gold, y);
      setting.position.z = 0.0232;
      this.stageGems.push({ gem, mat, lit: 0 });
    }

    // a crown ring that appears around the head from the third stage
    this.crown = new THREE.Group();
    this.crown.position.y = CRYSTAL_Y;
    const crownRing = new THREE.Mesh(new THREE.TorusGeometry(0.146, 0.0035, 8, 72), gold);
    crownRing.frustumCulled = false;
    this.crown.add(crownRing);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      const tooth = new THREE.Mesh(new THREE.OctahedronGeometry(i % 2 ? 0.008 : 0.012), null);
      tooth.position.set(Math.cos(a) * 0.146, Math.sin(a) * 0.146, 0);
      tooth.scale.set(0.55, 1.9, 0.55);
      tooth.rotation.z = a - Math.PI / 2;
      tooth.frustumCulled = false;
      this.crown.add(tooth);
    }
    this.crown.visible = false;
    this.crownScale = 0;
    this.openness = 0;
    g.add(this.crown);

    // rotating rune bands
    const tex = circleTextures();
    this.bands = [];
    const bandTex = (() => {
      const c = document.createElement('canvas');
      c.width = 1024;
      c.height = 64;
      const x = c.getContext('2d');
      for (let i = 0; i < 16; i++) x.drawImage(tex.runes[i % 8].image, i * 64 + 8, 8, 48, 48);
      x.fillStyle = '#fff';
      x.fillRect(0, 1, 1024, 3);
      x.fillRect(0, 60, 1024, 3);
      const t = new THREE.CanvasTexture(c);
      t.wrapS = THREE.RepeatWrapping;
      return t;
    })();
    for (const [r, h, tilt] of [[0.082, 0.017, 0.35], [0.066, 0.012, -0.8]]) {
      const mat = new THREE.MeshBasicMaterial(additive({ map: bandTex, color: new THREE.Color(0xffa040), side: THREE.DoubleSide }));
      const band = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 48, 1, true), mat);
      band.frustumCulled = false;
      const pivot = new THREE.Group();
      pivot.position.y = CRYSTAL_Y;
      pivot.rotation.set(tilt, 0, tilt * 0.5);
      pivot.add(band);
      g.add(pivot);
      this.bands.push({ band, pivot, mat });
    }
    for (const p of this.petals) p.vein.material = crystalMat;
    for (const t of this.crown.children) if (t.geometry.type === 'OctahedronGeometry') t.material = crystalMat;

    // orbiting shards
    this.shards = [];
    for (let i = 0; i < 5; i++) {
      const s = add(new THREE.OctahedronGeometry(0.0075), crystalMat);
      s.scale.y = 2;
      this.shards.push(s);
    }

    // ribbons: simulated in view space, rebuilt every frame
    this.ribbons = [
      this.makeRibbon(V(0.026, 0.39, 0.012), 11, 0.026, 0.013, 0xc8386a),
      this.makeRibbon(V(-0.024, 0.39, 0.012), 9, 0.025, 0.01, 0x5a4ad0),
    ];
    this.energy = 0;
    this.time = 0;
    this.spin = 0;
  }

  makeRibbon(anchor, count, seg, width, color) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 6), 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(count * 6).fill(0), 3));
    const n = geo.attributes.normal.array;
    for (let i = 0; i < count * 2; i++) n[i * 3 + 2] = 1;
    const idx = [];
    for (let i = 0; i < count - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
    geo.setIndex(idx);
    const mesh = new THREE.Mesh(geo, toon({ color, side: THREE.DoubleSide }, 0.5));
    mesh.frustumCulled = false;
    const charm = new THREE.Mesh(new THREE.OctahedronGeometry(0.009), new THREE.MeshBasicMaterial({ color: 0xffd88a }));
    charm.scale.y = 1.7;
    charm.frustumCulled = false;
    return { anchor, count, seg, width, mesh, charm, points: null, prev: null };
  }

  attachRibbons(scene) {
    for (const r of this.ribbons) scene.add(r.mesh, r.charm);
  }

  setColors(a, b) {
    this.gemColor = new THREE.Color(b);
    this.uniforms.uColor.value.set(a);
    this.uniforms.uColor2.value.set(b);
    for (const band of this.bands) band.mat.color.set(b).multiplyScalar(1.6);
  }

  update(dt, energy, stage = 0, charge = 0) {
    this.time += dt;
    this.energy += (energy - this.energy) * Math.min(1, dt * 12);
    const e = this.energy;
    this.uniforms.uTime.value = this.time;
    this.uniforms.uEnergy.value = Math.min(e, 1.05);
    this.crystal.rotation.y += dt * (0.5 + e * 6);
    this.crystal.position.y = CRYSTAL_Y + Math.sin(this.time * 2.1) * 0.004;
    this.halo.material.uniforms.k.value = 0.22 + Math.min(e, 1) * 0.1;
    this.halo.scale.setScalar(0.8 + e * 0.22 + Math.sin(this.time * 4) * 0.03);
    this.bands.forEach((b, i) => {
      b.band.rotation.y += dt * (i ? -1.4 : 0.9) * (1 + e * 5);
      b.mat.opacity = 0.55 + e * 0.45;
      b.pivot.scale.setScalar(1 + e * 0.18);
    });
    // petals: slightly parted at rest, wide open at full power
    this.openness += ((charge * 0.75 + (stage >= 4 ? 0.25 : 0) + e * 0.08) - this.openness) * Math.min(1, dt * 9);
    for (const p of this.petals) {
      const flutter = stage >= 4 ? Math.sin(this.time * 22 + p.back * 2) * 0.035 : 0;
      p.hinge.rotation.x = 0.34 + this.openness * 1.05 + flutter;
    }
    this.stageGems.forEach((s, i) => {
      const on = charge > 0 && stage >= i ? 1 : 0;
      s.lit += (on - s.lit) * Math.min(1, dt * 14);
      s.mat.color.set(0x241c38).lerp(this.gemColor || s.mat.color, s.lit).multiplyScalar(1 + s.lit * (1.6 + Math.sin(this.time * 9 - i) * 0.3));
      s.gem.scale.set(0.9 + s.lit * 0.25, 1.35 + s.lit * 0.35, 0.7 + s.lit * 0.2);
    });
    this.crownScale += ((stage >= 3 ? 1 : 0) - this.crownScale) * Math.min(1, dt * 8);
    this.crown.visible = this.crownScale > 0.04;
    this.crown.scale.setScalar(this.crownScale * (stage >= 4 ? 1.12 : 0.94));
    this.crown.rotation.z += dt * (1.2 + e * 2.5) * (stage >= 4 ? 1.8 : 1);
    this.crown.rotation.y = Math.sin(this.time * 1.7) * 0.22;
    this.spin += dt * (1.1 + e * 7);
    this.shards.forEach((s, i) => {
      const a = this.spin + (i / this.shards.length) * TAU;
      const r = 0.105 - e * 0.03 + this.openness * 0.075;
      s.scale.set(1 + this.openness * 0.5, 2 + this.openness, 1 + this.openness * 0.5);
      s.position.set(Math.cos(a) * r, CRYSTAL_Y + Math.sin(a * 2 + i) * 0.03, Math.sin(a) * r);
      s.rotation.set(a, a * 1.7, 0);
    });
  }

  // `eye` turns the ribbons to face a world camera; without it they face down the view axis
  simulateRibbons(dt, eye = null) {
    dt = Math.min(dt, 1 / 40);
    this.group.updateWorldMatrix(true, false);
    const m = this.group.matrixWorld;
    const a = new THREE.Vector3(), side = new THREE.Vector3(), tmp = new THREE.Vector3();
    for (const r of this.ribbons) {
      a.copy(r.anchor).applyMatrix4(m);
      if (!r.points) {
        r.points = Array.from({ length: r.count }, (_, i) => a.clone().add(V(0, -i * r.seg * (this.scale || 1), 0)));
        r.prev = r.points.map((p) => p.clone());
      }
      r.points[0].copy(a);
      for (let i = 1; i < r.count; i++) {
        const p = r.points[i], q = r.prev[i];
        tmp.copy(p);
        p.addScaledVector(side.subVectors(p, q).clampLength(0, 0.012 * (this.scale || 1)), 0.86);
        p.y -= 1.9 * dt * dt;
        p.x += Math.sin(this.time * 3.2 + i * 0.55 + r.width * 500) * 0.16 * dt * dt * i;
        p.z += Math.cos(this.time * 2.4 + i * 0.4) * 0.1 * dt * dt * i;
        q.copy(tmp);
      }
      for (let it = 0; it < 4; it++) {
        for (let i = 1; i < r.count; i++) {
          const p = r.points[i], prev = r.points[i - 1];
          // a little stiffness keeps the cloth from folding into zigzags
          if (i > 1) p.lerp(tmp.copy(prev).multiplyScalar(2).sub(r.points[i - 2]), 0.09);
          tmp.subVectors(p, prev);
          const len = tmp.length() || 1e-5;
          p.copy(prev).addScaledVector(tmp, (r.seg * (this.scale || 1)) / len);
        }
      }
      const pos = r.mesh.geometry.attributes.position.array;
      for (let i = 0; i < r.count; i++) {
        const p = r.points[i];
        const next = r.points[Math.min(i + 1, r.count - 1)], prev = r.points[Math.max(0, i - 1)];
        tmp.subVectors(next, prev);
        if (eye) side.subVectors(eye, p).cross(tmp);
        else side.set(tmp.y, -tmp.x, 0);
        side.normalize().multiplyScalar(r.width * (this.scale || 1) * (1 - (i / r.count) * 0.35) * (0.75 + 0.25 * Math.sin(i * 0.8 + this.time * 2)));
        pos.set([p.x - side.x, p.y - side.y, p.z - side.z, p.x + side.x, p.y + side.y, p.z + side.z], i * 6);
      }
      r.mesh.geometry.attributes.position.needsUpdate = true;
      r.charm.position.copy(r.points[r.count - 1]).y -= 0.01;
      r.charm.rotation.y = this.time * 2;
      r.charm.scale.set(1, 1.7, 1).multiplyScalar(this.scale || 1);
    }
  }
}
