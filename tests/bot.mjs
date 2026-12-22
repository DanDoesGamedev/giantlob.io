// A bot that plays the whole campaign, to check difficulty without a human.
// Used by balance.test.mjs (pass/fail) and `npm run balance` (a table to read while tuning).
import { readFileSync } from 'node:fs';
import { simulate, meter, rollDay, modsFrom, placeSky, waterFrom, rng } from '../sim.js';

const J = f => JSON.parse(readFileSync(new URL(`../data/${f}.json`, import.meta.url), 'utf8'));
export const T = J('tunables'), O = J('objects'), U = J('upgrades'), L = J('landmarks'), SKY = J('sky'), W = J('weather');
export const OBJS = Object.fromEntries(O.map(o => [o.id, o]));
const WATER = waterFrom(L);
const COARSE = { ...T, dt: 1 / 60 }; // planning only; real throws use the game's own step

// How far off a player is: release timing (ms, standard deviation) and aim (degrees).
export const SKILLS = { clumsy: { ms: 110, deg: 8 }, typical: { ms: 60, deg: 4 }, skilled: { ms: 25, deg: 1.5 } };

// Power reached when letting go `ms` away from the top of the meter.
export const powerAt = (ms, m) => { const p = T.meter_period_ms * m.meter_mult; return meter(p + ms, p); };

const cache = new Map();
const memo = (key, f) => { if (!cache.has(key)) cache.set(key, f()); return cache.get(key); };
const modKey = m => Object.values(m).join();

export const bestAngle = (o, m) => memo(`a|${o.id}|${modKey(m)}`, () => {
  const d = a => simulate({ angle: a, power: 0.93, wind: 0 }, o, COARSE, m, OBJS, { water: WATER }).distance;
  let b = [-1, 0];
  const scan = (lo, hi, step) => { for (let a = Math.max(0, lo); a <= Math.min(T.angle_max, hi); a += step) { const x = d(a); if (x > b[0]) b = [x, a]; } };
  scan(0, 85, 6); scan(b[1] - 4, b[1] + 4, 2);
  return b[1];
});

// A normal throw, not a perfect one: the average over a typical player's aim and timing errors, on a clear calm day.
export const typical = (o, m, skill = SKILLS.typical) => memo(`t|${o.id}|${modKey(m)}|${skill.ms}`, () => {
  const a = bestAngle(o, m); let sum = 0, n = 0;
  for (const da of [-1, 0, 1]) for (const dt of [0, 0.7, 1.4]) { sum += simulate({ angle: Math.max(0, Math.min(T.angle_max, a + da * skill.deg)), power: powerAt(dt * skill.ms, m), wind: 0 }, o, T, m, OBJS, { water: WATER }).distance; n++; }
  return sum / n;
});

// Play until every object and upgrade is bought and the sea is reached, or `maxDays`.
export function play(skill, seed = 1, maxDays = 150) {
  const rand = rng(seed * 977 + 5), gauss = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(6.283 * rand());
  const levels = {}, owned = [O[0].id], landmarks = new Set(), log = { throws: [], buys: [], used: {}, sea: null, landmarkDay: {} };
  let coins = 0;
  for (let day = 1; day <= maxDays; day++) {
    const m = modsFrom(U, levels), d = rollDay(day, W, m, day);
    const env = { ...placeSky(day, SKY), water: WATER, weather: d.weather, gust: d.gust };
    const o = owned.map(id => OBJS[id]).sort((a, b) => typical(b, m, skill) - typical(a, m, skill))[0];
    const angle = Math.max(0, Math.min(T.angle_max, bestAngle(o, m) + gauss() * skill.deg));
    const f = simulate({ angle, power: powerAt(gauss() * skill.ms, m), wind: d.wind }, o, T, m, OBJS, env);
    coins += Math.floor(f.distance * T.coin_per_m);
    for (const l of L) if (f.distance >= l.at && !landmarks.has(l.id)) { landmarks.add(l.id); coins += l.bonus; log.landmarkDay[l.id] = day; }
    log.throws.push(f.distance); log.used[o.id] = (log.used[o.id] || 0) + 1;
    if (log.sea === null && landmarks.has(L.find(l => l.goal).id)) log.sea = day;
    // Shop like most players: always the cheapest thing on the shelf.
    for (;;) {
      const shelf = [
        ...U.filter(u => u.costs[levels[u.id] || 0] !== undefined).map(u => ({ cost: u.costs[levels[u.id] || 0], up: u.id })),
        ...O.filter(o => !owned.includes(o.id)).map(o => ({ cost: o.cost, obj: o.id })),
      ].sort((a, b) => a.cost - b.cost);
      if (!shelf.length || shelf[0].cost > coins) break;
      const b = shelf[0]; coins -= b.cost;
      if (b.obj) { log.buys.push({ day, id: b.obj, mods: modsFrom(U, levels) }); owned.push(b.obj); }
      else { levels[b.up] = (levels[b.up] || 0) + 1; log.buys.push({ day, id: b.up }); }
    }
  }
  return log;
}
