// Chiclet — shared rules, numbers and maps. Used by the server (rooms), solo play in the browser, and the
// client's own movement prediction, so everyone moves and collides exactly the same way.

export const C = {
  TICK: 1 / 20,          // simulation / snapshot rate (s)
  PR: 0.38,              // player radius for collisions (m)
  RUN: 4.6,              // normal running speed (m/s)
  CHIC_RUN: 4.7,         // the Chiclet runs a touch faster, so catching is possible
  SPRINT: 6.6,           // sprint speed while the stamina bar lasts
  STAM_MAX: 100,
  STAM_DRAIN: 26,        // per second while sprinting (about 4 s from full)
  STAM_REGEN: 17,        // per second after STAM_DELAY without sprinting
  STAM_DELAY: 0.8,
  STAM_MIN: 12,          // needed to start a sprint again once empty
  DASH_SPEED: 12.5,      // the Chiclet's dash
  DASH_TIME: 0.22,
  DASH_CD: 6,
  TAG_R: 1.0,            // centre-to-centre distance that counts as a touch
  FREEZE: 2,             // a new Chiclet stands still this long (counting) after being caught
  NO_TAGBACK: 3,         // the player who just passed the Chiclet on cannot be caught back for this long
  CALL_TIME: 15,         // the "Chiclet!" call phase lasts at most this long
  CALL_FREEZE: 4,        // after a call everyone is close, so the new Chiclet waits longer
  START_FREEZE: 3,       // the first Chiclet counts this long at kick-off
  COUNTDOWN: 3,
  HIDE_R: 1.9,           // how close you must be to a haystack to hide in it
  HIDE_MAX: 8,           // pushed out after this long
  HIDE_CD: 10,           // per player, before hiding again
  SEARCH_R: 1.75,        // the Chiclet standing this close to an occupied haystack...
  SEARCH_TIME: 1.0,      // ...for this long finds (and catches) whoever is inside
  // scoring
  PTS_CATCH: 3,
  PTS_FIRST_TOUCH: 2,
  PTS_CALL_SEC: 1,       // the Chiclet, per second untouched-by-everyone during a call
  CHIC_SEC_PER_POINT: 2, // final score loses 1 point for every 2 s spent as the Chiclet
  MIN_PLAYERS: 4,
  MAX_PLAYERS: 8,
};

export const SETTINGS = {
  matchTime: { options: [180, 300, 480], def: 300, label: (v) => v / 60 + ' min' },
  callAfter: { options: [45, 60, 90, 120], def: 60, label: (v) => v + ' s' },
  map: { options: ['day', 'night'], def: 'day', label: (v) => (v === 'day' ? 'Village day' : 'Lantern night') },
  players: { options: [4, 5, 6, 7, 8], def: 6, label: (v) => v + ' players' },
};

export const defaultSettings = () => Object.fromEntries(Object.entries(SETTINGS).map(([k, s]) => [k, s.def]));

export function cleanSettings(s = {}) {
  const out = defaultSettings();
  for (const k in SETTINGS) if (SETTINGS[k].options.includes(s[k])) out[k] = s[k];
  return out;
}

export const finalScore = (pts, chicTime) => pts - Math.floor(chicTime / C.CHIC_SEC_PER_POINT);

// ------------------------------------------------------------------------------------------------ maps
// Field: x in [-W, W], z in [-D, D], fenced. Obstacles: circles {x,z,r} and boxes {x,z,hw,hd}.
// `t` decides how it is drawn (world.js); `hide: true` marks the haystacks you can hide in.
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

export const MAPS = {
  day: {
    name: 'Village day', W: 25, D: 19, night: false,
    obstacles: [
      { t: 'tree', x: -14, z: -9, r: 0.75, s: 1.2 },
      { t: 'tree', x: 15.5, z: 9.5, r: 0.8, s: 1.3 },
      { t: 'tree', x: -5, z: 11.5, r: 0.6, s: 1.0 },
      { t: 'tree', x: 9, z: -11, r: 0.65, s: 1.05 },
      { t: 'banyan', x: 1, z: -1, r: 1.25, s: 1.0 },
      { t: 'hay', x: -19, z: 6, r: 1.45, hide: true },
      { t: 'hay', x: 19, z: -6, r: 1.45, hide: true },
      { t: 'hay', x: 4, z: -15.5, r: 1.45, hide: true },
      { t: 'hay', x: -3.5, z: 15.5, r: 1.45, hide: true },
      { t: 'well', x: 9, z: 4, r: 1.15 },
      pond(-11, 2, 4.2, 2.4),
      { t: 'pots', x: 13, z: -2, r: 0.8 },
      { t: 'pump', x: -4, z: -7, r: 0.35 },
      { t: 'bush', x: 20.5, z: 14.5, r: 1.2 },
      { t: 'bush', x: -21, z: -14.5, r: 1.2 },
      { t: 'bush', x: 14, z: -16, r: 1.0 },
      { t: 'bush', x: -15, z: 15.5, r: 1.0 },
      { t: 'cart', x: 19, z: 1, hw: 1.6, hd: 0.8 },
      { t: 'wood', x: -7, z: -15, hw: 1.5, hd: 0.6 },
    ],
  },
  night: {
    name: 'Lantern night', W: 25, D: 19, night: true,
    obstacles: [
      { t: 'fire', x: 0, z: 0, r: 1.0 },
      { t: 'tree', x: -15, z: 10, r: 0.75, s: 1.25 },
      { t: 'tree', x: 16, z: -10, r: 0.8, s: 1.3 },
      { t: 'tree', x: 8, z: 13, r: 0.6, s: 1.0 },
      { t: 'banyan', x: -9, z: -8, r: 1.2, s: 0.95 },
      { t: 'hay', x: -20, z: -4, r: 1.45, hide: true },
      { t: 'hay', x: 20, z: 5, r: 1.45, hide: true },
      { t: 'hay', x: -5, z: -15.5, r: 1.45, hide: true },
      { t: 'hay', x: 6, z: 15.5, r: 1.45, hide: true },
      { t: 'well', x: 11, z: -3, r: 1.15 },
      pond(-2, 11, 3.6, 2.2),
      { t: 'pots', x: -12, z: 3, r: 0.8 },
      { t: 'pump', x: 5, z: -8, r: 0.35 },
      { t: 'lamp', x: -6, z: 4, r: 0.25 },
      { t: 'lamp', x: 7, z: 6, r: 0.25 },
      { t: 'lamp', x: 13, z: -12, r: 0.25 },
      { t: 'lamp', x: -14, z: -14, r: 0.25 },
      { t: 'lamp', x: -18, z: 13, r: 0.25 },
      { t: 'lamp', x: 18, z: 14, r: 0.25 },
      { t: 'bush', x: 21, z: -15, r: 1.2 },
      { t: 'bush', x: -21.5, z: 15, r: 1.2 },
      { t: 'cart', x: -17, z: -10, hw: 1.6, hd: 0.8 },
      { t: 'wood', x: 15, z: 3, hw: 0.6, hd: 1.5 },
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

export const hideSpots = (mapId) => MAPS[mapId].obstacles.filter((o) => o.hide);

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
export function maxSpeed(isChic, sprinting, dashing) {
  if (dashing) return C.DASH_SPEED;
  if (sprinting) return C.SPRINT;
  return isChic ? C.CHIC_RUN : C.RUN;
}

// Stamina update shared by client prediction and the server. st: {stam, stamT, spr}; wantSprint, moving: bool
export function stepStamina(st, wantSprint, moving, dt) {
  if (st.stam <= 0.01) st.tired = true;
  if (st.tired && st.stam >= C.STAM_MIN) st.tired = false;
  st.spr = wantSprint && moving && !st.tired && st.stam > 0;
  if (st.spr) { st.stam = Math.max(0, st.stam - C.STAM_DRAIN * dt); st.stamT = 0; }
  else { st.stamT = (st.stamT || 0) + dt; if (st.stamT > C.STAM_DELAY) st.stam = Math.min(C.STAM_MAX, st.stam + C.STAM_REGEN * dt); }
  return st.spr;
}

export const PHASE = { LOBBY: 0, COUNT: 1, PLAY: 2, CALL: 3, END: 4 };

// Player flag bits in snapshots
export const F = { CHIC: 1, FROZEN: 2, HIDDEN: 4, SPRINT: 8, DASH: 16, IMMUNE: 32, CAUGHT: 64, TOUCHED: 128, BOT: 256, CANCALL: 512, AWAY: 1024 };

export const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
