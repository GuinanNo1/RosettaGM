// RhythmDECK's resampling (0.14): one track's pattern, pattern chain or scene played into a sample, which the
// waveform editor edits before it is saved to a slot. The sound is the player's own (rplayer.js drum())
// in an OfflineAudioContext. Level, pan, sends and side chain are left out: they belong to the track that
// will play the sample, and would count twice. Recorded level movements stay in, against the track's level.
import { renderSong, PPQ, STEP_TICKS, RATE_LABELS } from '../song.js?v=20261218rd';
import { RhythmPlayer } from './rplayer.js?v=20261227b';
import { rhythmMix, ROW } from './rproject.js?v=20270103t';
import { RATE, peakOf, toDb, soundBounds } from './wave.js?v=20261224w';

export const TAKE = 'take';               // the waveform editor's slot for a recording not saved yet
export const MAX_TAKE = 32;               // seconds: the Rhythm's longest sample
const FULL = 0.9;                         // what rplayer.js gives a full-scale sample at velocity 127
const CUT_FADE = 0.003;                   // seconds: a sound still going at the end would click
const MAX_UNDO = 30;

// What can be recorded of track t. pattern: the one on screen. [{ id, label, name (for the sample), def }]
export function takeChoices(pp, t, pattern) {
  const out = [], c = pp.sel[t], sc = pp.scene;
  for (let p = 0; p < 8; p++) if (p === pattern || pp.patternHasNotes(t, p)) out.push({ id: `p${p}`, from: p, to: p, label: `Pattern ${p + 1}`, name: `T${t + 1} Pattern ${p + 1}`, def: p === pattern });
  if (c.end > c.start) out.push({ id: 'chain', from: c.start, to: c.end, label: `Patterns ${c.start + 1}–${c.end + 1}, as chained now`, name: `T${t + 1} Patt ${c.start + 1}-${c.end + 1}` });
  for (let i = 0; i < 16; i++) if (pp.sceneStored(i) || (i === sc && !pp.custom)) out.push({ id: `s${i}`, scene: i, label: `Scene ${i + 1}`, name: `T${t + 1} Scene ${i + 1}` });
  return out;
}

// A pattern as long as the recording, so it starts again in time: { steps, rate, text }, or null when 32 steps are
// too few. 1/16 first, then slower, then faster steps.
export function fitPattern(ticks) {
  for (const rate of [3, 5, 7, 4, 6, 2, 1, 0]) {
    const steps = ticks / STEP_TICKS[rate];
    if (Number.isInteger(steps) && steps >= 1 && steps <= 32) return { steps, rate, text: `${steps} step${steps > 1 ? 's' : ''} at ${RATE_LABELS[rate]}` };
  }
  return null;
}

// The hits and level movements of a choice: { length (seconds), ticks, events }.
export function takeEvents(pp, t, what) {
  const song = { ...pp.song, swing: pp.swing };
  let order = [what.scene];
  if (what.scene == null) {
    // The other tracks play the same patterns with no hits, so the track alone sets the length.
    const quiet = pp.song.tracks[t].patterns.map((p) => ({ ...p, locks: null, steps: p.steps.map((x) => ({ ...x, hits: [] })) }));
    song.tracks = pp.song.tracks.map((tr, i) => (i === t ? tr : { ...tr, patterns: quiet }));
    song.scenes = [{ index: 0, used: true, mask: 0, chains: song.tracks.map(() => ({ start: what.from, end: what.to })) }];
    order = [0];
  }
  const r = renderSong(song, { order, swing: true, chance: 'keep' });
  const sec = (tick) => (tick / PPQ) * (60 / pp.tempo), rows = pp.rows(), choke = !!rows[t][ROW.choke];
  const events = [];
  // Tracks that share Choke cut each other, so theirs are needed too (unheard).
  for (const h of r.hits) if (h.sample != null && (h.track === t || (choke && rows[h.track][ROW.choke]))) events.push({ t: sec(h.tick), d: sec(h.dur), track: h.track, note: h.note, vel: h.vel, part: `s${h.sample}`, sample: h.sample, auto: h.auto });
  for (const a of r.autos) if (a.track === t && a.key === 'level') events.push({ t: sec(a.tick), level: a.value });
  return { length: sec(r.length), ticks: r.length, events };
}
export const takeHits = (ev, t, has) => ev.events.filter((e) => e.track === t && has(e.sample)).length;

// Record it: { x (48 kHz mono), db (how far it was turned down to fit, or 0) }, or null when it is silent.
// ring: go on after the end until the last sound is over.
export async function renderTake(pp, t, what, { ring = false } = {}) {
  const { length, events } = takeEvents(pp, t, what);
  const end = Math.min(length, MAX_TAKE), n = Math.round(end * RATE);
  const ctx = new OfflineAudioContext(1, Math.max(1, ring ? MAX_TAKE * RATE : n), RATE);
  const player = new RhythmPlayer();
  player.ctx = ctx;
  player.tracks = rhythmMix(pp.proj, pp.tempo).tracks;
  player.mixer = { trigger() {} };        // no side chain
  player.voices = [];
  player.trackGains = Array.from({ length: 8 }, () => ctx.createGain());
  const level = player.trackGains[t].gain, own = player.tracks[t].level || 127;
  player.trackGains[t].connect(ctx.destination);
  for (const slot of new Set(events.filter((e) => e.part).map((e) => e.sample))) {
    const data = pp.sampleBytes(slot);
    if (data) try { player.drumBuffers.set(`s${slot}`, await ctx.decodeAudioData(data)); } catch { /* not readable: silent, as when it plays */ }
  }
  for (const e of events) {
    if (e.t >= end) continue;
    if (e.level != null) level.setTargetAtTime(e.level / own, e.t, 0.004); else player.drum(e, e.t);
  }
  let x = (await ctx.startRendering()).getChannelData(0);
  const sound = soundBounds(x);
  if (!sound) return null;
  // Never shorter than the pattern, so it still loops in time.
  if (ring) x = x.slice(0, Math.max(n, sound[1]));
  const peak = peakOf(x) / FULL, g = (peak > 1 ? 0.99 / peak : 1) / FULL;
  for (let i = 0; i < x.length; i++) x[i] *= g;
  const f = Math.min(x.length, Math.round(CUT_FADE * RATE));
  for (let i = 1; i <= f; i++) x[x.length - i] *= (i - 1) / f;
  return { x, db: peak > 1 ? toDb(0.99 / peak) : 0 };
}

// A recording being edited, with its own undo: it is in no slot yet.
export class Take {
  // at: { entry (its project), track, ticks, tempo, pattern (or null) }, for putting it back on a track.
  constructor({ bytes, name, from, at }) { Object.assign(this, { bytes, name, from, at, first: bytes, undoList: [], redoList: [] }); }
  set(bytes) {
    this.undoList.push(this.bytes);
    if (this.undoList.length > MAX_UNDO) this.undoList.shift();
    this.redoList.length = 0;
    this.bytes = bytes;
  }
  get edited() { return this.bytes !== this.first; }
  history(redo) {
    const [from, to] = redo ? [this.redoList, this.undoList] : [this.undoList, this.redoList];
    if (!from.length) return false;
    to.push(this.bytes);
    this.bytes = from.pop();
    return true;
  }
}
