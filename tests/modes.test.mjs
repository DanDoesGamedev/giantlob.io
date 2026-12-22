import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rollDay, placeSky } from '../sim.js';
import { dateKey, seedFrom, dailyPlan, shareLine, targetTurns, missBy, winnerOf, versusTurns, catchUp, makeCode, cleanCode, cleanLook, cleanThrow } from '../modes.js';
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

test('versus: alternating turns, equal throws, half the coins back', () => {
  const V = J('versus'), turns = versusTurns(V.throws);
  assert.equal(turns.length, V.throws * 2);
  turns.forEach((p, i) => assert.equal(p, i % 2));
  assert.equal(catchUp(97, V.catch_up), 48);
});

test('versus: room codes survive typing', () => {
  for (let i = 0; i < 200; i++) assert.match(makeCode(), /^[A-Z]{5}$/);
  assert.equal(cleanCode(' ab-cdE9f '), 'ABCDE');
  assert.equal(cleanCode(null), '');
});

test('versus: messages from the other browser are checked before use', () => {
  const G = J('giants'), T = J('tunables');
  assert.deepEqual(cleanLook({ skin: 'moss', hat: '<img src=x>', extra: 1 }, G), { skin: 'moss', hat: 'none', size: 'medium' });
  assert.deepEqual(Object.keys(cleanLook(null, G)), ['skin', 'hat', 'size']);
  const ok = { n: 3, angle: 45, power: 0.8, dist: 200, coins: 50, obj: 'cow', levels: { arms: 2 } };
  assert.equal(cleanThrow(ok, O, U, T).levels.arms, 2);
  assert.equal(cleanThrow({ ...ok, angle: 999, power: 9, levels: { arms: 99, x: 5 } }, O, U, T).angle, T.angle_max);
  assert.equal(cleanThrow({ ...ok, levels: { arms: 99 } }, O, U, T).levels.arms, U.find(u => u.id === 'arms').costs.length);
  for (const bad of [{ obj: 'nuke' }, { dist: NaN }, { dist: '<b>' }, { power: null }, { n: 'x' }, { coins: undefined }]) assert.equal(cleanThrow({ ...ok, ...bad }, O, U, T), null, JSON.stringify(bad));
});

test('tutorial: every step waits for a state the game really has, and fits on a phone', () => {
  const states = readFileSync(new URL('../game.js', import.meta.url), 'utf8').match(/let state = 'title';\s*\/\/ (.*)/)[1];
  const steps = J('tutorial');
  steps.forEach((s, i) => { assert.ok(states.includes(s.when), s.when); assert.ok(s.text.length <= 110, s.text); if (i) assert.notEqual(s.when, steps[i - 1].when); });
});
