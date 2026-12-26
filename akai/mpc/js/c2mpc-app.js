// SPDX-License-Identifier: MPL-2.0
// Circuit2MPC page. The conversion is in c2mpc-core.js and mpc-song.js (tests/mpc_check.mjs), the player and download in mpc-page.js.
import { loadPack } from '../../../novation/circuit/js/pack.js';
import { setupMode } from '../../../novation/circuit/js/mode.js';
import { renderJobs } from '../../../novation/circuit/js/c2c/render.js?v=20261202c2c2';
import { analyse, wavInfo, planRenders, useRenders, MODES } from '../../../native-instruments/maschine/js/c2ms-core.js?v=20261224dc';
import * as S from './mpc-sounds.js?v=20261226d';
import * as C from './c2mpc-core.js?v=20261226d';
import { timeline, usedParts } from './mpc-song.js?v=20261226d';
import { $, esc, some, say, PLAY_ICON, getSounds, getFile, Player, Buttons, drawMap, follower, showTarget, download } from './mpc-page.js?v=20261226d';

$('#version').textContent = `v${C.VERSION}`;
setupMode('c2mpc');
const state = { pack: null, entry: null, wavs: new Map(), gm: null, muted: new Set(), progs: [], patch: new Set(), an: null, song: null };
const ready = getSounds().then((gm) => { state.gm = gm; });
ready.catch((e) => say('#load-status', e.message, true));
const buttons = new Buttons(new Player()), stopAll = () => buttons.off(), info = (slot) => wavInfo(state.wavs.get(slot));

// ---------- step 1: the pack ----------
const zone = $('#drop'), input = $('#file');
['dragover', 'dragenter'].forEach((e) => zone.addEventListener(e, (ev) => { ev.preventDefault(); zone.classList.add('over'); }));
['dragleave', 'drop'].forEach((e) => zone.addEventListener(e, () => zone.classList.remove('over')));
zone.addEventListener('drop', (ev) => { ev.preventDefault(); if (ev.dataTransfer.files[0]) load(ev.dataTransfer.files[0]); });
input.addEventListener('change', () => { if (input.files[0]) load(input.files[0]); input.value = ''; });
async function load(file) {
  stopAll();
  say('#load-status', `Reading ${file.name}…`); say('#build-status', '');
  try {
    await ready;
    const pack = await loadPack(await file.arrayBuffer(), file.name), wavs = new Map(), full = pack.projects.filter((p) => !p.empty && !p.error);
    if (!full.length) throw new Error('no project in this pack has notes.');
    for (const s of pack.samples) if (s.present) wavs.set(s.slot, new Uint8Array(await pack.zip.get(s.url)()));
    Object.assign(state, { pack, wavs });
    $('#project').innerHTML = full.map((p) => `<option value="${p.slot}">${p.slot + 1} ${esc(p.name || `Project ${p.slot + 1}`)} (${Math.round(p.project.tempo)} BPM)</option>`).join('');
    say('#load-status', `${pack.info.label} pack${pack.name ? ` "${pack.name}"` : ''}, ${some(full.length, 'project')} with notes.`);
    document.querySelectorAll('.after-load').forEach((e) => { e.hidden = false; });
    zone.dispatchEvent(new CustomEvent('loaded', { detail: file.name }));   // js/loadstep.js
    await pick(full[0].slot);
  } catch (e) {
    state.pack = null; say('#load-status', `Couldn't read ${file.name}: ${e.message}`, true);
    document.querySelectorAll('.after-load').forEach((x) => { x.hidden = true; });
  }
}

// ---------- step 2: the project and its tracks ----------
async function pick(slot) {
  const entry = state.pack.projects[slot], used = entry.project.scenes.filter((s, i) => i === 0 || s.flags !== 0).length;
  Object.assign(state, { entry, muted: new Set(), progs: [], patch: new Set([0, 1]) });
  $('#order').value = 'auto'; $('#name').value = C.defaultName(state.pack, entry).slice(0, 32);
  $('#order-row').hidden = used < 2;
  await update();
}
$('#project').addEventListener('change', (ev) => pick(+ev.target.value));
['order', 'name'].forEach((id) => $(`#${id}`).addEventListener('change', () => update()));
document.querySelectorAll('input[name=target]').forEach((e) => e.addEventListener('change', () => { if (state.song) target(); }));

const fromPatch = (tr) => tr.kind === 'synth' && state.patch.has(tr.index) && tr.hits.length > 0;
function renderTracks(r) {
  $('#tracks tbody').innerHTML = r.groups.map((g, i) => {
    const tr = g.track, on = !state.muted.has(i), rendered = fromPatch(tr), n = g.notes.length;
    const sound = !n ? '<span class="mpc-note">No notes</span>' : tr.gm
      ? `<select data-sound="${i}" aria-label="Sound for ${esc(tr.label)}">${tr.kind === 'synth' ? `<option value="patch"${rendered ? ' selected' : ''}>Its own patch: ${esc(tr.sound)}</option>` : ''}${state.gm.programs.map((p) => `<option value="${p.program}"${!rendered && p.program === g.prog ? ' selected' : ''}>${esc(S.programName(p))}</option>`).join('')}</select>`
      : `${esc([...new Set(g.blocks.map((b) => state.pack.samples[b.slot]?.name))].join(', '))}`;
    return `<tr${on && n ? '' : ' class="off"'}><td><input type="checkbox" data-on="${i}"${on ? ' checked' : ''}${n ? '' : ' disabled'} aria-label="Convert ${esc(tr.label)}"></td><td>${esc(tr.label)}</td><td>${n ? `<button class="playbtn" type="button" data-part="${i}" aria-label="Play ${esc(tr.label)}" title="Play this track alone">${PLAY_ICON}</button>` : ''}${sound}</td><td>${tr.gm ? 'Notes' : MODES[tr.mode]}</td><td class="c-num">${n || ''}</td></tr>`;
  }).join('');
}
$('#tracks').addEventListener('change', (ev) => {
  const { on, sound } = ev.target.dataset, v = ev.target.value;
  if (on) { if (ev.target.checked) state.muted.delete(+on); else state.muted.add(+on); }
  if (sound) { if (v === 'patch') { state.patch.add(+sound); } else { state.patch.delete(+sound); state.progs[sound] = +v; } }
  update();
});
$('#tracks').addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-part]');
  if (b && state.song) { const list = timeline(state.song).list.filter((x) => x.track === +b.dataset.part); buttons.play(b, () => list, { from: list[0]?.at ?? 0 }); }
});

// ---------- the conversion: synths are rendered from their patches, so it takes a few seconds the first time ----------
const cache = new Map();
let engine = null, turn = 0;
async function update() {
  stopAll();
  const mine = ++turn, kind = $('#order').value;
  if (!state.pack) return;
  state.song = null;
  $('#play').disabled = $('#build').disabled = true;
  say('#target-note', '');
  try {
    const an = analyse(state.pack, state.entry, kind === 'auto' ? {} : { orderKind: kind }), opts = { name: $('#name').value, progs: state.progs };
    renderTracks(C.tracksOf(an, info, state.gm, opts));
    say('#play-status', 'Working out the sounds…');
    const jobs = planRenders(an, new Set(an.tracks.filter((t) => fromPatch(t) && !state.muted.has(t.index)).map((t) => t.index)));
    let renders = null;
    if (jobs.length) {
      engine ??= await import('../../../novation/circuit/js/pw/engine.js?v=20261202ch');
      renders = useRenders(jobs, await renderJobs(jobs, { engine, cache, onProgress: (d, n) => { if (mine === turn) say('#play-status', `Rendering the synths from their patches: ${d} of ${n}…`); } }));
      if (mine !== turn) return;
    }
    const r = C.tracksOf(an, info, state.gm, { ...opts, renders }), { song, warnings } = await C.buildSong(an, r, { info, wav: (s) => state.wavs.get(s), get: getFile, gm: state.gm, muted: state.muted, name: $('#name').value });
    if (mine !== turn) return;
    state.song = song;
    const any = usedParts(song).length > 0;
    $('#warnings').innerHTML = [...warnings, ...(any ? [] : ['There are no notes to convert.'])].map((w) => `<li>${esc(w)}</li>`).join('');
    say('#play-status', any ? `${some(song.sequences.length, 'scene')} as ${song.sequences.length === 1 ? 'a sequence' : 'sequences'}, at ${song.tempo} BPM.` : '');
    drawMap(song, (x) => song.sequences[x.sequence].name);
    $('#play').disabled = !any;
    if (any) target();
  } catch (e) { if (mine === turn) say('#play-status', `Couldn't convert this project: ${e.message}`, true); }
}
function target() { $('#build').disabled = !showTarget(state.song).ok; }

// ---------- steps 3 and 4 ----------
const playFrom = (at) => { const tl = timeline(state.song); buttons.play($('#play'), () => tl.list, { from: tl.starts[at].at, end: tl.end + 0.5, onTime: follower(state.song), force: true }); };
$('#play').addEventListener('click', () => { if (buttons.lit === $('#play')) stopAll(); else playFrom(0); });
$('#map').addEventListener('click', (ev) => { const b = ev.target.closest('[data-at]'); if (b && state.song) playFrom(+b.dataset.at); });
$('#build').addEventListener('click', async () => {
  const btn = $('#build');
  btn.disabled = true;
  say('#build-status', 'Making the project…');
  try {
    say('#build-status', await download(state.song, showTarget(state.song), { tool: 'Circuit2MPC', version: C.VERSION, about: [`From project ${state.entry.slot + 1} of ${state.pack.name || 'a Circuit pack'}.`, 'General MIDI sounds, where used: MPC_GM, from GeneralUser GS by S. Christian Collins (licence beside this file).'] }));
  } catch (e) { say('#build-status', `Couldn't make the project: ${e.message}`, true); }
  btn.disabled = false;
});
