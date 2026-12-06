// EP2Move page: load a .ppak, show the Move tracks and Sets, download the .ablbundles.
import { readProject, planMove, buildSets, songMap, soundIndex, setGmNames, VERSION } from './ep2move.js?v=20261206e2mv02';
import { MODELS } from '../../ep_gm/js/epmodels.js?v=20261204c';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const M2M = window.M2M, MANIFEST = window.M2M_MANIFEST;
$('#version').textContent = VERSION;

const state = { proj: null, plan: null, name: '', index: soundIndex(), built: null };
Promise.all([
  fetch('../../ep_gm/data/epgm-manifest.json').then((r) => r.json()),
  fetch('../../ep_gm/data/epgm-drums.json').then((r) => r.json()),
]).then(([m, d]) => { state.index = soundIndex(m, d); if (state.proj) replan(); }).catch(() => {});

// MoveGM from this site (as MIDI2Move does).
const SITE_PACK = new URL('../pack/MoveGM/', location.href).href;
const lib = {
  manifest: MANIFEST,
  loadPreset: M2M.loadPresetFrom(async (rel) => {
    const r = await fetch(SITE_PACK + rel.split('/').map(encodeURIComponent).join('/'));
    if (!r.ok) throw new Error(`Couldn't load ${rel} from the site (${r.status})`);
    return new Uint8Array(await r.arrayBuffer());
  }),
};
setGmNames(new Map(MANIFEST.programs.map((p) => [p.program + 1, p.name])));

const drop = $('#drop');
['dragover', 'dragenter'].forEach((e) => drop.addEventListener(e, (ev) => { ev.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach((e) => drop.addEventListener(e, () => drop.classList.remove('over')));
drop.addEventListener('drop', (ev) => { ev.preventDefault(); if (ev.dataTransfer.files[0]) loadFile(ev.dataTransfer.files[0]); });
$('#file').addEventListener('change', (ev) => { if (ev.target.files[0]) loadFile(ev.target.files[0]); });
$('#gmsounds').addEventListener('change', replan);
$('#fullbackup').addEventListener('change', replan);
$('#setname').addEventListener('input', () => { state.built = null; renderSets(); });

async function loadFile(file) {
  const st = $('#load-status');
  st.textContent = 'Reading…'; st.classList.remove('error');
  try {
    const proj = await readProject(await file.arrayBuffer());
    state.proj = proj;
    state.name = file.name.replace(/\.ppak$/i, '').replace(/^EP-\d+_[A-Z0-9]+_/, '').slice(0, 40);
    $('#setname').value = state.name;
    st.textContent = '';
    const model = MODELS[proj.model]?.short ?? proj.meta?.device_name ?? 'EP';
    const nPat = [...proj.patterns.values()].filter((p) => p.notes.length).length;
    const nScenes = proj.scenes.filter((s) => s.some((x) => x)).length;
    $('#source').innerHTML = `<dl class="e2mv-summary">
      <dt>Project</dt><dd>${esc(file.name)}</dd>
      <dt>Saved from</dt><dd>${esc(model)}${proj.meta?.device_version ? ` (OS ${esc(proj.meta.device_version)})` : ''}</dd>
      <dt>Tempo</dt><dd>${+proj.tempo.toFixed(2)} BPM</dd>
      <dt>Patterns</dt><dd>${nPat} with notes, in ${nScenes} scene${nScenes === 1 ? '' : 's'}</dd>
      <dt>Song mode</dt><dd>${proj.song.length ? `${proj.song.length} steps: ${proj.song.join(' ')}` : 'not used'}</dd>
      <dt>Samples</dt><dd>${proj.sounds.size} in the backup</dd></dl>`;
    replan();
  } catch (e) {
    st.textContent = `Couldn't read that file: ${e.message}`; st.classList.add('error');
    $('#step-tracks').hidden = $('#step-build').hidden = true;
  }
}

const movePad = (n) => `Move pad ${n - 35}`;
const KIND = { drums: 'Drum track', instrument: 'Instrument track', free: 'Empty' };

function replan() {
  if (!state.proj) return;
  state.plan = planMove(state.proj, { index: state.index, gmSounds: $('#gmsounds').checked, fullBackup: $('#fullbackup').checked });
  state.built = null;
  const tb = $('#tracks tbody');
  tb.innerHTML = '';
  for (const t of state.plan.tracks) {
    const from = t.group == null ? '–' : `Group ${'ABCD'[t.group]}${t.moved ? ` (pad ${esc(t.pads[0].pad.replace(/ /g, ''))})` : ''}`;
    let what = KIND[t.kind];
    if (t.kind === 'instrument') {
      const x = t.pads[0];
      what += x.useGm ? `: MoveGM ${esc(t.name.replace(/^\S+ /, ''))}` : `: the EP sample "${esc(x.sample)}" across the keyboard`;
    }
    const pads = t.kind === 'drums'
      ? `<ul class="e2mv-pads">${t.pads.map((x) => `<li>${esc(x.pad.replace(/ /g, ''))} → ${x.movePads.map(movePad).join(', ')}: ${esc(x.useGm ? `MoveGM ${String(x.gmProgram).padStart(3, '0')} ${MANIFEST.programs[x.gmProgram - 1]?.name ?? ''}` : x.sample)}${x.hit ? (x.idle ? ' <span class="hint inline">(no notes)</span>' : '') : ' <span class="hint inline">(pitched)</span>'}${!x.hasSample && !x.useGm ? ' <span class="hint inline">(not in the backup)</span>' : ''}</li>`).join('')}</ul>`
      : t.kind === 'instrument' ? `${esc(t.pads[0].pad.replace(/ /g, ''))}, ${t.pads[0].count} notes` : '';
    const tr = document.createElement('tr');
    tr.innerHTML = `<td><b>Track ${t.index + 1}</b>${t.name ? `<br><span class="hint inline">${esc(t.name)}</span>` : ''}</td><td>${from}</td><td><span class="e2mv-kind">${what}</span></td><td>${pads}</td>`;
    tb.append(tr);
  }
  $('#step-tracks').hidden = $('#step-build').hidden = false;
  const p = state.plan;
  const nScenes = p.windows.length;
  $('#summary').innerHTML = `<dl class="e2mv-summary"><dt>Move scenes</dt><dd>${nScenes} (from ${new Set(p.windows.map((w) => w.scene)).size} EP scene${p.windows.length === 1 ? '' : 's'})</dd><dt>Move Sets</dt><dd>${p.sets.length} (8 scenes each at most)</dd></dl>`;
  const letters = 'ABCDEFGH';
  $('#order').innerHTML = songMap(p).map((s) => `<b title="EP scene ${s.scene}: Set ${s.set + 1}, Move scene ${s.slot + 1}${s.parts > 1 ? ` and the next ${s.parts - 1}` : ''}">${s.scene}${p.sets.length > 1 ? ` · ${s.set + 1}` : ''}${letters[s.slot] ?? s.slot + 1}${s.parts > 1 ? '+' : ''}</b>`).join('');
  const wl = $('#warnings');
  wl.innerHTML = p.warnings.map((w) => `<li>${esc(w)}</li>`).join('');
  renderSets();
}

const setFile = (i) => {
  const base = ($('#setname').value.trim() || state.name || 'EP project').replace(/[\\/:*?"<>|]+/g, ' ');
  return base + (state.plan.sets.length > 1 ? ` (${i + 1} of ${state.plan.sets.length})` : '') + '.ablbundle';
};

function renderSets() {
  if (!state.plan) return;
  const tb = $('#sets tbody');
  tb.innerHTML = '';
  const letters = 'ABCDEFGH';
  state.plan.sets.forEach((ws, i) => {
    const b = state.built?.[i];
    const tr = document.createElement('tr');
    tr.innerHTML = `<td>${esc(setFile(i))}</td><td>${ws.map((w, k) => `${letters[k] ?? k + 1}: scene ${w.scene}${w.parts > 1 ? ` bars ${w.bar0 + 1}–${w.bar0 + w.bars}` : ''}`).join(' · ')}</td><td class="c-num">${b ? `${(b.zip.length / 1e6).toFixed(1)} MB` : ''}</td><td><button class="btn primary" type="button">Download</button></td>`;
    tr.querySelector('button').addEventListener('click', () => download(i));
    tb.append(tr);
  });
}

async function build() {
  if (state.built) return state.built;
  const st = $('#build-status');
  st.textContent = 'Building…'; st.classList.remove('error');
  const prefix = ($('#setname').value.trim() || state.name || 'EP').slice(0, 16);
  state.built = await buildSets(state.proj, state.plan, lib, { samplePrefix: prefix });
  const notes = state.built.flatMap((b) => b.warnings);
  st.textContent = notes.length ? notes.join(' ') : '';
  renderSets();
  return state.built;
}

async function download(i) {
  try {
    const sets = await build();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([sets[i].zip], { type: 'application/octet-stream' }));
    a.download = setFile(i);
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  } catch (e) {
    const st = $('#build-status'); st.textContent = `Couldn't build the Set: ${e.message}`; st.classList.add('error');
  }
}
