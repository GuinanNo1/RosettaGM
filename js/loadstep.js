// Shared by every page with a load step (converters, trimmers, and the SH4dGM page), 24 Dec 2026:
//  - a file dropped anywhere on the page goes to the load box that takes it (a drop beside the box
//    used to make the browser leave the page);
//  - a file of the wrong kind gets a message that says what it is, with links to the pages that take it;
//  - after a load the box shrinks to one line with the file's name;
//  - help text marked class="tip" goes behind an i button beside its step's heading.
//
// The page's own script does the loading. It only has to say when a file is in:
//   $('#drop').dispatchEvent(new CustomEvent('loaded', { detail: file.name }));
// A page without that line keeps the big box. No other script depends on this one.
import { infoTip } from './infotip.js?v=20261224a';
import { acceptOf, extsOf } from './filepick.js?v=20261229ip';

const ROOT = new URL('../', import.meta.url);
const NAMES = {
  midi: 'a MIDI file', 'circuit-tracks': 'a Circuit Tracks pack', 'circuit-rhythm': 'a Circuit Rhythm pack', move: 'an Ableton Move Set',
  ep: 'an EP project backup', maschine: 'a Maschine project', 'sh-4d': 'an SH-4d backup',
  minitrax: 'a MiniTraxFM backup', m8: 'an M8 song',
};
const KINDS = {
  mid: 'midi', midi: 'midi', rmi: 'midi', kar: 'midi', circuittrackspack: 'circuit-tracks', circuitrhythmpack: 'circuit-rhythm',
  ablbundle: 'move', ppak: 'ep', mxprj: 'maschine', svd: 'sh-4d', mtx: 'minitrax', m8s: 'm8',
};
// Files people try that no page converts.
const OTHER = {
  pak: 'is a full EP backup. Save a single project (.ppak) from the EP sample tool instead.',
  prm: 'is one pattern of a Roland AIRA Compact backup. Pages that read those take the whole BACKUP folder, with their own button.',
  ...Object.fromEntries(['mt', 'mtp', 'pti'].map((e) => [e, 'is one file of a Polyend Tracker project. Tracker2m8 takes the whole project folder, or a zip of it.'])),
  als: 'is an Ableton Live Set. Export its MIDI from Live (File › Export MIDI Clip) and use that file.',
  ...Object.fromEntries(['wav', 'aif', 'aiff', 'mp3', 'm4a', 'flac', 'ogg'].map((e) => [e, 'is a sound recording. The converters need notes: a MIDI file or a project from your groovebox.'])),
};
const extOf = (name) => (/\.([a-z0-9]{2,20})$/i.exec(name)?.[1] ?? '').toLowerCase();
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };

// ---------- load boxes ----------
const zones = [...document.querySelectorAll('label.drop')].filter((box) => !box.closest('[data-drop]')).map((box) => ({ box, input: box.querySelector('input[type=file]') })).filter((z) => z.input);
// The S-1 pages load a folder or many small files with buttons: <p data-drop> round the pickers. The page takes a drop with
//   $('[data-drop]').addEventListener('files', (e) => load(e.detail));   // Files, with webkitRelativePath set
for (const box of document.querySelectorAll('[data-drop]')) zones.push({ box, input: box.querySelector('input[type=file]:is([accept], [data-accept])'), many: true });
// Such a box can hold a label.drop as well, which then shows the hover and, after 'loaded', the file's name.
const face = (z) => (z.many ? z.box.querySelector('label.drop') : null) ?? z.box;
const shown = (z) => z.box.getClientRects().length > 0;
const takes = (z) => extsOf(acceptOf(z.input));
const hasFiles = (e) => [...(e.dataTransfer?.types ?? [])].includes('Files');

const note = (z) => (z.note ??= (() => { const p = el('p', 'status error droperr'); p.setAttribute('role', 'alert'); p.hidden = true; z.box.after(p); return p; })());
const clearNote = (z) => { if (z.note) z.note.hidden = true; };

let tools = null;
const toolList = () => (tools ??= fetch(new URL('data/site.json', ROOT)).then((r) => r.json()).then((d) => d.tools).catch(() => []));

// The pages that take this kind of file, those that make the same thing as this page first.
async function links(kind) {
  const all = await toolList();
  const here = all.find((t) => location.pathname.endsWith(`/${t.path}`) || location.pathname.endsWith(`/${t.path}index.html`));
  const list = all.filter((t) => t !== here && !t.soon && t.kind === 'converter' && t.from?.includes(kind));
  const same = list.filter((t) => t.to.some((f) => here?.to?.includes(f)));
  return same.length ? same : list;
}

/** A message when the box can't take this file, else null. Unknown and extensionless names, zips and
    folders are left to the page. */
function wrongKind(z, name) {
  const ext = extOf(name), ok = takes(z);
  if (!ext || ext === 'zip' || !ok.length || ok.includes(ext)) return null;
  const kind = KINDS[ext];
  if (!kind && !OTHER[ext]) return null;
  return { kind, name, text: kind ? `${name} is ${NAMES[kind]}, which this step doesn't take.` : `${name} ${OTHER[ext]}` };
}
function tell(z, bad) {
  const p = note(z);
  p.replaceChildren(bad.text);
  p.hidden = false;
  if (!bad.kind) return;
  links(bad.kind).then((list) => {
    if (!list.length || !p.textContent.startsWith(bad.text)) return;
    p.append(' It opens in ');
    list.forEach((t, i) => {
      const a = el('a', '', t.name);
      a.href = new URL(t.path, ROOT);
      p.append(i ? (i === list.length - 1 ? ' or ' : ', ') : '', a);
    });
    p.append('.');
  });
}

// The box for a file dropped beside the boxes: one that takes it, else the first one on show.
function boxFor(name) {
  const list = zones.filter(shown);
  const ext = extOf(name);
  return list.find((z) => takes(z).includes(ext)) ?? list[0];
}
// Every file of a drop, folders opened. The entries have to be taken before the first await.
async function allFiles(dt) {
  const list = [...dt.items].map((i) => i.webkitGetAsEntry?.()).filter(Boolean), out = [];
  if (!list.length) return [...dt.files];
  while (list.length) {
    const e = list.shift();
    if (e.isFile) {
      const f = await new Promise((ok, no) => e.file(ok, no));
      Object.defineProperty(f, 'webkitRelativePath', { value: e.fullPath.replace(/^\//, '') });
      out.push(f);
    } else {
      const dir = e.createReader();
      for (let part; (part = await new Promise((ok, no) => dir.readEntries(ok, no))).length;) list.push(...part);   // 100 at a time
    }
  }
  return out;
}
const droppedFolder = (dt) => [...(dt.items ?? [])].some((i) => i.webkitGetAsEntry?.()?.isDirectory);

let passing = false;
const unlight = () => zones.forEach((z) => face(z).classList.remove('over'));
if (zones.length) {
  window.addEventListener('dragover', (e) => {
    if (!hasFiles(e)) return;
    if (!e.defaultPrevented) { e.preventDefault(); for (const z of zones) if (shown(z)) face(z).classList.add('over'); }
  });
  window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) unlight(); });
  // Before the page's own drop handler: turn away the wrong kind of file.
  window.addEventListener('drop', (e) => {
    const f = e.dataTransfer?.files?.[0];
    const z = zones.find((x) => x.box.contains(e.target));
    if (!f || !z) return;
    clearNote(z);
    face(z).classList.remove('done');
    const bad = e.dataTransfer.files.length === 1 && !droppedFolder(e.dataTransfer) && wrongKind(z, f.name);
    if (!bad) return;
    e.preventDefault(); e.stopPropagation(); unlight();
    tell(z, bad);
  }, true);
  // A drop beside the boxes: hand it to the right box, whose own handler loads it.
  window.addEventListener('drop', (e) => {
    if (e.defaultPrevented || !hasFiles(e)) return;
    e.preventDefault(); unlight();
    const z = e.dataTransfer.files[0] && boxFor(e.dataTransfer.files[0].name);
    if (!z || passing) return;
    if (z.many) {
      const one = e.dataTransfer.files.length === 1 && !droppedFolder(e.dataTransfer) && wrongKind(z, e.dataTransfer.files[0].name);
      clearNote(z);
      if (one) tell(z, one);
      else allFiles(e.dataTransfer).catch(() => []).then((files) => z.box.dispatchEvent(new CustomEvent('files', { detail: files })));
      z.box.scrollIntoView({ block: 'nearest' });
      return;
    }
    passing = true;
    z.box.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: e.dataTransfer }));
    passing = false;
    z.box.scrollIntoView({ block: 'nearest' });
  });
  for (const z of zones) {
    // Choosing the same file again (after changing it on disk) loads it again.
    z.input.addEventListener('click', () => { z.input.value = ''; });
    z.input.addEventListener('change', (e) => {
      clearNote(z);
      face(z).classList.remove('done');   // until the page says this one is in
      const f = z.input.files[0];
      const bad = f && z.input.files.length === 1 && wrongKind(z, f.name);
      if (bad) { e.stopImmediatePropagation(); tell(z, bad); z.input.value = ''; }
    }, true);
    if (z.many) z.box.addEventListener('change', () => clearNote(z), true);
    if (z.many && face(z) === z.box) continue;
    z.box.addEventListener('loaded', (e) => {
      clearNote(z);
      z.done ??= face(z).appendChild(el('span', 'drop-done'));
      const u = el('u', '', 'choose another');
      z.done.replaceChildren(el('b', '', e.detail), el('span', 'drop-again', ''));
      z.done.lastChild.append('Drop another file anywhere on the page, or ', u);
      face(z).classList.add('done');
    });
  }
}

// ---------- help behind an i button ----------
// Several tips under one heading share a button. The box stays inside the step, so the page's
// script and styles still reach what is in it.
function tips() {
  const byHead = new Map();
  // The base pack row (MIDI2Circuit, MIDI2Rhythm, the Move pages) has its own button.
  for (const row of document.querySelectorAll('.basepack')) {
    const list = [...row.querySelectorAll('.tip')];
    if (list.length) button(list, `About the ${row.querySelector('.k')?.textContent.toLowerCase() ?? 'pack'}`, (b) => row.querySelector('.bp-actions').append(b), row);
  }
  for (const t of document.querySelectorAll('main .tip, .masthead .tip')) {
    if (t.closest('.basepack')) continue;
    const section = t.closest('.panel, .masthead');
    if (!section) continue;
    // The nearest heading above the tip, in its own step.
    const head = [...section.querySelectorAll('h1, h2, h3')].filter((h) => h.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING).at(-1);
    if (!head) continue;
    if (!byHead.has(head)) byHead.set(head, []);
    byHead.get(head).push(t);
  }
  for (const [head, list] of byHead) button(list, `Help: ${head.textContent.replace(/^\s*\d+\s*/, '').replace(/\s+/g, ' ').trim()}`, (b) => head.append(b), head.parentElement);
  for (const bar of document.querySelectorAll('.modebar')) {
    const list = [...bar.querySelectorAll('.modenote:not(.changed)')];
    if (list.length) button(list, 'About Simple and Advanced', (b) => bar.querySelector('.modeswitch').after(b), bar);
  }
}
function button(list, label, place, parent) {
  const tip = infoTip('…', label, parent);
  tip.pop.replaceChildren(...list);
  place(tip.btn);
  // No button while everything in the box is hidden (Advanced only, or not needed for this file).
  const check = () => {
    tip.btn.hidden = !list.some((t) => getComputedStyle(t).display !== 'none');
    if (tip.btn.hidden) tip.hide();
  };
  const watch = new MutationObserver(check);
  watch.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  for (const t of list) watch.observe(t, { attributes: true, attributeFilter: ['hidden', 'class'] });
  check();
}
tips();
