# ai.md — Baraf Jal (handoff)

Owner: **Avijit Bose**. Read `../ai.md` and `C:\claude_work\SKILLS-AND-RULES.md` first (they live only on the owner's PC; in a cloud session, follow the rules in this file: everything free with no card, "Created by Avijit Bose" credit on every screen, keep this file current).

**What it is:** freeze tag (*baraf pani*) for phones, in 3D, 4–8 players, bots fill the empty seats. Built on a copy of **Chiclet** (`Avijit0104/chiclet`): same engine, same kids (`models/chars/*.glb` are byte-for-byte Chiclet's, and `js/shared/cast.js` is the same 10 kids). Keep them identical unless the owner says otherwise.

**Rules (owner's brief, 2026-12-12):** at least 4 players (up to 8). One random hunter. The hunter's touch freezes ("Baraf!"); a runner's touch melts a frozen kid ("Jal!"). Frozen 3 times = out and the next hunter.
**Added by Claude, not yet approved by the owner** (all small numbers in `js/shared/config.js`):
- Rounds: an out ends the round, everyone melts, freeze counts reset, and the out kid becomes the hunter. Everyone frozen at once (a sweep), or the round clock (60/90/120 s, default 90), also ends the round: the kid frozen most that round becomes the hunter (ties random).
- The hunter counts 4 s at kick-off, 5 s each new round (after a 2.5 s break).
- A melted kid is safe for 2 s. The hunter can't freeze again for 1.2 s after a freeze (stops a huddle being frozen at once). Ice melts by itself after 15 s.
- Hunter runs at the same speed as everyone, and has Chiclet's dash. No haystack hiding (haystacks are plain obstacles).
- Scoring: +1 per 5 s on your feet; melt a friend +2; hunter +1 a freeze, +3 for a knock-out, +3 for a sweep; knocked out −5. Most points wins.

## Structure (same as Chiclet)
- `js/shared/` (server AND browser): `config.js` (numbers, maps, collision), `room.js` (rules, rounds, scoring, snapshots), `bots.js` (runners flee and go to melt frozen friends when the hunter is far; the hunter chases the nearest kid it can freeze), `cast.js`.
- Client: `js/main.js` (UI flow), `game.js` (prediction, interpolation, HUD, ice blocks, labels with 3 freeze dots), `kids.js` (Chiclet's toon kids + an `iceAmt` shader tint; a frozen kid stops animating, so it freezes in its pose), `world.js`, `input.js`, `audio.js` ("Baraf!" is spoken for your own freezes), `net.js`, `orient.js`.
- Server: `server/server.js` (Node + ws, port 8080); `worker.mjs` + `wrangler.jsonc` (Cloudflare worker `baraf-jal`, Durable Objects `BarafRoom` and `BarafLive`, one migration `v1`).
- localStorage keys use the prefix `barafjal_`.
- Tests: `node tools/simtest.js` (headless bot matches; prints freeze rate, rounds and how they ended).

## Status (2026-12-12)
Built in one cloud session, on branch `main-1yttvk`.
Checked: simtest (6–8 bots: a freeze every 3–4 s, rounds mostly end with a knock-out; 4–5 bots: rounds often end in a sweep); in headless Chromium at phone size (812×375): title, menu, lobby, a solo match on both maps, freezing, melting, round changes, the result screen, how-to-play, with no console errors; an online room over WebSocket on the Node server (create, a second player joins, start, ~20 snapshots/s, `/live` counts it); `wrangler deploy --dry-run` bundles.
**NOT checked:** real phones / FPS, a human-played online match, the real Cloudflare deploy (needs the owner's Cloudflare account: connect Workers Builds to this repo like Chiclet, or run `npx wrangler@4 deploy`), Friend's Night hub card (add to `friends_night/hub/games.json` with `"live": "/live"` once it's live).
