// Circuit2Circuit page, Circuit Rhythm -> Circuit Tracks (the conversion: js/c2c/r2t.js).
// js/c2c/app.js loads the pack and hands a Rhythm pack over here (load / selectProject).
//
// Steps: 2 where each Rhythm track goes (Synth 1/2, MIDI 1/2, Drum 1-4, left out) and the synth
// patches (TracksGM_v2 or a loaded Tracks pack, with a preview); 3 the project (scenes grid,
// preview of the Tracks project as built, the 196.6 s sample budget, notes); 4 build.
import { readProject } from '../pack.js';
import { loadBaseFromBuffers, SAMPLE_CAP_S } from '../build.js?v=20261203r2t';
import { songOf, renderSong, sceneOrder, defaultOrderKind, PPQ } from '../song.js';
import { planRhythmToTracks, buildRhythmToTracks, packSamples, previewProject, DESTS, DEST_LABELS } from './r2t.js?v=20261218cell';

const $ = (s) => document.querySelector(s);
const NAME_MAX = 16;
const PLAY_ICON = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 1l9 5-9 5z"/></svg>';
const STOP_ICON = '<svg viewBox="0 0 12 12" aria-hidden="true"><rect x="2" y="2" width="8" height="8"/></svg>';
const SECTIONS = ['#r2t-parts', '#r2t-project', '#r2t-build'];
const TYPE = { S1: 'synth', S2: 'synth', M1: 'midi', M2: 'midi' };

const state = {
  gm: null, base: null, baseName: 'TracksGM_v2', template: null,
  src: null, srcName: '', slot: 0,
  routing: null,             // Map(Rhythm track -> dest | 'off'), null = the planner's defaults
  patchChoice: [null, null], // chosen patch slot per synth, null = the guess
  r: null,                   // planRhythmToTracks result
  comp: null, compKey: '',   // packSamples result for the current drum samples
  run: 0,
  playing: null,             // 'all' | 'synth0' | 'synth1' | 'src<t>'
  previewMutes: new Set(), solo: -1,
  cellMutes: new Set(),      // "<scene>|<Tracks track>": scene mute bits flipped on the grid (preview and pack)
  sampleKey: '',
  packTouched: false,
};
let ctx;   // { player, esc, mmss, stopOthers, mode }

export function initR2T(c) {
  ctx = c;
  $('#r2t-play').addEventListener('click', () => togglePlay('all'));
  $('#r2t-build-btn').addEventListener('click', build);
  $('#r2t-title').addEventListener('input', () => { if (!state.packTouched) $('#r2t-packname').value = $('#r2t-title').value; });
  $('#r2t-packname').addEventListener('input', () => { state.packTouched = true; });
  $('#r2t-grid').addEventListener('click', onGridClick);
  $('#r2t-patchsrc').addEventListener('change', () => useBase($('#r2t-patchsrc').value));
  $('#r2t-patchload').addEventListener('change', loadPatchPack);
  $('#advanced').addEventListener('change', () => { if (state.r) renderWarnings(); });
  loadGM();
}

async function loadGM() {
  const st = $('#r2t-base-status');
  try {
    const [pack, tpl] = await Promise.all([fetch('../tracksgm/TracksGM_v2.circuittrackspack'), fetch('../data/Empty.ncs')]);
    if (!pack.ok || !tpl.ok) throw new Error(`${pack.ok ? tpl.status : pack.status}`);
    state.template = await tpl.arrayBuffer();
    state.gm = await loadBaseFromBuffers(await pack.arrayBuffer(), state.template);
    state.base ??= state.gm;
    st.textContent = 'Ready.';
    if (state.src) selectProject(state.slot);
  } catch (e) {
    st.textContent = `The TracksGM pack could not be loaded: ${e.message}`;
    st.classList.add('error');
  }
}

// ---------- loading ----------
export function active() { return !!state.src; }
export function clear() { stop(); state.src = null; for (const id of SECTIONS) $(id).hidden = true; }

export function load(pack, fileName) {
  state.src = pack;
  state.srcName = fileName.replace(/\.(circuitrhythmpack|zip)$/i, '');
}

export function selectProject(slot) {
  stop();
  state.slot = slot;
  state.routing = null;
  state.patchChoice = [null, null];
  state.previewMutes = new Set();
  state.cellMutes = new Set();
  state.solo = -1;
  if (!state.base) return;
  const entry = entryOf();
  try {
    recompute();
  } catch (e) {
    ctx.loadError(`Could not read project ${slot + 1}: ${e.message}`);
    $('#projpick').hidden = false;
    return;
  }
  const song = state.r.song;
  const name = song.name || entry.name || state.srcName;
  $('#r2t-title').value = ascii(name).slice(0, NAME_MAX).trim();
  if (!state.packTouched) $('#r2t-packname').value = $('#r2t-title').value;
  const used = song.scenes.filter((s) => s.used).length;
  const info = [
    ['Pack', `${ctx.esc(state.srcName)} (Circuit Rhythm)`],
    ['Project', ctx.esc(name)],
    ['Tempo', `${song.tempo} BPM`],
    ['Scenes', used],
    ['Tracks with notes', state.r.sources.length],
  ];
  const el = $('#fileinfo');
  el.hidden = false;
  el.innerHTML = info.map(([k, v]) => `<span><span class="k">${k}</span><b>${v}</b></span>`).join(' ');
  for (const id of SECTIONS) $(id).hidden = false;
}

const entryOf = () => state.src.projects[state.slot];

// ---------- patches ----------
async function loadPatchPack(e) {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f || !state.template) return;
  const st = $('#r2t-base-status');
  try {
    const base = await loadBaseFromBuffers(await f.arrayBuffer(), state.template);
    state.custom = base;
    state.customName = f.name.replace(/\.(circuittrackspack|zip)$/i, '');
    const sel = $('#r2t-patchsrc');
    sel.querySelector('option[value="custom"]')?.remove();
    sel.insertAdjacentHTML('beforeend', `<option value="custom">${ctx.esc(state.customName)}</option>`);
    sel.value = 'custom';
    useBase('custom');
  } catch (err) {
    st.textContent = err.message;
    st.classList.add('error');
  }
}

function useBase(which) {
  state.base = which === 'custom' && state.custom ? state.custom : state.gm;
  state.baseName = which === 'custom' && state.custom ? state.customName : 'TracksGM_v2';
  $('#r2t-base-name').textContent = `${state.baseName} (synth patches)`;
  state.patchChoice = [null, null];
  state.compKey = '';
  if (state.src) recompute();
}

const patchName = (slot) => `${String(slot + 1).padStart(3, '0')} ${state.base.patches[slot]?.name || 'Patch'}`;
function patchesFor(programs) {
  return [0, 1].map((k) => {
    let slot = state.patchChoice[k] ?? programs[k];
    if (slot == null) return null;
    if (!state.base.patches[slot]?.data) slot = state.base.patches.findIndex((p) => p.data);
    return { slot, data: state.base.patches[slot].data, name: state.base.patches[slot].name };
  });
}

// ---------- the plan ----------
function recompute() {
  stop();
  const run = ++state.run;
  const entry = entryOf();
  const first = planRhythmToTracks(state.src, entry, { routing: state.routing ?? undefined });
  state.routing ??= new Map(first.routing);
  const r = planRhythmToTracks(state.src, entry, { routing: state.routing, patches: patchesFor(first.programs), cellMutes: state.cellMutes });
  r.guess = first.programs;
  state.r = r;
  renderParts();
  renderSynths();
  renderBudget();
  renderProject();
  renderWarnings();
  $('#r2t-play').disabled = !r.plan.tracks.some(Boolean);
  // The drum samples, as the pack will hold them (converted to 48 kHz mono): their total time.
  const key = `${state.baseName}:${r.drumSlots.join(',')}`;
  if (key === state.compKey && state.comp) { renderMeter(); return; }
  $('#r2t-build-btn').disabled = true;
  $('#r2t-meter-text').textContent = 'Measuring the drum samples…';
  packSamples(state.src, state.base, r.drumSlots).then((comp) => {
    if (run !== state.run) return;
    state.comp = comp;
    state.compKey = key;
    renderMeter();
  }).catch((e) => {
    if (run !== state.run) return;
    $('#r2t-meter-text').textContent = `The samples could not be read: ${e.message}`;
  });
}

// ---------- step 2 ----------
const DEST_OPTIONS = [...DESTS, 'off'];
function renderParts() {
  const { r } = state;
  const tb = $('#r2t-table tbody');
  const notShared = new Map(r.counts.notShared);
  const lenTicks = Math.max(1, ...r.sources.flatMap((s) => s.notes.map((n) => n.tick + n.dur)));
  tb.innerHTML = '';
  for (const s of r.sources) {
    const t = s.track;
    const dest = state.routing.get(t) ?? 'off';
    const tr = document.createElement('tr');
    tr.className = dest === 'off' || notShared.has(t) ? 'off' : '';
    const sharing = dest !== 'off' && (r.groups.get(dest)?.length ?? 0) > 1;
    const mel = !s.isDrum || TYPE[dest];
    const opts = DEST_OPTIONS.map((d) => `<option value="${d}"${d === dest ? ' selected' : ''}>${DEST_LABELS[d]}</option>`).join('');
    const note = notShared.has(t) ? '<span class="small-note warn">Can\'t share: its scenes play other patterns, so it is left out</span>'
      : sharing ? `<span class="small-note">Shared with Rhythm track${r.groups.get(dest).length > 2 ? 's' : ''} ${r.groups.get(dest).filter((x) => x !== t).map((x) => x + 1).join(', ')}</span>` : '';
    tr.innerHTML = `<td class="c-play"><button class="playbtn" type="button" data-src="${t}" aria-label="Play Rhythm track ${t + 1}" title="Hear this track as the Circuit Rhythm plays it">${PLAY_ICON}</button></td>
      <td><div class="pname">${ctx.esc(s.name)}</div><div class="psub">${ctx.esc(s.sub ?? '')}</div></td>
      <td class="c-num">${s.notes.length}</td>
      <td class="c-roll"><canvas class="roll" width="400" height="56" data-roll="${t}" aria-label="When Rhythm track ${t + 1} plays"></canvas></td>
      <td>${TYPE[dest] || (dest === 'off' && mel && !s.isDrum) ? '<span class="ptype chords">Melodic</span>' : '<span class="ptype drums">Drums</span>'}</td>
      <td><select data-dest="${t}" aria-label="Where Rhythm track ${t + 1} goes">${opts}</select>${note}</td>`;
    tb.append(tr);
  }
  tb.querySelectorAll('canvas[data-roll]').forEach((cv) => drawRoll(cv, r.sources.find((x) => x.track === Number(cv.dataset.roll)), lenTicks));
  tb.querySelectorAll('[data-dest]').forEach((el) => el.addEventListener('change', () => { state.routing.set(Number(el.dataset.dest), el.value); state.cellMutes.clear(); recompute(); }));
  tb.querySelectorAll('[data-src]').forEach((b) => b.addEventListener('click', () => togglePlay(`src${b.dataset.src}`, b)));
}

function drawRoll(canvas, s, len) {
  if (!s) return;
  const c = canvas.getContext('2d');
  const w = canvas.width, h = canvas.height;
  c.clearRect(0, 0, w, h);
  const [lo, hi] = s.isDrum ? [27, 87] : s.range;
  const span = Math.max(12, hi - lo + 1);
  c.fillStyle = getComputedStyle(document.documentElement).getPropertyValue(s.isDrum ? '--dr' : '--accent').trim() || '#888';
  for (const n of s.notes) c.fillRect((n.tick / len) * w, h - 4 - ((n.note - lo) / span) * (h - 8) - 2, Math.max(1.5, (n.dur / len) * w), 3);
}

function renderSynths() {
  const { r } = state;
  const box = $('#r2t-synths');
  const opts = (sel) => state.base.patches.map((p, i) => (p.data ? `<option value="${i}"${i === sel ? ' selected' : ''}>${ctx.esc(patchName(i))}</option>` : '')).join('');
  box.innerHTML = [0, 1].map((k) => {
    const tr = r.plan.tracks[k];
    if (!tr) return `<div class="c2c-synth off"><span class="tracktag"><span class="sw" style="background:var(--t${k})"></span>Synth ${k + 1}</span><span class="psub">No Rhythm track goes here.</span></div>`;
    const slot = tr.patch?.slot;
    const from = tr.src.map((t) => t + 1).join(', ');
    const guess = r.guess[k];
    const how = state.patchChoice[k] == null ? `Guessed from ${ctx.esc(state.src.samples[r.song.tracks[tr.src[0]].defaultSample]?.name || 'the sample')}` : `Your choice (the guess was ${ctx.esc(patchName(guess))})`;
    return `<div class="c2c-synth"><span class="tracktag"><span class="sw" style="background:var(--t${k})"></span>Synth ${k + 1}</span>
      <button class="playbtn" type="button" data-synth="${k}" aria-label="Play Synth ${k + 1} with this patch" title="Hear Synth ${k + 1}'s notes with this patch">${PLAY_ICON}</button>
      <select data-patch="${k}" aria-label="Synth ${k + 1} patch">${opts(slot)}</select>
      <span class="psub">Rhythm track${tr.src.length > 1 ? 's' : ''} ${from} · ${how}</span></div>`;
  }).join('');
  box.querySelectorAll('[data-patch]').forEach((el) => el.addEventListener('change', () => { state.patchChoice[Number(el.dataset.patch)] = Number(el.value); recompute(); }));
  box.querySelectorAll('[data-synth]').forEach((b) => b.addEventListener('click', () => togglePlay(`synth${b.dataset.synth}`, b)));
}

function renderBudget() {
  const { r } = state;
  $('#r2t-budget').innerHTML = r.plan.tracks.map((tr, k) => {
    const label = DEST_LABELS[DESTS[k]];
    if (!tr) return `<div class="slot empty"><div class="tn"><span>${label}</span></div><div class="tr">Free</div></div>`;
    const steps = tr.patterns.reduce((n, p) => n + p.steps.filter((s) => s.hits.length).length, 0);
    const what = k < 2 ? (tr.patch ? ctx.esc(state.base.patches[tr.patch.slot]?.name ?? '') : '') : k < 4 ? 'External gear' : ctx.esc(state.src.samples[tr.defaultSample]?.name ?? '');
    return `<div class="slot" style="border-left-color:var(--t${k})"><div class="tn"><span>${label}</span><span>${tr.src.map((t) => `R${t + 1}`).join(' ')}</span></div><div class="tl">${what}</div><div class="tr">${steps} steps</div></div>`;
  }).join('');
}

// ---------- step 3 ----------
function renderMeter() {
  const comp = state.comp;
  const meter = $('#r2t-meter');
  meter.hidden = false;
  const pct = Math.min(100, (comp.seconds / SAMPLE_CAP_S) * 100);
  meter.querySelector('.own').style.width = `${pct}%`;
  const over = comp.seconds > SAMPLE_CAP_S;
  meter.classList.toggle('over', over);
  $('#r2t-meter-text').innerHTML = `Drum samples: <b>${comp.seconds.toFixed(1)} s</b> of the Circuit Tracks' ${SAMPLE_CAP_S} s${over ? ' — over the limit: send fewer drum tracks, or use shorter samples.' : '.'}`;
  $('#r2t-build-btn').disabled = over || !state.r.plan.tracks.some(Boolean);
  renderWarnings();
}

function renderProject() {
  const { r } = state;
  const song = r.song;
  const order = sceneOrder(song, defaultOrderKind(song));
  const rows = r.plan.tracks.map((tr, k) => (tr ? k : -1)).filter((k) => k >= 0);
  const stat = (v, k) => `<div class="stat"><div class="v">${v}</div><div class="k">${k}</div></div>`;
  const notes = r.plan.tracks.slice(0, 4).reduce((n, tr) => n + (tr ? tr.patterns.reduce((m, p) => m + p.steps.reduce((x, s) => x + s.hits.length, 0), 0) : 0), 0);
  $('#r2t-summary').innerHTML = [stat(1, 'project'), stat(new Set(order).size, 'scenes'), stat(rows.length, 'tracks used'), stat(notes, 'notes'), stat(song.tempo, 'BPM')].join('');
  const grid = $('#r2t-grid');
  grid.className = 'grid';
  grid.innerHTML = '';
  const labels = document.createElement('div');
  labels.className = 'labels';
  labels.innerHTML = '<div class="row-label head">Scene</div>';
  for (const k of rows) {
    const off = state.previewMutes.has(k);
    const d = document.createElement('div');
    d.className = 'row-label';
    d.innerHTML = `<button type="button" class="dot${off ? ' off' : ''}" style="--c:var(--t${k})" aria-pressed="${!off}" data-mute="${k}" title="${off ? 'Unmute' : 'Mute'} ${DEST_LABELS[DESTS[k]]} in the preview"></button><span class="nm">${DEST_LABELS[DESTS[k]]}</span><button type="button" class="solo adv${state.solo === k ? ' on' : ''}" data-solo="${k}" title="Solo ${DEST_LABELS[DESTS[k]]} in the preview">S</button>`;
    labels.append(d);
  }
  grid.append(labels);
  order.forEach((si, n) => {
    const sc = r.plan.scenes[si];
    const col = document.createElement('div');
    col.className = `col${n ? ' sec-start' : ''}`;
    let html = `<div class="hd">${si + 1}</div>`;
    for (const k of rows) {
      const tr = r.plan.tracks[k];
      const c = sc.chains[k];
      const pats = Array.from({ length: c.end - c.start + 1 }, (_, i) => c.start + i);
      const empty = pats.every((p) => tr.patterns[p].steps.every((x) => !x.hits.length));
      const muted = (sc.mask >> k) & 1;
      const txt = pats.length > 1 ? `${c.start + 1}–${c.end + 1}` : `${c.start + 1}`;
      const cls = `${muted ? 'muted' : empty ? 'empty' : ''}${txt.length > 2 ? ' multi' : ''}`;
      const style = empty || muted ? '' : `background:color-mix(in srgb, var(--t${k}) ${100 - (c.start % 8) * 8}%, #000)`;
      const name = `${DEST_LABELS[DESTS[k]]}, scene ${si + 1}: pattern ${txt}`;
      // A cell mutes its track in that scene (the scene's own mute, so every time the scene plays).
      if (empty && !muted) html += `<span class="cell static ${cls}" style="${style}" title="${name} (empty)">${''}</span>`;
      else html += `<button type="button" class="cell ${cls}" data-cell="${si}|${k}" style="${style}" aria-pressed="${!!muted}" title="${name}${muted ? ' (muted in this scene: click to unmute)' : ' (click to mute in this scene, preview and pack)'}">${muted ? '' : txt}</button>`;
    }
    col.innerHTML = html;
    grid.append(col);
  });
  $('#r2t-errors').innerHTML = r.plan.tracks.some(Boolean) ? '' : '<li>Nothing goes to the Circuit Tracks: choose a track for at least one Rhythm track.</li>';
}

function onGridClick(e) {
  const c = e.target.closest('[data-cell]');
  if (c) {
    const key = c.dataset.cell;
    if (state.cellMutes.has(key)) state.cellMutes.delete(key); else state.cellMutes.add(key);
    const y = window.scrollY;
    recompute();
    window.scrollTo(0, y);
    return;
  }
  const m = e.target.closest('[data-mute]');
  if (m) {
    const k = Number(m.dataset.mute);
    if (state.previewMutes.has(k)) state.previewMutes.delete(k); else state.previewMutes.add(k);
    ctx.player.mutes[k] = state.previewMutes.has(k);
    ctx.player.applyGains?.();
    m.classList.toggle('off', state.previewMutes.has(k));
    return;
  }
  const b = e.target.closest('[data-solo]');
  if (!b) return;
  const k = Number(b.dataset.solo);
  state.solo = state.solo === k ? -1 : k;
  ctx.player.setSolo(k);
  $('#r2t-grid').querySelectorAll('[data-solo]').forEach((x) => x.classList.toggle('on', Number(x.dataset.solo) === state.solo));
}

function renderWarnings() {
  const out = [...state.r.warnings, ...(state.comp?.warnings ?? [])];
  if (state.comp?.errors?.length) out.push(...state.comp.errors);
  $('#r2t-warnings').innerHTML = out.map((x) => `<li>${ctx.esc(x)}</li>`).join('') || '<li>Nothing to report: everything routed has a Circuit Tracks equivalent.</li>';
  const note = $('#r2t-warn-note');
  note.hidden = !out.length;
  note.textContent = out.length ? `${out.length} note${out.length > 1 ? 's' : ''} about this conversion: switch on Advanced to read ${out.length > 1 ? 'them' : 'it'}.` : '';
}

// ---------- preview ----------
// The Tracks project as built (written and read back), its synths on TracksDECK's synth with
// the chosen patches, the Rhythm pack's samples on the drum tracks.
async function loadSamples(slots) {
  const key = `${state.srcName}:${state.slot}:${[...slots].sort((a, b) => a - b).join(',')}`;
  if (state.sampleKey === key) return;
  const map = new Map();
  for (const s of slots) {
    const e = state.src.samples[s];
    if (e?.present) map.set(`#${s}`, await state.src.zip.get(e.url)());
  }
  await ctx.player.setDrumSamples(map);
  state.sampleKey = key;
}

function tracksEvents(only = null) {
  const { r } = state;
  const proj = previewProject(state.src, entryOf(), r, state.template, readProject);
  const pack = { product: 'circuit-tracks', samples: state.src.samples, patches: state.base.patches.map((p, i) => ({ slot: i, name: p.name, present: !!p.data })) };
  const song = songOf(pack, { project: proj, slot: 0, name: r.plan.name });
  const rendered = renderSong(song, { order: sceneOrder(song, defaultOrderKind(song)), swing: true, chance: 'keep', sceneMutes: true });
  const sec = (tick) => tick / PPQ * 60 / song.tempo;
  const ev = [];
  for (const h of rendered.hits) {
    if (only != null && h.track !== only) continue;
    const t = sec(h.tick), d = sec(h.dur);
    if (h.track < 4) ev.push({ t, d, track: h.track, note: h.note, vel: h.vel, program: 80 });
    else if (h.sample != null) ev.push({ t, d, track: h.track, note: 60, vel: h.vel, part: `#${h.sample}`, choke: true, auto: h.auto });
  }
  for (const a of rendered.autos ?? []) if (only == null || a.track === only) ev.push({ t: sec(a.tick), track: a.track, autoKey: a.key, value: a.value });
  ev.sort((a, b) => a.t - b.t);
  return { ev, proj, length: sec(rendered.length) };
}

// A Rhythm track as the Rhythm plays it (its samples at the pitch each step sets).
function sourceEvents(t) {
  const song = state.r.song;
  const rendered = renderSong(song, { order: sceneOrder(song, defaultOrderKind(song)), swing: true, chance: 'keep', sceneMutes: true });
  const sec = (tick) => tick / PPQ * 60 / song.tempo;
  const gated = (entryOf().project.mix?.rows?.[t]?.[1] ?? 0) === 1;
  return rendered.hits.filter((h) => h.track === t && h.sample != null)
    .map((h) => ({ t: sec(h.tick), d: sec(h.dur), track: t, note: 60, vel: h.vel, part: `#${h.sample}`, choke: true, gated, rate: 2 ** (((h.note ?? 60) - 60) / 12) }));
}

async function togglePlay(what, btn = null) {
  const player = ctx.player;
  if (state.playing === what) { stop(); return; }
  stop();
  ctx.stopOthers?.();
  const main = $('#r2t-play');
  try {
    if (what === 'all') { main.disabled = true; main.textContent = 'Loading sounds…'; }
    let ev, length;
    if (what.startsWith('src')) {
      const t = Number(what.slice(3));
      ev = sourceEvents(t);
      await loadSamples(new Set(ev.map((e) => Number(e.part.slice(1)))));
      player.setProject(null);
      player.mutes.fill(false); player.solo = -1;
    } else {
      const only = what.startsWith('synth') ? Number(what.slice(5)) : null;
      const res = tracksEvents(only);
      ev = res.ev; length = res.length;
      await loadSamples(new Set(state.r.plan.tracks.slice(4).flatMap((tr) => (tr ? [tr.defaultSample, ...tr.patterns.flatMap((p) => p.steps.flatMap((s) => s.hits.map((h) => h.sample)))] : []))));
      player.setProject(res.proj);
      player.mutes.fill(false);
      if (what === 'all') { for (const k of state.previewMutes) player.mutes[k] = true; player.solo = state.solo; }
      else player.solo = -1;
      player.applyGains?.();
    }
    if (!ev.length) return;
    const from = what === 'all' ? 0 : Math.max(0, ev[0].t - 0.2);
    player.onPosition = what === 'all' ? (p) => { $('#r2t-time').textContent = ctx.mmss(p); } : null;
    player.onEnd = () => stop();
    await player.play(ev, { from, length });
    state.playing = what;
    if (what === 'all') main.textContent = 'Stop';
    else if (btn) { btn.classList.add('on'); btn.innerHTML = STOP_ICON; }
  } catch (e) {
    $('#r2t-errors').innerHTML = `<li>The preview could not play: ${ctx.esc(e.message)}</li>`;
  } finally {
    if (what === 'all') main.disabled = false;
  }
}

export function stop() {
  if (ctx?.player) ctx.player.stop();
  state.playing = null;
  const main = $('#r2t-play');
  if (main) main.textContent = 'Play preview';
  for (const b of document.querySelectorAll('[data-src], [data-synth]')) { b.classList.remove('on'); b.innerHTML = PLAY_ICON; }
}

// ---------- build ----------
async function build() {
  const r = state.r;
  if (!r) return;
  const status = $('#r2t-build-status');
  status.classList.remove('error');
  status.textContent = 'Building…';
  try {
    const title = ascii($('#r2t-title').value).trim() || 'Circuit2Circuit';
    const packName = ascii($('#r2t-packname').value).trim() || title;
    const c = $('#r2t-projcolor').value;
    const patches = [0, 1].map((k) => r.plan.tracks[k]?.patch ?? null);
    const out = await buildRhythmToTracks(state.src, entryOf(), state.base, {
      routing: state.routing, patches, cellMutes: state.cellMutes, title, packName, color: c === 'source' ? undefined : Number(c),
    });
    if (out.errors.length) throw new Error(out.errors.join(' '));
    const el = document.createElement('a');
    el.href = URL.createObjectURL(out.blob);
    el.download = `${packName.replace(/[^A-Za-z0-9 _-]+/g, '').trim() || 'Circuit2Circuit'}.circuittrackspack`;
    document.body.append(el);
    el.click();
    el.remove();
    setTimeout(() => URL.revokeObjectURL(el.href), 30000);
    const used = r.plan.tracks.filter(Boolean).length;
    status.textContent = `Saved ${el.download}: 1 project, ${used} track${used === 1 ? '' : 's'}, ${out.sampleMap.size} drum sample${out.sampleMap.size === 1 ? '' : 's'} (${out.seconds.toFixed(1)} s).`;
  } catch (e) {
    status.textContent = `The pack could not be built: ${e.message}`;
    status.classList.add('error');
  }
}

const ascii = (s) => String(s ?? '').normalize('NFKD').replace(/[^\x20-\x7e]/g, '');
