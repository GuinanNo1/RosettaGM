// SPDX-License-Identifier: MPL-2.0
// Shared by the MPC tests: checks a project's files against the rules of the MPC's own (mpc_check.mjs says which), and what they play against the song.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { wavInfo } from '../../../native-instruments/maschine/js/c2ms-core.js';
import * as F from '../js/mpc-format.js';
import * as G from '../js/mpc-song.js';

export const repo = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../..');
export const json = (f) => JSON.parse(fs.readFileSync(path.join(repo, f), 'utf8'));
export const T = Object.fromEntries(Object.entries(G.TARGETS).map(([k, t]) => [k, json(`akai/mpc/data/${t.file}`)])), gm = json('polyend/tracker/data/trackergm.json');
export const get = async (f) => new Uint8Array(fs.readFileSync(path.join(repo, f.startsWith('kits/') ? 'polyend/tracker/pack' : 'teenage-engineering/ep/pack/EP_GM', f)));
let bad = 0, done = 0, limited = null, out = null;
/** Where save() writes, if anywhere. */
export const saveTo = (folder) => { out = folder; };
export const check = (ok, what) => { done++; if (!ok) { bad++; console.log(`FAILED  ${what}`); } return ok; };

// ---------- the shape of a file ----------
// A small JSON reader that tells 1 from 1.0 and keeps the order of the fields.
const kindOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'list' : typeof v === 'object' ? 'object' : typeof v === 'string' ? (v[0] === '\u0001' ? (/[.e]/.test(v) ? 'float' : 'int') : 'string') : typeof v === 'number' ? 'int' : 'bool');
const marked = (text) => { let s = '', i = 0; const re = /"(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?/g; for (let m; (m = re.exec(text));) { s += text.slice(i, m.index) + (m[0][0] === '"' ? m[0] : /[.eE]/.test(m[0]) || !Number.isSafeInteger(+m[0]) ? `"\\u0001${m[0]}"` : m[0]); i = m.index + m[0].length; } return JSON.parse(s + text.slice(i)); };
export const raw = (bytes) => { const t = zlib.gunzipSync(bytes).toString('utf8').split('\n'); return { head: t.slice(0, 5), data: marked(t.slice(5).join('\n')).data }; };
/** The same fields, in the same order, of the same types; lists are compared with the template's first entry when it has one. */
function same(a, b, at, errors) {
  const x = kindOf(a), y = kindOf(b);
  if (x !== y) { errors.push(`${at}: ${x}, should be ${y}`); return; }
  if (x === 'object') {
    const p = Object.keys(a).join(), q = Object.keys(b).join();
    if (p !== q) { errors.push(`${at}: fields differ (${Object.keys(b).filter((k) => !(k in a))} / ${Object.keys(a).filter((k) => !(k in b))})`); return; }
    for (const k of Object.keys(a)) same(a[k], b[k], `${at}.${k}`, errors);
  } else if (x === 'list' && b.length) a.forEach((v, i) => same(v, b[Math.min(i, b.length - 1)], `${at}[${i}]`, errors));
}
export function checkProgram(p, t, samples, errors, what) {
  const kind = p.type === 1 ? 'keygroup' : 'drum', k = t[kind], full = structuredClone(k.instrument);
  full.layersv = [k.layer];
  same(p, { ...k.program, drum: { ...k.program.drum, instruments: [full] }, ...('samples' in k.program ? { samples: samples.slice(0, 1) } : {}) }, what, errors);
  const names = new Map(samples.map((s) => [s.name, s])), ins = p.drum.instruments;
  if (kind === 'drum' && ins.length !== 128) errors.push(`${what}: ${ins.length} pads`);
  if (kind === 'keygroup') {
    if (p.keygroup.numKeygroups !== ins.length) errors.push(`${what}: numKeygroups`);
    if (ins[0].lowNote !== 0 || ins.at(-1).highNote !== 127 || ins.some((x, i) => i && x.lowNote !== ins[i - 1].highNote + 1)) errors.push(`${what}: keygroups don't cover the keyboard`);
  }
  for (const [i, x] of ins.entries()) {
    if (x.layersv.length !== 8) errors.push(`${what}[${i}]: layers`);
    const l = x.layersv[0];
    if (!l.sampleName) continue;
    if (!names.has(l.sampleName) || l.sampleFile !== `${l.sampleName}.wav`) errors.push(`${what}[${i}]: sample ${l.sampleName} isn't listed`);
    if (Math.abs(l.coarseTune) > 24) errors.push(`${what}[${i}]: tune ${l.coarseTune}`);
  }
  return ins;
}
/** A project's files: read back, compared with the template, and its notes returned as played ({ at, note, velocity, sample, pitch }). */
export function checkProject(list, target, what) {
  const t = T[target], errors = [], { head, data: p } = raw(list[0].data), wavs = new Map(list.slice(1).map((f) => [path.basename(f.name), f.data]));
  check(head.join() === t.header.join(), `${what}: header`);
  const outs = [p.tracks.find((x) => x.name === 'Out 1/2')?.program, p.mixer.outputs?.[0]].map((x) => x?.mixable.inserts.effects);
  if (JSON.stringify(outs[0]) !== JSON.stringify(outs[1])) errors.push('the main output has different effects in its two places');
  for (const x of outs) if (x?.length) { limited = x[0].plugin.state; x.length = 0; }
  const strip = (x) => ({ ...x, tracks: [], samples: [], sequences: [], songs: [], clipPlayerData: { ...x.clipPlayerData, trackClipTransportMap: [] } });
  same(strip(p), strip(t.project), 'project', errors);
  for (const [i, s] of p.samples.entries()) {
    if (Object.keys(s).join() !== 'version,name,path,loadImpl,metadata') errors.push(`samples[${i}]`);
    if (!wavs.has(s.path)) errors.push(`sample ${s.path} isn't in the folder`);
  }
  if (wavs.size !== p.samples.length) errors.push(`${wavs.size} WAVs, ${p.samples.length} samples listed`);
  const own = p.tracks.slice(0, p.tracks.length - t.buses.length), names = p.tracks.map((x) => x.name);
  if (new Set(names).size !== names.length) errors.push('track names repeat');
  for (const [i, tr] of own.entries()) {
    same({ ...tr, program: null, samples: [] }, { ...t.track, program: null, samples: [], ...('samples' in t.track ? {} : {}) }, `tracks[${i}]`, errors);
    if (tr.name !== tr.program.name) errors.push(`tracks[${i}]: program name`);
    checkProgram(tr.program, t, tr.program.samples ?? tr.samples, errors, `tracks[${i}].program`);
  }
  // Layers against the WAVs: the region and the loop inside the sample.
  for (const tr of own) for (const ins of tr.program.drum.instruments) {
    const l = ins.layersv[0], w = l.sampleName && wavInfo(wavs.get(l.sampleFile));
    if (w && (l.sliceInfo.End > w.frames || l.sliceInfo.LoopStart >= l.sliceInfo.End)) errors.push(`${l.sampleName}: region ${l.sliceInfo.LoopStart} to ${l.sliceInfo.End} of ${w.frames}`);
  }
  const map = [...names].sort((a, b) => (a < b ? -1 : 1)).join();
  if (p.clipPlayerData.trackClipTransportMap.map((x) => x.key).join() !== map) errors.push('clipPlayerData');
  const seqs = new Map();
  for (const [i, { key, value: q }] of p.sequences.entries()) {
    if (q.loop !== false) errors.push(`sequences[${i}]: loops, so Song mode would never leave it`);
    same({ ...q, trackClipMaps: [] }, { ...t.sequence, trackClipMaps: [] }, `sequences[${i}]`, errors);
    if (key !== i || q.trackClipMaps.length !== 1 || q.trackClipMaps[0].map((x) => x.key).join() !== map) errors.push(`sequences[${i}]: clips`);
    const sig = q.timeSignatureTrack.timeSignatures[0];
    if (q.lengthPulses !== q.lengthBars * sig.beatsPerBar * sig.beatLength) errors.push(`sequences[${i}]: length`);
    for (const c of q.trackClipMaps[0]) {
      same({ ...c.value, eventList: { ...c.value.eventList, events: [] } }, t.clip, `sequences[${i}].${c.key}`, errors);
      let last = 0;
      for (const e of c.value.eventList.events) {
        same(e, t.note, 'note', errors);
        if (e.time < last || e.time >= q.lengthPulses || e.note.length < 1 || e.note.note > 127) errors.push(`sequences[${i}].${c.key}: a note at ${e.time}`);
        last = e.time;
      }
    }
    seqs.set(key, q);
  }
  check(!errors.length, `${what}: ${errors.length} problems: ${[...new Set(errors)].slice(0, 6).join('; ')}`);
  const played = [];
  let t0 = 0;
  for (const x of p.songs[0].items) for (let r = 0; r < x['item.repeats']; r++) {
    const q = seqs.get(x['item.sequenceIndex']);
    for (const c of q.trackClipMaps[0]) for (const { time, note: n } of c.value.eventList.events) {
      const pr = own.find((y) => y.name === c.key).program, key = pr.type === 1;
      const ins = key ? pr.drum.instruments.find((y) => n.note >= y.lowNote && n.note <= y.highNote) : pr.drum.instruments[F.padForNote(n.note)], l = ins.layersv[0];
      if (!l.sampleName) { check(false, `${what}: an empty pad is played`); return played; }
      played.push({ at: t0 + time, sample: l.sampleName, tune: (key ? n.note - (l.rootNote - 1) : 0) + l.coarseTune + l.fineTune / 100, length: n.length, track: c.key, pad: key ? null : F.padForNote(n.note), mute: ins.whichMuteGroup, velocity: Math.round(parseFloat(n.velocity.slice(1)) * 127) });
    }
    t0 += q.lengthPulses;
  }
  return played;
}
export const save = (list, what) => { if (out) for (const f of list) { const at = path.join(out, what, f.name); fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, f.data); } };
const keyOf = (x) => `${x.at}|${x.sample}|${x.tune.toFixed(2)}|${x.velocity}`;

/** Writes a song for both kinds of MPC and compares what the files play with the song. -> what each plays, and its files: { mpc3: { got, list }, sample } */
export async function both(song, what) {
  limited = null;
  const want = [], res = {};
  let t0 = 0;
  for (const o of song.order) for (let r = 0; r < o.repeats; r++) {
    const s = song.sequences[o.sequence];
    for (const [id, ns] of Object.entries(s.notes)) { const p = song.parts.find((x) => x.id === id); for (const n of ns) { const z = p.kind === 'drum' ? p.pads.find((q) => q.pad === F.padForNote(n.note)) : G.zoneFor(p.zones, n.note); want.push({ at: t0 + n.time, sample: z.sample.name, tune: G.semitones(p.kind === 'drum', z, n.note), velocity: n.velocity }); } }
    t0 += (s.bars * s.timeSig[0] * 4 * F.PPQ) / s.timeSig[1];
  }
  const w = want.map(keyOf).sort();
  for (const target of Object.keys(G.TARGETS)) {
    const f = G.forTarget(song, target), list = await F.projectFiles(T[target], f.spec), got = checkProject(list, target, `${what} (${target})`), g = got.map(keyOf).sort();
    if (target === 'mpc3' || !f.notes.length) check(g.join('\n') === w.join('\n'), `${what} (${target}): ${got.length} notes, ${want.length} in the song`);
    else check(got.length === want.length - f.plan.dropped || f.plan.moved > 0, `${what} (${target}): ${got.length} of ${want.length} notes`);
    console.log(`  ${target}: ${f.spec.tracks.length} tracks, ${f.spec.sequences.length} sequences, ${list.length - 1} samples, ${(list.reduce((n, x) => n + x.data.length, 0) / 1048576).toFixed(1)} MB, ${got.length} notes${f.notes.length ? `; ${f.notes.join(' ')}` : ''}`);
    save(list, `${what} (${target})`);
    if (target === 'mpc3') check(!!limited === !!song.limiter, `${what}: limiter`); else check(!limited, `${what}: no limiter on an MPC Sample`);
    limited = null;
    res[target] = { got, list };
  }
  return res;
}

/** Prints the count and ends the test. */
export function finish() {
  console.log(bad ? `${bad} of ${done} checks failed` : `All ${done} checks passed`);
  process.exit(bad ? 1 : 0);
}
