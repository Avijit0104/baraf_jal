// One match on this phone: draws the room's snapshots, moves your own kid instantly (prediction), runs the
// camera, the effects and the HUD. Talks to the room only through conn.send().
import * as THREE from '../vendor/three.module.min.js';
import { C, PHASE, F, MAPS, collide, hideSpots, stepStamina, maxSpeed, finalScore } from './shared/config.js';
import { CAST } from './shared/cast.js';
import { Kid } from './kids.js';
import { World } from './world.js';
import { sfx, buzz } from './audio.js';
import { view } from './orient.js';

const $ = (id) => document.getElementById(id);
const INTERP = 0.11; // others are drawn this far in the past, between two snapshots
const lerpA = (a, b, t) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;
const fmt = (s) => { s = Math.max(0, Math.ceil(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

function labelSprite() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 96;
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthWrite: false, transparent: true }));
  s.scale.set(1.6, 0.6, 1); s.renderOrder = 5;
  s.userData = { c, t, key: '' };
  return s;
}
function drawLabel(s, name, mode, extra) {
  const key = name + '|' + mode + '|' + extra;
  if (s.userData.key === key) return;
  s.userData.key = key;
  const { c, t } = s.userData, x = c.getContext('2d');
  x.clearRect(0, 0, 256, 96);
  x.font = 'bold 30px Trebuchet MS, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  if (mode === 'chic') {
    x.fillStyle = '#e63946'; roundRect(x, 38, 4, 180, 38, 14); x.fill();
    x.fillStyle = '#fff'; x.font = 'bold 26px Trebuchet MS, sans-serif'; x.fillText(extra || 'CHICLET', 128, 24);
    x.font = 'bold 28px Trebuchet MS, sans-serif';
  }
  x.lineWidth = 6; x.strokeStyle = '#000a';
  const col = mode === 'me' ? '#ffd23f' : mode === 'chic' ? '#ffb4a8' : mode === 'done' ? '#9effa0' : '#ffffff';
  const txt = (mode === 'done' ? '✓ ' : '') + name;
  x.strokeText(txt, 128, 68); x.fillStyle = col; x.fillText(txt, 128, 68);
  t.needsUpdate = true;
}
function roundRect(x, a, b, w, h, r) { x.beginPath(); x.moveTo(a + r, b); x.arcTo(a + w, b, a + w, b + h, r); x.arcTo(a + w, b + h, a, b + h, r); x.arcTo(a, b + h, a, b, r); x.arcTo(a, b, a + w, b, r); x.closePath(); }

export class Game {
  constructor({ renderer, scene, camera, input, conn, myId, start, quality, onEnd }) {
    Object.assign(this, { renderer, scene, camera, input, conn, myId, onEnd, quality });
    this.settings = start.s;
    this.map = this.settings.map;
    this.M = MAPS[this.map];
    this.world = new World(scene, this.map);
    this.ents = new Map();
    this.phase = PHASE.COUNT;
    this.snap = null;
    this.t = 0;
    this.scores = new Map();
    this.spots = hideSpots(this.map);
    for (const p of start.players) this.addEnt(p);
    // red ring on the ground under the Chiclet
    const rg = new THREE.RingGeometry(0.7, 0.95, 40);
    this.ring = new THREE.Mesh(rg, new THREE.MeshBasicMaterial({ color: 0xff3b1f, transparent: true, opacity: 0.8, depthWrite: false }));
    this.ring.rotation.x = -Math.PI / 2; this.ring.position.y = 0.04; this.ring.renderOrder = 2;
    scene.add(this.ring);
    this.fx = []; // particles
    const me = this.ents.get(myId);
    this.me = { x: 0, z: 0, ry: 0, stam: C.STAM_MAX, stamT: 0, tired: false, spr: false, dashT: 0, dashCd: 0, vx: 0, vz: 0, sp: 0 };
    this.sendT = 0;
    this.shake = 0;
    this.lastLook = -9;
    this.feedEl = $('feed'); this.bannerEl = $('banner'); this.subEl = $('sub');
    this.bannerT = 0;
    this.input.yaw = 0;
    if (me) this.camPos = new THREE.Vector3(0, 6, 8);
  }

  addEnt(p) {
    if (this.ents.has(p.id)) { this.ents.get(p.id).name = p.name; return; }
    const kid = new Kid(p.char, { night: this.M.night, outline: this.quality.outline });
    const label = labelSprite();
    label.position.y = kid.height + 0.42;
    kid.group.add(label);
    this.scene.add(kid.group);
    this.ents.set(p.id, { id: p.id, name: p.name, char: p.char, kid, label, buf: [], x: 0, z: 0, ry: 0, sp: 0, f: 0, stam: 100, seen: false });
  }

  setOutline(on) { for (const e of this.ents.values()) if (e.kid.outline) e.kid.outline.visible = on; }

  // ------------------------------------------------------------------ messages
  onMessage(m) {
    if (m.t === 's') this.onSnap(m);
    else if (m.t === 'tp') { this.me.x = m.x; this.me.z = m.z; if (isFinite(m.ry)) this.me.ry = m.ry; this.me.dashT = 0; }
    else if (m.t === 'start') { for (const p of m.players) this.addEnt(p); }
  }

  onSnap(m) {
    const now = performance.now() / 1000;
    const prevPhase = this.phase;
    this.phase = m.ph;
    this.snap = m;
    for (const a of m.p) {
      const [id, x, z, ry, sp, f, stam, dcd, hcd, ht, hid] = a;
      const e = this.ents.get(id);
      if (!e) continue;
      e.f = f; e.stam = stam; e.dashCd = dcd / 10; e.hideCd = hcd / 10; e.hideT = ht / 10; e.spot = hid;
      e.buf.push({ t: now, x: x / 100, z: z / 100, ry: ry / 100, sp: sp / 10 });
      if (e.buf.length > 8) e.buf.shift();
      if (!e.seen) { e.seen = true; e.x = x / 100; e.z = z / 100; e.ry = ry / 100; if (id === this.myId) { this.me.x = e.x; this.me.z = e.z; this.me.ry = e.ry; this.input.yaw = e.ry + Math.PI; } }
    }
    if (m.s) for (const [id, pts, ct, catches] of m.s) this.scores.set(id, { pts, ct: ct / 10, catches });
    if (m.ev) for (const ev of m.ev) this.onEvent(ev);
    if (prevPhase === PHASE.COUNT && m.ph === PHASE.PLAY) { this.banner('GO!', '', 0.9); sfx.go(); }
    if (m.ph === PHASE.COUNT) {
      const s = Math.ceil(m.pt / 10);
      if (s !== this.lastCount && s > 0) { this.lastCount = s; sfx.tick(); }
    }
  }

  name(id) { const e = this.ents.get(id); return e ? (id === this.myId ? 'You' : e.name) : '?'; }
  chicId() { for (const e of this.ents.values()) if (e.f & F.CHIC) return e.id; return 0; }

  onEvent(ev) {
    const me = this.myId;
    switch (ev.e) {
      case 'start': {
        this.banner(ev.id === me ? 'You are the Chiclet!' : this.name(ev.id) + ' is the Chiclet', ev.id === me ? 'Count, then catch someone!' : 'Run when the count ends!', 2.6);
        break;
      }
      case 'catch': {
        const A = this.ents.get(ev.a), B = this.ents.get(ev.b);
        if (A) A.kid.play('jab', true, 1.6);
        if (B) { B.kid.play('hit', false, 1.3); this.burst(B.x, B.z, 0xffd23f); }
        if (ev.b === me) { this.banner('Caught!', `You're the Chiclet now — ${this.name(ev.a)} got you`, 2.2); sfx.caught(); buzz([60, 40, 120]); this.shake = 0.5; }
        else if (ev.a === me) { this.banner('Caught ' + this.name(ev.b) + '!', '+' + C.PTS_CATCH + ' points', 1.8); sfx.catch(); buzz(50); }
        else { this.feed(`${this.name(ev.a)} caught ${this.name(ev.b)}`); if (this.near(ev.b, 14)) sfx.catch(); }
        break;
      }
      case 'found':
        if (ev.b === me) this.feed('Found in the hay!');
        else if (ev.a === me) this.feed('You found ' + this.name(ev.b) + ' in the hay!');
        else this.feed(`${this.name(ev.a)} found ${this.name(ev.b)} in the hay`);
        sfx.found();
        break;
      case 'call': {
        const E = this.ents.get(ev.id);
        if (E) E.kid.play('shout', true, 1.2);
        if (ev.id === me) this.banner('CHICLET!', 'Now run! Everyone must touch you', 2.2);
        else this.banner('CHICLET!', `Run and touch ${this.name(ev.id)}! The last one is next`, 2.4);
        sfx.call(); buzz([100, 60, 100]); this.shake = 0.6;
        break;
      }
      case 'touch': {
        const E = this.ents.get(ev.id);
        if (E) E.kid.play('jab', true, 1.8);
        if (ev.id === me) this.banner(ev.first ? 'First touch! +2' : 'Touched!', ev.first ? '' : 'You are safe this time', 1.4);
        else this.feed(`${this.name(ev.id)} touched (${ev.n})`);
        sfx.touch(ev.n);
        break;
      }
      case 'callEnd': {
        const who = ev.loser === me ? 'You are' : this.name(ev.loser) + ' is';
        const why = ev.missed.length ? (ev.missed.includes(ev.loser) ? 'never touched the Chiclet' : '') : 'was the last to touch';
        this.banner(who + ' the Chiclet!', (ev.loser === me ? 'You ' : this.name(ev.loser) + ' ') + why + (ev.pts ? ` · ${this.name(ev.from)} +${ev.pts}` : ''), 2.6);
        if (ev.loser === me) { sfx.caught(); buzz([60, 40, 120]); }
        break;
      }
      case 'hide':
        if (ev.id === me) { this.feed('Hiding… up to ' + C.HIDE_MAX + ' s'); }
        if (ev.id === me || this.nearSpot(ev.s, 12)) sfx.hide();
        break;
      case 'unhide':
        if (ev.id === me && ev.forced) this.feed('Out of the hay!');
        if (ev.id === me || this.nearSpot(ev.s, 12)) sfx.hide();
        break;
      case 'dash': if (this.near(ev.id, 15)) sfx.dash(); break;
      case 'end': sfx.end(); break;
    }
  }

  near(id, r) { const e = this.ents.get(id); return e && Math.hypot(e.x - this.me.x, e.z - this.me.z) < r; }
  nearSpot(i, r) { const s = this.spots[i]; return s && Math.hypot(s.x - this.me.x, s.z - this.me.z) < r; }

  banner(big, small, dur) {
    this.bannerEl.innerHTML = big + (small ? `<small>${small}</small>` : '');
    this.bannerEl.classList.add('show');
    this.bannerT = dur;
  }

  feed(txt) {
    const d = document.createElement('div'); d.textContent = txt;
    this.feedEl.appendChild(d);
    while (this.feedEl.children.length > 4) this.feedEl.firstChild.remove();
    setTimeout(() => d.remove(), 4000);
  }

  burst(x, z, color) {
    const n = 14, g = new THREE.BufferGeometry(), p = new Float32Array(n * 3), v = [];
    for (let i = 0; i < n; i++) { p.set([x, 1.1, z], i * 3); const a = Math.random() * 6.28, s = 2 + Math.random() * 3; v.push([Math.cos(a) * s, 2 + Math.random() * 3, Math.sin(a) * s]); }
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    const pts = new THREE.Points(g, new THREE.PointsMaterial({ color, size: 0.22, transparent: true, depthWrite: false }));
    this.scene.add(pts);
    this.fx.push({ pts, v, t: 0 });
  }

  // ------------------------------------------------------------------ per frame
  frame(dt) {
    this.t += dt;
    const me = this.ents.get(this.myId);
    const s = this.snap;
    const myF = me ? me.f : 0;
    const iAmChic = !!(myF & F.CHIC);
    const playing = this.phase === PHASE.PLAY || this.phase === PHASE.CALL;
    // actions
    for (const a of this.input.take()) this.action(a, myF);
    // my own movement (instant)
    const M = this.me;
    const mv = this.input.move();
    const canMove = playing && !(myF & (F.FROZEN | F.HIDDEN));
    const yaw = this.input.yaw;
    let dx = 0, dz = 0;
    if (canMove && mv.mag > 0.05) {
      // camera-relative: forward is where the camera looks
      const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
      const rx = Math.cos(yaw), rz = -Math.sin(yaw);
      dx = fx * mv.z + rx * mv.x; dz = fz * mv.z + rz * mv.x;
    }
    const moving = canMove && (mv.mag > 0.05 || M.dashT > 0);
    M.dashT = Math.max(0, M.dashT - dt); M.dashCd = Math.max(0, M.dashCd - dt);
    const spr = stepStamina(M, this.input.sprint(), canMove && mv.mag > 0.05, dt);
    let vx = 0, vz = 0;
    if (canMove) {
      if (M.dashT > 0) {
        const L = Math.hypot(dx, dz);
        const ddx = L > 0.1 ? dx / L : Math.sin(M.ry), ddz = L > 0.1 ? dz / L : Math.cos(M.ry);
        vx = ddx * C.DASH_SPEED; vz = ddz * C.DASH_SPEED;
      } else if (mv.mag > 0.05) {
        const L = Math.hypot(dx, dz) || 1;
        const sp = maxSpeed(iAmChic, spr, false) * (spr ? 1 : Math.max(0.35, mv.mag));
        vx = (dx / L) * sp; vz = (dz / L) * sp;
      }
      const q = collide({ x: M.x + vx * dt, z: M.z + vz * dt }, this.map);
      M.vx = (q.x - M.x) / Math.max(dt, 1e-4); M.vz = (q.z - M.z) / Math.max(dt, 1e-4);
      M.x = q.x; M.z = q.z;
      if (Math.hypot(vx, vz) > 0.3) M.ry = lerpA(M.ry, Math.atan2(vx, vz), Math.min(1, dt * 14));
    } else { M.vx = M.vz = 0; }
    M.sp = Math.hypot(M.vx, M.vz);
    // gentle camera follow while running forwards (unless the player is turning it by hand)
    if (this.input.look || this.input.drag) this.lastLook = this.t;
    if (moving && this.t - this.lastLook > 1.2 && mv.z > 0.3) this.input.yaw = lerpA(this.input.yaw, M.ry + Math.PI, Math.min(1, dt * 0.9 * mv.mag));
    // tell the room where I am (20 times a second)
    this.sendT -= dt;
    if (this.sendT <= 0 && playing) {
      this.sendT = C.TICK;
      this.conn.send({ t: 'mv', x: +M.x.toFixed(3), z: +M.z.toFixed(3), ry: +M.ry.toFixed(3), spr });
    }

    // everyone else: drawn slightly in the past, between snapshots
    const rt = performance.now() / 1000 - INTERP;
    const chic = this.chicId();
    const occupied = this.spots.map(() => false);
    for (const e of this.ents.values()) {
      if (e.id === this.myId) {
        if (myF & F.HIDDEN || !playing) {
          const b = e.buf[e.buf.length - 1];
          if (b && (myF & F.HIDDEN)) { e.x = b.x; e.z = b.z; }
        }
        if (!(myF & F.HIDDEN)) { e.x = M.x; e.z = M.z; e.ry = M.ry; e.sp = M.dashT > 0 ? 7 : M.sp; }
        e.sprint = spr;
      } else if (e.buf.length) {
        let a = e.buf[0], b = e.buf[e.buf.length - 1];
        for (let i = 0; i < e.buf.length - 1; i++) if (e.buf[i].t <= rt && e.buf[i + 1].t >= rt) { a = e.buf[i]; b = e.buf[i + 1]; break; }
        const k = b.t > a.t ? Math.max(0, Math.min(1, (rt - a.t) / (b.t - a.t))) : 1;
        if (rt > b.t) { e.x = b.x; e.z = b.z; e.ry = b.ry; e.sp = b.sp; }
        else { e.x = a.x + (b.x - a.x) * k; e.z = a.z + (b.z - a.z) * k; e.ry = lerpA(a.ry, b.ry, k); e.sp = a.sp + (b.sp - a.sp) * k; }
        e.sprint = !!(e.f & F.SPRINT);
      }
      if (e.f & F.HIDDEN && e.spot >= 0) occupied[e.spot] = true;
      const kid = e.kid;
      kid.group.position.set(e.x, 0, e.z);
      kid.group.rotation.y = e.ry;
      const hidden = !!(e.f & F.HIDDEN);
      kid.group.visible = !hidden;
      const isC = !!(e.f & F.CHIC);
      const ended = this.phase === PHASE.END;
      const rank = ended ? this.rankOf(e.id) : 9;
      kid.update(dt, { speed: playing ? e.sp : 0, sprint: e.sprint, glow: isC ? 1 : 0, t: this.t, dance: ended && rank < 3, talk: ended && rank >= 3 });
      // labels
      let mode = e.id === this.myId ? 'me' : 'other', extra = '';
      if (isC) { mode = 'chic'; extra = e.f & F.FROZEN && this.phase !== PHASE.COUNT ? 'COUNTING…' : this.phase === PHASE.CALL ? 'TOUCH ME!' : 'CHICLET'; }
      else if (e.f & F.TOUCHED) mode = 'done';
      drawLabel(e.label, e.id === this.myId ? 'You' : e.name, mode, extra);
      // no name tag right at the camera (it would fill the screen)
      const camD = Math.hypot(e.x - this.camera.position.x, e.z - this.camera.position.z);
      e.label.visible = !hidden && (e.id !== this.myId || isC) && camD > 3;
    }
    this.world.update(this.t, occupied);
    // the Chiclet's ground ring
    const ce = this.ents.get(chic);
    this.ring.visible = !!ce && !(ce.f & F.HIDDEN);
    if (ce) { this.ring.position.x = ce.x; this.ring.position.z = ce.z; const k = 1 + Math.sin(this.t * 6) * 0.08; this.ring.scale.set(k, k, k); }
    // particles
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const f = this.fx[i]; f.t += dt;
      const p = f.pts.geometry.attributes.position;
      for (let j = 0; j < f.v.length; j++) { f.v[j][1] -= 9 * dt; p.setXYZ(j, p.getX(j) + f.v[j][0] * dt, Math.max(0.05, p.getY(j) + f.v[j][1] * dt), p.getZ(j) + f.v[j][2] * dt); }
      p.needsUpdate = true; f.pts.material.opacity = Math.max(0, 1 - f.t / 0.9);
      if (f.t > 0.9) { this.scene.remove(f.pts); f.pts.geometry.dispose(); f.pts.material.dispose(); this.fx.splice(i, 1); }
    }
    this.updateCamera(dt, me, myF);
    this.updateHud(dt, me, myF, chic);
  }

  rankOf(id) {
    const list = [...this.ents.keys()].map((k) => ({ k, s: this.liveScore(k) })).sort((a, b) => b.s - a.s);
    return list.findIndex((x) => x.k === id);
  }
  liveScore(id) { const s = this.scores.get(id); return s ? finalScore(s.pts, s.ct) : 0; }

  action(a, myF) {
    const playing = this.phase === PHASE.PLAY || this.phase === PHASE.CALL;
    if (!playing) return;
    if (a === 'dash') {
      if (!(myF & F.CHIC) || myF & F.FROZEN || this.me.dashCd > 0) return;
      this.me.dashT = C.DASH_TIME; this.me.dashCd = C.DASH_CD;
      const e = this.ents.get(this.myId); if (e) e.kid.play('jab', true, 1.8);
    } else if (a === 'call') {
      if (!(myF & F.CHIC) || !(this.snap && this.snap.ca)) return;
    } else if (a === 'hide') {
      if (myF & F.CHIC) return;
    }
    this.conn.send({ t: 'act', a });
  }

  updateCamera(dt, me, myF) {
    const cam = this.camera;
    let tx = this.me.x, tz = this.me.z, ty = 1.25;
    if (myF & F.HIDDEN && me) { tx = me.x; tz = me.z; ty = 1.6; }
    const yaw = this.input.yaw, pitch = this.input.pitch;
    const dist = myF & F.HIDDEN ? 6.5 : 5.4;
    const want = new THREE.Vector3(tx + Math.sin(yaw) * Math.cos(pitch) * dist, ty + Math.sin(pitch) * dist + 0.3, tz + Math.cos(yaw) * Math.cos(pitch) * dist);
    if (this.phase === PHASE.END) { // a slow circle round the field to end the match
      const a = this.t * 0.15;
      want.set(Math.sin(a) * 18, 12, Math.cos(a) * 15); tx = 0; tz = 0; ty = 0;
    }
    if (!this.camPos) this.camPos = want.clone();
    this.camPos.lerp(want, Math.min(1, dt * 10));
    cam.position.copy(this.camPos);
    if (this.shake > 0) { this.shake = Math.max(0, this.shake - dt); const s = this.shake * 0.25; cam.position.x += (Math.random() - 0.5) * s; cam.position.y += (Math.random() - 0.5) * s; }
    cam.lookAt(tx, ty + 0.15, tz);
  }

  updateHud(dt, me, myF, chic) {
    const s = this.snap;
    if (!s) return;
    if (this.bannerT > 0) { this.bannerT -= dt; if (this.bannerT <= 0) this.bannerEl.classList.remove('show'); }
    const iAmChic = !!(myF & F.CHIC);
    const ce = this.ents.get(chic);
    $('clock').textContent = fmt(s.tl / 10);
    let sub = '', hot = false;
    if (this.phase === PHASE.COUNT) { sub = 'Starting in ' + Math.ceil(s.pt / 10); }
    else if (this.phase === PHASE.PLAY) {
      if (iAmChic) {
        if (myF & F.FROZEN) sub = 'Counting… get ready to catch!';
        else if (s.ca) { sub = 'You can call Chiclet now!'; hot = true; }
        else sub = 'Catch someone! Call button in ' + Math.max(0, Math.ceil(this.settings.callAfter - s.sc / 10)) + ' s';
      } else if (ce) sub = ce.f & F.FROZEN ? `${ce.name} is counting… RUN!` : `${ce.name} is the Chiclet`;
      if (myF & F.HIDDEN && me) sub = `Hiding: ${Math.max(0, Math.ceil(C.HIDE_MAX - me.hideT))} s left`;
    } else if (this.phase === PHASE.CALL) {
      hot = true;
      const left = [...this.ents.values()].filter((e) => !(e.f & F.CHIC) && !(e.f & F.TOUCHED)).length;
      if (iAmChic) sub = `Run! ${left} still to touch you · ${Math.ceil(s.cl / 10)} s`;
      else if (myF & F.TOUCHED) sub = `Safe! ${left} still to touch · ${Math.ceil(s.cl / 10)} s`;
      else sub = `Touch ${ce ? ce.name : 'the Chiclet'}! ${Math.ceil(s.cl / 10)} s`;
    }
    if (this.subEl.textContent !== sub) this.subEl.textContent = sub;
    this.subEl.classList.toggle('hot', hot);
    // buttons
    const ring = (el, f) => { el.querySelector('circle').style.strokeDashoffset = String(100.5 * (1 - Math.max(0, Math.min(1, f)))); };
    ring($('bsprint'), this.me.stam / C.STAM_MAX);
    $('bsprint').classList.toggle('on', this.input.sprint());
    const playing = this.phase === PHASE.PLAY || this.phase === PHASE.CALL;
    $('bdash').classList.toggle('hide', !(iAmChic && playing));
    ring($('bdash'), 1 - this.me.dashCd / C.DASH_CD);
    $('bcall').classList.toggle('hide', !(iAmChic && s.ca));
    let showHide = false, hideFrac = 1, hideTxt = 'HIDE';
    if (me && this.phase === PHASE.PLAY && !iAmChic) {
      if (myF & F.HIDDEN) { showHide = true; hideTxt = 'OUT'; hideFrac = 1 - me.hideT / C.HIDE_MAX; }
      else {
        const near = this.spots.some((sp, i) => Math.hypot(sp.x - this.me.x, sp.z - this.me.z) < sp.r + C.HIDE_R - 0.1 && ![...this.ents.values()].some((e) => e.f & F.HIDDEN && e.spot === i));
        if (near) { showHide = true; hideFrac = 1 - me.hideCd / C.HIDE_CD; }
      }
    }
    const bh = $('bhide');
    bh.classList.toggle('hide', !showHide);
    if (showHide) { ring(bh, hideFrac); const sp = bh.querySelector('span'); if (sp.textContent !== hideTxt) sp.textContent = hideTxt; }
    // arrow to whoever matters off screen (the Chiclet, or for the Chiclet the nearest kid)
    let target = null;
    if (playing) {
      if (!iAmChic) target = ce && !(ce.f & F.HIDDEN) ? ce : null;
      else {
        let bd = 1e9;
        for (const e of this.ents.values()) {
          if (e.id === this.myId || e.f & F.HIDDEN || (this.phase === PHASE.CALL)) continue;
          const d = Math.hypot(e.x - this.me.x, e.z - this.me.z);
          if (d < bd) { bd = d; target = e; }
        }
      }
    }
    this.arrow(target, iAmChic);
    this.board(chic);
    this.minimap(chic, myF);
  }

  arrow(e, iAmChic) {
    const el = $('arrow');
    if (!e) { el.style.display = 'none'; return; }
    const v = new THREE.Vector3(e.x, 1.2, e.z).project(this.camera);
    const W = view.w, H = view.h;
    const behind = v.z > 1;
    let x = v.x, y = v.y;
    if (behind) { x = -x; y = -y; }
    const on = !behind && Math.abs(x) < 0.92 && Math.abs(y) < 0.88;
    if (on) { el.style.display = 'none'; return; }
    const a = Math.atan2(y, x), k = 0.85 / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a)) * 1.05);
    const sx = (Math.cos(a) * k * 0.5 + 0.5) * W, sy = (-Math.sin(a) * k * 0.5 + 0.5) * H;
    el.style.display = 'block';
    el.style.left = sx + 'px'; el.style.top = sy + 'px';
    el.querySelector('i').style.transform = `rotate(${-a + Math.PI / 2}rad)`;
    el.querySelector('i').style.background = iAmChic ? '#ffd23f' : '#ff4b2b';
    const d = Math.round(Math.hypot(e.x - this.me.x, e.z - this.me.z));
    const label = (iAmChic ? e.name : (this.phase === PHASE.CALL ? 'TOUCH ' : 'CHICLET ')) + ' ' + d + 'm';
    const sp = el.querySelector('span'); if (sp.textContent !== label) sp.textContent = label;
  }

  board(chic) {
    this.boardT = (this.boardT || 0) - 1;
    if (this.boardT > 0) return;
    this.boardT = 10;
    const rows = [...this.ents.values()].map((e) => ({ e, s: this.liveScore(e.id) })).sort((a, b) => b.s - a.s);
    $('board').innerHTML = rows.map(({ e, s }, i) => `<div class="${e.id === this.myId ? 'me' : ''} ${e.id === chic ? 'chic' : ''}"><span>${i + 1}. ${e.id === this.myId ? 'You' : esc(e.name)}</span><b>${s}</b></div>`).join('');
  }

  minimap(chic, myF) {
    const cv = $('mini'), x = cv.getContext('2d');
    const W = cv.width, H = cv.height, m = this.M;
    const sx = (W - 8) / (m.W * 2), sz = (H - 8) / (m.D * 2);
    const P = (wx, wz) => [4 + (wx + m.W) * sx, 4 + (wz + m.D) * sz];
    x.clearRect(0, 0, W, H);
    x.fillStyle = m.night ? '#22382a' : '#6fa84a'; x.fillRect(4, 4, W - 8, H - 8);
    for (const o of m.obstacles) {
      if (o.t === 'lamp') continue;
      const [a, b] = P(o.x, o.z);
      x.fillStyle = o.t === 'hay' ? '#e2bf5f' : o.t === 'pond' ? '#3a8ab0' : o.t === 'fire' ? '#ff8a3a' : '#2c5a2c';
      x.beginPath();
      if (o.t === 'pond') x.ellipse(a, b, o.rx * sx, o.rz * sz, 0, 0, 7);
      else if (o.hw) x.rect(a - o.hw * sx, b - o.hd * sz, o.hw * 2 * sx, o.hd * 2 * sz);
      else x.arc(a, b, Math.max(1.5, o.r * sx), 0, 7);
      x.fill();
    }
    for (const e of this.ents.values()) {
      if (e.f & F.HIDDEN && e.id !== this.myId) continue;
      const [a, b] = P(e.x, e.z);
      x.beginPath(); x.arc(a, b, e.id === chic ? 4.5 : 3, 0, 7);
      x.fillStyle = e.id === chic ? '#ff3b1f' : e.id === this.myId ? '#ffd23f' : '#ffffff';
      x.fill();
      if (e.id === this.myId) { x.strokeStyle = '#000'; x.lineWidth = 1.5; x.stroke(); }
    }
    // which way the camera looks
    const [a, b] = P(this.me.x, this.me.z), yaw = this.input.yaw;
    x.strokeStyle = '#ffd23f'; x.lineWidth = 1.5; x.beginPath(); x.moveTo(a, b); x.lineTo(a - Math.sin(yaw) * 10, b - Math.cos(yaw) * 10); x.stroke();
  }

  dispose() {
    for (const e of this.ents.values()) { this.scene.remove(e.kid.group); e.kid.dispose(); e.label.material.map.dispose(); e.label.material.dispose(); }
    this.ents.clear();
    for (const f of this.fx) this.scene.remove(f.pts);
    this.scene.remove(this.ring);
    this.world.dispose();
    this.bannerEl.classList.remove('show');
    this.feedEl.innerHTML = '';
  }
}

export function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
