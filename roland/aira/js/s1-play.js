// The preview player of s1DECK and s1_2MIDI: a stand-in for the S-1, not its sound. It reads each
// pattern's own settings (oscillator levels and range, filter, envelope, vibrato, glide, poly mode, knob
// motions and pitch bend), but how a setting's number turns into hertz and seconds is an estimate from
// the SH-101, which the S-1 is modelled on: see APPROX. roland/aira/tools/calibrate_s1.py records an S-1
// to measure the real curves; put them here. Not played: arpeggio, shuffle, sub steps, effects, PWM by
// LFO or envelope, OSC DRAW, OSC CHOP, riser.
//
// The pattern objects (s1-pattern.js) are read step by step, so edits are heard as it plays.
import { length, perQuarter, tempoOf, voiceOf, soundShift, chordShifts } from './s1-pattern.js';

const span = (lo, hi) => (v) => lo * (hi / lo) ** (Math.max(0, Math.min(255, v)) / 255);
export const APPROX = {
  cutoff: span(20, 18000), attack: span(0.0015, 4), decay: span(0.002, 10), release: span(0.002, 10),   // Hz, seconds
  lfoRate: span(0.1, 30), glide: span(0.002, 2),
  envOctaves: 8, lfoFilterOctaves: 3, lfoPitchSemis: 12, resonance: 18,                                   // at full depth (resonance: dB)
};
// Motion CC -> the setting it moves (CC values are 0-127, settings 0-255).
const MOTION = { 3: 'LFO_RATE', 13: 'VCO_MOD_DEPTH', 15: 'VCO_PULSE_WIDTH', 19: 'VCO_PWM_LEVEL', 20: 'VCO_SAW_LEVEL', 21: 'VCO_SUB_LEVEL', 23: 'VCO_NOISE_LEVEL', 24: 'VCF_ENV_DEPTH', 25: 'VCF_MOD_DEPTH', 26: 'VCF_KEY_FOLLOW', 30: 'ENV_SUSTAIN', 71: 'VCF_RESONANCE', 72: 'ENV_RELEASE', 73: 'ENV_ATTACK', 74: 'VCF_CUTOFF', 75: 'ENV_DECAY' };
const hz = (n) => 440 * 2 ** ((n - 69) / 12);

// pats: () => [pattern]; bpm: (pattern) => tempo (default: the pattern's own); onStep(index, step);
// midi: { on(note, vel, at, ctx), off(note, at, ctx), panic() } or null.
export function createS1Player({ pats, bpm = tempoOf, onStep = () => {}, onStop = () => {}, midi = null, sound = () => true }) {
  let ctx = null, bus = null, timer = null, looping = -1, noiseBuf = null, held = new Map(), live = {}, bend = 0, lastPitch = null, gen = 0;
  const waves = new Map();

  function start() {
    ctx ??= new AudioContext(); ctx.resume();
    if (!noiseBuf) {
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
  }
  const newBus = () => { const b = ctx.createDynamicsCompressor(); b.threshold.value = -12; b.ratio.value = 8; const g = ctx.createGain(); g.gain.value = 0.5; g.connect(b).connect(ctx.destination); return g; };
  function pulse(width) {                                         // 0-255 -> 50% to 95% wide, in 16 sizes
    const w = Math.round(width / 17), duty = 0.5 + 0.45 * w / 15;
    if (!waves.has(w)) {
      const N = 64, re = new Float32Array(N), im = new Float32Array(N);
      for (let n = 1; n < N; n++) { re[n] = Math.sin(2 * Math.PI * n * duty) / (n * Math.PI); im[n] = (1 - Math.cos(2 * Math.PI * n * duty)) / (n * Math.PI); }
      waves.set(w, ctx.createPeriodicWave(re, im, { disableNormalization: true }));
    }
    return waves.get(w);
  }

  // One voice at MIDI pitch `pitch` (as heard). Returns { release(t), cutoff(v, t), bend(semis, t) }.
  function voice(h, pitch, vel, t, out, from = null) {
    const A = APPROX.attack(h.ENV_ATTACK), D = APPROX.decay(h.ENV_DECAY), S = (h.ENV_SUSTAIN ?? 0) / 255, R = APPROX.release(h.ENV_RELEASE);
    const env = ctx.createConstantSource(), amp = ctx.createGain(), f1 = ctx.createBiquadFilter(), f2 = ctx.createBiquadFilter(), mix = ctx.createGain();
    env.offset.setValueAtTime(0, t); env.offset.linearRampToValueAtTime(1, t + A); env.offset.setTargetAtTime(S, t + A, D / 4);
    const value = (x) => (x <= t ? 0 : x < t + A ? (x - t) / A : S + (1 - S) * Math.exp(-(x - t - A) / (D / 4)));
    const gated = h.VCA_ENV_MODE === 0, level = (vel / 127) * 0.35;
    amp.gain.setValueAtTime(0, t);
    if (gated) amp.gain.setTargetAtTime(level, t, 0.002);
    else { const g = ctx.createGain(); g.gain.value = level; env.connect(g).connect(amp.gain); }
    const srcs = [env], pitched = [];
    const osc = (set, semis, gain) => {
      if (!gain) return;
      const o = ctx.createOscillator(), g = ctx.createGain(); set(o);
      const f = hz(pitch + semis); o.frequency.setValueAtTime(from === null ? f : hz(from + semis), t);
      if (from !== null) o.frequency.setTargetAtTime(f, t, APPROX.glide(h.PORTAMENTO_TIME) / 4);
      o.detune.value = (h.FINE_TUNE - 128) * 100 / 128 * 12 + bend * 100;
      g.gain.value = gain / 255; o.connect(g).connect(mix); srcs.push(o); pitched.push(o);
    };
    osc((o) => o.setPeriodicWave(pulse(h.VCO_PULSE_WIDTH)), 0, h.VCO_PWM_LEVEL);
    osc((o) => { o.type = 'sawtooth'; }, 0, h.VCO_SAW_LEVEL);
    osc((o) => { if (h.VCO_SUB_TYPE === 0) o.setPeriodicWave(pulse(128)); else o.type = 'square'; }, h.VCO_SUB_TYPE === 2 ? -12 : -24, h.VCO_SUB_LEVEL);
    if (h.VCO_NOISE_LEVEL) { const n = ctx.createBufferSource(), g = ctx.createGain(); n.buffer = noiseBuf; n.loop = true; g.gain.value = h.VCO_NOISE_LEVEL / 255 * 0.6; n.connect(g).connect(mix); srcs.push(n); }
    mix.gain.value = 1 / Math.max(1, (h.VCO_PWM_LEVEL + h.VCO_SAW_LEVEL + h.VCO_SUB_LEVEL + h.VCO_NOISE_LEVEL) / 255);
    const key = (h.VCF_KEY_FOLLOW / 255) * (pitch - 60) * 100;
    const cut = (v) => Math.min(ctx.sampleRate / 2.2, APPROX.cutoff(v));
    for (const f of [f1, f2]) {
      f.type = 'lowpass'; f.frequency.setValueAtTime(cut(h.VCF_CUTOFF), t); f.detune.value = key;
      if (h.VCF_ENV_DEPTH) { const g = ctx.createGain(); g.gain.value = h.VCF_ENV_DEPTH / 255 * APPROX.envOctaves * 1200; env.connect(g).connect(f.detune); }
    }
    f1.Q.value = 0; f2.Q.value = h.VCF_RESONANCE / 255 * APPROX.resonance;
    if (h.VCO_MOD_DEPTH || h.VCF_MOD_DEPTH) {
      const l = ctx.createOscillator(); l.type = 'triangle'; l.frequency.value = APPROX.lfoRate(h.LFO_RATE); srcs.push(l);
      if (h.VCO_MOD_DEPTH) { const g = ctx.createGain(); g.gain.value = (h.VCO_MOD_DEPTH / 255) ** 2 * APPROX.lfoPitchSemis * 100; l.connect(g); pitched.forEach((o) => g.connect(o.detune)); }
      if (h.VCF_MOD_DEPTH) { const g = ctx.createGain(); g.gain.value = h.VCF_MOD_DEPTH / 255 * APPROX.lfoFilterOctaves * 1200; l.connect(g); g.connect(f1.detune); g.connect(f2.detune); }
    }
    mix.connect(f1).connect(f2).connect(amp).connect(out);
    srcs.forEach((s) => s.start(t));
    srcs[0].onended = () => amp.disconnect();
    return {
      release(x) {
        x = Math.max(x, t + 0.001);
        const v = value(x);
        env.offset.cancelScheduledValues(x);
        if (x < t + A) env.offset.linearRampToValueAtTime(v, x); else env.offset.setValueAtTime(v, x);   // the attack was cut short
        env.offset.setTargetAtTime(0, x, R / 4);
        if (gated) amp.gain.setTargetAtTime(0, x, 0.003);
        srcs.forEach((s) => s.stop(x + (gated ? 0.05 : R * 1.5 + 0.05)));
      },
      cutoff(v, x) { for (const f of [f1, f2]) f.frequency.setTargetAtTime(cut(v), x, 0.005); },
      bend(semis, x) { pitched.forEach((o) => o.detune.setTargetAtTime((h.FINE_TUNE - 128) * 100 / 128 * 12 + semis * 100, x, 0.003)); },
    };
  }

  // A step's note: chord mode adds voices; Mono and Unison cut the note before.
  function noteOn(p, h, note, vel, t) {
    const mono = h.ASSIGN_MODE === 0 || h.ASSIGN_MODE === 1, pitch = note + soundShift(p);
    let from = null;
    if (mono) {
      const legato = held.size > 0;
      for (const [n, x] of held) { x.vs.forEach((v) => v.release(t)); if (!x.off) midi?.off(n, t, ctx); held.delete(n); }
      if (lastPitch !== null && (h.PORTAMENTO_MODE === 1 || (h.PORTAMENTO_MODE === 2 && legato))) from = lastPitch;
    }
    lastPitch = pitch;
    const vs = sound() ? chordShifts(p).map((c) => voice(h, pitch + c, vel, t, bus, from)) : [];
    midi?.on(note, vel, t, ctx);
    return { vs, tied: false };
  }

  function stop() {
    clearInterval(timer); timer = null; gen++;
    if (bus) { const b = bus; b.gain.setTargetAtTime(0, ctx.currentTime, 0.01); setTimeout(() => b.disconnect(), 120); bus = null; }
    for (const x of held.values()) x.vs.forEach((v) => v.release(ctx.currentTime + 0.1));
    held = new Map(); looping = -1; midi?.panic(); onStop();
  }

  function play(from, one = false, fromStep = 0) {
    if (timer) stop();
    if (!pats()?.[from]) return;
    start(); bus = newBus(); looping = one ? from : -1; held = new Map(); lastPitch = null; bend = 0; live = {};
    const me = ++gen;
    let pi = from, s = fromStep, t = ctx.currentTime + 0.08, cur = null;
    const tick = () => {
      while (t < ctx.currentTime + 0.12) {
        const list = pats(), p = list[pi];
        if (!p) {
          for (const x of held.values()) if (x.tied) x.vs.forEach((v) => v.release(t));
          clearInterval(timer); setTimeout(() => { if (gen === me) stop(); }, Math.max(0, (t - ctx.currentTime) * 1000) + 600); return;
        }
        const n = length(p); if (s >= n) { s = 0; if (!one) { pi++; continue; } }
        if (cur !== p) { cur = p; live = {}; bend = 0; }
        const sd = 60 / bpm(p) / perQuarter(p), step = p.steps[s], at = t;
        for (let k = 0; k < 8; k++) {
          const m = p.motion[s * 8 + k]; if (!m) continue;
          const x = at + k * sd / 8;
          m.m.forEach((v, i) => { const key = MOTION[p.head[`MOTION_CC${i + 1}`]]; if (v < 0 || !key) return; live[key] = v * 255 / 127; if (key === 'VCF_CUTOFF') for (const y of held.values()) y.vs.forEach((z) => z.cutoff(live[key], x)); });
          if (m.pb !== -32768) { bend = m.pb / 8192 * p.head.VCO_BEND_SENS / 10; for (const y of held.values()) y.vs.forEach((z) => z.bend(bend, x)); }
        }
        const h = { ...p.head, ...live };
        for (const [note, x] of held) if (!x.tied || voiceOf(step, note) < 0) { if (x.tied) { x.vs.forEach((v) => v.release(at)); midi?.off(note, at, ctx); } held.delete(note); }
        const plays = step.prob >= 10 || Math.random() * 10 < step.prob;
        const after = s + 1 < n ? p.steps[s + 1] : (one ? p : list[pi + 1])?.steps[0];
        for (const e of step.v) {
          if (!e) continue;
          let x = held.get(e.note);
          if (!x) { if (!plays) continue; x = noteOn(p, h, e.note, e.vel, at); held.set(e.note, x); }
          x.tied = e.gate === 100 && voiceOf(after, e.note) >= 0;
          if (!x.tied) { const end = at + Math.max(0.01, e.gate / 100 * sd); x.vs.forEach((v) => v.release(end)); midi?.off(e.note, end, ctx); x.off = true; x.vs = x.vs.map((v) => ({ ...v, release() {} })); }
        }
        const shown = [pi, s];
        setTimeout(() => { if (gen === me && timer) onStep(...shown); }, Math.max(0, (at - ctx.currentTime) * 1000));
        t += sd; s++;
      }
    };
    timer = setInterval(tick, 25); tick();
  }

  // One short note with a pattern's sound, for clicks in the editor.
  function blip(p, note, vel = 100) {
    start();
    const out = newBus(), t = ctx.currentTime + 0.01;
    if (sound()) for (const c of chordShifts(p)) voice(p.head, note + soundShift(p) + c, vel, t, out).release(t + 0.18);
    midi?.on(note, vel, t, ctx); midi?.off(note, t + 0.18, ctx);
    setTimeout(() => out.disconnect(), 2500);
  }

  return { play, stop, blip, get playing() { return !!timer; }, get looping() { return looping; } };
}
