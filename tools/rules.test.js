// Rules tests: freezing, rescues, shields, 3 strikes, rounds, scoring and the end of the match.
//   npm test   (node --test tools/rules.test.js)
// Bots are switched off (botStep does nothing) and kids are placed by hand, so each rule is checked on its own.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Room, openRooms } from '../js/shared/room.js';
import { C, PHASE, F, cleanSettings, huntBoost, maxSpeed } from '../js/shared/config.js';

const DT = 0.05;

// A room with n bot kids, held still, already in the PLAY phase of round 1 with the hunter done counting.
function room(n = 4, settings = {}) {
  const r = new Room('TEST');
  r.run = () => {}; r.broadcast = () => {}; r.sendTo = () => {};
  r.botStep = () => {};
  r.settings = cleanSettings({ ...r.settings, players: n, ...settings });
  r.start();
  run(r, C.COUNTDOWN + 0.01);
  r.hunter().countT = 0;
  const [h, ...runners] = [r.hunter(), ...r.players.filter((p) => !p.hunter)];
  // the hunter at the origin, the runners far away in a row
  put(h, 0, 0);
  runners.forEach((p, i) => put(p, -20 + i * 8, 15));
  r.events = [];
  return { r, h, runners };
}
const put = (p, x, z) => { p.x = x; p.z = z; };
function run(r, secs) { for (let t = 0; t < secs - 1e-9; t += DT) r.step(DT); }
const evs = (r, e) => r.events.filter((x) => x.e === e);

test('a touch from the hunter freezes, and earns the hunter a point', () => {
  const { r, h, runners: [a] } = room();
  put(a, 0.5, 0);
  r.step(DT);
  assert.equal(a.ice, true);
  assert.equal(a.frozenRound, 1);
  assert.equal(h.pts, C.PTS_FREEZE);
  assert.equal(evs(r, 'freeze').length, 1);
});

test('the hunter cannot freeze while counting, or right after a freeze', () => {
  const { r, h, runners: [a, b] } = room();
  h.countT = 1;
  put(a, 0.5, 0);
  r.step(DT);
  assert.equal(a.ice, false, 'still counting');
  h.countT = 0;
  r.step(DT);
  assert.equal(a.ice, true);
  put(b, 0, 0.5);
  run(r, C.FREEZE_CD - 0.2);
  assert.equal(b.ice, false, 'hands need a breath');
  run(r, 0.3);
  assert.equal(b.ice, true);
});

test('a friend melts a frozen kid by standing next to them for 1.5 s, and gets +3', () => {
  const { r, h, runners: [a, b] } = room();
  put(a, 0.5, 0); r.step(DT);
  assert.equal(a.ice, true);
  put(h, 20, -15);
  put(b, 1.5, 0); // 1 m away
  const before = b.pts;
  run(r, C.RESCUE_TIME - 0.2);
  assert.equal(a.ice, true, 'not yet');
  assert.ok(a.rescueT > 1, 'the rescue is filling up');
  run(r, 0.3);
  assert.equal(a.ice, false, 'melted');
  assert.equal(b.thaws, 1);
  assert.ok(b.pts >= before + C.PTS_RESCUE);
  assert.ok(a.safeT > C.SHIELD - 0.3, 'shield on');
});

test('stepping away loses the rescue', () => {
  const { r, h, runners: [a, b] } = room();
  put(a, 0.5, 0); r.step(DT);
  put(h, 20, -15);
  put(b, 1.5, 0);
  run(r, 1.0);
  put(b, 10, 0);
  run(r, 0.6);
  assert.equal(a.ice, true);
  assert.equal(a.rescueT, 0);
});

test('the shield stops a freeze; after it ends the hunter can freeze again', () => {
  const { r, h, runners: [a] } = room();
  a.safeT = 1;
  put(a, 0.5, 0);
  run(r, 0.5);
  assert.equal(a.ice, false);
  run(r, 0.6);
  assert.equal(a.ice, true);
});

test('ice melts by itself after a while (no rescuer gets points)', () => {
  const { r, h, runners: [a] } = room();
  put(a, 0.5, 0); r.step(DT);
  put(h, 20, -15);
  run(r, C.MELT + 0.1);
  assert.equal(a.ice, false);
  assert.equal(evs(r, 'thaw').find((e) => e.b === a.id).melt, true);
});

test('the third freeze in a round puts a kid out: a ghost that nobody can freeze or melt', () => {
  const { r, h, runners: [a, b, c] } = room();
  for (let i = 0; i < 3; i++) {
    put(a, 0.5, 0); a.safeT = 0; h.freezeCd = 0;
    r.step(DT);
    if (i < 2) { assert.equal(a.ice, true); a.ice = false; }
  }
  assert.equal(a.out, true);
  assert.equal(a.ice, false, 'out kids are not ice');
  assert.equal(r.phase, PHASE.PLAY, 'the round goes on');
  h.freezeCd = 0; r.step(DT);
  assert.equal(a.ice, false, 'a ghost cannot be frozen');
  // survival points stop for a ghost
  const pts = a.pts;
  put(h, 20, -15);
  run(r, 12);
  assert.equal(a.pts, pts);
});

test('freezing everyone at once wins the round for the hunter (+10), and the first kid out hunts next', () => {
  const { r, h, runners: [a, b, c] } = room();
  // b goes out first
  for (let i = 0; i < 3; i++) { put(b, 0.5, 0); b.safeT = 0; b.ice = false; h.freezeCd = 0; r.step(DT); }
  assert.equal(b.out, true);
  for (const p of [a, c]) { put(p, 0.5, 0); h.freezeCd = 0; r.step(DT); put(p, 30, 20); }
  const end = evs(r, 'roundEnd')[0];
  assert.ok(end, 'the round ended');
  assert.equal(end.why, 'sweep');
  assert.equal(end.to, b.id);
  assert.equal(h.sweeps, 1);
  assert.equal(r.phase, PHASE.BREAK);
  // after the break: a new round, b hunts, everyone fresh and spread out, 3-2-1 first
  run(r, C.ROUND_BREAK + 0.05);
  assert.equal(r.phase, PHASE.COUNT);
  assert.equal(r.round, 2);
  assert.equal(r.hunter(), b);
  for (const p of r.players) { assert.equal(p.ice, false); assert.equal(p.out, false); assert.equal(p.frozenRound, 0); }
  for (const p of r.players) if (p !== b) assert.ok(Math.hypot(p.x - b.x, p.z - b.z) > 8, 'runners start away from the hunter');
});

test('lasting the round wins it for the runners: those on their feet get +5, the most-frozen kid hunts next', () => {
  const { r, h, runners: [a, b, c] } = room(4, { roundTime: 120 });
  put(a, 0.5, 0); r.step(DT); // a frozen once
  a.ice = false; a.safeT = 0;
  h.freezeCd = 0; put(a, 0.5, 0); r.step(DT); // a frozen twice, still frozen
  put(h, 30, -20);
  put(a, -30, 20); put(b, 30, 20); put(c, -30, -20);
  a.iceT = -999; // keep a frozen to the end
  run(r, 121);
  const end = evs(r, 'roundEnd')[0];
  assert.equal(end.why, 'time');
  assert.equal(end.to, a.id);
  assert.deepEqual(end.standing.sort(), [b.id, c.id].sort());
  assert.equal(b.lasted, 1);
  assert.equal(a.lasted, 0);
  assert.equal(r.roundWins.runners, 1);
});

test('runners earn 1 point every 10 s on their feet; the hunter does not', () => {
  const { r, h, runners: [a] } = room();
  run(r, 30.01);
  assert.equal(a.pts, 3);
  assert.equal(h.pts, 0);
});

test('the hunter gets faster as the round goes on', () => {
  assert.equal(huntBoost(0, 180), 1);
  assert.ok(Math.abs(huntBoost(180, 180) - (1 + C.HUNT_RAMP)) < 1e-9);
  assert.ok(huntBoost(90, 180) > 1 && huntBoost(90, 180) < 1 + C.HUNT_RAMP);
  assert.ok(maxSpeed(true, false, false, 1.1) > maxSpeed(false, false, false, 1.1), 'only the hunter');
});

test('the match ends after the chosen number of rounds, with results', () => {
  const { r, h } = room(5, { rounds: 3, roundTime: 120 });
  for (const p of r.players) if (!p.hunter) put(p, 30 * Math.random() - 15, 20);
  put(r.hunter(), -30, -20);
  run(r, 3 * (120 + C.ROUND_BREAK + C.COUNTDOWN + 1));
  assert.equal(r.phase, PHASE.END);
  assert.equal(r.results.rounds, 3);
  assert.equal(r.results.list.length, 5);
  const scores = r.results.list.map((p) => p.score);
  assert.deepEqual(scores, [...scores].sort((x, y) => y - x), 'sorted best first');
});

test('snapshots carry the flags and numbers the phone needs', () => {
  const { r, h, runners: [a, b] } = room();
  let snap;
  r.broadcast = (m) => { if (m.t === 's') snap = m; };
  put(a, 0.5, 0); r.step(DT);
  put(h, 20, -15); put(b, 1.4, 0); run(r, 0.5);
  r.snapshot();
  const row = (p) => snap.p.find((x) => x[0] === p.id);
  assert.ok(row(h)[5] & F.HUNT);
  assert.ok(row(a)[5] & F.ICE);
  assert.equal(row(a)[8], 1, 'freezes this round');
  assert.ok(row(a)[11] > 0, 'rescue progress');
  assert.equal(snap.rd, 1);
  assert.ok(snap.hb >= 1000);
});

test('people joining and leaving: a newcomer takes over a bot mid-match; a leaver is replaced by a bot', () => {
  const r = new Room('TEST');
  r.run = () => {};
  const sent = [];
  r.connect(1, (m) => sent.push(m));
  r.message(1, { t: 'hi', name: 'Avi<b>', char: 3, cid: 'x' });
  assert.equal(r.players[0].name, 'Avib');
  r.message(1, { t: 'set', s: { rounds: 99, map: 'night' } });
  assert.equal(r.settings.rounds, 5, 'bad values are ignored');
  assert.equal(r.settings.map, 'night');
  r.message(1, { t: 'start' });
  assert.equal(r.players.length, r.settings.players);
  r.connect(2, () => {});
  r.message(2, { t: 'hi', name: 'Late', cid: 'y' });
  assert.equal(r.players.filter((p) => !p.bot).length, 2);
  r.disconnect(2);
  assert.equal(r.players.filter((p) => !p.bot).length, 1);
  assert.equal(r.players.length, r.settings.players, 'the kid stays, now a bot');
  r.stop();
});

// "Let anyone join": a lobby with two people in it (the first is the host), the messages each one got
function lobbyRoom() {
  const r = new Room('ABCD');
  r.run = () => {};
  const got = { 1: [], 2: [] };
  r.connect(1, (m) => got[1].push(m)); r.connect(2, (m) => got[2].push(m));
  r.message(1, { t: 'hi', name: 'Riya', char: 0, cid: 'a' });
  r.message(2, { t: 'hi', name: 'Sam', char: 1, cid: 'b' });
  const last = (n) => got[n].filter((m) => m.t === 'lobby').at(-1);
  return { r, last };
}

test('open to anyone: off by default, only the host can turn it on, everyone hears it', () => {
  const { r, last } = lobbyRoom();
  assert.equal(r.open, false);
  assert.equal(last(2).open, false);
  r.message(2, { t: 'open', on: true }); // not the host
  assert.equal(r.open, false);
  r.message(1, { t: 'open', on: true });
  assert.equal(r.open, true);
  assert.equal(last(1).open, true); assert.equal(last(2).open, true);
  assert.deepEqual({ ...r.liveInfo(), since: 0 }, { players: 2, open: true, lobby: true, max: C.MAX_PLAYERS, host: 'Riya', since: 0 });
  // the host leaves: Sam becomes host, the room stays open, and Sam can turn it off
  r.disconnect(1);
  assert.equal(r.open, true);
  assert.equal(r.liveInfo().host, 'Sam');
  r.message(2, { t: 'open', on: false });
  assert.equal(r.open, false);
});

test('open to anyone: a started room is no longer listed', () => {
  const { r } = lobbyRoom();
  r.broadcast = () => {}; r.sendTo = () => {};
  r.message(1, { t: 'open', on: true });
  assert.equal(openRooms([{ room: r.code, ...r.liveInfo() }]).length, 1);
  r.message(1, { t: 'start' });
  assert.equal(r.liveInfo().lobby, false);
  assert.deepEqual(openRooms([{ room: r.code, ...r.liveInfo() }]), []);
  r.stop();
});

test('the open list of /live: only open lobbies with a free seat and people in them, newest first, at most 8', () => {
  const e = (room, o) => ({ room, players: 2, open: true, lobby: true, max: 8, host: 'Riya', since: 1, ...o });
  assert.deepEqual(openRooms([
    e('AAAA', { open: false }), e('BBBB', { lobby: false }), e('CCCC', { players: 8 }), e('DDDD', { players: 0 }), e('solo'),
    e('EEEE', { since: 5, host: '  <b>A very long name indeed</b> ' }), e('FFFF', { since: 9, host: '' }),
  ]), [{ room: 'FFFF', host: 'Host', players: 2, max: 8 }, { room: 'EEEE', host: 'bA very long nam', players: 2, max: 8 }]);
  assert.equal(openRooms(Array.from({ length: 12 }, (_, i) => e('ABC' + 'ABCDEFGHJKLM'[i]))).length, 8);
});
