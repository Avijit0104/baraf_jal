// Bot brains. Each think() returns what the bot wants: a direction, whether to sprint, how fast (0..1),
// and an optional action ('dash' | 'hide' | 'call'). The room moves the bot with the same physics as people.
import { C, MAPS, PHASE, blocked, hideSpots } from './config.js';

const DIRS = Array.from({ length: 16 }, (_, i) => [Math.cos((i / 16) * Math.PI * 2), Math.sin((i / 16) * Math.PI * 2)]);
const rand = (a, b) => a + Math.random() * (b - a);
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export function newBrain() {
  return { skill: rand(0.72, 1), react: 0, dir: [0, 0], speed: 0, spr: false, think: 0, wander: null, wanderT: 0,
    target: -1, targetT: 0, search: -1, searchT: 0, callDelay: rand(0.6, 3.5), hideGoal: -1, hideDur: 0, stuckT: 0, lastPos: null, avoid: null, avoidT: 0 };
}

// Pick the free direction that scores best. score(nx, nz) gets the point 3 m away in that direction.
function bestDir(p, mapId, score, prev) {
  const m = MAPS[mapId];
  let best = null, bs = -Infinity;
  for (const [dx, dz] of DIRS) {
    const nx = p.x + dx * 3, nz = p.z + dz * 3;
    let s = score(nx, nz, dx, dz);
    const edge = Math.min(m.W - Math.abs(nx), m.D - Math.abs(nz));
    if (edge < 2.5) s -= (2.5 - edge) * 3;           // walls and corners are traps
    if (blocked(p.x, p.z, nx, nz, mapId, 0.15)) s -= 6;
    if (prev) s += (dx * prev[0] + dz * prev[1]) * 0.8; // keep going the same way (smooth paths)
    if (s > bs) { bs = s; best = [dx, dz]; }
  }
  return best || [0, 0];
}

export function think(room, p, dt) {
  const ai = p.ai;
  ai.think -= dt;
  // stuck against something: try a side step for a moment
  if (ai.lastPos) {
    const moved = Math.hypot(p.x - ai.lastPos.x, p.z - ai.lastPos.z);
    if (ai.speed > 0.3 && moved < 0.4 * C.RUN * dt * ai.speed) ai.stuckT += dt; else ai.stuckT = Math.max(0, ai.stuckT - dt);
    if (ai.stuckT > 0.6) { ai.avoid = DIRS[(Math.random() * 16) | 0]; ai.avoidT = 0.5; ai.stuckT = 0; }
  }
  ai.lastPos = { x: p.x, z: p.z };
  if (ai.avoidT > 0) { ai.avoidT -= dt; return { dir: ai.avoid, spr: ai.spr, speed: 1, act: null }; }
  if (ai.think > 0) return { dir: ai.dir, spr: ai.spr, speed: ai.speed, act: null };
  ai.think = 0.1;
  const r = p.chic ? chiclet(room, p, ai) : runner(room, p, ai);
  ai.dir = r.dir; ai.spr = r.spr; ai.speed = r.speed;
  return r;
}

function runner(room, p, ai) {
  const ch = room.chicPlayer();
  const mapId = room.settings.map;
  const out = { dir: [0, 0], spr: false, speed: 0, act: null };
  if (!ch) return out;
  if (room.phase === PHASE.CALL) {
    if (p.touched) { // done: drift away, ready for the next Chiclet
      out.dir = bestDir(p, mapId, (nx, nz) => Math.hypot(nx - ch.x, nz - ch.z) * 0.5, ai.dir); out.speed = 0.55;
      return out;
    }
    ai.react -= 0.1;
    if (ai.react > 0) return out;
    const lead = Math.min(0.5, dist(p, ch) / 10);
    const tx = ch.x + ch.vx * lead, tz = ch.z + ch.vz * lead;
    out.dir = bestDir(p, mapId, (nx, nz) => -Math.hypot(nx - tx, nz - tz) * 2, null);
    out.spr = p.stam > 5; out.speed = 1;
    return out;
  }
  const spots = hideSpots(mapId);
  if (p.hidden >= 0) {
    const s = spots[p.hidden], dc = dist(ch, s);
    if (p.hideT > ai.hideDur || (dc < 5 && !ch.frozenT && Math.random() < 0.35 * ai.skill)) out.act = 'hide';
    return out;
  }
  const d = dist(p, ch);
  const safe = p.immuneT > 0 && p.immuneFrom === ch.id;
  const threat = safe ? d + 2 : ch.frozenT > 0 ? d + 1 : d;
  // head for a haystack to hide when the Chiclet is coming but not on top of us
  if (ai.hideGoal >= 0) {
    const s = spots[ai.hideGoal];
    const taken = room.players.some((q) => q.hidden === ai.hideGoal);
    if (taken || threat < 3.5 || p.hideCd > 0) ai.hideGoal = -1;
    else {
      const ds = dist(p, s);
      if (ds < s.r + C.HIDE_R - 0.4) { out.act = 'hide'; ai.hideDur = rand(3, 7); ai.hideGoal = -1; return out; }
      out.dir = bestDir(p, mapId, (nx, nz) => -Math.hypot(nx - s.x, nz - s.z) * 2 + Math.hypot(nx - ch.x, nz - ch.z) * 0.3, ai.dir);
      out.spr = threat < 7 && p.stam > 20; out.speed = 1;
      return out;
    }
  }
  if (threat < 13 && threat > 5.5 && p.hideCd <= 0 && Math.random() < 0.05) {
    let bi = -1, bd = 7;
    spots.forEach((s, i) => {
      if (room.players.some((q) => q.hidden === i)) return;
      const ds = dist(p, s);
      if (ds < bd && dist(ch, s) > ds + 2) { bd = ds; bi = i; }
    });
    if (bi >= 0) { ai.hideGoal = bi; return out; }
  }
  const reactAt = 12 * ai.skill + 3;
  if (threat < reactAt) {
    // flee: away from where the Chiclet will be
    const lead = 0.5;
    const cx = ch.x + ch.vx * lead, cz = ch.z + ch.vz * lead;
    out.dir = bestDir(p, mapId, (nx, nz) => Math.hypot(nx - cx, nz - cz), ai.dir);
    out.spr = (threat < 5 || (ch.spr && threat < 8) || ch.dashT > 0) && p.stam > 3;
    out.speed = 1;
    return out;
  }
  // relaxed: stroll somewhere, keeping away from the Chiclet
  ai.wanderT -= 0.1;
  if (!ai.wander || ai.wanderT <= 0 || dist(p, ai.wander) < 1.2) {
    const m = MAPS[mapId];
    for (let k = 0; k < 8; k++) {
      const w = { x: rand(-m.W + 3, m.W - 3), z: rand(-m.D + 3, m.D - 3) };
      if (dist(w, ch) > 12) { ai.wander = w; break; }
    }
    ai.wanderT = rand(2, 5);
  }
  if (ai.wander) {
    const w = ai.wander;
    out.dir = bestDir(p, mapId, (nx, nz) => -Math.hypot(nx - w.x, nz - w.z) + Math.hypot(nx - ch.x, nz - ch.z) * 0.2, ai.dir);
    out.speed = Math.random() < 0.02 ? 0 : 0.5;
  }
  return out;
}

function chiclet(room, p, ai) {
  const mapId = room.settings.map;
  const out = { dir: [0, 0], spr: false, speed: 0, act: null };
  if (room.phase === PHASE.CALL) {
    // everyone must touch me: run from the crowd that has not touched yet
    const chasers = room.players.filter((q) => q !== p && !q.touched);
    if (!chasers.length) return out;
    out.dir = bestDir(p, mapId, (nx, nz) => {
      let s = 0;
      for (const q of chasers) s += Math.min(12, Math.hypot(nx - q.x, nz - q.z));
      return s / chasers.length;
    }, ai.dir);
    out.spr = p.stam > 3; out.speed = 1;
    return out;
  }
  if (p.frozenT > 0) return out;
  if (room.canCall()) {
    ai.callDelay -= 0.1;
    if (ai.callDelay <= 0) { out.act = 'call'; ai.callDelay = rand(0.6, 3.5); return out; }
  }
  const spots = hideSpots(mapId);
  // choose who to chase (stick with the current target unless someone is clearly closer)
  const prey = room.players.filter((q) => q !== p && q.hidden < 0 && !(q.immuneT > 0 && q.immuneFrom === p.id));
  const cur = room.players.find((q) => q.id === ai.target);
  if (cur && cur.hidden >= 0 && ai.search < 0 && dist(p, cur) < 16 && Math.random() < 0.75 * ai.skill) { ai.search = cur.hidden; ai.searchT = 6; }
  if (ai.search >= 0) {
    const s = spots[ai.search];
    ai.searchT -= 0.1;
    if (ai.searchT <= 0 || !room.players.some((q) => q.hidden === ai.search)) ai.search = -1;
    else {
      out.dir = bestDir(p, mapId, (nx, nz) => -Math.hypot(nx - s.x, nz - s.z) * 2, ai.dir);
      out.speed = dist(p, s) < s.r + C.SEARCH_R - 0.3 ? 0 : 1;
      out.spr = dist(p, s) > 5 && p.stam > 30;
      return out;
    }
  }
  let tgt = cur && prey.includes(cur) ? cur : null;
  for (const q of prey) if (!tgt || dist(p, q) < dist(p, tgt) * 0.7) tgt = q;
  if (!tgt) {
    // nobody to chase (all hidden or safe): walk past the haystacks
    const occupied = spots.map((s, i) => i).filter((i) => room.players.some((q) => q.hidden === i));
    if (occupied.length && Math.random() < 0.3) { ai.search = occupied[(Math.random() * occupied.length) | 0]; ai.searchT = 7; }
    return out;
  }
  ai.target = tgt.id;
  const d = dist(p, tgt);
  const lead = Math.min(0.5, d / 10) * ai.skill * ai.skill;
  const tx = tgt.x + tgt.vx * lead, tz = tgt.z + tgt.vz * lead;
  if (!blocked(p.x, p.z, tx, tz, mapId, 0.1)) {
    const L = Math.hypot(tx - p.x, tz - p.z) || 1;
    out.dir = [(tx - p.x) / L, (tz - p.z) / L];
  } else out.dir = bestDir(p, mapId, (nx, nz) => -Math.hypot(nx - tx, nz - tz) * 2, ai.dir);
  out.speed = 1;
  out.spr = (d < 6.5 && p.stam > 8) || (d < 3 && p.stam > 0);
  if (d < 2.6 && p.dashCd <= 0 && Math.random() < 0.3 * ai.skill) out.act = 'dash';
  return out;
}
