// Maschine2MIDI song preview: the MIDI file's tracks played in the browser with the EP_GM sound
// set's General MIDI samples (GeneralUser GS multisamples with sustain loops; teenage-engineering/ep/pack/EP_GM/).
// Instruments play their program's multisample at the real note; drum tracks play the EP_GM kit
// sound for each GM drum note. Notes are scheduled a little ahead of time, as in Rhythm2EP.
import { audio, decodeSample, playNote } from '../../../../teenage-engineering/ep/js/e2m/player.js?v=20261207m';

const PACK = '../../../teenage-engineering/ep/pack/EP_GM/';
let index = null;                                  // { inst: Map program -> file, drums: Map note -> file, kits: Map GS program -> Map note -> file }
const samples = new Map();                         // file -> Promise of a decoded sample

export async function loadIndex() {
  if (index) return index;
  const [m, d] = await Promise.all([
    fetch('../../../teenage-engineering/ep/data/epgm-manifest.json').then((r) => r.json()),
    fetch('../../../teenage-engineering/ep/data/epgm-drums.json').then((r) => r.json()),
  ]);
  const inst = new Map(m.instruments.map((i) => [i.program, i.file]));
  const drums = new Map();
  const kits = new Map();
  for (const k of d.kits) {
    kits.set(k.gs_program, new Map(k.sounds.map((s) => [s.note, s.file])));
    for (const s of k.sounds) if (!drums.has(s.note)) drums.set(s.note, s.file);   // Std kit first
  }
  index = { inst, drums, kits };
  return index;
}

export const sample = (file) => {
  if (!samples.has(file)) {
    samples.set(file, fetch(PACK + encodeURI(file))
      .then((r) => { if (!r.ok) throw new Error(`${file} not found`); return r.arrayBuffer(); })
      .then((b) => decodeSample(new Uint8Array(b))));
  }
  return samples.get(file);
};

// The EP_GM file for one note of a track (null: nothing to play it with). A drum track with a kit
// (its GS program, 0 Standard ... 48 Orchestra) plays that EP_GM kit's sound when it has one.
function fileFor(track, note) {
  if (track.kind === 'drums') return index.kits.get(track.kit)?.get(note) ?? index.drums.get(note) ?? null;
  return index.inst.get(track.gmProgram ?? 1) ?? null;           // no program change: piano
}

// The EP_GM file for a sound-table choice: { drum } or { program } (null program: piano).
export async function gmFileForChoice(c) {
  await loadIndex();
  if (c.drum != null) return index.drums.get(c.drum) ?? null;
  return index.inst.get(c.program ?? 1) ?? null;
}

// result: projectToMidi()'s result. opts: { tempo, from (seconds), solo (track key or null),
// onPosition(seconds), onEnd(), pick, load }. pick(track, note) -> { file, pitched } or null, and
// load(item) -> Promise of a decoded sample, let a page play other samples (MIDI2Maschine: the
// MaschineGM pack); pick returning undefined falls back to the EP_GM sample.
export class SongPreview {
  constructor() { this.song = null; }
  get playing() { return !!this.song; }

  async start(result, { tempo = 120, from = 0, solo = null, onPosition, onEnd, pick, load } = {}) {
    this.stop();
    await loadIndex();
    const secs = (tick) => (tick / result.ppq) * 60 / tempo;
    const list = [];
    for (const t of result.tracks) {
      if (solo != null && t.key !== solo) continue;
      for (const e of t.events) {
        let how = pick?.(t, e.note);
        if (how === undefined) { const file = fileFor(t, e.note); how = file && { file, pitched: t.kind !== 'drums' }; }
        if (how) list.push({ at: secs(e.tick), dur: secs(e.dur), note: e.note, vel: e.vel, ...how });
      }
    }
    list.sort((a, b) => a.at - b.at);
    if (!list.length) return false;
    const get = (x) => (x.own && load ? load(x) : sample(x.file));
    await Promise.all([...new Map(list.map((x) => [x.file, x])).values()].map(get));
    const ac = audio();
    const out = ac.createGain();
    out.gain.value = 0.5;
    const comp = ac.createDynamicsCompressor();
    comp.threshold.value = -14;
    out.connect(comp).connect(ac.destination);
    let end = secs(result.beats * result.ppq);
    let start = from;
    if (solo != null) {                                          // a track on its own: from its first note
      start = Math.max(from, list[0].at - 0.05);
      end = Math.min(end, list[list.length - 1].at + list[list.length - 1].dur + 1);
    }
    const idx = list.findIndex((x) => x.at >= start);
    this.song = { get, list, idx: idx < 0 ? list.length : idx, t0: ac.currentTime + 0.15 - start, out, end, onPosition, onEnd, solo };
    this.song.timer = setInterval(() => this.tick(), 50);
    return true;
  }

  tick() {
    const s = this.song;
    const ac = audio();
    const pos = ac.currentTime - s.t0;
    const horizon = pos + 0.4;
    while (s.idx < s.list.length && s.list[s.idx].at < horizon) {
      const x = s.list[s.idx++];
      s.get(x).then((smp) => {
        if (this.song !== s) return;
        const when = Math.max(s.t0 + x.at, ac.currentTime);
        playNote(smp, { note: x.note, vel: x.vel, dur: Math.max(0.05, x.dur) }, when, { pitched: x.pitched, root: 60 }, s.out);
      });
    }
    s.onPosition?.(Math.max(0, pos));
    if (pos > s.end + 0.5) { const done = s.onEnd; this.stop(); done?.(); }
  }

  stop() {
    const s = this.song;
    if (!s) return;
    clearInterval(s.timer);
    s.out.disconnect();
    this.song = null;
  }
}
