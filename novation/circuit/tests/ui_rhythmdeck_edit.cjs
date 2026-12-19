// RhythmDECK 0.6 editing tools in a real browser: undo / redo (buttons and Ctrl+Z), zoom with scroll
// bars, arrow keys and Enter in the drum grid and piano roll, the step inspector (velocity, note,
// gate, probability, sample flip, micro steps, a recorded knob), sample names on hits; screenshots
// light and dark.
// Needs `python3 -m http.server 8765` running in the repo root.
// node tests/ui_rhythmdeck_edit.cjs [out dir]
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const out = process.argv[2] || '/tmp/rhythmdeck-edit';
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
    await p.evaluate(() => localStorage.removeItem('circuitgm-rhythmdeck-zoom'));
    const raw = (t, k) => p.evaluate(([t, k]) => ({ ...rhythmdeck.proj.raw(t, 0).steps[k] }), [t, k]);
    const key = async (k, n = 1) => { for (let i = 0; i < n; i++) await p.keyboard.press(k); };
    const fill = async (f, v) => { const i = p.locator(`.rg-insp [data-f="${f}"]`); await i.fill(String(v)); await i.press('Enter'); };

    // Drum grid: arrow keys and Enter
    await p.click('.rollbtn[data-mode=grid]');
    check(await p.isVisible('.rgrid .rg-tools'), 'toolbar over the grid');
    check(await p.isDisabled('.rg-undo'), 'Undo disabled before any edit');
    await p.locator('.rgrid').hover();
    await key('ArrowRight');   // step 1
    await key('Enter');
    await key('ArrowRight', 4); await key('Enter');      // step 5
    await key('ArrowDown'); await key('Enter');          // track 2 step 5
    check((await raw(0, 0)).mask && (await raw(0, 4)).mask && (await raw(1, 4)).mask, 'arrows and Enter add hits (track 1 steps 1, 5; track 2 step 5)');
    await key('Delete');
    check(!(await raw(1, 4)).mask, 'Delete removes the hit');
    await p.click(".rg-undo");
    check(!!(await raw(1, 4)).mask, 'Undo brings it back');
    await p.locator('.rgrid').hover();
    await key('Control+z');
    check(!(await raw(1, 4)).mask, 'Ctrl+Z undoes the hit on track 2');
    await key('Control+Shift+z');
    check(!!(await raw(1, 4)).mask, 'Ctrl+Shift+Z redoes it');

    // Inspector on track 1 step 5
    await key('ArrowUp');
    check(await p.evaluate(() => document.querySelector('.rg-insp .ri-trk')?.textContent) === 'Track 1', 'inspector follows the track');
    await fill('velocity', 77);
    check((await raw(0, 4)).velocity === 77, 'typing a velocity sets it (77)');
    await p.selectOption('.rg-insp [data-f="gate"]', '9');
    check((await raw(0, 4)).gate === 9, 'gate from the list (1 3/6)');
    await p.selectOption('.rg-insp [data-f="probability"]', '3');
    check((await raw(0, 4)).probability === 3, 'probability from the list (50%)');
    await fill('note', 'D4');
    check((await raw(0, 4)).note === 74, 'typing D4 sets the note');
    await p.locator('.rg-insp [data-f="velocity"]').hover();
    await p.mouse.wheel(0, -100);
    check((await raw(0, 4)).velocity === 78, 'wheel over velocity: up one (78)');
    const act = await p.evaluate(() => rhythmdeck.proj.defaultSample(0));
    await p.selectOption('.rg-insp [data-f="sample"]', String((act + 1) % 128));
    check((await raw(0, 4)).sample === (act + 1) % 128, 'picking another sample flips the step');
    await p.click('.rg-insp .ri-tick[data-m="3"]');
    check((await raw(0, 4)).mask === 9, 'micro step 4 from the inspector (mask 9)');
    await fill('lock:lp', 40);
    check(await p.evaluate(() => rhythmdeck.proj.laneLocks(0, 0, 'lp').some(([pos, v]) => pos === 4 && v === 40)), 'LP knob typed on the step (40)');
    await fill('lock:lp', '');
    check(await p.evaluate(() => !rhythmdeck.proj.laneLocks(0, 0, 'lp').length), 'clearing the field clears it');

    // Zoom
    await p.click('.rg-zin'); await p.click('.rg-zin');
    const sc = await p.evaluate(() => { const s = document.querySelector('.rgrid .roll-scroll'); return [s.scrollWidth, s.clientWidth]; });
    check(sc[0] > sc[1] + 50, `zoom in: a horizontal scroll bar (${sc})`);
    check(await p.locator('.rgrid .dcell .dname').count() > 0, 'zoomed hits show their sample');
    await p.screenshot({ path: path.join(out, `rhythmdeck-0.6-grid-${scheme}.png`) });
    await p.click('.rg-zfit');
    const sc2 = await p.evaluate(() => { const s = document.querySelector('.rgrid .roll-scroll'); return [s.scrollWidth, s.clientWidth]; });
    check(sc2[0] <= sc2[1] + 1, 'Fit: back to the whole pattern');

    // Piano roll on track 1
    await p.click('.rollbtn[data-mode=piano]');
    await p.locator('.rgrid').hover();
    await key('ArrowRight', 3);   // step 8
    const k0 = await p.evaluate(() => document.querySelector('.rg-insp [data-f=step]').value);
    await key('ArrowUp', 2); await key('Enter');
    const s8 = await raw(0, +k0 - 1);
    check(s8.mask && s8.note === 76, `piano roll: the cursor starts on step 5's D4; up two and Enter adds E4 on step ${k0} (${s8.note})`);
    await key('Shift+ArrowUp');
    check((await raw(0, +k0 - 1)).note === 88, 'Shift+↑ raises it an octave');
    await p.click('.rg-zin'); await p.click('.rg-zin');
    check(await p.locator('.rgrid .rnote .rname').count() > 0, 'zoomed notes show their sample');
    const vs = await p.evaluate(() => { const s = document.querySelector('.rgrid .roll-scroll'); return [s.scrollWidth > s.clientWidth, s.scrollHeight > s.clientHeight]; });
    check(vs[0] && vs[1], 'zoomed piano roll scrolls both ways');
    await p.screenshot({ path: path.join(out, `rhythmdeck-0.6-roll-${scheme}.png`) });
    await p.click('.rg-zfit');
    // Micro steps in the lane: click on one that plays hears it (kept), double-click removes it,
    // click on an empty one adds it
    await p.selectOption('.rgrid .lane-sel', 'micro');
    const tick = (k, m) => p.evaluate(([k, m]) => {
      const a = document.querySelector('.rgrid .lane-area').getBoundingClientRect(), sw = a.width / 16;
      return { x: a.left + k * sw + 1 + ((m + 0.5) * (sw - 2)) / 6, y: a.top + a.height / 2 };
    }, [k, m]);
    await p.click('.rg-zfit');
    const m0 = (await raw(0, 4)).mask;
    let pt = await tick(4, 3);
    await p.mouse.click(pt.x, pt.y);
    check((await raw(0, 4)).mask === m0, `micro lane: a click on a playing micro step keeps it (${m0})`);
    check(await p.locator('.rg-insp .ri-tick.cur[data-m="3"]').count() === 1, 'and the inspector marks it');
    await p.waitForTimeout(500);
    pt = await tick(4, 3);
    await p.mouse.dblclick(pt.x, pt.y);
    check((await raw(0, 4)).mask === (m0 & ~8), `double-click removes it (${(await raw(0, 4)).mask})`);
    await p.waitForTimeout(500);
    pt = await tick(4, 5);
    await p.mouse.click(pt.x, pt.y);
    check(((await raw(0, 4)).mask & 32) !== 0, 'a click on an empty micro step adds it');
    check(errors.length === 0, `no page errors (${errors.join('; ')})`);
    await ctx.close();
  }
  await b.close();
  console.log(failed ? `${failed} failed` : 'all passed');
  process.exit(failed ? 1 : 0);
})();
