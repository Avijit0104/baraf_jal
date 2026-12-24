// One match on this phone: draws the room's snapshots, moves your own kid instantly (prediction), runs the
// camera, the effects and the HUD. Talks to the room only through conn.send().
import * as THREE from '../vendor/three.module.min.js';
import { C, PHASE, F, MAPS, collide, stepStamina, maxSpeed } from './shared/config.js';
import { CAST } from './shared/cast.js';
import { Kid } from './kids.js';
import { World } from './world.js';
import { Fx } from './fx.js';
import { sfx, buzz } from './audio.js';
import { view } from './orient.js';
import { RoomClock, pushSample, sampleAt } from './shared/smooth.js';

const $ = (id) => document.getElementById(id);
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
function drawLabel(s, name, mode, extra, n, prog = 0) {
  const key = name + '|' + mode + '|' + extra + '|' + n + '|' + prog;
  if (s.userData.key === key) return;
  s.userData.key = key;
  const { c, t } = s.userData, x = c.getContext('2d');
  x.clearRect(0, 0, 256, 96);
  x.textAlign = 'center'; x.textBaseline = 'middle';
  if (mode === 'hunt' || mode === 'ice' || mode === 'out' || mode === 'safe') {
    x.fillStyle = mode === 'hunt' ? '#e63946' : mode === 'ice' ? '#2f7fb8' : mode === 'safe' ? '#2a9d8f' : '#555b66'; roundRect(x, 38, 4, 180, 38, 14); x.fill();
    if (prog > 0) { // a friend is melting them: the pill fills up
      x.save(); roundRect(x, 38, 4, 180, 38, 14); x.clip();
      x.fillStyle = '#7fe0a0'; x.fillRect(38, 4, 180 * prog / 10, 38); x.restore();
    }
    x.fillStyle = '#fff'; x.font = 'bold 26px Trebuchet MS, sans-serif'; x.fillText(mode === 'safe' ? '🛡 ' + extra : extra, 128, 24);
  }
  x.font = 'bold 28px Trebuchet MS, sans-serif';
  x.lineWidth = 6; x.strokeStyle = '#000a';
  const col = mode === 'me' ? '#ffd23f' : mode === 'hunt' ? '#ffb4a8' : mode === 'ice' ? '#bfe8ff' : mode === 'out' ? '#b8bcc6' : '#ffffff';
  x.strokeText(name, 128, 66); x.fillStyle = col; x.fillText(name, 128, 66);
  // freezes this round: three little ice dots under the name
  if (mode !== 'hunt') for (let i = 0; i < C.OUT_AT; i++) {
    x.beginPath(); x.arc(128 + (i - 1) * 20, 89, 6, 0, 7);
    x.fillStyle = i < n ? '#7fd3ff' : '#ffffff33'; x.fill();
    x.lineWidth = 2; x.strokeStyle = '#000a'; x.stroke();
  }
  t.needsUpdate = true;
}
function roundRect(x, a, b, w, h, r) { x.beginPath(); x.moveTo(a + r, b); x.arcTo(a + w, b, a + w, b + h, r); x.arcTo(a + w, b + h, a, b + h, r); x.arcTo(a, b + h, a, b, r); x.arcTo(a, b, a + w, b, r); x.closePath(); }

// the ice block round a frozen kid: one shared crystal shape and material
let iceGeo = null, iceMat = null;
function iceBlock() {
  if (!iceGeo) {
    iceGeo = new THREE.IcosahedronGeometry(1, 1);
    const p = iceGeo.attributes.position;
    for (let i = 0; i < p.count; i++) { const k = 1 + Math.sin(p.getX(i) * 9.1 + p.getY(i) * 5.3) * 0.06; p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k); }
    iceGeo.computeVertexNormals();
    iceMat = new THREE.MeshStandardMaterial({ color: 0xcdeeff, emissive: 0x3a86c8, emissiveIntensity: 0.35, roughness: 0.12, metalness: 0.05,
      transparent: true, opacity: 0.42, flatShading: true, depthWrite: false });
  }
  const m = new THREE.Mesh(iceGeo, iceMat);
  m.renderOrder = 3;
  return m;
}

export class Game {
  constructor({ renderer, scene, camera, input, conn, myId, start, quality, onEnd }) {
    Object.assign(this, { renderer, scene, camera, input, conn, myId, onEnd, quality });
    this.settings = start.s;
    this.map = this.settings.map;
    this.M = MAPS[this.map];
    this.world = new World(scene, this.map, { frost: true }); // Baraf Jal's own winter look
    this.ents = new Map();
    this.phase = PHASE.COUNT;
    this.snap = null;
    this.clock = new RoomClock(); // the room's clock, for drawing others smoothly (js/shared/smooth.js)
    this.at = { x: 0, z: 0, ry: 0, sp: 0 };
    this.t = 0;
    this.scores = new Map();
    for (const p of start.players) this.addEnt(p);
    // red ring on the ground under the hunter
    const rg = new THREE.RingGeometry(0.7, 0.95, 40);
    this.ring = new THREE.Mesh(rg, new THREE.MeshBasicMaterial({ color: 0xff3b1f, transparent: true, opacity: 0.8, depthWrite: false }));
    this.ring.rotation.x = -Math.PI / 2; this.ring.position.y = 0.04; this.ring.renderOrder = 2;
    scene.add(this.ring);
    this.fx = []; // particles
    this.efx = new Fx(scene, quality); // snow dust, ice shards, splashes, rings
    this.dustCol = this.M.night ? 0x9aa8c0 : 0xe8f0f6;
    this.fovKick = 0; this.meSprint = false;
    this.bufSize = new THREE.Vector2();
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
    const ice = iceBlock();
    ice.scale.set(0.62, kid.height * 0.56, 0.62); ice.position.y = kid.height * 0.5; ice.visible = false;
    kid.group.add(ice);
    this.ents.set(p.id, { id: p.id, name: p.name, char: p.char, kid, label, ice, iceK: 0, buf: [], x: 0, z: 0, ry: 0, sp: 0, f: 0, stam: 100, n: 0, iceT: 0, countT: 0, rescueT: 0, ghost: false, seen: false });
  }

  setOutline(on) { for (const e of this.ents.values()) if (e.kid.outline) { e.kid.outlineOn = on; e.kid.outline.visible = on && !e.ghost; } }

  // ------------------------------------------------------------------ messages
  onMessage(m) {
    if (m.t === 's') this.onSnap(m);
    else if (m.t === 'tp') { this.me.x = m.x; this.me.z = m.z; if (isFinite(m.ry)) this.me.ry = m.ry; this.me.dashT = 0; if (m.r) this.input.yaw = this.me.ry + Math.PI; } // r: a new round (face the middle)
    else if (m.t === 'start') { for (const p of m.players) this.addEnt(p); }
  }

  onSnap(m) {
    const local = performance.now() / 1000;
    const stamped = typeof m.ts === 'number';
    if (stamped) this.clock.sample(m.ts / 1000, local);
    const rnow = this.clock.now(local);
    let late = 0;
    const prevPhase = this.phase;
    this.phase = m.ph;
    this.snap = m;
    for (const a of m.p) {
      const [id, x, z, ry, sp, f, stam, dcd, n, it, ct, rt, age] = a;
      const e = this.ents.get(id);
      if (!e) continue;
      e.f = f; e.stam = stam; e.dashCd = dcd / 10; e.n = n; e.iceT = it / 10; e.countT = ct / 10; e.rescueT = rt / 10;
      // filed under the moment it was really true (room clock), not when it got here
      const st = stamped ? (m.ts - (age || 0)) / 1000 : rnow;
      if (pushSample(e.buf, { t: st, x: x / 100, z: z / 100, ry: ry / 100, sp: sp / 10 }) && id !== this.myId) late = Math.max(late, rnow - st);
      if (!e.seen) { e.seen = true; e.x = x / 100; e.z = z / 100; e.ry = ry / 100; if (id === this.myId) { this.me.x = e.x; this.me.z = e.z; this.me.ry = e.ry; this.input.yaw = e.ry + Math.PI; } }
    }
    if (late > 0) this.clock.late(late);
    this.boost = (m.hb || 1000) / 1000;
    if (m.s) for (const [id, pts, frozen, freezes, thaws] of m.s) this.scores.set(id, { pts, frozen, freezes, thaws });
    if (m.ev) for (const ev of m.ev) this.onEvent(ev);
    if (prevPhase === PHASE.COUNT && m.ph === PHASE.PLAY) { this.banner('GO!', '', 0.9); sfx.go(); }
    if (m.ph === PHASE.COUNT) {
      const s = Math.ceil(m.pt / 10);
      if (s !== this.lastCount && s > 0) {
        this.lastCount = s; sfx.tick();
        const h = this.ents.get(this.hunterId());
        this.banner(String(s), (h && h.id === this.myId ? 'You are the hunter' : (h ? h.name + ' is the hunter' : '')) + ` · Round ${m.rd} of ${m.of}`, 1.05);
      }
    } else this.lastCount = 0;
    // the last 10 seconds of a round tick, so the end feels close
    if (m.ph === PHASE.PLAY) {
      const left = Math.ceil(m.rl / 10);
      if (left <= 10 && left > 0 && left !== this.lastTick) { this.lastTick = left; sfx.tick(); }
    }
  }

  name(id) { const e = this.ents.get(id); return e ? (id === this.myId ? 'You' : e.name) : '?'; }
  hunterId() { for (const e of this.ents.values()) if (e.f & F.HUNT) return e.id; return 0; }

  onEvent(ev) {
    const me = this.myId;
    switch (ev.e) {
      case 'round':
        this.feed(`Round ${ev.n} of ${ev.of}: ${ev.id === me ? 'you are' : this.name(ev.id) + ' is'} the hunter`);
        sfx.round();
        break;
      case 'freeze': {
        const A = this.ents.get(ev.a), B = this.ents.get(ev.b);
        if (A) A.kid.play('jab', true, 1.6);
        if (B) { this.efx.ice(B.x, B.z); if (ev.out) this.efx.puff(B.x, B.z, 0xb8bcc6, 1.2); }
        const left = C.OUT_AT - ev.n;
        if (ev.b === me) {
          if (ev.out) { this.banner('OUT!', 'Frozen ' + C.OUT_AT + ' times · watch as a ghost till the round ends', 2.6); sfx.out(); }
          else { this.banner('Baraf! Frozen!', `Wait for a friend to stand by you · ${left} more and you're out`, 2.2); sfx.freeze(true); }
          buzz([60, 40, 120]); this.shake = 0.4;
        } else if (ev.a === me) { this.banner('Baraf! ' + this.name(ev.b) + (ev.out ? ' is OUT' : ' frozen'), '+' + C.PTS_FREEZE + (ev.n === C.OUT_AT - 1 ? ' · one more and they\'re out!' : ''), 1.6); sfx.freeze(true); buzz(50); }
        else { this.feed(ev.out ? `${this.name(ev.b)} is OUT` : `${this.name(ev.a)} froze ${this.name(ev.b)} (${ev.n}/${C.OUT_AT})`); if (this.near(ev.b, 16)) sfx.freeze(false); }
        break;
      }
      case 'thaw': {
        const B = this.ents.get(ev.b), A = this.ents.get(ev.a);
        if (A) A.kid.play('wave', true, 1.6);
        if (B) this.efx.splash(B.x, B.z);
        if (ev.b === me) { this.banner(ev.melt ? 'The ice melted!' : 'Jal! You\'re free', (ev.melt ? '' : this.name(ev.a) + ' melted you · ') + 'shield for ' + C.SHIELD + ' s', 1.6); sfx.thaw(); buzz(40); }
        else if (ev.a === me) { this.banner('Jal! ' + this.name(ev.b) + ' is free', '+' + C.PTS_RESCUE, 1.4); sfx.thaw(); }
        else { if (!ev.melt) this.feed(`${this.name(ev.a)} melted ${this.name(ev.b)}`); if (this.near(ev.b, 14)) sfx.thaw(); }
        break;
      }
      case 'roundEnd': {
        const big = ev.why === 'time' ? 'Runners win round ' + ev.n + '!' : (ev.from === me ? 'You' : this.name(ev.from)) + ' froze everyone!';
        let small = ev.why === 'time' ? (ev.standing.includes(me) ? 'You lasted! +' + C.PTS_LAST : 'Still standing: ' + ev.standing.length) : 'Hunter +' + C.PTS_SWEEP;
        if (!ev.last) small += ` · Next hunter: ${ev.to === me ? 'YOU' : this.name(ev.to)}`;
        this.banner(big, small, C.ROUND_BREAK - 0.2);
        if (ev.why === 'time') { for (const id of ev.standing) { const E = this.ents.get(id); if (E) E.kid.play('wave', true, 1); } }
        else { const H = this.ents.get(ev.from); if (H) H.kid.play('shout', true, 1.2); }
        if (ev.to === me && !ev.last) { buzz([80, 50, 160]); this.shake = 0.4; }
        sfx.end();
        break;
      }
      case 'go': break;
      case 'dash': if (this.near(ev.id, 15)) sfx.dash(); break;
      case 'end': sfx.end(); break;
    }
  }

  near(id, r) { const e = this.ents.get(id); return e && Math.hypot(e.x - this.me.x, e.z - this.me.z) < r; }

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

  // A touch you see on your screen counts: the other kids are drawn a little in the past, so the hunter's phone
  // tells the room at once and the room checks it against where they really were (Room.claim). Sent again every
  // 0.15 s while you stay touching, so a touch the rules stopped for a moment (the breath after a freeze) still
  // freezes once allowed.
  claimTouches(myF) {
    if (this.phase !== PHASE.PLAY || !(myF & F.HUNT) || myF & F.STILL) return;
    const M = this.me;
    for (const e of this.ents.values()) {
      if (e.id === this.myId || !e.buf.length || e.f & (F.HUNT | F.ICE | F.SAFE | F.OUT)) continue;
      if (Math.hypot(e.x - M.x, e.z - M.z) >= C.TAG_R || this.t < (e.claimT || 0)) continue;
      e.claimT = this.t + 0.15;
      this.conn.send({ t: 'tag', id: e.id, x: +M.x.toFixed(3), z: +M.z.toFixed(3) });
    }
  }

  // ------------------------------------------------------------------ per frame
  frame(dt) {
    this.t += dt;
    const me = this.ents.get(this.myId);
    const s = this.snap;
    const myF = me ? me.f : 0;
    const iAmHunter = !!(myF & F.HUNT);
    const playing = this.phase === PHASE.PLAY;
    // actions
    for (const a of this.input.take()) this.action(a, myF);
    // my own movement (instant)
    const M = this.me;
    const mv = this.input.move();
    const canMove = playing && !(myF & (F.STILL | F.ICE));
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
        const sp = maxSpeed(iAmHunter, spr, false, this.boost || 1) * (spr ? 1 : Math.max(0.35, mv.mag));
        vx = (dx / L) * sp; vz = (dz / L) * sp;
      }
      const q = collide({ x: M.x + vx * dt, z: M.z + vz * dt }, this.map);
      M.vx = (q.x - M.x) / Math.max(dt, 1e-4); M.vz = (q.z - M.z) / Math.max(dt, 1e-4);
      M.x = q.x; M.z = q.z;
      if (Math.hypot(vx, vz) > 0.3) M.ry = lerpA(M.ry, Math.atan2(vx, vz), Math.min(1, dt * 14));
    } else { M.vx = M.vz = 0; }
    M.sp = Math.hypot(M.vx, M.vz);
    this.meSprint = spr && M.sp > 3;
    // gentle camera follow while running forwards (unless the player is turning it by hand)
    if (this.input.look || this.input.drag) this.lastLook = this.t;
    if (moving && this.t - this.lastLook > 1.2 && mv.z > 0.3) this.input.yaw = lerpA(this.input.yaw, M.ry + Math.PI, Math.min(1, dt * 0.9 * mv.mag));
    // tell the room where I am (20 times a second)
    // (a steady 20 a second on any frame rate; c: this phone's clock, so the room knows when each move was true)
    this.sendT -= dt;
    if (this.sendT <= 0 && playing) {
      this.sendT = Math.max(0, this.sendT + C.TICK);
      this.conn.send({ t: 'mv', x: +M.x.toFixed(3), z: +M.z.toFixed(3), ry: +M.ry.toFixed(3), spr, c: Math.round(performance.now()) });
    }

    // everyone else: drawn a short moment in the past, between two real positions (js/shared/smooth.js)
    const rt = this.clock.now(performance.now() / 1000) - this.clock.delay();
    const hunter = this.hunterId();
    const ended = this.phase === PHASE.END;
    for (const e of this.ents.values()) {
      if (e.id === this.myId) {
        e.x = M.x; e.z = M.z; e.ry = M.ry; e.sp = M.dashT > 0 ? 7 : M.sp;
        e.sprint = spr;
      } else if (e.buf.length) {
        const P = this.at;
        sampleAt(e.buf, rt, P);
        e.x = P.x; e.z = P.z; e.ry = P.ry; e.sp = P.sp;
        e.sprint = !!(e.f & F.SPRINT);
      }
      const kid = e.kid;
      kid.group.position.set(e.x, 0, e.z);
      kid.group.rotation.y = e.ry;
      const isH = !!(e.f & F.HUNT), iced = !!(e.f & F.ICE), out = !!(e.f & F.OUT);
      if (out !== e.ghost) { e.ghost = out; kid.setGhost(out); }
      const rank = ended ? this.rankOf(e.id) : 9;
      // sprinting kids kick up powdery snow (only near the camera, fewer on low graphics)
      if (playing && e.sprint && e.sp > 3.5 && !iced && !out) {
        e.dustT = (e.dustT || 0) - dt;
        if (e.dustT <= 0 && Math.hypot(e.x - this.camera.position.x, e.z - this.camera.position.z) < 22) { e.dustT = this.efx.lite ? 0.16 : 0.08; this.efx.dust(e.x, e.z, e.ry, this.dustCol); }
      }
      kid.update(dt, { speed: playing ? e.sp : 0, sprint: e.sprint, glow: isH ? 1 : 0, ice: iced ? 1 : 0, t: this.t, dance: ended && rank < 3, talk: ended && rank >= 3 });
      // the ice block pops in, and shrinks away when melted
      e.iceK += ((iced ? 1 : 0) - e.iceK) * Math.min(1, dt * (iced ? 14 : 6));
      e.ice.visible = e.iceK > 0.02;
      if (e.ice.visible) { const k = e.iceK * (1 + (iced ? Math.max(0, 0.15 - e.iceT) : 0)); e.ice.scale.set(0.62 * k, kid.height * 0.56 * k, 0.62 * k); e.ice.rotation.y = -e.ry; }
      // labels
      let mode = e.id === this.myId ? 'me' : 'other', extra = '';
      let prog = 0;
      if (isH) { mode = 'hunt'; extra = e.f & F.STILL && this.phase === PHASE.PLAY ? 'COUNTING ' + Math.ceil(e.countT) : 'HUNTER'; }
      else if (out) { mode = 'out'; extra = 'OUT'; }
      else if (e.f & F.SAFE && this.phase === PHASE.PLAY) { mode = 'safe'; extra = 'SHIELD'; } // just melted: can't be frozen yet
      else if (iced) { mode = 'ice'; prog = Math.round(Math.min(1, e.rescueT / C.RESCUE_TIME) * 10); extra = prog > 0 ? 'MELTING…' : 'FROZEN ' + Math.max(0, Math.ceil(C.MELT - e.iceT)); }
      drawLabel(e.label, e.id === this.myId ? 'You' : e.name, mode, extra, e.n, prog);
      // no name tag right at the camera (it would fill the screen)
      const camD = Math.hypot(e.x - this.camera.position.x, e.z - this.camera.position.z);
      e.label.visible = (e.id !== this.myId || isH || iced || out) && camD > 3;
    }
    this.world.update(this.t, [], this.camera.position);
    this.claimTouches(myF);
    this.efx.update(dt);
    // the hunter's ground ring
    const ce = this.ents.get(hunter);
    this.ring.visible = !!ce && !ended;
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
    this.updateHud(dt, me, myF, hunter);
  }

  rankOf(id) {
    const list = [...this.ents.keys()].map((k) => ({ k, s: this.liveScore(k) })).sort((a, b) => b.s - a.s);
    return list.findIndex((x) => x.k === id);
  }
  liveScore(id) { const s = this.scores.get(id); return s ? s.pts : 0; }

  action(a, myF) {
    if (this.phase !== PHASE.PLAY) return;
    if (a === 'dash') {
      if (!(myF & F.HUNT) || myF & F.STILL || this.me.dashCd > 0) return;
      this.me.dashT = C.DASH_TIME; this.me.dashCd = C.DASH_CD;
      const e = this.ents.get(this.myId); if (e) e.kid.play('jab', true, 1.8);
      this.conn.send({ t: 'act', a });
    }
  }

  updateCamera(dt, me, myF) {
    const cam = this.camera;
    let tx = this.me.x, tz = this.me.z, ty = 1.15;
    const yaw = this.input.yaw, pitch = this.input.pitch;
    const dist = myF & F.ICE ? 5.8 : 4.4; // close enough to see faces and clothes; frozen: pull back to watch for rescuers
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
    // the view widens a little while you sprint, so running feels fast
    this.fovKick += ((this.meSprint && this.phase !== PHASE.END ? 1 : 0) - this.fovKick) * Math.min(1, dt * 4);
    const fov = (view.w / view.h < 1 ? 75 : 60) + this.fovKick * 6;
    if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }
    this.efx.setScreen(this.renderer.getDrawingBufferSize(this.bufSize).y, cam.fov);
  }

  updateHud(dt, me, myF, hunter) {
    const s = this.snap;
    if (!s) return;
    if (this.bannerT > 0) { this.bannerT -= dt; if (this.bannerT <= 0) this.bannerEl.classList.remove('show'); }
    // frost creeps in round the edges of the screen while you are frozen
    const iced = !!(myF & F.ICE) && this.phase === PHASE.PLAY;
    if (iced !== this.frostOn) { this.frostOn = iced; $('frostv').classList.toggle('on', iced); }
    const iAmHunter = !!(myF & F.HUNT);
    const ce = this.ents.get(hunter);
    const roundLeft = Math.ceil(s.rl / 10);
    $('clock').textContent = fmt(s.rl / 10);
    $('clock').classList.toggle('late', this.phase === PHASE.PLAY && roundLeft <= 20);
    $('rnd').textContent = `Round ${s.rd}/${s.of}`;
    let sub = '', hot = false;
    if (this.phase === PHASE.COUNT) sub = iAmHunter ? 'You are the hunter! Count, then freeze them all' : `Get ready to run!`;
    else if (this.phase === PHASE.BREAK) sub = s.rd >= s.of ? 'Last round over!' : 'Next round in ' + Math.ceil(s.pt / 10);
    else if (this.phase === PHASE.PLAY) {
      const boost = Math.round(((this.boost || 1) - 1) * 100);
      if (iAmHunter) {
        if (myF & F.STILL) sub = `Counting… ${Math.ceil(me ? me.countT : 0)} · then freeze everyone!`;
        else { sub = `Freeze everyone at once! You're ${boost}% faster now`; hot = roundLeft <= 20; }
      } else if (myF & F.OUT) sub = 'You\'re out · a ghost until the round ends';
      else if (myF & F.ICE) { sub = me && me.rescueT > 0 ? 'Melting… keep them next to you!' : `Frozen! A friend must stand by you · melts in ${Math.max(0, Math.ceil(C.MELT - (me ? me.iceT : 0)))} s`; hot = true; }
      else if (ce) {
        sub = ce.f & F.STILL ? `${ce.name} is counting ${Math.ceil(ce.countT)}… RUN!` : `Last till the clock runs out! Hunter +${boost}% speed`;
        if (myF & F.SAFE) sub = 'Shield on: you can\'t be frozen for a moment';
        hot = !(ce.f & F.STILL) && roundLeft <= 20;
      }
    }
    if (this.subEl.textContent !== sub) this.subEl.textContent = sub;
    this.subEl.classList.toggle('hot', hot);
    // my freezes this round
    const mine = $('mine');
    const showMine = me && !iAmHunter && this.phase !== PHASE.END && !(myF & F.OUT);
    mine.classList.toggle('hide', !showMine);
    if (showMine) {
      const key = String(me.n);
      if (mine.dataset.k !== key) { mine.dataset.k = key; mine.innerHTML = Array.from({ length: C.OUT_AT }, (_, i) => `<i class="${i < me.n ? 'on' : ''}">❄</i>`).join('') + `<span>${me.n}/${C.OUT_AT} frozen</span>`; }
    }
    // buttons
    const ring = (el, f) => { el.querySelector('circle').style.strokeDashoffset = String(100.5 * (1 - Math.max(0, Math.min(1, f)))); };
    ring($('bsprint'), this.me.stam / C.STAM_MAX);
    $('bsprint').classList.toggle('on', this.input.sprint());
    const playing = this.phase === PHASE.PLAY;
    $('bdash').classList.toggle('hide', !(C.DASH_ON && iAmHunter && playing));
    ring($('bdash'), 1 - this.me.dashCd / C.DASH_CD);
    // arrow to whoever matters off screen: the hunter for runners, the nearest kid to freeze for the hunter
    let target = null;
    if (playing) {
      if (!iAmHunter) target = myF & F.OUT ? null : ce || null;
      else {
        let bd = 1e9;
        for (const e of this.ents.values()) {
          if (e.id === this.myId || e.f & (F.ICE | F.SAFE | F.OUT)) continue;
          const d = Math.hypot(e.x - this.me.x, e.z - this.me.z);
          if (d < bd) { bd = d; target = e; }
        }
      }
    }
    this.arrow(target, iAmHunter);
    this.board(hunter);
    this.minimap(hunter, myF);
  }

  arrow(e, iAmHunter) {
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
    el.querySelector('i').style.background = iAmHunter ? '#ffd23f' : '#ff4b2b';
    const d = Math.round(Math.hypot(e.x - this.me.x, e.z - this.me.z));
    const label = (iAmHunter ? e.name : 'HUNTER') + ' ' + d + 'm';
    const sp = el.querySelector('span'); if (sp.textContent !== label) sp.textContent = label;
  }

  // Live scoreboard: the top 3 and you (if you're further down), as rows that slide when places change.
  // A gold/silver/bronze place badge, the kid's face (glowing red while they're the hunter, icy while frozen, faded when out), short name, big score.
  // When your score goes up, a green "+3" pops out of your row.
  board(hunter) {
    this.boardT = (this.boardT || 0) - 1;
    if (this.boardT > 0) return;
    this.boardT = 10;
    const rows = [...this.ents.values()].map((e) => ({ e, s: this.liveScore(e.id) })).sort((a, b) => b.s - a.s);
    const meI = rows.findIndex((r) => r.e.id === this.myId);
    const shown = rows.slice(0, 3).map((r, i) => [r, i]);
    if (meI >= 3) shown.push([rows[meI], meI]);
    const B = $('board'), els = this.rowEls || (this.rowEls = new Map()), keep = new Set();
    B.style.setProperty('--n', shown.length);
    shown.forEach(([{ e, s }, rank], slot) => {
      let el = els.get(e.id);
      if (!el) {
        el = document.createElement('div');
        el.innerHTML = `<em></em>${face(e.char)}<span></span><b></b>`;
        el.style.transform = `translateY(${slot * 100}%)`;
        B.appendChild(el); els.set(e.id, el);
      }
      keep.add(e.id);
      const me = e.id === this.myId;
      el.className = `brow${rank < 3 ? ' p' + (rank + 1) : ''}${me ? ' me' : ''}${e.id === hunter ? ' hot' : ''}${e.f & F.ICE ? ' ice' : ''}${e.f & F.OUT ? ' out' : ''}${el.bumpT > performance.now() ? ' bump' : ''}`;
      el.style.transform = `translateY(${slot * 100}%)`;
      const [em, sp, b] = [el.querySelector('em'), el.querySelector('span'), el.querySelector('b')];
      if (em.textContent !== String(rank + 1)) em.textContent = rank + 1;
      const name = me ? 'You' : e.name;
      if (sp.textContent !== name) sp.textContent = name;
      const old = b.textContent === '' ? null : +b.textContent;
      if (old !== s) {
        b.textContent = s;
        if (old !== null && s > old) {
          el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); el.bumpT = performance.now() + 500;
          if (me) { const p = document.createElement('i'); p.className = 'pop'; p.textContent = '+' + (s - old); el.appendChild(p); setTimeout(() => p.remove(), 1000); }
        }
      }
    });
    for (const [id, el] of els) if (!keep.has(id)) { el.remove(); els.delete(id); }
  }

  minimap(hunter, myF) {
    // drawn 15 times a second at double resolution (sharp, and cheap)
    this.miniT = (this.miniT || 0) + 1;
    if (this.miniT % 4) return;
    const cv = $('mini'), x = cv.getContext('2d');
    x.setTransform(2, 0, 0, 2, 0, 0);
    const W = cv.width / 2, H = cv.height / 2, m = this.M;
    const sx = (W - 8) / (m.W * 2), sz = (H - 8) / (m.D * 2);
    const P = (wx, wz) => [4 + (wx + m.W) * sx, 4 + (wz + m.D) * sz];
    x.clearRect(0, 0, W, H);
    x.fillStyle = m.night ? '#22382a' : '#6fa84a'; x.fillRect(4, 4, W - 8, H - 8);
    x.strokeStyle = m.night ? '#8a7f55' : '#d8c47a'; x.lineWidth = 1; x.strokeRect(4, 4, W - 8, H - 8); // the fence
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
      const [a, b] = P(e.x, e.z);
      const iced = e.f & F.ICE, out = e.f & F.OUT;
      x.beginPath(); x.arc(a, b, e.id === hunter ? 4.5 : iced ? 3.8 : 3, 0, 7);
      if (out) { x.strokeStyle = '#ffffff88'; x.lineWidth = 1.5; x.stroke(); continue; }
      x.fillStyle = e.id === hunter ? '#ff3b1f' : iced ? '#7fd3ff' : e.id === this.myId ? '#ffd23f' : '#ffffff';
      x.fill();
      if (iced) { x.strokeStyle = '#ffffff'; x.lineWidth = 1; x.stroke(); }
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
    this.efx.dispose();
    $('frostv').classList.remove('on');
    this.world.dispose();
    this.bannerEl.classList.remove('show');
    this.feedEl.innerHTML = '';
    $('board').innerHTML = ''; if (this.rowEls) this.rowEls.clear();
  }
}

// a tiny face for the scoreboard: the kid's skin, hair on top and their outfit colour round it
export function face(ci, cls = '') {
  const c = CAST[ci]; if (!c) return '';
  const p = c.pieces || {}, main = p.Frock || p.Kameez || p['girl.Kameez'] || p.Tee || [0x888888];
  const h = (n) => '#' + (n >>> 0).toString(16).padStart(6, '0');
  return `<i class="face${cls ? ' ' + cls : ''}" style="--sk:${h(c.skin)};--hr:${h((c.hairdo && c.hairdo.color) || 0x1f1714)};--ot:${h(main[0])}"></i>`;
}

export function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
