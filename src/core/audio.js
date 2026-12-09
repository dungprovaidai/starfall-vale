// Fully procedural sound: every buffer is synthesised at start-up, no asset files.
import { clamp, rand } from './utils.js';

const SR = 32000;

function makeBuffer(ctx, seconds, fill, normalise = 0.95) {
  const n = Math.floor(seconds * SR);
  const buf = ctx.createBuffer(1, n, SR);
  const d = buf.getChannelData(0);
  fill(d, n);
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(d[i]));
  if (peak > 0) for (let i = 0; i < n; i++) d[i] *= normalise / peak;
  return buf;
}

// Chamberlin state-variable filter
function svf() {
  let low = 0, band = 0;
  return (x, freq, q, mode) => {
    const f = 2 * Math.sin((Math.PI * Math.min(freq, SR / 6)) / SR);
    low += f * band;
    const high = x - low - q * band;
    band += f * high;
    return mode === 'lp' ? low : mode === 'hp' ? high : band;
  };
}

const white = () => Math.random() * 2 - 1;

function burstTrain(d, n, count, maxStart, gen) {
  for (let k = 0; k < count; k++) {
    const start = Math.floor(Math.pow(Math.random(), 1.4) * maxStart * SR);
    gen(start, (i, v) => {
      const j = start + i;
      if (j < n) d[j] += v;
    });
  }
}

function loopify(d, n, fade) {
  const f = Math.floor(fade * SR);
  for (let i = 0; i < f; i++) {
    const t = i / f;
    d[i] = d[i] * t + d[n - f + i] * (1 - t);
  }
  return n - f;
}

function boom(seconds, subFrom, subTo, body) {
  return (d, n) => {
    const lp = svf(), lp2 = svf();
    let ph = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SR, k = t / seconds;
      const env = Math.exp(-t * (3.6 / seconds) * 1.6);
      const cut = 80 + 3800 * Math.exp(-t * body);
      const nz = lp(white(), cut, 1.1, 'lp');
      ph += (2 * Math.PI * (subTo + (subFrom - subTo) * Math.exp(-t * 5))) / SR;
      const crack = t < 0.03 ? white() * (1 - t / 0.03) : 0;
      const rumble = lp2(white(), 120, 0.7, 'lp') * (1 - k) * 1.5;
      d[i] = Math.tanh((nz * 1.4 + Math.sin(ph) * 1.3 + rumble) * env * 1.8 + crack);
    }
  };
}

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.buffers = {};
    this.volume = 0.7;
    this.muted = false;
    this.rate = 1;
    this.listener = { x: 0, y: 0, z: 0, rx: 1, rz: 0 };
    this.live = new Set();
    this.recent = {};
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.value = -14;
    this.comp.ratio.value = 5;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : this.volume;
    this.lowpass = ctx.createBiquadFilter();
    this.lowpass.type = 'lowpass';
    this.lowpass.frequency.value = 18000;
    this.lowpass.connect(this.comp);
    this.comp.connect(this.master);
    this.master.connect(ctx.destination);
    this.reverb = ctx.createConvolver();
    const len = Math.floor(ctx.sampleRate * 2.4);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = white() * Math.pow(1 - i / len, 2.8);
    }
    this.reverb.buffer = ir;
    const wet = ctx.createGain();
    wet.gain.value = 0.35;
    this.reverb.connect(wet);
    wet.connect(this.lowpass);
    this.build();
  }

  build() {
    const c = this.ctx, B = this.buffers;
    B.explosion = makeBuffer(c, 2.2, boom(2.2, 110, 34, 4));
    B.bigboom = makeBuffer(c, 4.5, boom(4.5, 90, 22, 1.8));
    B.pop = makeBuffer(c, 0.9, boom(0.9, 160, 55, 9));
    B.whoosh = makeBuffer(c, 0.8, (d, n) => {
      const f = svf();
      for (let i = 0; i < n; i++) {
        const k = i / n;
        d[i] = f(white(), 250 + 2200 * Math.sin(Math.PI * k), 0.35, 'bp') * Math.pow(Math.sin(Math.PI * k), 1.5);
      }
    }, 0.8);
    B.fire = makeBuffer(c, 1.3, (d, n) => {
      const f = svf(), g = svf();
      for (let i = 0; i < n; i++) {
        const t = i / SR, k = i / n;
        const crackle = Math.random() < 0.004 ? white() * 3 : 0;
        d[i] = (f(white(), 600 - 300 * k, 0.8, 'lp') + g(crackle, 2400, 0.6, 'bp')) * Math.min(1, t * 20) * Math.pow(1 - k, 1.4);
      }
    });
    B.zap = makeBuffer(c, 1.0, (d, n) => {
      const hp = svf();
      for (let i = 0; i < n; i++) {
        const t = i / SR;
        const gate = Math.random() < 0.5 ? 1 : 0.2;
        const buzz = Math.sign(Math.sin(2 * Math.PI * (90 + rand(-30, 30)) * t));
        d[i] = Math.tanh((hp(white(), 1800, 0.9, 'hp') * 2 * gate + buzz * 0.35 * Math.exp(-t * 8)) * Math.exp(-t * 7) * 3) + (t < 0.012 ? white() * 2 : 0);
      }
    });
    B.thunder = makeBuffer(c, 3.8, (d, n) => {
      const lp = svf();
      let wob = 0.5;
      for (let i = 0; i < n; i++) {
        const t = i / SR;
        if (i % 900 === 0) wob = rand(0.25, 1);
        d[i] = lp(white(), 90 + 700 * Math.exp(-t * 2.2), 0.9, 'lp') * wob * Math.exp(-t * 0.95) * Math.min(1, t * 40);
      }
    });
    B.chime = makeBuffer(c, 0.9, (d, n) => {
      const fs = [880, 1318.5, 1760, 2637];
      for (let i = 0; i < n; i++) {
        const t = i / SR;
        let v = 0;
        for (let k = 0; k < fs.length; k++) v += Math.sin(2 * Math.PI * fs[k] * t) * Math.exp(-t * (5 + k * 2)) / (k + 1);
        d[i] = v * Math.min(1, t * 200);
      }
    }, 0.5);
    B.ice = makeBuffer(c, 1.4, (d, n) => {
      burstTrain(d, n, 70, 0.9, (s, put) => {
        const f = rand(2200, 7800), dec = rand(25, 80), a = rand(0.2, 1);
        for (let i = 0; i < SR * 0.12; i++) put(i, Math.sin((2 * Math.PI * f * i) / SR) * Math.exp((-i / SR) * dec) * a);
      });
      const f = svf();
      for (let i = 0; i < n; i++) d[i] += f(white(), 5000, 0.5, 'bp') * 0.5 * Math.exp((-i / SR) * 3);
    }, 0.7);
    B.shatter = makeBuffer(c, 0.8, (d, n) => {
      burstTrain(d, n, 40, 0.25, (s, put) => {
        const f = rand(1500, 6000), dec = rand(30, 120);
        for (let i = 0; i < SR * 0.1; i++) put(i, (Math.sin((2 * Math.PI * f * i) / SR) + white() * 0.6) * Math.exp((-i / SR) * dec));
      });
    }, 0.8);
    B.crumble = makeBuffer(c, 1.8, (d, n) => {
      burstTrain(d, n, 60, 1.2, (s, put) => {
        const f = svf(), cut = rand(150, 900), dec = rand(18, 50), a = rand(0.2, 1) * (1 - s / n);
        for (let i = 0; i < SR * 0.16; i++) put(i, f(white(), cut, 0.8, 'lp') * Math.exp((-i / SR) * dec) * a * 3);
      });
    });
    B.wood = makeBuffer(c, 0.7, (d, n) => {
      burstTrain(d, n, 14, 0.35, (s, put) => {
        const f = svf(), cut = rand(500, 1800), dec = rand(40, 110);
        for (let i = 0; i < SR * 0.09; i++) put(i, f(white(), cut, 0.15, 'bp') * Math.exp((-i / SR) * dec));
      });
    }, 0.85);
    B.thud = makeBuffer(c, 0.5, (d, n) => {
      const f = svf();
      let ph = 0;
      for (let i = 0; i < n; i++) {
        const t = i / SR;
        ph += (2 * Math.PI * (45 + 80 * Math.exp(-t * 25))) / SR;
        d[i] = (Math.sin(ph) + f(white(), 400, 0.8, 'lp') * 1.2) * Math.exp(-t * 11);
      }
    });
    B.splash = makeBuffer(c, 1.0, (d, n) => {
      const f = svf();
      for (let i = 0; i < n; i++) {
        const t = i / SR;
        d[i] = f(white(), 2500 * Math.exp(-t * 3) + 300, 0.6, 'bp') * Math.exp(-t * 4) * Math.min(1, t * 60);
      }
    }, 0.7);
    B.step = makeBuffer(c, 0.16, (d, n) => {
      const f = svf();
      for (let i = 0; i < n; i++) {
        const t = i / SR;
        d[i] = f(white(), 700, 0.9, 'lp') * Math.exp(-t * 38) * Math.min(1, t * 300);
      }
    }, 0.5);
    B.riser = makeBuffer(c, 3.2, (d, n) => {
      const f = svf();
      let p1 = 0, p2 = 0, p3 = 0;
      for (let i = 0; i < n; i++) {
        const k = i / n;
        const hz = 60 * Math.pow(14, k);
        p1 += (2 * Math.PI * hz) / SR;
        p2 += (2 * Math.PI * hz * 1.503) / SR;
        p3 += (2 * Math.PI * hz * 2.01) / SR;
        const trem = 0.7 + 0.3 * Math.sin(2 * Math.PI * (4 + 26 * k * k) * (i / SR));
        d[i] = (Math.sin(p1) + Math.sin(p2) * 0.6 + Math.sin(p3) * 0.35 + f(white(), hz * 5, 0.25, 'bp') * 0.8) * trem * Math.pow(k, 0.8) * (k > 0.97 ? (1 - k) / 0.03 : 1);
      }
    }, 0.7);
    // ---- voices of the second tome
    const voice = (seconds, gen, norm = 0.8) => makeBuffer(c, seconds, (d, n) => {
      const f = svf();
      const st = { a: 0, b: 0 };
      for (let i = 0; i < n; i++) d[i] = gen(i / SR, i / n, f, st);
    }, norm);
    const sin = (st, key, hz) => Math.sin((st[key] += (2 * Math.PI * hz) / SR));
    // cloth of the world ripping
    B.tear = voice(1.1, (t, k, f, st) => (f(white(), 5200 * (1 - k) + 300, 0.18, 'bp') * (Math.sin(t * 190) > -0.2 ? 1.4 : 0.35) + sin(st, 'a', 900 * Math.pow(0.12, k)) * 0.35) * Math.min(1, t * 90) * Math.pow(1 - k, 1.3));
    // iron links: clanks over a slither
    B.chain = makeBuffer(c, 0.9, (d, n) => {
      burstTrain(d, n, 16, 0.55, (s, put) => {
        const base = rand(520, 1100), dec = rand(26, 60);
        for (let i = 0; i < SR * 0.13; i++) put(i, (Math.sin((2 * Math.PI * base * i) / SR) + Math.sin((2 * Math.PI * base * 2.76 * i) / SR) * 0.7 + Math.sin((2 * Math.PI * base * 5.4 * i) / SR) * 0.35) * Math.exp((-i / SR) * dec));
      });
    }, 0.75);
    B.crystal = voice(1.8, (t, k, f, st) => {
      let v = 0;
      for (const [hz, w, d] of [[660, 1, 2.2], [991, 0.7, 2.8], [1322, 0.55, 3.4], [1985, 0.35, 4.5], [2790, 0.2, 6]]) v += Math.sin(2 * Math.PI * hz * t * (1 + 0.0016 * Math.sin(t * 31))) * w * Math.exp(-t * d);
      return v * Math.min(1, t * 300) + f(white(), 6000, 0.3, 'bp') * Math.exp(-t * 14);
    }, 0.6);
    // a drawn blade
    B.blade = voice(0.8, (t, k, f, st) => (f(white(), 2600 + 3600 * Math.min(1, t * 7), 0.09, 'bp') * 0.8 + sin(st, 'a', 2400 + 900 * Math.min(1, t * 6)) * 0.3 + sin(st, 'b', 3610) * 0.18) * Math.min(1, t * 60) * Math.exp(-t * 5), 0.6);
    B.warp = voice(1.6, (t, k, f, st) => (sin(st, 'a', 52 + 34 * Math.sin(t * (9 + 22 * k))) + sin(st, 'b', 157 + 60 * Math.sin(t * 13)) * 0.35) * Math.sin(Math.PI * Math.min(1, k * 1.02)) , 0.85);
    B.quake = voice(2.0, (t, k, f) => f(white(), 90 + 60 * Math.sin(t * 17), 0.35, 'lp') * (0.7 + 0.3 * Math.sin(t * 41)) * Math.sin(Math.PI * k), 0.95);
    B.roar = voice(1.7, (t, k, f, st) => {
      st.a += (2 * Math.PI * (92 - 38 * k + 9 * Math.sin(t * 27))) / SR;
      const saw = ((st.a / (2 * Math.PI)) % 1) * 2 - 1;
      return f(saw + white() * 0.55, 380 + 520 * Math.sin(Math.PI * k), 0.3, 'bp') * Math.min(1, t * 9) * Math.pow(1 - k, 0.8);
    }, 0.95);
    B.portal = voice(1.3, (t, k, f, st) => (f(white(), 500 + 1500 * (0.5 + 0.5 * Math.sin(t * 23)), 0.12, 'bp') * 0.8 + sin(st, 'a', 180 + 240 * k) * 0.35) * Math.sin(Math.PI * k), 0.7);
    // clockwork running backwards: ticks that speed up under a swelling chord
    B.chrono = voice(2.2, (t, k, f) => {
      const tick = (t * (4 + 9 * k)) % 1;
      const swell = (Math.sin(2 * Math.PI * 523 * t) + Math.sin(2 * Math.PI * 784 * t) * 0.7 + Math.sin(2 * Math.PI * 1175 * t) * 0.4) * k * k * (k > 0.96 ? (1 - k) / 0.04 : 1);
      return swell * 0.35 + f(white(), 3200, 0.15, 'bp') * Math.exp(-tick * 40);
    }, 0.65);
    B.mimic = voice(1.2, (t, k, f, st) => (sin(st, 'a', 300 + 420 * k + 190 * Math.sin(t * 47)) + sin(st, 'b', 451 + 600 * k) * 0.45) * Math.sin(Math.PI * k), 0.55);
    B.glitch = voice(1.0, (t, k, f, st) => {
      if (Math.floor(t * 38) !== st.step) { st.step = Math.floor(t * 38); st.hz = rand(60, 1900); st.on = Math.random() < 0.8; }
      st.a += (2 * Math.PI * st.hz) / SR;
      return st.on ? (Math.sign(Math.sin(st.a)) * 0.5 + white() * 0.25) * (1 - k * 0.5) : 0;
    }, 0.45);
    B.restore = makeBuffer(c, 1.6, (d, n) => {
      const fs = [392, 523.25, 659.25, 783.99, 1046.5];
      for (let i = 0; i < n; i++) {
        const t = i / SR;
        let v = 0;
        for (let k = 0; k < fs.length; k++) {
          const tk = t - k * 0.09;
          if (tk > 0) v += Math.sin(2 * Math.PI * fs[k] * tk) * Math.exp(-tk * 2.6) * Math.min(1, tk * 40);
        }
        d[i] = v;
      }
    }, 0.55);
    B.whistle = makeBuffer(c, 1.6, (d, n) => {
      const f = svf();
      for (let i = 0; i < n; i++) {
        const k = i / n;
        d[i] = f(white(), 1900 - 1400 * k, 0.12, 'bp') * k * (k > 0.9 ? (1 - k) * 10 : 1);
      }
    }, 0.6);
    // seamless loops
    const loop = (sec, gen, norm) => {
      const raw = makeBuffer(c, sec + 0.5, gen, norm);
      const d = raw.getChannelData(0);
      const len = loopify(d, d.length, 0.5);
      const out = c.createBuffer(1, len, SR);
      out.getChannelData(0).set(d.subarray(0, len));
      return out;
    };
    B.beam = loop(2, (d, n) => {
      const f = svf();
      for (let i = 0; i < n; i++) {
        const t = i / SR;
        const saw = (hz) => ((t * hz) % 1) * 2 - 1;
        const v = saw(82) + saw(82.7) + saw(164.5) * 0.5 + Math.sin(2 * Math.PI * 1320 * t + Math.sin(t * 40) * 3) * 0.35;
        d[i] = f(v + white() * 0.6, 1500 + 500 * Math.sin(2 * Math.PI * 7 * t), 0.5, 'lp');
      }
    }, 0.6);
    B.wind = loop(3, (d, n) => {
      const f = svf(), g = svf();
      for (let i = 0; i < n; i++) {
        const t = i / SR;
        d[i] = f(white(), 380 + 220 * Math.sin(2 * Math.PI * 0.67 * t) + 90 * Math.sin(2 * Math.PI * 2.3 * t), 0.3, 'bp') + g(white(), 140, 0.9, 'lp') * 1.6;
      }
    }, 0.8);
    B.drone = loop(3, (d, n) => {
      const f = svf();
      for (let i = 0; i < n; i++) {
        const t = i / SR;
        const v = Math.sin(2 * Math.PI * 38 * t) + Math.sin(2 * Math.PI * 41 * t) * 0.8 + Math.sin(2 * Math.PI * 77 * t + Math.sin(t * 9) * 2) * 0.45;
        d[i] = v + f(white(), 220 + 150 * Math.sin(t * 5), 0.2, 'bp') * 0.6;
      }
    }, 0.8);
    B.charge = loop(2, (d, n) => {
      for (let i = 0; i < n; i++) {
        const t = i / SR;
        const trem = 0.6 + 0.4 * Math.sin(2 * Math.PI * 11 * t);
        d[i] = (Math.sin(2 * Math.PI * 220 * t) + Math.sin(2 * Math.PI * 331 * t) * 0.5 + Math.sin(2 * Math.PI * 440.5 * t) * 0.35 + white() * 0.04) * trem;
      }
    }, 0.4);
  }

  setListener(pos, right) {
    const l = this.listener;
    l.x = pos.x; l.y = pos.y; l.z = pos.z; l.rx = right.x; l.rz = right.z;
  }

  spatial(pos) {
    if (!pos) return { gain: 1, pan: 0, cut: 18000 };
    const l = this.listener;
    const dx = pos.x - l.x, dy = pos.y - l.y, dz = pos.z - l.z;
    const d = Math.hypot(dx, dy, dz);
    const gain = 1 / (1 + Math.max(0, d - 4) / 28);
    const pan = d > 0.1 ? clamp((dx * l.rx + dz * l.rz) / d, -1, 1) * 0.75 : 0;
    return { gain, pan, cut: clamp(18000 - d * 190, 1400, 18000) };
  }

  play(name, { pos = null, volume = 1, rate = 1, reverb = 0.25, loop = false, delay = 0, throttle = 0 } = {}) {
    const ctx = this.ctx;
    if (!ctx || !this.buffers[name]) return null;
    if (throttle) {
      const now = ctx.currentTime;
      if (now - (this.recent[name] || -9) < throttle) return null;
      this.recent[name] = now;
    }
    if (!loop && this.live.size > 40) return null;
    const src = ctx.createBufferSource();
    src.buffer = this.buffers[name];
    src.loop = loop;
    src.playbackRate.value = rate * this.rate;
    const g = ctx.createGain();
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    const p = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    const s = this.spatial(pos);
    g.gain.value = volume * s.gain;
    f.frequency.value = s.cut;
    src.connect(f);
    f.connect(g);
    if (p) {
      p.pan.value = s.pan;
      g.connect(p);
      p.connect(this.lowpass);
    } else g.connect(this.lowpass);
    if (reverb > 0) {
      const send = ctx.createGain();
      send.gain.value = reverb;
      g.connect(send);
      send.connect(this.reverb);
    }
    const handle = {
      src, rate, volume,
      setVolume: (v) => { handle.volume = v; g.gain.setTargetAtTime(v * this.spatial(handle.pos).gain, ctx.currentTime, 0.05); },
      setRate: (r) => { handle.rate = r; src.playbackRate.setTargetAtTime(r * this.rate, ctx.currentTime, 0.05); },
      pos,
      setPos: (np) => {
        handle.pos = np;
        const sp = this.spatial(np);
        g.gain.setTargetAtTime(handle.volume * sp.gain, ctx.currentTime, 0.08);
        if (p) p.pan.setTargetAtTime(sp.pan, ctx.currentTime, 0.08);
      },
      stop: (fade = 0.15) => {
        try {
          g.gain.cancelScheduledValues(ctx.currentTime);
          g.gain.setTargetAtTime(0, ctx.currentTime, fade / 3);
          src.stop(ctx.currentTime + fade + 0.05);
        } catch { /* already stopped */ }
      },
    };
    this.live.add(handle);
    src.onended = () => this.live.delete(handle);
    src.start(ctx.currentTime + delay);
    return handle;
  }

  setSlow(factor) {
    if (!this.ctx) return;
    const rate = 0.4 + 0.6 * factor;
    if (Math.abs(rate - this.rate) < 0.005) return;
    this.rate = rate;
    this.lowpass.frequency.setTargetAtTime(factor < 0.6 ? 2200 : 18000, this.ctx.currentTime, 0.1);
    for (const h of this.live) h.src.playbackRate.setTargetAtTime(h.rate * rate, this.ctx.currentTime, 0.08);
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : this.volume, this.ctx.currentTime, 0.05);
  }

  setVolume(v) {
    this.volume = v;
    this.setMuted(this.muted);
  }

  stopAll() {
    for (const h of this.live) h.stop(0.1);
  }
}
