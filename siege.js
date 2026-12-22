// Pure siege rules: a throw's flight path against a structure of blocks. No physics library:
// blocks crack, break, and drop straight down when nothing holds them up.
// Used by game.js, and by tests/siege.test.mjs to prove every level can be won.

// data/levels.json draws a structure as rows of letters, top row first. → [{id, x, y, kind, hp, goal}], (x, y) in cells.
export function parseMap(map, kinds) {
  const blocks = [];
  map.forEach((row, r) => [...row].forEach((c, x) => { if (kinds[c]) blocks.push({ id: blocks.length, x, y: map.length - 1 - r, kind: c, hp: kinds[c].hp, goal: !!kinds[c].goal }); }));
  return blocks;
}
export const goalsLeft = blocks => blocks.filter(b => b.goal).length;

// Let everything without support fall. Blocks side by side in a row hold each other up, so a run falls
// only when nothing in it rests on something. A fall costs 1 hp. Mutates `blocks`; returns the ids that broke.
export function settle(blocks) {
  const broken = [];
  for (let moved = true; moved;) {
    moved = false;
    const at = new Map(blocks.map(b => [`${b.x},${b.y}`, b]));
    for (const b of [...blocks].sort((p, q) => p.y - q.y || p.x - q.x)) {
      if (at.has(`${b.x - 1},${b.y}`)) continue; // only from the left end of a run
      const run = [b]; for (let n; (n = at.get(`${run.at(-1).x + 1},${b.y}`));) run.push(n);
      let drop = b.y; // down to the ground, or to the first thing below any of them
      for (const q of run) for (let d = 1; d <= q.y; d++) if (at.has(`${q.x},${q.y - d}`)) { drop = Math.min(drop, d - 1); break; }
      if (!drop) continue;
      for (const q of run) { q.y -= drop; q.hp -= 1; if (q.hp <= 0) { blocks.splice(blocks.indexOf(q), 1); broken.push(q.id); } }
      moved = true; break; // positions changed: look again from the bottom
    }
  }
  return broken;
}

// Send a finished flight (sim.js) into the structure. `level` = {at}, `K` = {cell, blast_cells, blast_damage}.
// Returns { after: blocks left, events: [{i, type: 'smash'|'crack'|'blast', id?, x, y, obj}],
//   stops: [{flight, i}] where a piece hit something it could not break, last: frame of the last hit, broken: ids lost in the collapse }
export function strike(blocks, sim, obj, level, K) {
  const live = blocks.map(b => ({ ...b })), events = [], stops = [];
  const flights = [{ flight: sim, obj, from: 0 }, ...sim.pieces.map(p => ({ flight: p, obj: p.obj, from: p.from }))].map(f => ({ ...f, energy: f.obj.smash, on: true }));
  const mid = b => [level.at + (b.x + 0.5) * K.cell, (b.y + 0.5) * K.cell];
  const hurt = (b, dmg, i, o) => {
    b.hp -= dmg; const [x, y] = mid(b);
    if (b.hp <= 0) live.splice(live.indexOf(b), 1);
    events.push({ i, type: b.hp <= 0 ? 'smash' : 'crack', id: b.id, x, y, obj: o });
  };
  const frames = Math.max(...flights.map(f => f.from + f.flight.path.length));
  for (let i = 0; i < frames && live.length; i++) for (const f of flights) {
    const p = f.on && f.flight.path[i - f.from]; if (!p || p[0] < level.at - 4) continue;
    if (f.from && stops.some(s => s.flight === sim && s.i < f.from)) { f.on = false; continue; } // the carrier never got that far
    const r = Math.min(1.6, f.obj.size * 0.35), px = p[0], py = p[1] + r;
    for (let hit; f.on && (hit = live.find(b => px > level.at + b.x * K.cell - r && px < level.at + (b.x + 1) * K.cell + r && py > b.y * K.cell - r && py < (b.y + 1) * K.cell + r));) {
      if (f.obj.on_land === 'explode') {
        events.push({ i, type: 'blast', x: px, y: py, obj: f.obj });
        for (const b of [...live]) { const [x, y] = mid(b); if (Math.hypot(x - px, y - py) <= K.blast_cells * K.cell) hurt(b, K.blast_damage, i, f.obj); }
        f.energy = 0;
      } else { const dmg = Math.min(f.energy, hit.hp); f.energy -= dmg; hurt(hit, dmg, i, f.obj); }
      if (f.energy <= 0) { f.on = false; stops.push({ flight: f.flight, i }); }
    }
  }
  const last = events.length ? events.at(-1).i : -1, broken = settle(live);
  return { after: live, events, stops, last, broken };
}
