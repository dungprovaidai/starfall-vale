// Owns every system and advances them together.
import * as THREE from 'three';
import { Input } from './core/input.js';
import { AudioEngine } from './core/audio.js';
import { Pipeline, QUALITY } from './render/pipeline.js';
import { shared } from './render/materials.js';
import { Sky } from './render/sky.js';
import { Lights } from './render/lights.js';
import { Physics } from './world/physics.js';
import { Terrain } from './world/terrain.js';
import { Water } from './world/water.js';
import { Vegetation } from './world/vegetation.js';
import { FireSystem } from './world/fire.js';
import { PieceSystem } from './world/pieces.js';
import { createMap } from './world/map.js';
import { PLAZA, REGIONS } from './world/layout.js';
import { Particles, P } from './fx/particles.js';
import { CircleManager, MagicCircle } from './fx/magicCircle.js';
import { Effects } from './fx/fx.js';
import { Player, FLY_LEVELS } from './player/controller.js';
import { Viewmodel } from './player/viewmodel.js';
import { ThirdPerson } from './player/thirdPerson.js';
import { SpellSystem } from './spells/spellSystem.js';
import { Hud } from './ui/hud.js';
import { clamp, damp, rand, UP } from './core/utils.js';

const SLOW = 0.2;

export class Game {
  constructor(canvas) {
    this.settings = { power: 1, radius: 1, sensitivity: 1, fov: 76, shake: 1, flashes: true, quality: 'high', volume: 0.7, invert: false, fly: 1 };
    this.canvas = canvas;
    this.input = new Input(canvas);
    this.audio = new AudioEngine();
    this.pipeline = new Pipeline(canvas);
    this.scene = new THREE.Scene();
    this.eye = new THREE.Vector3();
    this.camera = new THREE.PerspectiveCamera(76, 16 / 9, 0.08, 1300);
    this.time = 0;
    this.timeScale = 1;
    this.slowMotion = false;
    this.paused = true;
    this.fps = 60;
    this.slowFrames = 0;
  }

  // `progress` lets the loading screen follow along
  async load(progress = () => {}) {
    const step = async (label, fn) => {
      progress(label);
      await new Promise((r) => setTimeout(r, 16));
      fn();
    };
    await step('Raising the valley', () => {
      this.physics = new Physics();
      this.terrain = new Terrain(this, this.scene);
      this.water = new Water(this.terrain, this.scene);
      this.sky = new Sky(this.scene, this.terrain);
      this.lights = new Lights(this.scene);
    });
    await step('Building the village and castle', () => {
      this.particles = new Particles(this.scene);
      this.circles = new CircleManager(this.scene);
      this.fx = new Effects(this, this.scene);
      this.pieces = new PieceSystem(this, this.scene);
      this.physics.statics = this.pieces;
      this.map = createMap(this.terrain);
      this.pieces.build(this.map);
    });
    await step('Growing the meadows', () => {
      this.fire = new FireSystem(this, this.scene);
      this.vegetation = new Vegetation(this.terrain, this.scene, this.fire);
      this.ambientSetup();
    });
    await step('Carving your staff', () => {
      this.viewmodel = new Viewmodel(this);
      this.player = new Player(this, this.camera);
      this.spells = new SpellSystem(this);
      this.hud = new Hud(this);
      this.third = new ThirdPerson(this);
      this.spells.select(0);
      this.hud.gauges();
    });
    await step('Lighting the lanterns', () => {
      this.resize();
      addEventListener('resize', () => this.resize());
      this.pieces.touch(this.player.position.x, this.player.position.z, 30);
      this.physics.step(1 / 60);
      this.player.update(1 / 60, this.input);
      this.viewmodel.update(1 / 60, this.player, { lookX: 0, lookY: 0 });
      this.sky.update(0.016, this.camera);
      this.lights.update(0.016, this.player.position, 0);
      this.pieces.updateView(this.camera, 1);
      this.terrain.updateLOD(this.camera);
      this.pipeline.renderer.compile(this.scene, this.camera);
      this.render();
    });
  }

  ambientSetup() {
    // floating star above the fountain, drifting petals and fireflies
    this.starCircle = new MagicCircle(this.scene, { color: 0x70c8ff, points: 6, radius: 2.4, intensity: 0.9, spin: 0.25 });
    this.starCircle.orient(new THREE.Vector3(PLAZA.x + 5.2, this.terrain.height(PLAZA.x + 5.2, PLAZA.z) + 0.75, PLAZA.z - 0.5), UP);
    this.ambientClock = 0;
  }

  ambient(dt) {
    this.ambientClock += dt;
    this.starCircle.set(dt, 0.55);
    if (this.ambientClock < 0.07) return;
    this.ambientClock = 0;
    const c = this.player.position;
    const x = c.x + rand(-22, 22), z = c.z + rand(-22, 22);
    const y = this.terrain.height(x, z);
    const v = tmpV.set(rand(-0.3, 0.9), rand(-0.7, -0.2), rand(-0.3, 0.3));
    if (Math.random() < 0.6) this.particles.emit(P.leaf, tmpP.set(x, y + rand(2, 7), z), v, { life: rand(4, 7), size: rand(0.07, 0.12), color: Math.random() < 0.8 ? 0xffb8d4 : 0xfff0f4 });
    else this.particles.emit(P.glow, tmpP.set(x, y + rand(0.4, 2.6), z), v.set(rand(-0.2, 0.2), rand(-0.05, 0.25), rand(-0.2, 0.2)), { life: rand(2.5, 5), size: rand(0.05, 0.1), color: Math.random() < 0.7 ? 0xfff0a0 : 0x90d8ff, intensity: 2.6 });
  }

  resize() {
    this.pipeline.resize();
    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this.viewmodel?.resize(aspect);
    if (this.paused && this.viewmodel) this.render();
  }

  setQuality(name) {
    this.settings.quality = name;
    const q = QUALITY[name];
    this.pipeline.setQuality(name);
    this.lights.setShadowSize(q.shadow);
    this.pieces.maxBodies = q.bodies;
    this.pieces.maxDebris = q.debris;
    this.vegetation.setDensity(q.grass);
    this.fire.perCell = name === 'low' ? 1 : name === 'medium' ? 2 : 3;
    this.particles.density = name === 'low' ? 0.5 : name === 'medium' ? 0.75 : 1;
    this.resize();
  }

  toggleSlowMotion() {
    this.slowMotion = !this.slowMotion;
    this.audio.play('whoosh', { volume: 0.6, rate: this.slowMotion ? 0.35 : 1.2, reverb: 0.4 });
    this.fx.aberr = Math.max(this.fx.aberr, 0.03);
    this.hud.message(this.slowMotion ? 'Time slows' : 'Time flows');
  }

  // put the whole valley back exactly as it was
  restore() {
    this.spells.clear();
    this.circles.clear();
    this.fx.clear();
    this.lights.clear();
    this.particles.clear();
    this.water.clear();
    this.audio.stopAll();
    this.player.wind = null; // its loop was just stopped with everything else
    this.viewmodel.sustain = 0;
    this.third.reset();
    this.pieces.restore();
    this.terrain.reset();
    this.fire.reset();
    this.vegetation.reset();
    this.pieces.touch(this.player.position.x, this.player.position.z, 20);
    this.physics.step(1 / 60);
    this.player.unstick();
    this.sky.storm = this.sky.stormTarget = this.sky.omen = this.sky.omenTarget = 0;
    this.audio.play('restore', { volume: 0.8, reverb: 0.5 });
    this.rewind = 0;
    this.fx.flash(0xffe9b8, 0.75, 3.5);
    this.fx.shockwave(this.eye, 60, { strength: 0.9, duration: 1.2, color: 0xffd880, ground: false });
    this.particles.groundRing(this.player.position, 14, 0xffe4a8, 40, (x, z) => this.terrain.height(x, z));
    this.particles.stars(this.eye, 0xffe8a0, 80, 14, 0.35);
    this.circles.spawn(tmpP.set(this.player.position.x, this.terrain.height(this.player.position.x, this.player.position.z) + 0.2, this.player.position.z).clone(), UP, { color: 0xffd070, points: 8, radius: 16, duration: 1.8, spin: -1.6, intensity: 1.8 });
    this.hud.message('The valley is restored');
  }

  handleKeys() {
    const i = this.input;
    const s = this.settings;
    const adjust = (key, delta, min, max, label) => {
      s[key] = Math.round(clamp(s[key] + delta, min, max) * 100) / 100;
      this.hud.gauges();
      this.hud.message(`${label} ×${s[key]}`);
      this.audio.play('chime', { volume: 0.15, rate: 1 + s[key] * 0.3, throttle: 0.05 });
    };
    if (i.hit('KeyQ')) adjust('power', -0.25, 0.5, 3, 'Power');
    if (i.hit('KeyE')) adjust('power', 0.25, 0.5, 3, 'Power');
    if (i.hit('KeyZ')) adjust('radius', -0.25, 0.5, 2.5, 'Radius');
    if (i.hit('KeyX')) adjust('radius', 0.25, 0.5, 2.5, 'Radius');
    if (i.hit('KeyV')) this.third.toggle();
    if (i.hit('KeyG') || i.clicked[1]) this.third.swapShoulder();
    if (i.hit('KeyN')) this.setFlightSpeed(-1);
    if (i.hit('KeyB')) this.setFlightSpeed(1);
    if (i.hit('KeyT')) this.toggleSlowMotion();
    if (i.hit('KeyR')) this.restore();
    if (i.hit('KeyH')) document.body.classList.toggle('show-help');
    if (i.hit('KeyM')) {
      this.audio.setMuted(!this.audio.muted);
      this.hud.message(this.audio.muted ? 'Sound off' : 'Sound on');
    }
  }

  setFlightSpeed(step) {
    const s = this.settings;
    let i = FLY_LEVELS.findIndex((v) => v >= s.fly - 0.01);
    i = clamp((i < 0 ? 2 : i) + step, 0, FLY_LEVELS.length - 1);
    s.fly = FLY_LEVELS[i];
    this.hud.gauges();
    this.hud.message(`Flight speed ×${s.fly}`);
    this.audio.play('chime', { volume: 0.15, rate: 0.8 + i * 0.15, throttle: 0.05 });
    this.onSettings?.();
  }

  // a quiet name card on entering a new part of the realm
  updateRegion(dt) {
    this.regionClock = (this.regionClock || 0) - dt;
    if (this.regionClock > 0) return;
    this.regionClock = 0.5;
    const p = this.player.position;
    let found = null, best = 1;
    for (const r of REGIONS) {
      const d = Math.hypot(p.x - r.x, p.z - r.z) / r.r;
      if (d < best) { best = d; found = r.name; }
    }
    if (found && found !== this.region) {
      if (this.region !== undefined) this.hud.place(found);
      this.region = found;
    }
  }

  // one simulation step. `dt` is real time; the world runs at dt × timeScale
  update(dt) {
    const input = this.input;
    this.timeScale = damp(this.timeScale, this.slowMotion ? SLOW : 1, 9, dt);
    const sim = dt * this.timeScale;
    this.time += sim;
    shared.uTime.value = this.time + 0.01;

    this.handleKeys();
    this.player.look(input, 0.0022 * this.settings.sensitivity, this.settings.invert);
    this.player.update(dt, input);
    this.third.placeCamera(dt);
    this.spells.handleInput(input, dt);
    // posed before the casting clock advances, so a release finds the staff already there
    this.third.update(dt);

    this.pieces.update(sim);
    this.spells.update(sim);
    this.fire.update(sim);
    this.terrain.flush();
    this.physics.step(Math.max(1e-4, sim));
    this.pieces.sync(sim);

    this.particles.update(sim);
    this.circles.update(sim);
    this.vegetation.update(sim, this.camera.position);
    this.pieces.updateView(this.camera, dt);
    this.terrain.updateLOD(this.camera);
    this.updateRegion(dt);
    this.ambient(sim);
    this.sky.update(sim, this.camera);
    this.lights.update(sim, this.player.position, this.sky.storm);
    this.water.update(this.camera);
    this.viewmodel.update(dt, this.player, { lookX: input.dx, lookY: input.dy });
    this.spells.updateMarkers(dt, sim);
    this.fx.update(sim, dt);

    const f = this.pipeline.final.uniforms;
    f.uTime.value += dt;
    f.uSlow.value = clamp((1 - this.timeScale) / (1 - SLOW), 0, 1);
    f.uDark.value = this.sky.storm * 0.55;
    const speed = this.player.velocity.length();
    f.uSpeed.value = damp(f.uSpeed.value, this.player.flying ? clamp((speed - 22) / 40, 0, 0.8) : 0, 6, dt);

    this.audio.setListener(this.camera.position, tmpV.set(1, 0, 0).applyQuaternion(this.camera.quaternion));
    this.audio.setSlow(this.timeScale);
    this.hud.update(dt);
    input.endFrame();
  }

  render() {
    const hands = this.third?.view ? null : this.viewmodel;
    this.pipeline.render(this.scene, this.camera, hands?.scene ?? null, hands?.camera ?? null);
  }

  // drop render resolution if frames are persistently slow
  adapt(dt) {
    this.fps = damp(this.fps, 1 / Math.max(dt, 1e-3), 2, dt);
    this.slowFrames = this.fps < 42 ? this.slowFrames + dt : this.fps > 57 ? this.slowFrames - dt : this.slowFrames * 0.98;
    if (this.slowFrames > 3 && this.pipeline.autoScale > 0.62) {
      this.pipeline.autoScale -= 0.12;
      this.slowFrames = 0;
      this.resize();
    } else if (this.slowFrames < -8 && this.pipeline.autoScale < 1) {
      this.pipeline.autoScale = Math.min(1, this.pipeline.autoScale + 0.12);
      this.slowFrames = 0;
      this.resize();
    }
  }

  start() {
    let last = performance.now();
    const loop = (now) => {
      requestAnimationFrame(loop);
      const dt = clamp((now - last) / 1000, 0, 1 / 30);
      const raw = (now - last) / 1000;
      last = now;
      if (this.paused || this.manual || dt <= 0) return;
      this.update(dt);
      this.render();
      if (raw < 0.25) this.adapt(raw);
    };
    requestAnimationFrame(loop);
  }
}

const tmpV = new THREE.Vector3();
const tmpP = new THREE.Vector3();