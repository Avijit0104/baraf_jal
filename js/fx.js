// Small effects shared by Chiclet and Baraf Jal: dust when kids sprint, stars on a catch, ice shards and glints on a
// freeze, water drops on a melt, and rings on the ground. Two pooled point clouds (one draw call each: soft puffs,
// and glowing sparkles) plus three reused ground rings, so the whole lot costs a few draw calls on a phone.
// Keep this file the same in both games.
import * as THREE from '../vendor/three.module.min.js';

const CELLS = 3; // texture cells: 0 soft puff, 1 five-pointed star, 2 four-pointed sparkle

function atlas() {
  const c = document.createElement('canvas'); c.width = 64 * CELLS; c.height = 64;
  const x = c.getContext('2d');
  // 0: a soft round puff
  let g = x.createRadialGradient(32, 32, 0, 32, 32, 31);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.45, 'rgba(255,255,255,0.6)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  // 1: a cartoon star with a soft glow
  x.save(); x.translate(96, 33);
  g = x.createRadialGradient(0, 0, 0, 0, 0, 31);
  g.addColorStop(0, 'rgba(255,255,255,0.7)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(-32, -33, 64, 64);
  x.fillStyle = '#fff'; x.beginPath();
  for (let i = 0; i < 10; i++) { const r = i % 2 ? 9 : 22, a = (i / 10) * Math.PI * 2 - Math.PI / 2; x.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
  x.closePath(); x.fill(); x.restore();
  // 2: a four-pointed sparkle (ice glints)
  x.save(); x.translate(160, 32);
  g = x.createRadialGradient(0, 0, 0, 0, 0, 12);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.beginPath(); x.arc(0, 0, 12, 0, 7); x.fill();
  x.fillStyle = '#fff';
  for (let i = 0; i < 4; i++) { x.rotate(Math.PI / 2); x.beginPath(); x.moveTo(-3.5, 0); x.lineTo(0, -30); x.lineTo(3.5, 0); x.closePath(); x.fill(); }
  x.restore();
  return new THREE.CanvasTexture(c);
}

const rgb = (hex) => [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];

const VS = `uniform float scale; attribute vec3 acol; attribute float asize; attribute float aalpha; attribute float acell;
varying vec3 vC; varying float vA; varying float vCell;
void main(){ vC = acol; vA = aalpha; vCell = acell; vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aalpha > 0.001 ? min(asize * scale / max(0.2, -mv.z), 256.0) : 0.0; gl_Position = projectionMatrix * mv; }`;
const FS = `uniform sampler2D map; varying vec3 vC; varying float vA; varying float vCell;
void main(){ vec2 uv = vec2((gl_PointCoord.x + vCell) / ${CELLS}.0, 1.0 - gl_PointCoord.y); vec4 t = texture2D(map, uv);
  float a = t.a * vA; if (a < 0.01) discard; gl_FragColor = vec4(vC * t.rgb, a); }`;

class Pool {
  constructor(n, tex, additive) {
    this.n = n; this.next = 0; this.alive = 0;
    this.pos = new Float32Array(n * 3); this.col = new Float32Array(n * 3);
    this.size = new Float32Array(n); this.alpha = new Float32Array(n); this.cell = new Float32Array(n);
    this.vel = new Float32Array(n * 3); this.t = new Float32Array(n); this.life = new Float32Array(n);
    this.s0 = new Float32Array(n); this.grow = new Float32Array(n); this.a0 = new Float32Array(n);
    this.grav = new Float32Array(n); this.drag = new Float32Array(n);
    const g = this.geo = new THREE.BufferGeometry();
    const at = (arr, k) => { const a = new THREE.BufferAttribute(arr, k); a.setUsage(THREE.DynamicDrawUsage); return a; };
    g.setAttribute('position', at(this.pos, 3)); g.setAttribute('acol', at(this.col, 3));
    g.setAttribute('asize', at(this.size, 1)); g.setAttribute('aalpha', at(this.alpha, 1)); g.setAttribute('acell', at(this.cell, 1));
    this.mat = new THREE.ShaderMaterial({ uniforms: { map: { value: tex }, scale: { value: 400 } }, vertexShader: VS, fragmentShader: FS,
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending });
    this.pts = new THREE.Points(g, this.mat);
    this.pts.frustumCulled = false; this.pts.renderOrder = 4;
  }

  spawn(x, y, z, vx, vy, vz, { life = 0.8, size = 0.3, grow = 0, grav = 0, drag = 0, color = 0xffffff, cell = 0, alpha = 1 } = {}) {
    const i = this.next; this.next = (this.next + 1) % this.n;
    if (this.t[i] >= this.life[i]) this.alive++;
    this.pos.set([x, y, z], i * 3); this.vel.set([vx, vy, vz], i * 3); this.col.set(rgb(color), i * 3);
    this.t[i] = 0; this.life[i] = life; this.s0[i] = size; this.size[i] = size; this.grow[i] = grow;
    this.grav[i] = grav; this.drag[i] = drag; this.cell[i] = cell; this.a0[i] = alpha; this.alpha[i] = alpha;
  }

  update(dt) {
    if (this.alive <= 0) { this.alive = 0; return; }
    let alive = 0;
    const P = this.pos, V = this.vel;
    for (let i = 0; i < this.n; i++) {
      if (this.t[i] >= this.life[i]) continue;
      this.t[i] += dt;
      if (this.t[i] >= this.life[i]) { this.alpha[i] = 0; continue; }
      alive++;
      const k = i * 3, d = Math.max(0, 1 - this.drag[i] * dt);
      V[k] *= d; V[k + 2] *= d; V[k + 1] = V[k + 1] * d - this.grav[i] * dt;
      P[k] += V[k] * dt; P[k + 1] = Math.max(0.03, P[k + 1] + V[k + 1] * dt); P[k + 2] += V[k + 2] * dt;
      const f = this.t[i] / this.life[i];
      this.size[i] = this.s0[i] + this.grow[i] * this.t[i];
      this.alpha[i] = this.a0[i] * (f < 0.15 ? f / 0.15 : 1 - (f - 0.15) / 0.85);
    }
    this.alive = alive;
    for (const n of ['position', 'acol', 'asize', 'aalpha', 'acell']) this.geo.attributes[n].needsUpdate = true;
  }

  dispose() { this.geo.dispose(); this.mat.dispose(); }
}

export class Fx {
  // quality: the game's live quality settings; on low quality (no outlines) the effects use fewer particles
  constructor(scene, quality) {
    this.scene = scene; this.quality = quality || { outline: true };
    this.tex = atlas();
    this.soft = new Pool(160, this.tex, false);
    this.glow = new Pool(140, this.tex, true);
    scene.add(this.soft.pts, this.glow.pts);
    // ground rings: an expanding circle under a catch, a freeze or a melt
    this.rings = [];
    const rg = new THREE.RingGeometry(0.82, 1, 40);
    rg.rotateX(-Math.PI / 2);
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(rg, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, opacity: 0 }));
      m.visible = false; m.renderOrder = 3; scene.add(m);
      this.rings.push({ m, t: 1, life: 1, r0: 0.5, r1: 2 });
    }
    this.ringNext = 0;
  }

  get lite() { return !this.quality.outline; }
  count(n) { return Math.max(1, Math.round(this.lite ? n * 0.5 : n)); }

  // call once a frame with the drawing buffer height, so particles keep their size on any screen
  setScreen(h, fovDeg) { const s = h / (2 * Math.tan((fovDeg * Math.PI) / 360)); this.soft.mat.uniforms.scale.value = s; this.glow.mat.uniforms.scale.value = s; }

  ring(x, z, color, { r0 = 0.4, r1 = 2.4, life = 0.55, opacity = 0.85 } = {}) {
    const R = this.rings[this.ringNext]; this.ringNext = (this.ringNext + 1) % this.rings.length;
    R.m.material.color.setHex(color); R.m.position.set(x, 0.06, z);
    Object.assign(R, { t: 0, life, r0, r1, op: opacity }); R.m.visible = true;
  }

  // a kid sprinting kicks up a little dust behind the feet
  dust(x, z, ry, color = 0xcfb487) {
    const bx = x - Math.sin(ry) * 0.25, bz = z - Math.cos(ry) * 0.25;
    this.soft.spawn(bx + (Math.random() - 0.5) * 0.3, 0.12, bz + (Math.random() - 0.5) * 0.3,
      (Math.random() - 0.5) * 0.6 - Math.sin(ry) * 0.5, 0.35 + Math.random() * 0.4, (Math.random() - 0.5) * 0.6 - Math.cos(ry) * 0.5,
      { life: 0.55 + Math.random() * 0.25, size: 0.28, grow: 0.9, drag: 2.5, color, alpha: 0.55 });
  }

  // a puff of something (straw, dust, a ghost) round a kid
  puff(x, z, color, k = 1) {
    for (let i = 0, n = this.count(10 * k); i < n; i++) {
      const a = Math.random() * 6.28, s = 0.8 + Math.random() * 1.4;
      this.soft.spawn(x + Math.cos(a) * 0.3, 0.3 + Math.random() * 1.1, z + Math.sin(a) * 0.3, Math.cos(a) * s, 0.4 + Math.random() * 0.8, Math.sin(a) * s,
        { life: 0.7 + Math.random() * 0.3, size: 0.45, grow: 1.1, drag: 2.2, color, alpha: 0.7 });
    }
  }

  // a catch: yellow and white stars pop out, and a ring on the ground
  stars(x, z, color = 0xffd23f) {
    for (let i = 0, n = this.count(12); i < n; i++) {
      const a = Math.random() * 6.28, s = 2 + Math.random() * 2.5;
      this.glow.spawn(x, 1.2 + Math.random() * 0.4, z, Math.cos(a) * s, 2.5 + Math.random() * 2.5, Math.sin(a) * s,
        { life: 0.7 + Math.random() * 0.3, size: 0.42 + Math.random() * 0.2, grow: -0.2, grav: 9, drag: 1.2, color: i % 3 ? color : 0xffffff, cell: 1 });
    }
    this.ring(x, z, color);
  }

  // a freeze: ice shards fly off, frosty glints hang in the air, a white ring on the ground
  ice(x, z) {
    for (let i = 0, n = this.count(14); i < n; i++) {
      const a = Math.random() * 6.28, s = 1.6 + Math.random() * 2.6;
      this.glow.spawn(x, 0.6 + Math.random() * 1.1, z, Math.cos(a) * s, 1.5 + Math.random() * 3, Math.sin(a) * s,
        { life: 0.55 + Math.random() * 0.35, size: 0.36, grow: -0.25, grav: 10, drag: 1, color: i % 2 ? 0xbfe8ff : 0xffffff, cell: 2 });
    }
    for (let i = 0, n = this.count(8); i < n; i++) {
      const a = Math.random() * 6.28, r = 0.4 + Math.random() * 0.5;
      this.glow.spawn(x + Math.cos(a) * r, 0.3 + Math.random() * 1.4, z + Math.sin(a) * r, 0, 0.25, 0,
        { life: 0.9 + Math.random() * 0.6, size: 0.22, grow: 0.05, color: 0xe6f6ff, cell: 2, alpha: 0.9 });
    }
    this.soft.spawn(x, 0.2, z, 0, 0.1, 0, { life: 0.6, size: 1.4, grow: 2.5, color: 0xeaf6ff, alpha: 0.5 });
    this.ring(x, z, 0xdff4ff, { r1: 2.2 });
  }

  // a melt: water drops splash out and fall, a blue ring on the ground
  splash(x, z) {
    for (let i = 0, n = this.count(16); i < n; i++) {
      const a = Math.random() * 6.28, s = 1 + Math.random() * 2;
      this.soft.spawn(x + Math.cos(a) * 0.3, 0.5 + Math.random() * 0.9, z + Math.sin(a) * 0.3, Math.cos(a) * s, 2 + Math.random() * 2.2, Math.sin(a) * s,
        { life: 0.6 + Math.random() * 0.3, size: 0.16, grav: 11, color: i % 2 ? 0x5fb8f0 : 0xaee0ff, alpha: 0.95 });
    }
    this.ring(x, z, 0x5fb8f0, { r1: 2, life: 0.7 });
  }

  update(dt) {
    this.soft.update(dt); this.glow.update(dt);
    for (const R of this.rings) {
      if (!R.m.visible) continue;
      R.t += dt;
      const f = R.t / R.life;
      if (f >= 1) { R.m.visible = false; continue; }
      const e = 1 - (1 - f) * (1 - f); // ease out
      R.m.scale.setScalar(R.r0 + (R.r1 - R.r0) * e);
      R.m.material.opacity = R.op * (1 - f);
    }
  }

  dispose() {
    this.scene.remove(this.soft.pts, this.glow.pts);
    this.soft.dispose(); this.glow.dispose(); this.tex.dispose();
    for (const R of this.rings) { this.scene.remove(R.m); R.m.material.dispose(); }
    this.rings[0].m.geometry.dispose();
  }
}
