// Reader for Native Instruments Maschine project files (.mxprj), as saved by the Maschine 2 and 3
// software on a computer and by the Maschine+ (Maschine 2.16, or Maschine 3 from Native OS 2).
// Read only. Maschine 3 saves (archive version 20) are read too; see readNotes().
//
// Layout notes: ../docs/maschine-file-format.md. In short: an NI "hsin" container holds a preset
// chunk, which holds a Boost serialization archive (portable binary) of the whole project. We
// don't decode Boost's object graph fully; we split it at the object ids Boost writes inline
// (1, 2, 3 ...) and read the parts a MIDI export needs: tempo, groups, sounds, sample paths,
// patterns and their notes.
//
// Part of RosettaGM (MPL-2.0). Written from our own reading of Ian's project files; no third-party
// code is used.

export const VERSION = '0.2.3';
export const TICKS_PER_BEAT = 960;

const te = new TextDecoder('utf-8');
const latin = new TextDecoder('latin1');

// ------------------------------------------------------------------------------------------ container
const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const u64 = (b, o) => u32(b, o) + u32(b, o + 4) * 2 ** 32;
const tag = (b, o) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);

// An item: u64 size, u32 1, 'hsin', u32 1, u32 0, 16-byte id, a stack of DSIN chunks, u32 version,
// u32 child count, children (u32 index, 4-char domain stored reversed, u32 type, item).
function readItem(b, o) {
  const size = u64(b, o);
  if (tag(b, o + 12) !== 'hsin') throw new Error('Not a Native Instruments file (no hsin item).');
  const item = { size, chunks: [], children: [] };
  let p = readChunks(b, o + 40, item.chunks);
  const n = u32(b, p + 4);
  p += 8;
  for (let i = 0; i < n; i++) {
    const domain = tag(b, p + 4).split('').reverse().join('');
    const type = u32(b, p + 8);
    const child = readItem(b, p + 12);
    child.domain = domain;
    child.type = type;
    item.children.push(child);
    p += 12 + child.size;
  }
  return item;
}

// DSIN chunks nest: u64 size, 'DSIN', u32 type, u32 1, the next chunk (unless this is the
// terminator, type 1), then this chunk's data.
function readChunks(b, o, out) {
  const size = u64(b, o);
  const type = u32(b, o + 12);
  let p = o + 20;
  if (type !== 1) p = readChunks(b, p, out);
  const data = b.subarray(p, o + size);
  const ch = { type, data };
  if (type === 101) {                 // authoring application: u32, u8, u32 app, u32, u32 n, UTF-16
    ch.app = u32(data, 5);
    const n = u32(data, 13);
    ch.appVersion = new TextDecoder('utf-16le').decode(data.subarray(17, 17 + 2 * n));
  }
  if (type === 115 && data[4] === 0) ch.subtree = readItem(data, 5);
  out.push(ch);
  return o + size;
}

function findChunk(item, type) {
  for (const ch of item.chunks) {
    if (ch.type === type) return ch;
    if (ch.subtree) { const f = findChunk(ch.subtree, type); if (f) return f; }
  }
  for (const c of item.children) { const f = findChunk(c, type); if (f) return f; }
  return null;
}

// ------------------------------------------------------------------------------------------ archive
// Boost portable binary integers: a size byte, then that many little-endian bytes; a size byte of
// 0xff, 0xfe ... means a negative number.
function readInts(d, start = 0, end = d.length) {
  const out = [];
  let i = start;
  while (i < end) {
    const n = d[i];
    if (n <= 4) {
      let v = 0;
      for (let k = n; k >= 1; k--) v = v * 256 + d[i + k];
      out.push(v); i += 1 + n;
    } else if (n >= 0xfc) {
      const k = 256 - n;
      let v = 0;
      for (let j = k; j >= 1; j--) v = v * 256 + d[i + j];
      out.push(-v); i += 1 + k;
    } else break;
  }
  return out;
}

// Bytes that readInts() consumed for these values, to tell whether a row was all integers.
const encodedLength = (vals) => vals.reduce((n, v) => n + encInt(Math.abs(v)).length, 0);
// The portable integer that ends a row, read backwards (null when the end isn't one).
function tailInt(d) {
  const L = d.length;
  for (let n = 1; n <= 4; n++) {
    if (L - 1 - n < 0 || d[L - 1 - n] !== n || d[L - 1] === 0) continue;
    let v = 0;
    for (let k = L - 1; k > L - 1 - n; k--) v = v * 256 + d[k];
    return v;
  }
  return L && d[L - 1] === 0 ? 0 : null;
}

const encInt = (v) => {
  if (v === 0) return [0];
  const bytes = [];
  while (v > 0) { bytes.push(v & 255); v = Math.floor(v / 256); }
  return [bytes.length, ...bytes];
};

function indexOfSeq(a, seq, from) {
  const first = seq[0];
  for (let i = a.indexOf(first, from); i >= 0; i = a.indexOf(first, i + 1)) {
    let ok = true;
    for (let k = 1; k < seq.length; k++) if (a[i + k] !== seq[k]) { ok = false; break; }
    if (ok) return i;
  }
  return -1;
}

// Every tracked object is written with the next object id (1, 2, 3 ...), so the archive splits
// into rows at those ids: rows[n] is the data that follows object id n (rows[0] is the header).
// A note's position or length can equal the id that comes next, so those two are skipped.
function splitRows(arc, start) {
  const rows = [];
  const noteClass = classId(arc, 'NoteEvent');
  let pos = start;
  for (let oid = 1; ; oid++) {
    const e = encInt(oid);
    let j = indexOfSeq(arc, e, pos);
    if (j < 0) break;
    if (noteClass != null) {
      if (isNoteLength(arc, rows, pos, j, e)) j = indexOfSeq(arc, e, j + e.length);
      if (isNotePosition(arc, j, e, noteClass)) j += e.length + 2;
    }
    rows.push(arc.subarray(pos, j));
    pos = j + e.length;
  }
  rows.push(arc.subarray(pos));
  return rows;
}

// "<position> 01 <NoteEvent class> <id>" with the position equal to the id.
function isNotePosition(arc, j, e, noteClass) {
  const k = j + e.length;
  return arc[k] === 1 && arc[k + 1] === noteClass && e.every((x, i) => arc[k + 2 + i] === x);
}

// The length in a note's values row "00 <length> … <id>", equal to the id that ends the row. The two rows
// before a values row are empty, and the real id follows within a few bytes.
function isNoteLength(arc, rows, pos, j, e) {
  if (j !== pos + 1 || arc[pos] > 1 || rows.length < 3) return false;
  if (rows[rows.length - 1].length || rows[rows.length - 2].length) return false;
  const k = indexOfSeq(arc.subarray(0, j + e.length + 32), e, j + e.length);
  return k > 0;
}

// A reference to an object: a portable integer of one to three bytes. Returns [value, length].
function readRef(d, i) {
  const n = d[i];
  if (n < 1 || n > 3 || i + n >= d.length) return null;
  let v = 0;
  for (let k = n; k >= 1; k--) v = v * 256 + d[i + k];
  return [v, 1 + n];
}

const printable = (d) => d.every((c) => c >= 32 && c < 127);

// A row that holds only a short string: [00] 01 len text.
function shortString(d) {
  let i = 0;
  if (d[0] === 0) i = 1;
  if (d[i] !== 1) return null;
  const n = d[i + 1];
  const s = d.subarray(i + 2);
  if (n < 1 || s.length !== n || !printable(s)) return null;
  return te.decode(s);
}

// Length-prefixed strings that end in an audio file extension.
function samplePaths(d) {
  const out = [];
  const text = latin.decode(d);
  const re = /\.(wav|aiff?|WAV|AIFF?)/g;
  let m;
  while ((m = re.exec(text))) {
    const end = m.index + m[0].length;
    for (let j = end - 5; j > Math.max(end - 1024, 2); j--) {
      if (d[j] < 32 || d[j] >= 127) break;
      const n = end - j;
      if ((d[j - 2] === 1 && d[j - 1] === n) || (d[j - 3] === 2 && d[j - 2] + 256 * d[j - 1] === n)) {
        let p = te.decode(d.subarray(j, end));
        if (p.startsWith('ile:///')) p = 'f' + p;
        out.push(p);
        break;
      }
    }
  }
  return out;
}

// Length-prefixed strings in a row (1-byte length), for plug-in names.
function strings(d) {
  const out = [];
  for (let i = 0; i + 2 < d.length; i++) {
    if (d[i] !== 1) continue;
    const n = d[i + 1];
    if (n < 3 || i + 2 + n > d.length) continue;
    const s = d.subarray(i + 2, i + 2 + n);
    if (printable(s)) { out.push(te.decode(s)); i += 1 + n; }
  }
  return out;
}

// The class id Boost gave a Maschine class, from the one place its name is written.
function classId(arc, name) {
  const full = 'NI::MASCHINE::DATA::' + name;
  const seq = [1, full.length, ...[...full].map((c) => c.charCodeAt(0))];
  const k = indexOfSeq(arc, seq, 0);
  if (k < 2 || arc[k - 2] !== 1) return null;
  return arc[k - 1];
}

// ------------------------------------------------------------------------------------------ project
export function readMxprj(buffer) {
  const b = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (b.length < 64 || tag(b, 12) !== 'hsin') throw new Error('This is not a Maschine project (.mxprj).');
  const root = readItem(b, 0);
  const proj = root.children.find((c) => c.domain === 'MAS2');
  if (!proj) throw new Error('This NI file is not a Maschine project.');
  const app = findChunk(root, 101);
  const pre = findChunk(root, 109);
  if (!pre) throw new Error('No project data found in this file.');
  const d = pre.data;                       // u32 1, u32 1, u32 1, u64 n+4, u32 n, archive
  const arc = d.subarray(24, 24 + u32(d, 20));
  if (latin.decode(arc.subarray(2, 24)) !== 'serialization::archive') throw new Error('Unknown project data layout.');

  const out = {
    maschineVersion: app ? app.appVersion : '',
    archiveVersion: readInts(arc, 24, 26)[0],
    name: '', tempo: 120, groups: [], warnings: [],
  };
  const rows = splitRows(arc, 0x26);

  // Header: project name (empty if never named), then the tempo as a float written twice.
  const head = latin.decode(arc.subarray(0x26, 0x50));
  const m = /\x02\x00(?:\x01([\s\S])|\x00)|\x00\x00\x00\x00\x01([\s\S])/.exec(head);
  if (m && (m[1] || m[2])) {
    const n = (m[1] || m[2]).charCodeAt(0);
    const s = arc.subarray(0x26 + m.index + m[0].length, 0x26 + m.index + m[0].length + n);
    if (s.length === n && printable(s)) out.name = te.decode(s);
  }
  const dv = new DataView(arc.buffer, arc.byteOffset, arc.byteLength);
  for (let o = 0x26; o < 0x200; o++) {
    const v = dv.getFloat32(o, true);
    if (v >= 20 && v <= 400 && dv.getUint32(o, true) === dv.getUint32(o + 4, true)) {
      out.tempo = Math.round(v * 1000) / 1000;
      // time signature: ints "0 num num prev 0 0" at tempo + 34, four refs, then "0 log2(den) log2(den)"
      // (a Maschine save adds the previous value as a third int, so walk the ints: 6, then 4 refs, then 3)
      let q = o + 34;
      const next = () => { const n = arc[q]; let v = 0; for (let k = n; k > 0; k--) v = v * 256 + arc[q + k]; q += 1 + n; return v; };
      const a = Array.from({ length: 13 }, next);
      const num = a[0] === 0 && a[1] === a[2] ? a[1] : 0, den = a[10] === 0 && a[11] === a[12] ? a[11] : 0;
      if (num >= 1 && num <= 16 && den >= 1 && den <= 5) out.timeSig = { num, den: 2 ** den };
      break;
    }
  }

  const noteClass = classId(arc, 'NoteEvent');
  const allTables = findPatternTables(rows);
  if (!allTables.length) {
    out.warnings.push('No patterns found.');
    return out;
  }

  // Two kinds of table share one layout: a pattern's table (sound -> note list) and a scene's
  // table (group -> pattern). A scene's values point at pattern objects, which sit just before
  // their pattern's own table.
  const tableRows = allTables.map((t) => t.row).sort((x, y) => x - y);
  const nearTable = (v) => tableRows.find((r) => r > v && r - v < 40);
  for (const t of allTables) {
    const vals = t.entries.map((e) => e.list).filter((v) => v != null);
    t.kind = vals.length ? (vals.filter((v) => nearTable(v) != null).length * 2 > vals.length ? 'scene' : 'pattern') : null;
  }
  const kindOfClass = new Map();
  for (const t of allTables) if (t.kind) kindOfClass.set(t.keyClass, t.kind);
  const patternClass = [...kindOfClass].find(([, k]) => k === 'pattern')?.[0];
  for (const t of allTables) if (!t.kind) t.kind = kindOfClass.get(t.keyClass) ?? (t.keyClass === patternClass || patternClass == null ? 'pattern' : 'scene');
  const tables = allTables.filter((t) => t.kind === 'pattern');
  const sceneTables = allTables.filter((t) => t.kind === 'scene');

  // Groups: the sound ids a pattern's table lists are its group's 16 sounds.
  const groupByKey = new Map();
  const listStarts = new Set();
  for (const t of tables) {
    const ids = t.entries.map((e) => e.sound).sort((x, y) => x - y);
    const key = ids.join(',');
    let g = groupByKey.get(key);
    if (!g) groupByKey.set(key, (g = { soundIds: ids, patterns: [], firstTable: t.row }));
    g.patterns.push(t);
    for (const e of t.entries) if (e.list != null) listStarts.add(e.list);
  }
  const allSounds = [...groupByKey.values()].flatMap((g) => g.soundIds).sort((x, y) => x - y);
  const lists = [...listStarts].sort((x, y) => x - y);
  const nextAfter = (arr, v) => { for (const x of arr) if (x > v) return x; return Infinity; };

  // A sound's name sits a fixed number of rows after the sound's id (the most common distance).
  const isName = (str) => str && str !== 'None' && str !== 'Default' && !/[/\\]|\.(wav|aiff?)$/i.test(str);
  const dist = new Map();
  for (const sid of allSounds) {
    for (let k = sid + 1; k < Math.min(sid + 3000, rows.length); k++) {
      const str = shortString(rows[k]);
      if (isName(str)) { dist.set(k - sid, (dist.get(k - sid) ?? 0) + 1); break; }
    }
  }
  const nameAt = [...dist].sort((x, y) => y[1] - x[1])[0]?.[0] ?? 0;

  // Group objects, when scenes name them; otherwise just the groups that have patterns.
  const groupIds = [...new Set(sceneTables.flatMap((t) => t.entries.map((e) => e.sound)))].sort((x, y) => x - y);
  const groups = [...groupByKey.values()].sort((x, y) => x.soundIds[0] - y.soundIds[0]);
  const groupIndex = (g) => {
    if (!groupIds.length) return groups.indexOf(g);
    let i = -1;
    groupIds.forEach((gid, n) => { if (gid < g.soundIds[0]) i = n; });
    return i;
  };
  const patternById = new Map();       // pattern object id (its table row) -> [group, pattern]

  groups.forEach((g) => {
    const index = groupIndex(g);
    const group = { index, label: groupLabel(index), name: '', sounds: [], patterns: [] };
    g.soundIds.forEach((sid, slot) => {
      const end = Math.min(slot + 1 < g.soundIds.length ? g.soundIds[slot + 1] : g.firstTable - 40, rows.length);
      const str = shortString(rows[sid + nameAt] ?? new Uint8Array());
      const s = { slot, id: sid, name: isName(str) && sid + nameAt < end ? str : '', samples: [], plugin: '' };
      for (let k = sid; k < end; k++) {
        const r = rows[k];
        if (r.length <= 8) continue;
        for (const p of samplePaths(r)) if (!s.samples.includes(p)) s.samples.push(p);
        if (!s.plugin) {
          const st = strings(r);
          const i = st.findIndex((x) => /^[^:]+:(VST3?|AU|AAX)[^:]*:/.test(x));
          if (i >= 0 && st[i + 1]) s.plugin = st[i + 1];
        }
      }
      group.sounds.push(s);
    });
    // Group name: a plain string after the last sound's name and before the first pattern.
    const last = g.soundIds[g.soundIds.length - 1];
    const patNames = new Set(g.patterns.map((t) => t.name));
    for (let k = g.firstTable - 1; k > last + nameAt; k--) {
      const str = shortString(rows[k]);
      if (isName(str) && !patNames.has(str)) { group.name = str; break; }
    }
    // Patterns: each entry points to one sound's note list (or nothing).
    for (const t of g.patterns) {
      const pat = { index: group.patterns.length, name: t.name, length: t.length, notes: [] };
      for (const e of t.entries) {
        if (e.list == null) continue;
        const slot = g.soundIds.indexOf(e.sound);
        const bound = Math.min(nextAfter(lists, e.list), nextAfter(allSounds, e.list), rows.length - 3);
        for (const n of readNotes(rows, e.list, bound, noteClass, out.archiveVersion >= 20)) pat.notes.push({ slot, ...n });
      }
      pat.notes.sort((x, y) => x.pos - y.pos || x.slot - y.slot);
      group.patterns.push(pat);
      patternById.set(t.row, [group, pat]);
    }
    out.groups.push(group);
  });

  // Scenes: which pattern each group plays.
  out.scenes = sceneTables.map((t) => ({
    name: t.name,
    clips: t.entries.filter((e) => e.list != null).map((e) => {
      const hit = patternById.get(nearTable(e.list));
      return hit ? { group: out.groups.indexOf(hit[0]), pattern: hit[1].index } : null;
    }).filter(Boolean),
  }));
  return out;
}

// Maschine's own names for unnamed groups: A1 ... H1, then A2 ...
export const groupLabel = (i) => i < 0 ? '?' : 'ABCDEFGH'[i % 8] + (Math.floor(i / 8) + 1);

// Pattern tables: a run of rows that each hold one entry, "<list or null> 01 <sound class> <sound>
// 01 <entry class>"; the row before holds the first sound, the row after the last list.
function findPatternTables(rows) {
  const tables = [];
  const entryRe = (r) => {
    let i = 0, list = null;
    if (r[0] === 0xff && r[1] === 1) i = 2;
    else if (r[0] === 1) {
      const ref = readRef(r, 2);
      if (!ref) return null;
      list = ref[0]; i = 2 + ref[1];
    } else return null;
    if (r[i] !== 1) return null;
    const sc = r[i + 1];
    const ref = readRef(r, i + 2);
    if (!ref) return null;
    const j = i + 2 + ref[1];
    if (j + 2 !== r.length || r[j] !== 1) return null;
    return { list, listClass: list != null ? r[1] : null, soundClass: sc, sound: ref[0], entryClass: r[j + 1] };
  };
  let k = 1;
  while (k < rows.length) {
    const first = entryRe(rows[k]);
    if (!first) { k++; continue; }
    const run = [first];
    let j = k + 1;
    while (j < rows.length) {
      const e = entryRe(rows[j]);
      if (!e || e.soundClass !== first.soundClass || e.entryClass !== first.entryClass) break;
      run.push(e); j++;
    }
    // Short runs are kept only for scenes, whose name is the row just before the table.
    if (run.length < 4 && (k < 2 || shortString(rows[k - 2]) == null)) { k = j; continue; }
    const sc = first.soundClass;
    // First sound: the last "01 <sound class> <ref>" in the row before the run.
    const prev = rows[k - 1];
    let firstSound = null;
    for (let i = prev.length - 3; i >= 0; i--) {
      if (prev[i] === 1 && prev[i + 1] === sc) {
        const ref = readRef(prev, i + 2);
        if (ref) { firstSound = ref[0]; break; }
      }
    }
    // Last list: at the start of the row after the run.
    const after = rows[j] ?? new Uint8Array();
    let lastList = null;
    if (after[0] === 1) { const ref = readRef(after, 2); if (ref) lastList = ref[0]; }
    if (firstSound == null) { k = j; continue; }
    const sounds = [firstSound, ...run.map((e) => e.sound)];
    const listsFor = [...run.map((e) => e.list), lastList];
    const entries = sounds.map((sound, i) => ({ sound, list: listsFor[i] }));
    // Name and length: a short string a few rows back, and a row starting "00 len len".
    let name = '', length = 0;
    for (let b = k - 2; b > k - 16 && b > 0; b--) {
      const t = readInts(rows[b]);
      if (!length && t.length >= 3 && t[0] === 0 && t[1] > 0 && t[1] === t[2]) length = t[1];
      // Maschine 2.1 (archive version 10) writes the row without the leading 0: "len len …".
      if (!length && t.length >= 2 && t[0] >= 240 && t[0] % 240 === 0 && t[0] === t[1]) length = t[0];
      const s = shortString(rows[b]);
      if (s != null) { name = s; break; }
    }
    tables.push({ row: k - 1, name, length, entries, keyClass: sc, valueClass: run.find((e) => e.listClass != null)?.listClass });
    k = j + 1;
  }
  return tables;
}

// The notes of one note list. The list's row holds the event count, then the first event: its
// position and a pointer to the event ("01 <class>"). For a NoteEvent, three rows later comes
// "00 length note velocity"; the next event's position and pointer end that row or come soon
// after. Lists can also hold MidiEvents (controller data), which we skip.
// Archive version 20 (Maschine 3) adds one raw byte after the length (100 in every note seen so
// far; perhaps a note chance in percent), so values rows are read with valuesOf(). The first note in the
// file also introduces that byte's class, "00 <version>", in front of it.
function readNotes(rows, start, bound, noteClass, rawByte = false) {
  const notes = [];
  const valuesOf = (r, firstUse = false) => {
    if (!rawByte) return readInts(r);
    const a = readInts(r);
    if (a.length < 2) return a;
    let i = 0;
    for (let n = 0; n < 2; n++) i += r[i] >= 0xfc ? 1 + 256 - r[i] : 1 + r[i];
    if (firstUse && r[i] === 0) i += 2 + r[i + 1];                    // a zero byte, then the version
    return [a[0], a[1], ...readInts(r, i + 1)];
  };
  if (noteClass == null) return notes;
  const endsWithClass = (r) => r.length >= 2 && r[r.length - 2] === 1 && r[r.length - 1] === noteClass;
  const valuesRows = new Set();
  const first = rows[start];
  let count = Infinity;
  if (endsWithClass(first)) {
    const t = readInts(first.subarray(0, first.length - 2));
    if (t.length >= 2) count = t[t.length - 2];
  }
  for (let k = start; k < bound && k + 3 < rows.length && notes.length < count; k++) {
    const r = rows[k];
    let body, firstUse = false;
    if (endsWithClass(r)) body = r.subarray(0, r.length - 2);
    else {
      const at = indexOfSeq(r, [1, noteClass, 1, 29], 0);           // the class name, first use only
      if (at < 0) continue;
      body = r.subarray(0, at);                                     // ends with the position, like the others
      firstUse = true;
    }
    const t = valuesRows.has(k) ? valuesOf(body) : readInts(body);
    // A note's own values row can end in "01 <class>" by chance (velocity = class id); it only
    // holds the next note's pointer when there is more than the four values in it.
    if (valuesRows.has(k) && t.length < 5) continue;
    if (!t.length) continue;
    let pos = t[t.length - 1];
    // When the row isn't all integers (a FloatModulationEvent, automation, ends with the next
    // note's pointer), read the position backwards from the end instead.
    if (!valuesRows.has(k) && encodedLength(t) !== body.length) {
      const p = tailInt(body);
      if (p == null) continue;
      pos = p;
    }
    if (pos < 0) continue;                                            // "ff 01": no position
    const v = valuesOf(rows[k + 3], firstUse);
    if (v.length < 4 || v[0] < 0 || v[0] > 1 || v[1] < 0 || v[2] > 127 || v[3] > 127) continue;
    notes.push({ pos, len: v[1], note: v[2], vel: v[3] });
    valuesRows.add(k + 3);
  }
  return notes;
}

export function _debug(buffer) {
  const b = new Uint8Array(buffer);
  const root = readItem(b, 0);
  const d = findChunk(root, 109).data;
  const arc = d.subarray(24, 24 + u32(d, 20));
  const rows = splitRows(arc, 0x26);
  return { rows, tables: findPatternTables(rows) };
}
