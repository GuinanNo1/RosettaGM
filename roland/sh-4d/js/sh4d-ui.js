// Shared page bits for MIDI2SH4d and SH4d2MIDI: tone picker (group, then name), pattern roll
// drawing and a small WebAudio preview player.
import { toneLabel, toneIndex, sh4dgmState, sh4dgmNames, writeSh4dgm, readTone } from './sh4d-core.js?v=20261224ls';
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
export const STOP_ICON = '<svg viewBox="0 0 12 12" aria-hidden="true"><rect x="2" y="2" width="8" height="8"/></svg>';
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
let toneAudio = null, toneHits = {}, toneEl = null, toneBtn = null;
export async function loadToneAudio(url) {
  try {
    const r = await fetch(url); if (!r.ok) return (toneAudio ??= {});
    const j = await r.json();
    const base = j.base ? new URL(j.base, url) : new URL('.', url);
    // Several manifests merge (audio/tones/ for presets and kits, audio/sh4dgm/ for the SH4dGM user tones).
    toneAudio = { ...toneAudio, ...Object.fromEntries(Object.entries(j.tones ?? {}).map(([k, f]) => [k, new URL(f, base).href])) };
    Object.assign(toneHits, Object.fromEntries(Object.entries(j.hits ?? {}).map(([k, f]) => [k, new URL(f, base).href])));   // "86.64.PC.NOTE": one kit pad
  } catch { toneAudio ??= {}; }
  return toneAudio;
}
// User tones (MSB 87) only have a recording when they hold the SH4dGM bank (t.sh4dgm).
export const hasToneAudio = (t) => !!(t && (t.msb !== 87 || t.sh4dgm) && toneAudio?.[`${t.msb}.${t.lsb}.${t.pc}`]);
// Each press gets a fresh Audio element and the old one is paused and emptied: swapping src on a playing
// element made Chrome play a short burst of noise when a new ▶ was pressed before the last one ended (Ian, 15 Dec).
export function stopToneAudio() { if (toneEl) { toneEl.onended = null; toneEl.pause(); toneEl.removeAttribute('src'); toneEl.load(); toneEl = null; } if (toneBtn) { toneBtn.innerHTML = PLAY_ICON; toneBtn.classList.remove('on'); } toneBtn = null; }
// A ▶ button for tone t (getTone() is read on each press, so the button follows the picker).
export function toneAudioBtn(getTone) {
  return audioBtn(() => { const t = getTone(); return hasToneAudio(t) ? toneAudio[`${t.msb}.${t.lsb}.${t.pc}`] : null; }, 'Hear this tone (recorded on an SH-4d)');
}
// A ▶ for one pad of a preset kit: getHit() returns { pc, note } (kit 0-based, pad note 36-62) or null.
export function hitAudioBtn(getHit) {
  return audioBtn(() => { const h = getHit(); return h ? toneHits[`86.64.${h.pc}.${h.note}`] ?? null : null; }, 'Hear this pad of the kit (recorded on an SH-4d)');
}
// Recording of one pad of a preset kit (kit 0-based), or null.
export const hitUrl = (pc, note) => toneHits[`86.64.${pc}.${note}`] ?? null;
function audioBtn(getUrl, title) {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'playbtn'; b.innerHTML = PLAY_ICON; b.title = title;
  const sync = () => { b.hidden = !getUrl(); };
  b.addEventListener('click', () => {
    const again = toneBtn === b; stopToneAudio(); if (again) return;
    const url = getUrl(); if (!url) return;
    toneEl = new Audio(); toneEl.src = url; const el = toneEl; el.onended = () => { if (toneEl === el) stopToneAudio(); };
    el.play().catch(() => { if (toneEl === el) stopToneAudio(); });
    toneBtn = b; b.classList.add('on'); b.innerHTML = '<svg viewBox="0 0 12 12" aria-hidden="true"><rect x="2" y="2" width="8" height="8"/></svg>';
  });
  sync(); b.sync = sync;
  return b;
}

// Which octave a tone sounds in, relative to the notes it's given (Ian, 20 Dec 2026: the preview played
// Wii Shop an octave away from what the SH-4d played). Presets and SH4dGM v0.1 tones: measured from their
// ▶ recordings (data/sh4d-tone-octaves.json, tools/measure_tone_octaves.py). Other user tones: their own
// Octave setting from the backup. Returns { oct, how: 'measured' | 'setting' | null (unknown, 0) }.
let toneOcts = null;
export async function loadToneOctaves(url) {
  try { const r = await fetch(url); toneOcts = r.ok ? (await r.json()).octaves ?? {} : {}; } catch { toneOcts = {}; }
  return toneOcts;
}
export function toneOctave(t, svd) {
  if (!t || t.msb === 86) return { oct: 0, how: null };
  if (t.msb !== 87 || t.sh4dgm) {
    const o = toneOcts?.[`${t.msb}.${t.lsb}.${t.pc}`];
    return o == null ? { oct: 0, how: null } : { oct: o, how: 'measured' };
  }
  try { const o = readTone(svd, t.lsb * 128 + t.pc).octave; return { oct: o ?? 0, how: o == null ? null : 'setting' }; } catch { return { oct: 0, how: null }; }
}

// SH4dGM user tone bank (128 records, data/sh4dgm-v0.1.bin), fetched once.
let bankP = null;
export const loadSh4dgmBank = () => (bankP ??= fetch(new URL('../data/sh4dgm-v0.1.bin?v=20261215', import.meta.url))
  .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`Couldn't load the SH4dGM tones (${r.status}).`)))).then((b) => new Uint8Array(b)));

// Tone set for the converters (MIDI2SH4d, Circuit2SH4d, Move2SH4d): SH4dGM user tones 001-128 (default) or
// the SH-4d presets of the SH4dGM map. g = { bank, st, use }: st from sh4dgmState; use = SH4dGM user tones.
// Default: SH4dGM unless user tones 001-128 hold the user's own sounds.
export async function sh4dgmSetup(svd) {
  const bank = await loadSh4dgmBank().catch(() => null);
  const st = bank ? sh4dgmState(svd, bank) : 'none';
  return { bank, st, use: ['bank', 'sh4dgm', 'empty'].includes(st) };
}
// Does the saved file need the bank written into user tones 001-128?
export const sh4dgmWrites = (g) => !!(g.use && g.bank && (g.st === 'empty' || g.st === 'own'));
// Tone index with the user tone names the saved file will have.
export function sh4dgmIndex(tones, svd, g) {
  if (sh4dgmWrites(g)) return toneIndex(tones, [...sh4dgmNames(g.bank), ...svd.userNames.slice(128)], true);
  return toneIndex(tones, svd.userNames, g.st === 'bank');
}
// The backup to write patterns into: a copy with the bank in user tones 001-128 when needed.
export function sh4dgmBase(svd, g) {
  if (!sh4dgmWrites(g)) return svd;
  const out = { ...svd, u8: svd.u8.slice(), userNames: [...svd.userNames] };
  writeSh4dgm(out, g.bank);
  return out;
}
export function sh4dgmNote(g) {
  if (g.st === 'none') return g.bank ? "This backup has no user tones: parts start on SH-4d presets." : "Couldn't load the SH4dGM tones: parts start on SH-4d presets.";
  if (!g.use) return g.st === 'own' ? 'Your user tones 001-128 hold your own sounds, so parts start on SH-4d presets. Pick SH4dGM user tones to replace them with SH4dGM v0.1.' : 'Parts start on the SH-4d preset for each General MIDI instrument (the SH4dGM map).';
  return { bank: 'Your backup already holds SH4dGM v0.1 in user tones 001-128.',
    sh4dgm: 'Your backup holds SH4dGM tones (another version, or edited) in user tones 001-128: they are used as they are.',
    empty: 'User tones 001-128 are empty in your backup: the saved file gets SH4dGM v0.1 there.',
    own: '⚠ The saved file replaces your user tones 001-128 with SH4dGM v0.1. Pick SH-4d presets to keep yours.' }[g.st];
}
