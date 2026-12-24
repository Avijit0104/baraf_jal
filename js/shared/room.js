// One Baraf Jal room: players, bots, rules and scoring. Transport-agnostic: the Node server, the Cloudflare
// Durable Object and solo play in the browser all create a Room and hand it a send(msg) function per person.
// Messages are plain objects; the transport turns them into JSON if it needs to.
//
// The game (freeze tag, "baraf pani"), played over several rounds: one kid is the hunter. A touch from the
// hunter turns a kid to ice ("Baraf!"); a friend who stands next to them for 1.5 s melts them ("Jal!").
// Frozen 3 times in a round = out (a ghost until the round ends), and the first kid out is the next hunter.
// The hunter wins the round by freezing everyone at once; the runners win by lasting until the round clock ends.
import { C, PHASE, F, MAPS, collide, stepStamina, maxSpeed, botSpeed, huntBoost, cleanSettings, defaultSettings } from './config.js';
import { CAST, BOT_NAMES } from './cast.js';
import { newBrain, think } from './bots.js';
import { stampMove, moveAge } from './smooth.js';

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const now = () => Date.now();
const pick = (list) => list[(Math.random() * list.length) | 0];

export class Room {
  constructor(code, { onEmpty } = {}) {
    this.code = code;
    this.onEmpty = onEmpty;
    this.clock0 = now();         // the room's own clock for snapshot stamps (ms since the room opened)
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
    this.simT = 0;       // match clock (s), for the position history used to check claimed touches
    this.open = false;   // the host's "Let anyone join": list this waiting room on the Friends Night hub (off for every new room)
    this.openedAt = 0;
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
      case 'tag': return this.claim(p, m);
      case 'char': if (this.phase === PHASE.LOBBY || this.phase === PHASE.END) { p.char = this.cleanChar(m.c); this.sendLobby(); } return;
      case 'set': if (p.id === this.hostId && this.phase === PHASE.LOBBY) { this.settings = cleanSettings({ ...this.settings, ...m.s }); this.sendLobby(); } return;
      case 'start': if (p.id === this.hostId && this.phase === PHASE.LOBBY) this.start(); return;
      case 'again': if (p.id === this.hostId && this.phase === PHASE.END) this.toLobby(); return;
      case 'open': if (p.id === this.hostId && (this.phase === PHASE.LOBBY || this.phase === PHASE.END)) this.setOpen(m.on === true); return;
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
    p.cOff = null; p.lastC = null; p.mvAt = 0; // a new page has a new clock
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
  hunter() { return this.players.find((p) => p.hunter); }
  runners() { return this.players.filter((p) => !p.hunter); }
  inPlay() { return this.players.filter((p) => !p.hunter && !p.out); } // runners still in this round
  pickHost() { const h = this.humans()[0]; this.hostId = h ? h.id : 0; }

  addPlayer(name, char, bot, cid) {
    const p = { id: this.nextId++, name, char, bot, cid: cid || null, x: 0, z: 0, ry: 0, vx: 0, vz: 0, sp: 0, lastMv: 0,
      ai: bot ? newBrain() : null };
    this.resetPlayer(p);
    this.players.push(p);
    return p;
  }

  // everything a match keeps per kid
  resetPlayer(p) {
    Object.assign(p, { pts: 0, survAcc: 0, huntTime: 0, timesFrozen: 0, freezes: 0, thaws: 0, outs: 0, sweeps: 0, lasted: 0, hunted: 0 });
    this.resetRound(p);
  }

  // what starts fresh every round
  resetRound(p) {
    Object.assign(p, { stam: C.STAM_MAX, stamT: 0, tired: false, spr: false, dashT: 0, dashCd: 0, hunter: false, countT: 0,
      ice: false, iceT: 0, rescueT: 0, safeT: 0, freezeCd: 0, frozenRound: 0, out: false, vx: 0, vz: 0, sp: 0, hist: [] });
  }

  toBot(p) { p.bot = true; p.ai = newBrain(); p.cid = null; }

  // ------------------------------------------------------------------ lobby
  setOpen(on) {
    if (on && !this.open) this.openedAt = now();
    this.open = on;
    this.sendLobby();
  }

  // What this room tells the Friends Night hub's /live: its head count, and whether it may be listed as open
  // (the host's switch, still in the lobby, a free seat). worker.mjs sends this to BarafLive; server.js reads it.
  liveInfo() {
    const host = this.byId(this.hostId);
    return { players: this.humans().length, open: this.open, lobby: this.phase === PHASE.LOBBY, max: C.MAX_PLAYERS,
      host: host && !host.bot ? host.name : '', since: this.openedAt || this.created };
  }

  lobbyMsg() {
    return { t: 'lobby', code: this.code, host: this.hostId, phase: this.phase, s: this.settings, open: this.open,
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
    for (const p of this.players) this.resetPlayer(p);
    this.round = 0;
    this.roundWins = { hunter: 0, runners: 0 };
    this.startRound(this.players[(Math.random() * this.players.length) | 0]);
    this.results = null;
    this.broadcast(this.startMsg());
    for (const p of this.players) if (!p.bot) this.sendTo(p.id, { t: 'tp', x: p.x, z: p.z, ry: p.ry });
    this.sendLobby();
    this.run();
  }

  // A new round: everyone fresh, spread round the field facing the middle, the hunter in the middle; 3-2-1,
  // then the hunter counts while the others run.
  startRound(hunter) {
    this.round++;
    this.roundT = 0;
    this.outOrder = [];
    const m = MAPS[this.settings.map];
    const runners = this.players.filter((p) => p !== hunter);
    for (const p of this.players) this.resetRound(p);
    const n = runners.length, off = Math.random() * Math.PI * 2;
    runners.forEach((p, i) => {
      const a = off + (i / n) * Math.PI * 2;
      p.x = Math.cos(a) * m.W * 0.5; p.z = Math.sin(a) * m.D * 0.5;
      collide(p, this.settings.map);
      p.ry = Math.atan2(-p.x, -p.z);
    });
    hunter.x = 0; hunter.z = 3.2; collide(hunter, this.settings.map); hunter.ry = 0;
    this.setHunter(hunter, C.COUNTDOWN + C.HUNT_COUNT);
    hunter.hunted++;
    this.phase = PHASE.COUNT;
    this.phaseT = C.COUNTDOWN;
    this.events.push({ e: 'round', n: this.round, of: this.settings.rounds, id: hunter.id });
    for (const p of this.players) if (!p.bot) this.sendTo(p.id, { t: 'tp', x: p.x, z: p.z, ry: p.ry, r: 1 });
  }

  startMsg() {
    return { t: 'start', s: this.settings, players: this.players.map((p) => ({ id: p.id, name: p.name, char: p.char, bot: p.bot })) };
  }

  toLobby() {
    this.phase = PHASE.LOBBY;
    this.players = this.players.filter((p) => !p.bot);
    for (const p of this.players) this.resetRound(p);
    this.results = null;
    this.sendLobby();
  }

  // ------------------------------------------------------------------ input
  move(p, m) {
    if (p.bot || this.phase !== PHASE.PLAY) return;
    const t = now();
    // time since this phone's last move: by the phone's own clock when it sends it, so moves that arrive bunched
    // together still each get their real share of distance (by arrival time they looked too fast and were cut short)
    stampMove(p, m.c, t);
    const wall = (t - (p.lastMv || t - 50)) / 1000;
    const el = Math.min(0.5, Math.max(0.03, p.mvEl !== null ? Math.min(p.mvEl, wall + 0.3) : wall));
    p.lastMv = t;
    const x = +m.x, z = +m.z;
    if (!isFinite(x) || !isFinite(z)) return;
    p.ry = isFinite(+m.ry) ? +m.ry : p.ry;
    p.wantSpr = !!m.spr;
    if (p.countT > 0 || p.ice) {
      if (Math.hypot(x - p.x, z - p.z) > 0.6) this.sendTo(p.id, { t: 'tp', x: p.x, z: p.z, ry: p.ry });
      return;
    }
    // trust the phone's own movement (it feels instant), but never faster than the rules allow
    const lim = maxSpeed(p.hunter, true, p.dashT > 0 || p.dashCd > C.DASH_CD - 0.6, this.boost()) * el * 1.3 + 0.3;
    let dx = x - p.x, dz = z - p.z;
    const d = Math.hypot(dx, dz);
    if (d > lim) { dx *= lim / d; dz *= lim / d; }
    const q = collide({ x: p.x + dx, z: p.z + dz }, this.settings.map);
    p.x = q.x; p.z = q.z;
    if (d > lim + 1.5) this.sendTo(p.id, { t: 'tp', x: p.x, z: p.z, ry: p.ry });
  }

  // The hunter's phone saw a touch on its own screen. m: { id: the other kid, x, z: where this phone had the hunter }.
  // Every phone draws the others ~0.2-0.4 s in the past (the trip through the server + smoothing), so the room's
  // own check alone missed touches people clearly saw. The same rules apply (counting, the breath after a freeze,
  // shields, ice, out); only the distance is checked against where the kid really was over the last REWIND seconds.
  claim(p, m) {
    if (p.bot || this.phase !== PHASE.PLAY || !p.hunter || p.countT > 0 || p.freezeCd > 0) return;
    const q = this.byId(m && m.id);
    if (!q || !this.freezable(q)) return;
    const x = +m.x, z = +m.z;
    const at = isFinite(x) && isFinite(z) && Math.hypot(x - p.x, z - p.z) <= C.CLAIM_SLACK ? { x, z } : p;
    if (wasNear(q, at, C.TAG_R + C.CLAIM_EXTRA, this.simT - C.REWIND)) this.freeze(p, q);
  }

  // Can the hunter freeze q right now (rules only, not distance)?
  freezable(q) { return !q.hunter && !q.out && !q.ice && q.safeT <= 0; }

  act(p, a) {
    if (this.phase !== PHASE.PLAY) return;
    if (a === 'dash' && C.DASH_ON && p.hunter && p.dashCd <= 0 && p.countT <= 0) {
      p.dashT = C.DASH_TIME; p.dashCd = C.DASH_CD;
      this.events.push({ e: 'dash', id: p.id });
    }
  }

  boost() { return huntBoost(this.roundT || 0, this.settings.roundTime); }

  setHunter(p, count) {
    for (const q of this.players) q.hunter = false;
    p.hunter = true; p.countT = count; p.dashCd = 1.5; p.dashT = 0;
    p.ice = false; p.iceT = 0; p.safeT = 0; p.freezeCd = 0; p.out = false;
    for (const q of this.players) if (q.ai) q.ai.target = -1;
  }

  freeze(h, q) {
    q.ice = true; q.iceT = 0; q.rescueT = 0; q.frozenRound++; q.timesFrozen++;
    h.freezes++; h.pts += C.PTS_FREEZE; h.freezeCd = C.FREEZE_CD;
    const out = q.frozenRound >= C.OUT_AT;
    this.events.push({ e: 'freeze', a: h.id, b: q.id, n: q.frozenRound, out });
    if (out) { q.ice = false; q.out = true; q.outs++; this.outOrder.push(q.id); }
    if (!this.inPlay().some((r) => !r.ice)) {
      h.pts += C.PTS_SWEEP; h.sweeps++;
      this.endRound('sweep');
    }
  }

  thaw(a, q, melted) {
    q.ice = false; q.iceT = 0; q.rescueT = 0; q.safeT = C.SHIELD;
    if (a) { a.thaws++; a.pts += C.PTS_RESCUE; }
    this.events.push({ e: 'thaw', a: a ? a.id : 0, b: q.id, melt: !!melted });
  }

  // The round is over. The hunter won it if everyone was frozen (or out) at once; the runners won it if the
  // clock ran out first (those still on their feet get a bonus). The next hunter is the first kid out this
  // round, else the kid frozen most this round (never the same hunter twice in a row if it can be helped).
  endRound(why) {
    const h = this.hunter();
    if (why === 'time') {
      this.roundWins.runners++;
      for (const r of this.inPlay()) if (!r.ice) { r.pts += C.PTS_LAST; r.lasted++; }
    } else this.roundWins.hunter++;
    let next = this.outOrder.length ? this.byId(this.outOrder[0]) : null;
    if (!next) {
      const pool = this.runners();
      const most = Math.max(...pool.map((r) => r.frozenRound));
      next = pick(most > 0 ? pool.filter((r) => r.frozenRound === most) : pool);
    }
    const standing = this.inPlay().filter((r) => !r.ice).map((r) => r.id);
    this.events.push({ e: 'roundEnd', why, n: this.round, from: h ? h.id : 0, to: next.id, standing, last: this.round >= this.settings.rounds });
    for (const p of this.players) { p.ice = false; p.dashT = 0; }
    this.nextHunter = next.id;
    this.phase = PHASE.BREAK;
    this.phaseT = C.ROUND_BREAK;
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
    if (this.phase === PHASE.COUNT || this.phase === PHASE.PLAY || this.phase === PHASE.BREAK) this.step(dt);
    if (this.phase !== PHASE.LOBBY) this.snapshot();
    if (this.phase === PHASE.LOBBY && this.tickN % 40 === 0) this.broadcast({ t: 'k' }); // keep-alive
  }

  step(dt) {
    if (this.phase === PHASE.BREAK) {
      this.phaseT -= dt;
      if (this.phaseT <= 0) {
        if (this.round >= this.settings.rounds) return this.end();
        this.startRound(this.byId(this.nextHunter) || pick(this.players));
      }
      return;
    }
    if (this.phase === PHASE.COUNT) {
      this.phaseT -= dt;
      if (this.phaseT <= 0) { this.phase = PHASE.PLAY; this.events.push({ e: 'go' }); }
    }
    const playing = this.phase === PHASE.PLAY;
    for (const p of this.players) {
      const ox = p.x, oz = p.z;
      p.countT = Math.max(0, p.countT - dt);
      p.safeT = Math.max(0, p.safeT - dt);
      p.freezeCd = Math.max(0, p.freezeCd - dt);
      p.dashT = Math.max(0, p.dashT - dt);
      p.dashCd = Math.max(0, p.dashCd - dt);
      if (p.bot && playing) this.botStep(p, dt);
      else if (!p.bot) {
        stepStamina(p, p.wantSpr, Math.hypot(p.vx, p.vz) > 0.5, dt);
        p.away = playing && now() - p.lastMv > 3000;
      }
      // velocity (for bots' predictions and the animation speed others see)
      const vx = (p.x - ox) / dt, vz = (p.z - oz) / dt;
      if (p.bot || p.ice) { p.vx = p.ice ? 0 : vx; p.vz = p.ice ? 0 : vz; }
      else if (dt > 0) { p.vx += (vx - p.vx) * 0.5; p.vz += (vz - p.vz) * 0.5; }
      p.sp = Math.hypot(p.vx, p.vz);
    }
    this.simT += dt;
    this.record();
    if (!playing) return;
    const h = this.hunter();
    h.huntTime += dt;
    this.roundT += dt;
    const live = this.inPlay();
    // runners on their feet earn points; ice melts by itself after a while
    for (const r of live) {
      if (r.ice) {
        r.iceT += dt;
        if (r.iceT >= C.MELT) this.thaw(null, r, true);
        continue;
      }
      r.survAcc += dt;
      while (r.survAcc >= C.PTS_SURVIVE_SEC) { r.survAcc -= C.PTS_SURVIVE_SEC; r.pts++; }
    }
    // a friend standing next to a frozen kid melts them in RESCUE_TIME ("Jal!"); stepping away loses it fast
    for (const q of live) {
      if (!q.ice) continue;
      let best = null, bd = C.RESCUE_R;
      for (const r of live) { if (r.ice || r === q) continue; const d = dist(r, q); if (d < bd) { bd = d; best = r; } }
      if (best) { q.rescueT += dt; q.rescuer = best.id; if (q.rescueT >= C.RESCUE_TIME) this.thaw(best, q); }
      else q.rescueT = Math.max(0, q.rescueT - dt * 2);
    }
    // the hunter's touch freezes ("Baraf!")
    if (h.countT <= 0 && h.freezeCd <= 0) {
      for (const q of live) {
        if (!this.freezable(q)) continue;
        if (dist(h, q) < C.TAG_R) { this.freeze(h, q); if (this.phase !== PHASE.PLAY) return; break; }
      }
    }
    if (this.roundT >= this.settings.roundTime) this.endRound('time');
  }

  // Where everyone was over the last REWIND seconds (plus a little): [time, x, z], oldest first.
  record() {
    const old = this.simT - C.REWIND - 0.2;
    for (const p of this.players) {
      const h = p.hist || (p.hist = []);
      h.push([this.simT, p.x, p.z]);
      while (h.length && h[0][0] < old) h.shift();
    }
  }

  botStep(p, dt) {
    const map = this.settings.map;
    const r = think(this, p, dt);
    if (r.act) this.act(p, r.act);
    if (p.countT > 0 || p.ice || this.phase !== PHASE.PLAY) { stepStamina(p, false, false, dt); return; }
    const moving = r.speed > 0.05 && (r.dir[0] || r.dir[1]);
    const spr = stepStamina(p, r.spr, moving, dt);
    if (!moving) return;
    const L = Math.hypot(r.dir[0], r.dir[1]) || 1;
    // bots run slower on Easy and Medium (the room's "bots" setting); people are never slowed
    const sp = (p.dashT > 0 ? C.DASH_SPEED : maxSpeed(p.hunter, spr, false, this.boost()) * (spr ? 1 : r.speed)) * botSpeed(this.settings.bots);
    const q = collide({ x: p.x + (r.dir[0] / L) * sp * dt, z: p.z + (r.dir[1] / L) * sp * dt }, map);
    p.x = q.x; p.z = q.z;
    const want = Math.atan2(r.dir[0], r.dir[1]);
    let d = want - p.ry;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    p.ry += d * Math.min(1, dt * 12);
  }

  end() {
    this.phase = PHASE.END;
    for (const p of this.players) { p.ice = false; p.countT = 0; p.out = false; p.hunter = false; }
    const list = this.players.map((p) => ({ id: p.id, name: p.name, char: p.char, bot: p.bot, score: p.pts, huntTime: Math.round(p.huntTime),
      timesFrozen: p.timesFrozen, freezes: p.freezes, thaws: p.thaws, outs: p.outs, sweeps: p.sweeps, lasted: p.lasted, hunted: p.hunted }));
    list.sort((a, b) => b.score - a.score || a.timesFrozen - b.timesFrozen);
    const most = (k) => list.reduce((a, b) => (b[k] > a[k] ? b : a));
    const titles = [];
    const im = most('freezes');
    if (im.freezes > 0) titles.push({ id: im.id, title: 'Ice master', why: im.freezes + ' freezes as the hunter' });
    const rs = most('thaws');
    if (rs.thaws > 0) titles.push({ id: rs.id, title: 'Rescuer', why: rs.thaws + ' friends melted' });
    const never = list.filter((p) => p.timesFrozen === 0 && p.hunted === 0);
    for (const p of never.slice(0, 2)) titles.push({ id: p.id, title: 'Never frozen', why: 'not frozen once' });
    const ls = most('lasted');
    if (ls.lasted > 1) titles.push({ id: ls.id, title: 'Last one standing', why: 'on their feet at the end of ' + ls.lasted + ' rounds' });
    const sm = most('timesFrozen');
    if (sm.timesFrozen >= 3) titles.push({ id: sm.id, title: 'Snowman', why: 'frozen ' + sm.timesFrozen + ' times' });
    this.results = { list, titles, rounds: this.round, wins: this.roundWins };
    this.events.push({ e: 'end' });
    this.snapshot();
    this.broadcast({ t: 'end', r: this.results });
    this.sendLobby();
  }

  snapshot() {
    const t = now();
    const ev = this.events;
    this.events = [];
    const still = this.phase !== PHASE.PLAY;
    const P = this.players.map((p) => {
      let f = 0;
      if (p.hunter) f |= F.HUNT;
      if (p.countT > 0 || still) f |= F.STILL;
      if (p.ice) f |= F.ICE;
      if (p.spr) f |= F.SPRINT;
      if (p.dashT > 0) f |= F.DASH;
      if (p.safeT > 0) f |= F.SAFE;
      if (p.out) f |= F.OUT;
      if (p.bot) f |= F.BOT;
      if (p.away) f |= F.AWAY;
      return [p.id, Math.round(p.x * 100), Math.round(p.z * 100), Math.round(p.ry * 100), Math.round(p.sp * 10), f,
        Math.round(p.stam), Math.round(p.dashCd * 10), p.frozenRound, Math.round(p.iceT * 10), Math.round(p.countT * 10), Math.round(p.rescueT * 10), moveAge(p, t)];
    });
    // ts: the room's clock; with each kid's age (last number above) phones file every position under the moment it
    // was really true (see js/shared/smooth.js)
    const m = { t: 's', ts: t - this.clock0, ph: this.phase, pt: Math.round(Math.max(0, this.phaseT || 0) * 10), rd: this.round || 1, of: this.settings.rounds,
      rl: Math.max(0, Math.round((this.settings.roundTime - (this.roundT || 0)) * 10)), hb: Math.round(this.boost() * 1000), p: P };
    if (this.tickN % 5 === 0 || ev.length) m.s = this.players.map((p) => [p.id, p.pts, p.timesFrozen, p.freezes, p.thaws]);
    if (ev.length) m.ev = ev;
    this.broadcast(m);
  }
}

// Was q within r of the point at, now or at any moment since the time `since` (match clock)?
export function wasNear(q, at, r, since) {
  if (Math.hypot(q.x - at.x, q.z - at.z) < r) return true;
  for (const [t, x, z] of q.hist || []) if (t >= since && Math.hypot(x - at.x, z - at.z) < r) return true;
  return false;
}

export function makeCode(taken) {
  const L = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  for (;;) {
    let c = '';
    for (let i = 0; i < 4; i++) c += L[(Math.random() * L.length) | 0];
    if (!taken || !taken(c)) return c;
  }
}

// The "open" list of /live: rooms whose host turned on "Let anyone join", still waiting in the lobby, with a free
// seat and at least one person in them; newest first, at most 8. Each entry is { room, players, open, lobby, max,
// host, since } as liveInfo() makes it (plus the room code); the result is what the hub shows.
export function openRooms(list) {
  return list
    .filter((r) => r && r.open === true && r.lobby === true && /^[A-Z]{4}$/.test(r.room) && r.players > 0 && r.players < r.max)
    .sort((a, b) => (Number(b.since) || 0) - (Number(a.since) || 0))
    .slice(0, 8)
    .map((r) => ({ room: r.room, host: plainName(r.host), players: r.players | 0, max: r.max | 0 }));
}
function plainName(n) {
  const s = String(n || '').replace(/[<>&"'`\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim();
  return [...s].slice(0, 16).join('').trim() || 'Host';
}
