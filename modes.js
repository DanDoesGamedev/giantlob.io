// Pure rules for the extra modes. No DOM, so they can be tested in Node.
import { rng } from './sim.js';

// ---------- Daily lob ----------
export const dateKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// Any text → a whole number seed (FNV-1a).
export function seedFrom(text) {
  let h = 2166136261;
  for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return h % 1000003;
}

// `count` different objects out of `objects`, in a seeded order.
export function pickObjects(seed, objects, count) {
  const rand = rng(seed * 31 + 3), left = objects.map(o => o.id);
  return Array.from({ length: count }, () => left.splice(Math.floor(rand() * left.length), 1)[0]);
}

export const dailyPlan = (key, objects, count) => { const seed = seedFrom(key); return { key, seed, objects: pickObjects(seed, objects, count) }; };

export const shareLine = (key, best, emojis) => `Giant Lob ${key} · ${Math.round(best)}m ${emojis.join('')}`;

// ---------- Hit the spot ----------
// Turn order for `rounds` rounds: each round, both players set a spot once and chase one once.
export const targetTurns = rounds => Array.from({ length: rounds }, () => [[0, 'set'], [1, 'chase'], [1, 'set'], [0, 'chase']]).flat();
export const missBy = (spot, dist) => Math.round(Math.abs(spot - dist) * 10) / 10;
// Lowest wins (`sign` 1) or highest wins (`sign` -1). Returns the player index, or -1 for a draw.
export const winnerOf = ([a, b], sign = 1) => (a === b ? -1 : (a - b) * sign < 0 ? 0 : 1);

// ---------- Versus ----------
export const versusTurns = throws => Array.from({ length: throws * 2 }, (_, i) => i % 2);
export const catchUp = (coins, share) => Math.floor(coins * share);

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
export const makeCode = (rand = Math.random) => Array.from({ length: 5 }, () => LETTERS[Math.floor(rand() * LETTERS.length)]).join('');
export const cleanCode = text => String(text || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5);

// Everything that arrives from the other browser goes through these two: only known ids and sane numbers get in.
export const cleanLook = (look, giants) => Object.fromEntries(Object.entries(giants).map(([part, rows]) => [part, (rows.find(r => r.id === look?.[part]) || rows[0]).id]));
export function cleanThrow(m, objects, upgrades, T) {
  const num = (v, lo, hi) => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : null);
  const t = { n: m.n, angle: num(m.angle, T.angle_min, T.angle_max), power: num(m.power, 0, 1), dist: num(m.dist, 0, 1e6), coins: num(m.coins, 0, 1e9),
    obj: objects.some(o => o.id === m.obj) ? m.obj : null,
    levels: Object.fromEntries(upgrades.map(u => [u.id, Math.round(num(m.levels?.[u.id], 0, u.costs.length) ?? 0)])) };
  return Number.isInteger(t.n) && Object.values(t).every(v => v !== null) ? t : null;
}
