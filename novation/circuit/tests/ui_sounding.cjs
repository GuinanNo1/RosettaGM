// While a project plays: the pads and on-screen keys of the chosen track's notes light up, and the
// step pads turn to 17-32 with the play head (TracksDECK 0.38, RhythmDECK 0.7.7).
// Needs `python3 -m http.server 8765` running in the repo root.
// node tests/ui_sounding.cjs <tracks pack with projects> [out dir]      SCHEME=dark for dark screenshots, DECK=tracksdeck for one
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const [, , packFile, out = '/tmp/deck-sounding'] = process.argv;
if (!packFile) { console.error('usage: node tests/ui_sounding.cjs <tracks pack with projects> [out dir]'); process.exit(2); }
fs.mkdirSync(out, { recursive: true });
const scheme = process.env.SCHEME || 'light';
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };

(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  for (const deck of process.env.DECK ? [process.env.DECK] : ['tracksdeck', 'rhythmdeck']) {
    const p = await (await b.newContext({ viewport: { width: 1400, height: 1200 }, deviceScaleFactor: 2, colorScheme: scheme })).newPage();
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(`http://localhost:8765/novation/circuit/${deck}/`);
    if (deck === 'tracksdeck') {
      await p.waitForFunction(() => window.tracksdeck?.S.pack);
      await p.setInputFiles('#file-pack', packFile);
      await p.waitForFunction(() => !/^TracksGM_v/.test(window.tracksdeck.S.pack.fileName));
      await p.click('#face [data-face=tracks]');
      await p.click('.view[data-view=projects]');
      await p.click('.pad.project.filled');
    }
    await p.waitForFunction((d) => window[d].proj.loaded, deck);
    // The chosen track gets a 32-step pattern: C3 on step 1, E4 on step 5, C4 on step 21.
    const setUp = (t) => p.evaluate(([d, t]) => {
      const { proj } = window[d], pat = proj.sel[t].start;
      const has = (k) => (d === 'tracksdeck' ? proj.stepNotes(t, pat, k).map((n) => n.note) : proj.stepHas(t, pat, k) ? [proj.stepNote(t, pat, k)] : []);
      proj.extendPattern(t, pat);
      for (let k = 0; k < 32; k++) for (const n of has(k)) proj.toggleNote(t, pat, k, n, 100);
      for (const [k, n] of [[0, 48], [4, 64], [20, 60], [24, 48]]) proj.toggleNote(t, pat, k, n, 100);
      proj.setTempo(100);
      proj.setTempo(100 * proj.placeAt(0).tracks[t].stepSec / 0.15);   // 0.15 s a step at any sync rate
    }, [deck, t]);
    await setUp(0);
    await p.click('.trk[data-track="0"]');
    await p.click('.view[data-view=note]');
    // Watch every frame of one pass.
    const watch = (secs) => p.evaluate(([d, s]) => new Promise((done) => {
      const seen = {}; const t0 = performance.now();
      const f = () => {
        const pos = window[d].panel().state.pos;
        const cur = pos?.tracks[window[d].panel().state.track];
        if (cur) {
          const o = (seen[cur.step] ??= { pads: [], keys: [], first: [], play: [], arrows: [], rings: [] });
          const add = (l, v) => { if (!l.includes(v)) l.push(v); };
          for (const e of document.querySelectorAll('.pad.sound')) add(o.pads, +(e.dataset.note ?? e.dataset.dsample));
          for (const e of document.querySelectorAll('#keys .sound')) add(o.keys, +e.dataset.note);
          for (const e of document.querySelectorAll('.arrow.sound')) add(o.arrows, e.textContent);
          for (const e of document.querySelectorAll('.pad.soundoct')) add(o.rings, +e.dataset.note);
          add(o.first, +document.querySelector('.pad.step').dataset.step);
          for (const e of document.querySelectorAll('.pad.step.play')) add(o.play, +e.dataset.step);
        }
        if (performance.now() - t0 < s * 1000) requestAnimationFrame(f); else done(seen);
      };
      f();
    }), [deck, secs]);
    const play = () => p.evaluate((d) => window[d].proj.play(), deck);
    const stop = () => p.evaluate((d) => window[d].proj.stop(), deck);
    const pass = 32 * 0.15 + 0.3;
    await play();
    let s = await watch(pass);
    check(s[0]?.pads.includes(48) && s[0]?.keys.includes(48), `${deck}: step 1 lights C3 on the pads and keyboard (${JSON.stringify(s[0])})`);
    check(s[4]?.pads.length === 0 && s[4]?.rings.includes(52) && s[4]?.keys.includes(64) && s[4]?.arrows.includes('▲'), `${deck}: step 5's E4 is above the pads: ▲, the keyboard and a ring on E3 (${JSON.stringify(s[4])})`);
    check(s[10] && !s[10].pads.length && !s[10].keys.length, `${deck}: nothing lit on an empty step`);
    check(s[24]?.first.includes(16) && s[24]?.play.includes(24), `${deck}: steps 17-32 shown, play head on step 25 (${JSON.stringify(s[24])})`);
    check(s[20]?.keys.includes(60), `${deck}: step 21 lights C4 on the keyboard`);
    // The octave: play from C6 moves the keys to the pattern; an octave chosen by hand stays; ring for the others.
    const octave = () => p.evaluate((d) => window[d].S.octave, deck);
    await stop();
    for (let i = 0; i < 3; i++) await p.click('#oct-up');
    check((await octave()) === 6, `${deck}: octave set to C6 by hand`);
    await play();
    s = await watch(0.3);
    check((await octave()) === 3 && s[0]?.pads.includes(48), `${deck}: play moves the keys to C3, where most notes are (C${await octave()})`);
    await p.click('#oct-down');
    s = await watch(1.2);
    check((await octave()) === 2, `${deck}: an octave chosen while playing stays`);
    await stop(); await play();
    await p.waitForTimeout(200);
    check((await octave()) === 3, `${deck}: play again finds the notes again`);
    // Turned by hand (from the start again, so the first scene's pattern plays): stays; turned back: follows again.
    await stop(); await play();
    await p.click('.steppage');
    s = await watch(0.8);
    check(Object.values(s).every((x) => x.first.at(-1) === 16), `${deck}: 1-16/17-32 pressed while playing stays on 17-32`);
    await p.click('.steppage');
    s = await watch(3.6);
    check(s[20]?.first.includes(16) && s[12]?.first.includes(0), `${deck}: pressed back, it follows again`);
    // Muted: dark.
    await stop(); await play();
    await p.evaluate((d) => window[d].proj.player.setMute(0, true), deck);
    await p.waitForTimeout(60);   // the next frame puts out what was lit
    s = await watch(1);
    check(Object.values(s).every((x) => !x.pads.length && !x.keys.length), `${deck}: a muted track lights nothing`);
    await p.evaluate((d) => window[d].proj.player.setMute(0, false), deck);
    // Screenshot on step 1 with its key lit.
    await stop(); await play();
    await p.waitForFunction((d) => window[d].panel().state.pos?.tracks[0]?.step === 0 && document.querySelector('.pad.sound'), deck, { polling: 'raf', timeout: 8000 });
    await p.evaluate((d) => window[d].proj.player.ctx.suspend(), deck);
    await p.screenshot({ path: path.join(out, `${deck}-sounding-${scheme}.png`) });
    await p.evaluate((d) => window[d].proj.player.ctx.resume(), deck);
    await stop();
    check(await p.locator('.sound').count() === 0, `${deck}: stop puts them all out`);
    // A sample track: the sample pad.
    const dt = deck === 'tracksdeck' ? 4 : 0;
    await p.click(`.trk[data-track="${dt}"]`);
    if (deck === 'rhythmdeck') await p.click('.view[data-view=sample]');
    const slot = await p.evaluate(([d, t]) => {
      const { proj } = window[d], pat = proj.sel[t].start;
      if (!proj.stepHas(t, pat, 8)) proj.toggleHit(t, pat, 8, proj.defaultSample?.(t) ?? window[d].panel().state.drum[t - 4], 100);
      return proj.stepSample(t, pat, 8);
    }, [deck, dt]);
    await play();
    s = await watch(2.5);
    check(s[8]?.pads.includes(slot), `${deck}: a sample's pad lights when it plays (sample ${slot + 1})`);
    await stop();
    check(!errors.length, `${deck}: no page errors ${errors.join(' | ')}`);
    await p.close();
  }
  await b.close();
  console.log(failed ? `${failed} failed` : 'all passed');
  process.exit(failed ? 1 : 0);
})();
