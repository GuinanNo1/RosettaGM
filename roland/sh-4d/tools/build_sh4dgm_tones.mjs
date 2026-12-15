// SH4dGM tone bank v0.1 (v0.1 = 0.6 + Ian's by-ear edits of 34 tones from backup-13, 15 Dec 2026; 0.6: Cross FM trumpet, trombone, muted trumpet, slap basses; 0.5.1: Levels re-balanced from the 0.5 recording; 0.5: quiet tones fixed from a measured variant test, Cross FM EP 2 / celesta / music box / tubular bells; 0.4: Levels balanced from the 15 Dec bank recording; 0.3: Ian's hand edits kept, 5 tones redesigned; 0.2: tone MFX, porta time, PCM organs/bells/pad, cutoff velocity): writes all 128 GM user tones (001-128) into a copy of an SH-4d backup.
// Each tone is a TracksGM patch (novation/circuit/tracksgm/tracksgm_patches.json) translated onto INIT
// (data/sh4d-init-tones.json) by js/sh4dgm-synth.js; pianos, EPs and mallets use PCM model waves.
// String ensembles use the hand-tuned variants Ian liked in synth test 9 (064 SSaw, 065 PWM).
// usage (repo root): node roland/sh-4d/tools/build_sh4dgm_tones.mjs <backup.SVD> <out/SH4d.svd>
import { readFileSync, writeFileSync } from 'node:fs';
import { readSvd, readTone, setTone, setOscWave, setMfx, setPcmWave, setToneName, setTime, setCrossFm, TIME_FIELDS } from '../js/sh4d-core.js';
import { translate, writeSynth, shCut, shTime } from '../js/sh4dgm-synth.js';
const [inp, out] = process.argv.slice(2);
if (!out) { console.error('usage: build_sh4dgm_tones.mjs <backup.SVD> <out/SH4d.svd>'); process.exit(1); }
const svd = readSvd(readFileSync(inp));
const here = (p) => new URL(p, import.meta.url);
const tg = JSON.parse(readFileSync(here('../../../novation/circuit/tracksgm/tracksgm_patches.json'))).patches;
const init = JSON.parse(readFileSync(here('../data/sh4d-init-tones.json')));
const INIT = { sh4d: Buffer.from(init.sh4d, 'base64'), pcm: Buffer.from(init.pcm, 'base64'), crossfm: Buffer.from(init.crossfm, 'base64') };
// GM program (1-based) -> [PCM wave (manual p.177), keepEnv]. keepEnv: the patch's own envelope (mallets,
// bells, organs, pads); otherwise a piano-style decay.
const PCM = { 1: [45], 2: [45], 3: [44], 4: [45], 5: [47], 6: [46], 9: [53, 1], 10: [52, 1], 11: [34, 1],
  12: [51, 1], 13: [51, 1], 14: [50, 1], 15: [33, 1], 17: [29, 1], 18: [30, 1], 19: [31, 1], 20: [32, 1],
  21: [28, 1], 90: [43, 1], 99: [36, 1], 109: [49, 1], 113: [35, 1] };
// Tone MFX per program (backup-9 defaults; JUNO Chorus noise 10, balance D50:50W = Ian's taste).
const CHORUS = [2, 6, 20, 0, 10, 18, 20, 90, 15, 15, 30, 127];
const FX = { chorus: [23, CHORUS], juno: [87, [0, 10, 50, 127]], rotary: [21, [0, 40, 160, 10, 127, 40, 160, 10, 127, 127, 127]],
  drive: [29, [127, 50, 1, 0, 15, 15, 64, 50]] };
const FXFOR = (gm) => ([5, 6, 51, 52, 63, 64, 91, 95].includes(gm) ? 'juno' : [17, 18, 19].includes(gm) ? 'rotary'
  : [30, 31].includes(gm) ? 'drive' : (gm >= 49 && gm <= 50) || (gm >= 89 && gm <= 96) || gm === 53 || gm === 54 ? 'chorus' : null);
const STR = { ssaw: [[10, 1, 1], { osc1: 120, osc2: 70, osc3: 0, osc2Coarse: 12, osc2Fine: 4, osc1Fat: 30, cutoff: 820 }],
  pwm: [[2, 1, 2], { osc1: 110, osc2: 100, osc3: 90, osc1Pwm: 40, osc3Pwm: 40, osc2Fine: 6, osc3Fine: -6, cutoff: 800 }] };
// Hand-designed tones where the TracksGM translation missed (Ian, 15 Dec: 023, 025, 037, 038, 047). 057 Trumpet: porta off in its stored edit (too much glide).
// waves: OSC 1-3 (1 SAW 2 SQR 3 TRI 4 SINE ... 11 NOISE); fields override the translation.
const DESIGN = {
  23: [[2, 1, 11], { level: 127, osc1: 127, osc2: 50, osc3: 35, osc1Pw: 40, cutoff: shCut(2500), res: 0, filterEnv: 10,
    filterDecay: shTime(0.3), filterSustain: 600, ampAttack: shTime(0.03, true), ampSustain: 1023, ampRelease: shTime(0.12) }],
  25: [[3, 1, 1], { level: 127, poly: 1, osc1: 127, osc2: 60, osc3: 0, cutoff: shCut(900), res: 0, filterEnv: 30,
    filterDecay: shTime(0.3), filterSustain: 0, ampAttack: 0, ampDecay: shTime(1.5), ampSustain: 0, ampRelease: shTime(0.4) }],
  37: [[2, 1, 1], { level: 127, osc1: 127, osc2: 90, osc3: 0, cutoff: shCut(400), res: 200, filterEnv: 45, filterDecay: shTime(0.12),
    filterSustain: 0, ampAttack: 0, ampDecay: shTime(0.8), ampSustain: 300, ampRelease: shTime(0.15), drive: 60, porta: 0 }],
  38: [[1, 1, 1], { level: 127, osc1: 127, osc2: 100, osc3: 0, osc2Fine: 6, cutoff: shCut(500), res: 300, filterEnv: 45,
    filterDecay: shTime(0.09), filterSustain: 0, ampAttack: 0, ampDecay: shTime(0.7), ampSustain: 250, ampRelease: shTime(0.15), drive: 60, porta: 0 }],
  59: [[1, 1, 1], { level: 127, osc1: 127, osc2: 100, osc3: 0, osc2Fine: 4, cutoff: shCut(250), res: 60, filterEnv: 42,
    filterAttack: shTime(0.08, true), filterDecay: shTime(0.4), filterSustain: 500, ampAttack: shTime(0.04, true), ampSustain: 1023,
    ampRelease: shTime(0.15), drive: 40, porta: 0 }],
  60: [[1, 2, 1], { level: 127, osc1: 127, osc2: 70, osc3: 0, filterType: 0, cutoff: shCut(1800), res: 300, filterEnv: 25,
    filterAttack: shTime(0.03, true), filterDecay: shTime(0.3), filterSustain: 600, ampAttack: shTime(0.02, true), ampSustain: 950,
    ampRelease: shTime(0.12), porta: 0 }],
  61: [[1, 3, 1], { level: 127, osc1: 127, osc2: 90, osc3: 0, osc2Fine: 3, cutoff: shCut(450), res: 40, filterEnv: 36,
    filterAttack: shTime(0.12, true), filterDecay: shTime(0.5), filterSustain: 550, ampAttack: shTime(0.07, true), ampSustain: 1023,
    ampRelease: shTime(0.25), porta: 0 }],
  110: [[2, 1, 1], { level: 127, poly: 0, filterType: 0, osc1: 127, osc2: 80, osc3: 0, osc1Pw: 45, osc2Coarse: -12, cutoff: shCut(3000),
    res: 100, filterEnv: 0, ampAttack: shTime(0.02, true), ampSustain: 1023, ampRelease: shTime(0.1), drive: 50, porta: 0 }],
  117: [[4, 3, 11], { level: 127, poly: 1, filterType: 0, osc1: 127, osc2: 70, osc3: 25, osc2Coarse: -12, cutoff: shCut(250), res: 80,
    filterEnv: 50, filterAttack: 0, filterDecay: shTime(0.08), filterSustain: 0, ampAttack: 0, ampDecay: shTime(0.6), ampSustain: 0,
    ampRelease: shTime(0.3), porta: 0 }],
  120: [[11, 1, 1], { level: 127, poly: 1, filterType: 0, osc1: 127, osc2: 0, osc3: 0, cutoff: shCut(6000), res: 0, filterEnv: 25,
    filterAttack: shTime(1.8, true), filterDecay: shTime(0.2), filterSustain: 1023, ampAttack: shTime(1.8, true), ampDecay: shTime(2),
    ampSustain: 1023, ampRelease: shTime(0.08), porta: 0 }],
  47: [[3, 4, 1], { level: 127, poly: 1, osc1: 127, osc2: 90, osc3: 0, osc2Coarse: 12, cutoff: shCut(3000), res: 0, filterEnv: 20,
    filterDecay: shTime(0.6), filterSustain: 0, ampAttack: 0, ampDecay: shTime(2.5), ampSustain: 0, ampRelease: shTime(1.2) }],
};
// Quiet-tone fixes (0.5), picked from the quiet-test-1 recording (15 Dec 2026, tools/build_sh4dgm_quiet_test.mjs):
// applied after Ian's edits. 014: the Xylophone wave dies in 0.25 s; Marimba two octaves up lasts 1 s.
// 120: OSC 2-3 also NOISE (three noise sources, about +5 dB; cutoff and drive gave nothing).
const QUIET = { 7: { osc2: 127 }, 14: { pcm: 51, osc1Coarse: 12, osc2Coarse: 24 }, 101: { cutoff: 400 }, 113: { pcm: 27 },
  120: { waves: [11, 11, 11], osc2: 127, osc3: 127 }, 121: { osc1: 127 }, 123: { cutoff: 800 }, 126: { cutoff: 800, osc1: 127 } };
// Cross FM tones (0.5, decoded from backup-11/12): two sine operators, designed from scratch. Times are panel
// values from the amp-envelope calibration (shTime), written through the engine time curve (setTime).
// fm: ratio = modulator semitones above the carrier (0 = 1.0, 22 = 3.56, 24 = 4.0, 31 = 6.0), depth 0-63,
// mod env decay (sus 0-511). amp: [decay s, release s]. Levels are first guesses until measured.
const FM = {
  6: { fm: { ratio: 0, depth: 24, dcy: shTime(0.8), sus: 80 }, amp: [3, 0.4], octave: 0 },   // DX-style EP
  9: { fm: { ratio: 24, depth: 20, dcy: shTime(0.25), sus: 0 }, amp: [1.5, 0.6], octave: 1 },   // Celesta
  11: { fm: { ratio: 31, depth: 22, dcy: shTime(0.4), sus: 0 }, amp: [2.5, 1], octave: 1 },     // Music Box
  15: { fm: { ratio: 22, depth: 36, dcy: shTime(2.5), sus: 0 }, amp: [5, 2], octave: 0 },        // Tubular Bells
  // 0.6 (Ian, 15 Dec, fm-test-1): solo brass as FM like Trombone A; slap basses A with more bite and drive.
  // amp {a, d, s (0-1023), r}; x: extra tone fields. A Cross FM carrier keeps its amplitude whatever the
  // depth, so these share the measured test levels (Trombone A -14.5 dB, slaps -18.4 dB at Level 100).
  57: { fm: { ratio: 0, depth: 38, atk: shTime(0.05, true), dcy: shTime(0.4), sus: 360 }, amp: { a: 0.03, d: 1, s: 1023, r: 0.15 },
    octave: 0, x: { cutoff: shCut(5000), cutoffVelo: 25 }, level: 97 },                       // Trumpet
  58: { fm: { ratio: 0, depth: 28, atk: shTime(0.08, true), dcy: shTime(0.4), sus: 320 }, amp: { a: 0.05, d: 1, s: 1023, r: 0.15 },
    octave: 0, x: { cutoff: shCut(2500), cutoffVelo: 25 }, level: 97 },                       // Trombone (test A)
  60: { fm: { ratio: 0, depth: 24, atk: shTime(0.04, true), dcy: shTime(0.3), sus: 300 }, amp: { a: 0.02, d: 1, s: 1023, r: 0.12 },
    octave: 0, x: { cutoff: shCut(1500), res: 200, cutoffVelo: 25 }, level: 105 },            // Muted Trumpet
  37: { fm: { ratio: 0, depth: 58, atk: 0, dcy: shTime(0.1), sus: 60 }, amp: { a: 0, d: 1.2, s: 250, r: 0.12 },
    octave: 0, x: { cutoff: 1023, drive: 120 }, level: 112 },                                   // Slap Bass 1 (test A +)
  38: { fm: { ratio: 0, depth: 63, atk: 0, dcy: shTime(0.12), sus: 90 }, amp: { a: 0, d: 1, s: 300, r: 0.12 },
    octave: 0, x: { cutoff: 1023, drive: 140 }, level: 112 },                                   // Slap Bass 2 (test A +)
};
const FM_LEVEL = 100;
const CURVE_TIMES = true;   // Ian 15 Dec: curve every designed tone's times (his own edits stay as saved)
const STRINGS = { 49: 'ssaw', 50: 'pwm', 51: 'ssaw', 52: 'pwm' };
const recAt = (n) => svd.patc + 16 + n * 0x800;
const LEVELS = JSON.parse(readFileSync(here('../data/sh4dgm-levels.json'))).levels;   // balanced from a recording
const edits = JSON.parse(readFileSync(here('../data/sh4dgm-tone-edits.json'))).tones;   // Ian's hand edits win
for (let gm = 1; gm <= 128; gm++) {
  const n = gm - 1, [wave, keepEnv] = FM[gm] ? [0] : PCM[gm] || [0];
  if (FM[gm]) {
    const d = FM[gm];
    svd.u8.set(INIT.crossfm, recAt(n));
    setToneName(svd, n, `${String(gm).padStart(3, '0')} ${tg[n].name.trim()}`.slice(0, 16));
    setCrossFm(svd, n, { atk: 0, ...d.fm });
    const amp = Array.isArray(d.amp) ? { a: 0, d: d.amp[0], s: 0, r: d.amp[1] } : d.amp;
    setTime(svd, n, 'ampAttack', amp.a ? shTime(amp.a, true) : 0); setTime(svd, n, 'ampDecay', shTime(amp.d));
    setTone(svd, n, 'ampSustain', amp.s); setTime(svd, n, 'ampRelease', shTime(amp.r)); setTone(svd, n, 'octave', d.octave);
    for (const [k, v] of Object.entries(d.x || {})) setTone(svd, n, k, v);
    const fx = FXFOR(gm); if (fx) setMfx(svd, n, ...FX[fx]);
    setTone(svd, n, 'level', d.level ?? LEVELS[gm] ?? FM_LEVEL); setTone(svd, n, 'poly', 1); setTone(svd, n, 'porta', 0);
    if (edits[gm]) svd.u8.set(Buffer.from(edits[gm], 'base64'), recAt(n));   // Ian's edit wins whole
    console.log(readTone(svd, n).name.padEnd(16), 'Cross FM', edits[gm] ? 'EDITED' : fx || '');
    continue;
  }
  svd.u8.set(wave ? INIT.pcm : INIT.sh4d, recAt(n));
  const b = Uint8Array.from(Buffer.from(tg[n].data, 'hex'));
  const name = `${String(gm).padStart(3, '0')} ${tg[n].name.trim()}`.slice(0, 16);
  writeSynth(svd, n, name, translate(b, { pcmWave: wave, keepEnv: !!keepEnv, noiseCap: gm <= 96 ? 30 : 127 }));   // Ian 15 Dec: breath noise 30 or less; FX 97-128 keep theirs
  if (STRINGS[gm]) { const [waves, set] = STR[STRINGS[gm]]; waves.forEach((w, k) => setOscWave(svd, n, k, w)); for (const [k, v] of Object.entries(set)) setTone(svd, n, k, v); }
  if (DESIGN[gm]) { const [waves, set] = DESIGN[gm]; waves.forEach((w, k) => setOscWave(svd, n, k, w)); for (const [k, v] of Object.entries(set)) setTone(svd, n, k, v); }
  const fx = FXFOR(gm); if (fx) setMfx(svd, n, ...FX[fx]);
  if ([14, 109, 113].includes(gm)) setTone(svd, n, 'osc2', 127);   // quiet PCM percussion: both partials full
  // 0.5: the engine stores envelope times on a curve (sh4d-core timeToEngine); earlier banks copied the
  // knob value, so every time played longer than designed. Ian's edits already hold the unit's own values.
  if (CURVE_TIMES) for (const f of TIME_FIELDS) setTime(svd, n, f, readTone(svd, n)[f]);
  if (edits[gm]) svd.u8.set(Buffer.from(edits[gm], 'base64'), recAt(n));
  for (const [k, v] of Object.entries(QUIET[gm] || {})) {
    if (k === 'pcm') { setPcmWave(svd, n, 0, v); setPcmWave(svd, n, 1, v); } else if (k === 'waves') v.forEach((w, i) => setOscWave(svd, n, i, w)); else setTone(svd, n, k, v);
  }
  if (LEVELS[gm]) setTone(svd, n, 'level', LEVELS[gm]);
  // Voicing (Ian 15 Dec): GM tones are polyphonic, except synth leads 81-88 (mono with glide).
  const lead = gm >= 81 && gm <= 88;
  setTone(svd, n, 'poly', lead ? 0 : 1); if (!lead) setTone(svd, n, 'porta', 0);
  const r = readTone(svd, n);
  console.log(r.name.padEnd(16), r.modelName.padEnd(6), wave ? `PCM ${wave}` : '', STRINGS[gm] || '', edits[gm] ? 'EDITED' : DESIGN[gm] ? 'DESIGNED' : fx || '', r.porta ? `porta ${r.portaTime}` : '');
}
writeFileSync(out, svd.u8);
console.log(`wrote ${out}`);
