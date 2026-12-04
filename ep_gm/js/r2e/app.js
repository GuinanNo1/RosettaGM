// Rhythm2EP page: a Circuit Rhythm pack project -> an EP project backup (.ppak; EP-40 by default), in the
// browser. The conversion is ep_gm/js/rhythm2ep.js (the same code as the command line tool).
import { setupMode } from '../../../circuitgm/js/mode.js?v=20261203r2t';
import { loadPack } from '../../../circuitgm/js/pack.js';
import { rhythmToEP, templateFromData, deviceSounds, VERSION } from '../rhythm2ep.js?v=20261204b';
import { rhythmSong } from '../sources/rhythm.js?v=20261204b';
import { pairedGroups } from '../epwriter.js?v=20261204b';
import { MODELS } from '../epmodels.js?v=20261204b';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const GROUPS = ['A', 'B', 'C', 'D'];
const state = { pack: null, entry: null, song: null, groups: pairedGroups(8), template: null, device: null, srcName: '' };

$('#version').textContent = `v${VERSION}`;
setupMode('r2e');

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
    const pack = await loadPack(await file.arrayBuffer(), file.name);
    if (pack.product !== 'circuit-rhythm') throw new Error(`${file.name} is a Circuit Tracks pack. Rhythm2EP converts Circuit Rhythm packs.`);
    const choices = pack.projects.filter((p) => !p.empty && !p.error);
    if (!choices.length) throw new Error(`${file.name} has no saved projects with notes to convert.`);
    state.pack = pack;
    state.srcName = file.name.replace(/\.(circuitrhythmpack|zip)$/i, '');
    $('#project').innerHTML = choices.map((p) => `<option value="${p.slot}">${p.slot + 1}. ${esc(p.name || `Project ${p.slot + 1}`)}</option>`).join('');
    $('#projpick').hidden = false;
    $('#load-status').textContent = `${file.name}: ${choices.length} project${choices.length > 1 ? 's' : ''} with notes.`;
    chooseProject();
  } catch (e) {
    $('#load-status').textContent = e.message;
    $('#projpick').hidden = true; $('#step-layout').hidden = true; $('#step-build').hidden = true;
  }
}
$('#project').addEventListener('change', chooseProject);

function chooseProject() {
  state.entry = state.pack.projects[Number($('#project').value)];
  state.song = rhythmSong(state.pack, state.entry);
  state.groups = pairedGroups(8);
  $('#tempo').value = state.song.tempo;
  renderTracks();
  $('#step-layout').hidden = false;
  $('#step-build').hidden = false;
  clearResult();
}

// ---------- Step 2: tracks and groups ----------
function renderTracks() {
  const s = state.song;
  const sounds = s.tracks.map((_, t) => new Set(s.hits.filter((h) => h.track === t).map((h) => h.sound)).size);
  const perGroup = GROUPS.map((_, g) => s.tracks.reduce((n, _t, t) => n + (state.groups[t] === g ? sounds[t] : 0), 0));
  const pan = (p) => (p === 64 ? 'C' : p < 64 ? `L${64 - p}` : `R${p - 64}`);
  $('#tracks tbody').innerHTML = s.tracks.map((tr, t) => {
    const g = state.groups[t];
    const full = perGroup[g] > 12 ? ` <span class="r2e-over" title="More than 12 sounds in this group: the rest go to the group with most room">${perGroup[g]}/12</span>` : '';
    const opts = GROUPS.map((n, i) => `<option value="${i}"${i === g ? ' selected' : ''}>${n}</option>`).join('');
    return `<tr class="${sounds[t] ? '' : 'r2e-empty'}"><td>${esc(tr.name)}</td>
      <td class="c-num">${sounds[t] || '–'}</td><td class="c-num">${tr.level}</td><td class="c-num">${pan(tr.pan)}</td>
      <td class="c-num">${tr.reverb}</td><td class="c-num">${tr.delay}</td>
      <td><span class="simple-only">${GROUPS[g]}</span><select class="adv" data-track="${t}" aria-label="EP group for ${esc(tr.name)}">${opts}</select>${full}</td></tr>`;
  }).join('');
}
$('#tracks').addEventListener('change', (ev) => {
  const t = ev.target.dataset.track;
  if (t == null) return;
  state.groups[Number(t)] = Number(ev.target.value);
  renderTracks(); clearResult();
});
['#fx', '#pan', '#tempo', '#slot'].forEach((s) => $(s).addEventListener('change', clearResult));

// Save for: the EP-40 is tested; other models are experimental.
function showModel() {
  const m = MODELS[$('#model').value];
  $('#model-note').hidden = m.tested;
  $('#model-name').textContent = m.short;
  $('#model-memory').textContent = m.note;
  try { localStorage.setItem('circuitgm-r2e-model', $('#model').value); } catch { /* storage unavailable */ }
}
try { const k = localStorage.getItem('circuitgm-r2e-model'); if (k && MODELS[k]) $('#model').value = k; } catch { /* storage unavailable */ }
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

// ---------- Step 3: build ----------
function clearResult() {
  $('#summary').innerHTML = ''; $('#pads').hidden = true; $('#warnings').innerHTML = ''; $('#build-status').textContent = '';
}

$('#build').addEventListener('click', async () => {
  if (!state.template) { $('#build-status').textContent = 'The EP-40 template is still loading; try again in a moment.'; return; }
  $('#build').disabled = true;
  $('#build-status').textContent = 'Building…';
  try {
    const fx = $('#fx').value;
    const tempo = Number($('#tempo').value);
    const { blob, report } = await rhythmToEP(state.pack, state.entry, state.template, {
      groups: state.groups,
      fx: fx === 'auto' ? undefined : fx,
      pan: $('#pan').value === 'off' ? false : undefined,
      tempo: tempo && Math.abs(tempo - state.song.tempo) > 1e-6 ? tempo : undefined,
      firstSlot: Number($('#slot').value) || 900,
      deviceSounds: state.device ?? undefined,
      model: $('#model').value,
    });
    const name = `${(state.entry.name || state.srcName || 'Rhythm').replace(/[^\w .-]+/g, '_').trim()} ${report.model}.ppak`;
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    $('#build-status').textContent = `Downloaded ${name}.${report.tested ? '' : ` Saving for the ${report.model} is experimental: please report back whether it loads.`}`;
    showReport(report);
  } catch (e) {
    $('#build-status').textContent = `Could not build: ${e.message}`;
  } finally { $('#build').disabled = false; }
});

function showReport(r) {
  const mb = (r.sampleBytes / 1e6).toFixed(1);
  const fxName = { reverb: 'Reverb', delay: 'Delay', none: 'None' }[r.fx.effect];
  const groups = r.fx.groups.map((g) => `${g.group}: ${Math.round((g.send / 127) * 100)}`).join(' · ');
  const rows = [
    ['Saved for', `${esc(r.model)}${r.tested ? '' : ' (experimental)'}`],
    ['Song', `${esc(r.name)}, ${r.tempo} BPM`],
    ['Scenes', `${r.scenes} (${r.bars} bars), song mode ${r.song.join(' ')}`],
    ['Notes', r.notes],
    ['Sample memory needed', `<b>${mb} MB</b>${r.reused ? ` (${r.reused} sounds are already on your EP)` : ''}`],
    ['Sound slots', `${[...new Set(r.pads.map((p) => p.slot))].sort((a, b) => a - b).join(' ')}`],
    ['Master effect', `${fxName}${r.fx.effect !== 'none' ? `; FX amount per group (fader 0–100): ${groups}` : ''}`],
  ];
  $('#summary').innerHTML = `<dl class="r2e-summary">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`;
  const order = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '.', 'ENT'];
  const pads = [...r.pads].sort((a, b) => a.pad[0].localeCompare(b.pad[0]) || order.indexOf(a.pad.slice(1)) - order.indexOf(b.pad.slice(1)));
  $('#pads tbody').innerHTML = pads.map((p) => `<tr><td><b>${esc(p.pad.replace(/^([A-D])/, '$1 '))}</b></td><td>${p.track}</td><td>${esc(p.sample)}</td><td class="c-num">${p.slot}</td><td>${p.mode === 'key' ? 'key (cut or repitched)' : 'one-shot'}</td><td class="c-num">${p.pan ? (p.pan < 0 ? `L${-p.pan}` : `R${p.pan}`) : 'C'}</td></tr>`).join('');
  $('#pads').hidden = false;
  $('#warnings').innerHTML = r.warnings.map((w) => `<li>${esc(w)}</li>`).join('');
}
