// Circuit2Circuit: render Circuit Tracks synth patches to Circuit Rhythm samples, in the page,
// with TracksDECK's engine (js/pw/engine.js PatchSynth) and an OfflineAudioContext.
//
// Each job is one note of one patch: held for `hold` seconds, then left to ring for `tail`
// seconds (its release). The stereo output is mixed to mono (Rhythm samples are mono), cut to
// 1 ms before the sound starts (trimLead), trimmed where it falls below -66 dB (+20 ms, then a 10 ms fade), normalised with one gain per patch
// (to 0.89 peak, so a patch's renders keep their relative levels), and written as 48 kHz 16-bit
// WAV.
//
// The mono mix. The Tracks' chorus adds two delay lines, swept in antiphase, one to each side,
// to a dry signal in both. (L + R) / 2 would halve both chorus voices against the dry, so a
// chorused patch sounds thin (Juno strings, 2 Dec 2026). A patch with its chorus on is rendered
// twice, normally and with Chorus Level 0 (dry), and mixed as L + R - dry: the dry sound plus
// both chorus voices at full strength. Ian's A/B on the Rhythm (Juno AB pack, 2 Dec 2026): this
// "ensemble" mix sounded most like the Tracks, ahead of left only and (L + R) / 2. A patch with
// no chorus is mixed (L + R) / 2: its two sides are the same, except with the phaser, which sweeps
// them against each other, and there it is the plain mono mix.
//
// The post-processing (trimLead, trimTail, patchGain, wavBytes) is plain JavaScript, so node tests can
// use it on any Float32Array.

export const RATE = 48000;
const TRIM_DB = -66;
const TRIM_PAD = 0.02;
const FADE = 0.01;
const PEAK = 0.89;
export const MAX_SAMPLE_SECONDS = 32;    // the Circuit Rhythm's longest sample

// How long to let a patch ring after the note ends: from its amp envelope's release (js/song.js
// ampEnvelope), 2-8 s. Whatever is left after it falls quiet is trimmed off.
export function tailSeconds(env) {
  const r = env?.release ?? 0.4;
  return Math.max(2, Math.min(8, r * 4 + 1));
}

// Patch bytes (js/pw/params.js P): chorus type (1 = chorus, 0 = phaser) and chorus level.
const CHORUS_TYPE = 118, CHORUS_LEVEL = 102;
export const chorusOn = (patch) => patch[CHORUS_TYPE] === 1 && patch[CHORUS_LEVEL] > 0;

async function renderStereo(engine, job, patch) {
  const len = Math.ceil((job.hold + job.tail) * RATE);
  const ctx = new OfflineAudioContext(2, len, RATE);
  const synth = new engine.PatchSynth(ctx, ctx.destination);
  synth.bpm = job.bpm ?? 120;
  synth.setPatch(patch);
  synth.noteOn(job.note, job.vel, 0.01, job.hold);
  await synth.ready;
  const buf = await ctx.startRendering();
  return [buf.getChannelData(0), buf.getChannelData(1)];
}

// One job -> mono Float32Array (untrimmed). job: { patch (340 bytes), note, vel, hold, tail,
// bpm }. engine: the js/pw/engine.js module (passed in, so this file loads in node too).
export async function renderNote(engine, job) {
  const patch = Uint8Array.from(job.patch);
  const [l, r] = await renderStereo(engine, job, patch);
  const m = new Float32Array(l.length);
  if (chorusOn(patch)) {
    const dryPatch = patch.slice();
    dryPatch[CHORUS_LEVEL] = 0;
    const [d] = await renderStereo(engine, job, dryPatch);
    for (let i = 0; i < m.length; i++) m[i] = l[i] + r[i] - d[i];
  } else {
    for (let i = 0; i < m.length; i++) m[i] = (l[i] + r[i]) / 2;
  }
  return m;
}

// Cut the silence before the sound starts. A render starts its note 10 ms in, and the synth's
// onset adds a few ms more (about 17 ms in all). The Rhythm repitches a sample with its speed,
// so that silence stretches with the pitch: a note two octaves below the render starts about
// 50 ms late, so a fast line drifts in and out of time. Tracks2EP 0.7 made the same cut
// (teenage-engineering/ep/js/sources/tracks.js trimLead), which fixed the drift on Ian's EP-40 (4 Dec 2026).
// The sample starts 1 ms before the first sample above -60 dB.
const LEAD_DB = -60;
const LEAD_PAD = 0.001;
export function trimLead(x) {
  const thr = 10 ** (LEAD_DB / 20);
  let i = 0;
  while (i < x.length && Math.abs(x[i]) < thr) i++;
  if (i >= x.length) return x;    // silent: left to trimTail
  const cut = Math.max(0, i - Math.round(LEAD_PAD * RATE));
  return cut > 0 ? x.slice(cut) : x;
}

// Cut the silence after the sound: the last sample above -66 dB, plus 20 ms, then a 10 ms fade.
export function trimTail(x, maxSeconds = MAX_SAMPLE_SECONDS) {
  const thr = 10 ** (TRIM_DB / 20);
  let last = -1;
  for (let i = x.length - 1; i >= 0; i--) if (Math.abs(x[i]) > thr) { last = i; break; }
  let end = last < 0 ? Math.min(x.length, Math.round(0.05 * RATE)) : Math.min(x.length, last + Math.round(TRIM_PAD * RATE));
  end = Math.min(end, Math.round(maxSeconds * RATE));
  const y = x.slice(0, Math.max(1, end));
  const fl = Math.min(Math.round(FADE * RATE), y.length);
  for (let i = 0; i < fl; i++) y[y.length - fl + i] *= 1 - (i + 1) / fl;
  return y;
}

// One gain for all of a patch's renders: the loudest peaks at 0.89.
export function patchGain(arrays) {
  let peak = 0;
  for (const a of arrays) for (let i = 0; i < a.length; i++) peak = Math.max(peak, Math.abs(a[i]));
  return peak > 0 ? PEAK / peak : 1;
}

// Mono Float32Array -> 48 kHz 16-bit WAV bytes.
export function wavBytes(x, gain = 1) {
  const n = x.length;
  const out = new Uint8Array(44 + n * 2);
  const v = new DataView(out.buffer);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) out[o + i] = s.charCodeAt(i); };
  str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVE');
  str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, RATE, true); v.setUint32(28, RATE * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, x[i] * gain)) * 32767), true);
  return out;
}

// The same render asked for again (e.g. after a change elsewhere in the song) is not redone.
export const jobKey = (j) => `${j.group}|${j.note}|${j.vel}|${j.hold.toFixed(3)}|${j.tail}|${j.bpm}|${Array.from(j.patch).join(',')}`;

// Render a set of jobs: Map(id -> WAV bytes). jobs: [{ id, group, patch, note, vel, hold,
// tail, bpm, scale? }]; renders with the same `group` (patch) share one normalising gain.
// render: async (job) -> Float32Array (default: renderNote with the engine).
// cache: Map(jobKey -> trimmed Float32Array), kept by the caller between conversions.
// onProgress(done, total).
export async function renderJobs(jobs, { engine, render = null, cache = new Map(), onProgress = null } = {}) {
  const run = render ?? ((j) => renderNote(engine, j));
  const raw = new Map();
  let done = 0;
  for (const j of jobs) {
    const k = jobKey(j);
    if (!cache.has(k)) cache.set(k, trimTail(trimLead(await run(j))));
    raw.set(j.id, cache.get(k));
    onProgress?.(++done, jobs.length);
  }
  // A job's `scale` (C2C 0.9, from its steps' velocities) makes its render that much louder
  // against the patch's others before the patch's gain is set.
  const scaleOf = new Map(jobs.map((j) => [j.id, j.scale ?? 1]));
  const out = new Map();
  for (const g of new Set(jobs.map((j) => j.group))) {
    const ids = jobs.filter((j) => j.group === g).map((j) => j.id);
    let peak = 0;
    for (const id of ids) { const x = raw.get(id), sc = scaleOf.get(id); for (let i = 0; i < x.length; i++) peak = Math.max(peak, Math.abs(x[i]) * sc); }
    const gain = peak > 0 ? PEAK / peak : 1;
    for (const id of ids) out.set(id, wavBytes(raw.get(id), gain * scaleOf.get(id)));
  }
  return out;
}
