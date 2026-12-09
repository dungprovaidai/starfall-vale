// Procedurally drawn magic circles: rings, runic lettering and star polygons.
import * as THREE from 'three';
import { seeded, TAU, clamp, ease } from '../core/utils.js';

function drawRune(g, rng, size) {
  const pts = [];
  for (let y = 0; y < 3; y++) for (let x = 0; x < 2; x++) pts.push([(x - 0.5) * size * 0.65, (y - 1) * size * 0.5]);
  g.beginPath();
  g.moveTo(0, -size * 0.52);
  g.lineTo(0, size * 0.52);
  const strokes = 2 + Math.floor(rng() * 3);
  for (let i = 0; i < strokes; i++) {
    const a = pts[Math.floor(rng() * pts.length)], b = pts[Math.floor(rng() * pts.length)];
    g.moveTo(a[0], a[1]);
    if (rng() < 0.25) g.quadraticCurveTo(0, 0, b[0], b[1]);
    else g.lineTo(b[0], b[1]);
  }
  g.stroke();
}

function canvasTexture(size, paint) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.translate(size / 2, size / 2);
  g.strokeStyle = g.fillStyle = '#fff';
  g.lineCap = g.lineJoin = 'round';
  paint(g, size / 2);
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 8;
  return t;
}

const ring = (g, r, w) => {
  g.lineWidth = w;
  g.beginPath();
  g.arc(0, 0, r, 0, TAU);
  g.stroke();
};

const polygon = (g, r, n, step, w, rot = -Math.PI / 2) => {
  g.lineWidth = w;
  g.beginPath();
  const seen = new Set();
  for (let start = 0; start < n; start++) {
    if (seen.has(start)) continue;
    let i = start;
    g.moveTo(Math.cos(rot + (i / n) * TAU) * r, Math.sin(rot + (i / n) * TAU) * r);
    do {
      seen.add(i);
      i = (i + step) % n;
      g.lineTo(Math.cos(rot + (i / n) * TAU) * r, Math.sin(rot + (i / n) * TAU) * r);
    } while (i !== start);
  }
  g.stroke();
};

const runeBand = (g, rng, r, size, count, width) => {
  g.lineWidth = width;
  for (let i = 0; i < count; i++) {
    g.save();
    g.rotate((i / count) * TAU);
    g.translate(0, -r);
    drawRune(g, rng, size);
    g.restore();
  }
};

function outerRing(seed) {
  return canvasTexture(1024, (g, R) => {
    const rng = seeded(seed);
    g.shadowColor = '#fff';
    g.shadowBlur = 14;
    ring(g, R * 0.965, 7);
    ring(g, R * 0.925, 2.5);
    ring(g, R * 0.79, 3);
    ring(g, R * 0.765, 6);
    runeBand(g, rng, R * 0.857, R * 0.085, 44, 4.5);
    g.lineWidth = 2.5;
    for (let i = 0; i < 120; i++) {
      const a = (i / 120) * TAU;
      g.beginPath();
      g.moveTo(Math.cos(a) * R * 0.925, Math.sin(a) * R * 0.925);
      g.lineTo(Math.cos(a) * R * (i % 5 ? 0.945 : 0.96), Math.sin(a) * R * (i % 5 ? 0.945 : 0.96));
      g.stroke();
    }
    for (let i = 0; i < 6; i++) {
      g.save();
      g.rotate((i / 6) * TAU);
      g.translate(0, -R * 0.857);
      g.globalCompositeOperation = 'destination-out';
      g.beginPath();
      g.arc(0, 0, R * 0.062, 0, TAU);
      g.fill();
      g.globalCompositeOperation = 'source-over';
      ring(g, R * 0.062, 4);
      ring(g, R * 0.026, 4);
      g.restore();
    }
  });
}

function innerSeal(seed, points, step) {
  return canvasTexture(1024, (g, R) => {
    const rng = seeded(seed);
    g.shadowColor = '#fff';
    g.shadowBlur = 12;
    ring(g, R * 0.72, 3);
    polygon(g, R * 0.72, points, step, 5);
    polygon(g, R * 0.72, points, step, 2, -Math.PI / 2 + Math.PI / points);
    ring(g, R * 0.44, 6);
    ring(g, R * 0.41, 2);
    runeBand(g, rng, R * 0.345, R * 0.07, 18, 4);
    ring(g, R * 0.28, 3);
    polygon(g, R * 0.28, Math.max(3, points - 3), 1, 3, Math.PI / 2);
    ring(g, R * 0.1, 5);
    for (let i = 0; i < points; i++) {
      const a = -Math.PI / 2 + (i / points) * TAU;
      g.save();
      g.translate(Math.cos(a) * R * 0.72, Math.sin(a) * R * 0.72);
      g.globalCompositeOperation = 'destination-out';
      g.beginPath();
      g.arc(0, 0, R * 0.05, 0, TAU);
      g.fill();
      g.globalCompositeOperation = 'source-over';
      ring(g, R * 0.05, 4);
      g.beginPath();
      g.arc(0, 0, R * 0.018, 0, TAU);
      g.fill();
      g.restore();
    }
  });
}

let TEX = null;
// sigils of the second tome, one drawing each
const line = (g, pts, w = 4) => {
  g.lineWidth = w;
  g.beginPath();
  pts.forEach(([r, a], i) => g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r));
  g.stroke();
};
const around = (n, fn) => { for (let i = 0; i < n; i++) fn((i / n) * TAU, i); };
const dotRing = (g, x, y, r, w = 4) => {
  g.lineWidth = w;
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.stroke();
};
const ART = {
  rift: (g, R) => around(5, (a, i) => line(g, [[R * 0.05, a], [R * 0.25, a + 0.28], [R * 0.4, a - 0.12], [R * 0.58, a + 0.18], [R * 0.74, a - 0.04 * i]], 7)),
  chains: (g, R) => around(18, (a, i) => {
    g.save(); g.rotate(a); g.translate(0, -R * 0.6);
    g.lineWidth = 6; g.beginPath(); g.ellipse(0, 0, i % 2 ? R * 0.1 : R * 0.055, R * 0.04, 0, 0, TAU); g.stroke(); g.restore();
    if (i % 3 === 0) line(g, [[R * 0.1, a], [R * 0.54, a]], 3);
  }),
  crystal: (g, R) => around(6, (a) => {
    line(g, [[R * 0.18, a], [R * 0.45, a - 0.3], [R * 0.74, a], [R * 0.45, a + 0.3], [R * 0.18, a]], 5);
    line(g, [[R * 0.18, a], [R * 0.74, a]], 2);
  }),
  blades: (g, R) => around(8, (a) => {
    line(g, [[R * 0.74, a], [R * 0.6, a + 0.07], [R * 0.26, a + 0.08], [R * 0.26, a - 0.08], [R * 0.6, a - 0.07], [R * 0.74, a]], 4);
    line(g, [[R * 0.26, a - 0.28], [R * 0.26, a + 0.28]], 8);
    line(g, [[R * 0.12, a], [R * 0.26, a]], 6);
  }),
  prison: (g, R) => {
    for (let i = 1; i <= 4; i++) ring(g, R * 0.17 * i, 3);
    around(12, (a) => line(g, [[R * 0.17, a], [R * 0.4, a + 0.5], [R * 0.72, a]], 3));
  },
  serpent: (g, R) => {
    for (const off of [0, Math.PI]) {
      const pts = [];
      for (let i = 0; i <= 60; i++) pts.push([R * (0.1 + 0.62 * (i / 60)), off + (i / 60) * 5.2]);
      line(g, pts, 11);
      for (let i = 8; i <= 60; i += 4) line(g, [pts[i], [pts[i][0] + R * 0.07, pts[i][1] - 0.08]], 3);
    }
  },
  portal: (g, R) => {
    around(7, (a) => {
      const pts = [];
      for (let i = 0; i <= 24; i++) pts.push([R * (0.14 + 0.58 * (i / 24)), a + (i / 24) * 2.1]);
      line(g, pts, 5);
    });
    ring(g, R * 0.14, 8);
  },
  time: (g, R) => {
    around(60, (a, i) => line(g, [[R * (i % 5 ? 0.68 : 0.58), a], [R * 0.73, a]], i % 5 ? 3 : 9));
    line(g, [[0, 0], [R * 0.52, -Math.PI / 2]], 10);
    line(g, [[0, 0], [R * 0.36, 0.5]], 14);
    around(3, (a) => dotRing(g, Math.cos(a) * R * 0.3, Math.sin(a) * R * 0.3, R * 0.11));
  },
  mimic: (g, R) => {
    around(6, (a) => {
      dotRing(g, Math.cos(a) * R * 0.54, Math.sin(a) * R * 0.54, R * 0.16, 5);
      dotRing(g, Math.cos(a) * R * 0.54, Math.sin(a) * R * 0.54, R * 0.05, 8);
    });
    polygon(g, R * 0.54, 6, 2, 3);
    ring(g, R * 0.17, 6);
  },
  collapse: (g, R) => {
    around(16, (a) => line(g, [[R * 0.74, a], [R * 0.4, a + 0.2], [R * 0.2, a + 0.55], [R * 0.06, a + 1.3]], 3));
    for (const r of [0.66, 0.46, 0.3, 0.19, 0.11]) polygon(g, R * r, 4, 1, 4, r * 7);
  },
};
const artCache = {};
const artTexture = (name) => (artCache[name] ||= canvasTexture(1024, (g, R) => {
  g.shadowColor = '#fff';
  g.shadowBlur = 12;
  ring(g, R * 0.765, 4);
  ART[name](g, R);
}));

export function circleTextures() {
  if (TEX) return TEX;
  TEX = {
    outer: [outerRing(7), outerRing(91)],
    inner: { 5: innerSeal(3, 5, 2), 6: innerSeal(5, 6, 2), 7: innerSeal(9, 7, 3), 8: innerSeal(13, 8, 3) },
    runes: Array.from({ length: 8 }, (_, i) => canvasTexture(128, (g) => {
      g.shadowColor = '#fff';
      g.shadowBlur = 10;
      g.lineWidth = 7;
      drawRune(g, seeded(200 + i), 84);
    })),
  };
  return TEX;
}

const VS = /* glsl */ `
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
const FS = /* glsl */ `
uniform sampler2D map;
uniform vec3 color;
uniform float opacity, reveal, time;
varying vec2 vUv;
void main(){
  vec2 p = vUv - 0.5;
  float r = length(p)*2.0;
  float a = texture2D(map, vUv).a;
  float ang = atan(p.y, p.x)/6.28318 + 0.5;
  float sweep = smoothstep(reveal*1.15, reveal*1.15 - 0.12, ang + r*0.1);
  float pulse = 0.85 + 0.15*sin(time*9.0 - r*14.0);
  float gq = (r - 0.86)*7.0;
  float glow = exp(-gq*gq)*0.10 + (1.0 - r)*0.05;
  float v = (a*pulse + glow*step(r, 1.0))*sweep*opacity;
  if (v < 0.003) discard;
  gl_FragColor = vec4(color*(1.0 + a*0.6), min(v, 1.0));
}
`;

export function circleMaterial(texture, color, intensity, viewSpace = false) {
  const m = new THREE.ShaderMaterial({
    vertexShader: VS,
    fragmentShader: FS,
    uniforms: {
      map: { value: texture },
      color: { value: new THREE.Color(color).multiplyScalar(intensity) },
      opacity: { value: 1 },
      reveal: { value: 1 },
      time: { value: 0 },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: viewSpace ? THREE.CustomBlending : THREE.AdditiveBlending,
  });
  if (viewSpace) Object.assign(m, { blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
  return m;
}

const PLANE = new THREE.PlaneGeometry(2, 2);

export class MagicCircle {
  constructor(scene, { color, points = 6, radius = 2, intensity = 2.4, variant = 0, viewSpace = false, spin = 0.5, art = null }) {
    const tex = circleTextures();
    this.group = new THREE.Group();
    this.outer = new THREE.Mesh(PLANE, circleMaterial(tex.outer[variant % 2], color, intensity, viewSpace));
    this.inner = new THREE.Mesh(PLANE, circleMaterial(art ? artTexture(art) : tex.inner[points], color, intensity, viewSpace));
    this.inner.position.z = 0.01 * radius;
    this.outer.renderOrder = this.inner.renderOrder = 15;
    this.group.add(this.outer, this.inner);
    this.group.scale.setScalar(radius);
    this.radius = radius;
    this.spin = spin;
    this.t = 0;
    this.scene = scene;
    scene.add(this.group);
  }

  orient(pos, normal) {
    this.group.position.copy(pos);
    this.group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
  }

  set(dt, opacity, reveal = 1, scale = 1) {
    this.t += dt;
    this.outer.rotation.z += dt * this.spin;
    this.inner.rotation.z -= dt * this.spin * 1.6;
    for (const m of [this.outer, this.inner]) {
      const u = m.material.uniforms;
      u.opacity.value = opacity;
      u.reveal.value = reveal;
      u.time.value = this.t;
    }
    this.group.scale.setScalar(this.radius * scale);
    this.group.visible = opacity > 0.001;
  }

  dispose() {
    this.scene.remove(this.group);
    this.outer.material.dispose();
    this.inner.material.dispose();
  }
}

// fire-and-forget circles that draw themselves in, hold and fade
export class CircleManager {
  constructor(scene) {
    this.scene = scene;
    this.list = [];
  }

  spawn(pos, normal, opts) {
    const c = new MagicCircle(this.scene, opts);
    c.orient(pos, normal);
    c.set(0, 0, 0);
    const item = { c, age: 0, duration: opts.duration ?? 1.5, fadeIn: opts.fadeIn ?? 0.3, fadeOut: opts.fadeOut ?? 0.4, follow: opts.follow || null };
    this.list.push(item);
    return item;
  }

  update(dt) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const it = this.list[i];
      it.age += dt;
      if (it.follow) it.follow(it.c, it.age);
      const inK = clamp(it.age / it.fadeIn, 0, 1);
      const outK = clamp((it.duration - it.age) / it.fadeOut, 0, 1);
      it.c.set(dt, Math.min(inK * 2, outK), inK, ease.back(inK) * (1 + (1 - outK) * 0.25));
      if (it.age >= it.duration) {
        it.c.dispose();
        this.list.splice(i, 1);
      }
    }
  }

  clear() {
    for (const it of this.list) it.c.dispose();
    this.list.length = 0;
  }
}
