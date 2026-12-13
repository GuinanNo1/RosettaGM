// Drum samples that play a melody (13 Dec 2026, Ian: I Feel Love's clavinet on a Circuit drum track).
// A drum track or Move kit can play a tuned line by switching between samples cut at different pitches
// (Clav1..Clav4). The SH-4d's rhythm part can't play those, so they go to a synth part instead.
// Here: the pitch of a short sample (YIN on the decaying part after the attack) and the rule that picks
// a kit's melodic samples. Nothing is copied from other projects.

const DRUMISH = /cong|kick|\bbd\b|snare|\bsd\b|\bsn\b|hat|\bhh\b|\boh\b|\bch\b|clap|\bcp\b|rim|stick|tom|cym|crash|ride|splash|china|perc|conga|bongo|shak|maraca|tamb|cowbell|clave|block|guiro|cabasa|agogo|timbale|triangle|noise|fx|riser|sweep|crush|zap|909|808|707|606|loop|break/i;

// WAV bytes -> { rate, frames, data: Float32Array (mono) } or null (AIFF and odd formats give null).
export function decodeWav(b) {
  if (!b || b.length < 44) return null;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const tag = (o) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return null;
  let o = 12, fmt = null;
  while (o + 8 <= b.length) {
    const id = tag(o), size = dv.getUint32(o + 4, true);
    if (id === 'fmt ') fmt = { format: dv.getUint16(o + 8, true), ch: dv.getUint16(o + 10, true), rate: dv.getUint32(o + 12, true), align: dv.getUint16(o + 20, true), bits: dv.getUint16(o + 22, true), sub: size >= 26 ? dv.getUint16(o + 32, true) : 0 };
    if (id === 'data' && fmt) {
      const bytes = (fmt.bits + 7) >> 3, frames = Math.floor(Math.min(size, b.length - o - 8) / fmt.align);
      const float = fmt.format === 3 || (fmt.format === 0xfffe && fmt.sub === 3);
      const data = new Float32Array(frames);
      const p0 = o + 8;
      for (let i = 0; i < frames; i++) {
        let sum = 0;
        for (let c = 0; c < fmt.ch; c++) {
          const q = p0 + i * fmt.align + c * bytes;
          sum += bytes === 2 ? dv.getInt16(q, true) / 32768
            : bytes === 3 ? ((b[q] | (b[q + 1] << 8) | (b[q + 2] << 16)) << 8 >> 8) / 8388608
              : bytes === 4 ? (float ? dv.getFloat32(q, true) : dv.getInt32(q, true) / 2147483648)
                : (b[q] - 128) / 128;
        }
        data[i] = sum / fmt.ch;
      }
      return { rate: fmt.rate, frames, data };
    }
    o += 8 + size + (size & 1);
  }
  return null;
}

// YIN on one window: { f, d } (Hz, aperiodicity 0 = perfectly periodic) or null.
function yin(x, start, n, rate) {
  const lo = Math.floor(rate / 1500), hi = Math.min(Math.floor(rate / 40), n >> 1);
  if (start + n + hi > x.length || hi <= lo) return null;
  const d = new Float32Array(hi + 1);
  for (let t = 1; t <= hi; t++) { let s = 0; for (let i = 0; i < n; i++) { const v = x[start + i] - x[start + i + t]; s += v * v; } d[t] = s; }
  let run = 0; const c = new Float32Array(hi + 1); c[0] = 1;
  for (let t = 1; t <= hi; t++) { run += d[t]; c[t] = run ? d[t] * t / run : 1; }
  let tau = -1;
  for (let t = lo; t <= hi; t++) if (c[t] < 0.15) { while (t + 1 <= hi && c[t + 1] < c[t]) t++; tau = t; break; }
  if (tau < 0) { tau = lo; for (let t = lo; t <= hi; t++) if (c[t] < c[tau]) tau = t; }
  const a = c[tau - 1] ?? c[tau], b = c[tau], e = c[tau + 1] ?? c[tau];
  const shift = a + e - 2 * b ? (a - e) / (2 * (a + e - 2 * b)) : 0;
  return { f: rate / (tau + shift), d: b };
}

// A sample's pitch: { note (MIDI, rounded), seconds } when two windows after the attack agree
// (a clear, steady pitch), else { note: null, seconds }.
export function samplePitch(bytes) {
  const w = decodeWav(bytes);
  if (!w || w.frames < 2048) return w ? { note: null, seconds: w.frames / w.rate } : null;
  let x = w.data, rate = w.rate;
  if (rate > 30000) { const h = new Float32Array(x.length >> 1); for (let i = 0; i < h.length; i++) h[i] = (x[2 * i] + x[2 * i + 1]) / 2; x = h; rate /= 2; }
  let peak = 0; for (let i = 0; i < Math.min(x.length, rate); i++) if (Math.abs(x[i]) > Math.abs(x[peak])) peak = i;
  const n = Math.round(rate * 0.04), seconds = w.frames / w.rate;
  const a = yin(x, peak + Math.round(rate * 0.02), n, rate), b = yin(x, peak + Math.round(rate * 0.09), n, rate);
  if (!a || !b || a.d > 0.2 || b.d > 0.2) return { note: null, seconds };
  const m = (f) => 69 + 12 * Math.log2(f / 440);
  if (Math.abs(m(a.f) - m(b.f)) > 0.6) return { note: null, seconds };
  return { note: Math.round(m(b.f)), seconds };
}

// Which of a kit's samples play a melody: items [{ key, name, pitch: samplePitch() }] -> Map key -> MIDI note.
// Melodic = not named like a drum, a steady pitch, at most 2 s long, and at least two such samples at
// different pitches in the same kit (one tuned sample alone stays a drum hit).
export function melodicSamples(items) {
  const cand = items.filter((it) => it.pitch?.note != null && it.pitch.seconds <= 2 && !DRUMISH.test(it.name || ''));
  if (new Set(cand.map((it) => it.pitch.note)).size < 2) return new Map();
  return new Map(cand.map((it) => [it.key, it.pitch.note]));
}

// Brightness of a sample: zero crossings per second over its loud part (hats and cymbals: several
// thousand; kicks and toms: a few hundred). { zcr, seconds } or null.
export function sampleBrightness(bytes) {
  const w = decodeWav(bytes);
  if (!w || w.frames < 256) return null;
  const x = w.data; let peak = 0;
  for (let i = 0; i < x.length; i++) peak = Math.max(peak, Math.abs(x[i]));
  const gate = peak * 0.05; let z = 0, n = 0;
  for (let i = 1; i < x.length; i++) if (Math.abs(x[i]) > gate || Math.abs(x[i - 1]) > gate) { n++; if ((x[i] >= 0) !== (x[i - 1] >= 0)) z++; }
  return { zcr: n ? z / n * w.rate : 0, seconds: w.frames / w.rate };
}

// A kit instrument (GM drum note 36-62) for an unnamed, unpitched drum sample, by its brightness:
// bright (hats, shakers) -> hats and cymbals, middle -> snare, clap, rim, tambourine, dark -> kick and toms.
// null when the brightness is unknown or every note of that kind is taken.
const BRIGHT = [[8000, [42, 44, 54, 46, 51, 59, 53, 57, 49]], [1500, [38, 40, 39, 37, 54, 56, 52, 55]], [0, [36, 41, 43, 45, 47, 48, 50, 61, 60]]];
export function brightNote(bright, taken) {
  if (!bright) return null;
  const pool = BRIGHT.find(([min]) => bright.zcr >= min)[1];
  const n = pool.find((x) => !taken.has(x));
  return n ?? null;
}

// Put a source (a drum track's tune) on a free synth part 1-4. With none free, it takes the part with
// the fewest notes if that part has fewer notes than the tune (its sources are left out, warned).
export function freePart(sources, assign, s, warn) {
  const by = [0, 1, 2, 3].map((k) => sources.filter((x) => assign[x.id] === k));
  const free = by.findIndex((l) => !l.length);
  if (free >= 0) { assign[s.id] = free; return; }
  const count = by.map((l) => l.reduce((a, x) => a + x.notes.length, 0));
  const k = count.indexOf(Math.min(...count));
  if (count[k] >= s.notes.length) { warn?.push(`No synth part is free for ${s.name}: pick one for it in step 3.`); return; }
  for (const x of by[k]) delete assign[x.id];
  assign[s.id] = k;
  warn?.push(`${s.name} takes part ${k + 1}, so ${by[k].map((x) => x.name).join(', ')} (${count[k]} note${count[k] === 1 ? '' : 's'}) ${by[k].length > 1 ? 'are' : 'is'} left out: change it in step 3.`);
}
