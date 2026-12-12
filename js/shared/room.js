// One Chiclet room: players, bots, rules and scoring. Transport-agnostic: the Node server, the Cloudflare
// Durable Object and solo play in the browser all create a Room and hand it a send(msg) function per person.
// Messages are plain objects; the transport turns them into JSON if it needs to.
import { C, PHASE, F, MAPS, collide, hideSpots, stepStamina, maxSpeed, cleanSettings, defaultSettings, finalScore } from './config.js';
import { CAST, BOT_NAMES } from './cast.js';
import { newBrain, think } from './bots.js';

const rand = (a, b) => a + Math.random() * (b - a);
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const now = () => Date.now();

export class Room {
  constructor(code, { onEmpty } = {}) {
    this.code = code;
    this.onEmpty = onEmpty;
    this.conns = new Map();      // connId -> { send, pid }
    this.players = [];
    this.nextId = 1;
    this.hostId = 0;
    this.settings = defaultSettings();
    this.phase = PHASE.LOBBY;
    this.events = [];
    this.timer = null;
    this.tickN = 0;
    this.results = null;
    this.created = now();
  }

  // ------------------------------------------------------------------ connections
  connect(connId, send) { this.conns.set(connId, { send, pid: 0 }); }

  disconnect(connId) {
    const c = this.conns.get(connId);
    this.conns.delete(connId);
    if (c && c.pid) {
      const p = this.byId(c.pid);
      if (p && !p.bot) {
        if (this.phase === PHASE.LOBBY || this.phase === PHASE.END) this.players = this.players.filter((q) => q !== p);
        else this.toBot(p); // the match goes on: a bot takes over their kid
      }
      if (this.hostId === c.pid) this.pickHost();
      this.sendLobby();
    }
    if (!this.humans().length && !this.conns.size) this.stop(true);
  }

  message(connId, m) {
    const c = this.conns.get(connId);
    if (!c || !m || typeof m !== 'object') return;
    if (m.t === 'hi') return this.hello(c, m);
    const p = c.pid && this.byId(c.pid);
    if (!p) return;
    switch (m.t) {
      case 'mv': return this.move(p, m);
      case 'act': return this.act(p, m.a);
      case 'char': if (this.phase === PHASE.LOBBY || this.phase === PHASE.END) { p.char = this.cleanChar(m.c); this.sendLobby(); } return;
      case 'set': if (p.id === this.hostId && this.phase === PHASE.LOBBY) { this.settings = cleanSettings({ ...this.settings, ...m.s }); this.sendLobby(); } return;
      case 'start': if (p.id === this.hostId && this.phase === PHASE.LOBBY) this.start(); return;
      case 'again': if (p.id === this.hostId && this.phase === PHASE.END) this.toLobby(); return;
      case 'ping': c.send({ t: 'pong', c: m.c }); return;
    }
  }

  hello(c, m) {
    const name = String(m.name || '').replace(/[<>]/g, '').trim().slice(0, 14) || 'Player';
    // the same tab coming back (refresh, a dropped connection): give it its old kid
    let p = m.cid && this.players.find((q) => q.cid === m.cid);
    if (p) {
      p.bot = false; p.name = name; p.ai = null;
      for (const [, o] of this.conns) if (o.pid === p.id && o !== c) o.pid = 0;
    } else if (this.phase === PHASE.LOBBY || this.phase === PHASE.END) {
      if (this.humans().length >= C.MAX_PLAYERS) return c.send({ t: 'full' });
      p = this.addPlayer(name, this.cleanChar(m.char), false, m.cid);
    } else {
      // mid-match: take over a bot's kid if there is one
      p = this.players.find((q) => q.bot);
      if (!p) return c.send({ t: 'full' });
      p.bot = false; p.ai = null; p.name = name; p.cid = m.cid;
    }
    c.pid = p.id;
    if (!this.hostId || !this.byId(this.hostId) || this.byId(this.hostId).bot) this.hostId = p.id;
    c.send({ t: 'welcome', id: p.id, code: this.code });
    this.sendLobby();
    if (this.phase !== PHASE.LOBBY) { c.send(this.startMsg()); c.send({ t: 'tp', x: p.x, z: p.z, ry: p.ry }); }
    if (this.phase === PHASE.END && this.results) c.send({ t: 'end', r: this.results });
    this.run();
  }

  cleanChar(ch) { return Number.isInteger(ch) && ch >= 0 && ch < CAST.length ? ch : (Math.random() * CAST.length) | 0; }
  byId(id) { return this.players.find((p) => p.id === id); }
  humans() { return this.players.filter((p) => !p.bot); }
  chicPlayer() { return this.players.find((p) => p.chic); }
  pickHost() { const h = this.humans()[0]; this.hostId = h ? h.id : 0; }

  addPlayer(name, char, bot, cid) {
    const p = { id: this.nextId++, name, char, bot, cid: cid || null, x: 0, z: 0, ry: 0, vx: 0, vz: 0, sp: 0,
      stam: C.STAM_MAX, stamT: 0, tired: false, spr: false, dashT: 0, dashCd: 0, chic: false, frozenT: 0,
      immuneT: 0, immuneFrom: 0, hidden: -1, hideT: 0, hideCd: 0, touched: false, pts: 0, chicTime: 0,
      catches: 0, caught: 0, firsts: 0, hides: 0, found: 0, lastMv: 0, ai: bot ? newBrain() : null };
    this.players.push(p);
    return p;
  }

  toBot(p) { p.bot = true; p.ai = newBrain(); p.cid = null; }

  // ------------------------------------------------------------------ lobby
  lobbyMsg() {
    return { t: 'lobby', code: this.code, host: this.hostId, phase: this.phase, s: this.settings,
      players: this.players.filter((p) => !p.bot || this.phase !== PHASE.LOBBY).map((p) => ({ id: p.id, name: p.name, char: p.char, bot: p.bot })) };
  }
  sendLobby() { this.broadcast(this.lobbyMsg()); }

  broadcast(m) { for (const [, c] of this.conns) if (c.pid) c.send(m); }
  sendTo(pid, m) { for (const [, c] of this.conns) if (c.pid === pid) c.send(m); }

  start() {
    const want = Math.max(C.MIN_PLAYERS, this.settings.players, this.humans().length);
    this.players = this.players.filter((p) => !p.bot);
    const used = new Set(this.players.map((p) => p.char));
    const names = new Set(this.players.map((p) => p.name));
    let k = 0;
    while (this.players.length < want) {
      let ch = k % CAST.length;
      for (let j = 0; j < CAST.length && used.has(ch); j++) ch = (ch + 1) % CAST.length;
      used.add(ch);
      let nm = BOT_NAMES[ch];
      if (names.has(nm)) nm += ' ' + (k + 2);
      names.add(nm);
      this.addPlayer(nm, ch, true);
      k++;
    }
    for (const p of this.players) Object.assign(p, { pts: 0, chicTime: 0, catches: 0, caught: 0, firsts: 0, hides: 0, found: 0, chic: false,
      frozenT: 0, immuneT: 0, hidden: -1, hideT: 0, hideCd: 0, touched: false, stam: C.STAM_MAX, tired: false, dashT: 0, dashCd: 0, vx: 0, vz: 0, sp: 0 });
    // stand in a ring round the middle, facing in
    const n = this.players.length;
    this.players.forEach((p, i) => {
      const a = (i / n) * Math.PI * 2;
      p.x = Math.cos(a) * 7.5; p.z = Math.sin(a) * 6;
      collide(p, this.settings.map);
      p.ry = Math.atan2(-p.x, -p.z);
    });
    this.phase = PHASE.COUNT;
    this.phaseT = C.COUNTDOWN;
    this.timeLeft = this.settings.matchTime;
    this.sinceCatch = 0;
    this.callLeft = 0;
    this.touchOrder = [];
    this.searchT = hideSpots(this.settings.map).map(() => 0);
    const first = this.players[(Math.random() * n) | 0];
    this.setChic(first, C.COUNTDOWN + C.START_FREEZE);
    this.results = null;
    this.events.push({ e: 'start', id: first.id });
    this.broadcast(this.startMsg());
    for (const p of this.players) if (!p.bot) this.sendTo(p.id, { t: 'tp', x: p.x, z: p.z, ry: p.ry });
    this.sendLobby();
    this.run();
  }

  startMsg() {
    return { t: 'start', s: this.settings, players: this.players.map((p) => ({ id: p.id, name: p.name, char: p.char, bot: p.bot })) };
  }

  toLobby() {
    this.phase = PHASE.LOBBY;
    this.players = this.players.filter((p) => !p.bot);
    for (const p of this.players) { p.chic = false; p.hidden = -1; }
    this.results = null;
    this.sendLobby();
  }

  // ------------------------------------------------------------------ input
  move(p, m) {
    if (p.bot || !(this.phase === PHASE.PLAY || this.phase === PHASE.CALL)) return;
    const t = now();
    const el = Math.min(0.5, Math.max(0.03, (t - (p.lastMv || t - 50)) / 1000));
    p.lastMv = t;
    const x = +m.x, z = +m.z;
    if (!isFinite(x) || !isFinite(z)) return;
    p.ry = isFinite(+m.ry) ? +m.ry : p.ry;
    p.wantSpr = !!m.spr;
    if (p.frozenT > 0 || p.hidden >= 0) {
      if (Math.hypot(x - p.x, z - p.z) > 0.6) this.sendTo(p.id, { t: 'tp', x: p.x, z: p.z, ry: p.ry });
      return;
    }
    // trust the phone's own movement (it feels instant), but never faster than the rules allow
    const lim = maxSpeed(p.chic, true, p.dashT > 0 || p.dashCd > C.DASH_CD - 0.6) * el * 1.3 + 0.3;
    let dx = x - p.x, dz = z - p.z;
    const d = Math.hypot(dx, dz);
    if (d > lim) { dx *= lim / d; dz *= lim / d; }
    const q = collide({ x: p.x + dx, z: p.z + dz }, this.settings.map);
    p.x = q.x; p.z = q.z;
    if (d > lim + 1.5) this.sendTo(p.id, { t: 'tp', x: p.x, z: p.z, ry: p.ry });
  }

  act(p, a) {
    if (!(this.phase === PHASE.PLAY || this.phase === PHASE.CALL)) return;
    if (a === 'dash') {
      if (p.chic && p.dashCd <= 0 && p.frozenT <= 0) { p.dashT = C.DASH_TIME; p.dashCd = C.DASH_CD; this.events.push({ e: 'dash', id: p.id }); }
    } else if (a === 'hide') {
      if (p.hidden >= 0) this.unhide(p);
      else this.hide(p);
    } else if (a === 'call') {
      if (p.chic && this.canCall()) this.startCall(p);
    }
  }

  hide(p) {
    if (this.phase !== PHASE.PLAY || p.chic || p.hideCd > 0 || p.frozenT > 0) return;
    const spots = hideSpots(this.settings.map);
    let bi = -1, bd = Infinity;
    spots.forEach((s, i) => {
      const d = dist(p, s);
      if (d < s.r + C.HIDE_R && d < bd && !this.players.some((q) => q.hidden === i)) { bd = d; bi = i; }
    });
    if (bi < 0) return;
    const s = spots[bi];
    p.hidden = bi; p.hideT = 0; p.hides++;
    p.hx = p.x; p.hz = p.z;
    p.x = s.x; p.z = s.z;
    this.searchT[bi] = 0;
    this.events.push({ e: 'hide', id: p.id, s: bi });
  }

  unhide(p, forced) {
    if (p.hidden < 0) return;
    const s = hideSpots(this.settings.map)[p.hidden];
    const ch = this.chicPlayer();
    // come out on the side away from the Chiclet
    let a = ch && ch !== p ? Math.atan2(s.z - ch.z, s.x - ch.x) : Math.atan2(p.hz - s.z, p.hx - s.x);
    if (!isFinite(a)) a = 0;
    const q = { x: s.x + Math.cos(a) * (s.r + C.PR + 0.15), z: s.z + Math.sin(a) * (s.r + C.PR + 0.15) };
    collide(q, this.settings.map);
    p.x = q.x; p.z = q.z;
    p.ry = Math.atan2(Math.cos(a), Math.sin(a)) + Math.PI;
    p.ry = Math.atan2(-Math.cos(a), -Math.sin(a));
    this.events.push({ e: 'unhide', id: p.id, s: p.hidden, forced: !!forced });
    p.hidden = -1; p.hideCd = C.HIDE_CD;
    if (!p.bot) this.sendTo(p.id, { t: 'tp', x: p.x, z: p.z, ry: p.ry });
  }

  canCall() {
    const ch = this.chicPlayer();
    return this.phase === PHASE.PLAY && ch && ch.frozenT <= 0 && this.sinceCatch >= this.settings.callAfter;
  }

  setChic(p, freeze) {
    for (const q of this.players) q.chic = false;
    p.chic = true; p.frozenT = freeze; p.dashCd = 1.5; p.dashT = 0;
    if (p.hidden >= 0) this.unhide(p, true);
    for (const q of this.players) if (q.ai) { q.ai.target = -1; q.ai.search = -1; q.ai.hideGoal = -1; }
  }

  catch(a, b, how) {
    a.pts += C.PTS_CATCH; a.catches++; b.caught++;
    this.setChic(b, C.FREEZE);
    a.immuneT = C.NO_TAGBACK; a.immuneFrom = b.id;
    this.sinceCatch = 0;
    this.events.push({ e: 'catch', a: a.id, b: b.id, how: how || 'touch' });
  }

  startCall(ch) {
    this.phase = PHASE.CALL;
    this.callLeft = C.CALL_TIME;
    this.callAcc = 0;
    this.touchOrder = [];
    for (const p of this.players) {
      p.touched = false;
      if (p.hidden >= 0) this.unhide(p, true);
      if (p.ai) p.ai.react = rand(0.15, 0.75) / p.ai.skill;
    }
    ch.callPts = 0;
    this.events.push({ e: 'call', id: ch.id });
  }

  endCall() {
    const ch = this.chicPlayer();
    const runners = this.players.filter((p) => p !== ch);
    const untouched = runners.filter((p) => !p.touched);
    let loser;
    if (untouched.length) loser = untouched.reduce((a, b) => (dist(a, ch) >= dist(b, ch) ? a : b));
    else loser = this.byId(this.touchOrder[this.touchOrder.length - 1]);
    this.phase = PHASE.PLAY;
    this.events.push({ e: 'callEnd', loser: loser.id, missed: untouched.map((p) => p.id), pts: ch.callPts || 0, from: ch.id });
    for (const p of this.players) p.touched = false;
    this.setChic(loser, C.CALL_FREEZE);
    this.sinceCatch = 0;
  }

  // ------------------------------------------------------------------ simulation
  run() {
    if (this.timer) return;
    this.last = now();
    this.timer = setInterval(() => this.tick(), C.TICK * 1000);
  }

  stop(empty) {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (empty && this.onEmpty) this.onEmpty(this);
  }

  tick() {
    const t = now();
    const dt = Math.min(0.1, (t - this.last) / 1000);
    this.last = t;
    this.tickN++;
    if (this.phase === PHASE.COUNT || this.phase === PHASE.PLAY || this.phase === PHASE.CALL) this.step(dt);
    if (this.phase !== PHASE.LOBBY) this.snapshot();
    if (this.phase === PHASE.LOBBY && this.tickN % 40 === 0) this.broadcast({ t: 'k' }); // keep-alive
  }

  step(dt) {
    const map = this.settings.map;
    if (this.phase === PHASE.COUNT) {
      this.phaseT -= dt;
      if (this.phaseT <= 0) { this.phase = PHASE.PLAY; this.events.push({ e: 'go' }); }
    }
    const playing = this.phase === PHASE.PLAY || this.phase === PHASE.CALL;
    for (const p of this.players) {
      const ox = p.x, oz = p.z;
      p.frozenT = Math.max(0, p.frozenT - dt);
      p.immuneT = Math.max(0, p.immuneT - dt);
      p.dashT = Math.max(0, p.dashT - dt);
      p.dashCd = Math.max(0, p.dashCd - dt);
      p.hideCd = p.hidden >= 0 ? p.hideCd : Math.max(0, p.hideCd - dt);
      if (p.hidden >= 0) { p.hideT += dt; if (p.hideT >= C.HIDE_MAX) this.unhide(p, true); }
      if (p.bot && playing) this.botStep(p, dt);
      else if (!p.bot) {
        stepStamina(p, p.wantSpr, Math.hypot(p.vx, p.vz) > 0.5, dt);
        if (t0() - p.lastMv > 3000 && playing) p.away = true; else p.away = false;
      }
      // velocity (for bots' predictions and the animation speed others see)
      const vx = (p.x - ox) / dt, vz = (p.z - oz) / dt;
      if (p.bot) { p.vx = vx; p.vz = vz; }
      else if (dt > 0) { p.vx += (vx - p.vx) * 0.5; p.vz += (vz - p.vz) * 0.5; }
      p.sp = Math.hypot(p.vx, p.vz);
    }
    if (!playing) return;
    const ch = this.chicPlayer();
    this.timeLeft -= dt;
    if (this.phase === PHASE.PLAY) {
      ch.chicTime += dt;
      if (ch.frozenT <= 0) this.sinceCatch += dt;
      if (ch.frozenT <= 0) {
        // searching a haystack finds whoever hides inside
        hideSpots(map).forEach((s, i) => {
          const hider = this.players.find((q) => q.hidden === i);
          if (hider && dist(ch, s) < s.r + C.SEARCH_R) {
            this.searchT[i] += dt;
            if (this.searchT[i] >= C.SEARCH_TIME) {
              this.unhide(hider, true); hider.found++;
              this.events.push({ e: 'found', a: ch.id, b: hider.id });
              this.catch(ch, hider, 'found');
            }
          } else this.searchT[i] = Math.max(0, this.searchT[i] - dt);
        });
        if (ch.chic) for (const q of this.players) {
          if (q === ch || q.hidden >= 0 || (q.immuneT > 0 && q.immuneFrom === ch.id)) continue;
          if (dist(ch, q) < C.TAG_R) { this.catch(ch, q); break; }
        }
      }
    } else {
      // the call: everyone must touch the Chiclet; the last one (or anyone who never does) is next
      this.callLeft -= dt;
      this.callAcc += dt;
      while (this.callAcc >= 1) { this.callAcc -= 1; ch.pts += C.PTS_CALL_SEC; ch.callPts = (ch.callPts || 0) + C.PTS_CALL_SEC; }
      for (const q of this.players) {
        if (q === ch || q.touched) continue;
        if (dist(ch, q) < C.TAG_R + 0.1) {
          q.touched = true;
          this.touchOrder.push(q.id);
          const first = this.touchOrder.length === 1;
          if (first) { q.pts += C.PTS_FIRST_TOUCH; q.firsts++; }
          this.events.push({ e: 'touch', id: q.id, n: this.touchOrder.length, first });
        }
      }
      const left = this.players.filter((q) => q !== ch && !q.touched).length;
      if (left === 0 || this.callLeft <= 0) this.endCall();
    }
    if (this.timeLeft <= 0) this.end();
  }

  botStep(p, dt) {
    const map = this.settings.map;
    const r = think(this, p, dt);
    if (r.act) this.act(p, r.act);
    if (p.frozenT > 0 || p.hidden >= 0 || this.phase === PHASE.COUNT) { stepStamina(p, false, false, dt); return; }
    const moving = r.speed > 0.05 && (r.dir[0] || r.dir[1]);
    const spr = stepStamina(p, r.spr, moving, dt);
    if (!moving) return;
    const L = Math.hypot(r.dir[0], r.dir[1]) || 1;
    const sp = p.dashT > 0 ? C.DASH_SPEED : maxSpeed(p.chic, spr, false) * (spr ? 1 : r.speed);
    const q = collide({ x: p.x + (r.dir[0] / L) * sp * dt, z: p.z + (r.dir[1] / L) * sp * dt }, map);
    p.x = q.x; p.z = q.z;
    const want = Math.atan2(r.dir[0], r.dir[1]);
    let d = want - p.ry;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    p.ry += d * Math.min(1, dt * 12);
  }

  end() {
    this.phase = PHASE.END;
    for (const p of this.players) if (p.hidden >= 0) this.unhide(p, true);
    const list = this.players.map((p) => ({ id: p.id, name: p.name, char: p.char, bot: p.bot, pts: p.pts, chicTime: Math.round(p.chicTime),
      score: finalScore(p.pts, p.chicTime), catches: p.catches, caught: p.caught, firsts: p.firsts, hides: p.hides }));
    list.sort((a, b) => b.score - a.score || a.chicTime - b.chicTime);
    const most = (k) => list.reduce((a, b) => (b[k] > a[k] ? b : a));
    const titles = [];
    const boro = most('chicTime');
    if (boro.chicTime > 0) titles.push({ id: boro.id, title: 'Boro Chiclet', why: boro.chicTime + ' s as the Chiclet' });
    const cm = most('catches');
    if (cm.catches > 0) titles.push({ id: cm.id, title: 'Catch master', why: cm.catches + ' catches' });
    const never = list.filter((p) => p.caught === 0 && p.chicTime === 0);
    for (const p of never.slice(0, 2)) titles.push({ id: p.id, title: 'Never caught', why: 'not the Chiclet once' });
    const fast = most('firsts');
    if (fast.firsts > 0) titles.push({ id: fast.id, title: 'Quick hands', why: fast.firsts + ' first touches' });
    this.results = { list, titles };
    this.events.push({ e: 'end' });
    this.snapshot();
    this.broadcast({ t: 'end', r: this.results });
    this.sendLobby();
  }

  snapshot() {
    const ev = this.events;
    this.events = [];
    const P = this.players.map((p) => {
      let f = 0;
      if (p.chic) f |= F.CHIC;
      if (p.frozenT > 0 || this.phase === PHASE.COUNT) f |= F.FROZEN;
      if (p.hidden >= 0) f |= F.HIDDEN;
      if (p.spr) f |= F.SPRINT;
      if (p.dashT > 0) f |= F.DASH;
      if (p.immuneT > 0) f |= F.IMMUNE;
      if (p.touched) f |= F.TOUCHED;
      if (p.bot) f |= F.BOT;
      if (p.away) f |= F.AWAY;
      return [p.id, Math.round(p.x * 100), Math.round(p.z * 100), Math.round(p.ry * 100), Math.round(p.sp * 10), f,
        Math.round(p.stam), Math.round(p.dashCd * 10), Math.round(p.hideCd * 10), Math.round(p.hideT * 10), p.hidden];
    });
    const m = { t: 's', ph: this.phase, tl: Math.max(0, Math.round((this.timeLeft ?? 0) * 10)), sc: Math.round((this.sinceCatch || 0) * 10),
      cl: Math.round(Math.max(0, this.callLeft || 0) * 10), pt: Math.round(Math.max(0, this.phaseT || 0) * 10), ca: this.canCall() ? 1 : 0,
      st: (this.searchT || []).map((v) => Math.round(v * 10)), p: P };
    if (this.tickN % 5 === 0 || ev.length) m.s = this.players.map((p) => [p.id, p.pts, Math.round(p.chicTime * 10), p.catches]);
    if (ev.length) m.ev = ev;
    this.broadcast(m);
  }
}

function t0() { return Date.now(); }

export function makeCode(taken) {
  const L = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  for (;;) {
    let c = '';
    for (let i = 0; i < 4; i++) c += L[(Math.random() * L.length) | 0];
    if (!taken || !taken(c)) return c;
  }
}
