// Shared page bits for MIDI2SH4d and SH4d2MIDI: tone picker (group, then name), pattern roll
// drawing and a small WebAudio preview player.
import { toneLabel } from './sh4d-core.js?v=20261213t';
import { SongPreview } from '../../../native-instruments/maschine/js/m2mid/preview.js?v=20261207s';

export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const PART_VARS = ['--s1', '--s2', '--m1', '--m2', '--dr'];
export const partName = (k) => (k === 4 ? 'Rhythm' : `Part ${k + 1}`);
const NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (n) => `${NOTE[n % 12]}${Math.floor(n / 12) - 1}`;

// Loads the tone list and, beside it, the SH4dGM map (sh4d-gm.json) as tones.gm.
export async function loadTones(url) {
  const [r, g] = await Promise.all([fetch(url), fetch(new URL('sh4d-gm.json?v=20261213', url))]);
  if (!r.ok) throw new Error(`Couldn't load the tone list (${r.status}).`);
  const tones = await r.json();
  if (g.ok) tones.gm = await g.json();
  return tones;
}

// Tone picker: <select group> + <select tone>; onChange(tone) when either changes.
export function tonePicker(idx, tone, onChange) {
  const wrap = document.createElement('span');
  wrap.className = 'sh-tone';
  const g = document.createElement('select'), t = document.createElement('select');
  g.setAttribute('aria-label', 'Model (OSC model)'); t.setAttribute('aria-label', 'Sound'); g.title = 'Model'; t.title = 'Sound';
  g.innerHTML = idx.groups.map((n) => `<option>${esc(n)}</option>`).join('');
  const fill = (sel) => {
    const list = idx.inGroup(g.value);
    t.innerHTML = list.map((x, i) => `<option value="${i}"${x === sel ? ' selected' : ''}>${esc(x.name)}${x.cat && x.cat !== 'User' ? ` · ${esc(x.cat)}` : ''}</option>`).join('');
  };
  g.value = tone.group; fill(tone);
  g.addEventListener('change', () => { fill(null); onChange(idx.inGroup(g.value)[+t.value]); });
  t.addEventListener('change', () => onChange(idx.inGroup(g.value)[+t.value]));
  wrap.append(g, t);
  return wrap;
}

// Draw a pattern: parts[k] = [{ step, dur, note }], len steps. Part lanes stacked.
export function drawRoll(canvas, parts, len) {
  const cs = getComputedStyle(document.documentElement);
  const W = canvas.width = Math.max(160, len * 6), lane = 18, H = canvas.height = lane * 5;
  const c = canvas.getContext('2d');
  c.fillStyle = cs.getPropertyValue('--cell-empty'); c.fillRect(0, 0, W, H);
  c.fillStyle = cs.getPropertyValue('--line') || '#888';
  for (let s = 0; s <= len; s += 4) c.fillRect(Math.round(s * W / len), 0, s % 16 ? 0.5 : 1, H);
  parts.forEach((notes, k) => {
    if (!notes.length) return;
    const lo = Math.min(...notes.map((e) => e.note)), hi = Math.max(...notes.map((e) => e.note)), span = Math.max(12, hi - lo + 1);
    c.fillStyle = cs.getPropertyValue(PART_VARS[k]);
    for (const e of notes) {
      const y = k * lane + lane - 2 - ((e.note - lo) / span) * (lane - 4);
      c.fillRect(e.step * W / len, y - 1.5, Math.max(2, e.dur * W / len - 1), 3);
    }
  });
}


// Preview: pats = [{ len, tempo, parts: [[{ step, dur, note, vel }] x5] }]. onPos(patIndex, step).
// play(pats, from, loop): loop = repeat pattern `from` until stopped. pats[i] is read each step,
// so replacing it (an edit) is heard on the next pass.
const WAVES = ['sawtooth', 'square', 'triangle', 'sawtooth'];
export function makePlayer(onPos, onEnd) {
  let ctx = null, timer = null, loopAt = -1;
  const stop = () => { if (timer) clearInterval(timer); timer = null; onEnd?.(); };
  const drum = (t, e) => {
    const g = ctx.createGain(), v = 0.08 + (e.vel / 127) * 0.15;
    if (e.note <= 36 || e.note === 41 || e.note === 43 || e.note === 45 || e.note === 47) {      // kick, toms
      const o = ctx.createOscillator(), f0 = e.note <= 36 ? 140 : 90 + (e.note - 41) * 25;
      o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f0 / 3, t + 0.25);
      g.gain.setValueAtTime(v * 2, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
      o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + 0.3); return;
    }
    const dur = e.note === 46 || e.note >= 49 ? 0.3 : e.note === 42 || e.note === 44 ? 0.05 : 0.15;
    const buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * dur), ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource(), f = ctx.createBiquadFilter();
    src.buffer = buf; f.type = 'highpass'; f.frequency.value = e.note === 38 || e.note === 40 || e.note === 39 ? 1500 : 6000;
    g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(g).connect(ctx.destination); src.start(t);
  };
  const voice = (t, k, e, sd) => {
    if (k === 4) return drum(t, e);
    const o = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    o.type = WAVES[k]; o.frequency.value = 440 * 2 ** ((e.note - 69) / 12);
    f.type = 'lowpass'; f.frequency.value = 900 + e.vel * 20;
    const v = 0.05 + (e.vel / 127) * 0.08, end = t + Math.max(0.05, e.dur * sd);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + 0.008); g.gain.setValueAtTime(v, end - 0.02); g.gain.linearRampToValueAtTime(0, end);
    o.connect(f).connect(g).connect(ctx.destination); o.start(t); o.stop(end + 0.02);
  };
  const play = (pats, from = 0, loop = false) => {
    loopAt = loop ? from : -1;
    if (timer) clearInterval(timer); timer = null;
    if (!pats?.length) return onEnd?.();
    ctx ??= new AudioContext(); ctx.resume();
    let pi = from, s = 0, t = ctx.currentTime + 0.06;
    const tick = () => {
      while (t < ctx.currentTime + 0.12) {
        const p = pats[pi];
        if (!p) { clearInterval(timer); timer = null; setTimeout(() => onEnd?.(), 300); return; }
        const sd = 60 / p.tempo / 4;
        p.parts.forEach((notes, k) => { for (const e of notes) if (e.step === s) voice(t, k, e, sd); });
        const a = pi, b = s;
        setTimeout(() => timer && onPos(a, b), Math.max(0, (t - ctx.currentTime) * 1000));
        t += sd; s++;
        if (s >= p.len) { s = 0; if (!loop) pi++; }
      }
    };
    timer = setInterval(tick, 25); tick();
  };
  return { play, stop, get playing() { return !!timer; }, get looping() { return !!timer && loopAt >= 0 ? loopAt : -1; } };
}

export function download(data, name, type = 'application/octet-stream') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

// General MIDI preview of one part (EP_GM samples, as in Maschine2MIDI): btn toggles it.
// events: [{ tick, dur, note, vel }] at ppq; program 0-127 (EP_GM's index is 1-based), or drums.
export const PLAY_ICON = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 1l9 5-9 5z"/></svg>';
const STOP_ICON = '<svg viewBox="0 0 12 12" aria-hidden="true"><rect x="2" y="2" width="8" height="8"/></svg>';
const gm = new SongPreview();
let gmBtn = null;
export function stopGm() { gm.stop(); if (gmBtn) { gmBtn.innerHTML = PLAY_ICON; gmBtn.classList.remove('on'); } gmBtn = null; }
export async function playGm(btn, { events, ppq, tempo, program, drums = false }) {
  const again = gmBtn === btn;
  stopGm();
  if (again || !events.length) return;
  gmBtn = btn; btn.innerHTML = STOP_ICON; btn.classList.add('on');
  const beats = Math.max(...events.map((e) => e.tick + e.dur)) / ppq + 1;
  const ok = await gm.start({ ppq, beats, tracks: [{ key: 'p', kind: drums ? 'drums' : 'inst', gmProgram: program + 1, events }] },
    { tempo, solo: 'p', onEnd: () => { if (gmBtn === btn) stopGm(); } });
  if (!ok && gmBtn === btn) stopGm();
}

// Tone audio previews (recordings of the SH-4d's own tones, made separately). Manifest at
// roland/sh-4d/audio/tones/index.json: { base?: url prefix, tones: { "MSB.LSB.PC": file } } (PC 0-based,
// kits as 86.64.PC). Until it exists, toneAudioBtn returns an empty, hidden button.
let toneAudio = null, toneEl = null, toneBtn = null;
export async function loadToneAudio(url) {
  try {
    const r = await fetch(url); if (!r.ok) return (toneAudio = {});
    const j = await r.json();
    const base = j.base ? new URL(j.base, url) : new URL('.', url);
    toneAudio = Object.fromEntries(Object.entries(j.tones ?? {}).map(([k, f]) => [k, new URL(f, base).href]));
  } catch { toneAudio = {}; }
  return toneAudio;
}
export const hasToneAudio = (t) => !!(t && toneAudio?.[`${t.msb}.${t.lsb}.${t.pc}`]);
export function stopToneAudio() { toneEl?.pause(); if (toneBtn) { toneBtn.innerHTML = PLAY_ICON; toneBtn.classList.remove('on'); } toneBtn = null; }
// A ▶ button for tone t (getTone() is read on each press, so the button follows the picker).
export function toneAudioBtn(getTone) {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'playbtn'; b.innerHTML = PLAY_ICON; b.title = 'Hear this tone (recorded on an SH-4d)';
  const sync = () => { b.hidden = !hasToneAudio(getTone()); };
  b.addEventListener('click', () => {
    const again = toneBtn === b; stopToneAudio(); if (again) return;
    const t = getTone(); if (!hasToneAudio(t)) return;
    toneEl ??= new Audio(); toneEl.src = toneAudio[`${t.msb}.${t.lsb}.${t.pc}`]; toneEl.onended = () => { if (toneBtn === b) stopToneAudio(); };
    toneEl.play().catch(() => stopToneAudio());
    toneBtn = b; b.classList.add('on'); b.innerHTML = '<svg viewBox="0 0 12 12" aria-hidden="true"><rect x="2" y="2" width="8" height="8"/></svg>';
  });
  sync(); b.sync = sync;
  return b;
}
