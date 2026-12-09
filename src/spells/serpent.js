// Earth Serpent. A stone wyrm burrows toward the target and bursts up through whatever stands there.
// Stages: a striking head; a burrowing run you can see coming; a porpoising rampage through several
// buildings; a constricting coil; twin serpents that braid into the sky and dive as one.
import * as THREE from 'three';
import { v3, detonate, spawnRocks } from './common.js';
import { ELEMENT, eachLoose, fling, targetsNear, imprint, zap, groundAt } from './arcana.js';
import { STATIC } from '../world/pieces.js';
import { NOISE } from '../render/glsl.js';
import { shared } from '../render/materials.js';
import { P } from '../fx/particles.js';
import { rand, clamp, TAU, UP } from '../core/utils.js';

const rock = (radius, detail, rough) => {
  const g = new THREE.IcosahedronGeometry(radius, detail);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 1 + Math.sin(x * 7.3 + y * 3.1) * Math.cos(z * 5.7 - y * 4.9) * rough;
    p.setXYZ(i, x * k, y * k, z * k);
  }
  return g;
};
const SEG = rock(1, 1, 0.24);
const FIN = new THREE.ConeGeometry(0.34, 1.25, 5).translate(0, 1.15, 0);

// cel-shaded stone with light burning through its cracks
function stoneMaterial(stone, glow) {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: shared.uTime, uStone: { value: new THREE.Color(stone) }, uGlow: { value: new THREE.Color(glow) }, uHeat: { value: 1 } },
    vertexShader: /* glsl */ `
      varying vec3 vW, vL;
      void main(){
        mat4 m = modelMatrix;
        #ifdef USE_INSTANCING
          m = modelMatrix*instanceMatrix;
          vL = position + vec3(float(gl_InstanceID)*1.37);
        #else
          vL = position;
        #endif
        vec4 w = m*vec4(position, 1.0);
        vW = w.xyz;
        gl_Position = projectionMatrix*viewMatrix*w;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime, uHeat; uniform vec3 uStone, uGlow;
      varying vec3 vW, vL;
      ${NOISE}
      void main(){
        vec3 n = normalize(cross(dFdx(vW), dFdy(vW)));
        float lit = dot(n, normalize(vec3(0.45, 0.8, 0.3)));
        float band = lit > 0.55 ? 1.15 : lit > 0.1 ? 0.8 : 0.48;
        float grain = vnoise(vL*6.0);
        float f = fbm3(vL*1.7);
        float crack = 1.0 - smoothstep(0.0, 0.035, abs(f - 0.5));
        vec3 col = uStone*band*(0.82 + grain*0.36);
        col += uGlow*crack*uHeat*(2.0 + 1.2*sin(uTime*5.0 - vL.x*0.9));
        float rim = pow(max(1.0 - abs(dot(n, normalize(cameraPosition - vW))), 0.0), 3.0);
        col += uGlow*rim*0.35*uHeat;
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
}

const tmp = v3(), vel = v3(), ahead = v3(), scl = v3(), q = new THREE.Quaternion(), m = new THREE.Matrix4();
const look = new THREE.Matrix4();
const LENGTH = [11, 18, 26, 34, 40];
const SCALE = [0.7, 0.9, 1.1, 1.3, 1.5];
const SPEED = [17, 21, 25, 24, 27];
const HEIGHT = [6, 7.5, 8.5, 11, 18];
const REACH = [3, 4, 6, 7, 10];

export default {
  id: 'serpent', name: 'Earth Serpent', color: '#e8a23c', color2: '#9dff6a', points: 7, art: 'serpent', voice: 'roar', omen: 0x9a6418,

  area(stage, size) { return REACH[stage] * Math.sqrt(size); },

  locate(game, aim) {
    const p = v3().copy(aim.point);
    p.y = game.terrain.height(p.x, p.z);
    return p;
  },

  motes(V, pos, cp, a, size, v, i) {
    // pebbles winding up the staff head in a double helix
    const k = a * 0.2 + performance.now() * 0.006 + (i % 2) * Math.PI;
    pos.set(cp.x + Math.cos(k) * 0.08, cp.y - 0.1 + Math.random() * 0.12, cp.z + Math.sin(k) * 0.05);
    V.emit(P.glow, pos, v.set(0, 0.16, 0), { life: 0.35, size: size * 1.4, end: 0.002, color: i % 3 ? 0xffa030 : 0x90ff60, intensity: 2.6 });
  },

  preview(game, dt, target, reach, stage) {
    // the ground stirs along the line the serpent will take
    const from = game.player.position;
    if (stage >= 1 && Math.random() < dt * (10 + stage * 6)) {
      const k = (performance.now() * 0.0009) % 1;
      tmp.lerpVectors(from, target, k);
      tmp.x += Math.sin(k * 20) * 1.2;
      tmp.y = groundAt(game, tmp.x, tmp.z) + 0.1;
      game.particles.dust(tmp, 0xb89070, 0.7, 1);
      game.particles.chips(tmp, 0x8a6040, 2, 4, 0.12);
    }
    if (Math.random() < dt * 9) {
      const a = performance.now() * 0.004;
      tmp.set(target.x + Math.cos(a) * reach, target.y + 0.3, target.z + Math.sin(a) * reach);
      game.particles.emit(P.glow, tmp, v3(0, 2 + stage, 0), { life: 0.6, size: 0.5, end: 0.05, color: 0xffa030, intensity: 2 });
    }
  },

  cast(game, { target, power, size, stage }) {
    const S = Math.sqrt(size);
    const scale = SCALE[stage] * S;
    const H = HEIGHT[stage] * S;
    const player = game.player.position;
    const toward = v3(target.x - player.x, 0, target.z - player.z).normalize();
    const side = v3(-toward.z, 0, toward.x);
    const gy = (x, z) => game.terrain.height(x, z);
    const under = (x, z, depth = 0.7) => v3(x, gy(x, z) - depth * scale, z);
    const over = (p, h) => v3(p.x, gy(p.x, p.z) + h, p.z);
    const start = v3(player.x, 0, player.z).addScaledVector(toward, 4);
    let element = null;

    const route = (mirror) => {
      const pts = [];
      const near = target.clone().addScaledVector(toward, -6 * S);
      if (stage === 0) pts.push(under(near.x, near.z, 4), under(target.x - toward.x * 3, target.z - toward.z * 3, 1.4));
      else {
        pts.push(under(start.x, start.z, 4));
        for (const k of [0.15, 0.45, 0.75]) {
          const p = start.clone().lerp(near, k).addScaledVector(side, Math.sin(k * 9) * 2.5 * mirror);
          pts.push(under(p.x, p.z, 0.45));
        }
        pts.push(under(near.x, near.z, 0.8));
      }
      if (stage < 2) {
        pts.push(over(target, H), over(target.clone().addScaledVector(toward, 6 * S), H * 0.45));
        pts.push(under(target.x + toward.x * 10, target.z + toward.z * 10, 5));
      } else if (stage === 2) {
        const seeds = targetsNear(game, target, 18, 3, 8).map((p) => p.pos);
        while (seeds.length < 3) seeds.push(target.clone().add(v3(rand(-9, 9), 0, rand(-9, 9))));
        let last = near;
        for (const s of seeds) {
          const d = v3(s.x - last.x, 0, s.z - last.z).normalize();
          pts.push(under(s.x - d.x * 5, s.z - d.z * 5, 1.5), over(s, H * rand(0.75, 1.1)), under(s.x + d.x * 5, s.z + d.z * 5, 1.8));
          last = s;
        }
        pts.push(under(last.x + toward.x * 8, last.z + toward.z * 8, 6));
      } else {
        const r0 = REACH[stage] * S * 1.1;
        const base = Math.atan2(near.z - target.z, near.x - target.x) + (mirror < 0 ? Math.PI : 0);
        const turns = stage === 3 ? 2.2 : 2;
        for (let i = 0; i <= 22; i++) {
          const k = i / 22, a = base + k * turns * TAU;
          const r = r0 * (1 - k * 0.55);
          pts.push(v3(target.x + Math.cos(a) * r, target.y - 0.5 + k * H * (stage === 3 ? 0.75 : 1.1), target.z + Math.sin(a) * r));
        }
        if (stage === 3) {
          pts.push(over(target.clone().addScaledVector(toward, -4), H * 1.15), over(target, 2), under(target.x + toward.x * 2, target.z + toward.z * 2, 7));
        } else {
          pts.push(v3(target.x + side.x * 3 * mirror, target.y + H * 1.8, target.z + side.z * 3 * mirror));
          pts.push(v3(target.x + side.x * 0.8 * mirror, target.y + H * 1.5, target.z + side.z * 0.8 * mirror));
          pts.push(over(target, 1), under(target.x, target.z, 8));
        }
      }
      return new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    };

    const wyrms = (stage === 4 ? [1, -1] : [1]).map((mirror) => {
      const curve = route(mirror);
      const n = LENGTH[stage];
      const material = stoneMaterial(mirror > 0 ? 0x8d7466 : 0x5f6478, mirror > 0 ? 0xff8a20 : 0x66ff70);
      const body = new THREE.InstancedMesh(SEG, material, n);
      const fins = new THREE.InstancedMesh(FIN, material, n);
      body.frustumCulled = fins.frustumCulled = false;
      body.count = fins.count = 0;
      game.scene.add(body, fins);
      const head = new THREE.Group();
      const add = (geo, mat, pos, sc, rot = [0, 0, 0]) => {
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(...pos);
        mesh.scale.set(...sc);
        mesh.rotation.set(...rot);
        head.add(mesh);
        return mesh;
      };
      add(SEG, material, [0, 0.12, 0.1], [1.25, 0.95, 1.4]);
      add(SEG, material, [0, 0.14, 1.35], [0.85, 0.5, 1.15]);
      const jaw = add(SEG, material, [0, -0.5, 0.9], [0.8, 0.3, 1.25]);
      const eyeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(mirror > 0 ? 0xffd040 : 0x80ff90).multiplyScalar(3) });
      for (const x of [-1, 1]) {
        add(SEG, eyeMat, [x * 0.72, 0.55, 1.15], [0.2, 0.14, 0.26]);
        add(FIN, material, [x * 0.6, 0.3, -0.1], [1.1, 1.5, 1.1], [-1.15, 0, -x * 0.5]);
        add(FIN, material, [x * 0.5, -0.15, 1.9], [0.45, 0.45, 0.45], [Math.PI * 0.92, 0, 0]);
      }
      head.scale.setScalar(scale * 1.15);
      head.visible = false;
      game.scene.add(head);
      return { curve, len: curve.getLength(), s: 0, n, body, fins, head, jaw, material, eyeMat, pos: curve.getPointAt(0), prev: curve.getPointAt(0), above: false, hit: 0, trail: 0, rub: 0, mirror, finale: false };
    });

    const anchor = wyrms[0].pos.clone();
    game.circles.spawn(v3(target.x, target.y + 0.2, target.z), UP, { color: 0xe8a23c, points: 7, art: 'serpent', radius: REACH[stage] * S * 1.2, duration: 2.5 + stage * 0.5, spin: -1.2, intensity: 2 });
    if (stage >= 1) game.circles.spawn(v3(start.x, gy(start.x, start.z) + 0.2, start.z), UP, { color: 0x9dff6a, points: 7, art: 'serpent', radius: 2 + stage * 0.4, duration: 1.4, spin: 2.4 });
    game.audio.play('quake', { volume: 1, rate: 1.1 - stage * 0.1 });
    let t = 0, roared = false, finished = false;

    const breach = (w, at, out) => {
      const g = v3(at.x, gy(at.x, at.z), at.z);
      game.terrain.crater(g.x, g.z, scale * 2.5, 0.6 + stage * 0.18, { scorch: element === 'fire' ? 0.8 : 0.15, heat: element === 'fire', cracks: true });
      game.pieces.touch(g.x, g.z, scale * 4 + 6);
      game.pieces.disturb(g, scale * 3);
      spawnRocks(game, g, scale * 2.4, 7 + stage * 2, 9 + stage * 1.5);
      game.particles.dust(g, 0xc0a080, 2 + stage * 0.4, 10);
      game.particles.groundRing(g, scale * 4, 0xc8a888, 26, gy);
      game.particles.chips(g, 0x8a6040, 24, 13, 0.24);
      game.vegetation.clear(g.x, g.z, scale * 2);
      game.vegetation.wave(g, scale * 9, 1);
      game.fx.shockwave(g, scale * 6, { strength: 0.5 + stage * 0.15, duration: 0.6, color: 0xe8b060 });
      game.fx.shake(0.35 + stage * 0.12, g);
      game.audio.play('explosion', { pos: g, volume: 0.8, rate: 0.7, throttle: 0.2 });
      if (out) game.audio.play('roar', { pos: g, volume: 1, rate: 1.25 - stage * 0.14 + (w.mirror < 0 ? 0.18 : 0), reverb: 0.5, throttle: 0.3 });
      if (element) imprint(game, g.clone().setY(g.y + 1), scale * 3, element, power * 0.7);
    };

    const crumble = (w) => {
      const room = Math.min(game.pieces.maxBodies - game.pieces.activeCount - 60, 36);
      for (let i = 0; i < Math.min(room, w.n); i++) {
        const u = clamp((w.s - i * scale * 0.95) / w.len, 0, 1);
        const p = w.curve.getPointAt(u);
        p.y = Math.max(p.y, gy(p.x, p.z) + 1);
        const s = scale * rand(0.5, 0.9);
        const piece = game.pieces.create('stone', 'chunk', p, null, v3(s, s * 0.8, s), 0x7d685e);
        piece.gen = 2;
        game.pieces.makeBody(piece, v3(rand(-9, 9), rand(6, 18), rand(-9, 9)), v3(rand(-6, 6), rand(-6, 6), rand(-6, 6)));
      }
    };

    const drawWyrm = (w) => {
      let count = 0;
      for (let i = 1; i < w.n; i++) {
        const s = w.s - i * scale * 0.95;
        if (s < 0 || s > w.len) continue;
        const u = s / w.len;
        const p = w.curve.getPointAt(u);
        const taper = i > w.n * 0.6 ? 1 - (i - w.n * 0.6) / (w.n * 0.4) * 0.72 : 1;
        const swell = scale * taper * (1 + Math.sin(i * 1.9) * 0.07);
        w.curve.getTangentAt(u, ahead);
        look.lookAt(ahead, tmp.set(0, 0, 0), UP);
        q.setFromRotationMatrix(look);
        m.compose(p, q, scl.setScalar(swell));
        w.body.setMatrixAt(count, m);
        m.compose(p, q, scl.setScalar(i % 2 ? swell * 0.9 : swell * 0.55));
        w.fins.setMatrixAt(count, m);
        count++;
      }
      w.body.count = w.fins.count = count;
      w.body.instanceMatrix.needsUpdate = w.fins.instanceMatrix.needsUpdate = true;
    };

    const effect = {
      kind: 'serpent',
      anchor,
      span: scale * 3 + 4,
      react(next) {
        if (next === 'force' || next === 'stone' || next === element || next === 'void') return;
        element = next;
        for (const w of wyrms) {
          w.material.uniforms.uGlow.value.set(ELEMENT[next]);
          w.material.uniforms.uHeat.value = 1.8;
          w.eyeMat.color.set(ELEMENT[next]).multiplyScalar(3);
        }
        game.spells.interactions.note({ fire: 'Magma serpent', frost: 'Glacier serpent', shock: 'Thunder serpent', water: 'Mud serpent', wind: 'Gale serpent' }[next] || 'Awakened serpent');
      },
      update(dt) {
        t += dt;
        let alive = false;
        for (const w of wyrms) {
          const speed = SPEED[stage] * S * (stage === 4 && w.s > w.len - 22 ? 1.7 : 1);
          w.s += speed * dt;
          const u = clamp(w.s / w.len, 0, 1);
          const moving = w.s < w.len;
          if (w.s - w.n * scale * 0.95 < w.len) alive = true;
          w.prev.copy(w.pos);
          w.curve.getPointAt(u, w.pos);
          const dirv = w.curve.getTangentAt(u, vel).clone();
          w.head.visible = moving;
          w.head.position.copy(w.pos);
          look.lookAt(dirv, tmp.set(0, 0, 0), UP);
          w.head.quaternion.setFromRotationMatrix(look);
          const floor = gy(w.pos.x, w.pos.z);
          const above = w.pos.y > floor - scale * 0.2;
          w.jaw.rotation.x = above ? 0.38 + Math.sin(t * 9) * 0.14 : 0;
          if (moving && above !== w.above && w.s > scale) breach(w, w.pos, above);
          w.above = above;
          w.trail -= dt;
          if (moving && !above && w.trail <= 0) {
            // a furrow races along the surface above the burrowing head
            w.trail = 0.07;
            const g = v3(w.pos.x, floor, w.pos.z);
            game.terrain.crater(g.x, g.z, scale * 1.35, 0.2 + stage * 0.03, { scorch: element === 'fire' ? 0.6 : 0.08, heat: element === 'fire', cracks: false });
            game.particles.dust(g, 0xb89070, scale * 1.3, 2);
            game.particles.chips(g, 0x8a6040, 5, 8, 0.18);
            game.vegetation.clear(g.x, g.z, scale);
            game.pieces.touch(g.x, g.z, 8);
            game.pieces.disturb(g, scale * 1.8);
            if (Math.random() < 0.3) game.pieces.explode(g, scale * 2, power * 0.4, { up: 1.5, maxBreak: 5 });
            game.fx.shake(0.09, g);
            game.audio.play('quake', { pos: g, volume: 0.7, rate: rand(1.1, 1.5), throttle: 0.5 });
          }
          w.hit -= dt;
          if (moving && above && w.hit <= 0) {
            w.hit = 0.065;
            game.pieces.touch(w.pos.x, w.pos.z, scale * 3 + 8);
            game.pieces.explode(w.pos, scale * 2.1, power * 0.75, { up: 0.4, direction: dirv, maxBreak: 22, fire: element === 'fire' ? 0.8 : 0, frost: element === 'frost' ? 0.8 : 0 });
            eachLoose(game, w.pos, scale * 2.4, (o, body) => fling(o, body, tmp.copy(dirv).multiplyScalar(speed * 0.7).add(v3(rand(-4, 4), rand(2, 8), rand(-4, 4))), 6));
            const eye = game.eye;
            if (eye.distanceTo(w.pos) < scale * 3) game.player.push(v3().subVectors(eye, w.pos).setY(1).setLength(11));
          }
          // the body grinds through whatever it is wrapped around
          w.rub -= dt;
          if (w.rub <= 0) {
            w.rub = 0.16;
            let budget = 14;
            for (let i = 3 + Math.floor(Math.random() * 3); i < w.n && budget > 0; i += 4) {
              const s = w.s - i * scale * 0.95;
              if (s < 0 || s > w.len) continue;
              const p = w.curve.getPointAt(s / w.len);
              if (p.y < gy(p.x, p.z)) continue;
              for (const piece of game.pieces.query(p, scale * 1.15)) {
                if (piece.state !== STATIC || budget-- <= 0) continue;
                game.pieces.damage(piece, 55 * power, v3(rand(-4, 4), rand(1, 6), rand(-4, 4)));
              }
              if (Math.random() < 0.3) {
                if (element === 'fire') game.particles.blaze(p, scale, 3);
                else if (element === 'shock') zap(game, p, tmp.copy(p).add(v3(rand(-5, 5), rand(-5, 2), rand(-5, 5))), 0xc8b0ff);
                else if (element) imprint(game, p, scale * 2, element, 0.5);
              }
            }
            if (above && Math.random() < 0.6) game.particles.chips(w.pos, 0x8a7060, 6, 7, 0.2);
          }
          drawWyrm(w);
          if (!moving && !w.finale) {
            w.finale = true;
            if (stage === 3) detonate(game, v3(target.x, gy(target.x, target.z) + 0.8, target.z), { radius: 6.5 * S, power, color: 0xe8a23c, crater: 1.1, shake: 0.9, sound: 'bigboom', wave: true, element: element || 'force' });
            if (stage === 4) crumble(w);
          }
        }
        anchor.copy(wyrms[0].pos);
        if (!roared && wyrms[0].above && wyrms[0].pos.y > target.y + H * 0.6) {
          roared = true;
          game.audio.play('roar', { volume: 0.9, rate: 0.8 - stage * 0.08, reverb: 0.7 });
          game.fx.shake(0.4, wyrms[0].pos);
        }
        if (stage === 4 && !finished && wyrms.every((w) => w.finale)) {
          finished = true;
          const g = v3(target.x, gy(target.x, target.z) + 1.2, target.z);
          detonate(game, g, { radius: 13 * S, power: power * 1.2, color: 0xffa830, crater: 1.1, shake: 1.4, sound: 'bigboom', wave: true, up: 0.9, element: element || 'force', fire: element === 'fire' ? 0.7 : 0 });
          game.fx.flash(0xffe0a0, 0.55, 3.5);
          game.fx.impact(0.22, 0x9a5a10);
          // stone teeth erupt outward from the impact
          for (let i = 0; i < 8; i++) {
            const a = (i / 8) * TAU;
            game.terrain.trench(g.x + Math.cos(a) * 4, g.z + Math.sin(a) * 4, g.x + Math.cos(a) * 15, g.z + Math.sin(a) * 15, 1.5, 1.1);
            const at = v3(g.x + Math.cos(a) * 10, 0, g.z + Math.sin(a) * 10);
            at.y = gy(at.x, at.z) + 0.8;
            game.pieces.explode(at, 3, power, { up: 1.4, maxBreak: 18 });
            spawnRocks(game, at, 2, 5, 12);
            game.particles.dust(at, 0xc0a080, 2.4, 6);
          }
        }
        return alive && t < 20;
      },
      dispose() {
        for (const w of wyrms) {
          game.scene.remove(w.body, w.fins, w.head);
          w.body.dispose();
          w.fins.dispose();
          w.material.dispose();
          w.eyeMat.dispose();
        }
      },
    };
    return effect;
  },
};
