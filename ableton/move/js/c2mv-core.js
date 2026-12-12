// Circuit2Move core: a Circuit Tracks or Circuit Rhythm project -> an Ableton Move Set (.ablbundle).
// Runs in browsers and Node. Reads the project with CircuitGM's song model (novation/circuit/js/song.js) and
// writes the Set with MIDI2Move's helpers (js/m2m-core.js, passed in as M2M).
//
// Layout (docs/Circuit2Move-design.md):
// - one Set per song (Ian, 6 Dec 2026: the Move can't chain Sets). M2M.fitScenes maps the scene play order onto
//   at most 8 Move scenes: one per Circuit scene when they fit, otherwise consecutive scenes joined into clips
//   of up to 16 bars, and if that's still too many, the Set runs at half (or quarter) tempo with notes twice as dense;
// - a Move track is either a Drum Rack (one pad per Circuit track and sample with the pack's own samples, pitched
//   steps played with per-note PitchBend; Circuit Tracks melodic parts on pads use their MoveGM sample) or an
//   instrument (MoveGM Sampler or Drift, or for a Circuit Rhythm track that plays one sample, that sample on a
//   Melodic Sampler);
// - polyphonic parts get full Move tracks; when there are more parts than tracks, the most monophonic lines go on
//   spare pads (chords spread over several pads only as a fallback).
import {
  songOf, renderSong, sceneTicks, patternTicks, usedScenes, sceneOrder, defaultOrderKind,
  guessProgram, guessDrumNotes, PPQ,
} from '../../../novation/circuit/js/song.js';

const UNPITCHED = 60;            // a Circuit Rhythm step that isn't transposed
const PB_UP = 8191 / 48, PB_DOWN = 8192 / 48;
const COLOURS = [20, 2, 8, 14];
const NOTE_SUFFIX = /\s+[A-G][#b]?-?\d$/;  // "juno strings 2 F6": Circuit2Circuit's per-octave renders
const RESOLUTION = { 1: '1/16', 2: '1/32', 4: '1/64' };

const pad3 = (n) => String(n).padStart(3, '0');
export const gmLabel = (prog, M2M) => `${pad3(prog + 1)} ${M2M.GM[prog]}`;

// Most notes sounding at once, over a list of hits ({tick, dur}).
function maxPoly(hits) {
  const ev = [];
  for (const h of hits) { ev.push([h.tick, 1]); ev.push([h.tick + Math.max(1, h.dur) - 1e-6, -1]); }
  ev.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let c = 0, m = 0;
  for (const [, d] of ev) { c += d; m = Math.max(m, c); }
  return m;
}

// ---------- 1. Read the project ----------

export function analyse(pack, entry) {
  const song = songOf(pack, entry);
  const rhythm = pack.product === 'circuit-rhythm';
  const tracksGM = /tracksgm/i.test(pack.name);
  const scenes = usedScenes(song);
  const renders = new Map();
  for (const si of scenes) renders.set(si, renderSong(song, { order: [si], sceneMutes: true, swing: true }));
  const rows = rhythm ? entry.project.mix?.rows : null;
  // Reverb sends, 0-127: Rhythm track rows byte 28; Tracks tail sends in the order Synth 1, Synth 2, Drum 1-4, MIDI 1-2.
  const fxOff = rhythm ? !!entry.project.mix?.fxOff : !!entry.project.fx?.fxBypass;
  const TRACKS_SEND_AT = [0, 1, 6, 7, 2, 3, 4, 5];
  const sendOf = (i) => (fxOff ? 0 : rhythm ? rows?.[i]?.[28] ?? 0 : entry.project.fx?.reverbSends?.[TRACKS_SEND_AT[i]] ?? 0);
  const sources = song.tracks.map((tr) => {
    const hits = [];
    let poly = 0;
    for (const si of scenes) {
      const hs = renders.get(si).hits.filter((h) => h.track === tr.index);
      hits.push(...hs);
      poly = Math.max(poly, maxPoly(hs));
    }
    const samples = [...new Set(hits.map((h) => h.sample).filter((s) => s != null))].sort((a, b) => a - b);
    const pitched = tr.kind === 'sample' && hits.some((h) => h.note !== UNPITCHED);
    const notes = hits.map((h) => h.note).filter((n) => n != null);
    const row = rows?.[tr.index];
    const level = row ? row[26] : 100;
    return {
      index: tr.index, label: tr.label, kind: tr.kind, sound: tr.sound, patchSlot: tr.patchSlot,
      count: hits.length, samples, pitched, poly,
      lo: notes.length ? Math.min(...notes) : null, hi: notes.length ? Math.max(...notes) : null,
      // Circuit Rhythm: playback mode (row byte 1: 0 One Shot, 1 Gated, 2 Loop), level, pan, Tune macro.
      gated: row ? row[1] === 1 : tr.kind === 'synth' || tr.kind === 'midi',
      levelDb: level > 0 ? Math.max(-40, 40 * Math.log10(level / 100)) : -70,
      pan: row ? (row[27] - 64) / 64 : 0,
      tune: row ? Math.round(0.2 * (row[10] - 64)) : 0,
      reverb: sendOf(tr.index) / 127,            // the track's reverb send, 0..1
      // How it plays: drum pads (unpitched samples), or melodic.
      mode: tr.kind === 'drum' || (tr.kind === 'sample' && !pitched) ? 'drums' : 'melodic',
      // The MoveGM sound for a Circuit Tracks synth or MIDI track (TracksGM patch number, or a guess from its name).
      prog: tr.kind === 'synth' ? (tracksGM && tr.patchSlot < 128 ? tr.patchSlot : guessProgram(tr.sound, 80)) : 0,
    };
  });
  return { pack, entry, song, rhythm, scenes, renders, sources, fxOff };
}

// Pads a source needs on a Drum Rack: one per sample it plays, or for a Circuit Tracks synth or MIDI
// track (no samples: its MoveGM sample), one per voice.
export function padCount(src, assign) {
  if (src.kind === 'synth' || src.kind === 'midi') return voicesOf(src, assign);
  return src.samples.length;
}
export const voicesOf = (src, assign) => Math.max(1, Math.min(16, assign?.voices?.[src.index] ?? 1));
// One pad per synth/MIDI line by default; chords spread over several pads only via the Advanced pad count
// (Ian, 6 Dec 2026: "reserved as an advanced option", off by default).

// ---------- 2. Default layout ----------
// assign: { dest: [t] -> 0-3 (Move track) | -1 (left out), tracks: [4] -> { type: 'rack' | 'inst',
//           sound: 'own' | GM program, drift: bool, octave }, voices: [t] -> pads for a synth/MIDI part on a rack,
//           prog: [t] -> MoveGM sound for a synth/MIDI part on a rack }

export function defaultAssign(an) {
  const { sources, rhythm } = an;
  const dest = sources.map(() => -1);
  const tracks = [0, 1, 2, 3].map(() => ({ type: 'inst', sound: 0, drift: false, octave: 0 }));
  const assign = { dest, tracks, voices: sources.map(() => undefined), prog: sources.map((s) => s.prog) };
  const live = sources.filter((s) => s.count > 0);
  const drums = live.filter((s) => s.mode === 'drums');
  let next = 0;
  // Drum tracks share Move Track 1 (a second rack when they need more than 16 pads).
  if (drums.length) {
    let used = 0;
    tracks[next].type = 'rack';
    for (const s of drums) {
      if (used + padCount(s, assign) > 16 && used > 0 && next < 3) { next++; tracks[next].type = 'rack'; used = 0; }
      dest[s.index] = next; used += padCount(s, assign);
    }
    next++;
  }
  // Melodic parts: Circuit Rhythm tracks playing the same sound ("juno strings 2 F6", "… E5") make one part.
  const groups = [];
  for (const s of live.filter((x) => x.mode === 'melodic')) {
    const key = rhythm ? s.sound.replace(NOTE_SUFFIX, '').trim().toLowerCase() : `#${s.index}`;
    const g = groups.find((x) => x.key === key);
    if (g) g.list.push(s); else groups.push({ key, list: [s] });
  }
  for (const g of groups) {
    let poly = 0, count = 0;
    for (const si of an.scenes) {
      const hs = an.renders.get(si).hits.filter((h) => g.list.some((s) => s.index === h.track));
      poly = Math.max(poly, maxPoly(hs)); count += hs.length;
    }
    g.poly = poly; g.count = count;
  }
  // More parts than free Move tracks: the most monophonic lines go on spare pads (Ian, 6 Dec 2026), so the
  // polyphonic parts keep full tracks. A chord part that must go on pads gets one pad (its top note).
  const free = 4 - next;
  const toPads = new Set();
  const rack = tracks.findIndex((t) => t.type === 'rack');
  if (groups.length > free && rack >= 0) {
    const byMono = [...groups].sort((a, b) => a.poly - b.poly || a.count - b.count);
    for (const g of byMono) {
      if (groups.length - toPads.size <= free) break;
      const need = g.list.reduce((n, s) => n + padCount(s, assign), 0);
      if (padsOn(an, assign, rack) + need > 16) continue;
      for (const s of g.list) dest[s.index] = rack;
      toPads.add(g);
    }
  }
  for (const g of groups) {
    if (toPads.has(g) || next > 3) continue;
    const t = tracks[next];
    for (const s of g.list) dest[s.index] = next;
    const samples = new Set(g.list.flatMap((s) => s.samples));
    if (rhythm) {
      // One sample: play it on a Melodic Sampler; several (per-octave renders): pads.
      if (samples.size === 1) { t.type = 'inst'; t.sound = 'own'; } else t.type = 'rack';
    } else {
      t.type = 'inst';
      t.sound = g.list[0].prog;
    }
    next++;
  }
  return assign;
}

function padsOn(an, assign, ti) {
  return an.sources.filter((s) => assign.dest[s.index] === ti && s.count > 0).reduce((n, s) => n + padCount(s, assign), 0);
}

// What each Move track will hold, and why some things are left out (for the page and the build).
export function layout(an, assign) {
  return [0, 1, 2, 3].map((ti) => {
    const t = assign.tracks[ti];
    const srcs = an.sources.filter((s) => assign.dest[s.index] === ti && s.count > 0);
    const res = { index: ti, type: t.type, sources: srcs, pads: [], skipped: [], notes: [] };
    if (!srcs.length) return res;
    if (t.type === 'rack') {
      for (const s of srcs) {
        if (s.kind === 'synth' || s.kind === 'midi') {
          const v = voicesOf(s, assign);
          for (let lane = 0; lane < v; lane++) {
            if (res.pads.length >= 16) { res.notes.push(`${s.label}: only ${lane} of ${v} pads fit.`); break; }
            res.pads.push({ src: s, slot: null, lane, prog: assign.prog[s.index], note: 36 + res.pads.length });
          }
          if (s.poly > v) res.notes.push(`${s.label} plays up to ${s.poly} notes at once; on ${v} pad${v === 1 ? '' : 's'} it keeps the highest.`);
          continue;
        }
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
}

// ---------- 3. Scenes and clips ----------

function chainTicks(song, si, ti) {
  const c = song.scenes[si].chains[ti], tr = song.tracks[ti];
  let n = 0;
  for (let p = c.start; p <= c.end; p++) n += patternTicks(tr.patterns[p]);
  return n;
}

// Clip length (ticks) for a Move track in a scene on its own: the chain's own length when the scene is a whole
// number of repeats of every chain on the track, so the clip loops exactly as the Circuit does.
export function clipTicks(an, si, srcIdx) {
  const sl = sceneTicks(an.song, si);
  const lens = srcIdx.map((t) => chainTicks(an.song, si, t));
  const m = Math.max(...lens);
  return lens.every((l) => l > 0 && sl % l === 0 && m % l === 0) ? m : sl;
}

// The play order: the project's scene chain, then any other used scene.
export function playOrder(an, scenes = an.scenes) {
  const chain = sceneOrder(an.song, defaultOrderKind(an.song)).filter((si) => scenes.includes(si));
  return [...chain, ...scenes.filter((si) => !chain.includes(si))];
}
const chainLength = (an, scenes) => sceneOrder(an.song, defaultOrderKind(an.song)).filter((si) => scenes.includes(si)).length;

// Move scenes. opts: { scenes (used Circuit scenes to include), perScene (one Move scene per Circuit scene, 8 per
// Set: alpha 0.1's layout), maxBars (longest clip: 16, 8 or 4 bars), maxSlow (4, 2, or 1 = keep the real tempo) }.
// The last two are Advanced options for less dense Sets (Ian, 6 Dec 2026); a song that then needs more than 8
// Move scenes makes several Sets. Returns { sets: [{ groups, playOrder }], slow, how, fits }.
export function plan(an, M2M, opts = {}) {
  const scenes = opts.scenes ?? an.scenes;
  const order = playOrder(an, scenes);
  const maxBeats = 4 * (opts.maxBars || 16), maxSlow = opts.maxSlow || 4;
  const sections = scenes.map((si) => ({ id: si, beats: sceneTicks(an.song, si) / PPQ }));
  if (opts.perScene) {
    const sets = [];
    const list = order.filter((si, i) => order.indexOf(si) === i);
    const groups = list.flatMap((id) => {
      const b = sections.find((s) => s.id === id).beats;
      const out = [];
      for (let from = 0; from < b - 1e-9; from += maxBeats) { const n = Math.min(maxBeats, b - from); out.push({ parts: [{ id, from, beats: n }], ids: [id], beats: n }); }
      return out;
    });
    for (let i = 0; i < groups.length; i += 8) { const gs = groups.slice(i, i + 8); sets.push({ groups: gs, playOrder: gs.map((_, j) => j) }); }
    return { sets, slow: 1, how: 'scenes', fits: sets.length <= 1, maxBeats, maxSlow };
  }
  // Scenes outside the chain never join the chain's last scene in one clip.
  const cl = chainLength(an, scenes);
  const fit = M2M.fitScenes(sections, order, { maxScenes: 8, maxBeats, maxSlow, breaks: cl < order.length ? [cl] : [] });
  if (fit.fits) return { sets: [{ groups: fit.groups, playOrder: fit.playOrder }], slow: fit.slow, how: fit.how, fits: true, maxBeats, maxSlow };
  // Too long even at quarter tempo: several Sets of 8 Move scenes (each keeps its own play order).
  const sets = [];
  for (let i = 0; i < fit.groups.length; i += 8) {
    sets.push({ groups: fit.groups.slice(i, i + 8), playOrder: fit.playOrder.filter((g) => g >= i && g < i + 8).map((g) => g - i) });
  }
  return { sets, slow: fit.slow, how: fit.how, fits: false, maxBeats, maxSlow };
}

// "Scene 5", "Scenes 1-4", "Scenes 2+7", "Scene 3 bars 17-32".
export function groupName(an, g) {
  const p = g.parts;
  const bars = (b) => Math.round((b / 4) * 100) / 100;
  if (p.length === 1) {
    const whole = p[0].from === 0 && Math.abs(p[0].beats - sceneTicks(an.song, p[0].id) / PPQ) < 1e-6;
    return whole ? `Scene ${p[0].id + 1}` : `Scene ${p[0].id + 1} bars ${bars(p[0].from) + 1}-${bars(p[0].from + p[0].beats)}`;
  }
  const ids = p.map((x) => x.id + 1);
  const run = ids.every((x, i) => i === 0 || x === ids[i - 1] + 1);
  return run ? `Scenes ${ids[0]}-${ids[ids.length - 1]}` : `Scenes ${ids.join('+')}`;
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

function pbValue(semis) {
  if (!semis) return 0;
  return +(Math.max(-48, Math.min(48, semis)) * (semis > 0 ? PB_UP : PB_DOWN)).toFixed(4);
}

// lib: { manifest, loadPreset(rel) -> { preset, samples } }  (as MIDI2Move)
// Why a song makes several Sets (shown on the page and with the build).
export function tooLong(pl) {
  const why = [];
  if (pl.maxSlow < 4) why.push(pl.maxSlow === 1 ? 'at its real tempo' : 'at half tempo');
  if (pl.maxBeats < 64) why.push(`with clips of ${pl.maxBeats / 4} bars at most`);
  return `The song doesn't fit 8 Move scenes ${why.length ? why.join(' ') : 'even at a quarter of the tempo'}, so it makes ${pl.sets.length} Sets.${why.length ? ' Change the Advanced Tempo or Longest clip settings to fit one Set.' : ''}`;
}

// opts: { name, scenes, perScene, maxBars, maxSlow, reverb (reverbPresets name, 'none'; default Default Reverb) }
export async function buildSets(an, assign, lib, M2M, opts = {}) {
  const F = M2M.F, f = (v) => new F(v);
  const man = lib.manifest;
  const lay = layout(an, assign);
  const pl = plan(an, M2M, opts);
  const k = pl.slow;
  const warnings = [];
  for (const t of lay) warnings.push(...t.notes.map((n) => `Move Track ${t.index + 1}: ${n}`));
  const left = an.sources.filter((s) => s.count > 0 && assign.dest[s.index] < 0);
  if (left.length) warnings.push(`Left out: ${left.map((s) => s.label).join(', ')}.`);
  if (an.song.tracks.some((tr) => tr.patterns.some((p) => p.dir === 3))) warnings.push('Patterns set to Random play forwards.');
  if (an.song.tracks.some((tr) => tr.patterns.some((p) => p.steps.some((s) => s.prob < 7 && s.hits.length)))) warnings.push('Step probabilities are ignored: every step plays.');
  if (k > 1) warnings.push(`To fit one Set, the Set runs at ${+(an.song.tempo / k).toFixed(2)} BPM (1/${k} of ${+an.song.tempo}) with the notes ${k === 2 ? 'twice' : 'four times'} as close together, so it sounds the same. Edit it with 1/${16 * k} steps.`);
  if (!pl.fits && !opts.perScene) warnings.push(tooLong(pl));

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
  const presetSample = (samples, file) => samples[`Samples/${file}`] ?? samples[`Samples/${encodeURIComponent(file)}`];
  // A Circuit Tracks drum sample missing from the pack: the MoveGM Standard kit's nearest pad.
  const kit = man.kits[0];
  const fallbackNotes = guessDrumNotes(an.sources.flatMap((s) => (s.kind === 'drum' ? s.samples : [])), an.song.sampleName);
  const beatsOfSample = (uri) => (wavSeconds(sampleBytes.get(uri)) * an.song.tempo) / 60;

  // Reverb: lib.fx = ableton/move/data/move-fx-templates.json (M2M.jparse). opts.reverb: a reverbPresets name or 'none'.
  const fxLib = lib.fx || null, reverb = opts.reverb || M2M.DEFAULT_REVERB;
  let usedFx = false;
  const tracksOut = [];   // per Move track: { device, name, srcIdx, notesOf, lanes }
  for (const t of lay) {
    const cfg = assign.tracks[t.index];
    const srcIdx = t.sources.filter((s) => !t.skipped.includes(s)).map((s) => s.index);
    let device, name, notesOf;
    const lanes = new Map();   // synth/MIDI source on pads -> { pads: [note], T, key }
    if (cfg.type === 'rack' && t.sources.length) {
      const { preset, samples: ks } = await lib.loadPreset(kit.preset);
      device = M2M.trackDevice(preset, 'kit');
      const rack = device.chains[0].devices[0];
      const tmpl = rack.chains[0];
      const chains = [];
      const padOf = new Map();
      // A Circuit track plays one sample at a time; on Move each sample has its own pad. For the two busiest
      // One Shot tracks that play several samples, a choke group stops one pad when another starts.
      const choke = new Map();
      t.sources.filter((s) => !s.gated && t.pads.filter((p) => p.src === s).length > 1)
        .sort((a, b) => b.count - a.count).slice(0, 2).forEach((s, i) => choke.set(s.index, i + 1));
      for (const p of t.pads) {
        const c = M2M.deep(tmpl);
        c.drumZoneSettings.receivingNote = p.note;
        c.drumZoneSettings.chokeGroup = choke.get(p.src.index) ?? null;
        const cell = c.devices[0], q = cell.parameters;
        if (p.slot == null) {
          // A Circuit Tracks synth or MIDI line on a pad: its MoveGM sample, pitched per note (as MIDI2Move's pads).
          const pr = man.programs[p.prog];
          const { samples: s } = await lib.loadPreset(pr.preset);
          sampleBytes.set(`Samples/${pr.sample}`, presetSample(s, pr.sample));
          cell.deviceData.sampleUri = M2M.encName(pr.sample);
          let L = lanes.get(p.src.index);
          if (!L) {
            const lo = p.src.lo - pr.render_key, hi = p.src.hi - pr.render_key;
            const T = hi > 48 || lo < -48 ? Math.max(-48, Math.min(48, Math.round((lo + hi) / 24) * 12)) : 0;
            L = { pads: [], T, key: pr.render_key };
            lanes.set(p.src.index, L);
          }
          L.pads.push(p.note);
          Object.assign(q, {
            Effect_On: false, NotePitchBend: true, Voice_VelocityToVolume: f(0.6), Voice_Transpose: L.T,
            Voice_Envelope_Mode: 'A-S-R', Voice_Envelope_Attack: f(Math.max(0.0001, pr.env.attack)), Voice_Envelope_Hold: f(60),
            Voice_Envelope_Decay: f(Math.min(4, Math.max(0.02, pr.env.release))),
            Volume: f(Math.max(-40, Math.min(0, pr.volume_db + 2))),
          });
          chains.push(c);
          continue;
        }
        let uri = await getSample(p.slot);
        if (!uri) {
          const pd = M2M.padNote(fallbackNotes[p.slot] ?? 36, true, man.fold_to_core) ?? 36;
          const kp = kit.pads.find((x) => x.pad === pd) ?? kit.pads[0];
          uri = `Samples/${kp.sample}`;
          sampleBytes.set(uri, presetSample(ks, kp.sample));
          warnings.push(`${p.src.label}: sample ${p.slot + 1} isn't in the pack; using MoveGM's ${kp.sample}.`);
        }
        cell.deviceData.sampleUri = M2M.encName(uri.slice('Samples/'.length));
        Object.assign(q, {
          Effect_On: false, NotePitchBend: true, Voice_VelocityToVolume: f(0.5),
          Volume: f(Math.max(-70, Math.min(6, -6 + p.src.levelDb))), Pan: f(Math.max(-1, Math.min(1, p.src.pan))),
          // Always gated (A-S-R, Hold 60 s: the setting MIDI2Move's pads use, proven on Move). A One Shot sample
          // plays through because its note lasts as long as the sample (clip()). EP2Move's A-H-D pads faded out
          // on Ian's Move (6 Dec 2026).
          Voice_Envelope_Mode: 'A-S-R', Voice_Envelope_Attack: f(0.0001),
          Voice_Envelope_Hold: f(60), Voice_Envelope_Decay: f(0.05),
          Voice_Filter_On: false,
        });
        // Pitched steps: per-note PitchBend (±48 semitones); Voice_Transpose holds the Tune macro and centres a wide range.
        let T = p.src.tune;
        if (p.src.pitched && p.src.lo != null) {
          const lo = p.src.lo - UNPITCHED, hi = p.src.hi - UNPITCHED;
          if (hi + T > 48 || lo + T < -48) T = Math.max(-48, Math.min(48, Math.round((lo + hi) / 24) * 12));
        }
        q.Voice_Transpose = T;
        chains.push(c);
        padOf.set(`${p.src.index}:${p.slot}`, { note: p.note, shift: T - p.src.tune, beats: beatsOfSample(uri) });
      }
      rack.chains = chains;
      // Reverb (Ian, 6 Dec 2026: a kit has one send effect with an amount per pad): the Circuit's reverb on the kit's
      // return chain, each pad sending its track's amount. A Circuit send v/127 is a linear level, so the send is
      // 20 log10(v/127) dB (M2M.sendDb of its square root, as EP2Move's amount²).
      if (fxLib && t.pads.some((p) => p.src.reverb > 0)) {
        const srcAt = new Map(t.pads.map((p) => [p.note, p.src]));
        if (M2M.addKitSend(rack, fxLib, 'reverb', (c) => M2M.sendDb(Math.sqrt(srcAt.get(c.drumZoneSettings.receivingNote)?.reverb || 0)), reverb)) usedFx = true;
      }
      notesOf = (h, src) => {
        const pd = padOf.get(`${src.index}:${h.sample}`);
        if (!pd) return null;
        const semis = (h.note ?? UNPITCHED) - UNPITCHED - pd.shift;
        // One Shot: hold the note for the sample's length at the pitch it plays (Tune included).
        const rate = 2 ** (((h.note ?? UNPITCHED) - UNPITCHED + src.tune) / 12);
        return { n: pd.note, pb: pbValue(semis), hold: src.gated ? null : pd.beats / rate };
      };
      const labels = [...new Set(t.sources.filter((s) => !t.skipped.includes(s)).map((s) => s.label))];
      name = an.rhythm || labels.some((l) => !/^Drum/.test(l)) ? `Pads: ${labels.join(', ')}` : `Drums ${labels.map((l) => l.replace('Drum ', '')).join('-')}`;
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
        const beats = beatsOfSample(uri);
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
    // Instrument tracks: the reverb as an insert (the loudest send when tracks share one). A send adds reverb at level a
    // beside the dry sound; an insert crossfades, so wet/dry = a gives mix a/(1+a): 50/50 at the Circuit's full send.
    if (fxLib && cfg.type !== 'rack' && t.sources.length) {
      const amt = Math.max(...t.sources.map((s) => s.reverb || 0));
      if (amt > 0 && M2M.addInsert(device, fxLib, 'reverb', amt / (1 + amt), reverb)) usedFx = true;
    }
    tracksOut.push({ index: t.index, device, name, srcIdx, notesOf, lanes, lay: t });
  }

  const results = [];
  const base = safeName(opts.name || an.song.name) || 'Circuit';
  for (let si = 0; si < pl.sets.length; si++) {
    const { groups, playOrder: order } = pl.sets[si];
    const rows = Math.max(8, groups.length);
    const tracks = tracksOut.map((tr, ti) => {
      const clipSlots = [];
      for (let r = 0; r < rows; r++) clipSlots.push({ hasStop: true, clip: groups[r] && tr.srcIdx.length ? clip(groups[r], tr, ti) : null });
      return {
        kind: 'midi', name: tr.name.slice(0, 40), color: COLOURS[ti], isSelected: ti === 0, clipSlots,
        isNoteRepeatOn: false, noteRepeatRate: '1/16', noteRepeatArpeggio: { style: 'chordRepeat' }, uiOctaveIndex: 4,
        midiInputMode: 'auto', midiOutputEndpoint: null, devices: [M2M.deep(tr.device)],
        mixer: { pan: f(0), 'solo-cue': false, speakerOn: true, volume: f(-3), sends: [] },
      };
    });
    const set = {
      $schema: 'http://tech.ableton.com/schema/song/1.8.3/song.json', stepEditorResolution: RESOLUTION[k] || '1/16',
      tempo: f(+(an.song.tempo / k).toFixed(3)), globalGrooveAmount: f(0),
      rootNote: 0, scale: 'Major', melodicLayout: 'chromatic',
      tracks, returnTracks: [], masterTrack: { color: 2, isSelected: false, devices: [], mixer: { pan: f(0), volume: f(0) } },
      scenes: Array.from({ length: rows }, (_, r) => ({ name: groups[r] ? groupName(an, groups[r]) : '', color: null })),
      grooves: [{ id: 1, name: 'Swing 16ths', base: '1/16', loop: { start: f(0), end: f(4) },
        events: Array.from({ length: 16 }, (_, i) => ({ time: f(i / 4 + (i % 2 ? 1 / 12 : 0)) })) }],
      metadata: { usedFeatures: ['Drum Sampler Pitch > Env'] },
    };
    const refs = new Set();
    const walk = (x) => { if (x && typeof x === 'object' && !(x instanceof F)) for (const [kk, v] of Object.entries(x)) { if (kk === 'sampleUri' && typeof v === 'string') refs.add(decodeURIComponent(v)); else walk(v); } };
    walk(set);
    const files = [];
    for (const r of [...refs].sort()) {
      const data = sampleBytes.get(r) ?? await findPresetSample(lib, man, r);
      if (data) files.push({ name: r, data }); else warnings.push(`Missing sample: ${r}`);
    }
    files.push({ name: 'Song.abl', data: new TextEncoder().encode(M2M.jstr(set)) });
    const setName = pl.sets.length > 1 ? `${base} (${si + 1} of ${pl.sets.length})` : base;
    results.push({
      name: setName, file: `${setName}.ablbundle`, zip: M2M.writeZip(files), set, groups,
      playOrder: order.map((g) => g + 1), bytes: files.reduce((n, x) => n + x.data.length, 0),
    });
  }
  if (usedFx) warnings.push(`The Circuit's reverb is a Move ${reverb} (not the Circuit's reverb settings): the send effect of each Drum Rack, each pad sending its track's reverb amount, and an insert on each instrument track mixed in by its track's send.`);
  else if (an.fxOff) warnings.push('The Circuit project has its FX bypassed, so the Set has no reverb.');
  return { sets: results, warnings: [...new Set(warnings)], layout: lay, plan: pl, usedFx };

  // One clip: the group's parts (whole Circuit scenes, or a segment of a long one) end to end.
  function clip(g, tr, ti) {
    const notes = [];
    let at = 0;           // where the part starts in the clip (ticks at the song's tempo)
    for (const part of g.parts) {
      const sc = an.song.scenes[part.id];
      const live = tr.srcIdx.filter((t) => !((sc.mask >> t) & 1));
      const from = Math.round(part.from * PPQ);
      let len = Math.round(part.beats * PPQ);
      // A whole scene on its own: the chain's own length when that loops exactly.
      if (g.parts.length === 1 && from === 0 && live.length) len = Math.min(len, clipTicks(an, part.id, live));
      const end = at + len;
      const hits = an.renders.get(part.id).hits.filter((h) => live.includes(h.track) && h.tick >= from && h.tick < from + len);
      for (const h of hits) {
        if (tr.lanes.has(h.track)) continue;   // synth/MIDI lines on pads: voice-allocated below
        const m = tr.notesOf(h, an.sources[h.track]);
        if (!m || m.n < 0 || m.n > 127) continue;
        push(m.n, at + h.tick - from, m.hold ? m.hold * PPQ : Math.max(1, h.dur), h.vel, m.pb, h.track, !!m.hold, end);
      }
      for (const [t, L] of tr.lanes) {
        const ns = hits.filter((h) => h.track === t && h.note != null).map((h) => ({ t: h.tick, d: Math.max(1, h.dur), n: h.note, v: h.vel }));
        M2M.allocateVoices(ns, L.pads.length).forEach((lane, li) => {
          for (const n of lane) push(L.pads[li], at + n.t - from, n.d, n.v, pbValue(n.n - L.key - L.T), t, false, end);
        });
      }
      at = end;
    }
    // A One Shot note held to the sample's end stops at its own track's next step (a Circuit track plays one
    // sample at a time).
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
    const beats = at / PPQ / k;
    return {
      name: '', color: COLOURS[ti], isEnabled: true,
      region: { start: f(0), end: f(beats), loop: { start: f(0), end: f(beats), isEnabled: true } },
      grooveId: 1, notes: ns.sort((x, y) => +x.startTime - +y.startTime || x.noteNumber - y.noteNumber),
      stepEditorScrollPosition: f(0), envelopes: [],
    };

    // tick and dur in song ticks; end: where the part ends (a note doesn't run past it).
    function push(n, tick, dur, vel, pb, track, hold, end) {
      const o = {
        noteNumber: n, startTime: f(+(tick / PPQ / k).toFixed(6)),
        duration: f(+Math.max(1 / 128, Math.min(dur, end - tick) / PPQ / k).toFixed(6)),
        velocity: f(Math.max(1, Math.min(127, vel))), offVelocity: f(0),
      };
      if (pb) o.automations = { PitchBend: [{ time: f(0), value: f(pb) }] };
      o._track = track; o._hold = hold;
      notes.push(o);
    }
  }
}

// A sample referenced by a MoveGM preset tree (e.g. a Sampler or kit sample) -> its bytes.
async function findPresetSample(lib, man, ref) {
  const name = ref.replace(/^Samples\//, '');
  const prog = man.programs.find((p) => p.sample === name);
  const kit = man.kits.find((kk) => kk.pads.some((p) => p.sample === name));
  const rel = prog ? prog.preset : kit ? kit.preset : null;
  if (!rel) return null;
  const { samples } = await lib.loadPreset(rel);
  return samples[ref] ?? samples[`Samples/${encodeURIComponent(name)}`] ?? null;
}
