// Touch and keyboard input. Left half of the screen: a floating joystick. Right half: drag to turn the camera.
// Buttons (sprint / dash / hide / call) are HTML elements wired in main.js through press().
// Touch positions go through toApp() so they stay right when the game is shown turned sideways (orient.js).
import { toApp, view } from './orient.js';
export class Input {
  constructor(el) {
    this.el = el;
    this.mx = 0; this.mz = 0;          // joystick (-1..1), z forward
    this.yaw = 0; this.pitch = 0.32;   // camera
    this.keys = new Set();
    this.sprintHeld = false;
    this.actions = [];                 // queued one-shot actions
    this.stick = null; this.look = null;
    this.knob = document.getElementById('knob');
    this.base = document.getElementById('stickbase');
    el.addEventListener('touchstart', (e) => this.ts(e), { passive: false });
    el.addEventListener('touchmove', (e) => this.tm(e), { passive: false });
    el.addEventListener('touchend', (e) => this.te(e), { passive: false });
    el.addEventListener('touchcancel', (e) => this.te(e), { passive: false });
    el.addEventListener('mousedown', (e) => { const [x, y] = toApp(e.clientX, e.clientY); this.drag = { x, y }; });
    window.addEventListener('mouseup', () => { this.drag = null; });
    window.addEventListener('mousemove', (e) => {
      if (!this.drag) return;
      const [x, y] = toApp(e.clientX, e.clientY);
      this.turn(x - this.drag.x, y - this.drag.y, 0.006);
      this.drag = { x, y };
    });
    window.addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
      const k = e.key.toLowerCase();
      this.keys.add(k);
      if (k === ' ') { this.actions.push('dash'); e.preventDefault(); }
      if (k === 'e') this.actions.push('hide');
      if (k === 'c' || k === 'enter') this.actions.push('call');
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    window.addEventListener('blur', () => { this.keys.clear(); this.mx = this.mz = 0; this.sprintHeld = false; });
  }

  turn(dx, dy, k) {
    this.yaw -= dx * k;
    this.pitch = Math.max(0.05, Math.min(1.05, this.pitch + dy * k * 0.7));
  }

  ts(e) {
    for (const t of e.changedTouches) {
      const [x, y] = toApp(t.clientX, t.clientY);
      if (x < view.w * 0.45 && !this.stick) {
        this.stick = { id: t.identifier, x, y };
        this.base.style.display = 'block';
        this.base.style.left = x + 'px'; this.base.style.top = y + 'px';
        this.knob.style.transform = 'translate(-50%,-50%)';
      } else if (!this.look) this.look = { id: t.identifier, x, y };
    }
    e.preventDefault();
  }

  tm(e) {
    for (const t of e.changedTouches) {
      const [x, y] = toApp(t.clientX, t.clientY);
      if (this.stick && t.identifier === this.stick.id) {
        let dx = x - this.stick.x, dy = y - this.stick.y;
        const R = 55, d = Math.hypot(dx, dy);
        if (d > R) { dx *= R / d; dy *= R / d; }
        this.mx = dx / R; this.mz = -dy / R;
        this.knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
      } else if (this.look && t.identifier === this.look.id) {
        this.turn(x - this.look.x, y - this.look.y, 0.0085);
        this.look.x = x; this.look.y = y;
      }
    }
    e.preventDefault();
  }

  te(e) {
    for (const t of e.changedTouches) {
      if (this.stick && t.identifier === this.stick.id) { this.stick = null; this.mx = this.mz = 0; this.base.style.display = 'none'; }
      if (this.look && t.identifier === this.look.id) this.look = null;
    }
  }

  // movement in camera space -> {x, z, mag}
  move() {
    let x = this.mx, z = this.mz;
    const K = this.keys;
    if (K.has('w') || K.has('arrowup')) z += 1;
    if (K.has('s') || K.has('arrowdown')) z -= 1;
    if (K.has('a') || K.has('arrowleft')) x -= 1;
    if (K.has('d') || K.has('arrowright')) x += 1;
    const m = Math.hypot(x, z);
    if (m > 1) { x /= m; z /= m; }
    return { x, z, mag: Math.min(1, m) };
  }

  sprint() { return this.sprintHeld || this.keys.has('shift'); }
  take() { const a = this.actions; this.actions = []; return a; }
}
