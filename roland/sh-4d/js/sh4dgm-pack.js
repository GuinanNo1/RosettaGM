// SH4dGM page 0.6 (Ian, 20 Dec 2026): five steps, each greyed until the one before it is done.
// 1 Backup (how to), 2 Upload (the visitor's SH4d.svd), 3 Choose (fresh / add / mix), 4 Build, 5 Download.
//   fresh: user tones 001-128 = SH4dGM v0.1, 129-256 = INIT TONE (data/sh4d-init-tones.json), all 128 patterns emptied
//          (data/sh4d-init-pattern.json; Ian 20 Dec: patterns without their sounds sound awful). Kits kept.
//   add:   the 128 tones from a start the visitor picks (001-129), suggested where they cover fewest own tones.
//   mix:   per General MIDI instrument, the SH4dGM tone or a preset (Try… picks another). Presets aren't in
//          backups, so preset rows keep their user tone and step 5 lists the presets to save there on the SH-4d.
// ▶ SH4dGM plays audio/sh4dgm/, ▶ SH-4d the preset recordings (audio/tones/), ▶ GM the EP_GM samples.
import { loadTones, esc, tonePicker, loadToneAudio, toneAudioBtn, stopToneAudio, playGm, stopGm, PLAY_ICON, loadSh4dgmBank, download } from './sh4d-ui.js?v=20261224ls';
import { toneIndex, readSvd, readPattern, isEmpty, emptyPatterns, sh4dgmNames, writeSh4dgm, TONE_MODELS, TONE_REC, USER_TONES, SH4DGM_TONES, PATTERNS } from './sh4d-core.js?v=20261224ls';

const FAMILIES = ['Piano', 'Chromatic Percussion', 'Organ', 'Guitar', 'Bass', 'Strings', 'Ensemble', 'Brass', 'Reed', 'Pipe', 'Synth Lead', 'Synth Pad', 'Synth Effects', 'Ethnic', 'Percussive', 'Sound Effects'];
const $ = (s) => document.querySelector(s);
const num = (n) => `<td class="c-num">${n}</td>`;
const pad3 = (n) => String(n).padStart(3, '0');
const SWAPS = 'rosettagm-sh4dgm-swaps', USE = 'rosettagm-sh4dgm-use';
const load = (k) => { try { return JSON.parse(localStorage.getItem(k) ?? '{}') ?? {}; } catch { return {}; } };
const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } };

const [tones] = await Promise.all([
  loadTones(new URL('../data/sh4d-tones.json?v=20261212e', import.meta.url)),
  loadToneAudio(new URL('../audio/tones/index.json', import.meta.url)),
  loadToneAudio(new URL('../audio/sh4dgm/index.json', import.meta.url)),
]);
const idx = toneIndex(tones);
const bank = await loadSh4dgmBank().catch(() => null);
const initTone = fetch(new URL('../data/sh4d-init-tones.json?v=20261215', import.meta.url)).then((r) => r.json())
  .then((j) => Uint8Array.from(atob(j.sh4d), (c) => c.charCodeAt(0))).catch(() => null);
const initPattern = fetch(new URL('../data/sh4d-init-pattern.json?v=20261220', import.meta.url)).then((r) => r.json())
  .then((j) => Uint8Array.from(atob(j.pattern), (c) => c.charCodeAt(0))).catch(() => null);
const gmName = (p) => tones.gm.tones[p][0];
const user = bank ? sh4dgmNames(bank).map((name, p) => ({ msb: 87, lsb: 0, pc: p, name, sh4dgm: true })) : [];

// ---------- Steps ----------
const steps = [...document.querySelectorAll('.sgm-step')];
let reached = 1;
function reach(n, scroll = false) {
  reached = n;
  for (const s of steps) {
    const i = +s.dataset.step;
    s.classList.toggle('locked', i > n); s.classList.toggle('done', i < n);
  }
  if (scroll) steps[n - 1].scrollIntoView({ behavior: 'smooth', block: 'start' });
}
reach(1);
$('#done1').addEventListener('click', () => reach(Math.max(reached, 2), true));
if (!bank) $('#bk-status').textContent = "Couldn't load the SH4dGM tones. Reload the page to try again.";

// ---------- Players ----------
const PPQ = 4;
const phrase = (p) => {
  const lo = p >= 32 && p < 40 ? -24 : p >= 40 && p < 48 && p !== 45 ? 0 : -12;
  return [60, 64, 67, 72, 67, 64].map((n, i) => ({ tick: i * 2, dur: 2, note: n + 12 + lo, vel: 100 }))
    .concat([{ tick: 12, dur: 8, note: 60 + 12 + lo, vel: 100 }, { tick: 12, dur: 8, note: 64 + 12 + lo, vel: 90 }, { tick: 12, dur: 8, note: 67 + 12 + lo, vel: 90 }]);
};
const BEAT = [0, 4, 8, 12].flatMap((s) => [{ tick: s, dur: 1, note: s % 8 ? 38 : 36, vel: 110 }, { tick: s, dur: 1, note: 42, vel: 80 }, { tick: s + 2, dur: 1, note: 42, vel: 70 }]);
const gmBtn = (program, drums) => {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'playbtn gmplay'; b.innerHTML = PLAY_ICON;
  b.title = 'Hear the General MIDI sound (EP_GM samples)';
  b.addEventListener('click', () => { stopToneAudio(); playGm(b, { events: drums ? BEAT : phrase(program), ppq: PPQ, tempo: 110, program, drums }); });
  return b;
};
const shBtn = (getTone, title = 'Hear the SH-4d preset (recorded on an SH-4d)') => {
  const b = toneAudioBtn(getTone);
  b.classList.add('shplay'); b.title = title;
  b.addEventListener('click', () => stopGm(), true);
  return b;
};
const sgmBtn = (p) => { const b = shBtn(() => user[p], 'Hear this SH4dGM tone (one note, recorded on an SH-4d)'); b.classList.add('sgmplay'); return b; };

// ---------- Step 2: upload ----------
let bk = null;
const isOwn = (name) => name !== '' && name !== 'INIT TONE' && !/^\d{3} /.test(name);
async function readBackup(file) {
  bk = null; reach(2);
  try {
    if (!bank) throw new Error("the SH4dGM tones didn't load");
    const svd = readSvd(await file.arrayBuffer());
    if (svd.patc == null) throw new Error('this backup has no user tones');
    bk = svd;
    bk.usedPatterns = Array.from({ length: PATTERNS }, (_, i) => i).filter((i) => !isEmpty(readPattern(svd, i))).length;
    const own = svd.userNames.filter(isOwn).length;
    $('#bk-status').textContent = `${file.name} read: ${own ? `${own} of your 256 user tones hold sounds of your own` : 'your user tones hold no sounds of your own'}.`
      + (/^sh4d\.svd$/i.test(file.name) ? '' : ' The file you download is named SH4d.svd.');
    $('#start').value = bestStart() + 1;
    reach(kind() ? 4 : 3, true); update();
    $('#drop-bk').dispatchEvent(new CustomEvent('loaded', { detail: file.name }));   // js/loadstep.js
  } catch (e) { $('#bk-status').textContent = `Couldn't read ${file.name}: ${e.message}.`; }
}
const drop = $('#drop-bk');
['dragover', 'dragenter'].forEach((e) => drop.addEventListener(e, (ev) => { ev.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach((e) => drop.addEventListener(e, () => drop.classList.remove('over')));
drop.addEventListener('drop', (ev) => { ev.preventDefault(); if (ev.dataTransfer.files[0]) readBackup(ev.dataTransfer.files[0]); });
$('#bk').addEventListener('change', (ev) => { if (ev.target.files[0]) readBackup(ev.target.files[0]); });

// ---------- Step 3: choose ----------
const kind = () => document.querySelector('input[name=kind]:checked')?.value ?? null;
for (const r of document.querySelectorAll('input[name=kind]')) r.addEventListener('change', () => {
  if (kind() === 'add' && bk) $('#start').value = bestStart() + 1;
  reach(4, true); update();
});

// ---------- Step 4: build ----------
// SH4dGM v0.1 list (fresh, add)
const v01 = $('#v01-tones tbody');
if (bank) {
  v01.innerHTML = user.map((t, p) => {
    const head = p % 8 ? '' : `<tr class="fam"><th colspan="5">${pad3(p + 1)}-${pad3(p + 8)} ${FAMILIES[p / 8]}</th></tr>`;
    const model = TONE_MODELS[bank[p * TONE_REC + 8]] ?? '', poly = bank[p * TONE_REC + 0x2e] ? 'Poly' : 'Mono';
    return `${head}<tr data-p="${p}"><td class="c-play"></td><td class="c-num slot">${pad3(p + 1)}</td><td>${esc(gmName(p))}</td><td>${esc(model)}</td><td>${poly}</td></tr>`;
  }).join('');
  for (const tr of v01.querySelectorAll('tr[data-p]')) tr.querySelector('.c-play').append(sgmBtn(+tr.dataset.p));
}

// add: start slot (0-based). Suggest the lowest start that covers the fewest own tones.
const ownIn = (from, to) => (bk ? bk.userNames.slice(from, to).map((name, i) => ({ slot: from + i, name })).filter((t) => isOwn(t.name)) : []);
function bestStart() {
  let best = 0, fewest = Infinity;
  for (let s = 0; s <= USER_TONES - SH4DGM_TONES; s++) { const n = ownIn(s, s + SH4DGM_TONES).length; if (n < fewest) { fewest = n; best = s; } }
  return best;
}
const start = () => Math.max(0, Math.min(USER_TONES - SH4DGM_TONES, (Math.round(+$('#start').value) || 1) - 1));
$('#start').addEventListener('input', () => { reach(Math.min(reached, 4)); update(); });

// mix: per GM instrument, SH4dGM ('sh') or preset ('pre'); the preset is the map's or the visitor's Try… pick.
let swaps = load(SWAPS), use = load(USE);
const preset = (p) => { const s = swaps[`t:${p}`]; return (s && idx.all.find((t) => t.group === s.group && t.name === s.name)) || idx.gm[p]; };
const usePre = (p) => use[p] === 'pre';
const mixBody = $('#gm-tones tbody');
mixBody.innerHTML = idx.gm.map((t, p) => {
  const head = p % 8 ? '' : `<tr class="fam"><th colspan="6">${pad3(p + 1)}-${pad3(p + 8)} ${FAMILIES[p / 8]}</th></tr>`;
  return `${head}<tr data-p="${p}"><td class="c-play"></td><td>${pad3(p + 1)} ${esc(gmName(p))}</td><td class="c-use"></td><td class="c-pre"></td><td class="c-model"></td><td class="c-try"></td></tr>`;
}).join('');
const mixRows = [...mixBody.querySelectorAll('tr[data-p]')];
function drawMixRow(tr) {
  const p = +tr.dataset.p, t = preset(p);
  tr.querySelector('.c-pre').textContent = t.name; tr.querySelector('.c-model').textContent = t.group;
  tr.classList.toggle('pre', usePre(p)); tr.classList.toggle('swapped', t !== idx.gm[p]);
  tr.querySelectorAll('.sgm-use button').forEach((b) => b.setAttribute('aria-pressed', String((b.value === 'pre') === usePre(p))));
  tr.querySelector('.shplay:not(.sgmplay)')?.sync();
}
const setUse = (p, v) => { use = load(USE); if (v === 'pre') use[p] = 'pre'; else delete use[p]; store(USE, use); };
function tryCell(td, p) {
  const btn = document.createElement('button');
  btn.type = 'button'; btn.className = 'btn trybtn'; btn.textContent = 'Try…'; btn.title = 'Hear and pick another SH-4d preset for this instrument';
  btn.addEventListener('click', () => {
    btn.remove();
    const pick = tonePicker(idx, preset(p), (t) => {
      swaps = load(SWAPS); if (t === idx.gm[p]) delete swaps[`t:${p}`]; else swaps[`t:${p}`] = { group: t.group, name: t.name }; store(SWAPS, swaps);
      setUse(p, 'pre'); drawMixRow(td.closest('tr')); changed();
    });
    const back = document.createElement('button');
    back.type = 'button'; back.className = 'btn trybtn'; back.textContent = 'Map pick'; back.title = "Go back to the map's preset for this instrument";
    back.addEventListener('click', () => {
      swaps = load(SWAPS); delete swaps[`t:${p}`]; store(SWAPS, swaps);
      td.replaceChildren(); tryCell(td, p); drawMixRow(td.closest('tr')); changed();
    });
    const row = document.createElement('div'); row.className = 'tryrow'; row.append(pick, back);
    td.append(row);
  });
  td.append(btn);
}
for (const tr of mixRows) {
  const p = +tr.dataset.p;
  tr.querySelector('.c-play').append(sgmBtn(p), shBtn(() => preset(p)), gmBtn(p, false));
  const seg = document.createElement('span'); seg.className = 'sgm-use';
  seg.innerHTML = '<button type="button" value="sh" title="Put the SH4dGM tone in this user tone">SH4dGM</button><button type="button" value="pre" title="Use an SH-4d preset: you save it into this user tone on the SH-4d">Preset</button>';
  seg.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; setUse(p, b.value); drawMixRow(tr); changed(); });
  tr.querySelector('.c-use').append(seg);
  tryCell(tr.querySelector('.c-try'), p);
  drawMixRow(tr);
}
const setAll = (v) => { use = {}; if (v === 'pre') for (let p = 0; p < SH4DGM_TONES; p++) use[p] = 'pre'; store(USE, use); mixRows.forEach(drawMixRow); changed(); };
$('#mix-all-sh').addEventListener('click', () => setAll('sh'));
$('#mix-all-pre').addEventListener('click', () => setAll('pre'));
addEventListener('storage', (e) => { if (e.key === SWAPS || e.key === USE) { swaps = load(SWAPS); use = load(USE); mixRows.forEach(drawMixRow); changed(); } });
const changed = () => { if (reached > 4) reach(4); update(); };

// Own tones the build would replace.
function lost() {
  const k = kind();
  if (k === 'fresh') return ownIn(0, USER_TONES);
  if (k === 'add') return ownIn(start(), start() + SH4DGM_TONES);
  if (k === 'mix') return ownIn(0, SH4DGM_TONES).filter((t) => !usePre(t.slot));
  return [];
}
function update() {
  const k = kind();
  for (const el of document.querySelectorAll('.sgm-k')) el.hidden = !el.dataset.k.split(' ').includes(k);
  if (k === 'add') {
    const s = start();
    $('#range').textContent = `to ${pad3(s + SH4DGM_TONES)}`;
    v01.querySelectorAll('.slot').forEach((td, p) => { td.textContent = pad3(s + p + 1); });
    $('#add-note').textContent = s === 0 ? 'General MIDI instrument 1 is user tone 001, and so on: MIDI2SH4d, Circuit2SH4d and Move2SH4d use them from there.'
      : 'MIDI2SH4d, Circuit2SH4d and Move2SH4d look for SH4dGM in user tones 001-128, so with this start they play SH-4d presets instead.';
  } else v01.querySelectorAll('.slot').forEach((td, p) => { td.textContent = pad3(p + 1); });
  const l = lost(), list = $('#lose'), okWrap = $('#lose-ok-wrap');
  // Fresh start always warns (Ian, 20 Dec 2026): saved user tones go, and patterns that used them sound different.
  const warn = l.length > 0 || k === 'fresh';
  list.hidden = okWrap.hidden = !warn;
  if (warn) {
    const shown = l.slice(0, 6).map((t) => `${pad3(t.slot + 1)} ${t.name}`).join(', ');
    list.innerHTML = (l.length ? `<li><b>Warning: this replaces ${l.length} of your own saved user tone${l.length > 1 ? 's' : ''}:</b> ${esc(shown)}${l.length > 6 ? ` and ${l.length - 6} more` : ''}. After the restore they are gone from the SH-4d; only your original backup still has them.</li>` : '')
      + (k === 'fresh' ? `<li><b>Warning: Fresh start replaces all 256 user tones and empties all 128 patterns${bk?.usedPatterns ? ` (${bk.usedPatterns} of yours hold notes)` : ''}.</b> After the restore, every sound and pattern you saved is gone from the SH-4d. Only your original backup can bring them back.</li>` : '');
  } else $('#lose-ok').checked = false;
  $('#build').disabled = !bk || !k || (warn && !$('#lose-ok').checked);
}
$('#lose-ok').addEventListener('change', update);

// ---------- Step 5: download ----------
let built = null;
$('#build').addEventListener('click', async () => {
  const k = kind(); if (!bk || !k) return;
  const out = { ...bk, u8: bk.u8.slice(), userNames: [...bk.userNames] };
  let msg;
  if (k === 'fresh') {
    const init = await initTone;
    if (!init) { $('#built').textContent = "Couldn't load the empty tone template. Reload the page to try again."; return; }
    writeSh4dgm(out, bank);
    const pat = await initPattern;
    if (!pat) { $('#built').textContent = "Couldn't load the empty pattern template. Reload the page to try again."; return; }
    for (let n = SH4DGM_TONES; n < USER_TONES; n++) { out.u8.set(init, out.patc + 16 + n * TONE_REC); out.userNames[n] = 'INIT TONE'; }
    emptyPatterns(out, pat);
    msg = 'Built: user tones 001-128 are SH4dGM v0.1, 129-256 are empty, and all 128 patterns are empty.';
  } else if (k === 'add') {
    const s = start();
    writeSh4dgm(out, bank, s);
    msg = `Built: SH4dGM v0.1 is in user tones ${pad3(s + 1)}-${pad3(s + SH4DGM_TONES)}. Everything else is as in your backup.`;
  } else {
    const only = Array.from({ length: SH4DGM_TONES }, (_, p) => !usePre(p));
    writeSh4dgm(out, bank, 0, only);
    const n = only.filter(Boolean).length;
    msg = `Built: ${n} SH4dGM tone${n === 1 ? '' : 's'} in user tones 001-128${n < SH4DGM_TONES ? `; the other ${SH4DGM_TONES - n} keep what your backup has there` : ''}.`;
  }
  built = out.u8;
  $('#built').textContent = msg;
  const pre = k === 'mix' ? idx.gm.map((_, p) => p).filter(usePre) : [];
  $('#presets').hidden = !pre.length;
  $('#presetlist').textContent = pre.map((p) => `User tone ${pad3(p + 1)} (${gmName(p)}): ${preset(p).name} (${preset(p).group})`).join('\n');
  reach(5, true);
});
$('#save').addEventListener('click', () => { if (built) download(built, 'SH4d.svd'); });
$('#presetcopy').addEventListener('click', async (e) => {
  try { await navigator.clipboard.writeText($('#presetlist').textContent); e.target.textContent = 'Copied'; } catch { e.target.textContent = 'Select the list and copy'; }
  setTimeout(() => { e.target.textContent = 'Copy list'; }, 2000);
});

// ---------- Reference: chord presets and drum kits ----------
const poly = $('#gm-poly tbody');
poly.innerHTML = idx.gmPoly.map(({ program: p, tone: t }) => `<tr><td class="c-play"></td><td>${pad3(p + 1)} ${esc(gmName(p))}</td><td>${esc(t.name)}</td><td>${esc(t.group)}</td>${num(t.msb)}${num(t.lsb)}${num(t.pc + 1)}</tr>`).join('');
[...poly.rows].forEach((tr, i) => tr.querySelector('.c-play').append(shBtn(() => idx.gmPoly[i].tone)));
const kits = $('#gm-kits tbody');
kits.innerHTML = idx.gmKits.map((k) => `<tr><td class="c-play"></td><td>${pad3(k.program + 1)} ${esc(k.gsName)}</td><td>${String(k.kit.pc + 1).padStart(2, '0')} ${esc(k.kit.name)}</td>${num(k.kit.pc + 1)}</tr>`).join('');
[...kits.rows].forEach((tr, i) => { const k = idx.gmKits[i]; tr.querySelector('.c-play').append(shBtn(() => k.kit), gmBtn(k.program, true)); });
update();
