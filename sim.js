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

export function rollWind(day, T, m = NO_MODS) {
  const r = rng(day * 7919 + 13)();
  const w = (r * 2 - 1) * T.wind_max + m.wind_bias;
  return Math.round(Math.max(-T.wind_max, Math.min(T.wind_max, w)) * 10) / 10;
}

// Combine upgrade levels into one mods object.
export function modsFrom(upgrades, levels) {
  const m = { ...NO_MODS };
  for (const u of upgrades) {
    const lv = Math.min(levels[u.id] || 0, u.values.length - 1);
    m[u.stat] = u.values[lv];
  }
  return m;
}

// Simulate one throw. Returns the sampled path [x, y, rot], the rest distance and stats.
export function simulate({ angle, power, wind }, obj, T, m = NO_MODS) {
  const dt = T.dt;
  const p = T.power_min_frac + (1 - T.power_min_frac) * Math.max(0, Math.min(1, power));
  const speed = T.power_max * m.power_mult * obj.launch * p;
  const rad = (angle * Math.PI) / 180;
  let vx = speed * Math.cos(rad), vy = speed * Math.sin(rad);
  let x = 0, y = T.release_height, rot = 0;
  const bounce = Math.min(T.bounce_cap, obj.bounce + m.bounce_add);
  const friction = obj.slide_friction * m.friction_mult;
  const path = [[x, y, rot]];
  let maxY = y, bounces = 0, landX = null, sliding = false, steps = 0;

  for (; steps < T.max_steps; steps++) {
    if (!sliding) {
      vx += obj.drag * (wind - vx) * dt;
      vy += (-T.gravity * obj.g_mult - obj.drag * vy) * dt;
      if (obj.fall_max && vy < -obj.fall_max) vy = -obj.fall_max; // wool/sail: capped sink speed
      x += vx * dt; y += vy * dt;
      if (y <= 0 && vy < 0) {
        y = 0;
        if (landX === null) landX = x;
        // Hitting the ground costs horizontal speed. Shallow hits keep the object's
        // `skid` share; steep hits (45°+) keep only impact_keep_steep.
        const impactDeg = (Math.atan2(-vy, Math.abs(vx)) * 180) / Math.PI;
        // Optional traits (absent = off): `skip_deg` skims off shallow hits like a stone on water;
        // `steep_keep` overrides how much speed a steep hit keeps (tumblers roll on).
        if (obj.skip_deg && impactDeg < obj.skip_deg && -vy * obj.skip_bounce > T.bounce_min_speed) {
          vx *= obj.skip_keep; vy = -vy * obj.skip_bounce; bounces++;
        } else {
          const steep = Math.min(1, impactDeg / 45);
          vx *= obj.skid + ((obj.steep_keep ?? T.impact_keep_steep) - obj.skid) * steep;
          if (-vy * bounce > T.bounce_min_speed) { vy = -vy * bounce; bounces++; }
          else { vy = 0; sliding = true; }
        }
      }
    } else {
      const dv = T.gravity * friction * dt;
      if (Math.abs(vx) <= dv || Math.abs(vx) < T.stop_speed) { vx = 0; path.push([x, 0, rot]); break; }
      vx -= Math.sign(vx) * dv;
      x += vx * dt;
    }
    rot += obj.spin * (vx >= 0 ? 1 : -1) * dt * (sliding ? 0.5 : 1);
    if (y > maxY) maxY = y;
    path.push([x, y, rot]);
  }
  return { path, distance: Math.max(0, Math.round(x * 10) / 10), landX: landX ?? x, maxY, bounces, steps };
}
