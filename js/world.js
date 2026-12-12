// The village field: ground, fence, trees, haystacks (hiding spots), well, pond, cart, huts and sky, for the
// day map and the lantern-night map. Almost everything static is merged into ONE vertex-coloured toon mesh,
// soft shadows and lantern light pools are painted into the ground texture, so the map costs a handful of
// draw calls on a phone.
import * as THREE from '../vendor/three.module.min.js';
import { mergeGeometries } from '../vendor/BufferGeometryUtils.js';
import { MAPS } from './shared/config.js';

let seed = 1;
const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
const rr = (a, b) => a + rnd() * (b - a);

const toonGrad = (() => {
  const d = new Uint8Array([120, 120, 190, 240, 255]);
  const t = new THREE.DataTexture(d, d.length, 1, THREE.RedFormat);
  t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
})();

// ---------------------------------------------------------------------------------- geometry helpers
class Bag {
  constructor() { this.list = []; }
  add(geo, color, { jitter = 0.06, pos, rot, scale, shade = true } = {}) {
    let g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.deleteAttribute('uv');
    if (scale) g.scale(...(Array.isArray(scale) ? scale : [scale, scale, scale]));
    if (rot) g.rotateX(rot[0] || 0).rotateY(rot[1] || 0).rotateZ(rot[2] || 0);
    if (pos) g.translate(pos[0], pos[1], pos[2]);
    const n = g.attributes.position.count, col = new Float32Array(n * 3), base = new THREE.Color(color), c = new THREE.Color();
    // one slightly different shade per face: a hand-painted, faceted look
    for (let i = 0; i < n; i += 3) {
      const k = 1 + (shade ? rr(-jitter, jitter) : 0);
      c.copy(base).multiplyScalar(k);
      for (let j = 0; j < 3 && i + j < n; j++) col.set([c.r, c.g, c.b], (i + j) * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.computeVertexNormals();
    this.list.push(g);
    return g;
  }
  mesh(mat) {
    if (!this.list.length) return new THREE.Group();
    const g = mergeGeometries(this.list, false);
    this.list.forEach((x) => x.dispose());
    return new THREE.Mesh(g, mat);
  }
}

function lumpy(geo, amt) {
  const p = geo.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const k = 1 + Math.sin(v.x * 7.1 + v.y * 3.3) * amt + Math.cos(v.z * 6.3 - v.y * 4.1) * amt;
    p.setXYZ(i, v.x * k, v.y * k, v.z * k);
  }
  return geo;
}

// ---------------------------------------------------------------------------------- props
function tree(bag, x, z, s, night) {
  const trunk = night ? 0x3a2a20 : 0x6b4a32;
  bag.add(new THREE.CylinderGeometry(0.28 * s, 0.42 * s, 3.2 * s, 7), trunk, { pos: [x, 1.6 * s, z] });
  bag.add(new THREE.CylinderGeometry(0.12 * s, 0.18 * s, 1.6 * s, 5), trunk, { pos: [x + 0.5 * s, 3.1 * s, z], rot: [0, 0, -0.7] });
  const greens = night ? [0x1f3a2a, 0x24452f, 0x1b3324] : [0x3f8a3a, 0x4fa043, 0x37783a, 0x5aab4a];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2, r = i ? 1.3 * s : 0;
    bag.add(lumpy(new THREE.IcosahedronGeometry(rr(1.3, 1.8) * s, 1), 0.06), greens[i % greens.length],
      { pos: [x + Math.cos(a) * r, (i ? 4.0 : 4.9) * s + rr(-0.3, 0.3), z + Math.sin(a) * r], jitter: 0.08 });
  }
}

function banyan(bag, x, z, s, night) {
  const trunk = night ? 0x3b2c22 : 0x7a5a40;
  bag.add(lumpy(new THREE.CylinderGeometry(0.75 * s, 1.15 * s, 3.4 * s, 9), 0.05), trunk, { pos: [x, 1.7 * s, z] });
  // hanging aerial roots
  for (let i = 0; i < 9; i++) {
    const a = rr(0, Math.PI * 2), r = rr(1.6, 3.4) * s;
    bag.add(new THREE.CylinderGeometry(0.05, 0.07, 3.6 * s, 4), trunk, { pos: [x + Math.cos(a) * r, 1.8 * s, z + Math.sin(a) * r] });
  }
  const greens = night ? [0x1c3626, 0x22412c] : [0x2f7a36, 0x3c8c3d, 0x4b9d45];
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2, r = i ? rr(2.2, 3.2) * s : 0;
    bag.add(lumpy(new THREE.IcosahedronGeometry(rr(1.8, 2.3) * s, 1), 0.07), greens[i % greens.length],
      { pos: [x + Math.cos(a) * r, rr(4.6, 5.4) * s, z + Math.sin(a) * r], scale: [1, 0.7, 1], jitter: 0.07 });
  }
}

function hay(x, z, r, night) {
  const bag = new Bag();
  const c = night ? 0x9a8550 : 0xe2bf5f;
  const g = lumpy(new THREE.SphereGeometry(r, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), 0.04);
  g.scale(1, 1.25, 1);
  bag.add(g, c, { jitter: 0.12 });
  bag.add(new THREE.ConeGeometry(r * 0.45, r * 0.9, 8), night ? 0x8a7445 : 0xcfa84d, { pos: [0, r * 1.35, 0], jitter: 0.1 });
  bag.add(new THREE.CylinderGeometry(0.05, 0.05, 0.8, 4), 0x6b4a32, { pos: [0, r * 1.85, 0] });
  // loose straw at the foot
  bag.add(new THREE.CylinderGeometry(r * 1.12, r * 1.2, 0.12, 14), night ? 0x8b7748 : 0xd9b45a, { pos: [0, 0.06, 0], jitter: 0.15 });
  const m = bag.mesh(propMat(night));
  m.position.set(x, 0, z);
  return m;
}

function well(bag, x, z, night) {
  const brick = night ? 0x6a3a30 : 0xb5543d;
  const ring = new THREE.CylinderGeometry(1.15, 1.2, 0.85, 16, 1, true);
  bag.add(ring, brick, { pos: [x, 0.42, z], jitter: 0.1 });
  bag.add(new THREE.CylinderGeometry(0.95, 0.95, 0.84, 16, 1, true), 0x5a3328, { pos: [x, 0.42, z], rot: [Math.PI, 0, 0] });
  bag.add(new THREE.TorusGeometry(1.08, 0.13, 6, 18), night ? 0x7d4b3c : 0xc9705a, { pos: [x, 0.86, z], rot: [Math.PI / 2, 0, 0] });
  bag.add(new THREE.CircleGeometry(0.95, 16), night ? 0x0b1a26 : 0x1f4e6b, { pos: [x, 0.3, z], rot: [-Math.PI / 2, 0, 0], shade: false });
  for (const sx of [-1, 1]) bag.add(new THREE.BoxGeometry(0.12, 1.7, 0.12), 0x5a3b26, { pos: [x + sx * 1.05, 1.5, z] });
  bag.add(new THREE.CylinderGeometry(0.06, 0.06, 2.3, 6), 0x5a3b26, { pos: [x, 2.3, z], rot: [0, 0, Math.PI / 2] });
  bag.add(new THREE.CylinderGeometry(0.17, 0.13, 0.28, 8), 0x8c8f94, { pos: [x + 0.3, 1.6, z] });
  bag.add(new THREE.CylinderGeometry(0.008, 0.008, 0.6, 3), 0xdddddd, { pos: [x + 0.3, 2.0, z] });
}

function pots(bag, x, z, night) {
  const c = night ? 0x7a3d25 : 0xc0623a;
  const P = [[0, 0, 0.42], [0.62, 0.1, 0.38], [-0.45, 0.45, 0.36], [0.12, -0.55, 0.35]];
  for (const [dx, dz, r] of P) {
    bag.add(new THREE.SphereGeometry(r, 10, 7), c, { pos: [x + dx, r * 0.9, z + dz], scale: [1, 0.9, 1], jitter: 0.08 });
    bag.add(new THREE.CylinderGeometry(r * 0.45, r * 0.55, r * 0.35, 10), night ? 0x6a3320 : 0xa94f2c, { pos: [x + dx, r * 1.7, z + dz] });
  }
  bag.add(new THREE.SphereGeometry(0.32, 10, 7), c, { pos: [x + 0.1, 1.05, z + 0.05], scale: [1, 0.9, 1] });
}

function pump(bag, x, z) {
  bag.add(new THREE.BoxGeometry(1.2, 0.12, 1.2), 0x9a9a92, { pos: [x, 0.06, z] });
  bag.add(new THREE.CylinderGeometry(0.11, 0.13, 1.1, 8), 0x2f5d50, { pos: [x, 0.6, z] });
  bag.add(new THREE.CylinderGeometry(0.05, 0.05, 0.45, 6), 0x2f5d50, { pos: [x, 0.95, z - 0.25], rot: [Math.PI / 2.4, 0, 0] });
  bag.add(new THREE.CylinderGeometry(0.035, 0.035, 0.9, 5), 0x2f5d50, { pos: [x, 1.25, z + 0.35], rot: [-0.9, 0, 0] });
}

function bush(bag, x, z, r, night) {
  const greens = night ? [0x1a3122, 0x203a28] : [0x3c7d34, 0x4a913f, 0x346c2f];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + rnd();
    bag.add(lumpy(new THREE.IcosahedronGeometry(r * rr(0.55, 0.8), 1), 0.08), greens[i % 3], { pos: [x + Math.cos(a) * r * 0.5, r * 0.55, z + Math.sin(a) * r * 0.5], jitter: 0.1 });
  }
}

function cart(bag, o, night) {
  const wood = night ? 0x4a3322 : 0x8a5f3a;
  const along = o.hw > o.hd;
  const L = Math.max(o.hw, o.hd) * 2, W = Math.min(o.hw, o.hd) * 2;
  const rot = along ? 0 : Math.PI / 2;
  const tx = (a, b) => (along ? [o.x + a, 0, o.z + b] : [o.x + b, 0, o.z + a]);
  let p = tx(0, 0); bag.add(new THREE.BoxGeometry(L, 0.12, W), wood, { pos: [p[0], 0.95, p[2]], rot: [0, rot, 0] });
  for (const s of [-1, 1]) {
    p = tx(0, s * W / 2); bag.add(new THREE.BoxGeometry(L, 0.35, 0.06), wood, { pos: [p[0], 1.15, p[2]], rot: [0, rot, 0] });
    p = tx(-L * 0.1, s * (W / 2 + 0.12));
    bag.add(new THREE.TorusGeometry(0.62, 0.07, 6, 16), 0x5a3b26, { pos: [p[0], 0.62, p[2]], rot: [0, along ? 0 : Math.PI / 2, 0] });
    bag.add(new THREE.CylinderGeometry(0.03, 0.03, 1.2, 4), 0x5a3b26, { pos: [p[0], 0.62, p[2]], rot: [Math.PI / 2, along ? 0 : Math.PI / 2, 0] });
  }
  p = tx(L / 2 + 0.9, 0); bag.add(new THREE.CylinderGeometry(0.05, 0.06, 2, 5), wood, { pos: [p[0], 0.75, p[2]], rot: [0, 0, along ? Math.PI / 2 - 0.25 : 0], scale: 1 });
  // straw load
  p = tx(0, 0); bag.add(lumpy(new THREE.BoxGeometry(L * 0.8, 0.45, W * 0.8, 3, 2, 2), 0.05), night ? 0x8b7748 : 0xdcb95c, { pos: [p[0], 1.25, p[2]], rot: [0, rot, 0], jitter: 0.12 });
}

function woodpile(bag, o, night) {
  const c = night ? 0x4b3424 : 0x8e6440, cut = night ? 0x7a6040 : 0xd4a66a;
  const along = o.hw > o.hd, L = Math.max(o.hw, o.hd) * 2;
  for (let row = 0; row < 3; row++) for (let i = 0; i < 4 - row; i++) {
    const off = (i - (3 - row) / 2) * 0.32, y = 0.16 + row * 0.27;
    const pos = along ? [o.x, y, o.z + off] : [o.x + off, y, o.z];
    bag.add(new THREE.CylinderGeometry(0.15, 0.15, L, 7), c, { pos, rot: along ? [0, 0, Math.PI / 2] : [Math.PI / 2, 0, 0], jitter: 0.1 });
  }
  bag.add(new THREE.BoxGeometry(0.02, 0.02, 0.02), cut);
}

function lamp(bag, x, z) {
  bag.add(new THREE.CylinderGeometry(0.06, 0.08, 2.6, 6), 0x3b2a1e, { pos: [x, 1.3, z] });
  bag.add(new THREE.BoxGeometry(0.5, 0.05, 0.05), 0x3b2a1e, { pos: [x + 0.22, 2.55, z] });
  bag.add(new THREE.ConeGeometry(0.2, 0.16, 6), 0x2a2018, { pos: [x + 0.45, 2.5, z] });
}

function hut(bag, x, z, s, ang, night) {
  const wall = night ? 0x6a5040 : 0xc79a6a, roof = night ? 0x5a4a30 : 0xa88848;
  const g = new THREE.CylinderGeometry(2.2 * s, 2.3 * s, 2.2 * s, 10);
  bag.add(g, wall, { pos: [x, 1.1 * s, z], jitter: 0.05 });
  bag.add(lumpy(new THREE.ConeGeometry(3.1 * s, 2.4 * s, 10), 0.03), roof, { pos: [x, 3.3 * s, z], jitter: 0.1 });
  bag.add(new THREE.BoxGeometry(0.9 * s, 1.5 * s, 0.1), night ? 0x2a1d14 : 0x5a3b26, { pos: [x + Math.sin(ang) * 2.25 * s, 0.75 * s, z + Math.cos(ang) * 2.25 * s], rot: [0, ang, 0] });
}

function palm(bag, x, z, s, night) {
  let px = x, py = 0, lean = rr(-0.25, 0.25);
  for (let i = 0; i < 6; i++) {
    bag.add(new THREE.CylinderGeometry(0.16 * s, 0.2 * s, 1.2 * s, 6), night ? 0x3d3226 : 0x8a7355, { pos: [px, py + 0.6 * s, z], rot: [0, 0, lean], jitter: 0.12 });
    px += -Math.sin(lean) * 1.1 * s; py += Math.cos(lean) * 1.1 * s;
  }
  const leaf = night ? 0x1d3a26 : 0x3f8f3a;
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    bag.add(new THREE.ConeGeometry(0.28 * s, 2.6 * s, 4), leaf, { pos: [px + Math.cos(a) * 1.0 * s, py - 0.2 * s, z + Math.sin(a) * 1.0 * s], rot: [Math.sin(a) * 1.9, 0, -Math.cos(a) * 1.9], scale: [1, 1, 0.25] });
  }
}

function banana(bag, x, z, night) {
  bag.add(new THREE.CylinderGeometry(0.14, 0.2, 2.2, 6), night ? 0x2f4a2a : 0x7a9a4a, { pos: [x, 1.1, z] });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    bag.add(new THREE.BoxGeometry(0.5, 0.03, 1.8), night ? 0x1f4a2a : 0x56a83f, { pos: [x + Math.cos(a) * 0.7, 2.3, z + Math.sin(a) * 0.7], rot: [0.5, -a + Math.PI / 2, 0] });
  }
}

// ---------------------------------------------------------------------------------- materials
const mats = {};
function propMat(night) {
  const k = night ? 'pn' : 'pd';
  if (!mats[k]) mats[k] = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: toonGrad });
  return mats[k];
}

function groundTexture(map) {
  const { W, D, night, obstacles } = map;
  const GW = W + 22, GD = D + 18, px = 10;
  const cw = Math.round(GW * 2 * px), chh = Math.round(GD * 2 * px);
  const c = document.createElement('canvas'); c.width = cw; c.height = chh;
  const x = c.getContext('2d');
  const toC = (wx, wz) => [(wx + GW) * px, (wz + GD) * px];
  x.fillStyle = night ? '#4f7a58' : '#78b24c'; x.fillRect(0, 0, cw, chh);
  // grass noise
  for (let i = 0; i < 9000; i++) {
    const g = night ? `rgba(${rr(50, 90) | 0},${rr(90, 130) | 0},${rr(70, 100) | 0},0.35)` : `rgba(${rr(80, 140) | 0},${rr(150, 200) | 0},${rr(50, 90) | 0},0.35)`;
    x.fillStyle = g; const s = rr(2, 7);
    x.fillRect(rr(0, cw), rr(0, chh), s, s * rr(0.4, 1));
  }
  // the playing field: trampled, sandier grass
  let [fx, fz] = toC(-W, -D);
  const grd = x.createRadialGradient(cw / 2, chh / 2, 20, cw / 2, chh / 2, W * px * 1.1);
  grd.addColorStop(0, night ? 'rgba(130,125,100,0.55)' : 'rgba(205,175,110,0.65)');
  grd.addColorStop(0.7, night ? 'rgba(110,115,90,0.35)' : 'rgba(180,170,95,0.35)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = grd; x.fillRect(fx, fz, W * 2 * px, D * 2 * px);
  // dirt patches
  for (let i = 0; i < 60; i++) {
    const [a, b] = toC(rr(-W, W), rr(-D, D));
    const r = rr(10, 40), g2 = x.createRadialGradient(a, b, 1, a, b, r);
    g2.addColorStop(0, night ? 'rgba(80,70,50,0.35)' : 'rgba(196,160,98,0.45)'); g2.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g2; x.beginPath(); x.arc(a, b, r, 0, 7); x.fill();
  }
  // soft shadows and light pools
  const blob = (wx, wz, r, col) => {
    const [a, b] = toC(wx, wz), g3 = x.createRadialGradient(a, b, 1, a, b, r * px);
    g3.addColorStop(0, col); g3.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g3; x.beginPath(); x.arc(a, b, r * px, 0, 7); x.fill();
  };
  const sh = night ? 'rgba(0,0,0,0.35)' : 'rgba(20,50,10,0.42)';
  const so = night ? [0, 0] : [0.9, 0.6]; // the afternoon sun throws shadows a little to one side
  for (const o of obstacles) {
    if (o.t === 'tree') blob(o.x + so[0] * 2, o.z + so[1] * 2, 4.2 * o.s, sh);
    if (o.t === 'banyan') blob(o.x + so[0] * 2, o.z + so[1] * 2, 6.5 * o.s, sh);
    if (o.t === 'hay' || o.t === 'well' || o.t === 'bush' || o.t === 'pots') blob(o.x + so[0] * 0.6, o.z + so[1] * 0.6, o.r * 1.8 + 0.6, sh);
    if (o.t === 'cart' || o.t === 'wood') blob(o.x + so[0] * 0.5, o.z + so[1] * 0.5, Math.max(o.hw, o.hd) * 1.4, sh);
    if (o.t === 'pond') {
      const [a, b] = toC(o.x, o.z);
      x.fillStyle = night ? '#2d2a1e' : '#8a7448';
      x.beginPath(); x.ellipse(a, b, (o.rx + 0.7) * px, (o.rz + 0.6) * px, 0, 0, 7); x.fill();
    }
  }
  if (night) for (const o of obstacles) {
    if (o.t === 'lamp') { blob(o.x + 0.45, o.z, 6, 'rgba(255,190,90,0.55)'); blob(o.x + 0.45, o.z, 2.5, 'rgba(255,220,140,0.5)'); }
    if (o.t === 'fire') { blob(o.x, o.z, 9, 'rgba(255,150,60,0.55)'); blob(o.x, o.z, 3.5, 'rgba(255,200,110,0.6)'); }
  }
  // the fence line
  x.strokeStyle = night ? 'rgba(0,0,0,0.3)' : 'rgba(70,60,30,0.3)'; x.lineWidth = 6;
  x.strokeRect(fx, fz, W * 2 * px, D * 2 * px);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return { t, GW, GD };
}

function glowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,240,200,1)'); g.addColorStop(0.25, 'rgba(255,200,110,0.6)'); g.addColorStop(1, 'rgba(255,150,50,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

// ---------------------------------------------------------------------------------- the world
export class World {
  constructor(scene, mapId) {
    this.scene = scene;
    this.root = new THREE.Group();
    scene.add(this.root);
    this.build(mapId);
  }

  build(mapId) {
    this.mapId = mapId;
    const map = MAPS[mapId], night = map.night;
    seed = mapId === 'day' ? 7 : 11;
    const R = this.root;
    this.hay = []; this.anim = [];
    // sky and fog
    this.scene.background = new THREE.Color(night ? 0x0b1430 : 0x9fd3f0);
    this.scene.fog = new THREE.Fog(night ? 0x16224a : 0xbfe0ee, night ? 30 : 45, night ? 90 : 120);
    R.add(sky(night));
    // light
    const hemi = new THREE.HemisphereLight(night ? 0x7f97d6 : 0xdff1ff, night ? 0x2a2a20 : 0x7a6a40, night ? 1.7 : 1.25);
    const sun = new THREE.DirectionalLight(night ? 0xa9bfff : 0xffe7c2, night ? 1.5 : 2.1);
    sun.position.set(night ? -20 : -25, 30, night ? 10 : -18);
    R.add(hemi, sun);
    // ground
    const { t, GW, GD } = groundTexture(map);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(GW * 2, GD * 2), new THREE.MeshLambertMaterial({ map: t }));
    ground.rotation.x = -Math.PI / 2;
    R.add(ground);
    const far = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshBasicMaterial({ color: night ? 0x1f3424 : 0x5f9a3e }));
    far.rotation.x = -Math.PI / 2; far.position.y = -0.05;
    R.add(far);
    // props
    const bag = new Bag();
    for (const o of map.obstacles) {
      if (o.t === 'tree') tree(bag, o.x, o.z, o.s, night);
      else if (o.t === 'banyan') banyan(bag, o.x, o.z, o.s, night);
      else if (o.t === 'hay') { const h = hay(o.x, o.z, o.r, night); R.add(h); this.hay.push(h); }
      else if (o.t === 'well') well(bag, o.x, o.z, night);
      else if (o.t === 'pots') pots(bag, o.x, o.z, night);
      else if (o.t === 'pump') pump(bag, o.x, o.z);
      else if (o.t === 'bush') bush(bag, o.x, o.z, o.r, night);
      else if (o.t === 'cart') cart(bag, o, night);
      else if (o.t === 'wood') woodpile(bag, o, night);
      else if (o.t === 'lamp') lamp(bag, o.x, o.z);
      else if (o.t === 'pond') R.add(this.pond(o, night, bag));
      else if (o.t === 'fire') R.add(this.fire(o, bag));
    }
    // bamboo fence round the field
    const { W, D } = map;
    const bam = night ? 0x6a6040 : 0xc9b56a;
    const post = (x, z) => bag.add(new THREE.CylinderGeometry(0.06, 0.07, 1.25, 5), bam, { pos: [x, 0.62, z] });
    for (let x = -W; x <= W + 0.01; x += 2) { post(x, -D - 0.3); post(x, D + 0.3); }
    for (let z = -D + 2; z <= D - 1.99; z += 2) { post(-W - 0.3, z); post(W + 0.3, z); }
    for (const y of [0.45, 0.95]) {
      for (const s of [-1, 1]) {
        bag.add(new THREE.CylinderGeometry(0.045, 0.045, W * 2 + 0.6, 5), bam, { pos: [0, y, s * (D + 0.3)], rot: [0, 0, Math.PI / 2] });
        bag.add(new THREE.CylinderGeometry(0.045, 0.045, D * 2 + 0.6, 5), bam, { pos: [s * (W + 0.3), y, 0], rot: [Math.PI / 2, 0, 0] });
      }
    }
    // the village round the field
    const ring = [];
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2 + rr(-0.08, 0.08);
      const ex = Math.cos(a), ez = Math.sin(a);
      const k = 1 / Math.max(Math.abs(ex) / (W + 7), Math.abs(ez) / (D + 7));
      ring.push([ex * k + rr(-2, 2), ez * k + rr(-2, 2), a]);
    }
    ring.forEach(([x, z, a], i) => {
      const kind = i % 4;
      if (kind === 0) hut(bag, x * 1.08, z * 1.08, rr(0.85, 1.05), Math.atan2(-x, -z), night);
      else if (kind === 1) palm(bag, x, z, rr(0.9, 1.15), night);
      else if (kind === 2) banana(bag, x * 0.98, z * 0.98, night);
      else tree(bag, x * 1.15, z * 1.15, rr(0.9, 1.3), night);
    });
    for (let i = 0; i < 40; i++) { // distant tree line
      const a = (i / 40) * Math.PI * 2, r = rr(52, 62);
      tree(bag, Math.cos(a) * r, Math.sin(a) * r * 0.85, rr(1.4, 2.0), night);
    }
    R.add(bag.mesh(propMat(night)));
    if (night) this.nightExtras(map);
  }

  pond(o, night, bag) {
    const g = new THREE.CircleGeometry(1, 32);
    g.scale(o.rx, o.rz, 1);
    const m = new THREE.ShaderMaterial({
      uniforms: { t: { value: 0 }, deep: { value: new THREE.Color(night ? 0x0a1c2c : 0x2a7a9a) }, light: { value: new THREE.Color(night ? 0x2a4a6a : 0x8fd6e8) } },
      vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform float t; uniform vec3 deep; uniform vec3 light; varying vec2 vP;
        void main(){ float w = sin(vP.x*3.0+t*1.3)*sin(vP.y*4.0-t*1.1) + sin((vP.x+vP.y)*6.0+t*2.0)*0.5;
          float k = smoothstep(0.6, 1.2, w); gl_FragColor = vec4(mix(deep, light, 0.25 + k*0.5), 1.0); }`,
    });
    this.anim.push((t) => { m.uniforms.t.value = t; });
    const mesh = new THREE.Mesh(g, m);
    mesh.rotation.x = -Math.PI / 2; mesh.position.set(o.x, 0.03, o.z);
    // reeds and lotus leaves
    for (let i = 0; i < 14; i++) {
      const a = rr(0, Math.PI * 2);
      bag.add(new THREE.ConeGeometry(0.05, rr(0.6, 1.1), 3), night ? 0x2c4a2a : 0x5c9a3a, { pos: [o.x + Math.cos(a) * (o.rx + 0.2), 0.4, o.z + Math.sin(a) * (o.rz + 0.2)] });
    }
    for (let i = 0; i < 5; i++) {
      bag.add(new THREE.CircleGeometry(0.35, 8), night ? 0x1f4a2a : 0x3f9a3a, { pos: [o.x + rr(-o.rx, o.rx) * 0.6, 0.05, o.z + rr(-o.rz, o.rz) * 0.6], rot: [-Math.PI / 2, 0, 0] });
    }
    return mesh;
  }

  fire(o, bag) {
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      bag.add(new THREE.DodecahedronGeometry(0.22), 0x6a6460, { pos: [o.x + Math.cos(a) * 0.85, 0.12, o.z + Math.sin(a) * 0.85] });
    }
    for (let i = 0; i < 4; i++) bag.add(new THREE.CylinderGeometry(0.08, 0.08, 1.2, 5), 0x3a2618, { pos: [o.x, 0.18, o.z], rot: [Math.PI / 2, (i / 4) * Math.PI, 0] });
    const g = new THREE.ConeGeometry(0.55, 1.6, 8, 4, true);
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { t: { value: 0 } },
      vertexShader: `uniform float t; varying float vY; void main(){ vec3 p = position; vY = (p.y + 0.8) / 1.6;
        p.x += sin(t*9.0 + p.y*6.0) * 0.08 * vY; p.z += cos(t*7.0 + p.y*5.0) * 0.08 * vY;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p,1.0); }`,
      fragmentShader: `varying float vY; void main(){ vec3 c = mix(vec3(1.0,0.85,0.35), vec3(1.0,0.25,0.05), vY);
        gl_FragColor = vec4(c, (1.0 - vY) * 0.9); }`,
    });
    const flame = new THREE.Mesh(g, m);
    flame.position.set(o.x, 0.95, o.z);
    const inner = flame.clone(); inner.scale.set(0.6, 0.75, 0.6); inner.position.y = 0.75;
    this.anim.push((t) => { m.uniforms.t.value = t; flame.scale.y = 1 + Math.sin(t * 11) * 0.08; });
    const grp = new THREE.Group(); grp.add(flame, inner);
    const light = new THREE.PointLight(0xff9a4a, 30, 16, 1.6);
    light.position.set(o.x, 1.6, o.z);
    this.anim.push((t) => { light.intensity = 26 + Math.sin(t * 13) * 3 + Math.sin(t * 7.3) * 3; });
    grp.add(light);
    return grp;
  }

  nightExtras(map) {
    const tex = glowTexture();
    // lantern glows (one draw call for all of them)
    const pts = [];
    for (const o of map.obstacles) if (o.t === 'lamp') pts.push(o.x + 0.45, 2.35, o.z);
    for (const o of map.obstacles) if (o.t === 'fire') pts.push(o.x, 1.2, o.z);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const glow = new THREE.Points(g, new THREE.PointsMaterial({ map: tex, size: 3.2, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xffc070 }));
    this.root.add(glow);
    // lantern boxes
    const bag = new Bag();
    for (const o of map.obstacles) if (o.t === 'lamp') bag.add(new THREE.BoxGeometry(0.22, 0.28, 0.22), 0xffd27a, { pos: [o.x + 0.45, 2.3, o.z], shade: false });
    this.root.add(bag.mesh(new THREE.MeshBasicMaterial({ vertexColors: true })));
    // fireflies
    const N = 70, fp = new Float32Array(N * 3), ph = new Float32Array(N);
    for (let i = 0; i < N; i++) { fp.set([rr(-map.W - 5, map.W + 5), rr(0.5, 3), rr(-map.D - 5, map.D + 5)], i * 3); ph[i] = rr(0, 6.28); }
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.BufferAttribute(fp, 3));
    fg.setAttribute('phase', new THREE.BufferAttribute(ph, 1));
    const fm = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { t: { value: 0 }, map: { value: tex } },
      vertexShader: `uniform float t; attribute float phase; varying float a; void main(){ vec3 p = position;
        p.x += sin(t*0.5 + phase)*1.5; p.y += sin(t*0.9 + phase*2.0)*0.4; p.z += cos(t*0.4 + phase)*1.5;
        a = 0.5 + 0.5*sin(t*3.0 + phase*5.0); vec4 mv = modelViewMatrix * vec4(p,1.0);
        gl_PointSize = 90.0 / -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform sampler2D map; varying float a; void main(){ vec4 c = texture2D(map, gl_PointCoord);
        gl_FragColor = vec4(vec3(0.75,1.0,0.45) * c.a * a, c.a * a); }`,
    });
    this.anim.push((t) => { fm.uniforms.t.value = t; });
    this.root.add(new THREE.Points(fg, fm));
  }

  // (haystacks could rustle when told something is inside; Baraf Jal has no hiding, so this stays still)
  update(t, occupied) {
    for (const f of this.anim) f(t);
    this.hay.forEach((h, i) => {
      const o = occupied[i];
      const k = o ? Math.sin(t * 17 + i) * 0.025 * (Math.sin(t * 2.3 + i) > 0.3 ? 1 : 0.15) : 0;
      h.scale.set(1 + k, 1 - k * 0.6, 1 + k);
      h.rotation.y = k * 0.6;
    });
  }

  dispose() {
    this.root.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material && o.material.map) o.material.map.dispose(); });
    this.scene.remove(this.root);
  }
}

function sky(night) {
  const g = new THREE.SphereGeometry(300, 24, 12);
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color(night ? 0x050a1e : 0x4aa6e6) }, mid: { value: new THREE.Color(night ? 0x142048 : 0xa8dcf2) }, hor: { value: new THREE.Color(night ? 0x2a2a48 : 0xffe9c2) } },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 hor; varying vec3 vP;
      float h(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,45.164)))*43758.5453); }
      void main(){ float y = vP.y; vec3 c = y > 0.15 ? mix(mid, top, smoothstep(0.15, 0.8, y)) : mix(hor, mid, smoothstep(-0.05, 0.15, y));
      ${night ? 'vec3 q = floor(vP * 160.0); float s = step(0.996, h(q)) * smoothstep(0.05, 0.4, y); c += vec3(s);' : ''}
      gl_FragColor = vec4(c, 1.0); }`,
  });
  const s = new THREE.Mesh(g, m);
  const grp = new THREE.Group(); grp.add(s);
  if (night) { // the moon
    const mc = document.createElement('canvas'); mc.width = mc.height = 128;
    const x = mc.getContext('2d'), gr = x.createRadialGradient(64, 64, 20, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,250,230,1)'); gr.addColorStop(0.42, 'rgba(255,250,230,1)'); gr.addColorStop(0.5, 'rgba(200,210,255,0.35)'); gr.addColorStop(1, 'rgba(150,170,255,0)');
    x.fillStyle = gr; x.fillRect(0, 0, 128, 128);
    const moon = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(mc), fog: false, depthWrite: false }));
    moon.position.set(-120, 110, 90); moon.scale.setScalar(55);
    grp.add(moon);
  } else {
    // a few soft clouds
    const cc = document.createElement('canvas'); cc.width = 128; cc.height = 64;
    const x = cc.getContext('2d');
    for (let i = 0; i < 7; i++) { const g2 = x.createRadialGradient(20 + i * 15, 36 - Math.sin(i) * 8, 2, 20 + i * 15, 36 - Math.sin(i) * 8, 22); g2.addColorStop(0, 'rgba(255,255,255,0.9)'); g2.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g2; x.fillRect(0, 0, 128, 64); }
    const ct = new THREE.CanvasTexture(cc);
    for (let i = 0; i < 9; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: ct, fog: false, depthWrite: false, transparent: true, opacity: 0.85 }));
      const a = (i / 9) * Math.PI * 2;
      sp.position.set(Math.cos(a) * 200, rr(50, 90), Math.sin(a) * 200); sp.scale.set(rr(60, 90), rr(25, 35), 1);
      grp.add(sp);
    }
  }
  return grp;
}
