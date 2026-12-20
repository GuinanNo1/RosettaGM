// A small WebAudio stand-in for the T-8, step by step, shared by MIDI2Aira, t82MIDI and t8DECK
// (MIDI2Aira's S-1 notes play on a simple square voice).
// Patterns are { length, rhythm[32] {AC,BD,SD,LT,HT,CH,OH: {vel}}, bass[32] {state, note, accent, slide} }.
// Every sound of one playback goes through its own bus, so stopping cuts held bass notes and
// sounds already scheduled ahead. The player reads the pattern objects on each step, so edits
// made while it plays are heard on the next pass.
//
// createPlayer({ pats: () => [pattern], tempo: () => bpm, onStep(pi, s), onStop(), s1Shift: () => semitones })
//   .play(from, one)  play from pattern `from` to the end, or loop that one pattern (one = true)
//   .stop()           stop (onStop is called)
//   .playing          true while playing; .looping: index of the looped pattern, or -1
export function createPlayer({ pats, tempo, onStep = () => {}, onStop = () => {}, s1Shift = () => 0 }) {
  let ctx = null, timer = null, bus = null, looping = -1;

  function noise(t, dur, gain, type, freq) {
    const len = Math.ceil(ctx.sampleRate * dur), buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource(); src.buffer = buf;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq;
    const g = ctx.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(g).connect(bus); src.start(t);
  }
  function tone(t, f0, f1, dur, gain) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(bus); o.start(t); o.stop(t + dur);
  }
  const DRUM = {
    BD: (t, a) => tone(t, 150, 45, 0.35, a),
    SD: (t, a) => { tone(t, 220, 160, 0.1, a * 0.5); noise(t, 0.18, a * 0.6, 'highpass', 1500); },
    LT: (t, a) => tone(t, 180, 110, 0.3, a * 0.8),
    HT: (t, a) => { for (const d of [0, 0.012, 0.024]) noise(t + d, 0.12, a * 0.5, 'bandpass', 1200); },
    CH: (t, a) => noise(t, 0.05, a * 0.35, 'highpass', 7000),
    OH: (t, a) => noise(t, 0.3, a * 0.3, 'highpass', 6000),
  };
  const hz = (n) => 440 * 2 ** ((n - 69) / 12);
  // MIDI2Aira's S-1 lane (p.s1[step] = [{ note, vel, tie, len }]): a plain square voice per note.
  function synth(t, note, vel, dur) {
    const o = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain(), a = 0.09 * (vel / 127 + 0.3);
    o.type = 'square'; o.frequency.value = hz(note); f.type = 'lowpass'; f.frequency.value = 2400;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(a, t + 0.005);
    g.gain.setTargetAtTime(a * 0.6, t + 0.02, 0.1); g.gain.setTargetAtTime(0, t + dur, 0.03);
    o.connect(f).connect(g).connect(bus); o.start(t); o.stop(t + dur + 0.2);
  }

  // The note a tie continues: walk back to the step that started it.
  function tiedNote(list, pi, s) {
    for (;;) {
      if (--s < 0) { if (--pi < 0) return null; s = list[pi].length - 1; }
      const b = list[pi].bass[s];
      if (b.state === 1) return b;
      if (b.state !== 2) return null;
    }
  }

  function stop() {
    if (timer) clearInterval(timer); timer = null;
    if (bus) { const b = bus; b.gain.setTargetAtTime(0, ctx.currentTime, 0.01); setTimeout(() => b.disconnect(), 100); bus = null; }
    looping = -1;
    onStop();
  }

  function play(from, one = false) {
    const list = pats(); if (!list?.length) return;
    ctx ??= new AudioContext(); ctx.resume();
    bus = ctx.createGain(); bus.connect(ctx.destination);
    if (one) looping = from;
    let pi = from, s = 0, t = ctx.currentTime + 0.05, osc = null, og = null;
    const startNote = (b, t) => {
      osc = ctx.createOscillator(); osc.type = 'sawtooth'; osc.frequency.setValueAtTime(hz(b.note), t);
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = b.accent ? 1400 : 800;
      og = ctx.createGain(); og.gain.setValueAtTime(b.accent ? 0.3 : 0.2, t);
      osc.connect(f).connect(og).connect(bus); osc.start(t);
    };
    const tick = () => {
      const sd = 60 / tempo() / 4;
      while (t < ctx.currentTime + 0.12) {
        const p = list[pi];
        if (!p) { const b = bus; clearInterval(timer); setTimeout(() => { if (bus === b) stop(); }, Math.max(0, (t - ctx.currentTime) * 1000) + 300); return; }
        const row = p.rhythm[s], acc = row.AC ? 1.4 : 1;
        for (const k in DRUM) if (row[k]) DRUM[k](t, Math.min(1, row[k].vel / 10 * 0.7 * acc));
        for (const e of p.s1?.[s] ?? []) if (!e.tie) synth(t, e.note + s1Shift(), e.vel, Math.max(0.03, e.len * sd * 0.95));
        const bl = p.blen ?? p.length, b = p.bass[s % bl];   // the bass may be shorter than the drums
        if (b.state === 1) {
          if (osc && !(osc.slide)) { og.gain.setTargetAtTime(0, t, 0.01); osc.stop(t + 0.1); osc = null; }
          if (osc) osc.frequency.setTargetAtTime(hz(b.note), t, 0.03);
          else startNote(b, t);
          osc.slide = b.slide;
        } else if (b.state === 2) {
          if (!osc) { const from = tiedNote(list, pi, s % bl); if (from) startNote(from, t); }   // starting mid-note
          if (osc) osc.slide = b.slide;
        }
        else if (osc) { og.gain.setTargetAtTime(0, t, 0.01); osc.stop(t + 0.1); osc = null; }
        if (osc && !osc.slide && b.state !== 0) {
          const next = s + 1 < p.length ? p.bass[(s + 1) % bl] : one ? p.bass[0] : list[pi + 1]?.bass[0];
          if (!next || next.state !== 2) { og.gain.setTargetAtTime(0, t + sd * 0.6, 0.01); osc.stop(t + sd); osc = null; }
        }
        const ps = pi, ss = s, myBus = bus;
        setTimeout(() => { if (timer && bus === myBus) onStep(ps, ss); }, Math.max(0, (t - ctx.currentTime) * 1000));
        t += sd; s++;
        if (s >= p.length) {
          s = 0; if (!one) pi++;
          if (osc && (one || !list[pi]) && osc.slide) { og.gain.setTargetAtTime(0, t, 0.01); osc.stop(t + 0.1); osc = null; }   // nothing to slide into
        }
      }
    };
    timer = setInterval(tick, 25); tick();
  }

  // A short note, for clicks in an editor.
  function blip(note) {
    ctx ??= new AudioContext(); ctx.resume();
    const t = ctx.currentTime, o = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    o.type = 'sawtooth'; o.frequency.value = hz(note); f.type = 'lowpass'; f.frequency.value = 900;
    g.gain.setValueAtTime(0.15, t); g.gain.setTargetAtTime(0, t + 0.12, 0.02);
    o.connect(f).connect(g).connect(ctx.destination); o.start(t); o.stop(t + 0.25);
  }

  return { play, stop, blip, get playing() { return !!timer; }, get looping() { return looping; } };
}
