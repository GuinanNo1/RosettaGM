// Rhythm macro -> Tracks drum knob conversions (js/c2c/macros.js) against calibration set 9's
// measurements (3 Dec 2026). Run from novation/circuit/: node tests/c2c_macros.mjs
import * as M from '../js/c2c/macros.js';

let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log('FAIL', m); } };
const near = (a, b, tol) => Math.abs(a - b) <= tol;

// Tracks drum Pitch, measured frequency of a C4 sine (261.63 Hz) per value
const PITCH_HZ = { 0: 65.46, 8: 90.0, 32: 163.65, 64: 261.84, 96: 360.03, 127: 454.15 };
for (const [v, hz] of Object.entries(PITCH_HZ)) ok(near(M.tracksPitchSemis(+v), 12 * Math.log2(hz / 261.63), 0.03), `pitch ${v}: ${M.tracksPitchSemis(+v).toFixed(2)} st vs ${hz} Hz`);
// Tune -> Pitch keeps the semitones (to the nearest Pitch value) within the Tracks' range
for (let tune = 4; tune <= 111; tune++) {
  const p = M.tuneToPitch(tune);
  ok(p.exact && near(M.tracksPitchSemis(p.value), M.rhythmTuneSemis(tune), 0.25), `tune ${tune} -> pitch ${p.value}`);
}
ok(!M.tuneToPitch(124).exact && M.tuneToPitch(124).value === 127, 'tune +12 is above the Tracks range');
ok(M.tuneToPitch(64).value === 64 && M.tuneToPitch(4).value === 21, `tune 64 -> ${M.tuneToPitch(64).value}, tune 4 (-12) -> ${M.tuneToPitch(4).value}`);
// the reverse, for MIDI2Rhythm / Circuit2Circuit Tracks -> Rhythm: Pitch 32 is -8.1 semitones, Tune 23
ok(M.pitchToTune(32).value === 23 && M.pitchToTune(64).value === 64 && M.pitchToTune(96).value === 92, `pitch 32/64/96 -> tune ${[32, 64, 96].map((v) => M.pitchToTune(v).value)}`);
ok(!M.pitchToTune(10).exact && M.pitchToTune(10).value === 4, 'pitch 10 is below -12 semitones');

// Slope -> Decay: Rhythm slope 16 (0.163 s) ~ Tracks 29-30, slope 32 (0.643 s) ~ 65, flat slope = no decay
ok(near(M.slopeToDecay(16).value, 29, 2), `slope 16 -> ${M.slopeToDecay(16).value}`);
ok(near(M.slopeToDecay(32).value, 65, 2), `slope 32 -> ${M.slopeToDecay(32).value}`);
ok(M.slopeToDecay(64).value === 127 && M.slopeToDecay(64).exact, 'slope 64 -> 127');
ok(M.slopeToDecay(100).value === 127 && !M.slopeToDecay(100).exact, 'slope 100 (attack) has no equivalent');
let last = -1;
for (let s = 0; s <= 64; s++) { const v = M.slopeToDecay(s).value; ok(v >= last, `decay rises with slope at ${s}`); last = v; }

// HP / LP -> EQ
ok(M.filtersToEq(0, 127).value === 64 && M.filtersToEq(0, 127).exact, 'flat filters -> EQ 64');
ok(M.filtersToEq(0, 104).value === 35 && M.filtersToEq(40, 127).value === 107, 'LP 104 -> 35, HP 40 -> 107');
ok(!M.filtersToEq(0, 64).exact && !M.filtersToEq(80, 127).exact, 'LP 64 / HP 80 beyond the Tracks EQ');

// A whole track
const k = M.drumKnobs({ tune: 74, slope: 32, distortion: 40, lp: 112, start: 10 });
ok(k.pitch === M.tuneToPitch(74).value && k.decay === M.slopeToDecay(32).value && k.distortion === 40 && k.eq === 56, `drumKnobs ${JSON.stringify(k)}`);
ok(k.lost.join() === 'start', `lost ${k.lost}`);
ok(M.drumKnobs({}).lost.length === 0 && M.drumKnobs({}).eq === 64 && M.drumKnobs({}).decay === 127 && M.drumKnobs({}).pitch === 64, 'defaults map to Tracks defaults');

console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
