// EP2EP page: an EP project backup (.ppak) from any EP model -> the same project saved for
// another model, in the browser. The conversion is teenage-engineering/ep/js/ep2ep.js (the same code as the
// command line tool teenage-engineering/ep/tools/ep2ep.mjs).
import { readPpak, convertPpak, VERSION, TESTED } from '../ep2ep.js?v=20261224ls';
import { MODELS } from '../epmodels.js?v=20261204c';
import { readScenes, readTempo } from '../epproject.js?v=20261204c';
import { deviceSounds } from '../rhythm2ep.js?v=20261224ls';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const state = { buffer: null, from: null, name: '', device: null };

$('#version').textContent = `v${VERSION}`;

// ---------- Step 1: the source project ----------
const drop = $('#drop');
['dragover', 'dragenter'].forEach((e) => drop.addEventListener(e, (ev) => { ev.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach((e) => drop.addEventListener(e, () => drop.classList.remove('over')));
drop.addEventListener('drop', (ev) => { ev.preventDefault(); if (ev.dataTransfer.files[0]) loadFile(ev.dataTransfer.files[0]); });
$('#file').addEventListener('change', (ev) => { if (ev.target.files[0]) loadFile(ev.target.files[0]); });

async function loadFile(file) {
  $('#load-status').textContent = `Reading ${file.name}…`;
  $('#source').innerHTML = '';
  try {
    const buffer = await file.arrayBuffer();
    const src = await readPpak(buffer);
    const from = src.model;
    if (!from) throw new Error(src.meta ? `${file.name} comes from ${src.meta.device_name || 'an unknown device'} (${src.meta.device_sku}), which EP2EP doesn't know.` : `${file.name} has no meta.json and its pad files are not a known length, so its EP model is unknown.`);
    const files = new Map(src.entries.map((e) => [e.name, e.data]));
    const pads = src.entries.filter((e) => /^pads\/[a-d]\/p\d\d$/.test(e.name) && e.data.length > 2 && (e.data[1] | e.data[2])).length;
    const sc = files.get('scenes') ? readScenes(files.get('scenes')) : null;
    const tempo = files.get('settings') ? readTempo(files.get('settings')) : null;
    const bytes = src.sounds.reduce((n, s) => n + s.data.length, 0);
    state.buffer = buffer; state.from = from; state.name = file.name.replace(/\.ppak$/i, '');
    const rows = [
      ['Saved from', src.meta ? `${esc(src.meta.device_name)}, OS ${esc(src.meta.device_version)}` : `${esc(MODELS[from].short)} (worked out from its file sizes: it has no meta.json, as EP PatchStudio exports don't)`],
      ['Tempo', tempo ? `${Math.round(tempo * 100) / 100} BPM` : '–'],
      ['Pads with sounds', pads],
      ['Samples', `${src.sounds.length} (${(bytes / 1e6).toFixed(1)} MB)`],
      ['Song mode', sc?.song.length ? sc.song.join(' ') : 'not set'],
    ];
    $('#source').innerHTML = `<dl class="r2e-summary">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`;
    $('#load-status').textContent = '';
    // Default target: the EP-40 for a project from another model, otherwise the EP-133.
    if (MODELS[$('#model').value] === MODELS[from]) $('#model').value = from === 'ep40' ? 'ep133' : 'ep40';
    showModel();
    $('#step-build').hidden = false;
    clearResult();
    $('#drop').dispatchEvent(new CustomEvent('loaded', { detail: file.name }));   // js/loadstep.js
  } catch (e) {
    $('#load-status').textContent = e.message;
    $('#step-build').hidden = true;
  }
}

// ---------- Step 2: target and build ----------
function showModel() {
  const to = $('#model').value;
  const m = MODELS[to];
  const note = $('#model-note');
  if (!state.from) { note.textContent = ''; return; }
  if (TESTED.has(`${state.from}>${to}`)) {
    note.innerHTML = `<b>Tested:</b> an ${esc(MODELS[state.from].short)} project saved for the ${esc(m.short)} loaded and played perfectly on an EP-40 with OS 2.5.1.`;
  } else {
    note.innerHTML = `<b>Experimental:</b> ${esc(MODELS[state.from].short)} to ${esc(m.short)} hasn't been tried on hardware here, though the file matches what the commercial EP PatchStudio writes for the same move. ${esc(m.note)} Back up first, and please <a href="https://github.com/GuinanNo1/RosettaGM/issues">report back</a> whether it loads and plays.`;
  }
}
$('#model').addEventListener('change', () => { showModel(); clearResult(); });
$('#slot').addEventListener('change', clearResult);

$('#devfile').addEventListener('change', async (ev) => {
  const files = [...ev.target.files];
  if (!files.length) return;
  $('#dev-status').textContent = 'Reading…';
  try {
    const map = state.device ?? new Map();
    for (const f of files) for (const [k, v] of await deviceSounds(await f.arrayBuffer())) map.set(k, v);
    state.device = map;
    $('#dev-status').textContent = `${map.size} sounds on your EP known (slots ${Math.min(...map.keys())}–${Math.max(...map.keys())}). The samples will avoid them.`;
  } catch (e) { $('#dev-status').textContent = `That backup could not be read: ${e.message}`; }
  clearResult();
});

function clearResult() {
  $('#summary').innerHTML = ''; $('#slots').hidden = true; $('#warnings').innerHTML = ''; $('#build-status').textContent = '';
}

$('#build').addEventListener('click', async () => {
  if (!state.buffer) return;
  $('#build').disabled = true;
  $('#build-status').textContent = 'Converting…';
  try {
    const { blob, report } = await convertPpak(state.buffer, $('#model').value, {
      firstSlot: Number($('#slot').value) || 900,
      deviceSounds: state.device ?? undefined,
      name: state.name,
    });
    const name = `${state.name.replace(/[^\w .-]+/g, '_').trim() || 'EP project'} ${report.model}.ppak`;
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    $('#build-status').textContent = `Downloaded ${name}.${report.tested ? '' : ' Experimental: please report back whether it loads.'}`;
    const slots = report.slots.map((s) => s.to);
    const rows = [
      ['Converted', `${esc(report.from)} → ${esc(report.to)}${report.tested ? ' (tested)' : ' (experimental)'}`],
      ['Pads', report.pads],
      ['Sample memory needed', `<b>${(report.sampleBytes / 1e6).toFixed(1)} MB</b>${report.reused ? ` (${report.reused} sounds are already on your EP)` : ''}`],
      ['Sound slots', slots.length ? `${Math.min(...slots)}–${Math.max(...slots)}` : 'none'],
    ];
    $('#summary').innerHTML = `<dl class="r2e-summary">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`;
    $('#slots tbody').innerHTML = report.slots.map((s) => `<tr><td class="c-num">${String(s.from).padStart(3, '0')}</td><td class="c-num">${s.to}</td><td>${esc(s.name)}</td></tr>`).join('');
    $('#slots').hidden = !report.slots.length;
    const warnings = [...report.warnings];
    if (!state.device && report.slots.length) warnings.push(`No backup from the target EP given: check that sound slots ${Math.min(...slots)}–${Math.max(...slots)} are empty, or the sample tool may put these samples in other free slots, including factory ones below 900.`);
    $('#warnings').innerHTML = warnings.map((w) => `<li>${esc(w)}</li>`).join('');
  } catch (e) {
    $('#build-status').textContent = `Could not convert: ${e.message}`;
  } finally { $('#build').disabled = false; }
});
