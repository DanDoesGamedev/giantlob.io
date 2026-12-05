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
