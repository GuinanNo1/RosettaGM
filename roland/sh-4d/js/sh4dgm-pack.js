// SH4dGM tone map page: lists roland/sh-4d/data/sh4d-gm.json with each tone's bank select and program.
// ▶ SH-4d plays the recording of the picked preset (audio/tones/), ▶ GM plays the General MIDI sound it
// stands for (EP_GM samples). "Try" opens a Model + Sound picker in the row: a different pick goes on the
// swap list at the bottom (kept in this browser only; the map itself doesn't change).
import { loadTones, esc, tonePicker, loadToneAudio, toneAudioBtn, stopToneAudio, playGm, stopGm, PLAY_ICON, loadSh4dgmBank, download } from './sh4d-ui.js?v=20261215h';
import { setupMode } from '../../../novation/circuit/js/mode.js';
import { toneIndex, readSvd, sh4dgmState, sh4dgmNames, writeSh4dgm, TONE_MODELS, TONE_REC, USER_TONES } from './sh4d-core.js?v=20261215g';

const FAMILIES = ['Piano', 'Chromatic Percussion', 'Organ', 'Guitar', 'Bass', 'Strings', 'Ensemble', 'Brass', 'Reed', 'Pipe', 'Synth Lead', 'Synth Pad', 'Synth Effects', 'Ethnic', 'Percussive', 'Sound Effects'];
const num = (n) => `<td class="c-num">${n}</td>`;
const pad3 = (n) => String(n).padStart(3, '0');
const KEY = 'rosettagm-sh4dgm-swaps';
// Simple/Advanced (Advanced shows the SH4dGM-only backup and the swap list; Ian, 15 Dec 2026).
setupMode('sh4dgm');

const [tones, suggest] = await Promise.all([
  loadTones(new URL('../data/sh4d-tones.json?v=20261212e', import.meta.url)),
  fetch(new URL('../data/sh4d-gm-suggest.json?v=20261214a', import.meta.url)).then((r) => (r.ok ? r.json() : { programs: [] })).catch(() => ({ programs: [] })),
  loadToneAudio(new URL('../audio/tones/index.json', import.meta.url)),
  loadToneAudio(new URL('../audio/sh4dgm/index.json', import.meta.url)),
]);
const idx = toneIndex(tones);
document.querySelector('#version').textContent = `v${tones.gm.version}`;

// GM reference phrase: a short C major line for melodic sounds (bass an octave down), a beat for kits.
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
  b.title = 'Hear the General MIDI sound this stands for (EP_GM samples)';
  b.addEventListener('click', () => { stopToneAudio(); playGm(b, { events: drums ? BEAT : phrase(program), ppq: PPQ, tempo: 110, program, drums }); });
  return b;
};
const shBtn = (getTone) => {
  const b = toneAudioBtn(getTone);
  b.classList.add('shplay'); b.title = 'Hear the SH-4d preset (recorded on an SH-4d)';
  b.addEventListener('click', () => stopGm(), true);
  return b;
};

// Swap list: { "t:<program>" | "k:<program>": { group, name } } in localStorage.
// Each change re-reads the stored list and changes only its own row, so a second tab of this page
// can't overwrite picks made in the first (0.3: picks were lost that way); other tabs redraw on 'storage'.
const loadSwaps = () => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}; } catch { return {}; } };
let swaps = loadSwaps();
const saveSwaps = () => { try { localStorage.setItem(KEY, JSON.stringify(swaps)); } catch { /* private mode */ } drawSwaps(); onSwapsChanged(); };
const setSwap = (key, v) => { swaps = loadSwaps(); if (v) swaps[key] = v; else delete swaps[key]; saveSwaps(); };
addEventListener('storage', (e) => { if (e.key === KEY) { swaps = loadSwaps(); drawSwaps(); onSwapsChanged(); } });
const onSwapsChanged = () => {};

function tryCell(td, key, mapped, kit) {
  const btn = document.createElement('button');
  btn.type = 'button'; btn.className = 'btn trybtn'; btn.textContent = 'Try…';
  btn.title = kit ? 'Try another SH-4d kit for this drum kit' : 'Try another SH-4d tone for this instrument';
  const open = () => {
    btn.remove();
    const saved = swaps[key];
    let cur = kit ? (saved && idx.kits.find((k) => k.name === saved.name)) || mapped
      : (saved && idx.all.find((t) => t.group === saved.group && t.name === saved.name)) || mapped;
    const set = (t) => {
      cur = t; play.sync();
      setSwap(key, t === mapped ? null : { group: t.group, name: t.name });
      td.closest('tr').classList.toggle('swapped', t !== mapped);
    };
    const play = shBtn(() => cur);
    let pick;
    if (kit) {
      pick = document.createElement('select');
      pick.setAttribute('aria-label', 'Try another kit');
      pick.innerHTML = idx.kits.map((k) => `<option value="${k.pc}"${k === cur ? ' selected' : ''}>${String(k.pc + 1).padStart(2, '0')} ${esc(k.name)}</option>`).join('');
      pick.addEventListener('change', () => set(idx.kits[+pick.value]));
    } else pick = tonePicker(idx, cur, set);
    const back = document.createElement('button');
    back.type = 'button'; back.className = 'btn trybtn'; back.textContent = 'Undo swap'; back.title = 'Remove this row from your swap list and go back to the map\'s pick (to compare, use ▶ SH-4d in the Hear column instead)';
    back.addEventListener('click', () => { td.replaceChildren(); set(mapped); tryCell(td, key, mapped, kit); });
    const row = document.createElement('div'); row.className = 'tryrow'; row.append(play, pick, back);
    td.append(row);
  };
  btn.addEventListener('click', open);
  td.append(btn);
  if (swaps[key]) { open(); td.closest('tr').classList.add('swapped'); }
}

// Suggestions by sound (data/sh4d-gm-suggest.json, tools/rank_sh4dgm.py; hidden in 0.3.1: Ian found
// them worse than the name picks, 14 Dec 2026): the 3 closest presets to the
// EP_GM sample, each with ▶ and Use (puts it on the swap list, like picking it with Try…).
const sugTones = (p) => (suggest.programs[p] ?? []).map(([g, n]) => idx.all.find((x) => x.group === g && x.name === n)).filter(Boolean);
function useSwap(tr, p, t) {
  const mapped = idx.gm[p], td = tr.querySelector('.c-try');
  setSwap(`t:${p}`, t === mapped ? null : { group: t.group, name: t.name });
  td.replaceChildren(); tr.classList.toggle('swapped', t !== mapped); tryCell(td, `t:${p}`, mapped, false);
}
function sugCell(tr, p, mapped) {
  const td = tr.querySelector('.c-sug');
  sugTones(p).slice(0, 3).forEach((t, i) => {
    const row = document.createElement('div'); row.className = 'sugrow';
    const use = document.createElement('button');
    use.type = 'button'; use.className = 'btn trybtn'; use.textContent = t === mapped ? 'Map pick' : 'Use';
    use.disabled = t === mapped; use.title = `Use ${t.name} (${t.group}) for this instrument: it goes on your swap list`;
    use.addEventListener('click', () => useSwap(tr, p, t));
    const label = document.createElement('span'); label.textContent = `${i + 1} ${t.name} · ${t.group}`;
    row.append(shBtn(() => t), label, use); td.append(row);
  });
}

// GM instruments
const tbody = document.querySelector('#gm-tones tbody');
tbody.innerHTML = idx.gm.map((t, p) => {
  const head = p % 8 ? '' : `<tr class="fam"><th colspan="9">${pad3(p + 1)}-${pad3(p + 8)} ${FAMILIES[p / 8]}</th></tr>`;
  return `${head}<tr data-p="${p}"><td class="c-play"></td><td>${pad3(p + 1)} ${esc(tones.gm.tones[p][0])}</td><td>${esc(t.name)}</td><td>${esc(t.group)}</td><td>${esc(t.cat)}</td>${num(t.msb)}${num(t.lsb)}${num(t.pc + 1)}<td class="c-try"></td></tr>`;
}).join('');
for (const tr of tbody.querySelectorAll('tr[data-p]')) {
  const p = +tr.dataset.p, t = idx.gm[p];
  tr.querySelector('.c-play').append(shBtn(() => t), gmBtn(p, false));
  tryCell(tr.querySelector('.c-try'), `t:${p}`, t, false);
}

// Chord (poly) tones
const poly = document.querySelector('#gm-poly tbody');
poly.innerHTML = idx.gmPoly.map(({ program: p, tone: t }) => `<tr><td class="c-play"></td><td>${pad3(p + 1)} ${esc(tones.gm.tones[p][0])}</td><td>${esc(t.name)}</td><td>${esc(t.group)}</td>${num(t.msb)}${num(t.lsb)}${num(t.pc + 1)}</tr>`).join('');
[...poly.rows].forEach((tr, i) => tr.querySelector('.c-play').append(shBtn(() => idx.gmPoly[i].tone)));

// Kits
const kits = document.querySelector('#gm-kits tbody');
kits.innerHTML = idx.gmKits.map((k) => `<tr><td class="c-play"></td><td>${pad3(k.program + 1)} ${esc(k.gsName)}</td><td>${String(k.kit.pc + 1).padStart(2, '0')} ${esc(k.kit.name)}</td>${num(k.kit.pc + 1)}<td class="c-try"></td></tr>`).join('');
[...kits.rows].forEach((tr, i) => {
  const k = idx.gmKits[i];
  tr.querySelector('.c-play').append(shBtn(() => k.kit), gmBtn(k.program, true));
  tryCell(tr.querySelector('.c-try'), `k:${k.program}`, k.kit, true);
});

// Swap list
const swapText = () => Object.keys(swaps).sort((a, b) => (a[0] === b[0] ? +a.slice(2) - +b.slice(2) : a[0] === 't' ? -1 : 1)).map((key) => {
  const p = +key.slice(2), s = swaps[key];
  if (key[0] === 'k') return `Kit ${pad3(p + 1)} ${idx.gmKits.find((k) => k.program === p)?.gsName}: ${idx.gmKits.find((k) => k.program === p)?.kit.name} -> ${s.name}`;
  return `${pad3(p + 1)} ${tones.gm.tones[p][0]}: ${idx.gm[p].name} (${idx.gm[p].group}) -> ${s.name} (${s.group})`;
}).join('\n');
function drawSwaps() {
  const text = swapText();
  document.querySelector('#swaplist').textContent = text || 'No swaps yet. Press Try… on a row and pick another sound.';
  document.querySelector('#swapcopy').disabled = document.querySelector('#swapclear').disabled = !text;
}
document.querySelector('#swapcopy').addEventListener('click', async (e) => {
  try { await navigator.clipboard.writeText(swapText()); e.target.textContent = 'Copied'; } catch { e.target.textContent = 'Select the list and copy'; }
  setTimeout(() => { e.target.textContent = 'Copy list'; }, 2000);
});
document.querySelector('#swapclear').addEventListener('click', () => {
  swaps = {}; saveSwaps();
  for (const td of document.querySelectorAll('td.c-try')) { const tr = td.closest('tr'); tr.classList.remove('swapped'); td.replaceChildren(); }
  [...tbody.querySelectorAll('tr[data-p]')].forEach((tr) => tryCell(tr.querySelector('.c-try'), `t:${tr.dataset.p}`, idx.gm[+tr.dataset.p], false));
  [...kits.rows].forEach((tr, i) => tryCell(tr.querySelector('.c-try'), `k:${idx.gmKits[i].program}`, idx.gmKits[i].kit, true));
});
drawSwaps();

// SH4dGM v0.1 user tones: ▶ per tone (audio/sh4dgm/), and the tool that copies the bank into user tones
// 001-128 of the visitor's own backup (sh4d-core writeSh4dgm; nothing else in the file changes).
const bank = await loadSh4dgmBank().catch(() => null);
const v01 = document.querySelector('#v01-tones tbody'), bkStatus = document.querySelector('#bk-status');
if (bank) {
  const names = sh4dgmNames(bank);
  const user = names.map((name, p) => ({ msb: 87, lsb: 0, pc: p, name, sh4dgm: true }));
  v01.innerHTML = user.map((t, p) => {
    const head = p % 8 ? '' : `<tr class="fam"><th colspan="5">${pad3(p + 1)}-${pad3(p + 8)} ${FAMILIES[p / 8]}</th></tr>`;
    const model = TONE_MODELS[bank[p * TONE_REC + 8]] ?? '', poly = bank[p * TONE_REC + 0x2e] ? 'Poly' : 'Mono';
    return `${head}<tr data-p="${p}"><td class="c-play"></td>${num(pad3(p + 1))}<td>${esc(tones.gm.tones[p][0])}</td><td>${esc(model)}</td><td>${poly}</td></tr>`;
  }).join('');
  for (const tr of v01.querySelectorAll('tr[data-p]')) tr.querySelector('.c-play').append(shBtn(() => user[+tr.dataset.p]));
  v01.querySelectorAll('.shplay').forEach((b) => { b.title = 'Hear this SH4dGM tone (one note, recorded on an SH-4d)'; });
} else bkStatus.textContent = "Couldn't load the SH4dGM tones. Reload the page to try again.";

let bk = null;
const row = document.querySelector('#bk-row'), okWrap = document.querySelector('#bk-ok-wrap'), ok = document.querySelector('#bk-ok'), save = document.querySelector('#bk-save');
const onlyOk = document.querySelector('#only-ok'), onlySave = document.querySelector('#only-save');
const syncSave = () => { save.disabled = !bk || bk.st === 'bank' || (bk.st === 'own' && !ok.checked); onlySave.disabled = !bk || !onlyOk.checked; };
onlyOk.addEventListener('change', syncSave);
// SH4dGM-only: user tones 001-128 = SH4dGM v0.1, 129-256 = INIT TONE (data/sh4d-init-tones.json); nothing else changes.
const initTone = fetch(new URL('../data/sh4d-init-tones.json?v=20261215', import.meta.url)).then((r) => r.json())
  .then((j) => Uint8Array.from(atob(j.sh4d), (c) => c.charCodeAt(0))).catch(() => null);
onlySave.addEventListener('click', async () => {
  const init = await initTone;
  if (!bk || !init) { bkStatus.textContent = "Couldn't load the INIT TONE template. Reload the page to try again."; return; }
  const out = { ...bk.svd, u8: bk.svd.u8.slice(), userNames: [...bk.svd.userNames] };
  writeSh4dgm(out, bank);
  for (let n = 128; n < USER_TONES; n++) out.u8.set(init, out.patc + 16 + n * TONE_REC);
  download(out.u8, 'SH4d.svd');
  bkStatus.textContent = 'Downloaded an SH4dGM-only SH4d.svd: user tones 001-128 SH4dGM v0.1, 129-256 INIT TONE. Keep your original backup.';
});
async function readBackup(file) {
  bk = null; row.hidden = true;
  try {
    const svd = readSvd(await file.arrayBuffer());
    if (!bank) throw new Error("the SH4dGM tones didn't load");
    const st = sh4dgmState(svd, bank);
    if (st === 'none') throw new Error('this backup has no user tones');
    bk = { svd, st };
    const own = svd.userNames.slice(0, 128).filter((n) => n !== 'INIT TONE' && n !== '').length;
    bkStatus.textContent = {
      bank: 'This backup already holds SH4dGM v0.1 in user tones 001-128: nothing to do.',
      sh4dgm: 'This backup holds SH4dGM tones of another version (or edited ones) in user tones 001-128. Saving replaces them with v0.1.',
      empty: 'User tones 001-128 are empty in this backup: ready to save.',
      own: `${own} of your user tones 001-128 hold sounds of your own (for example ${svd.userNames.slice(0, 128).find((n) => n !== 'INIT TONE')}). Saving replaces them: tick the box to go ahead, or keep them by saving them to user tones 129-256 on the SH-4d first.`,
    }[st] + (/^sh4d\.svd$/i.test(file.name) ? '' : ' The saved file is named SH4d.svd.');
    okWrap.hidden = st !== 'own'; ok.checked = false; onlyOk.checked = false; row.hidden = false; syncSave();
  } catch (e) { bkStatus.textContent = `Couldn't read ${file.name}: ${e.message}.`; }
}
const drop = document.querySelector('#drop-bk'), input = document.querySelector('#bk');
['dragover', 'dragenter'].forEach((e) => drop.addEventListener(e, (ev) => { ev.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach((e) => drop.addEventListener(e, () => drop.classList.remove('over')));
drop.addEventListener('drop', (ev) => { ev.preventDefault(); if (ev.dataTransfer.files[0]) readBackup(ev.dataTransfer.files[0]); });
input.addEventListener('change', (ev) => { if (ev.target.files[0]) readBackup(ev.target.files[0]); });
ok.addEventListener('change', syncSave);
save.addEventListener('click', () => {
  if (!bk) return;
  const out = { ...bk.svd, u8: bk.svd.u8.slice(), userNames: [...bk.svd.userNames] };
  writeSh4dgm(out, bank);
  download(out.u8, 'SH4d.svd');
  bkStatus.textContent = 'Downloaded SH4d.svd with SH4dGM v0.1 in user tones 001-128. Restore it on the SH-4d (step 3), and keep your original backup.';
});
