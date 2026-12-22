# Giant Lob — Design

> **One line:** You're a giant. Throw whatever's lying around (rock, cow, house, boat) as far as you can, spend the coins on bigger arms, and reach the sea. Every object flies differently.

| Status | Size | Players | Stack | Based on |
|---|---|---|---|---|
| Live | evening | 1p, meta progression | Canvas 2D + DOM UI, hand-rolled arcs, no physics library | Learn to Fly / Hedgehog Launch (horizontal), Worms aim UI |

> **Pivot (2026-12-05):** single-player launcher with an upgrade shop replaced 2p hotseat. Hotseat moves to the roadmap. See `decisions.md`.

**Kill if:** a throw doesn't feel good on angle + power alone. Then arm control *is* the game, and that's a physics rabbit hole.

---

## 1. Core loop

```mermaid
flowchart LR
  O[Pick an owned object] --> A[Drag to aim]
  A --> H[Hold for power]
  H --> R[Release]
  R --> F[Flight: gravity, drag, wind]
  F --> L[Land + bounce/tumble]
  L --> S[Coins: distance + landmark bonus]
  S --> P[Shop: upgrades, new objects]
  P --> O
```

- **Hook:** the object table *is* the game. A cow and a house need different throws. Upgrades make every day go a bit further.
- **Fail state:** none. Bad throws are funny, and still pay a little.
- **Record:** best single throw. **Goal:** reach *The Sea* landmark; play continues after.

## 2. Rules

### A day
- One throw = one day. Pick any object you own (you start with the rock).
- **Weather and wind** are seeded by the day number (`rollDay`), shown in the HUD before aiming.
- **Power** meter goes up and down while held (`meter_period_ms`); timing the release is the skill.
- Coins = `distance × coin_per_m`, plus each landmark's `bonus` the first time you pass it.
- Progress saves to `localStorage` (blocked storage = no save, no crash). Reset is in the shop.

### Flight model (no library)
- Fixed step `dt`: `v.x += drag·(wind − v.x)·dt`, `v.y += (−gravity·g_mult − drag·v.y)·dt`.
- Launch speed = `power_max × arms upgrade × obj.launch × power`.
- Landing: horizontal speed × `skid` for shallow hits, × `impact_keep_steep` for 45°+ hits. Then `bounce` (plus Springy) or slide with `slide_friction` (times Grease). Distance = rest point.
- The simulation runs in full on release (`sim.js`, pure); the view plays the path back.
- Same inputs always give the same flight (deterministic) → testable.

### Weather
| Day | Wind | Also |
|---|---|---|
| **Calm** | up to 6 | Always, for the first days |
| **Gale** | 15-24, steady | 1.5× drag, so wind grips harder. From day 4 |
| **Storm** | 4-10, gusts ±26 mid-flight | Rain: 1.8× drag, 1.12× gravity. From day 6 |
| **Giants' festival** | up to 4 | 0.6× gravity. From day 8 |

New weather = a data row, plus an `fx` drawing in `WEATHER_FX` if it needs a new look.

### Sky and water
- **Clouds**: touching one caps the sink speed for `glide_s` seconds. The boat's `sail` multiplies that time by 5: its best throw is through a cloud.
- **Birds** fly towards the giant and bob. A hit keeps `keep` of the forward speed and knocks the object down by `knock` m/s.
- **River and sea**: no bounces. Anything that lands in water, or slides into it, stops with a splash. Late sliders have to clear the river.
- Placed from the day number (`placeSky`), passed to `simulate()` as `env`, so flights stay pure and testable.
- **Scout strip** under the HUD while aiming: clouds, birds, water, landmarks and the last throw's arc.

### Modes
A mode is an object in `game.js` with `seed()`, `hud()`, `land()` and `shop`; the throw itself is shared. Pure rules are in `modes.js`.

| Mode | Rules |
|---|---|
| **Campaign** | Coins, shop, landmarks, the sea. The only mode that is saved |
| **Daily lob** | Three set objects with set upgrades (`data/daily.json`); weather and sky from the date. Best distance and a share line. Replay as often as you like |
| **Hit the spot** | Two players, one device. One sets a spot with any throw, the other gets one throw to land on it with a different object, same weather. Two spots each; smallest total miss wins (`data/target.json`) |
| **Versus** | Two giants, 5 throws each, best single throw wins (`data/versus.json`). Own coins and shop; each also gets half of what the other earns. Same weather for both throws of a round. Same device, or an online room with a five-letter code. Skin, hat and size are looks only (`data/giants.json`) |
| **Siege** | Break every banner on a structure; each object once. One throw = 3 stars, two = 2, more = 1. Levels unlock in order |

### Siege rules (`siege.js`)
| Rule | Detail |
|---|---|
| Flight | The normal `simulate()`, with fixed upgrades and a fixed wind per level |
| Damage | Each object has `smash` in `data/objects.json`: how many hits of block health it can plough through before it stops. The peasant explodes instead |
| Falling | A row of touching blocks holds itself up while any block in it rests on something. Otherwise the row drops straight down and loses 1 health |
| New level | A row in `data/levels.json`: letters for blocks (`w` wood 1, `b` brick 2, `s` stone 4, `G` banner). The tests find a way to win it and check random throws win less than 60% |

### Online rooms
| Part | How |
|---|---|
| Link | `net.js`: browser to browser with PeerJS (`vendor/`, MIT), downloaded only when a room opens. PeerJS's free public server introduces the two browsers |
| Messages | `hello`, `look`, `start {seed}`, `throw {n, angle, power, obj, levels, dist, coins}` |
| Who decides | The thrower's browser sends its distance and the other shows that number, because browsers can differ in the last decimals |
| Safety | Everything received goes through `cleanLook` / `cleanThrow`: known ids and sane numbers only |
| Old pages | Raise `PROTOCOL` in `game.js` when messages or rules change |

### Edge cases
- Object leaves the screen → camera follows; the ruler scrolls.
- Throw backwards → counts as 0 (and is funny).

## 3. Content as data

| File | One row is | Key fields |
|---|---|---|
| `data/objects.json` | a throwable | `id`, `name`, `cost`, `launch`, `drag`, `g_mult`, `bounce`, `skid`, `slide_friction`, `spin`, `size`, `sprite`, `color`, `hint`; optional traits `fall_max`, `steep_keep`, `skip_deg`/`skip_keep`/`skip_bounce`, `align`, `bounces_max`, `steep_roll`, `sail`, `on_land`, `on_apex` + `release` |
| `data/upgrades.json` | a shop upgrade | `id`, `name`, `desc`, `stat` (`power_mult`, `meter_mult`, `friction_mult`, `bounce_add`, `wind_bias`), `values[]` (per level), `costs[]` (one fewer) |
| `data/landmarks.json` | a place on the ground | `id`, `name`, `at` (m), `bonus`, `shape`, `color`, `goal`, `water` (width in m: splash zone) |
| `data/sky.json` | a kind of thing in the air | `id`, `kind` (`cloud`, `bird`), `from`/`to`/`gap` (m), `y` band; clouds: `w`, `h`, `glide_s`, `sink`; birds: `r`, `speed`, `bob`, `keep`, `knock` |
| `data/fx.json` | a particle preset | fields listed in `fx.js` (copied from the template's `stack/art/.core`) |
| `data/audio.json` | `sfx`: a sound (synth `layers`, optional `file`); `music`: a track (bpm, `parts` of 16th notes, drums) | see `audio.js`; objects name theirs in `sounds: { fly, hit }` |
| `data/daily.json` | the daily lob's rules | `throws`, `levels` (upgrades everyone gets) |
| `data/tutorial.json` | tips over the first throws, in order; each one goes when the game leaves its `when` state | `when` (a game state), `text` |
| `data/story.json` | the Council of Giants: `council` (faces), `intro`, `landmarks` (one line each), `ending` | `who`, `text` (max 90 characters) |
| `data/weather.json` | a day condition | `id`, `name`, `weight` (roll chance), `from_day`, `wind_range` [min, max], `g_mult`, `drag_mult`, `gust` (`amp`, `period`; optional), `sky_top`, `sky_bottom`, `fx`, `hint` |

```json
{ "id": "cow", "name": "Cow", "cost": 180, "launch": 1.05, "drag": 0.055, "g_mult": 1.0,
  "bounce": 0.62, "skid": 0.6, "slide_friction": 1.0, "spin": 3.0, "size": 2.4,
  "sprite": "cow", "color": "#f2efe6", "hint": "Bounces. Keep it low and fast." }
```

Sprites and landmark shapes are **flat shapes** keyed by name in `game.js` (`SPRITES`, `SHAPES`). A new object or landmark is a data row that reuses one. No animation.

### Object traits (one each, so every object wants a different throw)

| Object | Signature move | Best start angle |
|---|---|---|
| Wagon | **Rolls**: tiny `slide_friction`; `steep_keep` near 0 (steep drops smash it) | 4° |
| Boat | **Skims**: `skip_deg`, `skip_keep`, `skip_bounce` (skips off shallow hits) | 12° |
| Tree | **Spear**: `align` (points the way it flies), low drag, slides nose-first | 18° |
| Peasant | **Fragile**: fast launch, high drag, `on_land: "explode"` | 25° |
| Cow | **One huge bounce, then splat**: `bounces_max: 1`, `on_land: "splat"` | 31° |
| Rock | **Dense**: no tricks | 38° |
| House | **Releases peasants at the top**: `on_apex: "release"`, `release` | 43° |
| Sheep | **Woolly**: `fall_max` (capped sink speed), then splats | 48° |
| Haystack | **Soft**: no bounce, `steep_roll` (a steep fall becomes roll) | 53° |
| Knight | **Clatters**: bounces and tumbles on with `steep_roll` | 58° |
| Castle tower | **Topples**: one landing, big `steep_roll`, long slide | 64° |
| Church bell | **Bongs**: many high bounces, each pushed forward by `steep_roll` | 71° |

- `on_land` and `on_apex` are named hooks in `sim.js` (`ON_LAND`, `ON_APEX`). A new trick = one hook + a data row.
- `release`: `id` (which object comes out), `as` (field overrides for it), `forward[]` (× house speed) and `up[]` (m/s added), one entry per piece.
- **Distance = the furthest piece** (Dan, 2026-12-22).

Tests enforce: best angles ≥5° apart, and the balance rules below.

### Balance (checked by a bot, `tests/bot.mjs`)
The bot plays the whole campaign at three skill levels (aim and timing errors) and always buys the cheapest thing. `npm run balance` prints the report; `tests/balance.test.mjs` fails if a rule breaks.

| Rule | Limit |
|---|---|
| Price order = value order | Each object's **typical** throw beats every cheaper one at the upgrades you'd own when you can afford it |
| Time to the sea | Skilled ≥ day 15, typical day 25-45, clumsy ≤ day 60 |
| No dead stretches | Something to buy at least every 5 days before the sea |
| Every object matters | Each is the bot's best throw at some point |
| Steady hands is worth it | Maxed: typical throws ≥4% further for a clumsy player |

### Tunables (`data/tunables.json`)

| Key | Meaning | Start |
|---|---|---|
| `gravity` | base gravity | 9.8 |
| `power_max` | top launch speed (m/s) before upgrades | 40 |
| `meter_period_ms` | time from 0 to full power (*Steady hands* slows it back to 900) | 500 |
| `coin_per_m` | coins per metre | 0.5 |
| `playback_speed`, `fast_forward` | flight replay speed, hold-to-skip multiplier | 3, 4 |

All other feel and view numbers are in the file.

## 4. Screens

```mermaid
flowchart LR
  T[Title] --> P[Throw screen] --> R[Day result] --> P
  R --> S[Shop] --> P
```

## 5. MVP (first build)

- [x] 7 objects as JSON (12 since 2026-12-22): rock, tree, cow, sheep, peasant, boat, house (6 bought in the shop)
- [x] Drag to aim, up-and-down power, hand-rolled arc, seeded wind per day
- [x] Shop: 5 upgrades + object unlocks; 7 landmarks to the sea
- [x] Distance ruler, best + last markers, camera follow and zoom
- [x] `npm test`: determinism, data checks, sea reachable only when upgraded

## 6. Roadmap

| Issue | Status |
|---|---|
| MVP (single-player + shop) | Done 2026-12-05 |
| First 6 extra objects | Done 2026-12-22 (12 objects, best angles 4-71°) |
| Signature moves (splat, explode, spear, one big bounce, peasant drop) | Done 2026-12-22 |
| Sky and water (clouds, birds, no bounces on water) | Done 2026-12-22 |
| Story (Council of Giants) | Done 2026-12-22 |
| Audio (browser synth; real recordings in #19) | Done 2026-12-22 |
| Juice (impact particles, readable arm, wind-up and swing, shake) | Done 2026-12-22 |
| Balance pass + difficulty bot | Done 2026-12-22 (needs Dan's playtest) |
| Weather rounds | Done 2026-12-22 |
| In-flight nudge (one tap boost or flap) | Idea: the lever these games use to stay interesting |
| Daily lob (seeded, best in localStorage, share line) | Done 2026-12-22 |
| Versus: two giants, same device or online | Done 2026-12-22 |
| Hit the spot (land where the other giant did) | Done 2026-12-22 |
| Arm control before release (#8) | On hold |
| Siege (Angry Birds mode) | Done 2026-12-22 |
| Tutorial and 1.1 polish | Done 2026-12-22 |
| Hedgehog Launch mode (upgrade shop) | Now the core loop |

## 7. Inspiration

- **`giant_lob.md` (2021):** *"each object has its own gravity and wind resistance, and an optimal way to throw"*. The note also wants full arm control before release (deferred, see the kill line).
- **Picture prompt:** *Catch It* by Bruno Jacob (linked from the note). Two giants and a flying object, played for scale and comedy.
- **Prior art:**
  - **Worms / Gunbound:** wind flag + angle + power is a solved, readable UI. Copy it.
  - **Angry Birds:** single-use objects against a target → mode idea.
  - **Hedgehog Launch / Learn to Fly:** upgrade between throws → mode idea.
  - **QWOP-likes:** what arm control turns into. Avoid that for now.

## 8. Open questions

- [x] Best-of-3 or total distance? → best single throw (Dan, 2026-12-05)
- [ ] Coins per throw feel right? First upgrade is 1 throw away; the bot buys the house around day 40 → playtest
- [x] Does landing in the sea need a splash/skim rule? → yes, splash and stop, same as the river (2026-12-22)
- [ ] Is the second giant *catching* (the picture) more fun than throwing further? → idea for the "throws at landing spot" issue

---

Decisions go in [`decisions.md`](decisions.md) (append-only).
