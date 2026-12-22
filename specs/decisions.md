# Decisions (append-only)

Newest at the bottom. Never edit an old entry; add a new one that supersedes it.

| Date | Decision | Why | Supersedes |
|---|---|---|---|
| 2026-12-04 | Repo created from the hub epic; design plan in `design.md` | Do-first shortlist (Dec 2026) | |
| 2026-12-05 | **Single-player launcher with meta progression** (Learn to Fly / Hedgehog Launch, but horizontal) replaces 2p hotseat as the MVP | Dan's call at build start | MVP scope in `design.md` (2026-12-04) |
| 2026-12-05 | Record = best single throw; one throw per day; coins = distance × rate + first-pass landmark bonus | Dan picked best single throw; per-day loop is the simplest shop rhythm | |
| 2026-12-05 | Power meter goes up and down (ping-pong), not stop-at-max | Timing becomes a skill (Dan) | |
| 2026-12-05 | Object schema: `tumble` split into `skid` (speed kept on a shallow landing) + `slide_friction`; `mass` and `best_angle_hint` dropped | Without a landing loss, flat skid throws won (boat 8 km at 0°); mass did nothing the other fields didn't | design.md §3 schema |
| 2026-12-05 | Sea at 1,250 m: out of reach on day 1 (rock ~160 m), reachable with maxed upgrades. Enforced by a test | Wind adds little at current drag, so the goal can't rely on a tailwind | |
| 2026-12-05 | Whole flight simulated on release (pure `sim.js`), replayed in the view; hold to fast-forward | Deterministic and testable in Node; no physics in the render loop | |
| 2026-12-05 | UI (HUD, shop, result) is DOM over the canvas; the world is canvas | Touch-sized buttons and text for free | |
| 2026-12-05 | Mobile: checked at 390×844 touch (no sideways scroll, all controls touchable). Zoom fits by width as well as height | Portrait cut the giant and meter off | |
| 2026-12-05 | Optimal angles mostly sit near 35-42° (tree goes flat once upgraded). Left for the extra-objects issue | Feel tuning is a playtest job | |
| 2026-12-05 | Flight replay 1.6× → 3× (fast-forward 5× → 4×, camera snappier) | Dan: flights felt slow. To be tested | |
| 2026-12-05 | Sheep added with a new optional `fall_max` field (capped sink speed). Best angle 46° vs 40-42° for the rest; wind moves it ±8% | Drag and bounce alone pull every object to ~40°; a sink cap is the smallest change that makes a high-throw object | |
| 2026-12-05 | 2p hotseat is a future feature, tracked in its own issue; #2 closed as delivered single-player | Dan | |
| 2026-12-05 | **Distinct objects:** each has one trait (skims / spear / flails / bouncy / dense / tumbles / woolly); best start angles 14, 19, 28, 33, 38, 43, 48°. New optional fields `skip_deg`, `skip_keep`, `skip_bounce`, `steep_keep` | Dan: objects felt the same. Drag and bounce alone pull every object to ~40° | Sheep entry above (angle 46°) |
| 2026-12-05 | Prices re-ordered by day-1 distance: tree 60, cow 200, sheep 350, peasant 500, boat 1000, house 2200; rock now ~178 m on day 1 | Every purchase must beat the rock straight away (test) | |
| 2026-12-05 | Balance flag: when maxed, sheep (~1.9 km) and house (~1.8 km) out-throw the rest; the sea (1,250 m) needs about mid-to-high upgrades | Accepted for playtest | |
| 2026-12-05 | `status: live` with a `shots` block (keyboard throw: Space held 800 ms; 3 frames 700 ms apart, canvas clip) | CLAUDE.md: live games need shots | |
| 2026-12-05 | `version: "1.0"` in `ddgd.json`; hub `/ddgd-version.js` shows tiny "Title v1.0" bottom-right while playing. Checked at 1440×900 and 390×844 touch: no sideways scroll, no overlap | Dan: version every game. Rule: live 1.0, wip/with repo 0.2, other 0.1 | |
| 2026-12-22 | **Signature moves** as named hooks (`on_land`, `on_apex`) plus data fields (`align`, `bounces_max`, `release`) | Playtest: only the rock felt distinct (#4) | Distinct objects entry (2026-12-05) for tree, cow, sheep, peasant, house |
| 2026-12-22 | House: distance = the **furthest piece**, house or peasant. Released peasants get low drag so one of them normally sets the score | Dan's call (#4) |  |
| 2026-12-22 | Splats and explosions pay no extra coins | Simplest rule: coins = distance. Revisit if they feel unrewarded |  |
| 2026-12-22 | Five more objects: haystack, wagon, knight, church bell, castle tower (12 in total). New optional field `steep_roll`: part of a steep fall becomes forward speed | Best angles above 48° were impossible: every other trait pulls towards 45°. One small field opens the 50-75° range (#3) |  |
| 2026-12-22 | Clouds give a **timed glide** (boat ×5 via `sail`); birds **move** on a set path from the day seed | Dan's call (#13) |  |
| 2026-12-22 | River and sea stop everything, sliders included | Issue #13: no bounces allowed. Also caps runaway slides once upgraded |  |
| 2026-12-22 | **Scout strip** under the HUD while aiming (clouds, birds, water, last arc) | Clouds sit far outside the aiming view; without a map nobody could aim for one |  |
| 2026-12-22 | Weather rows also scale drag (gale 1.5×, storm 1.8×) | At normal drag even a 24 m/s wind barely moves dense objects; more drag makes every weather change the best angle (#5) |  |
| 2026-12-22 | Weather unlocks by day (`from_day`): days 1-3 are always calm | New players learn the throw before conditions change |  |
| 2026-12-22 | Power meter 900 → 500 ms; *Steady hands* tops out at 1.8× (back to 900 ms) | Playtest: too slow, so Steady hands wasn't worth buying (#12) |  |
| 2026-12-22 | Object prices re-ordered and compressed (tree 50 … house 1,600); every object re-tuned so price order = value order **at the upgrades you own when you can afford it** | Playtest: dearer objects felt worse. The bot confirmed 7 of 11 were | Prices and balance flag entries (2026-12-05) |
| 2026-12-22 | Difficulty is tested by a **bot** at three skill levels (`tests/bot.mjs`, `npm run balance`) | Balance can be re-checked after any data change without a human playthrough |  |
| 2026-12-22 | Particles reuse the template's `stack/art/.core/fx.js` (copied as `fx.js`) with presets in `data/fx.json`; the rest of the art modules aren't used | The game draws flat shapes, not images, so only the particle engine earns its place (#15) |  |
| 2026-12-22 | Screen shake is off when the device asks for reduced motion | Accessibility |  |
| 2026-12-22 | All sound is **synthesised in the browser** (`audio.js` + `data/audio.json`), music included. Original tunes, no files. A row can name a `file` later and keeps its synth as fallback | Dan's call (#14); generated, recorded or asset-pack audio is #19 |  |
| 2026-12-22 | Settings (mute, volumes) live in their own storage key | Resetting progress must not reset them |  |
| 2026-12-22 | The council's insult: *"You're a wimp! You've arms like a wobbly wimply wobble!"* | Dan's line (#16) |  |
| 2026-12-22 | Daily lob: 3 throws, fixed upgrades, date = the player's local date, unlimited retries | Same throws for everyone on that date; retries keep it friendly since there is no online board (#6) |  |
| 2026-12-22 | Modes share one throw loop through a small mode object (`seed`, `hud`, `land`, `shop`) | Four modes are coming; the campaign code stays the same for all |  |
| 2026-12-22 | Hit the spot: one chase throw per spot, a different object from the setter's, same weather and sky, 2 spots each, smallest total miss wins | Reusing the same object and power would be copying; equal turns keep it fair (#7) |  |
| 2026-12-22 | Versus: **hotseat or online room**, 5 throws each, best throw wins, giant size/hat/skin cosmetic only | Dan's calls (#11) |  |
| 2026-12-22 | Catch-up = half of the coins **and** landmark bonuses the other giant earns; both start with 100 coins | Bonuses are most of the early income; the shop matters from throw one |  |
| 2026-12-22 | PeerJS is stored in the repo and only loaded for online rooms | No third-party script for everyone else, and it still works if the CDN goes away |  |
| 2026-12-22 | Siege (Angry Birds mode) is an **alternative mode** | Dan's call (#9, reversing "out of scope"); #8 stays on hold |  |
| 2026-12-22 | Siege blocks break and fall by simple grid rules, no physics library | Same result every time, so tests can prove every level is winnable |  |
| 2026-12-22 | Siege stars count throws used, six levels | Levels carry 2 to 4 objects; counting leftovers would cap small levels |  |
| 2026-12-22 | Tutorial = five tips over the first campaign throws, skippable, replayable from ☰ → Settings; players past day 1 never see it | Learning by throwing beats a page of text; the title screen lost its how-to lines |  |
| 2026-12-22 | Hub screenshots now start from the daily lob | It has no tutorial tips over it, and shows a different object each day |  |
| 2026-12-22 | Version **1.1** | Dan asked for +0.1 with this update |  |
