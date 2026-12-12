// Small synthesized sounds (Web Audio), no files. The "Chiclet!" shout uses the phone's speech voice when it has one.
let ctx = null, master = null, muted = false;
function ac() {
  if (!ctx) {
    const A = window.AudioContext || window.webkitAudioContext;
    if (!A) return null;
    ctx = new A(); master = ctx.createGain(); master.gain.value = 0.5; master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}
function tone(f, d, type = 'sine', v = 0.3, slide = 0, delay = 0) {
  const c = ac(); if (!c || muted) return;
  const t = c.currentTime + delay, o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, f + slide), t + d);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + d + 0.05);
}
function noise(d, v = 0.2, f = 1200, delay = 0) {
  const c = ac(); if (!c || muted) return;
  const t = c.currentTime + delay, b = c.createBuffer(1, Math.ceil(c.sampleRate * d), c.sampleRate), x = b.getChannelData(0);
  for (let i = 0; i < x.length; i++) x[i] = (Math.random() * 2 - 1) * (1 - i / x.length);
  const s = c.createBufferSource(), fl = c.createBiquadFilter(), g = c.createGain();
  s.buffer = b; fl.type = 'bandpass'; fl.frequency.value = f; g.gain.value = v;
  s.connect(fl); fl.connect(g); g.connect(master); s.start(t);
}
export const sfx = {
  unlock: () => ac(),
  setMuted: (m) => { muted = m; },
  get muted() { return muted; },
  tick: () => tone(880, 0.08, 'square', 0.12),
  go: () => { tone(660, 0.12, 'square', 0.15); tone(990, 0.25, 'square', 0.15, 0, 0.12); },
  catch: () => { noise(0.12, 0.35, 900); tone(520, 0.18, 'triangle', 0.25, -200); },
  caught: () => { tone(300, 0.35, 'sawtooth', 0.18, -140); noise(0.2, 0.25, 500); },
  dash: () => noise(0.25, 0.25, 2200),
  hide: () => noise(0.35, 0.3, 700),
  found: () => { noise(0.3, 0.35, 600); tone(700, 0.2, 'square', 0.15, 300); },
  touch: (n) => tone(500 + n * 90, 0.12, 'triangle', 0.22),
  call: () => {
    tone(1400, 0.18, 'sine', 0.25, 600); tone(2000, 0.35, 'sine', 0.25, -400, 0.2); // whistle
    if (!muted && window.speechSynthesis) {
      try { const u = new SpeechSynthesisUtterance('Chiclet!'); u.rate = 1.15; u.pitch = 1.5; u.volume = 1; speechSynthesis.cancel(); speechSynthesis.speak(u); } catch { /* no voice */ }
    }
  },
  end: () => { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.25, 'triangle', 0.2, 0, i * 0.13)); },
  step: () => noise(0.04, 0.05, 300),
};
export function buzz(p) { try { if (navigator.vibrate) navigator.vibrate(p); } catch { /* not supported */ } }
