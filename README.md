# Giant Lob

> You're a giant. Throw rocks, cows and houses further every day, buy bigger arms, and reach the sea.

**[▶ Play in your browser](https://dandoesgamedev.github.io/giantlob.io/)** · [Hub](https://dandoesgamedev.github.io/) · [Roadmap & issues](https://github.com/DanDoesGamedev/giantlob.io/issues)

![Giant Lob gameplay](docs/screenshot.jpg)

## How it works

- Drag to aim, hold for power, release.
- Wind and drag shape each throw; every object flies differently.
- Spend coins in the shop on upgrades and new objects.

| Mode | What you do |
|---|---|
| **Play** | The campaign: throw, earn, upgrade, reach the sea |
| **Daily lob** | Three set throws, the same for everyone that day |
| **Versus** | Two giants, five throws each, best throw wins |
| **Siege** | Knock down structures with a fixed set of objects |
| **Hit the spot** | Land where the other giant did |

Inspired by *Learn to Fly* and *Hedgehog Launch*.

## At a glance

| | |
|---|---|
| **Status** | Live (v1.1) |
| **Players** | Solo, or 2 on one device or online |
| **Stack** | Canvas 2D + DOM UI, hand-rolled arcs, browser-made sound, PeerJS for online rooms |

## Development

| Need | Where |
|---|---|
| Design | `specs/design.md` |
| Decisions (append-only) | `specs/decisions.md` |
| Project rules for agents | `CLAUDE.md` |
| Run tests | `npm test` |
| Difficulty table | `npm run balance` |
| Hub card | `ddgd.json` (synced hourly by the hub) |

Static site with no build step, deployed to GitHub Pages on push to `main`.

---
Part of [DanDoesGamedev](https://dandoesgamedev.github.io/) · Built from the [DDGD.io template](https://github.com/DanDoesGamedev/DDGD.io).
