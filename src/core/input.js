export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set();
    this.pressed = new Set();
    this.dx = 0;
    this.dy = 0;
    this.wheel = 0;
    this.mouse = [false, false, false];
    this.clicked = [false, false, false];
    this.released = [false, false, false];
    this.locked = false;
    this.fallback = false; // drag-to-look when pointer lock is unavailable
    this.everLocked = false;
    this.active = false;
    this.interrupted = false; // focus or capture was lost: held actions should be dropped, not fired
    this.onLockChange = () => {};

    addEventListener('keydown', (e) => {
      if (!this.active && e.code !== 'Escape') return;
      if (['Space', 'KeyF', 'KeyR', 'Tab', 'AltLeft'].includes(e.code) || e.code.startsWith('Digit') || e.code.startsWith('Arrow')) e.preventDefault();
      if (!e.repeat) this.pressed.add(e.code);
      this.keys.add(e.code);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.reset());
    canvas.addEventListener('mousedown', (e) => {
      if (!this.active || e.button > 2) return;
      e.preventDefault();
      this.mouse[e.button] = true;
      this.clicked[e.button] = true;
    });
    addEventListener('mouseup', (e) => {
      if (e.button > 2) return;
      if (this.mouse[e.button]) this.released[e.button] = true;
      this.mouse[e.button] = false;
    });
    addEventListener('mousemove', (e) => {
      if (!this.active) return;
      if (this.locked || (this.fallback && e.buttons & 7)) {
        // ignore the rare huge spikes some browsers report under pointer lock
        if (Math.abs(e.movementX) < 400 && Math.abs(e.movementY) < 400) {
          this.dx += e.movementX;
          this.dy += e.movementY;
        }
      }
    });
    addEventListener('wheel', (e) => {
      if (this.active) {
        e.preventDefault();
        this.wheel += Math.sign(e.deltaY);
      }
    }, { passive: false });
    addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === canvas;
      if (this.locked) this.everLocked = true;
      if (!this.locked) this.reset();
      this.onLockChange(this.locked);
    });
    // a refused re-lock right after Esc also lands here, so only fall back if capture never worked
    document.addEventListener('pointerlockerror', () => { if (!this.everLocked) this.useFallback(); });
  }

  lock() {
    if (this.fallback) { this.onLockChange(true); return; }
    try {
      const r = this.canvas.requestPointerLock();
      // Chrome refuses a re-lock for a second after Esc; only fall back when capture never worked
      if (r && r.catch) r.catch(() => { if (!this.everLocked) this.useFallback(); });
    } catch {
      this.useFallback();
    }
  }

  useFallback() {
    this.fallback = true;
    this.onLockChange(true);
  }

  reset() {
    this.keys.clear();
    this.interrupted = true;
    for (let i = 0; i < 3; i++) this.mouse[i] = false;
  }

  down(code) { return this.keys.has(code); }
  hit(code) { return this.pressed.has(code); }

  endFrame() {
    this.pressed.clear();
    this.interrupted = false;
    this.dx = this.dy = this.wheel = 0;
    this.clicked = [false, false, false];
    this.released = [false, false, false];
  }
}
