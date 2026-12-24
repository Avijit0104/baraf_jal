// Baraf Jal on Cloudflare Workers (free plan). Static files are served from the assets; /ws goes to one
// Durable Object per room (named by its code), which runs the same Room code as server/server.js.
// The object stays awake only while a room has people in it: an empty room stops its timer and closes.
// /live tells the Friend's Night hub how many people are playing: each room reports its head count to one
// small BarafLive object, which adds them up. A room whose host turned on "Let anyone join" also reports its
// host, seat cap and whether it is still in the lobby, and BarafLive lists it under "open" while it has a free seat.
import { DurableObject } from 'cloudflare:workers';
import { Room, makeCode, openRooms } from './js/shared/room.js';

const LIVE_HEADERS = { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' };
const LIVE_BEAT_MS = 60_000;   // a room with people in it reports its head count at least this often
const LIVE_STALE_MS = 150_000; // a report older than this no longer counts (the room shut down without saying)
let liveCache = { at: 0, body: null };

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/healthz') return new Response('ok', { headers: { 'Cache-Control': 'no-store' } });
    if (url.pathname === '/live') {
      // for the Friend's Night hub's cards (any site may read it); kept 15 s per Worker instance
      if (!liveCache.body || Date.now() - liveCache.at > 15_000) {
        try {
          const r = await env.LIVE.get(env.LIVE.idFromName('live')).fetch('https://live/count');
          liveCache = { at: Date.now(), body: await r.text() };
        } catch { liveCache = { at: Date.now(), body: '{"rooms":0,"players":0,"open":[]}' }; }
      }
      return new Response(liveCache.body, { headers: LIVE_HEADERS });
    }
    if (url.pathname === '/ws') {
      if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
      let code = String(url.searchParams.get('room') || '').toUpperCase();
      const fresh = !!url.searchParams.get('new');
      if (fresh) code = makeCode();
      if (!/^[A-Z]{4}$/.test(code)) return new Response('Bad room', { status: 400 });
      const stub = env.ROOMS.get(env.ROOMS.idFromName(code), { locationHint: 'apac' });
      const fwd = new URL(request.url);
      fwd.searchParams.set('room', code);
      if (fresh) fwd.searchParams.set('new', '1');
      return stub.fetch(new Request(fwd, request));
    }
    return env.ASSETS.fetch(request);
  },
};

const IDLE_MS = 15 * 60_000; // lobbies and finished rooms close after 15 min without a match

export class BarafRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.room = null;
    this.nextConn = 1;
  }

  async fetch(request) {
    const url = new URL(request.url);
    const code = url.searchParams.get('room');
    this.code = code;
    const pair = new WebSocketPair();
    const ws = pair[1];
    ws.accept();
    if (!this.room) {
      if (!url.searchParams.get('new')) { ws.send(JSON.stringify({ t: 'noroom' })); ws.close(1000, 'no room'); return new Response(null, { status: 101, webSocket: pair[0] }); }
      this.room = new Room(code, { onEmpty: () => { this.room = null; this.report(); } });
      this.idleCheck();
    }
    const room = this.room;
    const id = this.nextConn++;
    // a snapshot goes to everyone in the room: turn it into text once, not once per person
    room.connect(id, (m) => { try { ws.send(this.encode(m)); } catch { /* closed */ } });
    ws.addEventListener('message', (ev) => {
      if (typeof ev.data !== 'string' || ev.data.length > 4096) return;
      let m = null;
      try { m = JSON.parse(ev.data); room.message(id, m); } catch { /* ignore */ }
      // moves and pings (20+ a second each) never change the head count, so they skip the live report
      if (!m || (m.t !== 'mv' && m.t !== 'ping')) this.report();
    });
    const bye = () => { room.disconnect(id); this.report(); };
    ws.addEventListener('close', bye);
    ws.addEventListener('error', bye);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  encode(m) {
    if (m !== this.lastMsg) { this.lastMsg = m; this.lastText = JSON.stringify(m); }
    return this.lastText;
  }

  // Tell BarafLive how many people are in this room and whether it is open to anyone, as soon as any of that
  // changes (someone joins or leaves, the host flips the switch or starts, the host moves on), and every minute
  // so it isn't dropped. It runs after every message, so a start or a full room stops the listing at once.
  report(beat = false) {
    const info = this.room ? this.room.liveInfo() : { players: 0 };
    const body = JSON.stringify({ room: this.code, ...info });
    if (!beat && body === this.reported) return;
    this.reported = body;
    const live = this.env.LIVE.get(this.env.LIVE.idFromName('live'));
    this.ctx.waitUntil(live.fetch('https://live/report', { method: 'POST', body }).catch(() => {}));
  }

  idleCheck() {
    clearInterval(this.idleTimer);
    let quietSince = Date.now();
    this.idleTimer = setInterval(() => {
      const r = this.room;
      if (!r) return clearInterval(this.idleTimer);
      if (r.humans().length) this.report(true);
      if (r.phase !== 0 && r.phase !== 4) quietSince = Date.now();
      if (Date.now() - quietSince > IDLE_MS) { r.broadcast({ t: 'closed' }); r.stop(true); clearInterval(this.idleTimer); }
    }, 60_000);
  }
}

// Adds up the rooms' head counts for /live. Each report is kept in storage with its time, so the count
// survives this object being put to sleep; reports that stop coming in fall out after LIVE_STALE_MS.
export class BarafLive extends DurableObject {
  async fetch(request) {
    const now = Date.now();
    if (request.method === 'POST') {
      let m = {};
      try { m = await request.json(); } catch { /* ignore */ }
      const room = String(m.room || '');
      if (!/^[A-Z]{4}$/.test(room)) return new Response('Bad room', { status: 400 });
      const players = Math.max(0, Math.min(64, Number(m.players) | 0));
      if (players) {
        const v = { players, at: now };
        if (m.open === true) Object.assign(v, { open: true, lobby: m.lobby === true, max: Math.max(1, Math.min(64, Number(m.max) | 0)),
          host: String(m.host || '').slice(0, 40), since: Number(m.since) || now });
        await this.ctx.storage.put(room, v);
      } else await this.ctx.storage.delete(room);
      return new Response('ok');
    }
    let rooms = 0, players = 0;
    const stale = [], live = [];
    for (const [room, v] of await this.ctx.storage.list()) {
      if (!v || now - v.at > LIVE_STALE_MS) stale.push(room);
      else { rooms++; players += v.players; live.push({ room, ...v }); }
    }
    if (stale.length) await this.ctx.storage.delete(stale.slice(0, 128));
    return Response.json({ rooms, players, open: openRooms(live) });
  }
}
