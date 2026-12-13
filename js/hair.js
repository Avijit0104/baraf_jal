// Hair made from the kid's own head, so it always fits the skull: a close cap cut from the scalp above a
// hairline (front, sides, back), lifted off the skin, with a closed edge. Girls add plaits (two, or one at
// the back), a ponytail, and ribbon bows. Pure arrays (no three.js), so it can be tested in Node.
//
// makeHair(body, style) -> [{ pos, nor, si, sw, idx, color, color2, pat, scale }, ...] in the body's bind space.
//   body: { pos, nor, idx, si, sw (4 per vertex, already in the merged skeleton's bone numbers),
//           bones (names, by number), eye: [x, y, z] (centre of the eyes) }
//   style: { cap: 'crop' | 'girl', color, ribbon, plaits: 0 | 1 | 2, pony: bool, tuft: bool }

const v3 = (a, i) => [a[i * 3], a[i * 3 + 1], a[i * 3 + 2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => t * t * (3 - 2 * t);

export function headFrame(body) {
  const head = body.bones.indexOf('Head');
  const n = body.pos.length / 3;
  const dom = new Int32Array(n);
  let cx = 0, cz = 0, cnt = 0, top = -1e9, low = 1e9;
  for (let i = 0; i < n; i++) {
    let b = -1, w = 0;
    for (let c = 0; c < 4; c++) if (body.sw[i * 4 + c] > w) { w = body.sw[i * 4 + c]; b = body.si[i * 4 + c]; }
    dom[i] = b;
    if (b === head) { const p = v3(body.pos, i); cx += p[0]; cz += p[2]; cnt++; top = Math.max(top, p[1]); low = Math.min(low, p[1]); }
  }
  cx /= cnt; cz /= cnt;
  const eye = body.eye;
  const f = Math.sign(eye[2] - cz) || 1; // which way the face looks along z
  // the head's size: from the eyes to the crown
  const up = top - eye[1];
  // half-widths of the skull at eye level and above (ears left out: they stick out further)
  let rx = 0, zf = -1e9, zb = 1e9;
  for (let i = 0; i < n; i++) {
    if (dom[i] !== head) continue;
    const p = v3(body.pos, i);
    if (p[1] > eye[1] + up * 0.35) { rx = Math.max(rx, Math.abs(p[0] - cx)); const z = (p[2] - cz) * f; zf = Math.max(zf, z); zb = Math.min(zb, z); }
  }
  // the skull's middle along z, and its half-depth
  const mid = (zf + zb) / 2;
  return { head, dom, cx, cz: cz + mid * f, f, eye, top, low, up, rx, rz: (zf - zb) / 2 };
}

// how high the hair comes down at this point of the head (by the angle around it: 0 = front, 1 = back)
function hairline(H, p, girl, fringe) {
  const a = Math.abs(Math.atan2(p[0] - H.cx, (p[2] - H.cz) * H.f)) / Math.PI;
  const e = H.eye[1], u = H.up;
  const front = e + u * (girl ? 0.5 : fringe ? 0.34 : 0.46);
  const side = e + u * (girl ? 0.12 : 0.22);
  const back = e - u * (girl ? 0.62 : 0.55);
  if (a < 0.5) return lerp(front, side, smooth(a / 0.5));
  return lerp(side, back, smooth((a - 0.5) / 0.5));
}

function cap(body, H, style) {
  const girl = style.cap === 'girl';
  const n = body.pos.length / 3;
  // signed height above the hairline (ears and the face stay bare)
  const sd = new Float32Array(n).fill(-1);
  for (let i = 0; i < n; i++) {
    if (H.dom[i] !== H.head) continue;
    const p = v3(body.pos, i);
    if (Math.abs(p[0] - H.cx) > H.rx * 1.02 && p[1] < H.eye[1] + H.up * 0.45) continue;
    sd[i] = p[1] - hairline(H, p, girl, style.fringe);
  }
  const pos = [], nor = [], si = [], sw = [], idx = [], base = [];
  const thick = H.up * (girl ? 0.1 : 0.16);
  // a vertex of the cap: a body vertex, or a point on a body edge (where the hairline cuts it)
  const lift = (p, nn) => {
    const h = Math.max(0, Math.min(1, (p[1] - H.eye[1]) / H.up));
    const fr = Math.max(0, (p[2] - H.cz) * H.f / H.rz);
    let t;
    if (girl) {
      t = thick * (0.5 + 0.5 * h);
      // the middle parting: a shallow groove from the forehead to the crown
      const dx = (p[0] - H.cx) / H.rx;
      t *= 1 - 0.55 * Math.exp(-(dx * dx) / 0.004) * Math.min(1, fr * 3);
    } else {
      // a boy's crop: short at the sides and back, fuller on the crown, a little more over the forehead
      t = thick * (0.3 + 1.1 * h * h);
      // soft locks on the crown, so it reads as hair and not a cap
      const ang = Math.atan2(p[0] - H.cx, (p[2] - H.cz) * H.f);
      t *= 1 + 0.18 * h * Math.sin(ang * 7 + h * 5);
      if (style.tuft) t *= 1 + 0.6 * fr * h;
    }
    return add(p, mul(nn, t));
  };
  const made = new Map();
  const put = (key, p, nn, s, w) => {
    if (made.has(key)) return made.get(key);
    const k = pos.length / 3;
    pos.push(...lift(p, nn)); nor.push(...nn); base.push(...p); si.push(...s); sw.push(...w);
    made.set(key, k);
    return k;
  };
  const vert = (i) => put('v' + i, v3(body.pos, i), norm(v3(body.nor, i)), body.si.slice(i * 4, i * 4 + 4), body.sw.slice(i * 4, i * 4 + 4));
  const cut = (a, b) => {
    const key = a < b ? 'e' + a + ',' + b : 'e' + b + ',' + a;
    const t = sd[a] / (sd[a] - sd[b]);
    const p = add(v3(body.pos, a), mul(sub(v3(body.pos, b), v3(body.pos, a)), t));
    const nn = norm(add(mul(v3(body.nor, a), 1 - t), mul(v3(body.nor, b), t)));
    const w = sd[a] > 0 ? a : b; // weights of the vertex inside
    return put(key, p, nn, body.si.slice(w * 4, w * 4 + 4), body.sw.slice(w * 4, w * 4 + 4));
  };
  for (let t = 0; t < body.idx.length; t += 3) {
    const tri = [body.idx[t], body.idx[t + 1], body.idx[t + 2]];
    const inside = tri.map((i) => sd[i] >= 0);
    const cnt = inside.filter(Boolean).length;
    if (cnt === 0) continue;
    // the hairline only cuts head triangles; anything touching a non-head vertex stays out
    if (tri.some((i) => sd[i] === -1 && H.dom[i] !== H.head)) continue;
    if (cnt === 3) { idx.push(vert(tri[0]), vert(tri[1]), vert(tri[2])); continue; }
    // clip the triangle to the inside of the hairline, keeping its winding
    const poly = [];
    for (let e = 0; e < 3; e++) {
      const a = tri[e], b = tri[(e + 1) % 3];
      if (inside[e]) poly.push(vert(a));
      if (inside[e] !== inside[(e + 1) % 3]) poly.push(cut(a, b));
    }
    for (let k = 1; k + 1 < poly.length; k++) idx.push(poly[0], poly[k], poly[k + 1]);
  }
  // close the edge: a wall from the lifted edge back down to (just above) the skin
  const edges = new Map();
  for (let t = 0; t < idx.length; t += 3) for (let e = 0; e < 3; e++) {
    const a = idx[t + e], b = idx[t + (e + 1) % 3], key = a < b ? a + ',' + b : b + ',' + a;
    edges.set(key, edges.has(key) ? null : [a, b]);
  }
  const low = new Map();
  const lowOf = (k) => {
    if (low.has(k)) return low.get(k);
    const p = base.slice(k * 3, k * 3 + 3), q = pos.slice(k * 3, k * 3 + 3);
    const r = add(p, mul(sub(q, p), 0.12));
    const j = pos.length / 3;
    pos.push(...r); nor.push(...nor.slice(k * 3, k * 3 + 3)); base.push(...p);
    si.push(...si.slice(k * 4, k * 4 + 4)); sw.push(...sw.slice(k * 4, k * 4 + 4));
    low.set(k, j);
    return j;
  };
  for (const e of edges.values()) {
    if (!e) continue;
    const [a, b] = e, la = lowOf(a), lb = lowOf(b);
    idx.push(b, a, la, b, la, lb);
  }
  return { pos, nor, si, sw, idx, color: style.color, pat: 'hair', scale: 1 };
}

// a boy's fringe: a row of short locks along the front hairline, falling onto the forehead
function fringe(out, body, H, style) {
  const n = style.fringe ? 6 : 4, e = H.eye[1], u = H.up;
  const front = e + u * (style.fringe ? 0.34 : 0.46);
  const head = [[H.head, 1]];
  for (let k = 0; k < n; k++) {
    const s = (k + 0.5) / n * 2 - 1; // -1..1 across the forehead
    const ang = s * 0.95;              // radians around the head
    const x = H.cx + Math.sin(ang) * H.rx * 1.02;
    const zf = Math.cos(ang) * H.rz * 1.04;
    const y = front + u * 0.09 + Math.abs(s) * u * 0.06 - (k % 2) * u * 0.03;
    const c = [x, y, H.cz + zf * H.f];
    const outw = [Math.sin(ang), 0, Math.cos(ang) * H.f];
    const dn = norm([Math.sin(ang) * 0.25 + (style.side || 0.25), -1, Math.cos(ang) * H.f * 0.35]);
    const side = norm(cross(dn, outw));
    blob(out, c, [side, dn, outw], [u * 0.17, u * 0.2, u * 0.08], head, 8, 5);
  }
}

// ---------------------------------------------------------------------------------------- plaits, bows
// an ellipsoid with radii r (along the frame's x, y, z), skinned to one or two bones
function blob(out, c, ax, r, bones, seg = 10, ring = 7) {
  const [X, Y, Z] = ax;
  const start = out.pos.length / 3;
  for (let i = 0; i <= ring; i++) {
    const th = (i / ring) * Math.PI, sy = Math.cos(th), sr = Math.sin(th);
    for (let j = 0; j < seg; j++) {
      const ph = (j / seg) * Math.PI * 2, sx = Math.cos(ph) * sr, sz = Math.sin(ph) * sr;
      const d = add(add(mul(X, sx * r[0]), mul(Y, sy * r[1])), mul(Z, sz * r[2]));
      const nn = norm(add(add(mul(X, sx / r[0]), mul(Y, sy / r[1])), mul(Z, sz / r[2])));
      out.pos.push(...add(c, d)); out.nor.push(...nn);
      out.si.push(bones[0][0], bones[1] ? bones[1][0] : 0, 0, 0);
      out.sw.push(bones[0][1], bones[1] ? bones[1][1] : 0, 0, 0);
    }
  }
  for (let i = 0; i < ring; i++) for (let j = 0; j < seg; j++) {
    const a = start + i * seg + j, b = start + i * seg + (j + 1) % seg, c2 = a + seg, d = b + seg;
    out.idx.push(a, c2, b, b, c2, d);
  }
}

function frameAt(dir) {
  const Y = norm(dir);
  const ref = Math.abs(Y[0]) < 0.9 ? [1, 0, 0] : [0, 0, 1];
  const Z = norm(cross(ref, Y)), X = cross(Y, Z);
  return [X, Y, Z];
}

function bow(out, c, side, back, s, bones) {
  // two loops and a knot, facing backwards
  const up = [0, 1, 0];
  for (const k of [-1, 1]) {
    const o = add(c, mul(side, k * s * 1.05));
    blob(out, o, [norm(add(mul(side, k), mul(up, 0.35))), up, back], [s * 1.0, s * 0.62, s * 0.32], bones, 8, 5);
  }
  blob(out, c, [side, up, back], [s * 0.38, s * 0.42, s * 0.38], bones, 8, 5);
}

function bodyBack(body, H, y) {
  // the furthest-back point of the neck and upper body at this height (in the face's z direction)
  let best = 1e9;
  for (let i = 0; i < body.pos.length / 3; i++) {
    const p = v3(body.pos, i);
    if (H.dom[i] === H.head || Math.abs(p[1] - y) > H.up * 0.12 || Math.abs(p[0] - H.cx) > H.rx * 0.9) continue;
    best = Math.min(best, (p[2] - H.cz) * H.f);
  }
  return best === 1e9 ? -H.rz : best;
}

// a tapered tube along points (a ponytail), skinned per ring
function tube(out, pts, radius, bonesAt, seg = 10) {
  const start = out.pos.length / 3;
  for (let k = 0; k < pts.length; k++) {
    const t = k / (pts.length - 1);
    const d = sub(pts[Math.min(k + 1, pts.length - 1)], pts[Math.max(k - 1, 0)]);
    const [X, , Z] = frameAt(d);
    const r = radius(t), bones = bonesAt(t);
    for (let j = 0; j < seg; j++) {
      const ph = (j / seg) * Math.PI * 2, nn = add(mul(X, Math.cos(ph)), mul(Z, Math.sin(ph)));
      out.pos.push(...add(pts[k], mul(nn, r))); out.nor.push(...nn);
      out.si.push(bones[0][0], bones[1] ? bones[1][0] : 0, 0, 0); out.sw.push(bones[0][1], bones[1] ? bones[1][1] : 0, 0, 0);
    }
  }
  for (let k = 0; k + 1 < pts.length; k++) for (let j = 0; j < seg; j++) {
    const a = start + k * seg + j, b = start + k * seg + (j + 1) % seg, c = a + seg, d = b + seg;
    out.idx.push(a, b, c, b, d, c);
  }
  // a rounded tip
  const last = pts[pts.length - 1], dir = norm(sub(last, pts[pts.length - 2]));
  blob(out, last, frameAt(dir), [radius(1), radius(1) * 1.4, radius(1)], bonesAt(1), seg, 5);
}

// the path of a braid or tail hanging from `anchor`, kept clear of the neck and back
function hangPath(body, H, anchor, sideSign, len, n, r0, swing = 0.12) {
  const P = [];
  for (let k = 0; k <= n; k++) {
    const t = k / n;
    const y = anchor[1] - len * t;
    const x = anchor[0] + sideSign * H.rx * swing * Math.sin(Math.min(1, t * 1.6) * Math.PI / 2);
    let z = (anchor[2] - H.cz) * H.f - H.rz * 0.12 * t; // z along the face's direction (more = further forward)
    z = Math.min(z, bodyBack(body, H, y) - r0 * 0.95);
    P.push([x, y, z]);
  }
  // smooth out the kinks where the path meets the neck and back (only ever moving it further back)
  for (let it = 0; it < 4; it++) for (let k = 1; k < n; k++) {
    P[k][0] = (P[k - 1][0] + P[k][0] * 2 + P[k + 1][0]) / 4;
    P[k][2] = Math.min(P[k][2], (P[k - 1][2] + P[k + 1][2]) / 2);
  }
  return P.map(([x, y, z]) => [x, y, H.cz + z * H.f]);
}

// one plait: leaf-shaped lobes leaning left and right in turn, getting thinner, then a band and a ribbon
function braid(hair, ribbon, body, H, anchor, sideSign, len, bonesTop, bonesLow, r0, opt = {}) {
  const lobes = opt.lobes || 9;
  const back = [0, 0, -H.f];
  const pts = hangPath(body, H, anchor, sideSign, len, lobes, r0);
  const step = len / lobes;
  for (let k = 0; k < lobes; k++) {
    const t = k / lobes;
    const c = mul(add(pts[k], pts[k + 1]), 0.5);
    const dir = norm(sub(pts[k + 1], pts[k]));
    const Zb = norm(sub(back, mul(dir, back[0] * dir[0] + back[1] * dir[1] + back[2] * dir[2])));
    const Xs = cross(dir, Zb);
    const lean = k % 2 ? 1 : -1;
    const Y = norm(add(dir, mul(Xs, lean * 0.5)));
    const X = norm(cross(Y, Zb));
    const r = r0 * (1 - 0.4 * t);
    const bones = t < 0.2 ? bonesTop : bonesLow(t);
    blob(hair, add(c, mul(Xs, -lean * r * 0.18)), [X, Y, Zb], [r * 0.78, step * 1.0, r * 0.66], bones);
  }
  const end = pts[lobes], last = norm(sub(pts[lobes], pts[lobes - 1]));
  blob(hair, add(end, mul(last, r0 * 0.45)), frameAt(last), [r0 * 0.38, r0 * 0.7, r0 * 0.34], bonesLow(1));
  if (ribbon) bow(ribbon, add(end, mul(back, r0 * 0.25)), [1, 0, 0], back, r0 * 1.05, bonesLow(1));
}

export function makeHair(body, style) {
  const H = headFrame(body);
  const parts = [cap(body, H, style)];
  if (style.cap === 'crop') fringe(parts[0], body, H, style);
  if (!style.plaits && !style.pony) return parts;
  const B = (name) => Math.max(0, body.bones.indexOf(name));
  const head = H.head, neck = B('neck_01'), spine = B('spine_03');
  const top = [[head, 1]];
  // lower down, the braid follows the neck and upper back more than the head
  const low = (t) => t < 0.5 ? [[head, 0.6], [neck, 0.4]] : [[neck, 0.5], [spine, 0.5]];
  const hair = { pos: [], nor: [], si: [], sw: [], idx: [], color: style.color, pat: 'hair', scale: 1 };
  const rib = { pos: [], nor: [], si: [], sw: [], idx: [], color: style.ribbon, pat: 'plain', scale: 10 };
  const r0 = H.up * 0.24;
  const e = H.eye[1], u = H.up;
  if (style.plaits === 2) {
    for (const s of [-1, 1]) {
      // from just behind and below the ear
      const ax = [H.cx + s * H.rx * 0.78, e - u * 0.05, H.cz - H.f * H.rz * 0.45];
      braid(hair, style.ribbon != null ? rib : null, body, H, ax, s, u * 2.0, top, low, r0, { lobes: 8 });
    }
  } else if (style.plaits === 1) {
    const ax = [H.cx, e - u * 0.25, H.cz - H.f * H.rz * 0.9];
    braid(hair, style.ribbon != null ? rib : null, body, H, ax, 0, u * 2.6, top, low, r0 * 1.15, { lobes: 11 });
  } else if (style.pony) {
    // tied high at the back of the head: a band, then a smooth tail
    const ax = [H.cx, e + u * 0.5, H.cz - H.f * H.rz * 1.02];
    blob(hair, ax, [[1, 0, 0], [0, 1, 0], [0, 0, 1]], [r0 * 0.85, r0 * 0.85, r0 * 0.75], top);
    const start = add(ax, [0, -r0 * 0.2, -H.f * r0 * 0.55]);
    const pts = hangPath(body, H, start, 0, u * 1.6, 10, r0 * 1.1, 0);
    pts[0] = start;
    tube(hair, pts, (t) => r0 * (0.75 + 0.55 * Math.sin(Math.min(1, t * 1.4) * Math.PI) - 0.5 * t), (t) => t < 0.6 ? top : [[head, 0.7], [neck, 0.3]]);
    if (style.ribbon != null) bow(rib, add(ax, [0, 0, -H.f * r0 * 0.6]), [1, 0, 0], [0, 0, -H.f], r0 * 0.85, top);
  }
  parts.push(hair);
  if (rib.pos.length) parts.push(rib);
  return parts;
}
