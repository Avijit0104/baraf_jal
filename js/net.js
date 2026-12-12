// Connections. Online: a WebSocket to the server (/ws). Solo: a Room running right here in the browser,
// with the same messages, so the game code never needs to know which one it is talking to.
import { Room } from './shared/room.js';

export class OnlineConn {
  constructor({ code, create }) {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const q = create ? 'new=1' : 'room=' + encodeURIComponent(code);
    this.ws = new WebSocket(`${proto}://${location.host}/ws?${q}`);
    this.onmsg = null; this.onclose = null; this.open = false;
    this.queue = [];
    this.ws.onopen = () => { this.open = true; for (const m of this.queue) this.ws.send(m); this.queue = []; };
    this.ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch { return; } this.onmsg && this.onmsg(m); };
    this.ws.onclose = () => { this.open = false; this.onclose && this.onclose(); };
    this.ws.onerror = () => {};
  }
  send(m) { const s = JSON.stringify(m); if (this.open) this.ws.send(s); else this.queue.push(s); }
  close() { this.onclose = null; try { this.ws.close(); } catch { /* already closed */ } }
}

export class LocalConn {
  constructor() {
    this.room = new Room('SOLO');
    this.onmsg = null; this.onclose = null;
    this.room.connect(1, (m) => { if (this.onmsg) this.onmsg(m); });
  }
  send(m) { this.room.message(1, m); }
  close() { this.room.disconnect(1); this.room.stop(); }
}

export function clientId() {
  let id = sessionStorage.getItem('barafjal_cid');
  if (!id) { id = Math.random().toString(36).slice(2) + Date.now().toString(36); sessionStorage.setItem('barafjal_cid', id); }
  return id;
}
