// Seqtrak2MIDI core: read every reachable pattern of a connected SEQTRAK's current project, then turn it
// into a song for the shared MIDI writer (novation/circuit/js/midiwrite.js). No DOM here, so Node tests
// can drive it with tests/fake-seqtrak.js.
//
// The only messages that leave are reads (isReadOnly) and Pattern Select (30 5p 0F, isPatternSelect).
// Pattern Select changes which pattern a track shows, not its notes; every track is put back as found,
// and each selection is read back before its pattern is read (seqtrak-docs: a selection the unit can't
// reach is silently clamped, so a read without the check could read the wrong pattern).
import {
  TRACKS, IDENTITY_REQUEST, paramRequest, patternSelect, isReadOnly, isPatternSelect, parse, hex,
  int7, packedString, parseStep, parseEvent, parseScene,
} from './stk-sysex.js?v=20261215a';

export const S2M_VERSION = '0.1';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- The MIDI link ----------
export class Link {
  constructor(input, output) {
    this.input = input; this.output = output;
    this.raw = []; this.waiters = []; this.t0 = Date.now();
    this.counts = { sent: 0, received: 0, noReply: 0, selects: 0 };
    input.onmidimessage = (e) => this.receive(e.data);
  }
  send(msg) {
    if (!isReadOnly(msg) && !isPatternSelect(msg)) throw new Error(`Refused to send: ${hex(msg)}`);
    this.raw.push({ t: Date.now() - this.t0, dir: 'out', hex: hex(msg) });
    this.counts.sent++;
    this.output.send(msg);
  }
  receive(data) {
    if (data[0] >= 0xF8) return;                          // clock, active sensing
    this.counts.received++;
    this.raw.push({ t: Date.now() - this.t0, dir: 'in', hex: hex(data) });
    const p = parse(data);
    const i = this.waiters.findIndex((w) => w.match(p));
    if (i >= 0) { const [w] = this.waiters.splice(i, 1); w.resolve(p); }
  }
  wait(match, ms) {
    return new Promise((resolve) => {
      const w = { match, resolve };
      this.waiters.push(w);
      setTimeout(() => { const i = this.waiters.indexOf(w); if (i >= 0) { this.waiters.splice(i, 1); resolve(null); } }, ms);
    });
  }
  // About one request in ten is dropped on the wire: retry.
  async ask(msg, match, { timeout = 250, tries = 3 } = {}) {
    for (let k = 0; k < tries; k++) {
      const got = this.wait(match, timeout);
      this.send(msg);
      await sleep(2);
      const r = await got;
      if (r) return r;
    }
    this.counts.noReply++;
    return null;
  }
  async param(ah, am, al, opts) {
    const r = await this.ask(paramRequest(ah, am, al), (p) => p.kind === 'param' && p.ah === ah && p.am === am && p.al === al, opts);
    return r ? r.data : null;
  }
  // Select a pattern (0-5) and read the selection back; true only when the unit shows it.
  async select(part, pattern) {
    for (let k = 0; k < 3; k++) {
      this.send(patternSelect(part, pattern));
      this.counts.selects++;
      await sleep(10);
      const v = await this.param(0x30, 0x50 | part, 0x0F);
      if (v && v[0] === pattern) return true;
    }
    return false;
  }
  close() { this.input.onmidimessage = null; }
}

// ---------- Read ----------
export async function readProject(L, prog = () => {}) {
  const R = { tool: 'Seqtrak2MIDI', version: S2M_VERSION, date: new Date().toISOString(), project: {}, tracks: [], scenes: [], warnings: [] };

  prog('Asking the SEQTRAK who it is…', 0.01);
  const id = await L.ask(IDENTITY_REQUEST, (p) => p.kind === 'identity', { timeout: 500 });
  R.identity = id ? { seqtrak: id.seqtrak, version: id.version } : null;
  const seq = await L.param(0x01, 0x10, 0x20, { timeout: 500 });
  if (!id && !seq) throw new Error('No reply from the SEQTRAK. Check the ports, that the SEQTRAK app is closed, and that USB MIDI is on in the SEQTRAK settings.');
  if (seq && seq[0] === 1) throw new Error('The SEQTRAK is playing. Stop playback, then press Read again.');
  R.currentProject = (await L.param(0x01, 0x10, 0x15))?.[0] ?? null;
  const pn = await L.param(0x01, 0x10, 0x16);
  R.projectName = pn ? packedString(pn) : '';

  const P = R.project;
  const tempo = await L.param(0x30, 0x40, 0x76);
  P.tempo = tempo ? int7(tempo) : 120;
  P.patternSelectMode = (await L.param(0x30, 0x40, 0x79))?.[0] ?? 0;
  const reach = P.patternSelectMode === 1 ? 6 : 3;     // mode 0: Pattern Select clamps at pattern 3

  // Track settings first, then the scenes, so the pattern reads know what to read.
  for (let p = 0; p < 11; p++) {
    prog(`Reading track settings ${p + 1} of 11…`, 0.03 + 0.01 * p);
    const T = { part: p, track: TRACKS[p] };
    T.type = (await L.param(0x01, 0x10 | p, 0x3C))?.[0] ?? null;
    const cs = await L.param(0x01, 0x10 | p, 0x33);
    T.soundNumber = cs ? int7(cs) : null;
    const nm = await L.param(0x01, 0x10 | p, 0x35);
    T.soundName = nm ? packedString(nm) : '';
    T.volume = (await L.param(0x30, 0x50 | p, 0x00))?.[0] ?? null;
    const mute = await L.param(0x30, 0x50 | p, 0x29);
    T.muted = mute ? mute[0] !== 0 : false;
    const sel = await L.param(0x30, 0x50 | p, 0x0F);
    if (!sel) throw new Error(`Could not read which pattern ${TRACKS[p]} has selected. Nothing was changed. Press Read again.`);
    T.selected = sel[0];
    T.steps = [];
    for (let n = 0; n < 6; n++) { const s = await L.param(0x30, 0x50 | p, 0x16 + 2 * n); T.steps.push(s ? int7(s) : 16); }
    T.patterns = [];
    R.tracks.push(T);
  }
  prog('Reading the scenes…', 0.15);
  for (let s = 0; s < 16; s++) {
    const d = await L.param(0x71, 0x40, s, { timeout: 250, tries: 2 });
    if (d && d.length) R.scenes.push({ scene: s, ...parseScene(d) });
  }
  for (const sc of R.scenes) {
    if (sc.patterns.some((v) => v >= reach)) R.warnings.push(`Scene ${sc.scene + 1} plays patterns 4-6, which this version can't reach with the SEQTRAK's Pattern Select Mode set to normal. Those tracks are left empty in that scene.`);
  }

  // Patterns: each reachable pattern of each track, selecting it first, then put the selection back.
  const total = 11 * reach;
  let done = 0;
  try {
    for (const T of R.tracks) {
      for (let n = 0; n < reach; n++) {
        prog(`Reading ${T.track} pattern ${n + 1}…`, 0.18 + 0.78 * (done++ / total));
        if (n !== T.selected || T.moved) {
          T.moved = true;
          if (!(await L.select(T.part, n))) { T.patterns[n] = { error: 'could not select' }; R.warnings.push(`${T.track} pattern ${n + 1} could not be selected and was not read.`); continue; }
        }
        T.patterns[n] = await readPattern(L, T, T.steps[n]);
        if (T.patterns[n].readWith === 'step' && T.patterns[n].missing) R.warnings.push(`${T.track} pattern ${n + 1}: ${T.patterns[n].missing} steps got no reply and may be missing a note. Read again to be sure.`);
      }
    }
  } finally {
    prog('Putting every track back on its own pattern…', 0.97);
    for (const T of R.tracks) {
      if (!T.moved) continue;
      T.restored = await L.select(T.part, T.selected);
      if (!T.restored) R.warnings.push(`${T.track} could not be put back on pattern ${T.selected + 1}. Select it by hand on the SEQTRAK; no notes were changed.`);
    }
  }
  R.counts = { ...L.counts };
  return R;
}

// The selected pattern of one track: step record on a Drum-type drum part (type 1), the piano roll otherwise.
async function readPattern(L, T, steps) {
  const p = T.part;
  const len = Math.min(128, Math.max(1, steps || 16));
  const out = { steps: len, events: [], missing: 0 };
  if (p <= 6 && T.type === 1) {
    out.readWith = 'step';
    for (let s = 0; s < len; s++) {
      const d = await L.param(0x70, 0x40 | p, s, { tries: 5 });
      if (d == null) { out.missing++; continue; }
      const st = parseStep(d);
      if (st) out.events.push({ time: s * 120 + 60 + st.micro, note: st.note, velocity: st.velocity, gate: st.gate });
    }
    return out;
  }
  const [ah, n] = p <= 6 ? [0x25, p] : [0x75, p - 7];
  out.readWith = 'roll';
  let empties = 0;
  for (let idx = 0; idx < 512 && empties < 8; idx++) {
    const d = await L.param(ah, (n << 4) | (idx >> 7), idx & 0x7F, { tries: 5 });
    if (d == null) { out.missing++; empties++; continue; }
    const ev = parseEvent(d);
    if (!ev) { empties++; continue; }
    empties = 0;
    if (ev.type === 0) out.events.push({ time: ev.time, note: ev.note, velocity: ev.velocity, gate: ev.gate });
  }
  return out;
}

// ---------- GM choices ----------
// Drum-type tracks play one sound: pick its GM drum note from the preset name, then its category.
const DRUM_WORDS = [
  [/open.*hat|hat.*open|ohh|pedal/i, 46], [/closed.*hat|hat|hh/i, 42], [/kick|bd\b|bass ?drum/i, 36],
  [/rim|stick/i, 37], [/clap/i, 39], [/snap/i, 39], [/snare|sd\b/i, 38], [/crash/i, 49], [/splash/i, 55], [/china/i, 52],
  [/ride.*bell/i, 53], [/ride/i, 51], [/floor|low.*tom|tom.*low/i, 41], [/hi.*tom|high.*tom|tom.*hi/i, 50], [/tom/i, 45],
  [/tamb/i, 54], [/shak|maraca/i, 70], [/cowbell/i, 56], [/conga/i, 63], [/bongo/i, 60], [/timbal/i, 65],
  [/agogo/i, 67], [/cabasa/i, 69], [/whistle/i, 72], [/guiro/i, 73], [/clave/i, 75], [/wood ?block|block/i, 76],
  [/cuica/i, 79], [/triangle/i, 81], [/vibra/i, 58], [/bell/i, 56],
];
const DRUM_CATEGORY = { Kick: 36, Snare: 38, Clap: 39, Snap: 39, Rim: 37, 'Closed HiHat': 42, 'Open HiHat': 46, Ride: 51, Crash: 49, Tom: 45, 'Shaker / Tambourine': 54, 'Conga / Bongo': 63, Bell: 56, World: 76, SFX: 39 };
// Default note per drum track when nothing else says (KICK, SNARE, CLAP, HAT 1, HAT 2, PERC 1, PERC 2).
const TRACK_DRUM = [36, 38, 39, 42, 46, 45, 63];

// Melodic tracks: GM program (0-based) from the preset name, then its category.
const SYNTH_WORDS = [
  [/upright|acoustic bass|wood bass/i, 32], [/finger.*bass/i, 33], [/pick.*bass/i, 34], [/fretless/i, 35], [/slap/i, 36],
  [/synth.*bass|bass/i, 38], [/e\.?piano|\bep\b|rhodes|wurli|tine/i, 4], [/grand|piano/i, 0], [/clav/i, 7], [/harpsi/i, 6],
  [/celest/i, 8], [/glock/i, 9], [/music ?box/i, 10], [/vibe|vibra/i, 11], [/marimba/i, 12], [/xylo/i, 13], [/tubular|chime/i, 14],
  [/church|pipe organ/i, 19], [/rock organ|drawbar|b3/i, 16], [/organ/i, 17], [/accord/i, 21], [/harmonica/i, 22],
  [/nylon|classical gt/i, 24], [/steel|folk|acoustic g/i, 25], [/jazz g/i, 26], [/clean|e\.?gt|e\.?guitar/i, 27],
  [/mute.*g/i, 28], [/overdriv|crunch/i, 29], [/dist/i, 30], [/guitar|gtr|gt\b/i, 25],
  [/violin/i, 40], [/viola/i, 41], [/cello/i, 42], [/contrabass/i, 43], [/pizz/i, 45], [/harp\b/i, 46], [/timpani/i, 47],
  [/choir|aah|vocal|voice/i, 52], [/orch.*hit|hit/i, 55], [/string|ensemble/i, 48],
  [/trumpet/i, 56], [/trombone/i, 57], [/tuba/i, 58], [/mute.*tp|muted tr/i, 59], [/horn/i, 60], [/synth.*brass/i, 62], [/brass/i, 61],
  [/sax/i, 65], [/oboe/i, 68], [/bassoon/i, 70], [/clarinet/i, 71], [/piccolo/i, 72], [/flute/i, 73], [/recorder/i, 74], [/pan ?flute/i, 75],
  [/sitar/i, 104], [/banjo/i, 105], [/shamisen/i, 106], [/koto/i, 107], [/kalimba/i, 108], [/bagpipe/i, 109], [/steel ?drum/i, 114],
  [/saw/i, 81], [/square|pulse/i, 80], [/pad|warm/i, 89], [/bell/i, 14],
];
const SYNTH_CATEGORY = {
  Piano: 0, Keyboard: 4, Organ: 17, Guitar: 25, Bass: 38, Strings: 48, Brass: 61, Woodwind: 73, 'Synth Lead': 81,
  Pad: 89, Bell: 14, Mallet: 11, Rhythmic: 81, SFX: 98, World: 104,
};

export function drumNote(T, presets) {
  const pre = T.soundNumber == null ? null : presets?.msb63?.[String(T.soundNumber + 1)];
  const name = T.soundName || pre?.[1] || '';
  for (const [re, n] of DRUM_WORDS) if (re.test(name)) return n;
  return DRUM_CATEGORY[pre?.[2]] ?? TRACK_DRUM[T.part] ?? 38;
}
export function gmProgram(T, presets) {
  if (T.type === 5) return null;                          // SAMPLER: sound comes from sample elements, not a preset
  const pre = T.soundNumber == null ? null : presets?.msb63?.[String(T.soundNumber + 1)];
  const name = T.soundName || pre?.[1] || '';
  for (const [re, n] of SYNTH_WORDS) if (re.test(name)) return n;
  return SYNTH_CATEGORY[pre?.[2]] ?? 0;
}

// What each track becomes. channels 'gm': Drum-type tracks share channel 10 with GM notes, DX moves to
// channel 12; 'seqtrak': channel = track number (1-11) and notes as the SEQTRAK sent them.
export function trackPlan(T, presets, channels = 'gm') {
  const drum = T.part <= 6 && T.type === 1;
  const kit = T.type === 3;
  if (channels === 'seqtrak') return { ch: T.part + 1, program: drum || kit ? null : gmProgram(T, presets), drumNote: null, kind: drum ? 'drum' : kit ? 'kit' : 'melodic' };
  if (drum) return { ch: 10, program: null, drumNote: drumNote(T, presets), kind: 'drum' };
  if (kit) return { ch: T.part + 1, program: null, drumNote: null, kind: 'kit' };   // kit key -> sound mapping not known yet
  return { ch: T.part === 9 ? 12 : T.part + 1, program: gmProgram(T, presets), drumNote: null, kind: 'melodic' };
}

// Piano-roll times: seqtrak-docs measured the origin at the step centre (a note on step s at s*120 + 60).
// The synth tracks in the first hardware log hold notes exactly on step boundaries (time 0 with a gate of
// 128 steps), which suggests notes entered there count from the step start. So a track whose notes all sit
// on multiples of 120 is read from the step start; any other track from the step centre. Open question.
export function timeOffset(events) {
  if (!events.length) return 60;
  return events.every((e) => e.time % 120 === 0) ? 0 : 60;
}

// ---------- Build the song ----------
// One section per existing scene (scene n's pattern on each track, scene mutes honoured), each as long as
// its longest pattern; shorter patterns repeat to fill it. No scenes: the selected patterns, once.
export function buildSong(R, presets, { channels = 'gm', loops = 1 } = {}) {
  const ppq = 480;                                         // 120 ticks a 16th step
  const sections = R.scenes.length
    ? R.scenes.map((sc) => ({ name: `Scene ${sc.scene + 1}`, patterns: sc.patterns, mutes: sc.mutes }))
    : [{ name: 'Selected patterns', patterns: R.tracks.map((T) => T.selected), mutes: R.tracks.map(() => 0) }];
  const plans = R.tracks.map((T) => trackPlan(T, presets, channels));
  const tracks = R.tracks.map((T, i) => ({
    name: `${T.track}${T.soundName ? ` · ${T.soundName}` : ''}${T.muted ? ' (muted)' : ''}`,
    ch: plans[i].ch, program: plans[i].program, events: [], part: T.part, kind: plans[i].kind,
  }));
  const markers = [];
  let at = 0;
  for (let l = 0; l < loops; l++) {
    for (const S of sections) {
      const len = Math.max(1, ...R.tracks.map((T, i) => {
        const pat = T.patterns[S.patterns[i]];
        return pat && !pat.error && pat.events.length && !S.mutes[i] ? pat.steps : 0;
      })) * 120;
      markers.push({ tick: at, text: S.name });
      R.tracks.forEach((T, i) => {
        const pat = T.patterns[S.patterns[i]];
        if (!pat || pat.error || S.mutes[i] || !pat.events.length) return;
        const plen = pat.steps * 120, off = timeOffset(pat.events);
        for (let rep = 0; rep * plen < len; rep++) {
          for (const e of pat.events) {
            const t = rep * plen + e.time - off;
            if (t >= len || t < -60) continue;
            const tick = Math.max(0, at + t);
            const dur = Math.max(1, Math.min(e.gate, at + len - tick));
            tracks[i].events.push({ tick, dur, note: plans[i].drumNote ?? e.note, vel: e.velocity });
          }
        }
      });
      at += len;
    }
  }
  return {
    ppq, tempo: R.project.tempo || 120, name: R.projectName || `SEQTRAK project ${(R.currentProject ?? 0) + 1}`,
    markers, end: at, tracks: tracks.filter((t) => t.events.length),
    sections: sections.length,
  };
}
