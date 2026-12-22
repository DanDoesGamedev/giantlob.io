import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { simulate, modsFrom, rng } from '../sim.js';
import { parseMap, goalsLeft, settle, strike } from '../siege.js';
import { T, O, U, OBJS } from './bot.mjs';

const K = JSON.parse(readFileSync(new URL('../data/levels.json', import.meta.url), 'utf8'));
const M = modsFrom(U, K.levels);
const cells = bs => bs.map(b => `${b.kind}${b.x},${b.y}`).sort().join(' ');

// Every throw worth trying with an object: power and angle on a grid.
const ANGLES = Array.from({ length: 15 }, (_, i) => i * 5 + 5), POWERS = Array.from({ length: 17 }, (_, i) => 0.2 + i * 0.05);
const fan = (id, wind) => ANGLES.flatMap(angle => POWERS.map(power => ({ angle, power, id, sim: simulate({ angle, power, wind }, OBJS[id], T, M, OBJS) })));

// Best-first search: keep the most damaged structures after each throw. → list of throws, or null.
export function solve(level, width = 12) {
  const fans = Object.fromEntries(level.objects.map(id => [id, fan(id, level.wind)]));
  let beam = [{ blocks: parseMap(level.map, K.kinds), left: level.objects, used: [] }], firstWins = 0;
  for (let n = 0; n < level.objects.length; n++) {
    const next = new Map();
    for (const s of beam) for (const id of s.left) for (const t of fans[id]) {
      const r = strike(s.blocks, t.sim, OBJS[id], level, K); if (!r.events.length) continue;
      const node = { blocks: r.after, left: s.left.filter(x => x !== id), used: [...s.used, `${id} ${t.angle}° ${t.power.toFixed(2)}`] };
      if (!goalsLeft(r.after)) { if (n === 0) { firstWins++; continue; } return { throws: node.used, firstWins: 0 }; }
      next.set(cells(r.after) + node.left, node);
    }
    if (firstWins) return { throws: ['one throw'], firstWins };
    beam = [...next.values()].sort((a, b) => goalsLeft(a.blocks) - goalsLeft(b.blocks) || a.blocks.reduce((s, q) => s + q.hp, 0) - b.blocks.reduce((s, q) => s + q.hp, 0)).slice(0, width);
  }
  return null;
}

// Share of wins for someone throwing at random in roughly the right direction.
export function luck(level, games = 60) {
  const rand = rng(level.at * 7 + level.map.length); let wins = 0;
  const fans = Object.fromEntries(level.objects.map(id => [id, fan(id, level.wind).filter(t => t.sim.path.some(p => p[0] > level.at))]));
  for (let g = 0; g < games; g++) { let bs = parseMap(level.map, K.kinds); for (const id of level.objects) { const t = fans[id][Math.floor(rand() * fans[id].length)]; bs = strike(bs, t.sim, OBJS[id], level, K).after; } if (!goalsLeft(bs)) wins++; }
  return wins / games;
}

test('siege: levels are data the game can build', () => {
  assert.ok(K.list.length >= 3);
  for (const l of K.list) {
    const bs = parseMap(l.map, K.kinds);
    assert.ok(goalsLeft(bs) > 0, l.id);
    assert.equal(new Set(l.objects).size, l.objects.length, `${l.id}: each object once`);
    for (const id of l.objects) assert.ok(OBJS[id], id);
    const before = cells(bs); assert.deepEqual(settle(bs), []); assert.equal(cells(bs), before, `${l.id} stands up by itself`);
  }
  for (const o of O) assert.ok(o.smash > 0, o.id);
});

test('siege: blocks fall when nothing holds them up, and rows bridge gaps', () => {
  const k = K.kinds, bridge = parseMap(['bbb', 'w.w'], k);
  bridge.splice(bridge.findIndex(b => b.kind === 'w' && b.x === 0), 1);
  assert.deepEqual(settle(bridge), [], 'one leg is enough');
  bridge.splice(bridge.findIndex(b => b.kind === 'w'), 1);
  settle(bridge); assert.ok(bridge.every(b => b.y === 0 && b.hp === k.b.hp - 1), 'no legs: the row drops and cracks');
  const tower = parseMap(['G', '.', 'w'], k); assert.equal(settle(tower).length, 1, 'a banner breaks when it falls');
});

for (const l of K.list) test(`siege: "${l.name}" can be won, but not by luck`, () => {
  const s = solve(l), p = luck(l);
  assert.ok(s, 'no solution found');
  assert.ok(p < 0.6, `random throws win ${Math.round(p * 100)}%`);
  if (process.env.SHOW) console.log(l.id, `random wins ${Math.round(p * 100)}%`, `winning first throws ${s.firstWins}`, s.throws.join(' → '));
});
