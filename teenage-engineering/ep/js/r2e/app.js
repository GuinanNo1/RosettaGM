// Rhythm2EP and Tracks2EP pages: a Circuit Rhythm or Circuit Tracks pack project -> an EP
// project backup (.ppak; EP-40 by default), in the browser. The page's <body data-source>
// picks the source ('rhythm' or 'tracks'). The conversion is teenage-engineering/ep/js/rhythm2ep.js and
// sources/rhythm.js (the same code as the command line tool), or sources/tracks.js, which
// renders the Tracks' synth patches in the page with Circuit2Circuit's renderer.
import { setupMode } from '../../../../novation/circuit/js/mode.js?v=20261203r2t';
import { loadPack } from '../../../../novation/circuit/js/pack.js';
import { templateFromData, deviceSounds, VERSION as R2E_VERSION } from '../rhythm2ep.js?v=20261224ls';
import { VERSION as T2E_VERSION } from '../tracks2ep.js?v=20261224ls';
import { VERSION as M2E_VERSION } from '../midi2ep.js?v=20261224mt';
import { midiSong, midiGroups } from '../sources/midi.js?v=20261224mt';
import { parseMidi, inMainMeter, collapsedNote } from '../../../../novation/circuit/js/midifile.js?v=20261224mt';
import { rhythmSong } from '../sources/rhythm.js?v=20261204s';
import { planTracksSong, withRenders, tracksGroups } from '../sources/tracks.js?v=20261204s';
import { renderJobs } from '../../../../novation/circuit/js/c2c/render.js?v=20261202c2c2';
import { pairedGroups, songToEP, layoutSong, LEVEL_CURVE } from '../epwriter.js?v=20261204s';
import { MODELS } from '../epmodels.js?v=20261204s';
import { readWav } from '../epproject.js?v=20261204s';
import { padMapPdf } from '../padmap-pdf.js?v=20261204u';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const GROUPS = ['A', 'B', 'C', 'D'];
const state = { pack: null, entry: null, song: null, groups: pairedGroups(8), template: null, device: null, srcName: '', mutes: new Set(), trackOff: new Set(), plan: null, groupFx: [null, null, null, null], groupLevels: [null, null, null, null] };

// What differs between the two pages.
const SOURCES = {
  rhythm: {
    page: 'r2e', version: R2E_VERSION, product: 'circuit-rhythm', label: 'Rhythm', ext: /\.(circuitrhythmpack|zip)$/i,
    wrong: (f) => `${f} is a Circuit Tracks pack. Rhythm2EP converts Circuit Rhythm packs; try Tracks2EP.`,
    song: async (pack, entry) => rhythmSong(pack, entry),
    groups: () => pairedGroups(8),
  },
  tracks: {
    page: 't2e', version: T2E_VERSION, product: 'circuit-tracks', label: 'Tracks', ext: /\.(circuittrackspack|zip)$/i,
    wrong: (f) => `${f} is a Circuit Rhythm pack. Tracks2EP converts Circuit Tracks packs; try Rhythm2EP.`,
    song: tracksPageSong,
    groups: (song) => tracksGroups(song),
  },
  midi: {
    page: 'm2e', version: M2E_VERSION, product: 'midi', label: 'MIDI', ext: /\.(mid|midi|rmi|kar)$/i,
    // A MIDI file is one "project".
    open: (buf, name) => ({ product: 'midi', midi: inMainMeter(parseMidi(buf)), projects: [{ slot: 0, name: name.replace(/\.(mid|midi|rmi)$/i, ''), empty: false }] }),
    song: midiPageSong,
    groups: (song) => midiGroups(song),
  },
};
const SRC = SOURCES[document.body.dataset.source] ?? SOURCES.rhythm;

$('#version').textContent = `v${SRC.version}`;
setupMode(SRC.page);

// Tracks: plan the song, then render each synth patch's notes in the page (TracksDECK's engine
// in an OfflineAudioContext). Renders already made are kept for the next project or coverage.
const renderCache = new Map();
let engine = null;
// EP_GM (teenage-engineering/ep/pack/EP_GM, its manifest in teenage-engineering/ep/data): the instruments MIDI 1 and 2 can play.
let gmPromise = null;
const gmFiles = new Map();
function epgm() {
  gmPromise ??= fetch('../data/epgm-manifest.json?v=20261205c').then((r) => r.json()).then((m) => ({
    instruments: m.instruments,
    load: (inst) => {
      if (!gmFiles.has(inst.file)) gmFiles.set(inst.file, fetch(`../pack/EP_GM/${encodeURI(inst.file)}?v=0.5`).then((r) => { if (!r.ok) throw new Error(`EP_GM ${inst.name} could not be loaded.`); return r.arrayBuffer(); }).then((b) => new Uint8Array(b)));
      return gmFiles.get(inst.file);
    },
  })).catch(() => null);
  return gmPromise;
}
// EP_GM drum kits (teenage-engineering/ep/data/epgm-drums.json): the kits MIDI2EP's drum channel can play.
let drumsPromise = null;
function epgmDrums() {
  drumsPromise ??= fetch('../data/epgm-drums.json?v=20261204s').then((r) => r.json()).then((m) => ({
    kits: m.kits,
    load: (snd) => {
      if (!gmFiles.has(snd.file)) gmFiles.set(snd.file, fetch(`../pack/EP_GM/${encodeURI(snd.file)}`).then((r) => { if (!r.ok) throw new Error(`EP_GM ${snd.file} could not be loaded.`); return r.arrayBuffer(); }).then((b) => new Uint8Array(b)));
      return gmFiles.get(snd.file);
    },
  })).catch(() => null);
  return drumsPromise;
}
// MIDI2EP: each part on an EP_GM instrument, the drums on an EP_GM kit.
async function midiPageSong(pack) {
  const [gm, drums] = await Promise.all([epgm(), epgmDrums()]);
  if (!gm) $('#load-status').textContent = 'The EP_GM instruments could not be loaded; reload the page.';
  const r = midiSong(pack.midi, { gm, drums, programs: state.programs, kit: state.kit, sectionBars: $('#sectionbars')?.value, name: state.srcName });
  state.gm = gm;
  state.drums = drums;
  state.plan = { midi: r.midi, warnings: r.warnings };
  return r.song;
}
async function tracksPageSong(pack, entry) {
  const gm = await epgm();
  if (!gm) $('#load-status').textContent = 'The EP_GM instruments could not be loaded, so MIDI 1 and 2 are left out.';
  const plan = planTracksSong(pack, entry, { coverage: $('#coverage')?.value || 'patch', midi: state.midi, gm });
  state.gm = gm;
  state.plan = plan;
  if (!plan.jobs.length) return withRenders(plan, new Map());
  const status = $('#load-status');
  status.textContent = `Rendering ${plan.jobs.length} synth sample${plan.jobs.length > 1 ? 's' : ''}…`;
  engine ??= await import('../../../../novation/circuit/js/pw/engine.js?v=20261202ch');
  const wavs = await renderJobs(plan.jobs, {
    engine, cache: renderCache,
    onProgress: (done, total) => { status.textContent = `Rendering synth samples: ${done} of ${total}…`; },
  });
  return withRenders(plan, wavs);
}

fetch('../data/ep40-template.json').then((r) => r.json()).then((j) => { state.template = templateFromData(j); })
  .catch(() => { $('#load-status').textContent = 'The EP-40 project template could not be loaded; reload the page.'; });

// ---------- Step 1: the pack and project ----------
const drop = $('#drop');
['dragover', 'dragenter'].forEach((e) => drop.addEventListener(e, (ev) => { ev.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach((e) => drop.addEventListener(e, () => drop.classList.remove('over')));
drop.addEventListener('drop', (ev) => { ev.preventDefault(); if (ev.dataTransfer.files[0]) loadFile(ev.dataTransfer.files[0]); });
$('#file').addEventListener('change', (ev) => { if (ev.target.files[0]) loadFile(ev.target.files[0]); });

async function loadFile(file) {
  $('#load-status').textContent = `Reading ${file.name}…`;
  try {
    const buf = await file.arrayBuffer();
    const pack = SRC.open ? SRC.open(buf, file.name) : await loadPack(buf, file.name);
    if (pack.product !== SRC.product) throw new Error(SRC.wrong(file.name));
    const choices = pack.projects.filter((p) => !p.empty && !p.error);
    if (!choices.length) throw new Error(`${file.name} has no saved projects with notes to convert.`);
    state.pack = pack;
    state.srcName = file.name.replace(SRC.ext, '');
    $('#project').innerHTML = choices.map((p) => `<option value="${p.slot}">${p.slot + 1}. ${esc(p.name || `Project ${p.slot + 1}`)}</option>`).join('');
    $('#projpick').hidden = false;
    const found = pack.midi ? '' : `${choices.length} project${choices.length > 1 ? 's' : ''} with notes.`;
    // A MIDI file's regions with no timing (all notes at one instant) are left out: say so here.
    const lost = pack.midi ? collapsedNote(pack.midi) : '';
    $('#load-status').textContent = found;
    await chooseProject();
    $('#load-status').textContent = lost ? `${found} ${lost}` : found;
    $('#drop').dispatchEvent(new CustomEvent('loaded', { detail: file.name }));   // js/loadstep.js
  } catch (e) {
    $('#load-status').textContent = e.message;
    $('#projpick').hidden = true; $('#step-layout').hidden = true; $('#step-song').hidden = true; $('#step-build').hidden = true;
  }
}
const rechoose = (keep) => chooseProject(keep).then(() => { $('#load-status').textContent = ''; }, () => { /* reported in the status line */ });
$('#project').addEventListener('change', () => rechoose(false));
$('#coverage')?.addEventListener('change', () => rechoose(true));
$('#sectionbars')?.addEventListener('change', () => rechoose(true));

// keep: keep the groups and mutes (a new render coverage for the same project).
let choosing = 0;
async function chooseProject(keep = false) {
  const n = ++choosing;
  const entry = state.pack.projects[Number($('#project').value)];
  stopSong(); stopAudition();
  if (!keep) { state.midi = [undefined, undefined]; state.programs = {}; state.kit = undefined; }
  let song;
  try { song = await SRC.song(state.pack, entry); } catch (e) {
    if (n === choosing) $('#load-status').textContent = `This project could not be read: ${e.message}`;
    throw e;
  }
  if (n !== choosing) return;                       // another project was picked meanwhile
  decoded.clear(); regionsOf.clear();
  state.entry = entry;
  state.song = song;
  if (!keep) { state.groups = SRC.groups(song); state.mutes = new Set(); state.trackOff = new Set(); state.groupFx = [null, null, null, null]; state.groupLevels = [null, null, null, null]; }
  $('#tempo').value = state.song.tempo;
  $('#outname').value = defaultName();
  renderTracks();
  renderSong();
  $('#step-layout').hidden = false;
  $('#step-song').hidden = false;
  $('#step-build').hidden = false;
  clearResult();
}

// ---------- Step 2: tracks and groups ----------
const PLAY_ICON = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 1l9 5-9 5z"/></svg>';
const STOP_ICON = '<svg viewBox="0 0 12 12" aria-hidden="true"><rect x="2" y="2" width="8" height="8"/></svg>';
const panText = (p) => (p === 64 ? 'C' : p < 64 ? `L${64 - p}` : `R${p - 64}`);
const gtag = (g) => `<span class="r2e-gtag" style="--c:var(--g${GROUPS[g]})">${GROUPS[g]}</span>`;

// The samples each track plays, in the order it first plays them.
function trackSounds(t) {
  const seen = [];
  for (const h of state.song.hits) if (h.track === t && !seen.includes(h.sound)) seen.push(h.sound);
  return seen;
}

function renderTracks() {
  const s = state.song;
  const sounds = s.tracks.map((_, t) => trackSounds(t));
  const perGroup = GROUPS.map((_, g) => s.tracks.reduce((n, _t, t) => n + (state.groups[t] === g ? sounds[t].length : 0), 0));
  $('#tracks tbody').innerHTML = s.tracks.map((tr, t) => {
    const g = state.groups[t];
    const full = perGroup[g] > 12 ? `<span class="r2e-over" title="More than 12 sounds in this group: the rest go to the group with most room">${perGroup[g]}/12</span>` : '';
    const btns = GROUPS.map((n, i) => `<button type="button" class="role r2e-g" data-track="${t}" data-group="${i}" style="--c:var(--g${n})" aria-pressed="${i === g}" title="${i === g ? `Track ${t + 1} is in group ${n}` : `Move track ${t + 1} to group ${n}`}">${n}</button>`).join('');
    const midiInfo = tr.kind === 'midi' || (tr.kind === 'drum' && tr.part) ? state.plan?.midi?.find((x) => x.track === t) : null;
    const chips = midiInfo?.notes ? (midiInfo.drum ? kitPicker(t, midiInfo) : midiPicker(t, midiInfo)) + sounds[t].map((k) => `<span class="r2e-chip"><button type="button" class="playbtn" data-sound="${k}" aria-label="Play ${esc(s.sounds[k].name)}">${PLAY_ICON}</button>${esc(s.sounds[k].name)}</span>`).join('') : sounds[t].map((k) => `<span class="r2e-chip"><button type="button" class="playbtn" data-sound="${k}" aria-label="Play ${esc(s.sounds[k].name)}">${PLAY_ICON}</button>${esc(s.sounds[k].name)}</span>`).join('') || `<span class="hint">${tr.kind === 'midi' ? 'MIDI track: plays external gear, left out' : 'no notes'}</span>`;
    const on = song?.solo === t;
    const solo = sounds[t].length ? `<button type="button" class="playbtn${on ? ' on' : ''}" data-solo="${t}" aria-label="Play ${esc(tr.name)} on its own" title="Play ${esc(tr.name)} on its own">${on ? STOP_ICON : PLAY_ICON}</button>` : '';
    return `<tr class="${sounds[t].length ? '' : 'r2e-empty'}" style="--c:var(--g${GROUPS[g]})"><td class="r2e-tname">${esc(tr.name)}</td><td class="c-play">${solo}</td>
      <td><div class="roles r2e-groups">${btns}</div>${full}</td>
      <td><div class="r2e-chips">${chips}</div></td>
      <td class="c-num">${tr.level}</td><td class="c-num">${panText(tr.pan)}</td>
      <td class="c-num">${tr.reverb}</td><td class="c-num">${tr.delay}</td></tr>`;
  }).join('');
  renderGroups();
}

// MIDI 1 and 2 (Tracks2EP): which EP_GM instrument the track plays, or none.
function midiPicker(t, info) {
  const insts = state.gm?.instruments ?? [];
  const opts = insts.map((x) => `<option value="${x.program}"${x.program === info.program ? ' selected' : ''}>${String(x.program).padStart(3, '0')} ${esc(x.name)}</option>`).join('');
  return `<select class="r2e-gm" data-midi="${t}" aria-label="EP_GM instrument for ${esc(state.song.tracks[t].short ?? '')}"><option value=""${info.program == null ? ' selected' : ''}>Leave out (${info.notes} notes)</option>${opts}</select>`;
}
// MIDI2EP's drum part: which EP_GM kit it plays, or none.
function kitPicker(t, info) {
  const kits = state.drums?.kits ?? [];
  const opts = kits.map((k, i) => `<option value="${i}"${i === info.kit ? ' selected' : ''}>${esc(k.name)} kit</option>`).join('');
  return `<select class="r2e-gm" data-kit="${t}" aria-label="EP_GM drum kit"><option value=""${info.kit == null ? ' selected' : ''}>Leave out (${info.notes} hits)</option>${opts}</select>`;
}
$('#tracks').addEventListener('change', (ev) => {
  const kit = ev.target.closest('[data-kit]');
  if (kit) {
    if (kit.value === '') state.programs.drums = null;
    else { delete state.programs.drums; state.kit = Number(kit.value); }
    rechoose(true);
    return;
  }
  const el = ev.target.closest('[data-midi]');
  if (!el) return;
  const v = el.value === '' ? null : Number(el.value);
  if (SRC.product === 'midi') state.programs[state.plan.midi.find((x) => x.track === Number(el.dataset.midi)).part] = v;
  else state.midi[state.plan.midi.findIndex((x) => x.track === Number(el.dataset.midi))] = v;
  rechoose(true);
});

// ---------- The groups: pads, FX amount, level, filters ----------
// The writer's own layout (layoutSong), so the numbers are the ones the .ppak will get.
const pct = (v) => Math.round(v * 100);
function buildOpts() {
  const fx = $('#fx').value;
  const tempo = Number($('#tempo').value);
  return {
    groups: state.groups,
    fx: fx === 'auto' ? undefined : fx,
    pan: $('#pan').value === 'off' ? false : undefined,
    tempo: tempo && Math.abs(tempo - state.song.tempo) > 1e-6 ? tempo : undefined,
    firstSlot: Number($('#slot').value) || 900,
    deviceSounds: state.device ?? undefined,
    model: $('#model').value,
    groupFx: state.groupFx,
    groupLevels: state.groupLevels,
    groupFilters: !!$('#filters')?.checked,
  };
}
function renderGroups() {
  if (!state.song) return;
  const lay = layoutSong(filteredSong(), buildOpts());
  const off = lay.fx === 'none';
  const filters = !!$('#filters')?.checked;
  $('#groups').classList.toggle('filters', filters);
  const nameOf = (t) => esc(state.song.tracks[t - 1]?.short ?? state.song.tracks[t - 1]?.name ?? `Track ${t}`);
  $('#groups tbody').innerHTML = GROUPS.map((n, g) => {
    const info = lay.report.fx.groups.find((x) => x.group === n);
    const pads = info?.pads ?? 0;
    const autoFx = info ? pct(lay.fxSends[g]) : 0;
    const userFx = state.groupFx[g];
    const lv = state.groupLevels[g];
    const p = lay.groupParams[g];
    const filt = (v, open) => (v < 0 ? `<span class="r2e-auto">${open}</span>` : pct(v));
    const fxCell = off ? '<span class="r2e-auto">no effect</span>'
      : `<span class="simple-only">${userFx == null ? autoFx : pct(userFx)}</span><input class="adv" type="number" min="0" max="100" step="1" data-gfx="${g}" value="${userFx == null ? '' : pct(userFx)}" placeholder="${autoFx}" aria-label="Group ${n} FX amount (automatic: ${autoFx})">${userFx == null ? '<span class="r2e-auto adv">auto</span>' : ''}`;
    const lvCell = `<span class="simple-only">${lv == null ? '<span class="r2e-auto">as is</span>' : pct(lv)}</span><input class="adv" type="number" min="0" max="100" step="1" data-glv="${g}" value="${lv == null ? '' : pct(lv)}" placeholder="as is" aria-label="Group ${n} level (empty: as the EP has it)">`;
    return `<tr class="${pads ? '' : 'r2e-empty'}" style="--c:var(--g${n})"><td class="r2e-gname">${gtag(g)} Group ${n}</td>
      <td class="c-num">${pads}/12</td><td>${info ? info.tracks.map((t) => nameOf(t.track)).join(', ') : '<span class="hint">empty</span>'}</td>
      <td class="c-num">${pads ? fxCell : ''}</td><td class="c-num">${pads ? lvCell : ''}</td>
      <td class="c-num r2e-filt">${pads ? filt(p[3], 'open') : ''}</td><td class="c-num r2e-filt">${pads ? filt(p[4], 'open') : ''}</td></tr>`;
  }).join('');
}
$('#groups').addEventListener('change', (ev) => {
  const el = ev.target;
  const g = Number(el.dataset.gfx ?? el.dataset.glv);
  if (Number.isNaN(g)) return;
  const v = el.value.trim() === '' ? null : Math.max(0, Math.min(100, Number(el.value))) / 100;
  if (el.dataset.gfx != null) state.groupFx[g] = v; else state.groupLevels[g] = v;
  renderGroups(); clearResult();
});
$('#filters')?.addEventListener('change', () => { renderGroups(); clearResult(); });
$('#tracks').addEventListener('click', (ev) => {
  const g = ev.target.closest('[data-group]');
  if (g) {
    if (document.documentElement.classList.contains('simple')) return;   // simple mode keeps the pairs
    state.groups[Number(g.dataset.track)] = Number(g.dataset.group);
    renderTracks(); renderSong(); clearResult();
    return;
  }
  const p = ev.target.closest('[data-solo]');
  if (p) {
    const t = Number(p.dataset.solo);
    if (song?.solo === t) stopSong(); else startSong(t);
    return;
  }
  const b = ev.target.closest('[data-sound]');
  if (b) auditionSound(Number(b.dataset.sound), b);
});

// ---------- Audio: sample previews and the song preview ----------
let ctx = null;
const decoded = new Map();          // sound index -> Promise<AudioBuffer | null>
const regionsOf = new Map();        // sound index -> { rate, regions } for a multisample (EP_GM)
function audio() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}
// A multisample's region for a note, as the EP plays it: start and length (s), root, loop (s).
function regionFor(k, note) {
  const m = regionsOf.get(k);
  if (!m) return null;
  const dist = (r) => (note < r['sample.lokey'] ? r['sample.lokey'] - note : note > r['sample.hikey'] ? note - r['sample.hikey'] : 0);
  const r = m.regions.reduce((a, b) => (dist(b) < dist(a) ? b : a));
  const s = r['sample.start'] / m.rate;
  const loop = r['sound.loopstart'] >= 0 && r['sound.loopend'] > r['sound.loopstart'] ? [r['sound.loopstart'] / m.rate, r['sound.loopend'] / m.rate] : null;
  return { start: s, length: r['sample.end'] / m.rate - s, root: r['sound.rootnote'], loop };
}
// A buffer source for sound k at a note: the region's offset, rate and loop for a multisample.
function sourceFor(ac, k, buf, note) {
  const src = ac.createBufferSource();
  src.buffer = buf;
  const r = regionFor(k, note ?? 60);
  if (!r) return { src, offset: 0, rate: note != null && note !== 60 ? 2 ** ((note - 60) / 12) : 1, length: buf.duration };
  const rate = 2 ** (((note ?? 60) - r.root) / 12);
  if (r.loop) { src.loop = true; src.loopStart = r.loop[0]; src.loopEnd = r.loop[1]; }
  return { src, offset: r.start, rate, length: r.loop ? Infinity : r.length / rate, multi: true };
}
function bufferOf(k) {
  if (!decoded.has(k)) {
    decoded.set(k, state.song.sounds[k].load()
      .then((bytes) => {
        try {
          const w = readWav(bytes);
          if (w.tnge?.['sample.mode'] === 'multi' && w.tnge.regions?.length) regionsOf.set(k, { rate: w.rate, regions: w.tnge.regions });
        } catch { /* decodeAudioData decides */ }
        return audio().decodeAudioData(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
      })
      .catch(() => null));
  }
  return decoded.get(k);
}

let audition = null;                // { src, btn }
function stopAudition() {
  if (!audition) return;
  try { audition.src.stop(); } catch { /* already stopped */ }
  audition.btn.classList.remove('on'); audition.btn.innerHTML = PLAY_ICON;
  audition = null;
}
async function auditionSound(k, btn) {
  const same = audition?.btn === btn;
  stopAudition();
  if (same) return;
  stopSong();
  const buf = await bufferOf(k);
  if (!buf) return;
  const ac = audio();
  const { src, offset, length } = sourceFor(ac, k, buf, 60);
  src.connect(ac.destination); src.start(0, offset);
  if (length !== buf.duration) src.stop(ac.currentTime + Math.min(length, 3));
  btn.classList.add('on'); btn.innerHTML = STOP_ICON;
  audition = { src, btn };
  src.onended = () => { if (audition?.src === src) stopAudition(); };
}
['#fx', '#pan', '#tempo', '#slot'].forEach((s) => $(s).addEventListener('change', () => { renderGroups(); clearResult(); }));

// Save for: the EP-40 is tested; other models are experimental.
function showModel() {
  const m = MODELS[$('#model').value];
  $('#model-note').hidden = m.tested;
  $('#model-name').textContent = m.short;
  $('#model-memory').textContent = m.note;
  try { localStorage.setItem(`circuitgm-${SRC.page}-model`, $('#model').value); } catch { /* storage unavailable */ }
}
try { const k = localStorage.getItem(`circuitgm-${SRC.page}-model`); if (k && MODELS[k]) $('#model').value = k; } catch { /* storage unavailable */ }
$('#model').addEventListener('change', () => { showModel(); clearResult(); });
showModel();

// Optional device backups: the sounds already on the EP.
$('#devfile').addEventListener('change', async (ev) => {
  const files = [...ev.target.files];
  if (!files.length) return;
  $('#dev-status').textContent = 'Reading…';
  try {
    const map = state.device ?? new Map();
    for (const f of files) for (const [k, v] of await deviceSounds(await f.arrayBuffer())) map.set(k, v);
    state.device = map;
    $('#dev-status').textContent = `${map.size} sounds on your EP known (slots ${Math.min(...map.keys())}–${Math.max(...map.keys())}). New samples will avoid them.`;
  } catch (e) { $('#dev-status').textContent = `That backup could not be read: ${e.message}`; }
  clearResult();
});

// ---------- Step 3: the whole song, with mutes ----------
// Mutes: "sectionId:track" mutes a track in one Rhythm scene (every time it plays: a repeated
// scene is one EP scene); trackOff mutes a track everywhere. Both apply to the preview and
// the .ppak.
const secs = (tick) => (tick / state.song.ppq) * 60 / tempoNow();
const tempoNow = () => Number($('#tempo').value) || state.song.tempo;
const mmss = (x) => `${Math.floor(x / 60)}:${String(Math.floor(x % 60)).padStart(2, '0')}`;
const sectionAt = (tick) => state.song.sections.find((sc) => tick >= sc.tick && tick < sc.tick + sc.length);

function playing(h) {
  if (state.trackOff.has(h.track)) return false;
  const sc = sectionAt(h.tick);
  return !(sc && state.mutes.has(`${sc.id}:${h.track}`));
}
function filteredSong() {
  return { ...state.song, hits: state.song.hits.filter(playing) };
}

function renderSong() {
  const s = state.song;
  if (!s) return;
  const used = s.tracks.map((_, t) => s.hits.some((h) => h.track === t));
  const rows = s.tracks.map((_, t) => t).filter((t) => used[t]);
  const end = s.sections.length ? Math.max(...s.sections.map((x) => x.tick + x.length)) : 0;
  const kept = s.hits.filter(playing);
  const stat = (v, k) => `<div class="stat"><div class="v">${v}</div><div class="k">${k}</div></div>`;
  $('#song-summary').innerHTML = [
    stat(new Set(s.sections.map((x) => x.id)).size, 'scenes'),
    stat(s.sections.length, 'song mode steps'),
    stat(Math.round(end / (s.barTicks ?? s.ppq * 4)), 'bars'),
    stat(mmss(secs(end)), 'length'),
    stat(`${rows.filter((t) => !state.trackOff.has(t)).length} of ${rows.length}`, 'tracks playing'),
    stat(kept.length, 'notes'),
  ].join('');

  const grid = $('#grid');
  grid.innerHTML = '';
  const labels = document.createElement('div');
  labels.className = 'labels';
  labels.innerHTML = '<div class="row-label head">Scene</div><div class="row-label head">Bar</div>';
  for (const t of rows) {
    const off = state.trackOff.has(t);
    const g = state.groups[t];
    labels.insertAdjacentHTML('beforeend', `<div class="row-label"><button type="button" class="dot${off ? ' off' : ''}" style="--c:var(--g${GROUPS[g]})" aria-pressed="${!off}" data-off="${t}" title="${off ? 'Unmute' : 'Mute'} ${esc(s.tracks[t].name)} everywhere (preview and EP project)"></button><span class="nm">${esc(s.tracks[t].name)}</span>${gtag(g)}</div>`);
  }
  grid.append(labels);
  s.sections.forEach((sc, k) => {
    const col = document.createElement('div');
    col.className = `col${k ? ' sec-start' : ''}`;
    let html = `<div class="hd">${sc.id + 1}</div><div class="hd">${Math.round(sc.tick / (s.barTicks ?? s.ppq * 4)) + 1}</div>`;
    for (const t of rows) {
      const g = GROUPS[state.groups[t]];
      const has = s.hits.some((h) => h.track === t && h.tick >= sc.tick && h.tick < sc.tick + sc.length);
      const muted = state.trackOff.has(t) || state.mutes.has(`${sc.id}:${t}`);
      const name = esc(s.tracks[t].name);
      html += has
        ? `<button type="button" class="cell${muted ? ' muted' : ''}" data-cell="${sc.id}:${t}" style="background:${muted ? '' : `var(--g${g})`}" title="${name}, Circuit scene ${sc.id + 1}, EP group ${g}${muted ? ': muted (click to unmute)' : ': click to mute in this scene'}">${muted ? '' : g}</button>`
        : `<span class="cell empty" title="${name} has no notes in Circuit scene ${sc.id + 1}"></span>`;
    }
    col.innerHTML = html;
    grid.append(col);
  });
  nowCol = -1;
}

$('#grid').addEventListener('click', (ev) => {
  const d = ev.target.closest('[data-off]');
  const c = ev.target.closest('[data-cell]');
  if (d) {
    const t = Number(d.dataset.off);
    if (state.trackOff.has(t)) state.trackOff.delete(t); else state.trackOff.add(t);
  } else if (c) {
    const key = c.dataset.cell;
    const t = Number(key.split(':')[1]);
    if (state.trackOff.has(t)) return;
    if (state.mutes.has(key)) state.mutes.delete(key); else state.mutes.add(key);
  } else return;
  renderSong(); renderGroups(); clearResult(); refreshPlayList();
});

// The preview: the hits as the EP plays them, scheduled a little ahead of time.
let song = null;                    // { t0, list, idx, horizon, timer, voices, end }
let nowCol = -1;
// solo: a track number to hear that track on its own (its scene mutes still apply, a
// whole-track mute doesn't), or null for the whole song.
function soloPlaying(h, t) {
  if (h.track !== t) return false;
  const sc = sectionAt(h.tick);
  return !(sc && state.mutes.has(`${sc.id}:${t}`));
}
function playList(solo = null) {
  const s = state.song;
  const list = s.hits.filter((h) => (solo == null ? playing(h) : soloPlaying(h, solo))).sort((a, b) => a.tick - b.tick);
  const next = new Map();
  const out = [];
  for (let i = list.length - 1; i >= 0; i--) {
    const h = list[i];
    const tr = s.tracks[h.track];
    const cut = Math.min(tr.mono && next.has(h.track) ? secs(next.get(h.track) - h.tick) : Infinity, h.dur != null ? secs(h.dur) : Infinity);
    next.set(h.track, h.tick);
    out.push({ h, at: secs(h.tick), cut });
  }
  return out.reverse();
}
function refreshPlayList() {
  if (!song) return;
  song.list = playList(song.solo);
  song.idx = song.list.findIndex((x) => x.at >= song.horizon);
  if (song.idx < 0) song.idx = song.list.length;
}
function voice(x) {
  const s = state.song;
  const tr = s.tracks[x.h.track];
  return bufferOf(x.h.sound).then((buf) => {
    if (!buf || !song) return;
    const ac = audio();
    const when = song.t0 + x.at;
    if (when < ac.currentTime - 0.05) return;
    const { src, offset, rate, length, multi } = sourceFor(ac, x.h.sound, buf, x.h.note);
    const dur = Math.min(multi ? length : (buf.duration * (tr.length ?? 127)) / 127 / rate, x.cut === Infinity && length === Infinity ? 2 : x.cut);
    src.playbackRate.value = rate;
    const gain = ac.createGain();
    gain.gain.value = (tr.gain ?? 1) * ((tr.level ?? 100) / 127) ** LEVEL_CURVE * ((x.h.vel ?? 100) / 127);
    let node = gain;
    if (ac.createStereoPanner && $('#pan').value !== 'off') {
      const p = ac.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, ((tr.pan ?? 64) - 64) / 64));
      gain.connect(p); node = p;
    }
    node.connect(ac.destination);
    src.connect(gain);
    const at = Math.max(when, ac.currentTime);
    src.start(at, offset);
    // A short fade at the cut, as the EP's release does, instead of a click.
    gain.gain.setValueAtTime(gain.gain.value, at + Math.max(0, dur - 0.008));
    gain.gain.linearRampToValueAtTime(0, at + dur);
    src.stop(at + dur + 0.01);
    song.voices.add(src);
    src.onended = () => song?.voices.delete(src);
  });
}
function tick() {
  const ac = audio();
  const pos = ac.currentTime - song.t0;
  song.horizon = pos + 0.4;
  while (song.idx < song.list.length && song.list[song.idx].at < song.horizon) voice(song.list[song.idx++]);
  $('#time').textContent = mmss(Math.max(0, pos));
  markNow(pos);
  if (pos > song.end) stopSong();
}
function markNow(pos) {
  const i = state.song.sections.findIndex((sc) => pos >= secs(sc.tick) && pos < secs(sc.tick + sc.length));
  if (i === nowCol) return;
  nowCol = i;
  const cols = $('#grid').querySelectorAll('.col');
  cols.forEach((c) => c.classList.remove('now'));
  cols[i]?.classList.add('now');
}
async function startSong(solo = null) {
  stopSong();
  stopAudition();
  const ac = audio();
  const list = playList(solo);
  if (!list.length) return;
  const btn = () => (solo == null ? $('#play') : $(`[data-solo="${solo}"]`));
  if (solo == null) btn().textContent = 'Loading samples…'; else btn().classList.add('on');
  await Promise.all([...new Set(list.map((x) => x.h.sound))].map(bufferOf));
  const s = state.song;
  let start = 0;
  let end = s.sections.length ? secs(Math.max(...s.sections.map((x) => x.tick + x.length))) : 0;
  if (solo != null) {
    // A track on its own: from the start of the scene it first plays in to the end of the
    // scene it last plays in, so a part that comes in late doesn't start with silence.
    const first = sectionAt(list[0].h.tick);
    const last = sectionAt(list[list.length - 1].h.tick);
    start = first ? secs(first.tick) : list[0].at;
    end = last ? secs(last.tick + last.length) : list[list.length - 1].at + 2;
  }
  song = { t0: ac.currentTime + 0.15 - start, list, idx: 0, horizon: start, voices: new Set(), end: end + 0.5, solo };
  song.timer = setInterval(tick, 50);
  if (solo == null) { btn().textContent = 'Stop'; btn().classList.add('on'); } else btn().innerHTML = STOP_ICON;
}
function stopSong() {
  if (!song) return;
  clearInterval(song.timer);
  for (const v of song.voices) { try { v.stop(); } catch { /* already stopped */ } }
  song = null;
  $('#play').textContent = 'Play preview';
  $('#play').classList.remove('on');
  for (const b of document.querySelectorAll('[data-solo].on')) { b.classList.remove('on'); b.innerHTML = PLAY_ICON; }
  $('#grid').querySelectorAll('.col.now').forEach((c) => c.classList.remove('now'));
  nowCol = -1;
}
$('#play').addEventListener('click', () => { if (song?.solo === null) stopSong(); else startSong(); });
$('#tempo').addEventListener('change', () => { stopSong(); renderSong(); });

// ---------- Step 4: build ----------
// The file name: the Rhythm project's name, or for an unnamed project the pack's name and the
// project number (the EP itself numbers projects and stores no name).
function defaultName() {
  const n = (state.entry.name || '').trim();
  return n || (SRC.product === 'midi' ? state.srcName || SRC.label : `${state.srcName || SRC.label} P${state.entry.slot + 1}`);
}
const fileSafe = (s) => s.replace(/[\\/:*?"<>|\x00-\x1f]+/g, '_').replace(/\s+/g, ' ').trim();
function clearResult() {
  $('#summary').innerHTML = ''; $('#report-notes').innerHTML = ''; $('#pads').hidden = true; $('#warnings').innerHTML = ''; $('#build-status').textContent = '';
  $('#padmap-wrap').hidden = true; $('#padmap').innerHTML = '';
}

$('#build').addEventListener('click', async () => {
  if (!state.template) { $('#build-status').textContent = 'The EP-40 template is still loading; try again in a moment.'; return; }
  $('#build').disabled = true;
  $('#build-status').textContent = 'Building…';
  try {
    const { blob, report } = await songToEP({ ...filteredSong(), name: fileSafe($('#outname').value) || defaultName() }, state.template, buildOpts());
    const base = fileSafe($('#outname').value) || fileSafe(defaultName()) || SRC.label;
    const name = `${base} ${report.model}.ppak`;
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    $('#build-status').textContent = `Downloaded ${name}.${report.tested ? '' : ` Saving for the ${report.model} is experimental: please report back whether it loads.`}`;
    if (state.plan && SRC.product !== 'circuit-rhythm') report.warnings.unshift(...state.plan.warnings);
    showReport(report);
  } catch (e) {
    $('#build-status').textContent = `Could not build: ${e.message}`;
  } finally { $('#build').disabled = false; }
});

function showReport(r) {
  const mb = (r.sampleBytes / 1e6).toFixed(1);
  const fxName = { reverb: 'Reverb', delay: 'Delay', none: 'None' }[r.fx.effect];
  const groups = r.fx.groups.map((g) => `${g.group}: ${Math.round((g.send / 127) * 100)}`).join(' · ');
  const stat = (v, k) => `<div class="stat"><div class="v">${v}</div><div class="k">${k}</div></div>`;
  const slots = [...new Set(r.pads.map((p) => p.slot))].sort((x, y) => x - y);
  $('#summary').innerHTML = [
    stat(`${mb} MB`, `sample memory needed${r.reused ? ` (${r.reused} sounds already on your EP)` : ''}`),
    stat(r.pads.length, 'pads'),
    stat(r.scenes, `scenes, ${r.bars} bars`),
    stat(r.notes, 'notes'),
    stat(r.tempo, 'BPM'),
    stat(fxName, 'master effect'),
    stat(esc(r.model), r.tested ? 'saved for' : 'saved for (experimental)'),
  ].join('');
  $('#report-notes').innerHTML = `<li>Song mode: ${r.song.join(' ')}</li><li>Sound slots: ${slots.length > 6 ? `${slots[0]}–${slots[slots.length - 1]}` : slots.join(' ')}</li>${r.fx.effect !== 'none' ? `<li>FX amount per group (fader 0–100): ${groups}</li>` : ''}`;
  const order = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '.', 'ENT'];
  const pads = [...r.pads].sort((a, b) => a.pad[0].localeCompare(b.pad[0]) || order.indexOf(a.pad.slice(1)) - order.indexOf(b.pad.slice(1)));
  $('#pads tbody').innerHTML = pads.map((p) => `<tr><td>${gtag(GROUPS.indexOf(p.pad[0]))} <b>${esc(p.pad.slice(1))}</b></td><td>${p.track}</td><td>${esc(p.sample)}</td><td class="c-num">${p.slot}</td><td>${p.mode === 'key' ? 'key (cut or repitched)' : 'one-shot'}</td><td class="c-num">${p.pan ? (p.pan < 0 ? `L${-p.pan}` : `R${p.pan}`) : 'C'}</td></tr>`).join('');
  $('#pads').hidden = false;
  $('#warnings').innerHTML = r.warnings.map((w) => `<li>${esc(w)}</li>`).join('');
  showPadMap(r);
}

// The pad map: each group as the keypad (7 8 9 / 4 5 6 / 1 2 3 / . 0 ENTER), printable.
const KEYPAD = ['7', '8', '9', '4', '5', '6', '1', '2', '3', '.', '0', 'ENT'];
let padMapForPdf = null;
function showPadMap(r) {
  const s = state.song;
  const pdfGroups = [null, null, null, null];
  const html = GROUPS.map((n, g) => {
    const mine = r.pads.filter((p) => p.pad[0] === n);
    if (!mine.length) return '';
    const keys = KEYPAD.map((k) => {
      const p = mine.find((q) => q.pad.slice(1) === k);
      if (!p) return `<div class="r2e-key empty"><b>${k}</b></div>`;
      const tr = s.tracks[p.track - 1];
      return `<div class="r2e-key"><b>${k}</b>${esc(p.sample)}<br><span class="t">${esc(tr?.short ?? `Track ${p.track}`)}${p.mode === 'key' ? ' · key' : ''}</span></div>`;
    }).join('');
    pdfGroups[g] = { name: n, keys: Object.fromEntries(mine.map((p) => [p.pad.slice(1), [p.sample, `${s.tracks[p.track - 1]?.short ?? `Track ${p.track}`}${p.mode === 'key' ? ' · key' : ''} · slot ${p.slot}`]])) };
    return `<div class="r2e-pmgroup" style="--c:var(--g${n})"><h4>${gtag(g)} Group ${n}</h4><div class="r2e-keys">${keys}</div></div>`;
  }).join('');
  $('#padmap').innerHTML = html;
  $('#padmap-name').textContent = `: ${r.name}, ${r.tempo} BPM, ${r.model}`;
  padMapForPdf = { title: r.name, subtitle: `${Math.round(r.tempo * 100) / 100} BPM · ${r.model}`, groups: pdfGroups };
  $('#padmap-wrap').hidden = !html;
}
// Save as PDF: the same map as a one-page A4 PDF, no print dialog.
$('#pdf-padmap')?.addEventListener('click', () => {
  if (!padMapForPdf) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([padMapPdf([padMapForPdf])], { type: 'application/pdf' }));
  a.download = `${padMapForPdf.title || 'EP'} pad map.pdf`;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
});
$('#print-padmap').addEventListener('click', () => {
  const root = document.documentElement;
  root.classList.add('print-padmap');
  const done = () => { root.classList.remove('print-padmap'); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  window.print();
});
