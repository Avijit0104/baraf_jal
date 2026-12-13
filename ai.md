# ai.md — Baraf Jal (handoff)

Owner: **Avijit Bose**. Read `../ai.md` and `C:\claude_work\SKILLS-AND-RULES.md` first (they live only on the owner's PC; in a cloud session, follow the rules in this file: everything free with no card, "Created by Avijit Bose" credit on every screen, keep this file current).

**What it is:** freeze tag (*baraf pani*) for phones, in 3D, 4–8 players, bots fill the empty seats. Built on a copy of **Chiclet** (`Avijit0104/chiclet`): same engine, same kids (`models/chars/*.glb` are byte-for-byte Chiclet's, and `js/shared/cast.js` is the same 10 kids). Keep them identical unless the owner says otherwise.

**Rules:** the owner approved a plan on a voice call (2026-12-12, relayed from another chat): rounds of up to 3 min, 5 rounds, 4–8 players; the hunter's touch freezes, a friend standing next to a frozen kid for 1.5 s melts them; 3 freezes in a round = out, and the first kid out hunts next round; the hunter wins a round by freezing everyone at once, runners by lasting; a 3 s shield after a rescue; sprint for everyone; a 3-2-1 before each round; the hunter gets faster as the round goes on; ice effects. The owner also asked for: a bigger map with obstacles, a minimap on the left, no lag on phones, landscape + full screen from the start, a good landing page (join by code or play with bots), tests, and a Cloudflare deploy.
**Changed from the plan after bot tests (listed in README, owner hasn't seen them yet):** hunter +1 a freeze (plan said +2), +5 for lasting a round, no hunter dash (`C.DASH_ON = false`), a 1.2 s breath after each freeze, ice melts by itself after 20 s, out kids are walking ghosts, no haystack hiding.

## Structure (same as Chiclet)
- `js/shared/` (server AND browser): `config.js` (all rule numbers in `C`, settings, the two 68×52 m maps, collision), `room.js` (rounds: COUNT 3-2-1 → PLAY → BREAK → next round; freezing, rescues, outs, scoring, snapshots), `bots.js` (runners flee, and go to melt frozen friends when the hunter is far from both; out bots wander the edge; the hunter chases the nearest kid it can freeze), `cast.js`.
- Client: `js/main.js` (UI flow), `game.js` (prediction incl. the hunter's speed-up, interpolation, HUD, minimap top-left, ice blocks, labels with 3 freeze dots and a green rescue fill, ghosts), `kids.js` (Chiclet's toon kids + an `iceAmt` shader tint, a frozen kid stops animating so it freezes in its pose, and `setGhost()`), `world.js`, `input.js`, `audio.js` ("Baraf!" is spoken for your own freezes), `net.js`, `orient.js`.
- Server: `server/server.js` (Node + ws, port 8080); `worker.mjs` + `wrangler.jsonc` (Cloudflare worker `baraf-jal`, Durable Objects `BarafRoom` and `BarafLive`, one migration `v1`).
- localStorage keys use the prefix `barafjal_`.
- Tests: `npm test` (14 rules tests, `tools/rules.test.js`, node:test); `node tools/simtest.js` (headless bot matches; prints freeze rate, rescues and how rounds ended: aim for a freeze every ~10 s and a mix of hunter and runner round wins).

## Status (2026-12-12, night)
Built in one cloud session; on GitHub `main` (and branch `main-1yttvk`).
Checked: `npm test` (14 pass); simtest (a freeze every ~10 s, rounds of 1–2.5 min, both hunter and runner round wins); headless Chromium at 812×375 and 667×375: landing, menu, lobby, solo matches on both maps (3-2-1, freezing, ice, rescue fill, shield, ghosts, round banners, minimap, results), no console errors; an online room on the Node server over WebSocket (two clients, ~20 snapshots/s, `/live`); `wrangler deploy --dry-run` bundles.
**Live (2026-12-13):** Cloudflare Workers Builds connected to this repo (worker `baraf-jal`, push to `main` = live) at https://baraf-jal.avibose000.workers.dev; first build passed, `/live` answers `{"rooms":0,"players":0}`, title, menu and a solo round load in desktop Chrome. Screenshots in `docs/screenshots/` (kept out of the deploy by `.assetsignore`). Friend's Night card added the same day.
**NOT checked:** real phones / FPS, a human-played online match.
