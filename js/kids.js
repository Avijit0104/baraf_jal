// The village kids (models/chars, built by tools/blender/build_kids.py from Quaternius' CC0 characters).
// Each kid is ONE skinned mesh (body, face, hair and clothes merged at load) drawn with a stylized toon
// shader: soft cel bands, a rim light, cloth patterns (checks, stripes, dots) drawn in the shader, and an
// outline pass. Two draw calls per kid, so eight kids stay cheap on a phone.
import * as THREE from '../vendor/three.module.min.js';
import { GLTFLoader } from '../vendor/GLTFLoader.js';
import { MeshoptDecoder } from '../vendor/meshopt_decoder.module.js';
import { CAST } from './shared/cast.js';
import { makeHair, headFrame } from './hair.js';
import { chestFlattener } from './shape.js';

const CLIPS = { idle: 'Idle_Loop', walk: 'Walk_Loop', jog: 'Jog_Fwd_Loop', sprint: 'Sprint_Loop', jump: 'Jump_Loop',
  jab: 'Punch_Jab', hit: 'Hit_Chest', dance: 'Dance_Loop', crouch: 'Crouch_Idle_Loop', shout: 'Spell_Simple_Shoot',
  talk: 'Idle_Talking_Loop', wave: 'Interact', roll: 'Roll' };
const ONCE = new Set(['jab', 'hit', 'shout', 'wave', 'roll']);
const LOWER = /^(root|pelvis|thigh|calf|foot|ball)/;
const PAT = { plain: 0, check: 1, stripe: 2, hstripe: 3, dots: 4 };
const PAT_BODY = 10, PAT_EYE = 11, PAT_HAIR = 12, PAT_NOLINE = 13, PAT_LOCK = 14; // LOCK: hair made in hair.js (plain colour, soft rim)
// The model's skin texture is already a tan colour; it is used only for its shading detail (divided by its own
// average, in linear colour), so each kid's skin colour from cast.js comes through as it is. Multiplying the
// tan texture by the skin colour made everyone very dark and orange.
const SKIN_BRIGHT = 1.0;
const SKIN_NORM = 'vec3(2.48, 5.38, 11.66)';

let lib = null;

// ------------------------------------------------------------------------------------------------ loading
export function loadKids(base = 'models/chars/', onProgress) {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  let done = 0;
  const files = ['boy', 'girl', 'anims'];
  return Promise.all(files.map((f) => loader.loadAsync(base + f + '.glb').then((g) => { onProgress && onProgress(++done / files.length); return g; })))
    .then(([boy, girl, anims]) => {
      const bases = { boy: prepBase(boy), girl: prepBase(girl) };
      const animLeg = legLength(anims.scene);
      const clips = {};
      for (const k in CLIPS) {
        const c = THREE.AnimationClip.findByName(anims.animations, CLIPS[k]);
        if (c) clips[k] = { base: c, dur: c.duration };
      }
      lib = { bases, clips, animLeg, geo: {}, gradient: makeGradient() };
      return true;
    });
}
export const kidsReady = () => !!lib;

function legLength(root) {
  root.updateMatrixWorld(true);
  const pel = root.getObjectByName('pelvis'), foot = root.getObjectByName('foot_l');
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  pel.getWorldPosition(a); foot.getWorldPosition(b);
  return a.y - b.y;
}

function prepBase(g) {
  g.scene.updateMatrixWorld(true);
  const meshes = {};
  g.scene.traverse((o) => { if (o.isSkinnedMesh) meshes[o.name.replace(/_\d+$/, '').replace(/\.\d+$/, '')] = o; });
  const body = meshes.Body;
  const leg = legLength(g.scene);
  // standing height in the rest pose (head top to sole)
  const box = new THREE.Box3().setFromBufferAttribute(body.geometry.attributes.position);
  const foot = new THREE.Vector3();
  g.scene.getObjectByName('foot_l').getWorldPosition(foot);
  const tex = (m) => { const t = m && m.material && m.material.map; if (t) { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; } return t || null; };
  return { g, meshes, leg, height: box.max.y - Math.min(box.min.y, foot.y - 0.08), maps: { body: tex(body), eye: tex(meshes.Eyes), hair: tex(meshes.Hair_Long || meshes.Hair_SimpleParted) } };
}

function makeGradient() {
  // three soft cel bands
  const d = new Uint8Array([150, 150, 195, 235, 255, 255]); // soft shade side, so faces don't go dark
  const t = new THREE.DataTexture(d, d.length, 1, THREE.RedFormat);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

// ------------------------------------------------------------------------------------------------ merging
const hex = (c) => new THREE.Color(c);
function partList(c) {
  const parts = [[c.body || 'Body', PAT_BODY, hex(c.skin).multiplyScalar(SKIN_BRIGHT), hex(0), 0],
    ['Eyes', PAT_EYE, hex(0xffffff), hex(0), 0], ['Brows', PAT_NOLINE, hex(c.brows), hex(0), 0]];
  if (c.hair) parts.push([c.hair[0], PAT_HAIR, hex(c.hair[1]).multiplyScalar(2.2), hex(0), 0]);
  for (const [k, v] of Object.entries(c.pieces)) parts.push([k, PAT[v[2]] || 0, hex(v[0]), hex(v[1] || v[0]), v[3] || 10]);
  return parts;
}

function mergedGeometry(ci) {
  if (lib.geo[ci]) return lib.geo[ci];
  const c = CAST[ci], B = lib.bases[c.base];
  const ref = B.meshes[c.body || 'Body'] || B.meshes.Body;
  const refBones = ref.skeleton.bones.map((b) => b.name);
  const refInvBind = ref.bindMatrix.clone().invert();
  const pelRef = refBones.indexOf('pelvis');
  const refInvPel = ref.skeleton.boneInverses[pelRef].clone().invert();
  const pos = [], nor = [], uv = [], si = [], sw = [], col = [], col2 = [], pat = [], idx = [];
  let base = 0;
  const v = new THREE.Vector3(), n = new THREE.Vector3();
  const range = {};
  for (const [name, p, ca, cb, sc] of partList(c)) {
    // 'girl.Kameez': a piece from the other model file (same skeleton, same bone names)
    const [bn0, mn] = name.includes('.') ? name.split('.') : [c.base, name];
    const m = lib.bases[bn0] && lib.bases[bn0].meshes[mn];
    if (!m) { console.warn('missing piece', name); continue; }
    range[name] = [base, base + m.geometry.attributes.position.count, idx.length];
    const gm = m.geometry;
    // a matrix taking this piece's vertices into the reference body's bind space (pieces may carry their own
    // quantization transform in their bind matrices)
    const bn = m.skeleton.bones.map((b) => b.name);
    const pi = bn.indexOf('pelvis');
    const M = new THREE.Matrix4().multiplyMatrices(refInvBind, refInvPel).multiply(m.skeleton.boneInverses[pi]).multiply(m.bindMatrix);
    const NM = new THREE.Matrix3().getNormalMatrix(M);
    const remap = bn.map((name) => Math.max(0, refBones.indexOf(name)));
    const P = gm.attributes.position, N = gm.attributes.normal, U = gm.attributes.uv, SI = gm.attributes.skinIndex, SW = gm.attributes.skinWeight;
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i).applyMatrix4(M); pos.push(v.x, v.y, v.z);
      if (N) { n.fromBufferAttribute(N, i).applyMatrix3(NM).normalize(); nor.push(n.x, n.y, n.z); } else nor.push(0, 1, 0);
      if (U) uv.push(U.getX(i), U.getY(i)); else uv.push(0, 0);
      si.push(remap[SI.getX(i)], remap[SI.getY(i)], remap[SI.getZ(i)], remap[SI.getW(i)]);
      sw.push(SW.getX(i), SW.getY(i), SW.getZ(i), SW.getW(i));
      col.push(ca.r, ca.g, ca.b); col2.push(cb.r, cb.g, cb.b); pat.push(p, sc);
    }
    if (gm.index) for (let i = 0; i < gm.index.count; i++) idx.push(base + gm.index.getX(i));
    else for (let i = 0; i < P.count; i++) idx.push(base + i);
    base += P.count;
  }
  shapeKid(c, ref, refBones, range, { pos, nor, uv, si, sw, col, col2, pat, idx });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aUv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  g.setAttribute('aCol', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aCol2', new THREE.Float32BufferAttribute(col2, 3));
  g.setAttribute('aPat', new THREE.Float32BufferAttribute(pat, 2));
  g.setIndex(pos.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : new THREE.Uint16BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  return (lib.geo[ci] = { g, ref });
}

// a kid's shape and hair: flatten the chest (the base body is a grown woman's), then make the hair from the
// head (js/hair.js), so it always fits: short crops for boys, plaits, a ponytail and ribbons for girls
function shapeKid(c, ref, refBones, range, A) {
  const bodyName = c.body || 'Body';
  const [b0, b1, i0] = range[bodyName];
  const bodyIdx = [];
  const i1 = range.Eyes ? range.Eyes[2] : A.idx.length;
  for (let i = i0; i < i1; i++) bodyIdx.push(A.idx[i] - b0);
  const eye = [0, 0, 0];
  if (range.Eyes) {
    const [e0, e1] = range.Eyes;
    for (let i = e0; i < e1; i++) for (let k = 0; k < 3; k++) eye[k] += A.pos[i * 3 + k] / (e1 - e0);
  }
  const body = { pos: A.pos.slice(b0 * 3, b1 * 3), nor: A.nor.slice(b0 * 3, b1 * 3), idx: bodyIdx,
    si: A.si.slice(b0 * 4, b1 * 4), sw: A.sw.slice(b0 * 4, b1 * 4), bones: refBones, eye };
  const H = headFrame(body);
  const flat = chestFlattener(body, H.dom, refBones, H.f);
  for (let i = 0; i < A.pos.length; i += 3) A.pos[i + 2] = flat(A.pos[i], A.pos[i + 1], A.pos[i + 2]);
  if (!c.hairdo) return;
  body.pos = A.pos.slice(b0 * 3, b1 * 3);
  for (const part of makeHair(body, c.hairdo)) {
    const start = A.pos.length / 3, ca = hex(part.color);
    for (let i = 0; i < part.pos.length / 3; i++) {
      A.pos.push(part.pos[i * 3], part.pos[i * 3 + 1], part.pos[i * 3 + 2]);
      A.nor.push(part.nor[i * 3], part.nor[i * 3 + 1], part.nor[i * 3 + 2]);
      A.uv.push(0, 0);
      A.si.push(part.si[i * 4], part.si[i * 4 + 1], part.si[i * 4 + 2], part.si[i * 4 + 3]);
      A.sw.push(part.sw[i * 4], part.sw[i * 4 + 1], part.sw[i * 4 + 2], part.sw[i * 4 + 3]);
      const sh = part.shade ? part.shade[i] : 1;
      A.col.push(ca.r * sh, ca.g * sh, ca.b * sh); A.col2.push(ca.r * sh, ca.g * sh, ca.b * sh); A.pat.push(part.pat === 'hair' ? PAT_LOCK : 0, 10);
    }
    for (const k of part.idx) A.idx.push(start + k);
  }
}

// ------------------------------------------------------------------------------------------------ materials
function kidMaterial(B, night) {
  const m = new THREE.MeshToonMaterial({ color: 0xffffff, gradientMap: lib.gradient });
  const u = m.userData.u = {
    mapBody: { value: B.maps.body }, mapEye: { value: B.maps.eye }, mapHair: { value: B.maps.hair },
    rimCol: { value: new THREE.Color(night ? 0x9fb8ff : 0xfff1d6) }, rimAmt: { value: night ? 0.55 : 0.4 },
    glowCol: { value: new THREE.Color(0xff3b1f) }, glowAmt: { value: 0 }, iceAmt: { value: 0 },
  };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec2 aUv; attribute vec3 aCol; attribute vec3 aCol2; attribute vec2 aPat;
varying vec2 vUv2; varying vec3 vCol; varying vec3 vCol2; varying vec2 vPat; varying vec3 vRest;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vUv2 = aUv; vCol = aCol; vCol2 = aCol2; vPat = aPat; vRest = position;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D mapBody; uniform sampler2D mapEye; uniform sampler2D mapHair;
uniform vec3 rimCol; uniform float rimAmt; uniform vec3 glowCol; uniform float glowAmt; uniform float iceAmt;
varying vec2 vUv2; varying vec3 vCol; varying vec3 vCol2; varying vec2 vPat; varying vec3 vRest;
float aaStep(float e, float x) { float w = fwidth(x) * 0.75 + 1e-4; return smoothstep(e - w, e + w, x); }`)
      .replace('#include <map_fragment>', `
vec3 base = vCol;
float pid = vPat.x;
if (pid > 9.5) {
  if (pid < 10.5) base = vCol * mix(vec3(1.0), clamp(texture2D(mapBody, vUv2).rgb * ${SKIN_NORM}, 0.0, 1.5), 0.6);
  else if (pid < 11.5) base = texture2D(mapEye, vUv2).rgb;
  else if (pid < 12.5) base = texture2D(mapHair, vUv2).rgb * vCol;
} else if (pid > 0.5) {
  float s = vPat.y; vec3 p = vRest * s; float k = 0.0;
  if (pid < 1.5) k = 0.5 * (aaStep(0.5, fract(p.x)) + aaStep(0.5, fract(p.y)));        // checks (gamcha, lungi)
  else if (pid < 2.5) k = aaStep(0.5, fract(p.x + p.z));                                 // stripes
  else if (pid < 3.5) k = aaStep(0.5, fract(p.y));                                       // hoops
  else { vec2 q = fract(vec2(p.x + p.z * 0.6, p.y)) - 0.5; k = 1.0 - aaStep(0.24, length(q)); } // dots
  base = mix(vCol, vCol2, k);
}
diffuseColor.rgb *= base;`)
      .replace('#include <opaque_fragment>', `
float rim = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0);
outgoingLight += rimCol * rim * rimAmt * (pid > 10.5 && pid < 11.5 ? 0.0 : pid > 13.5 ? 0.3 : 1.0);
outgoingLight += glowCol * (rim * 1.6 + 0.12) * glowAmt;
// frozen: turned to pale blue ice, with a bright frosty rim (Baraf Jal)
float lum = dot(outgoingLight, vec3(0.3, 0.55, 0.15));
outgoingLight = mix(outgoingLight, vec3(0.55, 0.82, 1.0) * (0.45 + lum * 0.9) + vec3(0.75, 0.92, 1.0) * rim * 0.9, iceAmt * 0.78);
#include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'kid-toon';
  return m;
}

function outlineMaterial() {
  const m = new THREE.MeshBasicMaterial({ color: 0x1b1210, side: THREE.BackSide });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aPat;')
      .replace('#include <skinning_vertex>', `#include <skinning_vertex>
float ow = (aPat.x > 10.5 && aPat.x < 11.5) || (aPat.x > 12.5 && aPat.x < 13.5) ? 0.0 : 0.011;
transformed += normalize(objectNormal) * ow;`);
  };
  m.customProgramCacheKey = () => 'kid-outline';
  return m;
}

// ------------------------------------------------------------------------------------------------ the kid
const shadowTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d'), gr = x.createRadialGradient(32, 32, 2, 32, 32, 31);
  gr.addColorStop(0, 'rgba(0,0,0,0.55)'); gr.addColorStop(0.6, 'rgba(0,0,0,0.25)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
})();

export class Kid {
  constructor(ci, { night = false, outline = true } = {}) {
    ci = ((ci % CAST.length) + CAST.length) % CAST.length;
    const c = CAST[ci], B = lib.bases[c.base];
    this.ci = ci;
    this.group = new THREE.Group();
    const { g, ref } = mergedGeometry(ci);
    // a private copy of the skeleton for this kid
    const bones = cloneBones(B.g.scene, ref.skeleton.bones);
    const skel = new THREE.Skeleton(bones.list, ref.skeleton.boneInverses.map((m) => m.clone()));
    this.mat = kidMaterial(B, night);
    const mesh = this.mesh = new THREE.SkinnedMesh(g, this.mat);
    mesh.add(bones.root);
    mesh.bind(skel, ref.bindMatrix.clone());
    mesh.frustumCulled = false;
    this.model = new THREE.Group();
    this.model.add(mesh);
    if (outline) {
      const ol = this.outline = new THREE.SkinnedMesh(g, outlineMaterial());
      ol.bind(skel, ref.bindMatrix.clone());
      ol.frustumCulled = false;
      this.model.add(ol);
    }
    this.scale = c.h / B.height;
    this.model.scale.setScalar(this.scale);
    this.group.add(this.model);
    this.height = c.h;
    // blob shadow
    const sh = this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.1), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }));
    sh.rotation.x = -Math.PI / 2; sh.position.y = 0.02; sh.renderOrder = 1;
    this.group.add(sh);
    this.bones = bones.byName;
    this.hand = bones.byName.hand_r;
    this.headBone = bones.byName.Head;
    // animations: lower body (legs, hips) and upper body play separately, so a kid can run and reach at once
    const mixer = this.mixer = new THREE.AnimationMixer(bones.root);
    const ratio = B.leg / lib.animLeg;
    this.act = {};
    for (const k in lib.clips) {
      const { L, U } = splitClip(lib.clips[k].base, ratio, k);
      const aL = mixer.clipAction(L), aU = mixer.clipAction(U);
      for (const a of [aL, aU]) {
        if (ONCE.has(k)) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
        a.play(); a.setEffectiveWeight(0);
      }
      this.act[k] = { L: aL, U: aU, wL: 0, wU: 0, dur: lib.clips[k].dur };
    }
    this.act.idle.wL = this.act.idle.wU = 1;
    const off = Math.random();
    for (const k of ['idle', 'jog', 'sprint', 'walk']) if (this.act[k]) this.act[k].L.time = this.act[k].U.time = off * this.act[k].dur;
    this.once = null; this.onceT = 0;
    this.glow = 0;
  }

  // play a one-off clip: 'jab' (touch), 'shout', 'hit' (caught), 'wave'
  play(k, upperOnly = true, speed = 1) {
    const a = this.act[k];
    if (!a) return;
    for (const p of upperOnly ? ['U'] : ['L', 'U']) { a[p].reset(); a[p].setEffectiveTimeScale(speed); a[p].play(); }
    this.once = k; this.onceUpper = upperOnly; this.onceT = a.dur / speed;
  }

  // s: { speed, sprint, dance, crouch, glow (0..1), ice (0..1), t }. A frozen kid (ice) stops in its pose.
  update(dt, s) {
    const A = this.act;
    const ice = s.ice || 0;
    this.ice = (this.ice || 0) + (ice - (this.ice || 0)) * Math.min(1, dt * 8);
    this.mat.userData.u.iceAmt.value = this.ice;
    if (ice > 0.5) return; // frozen mid-run: keep the pose, no animation
    const sp = s.speed || 0;
    this.onceT -= dt;
    if (this.onceT <= 0) this.once = null;
    const loco = s.dance ? 'dance' : s.crouch ? 'crouch' : s.talk ? 'talk' : sp < 0.35 ? 'idle' : sp < 2.2 ? 'walk' : sp < 5.3 && !s.sprint ? 'jog' : 'sprint';
    const over = this.once;
    const k = 1 - Math.exp(-12 * dt);
    for (const key in A) {
      const a = A[key];
      const tL = over && !this.onceUpper ? (key === over ? 1 : 0) : key === loco ? 1 : 0;
      const tU = over ? (key === over ? 1 : 0) : tL;
      a.wL += (tL - a.wL) * k; a.wU += (tU - a.wU) * (over ? Math.min(1, k * 2.5) : k);
      a.L.setEffectiveWeight(a.wL); a.U.setEffectiveWeight(a.wU);
    }
    // feet should not slide: play the cycles as fast as the body travels
    const ts = (a, v) => { if (a) { a.L.setEffectiveTimeScale(v); a.U.setEffectiveTimeScale(v); } };
    ts(A.walk, Math.max(0.6, Math.min(1.6, sp / 1.5)));
    ts(A.jog, Math.max(0.75, Math.min(1.45, sp / 3.6)));
    ts(A.sprint, Math.max(0.8, Math.min(1.3, sp / 6.2)));
    this.mixer.update(dt);
    // the hunter glows (pulsing)
    const g = s.glow || 0;
    this.glow += (g - this.glow) * Math.min(1, dt * 6);
    this.mat.userData.u.glowAmt.value = this.glow * (0.75 + 0.25 * Math.sin((s.t || 0) * 6));
  }

  // out for the rest of the round: a see-through ghost (no outline, no shadow)
  setGhost(on) {
    this.mat.transparent = on; this.mat.opacity = on ? 0.38 : 1; this.mat.depthWrite = !on; this.mat.needsUpdate = true;
    if (this.outline) this.outline.visible = !on && this.outlineOn !== false;
    this.shadow.visible = !on;
    this.mesh.renderOrder = on ? 4 : 0;
  }

  headWorld(out) { return this.headBone ? this.headBone.getWorldPosition(out) : out.copy(this.group.position).setY(this.height); }

  dispose() {
    this.mixer.stopAllAction();
    this.mat.dispose();
    if (this.outline) this.outline.material.dispose();
    this.shadow.geometry.dispose(); this.shadow.material.dispose();
  }
}

function splitClip(clip, ratio, key) {
  // rotations everywhere; the pelvis' movement scaled to the kids' shorter legs; no other positions or scales
  const L = [], U = [];
  for (const t of clip.tracks) {
    const [bone, prop] = t.name.split('.');
    if (prop === 'scale') continue;
    if (prop === 'position' && bone !== 'pelvis') continue;
    let tr = t;
    if (prop === 'position') {
      tr = t.clone();
      for (let i = 0; i < tr.values.length; i++) tr.values[i] *= ratio;
    }
    (LOWER.test(bone) ? L : U).push(tr);
  }
  return { L: new THREE.AnimationClip(key + '_L', clip.duration, L), U: new THREE.AnimationClip(key + '_U', clip.duration, U) };
}

function cloneBones(scene, refBones) {
  // copy the bone hierarchy used by the reference skeleton (keeps the rest pose)
  const map = new Map();
  const byName = {};
  const copy = (b) => {
    const nb = new THREE.Bone();
    nb.name = b.name; nb.position.copy(b.position); nb.quaternion.copy(b.quaternion); nb.scale.copy(b.scale);
    map.set(b, nb); byName[b.name] = nb;
    for (const ch of b.children) if (ch.isBone) nb.add(copy(ch));
    return nb;
  };
  let top = refBones[0];
  while (top.parent && top.parent.isBone) top = top.parent;
  const root = copy(top);
  // the bones' parent node (the armature) may carry a transform: keep it on a holder
  const holder = new THREE.Group();
  if (top.parent) { top.parent.updateMatrixWorld(true); top.parent.matrixWorld.decompose(holder.position, holder.quaternion, holder.scale); }
  holder.add(root);
  return { root: holder, list: refBones.map((b) => map.get(b)), byName };
}
