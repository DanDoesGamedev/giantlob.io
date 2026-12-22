// Balance report: a bot plays the campaign at three skill levels. Run: npm run balance
import { play, typical, bestAngle, SKILLS, O, L } from '../tests/bot.mjs';

const med = a => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const seeds = [1, 2, 3, 4, 5];
for (const [name, skill] of Object.entries(SKILLS)) {
  const runs = seeds.map(s => play(skill, s, 100));
  const gaps = runs.map(r => { const days = [...new Set(r.buys.filter(b => !r.sea || b.day <= r.sea).map(b => b.day))]; return Math.max(...days.map((d, i) => d - (days[i - 1] || 0))); });
  console.log(`\n${name}: sea on day ${runs.map(r => r.sea ?? '-').join(', ')} | longest wait for a purchase before the sea: ${med(gaps)} days`);
  console.log('  landmarks:', L.map(l => `${l.id} ${med(runs.map(r => r.landmarkDay[l.id] ?? 999))}`).join(', '));
  console.log('  objects used:', O.map(o => `${o.id} ${runs.reduce((s, r) => s + (r.used[o.id] || 0), 0)}`).join(', '));
}
console.log('\nPrice vs value: typical throw on the day the typical bot buys it (must beat every cheaper object)');
for (const b of play(SKILLS.typical, 1, 100).buys.filter(b => b.mods)) {
  const i = O.findIndex(o => o.id === b.id), cheaper = O.slice(0, i).map(o => [typical(o, b.mods), o.id]).sort((x, y) => y[0] - x[0])[0], mine = typical(O[i], b.mods);
  console.log(`  day ${String(b.day).padStart(2)}  ${b.id.padEnd(9)} ${mine.toFixed(0).padStart(5)} m @${bestAngle(O[i], b.mods)}°  vs ${cheaper[1]} ${cheaper[0].toFixed(0)} m  ${mine > cheaper[0] ? 'ok' : 'WORSE'}`);
}
