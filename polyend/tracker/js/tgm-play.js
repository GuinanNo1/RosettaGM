// SPDX-License-Identifier: MPL-2.0
// Plays TrackerGM instruments in the browser as the Tracker would: the same cut samples and loops, one voice a track,
// the step's volume and the instrument's pan and release. Used by the TrackerGM page and MIDI2Tracker's preview.
import { pointToFrame } from './ptfile.js?v=20261224t';
import { volumeGain, kitNote, PACK_REF, volumeFor } from './tgm.js?v=20261224a';
import { gateTicks } from './m2tr-core.js?v=20261224a';

const RATE = 44100;
let ac = null;
export function audio() { ac ??= new AudioContext(); if (ac.state === 'suspended') ac.resume(); return ac; }

// The files, fetched once: 'inst/…' is an EP_GM sound, 'kits/…' a TrackerGM kit. Paths are from a page in polyend/tracker/*/.
const files = new Map();
export function getFile(file) {
  if (!files.has(file)) {
    const url = (file.startsWith('kits/') ? '../pack/' : '../../../teenage-engineering/ep/pack/EP_GM/') + file.split('/').map(encodeURIComponent).join('/');
    const p = fetch(url).then((r) => { if (!r.ok) throw new Error(`${file} could not be loaded.`); return r.arrayBuffer(); }).then((b) => new Uint8Array(b));
    p.catch(() => files.delete(file));
    files.set(file, p);
  }
  return files.get(file);
}

/** A sound from loadSounds() (or cutZone / cutKit with its instrument) ready to play. */
export function toVoice(sound) {
  const buf = audio().createBuffer(1, sound.audio.length, RATE), ch = buf.getChannelData(0);
  for (let i = 0; i < ch.length; i++) ch[i] = sound.audio[i] / 32768;
  return { buf, loop: sound.loop, slices: sound.slices?.map((p) => pointToFrame(p, sound.audio.length)), ins: sound.ins, tune: (sound.ins.tune ?? 0) + (sound.ins.tuneResample ?? 0) };
}

/** Starts a note at `when`; gm: a kit's drum. Returns stop(at, fade) */
export function startNote(v, { note, gm, volume }, when, out) {
  const src = ac.createBufferSource(), g = ac.createGain(), pan = ac.createStereoPanner();
  src.buffer = v.buf;
  pan.pan.value = ((v.ins.panning ?? 50) - 50) / 50;
  g.gain.setValueAtTime(volumeGain(volume), when);
  src.connect(g).connect(pan).connect(out);
  if (gm != null) {
    const i = kitNote(gm) - 24, from = v.slices[i], to = v.slices[i + 1] ?? v.buf.length;
    src.start(when, from / RATE, (to - from) / RATE);
  } else {
    src.playbackRate.value = 2 ** ((note + v.tune - 60) / 12);
    if (v.loop) { src.loop = true; src.loopStart = v.loop[0] / RATE; src.loopEnd = v.loop[1] / RATE; }
    src.start(when);
  }
  let end = Infinity;
  return (at, fade) => {
    if (at >= end) return;
    end = at;
    g.gain.cancelScheduledValues(at); g.gain.setValueAtTime(volumeGain(volume), at); g.gain.linearRampToValueAtTime(0, at + fade);
    src.stop(at + fade + 0.01);
  };
}
const releaseOf = (v) => Math.max(0.004, (v.ins.envelope?.[0]?.release ?? 0) / 1000);

export function output(level = 0.6) {
  const g = audio().createGain(), c = ac.createDynamicsCompressor();
  g.gain.value = level;
  c.threshold.value = -4; c.ratio.value = 12; c.knee.value = 3; c.attack.value = 0.002; c.release.value = 0.12;
  g.connect(c).connect(ac.destination);
  return g;
}

/** What an arrangement plays, in seconds: [{ at, track, step, cell }], and the time of each step. */
export function timeline(r) {
  const times = new Float64Array(r.steps + 1), change = new Map(r.tempos.map((x) => [x.step, x.value * 2]));
  let sec = 15 / r.tempo;
  for (let s = 0; s < r.steps; s++) { if (change.has(s)) sec = 15 / change.get(s); times[s + 1] = times[s] + sec; }
  const list = r.cells.flatMap((t, track) => [...t.values()].map((cell) => ({ track, cell, at: times[cell.step] + ((times[cell.step + 1] - times[cell.step]) * cell.micro) / 48, sec: times[cell.step + 1] - times[cell.step] })));
  return { list: list.sort((a, b) => a.at - b.at), times };
}

/** Plays an arrangement; voices: one per planned instrument. */
export class SongPlayer {
  start(r, plan, voices, { from = 0, onStep, onEnd } = {}) {
    this.stop();
    const { list, times } = timeline(r), first = list.findIndex((x) => x.at >= from - 0.001), out = output();
    const s = this.song = { list, times, i: first < 0 ? list.length : first, t0: audio().currentTime + 0.12 - from, out, held: Array(8).fill(null), step: 0, plan, voices, onStep, onEnd };
    s.timer = setInterval(() => this.tick(), 40);
    this.tick();
  }
  tick() {
    const s = this.song, pos = ac.currentTime - s.t0;
    while (s.i < s.list.length && s.list[s.i].at < pos + 0.35) {
      const x = s.list[s.i++], when = Math.max(ac.currentTime, s.t0 + x.at), h = s.held[x.track], c = x.cell;
      if (c.off) { h?.stop(when, releaseOf(h.v)); s.held[x.track] = null; continue; }
      h?.stop(when, 0.003);                                            // one voice a track: the next note ends this one
      const v = s.voices[s.plan.of(c)], stop = startNote(v, { note: c.note, gm: c.gm, volume: c.volume }, when, s.out);
      s.held[x.track] = { v, stop };
      if (c.gate !== undefined) { stop(when + (gateTicks(c.gate) / 48) * x.sec, releaseOf(v)); s.held[x.track] = null; }
    }
    while (s.step < s.times.length - 1 && s.times[s.step + 1] <= pos) s.step++;
    if (pos >= 0) s.onStep?.(s.step);
    if (pos > s.times.at(-1) + 0.4) { const done = s.onEnd; this.stop(); done?.(); }
  }
  stop() {
    const s = this.song;
    if (!s) return;
    clearInterval(s.timer);
    s.out.disconnect();
    this.song = null;
  }
}
/** One sound on its own, as a chord-free phrase: [{ at, dur, note | gm }] in seconds. Returns stop(). */
export function playPhrase(v, notes, gain, onEnd) {
  const out = output(), t0 = audio().currentTime + 0.05;
  for (const n of notes) { const stop = startNote(v, { ...n, volume: volumeFor(gain - PACK_REF + 6) }, t0 + n.at, out); if (n.dur) stop(t0 + n.at + n.dur, releaseOf(v)); }
  const timer = setTimeout(() => { out.disconnect(); onEnd(); }, (Math.max(...notes.map((n) => n.at + (n.dur ?? 0.5))) + 1.2) * 1000);
  return () => { clearTimeout(timer); out.disconnect(); };
}
