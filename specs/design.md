# Giant Lob — Design

> **One line:** You're a giant. Grab whatever's lying around (cow, house, tree, boat) and throw it further than the other giant. Every object flies differently.

| Status | Size | Players | Stack | Based on |
|---|---|---|---|---|
| Active | evening | 2p hotseat (pass the mouse) | Canvas 2D, hand-rolled arcs, no physics library | Worms, Angry Birds, track-and-field throwing |

**Kill if:** a throw doesn't feel good on angle + power alone. Then arm control *is* the game, and that's a physics rabbit hole.

---

## 1. Core loop

```mermaid
flowchart LR
  O[Random object dealt] --> A[Drag to aim]
  A --> H[Hold for power]
  H --> R[Release]
  R --> F[Flight: gravity, drag, wind]
  F --> L[Land + bounce/tumble]
  L --> S[Mark distance]
  S --> N{Throws left?}
  N -- yes --> O
  N -- no --> W[Furthest wins]
```

- **Hook:** the object table *is* the game. A cow and a house need different throws.
- **Fail state:** none. Bad throws are funny.
- **Win state:** furthest total (or best) over 3 throws each.

## 2. Rules

### A round
- Players alternate. Each gets **3 throws**.
- Each throw deals a **random object** (same sequence for both players, so it's fair).
- **Wind** is rolled per round and shown as a flag and arrow.

### Flight model (no library)
- Position integrates each frame: `v += (gravity * g_mult + wind * drag) * dt`, `v *= (1 - drag * dt)`.
- Landing: `bounce` keeps some velocity, `tumble` slides. Distance = rest point.
- Same inputs always give the same flight (deterministic) → testable.

### Edge cases
- Object leaves the screen → camera follows; the ruler scrolls.
- Throw backwards → counts as 0 (and is funny).

## 3. Content as data

| File | One row is | Key fields |
|---|---|---|
| `data/objects.json` | a throwable | `id`, `name`, `mass`, `drag`, `g_mult`, `bounce`, `tumble`, `best_angle_hint`, `sprite` |
| `data/weather.json` | a round condition | `id`, `wind_range`, `g_mult`, `drag_mult` |

```json
{ "id": "cow", "name": "Cow", "mass": 6, "drag": 0.08, "g_mult": 1.0,
  "bounce": 0.45, "tumble": 0.2, "best_angle_hint": 40, "sprite": "cow" }
```

Sprites are **flat shapes** (circle cow with spots, box house with triangle roof). No animation.

### Tunables (`data/tunables.json`)

| Key | Meaning | Start |
|---|---|---|
| `gravity` | base gravity | 9.8 |
| `power_max` | top launch speed | 60 |
| `charge_ms` | time to full power | 900 |
| `wind_max` | strongest wind | 6 |
| `throws_per_player` | throws each | 3 |

## 4. Screens

```mermaid
flowchart LR
  T[Title: 2 giants] --> P[Throw screen] --> R[Round result] --> P
  R --> W[Winner + share distance]
```

## 5. MVP (first build)

- [ ] 6 objects as JSON: rock, tree, cow, house, person, boat
- [ ] Drag to aim, hold for power, hand-rolled arc, wind each round
- [ ] Hotseat: 2 players, 3 throws each, furthest wins
- [ ] Distance ruler + landing marker per player

## 6. Roadmap

| Issue | Status |
|---|---|
| MVP | Active |
| First 6 extra objects | Active |
| Object tricks (cows bounce, houses tumble) | Pending |
| Wind + weather rounds | Pending |
| Daily seed leaderboard (localStorage) | Pending |
| Second giant throws at the first's landing spot | Pending |
| Arm control before release | Not planned (risk: rabbit hole) |
| Angry Birds mode | Not planned |
| Hedgehog Launch mode (upgrade shop) | Not planned |

## 7. Inspiration

- **`giant_lob.md` (2021):** *"each object has its own gravity and wind resistance, and an optimal way to throw"*. The note also wants full arm control before release (deferred, see the kill line).
- **Picture prompt:** *Catch It* by Bruno Jacob (linked from the note). Two giants and a flying object, played for scale and comedy.
- **Prior art:**
  - **Worms / Gunbound:** wind flag + angle + power is a solved, readable UI. Copy it.
  - **Angry Birds:** single-use objects against a target → mode idea.
  - **Hedgehog Launch / Learn to Fly:** upgrade between throws → mode idea.
  - **QWOP-likes:** what arm control turns into. Avoid that for now.

## 8. Open questions

- [ ] Best-of-3 or total distance? → playtest
- [ ] Do both players see the same object sequence (fair) or random (chaos)? → start fair
- [ ] Is the second giant *catching* (the picture) more fun than throwing further? → idea for the "throws at landing spot" issue

---

Decisions go in [`decisions.md`](decisions.md) (append-only).
