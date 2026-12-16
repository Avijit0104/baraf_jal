# Baraf Jal

Freeze tag (*baraf pani*) in a 3D village, for phones. 4–8 players; bots fill the empty seats.

*Created by Avijit Bose*

**Play now:** https://baraf-jal.avibose000.workers.dev (also on the [Friend's Night](https://friends-night.avibose000.workers.dev) hub)

| Title | Menu | In a round |
|---|---|---|
| ![Title screen](docs/screenshots/1-title.webp) | ![Menu with the kids](docs/screenshots/2-menu.webp) | ![Frozen in a round while a friend runs to melt you](docs/screenshots/3-play.webp) |

## How to play
- **Rounds.** A match is 5 rounds (3, 5 or 7 in the lobby) of up to 3 minutes (2, 3 or 4). Every round starts with a 3-2-1, then the **hunter** (glowing red, red ring) counts 3 seconds while everyone else runs. The first hunter is random.
- **Baraf!** A touch from the hunter turns you to ice. You can't move. Getting close counts: bodies touching or about a hand's reach apart.
- **Jal!** Stand next to a frozen friend for **1.5 seconds** to melt them. Their name tag fills up green while you do. A melted kid gets a **3-second shield**. Ice also melts by itself after 20 seconds.
- **3 strikes.** Frozen 3 times in one round = **out**: you watch as a see-through ghost until the round ends. The **first kid out is the next round's hunter**. If nobody went out, the kid frozen most that round hunts next.
- **Who wins a round:** the hunter, by freezing everyone at once; the runners, by lasting until the round clock runs out.
- The hunter gets **a little faster as the round goes on** (up to 14% by the end), so the last seconds get tense.
- **RUN** sprints while your bar lasts. The hunter runs and sprints a little faster than everyone. The hunter needs about a second after each freeze before the next. A kid with a shield has a green 🛡 SHIELD name tag.
- **Bots: Easy, Medium or Hard**, picked in the waiting room before a match with bots: on Easy the bots run clearly slower than people, on Medium a little slower, on Hard just as fast. It never changes a person's speed.

### Points
| | |
|---|---|
| On your feet (not frozen, not out, not the hunter) | +1 every 10 s |
| Melt a frozen friend | +3 |
| Still on your feet when the round clock runs out | +5 |
| Hunter: each freeze | +1 |
| Hunter: everyone frozen at once | +10 |

Most points after the last round wins. The result screen also gives titles: Ice master, Rescuer, Never frozen, Last one standing, Snowman.

### Screen
Minimap top-left (the whole field: obstacles, the hunter in red, frozen kids in blue, ghosts as rings, you in yellow, and where your camera looks), scores top-right, round number and round clock at the top. Phones play sideways: the first tap goes full screen and turns the screen where the phone allows it; otherwise the game turns itself. There is a full-screen button in the menu and in the game. Left thumb moves, right thumb looks. Computer: WASD, mouse drag, Shift to run.

Maps: Village day and Lantern night, both 68 × 52 m with trees, haystacks, ponds, carts, woodpiles, a well and more to run round.

## Changes from the plan agreed on the call (and why)
The plan was: 3-minute rounds; a rescue by standing next to a frozen friend for 1.5 s; 3 freezes = out and the next hunter (the first out if several); the hunter wins by freezing everyone, runners by lasting; runners 1 point per 10 s and 3 per rescue, hunter 2 per freeze and 10 for a full freeze-out; 5 rounds; sprint for everyone; a 3 s shield; ice effects; a countdown before each round; the hunter getting faster. All of that is in. Adjusted after headless bot matches:
- **Hunter freeze = +1, not +2.** At +2 the kids who spent the most time as hunter won most matches; it should pay to stay a runner.
- **+5 for lasting a round** (the runners' "win" needed a reward too).
- **The hunter has no dash** (Chiclet's hunter has one). With it the hunter froze everyone in about 20 s and runners never won a round. Its only edge is now the speed-up during the round.
- **A 1.2 s breath after each freeze**, so a hunter can't freeze a huddle of kids in one go.
- **Ice melts by itself after 20 s**, so nobody stands frozen for minutes with no friend nearby.
- **Out kids are ghosts** (they can walk round and watch) rather than leaving the field.
- **No haystack hiding** (Chiclet has it; here haystacks are just in the way).

## Run locally
```
npm install
npm start               # http://localhost:8080
npm test                # rules tests (node --test)
node tools/simtest.js   # headless bot matches: how often freezes, rescues and round wins happen
```

## Deploy (Cloudflare Workers, free, no card)
Live since 2026-12-13 at https://baraf-jal.avibose000.workers.dev, connected with way A below (every push to `main` redeploys). Two ways, same as Chiclet:

**A. Deploy on every push (recommended).**
1. Cloudflare dashboard → Workers & Pages → Create → Import a repository → GitHub → `Avijit0104/baraf_jal`.
2. Project name `baraf-jal`, production branch `main`, build command: none, deploy command `npx wrangler deploy`, root `/`.
3. Save and deploy. It goes live at `https://baraf-jal.<your-subdomain>.workers.dev` (for Chiclet that subdomain is `avibose000`). The first build can take ~5 min to start.

**B. By hand, from a computer with this repo:** `npx wrangler@4 login`, then `npx wrangler@4 deploy`.

Check: `/healthz` answers `ok`; `/live` answers `{"rooms":0,"players":0}`. Static files are served as assets; `/ws` goes to one Durable Object per room (`worker.mjs`, classes `BarafRoom` and `BarafLive`), which runs the same `js/shared/room.js` as the Node server. Then add Baraf Jal to the Friend's Night hub (`friends_night/hub/games.json`, with `"live": "/live"`).

## Credits
Built on the Chiclet engine. Characters and animations: Quaternius *Universal Base Characters* and *Universal Animation Library* (CC0), reshaped into stylized kids by `tools/blender/build_kids.py`: the same kids as Chiclet. three.js (MIT).
