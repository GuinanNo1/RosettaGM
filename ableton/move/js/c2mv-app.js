// Circuit2Move page. Needs m2m-core.js (window.M2M) and m2m-manifest.js (window.M2M_MANIFEST).
import { loadPack } from '../../../novation/circuit/js/pack.js?v=20261206c2mv3';
import { sceneTicks, PPQ } from '../../../novation/circuit/js/song.js';
import { analyse, defaultAssign, layout, padCount, voicesOf, plan, groupName, buildSets, gmLabel, tooLong } from './c2mv-core.js?v=20261206c2mv3';

const M2M = window.M2M;
const MANIFEST = window.M2M_MANIFEST;
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const driftSet = new Set((MANIFEST.drift || []).map((d) => d.program));
const fmtBeats = (b) => { const bars = b / 4; return `${Math.round(bars * 100) / 100} bar${bars === 1 ? '' : 's'}`; };

const state = { pack: null, an: null, assign: null, scenes: null, fileName: '' };
let lib = null;
let fxTemplates = null;   // ableton/move/data/move-fx-templates.json (reverb presets), shared with EP2Move
fetch('../data/move-fx-templates.json?v=20261206c2mv3').then((r) => r.text()).then((t) => { fxTemplates = M2M.jparse(t); if (lib) lib.fx = fxTemplates; }).catch(() => {});

/* ---------- Simple / Advanced (as MIDI2Move) ---------- */
const mode = (() => {
  const root = document.documentElement, box = $('#advanced'), note = $('#mode-changed'), touched = new Map();
  const valueOf = (el) => (el.type === 'checkbox' || el.type === 'radio' ? el.checked : el.value);
  const capture = (e) => { const el = e.target; if (!el.closest?.('.adv') || !el.matches?.('input, select, button') || touched.has(el)) return; touched.set(el, valueOf(el)); };
  ['pointerdown', 'focusin', 'keydown'].forEach((t) => document.addEventListener(t, capture, true));
  const renumber = () => { let n = 1; for (const num of document.querySelectorAll('main > .panel > h2 > .num')) { const panel = num.closest('.panel'); if (panel.hidden || (root.classList.contains('simple') && panel.classList.contains('adv'))) continue; num.textContent = String(n++); } };
  const refresh = () => {
    let changed = 0; for (const [el, was] of touched) { if (!el.isConnected) { touched.delete(el); continue; } if (valueOf(el) !== was) changed++; }
    const simple = root.classList.contains('simple');
    note.hidden = !simple || changed === 0;
    note.textContent = changed ? `${changed} setting${changed > 1 ? 's' : ''} you changed ${changed > 1 ? 'are' : 'is'} hidden in simple mode and still applied. Switch on Advanced to see ${changed > 1 ? 'them' : 'it'}.` : '';
  };
  const apply = (on) => { root.classList.toggle('simple', !on); box.checked = on; renumber(); refresh(); };
  box.addEventListener('change', () => { try { localStorage.setItem('movegm-advanced-c2mv', box.checked ? '1' : '0'); } catch (e) { /* private mode */ } apply(box.checked); });
  document.addEventListener('change', refresh);
  let on = false; try { on = localStorage.getItem('movegm-advanced-c2mv') === '1'; } catch (e) { /* private mode */ }
  apply(on);
  return { refresh, renumber };
})();

/* ---------- 1. Sound pack + Circuit pack ---------- */
const SITE_PACK = location.protocol === 'file:' ? null : new URL('../pack/MoveGM/', location.href).href;
const packStatus = (text, isError) => { $('#base-status').textContent = text; $('#base-status').classList.toggle('error', !!isError); };
const usePack = (name, getBytes, fromSite) => {
  lib = { manifest: MANIFEST, loadPreset: M2M.loadPresetFrom(getBytes), fx: fxTemplates };
  $('#base-name').textContent = name;
  $('#gmsite').hidden = fromSite || !SITE_PACK;
  updateBuild();
};
async function useSitePack() {
  if (!SITE_PACK) { packStatus('Choose your MoveGM folder (the one holding "01 Piano" … "18 Drift Synths").'); return; }
  const url = (rel) => SITE_PACK + rel.split('/').map(encodeURIComponent).join('/');
  usePack('MoveGM v0.4', async (rel) => {
    const r = await fetch(url(rel));
    if (!r.ok) throw new Error(`Couldn't load ${rel} from the site (${r.status})`);
    return new Uint8Array(await r.arrayBuffer());
  }, true);
  packStatus('Loading from this site…');
  try {
    const r = await fetch(url(MANIFEST.programs[0].preset), { method: 'HEAD' });
    if (!r.ok) throw new Error(String(r.status));
    packStatus(`From this site: ${MANIFEST.programs.length} instruments, ${(MANIFEST.drift || []).length} Drift synths. Sounds load as they're needed.`);
  } catch (err) {
    packStatus('Couldn\'t reach the MoveGM sounds on this site. Check your connection, or choose a MoveGM folder.', true);
  }
}
$('#gmsite').addEventListener('click', () => { $('#gmdir').value = ''; useSitePack(); });
$('#gmdir').addEventListener('change', (e) => {
  const files = [...e.target.files]; if (!files.length) return;
  const map = new Map();
  for (const f of files) { const rp = f.webkitRelativePath || f.name; map.set(rp.slice(rp.indexOf('/') + 1), f); }
  const top = (files[0].webkitRelativePath || '').split('/')[0] || 'your folder';
  const need = MANIFEST.programs.map((p) => p.preset).concat(MANIFEST.kits.map((k) => k.preset));
  const found = need.filter((p) => map.has(p)).length;
  const ok = found === need.length;
  packStatus(ok ? `From your folder "${top}".` : `Only ${found} of ${need.length} MoveGM presets found in "${top}". Is it a MoveGM folder?`, !ok);
  usePack(`Folder: ${top}`, async (rel) => { const f = map.get(rel); if (!f) throw new Error('Missing in the chosen folder: ' + rel); return new Uint8Array(await f.arrayBuffer()); }, false);
});
useSitePack();

const drop = $('#drop');
['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, () => drop.classList.remove('over')));
drop.addEventListener('drop', (e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) openFile(f); });
$('#file').addEventListener('change', (e) => { if (e.target.files[0]) openFile(e.target.files[0]); e.target.value = ''; });

async function openFile(file) {
  const fi = $('#fileinfo'); fi.hidden = false; fi.innerHTML = `<span class="status">Reading ${esc(file.name)}…</span>`;
  let pack;
  try { pack = await loadPack(await file.arrayBuffer(), file.name); } catch (err) { fi.innerHTML = `<span class="status error">${esc(err.message)}</span>`; return; }
  state.pack = pack; state.fileName = file.name;
  const projects = pack.projects.filter((p) => !p.empty && !p.error);
  fi.innerHTML = `<b>${esc(file.name)}</b> · ${esc(pack.info.label)} pack${pack.name ? ` "${esc(pack.name)}"` : ''} · ${projects.length} project${projects.length === 1 ? '' : 's'} with notes · ${pack.samples.filter((s) => s.present).length} samples`;
  showProjects(projects);
  $('#drop').dispatchEvent(new CustomEvent('loaded', { detail: file.name }));   // js/loadstep.js
}

/* ---------- 2. Project ---------- */
function showProjects(projects) {
  const box = $('#projects'); box.innerHTML = '';
  for (const panel of ['#step-tracks', '#step-scenes', '#step-build']) $(panel).hidden = true;
  $('#step-project').hidden = false;
  if (!projects.length) { box.innerHTML = '<p class="status error">This pack has no projects with notes.</p>'; mode.renumber(); return; }
  for (const e of projects) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'proj';
    const used = e.project.scenes.filter((s, i) => i === 0 || s.flags !== 0).length;
    b.innerHTML = `<span class="pn">${e.slot + 1}</span><span class="pt">${esc(e.name || `Project ${e.slot + 1}`)}</span><span class="pm">${Math.round(e.project.tempo)} BPM · ${used} scene${used === 1 ? '' : 's'}</span>`;
    b.addEventListener('click', () => { for (const x of box.children) x.setAttribute('aria-pressed', String(x === b)); pickProject(e); });
    b.setAttribute('aria-pressed', 'false');
    box.append(b);
  }
  if (projects.length === 1) box.firstChild.click();
  mode.renumber();
}

function pickProject(entry) {
  state.an = analyse(state.pack, entry);
  state.assign = defaultAssign(state.an);
  state.scenes = new Set(state.an.scenes);
  $('#setname').value = (entry.name || state.an.song.name || 'Circuit').slice(0, 40);
  for (const panel of ['#step-tracks', '#step-scenes', '#step-build']) $(panel).hidden = false;
  drawTracks(); drawMoveTracks(); drawScenes();
  mode.renumber();
}

/* ---------- 3. Tracks ---------- */
function drawTracks() {
  const { an, assign } = state;
  const tb = $('#tracks tbody'); tb.innerHTML = '';
  for (const s of an.sources) {
    const tr = document.createElement('tr');
    if (!s.count) tr.className = 'idle';
    const what = s.kind === 'drum' || (s.kind === 'sample' && s.mode === 'drums') ? `${s.samples.length} sample${s.samples.length === 1 ? '' : 's'}`
      : s.kind === 'sample' ? `${s.samples.length} sample${s.samples.length === 1 ? '' : 's'}, pitched` : s.kind === 'synth' ? 'synth patch' : 'MIDI';
    tr.innerHTML = `<td class="c-name">${esc(s.label)}</td><td>${esc(s.sound || '–')} <span class="sub">${esc(what)}</span></td><td class="c-num">${s.count}</td>
      <td class="c-roles"><div class="roles">${[0, 1, 2, 3].map((i) => `<button type="button" class="role adv" data-role="T${i + 1}" data-t="${i}" title="Move Track ${i + 1}">T${i + 1}</button>`).join('')}<button type="button" class="role adv" data-t="-1" title="Leave out">Off</button><span class="simple-only dest"></span></div></td>`;
    for (const b of tr.querySelectorAll('.role')) b.addEventListener('click', () => {
      assign.dest[s.index] = +b.dataset.t;
      const t = +b.dataset.t;
      // Moving drums onto an instrument track turns it into a Drum Rack.
      if (t >= 0 && s.mode === 'drums' && padCount(s, assign)) assign.tracks[t].type = 'rack';
      refreshAll();
    });
    tb.append(tr);
  }
  refreshTrackButtons();
}

function refreshTrackButtons() {
  const { an, assign } = state;
  [...$('#tracks tbody').children].forEach((tr, i) => {
    const d = assign.dest[i];
    for (const b of tr.querySelectorAll('.role')) b.setAttribute('aria-pressed', String(+b.dataset.t === d));
    tr.querySelector('.dest').textContent = an.sources[i].count ? (d >= 0 ? `Move Track ${d + 1}` : 'Left out') : '';
  });
}

function soundOptions(t, srcs) {
  const own = new Set(srcs.flatMap((s) => s.samples));
  const opts = [];
  if (state.an.rhythm && own.size === 1) {
    const slot = [...own][0];
    opts.push(`<option value="own"${t.sound === 'own' ? ' selected' : ''}>Own sample: ${esc(state.pack.samples[slot]?.name || `Sample ${slot + 1}`)}</option>`);
  }
  M2M.GM.forEach((g, i) => {
    opts.push(`<option value="${i}"${t.sound === i && !t.drift ? ' selected' : ''}>${esc(gmLabel(i, M2M))}</option>`);
    if (driftSet.has(i)) opts.push(`<option value="d${i}"${t.sound === i && t.drift ? ' selected' : ''}>${esc(gmLabel(i, M2M))} (Drift synth)</option>`);
  });
  return opts.join('');
}

function drawMoveTracks() {
  const { an, assign } = state;
  const lay = layout(an, assign);
  const box = $('#movetracks'); box.innerHTML = '';
  for (const t of lay) {
    const cfg = assign.tracks[t.index];
    const d = document.createElement('div');
    d.className = `field movetrack role-t${t.index + 1}${cfg.type === 'rack' && t.sources.length ? ' rack' : ''}`;
    if (!t.sources.length) {
      d.innerHTML = `<label>Move Track ${t.index + 1}</label><span class="sub">Empty (a MoveGM piano, ready to play).</span>`;
      box.append(d); continue;
    }
    const srcNames = t.sources.map((s) => s.label).join(', ');
    const canRack = t.sources.some((s) => s.mode === 'drums' || s.samples.length) || t.sources.length > 0;
    const canInst = t.sources.some((s) => s.mode === 'melodic');
    let html = `<label>Move Track ${t.index + 1} · ${esc(srcNames)}</label>`;
    if (canRack && canInst) html += `<select class="mt-type adv" aria-label="Move Track ${t.index + 1} type"><option value="rack"${cfg.type === 'rack' ? ' selected' : ''}>Drum Rack (the pack's samples on pads)</option><option value="inst"${cfg.type === 'inst' ? ' selected' : ''}>Instrument</option></select>`;
    if (cfg.type === 'rack') {
      const pads = t.pads.map((p) => {
        const what = p.slot == null ? `${gmLabel(p.prog, M2M)}${voicesOf(p.src, assign) > 1 ? `, voice ${p.lane + 1}` : ''}` : (state.pack.samples[p.slot]?.name || `Sample ${p.slot + 1}`);
        const pitched = p.slot == null || p.src.pitched;
        return `<li>${esc(what)}${t.sources.length > 1 || p.slot == null ? ` <span class="from">${esc(p.src.label)}</span>` : ''}${pitched ? ' <span class="from">pitched</span>' : ''}</li>`;
      });
      html += `<span class="sub">Drum Rack, ${t.pads.length} pad${t.pads.length === 1 ? '' : 's'} (pad 1 is bottom left):</span><ol class="padlist">${pads.join('')}</ol>`;
      // Circuit Tracks synth or MIDI lines on pads: their MoveGM sound and how many pads (voices) they get.
      for (const src of t.sources.filter((x) => x.kind === 'synth' || x.kind === 'midi')) {
        const v = voicesOf(src, assign);
        html += `<span class="adv padpart" data-src="${src.index}">${esc(src.label)} on pads: <select class="pp-sound" aria-label="${esc(src.label)} pad sound">${M2M.GM.map((g, i) => `<option value="${i}"${assign.prog[src.index] === i ? ' selected' : ''}>${esc(gmLabel(i, M2M))}</option>`).join('')}</select>
          <select class="pp-voices" aria-label="${esc(src.label)} pads">${[1, 2, 3, 4, 5, 6].map((n) => `<option value="${n}"${n === v ? ' selected' : ''}>${n === 1 ? '1 pad (top note)' : n + ' pads (chords)'}</option>`).join('')}</select></span>`;
      }
    } else {
      html += `<select class="mt-sound" aria-label="Move Track ${t.index + 1} sound">${soundOptions(cfg, t.sources)}</select>`;
      html += `<span class="adv octave">Octave <select class="mt-oct" aria-label="Move Track ${t.index + 1} octave">${[-2, -1, 0, 1, 2].map((o) => `<option value="${o}"${(cfg.octave || 0) === o ? ' selected' : ''}>${o > 0 ? '+' + o : o}</option>`).join('')}</select></span>`;
    }
    if (t.notes.length) html += `<span class="sub warn">${esc(t.notes.join(' '))}</span>`;
    d.innerHTML = html;
    d.querySelector('.mt-type')?.addEventListener('change', (e) => { cfg.type = e.target.value; if (cfg.type === 'inst' && cfg.sound === 'own' && !an.rhythm) cfg.sound = 0; refreshAll(); });
    d.querySelector('.mt-sound')?.addEventListener('change', (e) => {
      const v = e.target.value;
      if (v === 'own') { cfg.sound = 'own'; cfg.drift = false; } else if (v[0] === 'd') { cfg.sound = +v.slice(1); cfg.drift = true; } else { cfg.sound = +v; cfg.drift = false; }
      drawScenes();
    });
    d.querySelector('.mt-oct')?.addEventListener('change', (e) => { cfg.octave = +e.target.value; });
    for (const pp of d.querySelectorAll('.padpart')) {
      const i = +pp.dataset.src;
      pp.querySelector('.pp-sound').addEventListener('change', (e) => { assign.prog[i] = +e.target.value; refreshAll(); });
      pp.querySelector('.pp-voices').addEventListener('change', (e) => { assign.voices[i] = +e.target.value; refreshAll(); });
    }
    box.append(d);
  }
}

function refreshAll() { refreshTrackButtons(); drawMoveTracks(); drawScenes(); mode.refresh(); }

/* ---------- 4. Scenes ---------- */
function chosenScenes() { return state.an.scenes.filter((s) => state.scenes.has(s)); }

function planNow() { return plan(state.an, M2M, { scenes: chosenScenes(), perScene: $('#perscene').checked, ...density() }); }
function density() { return { maxBars: +$('#maxbars').value, maxSlow: +$('#maxslow').value }; }

function drawScenes() {
  const { an, assign } = state;
  const scenes = chosenScenes();
  const pl = scenes.length ? planNow() : { sets: [], slow: 1, fits: true };
  // Which Move scene (and Set) plays each Circuit scene.
  const where = new Map();
  pl.sets.forEach((st, si) => st.groups.forEach((g, gi) => g.parts.forEach((p) => { if (!where.has(p.id)) where.set(p.id, `${pl.sets.length > 1 ? `Set ${si + 1}, ` : ''}Move scene ${gi + 1}`); })));
  const tb = $('#scenes tbody'); tb.innerHTML = '';
  for (const si of an.scenes) {
    const tr = document.createElement('tr');
    const on = state.scenes.has(si);
    const beats = sceneTicks(an.song, si) / PPQ;
    tr.innerHTML = `<td class="adv"><input type="checkbox" ${on ? 'checked' : ''} aria-label="Use scene ${si + 1}"></td><td>Scene ${si + 1}</td><td>${fmtBeats(beats)}</td><td>${on ? esc(where.get(si) || '') : '–'}</td>`;
    if (!on) tr.className = 'idle';
    tr.querySelector('input').addEventListener('change', (e) => { if (e.target.checked) state.scenes.add(si); else state.scenes.delete(si); drawScenes(); });
    tb.append(tr);
  }
  // The Move scenes, top to bottom, and the order to launch them.
  const ms = $('#movescenes'); ms.innerHTML = '';
  pl.sets.forEach((st, si) => {
    const head = pl.sets.length > 1 ? `<li class="sethead">Set ${si + 1} of ${pl.sets.length}</li>` : '';
    ms.insertAdjacentHTML('beforeend', head + st.groups.map((g, gi) => `<li><b>Move scene ${gi + 1}</b> · ${esc(groupName(an, g))} · ${fmtBeats(g.beats)}${pl.slow > 1 ? ` (${fmtBeats(g.beats / pl.slow)} on the Move)` : ''}</li>`).join(''));
  });
  $('#playorder').innerHTML = pl.sets.map((st, si) => `${pl.sets.length > 1 ? `Set ${si + 1}: ` : ''}launch Move scenes <b>${st.playOrder.map((g) => g + 1).join(' → ')}</b>`).join('<br>');
  const used = an.sources.filter((s) => s.count > 0);
  const moveScenes = pl.sets.reduce((n, st) => n + st.groups.length, 0);
  $('#summary').innerHTML = [
    [+(an.song.tempo / pl.slow).toFixed(2), pl.slow > 1 ? `BPM on the Move (song ${Math.round(an.song.tempo)})` : 'BPM'],
    [scenes.length, scenes.length === 1 ? 'Circuit scene' : 'Circuit scenes'],
    [moveScenes, moveScenes === 1 ? 'Move scene' : 'Move scenes'],
    [pl.sets.length, pl.sets.length === 1 ? 'Move Set' : 'Move Sets'],
    [used.filter((s) => assign.dest[s.index] >= 0).length + ' / ' + used.length, 'Circuit tracks used'],
  ].map(([v, k]) => `<div class="stat"><div class="v">${esc(String(v))}</div><div class="k">${esc(k)}</div></div>`).join('');
  const w = [];
  for (const t of layout(an, assign)) for (const n of t.notes) w.push(`Move Track ${t.index + 1}: ${n}`);
  const left = used.filter((s) => assign.dest[s.index] < 0);
  if (left.length) w.push(`Left out: ${left.map((s) => s.label).join(', ')}.`);
  if (pl.slow > 1) w.push(`To fit one Set, it plays at ${+(an.song.tempo / pl.slow).toFixed(2)} BPM with the notes ${pl.slow === 2 ? 'twice' : 'four times'} as close together, so it sounds the same. Edit it with 1/${16 * pl.slow} steps.`);
  if (!pl.fits && !$('#perscene').checked) w.push(tooLong(pl));
  if (an.song.swing !== 50) w.push(`Swing ${an.song.swing}% is written into the note timing.`);
  $('#warnings').innerHTML = w.map((x) => `<li>${esc(x)}</li>`).join('');
  updateBuild(pl);
}
$('#perscene').addEventListener('change', drawScenes);
$('#maxslow').addEventListener('change', drawScenes);
$('#maxbars').addEventListener('change', drawScenes);

/* ---------- 5. Build ---------- */
function updateBuild(pl) {
  const ok = !!(lib && state.an && chosenScenes().length);
  $('#build').disabled = !ok;
  if (ok) {
    const n = (pl || planNow()).sets.length;
    $('#build').textContent = n > 1 ? `Download ${n} Move Sets` : 'Download Move Set';
  }
}

$('#build').addEventListener('click', async () => {
  const st = $('#build-status');
  st.classList.remove('error'); st.textContent = 'Building…';
  $('#build').disabled = true;
  try {
    const res = await buildSets(state.an, state.assign, lib, M2M, { name: $('#setname').value.trim(), scenes: chosenScenes(), perScene: $('#perscene').checked, ...density(), reverb: $('#reverb').value });
    for (const s of res.sets) download(new Blob([s.zip], { type: 'application/zip' }), s.file);
    st.textContent = `Downloaded ${res.sets.map((s) => `${s.file} (${(s.bytes / 1e6).toFixed(1)} MB)`).join(', ')}.`;
  } catch (err) {
    console.error(err);
    st.classList.add('error'); st.textContent = `Couldn't build the Set: ${err.message}`;
  }
  updateBuild();
});

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
