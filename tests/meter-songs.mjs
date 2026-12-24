// Made-up songs whose first time signature isn't the main one, for meter_check.mjs and meter_page_check.cjs.
// Each has a kick on beat 1 of every bar of its main part, so the kicks show where a tool puts the bar lines.
import { writeSMF } from '../novation/circuit/js/midiwrite.js';

export const PPQ = 480;
const barTicks = ([n, d]) => (PPQ * 4 * n) / d;
const vlq = (n) => { const out = [n & 127]; while ((n >>= 7)) out.unshift((n & 127) | 128); return out; };

// sections: [[num, den, bars], …]; the first with the most time is the main part.
function song(sections) {
  const drums = [], bass = [], sigs = [];
  const main = sections.reduce((a, b) => (barTicks(b) * b[2] > barTicks(a) * a[2] ? b : a));
  let t = 0, bar = 0, mainStart = 0;
  for (const s of sections) {
    sigs.push({ tick: t, num: s[0], den: s[1] });
    if (s === main) mainStart = t;
    for (let b = 0; b < s[2]; b++, bar++, t += barTicks(s)) {
      if (s === main) drums.push({ tick: t, dur: 60, note: 36, vel: 110 });
      for (let q = 0; q < barTicks(s); q += PPQ) drums.push({ tick: t + q, dur: 60, note: 42, vel: 70 });
      bass.push({ tick: t, dur: barTicks(s) - 20, note: 36 + (s === main ? (b % 2) * 5 : 7), vel: 90 });
    }
  }
  const smf = writeSMF({ ppq: PPQ, tempo: 120, name: 'Meter test', timeSig: sections[0].slice(0, 2), end: t, tracks: [
    { name: 'Drums', ch: 10, program: 0, events: drums }, { name: 'Bass', ch: 2, program: 33, events: bass }] });
  // The later meter events on a track of their own.
  const ev = [];
  let now = 0;
  for (const s of sigs.slice(1)) { ev.push(...vlq(s.tick - now), 0xff, 0x58, 4, s.num, Math.log2(s.den), 24, 8); now = s.tick; }
  ev.push(0, 0xff, 0x2f, 0);
  const n = ev.length, out = new Uint8Array(smf.length + 8 + n);
  out.set(smf); out.set([0x4d, 0x54, 0x72, 0x6b, n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255, ...ev], smf.length);
  out[11]++;
  const bt = barTicks(main);
  return { bytes: out, main: `${main[0]}/${main[1]}`, first: `${sections[0][0]}/${sections[0][1]}`, bar: bt, pad: (bt - (mainStart % bt)) % bt, mainStart, bars: main[2] };
}

export const SONGS = {
  'wii-shop-like': { ...song([[3, 4, 2], [2, 4, 1], [4, 4, 32]]), note: true, later: 0 },
  pickup: { ...song([[1, 4, 1], [4, 4, 32]]), note: true, later: 0 },
  'later-change': { ...song([[3, 4, 2], [2, 4, 1], [4, 4, 32], [3, 4, 4]]), note: true, later: 1 },
  'change-at-end': { ...song([[4, 4, 32], [3, 4, 4]]), note: false, later: 1 },
  'to-12-8': { ...song([[4, 4, 1], [12, 8, 16]]), note: true, later: 0 },
  'plain-4-4': { ...song([[4, 4, 32]]), note: false, later: 0 },
  'plain-12-8': { ...song([[12, 8, 16]]), note: false, later: 0 },
};
