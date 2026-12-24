// Smooth drawing of the other kids over a bumpy phone network (same file in Chiclet and Baraf Jal).
//
// Why: a friend's position reaches you in two hops (their phone -> room -> your phone) and phone networks deliver
// messages unevenly: two at once, then nothing for a while. If each position is filed under the moment it ARRIVED,
// every bunch shows up as a stop-then-jump. So the room stamps each snapshot with its own clock (ts, ms) and gives
// every kid's entry an age (ms): for a friend, how long ago their phone was really there (worked out from the
// phone's own send times); for a bot, 0. Here each position is filed under that real moment, repeats are dropped,
// and the kids are drawn a short moment in the past, between two real positions. That moment grows by itself
// when the network gets bumpy and shrinks back when it calms down.

export class RoomClock {
  constructor() { this.off = null; this.jit = 0.06; }
  // ts: the room's clock (s) in a snapshot that arrived at local time `local` (s). Late arrivals are ignored:
  // the earliest arrival tells us the room's clock best. Drifts back slowly in case the clocks wander.
  sample(ts, local) {
    const off = ts - local;
    if (this.off === null || off > this.off) this.off = off;
    else this.off += (off - this.off) * 0.01;
  }
  now(local) { return local + (this.off === null ? 0 : this.off); }
  // how late the newest positions are when they get here (s): quick to grow, slow to shrink
  late(l) { if (isFinite(l)) this.jit += (l - this.jit) * (l > this.jit ? 0.25 : 0.004); }
  delay() { return Math.min(0.3, Math.max(0.08, this.jit + 0.035)); }
}

// file a position {t, x, z, ry, sp} under its real moment; repeats and out-of-order ones are skipped
export function pushSample(buf, s, max = 14) {
  const last = buf[buf.length - 1];
  if (last && s.t <= last.t + 1e-4) return false;
  buf.push(s);
  if (buf.length > max) buf.shift();
  return true;
}

const TAU = Math.PI * 2;
const lerpAngle = (a, b, k) => { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return a + d * k; };

// where the kid was at time rt (room clock, s): between the two positions around it, or a little ahead of the
// newest (at most `ahead` s, along its last direction) if the next one is late, so a short gap never freezes them
export function sampleAt(buf, rt, out, ahead = 0.12) {
  const n = buf.length;
  if (!n) return false;
  const b = buf[n - 1];
  if (rt >= b.t) {
    const a = n > 1 ? buf[n - 2] : null;
    const gap = a ? b.t - a.t : 0;
    const k = a && gap > 0.01 && gap < 0.35 ? Math.min(rt - b.t, ahead) / gap : 0;
    out.x = b.x + (a ? (b.x - a.x) * k : 0); out.z = b.z + (a ? (b.z - a.z) * k : 0);
    out.ry = b.ry; out.sp = b.sp;
    return true;
  }
  if (rt <= buf[0].t) { const a = buf[0]; out.x = a.x; out.z = a.z; out.ry = a.ry; out.sp = a.sp; return true; }
  let i = n - 2;
  while (i > 0 && buf[i].t > rt) i--;
  const a = buf[i], c = buf[i + 1];
  const k = c.t > a.t ? (rt - a.t) / (c.t - a.t) : 1;
  out.x = a.x + (c.x - a.x) * k; out.z = a.z + (c.z - a.z) * k;
  out.ry = lerpAngle(a.ry, c.ry, k); out.sp = a.sp + (c.sp - a.sp) * k;
  return true;
}

// Room side: when was this phone really at the position it just sent? The phone sends its own clock (c, ms) with
// every move; the smallest (arrival - c) seen is the fastest trip, so c + that is a steady stamp that doesn't
// wobble when messages bunch up on the way. Returns the stamp (room ms) and keeps what it needs on `p`.
export function stampMove(p, c, t) {
  if (typeof c !== 'number' || !isFinite(c)) { p.mvAt = t; p.mvEl = null; return t; }
  const d = t - c;
  if (p.cOff === undefined || p.cOff === null || d < p.cOff || d - p.cOff > 5000) p.cOff = d;
  else p.cOff += (d - p.cOff) * 0.01;
  const at = Math.min(t, c + p.cOff);
  // time since this phone's previous move, by its own clock (bunched messages keep their real spacing)
  p.mvEl = p.lastC !== undefined && p.lastC !== null && c > p.lastC ? (c - p.lastC) / 1000 : null;
  p.lastC = c;
  p.mvAt = at;
  return at;
}

// the age (ms) to put in a snapshot for this player: bots and anyone whose phone has gone quiet (frozen, waiting,
// or the room placed them) are "now"
export function moveAge(p, t) {
  if (p.bot || !p.mvAt || t - p.mvAt > 400) return 0;
  return Math.max(0, Math.round(t - p.mvAt));
}
