// SPDX-License-Identifier: MPL-2.0
// Circuit2MiniTrax page. The conversion is in c2mt-core.js (tests/c2mt_check.mjs runs it), the .mtx file in mtx-format.js.
import { loadPack } from '../../../novation/circuit/js/pack.js';
import { renderSong, sceneOrder, usedScenes, defaultOrderKind, PPQ } from '../../../novation/circuit/js/song.js';
import { Player } from '../../../novation/circuit/js/player.js?v=20261203drum';
import { setupMode } from '../../../novation/circuit/js/mode.js';
import { VERSION, readEntry, usesDrum4, loadSamples, planPack, writePack, midiDefault } from './c2mt-core.js?v=20261224a';
import { emptyBase, cloneMtx } from './m2mt-core.js?v=20261224b';
import { readMtx, writeMtx, hasProject, bankOf, clearKits } from './mtx-format.js?v=20261224b';
import { toKnit, patchName } from './mtx-knit.js?v=20261224a';

const V = '20261224a';
const PLAY_ICON = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 1l9 5-9 5z"/></svg>';
const STOP_ICON = '<svg viewBox="0 0 12 12" aria-hidden="true"><rect x="2" y="2" width="8" height="8"/></svg>';
const COLOURS = ['--s1', '--s2', '--m1', '--m2'], NAMES = ['Synth 1', 'Synth 2', 'MIDI 1', 'MIDI 2'];
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const num = (n) => String(n).padStart(3, '0');
const list = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`);
const some = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
$('#version').textContent = `v${VERSION}`;
setupMode('c2mt');

const state = { pack: null, name: '', base: null, baseName: '', blank: null, picks: [null, null, null], entries: new Map(), rows: new Map(), plan: null };
const get = (f) => fetch(`../data/${f}?v=${V}`).then((r) => { if (!r.ok) throw new Error(`${f} could not be loaded; reload the page.`); return r; });
const ready = Promise.all([get('minitraxgm.json').then((r) => r.json()), get('minitraxgm-kit.json').then((r) => r.json()), get('minitrax-base.mtx').then((r) => r.arrayBuffer())])
  .then(([gm, kit, blank]) => { state.gm = gm; state.kit = kit; state.blank = readMtx(blank); state.kitBank = bankOf(state.blank); });
ready.catch((e) => fail('#load-status', e.message));
function fail(where, text) { const p = $(where); p.textContent = text; p.classList.add('error'); }
function say(where, text) { const p = $(where); p.textContent = text; p.classList.remove('error'); }

// ---------- one sound at a time ----------
const player = new Player();
let clip = null, lit = null, sampled = null;
function stopAll() {
  player.stop(); player.stopAudition();
  if (clip) { clip.pause(); clip = null; }
  if (lit) { lit.innerHTML = PLAY_ICON; lit.classList.remove('on'); }
  lit = null;
}
function light(btn) { stopAll(); lit = btn; btn.innerHTML = STOP_ICON; btn.classList.add('on'); }
player.onEnd = stopAll;
// The project as the Circuit plays it, on TracksDECK's browser synth and the pack's samples.
async function playProject(btn, e) {
  light(btn);
  if (sampled !== state.pack) {
    const map = new Map();
    for (const s of state.pack.samples) if (s.present) map.set(s.slot, new Uint8Array(await state.pack.zip.get(s.url)()).slice().buffer);
    await player.setDrumSamples(map); sampled = state.pack;
  }
  if (lit !== btn) return;
  const song = { ...e.song, scenes: e.parts.map((p) => ({ ...e.song.scenes[p.scene], chains: p.chains, mask: p.mute })) }, sec = 60 / e.tempo / PPQ;
  const r = renderSong(song, { order: e.parts.map((_, i) => i), sceneMutes: true });
  player.setProject(e.proj);
  await player.play(r.hits.map((h) => ({ t: h.tick * sec, d: h.dur * sec, track: h.track, note: h.note, vel: h.vel, part: h.sample, choke: h.track >= 4, auto: h.auto })), { length: r.length * sec });
}
const playBtn = (data, label) => `<button class="playbtn" type="button" ${data} aria-label="${esc(label)}" title="${esc(label)}">${PLAY_ICON}</button>`;

// ---------- step 1: the files ----------
function dropZone(zone, input, fn) {
  ['dragover', 'dragenter'].forEach((e) => zone.addEventListener(e, (ev) => { ev.preventDefault(); zone.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((e) => zone.addEventListener(e, () => zone.classList.remove('over')));
  zone.addEventListener('drop', (ev) => { ev.preventDefault(); if (ev.dataTransfer.files[0]) fn(ev.dataTransfer.files[0]); });
  input.addEventListener('change', () => { if (input.files[0]) fn(input.files[0]); });
}
const loaded = (zone, name) => $(zone).dispatchEvent(new CustomEvent('loaded', { detail: name }));   // js/loadstep.js

dropZone($('#drop'), $('#file'), async (file) => {
  stopAll();
  say('#load-status', `Reading ${file.name}…`); say('#build-status', '');
  try {
    await ready;
    const pack = await loadPack(await file.arrayBuffer(), file.name);
    if (pack.product !== 'circuit-tracks') throw new Error('this is a Circuit Rhythm pack. This page takes Circuit Tracks packs.');
    const full = pack.projects.filter((p) => p.project && !p.empty), broken = pack.projects.filter((p) => p.error);
    if (!full.length) throw new Error('no project in this pack has notes.');
    Object.assign(state, { pack, name: file.name.replace(/\.circuittrackspack$/i, ''), entries: new Map(), rows: new Map() });
    pickProjects(full);
    $('#source').innerHTML = `<dl class="m2mt-sum"><dt>Pack</dt><dd>${esc(pack.name || state.name)}</dd><dt>Projects</dt><dd>${full.length} with notes</dd></dl>`;
    say('#load-status', broken.length ? `${some(broken.length, 'project')} could not be read: ${list(broken.map((p) => p.slot + 1))}.` : '');
    document.querySelectorAll('.after-load').forEach((e) => { e.hidden = false; });
    loaded('#drop', file.name);
    await update(true);
  } catch (e) {
    state.pack = null; $('#source').innerHTML = ''; fail('#load-status', `Couldn't read ${file.name}: ${e.message}`);
    document.querySelectorAll('.after-load').forEach((x) => { x.hidden = true; });
  }
});
dropZone($('#drop-base'), $('#basefile'), async (file) => {
  say('#base-status', `Reading ${file.name}…`);
  try {
    await ready;
    const m = readMtx(await file.arrayBuffer()), n = bankOf(m).length, full = [0, 1, 2].filter((s) => hasProject(m, s)).map((s) => s + 1);
    state.base = m; state.baseName = file.name.replace(/\.mtx$/i, '');
    say('#base-status', `${full.length ? `Holds ${full.length > 1 ? 'projects' : 'project'} ${list(full)}` : 'Holds no projects'} and ${some(n, 'sample')}.${n ? '' : " If your FM-1 has samples, they aren't in this backup: restoring would replace them."}`);
    loaded('#drop-base', file.name);
  } catch (e) { state.base = null; state.baseName = ''; fail('#base-status', `Couldn't read ${file.name}: ${e.message}`); }
  if (state.pack) { pickProjects(state.pack.projects.filter((p) => p.project && !p.empty)); await update(true); }
});

// ---------- step 2: the projects ----------
// The pack's first projects go into the FM-1's empty ones.
function pickProjects(full) {
  let k = 0;
  state.picks = [0, 1, 2].map((s) => (state.base && hasProject(state.base, s) ? null : full[k] ? { slot: full[k++].slot, drum4: 'auto', sounds: [null, null, null, null], order: null } : null));
}
function entryOf(pick) {
  const key = `${pick.slot}:${pick.order}`;
  if (!state.entries.has(key)) state.entries.set(key, readEntry(state.pack, state.pack.projects[pick.slot], pick.order ?? undefined));
  return state.entries.get(key);
}
function renderProjects() {
  const full = state.pack.projects.filter((p) => p.project && !p.empty);
  $('#projects tbody').innerHTML = [0, 1, 2].map((s) => {
    const pick = state.picks[s], e = pick && entryOf(pick), keep = state.base && hasProject(state.base, s);
    const opts = `<option value="">${keep ? 'Keep the one in your backup' : 'Leave empty'}</option>${full.map((p) => `<option value="${p.slot}"${pick?.slot === p.slot ? ' selected' : ''}>${p.slot + 1} ${esc(p.name)}</option>`).join('')}`;
    const four = !e ? '' : usesDrum4(e) ? `<select data-drum4="${s}" aria-label="Drum 4 of project ${s + 1}">${[['auto', 'Automatic'], ['0', 'On Drum 1'], ['1', 'On Drum 2'], ['2', 'On Drum 3'], ['', 'Leave out']].map(([v, n]) => `<option value="${v}"${String(pick.drum4 ?? '') === v ? ' selected' : ''}>${n}</option>`).join('')}</select>` : '<span class="m2mt-note">Not used</span>';
    let order = '';
    if (e) {
      const used = usedScenes(e.song), chain = sceneOrder(e.song, 'chain'), kind = pick.order ?? defaultOrderKind(e.song), span = (l) => (l.length > 1 ? `${l.length} scenes` : 'scene ' + (l[0] + 1));
      order = used.length > 1 && used.join() !== chain.join() ? `<select data-order="${s}" aria-label="Scenes of project ${s + 1}"><option value="chain"${kind === 'chain' ? ' selected' : ''}>Saved chain (${span(chain)})</option><option value="used"${kind === 'used' ? ' selected' : ''}>All ${used.length} scenes</option></select>` : some(e.parts.length, 'scene');
    }
    return `<tr><td>${s + 1}</td><td>${e ? playBtn(`data-play="${s}"`, `Play ${e.name} as on the Circuit`) : ''}<select data-slot="${s}" aria-label="Project ${s + 1} on the FM-1">${opts}</select></td><td>${e ? e.tempo : ''}</td><td>${order}</td><td>${four}</td></tr>`;
  }).join('');
}
$('#projects').addEventListener('change', (ev) => {
  const d = ev.target.dataset, v = ev.target.value;
  if (d.slot) state.picks[d.slot] = v === '' ? null : { slot: +v, drum4: 'auto', sounds: [null, null, null, null], order: null };
  if (d.drum4) state.picks[d.drum4].drum4 = v === 'auto' ? v : v === '' ? null : +v;
  if (d.order) state.picks[d.order].order = v;
  update(true);
});
$('#projects').addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-play]');
  if (b) { if (lit === b) stopAll(); else playProject(b, entryOf(state.picks[b.dataset.play])).catch(stopAll); }
});

// ---------- step 3: the sounds ----------
function renderSounds() {
  $('#sounds tbody').innerHTML = [0, 1, 2].flatMap((s) => {
    const pick = state.picks[s], e = pick && entryOf(pick);
    if (!e) return [];
    const on = [0, 1, 2, 3].filter((t) => e.hits[t]);
    return on.map((t, i) => {
      const patch = t < 2 ? [e.proj.synth1Patch, e.proj.synth2Patch][t] : null, knit = patch && toKnit(patch), pc = pick.sounds[t] ?? (patch ? null : midiDefault(e, t));
      const opts = `${patch ? `<option value=""${pc == null ? ' selected' : ''}>${esc(patchName(patch))} (from the pack)</option>` : ''}${state.gm.sounds.map((x, k) => `<option value="${k}"${pc === k ? ' selected' : ''}>${num(k + 1)} ${esc(x.name)}</option>`).join('')}`;
      const note = pc == null ? (knit.notes.length ? knit.notes.join(', ') : 'close to the original') : '';
      return `<tr><td>${i ? '' : `${s + 1} ${esc(e.name)}`}</td><td><span class="m2mt-dot" style="--c:var(${COLOURS[t]})"></span>${t + 1} ${NAMES[t]}</td><td>${pc == null ? '' : playBtn(`data-gm="${pc}"`, 'Play this sound')}<select data-s="${s}" data-t="${t}" aria-label="Sound of ${NAMES[t]}, project ${s + 1}">${opts}</select></td><td class="adv m2mt-note">${esc(note)}</td></tr>`;
    });
  }).join('') || '<tr><td colspan="4" class="m2mt-note">No synth or MIDI notes in these projects.</td></tr>';
}
$('#sounds').addEventListener('change', (ev) => { const { s, t } = ev.target.dataset; if (!t) return; state.picks[s].sounds[t] = ev.target.value === '' ? null : +ev.target.value; update(); });
$('#sounds').addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-gm]');
  if (!b) return;
  if (lit === b) { stopAll(); return; }
  light(b);
  const a = clip = new Audio(`../audio/${num(+b.dataset.gm + 1)}.mp3?v=${V}`), done = () => { if (clip === a) stopAll(); };
  a.addEventListener('ended', done); a.play().catch(done);
});

// ---------- step 4: samples and what changes ----------
let turn = 0;
const secs = (x) => `${x.toFixed(x < 1 ? 2 : 1)} s`;
async function update(reload = false) {
  stopAll();
  const mine = ++turn;
  if (!state.pack) return;
  renderProjects(); renderSounds();
  const at = [0, 1, 2].filter((s) => state.picks[s]);
  $('#build').disabled = true;
  if (!at.length) { state.plan = null; $('#samples tbody').innerHTML = $('#report').innerHTML = ''; say('#sample-status', ''); say('#save-note', 'Pick a project in step 2 first. All three projects on the FM-1 are in use in your backup.'); return; }
  if (reload) say('#sample-status', 'Working out the samples…');
  try {
    const items = at.map((s) => ({ e: entryOf(state.picks[s]), slot: s, drum4: state.picks[s].drum4, sounds: state.picks[s].sounds }));
    const key = at.map((s) => `${state.picks[s].slot}:${state.picks[s].order}`).join();
    if (!state.rows.has(key)) state.rows.set(key, await loadSamples(items.map((i) => i.e)));
    await new Promise((r) => { setTimeout(r); });
    if (mine !== turn) return;
    const rate = $('#rate').value, plan = await planPack(items, { base: freshBase(), kitBank: state.kitBank, kit: state.kit, gm: state.gm, rows: state.rows.get(key), rate: rate === 'auto' ? rate : +rate, maxLen: +$('#maxlen').value || 1.5, standIns: $('#standins').checked });
    if (mine !== turn) return;
    state.plan = plan;
    renderSamples(plan); renderReport(plan);
    const kept = [0, 1, 2].filter((s) => state.base && hasProject(state.base, s) && !state.picks[s]);
    say('#save-note', `${plan.projects.map((p) => `${p.e.name} goes into project ${p.slot + 1}`).join(', ')}.${kept.length ? ` ${kept.length > 1 ? 'Projects' : 'Project'} ${list(kept.map((s) => s + 1))} ${kept.length > 1 ? 'stay' : 'stays'} as in ${state.baseName}.` : ''}`);
    $('#build').disabled = false;
  } catch (e) { if (mine === turn) { state.plan = null; $('#samples tbody').innerHTML = $('#report').innerHTML = ''; fail('#sample-status', `Couldn't convert this: ${e.message}`); say('#save-note', ''); } }
}
// Without a backup: the 16 GM user presets, and the whole sample memory for the pack.
function freshBase() {
  if (state.base) return cloneMtx(state.base);
  const m = emptyBase(state.blank);
  clearKits(m); m.sections = [];
  return m;
}
['rate', 'maxlen', 'standins'].forEach((id) => $(`#${id}`).addEventListener('change', () => update()));

function renderSamples(plan) {
  const own = plan.samples.filter((x) => x.use === 'own'), stand = plan.samples.filter((x) => x.use === 'stand-in'), none = plan.samples.filter((x) => x.use === 'none' && !x.row.empty);
  say('#sample-status', `${own.length} of ${some(plan.samples.filter((x) => !x.row.empty).length, 'sample')} fit, at ${plan.rate / 1000} kHz.${stand.length ? ` ${some(stand.length, 'sample')} ${stand.length > 1 ? 'have' : 'has'} a General MIDI stand-in.` : ''}${none.length ? ` ${some(none.length, 'sample')} left out: ${none.length > 1 ? 'their' : 'its'} hits are silent.` : ''}`);
  $('#samples tbody').innerHTML = plan.samples.map(({ row, use, kind, why }) => `<tr><td>${row.x ? playBtn(`data-smp="${row.slot}"`, `Play ${row.name}`) : ''}${esc(row.name)}</td><td class="c-num">${row.hits}</td><td class="c-num">${row.full ? secs(row.full) : ''}</td><td>${use === 'own' ? (row.cut ? `Kept, cut to ${secs(row.secs)}` : 'Kept') : use === 'stand-in' ? `<b>Stand-in: ${kind}</b> (${why})` : `<b>Silent</b> (${esc(why)})`}</td></tr>`).join('') || '<tr><td colspan="4" class="m2mt-note">These projects play no samples.</td></tr>';
}
$('#samples').addEventListener('click', async (ev) => {
  const b = ev.target.closest('[data-smp]');
  if (!b) return;
  if (lit === b) { stopAll(); return; }
  light(b);
  const s = state.pack.samples[b.dataset.smp];
  // (keyed apart from the projects' own samples)
  await player.audition(`a${state.name}${s.slot}`, new Uint8Array(await state.pack.zip.get(s.url)()).slice().buffer, () => { if (lit === b) stopAll(); }).catch(stopAll);
});

function renderReport(plan) {
  $('#report').innerHTML = plan.projects.map((p) => {
    const { e, lost: l } = p, w = [], bars = p.song.reduce((n, x) => n + x.bars, 0), time = Math.round(bars * 240 / e.tempo), host = p.host === null ? '' : `Drum ${p.host + 1}`;
    if (p.drum4 === 'shares') w.push(`Drum 4 plays on ${host}'s track (track ${p.host + 5}) with its own samples, level, pan and effects. MiniTraxFM plays three drum tracks at once.`);
    if (p.drum4 === 'takes') w.push(`Drum 4 takes ${host}'s track (track ${p.host + 5}), which this project doesn't use.`);
    if (p.drum4 === 'left out') w.push('<b>Drum 4 is left out.</b>');
    if (p.kits.full.length) w.push(`${some(p.kits.full.length, 'sample')} left out of a drum track: a track holds 11.`);
    if (l.replaced) w.push(`<b>${some(p.over, 'pattern')} more than the 8 a track holds:</b> the most similar one plays there. ${host && p.drum4 === 'shares' ? 'Leaving Drum 4 out, or putting it on another track, may help.' : ''}`);
    if (p.cutShort) w.push('<b>The song stops early:</b> it has more than 32 scenes or 64 parts.');
    if (l.merged) w.push(`${some(l.merged, 'note')} left out: two fell within one step.`);
    if (l.early + l.shifted + l.rolls) w.push(`${some(l.early + l.shifted + l.rolls, 'note or drum roll', 'notes or drum rolls')} moved slightly: notes on one step share their timing, and rolls are even.`);
    if (l.chord) w.push(`${some(l.chord, 'note')} left out of chords of more than 4 notes.`);
    const pats = [...e.played.flat()];
    if (pats.some((x) => x.dir === 3)) w.push('Patterns set to random order play forwards.');
    if (pats.some((x) => x.locks)) w.push("Recorded knob movements aren't carried over.");
    return `<h3 class="m2mt-sub">${p.slot + 1} ${esc(e.name)}</h3><p class="status">${some(bars, 'bar')} (${Math.floor(time / 60)}:${String(time % 60).padStart(2, '0')}), ${some(p.scenes.length, 'scene')}, ${some(p.pats.flat().length, 'pattern')}.</p><ul class="warnings">${w.map((x) => `<li>${x}</li>`).join('')}</ul>`;
  }).join('');
}

// ---------- step 5: save ----------
$('#build').addEventListener('click', () => {
  if (!state.plan) return;
  try {
    const { mtx, roomToSave } = writePack(freshBase(), state.blank, state.plan, { order: state.gm.order, loop: $('#loop').checked }), bytes = writeMtx(mtx);
    const name = `${(state.base ? `${state.baseName} + ${state.name}` : state.name).replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 80) || 'pack'}.mtx`;
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' })), download: name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    const { freed } = state.plan.bank;
    say('#build-status', `Saved ${name} (${Math.round(bytes.length / 1024)} KB). The FM-1 opens project ${Math.min(...state.plan.projects.map((p) => p.slot)) + 1} first.${freed.length ? ` To make room, samples that nothing played were taken out of your backup's copy: ${list([...new Set(freed)])}.` : ''}${roomToSave ? '' : ' The three projects nearly fill the FM-1, so it may say MEMORY FULL when you save changes there.'}`);
  } catch (e) { fail('#build-status', `Couldn't make the file: ${e.message}`); }
});
