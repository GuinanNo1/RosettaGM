// SPDX-License-Identifier: MPL-2.0
// Shared by the MPC pages: the browser player (samples, loops, choke groups, as the project will play them), the song map,
// the "Save for" step and the download. The conversions are in m2mpc-core.js, c2mpc-core.js and mpc-song.js.
import { writeZip } from '../../../novation/circuit/js/vendor/zip.js';
import { projectFiles, projectName, padForNote } from './mpc-format.js?v=20261226f';
import { TARGETS, forTarget, timeline, zoneFor, usedParts, semitones } from './mpc-song.js?v=20270102ep';

export const V = '20261226f';
export const PLAY_ICON = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 1l9 5-9 5z"/></svg>';
export const STOP_ICON = '<svg viewBox="0 0 12 12" aria-hidden="true"><rect x="2" y="2" width="8" height="8"/></svg>';
export const $ = (s) => document.querySelector(s);
export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const some = (n, one, many = `${one}s`) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;
export const mb = (b) => (b / 1048576).toFixed(1);
export const say = (where, text, bad = false) => { const p = $(where); p.textContent = text; p.classList.toggle('error', bad); };
export const LICENCE = '../../../teenage-engineering/ep/pack/EP_GM/LICENSE-GeneralUser-GS.txt';

const json = new Map();
export function getJson(url) {
  if (!json.has(url)) { const p = fetch(`${url}?v=${V}`).then((r) => { if (!r.ok) throw new Error(`${url.split('/').at(-1)} could not be loaded; reload the page.`); return r.json(); }); p.catch(() => json.delete(url)); json.set(url, p); }
  return json.get(url);
}
export const getSounds = () => getJson('../../../polyend/tracker/data/trackergm.json');
export const getTemplate = (target) => getJson(`../data/${TARGETS[target].file}`);
// The recordings: 'inst/…' is an EP_GM sound, 'kits/…' one of TrackerGM's drum kits.
const files = new Map();
export function getFile(file) {
  if (!files.has(file)) {
    const url = (file.startsWith('kits/') ? '../../../polyend/tracker/pack/' : '../../../teenage-engineering/ep/pack/EP_GM/') + file.split('/').map(encodeURIComponent).join('/');
    const p = fetch(url).then((r) => { if (!r.ok) throw new Error(`${file} could not be loaded.`); return r.arrayBuffer(); }).then((b) => new Uint8Array(b));
    p.catch(() => files.delete(file));
    files.set(file, p);
  }
  return files.get(file);
}
export function save(name, blob) {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([blob], { type: 'application/zip' })), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 20000);
}

// ---------- the player ----------
let ac = null;
export function audio() { ac ??= new AudioContext(); if (ac.state === 'suspended') ac.resume(); return ac; }
const buffers = new WeakMap();
function bufferOf(s) {
  if (!buffers.has(s)) {
    let p;
    if (s.wav) p = audio().decodeAudioData(s.wav.slice().buffer).catch(() => null);
    else { const n = s.channels ?? 1, b = audio().createBuffer(n, s.audio.length / n, s.rate); for (let c = 0; c < n; c++) { const ch = b.getChannelData(c); for (let i = 0; i < ch.length; i++) ch[i] = s.audio[i * n + c] / 32768; } p = Promise.resolve(b); }
    buffers.set(s, p);
  }
  return buffers.get(s);
}
const soundOf = (part, note) => (part.kind === 'drum' ? part.pads.find((x) => x.pad === padForNote(note)) : zoneFor(part.zones, note));
export class Player {
  /** list: as timeline() gives it; onTime(seconds) while it plays; skip(note): leave this one out, asked as each note comes up. */
  async start(list, { from = 0, end = null, onTime, onEnd, skip } = {}) {
    this.stop();
    const run = this.run = { list, onTime, onEnd, skip, voices: [] };
    const smp = [...new Set(list.map((x) => soundOf(x.part, x.note)?.sample).filter(Boolean))], ready = new Map(await Promise.all(smp.map(async (s) => [s, await bufferOf(s)])));
    if (this.run !== run) return;
    const out = audio().createGain(), limit = ac.createDynamicsCompressor();
    out.gain.value = 1.4; limit.threshold.value = -4; limit.ratio.value = 12; limit.knee.value = 3; limit.attack.value = 0.002; limit.release.value = 0.12;
    out.connect(limit).connect(ac.destination);
    const last = end ?? Math.max(0, ...list.map((x) => x.at + x.dur)) + 0.6, first = list.findIndex((x) => x.at >= from - 0.001);
    Object.assign(run, { out, ready, i: first < 0 ? list.length : first, t0: ac.currentTime + 0.12 - from, held: new Map(), end: last });
    run.timer = setInterval(() => this.tick(), 40);
    this.tick();
  }
  tick() {
    const s = this.run, pos = ac.currentTime - s.t0;
    while (s.i < s.list.length && s.list[s.i].at < pos + 0.35) { const x = s.list[s.i++]; if (!s.skip?.(x)) this.note(s, x); }
    if (pos >= 0) s.onTime?.(pos);
    if (pos > s.end) { const done = s.onEnd; this.stop(); done?.(); }
  }
  note(s, x) {
    const z = soundOf(x.part, x.note), buf = z && s.ready.get(z.sample);
    if (!buf) return;
    const drum = x.part.kind === 'drum', when = Math.max(ac.currentTime, s.t0 + x.at), src = ac.createBufferSource(), g = ac.createGain(), pan = ac.createStereoPanner(), loop = z.sample.loop;
    src.buffer = buf;
    src.playbackRate.value = 2 ** (semitones(drum, z, x.note) / 12);
    if (loop) { src.loop = true; src.loopStart = loop[0] / z.sample.rate; src.loopEnd = loop[1] / z.sample.rate; }
    g.gain.setValueAtTime((x.velocity / 127) ** 2 * 10 ** (((x.part.gain ?? 0) + (z.gain ?? 0)) / 20), when);
    pan.pan.value = Math.max(-1, Math.min(1, ((z.pan ?? x.part.pan ?? 0.5) - 0.5) * 2));
    src.connect(g).connect(pan).connect(s.out);
    src.start(when);
    let ended = Infinity;
    const stop = (at, fade) => { if (at >= ended) return; ended = at; g.gain.cancelScheduledValues(at); g.gain.setTargetAtTime(0, at, fade / 3); src.stop(at + fade * 2 + 0.01); };
    const group = drum ? (z.choke ? `${x.part.id}#${z.choke}` : null) : x.part.mono ? x.part.id : null;
    if (group) { s.held.get(group)?.(when, 0.004); s.held.set(group, stop); }
    if (!drum || z.held) stop(when + x.dur, Math.max(0.01, z.release ?? 0.02));
    if (s.skip) { const v = { x, stop }; s.voices.push(v); src.onended = () => { s.voices.splice(s.voices.indexOf(v), 1); }; }
  }
  /** After a mute: ends the notes that skip() now leaves out, so that a long note doesn't ring on. */
  hush() { const s = this.run; if (s?.voices) for (const v of s.voices) if (s.skip(v.x)) v.stop(ac.currentTime, 0.02); }
  stop() {
    const s = this.run;
    this.run = null;
    if (s?.timer) { clearInterval(s.timer); s.out.disconnect(); }
  }
}

/** One lit button at a time, shared by a page's play buttons. */
export class Buttons {
  /** onOff: called whenever playing stops. */
  constructor(player, onOff) { this.player = player; this.lit = null; this.onOff = onOff; }
  off() {
    this.player.stop();
    const b = this.lit;
    this.lit = null;
    if (b) { if (b.id === 'play') b.textContent = 'Play preview'; else { if (!b.classList.contains('solo')) b.innerHTML = PLAY_ICON; b.classList.remove('on'); } }
    document.querySelectorAll('#map .now').forEach((e) => e.classList.remove('now'));
    this.onOff?.();
  }
  /** make(): the list to play (it may load sounds first). */
  async play(b, make, opts = {}) {
    const again = this.lit === b && !opts.force;
    this.off();
    if (again) return;
    this.lit = b;
    if (b.id === 'play') b.textContent = 'Loading sounds…'; else { if (!b.classList.contains('solo')) b.innerHTML = STOP_ICON; b.classList.add('on'); }
    try {
      const list = await make();
      if (this.lit !== b) return;
      await this.player.start(list, { ...opts, onEnd: () => this.off() });
      if (this.lit === b && b.id === 'play') b.textContent = 'Stop';
    } catch (e) { this.off(); if ($('#play-status')) say('#play-status', `Couldn't play it: ${e.message}`, true); }
  }
}

// ---------- the song map: a column for each sequence as it plays, a row for each part ----------
export function drawMap(song, label) {
  const box = $('#map'), { starts } = timeline(song), parts = usedParts(song), seqs = song.sequences;
  box.hidden = !parts.length;
  if (!parts.length) return;
  const first = new Map();
  let h = `<span class="lab">Sequence</span>${starts.map((x, i) => { const again = first.has(x.sequence); if (!again) first.set(x.sequence, i); return `<span class="top" data-at="${i}">${esc(label(x, i))}${again ? ' again' : ''}</span>`; }).join('')}`;
  for (const p of parts) {
    const all = seqs.flatMap((s) => s.notes[p.id] ?? []), lo = Math.min(...all.map((n) => n.note)), hi = Math.max(lo + 1, ...all.map((n) => n.note));
    h += `<span class="lab" title="${esc(p.name)}">${esc(p.name)}</span>`;
    const draw = seqs.map((s) => { const len = (s.bars * s.timeSig[0] * 3840) / s.timeSig[1]; return (s.notes[p.id] ?? []).map((n) => `M${((n.time / len) * 100).toFixed(1)} ${(19 - ((n.note - lo) / (hi - lo)) * 18).toFixed(1)}h${Math.max(0.6, ((p.kind === 'drum' ? 60 : n.length) / len) * 100 - 0.2).toFixed(1)}`).join(''); });
    h += starts.map((x, i) => `<button type="button" tabindex="-1" data-at="${i}" title="${esc(p.name)}, from ${esc(label(x, i))}"><svg viewBox="0 0 100 20" preserveAspectRatio="none" aria-hidden="true"><path class="${p.kind === 'drum' ? 'd' : 't'}" d="${draw[x.sequence]}"/></svg></button>`).join('');
  }
  box.innerHTML = `<div class="mpc-grid" style="--n:${starts.length}">${h}</div>`;
}
/** Lights the column that plays and keeps it in view. */
export function follower(song) {
  const { starts } = timeline(song);
  let now = -1;
  return (t) => {
    const at = starts.findLastIndex((x) => x.at <= t + 0.01);
    if (at === now || at < 0) return;
    now = at;
    const box = $('#map'), cells = box.querySelectorAll(`[data-at="${at}"]`), lab = box.querySelector('.lab').offsetWidth;
    box.querySelectorAll('.now').forEach((e) => e.classList.remove('now'));
    cells.forEach((e) => e.classList.add('now'));
    const x = cells[0].offsetLeft, w = cells[0].offsetWidth;
    if (x - lab < box.scrollLeft || x + w > box.scrollLeft + box.clientWidth) box.scrollLeft = x - lab;
  };
}

// ---------- saving ----------
export const targetOf = () => document.querySelector('input[name=target]:checked').value;
/** Shows what a song becomes on the picked MPC. The song needs its zones or pads (after addSounds / buildSong). */
export function showTarget(song) {
  const target = targetOf(), f = forTarget(song, target), warn = [...f.notes], n = f.spec.tracks.length;
  document.querySelectorAll('[data-for]').forEach((e) => { e.hidden = e.dataset.for !== target; });
  if (song.sequences.length > 128) warn.push(`The song needs ${song.sequences.length} sequences and an MPC project has 128. Pick longer sequences or fewer bars.`);
  if (target === 'mpc3' && n > 16) warn.push(`The project has ${n} tracks. The free MPC 3 Beats opens up to 16; an MPC or the full MPC 3 software takes them all.`);
  $('#target-note').textContent = target === 'mpc3' ? `${some(n, 'track')}: ${f.spec.tracks.map((t) => t.program.name).join(', ')}.${f.spec.limiter ? ` A limiter on the main output adds ${f.spec.limiter.gain} dB.` : ''}` : `${some(f.plan.pads.length, 'pad')} of 128 used.`;
  $('#target-warn').innerHTML = warn.map((w) => `<li>${esc(w)}</li>`).join('');
  $('#build').textContent = `Download for ${target === 'mpc3' ? 'MPC 3' : 'MPC Sample'} (.zip)`;
  return { ...f, target, ok: song.sequences.length <= 128 && !f.tooLong && n > 0 };
}
const TESTED = { mpc3: 'Experimental: tried in MPC 3 Beats on a Mac, not yet on an MPC.', sample: 'Experimental: not yet tried on an MPC Sample.' };
/** tested: what to say about testing, for a tool that hasn't had the tests the others had. */
export async function download(song, f, { tool, version, about = [], tested }) {
  const { target, spec, plan } = f, files = await projectFiles(await getTemplate(target), spec), name = projectName(spec.name), text = new TextEncoder();
  const what = target === 'mpc3'
    ? ['Tracks:', ...spec.tracks.map((t, i) => `  ${String(i + 1).padStart(2)}  ${t.program.name} (${t.program.kind === 'drum' ? `${t.program.pads.length} pads` : some(t.program.zones.length, 'keygroup')})`)]
    : ['Pads (all on one drum program):', ...plan.pads.map((p) => `  ${'ABCDEFGH'[p.pad >> 4]}${String((p.pad & 15) + 1).padStart(2, '0')}  ${p.part.name}: ${p.sample.name}${p.coarse ? ` ${p.coarse > 0 ? '+' : ''}${p.coarse}` : ''}`)];
  const how = target === 'mpc3' ? 'Copy the .xpj file and its _[ProjectData] folder, side by side, to the MPC\'s drive or SD card, or to your computer for the\r\nMPC 3 software. Then load the .xpj. It opens on the\r\nfirst sequence; Song mode plays the whole song. Needs MPC 3.10 or later.' : 'Copy the .xpj file and its _[ProjectData] folder, side by side, to the MPC Sample\'s microSD card. Then load it with\r\nSHIFT + PAD 16 (Project). Needs firmware 1.3 or later.';
  const readme = [`${tool} ${version} (RosettaGM), project: ${spec.name}`, '', tested ?? TESTED[target], how, '', ...what, '', 'Sequences:', ...spec.sequences.map((s, i) => `  ${String(i + 1).padStart(3)}  ${s.name}, ${some(s.bars, 'bar')} of ${s.timeSig.join('/')}`), 'Song 1: ' + spec.song.map((x) => `${x.sequence + 1}${x.repeats > 1 ? ` x${x.repeats}` : ''}`).join(', '), ...(spec.limiter ? ['', `AIR Limiter on the main output (Out 1/2) adds ${spec.limiter.gain} dB. Turn its Gain down if you want more punch, or up for more level.`] : []), '', ...about, 'https://guinanno1.github.io/RosettaGM/', ''].join('\r\n');
  const licence = new Uint8Array(await (await fetch(LICENCE)).arrayBuffer());
  const zip = writeZip([...files, { name: 'README.txt', data: text.encode(readme) }, { name: 'LICENSE-GeneralUser-GS.txt', data: licence }]);
  const file = `${name} (${TARGETS[target].name}).zip`;
  save(file, zip);
  return `Saved ${file}, ${mb(zip.size)} MB.`;
}
