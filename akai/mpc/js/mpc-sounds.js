// SPDX-License-Identifier: MPL-2.0
// MPC_GM: General MIDI sounds as MPC programs, made in the browser from the EP_GM recordings of GeneralUser GS (one WAV per
// GM program, with key ranges and loops) and TrackerGM's drum kits. polyend/tracker/data/trackergm.json has the key ranges
// and the level of each. No DOM here: the pack page, the converters and the tests share it.
import { readEpgm, readKit, cutZone, zonesOf, kitFor, programName, kitName, KIT_FIRST, KIT_LAST } from '../../../polyend/tracker/js/tgm.js?v=20261224a';
import { noteName } from '../../../novation/circuit/js/midifile.js?v=20261224tr';
import { padForNote, safeName, programFiles } from './mpc-format.js?v=20261226a';

export const PACK_VERSION = '0.1';
export { kitFor, programName, kitName, zonesOf, KIT_FIRST, KIT_LAST };
// The gains in trackergm.json bring every sound to one loudness. They are put into the samples themselves, so a program
// is balanced with its faders at 0 dB: this gain plays a sample as it was recorded, and the loudest is just under it.
export const REF_GAIN = -11.7;
const scaled = (audio, db) => { const g = 10 ** (db / 20); return Int16Array.from(audio, (v) => Math.max(-32768, Math.min(32767, Math.round(v * g)))); };

/** A program's keygroups: [{ lo, hi, root, sample, release }]; wav: the bytes of its EP_GM file. */
export function programZones(p, wav) {
  const src = readEpgm(wav), used = new Set();
  return zonesOf(p).map((z) => {
    const cut = cutZone(src, z.i), end = cut.loop ? cut.loop[1] + 4 : cut.audio.length;
    let name = safeName(`${programName(p)} ${noteName(z.root)}`, 60);
    if (used.has(name)) name += ` ${z.i + 1}`;                        // two ranges with the same root
    used.add(name);
    return { lo: z.lo, hi: z.hi, root: z.root, release: p.release / 1000,
      sample: { name, audio: scaled(cut.audio.subarray(0, end), z.gain - REF_GAIN), rate: 44100, channels: 1, root: z.root, loop: cut.loop } };
  });
}
export const programSpec = (p, wav, extra = {}) => ({ name: safeName(programName(p)), kind: 'keygroup', zones: programZones(p, wav), ...extra });

const HATS = new Set([42, 44, 46]);
export const DRUM_NAMES = ['Bass Drum 2', 'Bass Drum 1', 'Side Stick', 'Snare 1', 'Clap', 'Snare 2', 'Low Tom 2', 'Closed Hat', 'Low Tom 1', 'Pedal Hat', 'Mid Tom 2', 'Open Hat', 'Mid Tom 1', 'High Tom 2', 'Crash 1', 'High Tom 1', 'Ride 1', 'China', 'Ride Bell', 'Tambourine', 'Splash', 'Cowbell', 'Crash 2', 'Vibraslap', 'Ride 2', 'High Bongo', 'Low Bongo', 'Mute Conga', 'Open Conga', 'Low Conga', 'High Timbale', 'Low Timbale', 'High Agogo', 'Low Agogo', 'Cabasa', 'Maracas', 'Short Whistle', 'Long Whistle', 'Short Guiro', 'Long Guiro', 'Claves', 'High Woodblock', 'Low Woodblock', 'Mute Cuica', 'Open Cuica', 'Mute Triangle', 'Open Triangle'];
export const drumName = (n) => DRUM_NAMES[n - KIT_FIRST] ?? noteName(n);
/** A kit's pads, one per GM drum: [{ pad, note, sample, choke }]. pcm bytes: the kit's WAV. */
export function kitPads(kit, wav, keep = null) {
  const pcm = readKit(wav), out = [];
  for (let n = KIT_FIRST; n <= KIT_LAST; n++) {
    if (keep && !keep.has(n)) continue;
    const audio = pcm.subarray(kit.starts[n - KIT_FIRST], kit.starts[n - KIT_FIRST + 1]);
    out.push({ pad: padForNote(n), note: n, choke: HATS.has(n) ? 1 : 0,
      sample: { name: safeName(`${kitName(kit)} ${n} ${drumName(n)}`, 60), audio: scaled(audio, kit.gain - REF_GAIN), rate: 44100, channels: 1, root: 60, loop: null } });
  }
  return out;
}
export const kitSpec = (kit, wav, extra = {}) => ({ name: safeName(kitName(kit)), kind: 'drum', pads: kitPads(kit, wav), ...extra });

export const FAMILIES = ['Piano', 'Chromatic Percussion', 'Organ', 'Guitar', 'Bass', 'Strings', 'Ensemble', 'Brass', 'Reed', 'Pipe', 'Synth Lead', 'Synth Pad', 'Synth Effects', 'Ethnic', 'Percussive', 'Sound Effects'];
const num = (n) => String(n).padStart(3, '0');
export const familyFolder = (program) => { const f = (program - 1) >> 3; return `${num(f * 8 + 1)}-${num(f * 8 + 8)} ${FAMILIES[f]}`; };
/** The files of one instrument or kit of the pack: its .xpm and samples. x: a program or kit of trackergm.json. */
export const packFiles = (template, x, wav, folder = '') => programFiles(template, x.starts ? kitSpec(x, wav) : programSpec(x, wav), folder);
