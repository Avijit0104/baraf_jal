// End-of-match scoreboard: a podium for the top 3 (big kid faces, crown, counting-up scores), your own few stats as
// icons, the awards as small badges, everyone else in a compact list, and a big PLAY AGAIN. Few words on purpose.
// Remembers your best score and win streak on this phone, and tells you how close the next place was.
// Same file in Chiclet and Baraf Jal: the game-specific parts (stat icons, award icons, confetti or snow) come in `o`.
import { face, esc } from './game.js';
import { sfx } from './audio.js';

const $ = (id) => document.getElementById(id);
const ORD = (n) => n + (n >= 11 && n <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
const calm = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
let timers = [];
const later = (ms, f) => timers.push(setTimeout(f, ms));

// o: { myId, host, store, stats(p) -> [[icon, value, label]], awards: { title: icon }, badge: html, fx: 'confetti'|'snow', colors }
export function renderResults(r, o) {
  for (const t of timers) clearTimeout(t);
  timers = [];
  const list = r.list || [], meI = list.findIndex((p) => p.id === o.myId), me = list[meI];
  const nm = (p) => (p.id === o.myId ? 'You' : esc(p.name));

  // headline + how close it was
  $('restitle').textContent = meI === 0 ? 'You win!' : meI > 0 ? ORD(meI + 1) + ' place' : 'Match over';
  $('result').dataset.place = meI >= 0 ? Math.min(meI + 1, 4) : 0;
  let nudge = '';
  if (meI > 0) nudge = `Just <b>${list[meI - 1].score - me.score + 1}</b> more to beat ${nm(list[meI - 1])}`;
  else if (meI === 0 && list[1] && me.score > list[1].score) nudge = `Ahead by <b>${me.score - list[1].score}</b>`;
  $('resnudge').innerHTML = nudge;

  // your best score and win streak on this phone
  let badges = o.badge || '';
  if (me) {
    const best = o.store.get('best', null), streak = meI === 0 ? o.store.get('streak', 0) + 1 : 0;
    o.store.set('streak', streak);
    if (best === null || me.score > best) o.store.set('best', me.score);
    if (best !== null && me.score > best) badges += '<span class="rb new">⭐ New best!</span>';
    else if (best !== null) badges += `<span class="rb" title="Your best score">⭐ ${best}</span>`;
    if (streak >= 2) badges += `<span class="rb fire" title="Wins in a row">🔥 ${streak} in a row</span>`;
  }
  $('rbadges').innerHTML = badges;

  // podium: 2nd, 1st, 3rd. Revealed 3rd first, the winner last.
  const reveal = [0.95, 0.55, 0.15];
  $('podium').innerHTML = [1, 0, 2].filter((i) => list[i]).map((i) => {
    const p = list[i];
    return `<div class="pd p${i + 1}${p.id === o.myId ? ' me' : ''}" style="--d:${reveal[i]}s">
      <div class="pava">${i === 0 ? '<i class="crown">👑</i>' : ''}${face(p.char, 'big')}${p.bot ? '<i class="bot">🤖</i>' : ''}</div>
      <div class="pname">${nm(p)}</div><b class="pscore" data-to="${p.score}">0</b><div class="pblock">${i + 1}</div></div>`;
  }).join('');

  // your stats as icons
  $('mystats').innerHTML = me ? o.stats(me).map(([ic, v, l]) => `<div><span><i>${ic}</i><b>${v}</b></span><small>${l}</small></div>`).join('') : '';

  // awards
  $('titles').innerHTML = (r.titles || []).slice(0, 4).map((t, k) => {
    const p = list.find((x) => x.id === t.id); if (!p) return '';
    return `<div class="aw" style="--d:${1.3 + k * 0.12}s" title="${esc(t.why)}"><i>${o.awards[t.title] || '🏅'}</i>${face(p.char)}<div><small>${esc(t.title)}</small><b>${nm(p)}</b></div></div>`;
  }).join('');

  // everyone else
  $('rest').innerHTML = list.slice(3).map((p, k) => `<li class="${p.id === o.myId ? 'me' : ''}"><em>${k + 4}</em>${face(p.char)}<span>${nm(p)}${p.bot ? ' 🤖' : ''}</span><b>${p.score}</b></li>`).join('');

  $('again').classList.toggle('hide', !o.host);
  $('waitagain').classList.toggle('hide', !!o.host);

  // confetti (or snow), drums for 3rd and 2nd, a fanfare for the winner, numbers counting up as each one lands
  const quiet = calm();
  $('resfx').innerHTML = quiet ? '' : Array.from({ length: 30 }, (_, i) => {
    const c = o.colors[i % o.colors.length], R = Math.random;
    return `<i style="left:${(R() * 100).toFixed(1)}%;--c:${c};--t:${(2.4 + R() * 1.8).toFixed(2)}s;--dl:${(R() * 1.6).toFixed(2)}s;--r:${Math.round(R() * 720 - 360)}deg;--s:${(0.7 + R() * 0.6).toFixed(2)}">${o.fx === 'snow' ? '❄' : ''}</i>`;
  }).join('');
  for (const el of $('podium').querySelectorAll('.pd')) {
    const num = el.querySelector('.pscore'), to = +num.dataset.to, d = parseFloat(el.style.getPropertyValue('--d')) * 1000;
    if (quiet) { num.textContent = to; continue; }
    later(d + 150, () => {
      if (el.classList.contains('p1')) sfx.go(); else sfx.tick();
      const t0 = performance.now();
      const step = (t) => {
        const k = Math.min(1, (t - t0) / 650);
        num.textContent = Math.round(to * (1 - Math.pow(1 - k, 3)));
        if (k < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
  }
}
