// SPDX-License-Identifier: MPL-2.0
// MiniTraxGM page: the 128 sounds (clips from audio/, made by tools/make_minitraxgm_previews.py), the drum kit (its
// samples, at each General MIDI drum's pitch and level) and the demo songs. One clip plays at a time.

export const VERSION = '0.2.1';
const V = '20270102a';
const FAMILIES = ['Piano', 'Chromatic Percussion', 'Organ', 'Guitar', 'Bass', 'Strings', 'Ensemble', 'Brass',
  'Reed', 'Pipe', 'Synth Lead', 'Synth Pad', 'Synth Effects', 'Ethnic', 'Percussive', 'Sound Effects'];
const ENGINES = ['Knit', 'Rayon', 'Jacquard', 'Bellows', 'Cane', 'Voile'];
const TRACKS = ['Track 5: kicks and snares', 'Track 6: hats and cymbals', 'Track 7: toms and percussion'];
const DEMOS = [
  ['pop', 'Pop', 'Electric piano, strings, finger bass, flute'],
  ['canon', 'Pachelbel’s Canon', 'Steel guitar, violin, cello, strings'],
  ['synth', 'Synth', 'Synth bass, polysynth pad, saw lead, synth brass'],
];
const PRESETS = [1, 5, 13, 18, 26, 28, 31, 34, 39, 49, 54, 57, 62, 66, 74, 91];   // as in make_minitraxgm_test.py
const PLAY_ICON = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 1l9 5-9 5z"/></svg>';
const STOP_ICON = '<svg viewBox="0 0 12 12" aria-hidden="true"><rect x="2" y="2" width="8" height="8"/></svg>';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const num = (n) => String(n).padStart(3, '0');
const engine = (e) => `<span class="eng" style="--c: var(--e${e})">${ENGINES[e]}</span>`;
const button = (name, data) => `<button type="button" class="playbtn" ${data} aria-label="Play ${esc(name)}">${PLAY_ICON}</button>`;

const player = new Audio();
player.preservesPitch = false;                           // (a drum's tuning is its speed)
let playing = null;

function stop() {
  player.pause();
  if (playing) { playing.classList.remove('on'); playing.innerHTML = PLAY_ICON; }
  playing = null;
}

function play(btn, url, gainDb = 0, semitones = 0) {
  const again = playing === btn;
  stop();
  if (again) return;
  playing = btn;
  btn.classList.add('on');
  btn.innerHTML = STOP_ICON;
  player.src = url;
  player.volume = Math.min(1, 10 ** (gainDb / 20));
  player.defaultPlaybackRate = player.playbackRate = 2 ** (semitones / 12);
  player.play().catch((e) => {
    if (e.name === 'AbortError' || playing !== btn) return;
    stop();
    btn.title = 'This clip could not be played.';
  });
}
player.addEventListener('ended', stop);

function sounds(gm) {
  const count = ENGINES.map((_, e) => gm.sounds.filter((s) => s.par.ENGINE === e).length);
  $('#engines').innerHTML = `Engines: ${ENGINES.flatMap((_, e) => (count[e] ? `${engine(e)} ${count[e]}` : [])).join(' · ')}`;
  $('#instruments').innerHTML = FAMILIES.map((f, k) => `<section><h3>${f}</h3><ul>${gm.sounds.slice(k * 8, k * 8 + 8)
    .map((s) => `<li>${button(s.name, `data-gm="${s.program}"`)}<span class="n">${num(s.program)}</span>${esc(s.name)}${engine(s.par.ENGINE)}</li>`)
    .join('')}</ul></section>`).join('');
  $('#presets').innerHTML = PRESETS.map((n) => `<li>${num(n)} ${esc(gm.sounds[n - 1].name)}</li>`).join('');
}

function drums(kit) {
  const notes = Object.entries(kit.notes).map(([n, m]) => ({ n: +n, ...m }));
  $('#drums').innerHTML = TRACKS.map((t, k) => `<section><h3>${t}</h3><ul>${notes.filter((m) => m.track === k + 1)
    .map((m) => `<li>${button(m.name, `data-drum="${m.n}"`)}<span class="n">${m.n}</span>${esc(m.name)}<span class="smp">${esc(kit.samples[m.sample].name)}${m.pitch ? ` ${m.pitch > 0 ? '+' : '−'}${Math.abs(m.pitch)}` : ''}</span></li>`)
    .join('')}</ul></section>`).join('');
}

$('#demolist').innerHTML = DEMOS.map(([id, name, what]) => `<div class="mtg-demo">${button(name, `data-demo="${id}"`)}<div><b>${name}</b><span>${what}, drums</span></div></div>`).join('');

const get = async (f) => {
  const r = await fetch(`../data/${f}?v=${V}`);
  if (!r.ok) throw new Error(`${f} could not be loaded.`);
  return r.json();
};
try {
  const [gm, kit] = await Promise.all([get('minitraxgm.json'), get('minitraxgm-kit.json')]);
  sounds(gm);
  drums(kit);
  document.addEventListener('click', (e) => {
    const b = e.target.closest('.playbtn');
    if (!b) return;
    if (b.dataset.gm) play(b, `../audio/${num(b.dataset.gm)}.mp3?v=${V}`);
    else if (b.dataset.demo) play(b, `../audio/demo-${b.dataset.demo}.mp3?v=${V}`);
    else if (b.dataset.drum) {
      const m = kit.notes[b.dataset.drum], s = kit.samples[m.sample];
      play(b, `drums/${encodeURIComponent(s.file)}?v=${V}`, s.gain, m.pitch);
    }
  });
} catch (e) {
  $('#engines').textContent = `The sounds could not be listed: ${e.message}`;
}
