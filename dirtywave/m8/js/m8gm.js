// SPDX-License-Identifier: MPL-2.0
// m8_GM: General MIDI sounds as M8 instruments (.m8i) with their samples, made in the browser from the EP_GM recordings of GeneralUser GS
// and TrackerGM's drum kits. An M8 instrument has one sample, so each gets the recording nearest the middle of its range, moved to a C so
// that the notes keep their names. A kit is one sample cut into 47 slices, one per General MIDI drum. No DOM here: the page and the test share it.
import { kitFor, programName, kitName, programZones, kitPads, DRUM_NAMES, FAMILIES, familyFolder } from '../../../akai/mpc/js/mpc-sounds.js?v=20261226f';
import { homeZone } from '../../../polyend/tracker/js/tgm.js?v=20261224a';
import * as F from './m8-format.js?v=20261227a';
import { Sounds, audioOf, pcmOf } from './m8-song.js?v=20261227a';

export const PACK_VERSION = '0.1';
export { kitFor, programName, kitName, DRUM_NAMES, FAMILIES, familyFolder };
export const HATS = [42, 44, 46];
/** The sound of a program, as the converters' sounds: { at: the note C-4 plays, … }. */
export function programSound(p, wav) {
  const home = homeZone(p), z = programZones(p, wav).find((x) => x.lo === home.lo && x.hi === home.hi);
  return new Sounds().zone(z, { name: p.name, keys: true });
}
/** A kit as one recording and where each drum starts, in frames. */
export function kitAudio(kit, wav) {
  const pads = kitPads(kit, wav).sort((a, b) => a.note - b.note).map((p) => pcmOf(p.sample).ch[0]), cues = [], ch = new Float32Array(pads.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of pads) { cues.push(at); ch.set(p, at); at += p.length; }
  return { ch: [ch], rate: 44100, cues };
}
/** The files of one instrument or kit. x: a program or kit of trackergm.json. */
export function packFiles(template, x, wav) {
  const kit = !!x.starts, name = F.fileName(kit ? kitName(x) : programName(x)), sample = `Samples/M8_GM/${kit ? 'Drum Kits/' : ''}${name}.wav`, ins = { name: x.name, path: `/${sample}` };
  let data;
  if (kit) { data = F.writeWav(kitAudio(x, wav)); ins.slices = true; } else {
    const s = programSound(x, wav), a = audioOf(s);
    data = F.writeWav(a);
    Object.assign(ins, { loop: !!a.loop, held: true, release: s.release * 48 });          // ticks at 120 BPM
  }
  return [{ name: `Instruments/M8_GM/${kit ? 'Drum Kits' : familyFolder(x.program)}/${name}.m8i`, data: F.writeInstrument(template, ins) }, { name: sample, data }];
}
