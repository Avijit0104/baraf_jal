# Baraf Jal

Freeze tag (*baraf pani*) in a 3D village, for phones. 4–8 players; bots fill the empty seats.

*Created by Avijit Bose*

## How to play
- One kid is the **hunter** (glowing red, with a red ring). The hunter counts, then everyone else runs.
- **Baraf!** A touch from the hunter turns you to ice. You can't move.
- **Jal!** Touch a frozen friend to melt them. They're safe for 2 s. Ice also melts by itself after 15 s.
- **Frozen 3 times in one round = out.** The kid who is out becomes the next hunter, everyone melts, and a new round starts.
- If the hunter freezes **everyone at once**, or the round clock (90 s by default) runs out, the kid frozen most that round is the next hunter.
- **RUN** sprints while your bar lasts. The hunter also has a short **DASH**, and needs about a second after each freeze before the next.

### Points
| | |
|---|---|
| On your feet (not frozen, not the hunter) | +1 every 5 s |
| Melt a frozen friend | +2 |
| Hunter: each freeze | +1 |
| Hunter: the freeze that knocks someone out | +3 more |
| Hunter: everyone frozen at once | +3 |
| Knocked out | −5 |

Most points wins. The hunter earns little, so the real goal is to stay unfrozen and keep your friends melted.

Maps: Village day, Lantern night. Phone: hold it sideways. Left thumb moves, right thumb looks. Computer: WASD, mouse drag, Shift run, Space dash.

## Run locally
```
npm install
npm start               # http://localhost:8080
node tools/simtest.js   # headless bot matches
```

## Deploy (Cloudflare Workers, free)
`npx wrangler@4 deploy` (worker name `baraf-jal`). Static files are served as assets; `/ws` goes to one Durable Object per room (`worker.mjs`), which runs the same `js/shared/room.js` as the Node server. `/live` reports `{"rooms","players"}` for the Friend's Night hub.

## Credits
Built on the Chiclet engine. Characters and animations: Quaternius *Universal Base Characters* and *Universal Animation Library* (CC0), reshaped into stylized kids by `tools/blender/build_kids.py` (the same kids as Chiclet). three.js (MIT).
