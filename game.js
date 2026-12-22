// Giant Lob: view, input, progression. Flight maths lives in sim.js; content in data/*.json.
import { simulate, meter, rollDay, modsFrom, placeSky, birdAt, waterFrom } from './sim.js';
import { dateKey, dailyPlan, shareLine, targetTurns, missBy, winnerOf, versusTurns, catchUp, makeCode, cleanCode, cleanLook, cleanThrow } from './modes.js';
import { createFx } from './fx.js';
import { createAudio } from './audio.js';
import { openRoom } from './net.js';
import { parseMap, goalsLeft, strike } from './siege.js';

const load = f => fetch(`data/${f}.json`).then(r => r.json());
const [T, OBJECTS, UPGRADES, LANDMARKS, SKY, WEATHER, FX, AUDIO, STORY, DAILY, TARGET, VERSUS, GIANTS, SIEGE, TUTORIAL] = await Promise.all(['tunables', 'objects', 'upgrades', 'landmarks', 'sky', 'weather', 'fx', 'audio', 'story', 'daily', 'target', 'versus', 'giants', 'levels', 'tutorial'].map(load));
const OBJ = Object.fromEntries(OBJECTS.map(o => [o.id, o]));

const canvas = document.getElementById('game');
let ctx = canvas.getContext('2d'); // swapped briefly to draw portraits
const $ = id => document.getElementById(id);
const hud = $('hud'), bar = $('bar'), hint = $('hint');

// ---------- Save (localStorage can throw or be missing: never crash) ----------
const SAVE_KEY = 'giantlob.v1';
const fresh = () => ({ coins: 0, best: 0, day: 1, levels: {}, unlocked: [OBJECTS[0].id], landmarks: [], won: false, selected: OBJECTS[0].id, last: null });
let save = fresh();
try { save = { ...save, ...JSON.parse(localStorage.getItem(SAVE_KEY) || '{}') }; } catch { /* storage blocked */ }
save.unlocked = save.unlocked.filter(id => OBJ[id]); if (!save.unlocked.length) save.unlocked = [OBJECTS[0].id];
if (!save.unlocked.includes(save.selected)) save.selected = save.unlocked[0];
// The player whose turn it is. In the campaign that is the save itself; other modes use their own.
let P = save;
const persist = () => { if (P !== save) return; try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch { /* storage blocked */ } };

// ---------- Settings: kept apart from the save, so a progress reset leaves them alone ----------
const SET_KEY = 'giantlob.settings';
let settings = { mute: false, sound: 1, music: 1, shake: true, taught: 0 }; // taught: tutorial steps already seen
try { settings = { ...settings, ...JSON.parse(localStorage.getItem(SET_KEY) || '{}') }; } catch { /* storage blocked */ }
const audio = createAudio(AUDIO, settings);
function setSetting(key, value) {
  settings[key] = value; audio.apply();
  try { localStorage.setItem(SET_KEY, JSON.stringify(settings)); } catch { /* storage blocked */ }
}
// The first tap or key unlocks sound (needed on phones).
for (const type of ['pointerdown', 'pointerup', 'keydown']) addEventListener(type, () => audio.unlock(), { capture: true });

// Silent while the page is in the background.
let wasPlaying = false;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { wasPlaying = audio.state.ctx === 'running'; audio.pause(); } else if (wasPlaying) audio.unlock();
});

const mods = () => modsFrom(UPGRADES, P.levels);
// ---------- Modes: how a throw is set up and what happens when it lands ----------
//   seed()   { seed, day } for weather and sky     hud()   chips shown top right
//   land()   called once when everything has stopped (usually ends in a result card)
//   shop     whether coins and the shop exist      sent(t) called when a throw leaves the hand
//   env()    fixed wind and sky instead of the seed's
//   hit(f)   change a flight before it plays         draw()  extra scenery      fit  furthest metre to keep in view
//   shopper() whose shop it is (default: P)         leave()  called on the way back to the title
const solo = {
  shop: true,
  seed: () => ({ seed: P.day, day: P.day }),
  hud() {
    const nl = nextLandmark();
    return `<span class="chip gold">Coins <b>${fmt(P.coins)}</b></span>
    <span class="chip">Best <b>${fmt(P.best)} m</b></span>
    <span class="chip">Day <b>${P.day}</b></span>
    ${weatherChip()}
    ${nl ? `<span class="chip">Next <b>${nl.name} ${fmt(nl.at)} m</b></span>` : ''}`;
  },
  land() { const rw = reward(flight.sim.distance); applyReward(rw); showResult(rw); },
};
let mode = solo;
// A player for modes without a campaign: fixed upgrades, chosen objects, nothing saved.
const guest = (o = {}) => ({ ...fresh(), landmarks: LANDMARKS.map(l => l.id), ...o });

let wind, env;
// Everything the day seed decides: weather, wind and what is in the sky.
function newDay() {
  if (mode.env) { ({ wind, env } = mode.env()); return; }
  const { seed, day } = mode.seed(), d = rollDay(seed, WEATHER, mods(), day);
  wind = d.wind;
  env = { ...placeSky(seed, SKY), water: waterFrom(LANDMARKS), weather: d.weather, gust: d.gust };
}

// ---------- State ----------
let state = 'title';          // title | aim | charge | flight | result | shop | wait (online: the other giant's go)
let angle = T.angle_default;
let chargeStart = 0, power = 0;
let press = null;             // {x, y} screen px where the drag began
let flight = null;            // {sim, obj, idx, reward}
let ffHeld = false;
let W = 0, H = 0, dpr = 1;
const cam = { x: 0, ppm: 1 };

function resize() {
  dpr = Math.min(devicePixelRatio || 1, 2);
  const r = canvas.getBoundingClientRect();
  W = canvas.width = Math.round(r.width * dpr);
  H = canvas.height = Math.round(r.height * dpr);
  cam.ppm = basePpm();
  if (state !== 'flight') cam.x = homeCamX();
}
addEventListener('resize', resize);

// Fit the giant by height, but never so close that the giant + power meter overflow a narrow (portrait) screen.
const basePpm = () => Math.min(mode.fit ? W / (mode.fit + T.view_home_left_m) : Infinity, (H * T.view_giant_frac) / T.giant_height, (W * T.view_home_frac) / T.view_home_left_m);
const groundY = () => H * T.view_ground_frac;
const homeCamX = () => -T.view_home_left_m;
const sx = wx => (wx - cam.x) * cam.ppm;
const sy = wy => groundY() - wy * cam.ppm;

// ---------- Input: one gesture for mouse and touch ----------
canvas.addEventListener('pointerdown', e => {
  if (state === 'flight') { ffHeld = true; return; }
  if (state !== 'aim') return;
  canvas.setPointerCapture(e.pointerId);
  press = { x: e.clientX, y: e.clientY };
  startCharge();
});
canvas.addEventListener('pointermove', e => {
  if (state !== 'charge' || !press) return;
  const dx = e.clientX - press.x, dy = press.y - e.clientY;
  if (Math.hypot(dx, dy) < 12) return;
  // Drag direction is throw direction. Dragging left or down clamps to the range.
  const a = dx <= 0 ? (dy > 0 ? T.angle_max : T.angle_min) : (Math.atan2(dy, dx) * 180) / Math.PI;
  angle = Math.round(Math.max(T.angle_min, Math.min(T.angle_max, a)));
});
canvas.addEventListener('pointerup', () => { ffHeld = false; if (state === 'charge') release(); });
canvas.addEventListener('pointercancel', () => { ffHeld = false; if (state === 'charge') { state = 'aim'; press = null; } });

// Keyboard: arrows aim, Space holds power.
addEventListener('keydown', e => {
  if (state === 'aim' || state === 'charge') {
    if (e.key === 'ArrowUp') angle = Math.min(T.angle_max, angle + 1);
    if (e.key === 'ArrowDown') angle = Math.max(T.angle_min, angle - 1);
  }
  if (e.code === 'Space' && !e.repeat) {
    if (state === 'aim') { e.preventDefault(); startCharge(); }
    else if (state === 'flight') { e.preventDefault(); ffHeld = true; }
  }
});
addEventListener('keyup', e => {
  if (e.code !== 'Space') return;
  ffHeld = false;
  if (state === 'charge') release();
});

function startCharge() { state = 'charge'; chargeStart = performance.now(); power = 0; ui(); }

function release() {
  press = null;
  throwNow();
  mode.sent?.({ angle, power, obj: P.selected, levels: P.levels, dist: flight.dist, coins: P.coins });
}

// Throw what P is holding with the current angle and power. `dist` overrides the result (online: the thrower's browser decides).
function throwNow(dist) {
  const obj = OBJ[P.selected];
  const sim = simulate({ angle, power, wind }, obj, T, mods(), OBJ, env);
  // Frames to play: the thrown object, plus anything it releases on the way.
  const frames = Math.max(sim.path.length, ...sim.pieces.map(p => p.from + p.path.length));
  // Everything that happens on the way, in playback order.
  const events = [{ obj, f: sim, from: 0 }, ...sim.pieces.map(p => ({ obj: p.obj, f: p, from: p.from }))]
    .flatMap(q => q.f.events.map(e => ({ ...e, i: e.i + q.from, obj: q.obj }))).sort((a, b) => a.i - b.i);
  flight = { sim, obj, idx: 0, frames, events, next: 0, done: 0, dist: dist ?? sim.distance };
  mode.hit?.(flight);
  swing = { from: armAngle(), t: 0 };
  const a = (angle * Math.PI) / 180;
  audio.play('throw');
  // Voices last from the throw until the first landing.
  const flySound = (o, f, p) => (o.sounds?.fly ? audio.play(o.sounds.fly, { dur: (f.path.length * T.dt) / T.playback_speed, pitch: p }) : null);
  flight.voices = [{ obj, stop: flySound(obj, sim, 1) }];
  flight.flySound = flySound;
  puff('whoosh', 0, T.release_height, 1, { dir: { x: Math.cos(a), y: -Math.sin(a) } });
  lastArc = sim.path.filter((_, i) => i % 12 === 0);
  state = 'flight';
  ui();
}

// ---------- Progression ----------
function reward(dist) {
  const passed = LANDMARKS.filter(l => dist >= l.at && !P.landmarks.includes(l.id));
  const coins = Math.floor(dist * T.coin_per_m);
  const bonus = passed.reduce((s, l) => s + l.bonus, 0);
  return { dist, coins, bonus, passed, record: dist > P.best, won: passed.some(l => l.goal) };
}

function applyReward(r) {
  P.coins += r.coins + r.bonus;
  P.landmarks.push(...r.passed.map(l => l.id));
  if (r.record) P.best = r.dist;
  if (r.won) P.won = true;
  P.last = r.dist;
  P.day += 1;
  persist();
}

// Who is shopping: online that can be the giant who is waiting.
const shopper = () => mode.shopper?.() ?? P;

function buyUpgrade(id) {
  const u = UPGRADES.find(x => x.id === id), B = shopper(), lv = B.levels[id] || 0, cost = u.costs[lv];
  if (cost === undefined || B.coins < cost) return;
  audio.play('buy'); B.coins -= cost; B.levels[id] = lv + 1;
  if (u.stat === 'wind_bias' && B === P) newDay();
  persist(); renderShop();
}

function unlock(id) {
  const o = OBJ[id], B = shopper();
  if (B.unlocked.includes(id) || B.coins < o.cost) return;
  audio.play('buy'); B.coins -= o.cost; B.unlocked.push(id); B.selected = id;
  persist(); renderShop();
}

// ---------- DOM UI ----------
const fmt = n => Math.round(n).toLocaleString('en-GB');
const nextLandmark = () => LANDMARKS.find(l => !P.landmarks.includes(l.id));

// ---------- Tutorial: tips over the first campaign throws. Steps are data/tutorial.json, shown in order ----------
let tipOn = false; // the current step is on screen
function coach() {
  const step = TUTORIAL[settings.taught];
  if (tipOn && (!step || state !== step.when)) { // it was on screen and the game moved on: done
    tipOn = false; setSetting('taught', settings.taught + 1); return coach();
  }
  tipOn = !!step && mode === solo && state === step.when;
  $('coach').classList.toggle('show', tipOn);
  $('coach').classList.toggle('low', state === 'result');
  if (tipOn) $('coachText').textContent = step.text;
}
function teach(from) { setSetting('taught', from); tipOn = false; }
$('coachSkip').addEventListener('click', () => { teach(TUTORIAL.length); coach(); ui(); });
// Someone who has already played does not need it.
if (save.day > 1 && !settings.taught) settings.taught = TUTORIAL.length;

// How far the leading piece has got, live. Gold once it beats the best.
let shownText = '';
function flightText() { return `${fmt(flight.now || 0)} m · hold to fast-forward`; }
function tickDistance(x) {
  flight.now = Math.max(flight.now || 0, x);
  const text = flightText(); if (text === shownText) return;
  shownText = text; hint.textContent = text;
  hint.classList.toggle('best', P.best > 0 && flight.now > P.best && mode !== siege && mode !== target);
}

function weatherChip() {
  const arrow = wind > 0.05 ? '→' : wind < -0.05 ? '←' : '·';
  return `<span class="chip">${env.weather.name} <b>${arrow} ${Math.abs(wind).toFixed(1)}${env.gust ? ` ±${env.gust.amp}` : ''}</b></span>`;
}

function ui() {
  audio.music(state === 'flight' ? 'epic' : 'calm');
  hud.innerHTML = `${mode.hud()}
    <button class="chip" id="mute" aria-label="${settings.mute ? 'Sound off' : 'Sound on'}">${settings.mute ? '🔇' : '🔊'}</button>`;

  const aiming = state === 'aim' || state === 'charge';
  bar.style.display = state === 'aim' ? 'flex' : 'none';
  if (state === 'aim') {
    bar.innerHTML = P.unlocked.map(id => `<button data-obj="${id}" class="${id === P.selected ? 'on' : ''}">${OBJ[id].name}</button>`).join('')
      + (mode.shop ? `<button class="shop" data-shop>Shop</button>` : '');
  }
  hint.classList.toggle('far', state === 'flight'); if (state !== 'flight') hint.classList.remove('best');
  hint.style.display = aiming || state === 'flight' || state === 'wait' ? 'block' : 'none';
  hint.textContent = state === 'wait' ? 'The other giant is lining up a throw…' : state === 'flight' ? flightText()
    : `${env.weather.hint ? `${env.weather.name}! ${env.weather.hint} ` : ''}${OBJ[P.selected].hint} Drag to aim · hold for power · let go`;

  coach();
  if (tipOn && aiming) hint.style.display = 'none';
  $('title').classList.toggle('show', state === 'title');
  $('result').classList.toggle('show', state === 'result');
  const dock = !!mode.docked?.();
  $('shop').classList.toggle('show', state === 'shop' || dock);
  $('shop').classList.toggle('dock', dock);
}

hud.addEventListener('click', e => { if (e.target.closest('#mute')) { setSetting('mute', !settings.mute); ui(); } });
bar.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.obj) { P.selected = b.dataset.obj; audio.play('click'); persist(); ui(); }
  if ('shop' in b.dataset) openShop();
});
$('play').addEventListener('click', () => startMode(solo, save));
$('daily').addEventListener('click', () => startMode(daily));
$('target').addEventListener('click', () => startMode(target));
$('versus').addEventListener('click', () => startMode(versus));
$('siege').addEventListener('click', () => startMode(siege));

function startMode(m, player) {
  mode = m; lastArc = null; flight = null;
  if (player) P = player;
  if (m.start?.() !== false) toAim(); // false: the mode shows its own card first
}
const matchSeed = () => Math.floor(Math.random() * 1e6);
// Cut off anything still screaming.
const hush = () => flight?.voices.forEach(v => { v.stop?.(); v.stop = null; });
function toTitle() { hush(); mode.leave?.(); mode = solo; P = save; flight = null; lastArc = null; press = null; state = 'title'; newDay(); resetCam(); ui(); }

// Fill the result card. `actions`: [label, handler, class?] per button.
function showCard(html, actions) {
  $('resultCard').innerHTML = `${html}<div class="actions">${actions.map(([label, , cls], i) => `<button data-i="${i}" class="${cls || ''}">${label}</button>`).join('')}</div>`;
  $('resultCard').querySelectorAll('[data-i]').forEach(b => { b.onclick = () => actions[b.dataset.i][1](b); });
  state = 'result'; ui();
}
const throwLine = () => `<p>${flight.obj.name} · ${Math.round(flight.sim.maxY)} m high · ${flight.sim.bounces} bounce${flight.sim.bounces === 1 ? '' : 's'}</p>
    ${flightNotes(flight.sim)}
    ${flight.sim.lead >= 0 ? `<p>A <b>${flight.sim.pieces[flight.sim.lead].obj.name.toLowerCase()}</b> got furthest</p>` : ''}`;

// ---------- Daily lob: the same throws for everyone on the same date ----------
const DAILY_KEY = 'giantlob.daily';
let dailyBest = { key: '', best: 0 };
try { dailyBest = { ...dailyBest, ...JSON.parse(localStorage.getItem(DAILY_KEY) || '{}') }; } catch { /* storage blocked */ }
const bestToday = () => (dailyBest.key === dateKey() ? dailyBest.best : 0);

const daily = {
  start() {
    this.plan = dailyPlan(dateKey(), OBJECTS, DAILY.throws); this.i = 0; this.dists = [];
    P = guest({ levels: DAILY.levels });
    this.next();
  },
  next() { const id = this.plan.objects[this.i]; P.unlocked = [id]; P.selected = id; },
  seed() { return { seed: this.plan.seed + this.i, day: Infinity }; },
  hud() {
    return `<span class="chip gold">Daily <b>${this.plan.key}</b></span><span class="chip">Throw <b>${Math.min(this.i + 1, DAILY.throws)}/${DAILY.throws}</b></span>
      <span class="chip">Best <b>${fmt(Math.max(0, ...this.dists))} m</b></span>${weatherChip()}`;
  },
  land() {
    const d = flight.sim.distance; this.dists.push(d); P.last = d; P.best = Math.max(P.best, d); this.i++;
    audio.play(d >= P.best ? 'record' : 'coin');
    const head = `<h2>${this.i < DAILY.throws ? `Throw ${this.i} of ${DAILY.throws}` : `Daily lob ${this.plan.key}`}</h2>`;
    if (this.i < DAILY.throws) {
      const next = OBJ[this.plan.objects[this.i]];
      showCard(`${head}<div class="big">${d.toFixed(1)} m</div>${throwLine()}<p>Next up: ${next.emoji} <b>${next.name}</b></p>`, [['Next throw', () => { this.next(); toAim(); }]]);
      return;
    }
    const best = Math.max(...this.dists), record = best > bestToday();
    if (record) { dailyBest = { key: this.plan.key, best }; try { localStorage.setItem(DAILY_KEY, JSON.stringify(dailyBest)); } catch { /* storage blocked */ } }
    const line = shareLine(this.plan.key, best, this.plan.objects.map(id => OBJ[id].emoji));
    showCard(`${head}<div class="big">${fmt(best)} m</div>
      ${this.dists.map((x, i) => `<p>${OBJ[this.plan.objects[i]].emoji} ${OBJ[this.plan.objects[i]].name} <b>${x.toFixed(1)} m</b></p>`).join('')}
      <p>${record ? 'Your best today!' : `Your best today: <b>${fmt(bestToday())} m</b>`} New throws tomorrow.</p><p class="share">${line}</p>`,
    [['Share', b => share(line, b), 'gold'], ['Try again', () => startMode(daily)], ['Title', toTitle]]);
  },
};

// ---------- Hit the spot: one giant throws, the other aims for where it landed ----------
const NAMES = ['Player 1', 'Player 2'];
const target = {
  start() {
    this.turns = targetTurns(TARGET.rounds); this.i = 0; this.miss = [0, 0]; this.spot = null; this.setWith = null; this.base = matchSeed();
    this.players = [0, 1].map(() => guest({ levels: TARGET.levels, unlocked: OBJECTS.map(o => o.id) }));
    this.intro(); return false;
  },
  get who() { return this.turns[Math.min(this.i, this.turns.length - 1)][0]; },
  get role() { return this.turns[Math.min(this.i, this.turns.length - 1)][1]; },
  // Both throws at one spot share the same weather and sky.
  seed() { return { seed: this.base + (this.i >> 1), day: Infinity }; },
  hud() {
    return `<span class="chip gold"><b>${NAMES[this.who]}</b></span>${this.spot !== null ? `<span class="chip">Aim for <b>${this.spot.toFixed(1)} m</b></span>` : '<span class="chip"><b>Set the spot</b></span>'}
      <span class="chip">Missed by <b>${fmt(this.miss[0])} · ${fmt(this.miss[1])} m</b></span>${weatherChip()}`;
  },
  intro() {
    P = this.players[this.who]; P.last = null; P.best = 0;
    P.unlocked = OBJECTS.map(o => o.id).filter(id => this.role === 'set' || id !== this.setWith);
    if (!P.unlocked.includes(P.selected)) P.selected = P.unlocked[0];
    flight = null; lastArc = null; newDay(); resetCam();
    const text = this.role === 'set' ? '<p>Throw anything, anywhere. Make it awkward.</p>'
      : `<p>Land as close as you can to <b class="gold">${this.spot.toFixed(1)} m</b>. You can use anything except the <b>${OBJ[this.setWith].name.toLowerCase()}</b>.</p>`;
    showCard(`<h2>${NAMES[this.who]}: ${this.role === 'set' ? 'set the spot' : 'hit the spot'}</h2>${text}${this.i === 0 ? '<p>Two players, one device. Take turns; the smallest total miss wins.</p>' : ''}`, [['Ready', toAim, 'gold']]);
  },
  land() {
    const d = flight.sim.distance, me = this.who, chase = this.role === 'chase';
    let html;
    if (chase) {
      const m = missBy(this.spot, d); this.miss[me] = Math.round((this.miss[me] + m) * 10) / 10;
      audio.play(m <= 10 ? 'record' : 'coin');
      html = `<h2>${m <= 2 ? 'Bullseye!' : m <= 15 ? 'So close!' : 'Missed'}</h2><div class="big">${m.toFixed(1)} m off</div><p>Spot ${this.spot.toFixed(1)} m · landed ${d.toFixed(1)} m</p>${throwLine()}`;
      this.spot = null;
    } else {
      audio.play('coin'); this.spot = d; this.setWith = flight.obj.id;
      html = `<h2>The spot is set</h2><div class="big">${d.toFixed(1)} m</div>${throwLine()}`;
    }
    this.i++;
    const score = `<p>Total miss: ${NAMES[0]} <b>${this.miss[0].toFixed(1)} m</b> · ${NAMES[1]} <b>${this.miss[1].toFixed(1)} m</b></p>`;
    if (this.i < this.turns.length) { showCard(html + score, [[this.who === me ? 'Now set a spot' : `Pass to ${NAMES[this.who]}`, () => this.intro()]]); return; }
    const w = winnerOf(this.miss);
    showCard(`${html}${score}<h2>${w < 0 ? "It's a draw!" : `${NAMES[w]} wins!`}</h2>`, [['Rematch', () => startMode(target), 'gold'], ['Title', toTitle]]);
  },
};

// ---------- Versus: two giants, each with their own coins and upgrades. One device, or online ----------
const LOOKS_KEY = 'giantlob.looks';
let looks = [{}, { skin: 'moss', hat: 'horns' }];
try { looks = JSON.parse(localStorage.getItem(LOOKS_KEY) || 'null') || looks; } catch { /* storage blocked */ }
looks = [0, 1].map(i => cleanLook(looks[i], GIANTS));
const HOME = 'https://dandoesgamedev.github.io/giantlob.io/';
const PROTOCOL = 1; // raise when messages or rules change, so old and new pages do not play each other
const wide = matchMedia('(min-width: 800px)');

const versus = {
  shop: true, base: 0, i: 0, players: [], turns: [0],
  net: null, me: -1, queue: [],   // online only: the room, which player this browser is, throws not shown yet
  // --- Lobby ---
  start() { this.stop(); this.menu(); return false; },
  stop() { this.net?.close(); this.net = null; this.me = -1; this.queue = []; this.players = []; this.i = 0; this.turns = [0]; this.dockOpen = false; },
  leave() { this.stop(); },
  menu(error = '') {
    this.stop(); P = save;
    showCard(`<h2>Versus</h2>${error ? `<p class="error">${error}</p>` : ''}
      <p>Two giants, <b>${VERSUS.throws} throws each</b>. Best single throw wins.</p>
      <p>Each giant has their own coins and shop. You also get <b>half of what the other giant earns</b>.</p>`,
    [['Same device', () => this.localLobby(), 'gold'], ['Create online room', () => this.host()], ['Join a room', () => this.join()]]);
  },
  // One picker: a portrait and a button per part. `on` false shows the portrait only.
  picker(i, name, on = true) {
    return `<div class="pick" data-pick="${i}"><b>${name}</b><canvas width="220" height="260"></canvas>${on ? Object.keys(GIANTS).map(part => `<button data-part="${part}"></button>`).join('') : ''}</div>`;
  },
  bindPickers(changed = () => {}) {
    for (const el of $('resultCard').querySelectorAll('[data-pick]')) {
      const i = +el.dataset.pick, paint = () => {
        portrait(el.querySelector('canvas'), looks[i]);
        el.querySelectorAll('button').forEach(b => { b.textContent = `${b.dataset.part[0].toUpperCase()}${b.dataset.part.slice(1)}: ${lookRow(looks[i], b.dataset.part).name}`; });
      };
      el.querySelectorAll('button').forEach(b => { b.onclick = () => {
        const rows = GIANTS[b.dataset.part], at = rows.findIndex(r => r.id === looks[i][b.dataset.part]);
        looks[i][b.dataset.part] = rows[(at + 1) % rows.length].id; audio.play('click'); paint(); changed();
        if (!this.net) try { localStorage.setItem(LOOKS_KEY, JSON.stringify(looks)); } catch { /* storage blocked */ }
      }; });
      paint();
    }
  },
  localLobby() {
    showCard(`<h2>Pick your giants</h2><div class="picks">${this.picker(0, NAMES[0])}${this.picker(1, NAMES[1])}</div><p>Looks only: every giant throws the same.</p>`,
      [['Start', () => this.begin(matchSeed()), 'gold'], ['Back', () => this.menu()]]);
    this.bindPickers();
  },
  // --- Online ---
  host() { this.open(makeCode(), true); },
  join(code = '') {
    showCard(`<h2>Join a room</h2><p>Type the five letters from the other giant.</p>
      <input id="code" maxlength="5" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="ABCDE" aria-label="Room code" value="${cleanCode(code)}">`,
    [['Join', () => { const c = cleanCode($('code').value); if (c.length === 5) this.open(c, false); else $('code').focus(); }, 'gold'], ['Back', () => this.menu()]]);
    $('code').onkeydown = e => { if (e.key === 'Enter') $('resultCard').querySelector('[data-i="0"]').click(); };
  },
  open(code, host) {
    this.stop(); this.code = code; this.me = host ? 0 : 1; this.ready = false; this.joined = false;
    if (!host) looks = [looks[1], looks[0]]; // your own giant keeps the look you picked
    const mine = f => (...a) => { if (this.net === room) f(...a); };
    const room = openRoom(code, host, {
      onReady: mine(() => { this.ready = true; this.onlineLobby(); }),
      onJoin: mine(() => room.send({ t: 'hello', v: PROTOCOL, look: looks[this.me] })),
      onMessage: mine(m => this.message(m)),
      onClose: mine(() => this.gone()),
      onError: mine(text => this.menu(text)),
    });
    this.net = room; this.onlineLobby();
  },
  onlineLobby() {
    const host = this.me === 0, rival = 1 - this.me;
    const wait = host ? (this.ready ? 'Waiting for the other giant…' : 'Making the room…') : this.joined ? 'Waiting for the host to start…' : 'Joining…';
    showCard(`<h2>Online room</h2><p>Code <b class="code">${this.code}</b></p>
      <div class="picks">${this.picker(this.me, 'You')}${this.joined ? this.picker(rival, 'Rival', false) : `<div class="pick"><b>Rival</b><p>${wait}</p></div>`}</div>
      ${this.joined && !host ? `<p>${wait}</p>` : ''}`,
    [...(host && this.joined ? [['Start', () => { const seed = matchSeed(); this.net.send({ t: 'start', seed }); this.begin(seed); }, 'gold']] : []),
      ...(host && this.ready && !this.joined ? [['Copy invite link', b => share('Throw things further than me in Giant Lob!', b, `${HOME}?room=${this.code}`), 'gold']] : []), ['Leave', toTitle]]);
    this.bindPickers(() => this.net.send({ t: 'look', look: looks[this.me] }));
  },
  message(m) {
    const rival = 1 - this.me;
    if (m.t === 'hello') {
      if (m.v !== PROTOCOL) { this.menu('You two have different versions of the game. Refresh both pages.'); return; }
      this.joined = true; looks[rival] = cleanLook(m.look, GIANTS); this.onlineLobby();
    } else if (m.t === 'look' && this.joined && !this.players.length) { looks[rival] = cleanLook(m.look, GIANTS); this.onlineLobby(); }
    else if (m.t === 'start' && this.me === 1 && Number.isInteger(m.seed) && (!this.players.length || this.over)) this.begin(m.seed);
    else if (m.t === 'throw' && this.players.length) { const t = cleanThrow(m, OBJECTS, UPGRADES, T); if (t) { this.queue.push(t); this.pump(); } }
  },
  gone() {
    if (this.players.length && !this.over) { this.stop(); flight = null; resetCam(); showCard('<h2>The other giant left</h2><p>The match is over.</p>', [['Versus menu', () => this.menu(), 'gold'], ['Title', toTitle]]); }
    else if (this.over) { this.net = null; $('rematch')?.replaceChildren('The other giant left.'); $('resultCard').querySelector('[data-i="0"].gold')?.remove(); }
    else this.menu('The other giant left.');
  },
  sent(t) { this.net?.send({ t: 'throw', n: this.i, ...t }); },
  // Show the rival's next throw, once we are done looking at the last one.
  pump() {
    if (state !== 'wait') return;
    const t = this.queue.shift(); if (!t) return;
    if (t.n !== this.i) { this.pump(); return; } // not this turn: ignore
    Object.assign(P, { selected: t.obj, levels: t.levels, coins: t.coins });
    newDay(); angle = Math.round(t.angle); power = t.power;
    if (!wide.matches) this.dockOpen = false;
    throwNow(t.dist);
  },
  // --- Match ---
  get who() { return this.turns[Math.min(this.i, this.turns.length - 1)]; },
  get online() { return this.me >= 0; },
  name(i) { return this.online ? (i === this.me ? 'You' : 'Rival') : NAMES[i]; },
  // Both throws in a round share the same weather and sky.
  seed() { return { seed: this.base + (this.i >> 1), day: Infinity }; },
  shopper() { return this.online && this.players.length ? this.players[this.me] : P; },
  docked() { return this.online && this.players.length > 0 && P !== this.players[this.me] && (state === 'wait' || state === 'flight') && this.dockOpen; },
  begin(seed) {
    this.base = seed; this.i = 0; this.over = false; this.queue = []; this.turns = versusTurns(VERSUS.throws);
    this.players = [0, 1].map(i => ({ ...fresh(), coins: VERSUS.start_coins, look: { ...looks[i] } }));
    this.turn();
  },
  turn() {
    P = this.players[this.who]; flight = null; lastArc = null; resetCam(); newDay();
    const n = (this.i >> 1) + 1;
    if (this.online && this.who !== this.me) { state = 'wait'; this.dockOpen = true; renderShop(); this.pump(); return; }
    if (this.online) { toAim(); return; }
    showCard(`<h2>${this.name(this.who)}</h2><p>Throw <b>${n} of ${VERSUS.throws}</b> · Coins <b class="gold">${fmt(P.coins)}</b></p>${this.i === 0 ? '<p>Buy something first, or just throw.</p>' : ''}`,
      [['Shop', openShop, 'gold'], ['Throw', toAim]]);
  },
  hud() {
    if (!this.players.length) return '';
    const n = Math.min(VERSUS.throws, (this.i >> 1) + 1), [a, b] = this.players;
    return `<span class="chip gold"><b>${this.online && this.who === this.me ? 'Your go' : this.online ? "Rival's go" : this.name(this.who)}</b></span><span class="chip">Throw <b>${n}/${VERSUS.throws}</b></span>
      <span class="chip gold">Coins <b>${fmt(this.shopper().coins)}</b></span><span class="chip">Best <b>${fmt(a.best)} · ${fmt(b.best)} m</b></span>${weatherChip()}`;
  },
  land() {
    const me = this.who, other = 1 - me, r = reward(flight.dist), gift = catchUp(r.coins + r.bonus, VERSUS.catch_up);
    applyReward(r); this.players[other].coins += gift;
    audio.play(r.record ? 'record' : 'coin');
    this.i++; this.dockOpen = false;
    const best = this.players.map(p => p.best), n = ((this.i - 1) >> 1) + 1;
    const html = `<h2>${this.name(me)}: throw ${n} of ${VERSUS.throws}</h2><div class="big">${r.dist.toFixed(1)} m</div>${throwLine()}
      <p>Coins <span class="gold">+${fmt(r.coins + r.bonus)}</span>${r.passed.length ? ` (past ${r.passed.map(l => l.name.toLowerCase()).join(', ')})` : ''}</p>
      <p>Catch-up: <b>${this.name(other)}</b> get${this.online && other === this.me ? '' : 's'} <span class="gold">+${fmt(gift)}</span></p>
      <table class="score">${[0, 1].map(i => `<tr class="${best[i] >= best[1 - i] ? 'lead' : ''}"><td>${this.name(i)}</td><td>${fmt(best[i])} m</td></tr>`).join('')}</table>`;
    if (this.i < this.turns.length) {
      const label = !this.online ? `Pass to ${this.name(this.who)}` : this.who === this.me ? 'Your go' : 'Continue';
      showCard(html, [[label, () => this.turn(), 'gold']]); return;
    }
    this.over = true;
    const w = winnerOf(best, -1), text = w < 0 ? "It's a draw!" : this.online && w === this.me ? 'You win!' : `${this.name(w)} wins!`;
    const again = () => { const seed = matchSeed(); this.net?.send({ t: 'start', seed }); this.begin(seed); };
    showCard(`${html}<h2>${text}</h2>${this.me === 1 ? '<p id="rematch">The host can start a rematch.</p>' : '<p id="rematch"></p>'}`,
      [...(this.me === 1 ? [] : [['Rematch', again, 'gold']]), ['Title', toTitle]]);
  },
};
// ---------- Siege: a fixed set of objects against a structure. Rules in siege.js, levels in data/levels.json ----------
const SIEGE_KEY = 'giantlob.siege';
let siegeStars = {};
try { siegeStars = JSON.parse(localStorage.getItem(SIEGE_KEY) || '{}') || {}; } catch { /* storage blocked */ }
const stars = n => '★'.repeat(n) + '☆'.repeat(3 - n);

const siege = {
  level: null, blocks: [], shown: [], fit: 0,
  start() { this.menu(); return false; },
  leave() { this.level = null; this.fit = 0; this.blocks = this.shown = []; },
  menu() {
    this.leave(); P = guest({ levels: SIEGE.levels }); newDay(); resetCam();
    const rows = SIEGE.list.map((l, i) => {
      const open = i === 0 || siegeStars[SIEGE.list[i - 1].id], n = siegeStars[l.id] || 0;
      return `<button data-level="${i}" ${open ? '' : 'disabled'}>${i + 1}. ${l.name}<small>${open ? stars(n) : 'Locked'}</small></button>`;
    }).join('');
    showCard(`<h2>Siege</h2><p>Break every <b class="gold">banner</b>. Each object can be thrown once.</p><div class="levels">${rows}</div>`, [['Title', toTitle]]);
    $('resultCard').querySelectorAll('[data-level]').forEach(b => { b.onclick = () => this.play(+b.dataset.level); });
  },
  play(n) {
    const l = SIEGE.list[n]; this.n = n; this.level = l; this.fit = l.at + l.map[0].length * SIEGE.cell + 8;
    this.blocks = parseMap(l.map, SIEGE.kinds); this.shown = this.blocks.map(b => ({ ...b, dy: b.y, max: b.hp }));
    P = guest({ levels: SIEGE.levels, unlocked: [...l.objects], selected: l.objects[0] });
    flight = null; lastArc = null; toAim();
  },
  env() { return { wind: this.level?.wind || 0, env: { clouds: [], birds: [], water: [], weather: WEATHER[0], gust: null } }; },
  seed: () => ({ seed: 1, day: 1 }),
  hud() {
    if (!this.level) return '';
    return `<span class="chip gold"><b>${this.level.name}</b></span><span class="chip">Banners <b>${goalsLeft(this.shown)}</b></span><span class="chip">Throws <b>${P.unlocked.length}</b></span>${weatherChip()}`;
  },
  // Work out what the flight breaks, cut it short where it was stopped, and queue the events to play.
  hit(f) {
    const s = strike(this.blocks, f.sim, f.obj, this.level, SIEGE); this.blocks = s.after;
    for (const { flight: q, i } of s.stops) { // it drops to the ground from where it was stopped
      const from = q.from || 0, cut = i - from, [x, y, rot] = q.path[cut];
      q.path = q.path.slice(0, cut + 1); q.events = [];
      f.events = f.events.filter(e => e.i <= i || (q === f.sim ? !(e.obj === f.obj) : !(e.obj === q.obj)));
      if (q === f.sim && f.sim.pieces.some(p => p.from > i)) f.sim.pieces = [];
      q.end = q.end === 'explode' || q.end === 'splat' ? q.end : 'stop';
      if (q.end === 'explode') q.path.push([x, y, rot]);
      else for (let t = T.dt, h = y; h > 0; t += T.dt) { h = Math.max(0, y - 0.5 * T.gravity * t * t); q.path.push([x - Math.min(2, t * 2), h, rot]); }
    }
    f.events.push(...s.events.map(e => ({ ...e, v: T.fx_full_speed * 0.6 })));
    if (s.last >= 0) f.events.push({ i: s.last + 8, type: 'collapse', broken: s.broken, x: this.level.at, y: 0, v: 0, obj: f.obj });
    f.events.sort((a, b) => a.i - b.i);
    f.sim.lead = -1;
    f.frames = Math.max(s.last + 150, f.sim.path.length, ...f.sim.pieces.map(p => p.from + p.path.length));
  },
  // Play one siege event on the blocks you can see.
  show(e) {
    if (e.type === 'collapse') {
      const now = new Map(this.blocks.map(b => [b.id, b]));
      for (const b of this.shown) { const n = now.get(b.id); if (n) { b.y = n.y; b.hp = n.hp; } }
      for (const b of this.shown) if (e.broken.includes(b.id)) { const x = this.level.at + (b.x + 0.5) * SIEGE.cell; puff('rubble', x, b.dy * SIEGE.cell, 3); puff('puff', x, 0, 2); }
      if (!e.broken.length && !this.shown.some(b => Math.abs(b.dy - b.y) > 0.1)) return;
      this.shown = this.shown.filter(b => !e.broken.includes(b.id)); ui();
      return;
    }
    const b = this.shown.find(b => b.id === e.id); if (!b) return;
    if (e.type === 'smash') { this.shown = this.shown.filter(q => q !== b); if (b.goal) ui(); } else b.hp = Math.max(1, b.hp - 1);
  },
  draw(dt) {
    if (!this.level) return;
    const c = SIEGE.cell;
    for (const b of this.shown) {
      b.dy = b.dy > b.y ? Math.max(b.y, b.dy - dt * 9) : b.y;
      const x = this.level.at + b.x * c, y = b.dy * c, k = SIEGE.kinds[b.kind];
      if (b.goal) {
        rect(x + 0.4, y, c - 0.8, 1.2, '#7a5a1a'); rect(x + c / 2 - 0.2, y, 0.4, c, '#e5e7eb');
        const w = Math.sin(performance.now() / 260 + b.x) * 0.3; poly([[x + c / 2 + 0.2, y + c], [x + c + 0.6, y + c - 1 + w], [x + c / 2 + 0.2, y + c - 2.4]], k.color); continue;
      }
      rect(x, y, c, c, '#10162a'); rect(x + 0.15, y + 0.15, c - 0.3, c - 0.3, k.color); rect(x + 0.15, y + c - 0.8, c - 0.3, 0.6, '#ffffff22');
      if (b.kind === 'b') for (const h of [1.6, 3.3]) rect(x + 0.15, y + h, c - 0.3, 0.2, '#00000033');
      if (b.kind === 'w') for (const h of [1.4, 2.9]) rect(x + h, y + 0.15, 0.2, c - 0.3, '#00000033');
      if (b.hp < b.max) { ctx.strokeStyle = '#10162a'; ctx.lineWidth = Math.max(1.5 * dpr, 0.3 * cam.ppm); ctx.beginPath(); [[0.2, 0.9], [0.45, 0.6], [0.35, 0.4], [0.7, 0.1]].forEach(([u, v], i) => ctx[i ? 'lineTo' : 'moveTo'](sx(x + u * c), sy(y + v * c))); ctx.stroke(); }
    }
  },
  land() {
    const l = this.level, left = goalsLeft(this.blocks);
    P.unlocked = P.unlocked.filter(id => id !== P.selected);
    if (left && P.unlocked.length) { P.selected = P.unlocked[0]; toAim(); return; }
    if (left) {
      audio.play('coin');
      showCard(`<h2>Still standing</h2><p>${left} banner${left > 1 ? 's' : ''} left, and nothing left to throw.</p>`, [['Try again', () => this.play(this.n), 'gold'], ['Levels', () => this.menu()]]); return;
    }
    const used = l.objects.length - P.unlocked.length, n = Math.max(1, 4 - used), more = this.n + 1 < SIEGE.list.length;
    if (n > (siegeStars[l.id] || 0)) { siegeStars[l.id] = n; try { localStorage.setItem(SIEGE_KEY, JSON.stringify(siegeStars)); } catch { /* storage blocked */ } }
    audio.play('record');
    showCard(`<h2>${l.name}: rubble!</h2><div class="big gold">${stars(n)}</div><p>${used === 1 ? 'In one throw!' : `${used} throws. Fewer throws, more stars.`}</p>`,
      [...(more ? [['Next level', () => this.play(this.n + 1), 'gold']] : []), ['Again', () => this.play(this.n)], ['Levels', () => this.menu()]]);
  },
};
// An invite link opens the join card with the code filled in.
const invited = cleanCode(new URLSearchParams(location.search).get('room'));

async function share(text, button, url = HOME) {
  try {
    if (navigator.share && matchMedia('(pointer: coarse)').matches) { await navigator.share({ text: `${text}\n${url}` }); return; }
    await navigator.clipboard.writeText(`${text}\n${url}`); button.textContent = 'Copied!';
  } catch (e) { if (e.name !== 'AbortError') button.textContent = 'Copy the line above'; }
}

// ---------- Story: the Council of Giants. All text is in data/story.json ----------
const ELDERS = Object.fromEntries(STORY.council.map(c => [c.id, c]));
const face = c => `<svg class="face" viewBox="0 0 40 44" aria-hidden="true">
  ${c.hat ? `<path d="M8 13 L20 0 L32 13 Z" fill="${c.hat}"/>` : ''}<circle cx="20" cy="23" r="14" fill="${c.skin}"/>
  ${c.beard ? `<path d="M7 26 Q20 34 33 26 L27 42 L20 38 L13 42 Z" fill="${c.beard}"/>` : ''}
  <circle cx="15" cy="21" r="3" fill="#fff"/><circle cx="25" cy="21" r="3" fill="#fff"/><circle cx="15.8" cy="22" r="1.4" fill="#1b2233"/><circle cx="24.2" cy="22" r="1.4" fill="#1b2233"/>
  <path d="M10 15 L18 18 M30 15 L22 18" stroke="#1b2233" stroke-width="2.4" stroke-linecap="round"/><path d="M15 31 Q20 28 25 31" stroke="#1b2233" stroke-width="2" fill="none"/></svg>`;
const quote = l => `<div class="quote">${face(ELDERS[l.who])}<p><b>${ELDERS[l.who].name}</b>${l.text}</p></div>`;
$('intro').innerHTML = STORY.intro.map(quote).join('');

// Show lines one at a time over whatever is on screen, then call done().
function tell(lines, done) {
  let i = 0;
  const step = () => {
    if (i >= lines.length) { $('story').classList.remove('show'); done?.(); return; }
    $('storyCard').innerHTML = `${quote(lines[i])}<div class="actions"><button id="storyNext">${i === lines.length - 1 ? 'Done' : 'Next'}</button></div>`;
    audio.play('throw', { vol: 0.5, pitch: 1.1 + (i % 3) * 0.15 });
    $('storyNext').onclick = () => { i++; step(); };
    $('storyNext').focus({ preventScroll: true });
  };
  $('story').classList.add('show');
  step();
}

// One line per thing met on the way, from the flight's events.
const NOTES = { cloud: n => `Rode ${n} cloud${n > 1 ? 's' : ''}`, bird: n => `Hit ${n} bird${n > 1 ? 's' : ''}`, splash: () => 'Splash!' };
const flightNotes = sim => {
  const notes = Object.entries(NOTES).map(([type, text]) => { const n = sim.events.filter(e => e.type === type).length; return n ? text(n) : ''; }).filter(Boolean);
  return notes.length ? `<p>${notes.join(' · ')}</p>` : '';
};

function showResult(r) {
  audio.play(r.record ? 'record' : 'coin');
  const lines = r.passed.map(l => `<p>Passed <b>${l.name}</b> <span class="gold">+${fmt(l.bonus)}</span></p>`).join('');
  showCard(`<h2>${r.won ? 'You reached the sea!' : r.record ? 'New record!' : `Day ${P.day - 1}`}</h2>
    <div class="big">${r.dist.toFixed(1)} m</div>
    ${throwLine()}
    <p>Distance <span class="gold">+${fmt(r.coins)}</span></p>
    ${lines}
    ${r.passed.length ? quote(STORY.landmarks[r.passed.at(-1).id]) : ''}`,
  [['Shop', openShop, 'gold'], ['Throw again', toAim]]);
  if (r.won) tell(STORY.ending);
}

// Back to the giant for the next throw. The sky changes here, not under the result card.
function toAim() { state = 'aim'; resetArmed = false; newDay(); resetCam(); ui(); }

function openShop() { state = 'shop'; renderShop(); ui(); }

let resetArmed = false;
function renderShop() {
  const B = shopper(), docked = !!mode.docked?.();
  const up = UPGRADES.map(u => {
    const lv = B.levels[u.id] || 0, cost = u.costs[lv], max = cost === undefined;
    return `<div class="row"><div><b>${u.name}</b> <small>${u.desc} Level ${lv}/${u.costs.length}</small></div>
      <button data-up="${u.id}" ${max || B.coins < cost ? 'disabled' : ''}>${max ? 'Max' : `Buy ${fmt(cost)}`}</button></div>`;
  }).join('');
  const obs = OBJECTS.filter(o => o.cost > 0).map(o => {
    const own = B.unlocked.includes(o.id);
    return `<div class="row"><div><b>${o.name}</b> <small>${o.hint}</small></div>
      <button data-unlock="${o.id}" ${own || B.coins < o.cost ? 'disabled' : ''}>${own ? 'Owned' : `Buy ${fmt(o.cost)}`}</button></div>`;
  }).join('');
  $('shopCard').innerHTML = `
    <h2>Shop</h2><p>Coins <b class="gold">${fmt(B.coins)}</b></p>
    <h3>Upgrades</h3>${up}<h3>Things to throw</h3>${obs}
    ${docked ? '' : '<div class="actions"><button id="shopDone">Throw</button></div>'}
    ${mode === solo ? `<div class="actions"><button class="reset" id="reset">${resetArmed ? 'Tap again to wipe everything' : 'Reset progress'}</button></div>` : ''}`;
  if (!docked) $('shopDone').onclick = toAim;
  if (mode === solo) $('reset').onclick = () => {
    if (!resetArmed) { resetArmed = true; renderShop(); return; }
    resetArmed = false; save = P = fresh(); newDay(); persist(); renderShop(); ui();
  };
  ui();
}
$('shopCard').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.up) buyUpgrade(b.dataset.up);
  if (b.dataset.unlock) unlock(b.dataset.unlock);
});

function resetCam() { swing = null; fx.clear(); cam.ppm = basePpm(); cam.x = homeCamX(); }

// ---------- Drawing helpers (world units: metres) ----------
function poly(pts, fill) {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(sx(x), sy(y)) : ctx.moveTo(sx(x), sy(y))));
  ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
}
const rect = (x, y, w, h, fill) => poly([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], fill);
const disc = (x, y, r, fill) => { ctx.beginPath(); ctx.arc(sx(x), sy(y), r * cam.ppm, 0, Math.PI * 2); ctx.fillStyle = fill; ctx.fill(); };
function label(text, wx, wy, color = '#e6ecff', size = 13) {
  ctx.font = `600 ${size * dpr}px system-ui`; ctx.textAlign = 'center'; ctx.fillStyle = color;
  ctx.fillText(text, sx(wx), sy(wy));
}

// Landmark shapes, keyed by the `shape` field. A new landmark is a data row using one of these.
const SHAPES = {
  houses(l) { for (let i = 0; i < 3; i++) { const x = l.at - 6 + i * 6; rect(x, 0, 4, 3, l.color); poly([[x - 0.5, 3], [x + 2, 5], [x + 4.5, 3]], '#a0413c'); } return 6; },
  mill(l, t) {
    rect(l.at - 2, 0, 4, 10, l.color); poly([[l.at - 2.5, 10], [l.at, 13], [l.at + 2.5, 10]], '#7a4b2a');
    ctx.strokeStyle = '#f5f0e0'; ctx.lineWidth = Math.max(1, 0.5 * cam.ppm);
    for (let i = 0; i < 4; i++) { const a = t * 0.0015 + (i * Math.PI) / 2; ctx.beginPath(); ctx.moveTo(sx(l.at), sy(10)); ctx.lineTo(sx(l.at + Math.cos(a) * 7), sy(10 + Math.sin(a) * 7)); ctx.stroke(); }
    return 18;
  },
  trees(l) { for (let i = 0; i < 7; i++) { const x = l.at - 20 + i * 7, h = 9 + ((i * 37) % 5); rect(x - 0.4, 0, 0.8, 2, '#5b3a22'); poly([[x - 3, 2], [x, 2 + h], [x + 3, 2]], l.color); } return 14; },
  castle(l) {
    const x = l.at - 12; rect(x, 0, 24, 10, l.color);
    for (let i = 0; i < 6; i++) rect(x + i * 4, 10, 2, 2, l.color);
    rect(x - 3, 0, 5, 16, '#7a7f90'); rect(x + 22, 0, 5, 16, '#7a7f90');
    poly([[x - 3.5, 16], [x - 0.5, 21], [x + 2.5, 16]], '#a0413c'); poly([[x + 21.5, 16], [x + 24.5, 21], [x + 27.5, 16]], '#a0413c');
    return 24;
  },
  river(l) { rect(l.at, -0.6, l.water, 0.6, l.color); return 4; },
  peaks(l) { const p = [[-40, 55], [0, 85], [45, 65]]; p.forEach(([o, h]) => { poly([[l.at + o - 45, 0], [l.at + o, h], [l.at + o + 45, 0]], l.color); poly([[l.at + o - 10, h - 12], [l.at + o, h], [l.at + o + 10, h - 12]], '#eef2ff'); }); return 90; },
  sea(l) { rect(l.at, -2, 1e5, 2.2, l.color); return 6; },
};

// Object sprites, keyed by the `sprite` field. Drawn around (0,0) in metres, size s.
const SPRITES = {
  rock(s, c) { poly([[-0.5 * s, -0.3 * s], [0.1 * s, -0.5 * s], [0.5 * s, -0.1 * s], [0.3 * s, 0.4 * s], [-0.3 * s, 0.45 * s], [-0.55 * s, 0.1 * s]], c); },
  tree(s, c) { rect(-0.07 * s, -0.5 * s, 0.14 * s, 0.35 * s, '#5b3a22'); poly([[-0.3 * s, -0.2 * s], [0, 0.5 * s], [0.3 * s, -0.2 * s]], c); },
  cow(s, c) {
    rect(-0.4 * s, -0.25 * s, 0.1 * s, 0.25 * s, '#333'); rect(0.25 * s, -0.25 * s, 0.1 * s, 0.25 * s, '#333');
    rect(-0.45 * s, -0.05 * s, 0.85 * s, 0.4 * s, c); rect(0.35 * s, 0.1 * s, 0.25 * s, 0.25 * s, c);
    rect(-0.25 * s, 0.05 * s, 0.2 * s, 0.15 * s, '#222'); rect(0.05 * s, 0.15 * s, 0.15 * s, 0.12 * s, '#222');
  },
  sheep(s, c) {
    rect(-0.35 * s, -0.35 * s, 0.08 * s, 0.25 * s, '#222'); rect(0.22 * s, -0.35 * s, 0.08 * s, 0.25 * s, '#222');
    for (const [x, y] of [[-0.25, 0], [0, 0.08], [0.22, 0], [-0.1, -0.12], [0.12, -0.12]]) {
      ctx.beginPath(); ctx.arc(sx(x * s), sy(y * s), 0.2 * s * cam.ppm, 0, Math.PI * 2); ctx.fillStyle = c; ctx.fill();
    }
    rect(0.35 * s, -0.05 * s, 0.2 * s, 0.22 * s, '#222');
  },
  haystack(s, c) {
    disc(0, 0, 0.45 * s, c); disc(0, 0, 0.28 * s, '#c49a35'); disc(0, 0, 0.12 * s, c);
    rect(-0.45 * s, -0.05 * s, 0.9 * s, 0.05 * s, '#8a6a20');
  },
  wagon(s, c) {
    rect(-0.45 * s, -0.12 * s, 0.9 * s, 0.26 * s, c); rect(-0.45 * s, 0.02 * s, 0.9 * s, 0.04 * s, '#6d4622'); rect(0.45 * s, -0.08 * s, 0.25 * s, 0.05 * s, '#6d4622');
    for (const x of [-0.27, 0.27]) { disc(x * s, -0.25 * s, 0.2 * s, '#4a3018'); disc(x * s, -0.25 * s, 0.13 * s, '#c79a62'); disc(x * s, -0.25 * s, 0.04 * s, '#4a3018'); }
  },
  knight(s, c) {
    rect(-0.17 * s, -0.5 * s, 0.13 * s, 0.35 * s, '#7d879c'); rect(0.04 * s, -0.5 * s, 0.13 * s, 0.35 * s, '#7d879c');
    rect(-0.2 * s, -0.18 * s, 0.4 * s, 0.4 * s, c); rect(-0.42 * s, 0.05 * s, 0.84 * s, 0.1 * s, '#7d879c');
    rect(-0.14 * s, 0.22 * s, 0.28 * s, 0.26 * s, c); rect(-0.02 * s, 0.31 * s, 0.16 * s, 0.05 * s, '#1b2233');
    poly([[-0.05 * s, 0.48 * s], [-0.2 * s, 0.68 * s], [0.06 * s, 0.6 * s], [0.05 * s, 0.48 * s]], '#d64545');
  },
  bell(s, c) {
    disc(0, -0.36 * s, 0.1 * s, '#8a6414'); poly([[-0.45 * s, -0.35 * s], [-0.3 * s, -0.15 * s], [-0.24 * s, 0.25 * s], [-0.1 * s, 0.4 * s], [0.1 * s, 0.4 * s], [0.24 * s, 0.25 * s], [0.3 * s, -0.15 * s], [0.45 * s, -0.35 * s]], c);
    rect(-0.36 * s, -0.24 * s, 0.72 * s, 0.05 * s, '#8a6414'); rect(-0.06 * s, 0.4 * s, 0.12 * s, 0.1 * s, '#8a6414');
  },
  tower(s, c) {
    rect(-0.2 * s, -0.5 * s, 0.4 * s, 0.8 * s, c); rect(-0.26 * s, 0.2 * s, 0.52 * s, 0.12 * s, '#7a7f90');
    for (const x of [-0.26, -0.06, 0.14]) rect(x * s, 0.32 * s, 0.12 * s, 0.1 * s, '#7a7f90');
    rect(-0.05 * s, -0.05 * s, 0.1 * s, 0.18 * s, '#1b2233'); rect(-0.08 * s, -0.5 * s, 0.16 * s, 0.22 * s, '#4a3018');
  },
  person(s, c) { rect(-0.12 * s, -0.5 * s, 0.24 * s, 0.6 * s, '#5d6bd8'); rect(-0.14 * s, 0.1 * s, 0.28 * s, 0.28 * s, c); rect(-0.35 * s, -0.05 * s, 0.7 * s, 0.1 * s, '#5d6bd8'); },
  boat(s, c) { poly([[-0.5 * s, 0], [0.5 * s, 0], [0.35 * s, -0.25 * s], [-0.35 * s, -0.25 * s]], c); rect(-0.03 * s, 0, 0.06 * s, 0.6 * s, '#5b3a22'); poly([[0.03 * s, 0.55 * s], [0.35 * s, 0.1 * s], [0.03 * s, 0.1 * s]], '#f5f0e0'); },
  house(s, c) { rect(-0.4 * s, -0.45 * s, 0.8 * s, 0.55 * s, c); poly([[-0.5 * s, 0.1 * s], [0, 0.5 * s], [0.5 * s, 0.1 * s]], '#a0413c'); rect(-0.1 * s, -0.45 * s, 0.2 * s, 0.3 * s, '#5b3a22'); },
};

// `k` enlarges it, so something high up on a small screen can still be seen.
function drawObject(obj, x, y, rot, k = 1) {
  ctx.save();
  const lift = obj.size * 0.45;
  ctx.translate(sx(x), sy(y + lift));
  ctx.rotate(-rot); ctx.scale(k, k);
  // SPRITES draw with sx/sy around world (0,0); shift the camera so (0,0) lands here.
  const savedX = cam.x;
  cam.x = 0;
  ctx.translate(0, -groundY());
  (SPRITES[obj.sprite] || SPRITES.rock)(obj.size, obj.color);
  cam.x = savedX;
  ctx.restore();
}

// Where a piece is at playback frame idx: [x, y, rot], or null if it isn't out yet.
const at = (f, idx) => { const i = Math.floor(idx) - (f.from || 0); return i < 0 ? null : f.path[Math.min(i, f.path.length - 1)]; };

// What is left on the ground, keyed by how the flight ended (`end` in sim.js). Default: the object itself.
const REMAINS = {
  splat(obj, x) {
    const s = obj.size;
    for (const [dx, w, h] of [[0, 0.75, 0.16], [-0.7, 0.2, 0.07], [0.8, 0.25, 0.08]]) {
      ctx.beginPath(); ctx.ellipse(sx(x + dx * s), sy(h * s * 0.6), w * s * cam.ppm, h * s * cam.ppm, 0, 0, Math.PI * 2);
      ctx.fillStyle = obj.color; ctx.fill();
    }
  },
  splash(obj, x) {
    ctx.strokeStyle = '#dbeafe'; ctx.lineWidth = Math.max(1, 0.25 * cam.ppm);
    for (const k of [0.6, 1.1, 1.7]) { ctx.beginPath(); ctx.ellipse(sx(x), sy(-0.1), k * obj.size * cam.ppm, k * obj.size * 0.22 * cam.ppm, 0, 0, Math.PI * 2); ctx.stroke(); }
  },
  explode(obj, x) {
    const s = obj.size * 1.6;
    ctx.beginPath();
    for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI, r = i % 2 ? s : s * 0.55; const p = [sx(x + Math.cos(a) * r), sy(Math.sin(a) * r)]; if (i) ctx.lineTo(...p); else ctx.moveTo(...p); }
    ctx.closePath(); ctx.fillStyle = '#fb923c'; ctx.fill();
    ctx.beginPath(); ctx.arc(sx(x), sy(0), s * 0.4 * cam.ppm, Math.PI, 0); ctx.fillStyle = '#fde68a'; ctx.fill();
  },
};

function drawPiece(obj, f, idx) {
  const p = at(f, idx);
  if (!p) return;
  const landed = Math.floor(idx) - (f.from || 0) >= f.path.length - 1;
  if (landed && REMAINS[f.end]) REMAINS[f.end](obj, p[0]); else drawObject(obj, ...p, Math.max(1, (T.min_object_px * dpr) / (obj.size * cam.ppm)));
}

// The arm: rests forward holding the object, winds back and over as power builds, then swings through on release.
const ARM = { shoulder: [-2.6, 10], len: 3.6, rest: -12, back: 155, end: -55 };
let swing = null; // {from, t}: the swing after letting go
const ease = p => 1 - (1 - p) * (1 - p);
function armAngle() {
  if (state === 'charge') return ARM.rest + (ARM.back - ARM.rest) * ease(power);
  if (swing) return swing.from + (ARM.end - swing.from) * ease(Math.min(1, swing.t / T.swing_s));
  return ARM.rest;
}
const handAt = deg => { const a = (deg * Math.PI) / 180; return [ARM.shoulder[0] + Math.cos(a) * ARM.len, ARM.shoulder[1] + Math.sin(a) * ARM.len]; };

// Looks: rows from data/giants.json. Size is only how it is drawn; the throw is the same for everyone.
const LOOK0 = cleanLook(null, GIANTS);
const lookRow = (look, part) => GIANTS[part].find(r => r.id === (look || LOOK0)[part]) || GIANTS[part][0];

// Hats, keyed by the `hat` id. (x, y) is the middle of the head, 2 m across the radius.
const HATS = {
  none() {},
  horns(x, y, c) { poly([[x - 1.9, y + 0.7], [x - 1.2, y + 1.7], [x - 2.7, y + 3.1]], c); poly([[x + 1.9, y + 0.7], [x + 1.2, y + 1.7], [x + 2.7, y + 3.1]], c); },
  crown(x, y, c) { poly([[x - 1.6, y + 1.3], [x - 1.8, y + 3], [x - 0.9, y + 2.2], [x, y + 3.3], [x + 0.9, y + 2.2], [x + 1.8, y + 3], [x + 1.6, y + 1.3]], c); },
  cone(x, y, c) { poly([[x - 2, y + 1.2], [x + 0.6, y + 5], [x + 2, y + 1.2]], c); rect(x - 2.4, y + 1, 4.8, 0.5, c); },
  topper(x, y, c) { rect(x - 1.4, y + 1.3, 2.8, 2.8, c); rect(x - 2.4, y + 1.2, 4.8, 0.5, c); rect(x - 1.4, y + 1.8, 2.8, 0.5, '#b0503f'); },
  flower(x, y, c) { rect(x - 0.1, y + 1.8, 0.2, 1.2, '#4f8a3a'); for (let i = 0; i < 5; i++) { const a = (i * Math.PI * 2) / 5; disc(x + Math.cos(a) * 0.6, y + 3.3 + Math.sin(a) * 0.6, 0.45, c); } disc(x, y + 3.3, 0.4, '#fbbf24'); },
};

// Draw in giant space: scaled about the feet by the giant's size.
function asGiant(look, draw) {
  const k = lookRow(look, 'size').scale, x = sx(-3.7), y = sy(0);
  ctx.save(); ctx.translate(x, y); ctx.scale(k, k); ctx.translate(-x, -y); draw(); ctx.restore();
}

// A still picture of a giant in a small canvas (the lobby).
function portrait(cv, look) {
  const keep = [ctx, W, H, cam.x, cam.ppm]; ctx = cv.getContext('2d'); W = cv.width; H = cv.height;
  ctx.clearRect(0, 0, W, H); cam.ppm = (H * T.view_ground_frac * 0.96) / 20; cam.x = -3.2 - W / 2 / cam.ppm;
  asGiant(look, () => drawGiant(ARM.rest, look));
  [ctx, W, H, cam.x, cam.ppm] = keep;
}

function drawGiant(deg, look = P.look) {
  const { body: skin, legs: dark, tunic: cloth, arm } = lookRow(look, 'skin'), line = '#2c2550';
  const lean = state === 'charge' ? -0.5 * power : swing ? 0.5 : 0;
  rect(-6.2, 0, 2.1, 5, dark); rect(-3.4, 0, 2.1, 5, dark);              // legs
  rect(-6.5, 0, 2.8, 0.7, line); rect(-3.7, 0, 2.8, 0.7, line);          // boots
  poly([[-6.6, 4.6], [-0.9, 4.6], [-1 + lean, 11], [-6.4 + lean, 11]], skin);                 // body
  poly([[-6.7, 4], [-0.8, 4], [-0.9 + lean * 0.5, 7.6], [-6.6 + lean * 0.5, 7.6]], cloth);    // tunic
  rect(-6.7 + lean * 0.4, 6.9, 5.9, 0.7, line);                           // belt
  disc(-3.7 + lean, 12.8, 2, skin);                                       // head
  disc(-2.7 + lean, 13.2, 0.5, '#fff'); disc(-2.5 + lean, 13.2, 0.24, line);
  rect(-3.6 + lean, 13.8, 1.7, 0.35, line);                               // brow
  const hat = lookRow(look, 'hat'); HATS[hat.id](-3.7 + lean, 12.8, hat.color);
  rect(-3.1 + lean, 11.7, 1.3, state === 'charge' ? 0.6 : 0.3, line);     // mouth
  // Arm: lighter than the body, with a dark outline, so the throw reads at any size.
  const [hx, hy] = handAt(deg), s = [ARM.shoulder[0] + lean * 0.8, ARM.shoulder[1]];
  ctx.lineCap = 'round';
  for (const [w, c] of [[1.9, line], [1.3, arm]]) { ctx.strokeStyle = c; ctx.lineWidth = w * cam.ppm; ctx.beginPath(); ctx.moveTo(sx(s[0]), sy(s[1])); ctx.lineTo(sx(hx), sy(hy)); ctx.stroke(); }
  disc(hx, hy, 0.95, line); disc(hx, hy, 0.7, arm);
}

function rulerStep() {
  for (const s of [5, 10, 25, 50, 100, 250, 500, 1000]) if (s * cam.ppm >= 70 * dpr) return s;
  return 2500;
}

const hash = i => Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1; // 0-1, always the same for the same i
const HILLS = [['#142a47', 0.12, 0.012, 0.95, 0.13], ['#16304a', 0.3, 0.02, 0.7, 0.08]];
// Moon and stars. Clouded over in rain and gales.
function drawNight(t, gy) {
  if (env.weather.fx === 'rain' || env.weather.fx === 'streaks') return;
  for (let i = 0; i < 70; i++) { const y = hash(i + 0.3) * gy * 0.75; ctx.globalAlpha = (0.25 + 0.5 * hash(i + 3.1)) * (1 - y / gy) * (0.8 + 0.2 * Math.sin(t / 700 + i)); ctx.fillStyle = '#ffffff'; const s = (i % 7 ? 1.2 : 2.2) * dpr; ctx.fillRect(hash(i + 7.7) * W, y, s, s); }
  ctx.globalAlpha = 1;
  const mx = W * 0.8, my = gy * 0.3, mr = Math.min(W, H) * 0.045;
  const glow = ctx.createRadialGradient(mx, my, mr, mx, my, mr * 4); glow.addColorStop(0, '#dbe6ff33'); glow.addColorStop(1, '#dbe6ff00');
  ctx.fillStyle = glow; ctx.fillRect(mx - mr * 4, my - mr * 4, mr * 8, mr * 8);
  for (const [dx, dy, rr, col] of [[0, 0, 1, '#dfe7fb'], [-0.3, -0.2, 0.22, '#c3cde6'], [0.35, 0.15, 0.16, '#c3cde6'], [-0.1, 0.45, 0.13, '#c3cde6']]) { ctx.beginPath(); ctx.arc(mx + dx * mr, my + dy * mr, rr * mr, 0, 7); ctx.fillStyle = col; ctx.fill(); }
}

function drawWorld(t) {
  const gy = groundY();
  const g = ctx.createLinearGradient(0, 0, 0, gy);
  g.addColorStop(0, env.weather.sky_top); g.addColorStop(1, env.weather.sky_bottom);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, gy);

  drawNight(t, gy);
  // Two rows of hills; the far one moves less with the camera.
  for (const [col, par, freq, lift, amp] of HILLS) {
    ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(0, gy);
    for (let px = 0; px <= W + 8 * dpr; px += 8 * dpr) { const wx = cam.x * par + px / cam.ppm; ctx.lineTo(px, gy - (Math.sin(wx * freq) * 0.35 + Math.sin(wx * freq * 2.7 + 1) * 0.15 + lift) * H * amp); }
    ctx.lineTo(W, gy); ctx.fill();
  }

  const soil = ctx.createLinearGradient(0, gy, 0, H); soil.addColorStop(0, T.ground); soil.addColorStop(1, T.ground_dark);
  ctx.fillStyle = soil; ctx.fillRect(0, gy, W, H - gy);
  // Grass tufts, fixed to the ground.
  if (cam.ppm > 3) {
    ctx.strokeStyle = '#4f9a5c'; ctx.lineWidth = Math.max(1, 0.12 * cam.ppm); ctx.beginPath();
    for (let i = Math.floor(cam.x / 3); i < (cam.x + W / cam.ppm) / 3; i++) { const u = hash(i), gx = sx((i + u) * 3), h = (0.4 + u * 0.7) * cam.ppm; ctx.moveTo(gx, gy); ctx.lineTo(gx - h * 0.3, gy - h); ctx.moveTo(gx, gy); ctx.lineTo(gx + h * 0.35, gy - h * 0.8); }
    ctx.stroke();
  }

  // Landmarks in view
  const left = cam.x - 120, right = cam.x + W / cam.ppm + 120;
  if (mode !== siege) for (const l of LANDMARKS) {
    if (l.at < left - 1e5 || l.at > right) continue;
    const h = SHAPES[l.shape]?.(l, t) ?? 6;
    if (l.at > left) label(l.name, l.at, h + 3, P.landmarks.includes(l.id) ? '#9fb0d0' : '#ffffff');
  }

  // Ruler
  const step = rulerStep(), first = Math.ceil(Math.max(0, cam.x) / step) * step;
  ctx.fillStyle = T.ground_dark; ctx.fillRect(0, gy + 2 * dpr, W, 22 * dpr);
  ctx.font = `${11 * dpr}px system-ui`; ctx.textAlign = 'center'; ctx.fillStyle = '#cfe8d4';
  for (let m = first; m <= right; m += step) { const x = sx(m); ctx.fillRect(x, gy, 1 * dpr, 8 * dpr); ctx.fillText(`${m} m`, x, gy + 20 * dpr); }

  // Markers: best (gold) and last throw (cyan)
  const flag = (m, col, text) => { const x = sx(m); ctx.fillStyle = col; ctx.fillRect(x, gy - 34 * dpr, 2 * dpr, 34 * dpr); ctx.fillRect(x, gy - 34 * dpr, 14 * dpr, 9 * dpr); ctx.font = `600 ${11 * dpr}px system-ui`; ctx.textAlign = 'left'; ctx.fillText(text, x + 4 * dpr, gy - 38 * dpr); };
  if (mode.spot != null) { // the place to hit: rings on the ground and a red flag
    for (const [rad, col] of [[6, '#ef444466'], [3.5, '#ffffff88'], [1.4, '#ef4444']]) { ctx.beginPath(); ctx.ellipse(sx(mode.spot), sy(0), Math.max(rad * cam.ppm, rad * 1.5 * dpr), Math.max(rad * 0.2 * cam.ppm, 1.5 * dpr), 0, 0, 7); ctx.fillStyle = col; ctx.fill(); }
    flag(mode.spot, '#ef4444', `${mode.spot.toFixed(1)} m`);
  }
  if (mode === target || mode === siege) return;
  if (P.best > 0) flag(P.best, '#fbbf24', `Best ${fmt(P.best)} m`);
  if (P.last && Math.abs(P.last - P.best) > 1) flag(P.last, '#22d3ee', `${fmt(P.last)} m`);
}

// ---------- Juice: particles and shake. View only, never touches the flight ----------
const fx = createFx(FX, T);
const calmMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
let shake = 0; // screen shake left, in CSS px
// fx.js works with y pointing down, so heights go in negated (see drawFx).
const puff = (name, x, y, times = 1, o) => { for (let i = 0; i < times; i++) fx.emit(name, x, -y, o); };

// What each flight event looks like, keyed by the event type from sim.js. `k` = how hard it hit (0-1+).
const EVENT_FX = {
  bounce(e, k) { puff('dirt', e.x, 0, Math.ceil(k * 3)); puff('grass', e.x, 0, Math.ceil(k * 3)); puff('puff', e.x, 0, Math.ceil(k * 2)); },
  land(e, k) { EVENT_FX.bounce(e, k); },
  splat(e, k) { puff('splat', e.x, 0.3, Math.ceil(k * 2)); puff('puff', e.x, 0); },
  explode(e) { puff('fire', e.x, 0.8, 2); puff('smoke', e.x, 1); puff('blast', e.x, 0.8); puff('dirt', e.x, 0, 2); },
  splash(e, k) { puff('splash', e.x, 0, Math.ceil(k * 3)); puff('ripple', e.x, 0); },
  cloud(e) { puff('wisp', e.x, e.y); },
  bird(e) { puff('feather', e.x, e.y); },
  release(e) { puff('smoke', e.x, e.y); },
  // Siege
  crack(e) { puff('rubble', e.x, e.y); siege.show(e); },
  smash(e) { puff('rubble', e.x, e.y, 3); puff('puff', e.x, e.y, 2); siege.show(e); },
  blast(e) { puff('fire', e.x, e.y, 2); puff('smoke', e.x, e.y); puff('blast', e.x, e.y); },
  collapse(e) { siege.show(e); },
};
const HEAVY = new Set(['bounce', 'land', 'splat', 'explode', 'splash', 'smash', 'crack', 'blast']);

const EVENT_SOUND = { bounce: 'thud', land: 'thud', splat: 'splat', explode: 'explode', splash: 'splash', cloud: 'cloud', bird: 'bird', release: 'release', crack: 'thud', smash: 'crunch', blast: 'explode', collapse: 'crunch' };

function onFlightEvent(e) {
  const k = Math.min(1.6, e.v / T.fx_full_speed), ground = e.type === 'bounce' || e.type === 'land';
  if (HEAVY.has(e.type)) { const v = flight.voices.find(v => v.obj === e.obj && v.stop); if (v) { v.stop(); v.stop = null; } }
  if (ground && e.obj.sounds?.hit) audio.play(e.obj.sounds.hit, { vol: Math.min(1, 0.4 + k), pitch: 0.95 + Math.random() * 0.1 });
  if (e.type === 'release') flight.sim.pieces.forEach((p, i) => flight.voices.push({ obj: p.obj, stop: flight.flySound(p.obj, p, 0.9 + i * 0.16) }));
  audio.play(EVENT_SOUND[e.type], { vol: HEAVY.has(e.type) ? Math.min(1, 0.35 + k) : 1 });
  EVENT_FX[e.type]?.(e, k);
  if (HEAVY.has(e.type) && settings.shake && !calmMotion) shake = Math.max(shake, Math.min(1, k * (0.5 + e.obj.size / 8)) * T.shake_px);
}

function drawFx() {
  ctx.save();
  ctx.setTransform(cam.ppm, 0, 0, cam.ppm, sx(0), groundY());
  fx.draw(ctx);
  ctx.restore();
}

// Weather in the air, keyed by the `fx` field of data/weather.json. Screen space, view only.
const spread = (i, n, k) => ((i * 0.618034 * k + i / n) % 1 + 1) % 1; // even scatter without storing particles
const WEATHER_FX = {
  streaks(t) {
    ctx.strokeStyle = '#ffffff40'; ctx.lineWidth = 1.5 * dpr;
    const dir = Math.sign(wind) || 1;
    for (let i = 0; i < 26; i++) {
      const p = (spread(i, 26, 1) + t * 0.0009 * (0.6 + spread(i, 26, 3))) % 1, x = (dir > 0 ? p : 1 - p) * (W + 200) - 100, y = spread(i, 26, 5) * groundY() * 0.95, len = (40 + 60 * spread(i, 26, 7)) * dpr;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - dir * len, y); ctx.stroke();
    }
  },
  rain(t) {
    ctx.strokeStyle = '#a9c4ff55'; ctx.lineWidth = 1.2 * dpr;
    for (let i = 0; i < 90; i++) {
      const y = ((spread(i, 90, 2) + t * 0.0011) % 1) * groundY(), x = spread(i, 90, 5) * W, s = 14 * dpr;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (wind > 0 ? s * 0.4 : -s * 0.4), y + s); ctx.stroke();
    }
  },
  lanterns(t) {
    for (let i = 0; i < 14; i++) {
      const x = spread(i, 14, 1) * W, y = ((1 + spread(i, 14, 3) - t * 0.00002) % 1) * groundY() * 0.8, r = (3 + 4 * spread(i, 14, 5)) * dpr;
      ctx.fillStyle = '#fbbf2433'; ctx.beginPath(); ctx.arc(x, y, r * 2.2, 0, 7); ctx.fill();
      ctx.fillStyle = '#fbbf24'; ctx.fillRect(x - r * 0.6, y - r * 0.8, r * 1.2, r * 1.6);
    }
  },
};

// Seconds of flight shown so far (0 while aiming), so birds hang where the throw will meet them.
const flightTime = () => (flight && (state === 'flight' || state === 'result') ? flight.idx * T.dt : 0);

function drawSky() {
  for (const c of env.clouds) {
    if (Math.abs(c.x - cam.x - W / cam.ppm / 2) > W / cam.ppm / 2 + c.w) continue;
    for (const [dx, dy, r] of [[-0.3, -0.1, 0.4], [0, 0.12, 0.6], [0.28, -0.05, 0.45], [-0.08, -0.2, 0.4], [0.14, -0.22, 0.38]]) {
      ctx.beginPath(); ctx.ellipse(sx(c.x + dx * c.w), sy(c.y + dy * c.h), r * 0.5 * c.w * cam.ppm, r * c.h * cam.ppm, 0, 0, Math.PI * 2); ctx.fillStyle = '#dbe6ffcc'; ctx.fill();
    }
  }
  const t = flightTime();
  for (const b of env.birds) {
    const [x, y] = birdAt(b, t), r = b.row.r, flap = Math.sin(performance.now() * 0.012 + b.phase) * r * 0.7;
    ctx.strokeStyle = '#ff9aa2'; ctx.lineWidth = Math.max(2 * dpr, 0.45 * cam.ppm); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(sx(x - r), sy(y + flap)); ctx.lineTo(sx(x), sy(y)); ctx.lineTo(sx(x + r), sy(y + flap)); ctx.stroke();
  }
}

// Scout strip: a small side-on map of the next few hundred metres, so clouds and birds can be aimed for.
let lastArc = null; // [x, y] points of the previous throw
function drawScout() {
  const h = T.scout_height_px * dpr, x0 = 10 * dpr, w = W - 20 * dpr, y0 = Math.max(hud.getBoundingClientRect().bottom + 8, 60) * dpr; // clear of the HUD and the menu button
  const range = Math.max(T.scout_min_m, P.best * 1.3, (mode.spot || 0) * 1.3), top = T.scout_top_m;
  const X = m => x0 + (m / range) * w, Y = m => y0 + h - 4 * dpr - (Math.min(m, top) / top) * (h - 8 * dpr);
  ctx.save();
  ctx.beginPath(); ctx.rect(x0, y0, w, h); ctx.fillStyle = '#070b18aa'; ctx.fill(); ctx.strokeStyle = '#22d3ee44'; ctx.lineWidth = dpr; ctx.stroke(); ctx.clip();
  for (const [a, b] of env.water) { ctx.fillStyle = '#3a7bd5'; ctx.fillRect(X(a), Y(0), X(b) - X(a), 5 * dpr); }
  if (lastArc) { ctx.strokeStyle = '#22d3ee88'; ctx.beginPath(); lastArc.forEach(([x, y], i) => (i ? ctx.lineTo(X(x), Y(y)) : ctx.moveTo(X(x), Y(y)))); ctx.stroke(); }
  ctx.fillStyle = '#dbe6ff';
  for (const c of env.clouds) { ctx.beginPath(); ctx.ellipse(X(c.x), Y(c.y), Math.max(4 * dpr, (c.w / 2 / range) * w), 3 * dpr, 0, 0, Math.PI * 2); ctx.fill(); }
  ctx.strokeStyle = '#ff9aa2'; ctx.lineWidth = 1.5 * dpr;
  for (const b of env.birds) { const [bx, by] = birdAt(b, 0), x = X(bx), y = Y(by), s = 3.5 * dpr; ctx.beginPath(); ctx.moveTo(x - s, y - s * 0.7); ctx.lineTo(x, y); ctx.lineTo(x + s, y - s * 0.7); ctx.stroke(); }
  ctx.font = `${10 * dpr}px system-ui`; ctx.textAlign = 'left'; ctx.fillStyle = '#9fb0d0';
  for (const l of LANDMARKS) if (l.at < range) { ctx.fillRect(X(l.at), Y(0) - 5 * dpr, dpr, 6 * dpr); }
  if (mode.spot != null) { ctx.fillStyle = '#ef4444'; ctx.fillRect(X(mode.spot) - dpr, Y(0) - 16 * dpr, 2 * dpr, 17 * dpr); ctx.fillRect(X(mode.spot), Y(0) - 16 * dpr, 8 * dpr, 6 * dpr); ctx.fillStyle = '#9fb0d0'; }
  ctx.fillText('0 m', x0 + 4 * dpr, y0 + 12 * dpr); ctx.textAlign = 'right'; ctx.fillText(`${fmt(range)} m`, x0 + w - 4 * dpr, y0 + 12 * dpr);
  ctx.restore();
}

function drawAim() {
  const p = state === 'charge' ? power : 0, a = (angle * Math.PI) / 180;
  const ox = 0, oy = T.release_height, len = 6 + p * 10;
  ctx.strokeStyle = '#ffffffcc'; ctx.lineWidth = 2 * dpr; ctx.setLineDash([6 * dpr, 6 * dpr]);
  ctx.beginPath(); ctx.moveTo(sx(ox), sy(oy)); ctx.lineTo(sx(ox + Math.cos(a) * len), sy(oy + Math.sin(a) * len)); ctx.stroke();
  ctx.setLineDash([]);
  label(`${angle}°`, ox + Math.cos(a) * (len + 2), oy + Math.sin(a) * (len + 2), '#ffffff', 14);

  // Power meter: vertical bar beside the giant
  const bx = sx(-10), by = sy(4), bh = 9 * cam.ppm, bw = 1.4 * cam.ppm;
  ctx.fillStyle = '#070b18aa'; ctx.fillRect(bx, by - bh, bw, bh);
  const col = p > 0.92 ? '#fbbf24' : '#22d3ee';
  ctx.fillStyle = col; ctx.fillRect(bx, by - bh * p, bw, bh * p);
  ctx.strokeStyle = '#ffffff55'; ctx.lineWidth = 1 * dpr; ctx.strokeRect(bx, by - bh, bw, bh);
}

// ---------- Loop ----------
let lastT = performance.now();
function frame(t) {
  const dt = Math.min(0.05, (t - lastT) / 1000); lastT = t;

  if (state === 'charge') power = meter(t - chargeStart, T.meter_period_ms * mods().meter_mult);

  if (state === 'flight') {
    const f = flight;
    f.idx = Math.min(f.frames - 1, f.idx + (dt * T.playback_speed * (ffHeld ? T.fast_forward : 1)) / T.dt);
    while (f.next < f.events.length && f.events[f.next].i <= f.idx) onFlightEvent(f.events[f.next++]);
    // Sliding kicks up dust.
    const now = at(f.sim, f.idx);
    if (now && now[1] === 0 && f.idx < f.sim.path.length - 1 && Math.random() < 0.6) puff('skid', now[0], 0);
    // Follow the piece that sets the distance once it is out.
    const lead = f.sim.pieces[f.sim.lead];
    const [x, y] = (lead && at(lead, f.idx)) || at(f.sim, f.idx);
    tickDistance(x);
    // Camera: follow, zoom out when high
    const ppmT = Math.min(basePpm(), (groundY() - 70 * dpr) / (y + T.view_top_margin_m));
    const k = 1 - Math.exp(-T.camera_smooth * dt);
    cam.ppm += (ppmT - cam.ppm) * k;
    const xT = mode.fit ? homeCamX() : Math.max(homeCamX(), x - (W * T.camera_lead_frac) / cam.ppm);
    cam.x += (xT - cam.x) * k;
    if (f.idx >= f.frames - 1) {
      f.done += dt;
      if (f.done > 0.7) mode.land();
    }
  }

  if (swing) swing.t += dt;
  fx.update(dt);
  shake = Math.max(0, shake - dt * T.shake_px * 4);
  ctx.save();
  if (shake > 0.2) ctx.translate((Math.random() - 0.5) * 2 * shake * dpr, (Math.random() - 0.5) * 2 * shake * dpr);
  drawWorld(t);
  WEATHER_FX[env.weather.fx]?.(t);
  drawSky();
  mode.draw?.(dt);
  const arm = armAngle(), held = state === 'aim' || state === 'charge' || state === 'title' || state === 'wait';
  asGiant(P.look, () => {
    drawGiant(arm);
    if (held) { const o = OBJ[P.selected], [hx, hy] = handAt(arm); drawObject(o, hx + o.size * 0.25, hy - o.size * 0.2, 0); }
  });
  if (flight && (state === 'flight' || state === 'result')) {
    drawPiece(flight.obj, flight.sim, flight.idx);
    for (const p of flight.sim.pieces) drawPiece(p.obj, p, flight.idx);
  }
  drawFx();
  ctx.restore();
  if (state === 'aim' || state === 'charge') { drawAim(); if (!mode.fit) drawScout(); }

  requestAnimationFrame(frame);
}

newDay();
resize();
ui();
if (invited.length === 5) { startMode(versus); versus.join(invited); }
requestAnimationFrame(frame);

// Test hook (used by local screenshot checks; harmless in play).
window.__giantlob = { get state() { return state; }, get lastEvent() { return flight?.events[flight.next - 1]?.type; }, get save() { return save; }, get player() { return P; }, T, audio, settings };

// Volume steps for the pause menu: each click moves to the next one.
const nextStep = (v, steps) => steps[(steps.findIndex(s => Math.abs(s - v) < 0.01) + 1) % steps.length];
const pct = v => (v ? `${Math.round(v * 100)}%` : 'off');
window.DDGDMenu?.setup({
  playing: () => state !== 'title',
  get pausable() { return !versus.online; }, // an online match carries on behind the menu
  toTitle,
  onPause: () => audio.pause(),
  onResume: () => audio.unlock(),
  settings: [
    { label: () => 'Show the tutorial', close: true, click: () => { teach(0); toTitle(); startMode(solo, save); } },
    { label: () => `Mute all: ${settings.mute ? 'on' : 'off'}`, click: () => { setSetting('mute', !settings.mute); ui(); } },
    { label: () => `Sound effects: ${pct(settings.sound)}`, click: () => setSetting('sound', nextStep(settings.sound, [1, 0.6, 0.3, 0])) },
    { label: () => `Music: ${pct(settings.music)}`, click: () => setSetting('music', nextStep(settings.music, [1, 0.6, 0.3, 0])) },
    { label: () => `Screen shake: ${settings.shake ? 'on' : 'off'}`, click: () => setSetting('shake', !settings.shake) },
  ],
});
