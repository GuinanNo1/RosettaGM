// The i button (help text behind a button, TracksDECK 0.37 / RhythmDECK 0.7.6) on both DECKs: hover
// shows it, a click keeps it open, click / click elsewhere / Esc close it, the text follows the view,
// prompts still show on the page; screenshots light and dark. Needs the RosettaGM root on port 8765.
// node novation/circuit/tests/ui_infotip.cjs <TracksDECK pack with projects> [out dir]
const { chromium } = require('playwright');
const fs = require('fs');

const packFile = process.argv[2];
const out = process.argv[3] || '/tmp/infotip';
fs.mkdirSync(out, { recursive: true });
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };

(async () => {
  const b = await chromium.launch();
  const run = async (deck, scheme) => {
    const p = await (await b.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2, colorScheme: scheme })).newPage();
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(`http://localhost:8765/novation/circuit/${deck}/`);
    const tracks = deck === 'tracksdeck';
    if (tracks) {
      await p.waitForFunction(() => window.tracksdeck?.S.pack);
      await p.click('#face [data-face=tracks]');
      await p.click('.view[data-view=velocity]');
      await p.waitForTimeout(100);
      check(/Choose a project/.test(await p.innerText('.panel-hint')), `${deck}: with no project the prompt is on the page (${await p.innerText('.panel-hint')})`);
      await p.setInputFiles('#file-pack', packFile);
      await p.waitForFunction(() => !/^TracksGM_v/.test(tracksdeck.S.pack.fileName));
      await p.click('.view[data-view=projects]');
      await p.click('.pad.project.filled');
    }
    await p.waitForFunction((d) => window[d]?.proj.loaded, deck, { timeout: 20000 });
    await p.click('.view[data-view=note]');
    const btn = '.pad-tools .infobtn';
    const pop = () => p.locator('.infopop:visible');
    const away = () => p.mouse.move(5, 5);
    await p.waitForTimeout(7500);   // messages fade
    check((await p.innerText('.panel-hint')).trim() === '', `${deck}: no help text on the page in Note view`);
    check(await pop().count() === 0, 'box closed at first');
    await p.hover(btn);
    check(await pop().count() === 1 && /step/.test(await pop().innerText()), 'hover shows the help');
    await pop().hover(); await p.waitForTimeout(350);
    check(await pop().count() === 1, 'stays while the mouse is over the box');
    await away(); await p.waitForTimeout(350);
    check(await pop().count() === 0, 'closes when the mouse leaves');
    await p.click(btn); await away(); await p.waitForTimeout(350);
    check(await pop().count() === 1, 'a click keeps it open');
    await p.keyboard.press('Escape');
    check(await pop().count() === 0, 'Esc closes it');
    await p.click('.rollbtn:has-text("Tracker")');
    await p.click(btn);
    check(/^(Tracker of|One row per step)/.test(await pop().innerText()), 'the text follows the view (Tracker)');
    const r = await pop().boundingBox();
    check(r.x >= 0 && r.y >= 0 && r.x + r.width <= 1440 && r.y + r.height <= 1000, 'the box is inside the window');
    await p.screenshot({ path: `${out}/${deck}-i-open-${scheme}.png` });
    await p.click(btn);
    check(await pop().count() === 0, 'a second click closes it');
    await away(); await p.waitForTimeout(300);
    await p.screenshot({ path: `${out}/${deck}-i-closed-${scheme}.png` });
    await p.click(btn);
    await p.click('.panel-lcd');
    check(await pop().count() === 0, 'a click elsewhere closes it');
    await p.click('.view[data-view=note]');
    await p.click('.cbtn.clear');
    check(/^Clear is on/.test(await p.innerText('.panel-hint')), 'the Clear prompt is on the page');
    // Every view has its help, also with no unsaved edits (it was missing in Mixer, FX, Patterns...).
    await p.keyboard.press('Escape');
    const missing = [];
    for (const [v, second] of await p.$$eval('.view[data-view]', (x) => x.map((e) => [e.dataset.view, e.dataset.secondary]))) {
      await p.click(`.view[data-view=${v === 'tempo' ? 'projects' : 'tempo'}]`);
      for (const k of second ? [v, second] : [v]) {
        await p.click(`.view[data-view=${v}]`);
        await away();
        if (!(await p.isVisible(btn))) { missing.push(k); continue; }
        await p.hover(btn);
        if (!(await pop().count()) || !(await pop().innerText()).trim()) missing.push(`${k} (no text)`);
        if (v === 'mixer' && k === 'mixer') await p.screenshot({ path: `${out}/${deck}-mixer-i-${scheme}.png` });
      }
    }
    check(!missing.length, `${deck}: the i button and its text in every view (missing: ${missing.join(', ') || 'none'})`);
    await p.click('.view[data-view=note]');
    if (tracks) { await p.click('#face [data-face=editor]'); await p.click('[data-page=mod]'); await p.hover('.matrix-panel .infobtn'); check(/Source 1/.test(await pop().innerText()), 'mod matrix help'); await p.screenshot({ path: `${out}/${deck}-matrix-${scheme}.png` }); } else { await p.hover('.dock .infobtn'); check(/Space plays/.test(await pop().innerText()), 'keyboard help'); }
    check(!errors.length, `no page errors ${errors.join(' | ')}`);
    await p.close();
  };
  await Promise.all(['tracksdeck', 'rhythmdeck'].flatMap((d) => ['light', 'dark'].map((s) => run(d, s))));
  await b.close();
  console.log(failed ? `${failed} FAILED` : 'all passed');
  process.exit(failed ? 1 : 0);
})();
