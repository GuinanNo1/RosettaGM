// MIDI2Maschine core: a parsed MIDI file (novation/circuit/js/midifile.js) -> a Maschine 3 project (.mxprj)
// for the Maschine+, by filling the prepared template's byte map (data/m2m-plan.json, written by
// tools/make_m2m_plan.py) in place. Nothing is added or removed: each MIDI channel goes to one of
// the template's 8 groups, its notes into that group's note list, its Sampler onto a MaschineGM
// sound (data/mgm-zones.json). Mirrors tools/midi2maschine.py, which tests/m2ms_check.mjs checks
// byte for byte. Design and format notes: ../docs/midi2maschine-design.md.

export const VERSION = '0.8.2';
export const PPQ = 960;
const TEMPLATE_LEN = 122880;                 // the first template's 32 bars: spare notes go past it
// GM drum notes beyond the kit's 36-51 -> the closest kit sound
export const FOLD = {35: 36, 52: 49, 53: 51, 54: 42, 55: 49, 56: 37, 57: 49, 58: 39, 59: 51, 60: 50,
  61: 48, 62: 47, 63: 45, 64: 43, 65: 47, 66: 45, 67: 37, 68: 37, 69: 42, 70: 42, 71: 42, 72: 42,
  73: 37, 74: 37, 75: 37, 76: 37, 77: 37, 78: 42, 79: 42, 80: 42, 81: 42, 27: 37, 28: 38, 29: 39,
  30: 39, 31: 37, 32: 37, 33: 37, 34: 37};
const te = new TextEncoder();

// Boost portable binary integer: a size byte, then that many little-endian bytes (0 is one byte).
export function enc(v) {
  if (v < 0) throw new Error('negative value ' + v);
  const out = [];
  while (v > 0) { out.push(v % 256); v = Math.floor(v / 256); }
  return [out.length, ...out];
}
const hex = (h) => h.match(/../g).map((x) => parseInt(x, 16));
const pstr = (s) => { const b = te.encode(s); return [...enc(b.length), ...b]; };
// Python's round(): halves go to the even neighbour
const pyRound = (x) => { const f = Math.floor(x), d = x - f; return d > 0.5 || (d === 0.5 && f % 2) ? f + 1 : f; };

// MIDI channels -> { tempo, chans: { ch: [[pos, note, vel, len]] }, prog: { ch: GM 1-128 }, end }
export function songParts(song) {
  const scale = PPQ / song.ppq;
  const chans = {}, prog = {}, seen = [];
  let end = 0;
  for (const s of song.sources) {
    if (!chans[s.channel]) { chans[s.channel] = []; seen.push(s.channel); }
    if (!(s.channel in prog)) prog[s.channel] = s.program + 1;
    for (const n of s.notes) {
      chans[s.channel].push([Math.round(n.tick * scale), n.note, n.vel, Math.max(1, Math.round(n.dur * scale))]);
      end = Math.max(end, Math.round((n.tick + n.dur) * scale));
    }
  }
  return { tempo: song.tempo || 120, chans, prog, end, seen };
}

// Drum kit sounds: "0" (mgm-zones.json's Standard kit) and "k<kit>" (mgm-kits.json, 1-based GS kit
// numbers, merged in by withKits). Their zones are notes 36-51, one drum each.
export const isKit = (key) => key === '0' || String(key)[0] === 'k';
export function withKits(zones, kits) {
  if (!kits) return zones;
  const out = { ...zones };
  for (const [n, k] of Object.entries(kits)) out['k' + n] = k;
  return out;
}

const cmp = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || a[3] - b[3];

// Pattern lengths (Advanced): one long pattern (0), or sections of this many bars of the song's meter.
export const SECTION_BARS = [1, 2, 4, 8, 16, 32];
const GRID_BARS = [4, 8, 16, 32, 64];        // the preview grid's columns for one long pattern

// The plan for this song without writing: which channel goes where, with warnings.
// plan: data/m2m-plan.json (Template 3: one long pattern per group) or data/c2m-plan.json (Template 4:
// 16 patterns x 16 scenes; the song is cut into sections of opts.bars bars, section n = Pattern n in
// Scene n). Both get r.sections, the preview grid's columns; opts.cellMutes ("section|group") leave
// that group's notes out of that section (in Template 4 its scene slot stays empty too).
export function arrange(song, plan, zones, choices = {}, opts = {}) {
  const { tempo, chans, prog, end, seen } = songParts(song);
  const warnings = [];
  const split = !!plan.patterns || !!plan.groups[0].patterns;
  const cellMutes = opts.cellMutes ?? new Set();
  let order = seen.filter((c) => chans[c].length).sort((a, b) => chans[b].length - chans[a].length);
  if (order.length > plan.groupsMax) {
    warnings.push(`${order.length} MIDI channels: only the ${plan.groupsMax} with the most notes are kept`);
    order = order.slice(0, plan.groupsMax);
  }
  // The pattern ends on a bar line of the song's own meter (12/8: 6 beats a bar), so it loops cleanly.
  const sig = song.timeSig ?? { num: 4, den: 4 };
  const bar = (4 * PPQ * sig.num) / sig.den;
  let length = Math.max(bar, Math.ceil(end / bar) * bar);
  const meter = `${sig.num}/${sig.den}`;
  const sigOk = MASCHINE_DENS.includes(sig.den) && sig.num >= 1 && sig.num <= 16;
  if (meter !== '4/4') warnings.push(`The song is in ${meter}: ${split ? 'each pattern is a whole number of' : `the pattern is ${length / bar}`} bars of ${meter}. ${sigOk ? `The project's time signature is set to ${meter}.` : `The Maschine can't show ${meter}, so the project opens in 4/4.`}`);
  // Sections: Template 4 cuts the song into opts.bars-bar patterns, at most one per scene
  let total = length / bar, per;
  if (split) {
    const want = SECTION_BARS.includes(opts.bars) ? opts.bars : 16;
    const max = plan.scenesMax ?? plan.patternsMax ?? 16;
    per = SECTION_BARS.find((b) => b >= want && Math.ceil(total / b) <= max);
    if (per == null) {
      per = SECTION_BARS[SECTION_BARS.length - 1];
      warnings.push(`The song is ${total} bars: ${max} patterns of ${per} bars hold only the first ${max * per}; the rest is left out.`);
      total = max * per; length = total * bar;
    } else if (per !== want) warnings.push(`${Math.ceil(total / want)} patterns of ${want} bar${want > 1 ? 's' : ''} would need more than the Maschine's ${max} scenes: patterns are ${per} bars instead.`);
  } else per = GRID_BARS.find((b) => total / b <= 24) ?? Math.ceil(total / 24);
  const sections = [];
  for (let b = 0; b < total; b += per) sections.push({ from: b + 1, bars: Math.min(per, total - b), start: b * bar, length: Math.min(per, total - b) * bar });
  // the drums (channel 10) in group A, the rest busiest first into the groups holding the most notes
  const groups = plan.groups.map((gp, g) => g).sort((a, b) => plan.groups[b].cap - plan.groups[a].cap);
  const slot = {};
  if (order.includes(9)) { slot[9] = 0; groups.splice(groups.indexOf(0), 1); }
  order.filter((c) => c !== 9).forEach((c, i) => { slot[c] = groups[i]; });
  const parts = order.map((ch) => {
    const g = slot[ch];
    const drums = ch === 9;
    let key = choices[ch] ?? (drums ? ('k1' in zones ? 'k1' : '0') : String(prog[ch] ?? 1));
    if (!(key in zones)) {
      warnings.push(`Channel ${ch + 1}: no MaschineGM sound for program ${key}; using 001 Grand Piano`);
      key = '1';
    }
    let notes = chans[ch].slice().sort(cmp).filter((n) => n[0] < length);
    const kit = isKit(key);
    if (kit) notes = notes.map(([p, n, v, l]) => [p, FOLD[n] ?? (n >= 36 && n <= 51 ? n : 39), v, l]);
    const cap = plan.groups[g].cap, G = 'ABCDEFGH'[g];
    const part = { ch, group: g, key, sound: zones[key].name, drums: kit, total: chans[ch].length };
    if (split) {
      // one pattern per section: notes from its start, cut at its end, at most cap of them
      part.patterns = sections.map((sec, si) => {
        let pn = notes.filter((n) => n[0] >= sec.start && n[0] < sec.start + sec.length)
          .map(([p, n, v, l]) => [p - sec.start, n, v, Math.max(1, Math.min(l, sec.start + sec.length - p))]);
        if (pn.length > cap) {
          warnings.push(`Channel ${ch + 1}: bars ${sec.from}-${sec.from + sec.bars - 1} have ${pn.length} notes, only the first ${cap} fit in a pattern; try shorter patterns.`);
          pn = pn.slice(0, cap);
        }
        return pn;
      });
      part.cells = part.patterns.map((pn) => pn.length);
      notes = part.patterns.flatMap((pn, si) => (cellMutes.has(`${si}|${g}`) ? [] : pn.map(([p, n, v, l]) => [p + sections[si].start, n, v, l])));
    } else {
      part.cells = sections.map((sec) => notes.filter((n) => n[0] >= sec.start && n[0] < sec.start + sec.length).length);
      notes = notes.filter((n) => !cellMutes.has(`${sections.findIndex((sec) => n[0] < sec.start + sec.length)}|${g}`));
      if (notes.length > cap) {
        warnings.push(`Channel ${ch + 1}: ${notes.length} notes, only the first ${cap} fit in group ${G}`);
        notes = notes.slice(0, cap);
      }
    }
    part.notes = notes;
    return part;
  });
  parts.sort((a, b) => a.group - b.group);
  return { tempo, timeSig: sigOk ? sig : null, length, bars: total, meter, split, per, sections, parts, warnings };
}

// Build the project. template: Uint8Array of data/m2m-template.mxprj (one long pattern) or
// data/c2m-template.mxprj with data/c2m-plan.json (patterns of opts.bars bars as scenes).
// muted: MIDI channels whose group keeps its sound but gets no notes (the page's mutes).
// withSamples: the zones point at Projects/<name> Samples/ (the samples saved beside the project, as the other
// x2Maschine converters do) instead of the MaschineGM sounds in the user folder's Sounds/.
export function buildProject(template, plan, zones, song, { name = 'MIDI2Maschine', choices = {}, muted = new Set(), bars, cellMutes, withSamples = false } = {}) {
  const r = arrange(song, plan, zones, choices, { bars, cellMutes });
  const groups = plan.groups.map((gp, g) => {
    const part = r.parts.find((p) => p.group === g);
    if (!part) return null;
    const snd = zones[part.key];
    const out = {
      name: snd.name, type: part.drums ? 0 : 2, notes: muted.has(part.ch) ? [] : part.notes,
      zones: snd.zones.map((zn) => ({ ...zn, path: withSamples ? `Projects/${name} Samples/${zn.file}` : `Sounds/${snd.name} Samples/${zn.file}` })),
    };
    if (r.split) {
      out.notes = [];
      out.patterns = part.patterns.map((pn, si) => (pn.length && !muted.has(part.ch) && !cellMutes?.has(`${si}|${g}`)
        ? { name: `Bars ${r.sections[si].from}-${r.sections[si].from + r.sections[si].bars - 1}`, length: r.sections[si].length, notes: pn }
        : null));
    }
    return out;
  });
  const spec = { tempo: r.tempo, timeSig: r.timeSig, length: r.length, groups, name };
  if (r.split) spec.scenes = r.sections.map((sec, si) => groups.map((grp) => (grp?.patterns[si] ? si : null)));
  return { bytes: fillProject(template, plan, spec), ...r };
}

// Time signature (Ian's 12/8 save, 13 Dec 2026): two parameter rows a few objects after the tempo, each
// "00 <value> <value> <previous> 00 00" in portable ints. Numerator 1-16 at tempo + 34; denominator as
// log2 (4 -> 2, 8 -> 3) at tempo + 50. Both templates hold 4/4 there ("01 04 01 04 00", "01 02 01 02 00"),
// so the values are rewritten in place (same length); the "previous" int stays 0.
export const MASCHINE_DENS = [2, 4, 8, 16];   // log2 1-4 (a 0 would be one byte shorter)
export function setTimeSig(bytes, tempoAt, sig) {
  const num = tempoAt + 34, den = tempoAt + 50;
  const is44 = (o, v) => [0, 1, v, 1, v, 0].every((x, k) => bytes[o + k] === x);
  if (!is44(num, 4) || !is44(den, 2)) throw new Error('the template has no time signature where expected');
  const d = MASCHINE_DENS.indexOf(sig.den);
  if (d < 0 || !(sig.num >= 1 && sig.num <= 16)) return false;
  bytes[num + 2] = bytes[num + 4] = sig.num;
  bytes[den + 2] = bytes[den + 4] = d + 1;
  return true;
}

// The writer under MIDI2Maschine and Circuit2Maschine: fill the template's spans in place.
// spec: { tempo, length (ticks at 960 a beat), name, groups: [8] -> null (group keeps the template's
// sound, no notes) or { name, type (Sampler TYPE: 0 one-shot, 2 ADSR), notes: [[pos, note, vel, len]]
// sorted, at most the group's cap, zones: [16] -> { path (from the user folder), frames, loop: [s, e] | null,
// root, lo, hi } } }. Returns the project's bytes.
// Template 4 (plan.version 2, Circuit2Maschine) instead takes per group patterns: [16] -> null | { name,
// length, notes } and aux: [aux 1, aux 2] levels, and spec.scenes: [16] -> [8] -> pattern index | null.
export function fillProject(template, plan, spec) {
  if (!(plan.tempo > 0)) throw new Error('the template has no tempo');
  template = template.slice();                 // the tempo: two floats, written before splicing
  const tv = new DataView(template.buffer);
  tv.setFloat32(plan.tempo, spec.tempo, true); tv.setFloat32(plan.tempo + 4, spec.tempo, true);
  if (spec.timeSig) setTimeSig(template, plan.tempo, spec.timeSig);
  const spans = [];                            // [start, end, bytes]
  const put = (s, bytes) => spans.push([s[0], s[1], bytes]);
  const park = Math.max(spec.length, TEMPLATE_LEN);
  const putNotes = (sl, notes, cap, park) => {
    notes = notes.concat(Array.from({ length: cap - notes.length }, (_, k) => [park + 240 * k, 60, 1, 120]));
    put(sl.head, enc(notes[0][0]));
    sl.notes.forEach((s, k) => {
      const [, note, vel, dur] = notes[k];
      put([s[0], s[1]], enc(dur));
      put([s[2], s[3]], [...enc(note), ...enc(Math.max(1, Math.min(127, vel)))]);
      if (s[5]) put([s[4], s[5]], enc(notes[k + 1][0]));
    });
  };
  plan.groups.forEach((gp, g) => {
    const grp = spec.groups[g];
    const notes = grp?.notes ?? [];
    if (!gp.patterns && notes.length > gp.cap) throw new Error(`group ${'ABCDEFGH'[g]}: ${notes.length} notes, room for ${gp.cap}`);
    if (grp) {
      if (grp.zones.length !== gp.zones.length) throw new Error(`group ${'ABCDEFGH'[g]}: ${grp.zones.length} zones, the template has ${gp.zones.length}`);
      gp.zones.forEach((zs, k) => {
        const zn = grp.zones[k];
        const last = zn.frames - 1, w48 = pyRound(last * 48000 / 44100);
        put(zs.path, pstr(zn.path));
        const set = (row, vals) => zs[row].forEach((s, i) => put(s, enc(vals[i])));
        set('7', [last, last, w48]);
        if (zn.loop) {
          const [ls, le] = zn.loop;
          set('11', [ls, ls, ls + 1]); set('14', [le, le, le + 1]); set('18', [1, 1, 0]);
        } else {
          set('11', [0, 0, 0]); set('14', [last, last, w48]); set('18', [0, 0, 0]);
        }
        set('34', [zn.root, zn.root, zn.root]); set('38', [zn.lo, zn.lo, zn.lo]); set('41', [zn.hi, zn.hi, zn.hi]);
        set('75', [last, last]); set('79', [last]);
      });
      gp.type.forEach((s) => put(s, enc(grp.type)));
      gp.names.forEach((s) => put(s, pstr(grp.name)));
    }
    if (gp.patterns) {
      // Template 4 (Circuit2Maschine): 16 patterns per group, each with its own notes and length
      gp.patterns.forEach((pt, k) => {
        const p = grp?.patterns?.[k];
        const pn = p ? p.notes : [];
        if (pn.length > gp.cap) throw new Error(`group ${'ABCDEFGH'[g]} pattern ${k + 1}: ${pn.length} notes, room for ${gp.cap}`);
        const len = p ? p.length : 4 * PPQ;
        putNotes(pt, pn, gp.cap, Math.max(len, TEMPLATE_LEN));
        pt.lengths.forEach((s) => put(s, enc(len)));
        if (p?.name != null) put(pt.name, pstr(p.name));
      });
      return;
    }
    putNotes(gp, notes, gp.cap, park);
    if (gp.lengths) gp.lengths.forEach((s, i) => put(s, enc(i === 2 ? 2 * spec.length : spec.length)));
  });
  // Aux 1 / Aux 2 send levels (Template 4): a float twice: 0 = -inf, 0.75 = 0 dB, about 0.615 = -6 dB (Ian's save)
  plan.groups.forEach((gp, g) => (gp.aux || []).forEach((o, i) => {
    const v = spec.groups[g]?.aux?.[i] ?? 0;
    tv.setFloat32(o, v, true); tv.setFloat32(o + 4, v, true);
  }));
  // Sound volume and zone gains (Template 4, when the spec has them): floats as the Aux levels, 0.75 = 0 dB
  plan.groups.forEach((gp, g) => {
    const grp = spec.groups[g];
    const put2 = (o, v) => { tv.setFloat32(o, v, true); tv.setFloat32(o + 4, v, true); };
    if (grp?.volume != null && gp.volume != null) put2(gp.volume, grp.volume);
    // Group fader (Template 5, plan.groups[].fader, 18 Dec 2026): same law, 0.75 = 0 dB
    if (grp?.fader != null && gp.fader != null) put2(gp.fader, grp.fader);
    if (gp.gain) grp?.zones?.forEach((zn, k) => { if (zn.gain != null && gp.gain[k] != null) put2(gp.gain[k], zn.gain); });
  });
  // scene slots (Template 4): spec.scenes[s][g] = pattern index or null
  (plan.scenes || []).forEach((sc, si) => sc.slots.forEach(([s, e, g]) => {
    const k = spec.scenes?.[si]?.[g];
    put([s, e], k == null ? [0xff, 0x01] : hex(plan.patRef[g][k]));
  }));
  // Template 5: the timeline has 16 sections (section n plays scene n, auto length; an empty scene's section
  // lasts one bar) and the loop is on. Loop length (a double, in beats) = the sections up to the last scene
  // that plays, so playback skips the empty ones after the song.
  if (plan.loop && spec.scenes) {
    const bar = spec.timeSig ? Math.round(spec.timeSig.num * 4 / spec.timeSig.den * PPQ) : 4 * PPQ;
    let pos = 0, end = 0;
    for (let si = 0; si < (plan.scenes || []).length; si++) {
      const lens = (spec.scenes[si] || []).map((k, g) => (k == null ? 0 : spec.groups[g]?.patterns?.[k]?.length ?? 4 * PPQ));
      const len = Math.max(0, ...lens);
      pos += len || bar;
      if (len) end = pos;
    }
    if (end) tv.setFloat64(plan.loop, end / PPQ, true);
  }
  plan.clip.lengths.forEach((s) => put(s, enc(spec.length)));
  if (plan.name) put(plan.name, pstr(spec.name || 'Project'));
  spans.sort((a, b) => a[0] - b[0]);
  // splice
  const parts = [];
  let last = 0, size = 0;
  for (const [s, e, bytes] of spans) {
    if (s < last) throw new Error('overlapping spans at ' + s);
    parts.push(template.subarray(last, s), Uint8Array.from(bytes));
    size += s - last + bytes.length;
    last = e;
  }
  parts.push(template.subarray(last));
  size += template.length - last;
  const out = new Uint8Array(size);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  const delta = size - template.length;
  const dv = new DataView(out.buffer);
  for (const [off, n] of plan.sizes) {
    if (n === 4) dv.setUint32(off, dv.getUint32(off, true) + delta, true);
    else {
      const v = dv.getUint32(off, true) + dv.getUint32(off + 4, true) * 2 ** 32 + delta;
      dv.setUint32(off, v % 2 ** 32, true); dv.setUint32(off + 4, Math.floor(v / 2 ** 32), true);
    }
  }
  return out;
}

// Sounds the project needs (their folders go in the Maschine+ user folder's Sounds/).
export const soundsUsed = (r) => [...new Set(r.parts.map((p) => p.sound))];

// For the song preview (native-instruments/maschine/js/m2mid/preview.js's SongPreview): one track per part, with the
// notes as the project gets them; the sound's GM program, or the GM kit for the drum kit.
export function previewSong(r, muted = new Set()) {
  return {
    ppq: PPQ,
    beats: r.length / PPQ,
    tracks: r.parts.filter((p) => !muted.has(p.ch)).map((p) => ({
      key: p.ch, kind: p.drums ? 'drums' : 'inst', gmProgram: p.drums ? null : Number(p.key),
      events: p.notes.map(([tick, note, vel, dur]) => ({ tick, note, vel, dur })),
    })),
  };
}
