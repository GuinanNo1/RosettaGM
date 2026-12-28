// EP writer: a source-neutral song -> an EP project backup (.ppak) with its samples, ready
// to upload to any project slot with the EP sample tool. It writes for the EP-40 by default;
// opts.model ('ep40', 'ep133', 'ep1320'; see epmodels.js) saves for another model. Every converter to the EP (Rhythm2EP
// now; Tracks2EP, MIDI2EP later) reads its own format into the song model below and hands it
// here, so the EP side is written once.
//
// The song model (all ticks at `ppq` per beat):
//   { name, tempo, ppq,
//     tracks:   [{ name, level, pan, reverb, delay, length, mono, role }]   0-127 each, pan 64 = centre,
//                 length = how much of each sample plays (127 = all), mono = a new hit cuts the last,
//                 role = 'drum' | 'melodic' (optional; for layouts), gain = extra pad volume factor (optional, 1),
//                 release = a key-mode pad's release, 0-255 (optional, 15)
//     sounds:   [{ name, load: async () => WAV bytes }]                    indexed by hits' `sound`
//     hits:     [{ track, sound, tick, note, vel, dur }]                    note null = unpitched;
//                 dur (optional) = how long the note is held (a synth note's gate), else the sample plays out
//     sections: [{ id, label, tick, length }]                               in playing order; a repeated
//                 id replays the first one's patterns (EP scenes)
//     fxOff }
//
// How the EP project is laid out:
// - Every (track, sound) pair the song plays becomes one EP pad, in the group `opts.groups`
//   gives its track (default: tracks 1-2 in A, 3-4 in B, 5-6 in C, 7-8 in D). A group that
//   would hold more than 12 pads passes the rest to the group with most room; with more than 48,
//   tracks that share a sound share its pad. Pads fill in printed order (1-9, 0, ., ENTER).
// - Pads play one-shot unless their hits are transposed or cut short, then in key mode.
// - Track length, level and pan become the pad's trim, volume and pan.
// - The effect the song sends more to (reverb or delay; send x level) becomes the EP's master
//   effect; each group's FX amount is the mean wetness (both sends together) of its pads'
//   tracks. The effect's knobs are device-wide on the EP and are left alone.
// - Each section becomes an EP scene with one pattern per group, rounded up to whole bars
//   (99 at most); the section order becomes song mode, ending with a short silent scene.
// - Samples go to sound slots from `firstSlot` (default 900) up; with `deviceSounds` (from
//   backups) they avoid used slots and reuse identical sounds already on the device.
import { writeZipDeflate } from '../../../novation/circuit/js/vendor/zip.js';
import { writeTar } from './eptar.js';
import {
  TICKS_PER_BEAT, TICKS_PER_BAR, GROUPS, PADS_PER_GROUP, MAX_BARS, MAX_SCENES, MAX_SONG,
  padFile, patternFile, scenesFile, settingsFile, fxFile, epWav, readWav, FX, PAN_RANGE, PAD_ORDER, PAD_LABEL,
  GROUP_PARAMS, GROUP_PARAM,
} from './epproject.js';
import { getModel, fitPad, fitFx, fitSettings, metaFor } from './epmodels.js';

const MAX_PADS = GROUPS.length * PADS_PER_GROUP;
// Track level (0-127) to pad volume (0-100): 100 x (level / 127) ^ LEVEL_CURVE. 0.4 from 0.7
// (3 Dec 2026); 0.32 after Ian's EP-40 listen to VOODOO PEOPLE (Rhythm2EP 0.20, 4 Dec 2026):
// levels good, its level-40 tracks (group A) about 10% too quiet (63 -> 69; 100 -> 93).
export const LEVEL_CURVE = 0.32;
const UNPITCHED = 60;

export function fingerprint(pcm) {
  let h = 0x811c9dc5;
  for (let i = 0; i < pcm.length; i++) h = Math.imul(h ^ pcm[i], 0x01000193);
  return `${pcm.length}:${(h >>> 0).toString(16)}`;
}
const safeName = (s) => (s || 'sample').toLowerCase().replace(/[^a-z0-9 ._-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 24) || 'sample';

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const noteName = (n) => `${NOTE_NAMES[n % 12]}${Math.floor(n / 12) - 1}`;

// One region of a multisample as plain 16-bit PCM bytes: with a loop, the loop repeats until
// `frames` (then a 50 ms fade); without one, the region as it is.
export function regionPcm(wav, r, frames) {
  const ch = wav.channels;
  const src = new Int16Array(wav.pcm.buffer.slice(wav.pcm.byteOffset, wav.pcm.byteOffset + wav.pcm.length));
  const a = r['sample.start'], e = r['sample.end'], ls = r['sound.loopstart'], le = r['sound.loopend'];
  if (!(ls >= a && le > ls && le <= e)) return new Uint8Array(src.slice(a * ch, e * ch).buffer);
  const n = Math.max(frames, le - a);
  const out = new Int16Array(n * ch);
  const fade = Math.min(n, Math.round(0.05 * wav.rate));
  for (let i = 0, f = a; i < n; i++, f++) {
    if (f >= le) f = ls;
    const g = i >= n - fade ? (n - i) / fade : 1;
    for (let c = 0; c < ch; c++) out[i * ch + c] = Math.round(src[f * ch + c] * g);
  }
  return new Uint8Array(out.buffer);
}

// The default layout: two tracks per group, in track order.
export const pairedGroups = (n) => Array.from({ length: n }, (_, t) => Math.min(GROUPS.length - 1, t >> 1));

// The pads, groups and effect, without the samples: what songToEP will lay out, so a page can
// show each group's pads and FX amount before building. opts as songToEP's.
// Returns { fx, pads (Map hit key -> pad), padList, fxSends, groupParams, report (partial) }.
export function layoutSong(song, opts = {}) {
  const report = { warnings: [] };
  const trackOf = (t) => ({ length: 127, level: 100, pan: 64, reverb: 0, delay: 0, mono: false, ...song.tracks[t] });

  // The master effect: the one the song leans on more (send x level over the tracks that play).
  const playing = [...new Set(song.hits.map((h) => h.track))].sort((a, b) => a - b);
  const weight = (k) => playing.reduce((n, t) => n + trackOf(t)[k] * trackOf(t).level, 0);
  let fx = opts.fx ?? (song.fxOff ? 'none' : weight('reverb') >= weight('delay') ? 'reverb' : 'delay');
  if (fx !== 'none' && !weight(fx) && opts.fx == null) fx = 'none';
  // A track's send to the EP's one effect is its wetness: its two sends together, so a track
  // that only echoes still gets some of the reverb (and the other way round).
  // A track that sends to both counts both (capped at 127): VOODOO PEOPLE's Track 1 (reverb 16,
  // delay 30) sounded too dry on Ian's EP-40 at its bigger send alone (Rhythm2EP 0.20, 4 Dec 2026).
  const sendOf = (t) => (fx === 'none' ? 0 : Math.min(127, trackOf(t).reverb + trackOf(t).delay));
  report.fx = { effect: fx, reverb: Math.round(weight('reverb') / 127), delay: Math.round(weight('delay') / 127) };

  // Pads: one per (track, sound), in order of first use within each track, in the track's group.
  const keyOf = (h) => `${h.track}:${h.sound}`;
  const keysByTrack = new Map();
  for (const h of [...song.hits].sort((a, b) => a.track - b.track || a.tick - b.tick)) {
    const ks = keysByTrack.get(h.track) ?? keysByTrack.set(h.track, []).get(h.track);
    if (!ks.some((k) => k.key === keyOf(h))) ks.push({ key: keyOf(h), track: h.track, sound: h.sound });
  }
  const groupOf = opts.groups ?? pairedGroups(Math.max(song.tracks.length, ...playing.map((t) => t + 1)));
  // Two passes: every track first fills its own group; what doesn't fit then goes, track by
  // track, to the group with most room left (one group per track while it has room).
  const used = GROUPS.map(() => 0);
  const pads = new Map();
  const moved = new Map();
  const place = (k, g) => { pads.set(k.key, { group: g, pad: PAD_ORDER[used[g]++], track: k.track, sound: k.sound, sample: k.sound, pitched: false }); };
  const overflow = [];
  for (const [t, ks] of [...keysByTrack].sort((a, b) => a[0] - b[0])) {
    const g = Math.max(0, Math.min(GROUPS.length - 1, groupOf[t] ?? GROUPS.length - 1));
    for (const k of ks) if (used[g] < PADS_PER_GROUP) place(k, g); else overflow.push(k);
  }
  const spill = new Map();
  for (const k of overflow) {
    let g = spill.get(k.track);
    if (g == null || used[g] >= PADS_PER_GROUP) {
      g = used.map((u, i) => [PADS_PER_GROUP - u, i]).sort((x, y) => y[0] - x[0] || x[1] - y[1])[0];
      g = g[0] > 0 ? g[1] : null;
      spill.set(k.track, g);
    }
    if (g != null) { place(k, g); moved.set(k.track, (moved.get(k.track) ?? new Set()).add(GROUPS[g].toUpperCase())); continue; }
    // All 48 pads taken: play the same sound from another track's pad if there is one.
    const same = [...pads.values()].find((q) => q && q.sound === k.sound);
    if (same) { pads.set(k.key, same); same.merged = true; continue; }
    report.warnings.push(`Track ${k.track + 1}, ${song.sounds[k.sound].name}: no pad left (48 used), dropped.`);
    pads.set(k.key, null);
  }
  for (const [t, gs] of moved) report.warnings.push(`Track ${t + 1}: its group is full (12 pads), so some of its sounds are in group ${[...gs].join(', ')}.`);
  for (const h of song.hits) {
    const p = pads.get(keyOf(h));
    if (p && h.note != null && h.note !== UNPITCHED) p.pitched = true;
  }
  const padList = [...new Set(pads.values())].filter(Boolean);
  // Each group's FX amount: the pad-weighted mean of its tracks' wetness, 0-127 -> 0-1.
  const fxSends = GROUPS.map((_, g) => {
    const ps = padList.filter((p) => p.group === g);
    // On a square-root curve: VOODOO PEOPLE 0.20 on Ian's EP-40 (4 Dec 2026, linear: A 0.17, B
    // 0.11, D 0.20) had no audible reverb on B and D, and A needed 0.53. Now A 0.49, B 0.33, D 0.47.
    return fx === 'none' || !ps.length ? 0 : Math.sqrt(ps.reduce((n, p) => n + sendOf(p.track), 0) / ps.length / 127);
  });
  // Overrides from the page (each 0-1, or null for the automatic value).
  if (fx !== 'none') opts.groupFx?.forEach((v, g) => { if (v != null) fxSends[g] = Math.max(0, Math.min(1, v)); });
  report.fx.groups = GROUPS.map((g, gi) => ({
    group: g.toUpperCase(), send: Math.round(fxSends[gi] * 127), auto: opts.groupFx?.[gi] == null,
    pads: padList.filter((p) => p.group === gi).length,
    tracks: [...new Set(padList.filter((p) => p.group === gi).map((p) => p.track))].map((t) => ({ track: t + 1, send: sendOf(t) })),
  })).filter((x) => x.tracks.length);

  // Other group fader parameters (-1 = never moved, as a fresh project): the group level, if
  // given, and with opts.groupFilters the low-pass (parameter 3) and high-pass (4) from the
  // source tracks' filters (track lp/hp 0-127; lp 127 and hp 0 are open), the pad-weighted mean
  // of the group's tracks. Parameters 3 and 4 as filters are likely but not confirmed
  // (ep-file-formats.md), and the EP's filter curve is not known: experimental.
  const groupParams = GROUPS.map(() => Array(GROUP_PARAMS).fill(-1));
  GROUPS.forEach((_, g) => {
    groupParams[g][GROUP_PARAM.fxSend] = fxSends[g];
    const lv = opts.groupLevels?.[g];
    if (lv != null) groupParams[g][GROUP_PARAM.level] = Math.max(0, Math.min(1, lv));
    const ps = padList.filter((p) => p.group === g);
    if (!opts.groupFilters || !ps.length) return;
    const mean = (k, open) => ps.reduce((n, p) => n + (trackOf(p.track)[k] ?? open), 0) / ps.length;
    const lp = mean('lp', 127), hp = mean('hp', 0);
    if (lp < 127) groupParams[g][GROUP_PARAM.lowPass] = lp / 127;
    if (hp > 0) groupParams[g][GROUP_PARAM.highPass] = hp / 127;
  });
  report.groupParams = groupParams;
  return { fx, pads, padList, fxSends, groupParams, report, trackOf, keyOf };
}

// opts: groups (track -> 0-3), fx ('reverb' | 'delay' | 'none'), pan (false = all centre),
// tempo (override), firstSlot, deviceSounds, tailBars, model (default 'ep40'),
// groupFx / groupLevels (4 x 0-1 or null: a group's FX amount or level instead of the automatic
// one), groupFilters (true: group low/high-pass from the tracks' filters; experimental).
export async function songToEP(song, template, opts = {}) {
  const firstSlot = opts.firstSlot ?? 900;
  const device = opts.deviceSounds ?? new Map();
  let cursor = firstSlot;
  const PPQ = song.ppq;
  const scale = PPQ / TICKS_PER_BEAT;
  const bpm = opts.tempo ?? song.tempo;
  const model = getModel(opts.model);
  const lay = layoutSong(song, opts);
  const { fx, pads, padList, groupParams, trackOf, keyOf } = lay;
  const report = { name: song.name, tempo: bpm, model: model.short, tested: model.tested, pads: [], scenes: 0, song: [], ...lay.report };

  // Samples: one sound slot per distinct sample.
  const slotOf = new Map();
  const sounds = [];
  for (const p of padList) {
    if (slotOf.has(p.sample)) continue;
    const s = song.sounds[p.sample];
    const wav = readWav(await s.load());
    if (wav.format !== 1 || wav.bits !== 16) throw new Error(`${s.name}: only 16-bit PCM samples are supported.`);
    const fp = fingerprint(wav.pcm);
    const ours = new Set(sounds.map((x) => x.slot));
    let slot = [...device].find(([k, f]) => k >= firstSlot && f === fp && !ours.has(k))?.[0];
    const reused = slot != null;
    if (!reused) {
      while (device.has(cursor) || ours.has(cursor)) cursor++;
      if (cursor > 999) throw new Error(`Not enough free sound slots from ${firstSlot} to 999.`);
      slot = cursor++;
    }
    slotOf.set(p.sample, slot);
    const snd = { slot, reused, name: safeName(s.name), wav, frames: wav.pcm.length / (2 * wav.channels), shift: 0 };
    const multi = wav.tnge?.['sample.mode'] === 'multi' && Array.isArray(wav.tnge.regions) && wav.tnge.regions.length ? wav.tnge.regions : null;
    if (multi && model.multi) {
      // A multisample (an EP_GM instrument): its regions and sustain loops go with it; its pad
      // plays in key mode at the real note (the sound's root is 60, each region keeps its own).
      snd.tnge = { 'sample.mode': 'multi', regions: multi, 'envelope.release': wav.tnge['envelope.release'] ?? 255 };
      snd.sustain = multi.some((r) => r['sound.loopstart'] >= 0 && r['sound.loopend'] > r['sound.loopstart']);
    } else if (multi) {
      // Models without multisamples get the one region nearest the middle of the notes the
      // sound plays, without its loop, and its notes are moved to that region's root.
      const notes = song.hits.filter((h) => h.sound === p.sample && h.note != null).map((h) => h.note).sort((a, b) => a - b);
      const mid = notes.length ? notes[notes.length >> 1] : UNPITCHED;
      const dist = (r) => (mid < r['sample.lokey'] ? r['sample.lokey'] - mid : mid > r['sample.hikey'] ? mid - r['sample.hikey'] : 0);
      const r = multi.reduce((a, b) => (dist(b) < dist(a) ? b : a));
      // A looped region is played out: its loop repeated for as long as the sound's longest note
      // (8 s at most, as Tracks2EP's renders), then faded.
      const longest = Math.min(8, Math.max(1, ...song.hits.filter((h) => h.sound === p.sample && h.dur).map((h) => h.dur / ((song.ppq * bpm) / 60))));
      const pcm = regionPcm(wav, r, Math.round(longest * wav.rate));
      snd.wav = { ...wav, pcm, tnge: null };
      snd.frames = pcm.length / (2 * wav.channels);
      snd.shift = UNPITCHED - r['sound.rootnote'];
      if (multi.length > 1) report.warnings.push(`${s.name}: the ${model.short} has no multisamples, so one of its key ranges (root ${noteName(r['sound.rootnote'])}) plays all its notes${r['sound.loopstart'] >= 0 ? ', its loop written out to the longest note' : ''}.`);
      else if (r['sound.loopstart'] >= 0) report.warnings.push(`${s.name}: the ${model.short} has no sample loops, so its loop is written out to its longest note (${longest.toFixed(1)} s).`);
    }
    sounds.push(snd);
  }
  const soundBySlot = new Map(sounds.map((s) => [s.slot, s]));
  // Multisamples, and regions moved to their root, play at the note: key mode.
  for (const p of padList) { const snd = soundBySlot.get(slotOf.get(p.sample)); if (snd.tnge || snd.shift) p.pitched = true; }
  let unheld = 0;

  // How long each hit sounds. On a monophonic track (every Circuit Rhythm track) a new hit cuts
  // the one before it; a hit with a `dur` (a synth note) stops when its note ends; otherwise a
  // hit plays the sample to its end, as shortened by the track's length (the Rhythm's Length macro). EP pads overlap freely, so a pad whose hits must be cut
  // short plays in key mode, which stops each note at its length (with a short release).
  const ticksPerSecond = (PPQ * bpm) / 60;
  const durOf = new Map();
  const byTrack = new Map();
  for (const h of song.hits) if (pads.get(keyOf(h))) (byTrack.get(h.track) ?? byTrack.set(h.track, []).get(h.track)).push(h);
  for (const [t, hs] of byTrack) {
    const tr = trackOf(t);
    hs.sort((a, b) => a.tick - b.tick);
    hs.forEach((h, i) => {
      const p = pads.get(keyOf(h));
      const snd = soundBySlot.get(slotOf.get(p.sample));
      const shift = p.pitched ? 2 ** (((h.note ?? UNPITCHED) + snd.shift - UNPITCHED) / 12) : 1;   // key mode repitches
      // A multisample with sustain loops holds for as long as the note does.
      const sampleTicks = snd.sustain ? Infinity : ((snd.frames * tr.length) / 127 / snd.wav.rate / shift) * ticksPerSecond;
      const next = tr.mono ? hs.slice(i + 1).find((n) => n.tick > h.tick) : null;
      const cut = Math.min(next ? next.tick - h.tick : Infinity, h.dur ?? Infinity);
      const dur = Math.min(sampleTicks, cut);
      if (dur === Infinity) unheld++;
      if (dur < sampleTicks - PPQ / 16 || snd.tnge) p.gated = true;
      durOf.set(h, dur === Infinity ? PPQ * 4 : dur);
    });
  }
  if (unheld) report.warnings.push(`${unheld} notes on sustaining sounds had no length; each was given one bar.`);
  const modeOf = (p) => (p.pitched || p.gated ? 'key' : 'oneshot');

  // Scenes: each source section (a Circuit scene) used, in order of first appearance.
  const sceneNo = new Map();
  const sceneParts = [];
  for (const st of song.sections) {
    if (sceneNo.has(st.id)) continue;
    if (sceneNo.size >= MAX_SCENES) { report.warnings.push('More than 99 scenes: the rest were left out.'); break; }
    sceneNo.set(st.id, sceneNo.size + 1);
    let bars = Math.ceil(st.length / scale / TICKS_PER_BAR);
    if (st.length / scale % TICKS_PER_BAR) report.warnings.push(`${st.label} is not a whole number of bars; its EP patterns are rounded up to ${bars}.`);
    if (bars > MAX_BARS) { report.warnings.push(`${st.label} is longer than 99 bars and was cut.`); bars = MAX_BARS; }
    sceneParts.push({ start: st.tick, length: st.length, bars, events: GROUPS.map(() => []) });
  }
  for (const h of song.hits) {
    const p = pads.get(keyOf(h));
    if (!p) continue;
    const shift = soundBySlot.get(slotOf.get(p.sample)).shift;
    const sc = song.sections.find((s) => h.tick >= s.tick && h.tick < s.tick + s.length);
    // Only the scene's first appearance is written; later repeats reuse its patterns.
    const first = sc && sceneParts[sceneNo.get(sc.id) - 1];
    if (!first || first.start !== sc.tick) continue;
    const pos = Math.round((h.tick - sc.tick) / scale);
    if (pos >= first.bars * TICKS_PER_BAR) continue;
    first.events[p.group].push({
      pos, pad: p.pad,
      note: p.pitched ? Math.max(0, Math.min(127, (h.note ?? UNPITCHED) + shift)) : UNPITCHED,
      vel: h.vel, dur: Math.max(1, Math.min(0xffff, Math.round(durOf.get(h) / scale))),
    });
  }
  const songList = song.sections.map((s) => sceneNo.get(s.id)).filter(Boolean);
  if (songList.length > MAX_SONG) { report.warnings.push('Song longer than 99 positions: cut to 99.'); songList.length = MAX_SONG; }
  // A short silent scene at the end, so the last notes ring out instead of stopping dead when
  // song mode reaches its end.
  const tailBars = opts.tailBars ?? 2;
  if (tailBars > 0 && sceneParts.length < MAX_SCENES && songList.length < MAX_SONG) {
    sceneParts.push({ start: -1, length: 0, bars: tailBars, events: GROUPS.map(() => []), tail: true });
    songList.push(sceneParts.length);
  }

  // Pad settings: the track's length becomes the pad's trim, its level the pad's volume on a
  // gentle curve (LEVEL_CURVE: 127 = 100, the EP's default; 76 = 85, 40 = 69; tuned by ear on Ian's EP-40
  // against the Rhythm, 3 Dec 2026), its pan the pad's pan; key-mode pads get a short release.
  const padSettings = (p, snd) => {
    const tr = trackOf(p.track);
    return {
      sound: snd.slot, frames: snd.frames, trim: snd.tnge ? snd.frames : Math.max(1, Math.round((snd.frames * tr.length) / 127)), bpm,
      mode: modeOf(p), volume: Math.round(100 * (tr.gain ?? 1) * (Math.min(127, tr.level) / 127) ** LEVEL_CURVE), release: modeOf(p) === 'key' ? tr.release ?? 15 : 255,
      // Pan 0-127 (64 = centre) onto the EP's -16..16.
      pan: opts.pan === false ? 0 : Math.round(((Math.min(127, tr.pan) - 64) / (tr.pan > 64 ? 63 : 64)) * PAN_RANGE),
    };
  };

  // Project files, in the order the device writes them.
  const files = [];
  if (template.fx) {
    // Only the effect type: the EP-40's effect knobs are device-wide (Ian, 3 Dec 2026, OS 2.5.1),
    // so knob values in an uploaded project are ignored; the report asks the user to set them
    // to taste.
    const data = fitFx(fxFile(template.fx, FX[fx]), model);
    files.push({ name: 'fx_settings', data });
  }
  else if (fx !== 'none') report.warnings.push('The template has no fx_settings file, so the master effect was not set.');
  files.push({ name: 'pads' });
  for (let g = 0; g < GROUPS.length; g++) {
    files.push({ name: `pads/${GROUPS[g]}` });
    for (let i = 0; i < PADS_PER_GROUP; i++) {
      const p = padList.find((q) => q.group === g && q.pad === i);
      const snd = p && soundBySlot.get(slotOf.get(p.sample));
      files.push({
        name: `pads/${GROUPS[g]}/p${String(i + 1).padStart(2, '0')}`,
        data: fitPad(padFile(snd ? padSettings(p, snd) : { bpm }), model),
      });
    }
  }
  files.push({ name: 'patterns' });
  sceneParts.forEach((sc, k) => {
    GROUPS.forEach((g, gi) => {
      files.push({ name: `patterns/${g}${String(k + 1).padStart(2, '0')}`, data: patternFile(sc.bars, sc.events[gi]) });
    });
  });
  const sceneRecords = sceneParts.map((_, k) => [k + 1, k + 1, k + 1, k + 1]);
  files.push({ name: 'scenes', data: scenesFile(template.scenes, sceneRecords, songList) });
  files.push({ name: 'settings', data: fitSettings(settingsFile(template.settings, bpm, { params: groupParams }), model) });

  const tar = writeTar(files);
  const meta = metaFor(model);
  const entries = [{ name: '/projects/P01.tar', data: tar }];
  for (const s of sounds) {
    entries.push({ name: `/sounds/${s.slot} ${s.name}.wav`, data: epWav({ channels: s.wav.channels, rate: s.wav.rate, pcm: s.wav.pcm, ...(s.tnge ? { playmode: 'key', tnge: s.tnge } : {}) }) });
  }
  if (meta) entries.push({ name: '/meta.json', data: new TextEncoder().encode(JSON.stringify(meta)) });

  report.scenes = sceneParts.length;
  report.song = songList;
  report.bars = sceneParts.reduce((n, s) => n + s.bars, 0);
  report.notes = sceneParts.reduce((n, s) => n + s.events.reduce((m, e) => m + e.length, 0), 0);
  report.pads = padList.map((p) => ({
    pad: `${GROUPS[p.group].toUpperCase()}${PAD_LABEL[p.pad]}`, file: `${GROUPS[p.group]}/p${String(p.pad + 1).padStart(2, '0')}`, track: p.track + 1, trackName: song.tracks[p.track]?.name,
    sample: song.sounds[p.sample].name, sound: p.sample, slot: slotOf.get(p.sample), mode: modeOf(p),
    pan: padSettings(p, soundBySlot.get(slotOf.get(p.sample))).pan, shift: soundBySlot.get(slotOf.get(p.sample)).shift,
  }));
  report.sampleBytes = sounds.reduce((n, s) => n + (s.reused ? 0 : s.wav.pcm.length), 0);
  report.reused = sounds.filter((s) => s.reused).length;   // sample memory the upload needs
  report.slots = sounds.length ? [sounds[0].slot, sounds[sounds.length - 1].slot] : [];
  if (!opts.deviceSounds && sounds.length) report.warnings.push(`No device backup given: check that sound slots ${report.slots.join('-')} are empty, or the sample tool may put these samples in other free slots, including factory ones below 900.`);
  return { blob: await writeZipDeflate(entries), report };
}
