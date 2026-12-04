// EP_GM pack page: lists the EP_GM instruments and drum kits from their manifests, previews them
// (an instrument's key ranges and sustain loops, as the EP plays them), downloads single files or
// the whole set, and builds a starter EP project (.ppak) with chosen EP_GM sounds on the pads.
import { writeZip } from '../../circuitgm/js/vendor/zip.js';
import { readWav } from './epproject.js?v=20261204t';
import { songToEP } from './epwriter.js?v=20261204t';
import { templateFromData } from './rhythm2ep.js?v=20261204t';
import { getModel } from './epmodels.js?v=20261204t';

export const VERSION = '0.1';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const PLAY_ICON = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 1l9 5-9 5z"/></svg>';
const STOP_ICON = '<svg viewBox="0 0 12 12" aria-hidden="true"><rect x="2" y="2" width="8" height="8"/></svg>';
const FAMILIES = ['Piano', 'Chromatic Percussion', 'Organ', 'Guitar', 'Bass', 'Strings', 'Ensemble', 'Brass',
  'Reed', 'Pipe', 'Synth Lead', 'Synth Pad', 'Synth Effects', 'Ethnic', 'Percussive', 'Sound Effects'];
const GROUPS = ['A', 'B', 'C', 'D'];
const PADS = 12;
// A kit's 12 pads, as slots of its 16 sounds: kick, snare, both rim/claps, both closed hats, both
// open hats (Ride on most kits), both toms, cymbal and percussion.
const KIT_PADS = [0, 1, 2, 10, 3, 11, 4, 12, 5, 13, 6, 7];
export const STARTERS = {
  band: { label: 'Band and synths, two kits', groups: [
    { kind: 'inst', programs: [1, 5, 17, 25, 28, 34, 49, 62, 66, 74, 90, 82] },
    { kind: 'inst', programs: [39, 40, 81, 82, 85, 87, 89, 91, 95, 51, 63, 55] },
    { kind: 'kit', kit: 0 }, { kind: 'kit', kit: 4 }] },
  orchestra: { label: 'Orchestra', groups: [
    { kind: 'inst', programs: [41, 42, 43, 44, 49, 50, 46, 47, 45, 53, 54, 56] },
    { kind: 'inst', programs: [57, 58, 59, 61, 60, 69, 70, 71, 72, 74, 73, 48] },
    { kind: 'inst', programs: [1, 7, 9, 10, 12, 13, 14, 15, 20, 47, 109, 113] },
    { kind: 'kit', kit: 7 }] },
  empty: { label: 'Empty: add your own', groups: GROUPS.map(() => ({ kind: 'inst', programs: [] })) },
};

const state = { gm: null, drums: null, groups: null, current: 0, template: null };
const files = new Map();      // file -> Promise<Uint8Array>
const load = (file) => {
  if (!files.has(file)) files.set(file, fetch(`EP_GM/${encodeURI(file)}`).then((r) => { if (!r.ok) throw new Error(`${file} could not be loaded.`); return r.arrayBuffer(); }).then((b) => new Uint8Array(b)));
  return files.get(file);
};
const instOf = (p) => state.gm.instruments.find((i) => i.program === p);
const num = (p) => String(p).padStart(3, '0');

// ---------- Lists ----------
function renderLists() {
  const fams = FAMILIES.map((f, k) => {
    const items = state.gm.instruments.filter((i) => Math.floor((i.program - 1) / 8) === k).map((i) => {
      const tag = i.looped ? `${i.regions} range${i.regions > 1 ? 's' : ''}, looped` : `${i.regions} range${i.regions > 1 ? 's' : ''}`;
      return `<li><button type="button" class="playbtn" data-play="${i.program}" aria-label="Play ${esc(i.name)}">${PLAY_ICON}</button>`
        + `<span class="n">${num(i.program)}</span>${esc(i.name)} <span class="tag">${tag}</span>`
        + `<span class="acts"><button type="button" class="add" data-add="${i.program}" title="Add to the starter project's current group" aria-label="Add ${esc(i.name)} to the starter project">+</button>`
        + `<a href="EP_GM/${encodeURI(i.file)}" download title="Download this WAV" aria-label="Download ${esc(i.name)}">↓</a></span></li>`;
    }).join('');
    return `<section class="fam"><h3>${num(k * 8 + 1)}–${num(k * 8 + 8)} ${f}</h3><ul>${items}</ul></section>`;
  }).join('');
  $('#instruments').innerHTML = fams;
  $('#kits').innerHTML = state.drums.kits.map((kit, k) => `<section class="fam"><h3>${esc(kit.name)} kit <span class="tag">GS kit ${kit.gs_program + 1}</span></h3><ul>`
    + kit.sounds.map((s, i) => `<li><button type="button" class="playbtn" data-drum="${k}:${i}" aria-label="Play ${esc(kit.name)} ${esc(s.hit)}">${PLAY_ICON}</button>`
      + `<span class="n">${String(i + 1).padStart(2, '0')}</span>${esc(s.hit)} <span class="tag">${esc(s.role.toLowerCase())}</span>`
      + `<span class="acts"><a href="EP_GM/${encodeURI(s.file)}" download aria-label="Download ${esc(kit.name)} ${esc(s.hit)}">↓</a></span></li>`).join('')
    + '</ul></section>').join('');
  const looped = state.gm.instruments.filter((i) => i.looped).length;
  $('#count-looped').textContent = looped;
}

// ---------- Preview ----------
let ctx = null, playing = null;
const decoded = new Map();
function audio() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}
function decode(file) {
  if (!decoded.has(file)) {
    decoded.set(file, load(file).then(async (bytes) => {
      let regions = null, rate = 44100;
      try { const w = readWav(bytes); rate = w.rate; if (w.tnge?.['sample.mode'] === 'multi') regions = w.tnge.regions; } catch { /* decodeAudioData decides */ }
      const buf = await audio().decodeAudioData(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
      return { buf, regions, rate };
    }));
  }
  return decoded.get(file);
}
// Plays a note as the EP does: the region whose key range holds it (or the nearest), at the
// note's pitch from the region's root, its sustain loop held until the note ends.
function playNote(s, note, when, dur, out) {
  const ac = audio();
  const src = ac.createBufferSource();
  src.buffer = s.buf;
  let offset = 0, length = s.buf.duration, rate = 1;
  if (s.regions?.length) {
    const dist = (r) => (note < r['sample.lokey'] ? r['sample.lokey'] - note : note > r['sample.hikey'] ? note - r['sample.hikey'] : 0);
    const r = s.regions.reduce((a, b) => (dist(b) < dist(a) ? b : a));
    offset = r['sample.start'] / s.rate;
    length = (r['sample.end'] - r['sample.start']) / s.rate;
    rate = 2 ** ((note - r['sound.rootnote']) / 12);
    if (r['sound.loopstart'] >= 0 && r['sound.loopend'] > r['sound.loopstart']) {
      src.loop = true; src.loopStart = r['sound.loopstart'] / s.rate; src.loopEnd = r['sound.loopend'] / s.rate; length = Infinity;
    }
  }
  src.playbackRate.value = rate;
  const g = ac.createGain();
  const end = when + Math.min(dur ?? length / rate, length / rate);
  g.gain.setValueAtTime(1, when);
  g.gain.setValueAtTime(1, Math.max(when, end - 0.02));
  g.gain.linearRampToValueAtTime(0, end + 0.15);
  src.connect(g).connect(out);
  src.start(when, offset);
  src.stop(end + 0.2);
  return end + 0.2;
}
function stop() {
  if (!playing) return;
  playing.out.disconnect();
  clearTimeout(playing.timer);
  playing.btn.classList.remove('on');
  playing.btn.innerHTML = PLAY_ICON;
  playing = null;
}
async function preview(btn, file, notes) {
  const again = playing?.btn === btn;
  stop();
  if (again) return;
  const ac = audio();
  const out = ac.createGain();
  out.gain.value = 0.8;
  out.connect(ac.destination);
  playing = { btn, out, timer: null };
  btn.classList.add('on');
  btn.innerHTML = STOP_ICON;
  try {
    const s = await decode(file);
    if (playing?.btn !== btn) return;
    let t = ac.currentTime + 0.05, end = t;
    for (const [note, dur] of notes) { end = playNote(s, note, t, dur, out); t += dur ?? 0; }
    playing.timer = setTimeout(() => { if (playing?.btn === btn) stop(); }, (Math.max(end, t) - ac.currentTime) * 1000);
  } catch (e) {
    stop();
    $('#list-status').textContent = e.message;
  }
}
// An instrument's phrase: C3, C4 and C5 held long enough to hear the loops, then a C major
// arpeggio across three octaves, so the key ranges can be heard joining up.
const PHRASE = [[48, 0.9], [60, 0.9], [72, 0.9], ...[48, 52, 55, 60, 64, 67, 72, 76, 79, 84].map((n) => [n, 0.16]), [84, 0.8]];
// ---------- Download all ----------
async function downloadAll() {
  const btn = $('#zip');
  btn.disabled = true;
  const status = $('#zip-status');
  try {
    const list = [...state.gm.instruments.map((i) => i.file), ...state.drums.kits.flatMap((k) => k.sounds.map((s) => s.file)), 'LICENSE-GeneralUser-GS.txt'];
    const entries = [];
    let done = 0;
    for (let i = 0; i < list.length; i += 8) {
      const part = await Promise.all(list.slice(i, i + 8).map((f) => load(f).then((data) => ({ name: `EP_GM/${f}`, data }))));
      entries.push(...part);
      done += part.length;
      status.textContent = `Fetching ${done} of ${list.length} files…`;
    }
    const blob = writeZip(entries);
    save(blob, `EP_GM-v${state.gm.version}.zip`);
    status.textContent = `EP_GM-v${state.gm.version}.zip, ${(blob.size / 1e6).toFixed(0)} MB.`;
    // The zip's files stay in memory otherwise; previews fetch again if needed.
    for (const f of list) if (!decoded.has(f)) files.delete(f);
  } catch (e) {
    status.textContent = `The download failed: ${e.message}`;
  } finally {
    btn.disabled = false;
  }
}
function save(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

// ---------- Starter project ----------
function useStarter(key) {
  state.groups = STARTERS[key].groups.map((g) => ({ ...g, programs: [...(g.programs ?? [])] }));
  state.current = state.groups.findIndex((g) => g.kind === 'inst' && g.programs.length < PADS);
  if (state.current < 0) state.current = 0;
  renderBuilder();
}
function addToGroup(program) {
  let g = state.groups[state.current];
  if (g.kind !== 'inst' || g.programs.length >= PADS) {
    const free = state.groups.findIndex((x) => x.kind === 'inst' && x.programs.length < PADS);
    if (free < 0) { $('#build-status').textContent = 'Every instrument group is full (12 pads each). Remove a sound or switch a kit group to instruments.'; return; }
    state.current = free;
    g = state.groups[free];
  }
  g.programs.push(program);
  renderBuilder();
  $('#build-status').textContent = `${instOf(program).name} added to group ${GROUPS[state.current]}.`;
}
function renderBuilder() {
  const kits = state.drums.kits;
  $('#groups').innerHTML = state.groups.map((g, gi) => {
    const kind = `<select data-kind="${gi}" aria-label="Group ${GROUPS[gi]} holds"><option value="inst"${g.kind === 'inst' ? ' selected' : ''}>Instruments</option>`
      + kits.map((k, i) => `<option value="kit:${i}"${g.kind === 'kit' && g.kit === i ? ' selected' : ''}>${esc(k.name)} kit</option>`).join('') + '</select>';
    const pads = g.kind === 'kit'
      ? KIT_PADS.map((s) => `<li>${esc(kits[g.kit].sounds[s].hit)}</li>`).join('')
      : g.programs.map((p, i) => `<li><span class="n">${num(p)}</span>${esc(instOf(p).name)}<button type="button" class="rm" data-remove="${gi}:${i}" aria-label="Remove ${esc(instOf(p).name)}">×</button></li>`).join('')
        + (g.programs.length < PADS ? `<li class="free">${PADS - g.programs.length} pad${PADS - g.programs.length > 1 ? 's' : ''} free</li>` : '');
    const cur = g.kind === 'inst' ? `<label class="cur"><input type="radio" name="current" value="${gi}"${state.current === gi ? ' checked' : ''}> add here</label>` : '';
    return `<section class="grp" style="--c: var(--g${GROUPS[gi]})"><h3><span class="r2e-gtag">${GROUPS[gi]}</span> ${kind} ${cur}</h3><ol>${pads}</ol></section>`;
  }).join('');
  const n = state.groups.reduce((s, g) => s + (g.kind === 'kit' ? KIT_PADS.length : g.programs.length), 0);
  const mb = state.groups.reduce((s, g) => s + (g.kind === 'kit' ? KIT_PADS.reduce((t, k) => t + kits[g.kit].sounds[k].seconds * 48000 * 2, 0) : g.programs.reduce((t, p) => t + instOf(p).seconds * 44100 * 2, 0)), 0) / 1e6;
  $('#build-sum').textContent = `${n} pads, about ${mb.toFixed(1)} MB of samples.`;
  $('#build').disabled = !n;
}
// The starter project as the EP writer's song: one track per instrument pad (key mode) and one
// per kit; a 16-bar scene in which each group plays its pads in turn, a beat each (A in bars
// 1-4, B in 5-8 and so on), so every pad has a note to start from.
export function starterSong(groups, gm, drums, loadFile) {
  const PPQ = 96, BAR = PPQ * 4;
  const tracks = [], sounds = [], hits = [], groupOf = [];
  groups.forEach((g, gi) => {
    let beat = 0;
    if (g.kind === 'kit') {
      const kit = drums.kits[g.kit];
      const t = tracks.length;
      tracks.push({ name: `${kit.name} kit`, level: 100, pan: 64, reverb: 0, delay: 0, length: 127, mono: false, kind: 'drum' });
      groupOf.push(gi);
      for (const s of KIT_PADS) {
        const snd = kit.sounds[s];
        sounds.push({ name: `${kit.name} ${snd.hit}`, load: () => loadFile(snd.file) });
        hits.push({ track: t, sound: sounds.length - 1, tick: gi * 4 * BAR + beat++ * PPQ, note: null, vel: 100 });
      }
      return;
    }
    for (const p of g.programs.slice(0, PADS)) {
      const inst = gm.instruments.find((i) => i.program === p);
      const t = tracks.length;
      tracks.push({ name: inst.name, level: 100, pan: 64, reverb: 0, delay: 0, length: 127, mono: false, kind: 'midi' });
      groupOf.push(gi);
      sounds.push({ name: `EP_GM ${num(p)} ${inst.name}`, gm: p, load: () => loadFile(inst.file) });
      hits.push({ track: t, sound: sounds.length - 1, tick: gi * 4 * BAR + beat++ * PPQ, note: 60, vel: 100, dur: PPQ * 0.9 });
    }
  });
  return { song: { name: 'EP_GM starter', tempo: 120, ppq: PPQ, tracks, sounds, hits, sections: [{ id: 0, label: 'Scene 1', tick: 0, length: 16 * BAR }], fxOff: true }, groups: groupOf };
}
async function build() {
  const status = $('#build-status');
  if (!state.template) { status.textContent = 'The EP project template is still loading; try again in a moment.'; return; }
  const btn = $('#build');
  btn.disabled = true;
  status.textContent = 'Building…';
  try {
    const model = $('#model').value;
    const { song, groups } = starterSong(state.groups, state.gm, state.drums, load);
    const { blob, report } = await songToEP(song, state.template, { model, groups, fx: 'none' });
    save(blob, `EP_GM starter ${getModel(model).short}.ppak`);
    status.textContent = `EP_GM starter ${getModel(model).short}.ppak: ${report.pads.length} pads, ${(report.sampleBytes / 1e6).toFixed(1)} MB of samples.`
      + (report.warnings.length ? ` ${report.warnings.join(' ')}` : '');
  } catch (e) {
    status.textContent = `The build failed: ${e.message}`;
  } finally {
    btn.disabled = false;
  }
}
function modelNote() {
  const m = getModel($('#model').value);
  $('#model-note').hidden = m.tested;
  $('#model-name').textContent = m.short;
  $('#model-memory').textContent = `${m.note}${m.multi ? '' : ' It has no multisamples, so each instrument plays one key range, its loop written out.'}`;
}

// ---------- Start ----------
async function start() {
  try {
    const [gm, drums, tpl] = await Promise.all(['../data/epgm-manifest.json?v=20261204t', '../data/epgm-drums.json?v=20261204t', '../data/ep40-template.json']
      .map((u) => fetch(u).then((r) => { if (!r.ok) throw new Error(`${u} could not be loaded.`); return r.json(); })));
    state.gm = gm;
    state.drums = drums;
    state.template = templateFromData(tpl);
    renderLists();
    $('#starter').innerHTML = Object.entries(STARTERS).map(([k, s]) => `<option value="${k}">${esc(s.label)}</option>`).join('');
    useStarter('band');
    $('#list-status').textContent = '';
  } catch (e) {
    $('#list-status').textContent = `The EP_GM lists could not be loaded (${e.message}); reload the page.`;
  }
}
if (typeof document !== 'undefined' && $('#instruments')) {
  document.addEventListener('click', (ev) => {
    const p = ev.target.closest('[data-play]');
    if (p) { preview(p, instOf(Number(p.dataset.play)).file, PHRASE); return; }
    const d = ev.target.closest('[data-drum]');
    if (d) { const [k, i] = d.dataset.drum.split(':').map(Number); preview(d, state.drums.kits[k].sounds[i].file, [[60, null]]); return; }
    const a = ev.target.closest('[data-add]');
    if (a) { addToGroup(Number(a.dataset.add)); return; }
    const r = ev.target.closest('[data-remove]');
    if (r) { const [g, i] = r.dataset.remove.split(':').map(Number); state.groups[g].programs.splice(i, 1); renderBuilder(); }
  });
  $('#groups').addEventListener('change', (ev) => {
    const k = ev.target.closest('[data-kind]');
    if (k) {
      const g = Number(k.dataset.kind);
      state.groups[g] = k.value === 'inst' ? { kind: 'inst', programs: [] } : { kind: 'kit', kit: Number(k.value.split(':')[1]) };
      if (k.value === 'inst') state.current = g;
      renderBuilder();
      return;
    }
    if (ev.target.name === 'current') state.current = Number(ev.target.value);
  });
  $('#zip').addEventListener('click', downloadAll);
  $('#build').addEventListener('click', build);
  $('#starter').addEventListener('change', (ev) => useStarter(ev.target.value));
  $('#model').addEventListener('change', modelNote);
  start();
}
