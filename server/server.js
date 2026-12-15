// Local / any-Node server: serves the game files and runs rooms over WebSocket (/ws).
// Production runs the same Room code inside a Cloudflare Durable Object (worker.mjs).
//   npm install && npm start   ->  http://localhost:8080
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { Room, makeCode, openRooms } from '../js/shared/room.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT) || 8080;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.glb': 'model/gltf-binary',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8' };
const PUBLIC = ['index.html', 'manifest.webmanifest', 'sw.js', 'icon.svg', 'css/', 'js/', 'vendor/', 'models/', 'icons/'];

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/healthz') { res.writeHead(200, { 'Cache-Control': 'no-store' }); return res.end('ok'); }
  if (url.pathname === '/live') { // same answer as the Cloudflare Worker's /live, for the Friend's Night hub
    let roomsLive = 0, players = 0;
    const live = [];
    for (const r of rooms.values()) { const n = r.humans().length; if (n) { roomsLive++; players += n; live.push({ room: r.code, ...r.liveInfo() }); } }
    res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify({ rooms: roomsLive, players, open: openRooms(live) }));
  }
  let rel = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'index.html';
  if (rel.includes('..') || !PUBLIC.some((p) => (p.endsWith('/') ? rel.startsWith(p) : rel === p))) { res.writeHead(404); return res.end('Not found'); }
  const file = path.join(ROOT, rel);
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

const rooms = new Map();
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });
let nextConn = 1;
wss.on('connection', (ws, req) => {
  const url = new URL(req.url, 'http://x');
  let code = String(url.searchParams.get('room') || '').toUpperCase();
  let room;
  if (url.searchParams.get('new')) {
    code = makeCode((c) => rooms.has(c));
    room = new Room(code, { onEmpty: (r) => rooms.delete(r.code) });
    rooms.set(code, room);
  } else room = rooms.get(code);
  if (!room) { ws.send(JSON.stringify({ t: 'noroom' })); return ws.close(); }
  const id = nextConn++;
  room.connect(id, (m) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); });
  ws.on('message', (data) => { try { room.message(id, JSON.parse(data)); } catch { /* ignore bad messages */ } });
  ws.on('close', () => room.disconnect(id));
});

server.listen(PORT, () => console.log(`Baraf Jal on http://localhost:${PORT}`));
