// Pure flight model. No DOM, no canvas: same inputs give the same result (tested in tests/).
// Every number comes from data/tunables.json (T), an object row (obj) or upgrade mods (m).

export const NO_MODS = { power_mult: 1, meter_mult: 1, friction_mult: 1, bounce_add: 0, wind_bias: 0 };

// Up-and-down power meter: 0 → 1 → 0 over two periods.
export function meter(tMs, periodMs) {
  const p = (tMs / periodMs) % 2;
  return p <= 1 ? p : 2 - p;
}

// Small seeded RNG (mulberry32) so a day's wind is reproducible.
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// A day's weather and wind, from the rows in data/weather.json. Same seed, same weather.
// Returns { weather, wind, gust }: wind is the steady part, gust (storms only) changes it mid-flight.
// `day` decides which rows can appear (`from_day`), so a new player starts calm; it defaults to all of them.
export function rollDay(seed, rows, m = NO_MODS, day = Infinity) {
  const rand = rng(seed * 7919 + 13), open = rows.filter(w => day >= w.from_day);
  let pick = rand() * open.reduce((s, w) => s + w.weight, 0);
  const weather = open.find(w => (pick -= w.weight) < 0) || open[0];
  const [lo, hi] = weather.wind_range;
  const w = (lo + (hi - lo) * rand()) * (rand() < 0.5 ? -1 : 1) + m.wind_bias;
  const wind = Math.round(Math.max(-hi, Math.min(hi, w)) * 10) / 10;
  return { weather, wind, gust: weather.gust ? { ...weather.gust, phase: rand() * Math.PI * 2 } : null };
}

// Clouds and birds for a day, from the rows in data/sky.json. Same seed, same sky.
export function placeSky(seed, rows) {
  const sky = { clouds: [], birds: [] };
  rows.forEach((row, k) => {
    const rand = rng(seed * 6007 + k * 101 + 7), pick = ([a, b]) => a + (b - a) * rand();
    for (let x = row.from + pick(row.gap) * rand(); x < row.to; x += pick(row.gap)) {
      if (row.kind === 'cloud') sky.clouds.push({ x, y: pick(row.y), w: pick(row.w), h: row.h, row });
      else sky.birds.push({ x, y: pick(row.y), speed: pick(row.speed), phase: rand() * 6.28, row });
    }
  });
  return sky;
}

// Birds fly towards the giant and bob. `t` = seconds since the release.
export const birdAt = (b, t) => [b.x - b.speed * t, b.y + b.row.bob * Math.sin(t * 2 + b.phase)];

// Stretches of water, from landmarks with a `water` width: [from, to].
export const waterFrom = landmarks => landmarks.filter(l => l.water).map(l => [l.at, l.at + l.water]);

// Combine upgrade levels into one mods object.
export function modsFrom(upgrades, levels) {
  const m = { ...NO_MODS };
  for (const u of upgrades) {
    const lv = Math.min(levels[u.id] || 0, u.values.length - 1);
    m[u.stat] = u.values[lv];
  }
  return m;
}

// What happens when an object comes to rest on the ground, keyed by the `on_land` field.
// `end` is the word the view uses for the effect; both stop the object where it hit.
const ON_LAND = { splat: 'splat', explode: 'explode' };

// What happens at the top of the arc, keyed by the `on_apex` field. Returns the pieces that fly on.
const ON_APEX = {
  release(obj, s, objs) {
    const r = obj.release, child = { ...objs[r.id], ...r.as }; // `as` overrides fields of the released object
    return r.forward.map((f, i) => ({ obj: child, x: s.x, y: s.y, vx: s.vx * f, vy: s.vy + r.up[i] }));
  },
};

// Fly one object from a starting state until it stops.
function fly(start, obj, T, m, wind, objs, env) {
  const dt = T.dt;
  let { x, y, vx, vy } = start;
  const bounce = Math.min(T.bounce_cap, obj.bounce + m.bounce_add);
  const friction = obj.slide_friction * m.friction_mult;
  const maxBounces = obj.bounces_max ?? Infinity;
  // `align` objects point the way they fly (a spear); the rest spin.
  const heading = () => Math.atan2(vy, vx) - Math.PI / 2;
  let rot = obj.align ? heading() : 0;
  const path = [[x, y, rot]], events = [];
  let maxY = y, bounces = 0, landX = null, slideFrom = null, sliding = false, apex = false, steps = 0, pieces = [], end = 'stop';
  const { clouds = [], birds = [], water = [], weather, gust } = env, t0 = (start.from || 0) * dt, met = new Set();
  const gravity = T.gravity * (weather?.g_mult ?? 1), drag = obj.drag * (weather?.drag_mult ?? 1);
  const wet = () => water.some(([a, b]) => x >= a && x <= b);
  let glide = 0, sink = 0; // seconds of cloud glide left, and its capped sink speed
  const mark = (type, v) => events.push({ i: path.length, type, x, y, v });

  for (; steps < T.max_steps; steps++) {
    if (!sliding) {
      const w = gust ? wind + gust.amp * Math.sin((2 * Math.PI * (t0 + steps * dt)) / gust.period + gust.phase) : wind;
      vx += drag * (w - vx) * dt;
      vy += (-gravity * obj.g_mult - drag * vy) * dt;
      if (obj.fall_max && vy < -obj.fall_max) vy = -obj.fall_max; // wool/sail: capped sink speed
      if (glide > 0 && vy < 0) { vy = Math.max(vy, -sink); glide -= dt; }
      x += vx * dt; y += vy * dt;
      for (const c of clouds) if (!met.has(c) && Math.abs(x - c.x) < c.w / 2 && Math.abs(y - c.y) < c.h / 2) {
        met.add(c); glide = c.row.glide_s * (obj.sail || 1); sink = c.row.sink; mark('cloud', Math.abs(vy));
      }
      for (const b of birds) if (!met.has(b) && Math.abs(x - b.x) < 120) {
        const [bx, by] = birdAt(b, t0 + steps * dt);
        if (Math.hypot(x - bx, y - by) < b.row.r + obj.size * 0.4) { met.add(b); vx *= b.row.keep; vy -= b.row.knock; mark('bird', Math.abs(vx)); }
      }
      if (!apex && vy <= 0) {
        apex = true;
        if (obj.on_apex) { pieces = ON_APEX[obj.on_apex](obj, { x, y, vx, vy }, objs).map(p => ({ ...p, from: path.length })); mark(obj.on_apex, Math.abs(vx)); }
      }
      if (y <= 0 && vy < 0) {
        y = 0;
        if (landX === null) landX = x;
        const v = Math.hypot(vx, vy);
        if (wet()) { end = 'splash'; mark(end, v); path.push([x, 0, rot]); break; } // water: no bounces allowed
        // Hitting the ground costs horizontal speed. Shallow hits keep the object's
        // `skid` share; steep hits (45°+) keep only impact_keep_steep.
        const impactDeg = (Math.atan2(-vy, Math.abs(vx)) * 180) / Math.PI;
        const canBounce = bounces < maxBounces;
        // Optional traits (absent = off): `skip_deg` skims off shallow hits like a stone on water;
        // `steep_keep` overrides how much speed a steep hit keeps (tumblers roll on);
        // `bounces_max` limits bounces; `on_land` ends the flight where it hits.
        if (canBounce && obj.skip_deg && impactDeg < obj.skip_deg && -vy * obj.skip_bounce > T.bounce_min_speed) {
          vx *= obj.skip_keep; vy = -vy * obj.skip_bounce; bounces++; mark('bounce', v);
        } else if (canBounce && -vy * bounce > T.bounce_min_speed) {
          vx = afterImpact(obj, T, vx, vy, impactDeg); vy = -vy * bounce; bounces++; mark('bounce', v);
        } else if (obj.on_land) {
          end = ON_LAND[obj.on_land]; mark(end, v); path.push([x, 0, rot]); break;
        } else {
          vx = afterImpact(obj, T, vx, vy, impactDeg); vy = 0; sliding = true; slideFrom = x; mark('land', v);
        }
      }
    } else {
      const dv = gravity * friction * dt;
      if (Math.abs(vx) <= dv || Math.abs(vx) < T.stop_speed) { vx = 0; path.push([x, 0, rot]); break; }
      vx -= Math.sign(vx) * dv;
      x += vx * dt;
      if (wet()) { end = 'splash'; mark(end, Math.abs(vx)); path.push([x, 0, rot]); break; }
    }
    if (obj.align) rot = sliding ? rot + (-Math.PI / 2 - rot) * Math.min(1, dt * 6) : heading();
    else rot += obj.spin * (vx >= 0 ? 1 : -1) * dt * (sliding ? 0.5 : 1);
    if (y > maxY) maxY = y;
    path.push([x, y, rot]);
  }
  return { path, events, x, landX: landX ?? x, slide: slideFrom === null ? 0 : Math.abs(x - slideFrom), maxY, bounces, end, steps, pieces };
}

// Forward speed after hitting the ground at `deg` (0 = skimming, 45+ = steep).
// `steep_roll` turns part of a steep fall into forward speed: toppling, tumbling, rolling.
function afterImpact(obj, T, vx, vy, deg) {
  const steep = Math.min(1, deg / 45);
  return vx * (obj.skid + ((obj.steep_keep ?? T.impact_keep_steep) - obj.skid) * steep) + (obj.steep_roll || 0) * -vy * steep;
}

// Simulate one throw. Returns the sampled path [x, y, rot], the distance and stats.
// `pieces` are objects released mid-flight (each a full flight, starting at path index `from`).
// Distance = the furthest piece. `objs` (id → row) is needed for objects that release others.
// `env` is the world on that day: { clouds, birds, water, weather, gust } (see placeSky, waterFrom, rollDay).
export function simulate({ angle, power, wind }, obj, T, m = NO_MODS, objs = {}, env = {}) {
  const p = T.power_min_frac + (1 - T.power_min_frac) * Math.max(0, Math.min(1, power));
  const speed = T.power_max * m.power_mult * obj.launch * p;
  const rad = (angle * Math.PI) / 180;
  const f = fly({ x: 0, y: T.release_height, vx: speed * Math.cos(rad), vy: speed * Math.sin(rad) }, obj, T, m, wind, objs, env);
  const pieces = f.pieces.map(q => ({ obj: q.obj, from: q.from, ...fly(q, q.obj, T, m, wind, objs, env) }));
  const far = Math.max(f.x, ...pieces.map(q => q.x));
  // `lead` is the piece that sets the distance: -1 for the thrown object itself.
  const lead = pieces.findIndex(q => q.x === far && far > f.x);
  return { ...f, pieces, lead, distance: Math.max(0, Math.round(far * 10) / 10) };
}
