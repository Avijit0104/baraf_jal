// Baraf Jal — app flow: loading, menu (with a live 3D line-up of the kids), solo / online rooms, the match,
// results. Rendering quality adjusts itself to keep phones smooth.
import * as THREE from '../vendor/three.module.min.js';
import { C, PHASE, SETTINGS, defaultSettings } from './shared/config.js';
import { CAST } from './shared/cast.js';
import { loadKids, Kid } from './kids.js';
import { World } from './world.js';
import { Input } from './input.js';
import { OnlineConn, LocalConn, clientId } from './net.js';
import { Game, esc } from './game.js';
import { sfx } from './audio.js';
import { view, onViewChange, canFullscreen, isFullscreen, isStandalone, isPhone, enterFullscreen, toggleFullscreen, onFullscreenChange } from './orient.js';

const $ = (id) => document.getElementById(id);
const screens = ['loading', 'title', 'menu', 'lobby', 'pause', 'result', 'how'];
const show = (id) => { for (const s of screens) $(s).classList.toggle('show', s === id); };
const store = {
  get: (k, d) => { try { const v = localStorage.getItem('barafjal_' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem('barafjal_' + k, JSON.stringify(v)); } catch { /* private mode */ } },
};

// ------------------------------------------------------------------ renderer + quality
const canvas = $('c');
const DPR = window.devicePixelRatio || 1;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: DPR < 2.5, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 400);
const Q = { mode: store.get('quality', 'auto'), ratio: Math.min(DPR, 1.5), outline: true };
function applyQuality() {
  if (Q.mode === 'high') { Q.ratio = Math.min(DPR, 2); Q.outline = true; }
  if (Q.mode === 'low') { Q.ratio = Math.min(DPR, 0.85); Q.outline = false; }
  renderer.setPixelRatio(Q.ratio);
  resize();
  if (game) game.setOutline(Q.outline);
  $('qual').textContent = 'Graphics: ' + Q.mode;
}
function resize() {
  const w = view.w, h = view.h; // the game area as the player sees it (sideways on a phone)
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.fov = w / h < 1 ? 75 : 60;
  camera.updateProjectionMatrix();
}
onViewChange(resize);

const input = new Input($('touch'));
let game = null, conn = null, myId = 0, lobby = null, solo = false, showcase = null;
// The Friend's Night hub passes the player's name as #name=… (the part after # never reaches a server).
// Remember it as this game's saved name, then tidy the address bar (keeping ?room=).
(function nameFromHub() {
  const m = /(?:^#|&)name=([^&]*)/.exec(location.hash);
  if (!m) return;
  let name = '';
  try { name = decodeURIComponent(m[1]).replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 14); } catch { /* bad encoding */ }
  if (name) store.set('name', name);
  history.replaceState(null, '', location.pathname + location.search);
})();
let myChar = store.get('char', 0), myName = store.get('name', '');
$('name').value = myName;
const params = new URLSearchParams(location.search);
if (params.get('room')) $('code').value = params.get('room').toUpperCase().slice(0, 4);
const showFps = params.has('fps');
// came from a friend's invite link: point at the Join button
if (/^[A-Z]{4}$/.test($('code').value)) {
  $('joinrow').classList.add('invited');
  $('menumsg').textContent = `Your friend's room ${$('code').value} is waiting. Tap Join!`;
}

// ------------------------------------------------------------------ showcase (menu background)
class Showcase {
  constructor() {
    this.world = new World(scene, 'day', { frost: true });
    this.kids = [];
    this.t = 0;
    this.build();
  }
  build() {
    for (const k of this.kids) { scene.remove(k.group); k.dispose(); }
    this.kids = [];
    const others = CAST.map((_, i) => i).filter((i) => i !== myChar);
    const pos = [[0, 0, 0], [-1.35, -0.5, 0.35], [1.35, -0.5, -0.35], [-2.55, -1.3, 0.6], [2.55, -1.3, -0.6]];
    pos.forEach(([x, z, r], i) => {
      const ci = i === 0 ? myChar : others[(i * 3 + 1) % others.length];
      const k = new Kid(ci, { outline: Q.outline });
      k.group.position.set(x + 3, 0, z + 8);
      k.group.rotation.y = r;
      scene.add(k.group);
      this.kids.push(k);
    });
    this.kids[0].play('wave', true, 1);
  }
  frame(dt) {
    this.t += dt;
    this.world.update(this.t, []);
    this.kids.forEach((k, i) => {
      k.update(dt, { speed: 0, talk: i % 2 === 1, dance: i === 0 && this.t % 14 > 9, glow: 0, t: this.t });
      if (i === 0) k.group.rotation.y = Math.sin(this.t * 0.5) * 0.35;
    });
    // the kids stand in the middle of the screen, between the menu's top bar and its bottom cards
    const wide = view.w > view.h * 1.1;
    camera.position.set(3 + Math.sin(this.t * 0.12) * 0.25, wide ? 1.35 : 1.55, wide ? 12.9 : 12.4);
    camera.lookAt(3, wide ? 0.72 : 0.95, 8);
  }
  dispose() { for (const k of this.kids) { scene.remove(k.group); k.dispose(); } this.world.dispose(); }
}

// ------------------------------------------------------------------ landing + full screen
// The landing's PLAY tap is the browser's required "user gesture": on phones it goes full screen and turns
// the screen sideways where the browser allows it. Elsewhere orient.js shows the game sideways by itself.
$('tplay').onclick = () => {
  sfx.unlock();
  if (isPhone()) enterFullscreen();
  show('menu');
};
function landingHint() {
  const h = [];
  if (view.rot) h.push('Turn your phone sideways to play.');
  if (isPhone() && !canFullscreen && !isStandalone()) h.push('For full screen on iPhone: tap Share, then Add to Home Screen.');
  $('thint').textContent = h.join(' ');
  $('thint').classList.toggle('hide', !h.length);
}
onViewChange(landingHint);
if (!canFullscreen) $('app').classList.add('nofs');
const FS_IN = 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5', FS_OUT = 'M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5';
function fsLabels(on) {
  for (const el of document.querySelectorAll('.fsbtn')) {
    const sp = el.querySelector('span'); if (sp) sp.textContent = on ? 'Exit full screen' : 'Full screen';
    const p = el.querySelector('path'); if (p) p.setAttribute('d', on ? FS_OUT : FS_IN);
    el.setAttribute('aria-label', on ? 'Exit full screen' : 'Full screen');
  }
}
for (const id of ['fsmenu', 'fsbtn', 'pfs']) $(id).onclick = (e) => { e.stopPropagation(); toggleFullscreen(); };
onFullscreenChange(fsLabels);
fsLabels(isFullscreen());

// ------------------------------------------------------------------ menu
function setChar(i) {
  myChar = ((i % CAST.length) + CAST.length) % CAST.length;
  store.set('char', myChar);
  $('cname').textContent = CAST[myChar].name; $('lcname').textContent = CAST[myChar].name;
  if (showcase) showcase.build();
  if (conn) conn.send({ t: 'char', c: myChar });
}
$('prevc').onclick = () => setChar(myChar - 1); $('nextc').onclick = () => setChar(myChar + 1);
$('lprevc').onclick = () => setChar(myChar - 1); $('lnextc').onclick = () => setChar(myChar + 1);
$('name').oninput = () => { myName = $('name').value.trim(); store.set('name', myName); };
const FUN_NAMES = ['Chotu', 'Golgappa', 'Laddoo', 'Jalebi', 'Rocket', 'Bunty', 'Tinku', 'Munni', 'Guddu', 'Pakoda', 'Toofan', 'Bijli', 'Chiku', 'Lattu', 'Ninja', 'Champ', 'Kulfi', 'Snowy', 'Barfi', 'Thanda'];
$('dice').onclick = () => {
  let n; do { n = FUN_NAMES[Math.floor(Math.random() * FUN_NAMES.length)]; } while (n === $('name').value && FUN_NAMES.length > 1);
  $('name').value = n; $('name').oninput();
  const d = $('dice'); d.classList.remove('roll'); void d.offsetWidth; d.classList.add('roll');
};
$('code').oninput = () => { $('code').value = $('code').value.toUpperCase().replace(/[^A-Z]/g, ''); };
$('code').onkeydown = (e) => { if (e.key === 'Enter') $('join').onclick(); };
$('howbtn').onclick = () => show('how');
$('howclose').onclick = () => show(game ? 'none' : conn ? 'lobby' : 'menu');
const muteLbl = () => { const t = 'Sound: ' + (sfx.muted ? 'off' : 'on'); $('mute').textContent = t; $('pmute').textContent = t; };
$('mute').onclick = $('pmute').onclick = () => { sfx.setMuted(!sfx.muted); store.set('muted', sfx.muted); muteLbl(); };
sfx.setMuted(store.get('muted', false)); muteLbl();
$('qual').onclick = () => { Q.mode = Q.mode === 'auto' ? 'high' : Q.mode === 'high' ? 'low' : 'auto'; if (Q.mode === 'auto') { Q.ratio = Math.min(DPR, 1.5); Q.outline = true; } store.set('quality', Q.mode); applyQuality(); };
const menuMsg = (t) => { $('menumsg').textContent = t || ''; };
const nameOrDefault = () => myName || CAST[myChar].name;

$('solo').onclick = () => { sfx.unlock(); openConn(new LocalConn(), true); };
$('create').onclick = () => { sfx.unlock(); menuMsg('Creating a room…'); openConn(new OnlineConn({ create: true }), false); };
$('join').onclick = () => {
  sfx.unlock();
  const code = $('code').value.trim().toUpperCase();
  if (!/^[A-Z]{4}$/.test(code)) return menuMsg('Type the 4-letter room code.');
  menuMsg('Joining ' + code + '…');
  openConn(new OnlineConn({ code }), false);
};

function openConn(c, isSolo) {
  closeConn();
  conn = c; solo = isSolo;
  conn.onmsg = onMessage;
  conn.onclose = () => { if (conn === c) { leaveAll(); menuMsg(isSolo ? '' : 'Connection lost. Try again.'); } };
  conn.send({ t: 'hi', name: nameOrDefault(), char: myChar, cid: clientId() });
  if (!isSolo) setTimeout(() => { if (conn === c && !myId) { menuMsg('Could not reach the server. Check your internet and try again.'); closeConn(); } }, 8000);
}
function closeConn() { if (conn) { const c = conn; conn = null; c.close(); } myId = 0; lobby = null; seen.clear(); diffSent = false; }
const seen = new Set();

function leaveAll() {
  closeConn();
  endGame();
  $('hud').classList.add('hide'); $('touch').style.display = 'none';
  if (!showcase) showcase = new Showcase();
  show('menu');
}

// ------------------------------------------------------------------ messages
function onMessage(m) {
  switch (m.t) {
    case 'welcome': myId = m.id; menuMsg(''); history.replaceState(null, '', solo ? location.pathname : '?room=' + m.code); break;
    case 'noroom': menuMsg('No room with that code. Check it with your friend.'); closeConn(); break;
    case 'full': menuMsg('That room is full.'); closeConn(); break;
    case 'closed': leaveAll(); menuMsg('The room closed after a long wait.'); break;
    case 'lobby': onLobby(m); break;
    case 'start': startGame(m); break;
    case 'end': if (game) setTimeout(() => showResults(m.r), 2600); break;
    default: if (game) game.onMessage(m);
  }
}

function onLobby(m) {
  lobby = m;
  if (game && m.phase === PHASE.LOBBY) { endGame(); $('hud').classList.add('hide'); $('touch').style.display = 'none'; if (!showcase) showcase = new Showcase(); }
  if (game) return;
  if (m.phase === PHASE.END && $('result').classList.contains('show')) return;
  renderLobby();
  show('lobby');
}

const SEAT_COLORS = ['#ff5d8f', '#ffb703', '#2a9df4', '#43aa8b', '#9b5de5', '#f3722c', '#00bbf9', '#e63946', '#90be6d', '#fb8500'];
// Bot difficulty (Easy / Medium / Hard): only how fast the bots run. Remembered on this phone; the host's pick
// is sent to the room once when its lobby first shows, and on every tap.
const DIFF_HINT = { easy: 'Bots run slower than you', medium: 'Bots run a little slower than you', hard: 'Bots run as fast as you' };
let diffSent = false;
function renderDiff(m, host, want) {
  const level = m.s.bots || 'medium';
  $('diffrow').classList.toggle('hide', want <= m.players.length); // only real players: difficulty doesn't matter
  for (const b of $('diff').querySelectorAll('button')) {
    const on = b.dataset.v === level;
    b.classList.toggle('on', on); b.setAttribute('aria-checked', on); b.disabled = !host;
  }
  $('diffhint').textContent = DIFF_HINT[level] || '';
  if (host && !diffSent) {
    diffSent = true;
    const mine = store.get('bots', null);
    if (mine && mine !== level && SETTINGS.bots.options.includes(mine)) conn.send({ t: 'set', s: { bots: mine } });
  }
}
for (const b of $('diff').querySelectorAll('button')) b.onclick = () => {
  if (!conn || !lobby || lobby.host !== myId) return;
  store.set('bots', b.dataset.v);
  conn.send({ t: 'set', s: { bots: b.dataset.v } });
};

function renderLobby() {
  const m = lobby, host = m.host === myId;
  $('roomhead').classList.toggle('hide', solo);
  $('lobbytitle').textContent = solo ? 'Play with bots' : m.players.length > 1 ? 'Friends are here!' : 'Waiting for friends';
  $('roomcode').innerHTML = [...String(m.code || '')].map((ch) => `<b>${esc(ch)}</b>`).join('');
  const want = Math.max(C.MIN_PLAYERS, m.s.players, m.players.length);
  $('pcount').textContent = solo ? `${want} kids` : `${m.players.length} / ${want}`;
  const seat = (cls, col, badge, name, sub) => `<li class="${cls}"><i style="--c:${col}">${badge}</i><span>${name}<em>${sub}</em></span></li>`;
  const items = m.players.map((p) => {
    const cls = ['pl', p.id === myId ? 'me' : '', p.id === m.host ? 'host' : '', seen.has(p.id) ? '' : 'new'].join(' ');
    seen.add(p.id);
    const nm = esc(p.name);
    return seat(cls, SEAT_COLORS[p.char % SEAT_COLORS.length], esc(([...p.name][0] || '?').toUpperCase()), nm + (p.id === myId ? ' (you)' : ''), CAST[p.char].name + (p.id === m.host ? ' · host 👑' : ''));
  });
  for (let i = m.players.length; i < want; i++) items.push(solo ? seat('bot', '#ffffff2a', '🤖', 'Bot', 'fills the seat') : seat('empty', 'transparent', '?', 'Free seat', 'waiting for a friend'));
  $('plist').innerHTML = items.join('');
  renderDiff(m, host, want);
  const sel = Object.entries(SETTINGS).filter(([k]) => k !== 'bots').map(([k, s]) => `<label>${{ rounds: 'Rounds', roundTime: 'Round time', map: 'Map', players: 'Players' }[k]}
    <select data-k="${k}" ${host ? '' : 'disabled'}>${s.options.map((o) => `<option value="${o}" ${o === m.s[k] ? 'selected' : ''}>${s.label(o)}</option>`).join('')}</select></label>`).join('');
  $('settings').innerHTML = sel;
  for (const el of $('settings').querySelectorAll('select')) el.onchange = () => {
    const k = el.dataset.k, v = typeof SETTINGS[k].def === 'number' ? Number(el.value) : el.value;
    conn.send({ t: 'set', s: { [k]: v } });
  };
  // "Let anyone join" (online rooms): the host gets the switch, everyone else a badge while it is on
  $('openrow').classList.toggle('hide', solo || !host);
  $('openon').checked = !!m.open;
  $('openbadge').classList.toggle('hide', solo || host || !m.open);
  $('start').classList.toggle('hide', !host);
  $('waithost').classList.toggle('hide', host);
  $('start').textContent = solo ? 'Start' : `Start (${m.players.length} ${m.players.length === 1 ? 'person' : 'people'} + bots)`;
}
$('start').onclick = () => { sfx.unlock(); conn && conn.send({ t: 'start' }); };
$('openon').onchange = () => { if (conn && lobby) conn.send({ t: 'open', on: $('openon').checked }); };
$('leave').onclick = () => leaveAll();
$('copycode').onclick = async () => {
  try { await navigator.clipboard.writeText(lobby.code); $('copycode').textContent = 'Copied!'; } catch { $('copycode').textContent = lobby.code; }
  setTimeout(() => { $('copycode').textContent = 'Copy code'; }, 1800);
};
$('share').onclick = async () => {
  const url = location.origin + location.pathname + '?room=' + lobby.code;
  const text = `Play Baraf Jal with me! Room ${lobby.code}`;
  try { if (navigator.share) await navigator.share({ title: 'Baraf Jal', text, url }); else { await navigator.clipboard.writeText(url); $('share').textContent = 'Link copied!'; } } catch { /* cancelled */ }
};

// ------------------------------------------------------------------ the match
function startGame(m) {
  if (game) return game.onMessage(m);
  if (showcase) { showcase.dispose(); showcase = null; }
  show('none');
  $('hud').classList.remove('hide');
  $('touch').style.display = 'block';
  input.pitch = 0.32;
  game = new Game({ renderer, scene, camera, input, conn, myId, start: m, quality: Q });
}
function endGame() { if (game) { game.dispose(); game = null; } }

function showResults(r) {
  if (!game) return;
  const rows = r.list.map((p, i) => `<tr class="${p.id === myId ? 'me' : ''}"><td>${i + 1}</td><td>${esc(p.name)}${p.bot ? ' 🤖' : ''}</td><td>${p.timesFrozen}</td><td>${p.thaws}</td><td>${p.freezes}</td><td>${p.huntTime}s</td><td class="sc">${p.score}</td></tr>`);
  $('restable').innerHTML = '<tr><th>#</th><th>Kid</th><th>Frozen</th><th>Melted</th><th>Froze</th><th>Hunter</th><th>Points</th></tr>' + rows.join('');
  const me = r.list.findIndex((p) => p.id === myId);
  $('restitle').textContent = me === 0 ? 'You win!' : me > 0 ? `You came ${me + 1}${['st', 'nd', 'rd'][me] || 'th'}` : 'Match over';
  $('reswins').textContent = r.wins ? `Rounds won: runners ${r.wins.runners}, hunters ${r.wins.hunter}` : '';
  $('titles').innerHTML = r.titles.map((t) => { const p = r.list.find((x) => x.id === t.id); return `<div><b>${t.title}</b>${esc(p ? p.name : '')} · ${t.why}</div>`; }).join('');
  const host = lobby && lobby.host === myId;
  $('again').classList.toggle('hide', !host);
  show('result');
}
$('again').onclick = () => conn && conn.send({ t: 'again' });
$('tomenu').onclick = () => leaveAll();
$('menubtn').onclick = () => show('pause');
$('resume').onclick = () => show('none');
$('quit').onclick = () => leaveAll();

// game buttons
const hold = (el, on, off) => {
  el.addEventListener('touchstart', (e) => { e.preventDefault(); on(); }, { passive: false });
  el.addEventListener('touchend', (e) => { e.preventDefault(); off && off(); }, { passive: false });
  el.addEventListener('touchcancel', () => off && off());
  el.addEventListener('mousedown', (e) => { e.stopPropagation(); on(); });
  el.addEventListener('mouseup', () => off && off());
  el.addEventListener('mouseleave', () => off && off());
};
hold($('bsprint'), () => { input.sprintHeld = true; }, () => { input.sprintHeld = false; });
hold($('bdash'), () => input.actions.push('dash'));

// ------------------------------------------------------------------ loop
let last = performance.now(), acc = 0, frames = 0, worst = 0, slowT = 0, fastT = 0;
function loop(now) {
  requestAnimationFrame(loop);
  const raw = (now - last) / 1000;
  last = now;
  const dt = Math.min(0.05, raw);
  if (game) game.frame(dt); else if (showcase) showcase.frame(dt);
  renderer.render(scene, camera);
  // automatic quality: drop resolution (then outlines) when frames are slow, raise it again when smooth
  acc += raw; frames++; worst = Math.max(worst, raw);
  if (acc >= 2) {
    const fps = frames / acc;
    if (showFps) { $('fps').classList.remove('hide'); const i = renderer.info.render; $('fps').textContent = `${fps.toFixed(0)} fps · worst ${(worst * 1000).toFixed(0)} ms · ${Q.ratio.toFixed(2)}x · ${i.calls} calls · ${(i.triangles / 1000).toFixed(0)}k tris`; }
    if (Q.mode === 'auto' && game && !document.hidden) {
      if (fps < 40) { slowT += acc; fastT = 0; } else if (fps > 56) { fastT += acc; slowT = 0; } else { slowT = fastT = 0; }
      if (slowT >= 4) {
        slowT = 0;
        if (Q.ratio > 1.01) Q.ratio = Math.max(1, Q.ratio - 0.25);
        else if (Q.outline) { Q.outline = false; game.setOutline(false); }
        else if (Q.ratio > 0.7) Q.ratio = Math.max(0.7, Q.ratio - 0.15);
        renderer.setPixelRatio(Q.ratio); resize();
      } else if (fastT >= 12 && Q.ratio < Math.min(DPR, 1.5)) {
        fastT = 0; Q.ratio = Math.min(Math.min(DPR, 1.5), Q.ratio + 0.15); renderer.setPixelRatio(Q.ratio); resize();
      }
    }
    acc = 0; frames = 0; worst = 0;
  }
}

// ------------------------------------------------------------------ start up
applyQuality();
setChar(myChar);
landingHint();
loadKids('models/chars/', (f) => { $('loadbar').style.width = Math.round(10 + f * 85) + '%'; })
  .then(() => {
    $('loadbar').style.width = '100%';
    showcase = new Showcase();
    show(params.has('demo') ? 'menu' : 'title');
    requestAnimationFrame(loop);
    // ?demo=1 starts a solo match straight away (used to take the hub's screenshots)
    if (params.has('demo')) { $('solo').onclick(); setTimeout(() => conn && conn.send({ t: 'set', s: { map: params.get('map') === 'night' ? 'night' : 'day' } }), 50); setTimeout(() => conn && conn.send({ t: 'start' }), 150); }
  })
  .catch((err) => { console.error(err); $('loadtxt').textContent = 'Could not load the game. Check your internet and reload.'; });
