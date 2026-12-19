// RhythmDECK drum grid (0.3) and piano roll (0.4) in a real browser: open the grid, add hits on two tracks, velocity by
// wheel, micro steps by Shift-click, the step lane (velocity, gate, probability, note, micro steps)
// and a recorded knob, double-click to remove; the piano roll: add, move, lengthen, remove notes;
// screenshots light and dark.
// Needs `python3 -m http.server 8765` running in the repo root.
// node tests/ui_rhythmdeck_grid.cjs [out dir]
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const out = process.argv[2] || '/tmp/rhythmdeck-grid';
fs.mkdirSync(out, { recursive: true });
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };

(async () => {
  const b = await chromium.launch();
  for (const scheme of ['light', 'dark']) {
    const ctx = await b.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2, colorScheme: scheme });
    const p = await ctx.newPage();
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto('http://localhost:8765/novation/circuit/rhythmdeck/');
    await p.waitForFunction(() => window.rhythmdeck?.proj.loaded, null, { timeout: 20000 });
    const raw = (t, k) => p.evaluate(([t, k]) => ({ ...rhythmdeck.proj.raw(t, 0).steps[k] }), [t, k]);
    const cell = (t, k) => `.rgrid .dcell[data-t="${t}"][data-k="${k}"]`;

    await p.click('.rollbtn[data-mode=grid]');
    check(await p.isVisible('.rgrid'), 'Drum grid button opens the grid');
    check(await p.locator('.rgrid .dk').count() === 8, 'eight track rows');

    // Track 1: a four-on-the-floor; track 3: an off-beat hat.
    for (const k of [0, 4, 8, 12]) await p.click(cell(0, k));
    for (const k of [2, 6, 10, 14]) await p.click(cell(2, k));
    const hits = await p.evaluate(() => [0, 4, 8, 12].map((k) => rhythmdeck.proj.stepHas(0, 0, k)).concat([2, 6, 10, 14].map((k) => rhythmdeck.proj.stepHas(2, 0, k))));
    check(hits.every(Boolean), `hits added on tracks 1 and 3 (${hits})`);
    check(await p.evaluate(() => rhythmdeck.panel().track()) === 2, 'clicking a row chooses its track');

    // Wheel over track 1 step 5: velocity down.
    const v0 = (await raw(0, 4)).velocity;
    await p.hover(cell(0, 4));
    await p.mouse.wheel(0, 100);
    check((await raw(0, 4)).velocity === v0 - 8, `wheel lowers velocity (${v0} -> ${(await raw(0, 4)).velocity})`);

    // Shift-click track 1 step 9: micro step 4 on.
    await p.click(cell(0, 8), { modifiers: ['Shift'] });
    await p.click('.micropop .mp-tick[data-m="3"]');
    check((await raw(0, 8)).mask === 9, `micro steps 1 and 4 on step 9 (mask ${(await raw(0, 8)).mask})`);
    await p.keyboard.press('Escape');

    // Step lane on track 3: velocity drawn low across all its hits.
    await p.click('.rgrid .dk[data-t="2"]');
    const lane = await p.locator('.rgrid .lane-area').boundingBox();
    const at = (k, f, n = 16) => [lane.x + (k + 0.5) * (lane.width / n), lane.y + lane.height - 1 - f * (lane.height - 3)];
    await p.selectOption('.rgrid .lane-sel', 'velocity');
    await p.mouse.move(...at(0, 0.3)); await p.mouse.down(); await p.mouse.move(...at(15, 0.3), { steps: 8 }); await p.mouse.up();
    const vels = await p.evaluate(() => [2, 6, 10, 14].map((k) => rhythmdeck.proj.raw(2, 0).steps[k].velocity));
    check(vels.every((v) => Math.abs(v - 38) <= 2), `velocity lane sets hits to about 38 (${vels})`);
    // Gate: step 3 to 4 steps (half height on the square-root scale).
    await p.selectOption('.rgrid .lane-sel', 'gate');
    await p.mouse.click(...at(2, 0.5));
    check((await raw(2, 2)).gate === 24, `gate lane: step 3 lasts 4 steps (${(await raw(2, 2)).gate})`);
    // Probability: step 7 to 50%.
    await p.selectOption('.rgrid .lane-sel', 'probability');
    await p.mouse.click(...at(6, 0.45));
    check((await raw(2, 6)).probability === 3, `probability lane: step 7 at 50% (${(await raw(2, 6)).probability})`);
    // Note: step 11 an octave up.
    await p.selectOption('.rgrid .lane-sel', 'note');
    await p.mouse.click(...at(10, 0.75));
    check((await raw(2, 10)).note - 12 === 72, `note lane: step 11 is C5 (${(await raw(2, 10)).note - 12})`);
    // Micro steps: step 15, sixth 3.
    await p.selectOption('.rgrid .lane-sel', 'micro');
    await p.mouse.click(lane.x + 14 * (lane.width / 16) + (2.5 / 6) * (lane.width / 16), lane.y + lane.height / 2);
    check((await raw(2, 14)).mask === 5, `micro lane: step 15 micro steps 1 and 3 (mask ${(await raw(2, 14)).mask})`);
    // A recorded knob: LP filter drawn on steps 1-8.
    await p.selectOption('.rgrid .lane-sel', 'lp');
    await p.mouse.move(...at(0, 0.9)); await p.mouse.down(); await p.mouse.move(...at(7, 0.2), { steps: 8 }); await p.mouse.up();
    const lp = await p.evaluate(() => rhythmdeck.proj.laneLocks(2, 0, 'lp'));
    check(lp.length === 8 && lp[0][1] > lp[7][1], `LP lane recorded on 8 steps (${lp.map((x) => x[1])})`);
    await p.mouse.dblclick(...at(7, 0.5));
    check((await p.evaluate(() => rhythmdeck.proj.laneLocks(2, 0, 'lp'))).length === 7, `double-click clears a recorded step (${JSON.stringify(await p.evaluate(() => rhythmdeck.proj.laneLocks(2, 0, 'lp')))})`);

    // Double-click removes a hit; the pads show the same data.
    await p.dblclick(cell(2, 14));
    check(!(await p.evaluate(() => rhythmdeck.proj.stepHas(2, 0, 14))), 'double-click removes a hit');

    await p.selectOption('.rgrid .lane-sel', 'velocity');
    await p.click(cell(0, 4));
    await p.keyboard.press('Space');
    await p.waitForTimeout(900);
    await p.screenshot({ path: path.join(out, `rhythmdeck-0.4-grid-${scheme}.png`) });
    await p.keyboard.press('Space');

    // Piano roll of track 2: a bass line.
    await p.click('.cbtn.trk[data-track="1"]');
    await p.click('.rollbtn[data-mode=piano]');
    check(await p.isVisible('.rgrid[data-kind=piano]'), 'Piano roll button opens the roll');
    const rollAt = async (k, note) => {
      const a = await p.locator('.rgrid .roll-area').boundingBox();
      const sc = await p.evaluate(() => document.querySelector('.rgrid .roll-scroll').scrollTop);
      const sb = await p.locator('.rgrid .roll-scroll').boundingBox();
      const y = a.y + (108 - note + 0.5) * 13;
      if (y < sb.y + 5 || y > sb.y + sb.height - 5) { await p.evaluate((t) => { document.querySelector('.rgrid .roll-scroll').scrollTop = t; }, (108 - note) * 13 - 100); return rollAt(k, note); }
      return [a.x + (k + 0.5) * (a.width / 16), y];
    };
    const line = [[0, 48], [3, 48], [6, 55], [8, 53], [12, 51]];
    for (const [k, note] of line) await p.mouse.click(...(await rollAt(k, note)));
    const notes = await p.evaluate(() => [0, 3, 6, 8, 12].map((k) => rhythmdeck.proj.stepNote(1, 0, k)));
    check(notes.join() === '48,48,55,53,51', `notes added on track 2 (${notes})`);
    // Drag step 13's note to step 15, a tone up.
    let [x, y] = await rollAt(12, 51);
    await p.mouse.move(x - 10, y); await p.mouse.down();
    const sw = (await p.locator('.rgrid .roll-area').boundingBox()).width / 16;
    await p.mouse.move(x - 10 + 2 * sw, y - 2 * 13, { steps: 6 }); await p.mouse.up();
    const moved = await p.evaluate(() => [rhythmdeck.proj.stepNote(1, 0, 12), rhythmdeck.proj.stepNote(1, 0, 14)]);
    check(moved[0] == null && moved[1] === 53, `note moved to step 15, F3 (${moved})`);
    // Lengthen step 1's note to 2 steps by its right edge.
    [x, y] = await rollAt(0, 48);
    await p.mouse.move(x + sw / 2 - 3, y); await p.mouse.down(); await p.mouse.move(x + sw * 1.5 - 3, y, { steps: 5 }); await p.mouse.up();
    check((await raw(1, 0)).gate === 12, `gate of step 1 is 2 steps (${(await raw(1, 0)).gate})`);
    // Double-click removes step 4's note.
    [x, y] = await rollAt(3, 48);
    await p.mouse.dblclick(x - 10, y);
    check(!(await p.evaluate(() => rhythmdeck.proj.stepHas(1, 0, 3))), 'double-click removes a note');
    await p.keyboard.press('Space');
    await p.waitForTimeout(900);
    await p.screenshot({ path: path.join(out, `rhythmdeck-0.4-roll-${scheme}.png`) });
    await p.keyboard.press('Space');
    await p.click('.rollbtn[data-mode=piano]');
    check(await p.isVisible('.pads') && !(await p.isVisible('.rgrid')), 'Pads goes back');
    // Patterns view: double-click track 1's pattern 2 to edit it in the grid (the roll was used last).
    await p.click('.cbtn.view[data-view=patterns]');
    await p.dblclick('.pad[data-ptrack="0"][data-pattern="1"]');
    check(await p.isVisible('.rgrid[data-kind=piano]'), 'double-click on a pattern opens the roll used last');
    const ar = await p.locator('.rgrid .roll-area').boundingBox();
    await p.evaluate(() => { document.querySelector('.rgrid .roll-scroll').scrollTop = (108 - 60) * 13 - 100; });
    const ar2 = await p.locator('.rgrid .roll-area').boundingBox();
    await p.mouse.click(ar2.x + 2.5 * (ar2.width / 16), ar2.y + (108 - 60 + 0.5) * 13);
    const p2 = await p.evaluate(() => [rhythmdeck.proj.stepNote(0, 1, 2), rhythmdeck.proj.stepHas(0, 0, 2)]);
    check(p2[0] === 60 && !p2[1], `note went into pattern 2, not pattern 1 (${p2})`);
    check((await p.textContent('.panel-lcd')).includes('pattern 2 (chosen in Patterns)'), 'LCD names the chosen pattern');
    await p.click('.rollbtn[data-mode=grid]');
    check(await p.isVisible('.rgrid[data-kind=drum]') && (await p.textContent('.rgrid .dk[data-t="0"]')).includes('P2'), 'drum grid keeps the chosen pattern on track 1');
    check((await p.textContent('.rgrid .lane-title')).startsWith('Track 1 · Pattern 2'), `lane title names the pattern (${await p.textContent('.rgrid .lane-title')})`);
    await p.keyboard.press('Space');
    await p.waitForTimeout(700);
    const lt = await p.textContent('.rgrid .lane-title');
    check(/▶|playing/.test(lt), `while playing, the lane title shows it (${lt})`);
    await p.screenshot({ path: path.join(out, `rhythmdeck-0.5-pattern2-${scheme}.png`) });
    await p.keyboard.press('Space');
    await p.click('.rollbtn[data-mode=grid]');
    check(await p.isVisible('.pads'), 'Pads goes back');
    check(!errors.length, `no page errors (${errors.join('; ')})`);
    await ctx.close();
  }
  await b.close();
  console.log(failed ? `${failed} failed` : 'all passed');
  process.exit(failed ? 1 : 0);
})();
