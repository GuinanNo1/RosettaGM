// RhythmDECK 0.10 in a real browser: the waveform editor. Open a sample, select by dragging, move a
// handle, zoom, preview and loop, crop, delete, fade, normalise, trim, crop to a new slot, undo and
// redo, other samples from the list and the track buttons, playing on while editing, reload.
// Needs `python3 -m http.server 8765` running in the repo root.
// node tests/ui_rhythmdeck_wave.cjs <pack.circuitrhythmpack with a project> [out dir] [light|dark]
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const pack = process.argv[2], out = process.argv[3] || '/tmp/rhythmdeck-wave', scheme = process.argv[4] || 'dark';
if (!pack) { console.log('usage: node tests/ui_rhythmdeck_wave.cjs <pack> [out dir] [light|dark]'); process.exit(2); }
fs.mkdirSync(out, { recursive: true });
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2, colorScheme: scheme });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  const ready = () => p.waitForFunction(() => window.rhythmdeck?.proj.loaded, null, { timeout: 20000 });
  await p.goto('http://localhost:8765/novation/circuit/rhythmdeck/');
  await ready();
  await p.setInputFiles('#file-pack', pack);
  await p.waitForFunction((n) => rhythmdeck.S.pack.fileName === n && rhythmdeck.proj.loaded, path.basename(pack), { timeout: 20000 });
  const settle = () => p.waitForTimeout(250);
  // The longest sample a track plays by default.
  const { t, slot } = await p.evaluate(() => { const { proj, S } = rhythmdeck, k = S.pack.bank; return proj.proj.defaultSamples.map((s, i) => ({ t: i, slot: s, sec: k.seconds(s) })).sort((x, y) => y.sec - x.sec)[0]; });
  const wv = () => p.evaluate(() => { const w = rhythmdeck.panel().wave; return { slot: w.slot, n: w.length, sel: w.sel, view: w.view, playing: w.playing }; });
  const sec = (i) => p.evaluate((n) => rhythmdeck.S.pack.bank.seconds(n), i);
  const loaded = (n) => p.waitForFunction((s) => rhythmdeck.panel().wave.slot === s, n, { timeout: 5000 });

  await p.click(`.trk[data-track="${t}"]`);
  await p.click('.rollbtn[data-mode=wave]');
  await loaded(slot);
  const len = (await wv()).n;
  const sum0 = () => p.evaluate((i) => { let a = 1, c = 0; for (const v of rhythmdeck.S.pack.bank.get(i).bytes) { a = (a + v) % 65521; c = (c + a) % 65521; } return `${a}:${c}`; }, slot);
  const first = await sum0();
  check(await p.isVisible('.wv-main') && await p.isHidden('.pads'), `Waveform shows track ${t + 1}'s sample instead of the pads`);
  check(await p.isDisabled('.wv-crop'), 'Crop waits for a selection');
  const box = await p.locator('.wv-main').boundingBox();
  const y = box.y + box.height / 2, at = (f) => box.x + box.width * f;
  const dragTo = async (from, to) => { await p.mouse.move(at(from), y); await p.mouse.down(); await p.mouse.move(at((from + to) / 2), y); await p.mouse.move(at(to), y); await p.mouse.up(); };
  await dragTo(0.2, 0.6);
  let w = await wv();
  check(w.sel && Math.abs(w.sel[0] / len - 0.2) < 0.02 && Math.abs(w.sel[1] / len - 0.6) < 0.02, `dragging selects (${w.sel})`);
  await dragTo(w.sel[1] / len, 0.8);
  let w2 = await wv();
  check(w2.sel[0] === w.sel[0] && Math.abs(w2.sel[1] / len - 0.8) < 0.02, 'dragging a handle moves that end only');
  await p.keyboard.press('ArrowLeft');
  check((await wv()).sel[1] < w2.sel[1], 'the arrow keys nudge it');
  await p.mouse.move(at(0.5), y);
  await p.mouse.wheel(0, -240);
  await settle();
  w = await wv();
  check(w.view[1] - w.view[0] < len * 0.75 && w.view[0] > 0, 'the wheel zooms in where the mouse is');
  await p.click('.wv-fit');
  await settle();
  await p.screenshot({ path: path.join(out, `wave-${scheme}.png`) });

  check(await p.isDisabled('.wv-orig') && !/kept in this browser/.test(await p.textContent('.panel-hint')), 'nothing to go back to before an edit');

  // Preview.
  await p.click('.wv-loop');
  await p.keyboard.press('Enter');
  await p.waitForTimeout(600);
  check((await wv()).playing && await p.textContent('.wv-play') === '■ Stop', 'Enter plays the selection in a loop');
  await dragTo((await wv()).sel[0] / len, 0.3);
  check((await wv()).playing, 'moving a handle keeps it looping');
  await p.keyboard.press('Enter');
  check(!(await wv()).playing, 'Enter stops it');

  // Crop, with the project playing and Start / Length set.
  await p.evaluate((n) => { const { proj } = rhythmdeck; proj.mark(); proj.setMacro(n, 1, 50); proj.setMacro(n, 2, 40); }, t);
  await settle();
  await p.screenshot({ path: path.join(out, `wave-region-${scheme}.png`) });
  const s1 = (await wv()).sel;
  await p.evaluate(() => rhythmdeck.proj.play());
  await p.click('.wv-crop');
  await settle();
  w = await wv();
  check(w.n === s1[1] - s1[0] && w.sel === null && Math.abs(await sec(slot) - w.n / 48000) < 1e-4, 'Crop keeps the selection');
  const macros = () => p.evaluate((n) => { const { proj } = rhythmdeck; return [proj.macro(n, 1), proj.macro(n, 2), proj.player.tracks[n].macros[1]]; }, t);
  const mixed = await p.evaluate((n) => { const { proj } = rhythmdeck; return proj.proj.patterns[n].some((x) => x.steps.some((s) => s.mask && s.sample !== 255 && s.sample !== proj.defaultSample(n))); }, t);
  const m = await macros();
  if (mixed) check(m[0] === 50 && m[1] === 40 && /left alone/.test(await p.textContent('#toast')), 'a track with other samples keeps its Start and Length, and says so');
  else check(Math.abs((s1[0] + (m[0] / 127) * w.n) / len - 50 / 127) < 0.006 && m[2] === m[0], `Start still begins at the same sound (50 -> ${m[0]}), in the player too`);
  check(await p.evaluate(() => rhythmdeck.proj.playing), 'the project plays on');
  await p.evaluate(() => rhythmdeck.proj.stop());
  await p.keyboard.press('Control+z');
  await settle();
  check((await wv()).n === len && (await macros())[0] === 50, 'Ctrl+Z brings back the sample, Start and Length');
  await p.keyboard.press('Control+Shift+z');
  await settle();
  check((await wv()).n === w.n, 'Ctrl+Shift+Z crops it again');
  await p.click('.wv-undo');
  await settle();

  // The other edits.
  await dragTo(0.3, 0.5);
  const s2 = (await wv()).sel;
  await p.keyboard.press('Delete');
  await settle();
  check((await wv()).n === len - (s2[1] - s2[0]), 'Delete takes the selection out');
  await p.click('.wv-undo');
  await settle();
  const peak = () => p.evaluate((i) => { const x = rhythmdeck.S.pack.bank.get(i).bytes, v = new DataView(x.buffer, x.byteOffset); let m = 0; for (let o = 44; o + 1 < x.length; o += 2) m = Math.max(m, Math.abs(v.getInt16(o, true))); return m; }, slot);
  await p.click('.wv-down');
  await settle();
  const p1 = await peak();
  await p.click('.wv-norm');
  await settle();
  check(await peak() >= 32430 && p1 < 32430, 'Normalise after −1 dB');
  await dragTo(0.1, 0.3);
  const s3 = (await wv()).sel;
  await p.click('.wv-fadein');
  await settle();
  check((await wv()).sel?.join() === s3.join(), 'a fade keeps the selection');

  // Crop to a new slot: this one stays.
  const free = await p.evaluate((s) => rhythmdeck.S.pack.bank.nextEmpty(s + 1), slot);
  if (free != null) {
    await p.click('.wv-new');
    await settle();
    check(Math.abs(await sec(free) - (s3[1] - s3[0]) / 48000) < 1e-4 && (await wv()).n === len && (await wv()).slot === slot, `the selection went to empty slot ${free + 1}`);
  } else console.log('     no empty slot: crop to a new slot not tested');

  // Other samples: from the list, and by track.
  await p.selectOption('#list-kind', 'samples');
  const others = await p.evaluate((s) => { const k = rhythmdeck.S.pack.bank; return Array.from({ length: 128 }, (_, i) => i).filter((i) => i !== s && k.has(i)); }, slot);
  await p.click(`li[data-sample="${others[0]}"]`);
  await loaded(others[0]);
  check(true, 'a click in the Samples list shows that sample');
  await p.click('.rollbtn[data-mode=wave]');
  check(await p.isVisible('.pads'), 'Pads goes back');
  await p.dblclick(`li[data-sample="${others[1]}"]`);
  await loaded(others[1]);
  check(await p.isVisible('.wv-main'), 'a double-click opens the editor');
  await settle();
  await p.screenshot({ path: path.join(out, `wave-list-${scheme}.png`) });
  await p.click(`.trk[data-track="${t}"]`);
  await loaded(slot);
  check(true, 'a track button shows its sample');

  const kept = await sec(slot), name = await peak();
  await p.reload();
  await ready();
  check(await sec(slot) === kept && await peak() === name, 'a reload keeps the edits');
  // Back to original, after the reload.
  await p.click(`.trk[data-track="${t}"]`);
  await p.click('.rollbtn[data-mode=wave]');
  await loaded(slot);
  await settle();
  check(/Edits are kept in this browser/.test(await p.textContent('.panel-hint')), 'a line says where the edits are kept');
  await dragTo(0.2, 0.5);
  await p.click('.wv-crop');
  await settle();
  await p.waitForFunction(() => !document.querySelector('.panel-hint').classList.contains('msg'), null, { timeout: 9000 });
  await p.screenshot({ path: path.join(out, `wave-kept-${scheme}.png`) });
  const start = await sum0();
  await p.click('.wv-orig');
  await settle();
  check((await wv()).n === len && start !== first && await sum0() === first && await p.isDisabled('.wv-orig'), 'Back to original gives the sample of the opened pack');
  await p.click('#pack-save');
  await Promise.all([p.waitForEvent('download'), p.click('#dlg-ok')]);
  await p.waitForFunction(() => /^Downloaded/.test(document.querySelector('.panel-hint').textContent), null, { timeout: 9000 });
  check(true, 'after Download pack the line says so');
  check(!errors.length, `no page errors${errors.length ? `: ${errors.join(' | ')}` : ''}`);
  await b.close();
  console.log(failed ? `${failed} failed` : 'all passed');
  process.exit(failed ? 1 : 0);
})();
