// CircuitTrim page: load a Circuit Tracks / Circuit Rhythm pack, show which samples and patches
// its projects use, and save a copy without the rest. Every project is kept, or (Advanced) just one
// ("Keep: only project N"), or chosen ones, also from other packs ("Keep: chosen projects",
// js/circuittrim-pick.js and js/packmerge.js). The trimming itself is compactPack (js/pack.js). Circuit2MIDI and MIDI2Circuit can hand a pack over (js/handoff.js).
import { setupMode } from './mode.js';
import { fitName } from './names.js';
import { loadPack, compactPack, findUsage } from './pack.js?v=20261227m';
import { writeMerged, chosenName } from './packmerge.js?v=20261227n';
import { setupPicker } from './circuittrim-pick.js?v=20261229br';
import { takeHandoff } from './handoff.js';
import { PROJECT_COLOURS } from './convert.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== null && v !== false) e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids) if (k != null) e.append(k);
  return e;
};
const mb = (n) => `${(n / 1e6).toFixed(n < 1e7 ? 2 : 1)} MB`;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const projName = (p) => p.name || `Project ${p.slot + 1}`;

let pack = null;
let fileName = '';
let only = null;              // Keep: null = every project, else the one project slot kept
const usage = () => (only == null ? pack.usage : findUsage(pack, only));
setupMode('circuittrim');
const picker = setupPicker({ $, el, setStatus, changed: showAll });

// ---------- 1. Load ----------

const drop = $('drop');
$('file').addEventListener('change', (e) => { if (e.target.files[0]) openFile(e.target.files[0]); e.target.value = ''; });
for (const ev of ['dragenter', 'dragover']) drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); });
for (const ev of ['dragleave', 'drop']) drop.addEventListener(ev, () => drop.classList.remove('over'));
drop.addEventListener('drop', (e) => {
  e.preventDefault();
  const f = e.dataTransfer.files[0];
  // While projects are being chosen, a pack dropped beside the boxes (js/loadstep.js passes it on
  // here as an event of its own) joins the others instead of replacing them.
  if (f && picker.on && !e.isTrusted) {
    picker.add(f);
    drop.dispatchEvent(new CustomEvent('loaded', { detail: fileName }));   // the first pack is still in: keep its box small
  }
  else if (f) openFile(f);
});

// Opened from "Trim this pack in CircuitTrim" (Circuit2MIDI or MIDI2Circuit): take the pack it handed over.
const FROM = { circuit2midi: 'Circuit2MIDI', midi2circuit: 'MIDI2Circuit' };
const from = new URLSearchParams(location.search).get('from');
if (FROM[from]) {
  history.replaceState(null, '', location.pathname);
  (async () => {
    let item = null;
    try { item = await takeHandoff('circuittrim'); } catch { /* storage blocked */ }
    if (item) openFile(new File([item.buffer], item.fileName));
    else setStatus('load-status', `The pack from ${FROM[from]} could not be found (it is only kept for a few minutes, in this browser). Drop the pack here instead.`, true);
  })();
}

async function openFile(file) {
  setStatus('load-status', `Reading ${file.name}…`);
  for (const id of ['step-projects', 'step-sounds', 'step-save']) $(id).hidden = true;
  $('packinfo').hidden = true;
  picker.stop();
  try {
    const buffer = await file.arrayBuffer();
    pack = await loadPack(buffer, file.name);
  } catch (err) {
    pack = null;
    setStatus('load-status', err.message, true);
    return;
  }
  setStatus('load-status', '');
  fileName = file.name;
  only = null;
  $('name').value = fitName(pack.name);     // Components allows 16 characters
  showPackInfo();
  fillKeep();
  showAll();
  $('drop').dispatchEvent(new CustomEvent('loaded', { detail: file.name }));   // js/loadstep.js
}

function showAll() {
  document.querySelector('#step-save h2 .t').textContent = picker.on ? 'Save the new pack' : 'Save the trimmed pack';
  $('save').textContent = picker.on ? 'Download new pack' : 'Download trimmed pack';
  $('slots-note').hidden = $('legend-out').hidden = $('merge').hidden = picker.on;
  $('merge-note').hidden = !picker.on;
  showProjects();
  showSounds();
  showSave();
}

// Keep: every project, or only one (Advanced).
function fillKeep() {
  const sel = $('keep');
  const list = pack.projects.filter((p) => !p.empty);
  sel.replaceChildren(el('option', { value: 'all', text: 'Every project' }),
    el('option', { value: 'pick', text: `Chosen projects, also from other ${pack.info.label.replace('Circuit ', '')} packs` }),
    ...list.map((p) => el('option', { value: String(p.slot), text: `Only project ${p.slot + 1}: ${projName(p)}` })));
  sel.value = 'all';
  $('keep-options').hidden = !list.length;
  $('merge').textContent = `Merge with another ${pack.info.label} pack…`;
}

$('keep').addEventListener('change', async () => {
  if (!pack) return;
  const v = $('keep').value, was = only;
  only = v === 'all' || v === 'pick' ? null : Number(v);
  if (v !== 'pick') { picker.stop(); showAll(); return; }
  $('save').disabled = true;                          // until the pack's sounds are read
  try { await picker.start(pack, was == null ? null : [was]); } catch (err) { $('keep').value = 'all'; picker.stop(); showAll(); setStatus('save-status', `The pack's sounds could not be read: ${err.message}`, true); }
});
$('merge').addEventListener('click', () => {
  if (!pack) return;
  $('add-file').click();                              // (now, while the browser still counts this as the click)
  if (!picker.on) { $('keep').value = 'pick'; $('keep').dispatchEvent(new Event('change', { bubbles: true })); }
});

function showPackInfo() {
  const box = $('packinfo');
  box.replaceChildren();
  const item = (k, v) => box.append(el('span', {}, el('span', { class: 'k', text: k }), el('b', { text: v })));
  item('Pack', pack.name || '(no name)');
  item('For', pack.info.label);
  item('Projects', `${pack.usage.projectsWithContent} with content, of ${pack.projects.length}`);
  item('Samples', String(pack.samples.filter((s) => s.present).length));
  if (pack.product === 'circuit-tracks') item('Patches', String(pack.patches.filter((p) => p.present).length));
  item('Size', mb(pack.size));
  box.hidden = false;
}

// ---------- 2. Projects ----------

function showProjects() {
  $('projects-wrap').hidden = $('projects-hint').hidden = picker.on;
  $('pick-simple').hidden = !picker.on;
  if (picker.on) {
    const { chosen } = picker.plan, from = new Set(chosen.map((c) => c.pack)).size;
    $('pick-simple').textContent = `You chose ${plural(chosen.length, 'project')}${from > 1 ? ` from ${from} packs` : ''}: ${chosen.map((c) => chosenName(c) || `Project ${c.slot + 1}`).join(', ') || 'none yet'}. Switch on Advanced to change them.`;
    $('step-projects').hidden = false;
    return;
  }
  const tracks = pack.product === 'circuit-tracks';
  const u = usage();
  // Sounds each project uses, from the pack-wide usage map (slot -> Set of project slots).
  const usedBy = (map, slot) => [...map].filter(([, ps]) => ps.has(slot)).map(([s]) => s).sort((a, b) => a - b);
  const listed = pack.projects.filter((p) => !p.empty || p.error);
  const table = $('projects');
  table.replaceChildren(el('thead', {}, el('tr', {},
    el('th', { text: 'Slot' }), el('th', { text: 'Project' }), el('th', { class: 'n', text: 'Samples' }),
    tracks ? el('th', { class: 'n', text: 'Patches' }) : null)));
  const body = el('tbody');
  for (const p of listed) {
    const colour = PROJECT_COLOURS[p.project?.color]?.[1];
    const pn = el('span', { class: 'pn', text: String(p.slot + 1) });
    if (colour) pn.style.setProperty('--pc', `rgb(${colour.join(',')})`);
    if (p.error) {
      body.append(el('tr', { class: 'bad' }, el('td', {}, pn), el('td', {}, el('b', { text: projName(p) }), el('div', { class: 'err', text: `Could not be read: ${p.error}` })),
        el('td', { class: 'n', text: '?' }), tracks ? el('td', { class: 'n', text: '?' }) : null));
      continue;
    }
    if (only != null && p.slot !== only) {
      body.append(el('tr', { class: 'gone' }, el('td', {}, pn), el('td', {}, el('b', { text: projName(p) }), el('div', { class: 'sub', text: 'Slot emptied: only project ' + (only + 1) + ' is kept' })),
        el('td', { class: 'n', text: '–' }), tracks ? el('td', { class: 'n', text: '–' }) : null));
      continue;
    }
    const s = usedBy(u.samples, p.slot).filter((i) => pack.samples[i]?.present);
    const pt = usedBy(u.patches, p.slot).filter((i) => pack.patches[i]?.present);
    const names = (list, items) => list.map((i) => `${i + 1}. ${items[i].name || '(no name)'}`).join('\n');
    body.append(el('tr', {}, el('td', {}, pn), el('td', { class: 'pname', text: projName(p) }),
      el('td', { class: 'n', text: String(s.length), title: names(s, pack.samples) || 'none' }),
      tracks ? el('td', { class: 'n', text: String(pt.length), title: names(pt, pack.patches) || 'none' }) : null));
  }
  table.append(body);
  const empty = pack.projects.length - listed.length;
  $('projects-hint').textContent = listed.length
    ? `${only == null ? 'Every project below is kept' : `Only project ${only + 1} is kept`}, with all the sounds it uses. ${empty ? `${plural(empty, 'empty project slot')} ${empty === 1 ? "isn't" : "aren't"} listed.` : ''} Hover a count to see the sounds.`
    : 'This pack has no projects with notes in them.';
  $('step-projects').hidden = false;
}

// ---------- 3. Samples and patches ----------

function showSounds() {
  if (picker.on) { showMergedSounds(); return; }
  const tracks = pack.product === 'circuit-tracks';
  const u = usage();
  // With a project unreadable nothing will be left out, so don't show sounds as if they would be.
  if (u.unreadable.length || !u.projectsWithContent) { $('step-sounds').hidden = true; return; }
  const sizes = pack.zip.sizes ?? new Map();
  const sum = $('summary');
  sum.replaceChildren();
  const stat = (v, k) => sum.append(el('div', { class: 'stat' }, el('div', { class: 'v', text: v }), el('div', { class: 'k', text: k })));
  const kept = (items, map) => items.filter((x) => x.present && map.has(x.slot)).length;
  stat(`${kept(pack.samples, u.samples)} / ${pack.samples.filter((s) => s.present).length}`, 'samples kept');
  if (tracks) stat(`${kept(pack.patches, u.patches)} / ${pack.patches.filter((p) => p.present).length}`, 'patches kept');
  const removed = [...u.unusedSamples, ...u.unusedPatches].reduce((n, x) => n + (sizes.get(x.url) ?? 0), 0);
  stat(`about ${mb(Math.max(0, pack.size - removed))}`, `trimmed size (now ${mb(pack.size)})`);

  const grid = (box, items, map, kind) => {
    box.replaceChildren();
    for (const x of items) {
      const users = map.get(x.slot);
      const state = !x.present ? 'empty' : users ? 'keep' : 'out';
      const title = !x.present ? `${kind} ${x.slot + 1}: empty`
        : `${kind} ${x.slot + 1}: ${x.name || '(no name)'}\n${users ? `Kept: used by project ${[...users].sort((a, b) => a - b).map((s) => s + 1).join(', ')}` : only == null ? 'Left out: no project uses it' : `Left out: project ${only + 1} doesn't use it`}`;
      box.append(el('div', { class: `slot ${state}`, title },
        el('span', { class: 'sn', text: String(x.slot + 1) }), el('span', { class: 'st', text: x.present ? (x.name || '(no name)') : '' })));
    }
  };
  grid($('samples'), pack.samples, u.samples, 'Sample');
  $('patches-block').hidden = !tracks;
  if (tracks) grid($('patches'), pack.patches, u.patches, 'Patch');
  $('step-sounds').hidden = false;
}

// The sounds of the chosen projects, in the slots they get in the new pack.
function showMergedSounds() {
  const { plan, packs } = picker, tracks = pack.product === 'circuit-tracks';
  if (!plan.chosen.length) { $('step-sounds').hidden = true; return; }
  const sum = $('summary');
  sum.replaceChildren();
  const stat = (v, k) => sum.append(el('div', { class: 'stat' }, el('div', { class: 'v', text: v }), el('div', { class: 'k', text: k })));
  stat(`${plan.samples.length} / ${plan.limit.slots}`, 'sample slots used');
  if (tracks) stat(String(plan.patches.length), 'patches kept');
  const zipped = (from, list) => { const { pack: p, slot } = from[0]; return p.zip.sizes.get(p[list][slot].url) ?? 0; };
  const size = [...plan.samples.map((s) => zipped(s.from, 'samples')), ...plan.patches.map((s) => zipped(s.from, 'patches')),
    ...plan.chosen.map(({ pack: p, slot }) => p.zip.sizes.get(p.projects[slot].url) ?? 0)].reduce((a, b) => a + b, 0);
  stat(`about ${mb(size)}`, 'size of the new pack');
  if (plan.shared) stat(String(plan.shared), 'samples found twice, stored once');
  const grid = (box, list, n, kind) => {
    const at = new Map(list.filter((x) => x.slot != null).map((x) => [x.slot, x]));
    box.replaceChildren(...Array.from({ length: n }, (_, i) => {
      const x = at.get(i);
      const title = !x ? `${kind} ${i + 1}: empty` : `${kind} ${i + 1}: ${x.name || '(no name)'}\nUsed by project ${[...x.users].map((k) => k + 1).join(', ')}\nFrom ${x.from.map((f) => `${packs.length > 1 ? `${f.pack.name || f.pack.fileName || 'the first pack'}, ` : ''}slot ${f.slot + 1}`).join('; ')}`;
      return el('div', { class: `slot ${x ? 'keep' : 'empty'}`, title }, el('span', { class: 'sn', text: String(i + 1) }), el('span', { class: 'st', text: x ? x.name || '(no name)' : '' }));
    }));
  };
  grid($('samples'), plan.samples, plan.limit.slots, 'Sample');
  $('patches-block').hidden = !tracks;
  if (tracks) grid($('patches'), plan.patches, pack.patches.length, 'Patch');
  $('step-sounds').hidden = false;
}

// ---------- 4. Save ----------

function showSave() {
  if (picker.on) {
    const { plan } = picker;
    $('save').disabled = !plan.fits || !plan.chosen.length;
    setStatus('save-status', !plan.chosen.length ? 'Choose at least one project.' : plan.fits ? '' : `The samples don't fit on the ${pack.info.label}. Take a project out in step 2 to make room.`, plan.chosen.length > 0 && !plan.fits);
    $('step-save').hidden = false;
    return;
  }
  const u = usage();
  const others = only != null && pack.projects.some((p) => !p.empty && p.slot !== only);
  const nothing = !u.unusedSamples.length && !u.unusedPatches.length && !others;
  const why = u.unreadable.length
    ? `Project ${u.unreadable.map((e) => e.slot + 1).join(', ')} could not be read, so it isn't known which sounds ${u.unreadable.length === 1 ? 'it uses' : 'they use'}. CircuitTrim won't trim this pack, so that no project loses its sounds.`
    : !u.projectsWithContent ? 'This pack has no projects with notes in them, so every sample and patch would count as unused. CircuitTrim leaves packs like this alone.'
      : nothing ? 'Nothing to trim: every sample and patch in this pack is used by a project.' : '';
  $('save').disabled = !!why;
  setStatus('save-status', why, !!u.unreadable.length);
  $('step-save').hidden = false;
}

$('save').addEventListener('click', async () => {
  if (!pack) return;
  const btn = $('save');
  btn.disabled = true;
  if (picker.on) { await saveMerged(btn); return; }
  setStatus('save-status', 'Trimming…');
  try {
    const name = fitName($('name').value.trim() || pack.name);
    const blob = await compactPack(pack, { name, only });
    const file = `${fileSafe(name)} trimmed${pack.info.ext}`;
    download(blob, file);
    setStatus('save-status', `Saved ${file}: ${mb(blob.size)}, was ${mb(pack.size)}.`);
  } catch (err) {
    setStatus('save-status', err.message, true);
  }
  btn.disabled = false;
});

async function saveMerged(btn) {
  const { plan } = picker;
  setStatus('save-status', 'Putting the pack together…');
  try {
    const name = fitName($('name').value.trim() || pack.name), from = new Set(plan.chosen.map((c) => c.pack)).size;
    const blob = await writeMerged(plan, { name });
    const file = `${fileSafe(name)} ${from > 1 ? 'merged' : 'trimmed'}${pack.info.ext}`;
    download(blob, file);
    if (picker.plan === plan) setStatus('save-status', `Saved ${file}: ${plural(plan.chosen.length, 'project')}${from > 1 ? ` from ${from} packs` : ''}, ${mb(blob.size)}.`);
  } catch (err) {
    setStatus('save-status', err.message, true);
  }
  btn.disabled = picker.on && !(picker.plan.fits && picker.plan.chosen.length);
}

// ---------- Helpers ----------

function setStatus(id, text, error = false) {
  const s = $(id);
  s.textContent = text;
  s.classList.toggle('error', !!error);
}

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

function fileSafe(s) { return (s || 'Circuit').replace(/[\\/:*?"<>|]+/g, '').trim() || 'Circuit'; }
