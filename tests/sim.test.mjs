import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { simulate, meter, rollWind, modsFrom, NO_MODS } from '../sim.js';

const J = f => JSON.parse(readFileSync(new URL(`../data/${f}.json`, import.meta.url), 'utf8'));
const T = J('tunables'), O = J('objects'), U = J('upgrades'), L = J('landmarks');
const SPRITES = ['rock', 'tree', 'cow', 'sheep', 'person', 'boat', 'house'];
const SHAPES = ['houses', 'mill', 'trees', 'castle', 'river', 'peaks', 'sea'];

test('same inputs give the same flight', () => {
  for (const o of O) {
    const a = simulate({ angle: 37, power: 0.8, wind: 2.5 }, o, T);
    const b = simulate({ angle: 37, power: 0.8, wind: 2.5 }, o, T);
    assert.deepEqual(a, b);
    assert.ok(a.distance > 0, `${o.id} lands forward`);
  }
});

test('power meter goes up and down', () => {
  assert.equal(meter(0, 900), 0);
  assert.equal(meter(900, 900), 1);
  assert.equal(meter(1800, 900), 0);
  assert.equal(meter(450, 900), 0.5);
});

test('wool (fall_max) caps sink speed and wants a higher throw than the rock', () => {
  const sheep = O.find(o => o.fall_max), rock = O[0];
  const bestAngle = o => { let b = [0, 0]; for (let a = 0; a < 86; a++) { const d = simulate({ angle: a, power: 1, wind: 0 }, o, T).distance; if (d > b[0]) b = [d, a]; } return b[1]; };
  assert.ok(sheep, 'an object uses fall_max');
  assert.ok(bestAngle(sheep) >= bestAngle(rock) + 5);
});

test('throwing backwards scores 0', () => {
  const r = simulate({ angle: 80, power: 0, wind: -400 }, O[0], T);
  assert.equal(r.distance, 0);
});

test('wind is fixed per day and inside the range', () => {
  for (let d = 1; d < 200; d++) {
    const w = rollWind(d, T);
    assert.equal(w, rollWind(d, T));
    assert.ok(Math.abs(w) <= T.wind_max);
  }
});

test('objects: every row is complete and drawable', () => {
  const keys = ['id', 'name', 'cost', 'launch', 'drag', 'g_mult', 'bounce', 'skid', 'slide_friction', 'spin', 'size', 'sprite', 'color', 'hint'];
  assert.equal(O[0].cost, 0, 'first object is free');
  for (const o of O) {
    for (const k of keys) assert.ok(k in o, `${o.id} missing ${k}`);
    assert.ok(SPRITES.includes(o.sprite), `${o.id} sprite`);
  }
  assert.equal(new Set(O.map(o => o.id)).size, O.length);
});

test('upgrades: one more value than costs; stats are known', () => {
  for (const u of U) {
    assert.equal(u.values.length, u.costs.length + 1, u.id);
    assert.ok(u.stat in NO_MODS, `${u.id} stat ${u.stat}`);
    assert.equal(u.values[0], NO_MODS[u.stat], `${u.id} level 0 is neutral`);
  }
});

test('landmarks: sorted, drawable, one goal', () => {
  L.forEach((l, i) => { if (i) assert.ok(l.at > L[i - 1].at); assert.ok(SHAPES.includes(l.shape), l.id); });
  assert.equal(L.filter(l => l.goal).length, 1);
});

test('the sea is out of reach at the start but reachable when maxed with a tailwind', () => {
  const sea = L.find(l => l.goal).at;
  const best = (m, wind, objs = O) => Math.max(...objs.flatMap(o => Array.from({ length: 86 }, (_, a) => simulate({ angle: a, power: 1, wind }, o, T, m).distance)));
  assert.ok(best(NO_MODS, 0, [O[0]]) < sea / 4, 'not reachable on day 1');
  const max = modsFrom(U, Object.fromEntries(U.map(u => [u.id, u.costs.length])));
  assert.ok(best(max, T.wind_max) >= sea, 'reachable when maxed');
});
