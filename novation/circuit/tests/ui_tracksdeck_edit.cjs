// TracksDECK 0.36 editing tools (ported from RhythmDECK 0.6-0.7.5): undo / redo, zoom, the step
// inspector, arrow keys, Ian's click rule (click empty adds, click filled plays and chooses,
// double-click removes, Shift-click micro steps) in the drum grid, piano roll and Tracker, and the
// drum Note view's steps. Needs the RosettaGM root served on 8765.
// node novation/circuit/tests/ui_tracksdeck_edit.cjs <pack with projects> [out dir]
// SCHEME=dark for dark-mode screenshots.
const { chromium } = require('playwright');
const fs = require('fs');

(async () => {
  const packFile = process.argv[2];
  const out = process.argv[3] ?? 'novation/circuit/tests/out';
  if (!packFile) { console.error('usage: node tests/ui_tracksdeck_edit.cjs <pack with projects> [out dir]'); process.exit(2); }
  fs.mkdirSync(out, { recursive: true });
  const scheme = process.env.SCHEME || 'light';
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const fails = [];
  const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) fails.push(what); };
  const errors = [];
  const p = await (await browser.newContext({ viewport: { width: 1400, height: 1400 }, deviceScaleFactor: 2, colorScheme: scheme })).newPage();
  p.on('console', (m) => { if (m.type() === 'error' && !/ERR_|fonts\.|Failed to load resource/.test(m.text())) errors.push(m.text()); });
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto('http://localhost:8765/novation/circuit/tracksdeck/');
  await p.evaluate(() => { indexedDB.deleteDatabase('circuitgm-tracksdeck'); localStorage.removeItem('circuitgm-tracksdeck-zoom'); });
  await p.goto('http://localhost:8765/novation/circuit/tracksdeck/');
  await p.waitForFunction(() => window.tracksdeck?.S.pack);
  await p.setInputFiles('#file-pack', packFile);
  await p.waitForFunction(() => !/^TracksGM_v/.test(window.tracksdeck.S.pack.fileName));
  await p.click('#face [data-face=tracks]');
  await p.click('.view[data-view=projects]');
  await p.click('.pad.project.filled');
  await p.waitForFunction(() => window.tracksdeck.proj.loaded);
  await p.waitForTimeout(4500);   // the "loaded" message fades before the screenshots
  const pw = (fn, ...a) => p.evaluate(fn, ...a);
  const st = () => pw(() => ({ view: window.tracksdeck.panel().state.view, sel: window.tracksdeck.panel().state.sel, track: window.tracksdeck.panel().state.track }));
  const pat = (t) => pw((tt) => window.tracksdeck.proj.sel[tt].start, t);
  const hasHit = (t, x, k) => pw(([tt, xx, kk]) => window.tracksdeck.proj.stepHas(tt, xx, kk), [t, x, k]);

  // ---- drum grid: click rule, undo, inspector, keys
  await p.click('.trk[data-track="4"]');
  await p.click('.view[data-view=note]');
  await p.click('.rollbtn:not(.trackerbtn)');
  check((await st()).view === 'roll' && await p.isVisible('.tgrid .rg-tools'), 'Drum grid opens with the toolbar');
  const d1 = await pat(4);
  let k = 0;
  while (k < 16 && await hasHit(4, d1, k)) k++;
  const cell = `.dcell[data-t="4"][data-k="${k}"]`;
  await p.click(cell);
  check(await hasHit(4, d1, k), `click on empty step ${k + 1} adds a hit`);
  check((await st()).sel === k && await p.isVisible('.tgrid .rg-insp [data-f="velocity"]'), 'the hit is chosen and the inspector shows its velocity');
  await p.click(cell);
  check(await hasHit(4, d1, k), 'a single click on the hit keeps it (plays and chooses)');
  await p.waitForTimeout(450);
  await p.click(cell); await p.click(cell);
  check(!(await hasHit(4, d1, k)), 'a double-click removes it');
  await p.click('.tgrid .rg-undo');
  check(await hasHit(4, d1, k), 'Undo brings the hit back');
  await p.click('.tgrid .rg-redo');
  check(!(await hasHit(4, d1, k)), 'Redo removes it again');
  await p.keyboard.press('Control+z');
  check(await hasHit(4, d1, k), 'Ctrl+Z undoes on the TRACKS face');
  await p.fill('.tgrid .rg-insp [data-f="velocity"]', '33');
  await p.press('.tgrid .rg-insp [data-f="velocity"]', 'Enter');
  check(await pw(([x, kk]) => window.tracksdeck.proj.raw(4, x).steps[kk].velocity, [d1, k]) === 33, 'typing a velocity in the inspector sets it');
  await p.locator('body').click({ position: { x: 5, y: 5 } });
  await p.keyboard.press('ArrowRight');
  check((await st()).sel === (k + 1) % 16, '→ moves to the next step');
  await p.keyboard.press('ArrowDown');
  check((await st()).track === 5, '↓ chooses Drum 2');
  await p.click('.tgrid .rg-zin');
  const zoomed = await p.$eval('.tgrid .roll-scroll', (x) => x.scrollWidth > x.clientWidth + 10);
  check(zoomed, 'Zoom + gives a scroll bar');
  await p.click('.tgrid .rg-zfit');
  await p.click('.trk[data-track="4"]');
  await p.click(cell);
  await p.locator('#tracks').screenshot({ path: `${out}/tracksdeck-0.36-grid-${scheme}.png` });

  // ---- tracker
  await p.click('.trackerbtn');
  check(await p.isVisible('.tgrid .rtrk') && (await p.$$('.tgrid .rt-row')).length >= 17, 'Tracker shows one row per step');
  let e = 0;
  while (e < 16 && await hasHit(4, d1, e)) e++;
  const row = `.tgrid .rt-row[data-k="${e}"]`;
  await p.click(row);
  check(await hasHit(4, d1, e), 'Tracker: click on an empty row adds a hit');
  await p.waitForTimeout(450);
  await p.click(row); await p.click(row);
  check(!(await hasHit(4, d1, e)), 'Tracker: double-click clears the step');
  await p.click('.tgrid .rg-undo');
  await p.click(`.tgrid .rt-mc[data-t="0"][data-k="0"]`);
  check((await st()).track === 0, 'Tracker: the mini grid chooses Synth 1');
  const s1 = await pat(0);
  let sk = 0;
  while (sk < 16 && !(await hasHit(0, s1, sk))) sk++;
  if (sk < 16) {
    await p.click(`.tgrid .rt-row[data-k="${sk}"]`);
    check(await p.isVisible('.tgrid .rg-insp .ri-chip'), 'Tracker: a synth step shows its notes in the inspector');
  }
  await p.locator('body').click({ position: { x: 5, y: 5 } });
  await p.keyboard.press('ArrowDown');
  check((await st()).sel === (sk + 1) % 16, 'Tracker: ↓ moves to the next step');
  await p.keyboard.press('ArrowRight');
  check((await st()).track === 1, 'Tracker: → chooses Synth 2');
  await p.click('.trk[data-track="0"]');
  if (sk < 16) await p.click(`.tgrid .rt-row[data-k="${sk}"]`);
  await p.waitForTimeout(300);
  await p.locator('#tracks').screenshot({ path: `${out}/tracksdeck-0.36-tracker-${scheme}.png` });

  // ---- piano roll
  await p.click('.rollbtn:not(.trackerbtn)');
  check(await p.isVisible('.tgrid .roll-keys .rk'), 'Piano roll opens from the Tracker');
  const n0 = await pw((x) => { let n = 0; for (let kk = 0; kk < 32; kk++) n += window.tracksdeck.proj.stepNotes(0, x, kk).length; return n; }, s1);
  // A note whose left end isn't covered by another note.
  const spot = await pw(() => { for (const d of document.querySelectorAll('.tgrid .rnote')) { const r = d.getBoundingClientRect(), x = r.left + 3, y = r.top + 4; if (r.top > 0 && r.bottom < innerHeight && document.elementFromPoint(x, y) === d) return { x, y }; } return null; });
  if (spot) {
    await p.mouse.click(spot.x, spot.y);
    check(await p.isVisible('.tgrid .rnote.chosen'), 'click on a note chooses it (outlined)');
    await p.waitForTimeout(450);
    await p.mouse.click(spot.x, spot.y); await p.mouse.click(spot.x, spot.y);
    const n1 = await pw((x) => { let n = 0; for (let kk = 0; kk < 32; kk++) n += window.tracksdeck.proj.stepNotes(0, x, kk).length; return n; }, s1);
    check(n1 === n0 - 1, 'double-click on a note removes it');
    await p.keyboard.press('Control+z');
    const n2 = await pw((x) => { let n = 0; for (let kk = 0; kk < 32; kk++) n += window.tracksdeck.proj.stepNotes(0, x, kk).length; return n; }, s1);
    check(n2 === n0, 'Ctrl+Z puts it back');
    await p.mouse.click(spot.x, spot.y);
  }
  await p.waitForTimeout(300);
  await p.locator('#tracks').screenshot({ path: `${out}/tracksdeck-0.36-roll-${scheme}.png` });

  // ---- drum Note view: click rule on the step pads, ring, ←→
  await p.click('.rollbtn:not(.trackerbtn)');   // back to the pads
  await p.click('.trk[data-track="4"]');
  if ((await st()).view !== 'note') await p.click('.view[data-view=note]');
  let pk = 0;
  while (pk < 16 && await hasHit(4, d1, pk)) pk++;
  const padSel = `.pad.step[data-step="${pk}"]`;
  await p.click(padSel);
  check(await hasHit(4, d1, pk), 'drum Note view: a tap on an empty step adds a hit');
  await p.waitForTimeout(450);
  await p.click(padSel);
  check(await hasHit(4, d1, pk) && (await st()).sel === pk, 'a tap on a hit keeps it and chooses it');
  check(await p.isVisible('.padinsp .rg-insp') && await p.$eval(padSel, (x) => x.classList.contains('cursel')), 'the step box shows under the LCD and the pad has a ring');
  await p.click(padSel);
  check(!(await hasHit(4, d1, pk)), 'a second tap soon after removes it');
  await p.click('.pad-tools .rg-undo');
  check(await hasHit(4, d1, pk), 'Undo under the pads brings it back');
  await p.locator('body').click({ position: { x: 5, y: 5 } });
  await p.keyboard.press('ArrowRight');
  check((await st()).sel === (pk + 1) % 16, '→ moves the chosen step in Note view');
  await p.locator('#tracks').screenshot({ path: `${out}/tracksdeck-0.36-pads-${scheme}.png` });

  check(!errors.length, `no page errors${errors.length ? `: ${errors.join(' | ')}` : ''}`);
  await browser.close();
  console.log(fails.length ? `${fails.length} failed` : 'all passed');
  process.exit(fails.length ? 1 : 0);
})();
