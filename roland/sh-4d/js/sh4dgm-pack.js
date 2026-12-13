// SH4dGM tone map page: lists roland/sh-4d/data/sh4d-gm.json with each tone's bank select and program.
// ▶ SH-4d plays the recording of the picked preset (audio/tones/), ▶ GM plays the General MIDI sound it
// stands for (EP_GM samples). "Try" opens a Model + Sound picker in the row: a different pick goes on the
// swap list at the bottom (kept in this browser only; the map itself doesn't change).
import { loadTones, esc, tonePicker, loadToneAudio, toneAudioBtn, stopToneAudio, playGm, stopGm, PLAY_ICON } from './sh4d-ui.js?v=20261213t';
import { toneIndex } from './sh4d-core.js?v=20261213t';

const FAMILIES = ['Piano', 'Chromatic Percussion', 'Organ', 'Guitar', 'Bass', 'Strings', 'Ensemble', 'Brass', 'Reed', 'Pipe', 'Synth Lead', 'Synth Pad', 'Synth Effects', 'Ethnic', 'Percussive', 'Sound Effects'];
const num = (n) => `<td class="c-num">${n}</td>`;
const pad3 = (n) => String(n).padStart(3, '0');
const KEY = 'rosettagm-sh4dgm-swaps';

const [tones, suggest] = await Promise.all([
  loadTones(new URL('../data/sh4d-tones.json?v=20261212e', import.meta.url)),
  fetch(new URL('../data/sh4d-gm-suggest.json?v=20261214a', import.meta.url)).then((r) => (r.ok ? r.json() : { programs: [] })).catch(() => ({ programs: [] })),
  loadToneAudio(new URL('../audio/tones/index.json', import.meta.url)),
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
let onSwapsChanged = () => {};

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

// Suggestions by sound (data/sh4d-gm-suggest.json, tools/rank_sh4dgm.py): the 3 closest presets to the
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
  const head = p % 8 ? '' : `<tr class="fam"><th colspan="10">${pad3(p + 1)}-${pad3(p + 8)} ${FAMILIES[p / 8]}</th></tr>`;
  return `${head}<tr data-p="${p}"><td class="c-play"></td><td>${pad3(p + 1)} ${esc(tones.gm.tones[p][0])}</td><td>${esc(t.name)}</td><td>${esc(t.group)}</td><td>${esc(t.cat)}</td>${num(t.msb)}${num(t.lsb)}${num(t.pc + 1)}<td class="c-sug"></td><td class="c-try"></td></tr>`;
}).join('');
for (const tr of tbody.querySelectorAll('tr[data-p]')) {
  const p = +tr.dataset.p, t = idx.gm[p];
  tr.querySelector('.c-play').append(shBtn(() => t), gmBtn(p, false));
  tryCell(tr.querySelector('.c-try'), `t:${p}`, t, false);
  sugCell(tr, p, t);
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
document.querySelector('#sug-all').addEventListener('click', () => {
  for (const tr of tbody.querySelectorAll('tr[data-p]')) {
    const p = +tr.dataset.p, top = sugTones(p)[0];
    if (top && !loadSwaps()[`t:${p}`] && top !== idx.gm[p]) useSwap(tr, p, top);
  }
});

// Save session: each unique preset the map uses (swaps applied), in General MIDI order, goes to user
// tone 129 onwards; RosettaGM writes the 128 GM user tones (001-128) from them (SH4dGM phase 2,
// docs/sh4d-file-format.md "User tones"). Send = bank select MSB/LSB + program change on part 1's channel.
const SS_FIRST = 128;   // 0-based user tone 129
const ssTone = (p) => {
  const s = swaps[`t:${p}`];
  return (s && idx.all.find((t) => t.group === s.group && t.name === s.name)) || idx.gm[p];
};
let ssRows = [], ssAt = 0, midiOut = null, midiAccess = null;
const ssBody = document.querySelector('#ss-list tbody'), ssStatus = document.querySelector('#ss-status');
function drawSave() {
  const byTone = new Map();
  for (let p = 0; p < 128; p++) { const t = ssTone(p); if (!t) continue; if (!byTone.has(t)) byTone.set(t, []); byTone.get(t).push(p); }
  ssRows = [...byTone].map(([t, ps], i) => ({ slot: SS_FIRST + i, t, ps }));
  ssAt = Math.min(ssAt, ssRows.length - 1);
  ssBody.innerHTML = ssRows.map((r, i) => `<tr data-i="${i}"${i === ssAt ? ' class="ss-cur"' : ''}>${num(pad3(r.slot + 1))}<td>${esc(r.t.name)}</td><td>${esc(r.t.group)}</td><td>${r.ps.map((p) => `${pad3(p + 1)} ${esc(tones.gm.tones[p][0])}`).join(', ')}</td>${num(r.t.msb)}${num(r.t.lsb)}${num(r.t.pc + 1)}</tr>`).join('');
}
const ssText = () => ssRows.map((r) => `${pad3(r.slot + 1)}\t${r.t.group}\t${r.t.name}\t${r.ps.map((p) => p + 1).join(',')}`).join('\n');
const ch = document.querySelector('#ss-ch'), outSel = document.querySelector('#ss-out');
ch.innerHTML = Array.from({ length: 16 }, (_, i) => `<option value="${i}">${i + 1}</option>`).join('');
function listOuts() {
  const outs = [...midiAccess.outputs.values()];
  outSel.innerHTML = outs.length ? outs.map((o) => `<option value="${esc(o.id)}">${esc(o.name)}</option>`).join('') : '<option value="">No MIDI outputs</option>';
  const sh = outs.find((o) => /sh-?4d/i.test(o.name));
  if (sh) outSel.value = sh.id;
  midiOut = midiAccess.outputs.get(outSel.value) ?? null;
}
document.querySelector('#ss-connect').addEventListener('click', async () => {
  if (!navigator.requestMIDIAccess) { ssStatus.textContent = 'This browser has no Web MIDI: use Chrome or Edge.'; return; }
  try { midiAccess = await navigator.requestMIDIAccess(); } catch { ssStatus.textContent = 'MIDI access was refused.'; return; }
  midiAccess.onstatechange = listOuts; listOuts();
  ssStatus.textContent = midiOut ? `Connected to ${midiOut.name}.` : 'No MIDI output found: is the SH-4d plugged in?';
});
outSel.addEventListener('change', () => { midiOut = midiAccess?.outputs.get(outSel.value) ?? null; });
function ssSend() {
  const r = ssRows[ssAt];
  for (const tr of ssBody.rows) tr.classList.toggle('ss-cur', +tr.dataset.i === ssAt);
  ssBody.rows[ssAt]?.scrollIntoView({ block: 'nearest' });
  if (!midiOut) { ssStatus.textContent = 'Connect first.'; return; }
  const c = +ch.value;
  midiOut.send([0xb0 | c, 0, r.t.msb, 0xb0 | c, 32, r.t.lsb, 0xc0 | c, r.t.pc]);
  ssStatus.textContent = `Sent ${r.t.name}: save it to user tone ${pad3(r.slot + 1)} (${ssAt + 1} of ${ssRows.length}).`;
}
document.querySelector('#ss-send').addEventListener('click', ssSend);
document.querySelector('#ss-next').addEventListener('click', () => { ssAt = Math.min(ssAt + 1, ssRows.length - 1); ssSend(); });
document.querySelector('#ss-prev').addEventListener('click', () => { ssAt = Math.max(ssAt - 1, 0); ssSend(); });
ssBody.addEventListener('click', (e) => { const tr = e.target.closest('tr[data-i]'); if (tr) { ssAt = +tr.dataset.i; ssSend(); } });
document.querySelector('#ss-copy').addEventListener('click', async (e) => {
  try { await navigator.clipboard.writeText(ssText()); e.target.textContent = 'Copied'; } catch { e.target.textContent = 'Copy failed'; }
  setTimeout(() => { e.target.textContent = 'Copy list'; }, 2000);
});
drawSave();
onSwapsChanged = drawSave;
