import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { simulate as sim, meter, rollDay, modsFrom, placeSky, birdAt, waterFrom, NO_MODS } from '../sim.js';

const J = f => JSON.parse(readFileSync(new URL(`../data/${f}.json`, import.meta.url), 'utf8'));
const T = J('tunables'), O = J('objects'), U = J('upgrades'), L = J('landmarks'), SKY = J('sky'), W = J('weather');
const OBJS = Object.fromEntries(O.map(o => [o.id, o]));
// Every test may throw an object that releases others, so the rows always come along.
const simulate = (t, o, T, m = NO_MODS, env = {}) => sim(t, o, T, m, OBJS, env);
const SPRITES = ['rock', 'tree', 'cow', 'sheep', 'person', 'boat', 'house', 'haystack', 'wagon', 'knight', 'bell', 'tower'];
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

test('boat skims: a flat throw skips at least twice', () => {
  const boat = O.find(o => o.skip_deg);
  assert.ok(simulate({ angle: 12, power: 1, wind: 0 }, boat, T).bounces >= 2);
});

test('wool (fall_max) caps sink speed and wants a higher throw than the rock', () => {
  const sheep = O.find(o => o.fall_max), rock = O[0];
  const bestAngle = o => { let b = [0, 0]; for (let a = 0; a < 86; a++) { const d = simulate({ angle: a, power: 1, wind: 0 }, o, T).distance; if (d > b[0]) b = [d, a]; } return b[1]; };
  assert.ok(sheep, 'an object uses fall_max');
  assert.ok(bestAngle(sheep) >= bestAngle(rock) + 5);
  const fall = simulate({ angle: 60, power: 1, wind: 0 }, sheep, T);
  let minVy = 0; for (let i = 1; i < fall.path.length; i++) minVy = Math.min(minVy, (fall.path[i][1] - fall.path[i - 1][1]) / T.dt);
  assert.ok(minVy >= -sheep.fall_max - 1e-6, 'sink speed capped');
});

test('every object wants a different throw: best start angles at least 5° apart', () => {
  const angles = O.map(o => { let b = [0, 0]; for (let a = 0; a <= 85; a++) { const d = simulate({ angle: a, power: 1, wind: 0 }, o, T).distance; if (d > b[0]) b = [d, a]; } return [o.id, b[1]]; })
    .sort((a, b) => a[1] - b[1]);
  for (let i = 1; i < angles.length; i++) assert.ok(angles[i][1] - angles[i - 1][1] >= 5, `${angles[i - 1][0]} ${angles[i - 1][1]}° vs ${angles[i][0]} ${angles[i][1]}°`);
});

const at1 = (id, angle = 35) => simulate({ angle, power: 1, wind: 0 }, OBJS[id], T);

test('tree is a spear: it points the way it flies and lies flat at the end', () => {
  const f = at1('tree', 30);
  const [x0, y0, rot] = f.path[40], [x1, y1] = f.path[41];
  assert.ok(Math.abs(rot + Math.PI / 2 - Math.atan2(y1 - y0, x1 - x0)) < 0.02);
  assert.ok(Math.abs(f.path.at(-1)[2] + Math.PI / 2) < 0.05);
});

test('sheep splats: no bounce, no slide', () => {
  const f = at1('sheep');
  assert.equal(f.end, 'splat'); assert.equal(f.bounces, 0); assert.equal(f.slide, 0);
});

test('cow bounces high once, then splats', () => {
  const f = at1('cow');
  assert.equal(f.end, 'splat'); assert.equal(f.bounces, 1); assert.equal(f.slide, 0);
  const b = f.events.find(e => e.type === 'bounce').i;
  assert.ok(Math.max(...f.path.slice(b).map(p => p[1])) > f.maxY / 2, 'the bounce reaches over half the arc');
});

test('peasant explodes where he lands', () => {
  const f = at1('person');
  assert.equal(f.end, 'explode'); assert.equal(f.bounces, 0); assert.equal(f.slide, 0);
  assert.ok(Math.abs(f.distance - f.landX) < 0.1);
});

test('house releases its peasants at the top; the furthest piece is the distance', () => {
  const f = at1('house', 45);
  assert.equal(f.pieces.length, OBJS.house.release.forward.length);
  for (const p of f.pieces) { assert.equal(p.end, 'explode'); assert.ok(Math.abs(p.path[0][1] - f.maxY) < 0.1, 'starts at the top'); }
  assert.ok(f.lead >= 0, 'a peasant gets further than the house');
  assert.ok(Math.abs(f.distance - Math.max(f.x, ...f.pieces.map(p => p.x))) < 0.1);
});

test('steep_roll: a steep fall rolls further than the same object without it', () => {
  for (const o of O.filter(o => o.steep_roll)) {
    const roll = simulate({ angle: 65, power: 1, wind: 0 }, o, T).distance;
    assert.ok(roll > simulate({ angle: 65, power: 1, wind: 0 }, { ...o, steep_roll: 0 }, T).distance * 1.1, o.id);
  }
});

test('objects are listed by price', () => { O.forEach((o, i) => { if (i) assert.ok(o.cost > O[i - 1].cost, o.id); }); });

const cloudAt = (x, y) => ({ clouds: [{ x, y, w: 24, h: 10, row: SKY.find(r => r.kind === 'cloud') }] });
const birdRow = SKY.find(r => r.kind === 'bird');

test('river: no bounces after it, and sliding in stops too', () => {
  const water = waterFrom(L), [from, to] = water[0];
  for (const o of O) for (const power of [0.3, 0.6, 1]) for (const angle of [5, 25, 45, 70]) {
    // Put a river right where the object first lands.
    const dry = simulate({ angle, power, wind: 0 }, o, T), at = dry.landX;
    const f = simulate({ angle, power, wind: 0 }, o, T, NO_MODS, { water: [[at - 1, at + to - from]] });
    assert.equal(f.end, 'splash', o.id); assert.equal(f.bounces, 0); assert.equal(f.slide, 0);
  }
  const wagon = OBJS.wagon, dry = simulate({ angle: 4, power: 1, wind: 0 }, wagon, T);
  const f = simulate({ angle: 4, power: 1, wind: 0 }, wagon, T, NO_MODS, { water: [[dry.landX + 30, dry.landX + 60]] });
  assert.equal(f.end, 'splash'); assert.ok(f.x < dry.x);
});

test('a cloud lengthens a flight, a bird shortens it', () => {
  for (const o of O) {
    const t = { angle: 45, power: 1, wind: 0 }, clear = simulate(t, o, T);
    // Meet it on the way down, before the first landing.
    const i = Math.floor(clear.path.findIndex(p => p[1] === clear.maxY) * 1.2), [x, y] = clear.path[i];
    const c = simulate(t, o, T, NO_MODS, cloudAt(x, y));
    assert.ok(c.events.some(e => e.type === 'cloud'), o.id);
    assert.ok(c.landX > clear.landX, `${o.id} glides further`);
    const b = simulate(t, o, T, NO_MODS, { birds: [{ x: x + 5 * i * T.dt, y, speed: 5, phase: -i * T.dt * 2, row: birdRow }] });
    assert.ok(b.events.some(e => e.type === 'bird'), `${o.id} meets the bird`);
    assert.ok(b.landX < clear.landX, `${o.id} knocked down`);
  }
});

test('same day, same sky; everything inside its height band', () => {
  for (let d = 1; d < 40; d++) {
    const s = placeSky(d, SKY);
    assert.deepEqual(s, placeSky(d, SKY));
    assert.ok(s.clouds.length > 5 && s.birds.length > 5);
    for (const c of s.clouds) assert.ok(c.y >= c.row.y[0] && c.y <= c.row.y[1]);
    for (const b of s.birds) assert.ok(birdAt(b, 3)[1] > 0);
  }
  assert.notDeepEqual(placeSky(1, SKY), placeSky(2, SKY));
});

test("the boat's best throw uses a cloud on most days", () => {
  let days = 0;
  for (let d = 1; d <= 20; d++) {
    const env = placeSky(d, SKY); let b = null;
    for (let angle = 4; angle <= 80; angle += 2) { const f = simulate({ angle, power: 1, wind: 0 }, OBJS.boat, T, NO_MODS, env); if (!b || f.distance > b.distance) b = f; }
    if (b.events.some(e => e.type === 'cloud')) days++;
  }
  assert.ok(days >= 14, `${days}/20 days`);
});

test('throwing backwards scores 0', () => {
  const r = simulate({ angle: 80, power: 0, wind: -400 }, O[0], T);
  assert.equal(r.distance, 0);
});

test('same day, same weather; wind inside its range; the first days are calm', () => {
  const seen = new Set();
  for (let d = 1; d < 200; d++) {
    const a = rollDay(d, W, NO_MODS, d);
    assert.deepEqual(a, rollDay(d, W, NO_MODS, d));
    assert.ok(Math.abs(a.wind) <= a.weather.wind_range[1]);
    assert.ok(d >= a.weather.from_day);
    seen.add(a.weather.id);
  }
  assert.equal(seen.size, W.length, 'every weather turns up');
  for (const d of [1, 2, 3]) assert.equal(rollDay(d, W, NO_MODS, d).weather.id, 'calm');
});

test('the Weather charm leans the wind your way', () => {
  const sum = m => Array.from({ length: 100 }, (_, d) => rollDay(d, W, m).wind).reduce((a, b) => a + b);
  assert.ok(sum({ ...NO_MODS, wind_bias: 3 }) > sum(NO_MODS) + 100);
});

test('each weather changes the best angle for at least a third of the objects', () => {
  const best = (o, env, wind) => { let b = [0, 0]; for (let angle = 0; angle <= 84; angle += 2) { const d = simulate({ angle, power: 1, wind }, o, T, NO_MODS, env).distance; if (d > b[0]) b = [d, angle]; } return b; };
  const calm = O.map(o => best(o, {}, 0));
  for (const w of W.filter(w => w.id !== 'calm')) {
    const env = { weather: w, gust: w.gust && { ...w.gust, phase: 1 } };
    const moved = O.filter((o, i) => Math.abs(best(o, env, w.wind_range[1])[1] - calm[i][1]) >= 4 || Math.abs(best(o, env, -w.wind_range[1])[1] - calm[i][1]) >= 4);
    assert.ok(moved.length >= O.length / 3, `${w.id} moves only ${moved.map(o => o.id)}`);
  }
});

test('objects: every row is complete and drawable', () => {
  const keys = ['id', 'name', 'cost', 'launch', 'drag', 'g_mult', 'bounce', 'skid', 'slide_friction', 'spin', 'size', 'sprite', 'color', 'hint', 'emoji'];
  assert.equal(O[0].cost, 0, 'first object is free');
  for (const o of O) {
    for (const k of keys) assert.ok(k in o, `${o.id} missing ${k}`);
    assert.ok(SPRITES.includes(o.sprite), `${o.id} sprite`);
    if (o.release) { assert.ok(OBJS[o.release.id], `${o.id} releases a real object`); assert.equal(o.release.forward.length, o.release.up.length); }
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
  const best = (m, wind, objs = O) => Math.max(...objs.flatMap(o => Array.from({ length: 86 }, (_, a) => simulate({ angle: a, power: 1, wind }, o, T, m, { water: waterFrom(L) }).distance)));
  assert.ok(best(NO_MODS, 0, [O[0]]) < sea / 4, 'not reachable on day 1');
  const max = modsFrom(U, Object.fromEntries(U.map(u => [u.id, u.costs.length])));
  assert.ok(best(max, W[0].wind_range[1]) >= sea, 'reachable when maxed');
});

test('particles: every flight event has presets, and the count stays capped', async () => {
  const { createFx } = await import('../fx.js');
  const FX = J('fx'), src = readFileSync(new URL('../game.js', import.meta.url), 'utf8');
  for (const [, name] of src.matchAll(/puff\('(\w+)'/g)) assert.ok(FX[name], `preset ${name}`);
  const fx = createFx(FX, T);
  for (let i = 0; i < 100; i++) fx.emit('fire', 0, 0);
  assert.ok(fx.count <= T.art_max_particles);
  for (let i = 0; i < 200; i++) fx.update(0.05);
  assert.equal(fx.count, 0, 'all particles die');
});

test('audio: every sound the game asks for exists and every row is playable', () => {
  const A = J('audio'), src = readFileSync(new URL('../game.js', import.meta.url), 'utf8');
  const asked = [...src.matchAll(/audio\.play\('(\w+)'/g)].map(m => m[1]);
  const events = src.match(/EVENT_SOUND = \{([^}]*)\}/)[1].match(/'(\w+)'/g).map(s => s.slice(1, -1));
  const fromRows = O.flatMap(o => Object.values(o.sounds || {}));
  for (const s of [...asked, ...events, ...fromRows]) assert.ok(A.sfx[s], `sound ${s}`);
  assert.equal(OBJS.person.sounds.fly, 'scream');
  for (const [k, row] of Object.entries(A.sfx)) for (const l of row.layers) {
    assert.ok(['tone', 'noise', 'voice'].includes(l.type), k);
    assert.ok(l.dur > 0 && l.vol > 0 && l.f.length >= 2 && l.f.every(f => f > 0), k);
  }
  for (const [k, tr] of Object.entries(A.music)) for (const p of tr.parts) assert.equal(p.notes.length % 16, 0, `${k} has whole bars`);
});

test('story: a line for every landmark, an intro and an ending, all from known elders', () => {
  const S = J('story'), ids = S.council.map(c => c.id);
  assert.deepEqual(Object.keys(S.landmarks), L.map(l => l.id));
  for (const l of [...S.intro, ...Object.values(S.landmarks), ...S.ending]) { assert.ok(ids.includes(l.who), l.who); assert.ok(l.text.length <= 90, `too long for a phone: ${l.text}`); }
  assert.ok(S.intro.length && S.ending.length);
});
