// SPDX-License-Identifier: MPL-2.0
// Circuit2m8 page. The conversion is in c2m8-core.js and m8-song.js (tests/m8_check.mjs), the player and download in m8-page.js.
import { loadPack } from '../../../novation/circuit/js/pack.js';
import { setupMode } from '../../../novation/circuit/js/mode.js';
import { renderJobs } from '../../../novation/circuit/js/c2c/render.js?v=20261226ph';
import { analyse, wavInfo, planRenders, useRenders, MODES } from '../../../native-instruments/maschine/js/c2ms-core.js?v=20261224dc';
import { PPQ as CPPQ } from '../../../novation/circuit/js/song.js';
import * as S from '../../../akai/mpc/js/mpc-sounds.js?v=20261226f';
import * as C from './c2m8-core.js?v=20261229lv';
import { $, esc, some, say, PLAY_ICON, getSounds, getFile, Player, Buttons, playList, counts, download, title, breathe } from './m8-page.js?v=20261228e';

$('#version').textContent = `v${C.VERSION}`;
setupMode('c2m8');
const state = { pack: null, entry: null, wavs: new Map(), gm: null, muted: new Set(), cells: new Set(), progs: [], patch: new Set(), an: null, full: null, out: null };
const ready = getSounds().then((gm) => { state.gm = gm; });
ready.catch((e) => say('#load-status', e.message, true));
const player = new Player(), buttons = new Buttons(player, () => showTime(0)), stopAll = () => buttons.off(), info = (slot) => wavInfo(state.wavs.get(slot));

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
  Object.assign(state, { entry, muted: new Set(), cells: new Set(), progs: [], patch: new Set([0, 1]) });
  $('#order').value = 'auto'; $('#name').value = title(C.defaultName(state.pack, entry));
  $('#order-row').hidden = used < 2;
  await update();
}
$('#project').addEventListener('change', (ev) => pick(+ev.target.value));
['chords', 'effects'].forEach((id) => $(`#${id}`).addEventListener('change', () => update()));
$('#name').addEventListener('change', () => { $('#name').value = title($('#name').value); });
$('#order').addEventListener('change', () => { state.cells = new Set(); update(); });   // other columns

const fromPatch = (tr) => tr.kind === 'synth' && state.patch.has(tr.index) && tr.hits.length > 0;
function renderTracks(r) {
  $('#tracks tbody').innerHTML = r.groups.map((g, i) => {
    const tr = g.track, on = !state.muted.has(i), rendered = fromPatch(tr), n = g.notes.length;
    const sound = !n ? '<span class="m8-note">No notes</span>' : tr.gm
      ? `<select data-sound="${i}" aria-label="Sound for ${esc(tr.label)}">${tr.kind === 'synth' ? `<option value="patch"${rendered ? ' selected' : ''}>Its own patch: ${esc(tr.sound)}</option>` : ''}${state.gm.programs.map((p) => `<option value="${p.program}"${!rendered && p.program === g.prog ? ' selected' : ''}>${esc(S.programName(p))}</option>`).join('')}</select>`
      : `${esc([...new Set(g.blocks.map((b) => state.pack.samples[b.slot]?.name))].join(', '))}`;
    return `<tr${on && n ? '' : ' class="off"'}><td><input type="checkbox" data-on="${i}"${on ? ' checked' : ''}${n ? '' : ' disabled'} aria-label="Convert ${esc(tr.label)}"></td><td>${esc(tr.label)}</td><td>${n ? `<button class="playbtn" type="button" data-part="${i}" aria-label="Play ${esc(tr.label)}" title="Play this track alone">${PLAY_ICON}</button>` : ''}${sound}</td><td data-m8="${i}"></td><td>${tr.gm ? 'Notes' : MODES[tr.mode]}</td><td class="c-num">${n || ''}</td></tr>`;
  }).join('');
}
$('#tracks').addEventListener('change', (ev) => {
  const { on, sound } = ev.target.dataset, v = ev.target.value;
  if (on) { flip(state.muted, +on, !ev.target.checked); mutesChanged(); }
  if (sound) { if (v === 'patch') state.patch.add(+sound); else { state.patch.delete(+sound); state.progs[sound] = +v; } update(); }
});
$('#tracks').addEventListener('click', (ev) => { const b = ev.target.closest('[data-part]'); if (b) solo(b, +b.dataset.part); });

// ---------- the conversion: synths are rendered from their patches, so it takes a few seconds the first time ----------
// state.full has every track and plays the preview; state.out leaves out what is muted, and is what gets saved.
const cache = new Map();
let engine = null, turn = 0, later = 0;
const optsNow = () => ({ name: $('#name').value, progs: state.progs });
const convert = (an, renders, cellMutes, muted) => C.convert(an, C.tracksOf(an, info, state.gm, { ...optsNow(), renders, cellMutes }), { info, wav: (s) => state.wavs.get(s), get: getFile, gm: state.gm, muted, name: $('#name').value, chords: $('#chords').value, effects: $('#effects').checked });
async function update() {
  stopAll();
  clearTimeout(later);
  const mine = ++turn, kind = $('#order').value;
  if (!state.pack) return;
  state.out = state.full = null;
  $('#play').disabled = $('#build').disabled = true;
  say('#song-note', '');
  try {
    const an = analyse(state.pack, state.entry, kind === 'auto' ? {} : { orderKind: kind }), r = C.tracksOf(an, info, state.gm, optsNow());
    state.an = an;
    renderTracks(r);
    drawGrid(an, r);
    say('#play-status', 'Working out the sounds…');
    const jobs = planRenders(an, new Set(an.tracks.filter(fromPatch).map((t) => t.index)));
    let renders = null;
    if (jobs.length) {
      engine ??= await import('../../../novation/circuit/js/pw/engine.js?v=20261226ph');
      renders = useRenders(jobs, await renderJobs(jobs, { engine, cache, onProgress: (d, n) => { if (mine === turn) say('#play-status', `Rendering the synths from their patches: ${d} of ${n}…`); } }));
      if (mine !== turn) return;
    }
    const full = await convert(an, renders, null, new Set());
    if (mine !== turn) return;
    const sec = (tick) => ((tick / CPPQ) * 60) / full.arr.tempo, last = an.sections.at(-1);
    Object.assign(state, { renders, full, starts: an.sections.map((s) => sec(s.tick)), end: last ? sec(last.tick + last.length) : 0, from: new Map(full.arr.tracks.flatMap((t) => t.tracks.map((m) => [m, t.from]))) });
    for (const t of full.arr.tracks) $(`[data-m8="${t.from}"]`).textContent = t.tracks.map((x) => x + 1).join(', ');
    say('#play-status', '');
    showTime(0);
    $('#play').disabled = !full.arr.tracks.length;
    await remake();
  } catch (e) { if (mine === turn) say('#play-status', `Couldn't convert this project: ${e.message}`, true); }
}
/** The song to save: the full one, or built again without the muted parts. */
async function remake() {
  const mine = turn, now = ++remake.n;
  try {
    const made = state.muted.size || state.cells.size ? await convert(state.an, state.renders, state.cells, state.muted) : state.full;
    if (mine !== turn || now !== remake.n) return;
    state.out = made;
    const { arr } = made, any = arr.tracks.length > 0, warn = [...state.full.warnings];
    if (!any) warn.push(state.full.arr.tracks.length ? 'Everything is muted, so there is nothing to save.' : 'There are no notes to convert.');
    if (arr.stats.dropped) warn.push(`${some(arr.stats.dropped, 'note')} of ${arr.stats.notes.toLocaleString('en')} left out: an M8 track plays one note at a time. "Record them as samples" in step 2 (Advanced) keeps them.`);
    if (arr.stats.simplified) warn.push(`The song needs more than 128 instruments, so ${some(arr.stats.simplified, 'rarely used chord')} ${arr.stats.simplified === 1 ? 'plays' : 'play'} only the top note.`);
    $('#warnings').innerHTML = warn.map((w) => `<li>${esc(w)}</li>`).join('');
    say('#song-note', any ? counts(arr) : '');
    $('#build').disabled = !any;
  } catch (e) { if (mine === turn) say('#build-status', `Couldn't make the song: ${e.message}`, true); }
}
remake.n = 0;

// ---------- step 3: the song grid, as in Circuit2MPC: a column per scene as it plays, a row per track ----------
function flip(set, key, on = !set.has(key)) { if (on) set.add(key); else set.delete(key); }
function drawGrid(an, r) {
  const sound = (g) => esc(fromPatch(g.track) ? g.track.sound : g.sound);
  const label = (g, i) => `<div class="row-label" data-row="${i}"><button type="button" class="dot" style="--c:var(--ct${i + 1})" data-off="${i}"></button><span class="nm">${esc(g.track.label)}</span><span class="snd" title="${sound(g)}">${sound(g)}</span><button type="button" class="solo" data-solo="${i}"${g.notes.length ? '' : ' disabled'} title="Play this track alone" aria-label="Play ${esc(g.track.label)} alone">S</button></div>`;
  const col = (sc, si) => `<div class="col scene" data-col="${si}"><button type="button" class="hd go" data-from="${si}" title="Scene ${sc.scene + 1}: play from here" aria-label="Play from scene ${sc.scene + 1}, column ${si + 1}">${sc.scene + 1}</button><div class="hd">${Math.floor(sc.tick / (CPPQ * 4)) + 1}</div>${sc.cells.map((c, t) => (c
    ? `<button type="button" class="cell${c.label.length > 2 ? ' chain' : ''}" data-cell="${si}|${t}" data-what="${esc(r.groups[t].track.label)} in scene ${sc.scene + 1}: pattern ${c.label}, ${some(c.notes, 'note')}" data-notes="${c.notes}" style="--c:var(--ct${t + 1})">${c.label}</button>`
    : `<span class="cell empty" title="${esc(r.groups[t].track.label)} in scene ${sc.scene + 1}: muted by the scene"></span>`)).join('')}</div>`;
  $('#grid').innerHTML = `<div class="labels"><div class="row-label head">Scene</div><div class="row-label head">Bar</div>${r.groups.map(label).join('')}</div>${an.sections.map(col).join('')}`;
  paint();
}
/** Shows the mutes on the grid and in step 2, without drawing either again. */
function paint() {
  document.querySelectorAll('#grid [data-off]').forEach((b) => {
    const off = state.muted.has(+b.dataset.off), say1 = `${off ? 'Unmute' : 'Mute'} ${b.parentElement.querySelector('.nm').textContent} everywhere`;
    b.classList.toggle('off', off); b.title = `${say1} (preview and song)`; b.setAttribute('aria-label', say1);
  });
  document.querySelectorAll('#grid [data-cell]').forEach((b) => {
    const [, t] = b.dataset.cell.split('|'), row = state.muted.has(+t), muted = row || state.cells.has(b.dataset.cell);
    b.classList.toggle('muted', muted); b.classList.toggle('quiet', !muted && b.dataset.notes === '0');
    b.setAttribute('aria-pressed', String(!muted)); b.setAttribute('aria-label', `${b.dataset.what}${muted ? ', muted' : ''}`);
    b.title = `${b.dataset.what} (${row ? 'the whole track is muted' : muted ? 'muted: click to unmute' : 'click to mute here'})`;
  });
  document.querySelectorAll('#tracks [data-on]').forEach((e) => { if (e.disabled) return; e.checked = !state.muted.has(+e.dataset.on); e.closest('tr').classList.toggle('off', !e.checked); });
}
/** A mute is heard at once; the song to save is built again once the clicking stops. */
function mutesChanged() {
  paint();
  player.hush();
  if (!state.full) return;                          // still converting: update() picks the mutes up
  $('#build').disabled = true;
  remake.n++;
  clearTimeout(later);
  later = setTimeout(remake, 400);
}
$('#grid').addEventListener('click', (ev) => {
  const at = (k) => ev.target.closest(`[data-${k}]`)?.dataset[k], cell = at('cell'), off = at('off'), alone = at('solo'), from = at('from');
  if (off) { flip(state.muted, +off); mutesChanged(); }
  else if (cell) { if (!state.muted.has(+cell.split('|')[1])) { flip(state.cells, cell); mutesChanged(); } }
  else if (alone) solo(ev.target.closest('[data-solo]'), +alone);
  else if (from && state.full) playFrom(state.starts[from]);
});

// ---------- the preview ----------
const colAt = (t) => state.starts.findLastIndex((x) => x <= t + 0.01);
async function list() {
  await breathe();
  return (state.full.list ??= playList(state.full.arr).map((x) => ({ ...x, from: state.from.get(x.track), play: colAt(x.at) })));
}
const cellOff = (x) => state.cells.has(`${x.play}|${x.from}`);
const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
let nowCol = -1;
function showTime(t, col = -1) {
  const end = state.end ?? 0;
  $('#time').textContent = `${fmt(Math.min(t, end))} / ${fmt(end)}`;
  $('#bar span').style.width = `${end ? Math.min(100, (t / end) * 100) : 0}%`;
  if (col === nowCol) return;
  nowCol = col;
  document.querySelectorAll('#grid .col').forEach((c) => c.classList.toggle('now', +c.dataset.col === col));
  const c = $('#grid .col.now'), box = $('.gridwrap');
  if (!c) return;
  const a = c.getBoundingClientRect(), b = box.getBoundingClientRect(), left = $('#grid .labels').getBoundingClientRect().right;
  if (a.left < left || a.right > b.right) box.scrollLeft += a.left - Math.max(left, b.left) - 8;
}
const follow = (t) => showTime(t, colAt(t));
const playFrom = (from) => buttons.play($('#play'), list, { from, end: state.end + 0.5, onTime: follow, skip: (x) => state.muted.has(x.from) || cellOff(x), force: true });
async function solo(b, track) {
  if (!state.full) return;
  if (buttons.lit === b) { stopAll(); return; }
  const all = (await list()).filter((x) => x.from === track), first = all.find((x) => !cellOff(x));
  if (first) buttons.play(b, () => all, { from: first.at, onTime: follow, skip: cellOff });
}
$('#play').addEventListener('click', () => { if (buttons.lit === $('#play')) stopAll(); else if (state.full) playFrom(0); });
$('#bar').addEventListener('click', (ev) => { const b = $('#bar').getBoundingClientRect(); if (state.full && !$('#play').disabled) playFrom(((ev.clientX - b.left) / b.width) * state.end); });

// ---------- step 4 ----------
$('#build').addEventListener('click', async () => {
  const btn = $('#build');
  btn.disabled = true;
  say('#build-status', 'Making the song…');
  try {
    const cells = state.cells.size;
    say('#build-status', await download(state.out.arr, { title: $('#name').value, tool: 'Circuit2m8', version: C.VERSION, about: [`From project ${state.entry.slot + 1} of ${state.pack.name || 'a Circuit pack'}.`, ...(state.muted.size ? [`Muted on the page: ${[...state.muted].map((t) => state.an.tracks[t].label).join(', ')}.`] : []), ...(cells ? [`${some(cells, 'cell')} of the song grid muted on the page.`] : []), 'General MIDI sounds, where used: from GeneralUser GS by S. Christian Collins (licence beside this file).'] }));
  } catch (e) { say('#build-status', `Couldn't make the song: ${e.message}`, true); }
  btn.disabled = false;
});
