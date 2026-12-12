// Bot brains. Each think() returns what the bot wants: a direction, whether to sprint, how fast (0..1),
// and an optional action ('dash'). The room moves the bot with the same physics as people.
// Runners flee the hunter and go to melt frozen friends when it looks safe enough; the hunter chases the
// nearest runner it can freeze, and likes to guard frozen kids a little (rescuers come to them).
import { C, MAPS, PHASE, blocked } from './config.js';

const DIRS = Array.from({ length: 16 }, (_, i) => [Math.cos((i / 16) * Math.PI * 2), Math.sin((i / 16) * Math.PI * 2)]);
const rand = (a, b) => a + Math.random() * (b - a);
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export function newBrain() {
  return { skill: rand(0.72, 1), brave: rand(0.6, 1.2), dir: [0, 0], speed: 0, spr: false, think: 0, wander: null, wanderT: 0,
    target: -1, rescue: -1, stuckT: 0, lastPos: null, avoid: null, avoidT: 0 };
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

// Head straight for a point when nothing is in the way, otherwise steer round.
function towards(p, mapId, tx, tz, prev) {
  if (!blocked(p.x, p.z, tx, tz, mapId, 0.1)) {
    const L = Math.hypot(tx - p.x, tz - p.z) || 1;
    return [(tx - p.x) / L, (tz - p.z) / L];
  }
  return bestDir(p, mapId, (nx, nz) => -Math.hypot(nx - tx, nz - tz) * 2, prev);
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
  const r = room.phase !== PHASE.PLAY || p.ice ? { dir: [0, 0], spr: false, speed: 0, act: null } : p.hunter ? hunter(room, p, ai) : p.out ? ghost(room, p, ai) : runner(room, p, ai);
  ai.dir = r.dir; ai.spr = r.spr; ai.speed = r.speed;
  return r;
}

function runner(room, p, ai) {
  const h = room.hunter();
  const mapId = room.settings.map;
  const out = { dir: [0, 0], spr: false, speed: 0, act: null };
  if (!h) return out;
  const d = dist(p, h);
  const counting = h.countT > 0;
  // how dangerous the hunter is right now (safe kids and a counting hunter worry us less)
  const threat = p.safeT > 0 ? d + 3 : counting ? d + 4 + h.countT * 2 : d;
  // go and melt a frozen friend when the hunter is far enough from both of us
  const frozen = room.players.filter((q) => q.ice && q !== p && !q.out);
  let goal = frozen.find((q) => q.id === ai.rescue) || null;
  if (!goal || Math.random() < 0.05) {
    goal = null;
    let bs = Infinity;
    for (const q of frozen) {
      const dq = dist(p, q), dh = dist(h, q);
      // nearer friends first, those about to melt anyway last, those the hunter is guarding much later
      const s = dq + (q.iceT > C.MELT - 3 ? 20 : 0) - Math.min(dh, 10) * 0.6;
      if (s < bs) { bs = s; goal = q; }
    }
  }
  if (goal) {
    const dq = dist(p, goal), dh = dist(h, goal);
    // already melting them: hold on unless the hunter is right on us
    const holding = dq < C.RESCUE_R - 0.2 && goal.rescueT > 0;
    const worth = holding ? threat > 2.2 + (1 - goal.rescueT / C.RESCUE_TIME) * 1.5
      : counting || ((dh > 5 * ai.brave || (dq < 2.5 && dh > 3)) && d > Math.min(11, dq * 0.6 + 3.5) && threat > 3);
    if (worth) {
      ai.rescue = goal.id;
      if (dq < C.RESCUE_R - 0.4) return out; // stand still next to them
      out.dir = towards(p, mapId, goal.x, goal.z, ai.dir);
      out.spr = (dq > 4 || threat < 7) && p.stam > 15;
      out.speed = 1;
      return out;
    }
    ai.rescue = -1;
  }
  const reactAt = 12 * ai.skill + 3;
  if (threat < reactAt) {
    // flee: away from where the hunter will be
    const lead = 0.5;
    const cx = h.x + h.vx * lead, cz = h.z + h.vz * lead;
    out.dir = bestDir(p, mapId, (nx, nz) => Math.hypot(nx - cx, nz - cz), ai.dir);
    out.spr = (threat < 5 || (h.spr && threat < 8) || h.dashT > 0) && p.stam > 3;
    out.speed = 1;
    return out;
  }
  // relaxed: stroll somewhere, keeping away from the hunter
  ai.wanderT -= 0.1;
  if (!ai.wander || ai.wanderT <= 0 || dist(p, ai.wander) < 1.2) {
    const m = MAPS[mapId];
    for (let k = 0; k < 8; k++) {
      const w = { x: rand(-m.W + 3, m.W - 3), z: rand(-m.D + 3, m.D - 3) };
      if (dist(w, h) > 12) { ai.wander = w; break; }
    }
    ai.wanderT = rand(2, 5);
  }
  if (ai.wander) {
    const w = ai.wander;
    out.dir = bestDir(p, mapId, (nx, nz) => -Math.hypot(nx - w.x, nz - w.z) + Math.hypot(nx - h.x, nz - h.z) * 0.2, ai.dir);
    out.speed = Math.random() < 0.02 ? 0 : 0.5;
  }
  return out;
}

function hunter(room, p, ai) {
  const mapId = room.settings.map;
  const out = { dir: [0, 0], spr: false, speed: 0, act: null };
  if (p.countT > 0) return out;
  const prey = room.players.filter((q) => q !== p && !q.ice && !q.out && q.safeT <= 0);
  const frozen = room.players.filter((q) => q.ice);
  // stick with the current target unless someone is clearly closer; kids one freeze from out look tastier
  const val = (q) => dist(p, q) * (q.frozenRound === C.OUT_AT - 1 ? 0.8 : 1);
  const cur = room.players.find((q) => q.id === ai.target);
  let tgt = cur && prey.includes(cur) ? cur : null;
  for (const q of prey) if (!tgt || val(q) < val(tgt) * 0.7) tgt = q;
  if (!tgt) {
    // nobody to freeze right now (everyone frozen or just freed): stand near the frozen ones
    const f = frozen[0];
    if (f && dist(p, f) > 3) { out.dir = towards(p, mapId, f.x, f.z, ai.dir); out.speed = 0.6; }
    return out;
  }
  ai.target = tgt.id;
  const d = dist(p, tgt);
  const lead = Math.min(0.5, d / 10) * ai.skill * ai.skill;
  const tx = tgt.x + tgt.vx * lead, tz = tgt.z + tgt.vz * lead;
  out.dir = towards(p, mapId, tx, tz, ai.dir);
  out.speed = 1;
  out.spr = (d < 6.5 && p.stam > 8) || (d < 3 && p.stam > 0);
  if (d < 2.6 && p.dashCd <= 0 && Math.random() < 0.3 * ai.skill) out.act = 'dash';
  return out;
}

// Out for the rest of the round: stroll round the edge of the field, out of everyone's way.
function ghost(room, p, ai) {
  const m = MAPS[room.settings.map];
  ai.wanderT -= 0.1;
  if (!ai.wander || ai.wanderT <= 0 || dist(p, ai.wander) < 1.5) {
    const side = Math.random() < 0.5;
    ai.wander = side ? { x: rand(-m.W + 2, m.W - 2), z: (Math.random() < 0.5 ? -1 : 1) * (m.D - 2) } : { x: (Math.random() < 0.5 ? -1 : 1) * (m.W - 2), z: rand(-m.D + 2, m.D - 2) };
    ai.wanderT = rand(4, 9);
  }
  return { dir: towards(p, room.settings.map, ai.wander.x, ai.wander.z, ai.dir), spr: false, speed: 0.45, act: null };
}
