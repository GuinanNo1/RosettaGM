// SPDX-License-Identifier: MPL-2.0
// A Circuit Tracks synth patch (340 bytes) as MiniTraxFM's knit voice: the nearest sound, not the same one. A port of
// GuinanNo1/fm1-minitrax tools/ct2mtx/knitmap.py. Knit has one wave (saw .. square .. narrow pulse) in unison, a second
// oscillator, noise, one filter with an envelope, an amp envelope, one LFO and a drive.
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)));
const OSC1 = 36, OSC2 = 45, ENV1 = 69, ENV2 = 74, LFO = [84, 92], MODM = 124;
const SAWS = new Set([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 16, 17, 20]), SQUARES = new Set([12, 13, 15]), SINES = new Set([0, 1, 14]);
const FILTERS = [2, 0, 4, 4, 3, 3];                            // LP12, LP24, BP, BP, HP, HP as knit's types
const LFO_OF = { 6: 0, 7: 0, 8: 1, 9: 1 };

export const patchName = (p) => String.fromCharCode(...p.slice(0, 16)).replace(/[^\x20-\x7e]/g, '').trim() || 'patch';

// -> { par: { name: value } (minitraxgm.json's names), transpose: semitones to move the notes by, notes: [what is left out] }
export function toKnit(p) {
  const notes = [], lv1 = p[54], lv2 = p[55], first = lv1 >= lv2 || !lv2;
  const main = p.slice(first ? OSC1 : OSC2, (first ? OSC1 : OSC2) + 9), other = p.slice(first ? OSC2 : OSC1, (first ? OSC2 : OSC1) + 9), [lmain, lother] = first ? [lv1, lv2] : [lv2, lv1];
  const w = main[0], v = { ENGINE: 0, BEND: 2, VOLUME: 87, SEND1: 0, SEND2: 0 };
  let wave = 0;
  if (SQUARES.has(w)) wave = clamp(64 + Math.abs(main[2] - 64) * 0.8, 64, 127);
  else if (SINES.has(w)) { wave = 64; notes.push('its sine or triangle wave is a filtered square'); } else if (!SAWS.has(w)) notes.push('its wavetable is a saw');
  const voices = 1 + clamp(main[4] / 127 * 6, 0, 6);
  Object.assign(v, { E1: wave, E2: voices > 1 ? clamp(main[5], 0, 127) : 0, E3: voices, E4: voices > 1 ? 64 : 0 });
  let semi = other[6] - main[6];
  while (semi > 24) semi -= 12;
  while (semi < -24) semi += 12;
  Object.assign(v, { X1: 64 + semi, X2: lother ? clamp(lother * 127 / Math.max(lmain, 1) * 0.8, 0, 127) : 0, O2FINE: clamp(64 + other[7] - main[7], 14, 114), X3: 0, X4: clamp(p[57], 0, 127) });
  if (p[56] > 8) notes.push('no ring modulation');
  // Knit's octave knob takes whole octaves, two each way; the notes move by the rest.
  const total = (p[35] - 64) * 12 + main[6] - 64;
  v.OCT = clamp(2 + Math.round(total / 12), 0, 4);
  Object.assign(v, { VMODE: [1, 2, 0][p[32]] ?? 0, PORTA: clamp(p[33], 0, 127), FTYPE: FILTERS[p[63]] ?? 0, CUT: clamp(SINES.has(w) ? Math.min(p[64], 70) : p[64], 0, 127), RES: clamp(p[66], 0, 127), FENV: clamp(p[68], 0, 127), KTRK: clamp(p[65], 0, 127) });
  ['A', 'D', 'S', 'R'].forEach((k, i) => { v[k] = clamp(p[ENV1 + 1 + i], 0, 127); v[`F${k}`] = clamp(p[ENV2 + 1 + i], 0, 127); });
  const drive = Math.max(p[61], p[100]);
  Object.assign(v, drive > 4 ? { CTYPE: 1, CAMT: clamp(drive, 0, 127), CTONE: 64, CMIX: 127 } : { CTYPE: 0 });
  if (p[102] > 8) notes.push('no chorus');
  // Knit has one LFO: the strongest route to pitch, pulse width or cutoff.
  const routes = Array.from({ length: 20 }, (_, k) => p.slice(MODM + 4 * k, MODM + 4 * k + 4)).filter((r) => r[2] !== 64);
  const best = routes.filter(([src, , , dst]) => src in LFO_OF && [0, 1, 2, 5, 6, 12].includes(dst)).reduce((a, r) => (!a || Math.abs(r[2] - 64) > Math.abs(a[2] - 64) ? r : a), null);
  v.LTYPE = 0;
  if (best) {
    const lfo = LFO[LFO_OF[best[0]]], depth = best[2], dst = best[3];
    v.LSPEED = clamp(8 + p[lfo + 5] * 119 / 127, 8, 127);
    if (dst <= 2) Object.assign(v, { LTYPE: 2, LAMT: clamp(64 + (depth - 64) * 0.5, 0, 127), LDEST: 64, LX: 64, LX2: 0 });
    else Object.assign(v, { LTYPE: 1, LAMT: clamp(depth, 0, 127), LDEST: dst === 12 ? 2 : 0, LX: 0, LX2: [1, 1, 3, 0][p[lfo]] ?? 1 });
    const others = routes.filter((r) => r[0]).length - 1;
    if (others > 0) notes.push(`${others} more modulation route${others > 1 ? 's' : ''} left out`);
  }
  return { par: v, transpose: total - 12 * (v.OCT - 2), notes };
}
