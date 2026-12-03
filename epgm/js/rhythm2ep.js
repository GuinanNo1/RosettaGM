// Rhythm2EP: a Circuit Rhythm project -> an EP-40 project backup (.ppak) with its samples,
// ready to upload to any project slot with the EP sample tool.
//
// How the song is laid out:
// - Every (track, sample) pair the song plays becomes one EP pad, filled group A to D in
//   order (48 pads at most). Pads play one-shot unless their hits are transposed or must be
//   cut short (each Rhythm track is monophonic), when they play in key mode.
// - Each track's Length macro and level carry over as the pad's trim and volume.
// - Song mode ends with a two-bar silent scene, so the last notes ring out.
// - With Mute Recall on, each scene's muted tracks are left out of its patterns.
// - Each Circuit scene the song uses becomes an EP scene, with one pattern per group as long
//   as the scene (rounded up to whole bars, 99 at most). The scene order becomes the EP's
//   song mode, so pressing play in song mode plays the whole song.
// - Samples go into the .ppak at sound slots from `firstSlot` (default 900) up, so they don't
//   replace sounds already on the device; check those slots are free first.
//
// Reuses circuitgm's Rhythm reader and song renderer, so timing, swing, chains and micro-steps
// come out as Circuit2MIDI hears them.
import { songOf, renderSong, sceneOrder, defaultOrderKind, PPQ } from '../../circuitgm/js/song.js';
import { readZip, writeZipDeflate } from '../../circuitgm/js/vendor/zip.js';
import { readTar, writeTar } from './eptar.js';
import {
  TICKS_PER_BEAT, TICKS_PER_BAR, GROUPS, PADS_PER_GROUP, MAX_BARS, MAX_SCENES, MAX_SONG,
  padFile, patternFile, scenesFile, settingsFile, fxFile, epWav, readWav,
} from './epproject.js';

export const VERSION = '0.7';
const MAX_PADS = GROUPS.length * PADS_PER_GROUP;
const UNPITCHED = 60;

// The parts of a device-saved EP-40 project backup that we copy rather than invent.
export async function loadTemplate(buffer) {
  const zip = readZip(buffer);
  const metaGet = zip.get('/meta.json') ?? zip.get('meta.json');
  const tarName = [...zip.keys()].find((n) => /projects\/P\d\d\.tar$/.test(n));
  if (!metaGet || !tarName) throw new Error('The template is not an EP project backup (.ppak).');
  const meta = JSON.parse(new TextDecoder().decode(await metaGet()));
  if (meta.device_sku !== 'TE032AS006') throw new Error(`The template is from ${meta.device_name ?? 'another device'}; Rhythm2EP writes EP-40 projects.`);
  const files = new Map(readTar(new Uint8Array(await zip.get(tarName)())).map((e) => [e.name, e.data]));
  for (const need of ['settings', 'scenes']) if (!files.get(need)?.length) throw new Error(`The template has no ${need} file; save it from a project with at least one scene.`);
  return { meta, settings: files.get('settings'), scenes: files.get('scenes'), fx: files.get('fx_settings') ?? null };
}

// The sounds on a device, from backups saved from it (a full .pak lists every sound; a project
// .ppak only its own): Map slot -> fingerprint of the sample data. Pass it as opts.deviceSounds:
// samples already on the device (in a slot from firstSlot up) reuse their slot, and new ones go
// only into free slots. Otherwise the sample tool puts a sample whose slot is taken by a
// different sound in some other free slot, which can be a factory slot below 900.
export async function deviceSounds(buffer) {
  const out = new Map();
  const zip = readZip(buffer);
  for (const [name, get] of zip) {
    const m = name.match(/^\/?sounds\/(\d{1,4})[ .]/);
    if (!m) continue;
    try { out.set(Number(m[1]), fingerprint(readWav(new Uint8Array(await get())).pcm)); } catch { out.set(Number(m[1]), null); }
  }
  return out;
}
function fingerprint(pcm) {
  let h = 0x811c9dc5;
  for (let i = 0; i < pcm.length; i++) h = Math.imul(h ^ pcm[i], 0x01000193);
  return `${pcm.length}:${(h >>> 0).toString(16)}`;
}

const safeName = (s) => (s || 'sample').toLowerCase().replace(/[^a-z0-9 ._-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 24) || 'sample';

// pack: from circuitgm/js/pack.js loadPack; entry: one of pack.projects.
// Returns { blob, report } where report lists what was kept, merged or dropped.
export async function rhythmToEP(pack, entry, template, opts = {}) {
  if (pack.product !== 'circuit-rhythm') throw new Error('Rhythm2EP converts Circuit Rhythm packs.');
  const firstSlot = opts.firstSlot ?? 900;
  const device = opts.deviceSounds ?? new Map();
  let cursor = firstSlot;
  const song = songOf(pack, entry);
  const order = opts.order ?? sceneOrder(song, defaultOrderKind(song));
  // Scene mutes: with Mute Recall on, each Rhythm scene stores which tracks it mutes (bit t of
  // the scene's mask = track t+1 muted). Every EP scene has its own patterns, so a muted track's
  // notes are simply left out of that scene.
  const sceneMutes = opts.sceneMutes ?? entry.project?.muteRecall === 1;
  const r = renderSong(song, { order, sceneMutes });
  const scale = PPQ / TICKS_PER_BEAT;                 // 1440 -> 96: 15
  const bpm = opts.tempo ?? song.tempo;   // a tempo override, e.g. when the song was synced to another device
  const report = { name: song.name, tempo: bpm, warnings: [], pads: [], scenes: 0, song: [] };

  // Pads: one per (track, sample), in order of track then first use.
  const keyOf = (h) => `${h.track}:${h.sample}`;
  const pads = new Map();
  for (const h of [...r.hits].sort((a, b) => a.track - b.track || a.tick - b.tick)) {
    if (h.sample == null || !pack.samples[h.sample]?.present) continue;
    let p = pads.get(keyOf(h));
    if (!p) {
      if (pads.size >= MAX_PADS) {
        // Out of pads: play the same sample from another track's pad if there is one.
        const same = [...pads.values()].find((q) => q.sample === h.sample);
        if (same) { pads.set(keyOf(h), same); same.merged = true; continue; }
        report.warnings.push(`Track ${h.track + 1}, ${pack.samples[h.sample].name}: no pad left (48 used), dropped.`);
        pads.set(keyOf(h), null);
        continue;
      }
      const i = new Set(pads.values()).size;
      p = { index: i, group: Math.floor(i / PADS_PER_GROUP), pad: i % PADS_PER_GROUP, track: h.track, sample: h.sample, pitched: false };
      pads.set(keyOf(h), p);
    }
    if (p && h.note != null && h.note !== UNPITCHED) p.pitched = true;
  }
  const padList = [...new Set(pads.values())].filter(Boolean);

  // Samples: one sound slot per distinct sample.
  const slotOf = new Map();
  const sounds = [];
  for (const p of padList) {
    if (slotOf.has(p.sample)) continue;
    const s = pack.samples[p.sample];
    const wav = readWav(new Uint8Array(await pack.zip.get(s.url)()));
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
    sounds.push({ slot, reused, name: safeName(s.name), wav, frames: wav.pcm.length / (2 * wav.channels) });
  }
  const soundBySlot = new Map(sounds.map((s) => [s.slot, s]));

  // How long each hit sounds. A Circuit Rhythm track is monophonic: a new hit cuts the one
  // before it. A one-shot track (Slope at or left of centre) plays the sample to its end, as
  // shortened by the Length macro. (Gated playback is a per-sample setting we haven't found in
  // the project file yet, so every track is treated as one-shot; Slope is an envelope, not the mode.)
  // EP pads overlap freely, so a pad whose hits must be cut short plays in key mode, which
  // stops each note at its length (with a short release).
  const rows = entry.project?.mix?.rows ?? [];
  const trackOf = (t) => {
    const row = rows[t];
    return { length: row ? row[12] : 127, level: row ? row[26] : 100 };
  };
  const ticksPerSecond = (PPQ * bpm) / 60;
  const durOf = new Map();
  const byTrack = new Map();
  for (const h of r.hits) if (pads.get(keyOf(h))) (byTrack.get(h.track) ?? byTrack.set(h.track, []).get(h.track)).push(h);
  for (const [t, hs] of byTrack) {
    const tr = trackOf(t);
    hs.sort((a, b) => a.tick - b.tick);
    hs.forEach((h, i) => {
      const p = pads.get(keyOf(h));
      const snd = soundBySlot.get(slotOf.get(p.sample));
      const shift = p.pitched ? 2 ** (((h.note ?? UNPITCHED) - UNPITCHED) / 12) : 1;
      const sampleTicks = ((snd.frames * tr.length) / 127 / snd.wav.rate / shift) * ticksPerSecond;
      const next = hs.slice(i + 1).find((n) => n.tick > h.tick);
      const cut = next ? next.tick - h.tick : Infinity;
      const dur = Math.min(sampleTicks, cut);
      if (dur < sampleTicks - PPQ / 16) p.gated = true;
      durOf.set(h, dur);
    });
  }
  const modeOf = (p) => (p.pitched || p.gated ? 'key' : 'oneshot');

  // Scenes: each Circuit scene used, in order of first appearance.
  const sceneNo = new Map();
  const sceneParts = [];
  for (const st of r.sceneStarts) {
    if (sceneNo.has(st.scene)) continue;
    if (sceneNo.size >= MAX_SCENES) { report.warnings.push('More than 99 scenes: the rest were left out.'); break; }
    sceneNo.set(st.scene, sceneNo.size + 1);
    let bars = Math.ceil(st.length / scale / TICKS_PER_BAR);
    if (st.length / scale % TICKS_PER_BAR) report.warnings.push(`Circuit scene ${st.scene + 1} is not a whole number of bars; its EP patterns are rounded up to ${bars}.`);
    if (bars > MAX_BARS) { report.warnings.push(`Circuit scene ${st.scene + 1} is longer than 99 bars and was cut.`); bars = MAX_BARS; }
    sceneParts.push({ start: st.tick, length: st.length, bars, events: GROUPS.map(() => []) });
  }
  for (const h of r.hits) {
    const p = pads.get(keyOf(h));
    if (!p) continue;
    const sc = r.sceneStarts.find((s) => h.tick >= s.tick && h.tick < s.tick + s.length);
    // Only the scene's first appearance is written; later repeats reuse its patterns.
    const first = sc && sceneParts[sceneNo.get(sc.scene) - 1];
    if (!first || first.start !== sc.tick) continue;
    const pos = Math.round((h.tick - sc.tick) / scale);
    if (pos >= first.bars * TICKS_PER_BAR) continue;
    first.events[p.group].push({
      pos, pad: p.pad,
      note: p.pitched ? Math.max(0, Math.min(127, h.note ?? UNPITCHED)) : UNPITCHED,
      vel: h.vel, dur: Math.max(1, Math.min(0xffff, Math.round(durOf.get(h) / scale))),
    });
  }
  const songList = r.sceneStarts.map((s) => sceneNo.get(s.scene)).filter(Boolean);
  if (songList.length > MAX_SONG) { report.warnings.push('Song longer than 99 positions: cut to 99.'); songList.length = MAX_SONG; }
  // A short silent scene at the end, so the last notes ring out instead of stopping dead when
  // song mode reaches its end.
  const tailBars = opts.tailBars ?? 2;
  if (tailBars > 0 && sceneParts.length < MAX_SCENES && songList.length < MAX_SONG) {
    sceneParts.push({ start: -1, length: 0, bars: tailBars, events: GROUPS.map(() => []), tail: true });
    songList.push(sceneParts.length);
  }

  // Pad settings: the track's Length macro becomes the pad's trim, its level the pad's volume
  // on a gentle curve (127 = 100, the EP's default; 76 = 81, 40 = 63), tuned by ear on Ian's
  // EP-40 against the Rhythm (3 Dec 2026, without FX, which make sends sound louder there),
  // (127 = 100, the EP's default), and key-mode pads get a short release.
  const padSettings = (p, snd) => {
    const tr = trackOf(p.track);
    return {
      sound: snd.slot, frames: snd.frames, trim: Math.max(1, Math.round((snd.frames * tr.length) / 127)), bpm,
      mode: modeOf(p), volume: Math.round(100 * (Math.min(127, tr.level) / 127) ** 0.4), release: modeOf(p) === 'key' ? 15 : 255,
    };
  };

  // Project files, in the order the device writes them.
  const files = [];
  if (template.fx) files.push({ name: 'fx_settings', data: fxFile(template.fx, 0) });
  files.push({ name: 'pads' });
  for (let g = 0; g < GROUPS.length; g++) {
    files.push({ name: `pads/${GROUPS[g]}` });
    for (let i = 0; i < PADS_PER_GROUP; i++) {
      const p = padList.find((q) => q.group === g && q.pad === i);
      const snd = p && soundBySlot.get(slotOf.get(p.sample));
      files.push({
        name: `pads/${GROUPS[g]}/p${String(i + 1).padStart(2, '0')}`,
        data: padFile(snd ? padSettings(p, snd) : { bpm }),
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
  files.push({ name: 'settings', data: settingsFile(template.settings, bpm) });

  const tar = writeTar(files);
  const meta = { ...template.meta, pak_type: 'project', generated_at: new Date().toISOString(), author: 'computer' };
  const entries = [{ name: '/projects/P01.tar', data: tar }];
  for (const s of sounds) {
    entries.push({ name: `/sounds/${s.slot} ${s.name}.wav`, data: epWav({ channels: s.wav.channels, rate: s.wav.rate, pcm: s.wav.pcm }) });
  }
  entries.push({ name: '/meta.json', data: new TextEncoder().encode(JSON.stringify(meta)) });

  report.scenes = sceneParts.length;
  report.song = songList;
  report.bars = sceneParts.reduce((n, s) => n + s.bars, 0);
  report.notes = sceneParts.reduce((n, s) => n + s.events.reduce((m, e) => m + e.length, 0), 0);
  report.pads = padList.map((p) => ({
    pad: `${GROUPS[p.group].toUpperCase()}${p.pad + 1}`, track: p.track + 1,
    sample: pack.samples[p.sample].name, slot: slotOf.get(p.sample), mode: modeOf(p),
  }));
  report.sampleBytes = sounds.reduce((n, s) => n + (s.reused ? 0 : s.wav.pcm.length), 0);
  report.reused = sounds.filter((s) => s.reused).length;   // sample memory the upload needs
  report.slots = sounds.length ? [sounds[0].slot, sounds[sounds.length - 1].slot] : [];
  if (!opts.deviceSounds && sounds.length) report.warnings.push(`No device backup given: check that sound slots ${report.slots.join('-')} are empty, or the sample tool may put these samples in other free slots, including factory ones below 900.`);
  return { blob: await writeZipDeflate(entries), report };
}
