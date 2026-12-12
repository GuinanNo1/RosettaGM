// EP2MIDI previews: play a pad's notes on a sample in the browser, as the EP would play them.
// A key-mode sound is repitched from its root (a multisample: the key range holding the note, at
// that range's root, its sustain loop held while the note lasts); a one-shot or drum sound plays
// out at its own pitch. One preview plays at a time; a second press of its button stops it.
import { readWav } from '../epproject.js?v=20261204c';

let ctx = null, playing = null;
export const audio = () => {
  ctx ??= new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
};

// WAV bytes -> { buf, regions (multisample key ranges or null), rate }.
export async function decodeSample(bytes) {
  let regions = null, rate = 44100;
  try { const w = readWav(bytes); rate = w.rate; if (w.tnge?.['sample.mode'] === 'multi') regions = w.tnge.regions; } catch { /* decodeAudioData decides */ }
  const buf = await audio().decodeAudioData(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  return { buf, regions, rate };
}

// Also used by Maschine2MIDI's song preview (native-instruments/maschine/js/m2mid/preview.js).
export function playNote(s, { note, vel, dur }, when, { pitched, root }, out) {
  const ac = audio();
  const src = ac.createBufferSource();
  src.buffer = s.buf;
  let offset = 0, length = s.buf.duration, rate = 1;
  if (pitched && s.regions?.length) {
    const dist = (r) => (note < r['sample.lokey'] ? r['sample.lokey'] - note : note > r['sample.hikey'] ? note - r['sample.hikey'] : 0);
    const r = s.regions.reduce((a, b) => (dist(b) < dist(a) ? b : a));
    offset = r['sample.start'] / s.rate;
    length = (r['sample.end'] - r['sample.start']) / s.rate;
    rate = 2 ** ((note - r['sound.rootnote']) / 12);
    if (r['sound.loopstart'] >= 0 && r['sound.loopend'] > r['sound.loopstart']) {
      src.loop = true; src.loopStart = r['sound.loopstart'] / s.rate; src.loopEnd = r['sound.loopend'] / s.rate; length = Infinity;
    }
  } else if (pitched) rate = 2 ** ((note - (root ?? 60)) / 12);
  src.playbackRate.value = rate;
  // Pitched notes stop when they end (key mode); hits play out (at most 4 s).
  const end = when + (pitched ? Math.min(dur, length / rate) : Math.min(4, length / rate));
  const g = ac.createGain();
  const level = 0.25 + 0.75 * ((vel ?? 100) / 127);
  g.gain.setValueAtTime(level, when);
  g.gain.setValueAtTime(level, Math.max(when, end - 0.01));
  g.gain.linearRampToValueAtTime(0, end + 0.06);
  src.connect(g).connect(out);
  src.start(when, offset);
  src.stop(end + 0.08);
  return end + 0.08;
}

export function stopPreview() {
  if (!playing) return;
  playing.out.disconnect();
  clearTimeout(playing.timer);
  playing.btn.textContent = '▶';
  playing.btn.classList.remove('on');
  playing = null;
}

// btn: the button pressed; load: async () => decoded sample; phrase: padPhrase(); how: { pitched,
// root }, or { drumNote } to play every note as one hit. Returns false if it stopped instead.
export async function preview(btn, load, phrase, how) {
  const again = playing?.btn === btn;
  stopPreview();
  if (again || !phrase.length) return false;
  const ac = audio();
  const out = ac.createGain();
  out.gain.value = 0.7;
  out.connect(ac.destination);
  playing = { btn, out, timer: null };
  btn.textContent = '■';
  btn.classList.add('on');
  try {
    const s = await load();
    if (playing?.btn !== btn) return true;
    const t0 = ac.currentTime + 0.05;
    let end = t0;
    for (const n of phrase) end = Math.max(end, playNote(s, n, t0 + n.time, how, out));
    playing.timer = setTimeout(() => { if (playing?.btn === btn) stopPreview(); }, (end - ac.currentTime) * 1000 + 50);
  } catch (e) {
    stopPreview();
    throw e;
  }
  return true;
}
