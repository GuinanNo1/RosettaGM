// Maschine2MIDI page: a Maschine 2 project (.mxprj) -> a Standard MIDI File, in the browser.
// Reading is maschinegm/js/mxprj.js; the conversion is maschinegm/js/maschine2midi.js (both also
// used by the Node tests in maschinegm/tests/).
import { readMxprj } from '../mxprj.js?v=20261207a';
import { projectToMidi, planSounds, patternsOutsideScenes, GM_DRUMS, VERSION } from '../maschine2midi.js?v=20261207a';
import { GM_NAMES } from '../../../circuitgm/js/midifile.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const state = { proj: null, name: '', map: {}, plan: [] };

$('#version').textContent = `v${VERSION}`;

// ---------- Step 1: the project ----------
const drop = $('#drop');
['dragover', 'dragenter'].forEach((e) => drop.addEventListener(e, (ev) => { ev.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach((e) => drop.addEventListener(e, () => drop.classList.remove('over')));
drop.addEventListener('drop', (ev) => { ev.preventDefault(); if (ev.dataTransfer.files[0]) loadFile(ev.dataTransfer.files[0]); });
$('#file').addEventListener('change', (ev) => { if (ev.target.files[0]) loadFile(ev.target.files[0]); });

const usedScenes = (proj) => (proj.scenes ?? []).filter((s) => s.clips.some((c) => proj.groups[c.group]?.patterns[c.pattern]?.notes.length));

// The version chunk keeps the Maschine version a project (or the expansion it came from) was made
// with; archive version 20 shows a save by Maschine 3 (desktop, or a Maschine+ on OS 2 and later).
function savedWith(proj) {
  const v = proj.maschineVersion || 'unknown version';
  if (proj.archiveVersion >= 20 && !/^3\./.test(v)) return `Maschine 3 (the project was made with Maschine ${v})`;
  return `Maschine ${v}`;
}

async function loadFile(file) {
  $('#load-status').textContent = `Reading ${file.name}…`;
  $('#source').innerHTML = '';
  try {
    if (/\.mprj$/i.test(file.name)) throw new Error('This is a Maschine 1 project (.mprj). Maschine2MIDI reads Maschine 2 projects (.mxprj): open it in Maschine 2 and save it again.');
    const proj = readMxprj(await file.arrayBuffer());
    state.proj = proj;
    state.name = file.name.replace(/\.mxprj$/i, '');
    state.map = {};
    const patterns = proj.groups.reduce((n, g) => n + g.patterns.filter((p) => p.notes.length).length, 0);
    const notes = proj.groups.reduce((n, g) => n + g.patterns.reduce((m, p) => m + p.notes.length, 0), 0);
    const scenes = usedScenes(proj);
    const rows = [
      ['Saved with', esc(savedWith(proj))],
      ['Project', esc(proj.name || state.name)],
      ['Tempo', proj.tempo ? `${Math.round(proj.tempo * 100) / 100} BPM` : 'not found (120 BPM used)'],
      ['Groups', proj.groups.map((g) => esc(g.name ? `${g.label} ${g.name}` : g.label)).join(', ') || 'none'],
      ['Patterns with notes', `${patterns} (${notes} notes)`],
      ['Scenes that play', scenes.length ? scenes.map((s) => esc(s.name)).join(', ') : 'none'],
    ];
    $('#source').innerHTML = `<dl class="r2e-summary">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`;
    if (!notes) {
      $('#load-status').textContent = `${file.name} read, but its patterns have no notes, so there's nothing to put in a MIDI file.`;
      $('#step-build').hidden = true;
      return;
    }
    // Song shape: scenes when the project uses two or more and they cover its patterns; else every pattern.
    const left = patternsOutsideScenes(proj).length;
    $('#layout').value = scenes.length >= 2 || (scenes.length === 1 && !left) ? 'scenes' : 'patterns';
    $('#layout-hint').textContent = scenes.length
      ? `This project has ${scenes.length} scene${scenes.length > 1 ? 's' : ''} that play${scenes.length > 1 ? '' : 's'} something${left ? `, and ${left} pattern${left > 1 ? 's' : ''} with notes in no scene` : ''}.`
      : 'This project has no scenes that play anything, so every pattern plays, pattern row by pattern row.';
    $('#load-status').textContent = `${file.name} read.`;
    $('#step-build').hidden = false;
    showPlan();
    preview();
  } catch (e) {
    console.error(e);
    $('#load-status').textContent = e.message;
    $('#step-build').hidden = true;
  }
}

// ---------- Step 2: convert ----------
const opts = () => ({ layout: $('#layout').value, name: state.proj.name || state.name, map: state.map });
$('#layout').addEventListener('change', preview);

// ---------- Sound by sound ----------
const progName = (n) => `${String(n).padStart(3, '0')} ${GM_NAMES[n - 1]}`;
// The sound's current choice: the page's, else the plan's.
const current = (x) => state.map[x.key] ?? (x.kind === 'drum' ? { drum: x.drum } : x.kind === 'kit' ? { kit: true } : { program: x.program });
const kindOf = (c) => (c.kit ? 'kit' : c.drum != null ? 'drum' : 'melodic');
function soundOptions(x, c) {
  if (c.kit) return '<option value="">Keeps its own notes</option>';
  if (c.drum != null) return Object.entries(GM_DRUMS).map(([n, name]) => `<option value="d${n}"${Number(n) === c.drum ? ' selected' : ''}>${n} ${esc(name)}</option>`).join('');
  return `<option value="p"${!c.program ? ' selected' : ''}>No program change</option>`
    + GM_NAMES.map((_, k) => `<option value="p${k + 1}"${k + 1 === c.program ? ' selected' : ''}>${esc(progName(k + 1))}</option>`).join('');
}
function how(x) {
  if (state.map[x.key]) return ['your pick', true];
  if (x.kind === 'kit') return ['Battery kit', false];
  if (x.kind === 'drum') return [x.guessed ? 'guessed from the name' : 'free drum note', false];
  if (x.program) return ['guessed from the name', false];
  return [/\[\d+\]/.test(x.name) ? 'loop: no program' : 'no guess', false];
}
function showPlan() {
  state.plan = planSounds(state.proj);
  $('#soundmap tbody').innerHTML = state.plan.map((x) => {
    const c = current(x);
    const k = kindOf(c);
    const [h, changed] = how(x);
    const detail = [x.plugin, ...(x.samples ?? []).slice(0, 2).map((p) => p.split(/[/\\]/).pop())].filter(Boolean).join(' · ');
    return `<tr data-key="${x.key}"><td>${esc(x.group)}</td>
      <td>${esc(x.name)}${detail ? `<br><span class="smp">${esc(detail)}</span>` : ''}</td>
      <td><select class="kind" aria-label="How ${esc(x.name)} plays">
        <option value="drum"${k === 'drum' ? ' selected' : ''}>Drum (channel 10)</option>
        <option value="melodic"${k === 'melodic' ? ' selected' : ''}>Instrument (own track)</option>
        ${x.kind === 'kit' ? `<option value="kit"${k === 'kit' ? ' selected' : ''}>Drum kit (its own notes)</option>` : ''}
      </select></td>
      <td><select class="sound" aria-label="General MIDI sound for ${esc(x.name)}"${c.kit ? ' disabled' : ''}>${soundOptions(x, c)}</select></td>
      <td class="how${changed ? ' changed' : ''}">${h}</td></tr>`;
  }).join('');
}
const planOf = (key) => state.plan.find((x) => x.key === key);
$('#soundmap').addEventListener('change', (ev) => {
  const tr = ev.target.closest('tr');
  if (!tr) return;
  const x = planOf(tr.dataset.key);
  if (ev.target.classList.contains('kind')) {
    const k = ev.target.value;
    if (k === 'kit') state.map[x.key] = { kit: true };
    else if (k === 'drum') state.map[x.key] = { drum: x.drum ?? 38 };
    else state.map[x.key] = { program: x.program ?? null };
  } else {
    const v = ev.target.value;
    state.map[x.key] = v.startsWith('d') ? { drum: Number(v.slice(1)) } : { program: v.length > 1 ? Number(v.slice(1)) : null };
  }
  // A pick that matches the plan isn't a change.
  const m = state.map[x.key];
  const same = (m.kit && x.kind === 'kit') || (m.drum != null && m.drum === x.drum && x.kind === 'drum')
    || ('program' in m && x.kind === 'melodic' && (m.program ?? null) === (x.program ?? null));
  if (same) delete state.map[x.key];
  showPlan();
  preview();
});
$('#reset-map').addEventListener('click', () => { state.map = {}; showPlan(); preview(); });

// The converter takes { drum } or { program }; a kit pick means "back to the plan's kit".
const mapForConverter = () => Object.fromEntries(Object.entries(state.map).filter(([, m]) => !m.kit));

function preview() {
  if (!state.proj) return;
  let r;
  try {
    r = projectToMidi(state.proj, { ...opts(), map: mapForConverter() });
  } catch (e) {
    console.error(e);
    $('#build-status').textContent = e.message;
    return;
  }
  const total = Math.round(r.beats * 60 / (state.proj.tempo || 120));
  const mins = Math.floor(total / 60), secs = total % 60;
  $('#summary').innerHTML = `<dl class="r2e-summary">
    <dt>Song</dt><dd>${r.order.length} section${r.order.length === 1 ? '' : 's'}: ${r.order.map((s) => esc(s.name)).join(', ')}</dd>
    <dt>Length</dt><dd>${Math.round(r.beats / 4)} bars, ${mins}:${String(secs).padStart(2, '0')}</dd></dl>`;
  $('#tracks').hidden = !r.tracks.length;
  $('#tracks tbody').innerHTML = r.tracks.map((t) => {
    const inst = t.kind === 'drums' ? 'Drums' : t.gmProgram ? esc(progName(t.gmProgram)) : 'No program change';
    const sounds = t.kind === 'drums'
      ? t.sounds.map((s) => `${esc(s.name)} → ${s.drum == null ? 'own notes' : `${s.drum} ${esc(GM_DRUMS[s.drum] ?? '')}`}`).join('<br>')
      : t.sounds.map((s) => esc(s.name)).join(', ');
    return `<tr><td>${esc(t.name)}</td><td class="c-num">${t.ch}</td><td>${inst}</td><td>${sounds}</td><td class="c-num">${t.events.length}</td></tr>`;
  }).join('');
  $('#warnings').innerHTML = [...state.proj.warnings ?? [], ...r.warnings].map((w) => `<li>${esc(w)}</li>`).join('');
  $('#build-status').textContent = '';
}

$('#build').addEventListener('click', () => {
  if (!state.proj) return;
  try {
    const r = projectToMidi(state.proj, { ...opts(), map: mapForConverter() });
    const blob = new Blob([r.smf], { type: 'audio/midi' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${state.name}.mid`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    $('#build-status').textContent = `Saved ${a.download}.`;
  } catch (e) {
    console.error(e);
    $('#build-status').textContent = e.message;
  }
});
