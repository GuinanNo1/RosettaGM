// Standard MIDI File (type 0 and 1) reader.
// Returns { ppq, tempo (BPM of the first tempo event), tempoChanges, timeSig, lengthTicks,
//           sources: [{ id, name, channel, program, notes: [{ tick, dur, note, vel }],
//                       cc: { controller: value } as set when the part's first note plays }] }
// Every (track, channel) pair with notes becomes one source, so type-0 files and
// multi-channel tracks split into usable parts; tracks that continue a channel one after
// another join into one source. `collapsed` lists notes left out because the file piles them
// on one instant with no length (no timing).

export const GM_NAMES = [
  'Acoustic Grand Piano', 'Bright Acoustic Piano', 'Electric Grand Piano', 'Honky-tonk Piano',
  'Electric Piano 1', 'Electric Piano 2', 'Harpsichord', 'Clavinet', 'Celesta', 'Glockenspiel',
  'Music Box', 'Vibraphone', 'Marimba', 'Xylophone', 'Tubular Bells', 'Dulcimer', 'Drawbar Organ',
  'Percussive Organ', 'Rock Organ', 'Church Organ', 'Reed Organ', 'Accordion', 'Harmonica',
  'Tango Accordion', 'Nylon Guitar', 'Steel Guitar', 'Jazz Guitar', 'Clean Guitar', 'Muted Guitar',
  'Overdriven Guitar', 'Distortion Guitar', 'Guitar Harmonics', 'Acoustic Bass', 'Finger Bass',
  'Pick Bass', 'Fretless Bass', 'Slap Bass 1', 'Slap Bass 2', 'Synth Bass 1', 'Synth Bass 2',
  'Violin', 'Viola', 'Cello', 'Contrabass', 'Tremolo Strings', 'Pizzicato Strings',
  'Orchestral Harp', 'Timpani', 'String Ensemble 1', 'String Ensemble 2', 'Synth Strings 1',
  'Synth Strings 2', 'Choir Aahs', 'Voice Oohs', 'Synth Voice', 'Orchestra Hit', 'Trumpet',
  'Trombone', 'Tuba', 'Muted Trumpet', 'French Horn', 'Brass Section', 'Synth Brass 1',
  'Synth Brass 2', 'Soprano Sax', 'Alto Sax', 'Tenor Sax', 'Baritone Sax', 'Oboe', 'English Horn',
  'Bassoon', 'Clarinet', 'Piccolo', 'Flute', 'Recorder', 'Pan Flute', 'Blown Bottle', 'Shakuhachi',
  'Whistle', 'Ocarina', 'Square Lead', 'Saw Lead', 'Calliope Lead', 'Chiff Lead', 'Charang Lead',
  'Voice Lead', 'Fifths Lead', 'Bass + Lead', 'New Age Pad', 'Warm Pad', 'Polysynth Pad',
  'Choir Pad', 'Bowed Pad', 'Metallic Pad', 'Halo Pad', 'Sweep Pad', 'Rain', 'Soundtrack',
  'Crystal', 'Atmosphere', 'Brightness', 'Goblins', 'Echoes', 'Sci-fi', 'Sitar', 'Banjo',
  'Shamisen', 'Koto', 'Kalimba', 'Bagpipe', 'Fiddle', 'Shanai', 'Tinkle Bell', 'Agogo',
  'Steel Drums', 'Woodblock', 'Taiko Drum', 'Melodic Tom', 'Synth Drum', 'Reverse Cymbal',
  'Guitar Fret Noise', 'Breath Noise', 'Seashore', 'Bird Tweet', 'Telephone Ring', 'Helicopter',
  'Applause', 'Gunshot',
];

export function parseMidi(buffer) {
  const d = new Uint8Array(buffer);
  let p = 0;
  const str = (n) => { let s = ''; for (let i = 0; i < n; i++) s += String.fromCharCode(d[p + i]); return s; };
  const u32 = () => { const v = (d[p] << 24 | d[p + 1] << 16 | d[p + 2] << 8 | d[p + 3]) >>> 0; p += 4; return v; };
  const u16 = () => { const v = d[p] << 8 | d[p + 1]; p += 2; return v; };

  // RIFF-wrapped MIDI (.rmi): skip to the MThd chunk.
  if (str(4) === 'RIFF') {
    const at = indexOf(d, [0x4d, 0x54, 0x68, 0x64]);
    if (at < 0) throw new Error('No MIDI data found in this RIFF file.');
    p = at;
  }
  if (str(4) !== 'MThd') throw new Error('This is not a standard MIDI file (no MThd header).');
  p += 4;
  const hdrLen = u32();
  const format = u16();
  const nTracks = u16();
  const division = u16();
  p += hdrLen - 6;
  if (division & 0x8000) throw new Error('SMPTE-timed MIDI files are not supported.');
  const ppq = division;

  const tempos = [];      // { tick, bpm }
  const timeSigs = [];    // { tick, num, den }
  const parts = new Map(); // key "track:channel" -> source
  const trackNames = [];
  const instNames = []; // meta 0x04 (instrument name) per track
  let lengthTicks = 0;

  for (let t = 0; t < nTracks && p < d.length; t++) {
    // Skip unknown chunks until the next MTrk.
    while (p + 8 <= d.length && str(4) !== 'MTrk') { p += 4; p += u32(); }
    if (p + 8 > d.length) break;
    p += 4;
    const len = u32();
    const end = Math.min(d.length, p + len);
    let tick = 0;
    let status = 0;
    let trackName = '';
    let instName = '';
    const program = new Array(16).fill(-1);
    const bankMsb = new Array(16).fill(0);
    const ccs = Array.from({ length: 16 }, () => ({}));
    const open = new Map(); // "ch:note" -> [ {tick, vel, src} ]

    const source = (ch) => {
      const key = `${t}:${ch}`;
      if (!parts.has(key)) {
        parts.set(key, { track: t, channel: ch, program: -1, bank: 0, notes: [], name: '' });
      }
      return parts.get(key);
    };

    while (p < end) {
      // variable-length delta
      let delta = 0;
      for (let i = 0; i < 4; i++) { const b = d[p++]; delta = (delta << 7) | (b & 0x7f); if (!(b & 0x80)) break; }
      tick += delta;
      let b = d[p];
      if (b & 0x80) { status = b; p++; } else if (!status) { p++; continue; }

      if (status === 0xff) {
        const type = d[p++];
        let mlen = 0;
        for (let i = 0; i < 4; i++) { const c = d[p++]; mlen = (mlen << 7) | (c & 0x7f); if (!(c & 0x80)) break; }
        const data = d.subarray(p, p + mlen);
        p += mlen;
        if (type === 0x51 && mlen === 3) tempos.push({ tick, bpm: 60000000 / (data[0] << 16 | data[1] << 8 | data[2]) });
        else if (type === 0x58 && mlen >= 2) timeSigs.push({ tick, num: data[0], den: 2 ** data[1] });
        else if (type === 0x03 && !trackName) trackName = decodeText(data);
        else if (type === 0x04 && !instName) instName = decodeText(data);
        else if (type === 0x2f) break;
        status = 0;
        continue;
      }
      if (status === 0xf0 || status === 0xf7) {
        let slen = 0;
        for (let i = 0; i < 4; i++) { const c = d[p++]; slen = (slen << 7) | (c & 0x7f); if (!(c & 0x80)) break; }
        p += slen;
        status = 0;
        continue;
      }
      const kind = status & 0xf0;
      const ch = status & 0x0f;
      const a = d[p++];
      const twoBytes = kind !== 0xc0 && kind !== 0xd0;
      const v = twoBytes ? d[p++] : 0;
      if (kind === 0x90 && v > 0) {
        const s = source(ch);
        if (s.program < 0) { s.program = Math.max(0, program[ch]); s.bank = bankMsb[ch]; s.cc = { ...ccs[ch] }; s.firstTick = tick; }
        const k = `${ch}:${a}`;
        if (!open.has(k)) open.set(k, []);
        open.get(k).push({ tick, vel: v, src: s });
      } else if (kind === 0x80 || (kind === 0x90 && v === 0)) {
        const k = `${ch}:${a}`;
        const stack = open.get(k);
        if (stack?.length) {
          const on = stack.shift();
          on.src.notes.push({ tick: on.tick, dur: Math.max(1, tick - on.tick), note: a, vel: on.vel });
          lengthTicks = Math.max(lengthTicks, tick);
        }
      } else if (kind === 0xc0) {
        program[ch] = a;
      } else if (kind === 0xb0) {
        if (a === 0) bankMsb[ch] = v;
        ccs[ch][a] = v;
        // A controller set at the same tick as the part's first note still counts.
        const s = parts.get(`${t}:${ch}`);
        if (s?.cc && s.firstTick === tick) s.cc[a] = v;
      }
    }
    // Notes still held at the end of the track: end them there.
    for (const [k, stack] of open) {
      const note = Number(k.split(':')[1]);
      for (const on of stack) on.src.notes.push({ tick: on.tick, dur: Math.max(1, tick - on.tick), note, vel: on.vel });
    }
    trackNames[t] = trackName;
    instNames[t] = instName;
    lengthTicks = Math.max(lengthTicks, tick);
    p = end;
  }

  tempos.sort((x, y) => x.tick - y.tick);
  timeSigs.sort((x, y) => x.tick - y.tick);

  // Some DAWs (seen in a Logic-style export: one track per region) write a region, or the start
  // of one, with every event at delta 0, so its notes pile up on one instant with no length.
  // Those notes have no timing left; they are left out and reported in `collapsed`. Sign: at
  // one tick of one part, at least 4 notes with no length, some pitch among them more than once,
  // which a real part can't do. Notes there with a real length stay.
  const collapsed = [];
  const kept = [];
  for (const s of parts.values()) {
    if (!s.notes.length) continue;
    s.notes.sort((x, y) => x.tick - y.tick || x.note - y.note);
    const byTick = new Map();
    for (const n of s.notes) { if (!byTick.has(n.tick)) byTick.set(n.tick, []); byTick.get(n.tick).push(n); }
    const drop = new Set();
    for (const [tick, g] of byTick) {
      const flat = g.filter((n) => n.dur <= 1);
      if (flat.length < 4 || new Set(flat.map((n) => n.note)).size === flat.length) continue;
      for (const n of flat) drop.add(n);
      collapsed.push({ track: s.track, channel: s.channel, name: trackNames[s.track] || '', notes: flat.length, tick });
    }
    if (drop.size) s.notes = s.notes.filter((n) => !drop.has(n));
    if (s.notes.length) kept.push(s);
  }
  collapsed.sort((x, y) => x.track - y.track || x.tick - y.tick);
  // Tracks that carry on one channel one after another (a DAW exporting each region as its
  // own track) join into one part: same channel and program, and each starts after the last
  // one ends (an eighth of a beat of overlap is allowed for release tails), and the same
  // instrument name (meta 0x04) where both tracks have one.
  kept.sort((x, y) => x.track - y.track || x.channel - y.channel);
  const joined = [];
  const sameInst = (a, b) => !instNames[a] || !instNames[b] || instNames[a] === instNames[b];
  const lastOn = new Map(); // channel -> part that later regions join
  for (const s of kept) {
    const prev = lastOn.get(s.channel);
    const prevEnd = prev ? Math.max(...prev.notes.map((n) => n.tick + n.dur)) : 0;
    if (prev && prev.program === s.program && sameInst(prev.track, s.track) && s.notes[0].tick >= prevEnd - ppq / 8 && prev.track !== s.track) {
      prev.notes.push(...s.notes);
      prev.joined = (prev.joined ?? 1) + 1;
      continue;
    }
    lastOn.set(s.channel, s);
    joined.push(s);
  }

  const sources = [];
  for (const s of joined) {
    const isDrum = s.channel === 9;
    const tn = trackNames[s.track];
    const inst = isDrum ? 'Drums' : GM_NAMES[s.program] ?? 'Unknown';
    s.name = tn ? tn : inst;
    s.instrument = inst;
    s.isDrum = isDrum;
    s.id = `t${s.track}c${s.channel}`;
    let lo = 127, hi = 0;
    for (const n of s.notes) { lo = Math.min(lo, n.note); hi = Math.max(hi, n.note); }
    s.range = [lo, hi];
    sources.push(s);
  }
  sources.sort((x, y) => x.track - y.track || x.channel - y.channel);
  sources.forEach((s, i) => { s.index = i + 1; });
  // Parts that share a name (type 0 files, or one track using several channels) are named
  // by instrument and channel instead, so they can be told apart.
  const count = {};
  for (const s of sources) count[s.name] = (count[s.name] ?? 0) + 1;
  for (const s of sources) {
    if (count[s.name] > 1) { s.trackName = s.name; s.name = `${s.instrument} (ch ${s.channel + 1})`; }
  }

  return {
    format,
    ppq,
    tempo: tempos.length ? tempos[0].bpm : 120,
    tempos: tempos.map((t) => ({ tick: t.tick, bpm: t.bpm })),   // every tempo event (MIDI2Tracker follows them)
    tempoChanges: tempos.filter((t, i) => i > 0 && Math.abs(t.bpm - tempos[i - 1].bpm) > 0.5).length,
    timeSig: timeSigs.length ? { num: timeSigs[0].num, den: timeSigs[0].den } : { num: 4, den: 4 },
    timeSigChanges: timeSigs.filter((s, i) => i > 0 && (s.num !== timeSigs[i - 1].num || s.den !== timeSigs[i - 1].den)).length,
    timeSigs: timeSigs.map((s) => ({ tick: s.tick, num: s.num, den: s.den })),   // every meter event, for mainMeter()
    lengthTicks,
    sources,
    collapsed,
  };
}

// Some kits (seen in a 909-style export) play the hi-hat on GM note 51, Ride Cymbal 1. For
// targets with their own hi-hat track: when the drums have no hi-hat notes (42, 44, 46) and at
// least an eighth of the hits are note 51, note 51 becomes 42 (closed hi-hat). Returns the count.
export function rideAsHats(midi) {
  const notes = midi.sources.filter((s) => s.isDrum).flatMap((s) => s.notes);
  midi.rideAsHats = 0;
  if (notes.some((n) => n.note === 42 || n.note === 44 || n.note === 46)) return 0;
  if (notes.filter((n) => n.note === 51).length * 8 < notes.length) return 0;
  for (const n of notes) if (n.note === 51) { n.note = 42; midi.rideAsHats++; }
  return midi.rideAsHats;
}

// Bars in the song's own meter, for converters whose target counts steps or 4/4 bars (12 Dec 2026,
// Ian's RAWM in 12/8: patterns and scenes should start on the song's bar lines).
// Quarter notes in one bar: 3 for 3/4, 6 for 12/8, 3.5 for 7/8.
export const barQuarters = (timeSig) => (4 * timeSig.num) / timeSig.den;
// Steps of 1/grid note in one bar (16 = 16ths), or 0 if a bar isn't a whole number of them.
export function stepsPerBar(timeSig, grid = 16) {
  const n = (timeSig.num * grid) / timeSig.den;
  return Number.isInteger(n) && n >= 1 ? n : 0;
}
// The fewest song bars that make a whole number of `unit`-quarter bars (unit 4 = 4/4 bars): 2 for
// 12/8 (12 quarters = 3 bars of 4/4), 4 for 3/4, 8 for 7/8, 1 for 4/4.
export function barsPerWhole(timeSig, unit = 4) {
  const q = barQuarters(timeSig);
  for (let b = 1; b <= 64; b++) if (Math.abs(((b * q) / unit) - Math.round((b * q) / unit)) < 1e-9) return b;
  return 1;
}
// "12/8", and whether it is 4/4.
export const meterName = (timeSig) => `${timeSig.num}/${timeSig.den}`;
export const isFourFour = (timeSig) => timeSig.num === 4 && timeSig.den === 4;

// The warning for notes left out because the file piles them on one instant, or an empty string.
// `collapsed` is parseMidi's list; ppq and the time signature give the bar.
export function collapsedNote({ collapsed, ppq, timeSig }) {
  if (!collapsed?.length) return '';
  const bar = (tick) => Math.floor(tick / (ppq * 4 * timeSig.num / timeSig.den)) + 1;
  const list = collapsed.map((c) => `track ${c.track} (${c.name ? `${c.name}, ` : ''}ch ${c.channel + 1}, bar ${bar(c.tick)}, ${c.notes} notes)`).join('; ');
  const total = collapsed.reduce((n, c) => n + c.notes, 0);
  return `The file piles ${total} notes onto single instants with no length, so their timing is missing and they are left out: ${list}. This comes from the program that saved the file (regions exported without their timing); joining or flattening those regions before exporting usually fixes it.`;
}

function decodeText(bytes) {
  let s = '';
  for (const b of bytes) s += b >= 32 && b < 127 ? String.fromCharCode(b) : ' ';
  return s.replace(/\s+/g, ' ').trim();
}

function indexOf(d, seq) {
  outer: for (let i = 0; i + seq.length <= d.length; i++) {
    for (let j = 0; j < seq.length; j++) if (d[i + j] !== seq[j]) continue outer;
    return i;
  }
  return -1;
}

export function noteName(n) {
  const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  return `${names[n % 12]}${Math.floor(n / 12) - 1}`;
}

// The meter most of the song is in (longest total time), and where it first starts: { num, den, tick }.
// A file like Ian's Wii Shop opens with 3/4 + 3/4 + 2/4 bars and is 4/4 from bar 3; timeSig (the first
// meter) then cuts every bar in the wrong place. Every MIDI2 tool uses this: docs/meter-handoff.md.
// MIDI2Move's reader has its own copy (M2M.mainMeter): keep the two the same.
export function mainMeter(song) {
  const sigs = song.timeSigs?.length ? song.timeSigs : [{ tick: 0, ...song.timeSig }];
  const total = {};
  sigs.forEach((s, i) => {
    const k = `${s.num}/${s.den}`, end = i + 1 < sigs.length ? sigs[i + 1].tick : Math.max(song.lengthTicks, s.tick);
    total[k] = (total[k] ?? 0) + Math.max(0, end - s.tick);
  });
  const best = Object.entries(total).sort((a, b) => b[1] - a[1])[0][0];
  const first = sigs.find((s) => `${s.num}/${s.den}` === best);
  return { num: first.num, den: first.den, tick: first.tick };
}

// A copy of the song in its main meter, with bar lines where that meter puts them: when the bars
// before it don't add up to whole bars of it, the notes move later by the difference (silence at the
// start) so every later bar line lands on a whole bar. A meter event within a 32nd note of a bar line
// counts as on it. timeSigChanges then counts only the changes after the main meter starts.
// Returns { song, meter, pad (ticks added), changed }.
export function alignToMeter(song) {
  const meter = mainMeter(song);
  const bar = song.ppq * 4 * meter.num / meter.den, near = song.ppq / 8;
  const lead = ((meter.tick % bar) + bar) % bar;
  const pad = lead > near && bar - lead > near ? bar - lead : 0;
  const changed = meter.num !== song.timeSig.num || meter.den !== song.timeSig.den || pad > 0;
  if (!changed) return { song, meter, pad: 0, changed: false };
  const moved = (n) => ({ ...n, tick: n.tick + pad });
  const later = song.timeSigs.slice(song.timeSigs.findIndex((s) => s.tick === meter.tick && s.num === meter.num && s.den === meter.den));
  const out = { ...song, timeSig: { num: meter.num, den: meter.den }, lengthTicks: song.lengthTicks + pad,
    timeSigs: song.timeSigs.map(moved), tempos: (song.tempos ?? []).map((t, i) => (i || t.tick ? moved(t) : t)),
    timeSigChanges: later.filter((s, i) => i > 0 && (s.num !== later[i - 1].num || s.den !== later[i - 1].den)).length,
    sources: song.sources.map((s) => ({ ...s, notes: s.notes.map(moved) })) };
  if (song.collapsed) out.collapsed = song.collapsed.map(moved);
  return { song: out, meter, pad, changed };
}

// parseMidi's song in its main meter, for the converters: alignToMeter's song, with meterNote set when
// that isn't simply the file's first meter.
export function inMainMeter(song) {
  const { song: out, meter, pad, changed } = alignToMeter(song);
  if (!changed) return song;
  const m = meterName(meter), from = meterName(song.timeSig), n = Math.round((pad / song.ppq) * 4);
  const start = from === m ? `The song's ${m} bars don't start at the beginning of the file` : `The file starts in ${from}, but most of it is in ${m}, so the song is cut into ${m} bars`;
  const wait = pad ? `${from === m ? ', so it' : '; it'} starts after ${n} sixteenth${n === 1 ? '' : 's'} of silence to put the bar lines in the right place` : '';
  return { ...out, meterNote: `${start}${wait}.` };
}

// The warnings about meter for a song from inMainMeter: the note above, and one when the meter changes
// later on (every converter keeps one meter throughout). what: "patterns", "scenes".
export function meterWarnings(song, what = 'patterns') {
  const n = song.timeSigChanges;
  return [
    ...(song.meterNote ? [song.meterNote] : []),
    ...(n ? [`The time signature changes ${n} time${n > 1 ? 's' : ''} during the song; ${what} use ${meterName(song.timeSig)} throughout, so some later bar lines may fall inside ${what === 'scenes' ? 'a scene' : 'a pattern'}.`] : []),
  ];
}
