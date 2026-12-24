// EP2MIDI page: an EP project backup (.ppak) -> a Standard MIDI File (and optionally its samples),
// in the browser. The conversion is teenage-engineering/ep/js/ep2midi.js (also used by teenage-engineering/ep/tools/ep2midi.mjs).
import { readProject, projectToMidi, samplesZip, soundIndex, planPads, padPhrase, GM_FAMILIES, GM_DRUMS, VERSION } from '../ep2midi.js?v=20261224ls';
import { decodeSample, preview as playPreview, stopPreview } from './player.js?v=20261205c';
import { GM_NAMES } from '../../../../novation/circuit/js/midifile.js';
import { setupMode } from '../../../../novation/circuit/js/mode.js?v=20261203r2t';
import { MODELS } from '../epmodels.js?v=20261204c';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const state = { proj: null, name: '', index: null, map: {}, plan: [], manifest: null, drums: null };
setupMode('e2m');

$('#version').textContent = `v${VERSION}`;
const indexReady = Promise.all([
  fetch('../data/epgm-manifest.json').then((r) => r.json()),
  fetch('../data/epgm-drums.json').then((r) => r.json()),
]).then(([m, d]) => { state.index = soundIndex(m, d); state.manifest = m; state.drums = d; }).catch(() => { state.index = soundIndex(); });

// ---------- Step 1: the project ----------
const drop = $('#drop');
['dragover', 'dragenter'].forEach((e) => drop.addEventListener(e, (ev) => { ev.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach((e) => drop.addEventListener(e, () => drop.classList.remove('over')));
drop.addEventListener('drop', (ev) => { ev.preventDefault(); if (ev.dataTransfer.files[0]) loadFile(ev.dataTransfer.files[0]); });
$('#file').addEventListener('change', (ev) => { if (ev.target.files[0]) loadFile(ev.target.files[0]); });

async function loadFile(file) {
  $('#load-status').textContent = `Reading ${file.name}…`;
  $('#source').innerHTML = '';
  try {
    await indexReady;
    const proj = await readProject(await file.arrayBuffer());
    stopPreview();
    state.proj = proj; state.name = file.name.replace(/\.ppak$/i, ''); state.map = {}; samples.clear();
    const pads = proj.pads.flat().filter(Boolean).length;
    const scenes = proj.scenes.filter((s) => s.some(Boolean)).length;
    const bytes = [...proj.sounds.values()].reduce((n, s) => n + s.data.length, 0);
    const rows = [
      ['Saved from', proj.meta ? `${esc(proj.meta.device_name)}, OS ${esc(proj.meta.device_version)}` : esc(MODELS[proj.model]?.short ?? 'unknown EP (no meta.json)')],
      ['Tempo', `${Math.round(proj.tempo * 100) / 100} BPM`],
      ['Pads with sounds', pads],
      ['Scenes', scenes],
      ['Song mode', proj.song.length ? esc(proj.song.join(' ')) : 'not set'],
      ['Samples', `${proj.sounds.size} (${(bytes / 1e6).toFixed(1)} MB)`],
    ];
    $('#source').innerHTML = `<dl class="r2e-summary">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`;
    $('#load-status').textContent = '';
    $('#step-build').hidden = false;
    showPlan();
    preview();
    $('#drop').dispatchEvent(new CustomEvent('loaded', { detail: file.name }));   // js/loadstep.js
  } catch (e) {
    $('#load-status').textContent = e.message;
    $('#step-build').hidden = true;
  }
}

// ---------- Step 2: convert ----------
const opts = () => ({ layout: $('#layout').value, fullBackup: $('#fullbackup').checked, index: state.index, name: state.name, map: state.map });
const convert = () => projectToMidi(state.proj, opts());

// ---------- Pad by pad: GM family, then the sound ----------
const progName = (n) => `${String(n).padStart(3, '0')} ${state.index?.gm.get(n) ?? GM_NAMES[n - 1]}`;
const HOW = { ep_gm: 'EP_GM sound', name: 'guessed from the name', free: 'free note', none: 'not set' };
// The pad's current choice: the page's, else the plan's.
const current = (x) => state.map[x.key] ?? (x.drum != null ? { drum: x.drum } : { program: x.program });
const famValue = (c) => (c.drum != null ? 'drums' : c.program ? String(Math.floor((c.program - 1) / 8)) : 'none');
function soundOptions(c) {
  if (c.drum != null) return Object.entries(GM_DRUMS).map(([n, name]) => `<option value="d${n}"${Number(n) === c.drum ? ' selected' : ''}>${n} ${esc(name)}</option>`).join('');
  if (!c.program) return '<option value="">No program change</option>';
  const f = Math.floor((c.program - 1) / 8);
  return Array.from({ length: 8 }, (_, k) => f * 8 + k + 1).map((n) => `<option value="p${n}"${n === c.program ? ' selected' : ''}>${esc(progName(n))}</option>`).join('');
}
function showPlan() {
  state.plan = planPads(state.proj, opts());
  $('#padmap tbody').innerHTML = state.plan.map((x) => {
    const c = current(x);
    const fam = famValue(c);
    const canPlay = state.proj.sounds.has(x.slot);
    return `<tr data-key="${x.key}"><td>${esc(x.pad)}</td>
      <td><button class="btn play" data-play="ep" type="button" ${canPlay ? 'title="Play this pad\'s part with its EP sample"' : 'disabled title="This sample isn\'t in the backup"'} aria-label="Play pad ${esc(x.pad)} with ${esc(x.sample)}">▶</button>${esc(x.sample)}</td>
      <td><select class="fam" aria-label="Family for pad ${esc(x.pad)}"><option value="drums"${fam === 'drums' ? ' selected' : ''}>Drums</option>${GM_FAMILIES.map((f, k) => `<option value="${k}"${fam === String(k) ? ' selected' : ''}>${esc(f)}</option>`).join('')}<option value="none"${fam === 'none' ? ' selected' : ''}>None (no program change)</option></select></td>
      <td><div class="pick"><select class="snd" aria-label="Sound for pad ${esc(x.pad)}">${soundOptions(c)}</select><button class="btn play" data-play="gm" type="button" ${gmFile(c) ? 'title="Play this pad\'s part with the chosen General MIDI sound"' : 'disabled title="No EP_GM sample for this choice"'} aria-label="Play pad ${esc(x.pad)} with the chosen sound">▶</button></div></td>
      <td class="how${state.map[x.key] ? ' changed' : ''}">${state.map[x.key] ? 'you' : HOW[x.how]}</td></tr>`;
  }).join('');
}
$('#padmap').addEventListener('change', (ev) => {
  const tr = ev.target.closest('tr');
  const x = state.plan.find((y) => y.key === tr?.dataset.key);
  if (!x) return;
  if (ev.target.classList.contains('fam')) {
    const v = ev.target.value;
    const was = current(x);
    if (v === 'drums') state.map[x.key] = { drum: was.drum ?? x.drum ?? 38 };
    else if (v === 'none') state.map[x.key] = { program: null };
    else {
      const f = Number(v);
      const keep = was.program && Math.floor((was.program - 1) / 8) === f ? was.program : x.program && Math.floor((x.program - 1) / 8) === f ? x.program : f * 8 + 1;
      state.map[x.key] = { program: keep };
    }
  } else if (ev.target.classList.contains('snd')) {
    const v = ev.target.value;
    state.map[x.key] = v.startsWith('d') ? { drum: Number(v.slice(1)) } : { program: v ? Number(v.slice(1)) : null };
  }
  stopPreview(); showPlan(); preview();
});
$('#reset-map').addEventListener('click', () => { stopPreview(); state.map = {}; showPlan(); preview(); });

// ---------- Previews: the pad's part (its first 4 bars) on its EP sample, or on the chosen GM sound ----------
// The EP_GM file behind a choice: a program's multisample, or a kit sound with that drum note
// (the Std kit first).
function gmFile(c) {
  if (c.drum != null) {
    const kits = state.drums?.kits ?? [];
    for (const k of kits) { const s = k.sounds.find((x) => x.note === c.drum); if (s) return s.file; }
    return null;
  }
  return c.program ? state.manifest?.instruments.find((i) => i.program === c.program)?.file ?? null : null;
}
const samples = new Map();   // key -> Promise of a decoded sample
const loadOnce = (key, bytes) => () => { if (!samples.has(key)) samples.set(key, bytes().then(decodeSample)); return samples.get(key); };
$('#padmap').addEventListener('click', async (ev) => {
  const btn = ev.target.closest('.play');
  if (!btn) return;
  const x = state.plan.find((y) => y.key === btn.closest('tr').dataset.key);
  const phrase = padPhrase(state.proj, x.key, 4);
  const pad = state.proj.pads[x.g][x.i];
  try {
    if (btn.dataset.play === 'ep') {
      const s = state.proj.sounds.get(x.slot);
      await playPreview(btn, loadOnce(`ep:${x.slot}`, async () => s.data), phrase, { pitched: pad.mode !== 'oneshot', root: pad.root });
    } else {
      const c = current(x);
      const file = gmFile(c);
      if (!file) return;
      const load = loadOnce(`gm:${file}`, () => fetch(`../pack/EP_GM/${encodeURI(file)}`).then((r) => { if (!r.ok) throw new Error(`${file} not found`); return r.arrayBuffer(); }).then((b) => new Uint8Array(b)));
      await playPreview(btn, load, phrase, { pitched: c.drum == null, root: 60 });
    }
  } catch (e) { $('#build-status').textContent = `Can't preview pad ${x.pad}: ${e.message}`; }
});

function preview() {
  if (!state.proj) return;
  $('#build-status').textContent = '';
  const r = convert();
  const notes = r.tracks.reduce((n, t) => n + t.events.length, 0);
  const rows = [
    ['Length', `${r.bars} bars (${r.order.length} scene${r.order.length === 1 ? '' : 's'}: ${esc(r.order.join(' '))})`],
    ['Tracks', `${r.tracks.length}, ${notes} notes`],
  ];
  $('#summary').innerHTML = `<dl class="r2e-summary">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`;
  $('#tracks tbody').innerHTML = r.tracks.map((t) => `<tr><td>${esc(t.name)}</td><td class="c-num">${t.ch}</td><td>${t.gmProgram ? `GM ${String(t.gmProgram).padStart(3, '0')}` : t.pitched ? 'sample' : 'drums'}</td><td>${t.pitched
    ? `${esc(t.pads[0].pad)}: ${esc(t.pads[0].sample)} (own pitch on note ${t.pads[0].root ?? 60})`
    : t.pads.map((p) => `${esc(p.pad)} → ${p.note} ${esc(p.sample)}`).join('<br>')}</td><td class="c-num">${t.events.length}</td></tr>`).join('');
  $('#tracks').hidden = !r.tracks.length;
  $('#warnings').innerHTML = r.warnings.map((w) => `<li>${esc(w)}</li>`).join('');
  return r;
}
$('#layout').addEventListener('change', preview);
$('#fullbackup').addEventListener('change', () => { showPlan(); preview(); });

const safeName = () => state.name.replace(/[^\w .-]+/g, '_').trim() || 'EP project';
function save(blob, name) {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  $('#build-status').textContent = `Downloaded ${name}.`;
}
$('#build').addEventListener('click', () => {
  if (!state.proj) return;
  try { save(new Blob([convert().smf], { type: 'audio/midi' }), `${safeName()}.mid`); } catch (e) { $('#build-status').textContent = `Could not convert: ${e.message}`; }
});
$('#build-zip').addEventListener('click', async () => {
  if (!state.proj) return;
  $('#build-zip').disabled = true;
  $('#build-status').textContent = 'Packing…';
  try { save(await samplesZip(state.proj, convert(), safeName()), `${safeName()} MIDI and samples.zip`); } catch (e) { $('#build-status').textContent = `Could not convert: ${e.message}`; }
  finally { $('#build-zip').disabled = false; }
});
