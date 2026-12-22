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
