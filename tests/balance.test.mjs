// Difficulty checks: a bot plays the campaign (tests/bot.mjs). Read the numbers with `npm run balance`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { simulate, modsFrom, NO_MODS } from '../sim.js';
import { play, typical, powerAt, SKILLS, T, O, U, OBJS } from './bot.mjs';

const med = a => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const DAYS = 70;
const runs = Object.fromEntries(Object.entries(SKILLS).map(([k, s]) => [k, [1, 2, 3].map(seed => play(s, seed, DAYS))]));
const all = Object.values(runs).flat();

// Shopping cheapest-first, everything that costs less is already owned when you can afford an object.
const modsWhenAffordable = o => modsFrom(U, Object.fromEntries(U.map(u => [u.id, u.costs.filter(c => c < o.cost).length])));

test('price order = value order: each object beats every cheaper one when you can afford it', () => {
  O.forEach((o, i) => {
    const m = modsWhenAffordable(o), mine = typical(o, m);
    for (const c of O.slice(0, i)) assert.ok(mine > typical(c, m), `${o.id} ${mine.toFixed(0)} m vs ${c.id} ${typical(c, m).toFixed(0)} m`);
  });
});

test('the sea is a campaign, not a day trip: everyone gets there, better players sooner', () => {
  for (const r of all) assert.ok(r.sea, 'reached');
  const day = k => med(runs[k].map(r => r.sea));
  assert.ok(day('skilled') >= 15, `skilled on day ${day('skilled')}`);
  assert.ok(day('typical') >= 25 && day('typical') <= 45, `typical on day ${day('typical')}`);
  assert.ok(day('clumsy') <= 60, `clumsy on day ${day('clumsy')}`);
  assert.ok(day('skilled') <= day('typical') && day('typical') <= day('clumsy'));
});

test('no dead stretches: something new to buy at least every 5 days before the sea', () => {
  for (const r of all) {
    let last = 0;
    for (const { day } of r.buys.filter(b => b.day <= r.sea)) { assert.ok(day - last <= 5, `nothing bought from day ${last} to ${day}`); last = day; }
  }
});

test('the first throw buys something', () => { for (const r of all) assert.ok(r.buys[0].day <= 2, `first purchase on day ${r.buys[0].day}`); });

test('every object is somebody’s best throw at some point', () => {
  for (const o of O) assert.ok(all.some(r => r.used[o.id]), `${o.id} never picked`);
});

test('Steady hands noticeably helps: a typical throw goes at least 4% further when maxed', () => {
  const max = U.find(u => u.stat === 'meter_mult').values.at(-1), slow = { ...NO_MODS, meter_mult: max };
  const gain = O.map(o => typical(o, slow, SKILLS.clumsy) / typical(o, NO_MODS, SKILLS.clumsy) - 1).reduce((a, b) => a + b) / O.length;
  assert.ok(gain >= 0.04, `${(gain * 100).toFixed(1)}%`);
  assert.ok(powerAt(SKILLS.clumsy.ms, slow) - powerAt(SKILLS.clumsy.ms, NO_MODS) > 0.08);
});

test('no throw runs forever, even fully upgraded', () => {
  const max = modsFrom(U, Object.fromEntries(U.map(u => [u.id, u.costs.length])));
  for (const o of O) for (let angle = 0; angle <= 85; angle += 5) {
    const f = simulate({ angle, power: 1, wind: 6 }, o, T, max, OBJS);
    assert.ok(f.steps < T.max_steps, `${o.id} at ${angle}° never stops`);
  }
});
