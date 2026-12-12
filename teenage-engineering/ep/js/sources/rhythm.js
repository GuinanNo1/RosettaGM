// Circuit Rhythm source for the EP writer: a Rhythm project -> the song model in epwriter.js.
// Reuses circuitgm's Rhythm reader and song renderer, so timing, swing, chains and micro-steps
// come out as Circuit2MIDI hears them.
import { songOf, renderSong, sceneOrder, defaultOrderKind, PPQ } from '../../../../novation/circuit/js/song.js';

// pack: from novation/circuit/js/pack.js loadPack; entry: one of pack.projects.
// opts: order (scene order), sceneMutes (default: the project's Mute Recall).
export function rhythmSong(pack, entry, opts = {}) {
  if (pack.product !== 'circuit-rhythm') throw new Error('Rhythm2EP converts Circuit Rhythm packs.');
  const song = songOf(pack, entry);
  const order = opts.order ?? sceneOrder(song, defaultOrderKind(song));
  // Scene mutes: with Mute Recall on, each Rhythm scene stores which tracks it mutes (bit t of
  // the scene's mask = track t+1 muted); a muted track's notes are left out of that scene.
  const sceneMutes = opts.sceneMutes ?? entry.project?.muteRecall === 1;
  const r = renderSong(song, { order, sceneMutes });
  const mix = entry.project?.mix;
  // Each track's settings row (tail, 41 bytes; novation/circuit/docs/circuit-rhythm-format.md):
  // Length macro 12, HP 15, LP 16, level 26, pan 27, reverb send 28, delay send 29. Every Rhythm track is
  // monophonic. (Gated playback is a per-sample setting not yet found in the file, so every
  // track plays one-shot; Slope is an envelope, not the mode.)
  const tracks = Array.from({ length: 8 }, (_, t) => {
    const row = mix?.rows?.[t];
    return {
      name: `Track ${t + 1}`, mono: true,
      length: row ? row[12] : 127, level: row ? row[26] : 100, pan: row ? row[27] : 64,
      reverb: row ? row[28] : 0, delay: row ? row[29] : 0,
      // Macros 6 and 7: HP filter (0 = open) and LP filter (127 = open).
      hp: row ? row[15] : 0, lp: row ? row[16] : 127,
    };
  });
  const sounds = pack.samples.map((s) => ({ name: s.name, present: s.present, load: async () => new Uint8Array(await pack.zip.get(s.url)()) }));
  const hits = r.hits
    .filter((h) => h.sample != null && pack.samples[h.sample]?.present)
    .map((h) => ({ track: h.track, sound: h.sample, tick: h.tick, note: h.note, vel: h.vel }));
  const sections = r.sceneStarts.map((s) => ({ id: s.scene, label: `Circuit scene ${s.scene + 1}`, tick: s.tick, length: s.length }));
  return { name: song.name, tempo: song.tempo, ppq: PPQ, tracks, sounds, hits, sections, fxOff: mix?.fxOff ?? false };
}
