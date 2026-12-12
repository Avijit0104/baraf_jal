// Landscape play and full screen.
// Baraf Jal is played sideways (landscape), like most phone action games.
//  - Where the browser allows it (Android Chrome and most Android browsers), the PLAY tap goes full screen
//    and locks the screen to landscape.
//  - Where it doesn't (iPhone Safari, or a phone with auto-rotate off), and the phone is held upright, the
//    whole app (#app) is turned 90° with CSS, so the game still shows sideways and the player just turns
//    the phone. Touch positions are turned back with toApp() so the joystick and camera drag still work.
// view.w / view.h are the size of the game area as the player sees it (always the wide way on a phone).

const app = document.getElementById('app');
const coarse = window.matchMedia ? window.matchMedia('(pointer: coarse)') : { matches: false };
export const view = { w: window.innerWidth, h: window.innerHeight, rot: false };
const listeners = [];
export const onViewChange = (fn) => { listeners.push(fn); };

const typing = () => {
  const a = document.activeElement;
  return !!a && (a.tagName === 'INPUT' || a.tagName === 'SELECT' || a.tagName === 'TEXTAREA');
};

export function updateView() {
  // while the keyboard is up, keep the layout still (the keyboard shrinks the screen on Android)
  if (typing() && view.set) return;
  const W = window.innerWidth, H = window.innerHeight;
  const rot = !!coarse.matches && H > W;
  view.rot = rot; view.set = true;
  app.classList.toggle('rot', rot);
  if (rot) {
    view.w = H; view.h = W;
    app.style.width = H + 'px'; app.style.height = W + 'px';
  } else {
    view.w = W; view.h = H;
    app.style.width = ''; app.style.height = '';
  }
  for (const fn of listeners) fn(view);
}

// screen position (clientX, clientY) -> position inside the game area as the player sees it
export function toApp(x, y) {
  return view.rot ? [y, view.h - x] : [x, y];
}

let pending = 0;
const later = () => { cancelAnimationFrame(pending); pending = requestAnimationFrame(updateView); };
window.addEventListener('resize', later);
window.addEventListener('orientationchange', () => { later(); setTimeout(updateView, 350); });
if (window.visualViewport) window.visualViewport.addEventListener('resize', later);
document.addEventListener('focusout', () => setTimeout(updateView, 50));
updateView();

// ------------------------------------------------------------------ full screen
const root = document.documentElement;
const reqFs = root.requestFullscreen || root.webkitRequestFullscreen;
export const canFullscreen = !!reqFs && (document.fullscreenEnabled !== false || document.webkitFullscreenEnabled);
export const isFullscreen = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
export const isStandalone = () => (window.matchMedia && window.matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches) || navigator.standalone === true;
export const isPhone = () => !!coarse.matches;

async function lockLandscape() {
  try { if (screen.orientation && screen.orientation.lock) await screen.orientation.lock('landscape'); } catch { /* not allowed here: the CSS turn covers it */ }
}

export async function enterFullscreen() {
  if (!canFullscreen || isFullscreen()) { if (isFullscreen()) lockLandscape(); return; }
  try {
    const r = reqFs.call(root, { navigationUI: 'hide' });
    if (r && r.then) await r;
  } catch { return; }
  await lockLandscape();
}

export async function exitFullscreen() {
  try { if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock(); } catch { /* ignore */ }
  try {
    const ex = document.exitFullscreen || document.webkitExitFullscreen;
    if (ex && isFullscreen()) await ex.call(document);
  } catch { /* ignore */ }
}

export const toggleFullscreen = () => (isFullscreen() ? exitFullscreen() : enterFullscreen());

const fsListeners = [];
export const onFullscreenChange = (fn) => { fsListeners.push(fn); };
const fsChanged = () => { for (const fn of fsListeners) fn(isFullscreen()); later(); };
document.addEventListener('fullscreenchange', fsChanged);
document.addEventListener('webkitfullscreenchange', fsChanged);
