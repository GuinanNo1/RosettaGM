// RhythmDECK's player: js/player.js with every track a Circuit Rhythm sample track. Each hit plays
// its sample at its step's note, through the track's eight macros (the track's settings, or the
// values recorded on the step: Tune, Start, Length, Slope, Distortion, HP / LP filter, Resonance),
// its playback mode (One Shot, Gated, Loop), Reverse and Choke, then the project mixer (levels,
// pans, sends, reverb, delay, side chains from any track).
//
// Measured on the hardware (docs/circuit-rhythm-calibration.md, 19 Dec 2026, and calibration set
// 9): Tune (0.2 semitone a step), Start and Length (linear across the sample), Slope, the HP and
// LP cutoffs, Resonance (LP only), velocity and level (linear amplitude), pan (linear balance),
// sends (linear). Distortion still uses the Tracks drums' drive (its level and THD are measured
// but not fitted yet).
import { Player } from '../player.js?v=20261219rc';
import { drumDrive } from '../pw/mixlaws.js?v=20261203drum';
import { rhythmTuneSemis } from '../c2c/macros.js';

export const MACRO_KEYS = ['tune', 'start', 'length', 'slope', 'distortion', 'hp', 'lp', 'resonance'];
export const MACRO_DEFAULTS = [64, 0, 127, 64, 0, 0, 127, 0];
export const PLAYBACK_MODES = ['One Shot', 'Gated', 'Loop'];

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
// Piecewise-linear in log space: [[x, y], ...] sorted by x, y > 0.
function logInterp(pts, x) {
  if (x <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    if (x <= pts[i][0]) {
      const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
      return Math.exp(Math.log(y0) + (Math.log(y1) - Math.log(y0)) * (x - x0) / (x1 - x0));
    }
  }
  return pts[pts.length - 1][1];
}
// Slope below 64: seconds to fall 30 dB (calibration set 9; the 19 Dec 2026 takes agree: 48 a
// gentle fade, 32 gone by about 0.9 s, 16 about 0.2 s, 0 a ~50 ms click).
const SLOPE_FADE = [[0, 0.031], [8, 0.092], [16, 0.163], [24, 0.314], [32, 0.643], [40, 1.341], [48, 2.7]];
// Slope above 96: a fade-in (19 Dec 2026: 64-96 flat, 112 about 0.2 s, 127 slow: -9 dB at 0.2 s,
// -1 dB at 1 s). Seconds of a linear ramp to full.
const SLOPE_ATTACK = [[96, 0.001], [104, 0.08], [112, 0.2], [120, 0.5], [127, 1]];
export const slopeFade = (v) => (v >= 48 ? null : logInterp(SLOPE_FADE, v));
export const slopeAttack = (v) => (v <= 96 ? 0 : logInterp(SLOPE_ATTACK, v));
// Track filters, -3 dB corners on white noise (19 Dec 2026, docs/circuit-rhythm-calibration.md):
// LP Hz ~ 420 * 2^((v - 64) / 11), HP Hz ~ 707 * 2^((v - 64) / 10.7); HP below ~32 does nothing.
export const hpHz = (v) => (v < 32 ? null : clamp(707 * 2 ** ((v - 64) / 10.7), 20, 20000));
export const lpHz = (v) => (v >= 127 ? null : clamp(420 * 2 ** ((v - 64) / 11), 20, 20000));
// Resonance (LP only): the peak at the LP corner in dB (32 +2.5, 64 +6, 96 +12, 127 +28 measured;
// capped at +24 here). Web Audio's low-pass Q is that peak in dB; -3 dB with none (Butterworth).
const RES_DB = [[0, -3], [32, 2.5], [64, 6], [96, 12], [127, 24]];
export function resonanceQ(v) {
  v = clamp(v, 0, 127);
  for (let i = 1; i < RES_DB.length; i++) if (v <= RES_DB[i][0]) { const [x0, y0] = RES_DB[i - 1], [x1, y1] = RES_DB[i]; return y0 + (y1 - y0) * (v - x0) / (x1 - x0); }
  return 24;
}

export class RhythmPlayer extends Player {
  constructor() {
    super();
    this.tracks = null;      // per track: { macros: [8], mode, reverse, choke }
    this.live = Array.from({ length: 8 }, () => ({}));   // macro values set live (Record mode)
    this.reversed = new WeakMap();
  }
  // rmix: { tracks: [8 x { level, pan, reverb, delay, sidechain, macros, mode, reverse, choke }],
  //   reverb, delay, bypass, filter, tempo } (js/rd/rproject.js rhythmMix), or null.
  setProject(rmix) {
    if (!this.ctx) { this.pendingProject = [rmix]; this.mix = rmix; this.tracks = rmix?.tracks ?? null; return; }
    this.pendingProject = null;
    this.mix = rmix;
    this.tracks = rmix?.tracks ?? null;
    this.mixer.apply(rmix);
    this.synths = [null, null];
  }
  ensure() {
    if (!this.ctx) {
      super.ensure();
      this.synths = [null, null];
    }
    return this.ctx;
  }
  stop() {
    super.stop();
    this.live = Array.from({ length: 8 }, () => ({}));
  }

  // Recorded and live knob movements: macros change the hits that follow; levels, pans and sends
  // go to the mixer.
  automate(e, at) {
    if (!this.mix) return;
    if (!e.live && this.holdKeys?.has(`${e.track}:${e.autoKey}`)) return;
    const k = MACRO_KEYS.indexOf(e.autoKey);
    if (k >= 0) { if (e.live) this.live[e.track][e.autoKey] = e.value; return; }
    this.mixer.automate(e.track, e.autoKey, e.value, at);
  }

  reverseOf(buf) {
    let r = this.reversed.get(buf);
    if (r) return r;
    r = this.ctx.createBuffer(buf.numberOfChannels, buf.length, buf.sampleRate);
    for (let c = 0; c < buf.numberOfChannels; c++) r.getChannelData(c).set(buf.getChannelData(c).slice().reverse());
    this.reversed.set(buf, r);
    return r;
  }

  // One hit: e = { t, d, track, note (MIDI, 60 = the sample's own pitch), vel, part ('s<slot>'),
  // auto? (the step's recorded macros) }.
  drum(e, at) {
    const ctx = this.ctx;
    let buf = this.drumBuffers.get(e.part);
    if (!buf) return;
    const tr = this.tracks?.[e.track] ?? { macros: MACRO_DEFAULTS, mode: 0, reverse: false, choke: false };
    const m = {};
    MACRO_KEYS.forEach((key, k) => { m[key] = this.live[e.track][key] ?? e.auto?.[key] ?? tr.macros[k]; });
    const mode = e.mode ?? tr.mode;
    if (tr.reverse) buf = this.reverseOf(buf);
    // Each track plays one sound at a time; Choke also cuts the other choked tracks.
    const cut = (v) => { if (v && v.end > at) { try { v.gain.gain.cancelScheduledValues(at); v.gain.gain.setTargetAtTime(0, at, 0.006); v.src.stop(at + 0.05); } catch { /* ended */ } v.end = at; } };
    this.lastVoice ??= [];
    cut(this.lastVoice[e.track]);
    if (tr.choke) this.tracks?.forEach((o, t) => { if (t !== e.track && o.choke) cut(this.lastVoice[t]); });
    if (!this.mutes[e.track]) this.mixer.trigger(e.track, at);

    const semis = clamp((e.note ?? 60) - 60 + rhythmTuneSemis(m.tune), -36, 36);
    const rate = 2 ** (semis / 12);
    const offset = buf.duration * (m.start / 127);
    const span = Math.max(0.005, Math.min(buf.duration - offset, buf.duration * Math.max(1, m.length) / 127));
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    // Chain: source -> HP -> LP -> distortion -> gain (velocity, slope) -> track strip.
    let node = src;
    const hp = hpHz(m.hp);
    if (hp) { const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = Math.min(hp, ctx.sampleRate / 2.1); f.Q.value = 0.707; node.connect(f); node = f; }
    const lp = lpHz(m.lp);
    if (lp || m.resonance > 0) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = Math.min(lp ?? 20000, ctx.sampleRate / 2.1); f.Q.value = resonanceQ(m.resonance); node.connect(f); node = f; }
    const drive = drumDrive(m.distortion);
    if (drive > 0) { const sh = ctx.createWaveShaper(); sh.curve = tanh(drive); sh.oversample = '2x'; node.connect(sh); node = sh; }
    const g = ctx.createGain();
    const peak = (e.vel / 127) * 0.9;
    const atk = slopeAttack(m.slope);
    g.gain.setValueAtTime(atk ? 0 : peak, at);
    if (atk) g.gain.linearRampToValueAtTime(peak, at + atk);
    const fade = slopeFade(m.slope);
    if (fade) g.gain.setTargetAtTime(0, at, fade / 3.45);   // -30 dB at `fade`
    node.connect(g).connect(this.trackGains[e.track]);
    let end;
    if (mode === 2) {
      // Loop: start to start + length, round and round until the gate ends.
      src.loop = true;
      src.loopStart = offset;
      src.loopEnd = offset + span;
      src.start(at, offset);
      end = at + Math.max(0.01, e.d);
    } else {
      src.start(at, offset, span);
      end = at + span / rate;
      if (mode === 1 && e.d > 0) end = Math.min(end, at + e.d);
    }
    // Gated and Loop: a short release after the gate (Slope clockwise makes it longer).
    const rel = mode ? Math.max(0.008, atk / 2) : 0.004;
    if (mode || end < at + span / rate) { g.gain.setTargetAtTime(0, end, rel / 3); src.stop(end + rel * 2 + 0.02); } else src.stop(end + 0.02);
    const v = { src, gain: g, end };
    this.voices.push(v);
    this.lastVoice[e.track] = v;
  }
}

const curves = new Map();
function tanh(drive) {
  const key = drive.toFixed(2);
  if (curves.has(key)) return curves.get(key);
  const n = 2048, c = new Float32Array(n);
  for (let i = 0; i < n; i++) c[i] = Math.tanh(drive * ((i / (n - 1)) * 2 - 1)) / Math.tanh(drive);
  curves.set(key, c);
  return c;
}
