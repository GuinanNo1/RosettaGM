// MIDI2Maschine page: a Standard MIDI File -> a Maschine+ project (zip with Projects/<name>.mxprj).
// The writer is maschinegm/js/m2ms-core.js (also run by maschinegm/tests/m2ms_check.mjs); the
// template, its byte map and the MaschineGM sounds' zones are in maschinegm/data/.
import { parseMidi, GM_NAMES } from '../../../circuitgm/js/midifile.js';
import { writeZipDeflate } from '../../../circuitgm/js/vendor/zip.js';
import { arrange, buildProject, soundsUsed, VERSION } from '../m2ms-core.js?v=20261208b';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const state = { song: null, file: '', choices: {}, data: null };
const showSteps = (on) => document.querySelectorAll('.after-load').forEach((e) => { e.hidden = !on; });
$('#version').textContent = `v${VERSION}`;

// The template, its byte map and the sounds' zones, fetched once.
function data() {
  state.data ??= Promise.all([
    fetch('../data/m2m-template.mxprj?v=20261208b').then((r) => { if (!r.ok) throw new Error('template: ' + r.status); return r.arrayBuffer(); }),
    fetch('../data/m2m-plan.json?v=20261208b').then((r) => r.json()),
    fetch('../data/mgm-zones.json?v=20261208b').then((r) => r.json()),
  ]).then(([t, plan, zones]) => ({ template: new Uint8Array(t), plan, zones }));
  return state.data;
}
data().catch(() => {});

// ---------- Step 1: the MIDI file ----------
const drop = $('#drop');
['dragover', 'dragenter'].forEach((e) => drop.addEventListener(e, (ev) => { ev.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach((e) => drop.addEventListener(e, () => drop.classList.remove('over')));
drop.addEventListener('drop', (ev) => { ev.preventDefault(); if (ev.dataTransfer.files[0]) load(ev.dataTransfer.files[0]); });
$('#file').addEventListener('change', (ev) => { if (ev.target.files[0]) load(ev.target.files[0]); });

async function load(file) {
  $('#load-status').textContent = `Reading ${file.name}…`;
  try {
    const song = parseMidi(await file.arrayBuffer());
    await data();
    if (!song.sources.some((s) => s.notes.length)) throw new Error('This MIDI file has no notes.');
    state.song = song;
    state.file = file.name;
    state.choices = {};
    $('#name').value = file.name.replace(/\.(mid|midi|rmi|kar)$/i, '').replace(/[\\/:*?"<>|]/g, '_').slice(0, 60);
    $('#load-status').textContent = '';
    render();
    showSteps(true);
  } catch (e) {
    $('#load-status').textContent = `Couldn't read ${file.name}: ${e.message}`;
    showSteps(false);
  }
}

// Sound choices: the GM drum kit, then the 128 GM programs (those in the pack).
function soundOptions(zones, key) {
  return Object.keys(zones).sort((a, b) => a - b)
    .map((k) => `<option value="${k}"${k === key ? ' selected' : ''}>${esc(zones[k].name)}</option>`).join('');
}

async function render() {
  const { plan, zones } = await data();
  const r = arrange(state.song, plan, zones, state.choices);
  const s = state.song;
  const progs = {};
  for (const src of s.sources) if (!(src.channel in progs)) progs[src.channel] = src.program;
  $('#source').innerHTML = `<dl class="r2e-summary">
    <dt>File</dt><dd>${esc(state.file)}</dd>
    <dt>Tempo</dt><dd>${r.tempo.toFixed(1)} BPM${s.tempoChanges ? ` (${s.tempoChanges} tempo change${s.tempoChanges > 1 ? 's' : ''} not carried)` : ''}</dd>
    <dt>Length</dt><dd>${r.bars} bar${r.bars > 1 ? 's' : ''} of 4/4${s.timeSig.num !== 4 || s.timeSig.den !== 4 ? ` (the file is in ${s.timeSig.num}/${s.timeSig.den}; Maschine counts bars of 4/4)` : ''}</dd>
    <dt>Parts</dt><dd>${r.parts.length} of ${new Set(s.sources.filter((x) => x.notes.length).map((x) => x.channel)).size} MIDI channel(s)</dd></dl>`;
  $('#map tbody').innerHTML = r.parts.map((p) => {
    const gm = p.ch === 9 ? 'Drums' : `${progs[p.ch] + 1} ${GM_NAMES[progs[p.ch]] ?? ''}`;
    return `<tr><td><span class="gtag">${'ABCDEFGH'[p.group]}</span> <span class="short">${plan.groups[p.group].mode === 'clip' ? 'clip' : 'Pattern 1'}</span></td>
      <td>${p.ch + 1} <span class="short">${esc(gm)}</span></td>
      <td><select data-ch="${p.ch}" aria-label="MaschineGM sound for channel ${p.ch + 1}">${soundOptions(zones, p.key)}</select></td>
      <td class="c-num">${p.notes.length < p.total ? `${p.notes.length} of ${p.total}` : p.total}</td></tr>`;
  }).join('');
  $('#map tbody').querySelectorAll('select').forEach((sel) => sel.addEventListener('change', () => {
    state.choices[sel.dataset.ch] = sel.value;
    render();
  }));
  $('#warnings').innerHTML = r.warnings.map((w) => `<li>${esc(w)}</li>`).join('');
  $('#needed').innerHTML = soundsUsed(r).map((n) => `<b>${esc(n)}</b>`).join(', ');
  $('#build-status').textContent = '';
}

// ---------- Step 3: build and download ----------
$('#build').addEventListener('click', async () => {
  if (!state.song) return;
  const name = ($('#name').value.trim() || 'MIDI2Maschine').replace(/[\\/:*?"<>|]/g, '_');
  $('#build-status').textContent = 'Building…';
  try {
    const { template, plan, zones } = await data();
    const r = buildProject(template, plan, zones, state.song, { name, choices: state.choices });
    const readme = [
      `${name}: made by MIDI2Maschine ${VERSION} (RosettaGM) from ${state.file}.`,
      '',
      'Copy the Projects folder into your Maschine user folder (on the Maschine+ SD card:',
      'Native Instruments/Maschine 3/). The project uses these MaschineGM sounds, which must be in',
      'that folder\'s Sounds folder (each .mxsnd file with its "... Samples" folder):',
      '',
      ...soundsUsed(r).map((n) => `  ${n}`),
      '',
      'Groups:',
      ...r.parts.map((p) => `  ${'ABCDEFGH'[p.group]}: MIDI channel ${p.ch + 1} -> ${p.sound} (${p.notes.length} notes)`),
      ...(r.warnings.length ? ['', 'Warnings:', ...r.warnings.map((w) => `  ${w}`)] : []),
      '',
      'MaschineGM samples are rendered from GeneralUser GS by S. Christian Collins.',
      'Not affiliated with Native Instruments.',
      '',
    ].join('\r\n');
    const blob = await writeZipDeflate([
      { name: `Projects/${name}.mxprj`, data: r.bytes },
      { name: `${name} - read me.txt`, data: new TextEncoder().encode(readme) },
    ]);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${name} (MIDI2Maschine).zip`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    $('#build-status').textContent = `Saved ${a.download}: ${r.bars} bars, ${r.parts.length} group(s).`;
  } catch (e) {
    $('#build-status').textContent = `Couldn't build the project: ${e.message}`;
  }
});
