// SPDX-License-Identifier: MPL-2.0
// MiniTraxFM's backup file (.mtx): everything that depends on the firmware's layout is in this file. Written from the
// firmware's source (GuinanNo1/fm1-minitrax: app/app.h, app/project.c, app/lz.c, app/seq/pattern.h, dsp/synth.h,
// tools/sampleio.py; fm1-base's tools/fm1_backup.py). Project format 21, backup version 1, sample bank version 3.
//
// An .mtx: "MTXB", u16 version, u16 count, u32 flags, u32 CRC of those 12 bytes; each object: u16 id, u16 length,
// u32 CRC, its bytes; u32 CRC of all that. Then sections (tag, u32 length, bytes, u32 CRC): "LSMP" is the sample bank.
// Objects: 1 the user presets and kits, then 7 for each of the three projects (its settings, then six that share one
// LZ-packed stream: patterns, lanes, scenes, song).

export const LAYOUT = {
  magic: 'MTXB', version: 1, objects: 22, projects: 3, perProject: 7, storeMax: 3840, sectors: 20,
  projMagic: 0x3158544d, format: 21,
  // settings_t
  set: { format: 4, tempo: 20, count: 36, trk: 58, trkSize: 334, nameAt: 318, nameLen: 12, tracks: 13 },
  // patterns_t
  raw: 71572, seqTracks: 10, patterns: 8, steps: 64, patSize: 776, stepSize: 12,
  laneAt: 63648, lanes: 96, laneSize: 70, sceneAt: 70368, scenes: 32, sceneSize: 26, songAt: 71200, slots: 64, slotBars: 64,
  hitAt: 71332, hits: 48, hitSize: 5,
  TP: { ENGINE: 0, E1: 1, VMODE: 5, PORTA: 6, SEND1: 22, SEND2: 23, LEVEL: 48, PAN: 49, DRUM0: 52, DRUMX0: 272, O2FINE: 316 },
  DP: { N: 20, MODEL: 0, SAMPLE: 1, PITCH: 2, PAN: 6, VOLUME: 7, MODE: 8, DECAY: 11, SEND1: 18, SEND2: 19 },
  EG_SAMPLE: 6, EG_SLICE: 7, EG_DRUMLINE: 8, DM_SAMPLE: 10, PM_ONESHOT: 0, PM_CHOKE1: 3,
  LANE_VEL0: 0xff00, LANE_HIT0: 0xff10, TS_HALF: 0, TS_1: 1, TS_2: 2, TS_4: 4, SC_MULTIPLY: 3, keys: 11, firstSample: 17,      // (the bank's first sample, after the firmware's own 17: sample.h SMP_NFROWS)
  presetLen: 12 + 1 + 39 + 1, presets: 16, kits: 8, kitKeysAt: 12 + 39,
};
const L = LAYOUT;

// ---------- bytes ----------
const CRC = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; return c >>> 0; });
export function crc32(b) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return ~c >>> 0; }
const view = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);
const text = (b) => { let s = ''; for (const c of b) { if (!c) break; s += String.fromCharCode(c); } return s; };
function concat(list) {
  const out = new Uint8Array(list.reduce((n, b) => n + b.length, 0));
  let at = 0;
  for (const b of list) { out.set(b, at); at += b.length; }
  return out;
}
const u32 = (...v) => { const b = new Uint8Array(4 * v.length); v.forEach((x, i) => view(b).setUint32(4 * i, x, true)); return b; };

// ---------- LZ (app/lz.c) ----------
export function lzPack(src) {
  const out = [], n = src.length, head = new Int32Array(1 << 15).fill(-1);
  const hash = (i) => (Math.imul((src[i] << 16) | (src[i + 1] << 8) | src[i + 2], 2654435761) >>> 17);
  let i = 0, lit = 0;
  const flush = (to) => { while (lit < to) { const k = Math.min(128, to - lit); out.push(k - 1); for (let j = 0; j < k; j++) out.push(src[lit + j]); lit += k; } };
  const len = (c) => { let k = 0; while (k < 130 && i + k < n && src[c + k] === src[i + k]) k++; return k; };
  while (i < n) {
    let best = 0, dist = 0;
    if (i + 3 <= n) {
      const h = hash(i), c = head[h];
      head[h] = i;
      if (c >= 0 && i - c <= 65536) { best = len(c); dist = i - c; }
      if (i) { const k = len(i - 1); if (k > best) { best = k; dist = 1; } }
    }
    if (best < 3) { i++; continue; }
    flush(i);
    out.push(0x80 | (best - 3), (dist - 1) & 255, (dist - 1) >> 8);
    for (let k = 1; k < best && i + k + 3 <= n; k++) head[hash(i + k)] = i + k;
    i += best; lit = i;
  }
  flush(n);
  return Uint8Array.from(out);
}
export function lzUnpack(src, n) {
  const out = new Uint8Array(n);
  let p = 0, w = 0;
  const bad = () => { throw new Error('a project in this file is damaged.'); };
  while (w < n) {
    if (p >= src.length) bad();
    const c = src[p++];
    if (c < 0x80) { if (p + c + 1 > src.length || w + c + 1 > n) bad(); for (let k = 0; k <= c; k++) out[w++] = src[p++]; continue; }
    const len = (c & 0x7f) + 3, dist = (src[p] | (src[p + 1] << 8)) + 1;
    p += 2;
    if (p > src.length || dist > w || w + len > n) bad();
    for (let k = 0; k < len; k++, w++) out[w] = out[w - dist];
  }
  return out;
}

// ---------- the file ----------
// { objects: [Uint8Array] by place, ids: [object id], sections: [{ tag, data }] }
export function readMtx(buffer) {
  const d = new Uint8Array(buffer), v = view(d);
  if (d.length < 20 || text(d.subarray(0, 4)) !== L.magic) throw new Error('this is not a MiniTraxFM backup (.mtx).');
  const count = v.getUint16(6, true);
  if (v.getUint32(12, true) !== crc32(d.subarray(0, 12))) throw new Error('the file is damaged.');
  if (v.getUint16(4, true) !== L.version || count !== L.objects) throw new Error('this backup is from a MiniTraxFM version this page does not know.');
  const ids = [], objects = [];
  let at = 16;
  for (let i = 0; i < count; i++) {
    if (at + 8 > d.length) throw new Error('the file is cut short.');
    const len = v.getUint16(at + 2, true), b = d.slice(at + 8, at + 8 + len);
    if (b.length !== len || crc32(b) !== v.getUint32(at + 4, true)) throw new Error('the file is damaged.');
    ids.push(v.getUint16(at, true)); objects.push(b); at += 8 + len;
  }
  if (at + 4 > d.length || v.getUint32(at, true) !== crc32(d.subarray(0, at))) throw new Error('the file is damaged.');
  at += 4;
  const sections = [];
  while (at < d.length) {
    const len = at + 8 <= d.length ? v.getUint32(at + 4, true) : Infinity;
    if (at + 12 + len > d.length) throw new Error('the file is cut short.');
    const data = d.slice(at + 8, at + 8 + len);
    if (v.getUint32(at + 8 + len, true) !== crc32(data)) throw new Error('the samples in this file are damaged.');
    sections.push({ tag: String.fromCharCode(...d.subarray(at, at + 4)), data });
    at += 12 + len;
  }
  return { objects, ids, sections };
}
export function writeMtx({ objects, ids, sections }) {
  const head = new Uint8Array(12), hv = view(head);
  for (let i = 0; i < 4; i++) head[i] = L.magic.charCodeAt(i);
  hv.setUint16(4, L.version, true); hv.setUint16(6, objects.length, true);
  const list = [head, u32(crc32(head))];
  objects.forEach((b, i) => { const r = new Uint8Array(4); view(r).setUint16(0, ids[i], true); view(r).setUint16(2, b.length, true); list.push(r, u32(crc32(b)), b); });
  const body = concat(list), out = [body, u32(crc32(body))];
  for (const s of sections) out.push(Uint8Array.from(s.tag, (c) => c.charCodeAt(0)), u32(s.data.length), s.data, u32(crc32(s.data)));
  return concat(out);
}

// ---------- a project ----------
const slotAt = (slot) => 1 + slot * L.perProject;
export const hasProject = (mtx, slot) => { const b = mtx.objects[slotAt(slot)]; return b.length > 8 && view(b).getUint32(0, true) === L.projMagic; };
const saveCount = (mtx, slot) => (hasProject(mtx, slot) ? view(mtx.objects[slotAt(slot)]).getUint32(L.set.count, true) : 0);

// { head: settings before the tracks, trk: [Uint8Array 334] (parameters, name), pats: the pattern store's bytes }
export function readProject(mtx, slot) {
  const o = mtx.objects.slice(slotAt(slot), slotAt(slot) + L.perProject);
  if (!hasProject(mtx, slot)) return null;
  const fmt = view(o[0]).getUint32(L.set.format, true);
  if (fmt !== L.format) throw new Error(`project ${slot + 1} was saved by another MiniTraxFM version (format ${fmt}).`);
  const n = view(o[0]).getUint32(L.set.trk, true);
  const all = lzUnpack(o[0].subarray(L.set.trk + 4, L.set.trk + 4 + n), L.set.trkSize * L.set.tracks);
  const v = view(o[1]), len = v.getUint32(4, true), packed = v.getUint32(12, true);
  if (v.getUint32(0, true) !== 2 || len !== L.raw) throw new Error(`project ${slot + 1} was saved by another MiniTraxFM version.`);
  const pats = lzUnpack(concat([o[1].subarray(16), ...o.slice(2).map((b) => b.subarray(4))]).subarray(0, packed), len);
  if (crc32(pats) !== v.getUint32(8, true)) throw new Error(`project ${slot + 1} is damaged.`);
  return { head: o[0].slice(0, L.set.trk), trk: Array.from({ length: L.set.tracks }, (_, t) => all.slice(t * L.set.trkSize, (t + 1) * L.set.trkSize)), pats };
}
export const cloneProject = (p) => ({ head: p.head.slice(), trk: p.trk.map((t) => t.slice()), pats: p.pats.slice() });

export function writeProject(mtx, slot, p) {
  const head = p.head.slice();
  view(head).setUint32(L.set.count, 0, true);
  const trk = lzPack(concat(p.trk)), packed = lzPack(p.pats), objs = [concat([head, u32(trk.length), trk])];
  if (objs[0].length > L.storeMax) throw new Error('the project\'s sounds do not fit.');
  objs.push(concat([u32(2, p.pats.length, crc32(p.pats), packed.length), packed.subarray(0, L.storeMax - 16)]));
  for (let at = L.storeMax - 16; at < packed.length; at += L.storeMax - 4) objs.push(concat([u32(2), packed.subarray(at, at + L.storeMax - 4)]));
  if (objs.length > L.perProject) throw new Error('the song\'s patterns do not fit in one project. Use fewer parts or bars.');
  for (let k = 0; k < L.perProject; k++) mtx.objects[slotAt(slot) + k] = objs[k] ?? new Uint8Array(0);
}
export function clearProject(mtx, slot) { for (let k = 0; k < L.perProject; k++) mtx.objects[slotAt(slot) + k] = new Uint8Array(0); }
// The FM-1 opens the project with the highest save count when it starts.
export function openFirst(mtx, slot) {
  const top = Math.max(...Array.from({ length: L.projects }, (_, s) => saveCount(mtx, s)));
  view(mtx.objects[slotAt(slot)]).setUint32(L.set.count, top + 1, true);
}
// Flash sectors the three projects take, of 20: a save on the FM-1 needs free ones for its new copy.
export const sectorsOf = (mtx, slot) => mtx.objects.slice(slotAt(slot), slotAt(slot) + L.perProject).filter((b) => b.length).length;

// ---------- editing a project ----------
export function setTempo(p, bpm) { view(p.head).setUint16(L.set.tempo, Math.round(Math.max(40, Math.min(300, bpm)) * 10), true); }
export function setName(p, t, name) {
  const b = p.trk[t]; b.fill(0, L.set.nameAt, L.set.nameAt + L.set.nameLen);
  const s = name.toLowerCase().replace(/[^\x20-\x7e]/g, '').slice(0, L.set.nameLen - 1);
  for (let i = 0; i < s.length; i++) b[L.set.nameAt + i] = s.charCodeAt(i);
}
export const trackName = (p, t) => text(p.trk[t].subarray(L.set.nameAt, L.set.nameAt + L.set.nameLen));
export const setPar = (p, t, par, v) => { p.trk[t][par] = Math.max(0, Math.min(127, Math.round(v))); };
export const drumPar = (key, par) => L.TP.DRUM0 + key * L.DP.N + par;
const patAt = (t, n) => (t * L.patterns + n) * L.patSize;

// A length in quarter steps as the firmware's code: quarter steps up to 16 steps, then whole steps up to 64.
export const lenCode = (q) => (q <= 64 ? Math.max(1, q) : Math.min(112, Math.ceil(q / 4) + 48));
export const lenQuarters = (code) => (code <= 64 ? code : (code - 48) * 4);

// steps: [{ notes (synth) or keys (drums: 0..10), vel, len (code), nudge, cond (a chance in %, 0: always), comp, cval (a
// trick, SC_*) }] by step, null where empty. scale: TS_* (default: by `half`); groove: the swing, -99..99.
export function setPattern(p, t, n, { steps, len, half, drums, scale = half ? L.TS_HALF : L.TS_1, groove = 0 }) {
  const at = patAt(t, n), b = p.pats;
  b.fill(0, at, at + L.steps * L.stepSize);
  steps.forEach((s, i) => {
    if (!s) return;
    const o = at + i * L.stepSize;
    if (drums) { const m = s.keys.reduce((x, k) => x | (1 << k), 0); b[o] = m & 255; b[o + 1] = m >> 8; } else [...s.notes].sort((x, y) => x - y).forEach((note, k) => { b[o + k] = note; });
    b[o + 4] = s.vel; b[o + 5] = drums ? 0 : s.len; b[o + 6] = s.nudge & 255;
    b[o + 7] = s.comp ?? 0; b[o + 8] = s.cval ?? 0; b[o + 9] = s.cond ?? 0;
  });
  const e = at + L.steps * L.stepSize;
  b[e] = len; b[e + 1] = scale; b[e + 2] = groove & 255; b[e + 4] = 50;
}
// lanes: [{ trk, pat, param (TP_*, LANE_*), vals: { step: value } }]
export function setLanes(p, lanes) {
  const b = p.pats, v = view(b);
  b.fill(0, L.laneAt, L.laneAt + L.lanes * L.laneSize);
  lanes.slice(0, L.lanes).forEach((l, i) => {
    const o = L.laneAt + i * L.laneSize;
    b[o] = 1; b[o + 1] = 1; b[o + 2] = l.trk; b[o + 3] = l.pat; v.setUint16(o + 4, l.param, true);
    b.fill(255, o + 6, o + 6 + L.steps);
    for (const [s, x] of Object.entries(l.vals)) b[o + 6 + +s] = x;
  });
}
// lanes: [{ trk, pat, key, vals: { step: velocity } }]: a drum key's own velocity where a step holds several.
export const setVelocityLanes = (p, lanes) => setLanes(p, lanes.map((l) => ({ ...l, param: L.LANE_VEL0 + l.key })));
// hits: [{ cond, comp, cval }], at most 48: what the LANE_HIT0 + key lanes point at, a drum key's own chance and trick.
export function setHits(p, hits) {
  p.pats.fill(0, L.hitAt, L.hitAt + L.hits * L.hitSize);
  hits.slice(0, L.hits).forEach((h, i) => p.pats.set([h.cond, h.comp, h.cval], L.hitAt + i * L.hitSize));
}
// scenes: [{ pats: [8], mute, kmute (keys muted on tracks 5 to 8, a bit each) }]; parts: [{ scene, bars }] (bars of 16 sixteenths)
export function setSong(p, scenes, parts, loop) {
  const b = p.pats, v = view(b);
  b.fill(0, L.sceneAt, L.sceneAt + L.scenes * L.sceneSize);
  scenes.forEach((s, i) => { const o = L.sceneAt + i * L.sceneSize; s.pats.forEach((x, t) => { b[o + t] = x; }); b[o + 10] = 1; v.setUint16(o + 12, s.mute, true); s.kmute?.forEach((m, k) => v.setUint16(o + 18 + 2 * k, m, true)); });
  b.fill(0, L.songAt, L.songAt + 4 + 2 * L.slots);
  b[L.songAt] = parts.length; b[L.songAt + 1] = loop ? 1 : 0;
  for (let i = 0; i < L.slots; i++) { b[L.songAt + 4 + 2 * i] = parts[i]?.scene ?? 0; b[L.songAt + 5 + 2 * i] = parts[i]?.bars ?? 0; }
}

// ---------- the sample bank ----------
const REGIONS = [0x1b000, 0x17000, 0x8000], HDR = 2048, ENT0 = 64, ENT = 40, BANK_MAGIC = 0x504d534c, MARK = 0xf06;
const STARTS = [0, 0x1b000, 0x32000, 0x3a000];
export const BANK = { samples: 32, bytes: STARTS[3] - HDR };
const regionOf = (v) => STARTS.findIndex((s, r) => v >= s && v < (STARTS[r + 1] ?? Infinity));
export const samplesBytes = (list) => list.reduce((n, s) => n + s.ck.length + Math.ceil(s.adp.length / 4) * 4, 0);

// [{ name, n, ck, adp, loopStart, loopEnd, root, flags, bars, rate }], each as it is stored (IMA ADPCM)
export function readBank(img) {
  if (!img?.length) return [];
  const v = view(img);
  if (img.length < HDR || v.getUint32(0, true) !== BANK_MAGIC) throw new Error('the samples in this backup cannot be read.');
  if (v.getUint16(4, true) !== 3) throw new Error('the samples in this backup are from an older MiniTraxFM. Load them on the FM-1 and make a new backup.');
  return Array.from({ length: img[6] }, (_, k) => {
    const o = ENT0 + k * ENT, f = (i) => v.getUint32(o + 12 + 4 * i, true), n = f(2);
    return { name: text(img.subarray(o, o + 12)), n, adp: img.slice(f(0), f(0) + ((n + 1) >> 1)), ck: img.slice(f(1), f(1) + Math.ceil(n / 128) * 4),
      loopStart: f(3), loopEnd: f(4), root: img[o + 32], flags: img[o + 33], bars: img[o + 34], rate: v.getUint16(o + 36, true) };
  });
}
// The bank's image, or null when the samples don't fit. A sample's checkpoints lie in one window of the flash, its
// data in two at most; no sector of the last two windows may hold "AT" at 0xF06 (an update record's mark).
export function writeBank(list) {
  if (!list.length || list.length > BANK.samples) return null;
  const pad = list.map(() => 0);
  for (let tries = 0; tries < 4096; tries++) {
    const at = [];
    let v = HDR;
    for (let k = 0; k < list.length; k++) {
      v = (v + pad[k] + 3) & ~3;
      const ck = list[k].ck.length, len = list[k].adp.length;
      for (;;) {
        const r = regionOf(v);
        if (r > 2) return null;
        if (v + ck > STARTS[r + 1]) { v = STARTS[r + 1]; continue; }
        const ra = regionOf(v + ck);
        if (ra > 2 || v + ck + len > STARTS[Math.min(ra + 2, 3)]) { if (ra + 1 > 2) return null; v = STARTS[ra + 1]; continue; }
        break;
      }
      at.push(v); v += ck + len;
    }
    if (v > STARTS[3]) return null;
    const img = new Uint8Array(v).fill(255, HDR);
    list.forEach((s, k) => { img.set(s.ck, at[k]); img.set(s.adp, at[k] + s.ck.length); });
    let mark = -1;
    for (const r of [1, 2]) for (let m = STARTS[r] + MARK; m < STARTS[r + 1] && m + 2 <= v; m += 0x1000) if (mark < 0 && img[m] === 0x41 && img[m + 1] === 0x54) mark = m;
    if (mark >= 0) { pad[at.findLastIndex((a) => a <= mark)] += 4; continue; }
    const d = view(img), data = img.subarray(HDR);
    [BANK_MAGIC, 3 | (list.length << 16), data.length, crc32(data), STARTS[3]].forEach((x, i) => d.setUint32(4 * i, x, true));
    list.forEach((s, k) => {
      const o = ENT0 + k * ENT;
      for (let i = 0; i < Math.min(11, s.name.length); i++) img[o + i] = s.name.charCodeAt(i);
      [at[k] + s.ck.length, at[k], s.n, s.loopStart, s.loopEnd].forEach((x, i) => d.setUint32(o + 12 + 4 * i, x, true));
      img[o + 32] = s.root; img[o + 33] = s.flags; img[o + 34] = s.bars; d.setUint16(o + 36, s.rate, true);
    });
    return img;
  }
  return null;
}
export const bankOf = (mtx) => readBank(mtx.sections.find((s) => s.tag === 'LSMP')?.data);
export function setBank(mtx, img) {
  const s = mtx.sections.find((x) => x.tag === 'LSMP');
  if (s) s.data = img; else mtx.sections.push({ tag: 'LSMP', data: img });
}

// Samples (0-based in the bank) that a project plays: its sample engine tracks, its kits' keys, and locks on a key's sample.
export function projectSamples(p) {
  const used = new Set(), add = (v) => { if (v >= L.firstSample && v < L.firstSample + BANK.samples) used.add(v - L.firstSample); };
  for (let t = 0; t < 8; t++) kitSamples(p.trk[t], 0, p.trk[t][0], keysPlayed(p, t)).forEach((x) => used.add(x));
  const v = view(p.pats);
  for (let i = 0; i < L.lanes; i++) {
    const o = L.laneAt + i * L.laneSize, par = v.getUint16(o + 4, true);
    const isKey = par >= L.TP.DRUM0 && par < L.TP.DRUMX0 && (par - L.TP.DRUM0) % L.DP.N === L.DP.SAMPLE;
    if (p.pats[o] && (par === L.TP.E1 || isKey)) p.pats.subarray(o + 6, o + 6 + L.steps).forEach(add);
  }
  return used;
}
// Marks the user kits empty, so that nothing keeps their samples.
export function clearKits(mtx) { const b = mtx.objects[0] = mtx.objects[0].slice(); for (let o = 4 + L.presets * L.presetLen; o < b.length; o += 12 + 39 + 264) b[o] = 0; }
// The keys (a bit each) that a track's patterns play.
function keysPlayed(p, t) {
  let m = 0;
  for (let o = patAt(t, 0); o < patAt(t + 1, 0); o += L.patSize) for (let s = 0; s < L.steps; s++) m |= p.pats[o + s * L.stepSize] | (p.pats[o + s * L.stepSize + 1] << 8);
  return m;
}
function kitSamples(par, keysAt, engine = par[0], keys = 0x7ff) {
  const used = new Set(), add = (v) => { if (v >= L.firstSample && v < L.firstSample + BANK.samples) used.add(v - L.firstSample); };
  if (engine === L.EG_SAMPLE || engine === L.EG_SLICE) add(par[L.TP.E1]);
  if (engine === L.EG_DRUMLINE) for (let k = 0; k < L.keys; k++) if (keys >> k & 1) { const o = (keysAt || L.TP.DRUM0) + k * L.DP.N; if (par[o + L.DP.MODEL] === L.DM_SAMPLE) add(par[o + L.DP.SAMPLE]); }
  return used;
}
// ... and that the user presets and user kits play.
export function presetSamples(mtx) {
  const b = mtx.objects[0], used = new Set();
  if (b.length < 4) return used;
  if (view(b).getUint32(0, true) !== 11) return null;                       // (an older layout: nobody knows)
  for (let k = 0; k < L.presets; k++) { const o = 4 + k * L.presetLen; if (b[o]) kitSamples(b.subarray(o + 13, o + 13 + 39), 0, b[o + 12]).forEach((x) => used.add(x)); }
  const kitLen = 12 + 39 + 264, at = 4 + L.presets * L.presetLen;
  for (let k = 0; k < L.kits; k++) { const o = at + k * kitLen; if (b[o]) kitSamples(b.subarray(o + 12, o + kitLen), 39).forEach((x) => used.add(x)); }
  return used;
}
