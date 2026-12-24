// Circuit2Circuit page: load a Circuit Tracks pack, pick a project, check the parts, render the
// synth patches, hear the result, build a Circuit Rhythm pack. Laid out as MIDI2Rhythm's page
// (js/m2r/app.js) with its "keep the project's layout" route. The conversion itself is in
// js/c2c/plan.js; renders in js/c2c/render.js. A Circuit Rhythm pack goes to the Rhythm -> Tracks
// direction, whose page logic is js/c2c/r2tapp.js.
import { setupMode } from '../mode.js?v=20261203r2t';
import { Player } from '../player.js?v=20261203drum';
import { loadPack, PRODUCTS } from '../pack.js';
import { openPack, fetchBuf, shortName, wavSeconds, SAMPLE_LIMIT } from '../m2r/build.js?v=20261202micro';
import { renderLayout, layoutSamples } from '../m2r/layout.js?v=20261203tune';
import { sceneOrder, defaultOrderKind, PPQ, guessProgram } from '../song.js';
import { planTracksToRhythm, convertTracksToRhythm, buildTracksToRhythm, projectChoices } from './plan.js?v=20261219vel';
import { renderJobs } from './render.js?v=20261219vel';
import { COVERAGE, noteName } from './coverage.js?v=20261219vel';
import * as r2t from './r2tapp.js?v=20261218cell';

// Shown next to "For testing" (from the code actually running). Bump it, with a line in
// help.html's version list, on every change.
export const VERSION = '0.9.1';
export const VERSION_DATE = '19 Dec 2026';

const $ = (s) => document.querySelector(s);
const NAME_MAX = 16;
const PLAY_ICON = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 1l9 5-9 5z"/></svg>';
const STOP_ICON = '<svg viewBox="0 0 12 12" aria-hidden="true"><rect x="2" y="2" width="8" height="8"/></svg>';
const STEPS = ['#step-parts', '#step-renders', '#step-arrange', '#step-build'];

const state = {
  base: null,                // { inst, drums, template, kit, instNames }
  engine: null,              // js/pw/engine.js, loaded on first render
  src: null, srcName: '', slot: 0,
  parts: new Map(),          // source id -> { on, voices }
  mono: new Set(),           // source ids played as a mono line
  mutes: new Set(),          // Rhythm tracks left silent
  cellMutes: new Set(),      // "<scene>|<Rhythm track>": scene mute bits flipped on the grid
  prep: null,                // planTracksToRhythm result (shown at once)
  res: null,                 // convertTracksToRhythm result (after rendering)
  run: 0,                    // conversion counter, so a slower old one is ignored
  cache: new Map(),          // renders already made (render.js jobKey -> samples)
  solo: -1, playingPart: null, playingRender: null,
  sampleBytes: new Map(), sampleKey: '',
  gm: [null, null],          // RhythmInstGM slot per synth instead of renders (Advanced), or null
  gmBytes: new Map(),        // their WAV bytes (slot -> bytes), for the sample budget
  packTouched: false,
};
const player = new Player();
const mode = setupMode('c2c');

init();

async function init() {
  const v = $('#version');
  if (v) { v.textContent = `v${VERSION}`; v.parentElement.title = `Circuit2Circuit v${VERSION}, ${VERSION_DATE}`; }
  wireLoad();
  r2t.initR2T({ player, esc, mmss, loadError, stopOthers: () => { player.stop(); if (player.ctx) player.stopAudition(); setPlayButton(false); setPartButton(null); setRenderButton(null); } });
  for (const r of document.querySelectorAll('input[name="direction"]')) r.addEventListener('change', () => setDirection(r.value));
  $('#coverage').addEventListener('change', recompute);
  $('#play').addEventListener('click', togglePlay);
  $('#build').addEventListener('click', build);
  $('#title').addEventListener('input', () => { if (!state.packTouched) $('#packname').value = $('#title').value; });
  $('#packname').addEventListener('input', () => { state.packTouched = true; });
  $('#grid').addEventListener('click', onGridClick);
  $('#advanced').addEventListener('change', () => { if (state.prep) { renderParts(); renderWarnings(); } });
  player.onPosition = (t) => { $('#time').textContent = mmss(t); markNow(t); };
  player.onEnd = () => setPlayButton(false);
  const status = $('#base-status');
  try {
    const [inst, drums, template, meta] = await Promise.all([
      fetchBuf('../rhythmgm/RhythmInstGM.circuitrhythmpack').then(openPack),
      fetchBuf('../rhythmgm/RhythmDrumGM.circuitrhythmpack').then(openPack),
      fetchBuf('../data/RhythmEmpty.ncs?v=20261116m2r20'),
      fetch('../rhythmgm/rhythmdrumgm_samples.json').then((r) => r.json()),
    ]);
    state.base = { inst, drums, template, kit: meta.samples.slice(16, 32), instNames: inst.index.samples.map((s) => s.name) };
    status.textContent = 'Ready.';
    if (state.src && state.src.product !== 'circuit-rhythm') selectProject(state.slot);
  } catch (e) {
    status.textContent = `The Rhythm template could not be loaded: ${e.message}`;
    status.classList.add('error');
  }
}

// ---------- loading ----------
function wireLoad() {
  const drop = $('#drop');
  const input = $('#file');
  input.addEventListener('change', () => { if (input.files[0]) loadSrc(input.files[0]); input.value = ''; });
  $('#project').addEventListener('change', (e) => (state.dir === 'rhythm-tracks' ? r2t.selectProject(Number(e.target.value)) : selectProject(Number(e.target.value))));
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => {
    e.preventDefault();
    drop.classList.remove('over');
    if (e.dataTransfer.files[0]) loadSrc(e.dataTransfer.files[0]);
  });
}

function loadError(msg) {
  const info = $('#fileinfo');
  info.hidden = false;
  info.innerHTML = `<span class="status error">${esc(msg)}</span>`;
  for (const id of STEPS) $(id).hidden = true;
  r2t.clear();
}

// The direction: Tracks -> Rhythm (this file) or Rhythm -> Tracks (js/c2c/r2tapp.js). The pack
// loaded decides it; the switch itself changes what the drop box asks for.
const DROP = {
  'tracks-rhythm': ['Drop a Circuit Tracks pack here, or <u>choose one</u>', 'A <code>.circuittrackspack</code> saved from Novation Components. You pick one of its projects; it becomes one Circuit Rhythm project. A Circuit Rhythm pack switches to Rhythm → Tracks. Nothing is uploaded; everything runs in your browser.'],
  'rhythm-tracks': ['Drop a Circuit Rhythm pack here, or <u>choose one</u>', 'A <code>.circuitrhythmpack</code> saved from Novation Components. You pick one of its projects; it becomes one Circuit Tracks project. A Circuit Tracks pack switches to Tracks → Rhythm. Nothing is uploaded; everything runs in your browser.'],
};
function setDirection(dir) {
  state.dir = dir;
  for (const r of document.querySelectorAll('input[name="direction"]')) { r.checked = r.value === dir; r.parentElement.classList.toggle('on', r.checked); }
  const r2tOn = dir === 'rhythm-tracks';
  for (const el of document.querySelectorAll('.t2r:not(section)')) el.hidden = r2tOn;
  for (const el of document.querySelectorAll('.r2t:not(section)')) el.hidden = !r2tOn;
  $('#drop-main').innerHTML = DROP[dir][0];
  $('#drop-sub').innerHTML = DROP[dir][1];
  const loaded = state.src && (state.src.product === 'circuit-rhythm') === r2tOn;
  for (const id of STEPS) $(id).hidden = r2tOn || !loaded;
  for (const id of ['#r2t-parts', '#r2t-project', '#r2t-build']) $(id).hidden = !r2tOn || !loaded;
  for (const p of document.querySelectorAll('section.t2r')) p.toggleAttribute('data-nonum', r2tOn);
  for (const p of document.querySelectorAll('section.r2t')) p.toggleAttribute('data-nonum', !r2tOn);
  mode.renumber?.();
  $('#projpick').hidden = !loaded;
  $('#fileinfo').hidden = !loaded;
  $('#drop').classList.toggle('done', !!loaded && !!$('#drop .drop-done'));
  document.querySelector('h1 span').textContent = r2tOn ? 'Circuit Rhythm to Circuit Tracks converter' : 'Circuit Tracks to Circuit Rhythm converter';
}

async function loadSrc(file) {
  stopAll();
  $('#fileinfo').hidden = false;
  $('#fileinfo').innerHTML = `<span class="status">Reading ${esc(file.name)}…</span>`;
  let pack;
  try {
    pack = await loadPack(await file.arrayBuffer(), file.name);
    if (!projectChoices(pack).length) throw new Error(`${file.name} has no saved projects with notes to convert.`);
  } catch (e) {
    $('#projpick').hidden = true;
    loadError(e.message);
    return;
  }
  state.src = pack;
  state.srcName = file.name.replace(/\.(circuittrackspack|circuitrhythmpack|zip)$/i, '');
  const rhythm = pack.product === 'circuit-rhythm';
  r2t.clear();
  if (rhythm) r2t.load(pack, file.name);
  setDirection(rhythm ? 'rhythm-tracks' : 'tracks-rhythm');
  const choices = projectChoices(pack);
  $('#project').innerHTML = choices.map((p) => `<option value="${p.slot}">${p.slot + 1}. ${esc(p.name || `Project ${p.slot + 1}`)}</option>`).join('');
  $('#projpick').hidden = false;
  $('#project-hint').textContent = choices.length > 1
    ? `${choices.length} projects in this pack have notes. Each conversion makes one ${rhythm ? 'Circuit Tracks' : 'Rhythm'} pack from one project; changing the project starts the parts again.`
    : 'This pack has one project with notes.';
  if (rhythm) { $('#project').value = String(choices[0].slot); r2t.selectProject(choices[0].slot); } else selectProject(choices[0].slot);
  $('#drop').dispatchEvent(new CustomEvent('loaded', { detail: file.name }));   // js/loadstep.js
}

function selectProject(slot) {
  stopAll();
  state.slot = slot;
  $('#project').value = String(slot);
  if (!state.base) return;
  const entry = state.src.projects[slot];
  state.parts = new Map();
  state.mono = new Set();
  state.mutes = new Set();
  state.cellMutes = new Set();
  state.gm = [null, null];
  state.gmBytes = new Map();
  state.res = null;
  let prep;
  try {
    prep = planTracksToRhythm(state.src, entry, opts());
  } catch (e) {
    loadError(`Could not read project ${slot + 1}: ${e.message}`);
    $('#projpick').hidden = false;
    return;
  }
  const m = prep.m;
  for (const s of m.sources) state.parts.set(s.id, { on: s.kind !== 'midi' });
  const name = m.song.name || entry.name || state.srcName;
  $('#title').value = shortName(name, NAME_MAX);
  if (!state.packTouched) $('#packname').value = $('#title').value;
  const bars = m.lengthTicks / (m.ppq * 4);
  const info = [
    ['Pack', `${esc(state.srcName)} (${PRODUCTS[state.src.product].label})`],
    ['Project', esc(name)],
    ['Tempo', `${Math.round(m.tempo)} BPM`],
    ['Length', `${Math.ceil(bars)} bars`],
    ['Scenes', m.scenes],
    ['Patches', prep.patches.map((p) => esc(p.name)).join(', ')],
  ];
  const el = $('#fileinfo');
  el.hidden = false;
  el.innerHTML = info.map(([k, v]) => `<span><span class="k">${k}</span><b>${v}</b></span>`).join(' ');
  for (const id of STEPS) $(id).hidden = false;
  recompute();
}

const opts = () => ({
  instNames: state.base.instNames, kit: state.base.kit, coverage: $('#coverage').value,
  parts: state.parts, mono: state.mono, mutes: state.mutes, cellMutes: state.cellMutes, gm: state.gm, gmBytes: state.gmBytes,
});

// ---------- RhythmInstGM samples instead of renders (Advanced) ----------
// The General MIDI families of programs 1-112 (RhythmInstGM slots 113-128 hold the drum kit).
const GM_FAMILIES = ['Piano', 'Chromatic Percussion', 'Organ', 'Guitar', 'Bass', 'Strings', 'Ensemble', 'Brass', 'Reed', 'Pipe', 'Synth Lead', 'Synth Pad', 'Synth Effects', 'Ethnic'];
function renderGmChoice() {
  const box = $('#gm-rows');
  const { m, patches } = state.prep;
  const synths = [0, 1].filter((k) => m.sources.some((s) => s.kind === 'synth' && s.track === k && state.parts.get(s.id)?.on !== false));
  if (!synths.length) { box.innerHTML = '<p class="psub">No synth part is on.</p>'; return; }
  const names = state.base.instNames;
  box.innerHTML = synths.map((k) => {
    const slot = state.gm[k];
    const fam = slot == null ? '' : String(Math.floor(slot / 8));
    const famOpts = `<option value=""${fam === '' ? ' selected' : ''}>Rendered from the patch (default)</option>` + GM_FAMILIES.map((f, i) => `<option value="${i}"${String(i) === fam ? ' selected' : ''}>${i + 1}. ${f}</option>`).join('');
    const inst = slot == null ? '' : `<select data-gm-inst="${k}" aria-label="Synth ${k + 1} RhythmInstGM instrument">${names.slice(Number(fam) * 8, Number(fam) * 8 + 8).map((n, j) => `<option value="${Number(fam) * 8 + j}"${Number(fam) * 8 + j === slot ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select>
      <button class="playbtn" type="button" data-gm-play="${k}" aria-label="Hear ${esc(names[slot])}" title="Hear this sample">${PLAY_ICON}</button>`;
    return `<div class="c2c-synth"><span class="tracktag"><span class="sw" style="background:var(--t${k})"></span>Synth ${k + 1}</span><span class="pname">${esc(patches[k].name)}</span>
      <select data-gm-fam="${k}" aria-label="Synth ${k + 1}: rendered, or a RhythmInstGM family">${famOpts}</select>${inst}</div>`;
  }).join('');
  box.querySelectorAll('[data-gm-fam]').forEach((el) => el.addEventListener('change', () => {
    const k = Number(el.dataset.gmFam);
    if (el.value === '') { setGm(k, null); return; }
    // the instrument the patch's name suggests when it is in this family, else the family's first
    const f = Number(el.value), guess = guessProgram(patches[k].name, -1);
    setGm(k, guess >= f * 8 && guess < f * 8 + 8 ? guess : f * 8);
  }));
  box.querySelectorAll('[data-gm-inst]').forEach((el) => el.addEventListener('change', () => setGm(Number(el.dataset.gmInst), Number(el.value))));
  box.querySelectorAll('[data-gm-play]').forEach((b) => b.addEventListener('click', () => auditionGm(Number(b.dataset.gmPlay), b)));
}
async function gmSample(slot) {
  if (!state.gmBytes.has(slot)) {
    const e = state.base.inst.index.samples[slot];
    state.gmBytes.set(slot, new Uint8Array(await state.base.inst.zip.get(e.url)()));
  }
  return state.gmBytes.get(slot);
}
async function setGm(k, slot) {
  state.gm[k] = slot;
  if (slot != null) await gmSample(slot);
  for (const s of [...state.gmBytes.keys()]) if (!state.gm.includes(s)) state.gmBytes.delete(s);
  state.mutes.clear(); state.cellMutes.clear();
  recompute();
}
async function auditionGm(k, btn) {
  const id = `gm${k}`;
  if (state.playingRender === id) { player.stop(); setRenderButton(null); return; }
  stopAll();
  const bytes = await gmSample(state.gm[k]);
  state.playingRender = id;
  btn.classList.add('on'); btn.innerHTML = STOP_ICON;
  await player.audition(`gm:${state.gm[k]}`, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), () => { btn.classList.remove('on'); btn.innerHTML = PLAY_ICON; state.playingRender = null; });
}
const entryOf = () => state.src.projects[state.slot];

// ---------- the conversion ----------
// The plan is shown at once; the renders follow (they take a moment per note).
async function recompute() {
  if (!state.src || !state.base) return;
  stopAll();
  const run = ++state.run;
  state.prep = planTracksToRhythm(state.src, entryOf(), opts());
  state.res = null;
  state.order = sceneOrder(state.prep.m.song, defaultOrderKind(state.prep.m.song));
  renderParts();
  renderBudget();
  renderArrangement(state.prep);
  renderRenders(null);
  renderGmChoice();
  $('#build').disabled = true;
  $('#play').disabled = true;
  const status = $('#render-status');
  status.classList.remove('error');
  try {
    state.engine ??= await import('../pw/engine.js?v=20261202ch');
    const render = (jobs) => {
      status.textContent = jobs.length ? `Rendering ${jobs.length} sample${jobs.length > 1 ? 's' : ''}…` : 'Nothing to render.';
      return renderJobs(jobs, {
        engine: state.engine, cache: state.cache,
        onProgress: (done, total) => { if (run === state.run) status.textContent = `Rendering ${done} of ${total}…`; },
      });
    };
    const res = await convertTracksToRhythm(state.src, entryOf(), opts(), render);
    if (run !== state.run) return;
    state.res = res;
    state.prep = res.prep;
    renderParts();
    renderBudget();
    renderArrangement(res.prep);
    renderRenders(res);
    const nothing = !res.prep.plan.active.some(Boolean);
    $('#build').disabled = res.over || nothing;
    $('#play').disabled = nothing;
  } catch (e) {
    if (run !== state.run) return;
    status.textContent = `The synths could not be rendered: ${e.message}`;
    status.classList.add('error');
  }
}

// ---------- parts ----------
function trackTag(i, sub) {
  return `<span class="tracktag"><span class="sw" style="background:var(--t${i})"></span>Track ${i + 1}${sub ? ` <span class="psub">${esc(sub)}</span>` : ''}</span>`;
}

function renderParts() {
  const { plan, m, patches, renders } = state.prep;
  const tb = $('#parts tbody');
  tb.innerHTML = '';
  for (const r of plan.parts) {
    const s = m.sources.find((x) => x.id === r.id);
    const cfg = state.parts.get(r.id) ?? {};
    const midi = s.kind === 'midi';
    const synth = s.kind === 'synth' && s.track < 2;
    const tr = document.createElement('tr');
    tr.className = r.on ? '' : 'off';
    const type = r.isDrum ? '<span class="ptype drums">Drums</span>'
      : midi ? '<span class="ptype mono">MIDI</span>'
      : (r.need ?? 1) > 1 ? `<span class="ptype chords">Chords</span><span class="small-note">up to ${r.need} at once</span>` : '<span class="ptype mono">Mono</span>';
    let voices = '<span class="psub">–</span>', monoCell = '<span class="psub">–</span>';
    if (synth) {
      const isMono = state.mono.has(r.id);
      const vopts = [`<option value="">Auto (${r.need ?? 1})</option>`].concat([1, 2, 3, 4, 5, 6].map((n) => `<option value="${n}"${cfg.voices === n ? ' selected' : ''}>${n}</option>`)).join('');
      voices = isMono ? '<span class="psub">1 (mono line)</span>' : `<select data-voices="${r.id}" aria-label="Voices for ${esc(r.name)}">${vopts}</select>${r.on && r.tracks.length && r.voices !== (cfg.voices ?? r.need) ? `<span class="small-note">${r.voices} fit${r.voices === 1 ? 's' : ''}</span>` : ''}`;
      const st = state.prep.monoStats.find((x) => plan.tracks[x.track]?.parts.includes(r.id));
      const note = isMono && st ? `<span class="small-note">${st.locked} step${st.locked === 1 ? '' : 's'} with Tune locks${st.dropped ? `, ${st.dropped} note${st.dropped > 1 ? 's' : ''} dropped` : ''}</span>` : '';
      monoCell = `<label class="c2c-check"><input type="checkbox" data-mono="${r.id}"${isMono ? ' checked' : ''} aria-label="Play ${esc(r.name)} as a mono line"> One track</label>${note}`;
    }
    let sound;
    if (r.isDrum) sound = '<span class="psub">The pack\'s own samples</span>';
    else if (midi) sound = '<span class="psub">External gear: nothing to render</span>';
    else if (synth) {
      const p = patches[s.track];
      const n = renders.filter((x) => x.patchIndex === s.track).length;
      const g = state.gm[s.track];
      sound = g != null
        ? `<div class="pname">${esc(state.base.instNames[g])}</div><div class="psub">RhythmInstGM sample (instead of ${esc(p.name)})</div>`
        : `<div class="pname">${esc(p.name)}</div><div class="psub">${n} render${n === 1 ? '' : 's'}</div>`;
    } else sound = '<span class="psub">–</span>';
    let track;
    if (midi) track = '<span class="psub">Left out</span>';
    else if (!r.on) track = '<span class="psub">Left out</span>';
    else if (r.tracks.length) track = r.tracks.map((i) => trackTag(i)).join('<br>');
    else track = '<span class="tracktag none">No track left</span>';
    tr.innerHTML = `<td class="c-play"><button class="playbtn" type="button" data-play="${r.id}" aria-label="Play ${esc(r.name)}" title="Hear this part as the Rhythm will play it"${midi ? ' disabled' : ''}>${PLAY_ICON}</button></td>
      <td class="c-on"><input type="checkbox" data-on="${r.id}"${r.on && !midi ? ' checked' : ''}${midi ? ' disabled' : ''} aria-label="Use ${esc(r.name)}"></td>
      <td><div class="pname">${esc(r.name)}</div><div class="psub">${esc(s.sub ?? r.instrument)}</div></td>
      <td class="c-num">${r.notes}</td><td class="c-roll"><canvas class="roll" width="400" height="56" data-roll="${r.id}" aria-label="When ${esc(r.name)} plays"></canvas></td>
      <td>${type}</td><td class="adv">${voices}</td><td class="adv">${monoCell}</td><td>${sound}</td><td>${track}</td>`;
    tb.append(tr);
  }
  const len = Math.max(1, m.lengthTicks);
  tb.querySelectorAll('canvas[data-roll]').forEach((cv) => drawRoll(cv, m.sources.find((x) => x.id === cv.dataset.roll), len));
  tb.querySelectorAll('[data-play]').forEach((b) => b.addEventListener('click', () => togglePartPlay(b.dataset.play, b)));
  tb.querySelectorAll('[data-on]').forEach((el) => el.addEventListener('change', () => { state.parts.get(el.dataset.on).on = el.checked; state.mutes.clear(); state.cellMutes.clear(); recompute(); }));
  tb.querySelectorAll('[data-voices]').forEach((el) => el.addEventListener('change', () => { state.parts.get(el.dataset.voices).voices = el.value === '' ? undefined : Number(el.value); state.mutes.clear(); state.cellMutes.clear(); recompute(); }));
  tb.querySelectorAll('[data-mono]').forEach((el) => el.addEventListener('change', () => { if (el.checked) state.mono.add(el.dataset.mono); else state.mono.delete(el.dataset.mono); state.mutes.clear(); state.cellMutes.clear(); recompute(); }));
}

function drawRoll(canvas, s, len) {
  if (!s) return;
  const c = canvas.getContext('2d');
  const w = canvas.width, h = canvas.height;
  c.clearRect(0, 0, w, h);
  const [lo, hi] = s.isDrum ? [27, 87] : s.range;
  const span = Math.max(12, hi - lo + 1);
  c.fillStyle = getComputedStyle(document.documentElement).getPropertyValue(s.isDrum ? '--dr' : '--accent').trim() || '#888';
  for (const n of s.notes) {
    const x = (n.tick / len) * w;
    const y = h - 4 - ((n.note - lo) / span) * (h - 8);
    c.fillRect(x, y - 2, Math.max(1.5, (n.dur / len) * w), 3);
  }
}

function renderBudget() {
  const { plan, synthTracks } = state.prep;
  $('#budget').innerHTML = plan.tracks.map((tr, i) => {
    if (!tr) return `<div class="slot empty"><div class="tn"><span>Track ${i + 1}</span></div><div class="tr">Free</div></div>`;
    const how = tr.kind === 'timing' ? 'Scene timing only' : `${tr.notes} steps · ${state.prep.gatedTracks.includes(i) ? 'Gated' : 'One Shot'}`;
    return `<div class="slot" style="border-left-color:var(--t${i})"><div class="tn"><span>Track ${i + 1}</span><span>${tr.kind === 'drum' ? 'Drums' : tr.kind === 'timing' ? 'Timing' : 'Synth'}</span></div><div class="tl">${esc(tr.label)}</div><div class="tr">${how}</div></div>`;
  }).join('');
}

// ---------- renders ----------
function renderRenders(res) {
  const prep = res?.prep ?? state.prep;
  const tb = $('#renders tbody');
  const wavs = res?.wavs;
  tb.innerHTML = prep.renders.map((r) => {
    const ps = [...r.pitches];
    const plays = ps.length > 1 ? `${noteName(Math.min(...ps))}–${noteName(Math.max(...ps))}` : noteName(ps[0])
    const vels = r.vlo == null ? '' : ` vel ${r.vlo === r.vhi ? r.vlo : `${r.vlo}–${r.vhi}`}, ${r.secs.toFixed(2)} s`;
    const sec = wavs?.has(r.id) ? `${wavSeconds(wavs.get(r.id)).toFixed(2)} s` : '…';
    return `<tr><td class="c-play"><button class="playbtn" type="button" data-render="${r.id}" aria-label="Hear ${esc(r.name)}"${wavs ? '' : ' disabled'}>${PLAY_ICON}</button></td><td><div class="pname">${esc(r.name)}</div></td><td>${plays}${vels} <span class="psub">(${ps.length} note${ps.length > 1 ? 's' : ''})</span></td><td class="c-num">${r.hold.toFixed(2)} s</td><td class="c-num">${sec}</td><td class="c-num">${r.slot + 1}</td></tr>`;
  }).join('') || '<tr><td colspan="6" class="psub">No synth notes to render.</td></tr>';
  tb.querySelectorAll('[data-render]').forEach((b) => b.addEventListener('click', () => auditionRender(b.dataset.render, b)));
  const meter = $('#meter');
  const status = $('#render-status');
  if (!res) { meter.hidden = true; return; }
  const used = layoutSamples(prep.plan);
  let own = 0;
  for (const [slot, r] of res.ownRep) if (used.has(slot)) own += wavSeconds(r.bytes);
  const ren = res.seconds - own;
  meter.hidden = false;
  meter.querySelector('.own').style.width = `${Math.min(100, (own / SAMPLE_LIMIT) * 100)}%`;
  meter.querySelector('.ren').style.width = `${Math.min(100 - (own / SAMPLE_LIMIT) * 100, (ren / SAMPLE_LIMIT) * 100)}%`;
  meter.classList.toggle('over', res.over);
  let gmSec = 0;
  for (const [slot, b] of state.gmBytes) if (used.has(slot)) gmSec += wavSeconds(b);
  $('#meter-text').innerHTML = `Pack samples: <b>${res.seconds.toFixed(1)} s</b> of the Circuit Rhythm's ${SAMPLE_LIMIT} s (the pack's own samples ${own.toFixed(1)} s, renders ${(ren - gmSec).toFixed(1)} s${gmSec ? `, RhythmInstGM ${gmSec.toFixed(1)} s` : ''}).`;
  const bits = [];
  if (res.widened.length) bits.push(`${COVERAGE[res.widened[0]].split(':')[0].replace(' (default)', '')} didn't fit the sample limit or the 128 sample slots, so the renders are ${COVERAGE[prep.coverage].split(':')[0].replace(' (default)', '').toLowerCase()}.`);
  if (res.over) bits.push('The renders and the pack\'s own samples are still over the limit with one render per patch. Leave out a part, or mute a track below, to make room.');
  const gmUsed = state.gm.map((g, k) => (g != null ? `Synth ${k + 1} plays ${state.base.instNames[g]}` : null)).filter(Boolean);
  if (gmUsed.length) bits.push(`${gmUsed.join('; ')} (RhythmInstGM), not a render.`);
  status.textContent = bits.join(' ') || `${prep.renders.length} render${prep.renders.length === 1 ? '' : 's'} ready.`;
  status.classList.toggle('error', res.over);
}

async function auditionRender(id, btn) {
  if (state.playingRender === id) { player.stop(); setRenderButton(null); return; }
  stopAll();
  const bytes = state.res?.wavs.get(id);
  if (!bytes) return;
  state.playingRender = id;
  setRenderButton(btn);
  await player.audition(`r:${state.run}:${id}`, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), () => setRenderButton(null));
}
function setRenderButton(btn) {
  for (const b of document.querySelectorAll('[data-render]')) { b.classList.remove('on'); b.innerHTML = PLAY_ICON; }
  if (btn) { btn.classList.add('on'); btn.innerHTML = STOP_ICON; } else state.playingRender = null;
}

// ---------- the project ----------
function renderArrangement(prep) {
  const { plan } = prep;
  state.layRender = renderLayout(plan, state.order);
  const secs = state.layRender.length / PPQ * 60 / plan.tempo;
  const stat = (v, k) => `<div class="stat"><div class="v">${v}</div><div class="k">${k}</div></div>`;
  $('#summary').innerHTML = [
    stat(1, 'project'),
    stat(plan.nScenes, 'scenes'),
    stat(plan.active.filter(Boolean).length, 'tracks used'),
    stat(prep.renders.length, 'renders'),
    stat(`${plan.tempo}`, 'BPM'),
    stat(mmss(secs), 'length'),
  ].join('');
  renderGrid(plan);
  renderWarnings();
  const errors = plan.active.some(Boolean) ? [] : ['There is nothing to play: turn on at least one part, or unmute a track.'];
  $('#errors').innerHTML = errors.map((e) => `<li>${esc(e)}</li>`).join('');
}

function renderGrid(plan) {
  const grid = $('#grid');
  grid.className = 'grid';
  grid.innerHTML = '';
  const starts = state.layRender.sceneStarts;
  state.chunkTimes = starts.map((x) => x.tick / PPQ * 60 / plan.tempo);
  const rows = plan.tracks.map((tr, t) => (tr ? t : -1)).filter((t) => t >= 0);
  const labels = document.createElement('div');
  labels.className = 'labels';
  labels.innerHTML = '<div class="row-label head">Scene</div><div class="row-label head">Bar</div>';
  for (const t of rows) {
    const tr = plan.tracks[t];
    const off = state.mutes.has(t);
    const d = document.createElement('div');
    d.className = 'row-label';
    d.innerHTML = `<button type="button" class="dot${off ? ' off' : ''}" style="--c:var(--t${t})" aria-pressed="${!off}" data-mute="${t}" title="${off ? 'Unmute' : 'Mute'} track ${t + 1} (preview and pack)"></button><span class="nm" title="${esc(tr.label)}">${t + 1} ${esc(tr.label)}</span><button type="button" class="solo adv${state.solo === t ? ' on' : ''}" data-solo="${t}" title="Solo track ${t + 1} in the preview">S</button>`;
    labels.append(d);
  }
  grid.append(labels);
  starts.forEach((st, k) => {
    const sc = plan.scenes[st.scene];
    const col = document.createElement('div');
    col.className = `col${k ? ' sec-start' : ''}`;
    let html = `<div class="hd">${st.scene + 1}</div><div class="hd">${Math.round(st.tick / (PPQ * 4)) + 1}</div>`;
    for (const t of rows) {
      const tr = plan.tracks[t];
      const c = sc.chains[t];
      const pats = Array.from({ length: c.end - c.start + 1 }, (_, i) => c.start + i);
      const empty = !plan.active[t] || pats.every((p) => tr.patterns[p].steps.every((x) => !x));
      const sceneMuted = (sc.mask >> t) & 1;
      const muted = state.mutes.has(t) || sceneMuted;
      const txt = pats.length > 1 ? `${c.start + 1}–${c.end + 1}` : `${c.start + 1}`;
      const mix = 100 - (c.start % 8) * 8;
      const cls = `${muted ? 'muted' : empty ? 'empty' : ''}${txt.length > 2 ? ' multi' : ''}`;
      const style = empty || muted ? '' : `background:color-mix(in srgb, var(--t${t}) ${mix}%, #000)`;
      const name = `Track ${t + 1}, scene ${st.scene + 1}: pattern ${txt}`;
      // A cell mutes its track in that scene (the scene's own mute, so every time the scene plays).
      if (state.mutes.has(t) || !plan.active[t] || (empty && !sceneMuted)) {
        html += `<span class="cell static ${cls}" style="${style}" title="${name}${sceneMuted ? ' (muted in this scene)' : empty ? ' (empty)' : ''}">${muted || empty ? '' : txt}</span>`;
      } else {
        html += `<button type="button" class="cell ${cls}" data-cell="${st.scene}|${t}" style="${style}" aria-pressed="${!!sceneMuted}" title="${name}${sceneMuted ? ' (muted in this scene: click to unmute)' : ' (click to mute in this scene, preview and pack)'}">${muted ? '' : txt}</button>`;
      }
    }
    col.innerHTML = html;
    grid.append(col);
  });
}

function onGridClick(e) {
  const c = e.target.closest('[data-cell]');
  if (c) {
    const k = c.dataset.cell;
    if (state.cellMutes.has(k)) state.cellMutes.delete(k); else state.cellMutes.add(k);
    const y = window.scrollY;
    recompute();
    window.scrollTo(0, y);
    return;
  }
  const m = e.target.closest('[data-mute]');
  if (m) {
    const t = Number(m.dataset.mute);
    if (state.mutes.has(t)) state.mutes.delete(t); else state.mutes.add(t);
    recompute();
    return;
  }
  const b = e.target.closest('[data-solo]');
  if (!b) return;
  const t = Number(b.dataset.solo);
  state.solo = state.solo === t ? -1 : t;
  player.setSolo(t);
  $('#grid').querySelectorAll('[data-solo]').forEach((x) => x.classList.toggle('on', Number(x.dataset.solo) === state.solo));
}

let nowCol = -1;
function markNow(t) {
  if (!state.chunkTimes) return;
  const i = state.chunkTimes.findIndex((x, k) => t >= x && t < (state.chunkTimes[k + 1] ?? Infinity));
  if (i === nowCol) return;
  nowCol = i;
  const cols = $('#grid').querySelectorAll('.col');
  cols.forEach((c) => c.classList.remove('now'));
  cols[i]?.classList.add('now');
}

function renderWarnings() {
  const prep = state.prep;
  const { plan } = prep;
  const w = plan.warnings, out = [];
  for (const r of plan.parts.filter((x) => x.synth && x.on && x.tracks.length && x.need > x.voices && !state.mono.has(x.id))) {
    out.push(`${r.name} plays up to ${r.need} notes at once but has ${r.voices} track${r.voices > 1 ? 's' : ''}; on steps with more notes the outer ones are kept. A mono line for the other synth can free a track.`);
  }
  for (const st of prep.monoStats) {
    out.push(`Mono line on track ${st.track + 1}: ${st.steps} steps, ${st.multi} with several notes, ${st.locked} given Tune locks${st.dropped ? `, ${st.dropped} note${st.dropped > 1 ? 's' : ''} dropped (under a higher note, or more than an octave away)` : ''}. Tune locks also shift notes you add on those steps later.`);
  }
  const left = plan.parts.filter((r) => r.on && !r.tracks.length);
  if (left.length) out.push(`No track left for ${left.map((r) => r.name).join(', ')}. Give the synths fewer voices to make room.`);
  if (prep.midiParts.length) out.push(`${prep.midiParts.map((s) => s.name).join(' and ')} play${prep.midiParts.length > 1 ? '' : 's'} external gear, so ${prep.midiParts.length > 1 ? 'they are' : 'it is'} left out.`);
  if (w.gatesCut) out.push(`${w.gatesCut} note${w.gatesCut > 1 ? 's are' : ' is'} held longer than the Rhythm's longest gate (16 steps) and ${w.gatesCut > 1 ? 'are' : 'is'} cut there.`);
  if (w.shortScenes) out.push(`${w.shortScenes} scene${w.shortScenes > 1 ? 's are' : ' is'} shorter than in the project: the track that set ${w.shortScenes > 1 ? 'their' : 'its'} length has no Rhythm track left.`);
  if (prep.warnings.longCut) out.push(`${prep.warnings.longCut} render${prep.warnings.longCut > 1 ? 's are' : ' is'} cut to the Rhythm's 32 s sample limit.`);
  if (prep.warnings.tooMany) out.push(`${prep.warnings.tooMany} render${prep.warnings.tooMany > 1 ? 's' : ''} found no free sample slot; their notes are left out. Try fewer renders.`);
  if (prep.own.dropped.length) out.push(`The project plays more than 48 samples; the ${prep.own.dropped.length} least used are not in the pack.`);
  if (plan.tempoClamped) out.push(`The tempo is outside the Rhythm's 40–240 BPM, so it is set to ${plan.tempo}.`);
  out.push('Each render keeps the patch as the project leaves it: macro automation and slow LFO sweeps are frozen into the sample, and a chorused patch keeps its chorus but not its stereo width (Rhythm samples are mono).');
  $('#warnings').innerHTML = out.map((x) => `<li>${esc(x)}</li>`).join('');
  const note = $('#warn-note');
  const n = out.length - 1;
  note.hidden = n === 0;
  note.textContent = n ? `${n} note${n > 1 ? 's' : ''} about this conversion: switch on Advanced to read ${n > 1 ? 'them' : 'it'}.` : '';
}

// ---------- preview ----------
const sec = (tick) => tick / PPQ * 60 / state.prep.plan.tempo;
function layoutEvents(trackSet = null) {
  const gated = new Set(state.prep.gatedTracks);
  return state.layRender.hits.filter((h) => !trackSet || trackSet.has(h.track))
    .map((h) => ({ t: sec(h.tick), d: sec(h.dur), track: h.track, vel: h.vel, part: `#${h.sample}`, rate: 2 ** ((h.note - 72) / 12), choke: true, gated: gated.has(h.track) }));
}

async function ensureSamples(slots) {
  const res = state.res;
  const key = `${state.run}`;
  if (state.sampleKey !== key) { state.sampleBytes = new Map(); state.sampleKey = key; state.samplesDirty = true; }
  const bySlot = new Map(res.prep.renders.map((r) => [r.slot, res.wavs.get(r.id)]));
  for (const [slot, r] of res.ownRep) bySlot.set(slot, r.bytes);
  for (const s of slots) {
    if (state.sampleBytes.has(`#${s}`)) continue;
    let b = bySlot.get(s);
    if (!b && s < 112) {   // a drum the pack had no sample for: the RhythmGM kit's
      const e = state.base.inst.index.samples[s];
      b = e?.url ? new Uint8Array(await state.base.inst.zip.get(e.url)()) : null;
    }
    if (!b) continue;
    state.sampleBytes.set(`#${s}`, b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
    state.samplesDirty = true;
  }
  if (state.samplesDirty) { await player.setDrumSamples(state.sampleBytes); state.samplesDirty = false; }
}

async function togglePartPlay(id, btn) {
  if (state.playingPart === id) { player.stop(); setPartButton(null); return; }
  if (!state.res) return;
  stopAll();
  const r = state.prep.plan.parts.find((x) => x.id === id);
  const ev = r?.tracks.length ? layoutEvents(new Set(r.tracks)) : [];
  if (!ev.length) return;
  ev.sort((a, b) => a.t - b.t);
  btn.disabled = true;
  try {
    await ensureSamples(new Set(ev.map((e) => Number(e.part.slice(1)))));
    const saved = player.mutes.slice(), savedSolo = player.solo;
    player.mutes.fill(false); player.solo = -1;
    player.onPosition = null;
    player.onEnd = () => setPartButton(null);
    await player.play(ev, { from: Math.max(0, ev[0].t - 0.2) });
    player.mutes = saved; player.solo = savedSolo;
    state.playingPart = id;
    setPartButton(btn);
  } finally { btn.disabled = false; }
}

function setPartButton(btn) {
  for (const b of document.querySelectorAll('[data-play]')) { b.classList.remove('on'); b.innerHTML = PLAY_ICON; }
  if (btn) { btn.classList.add('on'); btn.innerHTML = STOP_ICON; } else state.playingPart = null;
}

async function togglePlay() {
  if (player.playing && !state.playingPart) { player.stop(); setPlayButton(false); return; }
  stopAll();
  if (!state.res) return;
  $('#play').disabled = true;
  $('#play').textContent = 'Loading sounds…';
  try {
    await ensureSamples(layoutSamples(state.prep.plan));
    player.onPosition = (t) => { $('#time').textContent = mmss(t); markNow(t); };
    player.onEnd = () => setPlayButton(false);
    await player.play(layoutEvents());
    setPlayButton(true);
  } catch (e) {
    setPlayButton(false);
    $('#errors').innerHTML = `<li>The preview could not play: ${esc(e.message)}</li>`;
  } finally {
    $('#play').disabled = false;
  }
}

function setPlayButton(on) {
  $('#play').textContent = on ? 'Stop' : 'Play preview';
  if (!on && state.playingPart) setPartButton(null);
  if (!on) { nowCol = -1; $('#grid').querySelectorAll('.col.now').forEach((c) => c.classList.remove('now')); }
}

function stopAll() {
  r2t.stop();
  player.stop();
  if (player.ctx) player.stopAudition();
  setPlayButton(false);
  setPartButton(null);
  setRenderButton(null);
}

// ---------- build ----------
async function build() {
  const res = state.res;
  if (!res || res.over) return;
  const status = $('#build-status');
  status.classList.remove('error');
  status.textContent = 'Building…';
  try {
    const title = ascii($('#title').value).trim() || 'Circuit2Circuit';
    const packName = ascii($('#packname').value).trim() || title;
    const c = $('#projcolor').value;
    const { blob, report } = await buildTracksToRhythm(res, state.base, { title, packName, color: c === 'source' ? null : Number(c) });
    const el = document.createElement('a');
    el.href = URL.createObjectURL(blob);
    el.download = `${packName.replace(/[^A-Za-z0-9 _-]+/g, '').trim() || 'Circuit2Circuit'}.circuitrhythmpack`;
    document.body.append(el);
    el.click();
    el.remove();
    setTimeout(() => URL.revokeObjectURL(el.href), 30000);
    status.textContent = `Saved ${el.download}: 1 project, ${res.prep.renders.length} render${res.prep.renders.length === 1 ? '' : 's'}, ${report.total.toFixed(1)} s of samples, ${(blob.size / 1e6).toFixed(1)} MB.`;
  } catch (e) {
    status.textContent = `Could not build the pack: ${e.message}`;
    status.classList.add('error');
  }
}

// ---------- helpers ----------
function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function ascii(s) { return (s || '').normalize('NFKD').replace(/[^\x20-\x7e]/g, ''); }
function mmss(s) { const m = Math.floor(s / 60); return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`; }
