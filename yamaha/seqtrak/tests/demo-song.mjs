// A made-up 16-bar General MIDI song for the SEQTRAK writer tests: drums (8 notes), bass, chords, lead,
// strings and a flute, as a song for midiwrite.js writeSMF().
export function demoSong() {
  const ppq = 96, bar = ppq * 4, tracks = [];
  const drums = { ch: 10, program: null, events: [] };
  for (let b = 0; b < 16; b++) {
    for (let q = 0; q < 4; q++) drums.events.push({ tick: b * bar + q * ppq, dur: 24, note: 36, vel: 110 });
    for (const q of [1, 3]) drums.events.push({ tick: b * bar + q * ppq, dur: 24, note: 38, vel: 100 });
    for (let e = 0; e < 8; e++) drums.events.push({ tick: b * bar + e * ppq / 2, dur: 12, note: 42, vel: 80 });
    if (b % 4 === 0) drums.events.push({ tick: b * bar, dur: 96, note: 49, vel: 100 });
    if (b % 4 === 3) for (let s = 12; s < 16; s++) drums.events.push({ tick: b * bar + s * 24, dur: 24, note: 45, vel: 90 });
    if (b >= 8) drums.events.push({ tick: b * bar + 3 * ppq + 48, dur: 24, note: 39, vel: 90 }, { tick: b * bar + 2 * ppq, dur: 48, note: 46, vel: 70 });
  }
  tracks.push(drums);
  const mel = (ch, program, fn) => { const t = { ch, program, events: [] }; for (let b = 0; b < 16; b++) fn(t.events, b * bar, b); tracks.push(t); };
  mel(2, 38, (ev, t0, b) => { for (let e = 0; e < 8; e++) ev.push({ tick: t0 + e * 48, dur: 40, note: 36 + (b % 4) * 2 + (e % 2) * 12, vel: 100 }); });
  mel(3, 0, (ev, t0, b) => { for (const n of [60, 64, 67]) ev.push({ tick: t0, dur: bar, note: n + (b % 2), vel: 80 }); });
  mel(4, 80, (ev, t0, b) => { if (b >= 4) for (let e = 0; e < 4; e++) ev.push({ tick: t0 + e * ppq + 7, dur: 90, note: 72 + ((b * 3 + e) % 7), vel: 96 }); });
  mel(5, 48, (ev, t0, b) => { if (b % 8 < 4) ev.push({ tick: t0, dur: bar * 2 - 10, note: 55, vel: 70 }); });
  mel(6, 73, (ev, t0, b) => { if (b >= 12) ev.push({ tick: t0 + 2 * ppq, dur: 60, note: 84, vel: 90 }); });
  return { ppq, tempo: 118, name: 'demo', markers: [], tracks };
}
