import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { Game } from './game.js';
import { QUALITY } from './render/pipeline.js';

const $ = (id) => document.getElementById(id);
const canvas = $('view');
const veil = $('veil');
const enter = $('enter');
const note = $('note');
const STORE = 'starfall-vale-settings';

function loadSettings() {
  try {
    return JSON.parse(localStorage.getItem(STORE)) || {};
  } catch {
    return {};
  }
}

function saveSettings(s) {
  try {
    const { power, radius, ...keep } = s;
    localStorage.setItem(STORE, JSON.stringify(keep));
  } catch { /* storage unavailable */ }
}

function wireSettings(game) {
  const s = game.settings;
  const bind = (key, apply) => {
    const el = $(`s-${key}`);
    const check = el.type === 'checkbox';
    if (check) el.checked = s[key];
    else el.value = s[key];
    el.addEventListener(check ? 'change' : 'input', () => {
      s[key] = check ? el.checked : el.tagName === 'SELECT' ? el.value : Number(el.value);
      apply?.(s[key]);
      saveSettings(s);
    });
  };
  bind('sensitivity');
  bind('fov');
  bind('volume', (v) => game.audio.setVolume(v));
  bind('shake');
  bind('quality', (v) => game.setQuality(v));
  bind('flashes');
  bind('invert');
  bind('fly', () => game.hud.gauges());
  game.onSettings = () => { $('s-fly').value = s.fly; saveSettings(s); };
}

// slow orbit over the valley behind the title screen
function attract(game) {
  let t = 0, last = performance.now();
  const target = new THREE.Vector3(0, 4, -22);
  const loop = (now) => {
    if (game.started) return;
    requestAnimationFrame(loop);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    t += dt;
    const a = 0.32 * Math.sin(t * 0.07) + 0.08;
    const cam = game.camera;
    cam.position.set(Math.sin(a) * 52, 16 + Math.sin(t * 0.11) * 2, -14 + Math.cos(a) * 52);
    cam.lookAt(target);
    cam.updateMatrixWorld(true);
    game.time += dt;
    game.shared.uTime.value = game.time + 0.01;
    game.particles.update(dt);
    game.vegetation.update(dt, target);
    game.pieces.updateView(cam, dt);
    game.terrain.updateLOD(cam);
    game.circles.update(dt);
    game.ambient(dt);
    game.sky.update(dt, cam);
    game.lights.update(dt, target, 0);
    game.pieces.updateSpinners(dt);
    game.water.update(cam);
    game.pipeline.render(game.scene, cam, null, null);
  };
  requestAnimationFrame(loop);
}

async function boot() {
  const stored = loadSettings();
  const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (!window.matchMedia?.('(any-pointer: fine)').matches) note.textContent = 'Starfall Vale needs a desktop computer with a keyboard and mouse.';
  enter.textContent = 'Waking the valley';
  await RAPIER.init();
  let game;
  try {
    game = new Game(canvas);
  } catch (err) {
    note.textContent = 'This browser could not start WebGL 2. Turn on hardware acceleration and reload.';
    enter.textContent = 'Unavailable';
    throw err;
  }
  if (calm) Object.assign(game.settings, { shake: 0.4, flashes: false });
  Object.assign(game.settings, stored, { power: 1, radius: 1 });
  if (!QUALITY[game.settings.quality]) game.settings.quality = 'high';
  game.shared = (await import('./render/materials.js')).shared;
  game.audio.volume = game.settings.volume;
  await game.load((label) => { enter.textContent = label; });
  if (game.settings.quality !== 'high') game.setQuality(game.settings.quality);
  wireSettings(game);

  let hinted = false;
  const resume = () => {
    game.paused = false;
    game.input.active = true;
    document.body.classList.add('playing');
    if (game.input.fallback && !hinted) {
      hinted = true;
      game.hud.message('Hold a mouse button and drag to look', 6);
    }
  };
  const pause = () => {
    game.paused = true;
    game.input.active = false;
    game.input.reset();
    document.body.classList.remove('playing');
    veil.classList.remove('title');
    enter.textContent = 'Return to the valley';
  };
  game.input.onLockChange = (locked) => (locked ? resume() : pause());

  const begin = () => {
    game.audio.init();
    if (!game.started) {
      game.started = true;
      document.body.classList.add('started');
      game.player.updateCamera(1 / 60, 0);
      game.start();
    }
    game.input.lock();
  };
  enter.disabled = false;
  enter.textContent = 'Enter the valley';
  enter.addEventListener('click', begin);
  $('restore').addEventListener('click', () => {
    game.audio.init();
    game.restore();
    begin();
  });
  canvas.addEventListener('click', () => {
    if (!game.paused && !game.input.locked && !game.input.fallback) game.input.lock();
  });
  addEventListener('keydown', (e) => {
    if (e.code === 'Escape' && game.input.fallback && game.started) game.paused ? resume() : pause();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && !game.paused) {
      if (document.pointerLockElement) document.exitPointerLock();
      pause();
    }
  });
  attract(game);

  // hooks for automated tests
  window.__game = {
    game,
    test: {
      start() {
        game.audio.init();
        game.started = true;
        document.body.classList.add('started');
        game.manual = true;
        resume();
        game.player.updateCamera(1 / 60, 0);
      },
      goto(x, z, look, height = 0, flying = false) {
        const p = game.player;
        p.position.set(x, game.terrain.height(x, z) + 0.05 + height, z);
        p.velocity.set(0, 0, 0);
        p.knock.set(0, 0, 0);
        p.flying = flying;
        p.lastYaw = p.yaw;
        game.vegetation.prime(x, z);
        game.pieces.touch(x, z, 30);
        game.pieces.viewClock = 0;
        game.region = undefined;
        p.body.setTranslation({ x, y: p.position.y + 0.9, z }, true);
        const dx = look[0] - x, dy = look[1] - (p.position.y + 1.65), dz = look[2] - z;
        p.yaw = Math.atan2(-dx, -dz);
        p.pitch = Math.atan2(dy, Math.hypot(dx, dz));
        p.updateCamera(1 / 60, 0);
      },
      advance(seconds, fps = 60, render = true) {
        const n = Math.max(1, Math.round(seconds * fps));
        for (let i = 0; i < n; i++) game.update(1 / fps);
        if (render) game.render();
      },
    },
  };
}

boot().catch((err) => {
  console.error(err);
  if (!note.textContent) note.textContent = `Something went wrong while loading: ${err.message}. Reload to try again.`;
});
