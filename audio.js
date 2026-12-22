// Sound and music, synthesised in the browser from data/audio.json (no audio files needed).
// A sound row may name a `file` instead; the synth `layers` stay as its fallback.
// Nothing plays until unlock() runs inside a tap or key press (browser autoplay rules, iOS included).

const hz = midi => 440 * 2 ** ((midi - 69) / 12);

export function createAudio(DATA, settings) {
  let ctx = null, sfxBus, musicBus, master, noiseBuf, timer = null;
  const files = {}, tracks = {};
  let playing = null; // name of the current music track

  function unlock() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try { ctx = new AC(); } catch { return; }
      master = ctx.createDynamicsCompressor(); master.connect(ctx.destination);
      sfxBus = ctx.createGain(); musicBus = ctx.createGain(); sfxBus.connect(master); musicBus.connect(master);
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      for (const [name, row] of Object.entries(DATA.sfx)) if (row.file) {
        fetch(row.file).then(r => (r.ok ? r.arrayBuffer() : Promise.reject())).then(b => ctx.decodeAudioData(b)).then(b => { files[name] = b; }).catch(() => { /* keep the synth */ });
      }
      apply();
      if (playing) startTrack(playing);
    }
    if (ctx.state !== 'running') ctx.resume();
  }

  function apply() {
    if (!ctx) return;
    const on = settings.mute ? 0 : 1;
    sfxBus.gain.setTargetAtTime(on * settings.sound, ctx.currentTime, 0.02);
    musicBus.gain.setTargetAtTime(on * settings.music * DATA.music_volume, ctx.currentTime, 0.05);
  }

  // ---------- Sound effects ----------
  const LAYERS = {
    // A pitch that slides from f[0] to f[1].
    tone(l, t, dur, out, pitch) {
      const o = ctx.createOscillator(); o.type = l.wave || 'sine';
      o.frequency.setValueAtTime(l.f[0] * pitch, t); o.frequency.exponentialRampToValueAtTime(Math.max(1, l.f[1] * pitch), t + dur);
      wobble(l, o, t, dur); o.connect(out); return [o];
    },
    // Filtered noise: thuds, splashes, wind.
    noise(l, t, dur, out) {
      const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(); s.buffer = noiseBuf; s.loop = true;
      f.type = l.filter || 'bandpass'; f.Q.value = l.q || 1; f.frequency.setValueAtTime(l.f[0], t); f.frequency.exponentialRampToValueAtTime(l.f[1], t + dur);
      s.connect(f).connect(out); return [s];
    },
    // A throat: buzz through two or three formants. Screams, moos, baas and grunts.
    voice(l, t, dur, out, pitch) {
      const o = ctx.createOscillator(); o.type = 'sawtooth';
      o.frequency.setValueAtTime(l.f[0] * pitch, t);
      l.f.slice(1).forEach((f, i, a) => o.frequency.linearRampToValueAtTime(f * pitch, t + (dur * (i + 1)) / a.length));
      wobble(l, o, t, dur);
      l.formants.forEach(([freq, q, g]) => { const b = ctx.createBiquadFilter(), v = ctx.createGain(); b.type = 'bandpass'; b.frequency.value = freq; b.Q.value = q; v.gain.value = g; o.connect(b).connect(v).connect(out); });
      return [o];
    },
  };
  function wobble(l, o, t, dur) {
    if (!l.vibrato) return;
    const v = ctx.createOscillator(), g = ctx.createGain(); v.frequency.value = l.vibrato[0]; g.gain.value = l.vibrato[1];
    v.connect(g).connect(o.frequency); v.start(t); v.stop(t + dur + 0.1);
  }

  // Play a sound. o: { vol, pitch, dur } (dur stretches held sounds like the scream). Returns stop().
  function play(name, o = {}) {
    const row = DATA.sfx[name];
    if (!row || !ctx || ctx.state !== 'running') return () => {};
    const t = ctx.currentTime, g = ctx.createGain(); g.gain.value = (row.vol ?? 1) * (o.vol ?? 1); g.connect(sfxBus);
    let nodes = [];
    if (files[name]) { const s = ctx.createBufferSource(); s.buffer = files[name]; s.playbackRate.value = o.pitch ?? 1; s.connect(g); s.start(t); nodes = [s]; }
    else for (const l of row.layers) {
      const at = t + (l.delay || 0), dur = l.hold && o.dur ? o.dur : l.dur, e = ctx.createGain();
      e.gain.setValueAtTime(0.0001, at); e.gain.exponentialRampToValueAtTime(l.vol, at + Math.min(l.attack ?? 0.005, dur / 2));
      if (l.hold) e.gain.setValueAtTime(l.vol, at + dur * 0.85);
      e.gain.exponentialRampToValueAtTime(0.0001, at + dur);
      e.connect(g);
      for (const n of LAYERS[l.type](l, at, dur, e, o.pitch ?? 1)) { n.start(at); n.stop(at + dur + 0.05); nodes.push(n); }
    }
    return () => { if (!ctx) return; g.gain.cancelScheduledValues(ctx.currentTime); g.gain.setTargetAtTime(0, ctx.currentTime, 0.015); };
  }

  // ---------- Music: a small step sequencer, 16th notes ----------
  function note(tr, part, midi, t, len) {
    const o = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    o.type = part.wave; o.frequency.value = hz(midi); o.detune.value = part.detune || 0; f.type = 'lowpass'; f.frequency.value = part.cutoff || 4000;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(part.vol, t + (part.attack || 0.01)); g.gain.setTargetAtTime(0.0001, t + len * 0.7, len * 0.2);
    o.connect(f).connect(g).connect(tr.gain); o.start(t); o.stop(t + len * 1.8);
  }
  const DRUMS = {
    k(tr, t, v) { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.14); g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.28); o.connect(g).connect(tr.gain); o.start(t); o.stop(t + 0.3); },
    s(tr, t, v) { hit(tr, t, v * 0.7, 1800, 0.16); }, h(tr, t, v) { hit(tr, t, v * 0.25, 8000, 0.05); },
  };
  function hit(tr, t, v, f, len) { const s = ctx.createBufferSource(), b = ctx.createBiquadFilter(), g = ctx.createGain(); s.buffer = noiseBuf; b.type = 'highpass'; b.frequency.value = f; g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.001, t + len); s.connect(b).connect(g).connect(tr.gain); s.start(t, (t * 7) % 0.7); s.stop(t + len + 0.02); }

  function startTrack(name) {
    const row = DATA.music[name], now = ctx.currentTime;
    for (const [n, tr] of Object.entries(tracks)) if (n !== name && !tr.ending) { tr.ending = now + 1.2; tr.gain.gain.cancelScheduledValues(now); tr.gain.gain.setTargetAtTime(0, now, 0.3); }
    const gain = ctx.createGain(); gain.gain.setValueAtTime(0.0001, now); gain.gain.linearRampToValueAtTime(1, now + row.fade_in); gain.connect(musicBus);
    tracks[name]?.gain.disconnect();
    tracks[name] = { row, gain, step: 0, at: now + 0.05 };
    timer ??= setInterval(schedule, 90);
    schedule();
  }
  function schedule() {
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    for (const [name, tr] of Object.entries(tracks)) {
      if (tr.ending && now > tr.ending) { tr.gain.disconnect(); delete tracks[name]; continue; }
      const len = 60 / tr.row.bpm / 4;
      while (tr.at < now + 0.3) {
        for (const p of tr.row.parts) {
          const n = p.notes[tr.step % p.notes.length];
          for (const midi of [n].flat()) if (midi) note(tr, p, midi + (p.shift || 0), tr.at, len * (p.len || 1));
        }
        for (const [d, pat] of Object.entries(tr.row.drums || {})) if (pat[tr.step % pat.length] === 'x') DRUMS[d](tr, tr.at, tr.row.drum_vol);
        tr.step++; tr.at += len;
      }
    }
  }

  return {
    unlock, apply, play,
    pause() { if (ctx?.state === 'running') ctx.suspend(); },
    // Change track; the old one fades out while the new one fades in.
    music(name) { if (name === playing) return; playing = name; if (ctx) startTrack(name); },
    get state() { return { ctx: ctx?.state, playing, tracks: Object.keys(tracks) }; },
    // Loudness right now (0-1), for tests.
    async level() { if (!ctx) return 0; const a = ctx.createAnalyser(); master.connect(a); await new Promise(r => setTimeout(r, 120)); const b = new Float32Array(a.fftSize); a.getFloatTimeDomainData(b); master.disconnect(a); return Math.max(...b.map(Math.abs)); },
  };
}
