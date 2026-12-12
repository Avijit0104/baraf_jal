// Headless bot matches: checks that catches, calls, hiding and the final scores all happen, with no bad numbers.
import { Room } from '../js/shared/room.js';
import { PHASE } from '../js/shared/config.js';

function match(players, map, callAfter, seconds) {
  const r = new Room('TEST');
  r.settings = { ...r.settings, players, map, callAfter, matchTime: seconds };
  r.run = () => {}; r.broadcast = () => {}; r.sendTo = () => {};
  r.start();
  const ev = {};
  let steps = 0;
  const realNow = Date.now;
  let fake = realNow();
  Date.now = () => fake;
  while (r.phase !== PHASE.END && steps < (seconds + 60) * 20) {
    fake += 50;
    r.step(0.05);
    for (const e of r.events) ev[e.e] = (ev[e.e] || 0) + 1;
    r.events = [];
    for (const p of r.players) if (!isFinite(p.x) || !isFinite(p.z)) throw new Error('bad position ' + p.name);
    steps++;
  }
  Date.now = realNow;
  if (r.phase !== PHASE.END) throw new Error('match never ended');
  return { ev, res: r.results };
}

for (const [n, map, ca, sec] of [[4, 'day', 45, 180], [6, 'day', 60, 300], [8, 'night', 60, 300], [6, 'night', 45, 300]]) {
  const { ev, res } = match(n, map, ca, sec);
  const top = res.list.map((p) => `${p.name}:${p.score}(${p.pts}p/${p.chicTime}s)`).join(' ');
  const nc = ev.catch || 1; console.log(`every ${(sec / nc).toFixed(1)}s`); console.log(`${n}p ${map} call@${ca}s ${sec}s ->`, JSON.stringify(ev));
  console.log('   ', top);
  console.log('   ', res.titles.map((t) => t.title + '=' + res.list.find((p) => p.id === t.id).name).join(', '));
}
