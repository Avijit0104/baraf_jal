// Headless bot matches: checks that freezes, thaws, knock-outs, rounds and the final scores all happen, with
// no bad numbers. Prints how often things happen, to tune the rules.  node tools/simtest.js
import { Room } from '../js/shared/room.js';
import { PHASE } from '../js/shared/config.js';

function match(players, map, roundTime, seconds) {
  const r = new Room('TEST');
  r.settings = { ...r.settings, players, map, roundTime, matchTime: seconds };
  r.run = () => {}; r.broadcast = () => {}; r.sendTo = () => {};
  r.start();
  const ev = {}, why = {};
  let steps = 0;
  const realNow = Date.now;
  let fake = realNow();
  Date.now = () => fake;
  while (r.phase !== PHASE.END && steps < (seconds + 60) * 20) {
    fake += 50;
    r.step(0.05);
    for (const e of r.events) {
      ev[e.e] = (ev[e.e] || 0) + 1;
      if (e.e === 'round') why[e.why] = (why[e.why] || 0) + 1;
      if (e.e === 'thaw' && e.melt) ev.melt = (ev.melt || 0) + 1;
    }
    r.events = [];
    for (const p of r.players) if (!isFinite(p.x) || !isFinite(p.z) || !isFinite(p.pts)) throw new Error('bad number ' + p.name);
    if (r.phase === PHASE.PLAY && r.players.filter((p) => p.hunter).length !== 1) throw new Error('not exactly one hunter');
    steps++;
  }
  Date.now = realNow;
  if (r.phase !== PHASE.END) throw new Error('match never ended');
  return { ev, why, res: r.results };
}

for (const [n, map, rt, sec] of [[4, 'day', 90, 180], [6, 'day', 90, 300], [8, 'night', 90, 300], [6, 'night', 60, 300], [5, 'day', 120, 480]]) {
  const { ev, why, res } = match(n, map, rt, sec);
  console.log(`${n}p ${map} round ${rt}s, ${sec}s: a freeze every ${(sec / (ev.freeze || 1)).toFixed(1)}s, ${res.rounds} rounds`, JSON.stringify(ev), 'rounds ended by', JSON.stringify(why));
  console.log('   ', res.list.map((p) => `${p.name}:${p.score}(hunt ${p.huntTime}s, frozen ${p.timesFrozen}, thaws ${p.thaws}, outs ${p.outs})`).join(' '));
  console.log('   ', res.titles.map((t) => t.title + '=' + res.list.find((p) => p.id === t.id).name).join(', '));
}
