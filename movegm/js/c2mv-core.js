// Circuit2Move core: a Circuit Tracks or Circuit Rhythm project -> Ableton Move Set(s) (.ablbundle).
// Runs in browsers and Node. Reads the project with CircuitGM's song model (circuitgm/js/song.js) and
// writes the Set with MIDI2Move's helpers (js/m2m-core.js, passed in as M2M).
//
// Layout (docs/Circuit2Move-design.md):
// - each used Circuit scene becomes a Move scene (8 per Set, so a project using 16 scenes makes 2 Sets);
// - each Circuit track's pattern chain in a scene becomes one clip, at the chain's own length when the
//   scene is a whole number of repeats of it (otherwise at the scene's length);
// - a Move track is either a Drum Rack (one pad per Circuit track and sample, the pack's own samples,
//   pitched steps played with per-note PitchBend) or an instrument (MoveGM Sampler or Drift, or for a
//   Circuit Rhythm track that plays one sample, that sample on a Melodic Sampler).
import {
  songOf, renderSong, sceneTicks, patternTicks, usedScenes, sceneOrder, defaultOrderKind,
  guessProgram, guessDrumNotes, PPQ,
} from '../../circuitgm/js/song.js';

const UNPITCHED = 60;            // a Circuit Rhythm step that isn't transposed
const MAX_BEATS = 64;            // longest Move clip (16 bars of 4/4)
const PB_UP = 8191 / 48, PB_DOWN = 8192 / 48;
const COLOURS = [20, 2, 8, 14];
const NOTE_SUFFIX = /\s+[A-G][#b]?-?\d$/;  // "juno strings 2 F6": Circuit2Circuit's per-octave renders

const pad3 = (n) => String(n).padStart(3, '0');
export const gmLabel = (prog, M2M) => `${pad3(prog + 1)} ${M2M.GM[prog]}`;

// ---------- 1. Read the project ----------

export function analyse(pack, entry) {
  const song = songOf(pack, entry);
  const rhythm = pack.product === 'circuit-rhythm';
  const scenes = usedScenes(song);
  const renders = new Map();
  for (const si of scenes) renders.set(si, renderSong(song, { order: [si], sceneMutes: true, swing: true }));
  const rows = rhythm ? entry.project.mix?.rows : null;
  const sources = song.tracks.map((tr) => {
    const hits = [];
    for (const si of scenes) for (const h of renders.get(si).hits) if (h.track === tr.index) hits.push(h);
    const samples = [...new Set(hits.map((h) => h.sample).filter((s) => s != null))].sort((a, b) => a - b);
    const pitched = tr.kind === 'sample' && hits.some((h) => h.note !== UNPITCHED);
    const notes = hits.map((h) => h.note).filter((n) => n != null);
    const row = rows?.[tr.index];
    const level = row ? row[26] : 100;
    return {
      index: tr.index, label: tr.label, kind: tr.kind, sound: tr.sound, patchSlot: tr.patchSlot,
      count: hits.length, samples, pitched,
      lo: notes.length ? Math.min(...notes) : null, hi: notes.length ? Math.max(...notes) : null,
      // Circuit Rhythm: playback mode (row byte 1: 0 One Shot, 1 Gated, 2 Loop), level, pan, Tune macro.
      gated: row ? row[1] === 1 : tr.kind === 'synth' || tr.kind === 'midi',
      levelDb: level > 0 ? Math.max(-40, 40 * Math.log10(level / 100)) : -70,
      pan: row ? (row[27] - 64) / 64 : 0,
      tune: row ? Math.round(0.2 * (row[10] - 64)) : 0,
      // How it plays: drum pads (unpitched samples), or melodic.
      mode: tr.kind === 'drum' || (tr.kind === 'sample' && !pitched) ? 'drums' : 'melodic',
    };
  });
  return { pack, entry, song, rhythm, scenes, renders, sources };
}

// Pads a source needs on a Drum Rack: one per sample it plays (Circuit Tracks synth and MIDI
// tracks have no samples and can't go on pads).
export const padCount = (src) => (src.kind === 'synth' || src.kind === 'midi' ? 0 : src.samples.length);

// ---------- 2. Default layout ----------
// assign: { dest: [t] -> 0-3 (Move track) | -1 (left out), tracks: [4] -> { type: 'rack' | 'inst',
//           sound: 'own' | GM program, drift: bool, octave } }

export function defaultAssign(an, manifest) {
  const { sources, rhythm, pack } = an;
  const dest = sources.map(() => -1);
  const tracks = [0, 1, 2, 3].map(() => ({ type: 'inst', sound: 0, drift: false, octave: 0 }));
  const live = sources.filter((s) => s.count > 0);
  const drums = live.filter((s) => s.mode === 'drums');
  let next = 0;
  // Drum tracks share Move Track 1 (a second rack when they need more than 16 pads).
  if (drums.length) {
    let used = 0;
    tracks[next].type = 'rack';
    for (const s of drums) {
      if (used + padCount(s) > 16 && used > 0 && next < 3) { next++; tracks[next].type = 'rack'; used = 0; }
      dest[s.index] = next; used += padCount(s);
    }
    next++;
  }
  // Melodic tracks: one Move track each; Circuit Rhythm tracks playing the same sound
  // ("juno strings 2 F6", "… E5") share one.
  const groups = [];
  for (const s of live.filter((x) => x.mode === 'melodic')) {
    const key = rhythm ? s.sound.replace(NOTE_SUFFIX, '').trim().toLowerCase() : `#${s.index}`;
    const g = groups.find((x) => x.key === key);
    if (g) g.list.push(s); else groups.push({ key, list: [s] });
  }
  for (const g of groups) {
    if (next > 3) {
      // Out of Move tracks: Circuit Rhythm sounds go on spare pads of a rack, if there's room.
      for (const s of g.list) {
        const rack = tracks.findIndex((t, i) => t.type === 'rack' && padsOn(an, dest, i) + padCount(s) <= 16);
        if (rhythm && rack >= 0) dest[s.index] = rack;
      }
      continue;
    }
    const t = tracks[next];
    for (const s of g.list) dest[s.index] = next;
    const samples = new Set(g.list.flatMap((s) => s.samples));
    if (rhythm) {
      // One sample: play it on a Melodic Sampler; several (per-octave renders): pads.
      if (samples.size === 1) { t.type = 'inst'; t.sound = 'own'; } else t.type = 'rack';
    } else {
      const s = g.list[0];
      t.type = 'inst';
      if (s.kind === 'synth') t.sound = /tracksgm/i.test(pack.name) && s.patchSlot < 128 ? s.patchSlot : guessProgram(s.sound, 80);
      else t.sound = 0;
    }
    next++;
  }
  // Fill an unused Move track's sound with something harmless.
  for (const t of tracks) if (t.sound === 'own' && t.type !== 'inst') t.sound = 0;
  void manifest;
  return { dest, tracks };
}

function padsOn(an, dest, ti) {
  return an.sources.filter((s) => dest[s.index] === ti).reduce((n, s) => n + padCount(s), 0);
}

// What each Move track will hold, and why some things are left out (for the page and the build).
export function layout(an, assign) {
  const out = [0, 1, 2, 3].map((ti) => {
    const t = assign.tracks[ti];
    const srcs = an.sources.filter((s) => assign.dest[s.index] === ti && s.count > 0);
    const res = { index: ti, type: t.type, sources: srcs, pads: [], skipped: [], notes: [] };
    if (!srcs.length) return res;
    if (t.type === 'rack') {
      for (const s of srcs) {
        if (!padCount(s)) { res.skipped.push(s); res.notes.push(`${s.label} has no samples, so it can't play on pads; it's left out.`); continue; }
        for (const slot of s.samples) {
          if (res.pads.length >= 16) { res.notes.push(`${s.label}: sample ${slot + 1} doesn't fit (16 pads); left out.`); continue; }
          res.pads.push({ src: s, slot, note: 36 + res.pads.length });
        }
      }
    } else {
      const own = new Set(srcs.flatMap((s) => s.samples));
      if (t.sound === 'own' && (!an.rhythm || own.size !== 1)) res.notes.push('"Own sample" needs one Circuit Rhythm sample on the track; using 001 Acoustic Grand Piano.');
      if (srcs.length > 1) res.notes.push(`${srcs.map((s) => s.label).join(' + ')} share this track.`);
    }
    return res;
  });
  return out;
}

// ---------- 3. Scenes and clips ----------

function chainTicks(song, si, ti) {
  const c = song.scenes[si].chains[ti], tr = song.tracks[ti];
  let n = 0;
  for (let p = c.start; p <= c.end; p++) n += patternTicks(tr.patterns[p]);
  return n;
}

// Clip length (ticks) for a Move track in a scene: the chain's own length when the scene is a whole
// number of repeats of every chain on the track, so the clip loops exactly as the Circuit does.
export function clipTicks(an, si, srcIdx) {
  const sl = sceneTicks(an.song, si);
  const lens = srcIdx.map((t) => chainTicks(an.song, si, t));
  const m = Math.max(...lens);
  const len = lens.every((l) => l > 0 && sl % l === 0 && m % l === 0) ? m : sl;
  return Math.min(len, MAX_BEATS * PPQ);
}

// Move scene groups: up to 8 scenes per Set (Move shows 8 rows; 9 has been seen in a Set).
export function sceneSets(an, opts = {}) {
  const list = opts.scenes ?? an.scenes;
  if (opts.oneSet) return [list];
  const out = [];
  for (let i = 0; i < list.length; i += 8) out.push(list.slice(i, i + 8));
  return out;
}

export function playOrder(an) {
  return sceneOrder(an.song, defaultOrderKind(an.song)).filter((si) => an.scenes.includes(si));
}

// ---------- 4. Build ----------

function wavSeconds(u8) {
  try {
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    let p = 12, rate = 48000, block = 2;
    while (p + 8 <= u8.length) {
      const id = String.fromCharCode(u8[p], u8[p + 1], u8[p + 2], u8[p + 3]), len = dv.getUint32(p + 4, true);
      if (id === 'fmt ') { rate = dv.getUint32(p + 12, true); block = dv.getUint16(p + 20, true) || 2; }
      if (id === 'data') return len / block / rate;
      p += 8 + len + (len & 1);
    }
  } catch { /* fall through */ }
  return 1;
}

const safeName = (s) => String(s || '').replace(/[\\/:*?"<>|%#]+/g, ' ').replace(/\s+/g, ' ').trim();

// lib: { manifest, loadPreset(rel) -> { preset, samples } }  (as MIDI2Move)
// opts: { name, scenes, oneSet }
export async function buildSets(an, assign, lib, M2M, opts = {}) {
  const F = M2M.F, f = (v) => new F(v);
  const man = lib.manifest;
  const lay = layout(an, assign);
  const groups = sceneSets(an, opts);
  const order = playOrder(an);
  const warnings = [];
  for (const t of lay) warnings.push(...t.notes.map((n) => `Move Track ${t.index + 1}: ${n}`));
  const left = an.sources.filter((s) => s.count > 0 && assign.dest[s.index] < 0);
  if (left.length) warnings.push(`Left out: ${left.map((s) => s.label).join(', ')}.`);
  if (an.song.tracks.some((tr) => tr.patterns.some((p) => p.dir === 3))) warnings.push('Patterns set to Random play forwards.');
  if (an.song.tracks.some((tr) => tr.patterns.some((p) => p.steps.some((s) => s.prob < 7 && s.hits.length)))) warnings.push('Step probabilities are ignored: every step plays.');

  // Samples from the pack, named "<slot> <name>.wav" (1-based slot numbers).
  const sampleFile = new Map();
  const sampleBytes = new Map();
  const getSample = async (slot) => {
    if (sampleFile.has(slot)) return sampleFile.get(slot);
    const s = an.pack.samples[slot];
    if (!s?.present) { sampleFile.set(slot, null); return null; }
    const data = new Uint8Array(await an.pack.zip.get(s.url)());
    const name = `Samples/${pad3(slot + 1)} ${safeName(s.name) || 'Sample'}.wav`;
    sampleFile.set(slot, name); sampleBytes.set(name, data);
    return name;
  };
  // A Circuit Tracks drum sample missing from the pack: the MoveGM Standard kit's nearest pad.
  const kit = man.kits[0];
  const fallbackNotes = guessDrumNotes(an.sources.flatMap((s) => (s.kind === 'drum' ? s.samples : [])), an.song.sampleName);

  const tracksOut = [];   // per Move track: { device, name, clipFor(si) }
  for (const t of lay) {
    const cfg = assign.tracks[t.index];
    const srcIdx = t.sources.filter((s) => !t.skipped.includes(s)).map((s) => s.index);
    let device, name, notesOf;
    if (cfg.type === 'rack' && t.sources.length) {
      const { preset, samples: ks } = await lib.loadPreset(kit.preset);
      device = M2M.trackDevice(preset, 'kit');
      const rack = device.chains[0].devices[0];
      const tmpl = rack.chains[0];
      const chains = [];
      const padOf = new Map();
      // A Circuit track plays one sample at a time; on Move each sample has its own pad. For the two
      // busiest One Shot tracks that play several samples, a choke group stops one pad when another starts.
      const choke = new Map();
      t.sources.filter((s) => !s.gated && t.pads.filter((p) => p.src === s).length > 1)
        .sort((a, b) => b.count - a.count).slice(0, 2).forEach((s, i) => choke.set(s.index, i + 1));
      for (const p of t.pads) {
        let uri = await getSample(p.slot);
        if (!uri) {
          const pd = M2M.padNote(fallbackNotes[p.slot] ?? 36, true, man.fold_to_core) ?? 36;
          const kp = kit.pads.find((x) => x.pad === pd) ?? kit.pads[0];
          uri = `Samples/${kp.sample}`;
          const key = M2M.encName(kp.sample);
          sampleBytes.set(uri, ks[decodeURIComponent(key)] ?? ks[uri]);
          warnings.push(`${p.src.label}: sample ${p.slot + 1} isn't in the pack; using MoveGM's ${kp.sample}.`);
        }
        const c = M2M.deep(tmpl);
        c.drumZoneSettings.receivingNote = p.note;
        c.drumZoneSettings.chokeGroup = choke.get(p.src.index) ?? null;
        const cell = c.devices[0], q = cell.parameters;
        cell.deviceData.sampleUri = M2M.encName(uri.slice('Samples/'.length));
        const pitched = p.src.pitched;
        Object.assign(q, {
          Effect_On: false, NotePitchBend: true, Voice_VelocityToVolume: f(0.5),
          Volume: f(Math.max(-70, Math.min(6, -6 + p.src.levelDb))), Pan: f(Math.max(-1, Math.min(1, p.src.pan))),
          // Always gated (A-S-R, Hold 60 s: the setting MIDI2Move's pads use, proven on Move). alpha 0.1 used
          // A-H-D for One Shot tracks and the Move faded those samples out (Ian, 6 Dec 2026); a One Shot
          // sample now plays through because its note lasts as long as the sample (see clip()).
          Voice_Envelope_Mode: 'A-S-R', Voice_Envelope_Attack: f(0.0001),
          Voice_Envelope_Hold: f(60), Voice_Envelope_Decay: f(0.05),
          Voice_Filter_On: false,
        });
        // Pitched steps: per-note PitchBend (±48 semitones); Voice_Transpose holds the Tune
        // macro and centres a wide range.
        let T = p.src.tune;
        if (pitched) {
          const ns = an.sources[p.src.index].lo != null ? [p.src.lo - UNPITCHED, p.src.hi - UNPITCHED] : [0, 0];
          if (ns[1] + T > 48 || ns[0] + T < -48) T = Math.max(-48, Math.min(48, Math.round((ns[0] + ns[1]) / 24) * 12));
        }
        q.Voice_Transpose = T;
        chains.push(c);
        padOf.set(`${p.src.index}:${p.slot}`, { note: p.note, shift: T - p.src.tune, beats: (wavSeconds(sampleBytes.get(uri)) * an.song.tempo) / 60 });
      }
      rack.chains = chains;
      notesOf = (h, src) => {
        const pd = padOf.get(`${src.index}:${h.sample}`);
        if (!pd) return null;
        const semis = (h.note ?? UNPITCHED) - UNPITCHED - pd.shift;
        // One Shot: hold the note for the sample's length at the pitch it plays (Tune included).
        const rate = 2 ** (((h.note ?? UNPITCHED) - UNPITCHED + src.tune) / 12);
        return { n: pd.note, pb: semis ? +(Math.max(-48, Math.min(48, semis)) * (semis > 0 ? PB_UP : PB_DOWN)).toFixed(4) : null,
          hold: src.gated ? null : pd.beats / rate };
      };
      const labels = [...new Set(t.sources.filter((s) => !t.skipped.includes(s)).map((s) => s.label))];
      name = an.rhythm ? `Pads: ${labels.join(', ')}` : labels.every((l) => /^Drum/.test(l)) ? `Drums ${labels.map((l) => l.replace('Drum ', '')).join('-')}` : labels.join(', ');
      device.name = 'Circuit pads';
    } else if (t.sources.length) {
      const own = new Set(t.sources.flatMap((s) => s.samples));
      const useOwn = cfg.sound === 'own' && an.rhythm && own.size === 1;
      const prog = useOwn || cfg.sound === 'own' ? 0 : cfg.sound;
      const drift = !useOwn && cfg.drift ? (man.drift || []).find((d) => d.program === prog) : null;
      const pr = man.programs[prog];
      const { preset } = await lib.loadPreset(drift ? drift.preset : pr.preset);
      device = M2M.trackDevice(preset, drift ? 'drift' : 'sampler');
      const oct = (cfg.octave || 0) * 12;
      if (useOwn) {
        const slot = [...own][0];
        const uri = await getSample(slot);
        const src = t.sources[0];
        const smp = device.chains[0].devices[0];
        smp.deviceData.sampleUri = M2M.encName(uri.slice('Samples/'.length));
        smp.name = an.pack.samples[slot].name || `Sample ${slot + 1}`;
        Object.assign(smp.parameters, {
          Voice_AmplitudeEnvelope_Attack: f(0.001), Voice_AmplitudeEnvelope_Decay: f(1), Voice_AmplitudeEnvelope_Sustain: f(1),
          Voice_AmplitudeEnvelope_Release: f(src.gated ? 0.05 : 0.1), Voice_AmplitudeEnvelope_SustainMode: 'Gate',
          Voice_Filter_On: false, Voice_FilterEnvelope_On: false, Voice_Lfo_On: false,
          Voice_Transpose: src.tune, Volume: f(Math.max(-70, Math.min(6, -6 + src.levelDb))),
        });
        device.name = smp.name;
        // A One Shot sample plays to its end: hold each note for the sample's length, up to the next step.
        const secs = wavSeconds(sampleBytes.get(uri));
        const beats = (secs * an.song.tempo) / 60;
        notesOf = (h, s) => ({ n: (h.note ?? UNPITCHED) + oct, hold: s.gated ? null : beats / 2 ** (((h.note ?? UNPITCHED) - UNPITCHED + s.tune) / 12) });
        name = `${t.sources.map((s) => s.label).join(', ')}: ${smp.name}`;
      } else {
        notesOf = (h) => (h.note == null ? null : { n: h.note + oct });
        const what = drift ? `${gmLabel(prog, M2M)} (Drift)` : gmLabel(prog, M2M);
        name = `${t.sources.map((s) => s.label.replace('Synth ', 'S').replace('MIDI ', 'M')).join('+')}: ${what}`;
      }
    } else {
      // Unused Move track: an empty MoveGM piano, ready to play.
      const { preset } = await lib.loadPreset(man.programs[0].preset);
      device = M2M.trackDevice(preset, 'sampler');
      name = '';
      notesOf = () => null;
    }
    tracksOut.push({ index: t.index, device, name, srcIdx, notesOf, lay: t });
  }

  const results = [];
  for (let gi = 0; gi < groups.length; gi++) {
    const scenes = groups[gi];
    const rows = Math.max(8, scenes.length);
    const files = new Map();
    const tracks = tracksOut.map((tr, ti) => {
      const clipSlots = [];
      for (let r = 0; r < rows; r++) {
        const si = scenes[r];
        clipSlots.push({ hasStop: true, clip: si == null || !tr.srcIdx.length ? null : clip(si, tr, ti) });
      }
      return {
        kind: 'midi', name: tr.name.slice(0, 40), color: COLOURS[ti], isSelected: ti === 0, clipSlots,
        isNoteRepeatOn: false, noteRepeatRate: '1/16', noteRepeatArpeggio: { style: 'chordRepeat' }, uiOctaveIndex: 4,
        midiInputMode: 'auto', midiOutputEndpoint: null, devices: [M2M.deep(tr.device)],
        mixer: { pan: f(0), 'solo-cue': false, speakerOn: true, volume: f(-3), sends: [] },
      };
    });
    const set = {
      $schema: 'http://tech.ableton.com/schema/song/1.8.3/song.json', stepEditorResolution: '1/16',
      tempo: f(+(+an.song.tempo).toFixed(2)), globalGrooveAmount: f(0),
      rootNote: 0, scale: 'Major', melodicLayout: 'chromatic',
      tracks, returnTracks: [], masterTrack: { color: 2, isSelected: false, devices: [], mixer: { pan: f(0), volume: f(0) } },
      scenes: Array.from({ length: rows }, (_, r) => ({ name: scenes[r] != null ? `Scene ${scenes[r] + 1}` : '', color: null })),
      grooves: [{ id: 1, name: 'Swing 16ths', base: '1/16', loop: { start: f(0), end: f(4) },
        events: Array.from({ length: 16 }, (_, i) => ({ time: f(i / 4 + (i % 2 ? 1 / 12 : 0)) })) }],
      metadata: { usedFeatures: ['Drum Sampler Pitch > Env'] },
    };
    const refs = new Set();
    const walk = (x) => { if (x && typeof x === 'object' && !(x instanceof F)) for (const [k, v] of Object.entries(x)) { if (k === 'sampleUri' && typeof v === 'string') refs.add(decodeURIComponent(v)); else walk(v); } };
    walk(set);
    for (const r of [...refs].sort()) {
      let data = sampleBytes.get(r);
      if (!data) { const lib0 = await findPresetSample(lib, man, r); data = lib0; }
      if (data) files.set(r, data); else warnings.push(`Missing sample: ${r}`);
    }
    const list = [...files].map(([name, data]) => ({ name, data }));
    list.push({ name: 'Song.abl', data: new TextEncoder().encode(M2M.jstr(set)) });
    const base = safeName(opts.name || an.song.name) || 'Circuit';
    const setName = groups.length > 1 ? `${base} (${gi + 1} of ${groups.length})` : base;
    const inSet = order.filter((si) => scenes.includes(si));
    results.push({
      name: setName, file: `${setName}.ablbundle`, zip: M2M.writeZip(list), set, scenes,
      playOrder: inSet.map((si) => si + 1), bytes: list.reduce((n, x) => n + x.data.length, 0),
    });
  }
  return { sets: results, warnings: [...new Set(warnings)], layout: lay };

  function clip(si, tr, ti) {
    const live = tr.srcIdx.filter((t) => !((an.song.scenes[si].mask >> t) & 1));
    if (!live.length) return null;
    const len = clipTicks(an, si, live);
    const notes = [];
    for (const h of an.renders.get(si).hits) {
      if (!live.includes(h.track) || h.tick >= len) continue;
      const src = an.sources[h.track];
      const m = tr.notesOf(h, src);
      if (!m || m.n < 0 || m.n > 127) continue;
      const t = h.tick / PPQ;
      let d = Math.max(1, h.dur) / PPQ;
      if (m.hold) d = m.hold;
      d = Math.min(d, len / PPQ - t);
      const o = { noteNumber: m.n, startTime: f(+t.toFixed(6)), duration: f(+Math.max(1 / 128, d).toFixed(6)), velocity: f(Math.max(1, Math.min(127, h.vel))), offVelocity: f(0) };
      if (m.pb != null) o.automations = { PitchBend: [{ time: f(0), value: f(m.pb) }] };
      o._track = h.track; o._hold = !!m.hold;
      notes.push(o);
    }
    // A One Shot note held to the sample's end stops at its own track's next step (a Circuit track
    // plays one sample at a time).
    const byTrack = new Map();
    for (const n of notes) { if (!byTrack.has(n._track)) byTrack.set(n._track, []); byTrack.get(n._track).push(n); }
    for (const list of byTrack.values()) {
      list.sort((a, b) => +a.startTime - +b.startTime);
      for (let i = 0; i + 1 < list.length; i++) {
        const gap = +list[i + 1].startTime - +list[i].startTime;
        if (gap > 0 && list[i]._hold && +list[i].duration > gap) list[i].duration = f(+gap.toFixed(6));
      }
    }
    for (const n of notes) { delete n._track; delete n._hold; }
    const ns = M2M.cleanNotes(notes);
    if (!ns.length) return null;
    const beats = len / PPQ;
    return {
      name: '', color: COLOURS[ti], isEnabled: true,
      region: { start: f(0), end: f(beats), loop: { start: f(0), end: f(beats), isEnabled: true } },
      grooveId: 1, notes: ns.sort((x, y) => +x.startTime - +y.startTime || x.noteNumber - y.noteNumber),
      stepEditorScrollPosition: f(0), envelopes: [],
    };
  }
}

// A sample referenced by a MoveGM preset tree (e.g. a Sampler or kit sample) -> its bytes.
async function findPresetSample(lib, man, ref) {
  const name = ref.replace(/^Samples\//, '');
  const prog = man.programs.find((p) => p.sample === name);
  const kit = man.kits.find((k) => k.pads.some((p) => p.sample === name));
  const rel = prog ? prog.preset : kit ? kit.preset : null;
  if (!rel) return null;
  const { samples } = await lib.loadPreset(rel);
  return samples[ref] ?? samples[`Samples/${encodeURIComponent(name)}`] ?? null;
}
