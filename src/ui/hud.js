import { SPELLS, PAGES, pageOf } from '../spells/spellSystem.js';
import { ICONS } from './icons.js';

const $ = (id) => document.getElementById(id);

export class Hud {
  constructor(game) {
    this.game = game;
    this.root = $('hud');
    this.bar = $('sigils');
    this.items = SPELLS.map((s, i) => {
      const el = document.createElement('div');
      el.className = 'sigil';
      // shallow arc, centre sigils highest
      const [first, count] = PAGES[pageOf(i)];
      const slot = i - first;
      const t = (slot - (count - 1) / 2) / ((count - 1) / 2);
      el.style.setProperty('--lift', `${(t * t * 20).toFixed(1)}px`);
      el.style.setProperty('--tilt', `${(t * 6).toFixed(1)}deg`);
      el.style.setProperty('--c', s.color);
      el.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[s.id]}</svg><b>${(slot + 1) % 10}</b>`;
      el.title = s.name;
      this.bar.appendChild(el);
      return el;
    });
    this.name = $('spell-name');
    this.reticle = $('reticle');
    this.chargeArc = $('charge-arc');
    this.power = $('power-fill');
    this.radius = $('radius-fill');
    this.powerValue = $('power-value');
    this.radiusValue = $('radius-value');
    this.slow = $('chip-slow');
    this.fly = $('chip-fly');
    this.toast = $('toast');
    this.toastTimer = 0;
    this.placeEl = $('place');
    this.placeTimer = 0;
    this.stage = $('stage');
    this.stageName = $('stage-name');
    this.flyValue = $('fly-value');
    this.last = {};
  }

  place(name) {
    this.placeEl.textContent = name;
    this.placeEl.classList.add('show');
    this.placeTimer = 2.6;
  }

  select(i) {
    const s = SPELLS[i];
    this.items.forEach((el, k) => {
      el.classList.toggle('on', k === i);
      el.hidden = pageOf(k) !== pageOf(i);
    });
    $('page-name').textContent = pageOf(i) ? 'Elemental grimoire' : 'Arcane grimoire';
    this.name.textContent = s.name;
    this.name.classList.remove('flash');
    void this.name.offsetWidth;
    this.name.classList.add('flash');
    document.documentElement.style.setProperty('--accent', s.color);
    document.documentElement.style.setProperty('--accent2', s.color2);
  }

  gauges() {
    const { power, radius } = this.game.settings;
    this.power.style.width = `${((power - 0.5) / 2.5) * 100}%`;
    this.radius.style.width = `${((radius - 0.5) / 2) * 100}%`;
    this.powerValue.textContent = `×${power.toFixed(2).replace(/0$/, '')}`;
    this.radiusValue.textContent = `×${radius.toFixed(2).replace(/0$/, '')}`;
    this.flyValue.textContent = `×${this.game.settings.fly}`;
  }

  message(text, seconds = 1.5) {
    this.toast.textContent = text;
    this.toast.classList.add('show');
    this.toastTimer = seconds;
  }

  update(dt) {
    const g = this.game;
    const charging = g.spells.charging;
    const charge = charging ? g.spells.charge : 0;
    const stage = charging ? g.spells.stage : -1;
    if (charge !== this.last.charge) {
      this.chargeArc.style.strokeDashoffset = `${100 - charge * 100}`;
      this.reticle.classList.toggle('charging', charge > 0.001);
      this.reticle.classList.toggle('full', charge >= 1);
      this.last.charge = charge;
    }
    if (stage !== this.last.stage) {
      this.stage.classList.toggle('on', stage >= 1);
      if (stage >= 1) {
        this.stage.dataset.stage = stage;
        this.stageName.textContent = g.spells.stageName;
        this.stageName.classList.remove('bump');
        void this.stageName.offsetWidth;
        this.stageName.classList.add('bump');
      }
      this.last.stage = stage;
    }
    if (g.slowMotion !== this.last.slow) {
      this.slow.classList.toggle('on', g.slowMotion);
      this.last.slow = g.slowMotion;
    }
    if (g.player.flying !== this.last.fly) {
      this.fly.classList.toggle('on', g.player.flying);
      this.last.fly = g.player.flying;
    }
    if (this.placeTimer > 0) {
      this.placeTimer -= dt;
      if (this.placeTimer <= 0) this.placeEl.classList.remove('show');
    }
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.toast.classList.remove('show');
    }
  }
}
