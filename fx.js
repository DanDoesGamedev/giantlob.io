// Copied from the DDGD.io template (stack/art/.core/fx.js). Presets: data/fx.json.
// Particle engine: presets in, small pooled particles out. Draw in world units (inside the camera transform).
// Preset fields: count[a,b] life[a,b] speed[a,b] size[a,b] alpha[from,to] spread(deg) dirMode(any|away|toward|up)
//                gravity drag grow jitter yOff color(tunables key or CSS colour) shape(circle|drop|streak|ring)
const rr = (rand, [a, b]) => a + (b - a) * rand();

export function createFx(presets, T, rand = Math.random) {
  const ps = [];
  const cap = T.art_max_particles ?? 150;
  const colour = c => (c in T ? T[c] : c);

  function emit(name, x, y, o = {}) {
    const p = presets[name];
    if (!p || T.art_fx === false) return;
    const d = o.dir ?? { x: 0, y: 0 };
    const base = p.dirMode === 'away' ? Math.atan2(-d.y, -d.x) : p.dirMode === 'toward' ? Math.atan2(d.y, d.x) : p.dirMode === 'up' ? -Math.PI / 2 : 0;
    const spread = (p.spread ?? 360) * Math.PI / 180;
    const n = Math.round(rr(rand, p.count ?? [1, 1]));
    for (let i = 0; i < n; i++) {
      if (ps.length >= cap) ps.shift();
      const a = base + (rand() - 0.5) * spread, sp = rr(rand, p.speed ?? [0, 0]), j = p.jitter ?? 0;
      ps.push({ x: x + (rand() - 0.5) * j, y: y + (p.yOff ?? 0) + (rand() - 0.5) * j, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
                age: 0, life: rr(rand, p.life ?? [0.5, 0.5]), size: rr(rand, p.size ?? [0.1, 0.1]), grow: p.grow ?? 0, g: p.gravity ?? 0,
                drag: p.drag ?? 0, color: colour(p.color ?? 'ink'), shape: p.shape ?? 'circle', a0: (p.alpha ?? [1, 0])[0], a1: (p.alpha ?? [1, 0])[1] });
    }
  }

  function update(dt) {
    for (let i = ps.length - 1; i >= 0; i--) {
      const p = ps[i]; p.age += dt;
      if (p.age >= p.life) { ps.splice(i, 1); continue; }
      const k = Math.max(0, 1 - p.drag * dt);
      p.vx *= k; p.vy = p.vy * k + p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt;
    }
  }

  function draw(ctx) {
    for (const p of ps) {
      const f = p.age / p.life, r = p.size + p.grow * p.age;
      ctx.globalAlpha = p.a0 + (p.a1 - p.a0) * f; ctx.fillStyle = ctx.strokeStyle = p.color;
      if (p.shape === 'streak') { ctx.lineWidth = 0.08; ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 0.06, p.y - p.vy * 0.06); ctx.stroke(); }
      else if (p.shape === 'ring') { ctx.lineWidth = 0.1; ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 7); ctx.stroke(); }
      else if (p.shape === 'drop') { ctx.beginPath(); ctx.ellipse(p.x, p.y, r * 0.6, r, 0, 0, 7); ctx.fill(); }
      else { ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 7); ctx.fill(); }
    }
    ctx.globalAlpha = 1;
  }

  return { emit, update, draw, clear: () => { ps.length = 0; }, get count() { return ps.length; } };
}
