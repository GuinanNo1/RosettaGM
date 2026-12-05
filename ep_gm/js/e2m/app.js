// EP2MIDI page: an EP project backup (.ppak) -> a Standard MIDI File (and optionally its samples),
// in the browser. The conversion is ep_gm/js/ep2midi.js (also used by ep_gm/tools/ep2midi.mjs).
import { readProject, projectToMidi, samplesZip, soundIndex, VERSION } from '../ep2midi.js?v=20261205a';
import { MODELS } from '../epmodels.js?v=20261204c';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const state = { proj: null, name: '', index: null };

$('#version').textContent = `v${VERSION}`;
const indexReady = Promise.all([
  fetch('../data/epgm-manifest.json').then((r) => r.json()),
  fetch('../data/epgm-drums.json').then((r) => r.json()),
]).then(([m, d]) => { state.index = soundIndex(m, d); }).catch(() => { state.index = soundIndex(); });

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
    state.proj = proj; state.name = file.name.replace(/\.ppak$/i, '');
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
    $('#load-status').textContent = `${file.name} read.`;
    $('#step-build').hidden = false;
    preview();
  } catch (e) {
    $('#load-status').textContent = e.message;
    $('#step-build').hidden = true;
  }
}

// ---------- Step 2: convert ----------
const convert = () => projectToMidi(state.proj, { layout: $('#layout').value, fullBackup: $('#fullbackup').checked, index: state.index, name: state.name });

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
    ? `${esc(t.pads[0].pad)}: ${esc(t.pads[0].sample)}`
    : t.pads.map((p) => `${esc(p.pad)} → ${p.note} ${esc(p.sample)}`).join('<br>')}</td><td class="c-num">${t.events.length}</td></tr>`).join('');
  $('#tracks').hidden = !r.tracks.length;
  $('#warnings').innerHTML = r.warnings.map((w) => `<li>${esc(w)}</li>`).join('');
  return r;
}
$('#layout').addEventListener('change', preview);
$('#fullbackup').addEventListener('change', preview);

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
