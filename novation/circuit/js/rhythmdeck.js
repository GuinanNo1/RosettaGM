// RhythmDECK: an offline player and editor for Novation Circuit Rhythm packs, in the browser.
// Built like TracksDECK (js/tracksdeck.js): the pack column on the left, the Circuit Rhythm panel
// (js/rd/rpanel.js) with the eight macro knobs above its pads, and a play bar below. The project
// model and player are js/rd/rproject.js and js/rd/rplayer.js; Save writes the project back into
// the browser's copy of the pack (js/rhythm.js writeRhythm), Download pack writes the zip.
import { readZip, writeZipDeflate } from './vendor/zip.js';
import { RhythmProject, packProjects } from './rd/rproject.js?v=20270103t';
import { SampleSlots, toRhythmSample, canonical, wavSeconds, SAMPLE_LIMIT, MAX_SECONDS, SLOTS } from './rd/samples.js?v=20270102r';
import { TAKE, MAX_TAKE, Take, takeChoices, takeEvents, takeHits, renderTake, fitPattern } from './rd/resample.js?v=20270103t';
import { bytesOf } from './rd/wave.js?v=20261224w';
import { fitName } from './names.js';
import { buildPanel } from './rd/rpanel.js?v=20270103t';
import { MACRO_KEYS, MACRO_DEFAULTS, hpHz, lpHz } from './rd/rplayer.js?v=20261227b';
import { rhythmTuneSemis } from './c2c/macros.js';
import { MidiKeys } from './pw/keys.js?v=20261122a';
import '../../../js/filepick.js?v=20261229ip';   // iPad: packs greyed out in the file picker
import { infoTip } from './pw/infotip.js?v=20261222i';
import { soundingNow } from './pw/sounding.js?v=20261222o';
import { MidiOut } from './pw/midiout.js?v=20261219mo';
import { mountMidi } from './pw/midiui.js?v=20261219mo';

const DEFAULT_PACKS = [
  { file: 'RhythmDrumGM.circuitrhythmpack', label: 'RhythmDrumGM' },
  { file: 'RhythmInstGM.circuitrhythmpack', label: 'RhythmInstGM' },
  { file: 'RhythmLatinGM.circuitrhythmpack', label: 'RhythmLatinGM' },
];
const TEMPLATE_URL = '../data/RhythmEmpty.ncs';
const MACRO_NAMES = ['Tune', 'Start', 'Length', 'Slope', 'Distortion', 'HP Filter', 'LP Filter', 'Resonance'];
const $ = (s) => document.querySelector(s);
const NS = 'http://www.w3.org/2000/svg';
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const pad3 = (n) => String(n).padStart(3, '0');
const fileSafe = (s) => (String(s).replace(/[^\w .()+-]/g, '').trim() || 'Pack');

function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null) el.append(kid);
  return el;
}
function svg(tag, attrs = {}, ...kids) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  for (const kid of kids) el.append(kid);
  return el;
}

const S = { pack: null, octave: 3, velocity: 100, held: new Set(), template: null, list: 'projects', playingSample: null,
  take: null,   // a recording not in a slot yet (js/rd/resample.js)
  slot: null, clip: null, dragging: false };   // Samples list: the chosen slot, what Copy or Cut took, a drag under way
const keys = new MidiKeys();
const midiOut = new MidiOut('rhythm', 'circuitgm-rhythmdeck-midiout');
let panel = null;
const always = [];   // repainted after every change
const repaint = () => { for (const fn of always) fn(); };

const proj = new RhythmProject({
  template: () => S.template,
  onChange: () => { panel?.paint(); repaint(); paintSong(); paintList(); },
  onStep: (pos) => { panel?.step(pos); paintKeysLive(); paintKnobsLive(); },
});

// ------------------------------------------------------------------ the pack
// A pack in the browser: { name, openedName, index (index.json), files: Map(url -> bytes),
// savedProjects: Set (saved here, kept between visits), notDownloaded: Set }.
async function openPack(buffer, fileName) {
  let zip;
  try { zip = readZip(buffer); } catch { throw new Error('This file could not be opened as a pack (it is not a zip).'); }
  const get = zip.get('index.json');
  if (!get) throw new Error('This file has no index.json, so it is not a Novation Components pack.');
  const index = JSON.parse(new TextDecoder().decode(await get()));
  if (index.product && index.product !== 'circuit-rhythm') throw new Error(`This pack is for "${index.product}". RhythmDECK opens Circuit Rhythm packs (.circuitrhythmpack); TracksDECK opens Circuit Tracks packs.`);
  const files = new Map();
  for (const name of zip.keys()) if (name !== 'index.json') files.set(name, new Uint8Array(await zip.get(name)()));
  return { name: index.name ?? fileName.replace(/\.[^.]+$/, ''), openedName: index.name ?? '', fileName, index, files, savedProjects: new Set(), notDownloaded: new Set() };
}
const sampleEntry = (i) => { const e = S.pack?.index.samples?.[i]; return e?.url && S.pack.files.has(e.url) ? e : null; };
const sampleName = (i) => sampleEntry(i)?.name || (sampleEntry(i) ? `Sample ${i + 1}` : '');

async function loadPackBuffer(buffer, fileName, { remember = true, edits = null } = {}) {
  const pack = await openPack(buffer, fileName);
  proj.unload();
  const renumbered = [];
  if (edits) {
    if (typeof edits.name === 'string') pack.name = edits.name;
    for (const [slot, e] of Object.entries(edits.projects ?? {})) {
      if (!e?.url || !e.bytes?.length) continue;
      pack.index.projects ??= [];
      pack.index.projects[+slot] = { ...(pack.index.projects[+slot] ?? {}), name: e.name ?? '', url: e.url };
      pack.files.set(e.url, new Uint8Array(e.bytes));
      if (e.renumbered) renumbered.push(+slot);
      if (e.saved === false) continue;    // only renumbered after a sample moved
      pack.savedProjects.add(+slot);
      if (e.notDownloaded) pack.notDownloaded.add(+slot);
    }
  }
  pack.bank = new SampleSlots(pack, { projects: () => packProjects(pack), history: () => (proj.loaded && proj.pack === pack ? { entry: proj.entry, snaps: proj.snapshots } : { entry: null, snaps: [] }) });
  for (const slot of renumbered) pack.bank.renumbered.add(slot);
  for (const [i, x] of Object.entries(edits?.samples ?? {})) pack.bank.put(+i, x);
  pack.samplesWaiting = !!edits?.samplesWaiting;
  S.pack = pack;
  S.slot = null;
  S.clip = null;
  if (remember) { await session.savePack(buffer, fileName); await session.saveEdits(null, {}); }
  paintPack();
  const list = packProjects(pack);
  const last = lastProject(pack);
  const firstFull = list.find((e) => !e.empty)?.slot ?? 0;
  await loadProject(list[last] && !list[last].empty ? last : firstFull, { quiet: true });
}
async function loadDefault(which = 0, edits = null) {
  const d = DEFAULT_PACKS[which] ?? DEFAULT_PACKS[0];
  const res = await fetch(`../rhythmgm/${d.file}`);
  if (!res.ok) throw new Error(`The ${d.label} pack could not be loaded (${res.status}).`);
  if (!edits) await session.clear();
  await loadPackBuffer(await res.arrayBuffer(), d.file, { remember: which !== 0, edits });
}
async function loadProject(slot, { quiet = false } = {}) {
  if (!S.pack) return;
  if (proj.loaded && proj.edited && proj.entry.slot !== slot && !quiet) {
    const ok = await ask('Leave this project?', [`Project ${proj.entry.slot + 1} has edits that are not saved. Loading another project throws them away (Save on the panel keeps them).`], 'Load anyway');
    if (!ok) return;
    proj.revert();
  }
  const ok = await proj.load(S.pack, slot);
  if (!ok) { toast('That project could not be loaded.'); return; }
  rememberProject(S.pack, slot);
  panel?.projectLoaded();
  repaint();
  paintSong();
  paintList();
  if (!quiet) toast(proj.entry.fresh ? `Project ${slot + 1} is empty: a new project starts here.` : `Loaded project ${slot + 1} "${proj.entry.name || 'no name'}".`);
}

const LAST_PROJECT = 'circuitgm-rhythmdeck-project:';
const packKey = (pack) => LAST_PROJECT + (pack.openedName || pack.fileName || '');
function lastProject(pack) { try { const v = localStorage.getItem(packKey(pack)); return v == null ? null : +v; } catch { return null; } }
function rememberProject(pack, slot) { try { localStorage.setItem(packKey(pack), String(slot)); } catch { /* private mode */ } }

// Saved between visits (IndexedDB): the pack file opened, and the projects saved into it here.
const DB = 'circuitgm-rhythmdeck';
function openDb() {
  return new Promise((ok, fail) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => ok(r.result);
    r.onerror = () => fail(r.error);
  });
}
async function kv(mode, fn) {
  const db = await openDb();
  return new Promise((ok, fail) => {
    const tx = db.transaction('kv', mode);
    const req = fn(tx.objectStore('kv'));
    tx.oncomplete = () => ok(req?.result);
    tx.onerror = () => fail(tx.error);
  });
}
const session = {
  async savePack(buffer, fileName) { try { await kv('readwrite', (s) => s.put({ buffer, fileName }, 'pack')); } catch { /* private mode */ } },
  // samples: the changed slots, or null to leave the stored ones. One transaction, so the projects
  // kept never name slots by another numbering than the samples kept. False when it failed.
  async saveEdits(state, samples = null) {
    try { await kv('readwrite', (s) => { if (samples) s.put(samples, 'samples'); return s.put(state, 'edits'); }); return true; } catch { return false; }
  },
  async load() {
    try {
      const pack = await kv('readonly', (s) => s.get('pack'));
      const edits = await kv('readonly', (s) => s.get('edits'));
      const samples = edits ? await kv('readonly', (s) => s.get('samples')) : null;
      if (edits && samples) edits.samples = samples;
      return pack || edits ? { buffer: pack?.buffer ?? null, fileName: pack?.fileName ?? '', edits: edits ?? null } : null;
    } catch { return null; }
  },
  async clear() { try { await kv('readwrite', (s) => s.clear()); } catch { /* private mode */ } },
};
function saveSession({ samples = false } = {}) {
  if (!S.pack) return Promise.resolve(true);
  const projects = {}, bank = S.pack.bank;
  for (const slot of new Set([...S.pack.savedProjects, ...bank.renumbered])) {
    const e = S.pack.index.projects?.[slot];
    const bytes = e?.url ? S.pack.files.get(e.url) : null;
    if (bytes) projects[slot] = { name: e.name ?? '', url: e.url, bytes: bytes.slice(), notDownloaded: S.pack.notDownloaded.has(slot), saved: S.pack.savedProjects.has(slot), renumbered: bank.renumbered.has(slot) };
  }
  return session.saveEdits({ name: S.pack.name, projects, defaultPack: S.pack.defaultPack ?? null, samplesWaiting: S.pack.samplesWaiting },
    samples ? Object.fromEntries([...bank.touched].map((i) => [i, bank.get(i)])) : null);
}

function nextPackName(name) {
  const m = /^(.*?)\s*(\d+)$/.exec(name);
  const stem = (m ? m[1] : name).trim() || 'Pack';
  const n = m ? +m[2] + 1 : 2;
  return `${stem.slice(0, 16 - String(n).length - 1)} ${n}`;
}
async function downloadPack() {
  if (!S.pack) return;
  const cur = (S.pack.name || 'Pack').slice(0, 16);
  const suggest = cur === (S.pack.openedName || '').slice(0, 16) ? nextPackName(cur) : cur;
  const nameIn = h('input', { type: 'text', maxlength: 16, value: suggest, spellcheck: 'false', 'aria-label': 'Pack name' });
  const saved = [...S.pack.savedProjects].sort((a, b) => a - b);
  const body = [h('label', { class: 'field' }, 'Pack name (up to 16 characters) ', nameIn),
    `Downloads a new .circuitrhythmpack${saved.length ? ` with the project${saved.length > 1 ? 's' : ''} saved here (${saved.map((i) => i + 1).join(', ')})` : ''}. ${S.pack.bank.touched.size ? 'It has the samples as they are in the Samples list, and every project plays them from their new slots. Send the whole pack to the Circuit Rhythm with Novation Components, not only its samples: the projects on the Rhythm would play the wrong ones. That replaces the pack on the Rhythm.' : 'Samples and the other projects are copied unchanged. Load it onto the Circuit Rhythm with Novation Components.'}`];
  const total = S.pack.bank.total();
  if (total > SAMPLE_LIMIT) body.push(h('p', { class: 'hint warn', text: `The samples add up to ${total.toFixed(1)} s. The Circuit Rhythm holds ${SAMPLE_LIMIT} s and refuses a pack with more: delete or shorten some first.` }));
  if (proj.loaded && proj.edited) body.push(h('p', { class: 'hint warn', text: `Project ${proj.entry.slot + 1} has edits not saved yet: they are left out. Press Save on the panel first to include them.` }));
  setTimeout(() => { nameIn.focus(); nameIn.select(); }, 50);
  if (!(await ask('Download pack', body, 'Download'))) return;
  S.pack.name = nameIn.value.trim().slice(0, 16) || 'Pack';
  $('#pack-name').value = S.pack.name;
  const index = JSON.parse(JSON.stringify(S.pack.index));
  index.name = S.pack.name;
  const entries = [{ name: 'index.json', data: new TextEncoder().encode(JSON.stringify(index, null, 2)) }];
  const dirs = new Set(['projects/', 'samples/']);
  for (const n of S.pack.files.keys()) if (n.includes('/')) dirs.add(n.slice(0, n.lastIndexOf('/') + 1));
  for (const d of [...dirs].sort()) entries.push({ name: d, data: new Uint8Array(0) });
  for (const [n, data] of S.pack.files) entries.push({ name: n, data });
  download(await writeZipDeflate(entries), `${fileSafe(S.pack.name)}.circuitrhythmpack`);
  S.pack.notDownloaded.clear();
  S.pack.samplesWaiting = false;
  S.pack.notKept = false;
  saveSession();
  paintPack();
  panel?.paint();
}
function download(data, fileName) {
  const blob = data instanceof Blob ? data : new Blob([data], { type: 'application/zip' });
  const a = h('a', { href: URL.createObjectURL(blob), download: fileName });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

// ------------------------------------------------------------------ sound
function audio() { const ctx = proj.player.ensure(); if (ctx.state === 'suspended') ctx.resume(); applyVolume(); return ctx; }
function applyVolume() { if (proj.player.master) proj.player.master.gain.value = 0.55 * (+$('#vol').value / 80); }
// A sample played by hand on track t, through the track's macros, mode and mixer strip, as a
// pad press on the Circuit Rhythm.
async function audition(slot, t = panel?.track() ?? 0, note = 60) {
  if (slot == null || !sampleEntry(slot)) return;
  const ctx = audio();
  if (!proj.player.drumBuffers.has(`s${slot}`)) await proj.loadSamples([slot]);
  proj.player.drum({ track: t, note, vel: S.velocity, part: `s${slot}`, d: 60 / (proj.tempo || 120) / 4 * 2 }, ctx.currentTime + 0.005);
}
// The Samples list plays a sample as recorded.
let listSrc = null;
async function listSample(i) {
  try { listSrc?.stop(); } catch { /* ended */ }
  const again = S.playingSample === i;
  S.playingSample = null;
  const e = again ? null : sampleEntry(i);
  if (!e) { paintList(); return; }
  const ctx = audio();
  if (!proj.player.drumBuffers.has(`s${i}`)) await proj.loadSamples([i]);
  const buf = proj.player.drumBuffers.get(`s${i}`);
  if (S.playingSample != null) return;   // another one was started while this was read
  if (!buf) { toast(`Sample ${pad3(i + 1)} could not be played.`); return; }
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.connect(proj.player.master);
  src.start();
  listSrc = src;
  S.playingSample = i;
  src.onended = () => { if (S.playingSample === i && listSrc === src) { S.playingSample = null; paintList(); } };
  paintList();
}

// ------------------------------------------------------------------ macro knobs
function macroText(k, v) {
  switch (MACRO_KEYS[k]) {
    case 'tune': { const s = rhythmTuneSemis(v); return `${s > 0 ? '+' : ''}${s.toFixed(1)}`; }
    case 'hp': { const f = hpHz(v); return f == null ? 'Off' : f >= 1000 ? `${(f / 1000).toFixed(1)}k` : `${Math.round(f)}`; }
    case 'lp': { const f = lpHz(v); return f == null ? 'Open' : f >= 1000 ? `${(f / 1000).toFixed(1)}k` : `${Math.round(f)}`; }
    default: return String(v);
  }
}
function knob(b) {
  const A0 = -135, SW = 270;
  const arc = (from, to) => {
    const pt = (deg) => { const r = (deg - 90) * Math.PI / 180; return [24 + 19 * Math.cos(r), 24 + 19 * Math.sin(r)]; };
    const [a, bb] = from <= to ? [from, to] : [to, from];
    const [x0, y0] = pt(a), [x1, y1] = pt(bb);
    return `M${x0.toFixed(2)} ${y0.toFixed(2)}A19 19 0 ${bb - a > 180 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
  };
  const val = svg('path', { class: 'k-val', d: '' });
  const ptr = svg('line', { class: 'k-ptr', x1: 24, y1: 24, x2: 24, y2: 10 });
  const dial = svg('svg', { viewBox: '0 0 48 48', class: 'k-svg' }, svg('path', { class: 'k-track', d: arc(A0, A0 + SW) }), val, svg('circle', { class: 'k-body', cx: 24, cy: 24, r: 14.5 }), ptr);
  const out = h('output', { class: 'k-out' });
  const el = h('div', { class: 'knob', tabindex: 0, role: 'slider', 'aria-label': b.aria, 'aria-valuemin': 0, 'aria-valuemax': 127 },
    dial, h('span', { class: 'k-label', text: b.label }), out);
  const set = (v) => b.set(clamp(Math.round(v), 0, 127));
  const paint = () => {
    const v = b.get() ?? 0;
    const deg = A0 + SW * (v / 127);
    val.setAttribute('d', b.bipolar() ? arc(A0 + SW * (64 / 127), deg) : arc(A0, deg));
    ptr.setAttribute('transform', `rotate(${deg} 24 24)`);
    out.textContent = b.text(v);
    el.setAttribute('aria-valuenow', v);
    el.setAttribute('aria-valuetext', out.textContent);
    el.classList.toggle('moved', v !== b.def());
  };
  let drag = null;
  el.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; el.setPointerCapture(e.pointerId); drag = { y: e.clientY, v: b.get() ?? 0 }; el.classList.add('drag'); e.preventDefault(); el.focus(); });
  el.addEventListener('pointermove', (e) => { if (drag) set(drag.v + (drag.y - e.clientY) * (e.shiftKey ? 0.25 : 1) * (127 / 150)); });
  const end = () => { drag = null; el.classList.remove('drag'); };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  el.addEventListener('dblclick', () => set(b.def()));
  el.addEventListener('wheel', (e) => { e.preventDefault(); set((b.get() ?? 0) + (e.deltaY < 0 ? 1 : -1) * (e.shiftKey ? 5 : 1)); }, { passive: false });
  el.addEventListener('keydown', (e) => {
    const step = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 10, PageDown: -10 }[e.key];
    if (step) { set((b.get() ?? 0) + step); e.preventDefault(); e.stopPropagation(); }
  });
  return { el, paint };
}
// The eight knobs: the selected track's macros (Sample, Note and step views), or each track's
// level, pan or send in Mixer and FX views (as on the Circuit Rhythm).
const knobPaints = [];
function buildMacros() {
  const row = h('div', { class: 'macro-row', id: 'macro-row' });
  for (let k = 0; k < 8; k++) {
    const caption = h('span', { class: 'm-cap' });
    const mix = () => panel?.mixKnobs?.() ?? null;
    const t = () => panel?.track() ?? 0;
    const kn = knob({
      label: String(k + 1), aria: `Macro ${k + 1}`,
      def: () => mix()?.def ?? MACRO_DEFAULTS[k],
      bipolar: () => { const m = mix(); return m ? !!m.pan : k === 0; },
      text: (v) => { const m = mix(); return m ? m.text(v) : macroText(k, v); },
      get: () => { const m = mix(); if (m) return m.live?.(k) ?? m.get(k); return proj.loaded ? proj.player.live[t()]?.[MACRO_KEYS[k]] ?? proj.macro(t(), k) : MACRO_DEFAULTS[k]; },
      set: (v) => {
        const m = mix();
        if (m) { m.set(k, v); repaint(); return; }
        if (!proj.loaded) return;
        const key = MACRO_KEYS[k];
        // Record mode: while playing the turn is recorded; stopped, with a step chosen, it is
        // written on that step (User Guide p. 43).
        if (proj.recKnob(t(), key, v)) { repaint(); return; }
        const at = panel?.recStep?.();
        if (at && at.t === t()) { proj.setLaneValue(at.t, at.p, key, at.k, null, v); proj.commitLanes(); panel.flash(`${MACRO_NAMES[k]}: ${v} recorded on step ${at.k + 1}.`); repaint(); return; }
        proj.setMacro(t(), k, v);
        repaint();
      },
    });
    const cell = h('div', { class: 'macro' }, kn.el, caption);
    knobPaints.push(kn.paint);
    always.push(() => {
      kn.paint();
      const m = mix();
      cell.classList.toggle('mixk', !!m);
      if (m) {
        caption.textContent = m.label(k);
        const v = m.live?.(k) ?? m.get(k);
        cell.style.setProperty('--mix', m.colour ? m.colour(k, v) : m.pan ? (v === 64 ? '#ffffff' : `color-mix(in srgb, ${v < 64 ? '#4f8bff' : '#ff6fb5'} ${Math.round((Math.abs(v - 64) / 64) * 100)}%, #ffffff)`) : `color-mix(in srgb, var(--tc, #ff7a59) ${Math.round(25 + (v / 127) * 75)}%, #24242e)`);
        cell.style.setProperty('--tc', `var(--t${k + 1})`);
        cell.title = `Track ${k + 1} ${m.name ?? (m.pan ? 'pan' : 'level')}: drag, scroll or arrow keys; double-click for ${m.pan ? 'centre' : m.def}`;
      } else {
        cell.style.removeProperty('--mix');
        caption.textContent = MACRO_NAMES[k];
        cell.title = `Macro ${k + 1}, ${MACRO_NAMES[k]}, of track ${t() + 1}: drag, scroll or arrow keys; double-click for ${MACRO_DEFAULTS[k]}. With Record on, a turn while playing is recorded; stopped, it goes on the chosen step.`;
      }
    });
    row.append(cell);
  }
  return row;
}
let knobsShown = '';
function paintKnobsLive() {
  const m = panel?.mixKnobs?.();
  const t = panel?.track() ?? 0;
  const vals = m ? Array.from({ length: 8 }, (_, k) => m.live?.(k) ?? '').join(',') : MACRO_KEYS.map((key) => proj.player.live[t]?.[key] ?? '').join(',');
  if (vals === knobsShown) return;
  knobsShown = vals;
  repaint();
}

// ------------------------------------------------------------------ pack column
function paintPack() {
  if (!S.pack) return;
  $('#pack-name').value = S.pack.name;
  const list = packProjects(S.pack);
  const full = list.filter((e) => !e.empty).length;
  const samples = (S.pack.index.samples ?? []).filter((s, i) => sampleEntry(i)).length;
  const waiting = S.pack.notDownloaded.size;
  $('#pack-info').textContent = `${full} project${full === 1 ? '' : 's'}, ${samples} sample${samples === 1 ? '' : 's'}${waiting ? ` · ${waiting} saved project${waiting > 1 ? 's' : ''} not downloaded yet` : ''}${S.pack.samplesWaiting ? ' · sample changes not downloaded yet' : ''}`;
  paintList();
  paintSong();
}
function paintList() {
  const ol = $('#itemlist');
  if (!S.pack || !ol || S.dragging) return;
  paintSampleBar();
  const top = ol.scrollTop;
  const q = $('#search').value.trim().toLowerCase();
  ol.textContent = '';
  if (S.list === 'samples') {
    const bank = S.pack.bank, users = bank.users();
    for (let i = 0; i < SLOTS; i++) {
      const name = sampleName(i);
      if (q && !name.toLowerCase().includes(q) && !pad3(i + 1).includes(q)) continue;
      const on = S.slot === i, cut = S.clip?.cut && S.clip.slot === i, by = usedBy(users, i);
      const li = h('li', { id: `sample-${i}`, 'data-sample': i, role: 'option', 'aria-selected': String(on), draggable: name ? 'true' : null,
        class: `${name ? '' : 'empty'}${on ? ' on' : ''}${cut ? ' cut' : ''}${S.playingSample === i ? ' playing' : ''}`,
        title: name ? `${name}, ${bank.seconds(i).toFixed(2)} s. ${by ? `Played by ${by}` : 'No project plays it'}. Click to hear it as recorded; drag it to another slot to move it (Alt: copy).` : `Empty slot${by ? `, but ${by} would play it` : ''}: drop audio files or a sample here` },
      h('span', { class: 'no', text: pad3(i + 1) }), h('span', { class: 'nm', text: name || '(empty)' }),
      h('span', { class: 'len', text: name ? `${bank.seconds(i).toFixed(1)}s` : '' }), h('span', { class: 'play', text: S.playingSample === i ? '■' : name ? '▶' : '' }));
      ol.append(li);
    }
    ol.scrollTop = top;
    if (S.slot != null) ol.setAttribute('aria-activedescendant', `sample-${S.slot}`);
    return;
  }
  ol.removeAttribute('aria-activedescendant');
  for (const e of packProjects(S.pack)) {
    const name = e.empty ? '' : e.name || '(no name)';
    if (q && !name.toLowerCase().includes(q) && !String(e.slot + 1).includes(q)) continue;
    const cur = proj.loaded && proj.entry?.slot === e.slot;
    const li = h('li', { 'data-project': e.slot, class: `${e.empty && !cur ? 'empty' : ''}${cur ? ' on' : ''}${cur && proj.playing ? ' playing' : ''}`, title: e.empty ? 'Empty: load it to start a new project' : 'Click to load it; ▶ plays it' },
      h('span', { class: 'no', text: String(e.slot + 1).padStart(2, '0') }),
      h('span', { class: 'nm', text: (cur && proj.entry.fresh ? '(new project)' : name || '(empty)') + (cur && proj.edited ? ' •' : '') + (S.pack.savedProjects.has(e.slot) ? ' ◦' : '') }),
      h('span', { class: 'play', text: e.empty && !cur ? '' : cur && proj.playing ? '■' : '▶' }));
    ol.append(li);
  }
}

// ------------------------------------------------------------------ sample slots (0.9, js/rd/samples.js)
// "projects 1, 3 and 5", or '' when no project plays the slot.
function usedBy(users, i) {
  const list = [...(users.get(i) ?? [])].sort((a, b) => a - b).map((n) => n + 1);
  if (!list.length) return '';
  if (list.length === 1) return `project ${list[0]}`;
  return `projects ${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
}
function paintSampleBar() {
  const bar = $('#samplebar');
  bar.hidden = S.list !== 'samples';
  $('#itemlist').setAttribute('role', bar.hidden ? 'list' : 'listbox');
  if (bar.hidden) return;
  const bank = S.pack.bank, full = S.slot != null && bank.has(S.slot), total = bank.total(), over = total > SAMPLE_LIMIT;
  $('#smp-load').disabled = S.slot == null;
  $('#smp-edit').disabled = !full;
  for (const id of ['cut', 'copy', 'rename', 'delete']) $(`#smp-${id}`).disabled = !full;
  $('#smp-paste').disabled = !S.clip || S.slot == null;
  $('#smp-undo').disabled = !bank.canUndo;
  $('#smp-redo').disabled = !bank.canRedo;
  $('#smp-secs').textContent = over ? `${total.toFixed(1)} s: ${(total - SAMPLE_LIMIT).toFixed(1)} s over the Rhythm's ${SAMPLE_LIMIT}` : `${total.toFixed(1)} of ${SAMPLE_LIMIT} s · ${(SAMPLE_LIMIT - total).toFixed(1)} s left`;
  $('#smp-meter').value = Math.min(total, SAMPLE_LIMIT);
  bar.classList.toggle('over', over);
}
function chooseSlot(i, { scroll = false } = {}) {
  S.slot = i;
  if (panel?.view() === 'wave') panel.openWave(i);
  paintList();
  if (scroll) $(`#sample-${i}`)?.scrollIntoView({ block: 'nearest' });
}
// After any change: the player and panel, the pack line, and what is kept between visits.
async function slotsChanged(slots, msg, ms) {
  if (!slots) return;
  const pack = S.pack;
  if (slots.includes(S.playingSample)) { try { listSrc?.stop(); } catch { /* ended */ } S.playingSample = null; }
  if (panel) { panel.state.flip = null; panel.state.stepFlip = null; }
  pack.samplesWaiting = true;
  pack.notKept = false;
  await proj.samplesChanged(slots);
  if (S.pack !== pack) return;
  paintPack();
  toast(msg, ms);
  if (!(await saveSession({ samples: true }))) { pack.notKept = true; panel?.paint(); toast('The browser could not keep these samples for your next visit. Download pack to keep your work.', 7000); }
}
const slotText = (i) => `${pad3(i + 1)} ${sampleName(i) || '(empty)'}`;
async function moveSample(from, to) {
  const bank = S.pack.bank, swap = bank.has(to), name = sampleName(from);
  const slots = bank.move(from, to);
  if (!slots) return;
  S.clip = null;
  S.slot = to;
  const st = panel.state;   // the waveform editor stays with its sample
  if (panel.view() === 'wave') { const w = panel.waveSlot(); st.waveSlot = w === from ? to : w === to ? from : w; }
  await slotsChanged(slots, swap ? `Swapped ${pad3(from + 1)} and ${pad3(to + 1)}. Every project follows.` : `Moved ${name} to ${pad3(to + 1)}. Every project follows.`);
}
// Something new goes into slots; asks first when a project plays what is there now.
async function putSamples(items, label, msg) {
  const pack = S.pack, users = pack.bank.users();
  const hit = items.filter(({ slot }) => pack.bank.has(slot) && users.has(slot));
  if (hit.length && !(await ask(hit.length > 1 ? 'Replace samples in use?' : 'Replace a sample in use?', [...hit.map(({ slot, name }) => `${slotText(slot)} is played by ${usedBy(users, slot)}, which will play ${name} instead.`), 'Undo above the list brings it back.'], 'Replace'))) return;
  if (S.pack !== pack) return;
  S.slot = items[items.length - 1].slot;
  await slotsChanged(pack.bank.set(items, label), msg);
}
async function copyTo(from, to) {
  if (from === to) return;
  const s = S.pack.bank.get(from);
  if (s.bytes) await putSamples([{ slot: to, ...s }], 'copy', `Copied ${s.name} to ${pad3(to + 1)}. Projects still play ${pad3(from + 1)}.`);
}
async function pasteSample() {
  const c = S.clip, to = S.slot;
  if (!c || to == null) return;
  if (c.cut) { await moveSample(c.slot, to); return; }
  await putSamples([{ slot: to, name: c.name, bytes: c.bytes, origin: c.origin }], 'paste', `Pasted ${c.name} into ${pad3(to + 1)}.`);
}
function clipSample(cut) {
  if (S.slot == null || !S.pack.bank.has(S.slot)) return;
  S.clip = { cut, slot: S.slot, ...S.pack.bank.get(S.slot) };
  paintList();
  toast(cut ? `Choose a slot and press Paste to move ${S.clip.name} there.` : `Copied ${S.clip.name}. Choose a slot and press Paste.`);
}
async function deleteSample() {
  const i = S.slot, pack = S.pack, bank = pack.bank;
  if (i == null || !bank.has(i)) return;
  const by = usedBy(bank.users(), i), name = sampleName(i);
  let instead = null;
  if (by) {
    const pick = h('select', { 'aria-label': 'Play instead' }, h('option', { value: '', text: 'Nothing: those steps go silent' }));
    for (let n = 0; n < SLOTS; n++) if (n !== i && bank.has(n)) pick.append(h('option', { value: n, text: slotText(n) }));
    if (!(await ask(`Delete ${name}?`, [`It is played by ${by}.`, h('label', { class: 'field' }, 'Those steps should play ', pick), 'Undo above the list brings it back.'], 'Delete'))) return;
    if (S.pack !== pack) return;
    if (pick.value !== '') instead = +pick.value;
  }
  if (S.clip?.cut && S.clip.slot === i) S.clip = null;
  await slotsChanged(bank.remove(i, instead), instead == null ? `Deleted ${name}.` : `Deleted ${name}. Its steps play ${slotText(instead)}.`);
}
async function renameSample() {
  const i = S.slot, pack = S.pack;
  if (i == null || !pack.bank.has(i)) return;
  const input = h('input', { type: 'text', maxlength: 16, value: sampleName(i), spellcheck: 'false', 'aria-label': 'Sample name' });
  setTimeout(() => { input.focus(); input.select(); }, 50);
  if (!(await ask('Rename sample', [h('label', { class: 'field' }, 'Name (up to 16 characters) ', input)], 'Rename')) || S.pack !== pack) return;
  const name = input.value.replace(/[^\x20-\x7e]/g, '').trim().slice(0, 16);
  if (name) await slotsChanged(pack.bank.rename(i, name), `Renamed to ${name}.`);
}
// ---- the waveform editor (0.10, js/rd/waveed.js)
// What a cut did to Start and Length, in words.
function trimNotes(report) {
  const here = proj.entry?.slot, where = (r, ts) => `track${ts.length > 1 ? 's' : ''} ${ts.map((t) => t + 1).join(', ')}${r.project === here ? '' : ` of project ${r.project + 1}`}`;
  const say = (key, pick = (t) => t) => report.filter((r) => r[key].length).map((r) => where(r, r[key].map(pick))).join('; ');
  const moved = say('tracks', (x) => x.t), off = Math.max(0, ...report.flatMap((r) => r.tracks.map((x) => x.off))) / 48;
  const mixed = say('mixed'), lost = say('lost'), slices = say('slices');
  return [moved ? `Start and Length follow on ${moved}${off >= 5 ? ` (up to ${Math.round(off)} ms off: they have 128 steps)` : ''}.` : '',
    mixed ? `Check Start and Length on ${mixed}: other samples use them too, so they were left alone.` : '',
    lost ? `Check ${lost}: a part it played is gone.` : '',
    slices ? `Slices on ${slices} stay at the same fractions of the sample.` : ''].filter(Boolean).join(' ');
}
async function waveChanged(done, text) {
  if (!done) return;
  const notes = trimNotes(done.report);
  panel.flash(`${text} ${notes}`.trim());
  await slotsChanged(done.slots, notes ? `${text} ${notes}` : text, notes ? 7000 : undefined);
}
// A sample name no slot has yet: the name, or with a number after it.
function freeName(base) {
  const taken = new Set(Array.from({ length: SLOTS }, (_, i) => sampleName(i)));
  let name = base;
  for (let n = 2; taken.has(name); n++) name = `${base.slice(0, 15 - String(n).length).trim()} ${n}`;
  return name;
}
const waveApi = {
  sample: (slot) => (isTake(slot) ? S.take : S.pack?.bank.get(slot)) ?? { name: '', bytes: null },
  canonical: async (bytes) => (canonical(bytes) ? bytes : (await toRhythmSample(bytes)).bytes),
  audio: () => ({ ctx: audio(), out: proj.player.master }),
  quiet: () => { if (S.playingSample != null) listSample(S.playingSample); },
  canUndo: () => (takeShown() ? S.take.undoList.length > 0 : !!S.pack?.bank.canUndo),
  canRedo: () => (takeShown() ? S.take.redoList.length > 0 : !!S.pack?.bank.canRedo),
  history: (redo) => { if (!takeShown()) sampleHistory(redo); else if (S.take.history(redo)) { panel.paint(); panel.flash(redo ? 'Redone.' : 'Undone.'); } },
  commit: (slot, bytes, label, region, text, n) => (isTake(slot) ? takeChanged(bytes, text) : waveChanged(S.pack.bank.edit(slot, bytes, label, region, n), text)),
  edited: (slot) => (isTake(slot) ? !!S.take?.edited : !!S.pack?.bank.get(slot).origin),
  restore: (slot) => (isTake(slot) ? takeChanged(S.take.first, 'Back to the recording.') : waveChanged(S.pack.bank.restore(slot), 'Back to the original.')),
  take: { is: isTake, line: takeLine, from: () => S.take?.from ?? '', save: (onTrack) => saveTake(onTrack), again: () => recordTake(), discard: () => discardTake() },
  // Where the sample changes are kept, for the line under the panel.
  kept: () => (!S.pack?.bank.touched.size ? '' : S.pack.notKept ? 'Your sample edits could not be kept in this browser: use Download pack.'
    : S.pack.samplesWaiting ? 'Edits are kept in this browser. Use Download pack to get a file.' : 'Downloaded: your sample edits are in the pack file.'),
  saveNew: async (slot, bytes) => {
    const bank = S.pack.bank, to = bank.nextEmpty(slot + 1);
    if (to == null) { toast('No empty slot: delete a sample first.'); return; }
    const name = freeName(sampleName(slot));
    S.slot = to;
    const slots = bank.set([{ slot: to, name, bytes }], 'crop to new slot'), over = bank.total() - SAMPLE_LIMIT;
    await slotsChanged(slots, `Saved as ${pad3(to + 1)} ${name}.${over > 0 ? ` The samples are now ${over.toFixed(1)} s over the Rhythm's ${SAMPLE_LIMIT} s.` : ''}`, over > 0 ? 7000 : undefined);
  },
};
// ---- resampling (0.14, js/rd/resample.js): record a track, edit it in the waveform editor, save it to a slot
function isTake(slot) { return slot === TAKE; }
function takeShown() { return !!S.take && panel?.view() === 'wave' && isTake(panel.waveSlot()); }
// The pack's sample time with `add` seconds more, and without slot `over`'s sample: { left, text }.
function roomFor(add, over = null) {
  const bank = S.pack.bank, used = bank.total(), now = used - (over == null ? 0 : bank.seconds(over)) + add, left = SAMPLE_LIMIT - now;
  return { left, text: `The pack uses ${used.toFixed(1)} of ${SAMPLE_LIMIT} s; ${left >= 0 ? `${left.toFixed(1)} s left after saving this.` : `this is ${(-left).toFixed(1)} s too long to fit.`}` };
}
function takeLine() {
  if (!S.take) return { text: '', over: true };   // just saved or discarded
  const sec = wavSeconds(S.take.bytes), room = roomFor(sec);
  return { over: room.left < 0 && !canReplace(sec), text: `${sec.toFixed(2)} s, not in the pack yet. ${room.text}${room.left < 0 ? ' Crop it, save over a longer sample, or delete one.' : ''}` };
}
const canReplace = (sec) => { for (let i = 0; i < SLOTS; i++) if (S.pack.bank.has(i) && roomFor(sec, i).left >= 0) return true; return false; };
function takeChanged(bytes, text) { S.take.set(bytes); panel.paint(); panel.flash(text); }
async function resample() {
  if (!proj.loaded) return;
  if (S.take && !takeShown()) panel.openWave(TAKE); else await recordTake();
}
async function recordTake() {
  const t = panel.track(), entry = proj.entry, list = takeChoices(proj, t, panel.pattern());
  const has = (slot) => S.pack.bank.has(slot);
  const pick = h('select', { 'aria-label': 'What to record' }, list.map((c, i) => h('option', { value: i, text: c.label, selected: c.def })));
  const ring = h('input', { type: 'checkbox' }), line = h('p', { class: 'hint', role: 'status' });
  const paint = () => {
    const ev = takeEvents(proj, t, list[+pick.value]), none = !takeHits(ev, t, has), sec = Math.min(ev.length, MAX_TAKE), room = roomFor(sec);
    $('#dlg-ok').disabled = none;
    line.classList.toggle('warn', none || room.left < 0 || ev.length > MAX_TAKE);
    line.textContent = none ? 'Track ' + (t + 1) + ' plays nothing there.'
      : `${ev.length.toFixed(2)} s${ev.length > MAX_TAKE ? `: only the first ${MAX_TAKE} s are recorded, the Rhythm's longest sample` : ring.checked ? ', or longer while the last sound rings' : ''}. ${room.text}${room.left < 0 ? ' You can record it and crop it before saving.' : ''}`;
  };
  pick.addEventListener('change', paint);
  ring.addEventListener('change', paint);
  const answer = ask(`Resample track ${t + 1}`, [h('label', { class: 'field' }, 'Record ', pick),
    h('label', { class: 'check' }, ring, ' Let the last sound ring out (leave off for a loop)'), line,
    S.take ? 'This replaces the recording that is not saved yet.' : null].filter(Boolean), 'Record');
  paint();
  if (!(await answer) || proj.entry !== entry) return;
  const what = list[+pick.value], from = `track ${t + 1}, ${what.label[0].toLowerCase()}${what.label.slice(1).replace(', as chained now', '')}`;
  const at = { entry, track: t, ticks: takeEvents(proj, t, what).ticks, tempo: proj.tempo, pattern: what.scene == null ? what.from : null, scene: what.scene ?? null };
  toast('Recording…', 20000);
  let r;
  try { r = await renderTake(proj, t, what, { ring: ring.checked }); } catch { toast('This browser could not make the recording.', 6000); return; }
  if (!r) { toast('That came out silent, so nothing was kept.', 6000); return; }
  S.take = new Take({ bytes: bytesOf(r.x), name: what.name, from, at });
  panel.openWave(TAKE);
  toast(`Recorded ${from}.${r.db ? ` Turned down ${(-r.db).toFixed(1)} dB so it doesn't clip.` : ''}`, r.db ? 6000 : undefined);
}
// Where a recording can play: the track and pattern to choose, and in words what that changes.
function trackPicker(take) {
  const { at } = take, same = at.entry === proj.entry, fit = fitPattern(at.ticks);
  const plans = Array.from({ length: 8 }, (_, t) => proj.takePlan(t)), free = plans.findIndex((x) => !x.used.length);
  const list = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);
  const tracks = h('select', { 'aria-label': 'Track' }, plans.map((x, t) => h('option', { value: t, selected: t === (free >= 0 ? free : same ? at.track : panel.track()), text: `Track ${t + 1}${!x.used.length ? ' (no hits)' : same && t === at.track ? ' (recorded from)' : ''}` })));
  const pats = h('select', { 'aria-label': 'Pattern' }, plans.map((_, p) => h('option', { value: p, text: `Pattern ${p + 1}` })));
  const text = h('p', { class: 'hint' }), warn = h('p', { class: 'hint warn' });
  // The pattern the track plays where the recording came from, so it is heard in its place.
  const start = () => { const t = +tracks.value; pats.value = same && t === at.track && at.pattern != null ? at.pattern : same && at.scene != null ? proj.song.scenes[at.scene].chains[t].start : proj.sel[t].start; };
  const paint = () => {
    const t = +tracks.value, p = +pats.value, { used, plain } = plans[t], others = used.filter((x) => x !== p).map((x) => x + 1), scenes = proj.scenesWith(t, p).map((i) => i + 1);
    text.textContent = fit ? `One hit on step 1, in a pattern of ${fit.text}. ${scenes.length ? `Scene${scenes.length > 1 ? 's' : ''} ${list(scenes)} play${scenes.length > 1 ? '' : 's'} it.` : 'No saved scene plays this pattern.'}` : '';
    const w = !fit ? ['It is longer than one pattern can be (32 steps at 1/4). Save it to a slot, or record something shorter.'] : [
      used.includes(p) ? `The hits in pattern ${p + 1} are replaced.` : '',
      others.length && !plain ? `The track's knobs and Sample Mode go to their defaults, which also changes pattern${others.length > 1 ? 's' : ''} ${list(others)}.` : '',
      Math.abs(at.tempo - proj.tempo) > 0.01 ? `It was recorded at ${at.tempo} BPM and this project is at ${proj.tempo}, so it won't be in time.` : ''];
    warn.textContent = w.filter(Boolean).join(' ');
    warn.hidden = !warn.textContent;
  };
  start();
  tracks.addEventListener('change', () => { start(); paint(); });
  pats.addEventListener('change', paint);
  paint();
  return { fit, body: [h('label', { class: 'field' }, 'Play it on ', tracks, pats), text, warn],
    put: (slot) => { const t = +tracks.value, p = +pats.value; proj.putTake(t, p, { slot, steps: fit.steps, rate: fit.rate, like: same ? at.track : null }); return { t, p, both: same && t !== at.track }; } };
}
// onTrack: also play it from a track (Put on track).
async function saveTake(onTrack) {
  const take = S.take, pack = S.pack, bank = pack.bank, users = bank.users(), sec = wavSeconds(take.bytes);
  const start = S.slot ?? proj.defaultSample(panel.track()) ?? 0, empty = bank.nextEmpty(start);
  const pick = h('select', { 'aria-label': 'Sample slot' }, Array.from({ length: SLOTS }, (_, i) => h('option', { value: i, text: slotText(i), selected: i === (empty ?? start) })));
  const nameIn = h('input', { type: 'text', maxlength: 16, value: freeName(take.name), spellcheck: 'false', 'aria-label': 'Sample name' });
  const used = h('p', { class: 'hint warn' }), line = h('p', { class: 'hint', role: 'status' });
  const entry = proj.entry, on = onTrack ? trackPicker(take) : null;
  const paint = () => {
    const to = +pick.value, full = bank.has(to), room = roomFor(sec, to), by = usedBy(users, to);
    used.hidden = !full;
    used.textContent = full ? `This replaces ${sampleName(to)}${by ? `, and ${by} will play the recording instead` : ''}. Undo above the Samples list brings it back.` : '';
    line.textContent = `${sec.toFixed(2)} s. ${room.text}`;
    line.classList.toggle('warn', room.left < 0);
    $('#dlg-ok').disabled = room.left < 0 || (!!on && !on.fit);
  };
  pick.addEventListener('change', paint);
  const answer = ask(on ? 'Put the recording on a track' : 'Save the recording', [...(on?.body ?? []), h('label', { class: 'field' }, 'Slot ', pick), h('label', { class: 'field' }, 'Name (up to 16 characters) ', nameIn), used, line], on ? 'Put on track' : 'Save');
  paint();
  if (!(await answer) || S.pack !== pack || S.take !== take || proj.entry !== entry) return;
  const to = +pick.value, name = nameIn.value.replace(/[^\x20-\x7e]/g, '').trim().slice(0, 16) || take.name;
  S.take = null;
  S.slot = to;
  panel.state.waveSlot = to;
  const slots = bank.set([{ slot: to, name, bytes: take.bytes }], 'save recording');
  if (on) {
    const { t, p, both } = on.put(to);
    panel.selectTrack(t);
    panel.selectView('sample');
    await slotsChanged(slots, `${name} plays on track ${t + 1}, pattern ${p + 1}. ${both ? `Track ${take.at.track + 1} still plays too: mute it to hear only the recording. ` : ''}Save keeps it in the project.`, 7000);
    return;
  }
  await slotsChanged(slots, `Saved as ${pad3(to + 1)} ${name}. ${(SAMPLE_LIMIT - bank.total()).toFixed(1)} s left in the pack.`);
}
async function discardTake() {
  if (!(await ask('Discard the recording?', ['It is not in a slot, so this cannot be undone.'], 'Discard'))) return;
  S.take = null;
  panel.state.waveSlot = null;
  panel.paint();
}
// Audio files into slot `at` and, for more than one, the empty slots after it.
async function loadFiles(fileList, at) {
  const pack = S.pack, bank = pack.bank, items = [], bad = [], cut = [];
  const files = [...fileList], taken = new Set([at]);
  if (!files.length) return;
  toast(files.length > 1 ? `Reading ${files.length} files…` : `Reading ${files[0].name}…`, 20000);
  let noRoom = 0;
  for (const f of files) {
    let slot = at;
    if (items.length) {
      slot = null;
      for (let n = 1; n < SLOTS && slot == null; n++) { const i = (at + n) % SLOTS; if (!bank.has(i) && !taken.has(i)) slot = i; }
      if (slot == null) { noRoom++; continue; }
    }
    try {
      const s = await toRhythmSample(new Uint8Array(await f.arrayBuffer()));
      const name = fitName(f.name.replace(/\.[^.]+$/, '')) || `Sample ${slot + 1}`;
      if (s.cut) cut.push(name);
      items.push({ slot, name, bytes: s.bytes });
      taken.add(slot);
    } catch { bad.push(f.name); }
  }
  if (S.pack !== pack) return;
  const notes = [cut.length ? `${cut.join(', ')} cut to ${MAX_SECONDS} s, the Rhythm's longest sample.` : '', bad.length ? `This browser could not read ${bad.join(', ')}.` : '', noRoom ? `No empty slot for ${noRoom} file${noRoom > 1 ? 's' : ''}.` : ''].filter(Boolean).join(' ');
  if (!items.length) { toast(notes, 7000); return; }
  await putSamples(items, 'load', `${items.length === 1 ? `Loaded ${items[0].name} into ${pad3(items[0].slot + 1)}.` : `Loaded ${items.length} samples into slots ${items.map((x) => pad3(x.slot + 1)).join(', ')}.`} ${notes}`.trim());
}
async function sampleHistory(redo) {
  const bank = S.pack?.bank;
  const done = redo ? bank?.redo() : bank?.undo();
  if (!done) { toast(redo ? 'No sample change to redo.' : 'No sample change to undo.'); return; }
  S.clip = null;
  await slotsChanged(done.slots, `${redo ? 'Redone' : 'Undone'}: ${done.label}.`);
}
function bindSamples() {
  const on = (id, fn) => $(`#smp-${id}`).addEventListener('click', (e) => { fn(); if (e.detail) $('#itemlist').focus({ preventScroll: true }); });
  on('load', () => $('#file-sample').click());
  on('edit', () => { if (S.slot != null && S.pack.bank.has(S.slot)) panel.openWave(S.slot); });
  on('cut', () => clipSample(true));
  on('copy', () => clipSample(false));
  on('paste', pasteSample);
  on('rename', renameSample);
  on('delete', deleteSample);
  on('undo', () => sampleHistory(false));
  on('redo', () => sampleHistory(true));
  $('#smp-redo').after(infoTip('Click a sample to choose and hear it; double-click it, or press Edit, to open it in the waveform editor. Drag it to another slot to move it; if the slot is taken the two swap, and Alt-drag copies. Every project in the pack is renumbered, so it keeps playing the same sounds. Drop audio files on a slot, or press Load; more than one file fill the empty slots after it. Files become 48 kHz mono, 32 s at most. With the list chosen: ↑↓ choose, Enter plays, Delete deletes, F2 renames, Ctrl (⌘) X, C, V, Z. Undo here is for samples only; the panel has its own for steps.', 'Help for the samples').btn);
  $('#file-sample').addEventListener('change', (e) => { const files = [...e.target.files]; e.target.value = ''; if (S.slot != null) loadFiles(files, S.slot); });
  const ol = $('#itemlist');
  ol.addEventListener('keydown', (e) => {
    if (S.list !== 'samples' || !S.pack) return;
    const cmd = e.ctrlKey || e.metaKey, key = e.key.toLowerCase();
    let fn = null;
    if (cmd && !e.altKey) fn = { x: () => clipSample(true), c: () => clipSample(false), v: pasteSample, z: () => sampleHistory(e.shiftKey), y: () => sampleHistory(true) }[key];
    else if (!e.altKey && !e.shiftKey) {
      const step = (d) => {
        const shown = [...ol.querySelectorAll('li[data-sample]')].map((li) => +li.dataset.sample);
        const at = shown.indexOf(S.slot);
        if (shown.length) chooseSlot(shown[at < 0 ? 0 : clamp(at + d, 0, shown.length - 1)], { scroll: true });
      };
      fn = { arrowdown: () => step(1), arrowup: () => step(-1), enter: () => { if (S.slot != null) listSample(S.slot); }, delete: deleteSample, backspace: deleteSample, f2: renameSample }[key];
    }
    if (!fn) return;
    e.preventDefault();
    e.stopPropagation();
    fn();
  });
  // Drag: a sample from the list, or audio files from the computer.
  let from = null, over = null;
  const mark = (li) => { if (li === over) return; over?.classList.remove('drop'); over = li; over?.classList.add('drop'); };
  const target = (e) => (S.list === 'samples' ? e.target.closest?.('li[data-sample]') : null);
  const files = (e) => [...(e.dataTransfer?.types ?? [])].includes('Files');
  // The list isn't rebuilt while a row is held (a sample ending would take the row away before the
  // drag starts, or before the click); a repaint missed meanwhile is made up after.
  ol.addEventListener('pointerdown', () => { S.dragging = true; });
  for (const t of ['pointerup', 'pointercancel']) window.addEventListener(t, () => { if (S.dragging && from == null) { S.dragging = false; setTimeout(paintList); } });
  ol.addEventListener('dragstart', (e) => {
    const li = target(e);
    if (!li) return;
    from = +li.dataset.sample;
    S.dragging = true;
    e.dataTransfer.effectAllowed = 'copyMove';
    e.dataTransfer.setData('text/plain', sampleName(from));
  });
  ol.addEventListener('dragover', (e) => {
    const li = target(e);
    if (!li || (from == null && !files(e))) { mark(null); return; }
    e.preventDefault();
    e.dataTransfer.dropEffect = from == null || e.altKey ? 'copy' : 'move';
    mark(li);
  });
  ol.addEventListener('dragleave', (e) => { if (!ol.contains(e.relatedTarget)) mark(null); });
  ol.addEventListener('drop', (e) => {
    const li = target(e), src = from;
    mark(null);
    if (!li || (src == null && !files(e))) return;
    e.preventDefault();
    e.stopPropagation();
    const to = +li.dataset.sample;
    from = null;
    S.dragging = false;
    if (src == null) loadFiles(e.dataTransfer.files, to);
    else if (e.altKey) copyTo(src, to);
    else moveSample(src, to);
  });
  ol.addEventListener('dragend', () => { from = null; S.dragging = false; mark(null); paintList(); });
  // A file dropped beside the list must not replace the page.
  for (const t of ['dragover', 'drop']) window.addEventListener(t, (e) => { if (files(e)) e.preventDefault(); });
}
function paintSong() {
  const sel = $('#song-pick');
  if (!S.pack || !sel) return;
  const list = packProjects(S.pack);
  const want = list.map((e) => `${e.slot}:${e.empty ? '' : e.name}`).join('|');
  if (sel.dataset.sig !== want) {
    sel.textContent = '';
    for (const e of list) sel.append(h('option', { value: e.slot, text: `${String(e.slot + 1).padStart(2, '0')} ${e.empty ? '(empty)' : e.name || '(no name)'}` }));
    sel.dataset.sig = want;
  }
  if (proj.loaded) sel.value = String(proj.entry.slot);
  const b = $('#song-play');
  b.textContent = proj.playing ? '■' : '▶';
  b.classList.toggle('on', proj.playing);
}

// ------------------------------------------------------------------ keyboard
const KEY_ROW = 'awsedftgyhujkolp;';
const BLACK = new Set([1, 3, 6, 8, 10]);
function noteOn(n, vel = S.velocity) {
  if (S.held.has(n)) return;
  S.held.add(n);
  audio();
  const v = S.velocity;
  S.velocity = vel;
  panel?.keyPress(n);
  S.velocity = v;
  paintKeys();
}
function noteOff(n) { if (!S.held.delete(n)) return; panel?.keyRelease(n); paintKeys(); }
function panic() { for (const n of [...S.held]) noteOff(n); }
function buildKeys() {
  const el = $('#keys');
  el.textContent = '';
  const lo = S.octave * 12 + 12;
  for (let n = lo; n < lo + 37; n++) {
    const pc = n % 12;
    const key = h('button', { type: 'button', class: `key${BLACK.has(pc) ? ' black' : ''}`, 'data-note': n, tabindex: -1, 'aria-label': `Note ${n}` });
    if (n - lo < KEY_ROW.length) key.append(h('span', { text: KEY_ROW[n - lo].toUpperCase() }));
    if (pc === 0) key.append(h('i', { text: `C${Math.floor(n / 12) - 1}` }));
    el.append(key);
  }
  $('#oct').textContent = `C${S.octave}`;
  paintKeys();
}
function paintKeys() { for (const k of $('#keys').children) k.classList.toggle('down', S.held.has(+k.dataset.note)); }
// The keys of the notes the project is playing on the selected track.
function paintKeysLive() {
  const { notes } = soundingNow(proj.player, panel?.state.track ?? 0);
  for (const k of $('#keys').children) k.classList.toggle('sound', notes.has(+k.dataset.note));
}
function setOctave(o) { panic(); S.octave = clamp(o, 0, 6); buildKeys(); panel?.paint(); }
function bindKeys() {
  const el = $('#keys');
  let mouse = null;
  const at = (e) => { const k = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('.key'); return k ? +k.dataset.note : null; };
  el.addEventListener('pointerdown', (e) => { const n = at(e); if (n == null) return; el.setPointerCapture(e.pointerId); mouse = n; noteOn(n); e.preventDefault(); });
  el.addEventListener('pointermove', (e) => { if (mouse == null) return; const n = at(e); if (n != null && n !== mouse) { noteOff(mouse); mouse = n; noteOn(n); } });
  const up = () => { if (mouse != null) noteOff(mouse); mouse = null; };
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  const typing = (e) => /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) && e.target.type !== 'checkbox' && e.target.type !== 'range';
  const down = new Map();
  window.addEventListener('keydown', (e) => {
    if ($('#dlg').open || e.metaKey || e.ctrlKey || e.altKey || typing(e)) return;
    const key = e.key.toLowerCase();
    if (key === ' ' && (e.target.tagName !== 'BUTTON' || e.target.closest('#tracks'))) { e.preventDefault(); audio(); proj.toggle(); return; }
    if (key === 'escape') { panic(); if (proj.playing) proj.stop(); return; }
    if (e.repeat) return;
    if (key === '\\') { e.preventDefault(); setSide(!$('#app').classList.contains('side-hidden')); return; }
    if (key === 'r' && proj.loaded) { e.preventDefault(); panel.setRecord(!panel.recording()); return; }
    if (key === 'z') return setOctave(S.octave - 1);
    if (key === 'x') return setOctave(S.octave + 1);
    if (/^[1-8]$/.test(key)) { panel.selectTrack(+key - 1); return; }
    const i = KEY_ROW.indexOf(key);
    if (i < 0) return;
    const n = S.octave * 12 + 12 + i;
    down.set(key, n);
    noteOn(n);
  });
  window.addEventListener('keyup', (e) => { const key = e.key.toLowerCase(); if (down.has(key)) { noteOff(down.get(key)); down.delete(key); } });
  window.addEventListener('blur', () => { for (const n of down.values()) noteOff(n); down.clear(); });
}

// MIDI keyboard: notes play the selected track; channel 10 notes 36-51 hit tracks 1-8 as the
// Circuit Rhythm's own MIDI note map (36, 38, 40, 41, 43, 45, 47, 48 on its drum channel).
const DRUM_NOTES = [36, 38, 40, 41, 43, 45, 47, 48];
const KB_KEY = 'circuitgm-rhythmdeck-midikeys';
keys.onNote = (on, note, velocity, ch) => {
  const t = ch === 9 ? DRUM_NOTES.indexOf(note) : -1;
  if (t >= 0) { if (on) { panel.selectTrack(t); noteOn(60, velocity); setTimeout(() => noteOff(60), 50); } return; }
  if (on) noteOn(note, velocity); else noteOff(note);
};
keys.onAllOff = () => panic();
function paintKb() {
  const on = keys.enabled && keys.inputs.length > 0;
  $('#kb-led').classList.toggle('on', on);
  $('#kb-text').textContent = keys.error ?? (keys.enabled ? (on ? `Keyboard: ${keys.inputs[0]}${keys.inputs.length > 1 ? ` +${keys.inputs.length - 1}` : ''}` : 'No MIDI keyboard found: plug one in') : 'No MIDI keyboard');
  $('#kb-btn').hidden = keys.enabled;
}
keys.addEventListener('change', paintKb);

// ------------------------------------------------------------------ page bits
function setSide(hidden) {
  $('#app').classList.toggle('side-hidden', hidden);
  const b = $('#side-toggle');
  b.textContent = hidden ? '›' : '‹';
  b.setAttribute('aria-expanded', String(!hidden));
  try { localStorage.setItem('circuitgm-rhythmdeck-side', hidden ? 'hidden' : 'shown'); } catch { /* private mode */ }
  requestAnimationFrame(() => panel?.paint());
}
let toastTimer = null;
function toast(msg, ms = 3200) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}
function ask(title, body, ok = 'OK') {
  const dlg = $('#dlg');
  $('#dlg-title').textContent = title;
  const b = $('#dlg-body');
  b.textContent = '';
  for (const x of body) b.append(typeof x === 'string' ? h('p', { text: x }) : x);
  $('#dlg-ok').textContent = ok;
  $('#dlg-ok').disabled = false;
  return new Promise((done) => {
    const close = () => { dlg.removeEventListener('close', close); done(dlg.returnValue === 'ok'); };
    dlg.addEventListener('close', close);
    dlg.returnValue = '';
    dlg.showModal();
  });
}

async function openPackFile(f) {
  if (!(await okToReplace('Open another pack'))) return;
  try { await loadPackBuffer(await f.arrayBuffer(), f.name); toast(`Opened "${S.pack.name || f.name}".`); } catch (err) { toast(err.message, 6000); }
}
function bindUI() {
  $('#side-toggle').addEventListener('click', () => setSide(!$('#app').classList.contains('side-hidden')));
  $('#dlg-cancel').addEventListener('click', () => $('#dlg').close('cancel'));
  $('#pack-open').addEventListener('click', () => $('#file-pack').click());
  $('#file-pack').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (f) openPackFile(f);
  });
  // A pack can be dropped anywhere on the page, as in TracksDECK (audio files go on a slot of the Samples list).
  window.addEventListener('drop', (e) => {
    const f = [...(e.dataTransfer?.files ?? [])];
    if (!f.length || e.target.closest?.('#itemlist')) return;
    const pack = f.find((x) => /\.(circuitrhythmpack|zip)$/i.test(x.name));
    if (pack) openPackFile(pack);
    else if (f.some((x) => /\.circuittrackspack$/i.test(x.name))) toast('That is a Circuit Tracks pack. Open it in TracksDECK (Decks & Makers menu).', 6000);
    else toast('Drop a .circuitrhythmpack here, or audio files on a slot in the Samples list.', 6000);
  });
  $('#pack-save').addEventListener('click', downloadPack);
  $('#pack-default').addEventListener('change', async (e) => {
    const which = +e.target.value;
    e.target.value = '';
    if (Number.isNaN(which) || !(await okToReplace(`Load ${DEFAULT_PACKS[which].label}`))) return;
    try { await loadDefault(which); toast(`Loaded ${DEFAULT_PACKS[which].label}.`); } catch (err) { toast(err.message, 6000); }
  });
  $('#pack-name').addEventListener('change', (e) => { if (S.pack) { S.pack.name = e.target.value.trim().slice(0, 16); saveSession(); } });
  $('#list-kind').addEventListener('change', (e) => { S.list = e.target.value; $('#search').value = ''; paintList(); });
  $('#search').addEventListener('input', paintList);
  $('#itemlist').addEventListener('click', async (e) => {
    const sm = e.target.closest('li[data-sample]');
    if (sm) {
      S.slot = +sm.dataset.sample;
      // The second click of a double-click opens the editor. (The list is rebuilt after the first,
      // so the browser's own dblclick can't be used.)
      if (e.detail === 2 && S.lastClick === S.slot && S.pack.bank.has(S.slot)) { if (S.playingSample != null) listSample(S.playingSample); panel.openWave(S.slot); return; }
      S.lastClick = S.slot;
      if (panel.view() === 'wave') { panel.wave.stop(); panel.openWave(S.slot); }
      listSample(S.slot);
      return;
    }
    const pj = e.target.closest('li[data-project]');
    if (!pj) return;
    const slot = +pj.dataset.project;
    if (!proj.loaded || proj.entry.slot !== slot) await loadProject(slot);
    if (e.target.closest('.play') && proj.loaded && proj.entry.slot === slot) { audio(); proj.toggle(); }
  });
  $('#song-pick').addEventListener('change', (e) => loadProject(+e.target.value));
  $('#song-play').addEventListener('click', () => { audio(); proj.toggle(); });
  $('#oct-down').addEventListener('click', () => setOctave(S.octave - 1));
  $('#oct-up').addEventListener('click', () => setOctave(S.octave + 1));
  $('#vel').addEventListener('input', (e) => { S.velocity = +e.target.value; $('#vel-out').textContent = e.target.value; });
  $('#vol').addEventListener('input', applyVolume);
  $('#kb-btn').addEventListener('click', async () => {
    if (await keys.enable()) { try { localStorage.setItem(KB_KEY, '1'); } catch { /* private mode */ } }
    paintKb();
  });
  proj.player.midiOut = midiOut;
  mountMidi({ out: midiOut, keys, device: 'Circuit Rhythm', toast, keyboard: {
    enable: async () => { if (await keys.enable()) { try { localStorage.setItem(KB_KEY, '1'); } catch { /* private mode */ } } },
    disable: () => { keys.disable(); try { localStorage.setItem(KB_KEY, '0'); } catch { /* private mode */ } },
  } });
  const setKeySize = (size) => {
    document.body.dataset.keys = size;
    document.querySelectorAll('#keysize button').forEach((b) => b.classList.toggle('on', b.dataset.size === size));
    try { localStorage.setItem('circuitgm-rhythmdeck-keys', size); } catch { /* private mode */ }
  };
  document.querySelectorAll('#keysize button').forEach((b) => b.addEventListener('click', () => setKeySize(b.dataset.size)));
  $('#keysize').parentElement.after(infoTip('Keys play the selected track\'s sample at that note (A-K row, Z/X octave); 1-8 choose the track; Space plays; R records.', 'Help for the keyboard').btn);
  let size = 'm';
  try { size = localStorage.getItem('circuitgm-rhythmdeck-keys') || 'm'; } catch { /* private mode */ }
  setKeySize(/^[sml]$/.test(size) ? size : 'm');
  window.addEventListener('beforeunload', (e) => {
    saveSession();
    if (S.take || (proj.loaded && proj.edited)) { e.preventDefault(); e.returnValue = ''; }
  });
}
async function okToReplace(action) {
  const waiting = S.pack?.notDownloaded.size ?? 0;
  const edited = proj.loaded && proj.edited, samples = !!S.pack?.samplesWaiting;
  if (!waiting && !edited && !samples) return true;
  const what = [edited ? `project ${proj.entry.slot + 1} has edits not saved` : null, waiting ? `${waiting} saved project${waiting > 1 ? 's are' : ' is'} not downloaded yet` : null, samples ? 'the sample changes are not downloaded yet' : null].filter(Boolean).join(', and ');
  return ask(action, [`In this pack ${what}. ${action} replaces it in the browser. Download pack first to keep your work.`], action);
}

async function start() {
  const res = await fetch(TEMPLATE_URL);
  if (res.ok) S.template = await res.arrayBuffer();
  bindUI();
  bindSamples();
  bindKeys();
  buildKeys();
  panel = buildPanel($('#tracks'), {
    proj,
    projects: () => (S.pack ? packProjects(S.pack) : []),
    loadProject: (slot) => loadProject(slot),
    sampleCount: () => 128,
    sampleName,
    audition: (slot, t, note) => audition(slot, t, note),
    wave: waveApi,
    resample: () => resample(),
    takeWaiting: () => !!S.take,
    usedBy: (i) => (S.pack ? usedBy(S.pack.bank.users(), i) : ''),
    lockText: (key, v) => (MACRO_KEYS.includes(key) ? macroText(MACRO_KEYS.indexOf(key), v) : key === 'pan' ? (v === 64 ? 'C' : v < 64 ? `L${64 - v}` : `R${v - 64}`) : String(v)),
    stopAudition: () => {},
    velocity: () => S.velocity,
    octave: () => S.octave,
    keysHeld: () => S.held.size > 0,
    setOctave: (o) => setOctave(o),
    volume: () => +$('#vol').value,
    setVolume: (v) => { $('#vol').value = v; applyVolume(); },
    projectSaved: (slot) => { S.pack.notDownloaded.add(slot); saveSession(); paintPack(); },
    knobsChanged: () => repaint(),
  });
  panel.macroSlot.append(buildMacros());
  let side = 'shown';
  try { side = localStorage.getItem('circuitgm-rhythmdeck-side') || 'shown'; } catch { /* private mode */ }
  setSide(side === 'hidden');
  paintKb();
  try {
    const saved = await session.load();
    if (saved?.buffer) await loadPackBuffer(saved.buffer, saved.fileName, { remember: false, edits: saved.edits });
    else await loadDefault(0, saved?.edits ?? null);
    if (saved?.buffer || S.pack.savedProjects.size) toast(`Carried on from your last visit: "${S.pack.name}".`, 5000);
  } catch {
    try { await loadDefault(0); } catch (e2) { $('#pack-info').textContent = e2.message; return; }
  }
  try {
    const perm = await navigator.permissions?.query({ name: 'midi', sysex: false });
    if (perm?.state === 'granted' && localStorage.getItem(KB_KEY) === '1') keys.enable();
  } catch { /* optional */ }
}

// For the console and the automated tests.
window.rhythmdeck = { S, proj, midiOut, loadProject, audition, panel: () => panel, downloadPack, loadPackBuffer };
start();
