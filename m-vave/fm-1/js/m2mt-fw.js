// SPDX-License-Identifier: MPL-2.0
// MIDI2MiniTrax and the firmware itself: MiniTraxFM in WebAssembly (circuit2minitrax/standard.wasm, which Circuit2MiniTrax
// brings) takes the projects mtx-format.js writes, puts today's sounds on them, saves them in its own format and plays
// them for the preview. No DOM here: tests/m2mt_fw_check.mjs runs all but Player.
import { Firmware } from '../circuit2minitrax/js/firmware.js';
import { patchParams } from '../circuit2minitrax/js/patch.js';
import { TP } from '../circuit2minitrax/js/consts.js';
import { REGIONS } from '../circuit2minitrax/js/vendor/loom_samples.js';
import { writeMtx, crc32 } from './mtx-format.js?v=20261230b';
import { SYNTHS } from './m2mt-core.js?v=20261230b';

export const CIRCUIT_TRACKS = 2;                 // (app/dsp/circuit.h CT_NTRK: the engine plays on tracks 1 and 2 only)
// The Circuit engine plays its patches about 12.7 dB louder than MiniTraxGM's sounds are levelled (all 128 rendered in the
// firmware, the middle C at velocity 100); the fader's gain is its cube.
const CIRCUIT_LEVEL = 10 ** (-12.7 / 60);
const BANK = 'LSMP';

/** a track's settings on top of what buildMtx wrote: [[parameter, value]]. patch: 340 bytes for the Circuit engine, else
 *  the MiniTraxGM sound's own "more"; level: the track's */
export function trackPairs({ patch = null, sound, level }) {
  if (!patch) return sound.more ?? [];
  return [...patchParams(patch), [TP.LEVEL, Math.round(level * CIRCUIT_LEVEL)]];
}
export const patchBytes = (hex) => Uint8Array.from(hex.match(/../g), (x) => parseInt(x, 16));

/** a project's name as the FM-1 shows it: 11 characters */
export const projectName = (name, part = 0) => {
  const s = name.normalize('NFKD').replace(/[^\x20-\x7e]+/g, '').replace(/[\s"\\]+/g, ' ').trim() || 'midi song', end = part ? ` ${part}` : '';
  return s.slice(0, 11 - end.length).trim() + end;
};

// { backup, bank } of a file's sections
function parts({ objects, ids, sections }) { return { backup: writeMtx({ objects, ids, sections: [] }), bank: sections.find((s) => s.tag === BANK)?.data ?? null, windows: REGIONS }; }

/** mtx: readMtx()'s form, with the projects. songs: { slot (from 0): { name, tracks: [[[parameter, value]]] } }; first: the
 *  slot the FM-1 opens. -> { file (.mtxpack bytes), and for the preview: backup, bank, windows } */
export async function finish(wasm, mtx, songs, first) {
  const { backup, bank, windows } = parts(mtx), fw = await Firmware.start(wasm, { bank, windows, backup });
  const order = Object.keys(songs).map(Number).filter((s) => s !== first).concat(first);      // (the one saved last is the one it opens)
  for (const s of order) {
    const { name, tracks } = songs[s];
    fw.run('wait 300');
    fw.run(`projload ${s + 1}`);
    tracks.forEach((pairs, t) => { if (t < SYNTHS) for (const [p, v] of pairs ?? []) fw.run(`param ${t + 1} ${p} ${v}`); });
    fw.run(`projsave ${s + 1} ${name.replace(/ /g, "_")}`);     // (_ is a space there)
    if (fw.project(s + 1) === null) throw new Error(`the firmware did not save project ${s + 1}.`);
  }
  const made = fw.backup(), file = new Uint8Array(made.length + (bank ? 12 + bank.length : 0));
  file.set(made);
  if (bank) {
    const v = new DataView(file.buffer);
    file.set(Uint8Array.from(BANK, (c) => c.charCodeAt(0)), made.length);
    v.setUint32(made.length + 4, bank.length, true);
    file.set(bank, made.length + 8);
    v.setUint32(file.length - 4, crc32(bank), true);
  }
  return { wasm, file, backup: made, bank, windows };
}
