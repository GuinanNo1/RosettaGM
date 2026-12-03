// Rhythm2EP: a Circuit Rhythm project -> an EP-40 project backup (.ppak) with its samples,
// ready to upload to any project slot with the EP sample tool.
//
// How the song is laid out:
// - Every (track, sample) pair the song plays becomes one EP pad, filled group A to D in
//   order (48 pads at most). Pads play one-shot unless their hits are transposed or must be
//   cut short (each Rhythm track is monophonic), when they play in key mode.
// - Each track's Length macro, level and pan carry over as the pad's trim, volume and pan.
// - The reverb or the delay, whichever the song sends more to, becomes the EP's master effect;
//   tracks are grouped by how much they send to it, and each group's FX send is set to match.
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
  padFile, patternFile, scenesFile, settingsFile, fxFile, epWav, readWav, FX, PAN_RANGE, PAD_ORDER, PAD_LABEL, fxKnobs,
} from './epproject.js';

export const VERSION = '0.9';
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

  // The mix. The Rhythm sends each track to a reverb and a delay; the EP has one master effect,
  // fed by a send per pad group. The effect the song leans on more (sum of send x level over
  // the tracks that play) becomes the master effect, and tracks with similar sends to it share
  // a group, so each group's send is close to its tracks' own.
  const mix = entry.project?.mix;
  const rows = mix?.rows ?? [];
  const trackOf = (t) => {
    const row = rows[t];
    return { length: row ? row[12] : 127, level: row ? row[26] : 100, pan: row ? row[27] : 64, reverb: row ? row[28] : 0, delay: row ? row[29] : 0 };
  };
  const playing = [...new Set(r.hits.filter((h) => h.sample != null && pack.samples[h.sample]?.present).map((h) => h.track))].sort((a, b) => a - b);
  const weight = (k) => playing.reduce((n, t) => n + trackOf(t)[k] * trackOf(t).level, 0);
  let fx = opts.fx ?? (mix?.fxOff ? 'none' : weight('reverb') >= weight('delay') ? 'reverb' : 'delay');
  if (fx !== 'none' && !weight(fx) && opts.fx == null) fx = 'none';
  const sendOf = (t) => (fx === 'none' ? 0 : trackOf(t)[fx]);
  report.fx = { effect: fx, reverb: Math.round(weight('reverb') / 127), delay: Math.round(weight('delay') / 127) };

  // Pads: one per (track, sample), in order of first use within each track.
  const keyOf = (h) => `${h.track}:${h.sample}`;
  const keysByTrack = new Map();
  for (const h of [...r.hits].sort((a, b) => a.track - b.track || a.tick - b.tick)) {
    if (h.sample == null || !pack.samples[h.sample]?.present) continue;
    const ks = keysByTrack.get(h.track) ?? keysByTrack.set(h.track, []).get(h.track);
    if (!ks.some((k) => k.key === keyOf(h))) ks.push({ key: keyOf(h), track: h.track, sample: h.sample });
  }
  const total = [...keysByTrack.values()].reduce((n, ks) => n + ks.length, 0);
  // Which group each pad goes in: tracks sorted by send (a track with more than 12 pads in
  // runs of 12), cut into at most four groups of up to 12 pads, choosing the cuts that keep
  // sends closest to their group's (least squares over pads). With more than 48 pads, or no
  // effect, tracks simply fill the groups in order.
  const pads = new Map();
  let grouped = false;
  if (fx !== 'none' && total <= MAX_PADS) {
    const units = [];
    for (const t of [...keysByTrack.keys()].sort((a, b) => sendOf(a) - sendOf(b) || a - b)) {
      const ks = keysByTrack.get(t);
      for (let i = 0; i < ks.length; i += PADS_PER_GROUP) units.push({ send: sendOf(t), keys: ks.slice(i, i + PADS_PER_GROUP) });
    }
    const n = units.length;
    const cost = (i, j) => {             // units[i..j-1] in one group
      let pads = 0, sum = 0, e = 0;
      for (let k = i; k < j; k++) { pads += units[k].keys.length; sum += units[k].keys.length * units[k].send; }
      if (pads > PADS_PER_GROUP) return Infinity;
      for (let k = i; k < j; k++) e += units[k].keys.length * (units[k].send - sum / pads) ** 2;
      return e;
    };
    // best[g][j]: least error putting the first j units into g groups.
    const best = Array.from({ length: GROUPS.length + 1 }, () => Array(n + 1).fill(Infinity));
    const cut = Array.from({ length: GROUPS.length + 1 }, () => Array(n + 1).fill(0));
    best[0][0] = 0;
    for (let g = 1; g <= GROUPS.length; g++) for (let j = 1; j <= n; j++) for (let i = g - 1; i < j; i++) {
      const v = best[g - 1][i] + cost(i, j);
      if (v < best[g][j] - 1e-9) { best[g][j] = v; cut[g][j] = i; }
    }
    const least = Math.min(...best.map((x) => x[n]));
    if (Number.isFinite(least)) {
      // Fewest groups that reach the least error, so tracks with equal sends stay together;
      // the driest tracks (usually the drums) in group A.
      let g = best.findIndex((x) => x[n] <= least + 1e-9);
      const groupOf = new Map();
      for (let j = n; g > 0; g--) { const i = cut[g][j]; for (let k = i; k < j; k++) groupOf.set(units[k], g - 1); j = i; }
      const used = GROUPS.map(() => 0);
      // Within a group, pads in track order.
      for (const u of [...units].sort((x, y) => groupOf.get(x) - groupOf.get(y) || x.keys[0].track - y.keys[0].track)) {
        const gi = groupOf.get(u);
        for (const k of u.keys) {
          const i = gi * PADS_PER_GROUP + used[gi]++;
          pads.set(k.key, { index: i, group: gi, pad: PAD_ORDER[i % PADS_PER_GROUP], track: k.track, sample: k.sample, pitched: false });
        }
      }
      grouped = true;
    }
  }
  if (!grouped) {
    for (const ks of keysByTrack.values()) for (const k of ks) {
      if (pads.size >= MAX_PADS) {
        // Out of pads: play the same sample from another track's pad if there is one.
        const same = [...pads.values()].find((q) => q && q.sample === k.sample);
        if (same) { pads.set(k.key, same); same.merged = true; continue; }
        report.warnings.push(`Track ${k.track + 1}, ${pack.samples[k.sample].name}: no pad left (48 used), dropped.`);
        pads.set(k.key, null);
        continue;
      }
      const i = new Set([...pads.values()].filter(Boolean)).size;
      pads.set(k.key, { index: i, group: Math.floor(i / PADS_PER_GROUP), pad: PAD_ORDER[i % PADS_PER_GROUP], track: k.track, sample: k.sample, pitched: false });
    }
  }
  for (const h of r.hits) {
    const p = pads.get(keyOf(h));
    if (p && h.note != null && h.note !== UNPITCHED) p.pitched = true;
  }
  const padList = [...new Set(pads.values())].filter(Boolean);
  // Each group's send: the pad-weighted mean of its tracks' sends, 0-127 -> 0-1.
  const fxSends = GROUPS.map((_, g) => {
    const ps = padList.filter((p) => p.group === g);
    return fx === 'none' || !ps.length ? 0 : ps.reduce((n, p) => n + sendOf(p.track), 0) / ps.length / 127;
  });
  report.fx.groups = GROUPS.map((g, gi) => ({
    group: g.toUpperCase(), send: Math.round(fxSends[gi] * 127),
    tracks: [...new Set(padList.filter((p) => p.group === gi).map((p) => p.track))].map((t) => ({ track: t + 1, send: sendOf(t) })),
  })).filter((x) => x.tracks.length);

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
      // Rhythm pan 0-127 (64 = centre) onto the EP's signed pan, scaled to PAN_RANGE.
      pan: Math.round(((Math.min(127, tr.pan) - 64) / (tr.pan > 64 ? 63 : 64)) * PAN_RANGE),
    };
  };

  // Project files, in the order the device writes them.
  const files = [];
  if (template.fx) {
    // The effect's knobs from the Rhythm's values: delay feedback (0-127) as the delay's
    // feedback, reverb decay as its length. The delay time stays at the template's: the
    // Rhythm's time sync steps and the EP's time knob haven't been matched up yet.
    let data = fxFile(template.fx, FX[fx]);
    // On OS 2.5.1 the device seems to keep its own knob values when a project is loaded (Ian's
    // test, 3 Dec 2026), so the report also lists them for setting by hand.
    if (fx === 'delay' && mix?.delayValues) { data = fxKnobs(data, FX.delay, null, mix.delayValues[2] / 127); report.fx.knobs = `feedback (knob Y) ${Math.round(mix.delayValues[2] / 1.27)}%`; }
    if (fx === 'reverb' && mix?.reverbValues) { data = fxKnobs(data, FX.reverb, mix.reverbValues[1] / 127, null); report.fx.knobs = `length (knob X) ${Math.round(mix.reverbValues[1] / 1.27)}%`; }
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
  files.push({ name: 'settings', data: settingsFile(template.settings, bpm, { fxSends }) });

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
    pad: `${GROUPS[p.group].toUpperCase()}${PAD_LABEL[p.pad]}`, file: `${GROUPS[p.group]}/p${String(p.pad + 1).padStart(2, '0')}`, track: p.track + 1,
    sample: pack.samples[p.sample].name, slot: slotOf.get(p.sample), mode: modeOf(p),
    pan: padSettings(p, soundBySlot.get(slotOf.get(p.sample))).pan,
  }));
  report.sampleBytes = sounds.reduce((n, s) => n + (s.reused ? 0 : s.wav.pcm.length), 0);
  report.reused = sounds.filter((s) => s.reused).length;   // sample memory the upload needs
  report.slots = sounds.length ? [sounds[0].slot, sounds[sounds.length - 1].slot] : [];
  if (!opts.deviceSounds && sounds.length) report.warnings.push(`No device backup given: check that sound slots ${report.slots.join('-')} are empty, or the sample tool may put these samples in other free slots, including factory ones below 900.`);
  return { blob: await writeZipDeflate(entries), report };
}
