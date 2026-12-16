// Baraf Jal — shared rules, numbers and maps. Used by the server (rooms), solo play in the browser, and the
// client's own movement prediction, so everyone moves and collides exactly the same way.

export const C = {
  TICK: 1 / 20,          // simulation / snapshot rate (s)
  PR: 0.38,              // player radius for collisions (m)
  RUN: 4.6,              // normal running speed (m/s)
  HUNT_RUN: 4.85,        // the hunter starts each round a little faster than everyone (so a new player can catch)...
  HUNT_RAMP: 0.14,       // ...and gets up to 14% faster by the end of the round, so the end gets tense
  SPRINT: 6.6,           // sprint speed while the stamina bar lasts
  HUNT_SPRINT: 6.9,      // the hunter's sprint (before the speed-up)
  STAM_MAX: 100,
  STAM_DRAIN: 26,        // per second while sprinting (about 4 s from full)
  STAM_REGEN: 17,        // per second after STAM_DELAY without sprinting
  STAM_DELAY: 0.8,
  STAM_MIN: 12,          // needed to start a sprint again once empty
  DASH_ON: false,        // the hunter's dash (Chiclet has one); off: everyone has the same sprint, the hunter only speeds up
  DASH_SPEED: 12.5,
  DASH_TIME: 0.22,
  DASH_CD: 6,
  TAG_R: 1.45,           // centre-to-centre distance that counts as a freeze: bodies overlapping or a hand's reach apart
  // A freeze you see on your own phone counts. Phones draw other kids a little in the past (network + smoothing),
  // so the hunter's phone tells the room 'tag' and the room checks it against where the other kid really was
  // over the last REWIND seconds (see Room.claim).
  REWIND: 0.6,           // how far back the room looks for a claimed touch (s)
  CLAIM_EXTRA: 0.35,     // extra reach for a claimed touch (the phone's smoothing between snapshots)
  CLAIM_SLACK: 2.5,      // the hunter's own position in a claim may be this far ahead of the room's copy (m)
  RESCUE_R: 1.5,         // stand this close to a frozen friend...
  RESCUE_TIME: 1.5,      // ...for this long to melt them ("Jal!")
  COUNTDOWN: 3,          // 3-2-1 before every round, everyone standing still
  HUNT_COUNT: 3,         // then the hunter counts this long while everyone else runs
  OUT_AT: 3,             // frozen this many times in one round = out (and the next round's hunter)
  SHIELD: 3,             // a freed kid can't be frozen again for this long
  FREEZE_CD: 1.2,        // after each freeze the hunter needs this long before the next (no freezing a huddle at once)
  MELT: 20,              // ice melts by itself after this long (nobody waits forever)
  ROUND_BREAK: 4,        // the pause after a round (who won, who hunts next)
  // scoring
  PTS_SURVIVE_SEC: 10,   // runners: 1 point for every 10 s on their feet (not frozen, not out)
  PTS_RESCUE: 3,         // runners: melt a frozen friend
  PTS_LAST: 5,           // runners: still on your feet when the round clock runs out (the runners win the round)
  PTS_FREEZE: 1,         // hunter: each freeze
  PTS_SWEEP: 10,         // hunter: everyone frozen (or out) at once (the hunter wins the round)
  MIN_PLAYERS: 4,
  MAX_PLAYERS: 8,
};

export const SETTINGS = {
  rounds: { options: [3, 5, 7], def: 5, label: (v) => v + ' rounds' },
  roundTime: { options: [120, 180, 240], def: 180, label: (v) => v / 60 + ' min' },
  map: { options: ['day', 'night'], def: 'day', label: (v) => (v === 'day' ? 'Village day' : 'Lantern night') },
  players: { options: [4, 5, 6, 7, 8], def: 6, label: (v) => v + ' players' },
  bots: { options: ['easy', 'medium', 'hard'], def: 'medium', label: (v) => v[0].toUpperCase() + v.slice(1) },
};

// Bot difficulty: how fast the bots run compared with real players. Only bots: people always run at full speed.
export const BOT_SPEED = { easy: 0.8, medium: 0.9, hard: 1 };
export const botSpeed = (level) => BOT_SPEED[level] || 1;

export const defaultSettings = () => Object.fromEntries(Object.entries(SETTINGS).map(([k, s]) => [k, s.def]));

export function cleanSettings(s = {}) {
  const out = defaultSettings();
  for (const k in SETTINGS) if (SETTINGS[k].options.includes(s[k])) out[k] = s[k];
  return out;
}

// ------------------------------------------------------------------------------------------------ maps
// Field: x in [-W, W], z in [-D, D], fenced. Obstacles: circles {x,z,r} and boxes {x,z,hw,hd}.
// `t` decides how it is drawn (world.js). Haystacks are just in the way here (no hiding in Baraf Jal).
const pond = (x, z, rx, rz) => {
  const o = { t: 'pond', x, z, rx, rz, parts: [] };
  const n = Math.max(3, Math.round(rx / rz * 2) + 1);
  for (let i = 0; i < n; i++) {
    const u = n === 1 ? 0 : (i / (n - 1)) * 2 - 1;
    const r = rz * Math.sqrt(Math.max(0.15, 1 - u * u * 0.85));
    o.parts.push({ x: x + u * (rx - r * 0.9), z, r });
  }
  return o;
};

// Both fields are big (68 × 52 m) so 8 kids have room to run, with plenty to dodge round.
export const MAPS = {
  day: {
    name: 'Village day', W: 34, D: 26, night: false,
    obstacles: [
      { t: 'banyan', x: 1, z: -1, r: 1.25, s: 1.0 },
      { t: 'tree', x: -14, z: -9, r: 0.75, s: 1.2 },
      { t: 'tree', x: 15.5, z: 9.5, r: 0.8, s: 1.3 },
      { t: 'tree', x: -5, z: 11.5, r: 0.6, s: 1.0 },
      { t: 'tree', x: 9, z: -11, r: 0.65, s: 1.05 },
      { t: 'tree', x: -26, z: -18, r: 0.75, s: 1.2 },
      { t: 'tree', x: 27, z: 17, r: 0.8, s: 1.25 },
      { t: 'tree', x: 24, z: -16, r: 0.7, s: 1.1 },
      { t: 'tree', x: -24, z: 19, r: 0.7, s: 1.15 },
      { t: 'tree', x: 4, z: 21, r: 0.65, s: 1.0 },
      { t: 'tree', x: -2, z: -21, r: 0.65, s: 1.05 },
      { t: 'hay', x: -19, z: 6, r: 1.45 },
      { t: 'hay', x: 19, z: -6, r: 1.45 },
      { t: 'hay', x: 4, z: -15.5, r: 1.45 },
      { t: 'hay', x: -3.5, z: 15.5, r: 1.45 },
      { t: 'hay', x: -29, z: -4, r: 1.35 },
      { t: 'hay', x: 29, z: 4, r: 1.35 },
      { t: 'well', x: 9, z: 4, r: 1.15 },
      pond(-11, 2, 4.2, 2.4),
      pond(18, 20, 3.4, 2.0),
      { t: 'pots', x: 13, z: -2, r: 0.8 },
      { t: 'pots', x: -17, z: -11, r: 0.8 },
      { t: 'pump', x: -4, z: -7, r: 0.35 },
      { t: 'bush', x: 20.5, z: 14.5, r: 1.2 },
      { t: 'bush', x: -21, z: -14.5, r: 1.2 },
      { t: 'bush', x: 14, z: -16, r: 1.0 },
      { t: 'bush', x: -15, z: 15.5, r: 1.0 },
      { t: 'bush', x: 30, z: -22, r: 1.2 },
      { t: 'bush', x: -30, z: 22, r: 1.2 },
      { t: 'bush', x: -9, z: 22, r: 1.0 },
      { t: 'bush', x: 11, z: 13, r: 0.9 },
      { t: 'cart', x: 19, z: 1, hw: 1.6, hd: 0.8 },
      { t: 'cart', x: -24, z: 10, hw: 0.8, hd: 1.6 },
      { t: 'wood', x: -7, z: -15, hw: 1.5, hd: 0.6 },
      { t: 'wood', x: 25, z: -9, hw: 0.6, hd: 1.5 },
      { t: 'wood', x: -12, z: -22, hw: 1.5, hd: 0.6 },
    ],
  },
  night: {
    name: 'Lantern night', W: 34, D: 26, night: true,
    obstacles: [
      { t: 'fire', x: 0, z: 0, r: 1.0 },
      { t: 'tree', x: -15, z: 10, r: 0.75, s: 1.25 },
      { t: 'tree', x: 16, z: -10, r: 0.8, s: 1.3 },
      { t: 'tree', x: 10, z: 11, r: 0.6, s: 1.0 },
      { t: 'tree', x: -27, z: -17, r: 0.75, s: 1.2 },
      { t: 'tree', x: 27, z: 18, r: 0.75, s: 1.2 },
      { t: 'tree', x: 3, z: -20, r: 0.65, s: 1.05 },
      { t: 'tree', x: -6, z: 21, r: 0.65, s: 1.0 },
      { t: 'banyan', x: -9, z: -8, r: 1.2, s: 0.95 },
      { t: 'banyan', x: 23, z: 11, r: 1.2, s: 0.9 },
      { t: 'hay', x: -20, z: -4, r: 1.45 },
      { t: 'hay', x: 20, z: 5, r: 1.45 },
      { t: 'hay', x: -5, z: -15.5, r: 1.45 },
      { t: 'hay', x: 6, z: 15.5, r: 1.45 },
      { t: 'hay', x: 29, z: -12, r: 1.35 },
      { t: 'hay', x: -29, z: 12, r: 1.35 },
      { t: 'well', x: 11, z: -3, r: 1.15 },
      pond(-2, 11, 3.6, 2.2),
      pond(-20, -20, 3.2, 2.0),
      { t: 'pots', x: -12, z: 3, r: 0.8 },
      { t: 'pots', x: 14, z: 21, r: 0.8 },
      { t: 'pump', x: 5, z: -8, r: 0.35 },
      { t: 'lamp', x: -6, z: 4, r: 0.25 },
      { t: 'lamp', x: 7, z: 6, r: 0.25 },
      { t: 'lamp', x: 13, z: -12, r: 0.25 },
      { t: 'lamp', x: -14, z: -14, r: 0.25 },
      { t: 'lamp', x: -18, z: 13, r: 0.25 },
      { t: 'lamp', x: 18, z: 14, r: 0.25 },
      { t: 'lamp', x: -28, z: 0, r: 0.25 },
      { t: 'lamp', x: 28, z: 0, r: 0.25 },
      { t: 'lamp', x: 0, z: -24, r: 0.25 },
      { t: 'lamp', x: 0, z: 23, r: 0.25 },
      { t: 'bush', x: 21, z: -15, r: 1.2 },
      { t: 'bush', x: -21.5, z: 15, r: 1.2 },
      { t: 'bush', x: 30, z: 23, r: 1.2 },
      { t: 'bush', x: -31, z: -23, r: 1.2 },
      { t: 'bush', x: 10, z: -22, r: 1.0 },
      { t: 'cart', x: -17, z: -10, hw: 1.6, hd: 0.8 },
      { t: 'cart', x: 24, z: -20, hw: 1.6, hd: 0.8 },
      { t: 'wood', x: 15, z: 3, hw: 0.6, hd: 1.5 },
      { t: 'wood', x: -25, z: 22, hw: 1.5, hd: 0.6 },
    ],
  },
};

// Flattened collision shapes per map (ponds become a few circles).
const shapeCache = {};
export function shapes(mapId) {
  if (shapeCache[mapId]) return shapeCache[mapId];
  const out = [];
  for (const o of MAPS[mapId].obstacles) {
    if (o.parts) out.push(...o.parts.map((p) => ({ x: p.x, z: p.z, r: p.r })));
    else if (o.hw) out.push({ x: o.x, z: o.z, hw: o.hw, hd: o.hd });
    else out.push({ x: o.x, z: o.z, r: o.r });
  }
  return (shapeCache[mapId] = out);
}


// Push a point (radius PR) out of every obstacle and keep it inside the fence. Mutates p {x, z}.
export function collide(p, mapId, r = C.PR) {
  const m = MAPS[mapId];
  for (let pass = 0; pass < 2; pass++) {
    for (const s of shapes(mapId)) {
      if (s.r !== undefined) {
        const dx = p.x - s.x, dz = p.z - s.z, rr = s.r + r, d2 = dx * dx + dz * dz;
        if (d2 < rr * rr) {
          const d = Math.sqrt(d2) || 1e-4;
          p.x = s.x + (dx / d) * rr; p.z = s.z + (dz / d) * rr;
        }
      } else {
        const cx = Math.max(s.x - s.hw, Math.min(s.x + s.hw, p.x)), cz = Math.max(s.z - s.hd, Math.min(s.z + s.hd, p.z));
        const dx = p.x - cx, dz = p.z - cz, d2 = dx * dx + dz * dz;
        if (d2 < r * r) {
          if (d2 > 1e-8) { const d = Math.sqrt(d2); p.x = cx + (dx / d) * r; p.z = cz + (dz / d) * r; }
          else { // centre inside the box: leave by the nearest side
            const ox = s.hw + r - Math.abs(p.x - s.x), oz = s.hd + r - Math.abs(p.z - s.z);
            if (ox < oz) p.x += Math.sign(p.x - s.x || 1) * ox; else p.z += Math.sign(p.z - s.z || 1) * oz;
          }
        }
      }
    }
    p.x = Math.max(-m.W + r, Math.min(m.W - r, p.x));
    p.z = Math.max(-m.D + r, Math.min(m.D - r, p.z));
  }
  return p;
}

// Is the straight segment a->b blocked by an obstacle? (for bots' line of sight and steering)
export function blocked(ax, az, bx, bz, mapId, pad = 0.2) {
  const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1e-6;
  for (const s of shapes(mapId)) {
    const r = (s.r !== undefined ? s.r : Math.max(s.hw, s.hd)) + pad;
    const t = Math.max(0, Math.min(1, ((s.x - ax) * dx + (s.z - az) * dz) / L2));
    const px = ax + dx * t - s.x, pz = az + dz * t - s.z;
    if (px * px + pz * pz < r * r) return true;
  }
  return false;
}

// Speed a player may move at, given their state.
// boost: the hunter's speed-up so far this round (1 at the start, up to 1 + HUNT_RAMP at the end)
export function maxSpeed(isHunter, sprinting, dashing, boost = 1) {
  if (dashing) return C.DASH_SPEED;
  const k = isHunter ? boost : 1;
  if (sprinting) return (isHunter ? C.HUNT_SPRINT : C.SPRINT) * k;
  return (isHunter ? C.HUNT_RUN : C.RUN) * k;
}
export const huntBoost = (roundT, roundTime) => 1 + C.HUNT_RAMP * Math.max(0, Math.min(1, roundT / roundTime));

// Stamina update shared by client prediction and the server. st: {stam, stamT, spr}; wantSprint, moving: bool
export function stepStamina(st, wantSprint, moving, dt) {
  if (st.stam <= 0.01) st.tired = true;
  if (st.tired && st.stam >= C.STAM_MIN) st.tired = false;
  st.spr = wantSprint && moving && !st.tired && st.stam > 0;
  if (st.spr) { st.stam = Math.max(0, st.stam - C.STAM_DRAIN * dt); st.stamT = 0; }
  else { st.stamT = (st.stamT || 0) + dt; if (st.stamT > C.STAM_DELAY) st.stam = Math.min(C.STAM_MAX, st.stam + C.STAM_REGEN * dt); }
  return st.spr;
}

// COUNT: the 3-2-1 before a round; BREAK: the pause after a round (who won, who hunts next)
export const PHASE = { LOBBY: 0, COUNT: 1, PLAY: 2, BREAK: 3, END: 4 };

// Player flag bits in snapshots
// HUNT: the hunter; STILL: can't move (the hunter counting, or the 3-2-1); ICE: frozen; SAFE: shield after being freed;
// OUT: frozen 3 times this round, watching as a ghost until the next round
export const F = { HUNT: 1, STILL: 2, ICE: 4, SPRINT: 8, DASH: 16, SAFE: 32, OUT: 64, BOT: 256, AWAY: 1024 };

export const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
