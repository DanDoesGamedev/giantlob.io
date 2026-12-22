import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rollDay, placeSky } from '../sim.js';
import { dateKey, seedFrom, dailyPlan, shareLine, targetTurns, missBy, winnerOf } from '../modes.js';
import { O, U, W, SKY } from './bot.mjs';
import { readFileSync } from 'node:fs';
const J = f => JSON.parse(readFileSync(new URL(`../data/${f}.json`, import.meta.url), 'utf8'));

test('daily: same date → same objects, weather and sky; other dates differ', () => {
  const D = J('daily'), a = dailyPlan('2026-12-04', O, D.throws), b = dailyPlan('2026-12-04', O, D.throws);
  assert.deepEqual(a, b);
  assert.equal(new Set(a.objects).size, D.throws, 'no repeats in one day');
  assert.deepEqual(rollDay(a.seed, W), rollDay(b.seed, W));
  assert.deepEqual(placeSky(a.seed, SKY), placeSky(b.seed, SKY));
  const days = Array.from({ length: 60 }, (_, i) => dailyPlan(dateKey(new Date(2026, 0, 1 + i)), O, D.throws));
  assert.ok(new Set(days.map(d => d.objects.join())).size > 50, 'days differ');
  assert.equal(new Set(days.flatMap(d => d.objects)).size, O.length, 'every object turns up');
  for (const [k, lv] of Object.entries(D.levels)) assert.ok(U.find(u => u.id === k).values[lv] !== undefined, k);
});

test('daily: date key and share line', () => {
  assert.equal(dateKey(new Date(2026, 11, 4)), '2026-12-04');
  assert.equal(shareLine('2026-12-04', 411.6, ['🐄', '🏠', '🌲']), 'Giant Lob 2026-12-04 · 412m 🐄🏠🌲');
  assert.notEqual(seedFrom('2026-12-04'), seedFrom('2026-12-05'));
});

test('hit the spot: both players set and chase equally, smallest miss wins', () => {
  const turns = targetTurns(J('target').rounds);
  for (const role of ['set', 'chase']) assert.equal(turns.filter(([p, r]) => p === 0 && r === role).length, turns.filter(([p, r]) => p === 1 && r === role).length);
  turns.forEach(([p, r], i) => { if (r === 'chase') assert.deepEqual(turns[i - 1], [1 - p, 'set'], 'you chase the other player'); });
  assert.equal(missBy(200, 187.4), 12.6); assert.equal(missBy(200, 212.6), 12.6);
  assert.equal(winnerOf([10, 20]), 0); assert.equal(winnerOf([10, 20], -1), 1); assert.equal(winnerOf([5, 5]), -1);
});
