// Scene chains by double-click in Mixer view (js/pw/scenechain.js), in RhythmDECK and TracksDECK:
// double-click the first scene, then click or double-click the last; cancel, clear, save.
// Needs `python3 -m http.server 8765` running in the repo root.
// node tests/ui_scenechain.cjs [out dir for screenshots] [Tracks pack with projects]
// (without a Tracks pack only RhythmDECK is checked: TracksDECK's own pack has no projects)
const { chromium } = require('playwright');
const path = require('path');
const out = process.argv[2];
const tracksPack = process.argv[3];
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };

(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  for (const deck of tracksPack ? ['rhythmdeck', 'tracksdeck'] : ['rhythmdeck']) {
    console.log(deck);
    const p = await (await b.newContext({ viewport: { width: 1440, height: 950 }, deviceScaleFactor: 2 })).newPage();
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(`http://localhost:8765/novation/circuit/${deck}/`);
    await p.waitForFunction((d) => window[d]?.S.pack, deck, { timeout: 20000 });
    if (deck === 'tracksdeck') {
      await p.setInputFiles('#file-pack', tracksPack);
      await p.waitForFunction(() => window.tracksdeck.proj.loaded, null, { timeout: 5000 }).catch(() => {});
      await p.click('#face [data-face=tracks]');
      if (!await p.evaluate(() => tracksdeck.proj.loaded)) {
        await p.click('.view[data-view=projects]');
        await p.click('.pad.project.filled');
      }
    }
    await p.waitForFunction((d) => window[d].proj.loaded, deck, { timeout: 20000 });
    await p.click('.view[data-view=mixer]');
    const pad = (i) => `.pad.scene[data-scene="${i - 1}"]`;
    const chain = () => p.evaluate((d) => { const c = window[d].proj.sceneChain; return `${c.start + 1}-${c.end + 1}`; }, deck);
    const waiting = () => p.$$eval('.pad.chainfrom', (x) => x.map((e) => e.textContent).join());
    const pause = () => p.waitForTimeout(450); // longer than a double-click
    const is = async (c, w, what) => { const [a, f] = [await chain(), await waiting()]; check(a === c && f === w, `${what} (chain ${a}, waiting "${f}")`); };

    await p.click(pad(7)); await is('7-7', '', 'a click plays one scene'); await pause();
    await p.click(pad(7)); await is('7-7', '', 'two slow clicks are not a double-click'); await pause();
    await p.dblclick(pad(2)); await is('2-2', '2', 'double-click: the first scene waits');
    check(/Chain from scene 2/.test(await p.textContent('body')), 'the prompt says what to do next');
    if (out) for (const c of ['light', 'dark']) { await p.emulateMedia({ colorScheme: c }); await p.screenshot({ path: path.join(out, `${deck}-chain-waiting-${c}.png`) }); }
    await pause();
    await p.click(pad(5)); await is('2-5', '', 'click the last: chained'); await pause();
    if (out) await p.screenshot({ path: path.join(out, `${deck}-chain-done.png`) });
    await p.click(pad(3)); await is('3-3', '', 'a click ends the chain'); await pause();
    await p.dblclick(pad(6)); await p.dblclick(pad(4)); await is('4-6', '', 'backwards, double-clicking the last'); await pause();
    await p.dblclick(pad(3)); await pause(); await p.click(pad(3)); await is('3-3', '', 'clicking the waiting scene cancels'); await pause();
    await p.dblclick(pad(3)); await p.keyboard.press('Escape'); await is('3-3', '', 'Esc cancels'); await pause();
    await p.click(pad(8)); await is('8-8', '', 'and the next click plays a scene'); await pause();
    await p.dblclick(pad(3)); await p.click('.view[data-view=patterns]'); await p.click('.view[data-view=mixer]'); await is('3-3', '', 'leaving the view cancels'); await pause();
    await p.click(pad(9)); await p.click(pad(11), { modifiers: ['Alt'] }); await is('9-11', '', 'Alt-click still chains'); await pause();
    await p.evaluate((d) => window[d].proj.play(), deck);
    await p.dblclick(pad(2)); await p.click(pad(3)); await is('2-3', '', 'while playing');
    check(await p.evaluate((d) => window[d].proj.playing, deck), 'still playing');
    await p.evaluate((d) => { window[d].proj.stop(); window[d].proj.save(); }, deck);
    const saved = await p.evaluate(async (d) => {
      const pr = window[d].proj, { readProject } = await import('/novation/circuit/js/pack.js');
      const url = window[d].S.pack.index.projects[pr.entry.slot].url;
      const c = readProject(d === 'rhythmdeck' ? 'circuit-rhythm' : 'circuit-tracks', new Uint8Array(window[d].S.pack.files.get(url)).slice().buffer).sceneChain;
      return `${c.start + 1}-${c.end + 1}`;
    }, deck).catch((e) => e.message);
    check(saved === '2-3', `Save writes the chain (${saved})`);
    check(!errors.length, `no page errors ${errors.join('; ')}`);
  }
  await b.close();
  console.log(failed ? `${failed} FAILED` : 'All passed');
  process.exit(failed ? 1 : 0);
})();
