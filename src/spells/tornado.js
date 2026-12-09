// Tornado. A dust devil, a twister, a bigger one, one with two satellites, and at full charge a
// maelstrom as tall as the castle with its own thunderstorm. Fire, frost, lightning and the void
// can all be drawn into it.
import * as THREE from 'three';
import { mesh, v3, spawnRocks, detonate } from './common.js';
import { Bolt } from './lightning.js';
import { NOISE } from '../render/glsl.js';
import { shared } from '../render/materials.js';
import { P } from '../fx/particles.js';
import { rand, TAU, clamp, UP } from '../core/utils.js';
import { PLAY } from '../world/layout.js';

const funnelGeo = (() => {
  const g = new THREE.CylinderGeometry(1, 1, 1, 48, 36, true);
  g.translate(0, 0.5, 0);
  return g;
})();

function funnelMaterial(color, alpha, speed, spread, additive, height) {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: { uTime: shared.uTime, uColor: { value: new THREE.Color(color) }, uAlpha: { value: alpha }, uSpeed: { value: speed }, uSpread: { value: spread }, uBase: { value: 1 }, uHeight: { value: height } },
    vertexShader: /* glsl */ `
      uniform float uTime, uSpread, uBase, uHeight;
      varying vec2 vUv; varying vec3 vN, vV;
      void main(){
        vUv = uv;
        float h = position.y;
        float r = uBase*(0.28 + pow(h, 1.7)*uSpread + exp(-h*14.0)*0.45);
        vec3 p = vec3(position.x*r, h*uHeight, position.z*r);
        p.x += sin(h*5.5 + uTime*2.6)*h*uHeight*0.075;
        p.z += cos(h*4.2 + uTime*2.1)*h*uHeight*0.075;
        vec4 mv = modelViewMatrix*vec4(p, 1.0);
        vN = normalize(normalMatrix*vec3(position.x, 0.0, position.z));
        vV = -mv.xyz;
        gl_Position = projectionMatrix*mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime, uAlpha, uSpeed;
      uniform vec3 uColor;
      varying vec2 vUv; varying vec3 vN, vV;
      ${NOISE}
      void main(){
        float a = vUv.x*6.28318 - uTime*uSpeed + vUv.y*7.0;
        float n = fbm3(vec3(cos(a)*2.2, sin(a)*2.2, vUv.y*11.0 - uTime*1.8));
        float streak = smoothstep(0.38, 0.54, n);
        float facing = abs(dot(normalize(vN), normalize(vV)));
        float fade = smoothstep(0.0, 0.05, vUv.y)*(1.0 - smoothstep(0.68, 1.0, vUv.y));
        vec3 col = uColor*(0.65 + 0.75*smoothstep(0.58, 0.66, n));
        gl_FragColor = vec4(col, (streak*0.75 + 0.25)*uAlpha*fade*(0.45 + 0.55*facing));
      }`,
  });
}

const tmp = v3(), vel = v3(), want = v3();

const SIZE = [0.55, 1, 1.35, 1.5, 2.7];
const HEIGHT = [9, 19, 23, 26, 46];
const REACH = [2.4, 3.6, 4.8, 5.4, 10.5];
const TIME = [3.2, 6.5, 8.5, 10, 13];
const BASE = [2.1, 1.4, 2.5];
const ALPHA = [0.95, 0.85, 0.55];

// what the winds can carry
const LOOKS = {
  wind: [0x4c5c82, 0xa8dcca, 0x38ffb8, 0x50e0b0, 0x38e8a8],
  fire: [0x8a2c18, 0xff9a38, 0xff5a10, 0xff7a20, 0xff6a20],
  frost: [0x5a82b8, 0xd8f4ff, 0x68d8ff, 0x90e0ff, 0x70d8ff],
  shock: [0x2c2c68, 0xa0a8ff, 0x5a70ff, 0x8090ff, 0x6a80ff],
  void: [0x24123c, 0x8a50c8, 0xb040ff, 0x9a50ff, 0x8a46ff],
  water: [0x1c5c8a, 0xb8ecff, 0x40c8ff, 0x60d0ff, 0x48c0ff],
};

class Twister {
  constructor(game, group, size, height, reach) {
    this.game = game;
    this.size = size;
    this.height = height;
    this.reach = reach;
    this.pos = v3();
    this.dir = v3(0, 0, 1);
    this.group = new THREE.Group();
    group.add(this.group);
    this.shells = [
      mesh(this.group, funnelGeo, funnelMaterial(LOOKS.wind[0], 0.95, 7, 4.2, false, height), 11),
      mesh(this.group, funnelGeo, funnelMaterial(LOOKS.wind[1], 0.85, 11, 3.4, false, height), 12),
      mesh(this.group, funnelGeo, funnelMaterial(LOOKS.wind[2], 0.55, 15, 5.1, true, height), 13),
    ];
  }

  tint(element) {
    this.shells.forEach((s, i) => s.material.uniforms.uColor.value.set(LOOKS[element][i]));
  }

  place(strength) {
    const g = this.game;
    this.pos.x = clamp(this.pos.x, -PLAY, PLAY);
    this.pos.z = clamp(this.pos.z, -PLAY, PLAY);
    this.pos.y = Math.max(g.terrain.height(this.pos.x, this.pos.z), g.terrain.waterLevel);
    this.group.position.copy(this.pos);
    this.shells.forEach((s, i) => {
      s.material.uniforms.uBase.value = BASE[i] * this.size * (0.35 + strength * 0.65);
      s.material.uniforms.uAlpha.value = ALPHA[i] * strength;
      s.scale.y = 0.35 + strength * 0.65;
    });
  }

  // flying grit around the base and up the funnel
  litter(strength, element, water) {
    const g = this.game, pos = this.pos, H = this.height;
    const dustColor = element === 'fire' ? 0x6a3840 : water || element === 'frost' || element === 'water' ? 0xdff4ff : element === 'void' ? 0x503878 : 0xb8a0a8;
    const n = Math.min(10, 3 + this.size * 3) * strength;
    for (let i = 0; i < n; i++) {
      const a = rand(0, TAU), r = rand(0.6, 1.1) * this.reach * 0.75;
      tmp.set(pos.x + Math.cos(a) * r, pos.y + rand(0, 0.8), pos.z + Math.sin(a) * r);
      vel.set(-Math.sin(a) * 11 - Math.cos(a) * 2, rand(2, 7), Math.cos(a) * 11 - Math.sin(a) * 2);
      g.particles.emit(P.smoke, tmp, vel, { life: rand(0.7, 1.5), size: rand(0.6, 1.2) * Math.sqrt(this.size), end: rand(1.6, 3) * Math.sqrt(this.size), color: dustColor, alpha: 0.55, drag: 1.4, gravity: 1 });
    }
    for (let i = 0; i < 4 * strength; i++) {
      const h = Math.random() * H * 0.85;
      const a = rand(0, TAU), r = this.size * (1 + (h / H) ** 1.7 * 7);
      tmp.set(pos.x + Math.cos(a) * r, pos.y + h, pos.z + Math.sin(a) * r);
      vel.set(-Math.sin(a) * 15, rand(3, 8), Math.cos(a) * 15);
      g.particles.emit(Math.random() < 0.55 ? P.leaf : P.chip, tmp, vel, { life: rand(0.35, 0.8), size: rand(0.1, 0.22) * Math.sqrt(this.size), color: [0x8fd06a, 0xc89a70, 0xffb0d0, 0xb0a8c0][Math.floor(Math.random() * 4)] });
      if (element === 'fire') g.particles.emit(P.flame, tmp, vel, { life: rand(0.3, 0.7), size: rand(0.8, 1.8) * Math.sqrt(this.size), end: 0.3, color: 0xff6a14, intensity: 2.2, alpha: 0.8 });
      else if (element === 'water') g.particles.emit(P.spark, tmp, vel.multiplyScalar(0.8), { life: rand(0.4, 0.8), size: rand(0.08, 0.16), color: 0x9adcff, intensity: 1.7, gravity: -9 });
      else if (element === 'frost') g.particles.emit(P.snow, tmp, vel, { life: rand(0.5, 1), size: rand(0.1, 0.3), color: 0xeaf8ff, intensity: 1.6, additive: true });
      else if (element === 'void') g.particles.emit(P.implode, tmp, v3(pos.x, tmp.y, pos.z), { life: 0.6, size: 0.18, color: 0xb060ff, intensity: 3 });
      else if (i === 0) g.particles.emit(P.spark, tmp, vel.multiplyScalar(1.4), { life: 0.35, size: 0.09, color: element === 'shock' ? 0xd0d8ff : 0xbfffe0, intensity: 2.4 });
    }
  }

  // seize debris, swirl it up and throw it out of the top
  carry(dt, strength, power) {
    const g = this.game, pos = this.pos, H = this.height, reach = this.reach, dir = this.dir;
    for (const p of g.pieces.dynamic) {
      const body = p.body;
      const at = body.translation();
      const rx = at.x - pos.x, rz = at.z - pos.z;
      if (Math.abs(rx) > reach * 2 || Math.abs(rz) > reach * 2) continue;
      const d = Math.hypot(rx, rz);
      const h = at.y - pos.y;
      if (d > reach * 2 || h > H + 3) continue;
      p.held = 0.18;
      p.rest = 0;
      body.setGravityScale(0, false);
      const nx = rx / (d || 1), nz = rz / (d || 1);
      const orbit = this.size * (1.4 + Math.max(0, h / H) * 5.5);
      const inward = clamp((orbit - d) * 2.4, -9, 5);
      const swirl = 15 * Math.min(1.6, Math.sqrt(power)) * clamp(1.4 - d / (reach * 2), 0.25, 1);
      want.set(-nz * swirl + nx * inward + dir.x * 3, h < H * 0.72 ? 5.5 : -1.5, nx * swirl + nz * inward + dir.z * 3);
      // fling things out of the top
      if (h > H * 0.65 && Math.random() < dt * 1.2) {
        p.held = 0;
        body.setGravityScale(1, true);
        want.set(-nz * swirl + nx * 9, 4, nx * swirl + nz * 9);
        body.setLinvel(want, true);
        p.pv.copy(want);
        continue;
      }
      const v = body.linvel();
      vel.set(v.x, v.y, v.z).lerp(want, 1 - Math.exp(-4.5 * dt * strength));
      body.setLinvel(vel, true);
    }
  }

  tear(power, stage) {
    const g = this.game, pos = this.pos;
    if (g.pieces.activeCount >= g.pieces.maxBodies - 60) return;
    for (const h of [1.2, rand(3, Math.max(4, this.height * 0.4))]) {
      tmp.set(pos.x, pos.y + h, pos.z);
      g.pieces.rip(tmp, this.reach, Math.ceil((0.8 + stage * 0.4) * Math.sqrt(power)), (p) => {
        const rx = p.pos.x - pos.x, rz = p.pos.z - pos.z;
        const d = Math.hypot(rx, rz) || 1;
        return v3((-rz / d) * 9, rand(4, 9), (rx / d) * 9);
      }, 5 + stage * 3);
    }
  }

  dispose() {
    for (const s of this.shells) {
      s.material.dispose();
      this.group.remove(s);
    }
    this.group.removeFromParent();
  }
}

export default {
  id: 'tornado', name: 'Tornado', color: '#2fd8a0', color2: '#d8ffe8', points: 5,

  area(stage, size) { return REACH[stage] * size * 1.4; },

  locate(game, aim, stage, size) {
    const from = game.player.position;
    const dir = game.player.forward().setY(0).normalize();
    const minimum = 8 + REACH[stage] * size;
    const distance = aim.hit ? clamp(Math.hypot(aim.point.x - from.x, aim.point.z - from.z), minimum, 60) : minimum + 12;
    const p = v3(from.x + dir.x * distance, 0, from.z + dir.z * distance);
    p.y = game.terrain.height(p.x, p.z);
    return p;
  },

  cast(game, { target, power, size, stage }) {
    const flat = game.player.forward().setY(0).normalize();
    const scale = Math.sqrt(size);
    const reach = REACH[stage] * size;
    const duration = TIME[stage];
    const group = new THREE.Group();
    game.scene.add(group);
    const main = new Twister(game, group, SIZE[stage] * scale, HEIGHT[stage] * scale, reach);
    main.pos.copy(target);
    main.dir.copy(flat);
    const twisters = [main];
    if (stage >= 3) {
      for (let i = 0; i < 2; i++) {
        const s = new Twister(game, group, 0.55 * scale, (stage === 4 ? 18 : 12) * scale, 2.6 * size * (stage === 4 ? 1.4 : 1));
        s.orbit = i * Math.PI;
        twisters.push(s);
      }
    }
    const howl = game.audio.play('wind', { pos: main.pos, loop: true, volume: 1, rate: 0.9 - stage * 0.09, reverb: 0.3 });
    const rumble = game.audio.play('drone', { pos: main.pos, loop: true, volume: 0.25 + stage * 0.1, rate: 1.5 - stage * 0.12 });
    game.audio.play('whoosh', { volume: 0.7, rate: 0.6 - stage * 0.05 });
    const light = game.lights.hold(LOOKS.wind[3], 14 + stage * 5, 20 + stage * 7);
    const circle = game.circles.spawn(v3(target.x, 0, target.z), UP, { color: LOOKS.wind[4], points: 5, radius: reach * 1.15, duration, spin: -4, intensity: 1.5, follow: (c) => c.group.position.set(main.pos.x, game.terrain.height(main.pos.x, main.pos.z) + 0.25, main.pos.z) });
    const crown = stage >= 4 ? game.circles.spawn(v3(target.x, target.y + HEIGHT[4], target.z), v3(0, -1, 0), { color: 0x70ffd0, points: 8, radius: reach * 2.2, duration, spin: 1.1, intensity: 1.6, variant: 1, follow: (c) => c.group.position.set(main.pos.x, main.pos.y + main.height * 0.95, main.pos.z) }) : null;

    let t = 0, rip = 0.2, dig = 0.4, strike = 0.8, strength = 0, element = 'wind', zap = 0, soak = 0;
    const bolts = [];

    const effect = {
      kind: 'wind',
      pos: main.pos,
      reach,
      height: main.height,
      get element() { return element; },
      get live() { return strength > 0.2; },
      // take on the nature of whatever the winds swallow
      infuse(next) {
        if (element === next || (element === 'void' && next !== 'void')) return false;
        element = next;
        for (const tw of twisters) tw.tint(next);
        circle.c.outer.material.uniforms.color.value.set(LOOKS[next][4]).multiplyScalar(1.5);
        circle.c.inner.material.uniforms.color.value.set(LOOKS[next][4]).multiplyScalar(1.5);
        game.fx.shockwave(tmp.copy(main.pos).setY(main.pos.y + 2), reach * 3, { strength: 0.9, duration: 0.7, color: LOOKS[next][3] });
        game.particles.stars(tmp.copy(main.pos).setY(main.pos.y + main.height * 0.4), LOOKS[next][3], 40, reach, 0.6);
        game.audio.play('whoosh', { pos: main.pos, volume: 1, rate: 0.45, reverb: 0.5 });
        t = Math.max(0, t - 2.5);
        return true;
      },
      drift(towards, dt, speed) {
        tmp.set(towards.x - main.pos.x, 0, towards.z - main.pos.z);
        if (tmp.length() > 0.5) main.pos.addScaledVector(tmp.normalize(), speed * dt);
      },

      update(dt) {
        t += dt;
        strength = clamp(t / 0.9, 0, 1) * clamp((duration - t) / 1.1, 0, 1);
        // wander forward
        const turn = Math.sin(t * 0.9) * 0.7;
        tmp.set(flat.x * Math.cos(turn) - flat.z * Math.sin(turn), 0, flat.x * Math.sin(turn) + flat.z * Math.cos(turn));
        main.pos.addScaledVector(tmp, dt * (4.4 - stage * 0.3) * clamp(t - 0.5, 0, 1));
        main.place(strength);
        for (let i = 1; i < twisters.length; i++) {
          const s = twisters[i];
          const a = t * 1.5 + s.orbit;
          const r = reach * 1.9 * clamp(t / 1.5, 0.2, 1);
          s.pos.set(main.pos.x + Math.cos(a) * r, 0, main.pos.z + Math.sin(a) * r);
          s.dir.set(-Math.sin(a), 0, Math.cos(a));
          s.place(strength);
        }
        light.set(tmp.copy(main.pos).setY(main.pos.y + 3), (18 + stage * 6 + (element === 'fire' ? 60 : 0)) * strength);
        howl?.setPos(main.pos);
        howl?.setVolume(strength);
        rumble?.setPos(main.pos);
        rumble?.setVolume((0.25 + stage * 0.1) * strength);

        const water = game.terrain.height(main.pos.x, main.pos.z) < game.terrain.waterLevel;
        for (const tw of twisters) tw.litter(strength, element, water);
        // crossing the river or lake it drinks deep, then rains it out over whatever follows
        if (water && strength > 0.25) {
          soak = 7;
          if ((element === 'wind' || element === 'fire') && this.infuse('water')) {
            game.spells.interactions.note('Waterspout');
          }
        } else if (element === 'water') {
          soak -= dt;
          if (soak <= 0) this.infuse('wind');
        }
        if (water && Math.random() < dt * 20) {
          game.water?.ripple(main.pos.x, main.pos.z, 1.6);
          game.particles.splash(tmp.set(main.pos.x + rand(-2, 2), game.terrain.waterLevel, main.pos.z + rand(-2, 2)), 1.4);
        }

        if (strength > 0.25) {
          rip -= dt;
          if (rip <= 0) {
            rip = 0.11;
            for (const tw of twisters) tw.tear(power, stage);
          }
          for (const c of game.pieces.compounds) {
            const p = c.body.translation();
            if (Math.hypot(p.x - main.pos.x, p.z - main.pos.z) < reach * 1.2) game.pieces.breakCompound(c, 1);
          }
          for (const tw of twisters) tw.carry(dt, strength, power);
          dig -= dt;
          if (dig <= 0 && !water) {
            dig = 0.45;
            for (const tw of twisters) {
              game.terrain.crater(tw.pos.x, tw.pos.z, tw.reach * 0.6, 0.1 + stage * 0.035, { scorch: element === 'fire' ? 0.9 : 0.3, heat: element === 'fire', cracks: false });
              game.vegetation.clear(tw.pos.x, tw.pos.z, tw.reach * 0.85);
              game.pieces.disturb(tw.pos, tw.reach * 0.7);
              spawnRocks(game, tw.pos, tw.reach * 0.6, 2, 8);
            }
          }
          this.elemental(dt);
          game.vegetation.wave(main.pos, reach * 3, 0.5);
          const eye = game.eye;
          const pd = Math.hypot(eye.x - main.pos.x, eye.z - main.pos.z);
          if (pd < reach * 2) {
            vel.set(main.pos.x - eye.x, 0, main.pos.z - eye.z).normalize().multiplyScalar((1 - pd / (reach * 2)) * 26 * dt);
            vel.y = pd < reach ? 14 * dt : 0;
            game.player.push(vel);
          }
          game.fx.shake(dt * (0.4 + stage * 0.2), main.pos);
        }

        if (stage >= 4) {
          game.sky.stormTarget = Math.max(game.sky.stormTarget, strength * 1.2);
          game.sky.omenColor(LOOKS[element][3]);
          game.sky.omenTarget = Math.max(game.sky.omenTarget, strength * 0.55);
          strike -= dt;
          if (strike <= 0 && strength > 0.4) {
            strike = rand(0.35, 0.75);
            const a = rand(0, TAU), d = rand(reach * 0.5, reach * 2.2);
            const hit = v3(main.pos.x + Math.cos(a) * d, 0, main.pos.z + Math.sin(a) * d);
            hit.y = game.terrain.height(hit.x, hit.z) + 0.3;
            bolts.push(new Bolt(game, v3(main.pos.x + rand(-8, 8), main.pos.y + main.height, main.pos.z + rand(-8, 8)), hit, { width: 0.2, branches: 6, life: 0.32 }));
            detonate(game, hit, { radius: 2.8, power: 1.3, color: 0x90a0ff, fire: 0.4, element: 'shock', crater: 0.6, shake: 0.2, sound: 'pop', smoke: false, maxBreak: 30 });
            game.sky.bolt = 1;
            game.audio.play('thunder', { pos: hit, volume: 0.7, rate: rand(0.7, 1), reverb: 0.5, throttle: 0.2 });
          }
        }
        for (let i = bolts.length - 1; i >= 0; i--) if (!bolts[i].update(dt)) bolts.splice(i, 1);
        return t < duration || bolts.length > 0;
      },

      elemental(dt) {
        if (element === 'wind') {
          // plain wind flings burning brands far ahead
          if (Math.random() < dt * 5 && game.fire.burningNear(main.pos.x, main.pos.z, reach * 3) > 0) {
            const a = rand(0, TAU), d = rand(reach, reach * 3.2);
            game.fire.ignite(main.pos.x + Math.cos(a) * d, main.pos.z + Math.sin(a) * d, 1.2);
          }
          return;
        }
        zap -= dt;
        if (zap > 0) return;
        zap = element === 'shock' ? 0.12 : 0.22;
        const pos = main.pos;
        tmp.set(pos.x, pos.y + rand(1, main.height * 0.35), pos.z);
        if (element === 'fire') {
          let n = 0;
          for (const p of game.pieces.query(tmp, reach * 1.3)) {
            game.pieces.ignite(p);
            if (++n > 14) break;
          }
          for (const p of game.pieces.dynamic) if (Math.random() < 0.08 && p.pos.distanceTo(tmp) < reach * 2) game.pieces.ignite(p);
          game.terrain.paint(pos.x, pos.z, reach * 1.2, 'scorch', 0.25, true);
          game.fire.ignite(pos.x, pos.z, reach * 1.5, 0.5);
          const a = rand(0, TAU), d = rand(reach, reach * 3.4);
          game.fire.ignite(pos.x + Math.cos(a) * d, pos.z + Math.sin(a) * d, 1.4);
        } else if (element === 'water') {
          game.fire.douse(pos.x, pos.z, reach * 2.4, { seconds: 20 });
          for (let i = 0; i < 14; i++) {
            const a = rand(0, TAU), d = Math.sqrt(Math.random()) * reach * 2.4;
            game.particles.emit(P.spark, v3(pos.x + Math.cos(a) * d, pos.y + rand(6, 12), pos.z + Math.sin(a) * d), v3(0, -rand(12, 18), 0), { life: rand(0.4, 0.7), size: 0.06, color: 0xa8e0ff, intensity: 1.5 });
          }
        } else if (element === 'frost') {
          game.fire.douse(pos.x, pos.z, reach * 1.8, { seconds: 16, puddles: false });
          for (const p of game.pieces.query(tmp, reach * 1.5)) {
            if (p.frost >= 1) continue;
            p.frost = Math.min(1, p.frost + 0.4);
            game.pieces.extinguish(p);
            game.pieces.writeFx(p);
          }
          game.terrain.paint(pos.x, pos.z, reach * 1.8, 'frost', 0.3);
        } else if (element === 'shock') {
          const a = rand(0, TAU), d = rand(reach * 0.8, reach * 2);
          const end = v3(pos.x + Math.cos(a) * d, 0, pos.z + Math.sin(a) * d);
          end.y = game.terrain.height(end.x, end.z) + rand(0.2, 2);
          bolts.push(new Bolt(game, tmp.clone(), end, { width: 0.07, branches: 3, life: 0.18 }));
          game.pieces.explode(end, 1.8, 0.8, { fire: 0.5, maxBreak: 8 });
          game.particles.sparks(end, 0xc0d0ff, 10, 8, 0.06);
          game.audio.play('zap', { pos: end, volume: 0.4, rate: rand(1.1, 1.7), throttle: 0.12 });
        } else if (element === 'void') {
          game.pieces.rip(tmp, reach * 1.6, 5, (p) => v3().subVectors(tmp, p.pos).normalize().multiplyScalar(8), 12);
        }
      },

      dispose() {
        for (const tw of twisters) tw.dispose();
        for (const b of bolts) b.dispose();
        bolts.length = 0;
        game.scene.remove(group);
        light.release();
        howl?.stop(0.6);
        rumble?.stop(0.6);
        circle.duration = Math.min(circle.duration, circle.age + 0.4);
        if (crown) crown.duration = Math.min(crown.duration, crown.age + 0.4);
      },
    };
    return effect;
  },
};
