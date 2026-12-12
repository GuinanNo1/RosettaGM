// Circuit2Circuit Rhythm -> Tracks in a browser: load a Rhythm pack, check the parts table and its
// default routing, change a destination and a patch, hear a Rhythm track, a synth and the preview,
// build the pack and read it back. Needs the RosettaGM root served on port 8765.
// NODE_PATH=/opt/npm-tools/node_modules node tests/ui_r2t.cjs <shots dir> <rhythm pack> [<tracks pack>]
const { chromium } = require('playwright');
const fs = require('fs');
(async () => {
  const [shots, pack, tracksPack] = process.argv.slice(2);
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  let fails = 0;
  const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fails++; };
  for (const [name, opts] of [['desktop', { viewport: { width: 1280, height: 900 } }], ['phone', { viewport: { width: 390, height: 844 } }]]) {
    const errors = [];
    const ctx = await browser.newContext({ ...opts, acceptDownloads: true });
    const page = await ctx.newPage();
    page.on('console', (m) => { if (m.type() === 'error' && !/fonts\.g|ERR_/.test(m.text())) errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('http://localhost:8765/novation/circuit/circuit2circuit/index.html');
    ok((await page.textContent('#version')) === 'v0.6', `${name}: version ${await page.textContent('#version')}`);
    await page.waitForFunction(() => document.querySelector('#r2t-base-status').textContent.startsWith('Ready'), null, { timeout: 30000 });
    await page.setInputFiles('#file', pack);
    await page.waitForSelector('#r2t-parts:not([hidden]) #r2t-table tbody tr');
    ok(await page.isChecked('input[name="direction"][value="rhythm-tracks"]'), `${name}: a Rhythm pack switches the direction`);
    ok(await page.isHidden('#step-parts') && await page.isHidden('#step-renders'), `${name}: Tracks -> Rhythm steps hidden`);
    const rows = await page.$$eval('#r2t-table tbody tr', (r) => r.length);
    const dests = await page.$$eval('#r2t-table [data-dest]', (s) => s.map((x) => x.value));
    ok(rows > 0 && dests.every((d) => d), `${name}: ${rows} Rhythm tracks, routed ${dests.join(' ')}`);
    const synths = await page.$$eval('#r2t-synths [data-patch]', (s) => s.map((x) => x.selectedOptions[0].textContent));
    ok(synths.length >= 1, `${name}: synth patch pickers ${synths.join(' | ')}`);
    const slots = await page.$$eval('#r2t-budget .slot:not(.empty)', (s) => s.length);
    ok(slots > 0, `${name}: ${slots} Tracks tracks used`);
    await page.waitForFunction(() => /Drum samples:/.test(document.querySelector('#r2t-meter-text').textContent), null, { timeout: 30000 });
    ok(true, `${name}: ${await page.textContent('#r2t-meter-text')}`);
    if (name === 'desktop') {
      // change Synth 1's patch, then a destination
      const sel = '#r2t-synths [data-patch="0"]';
      if (await page.$(sel)) {
        await page.selectOption(sel, '81');
        await page.waitForTimeout(300);
        ok((await page.$eval(sel, (s) => s.value)) === '81', 'Synth 1 patch chosen (82 Square)');
        ok(/Your choice/.test(await page.textContent('#r2t-synths')), 'the patch note says it is your choice');
      }
      const firstDest = await page.$('#r2t-table [data-dest]');
      const t = await firstDest.getAttribute('data-dest');
      await firstDest.selectOption('off');
      await page.waitForTimeout(300);
      ok((await page.$eval(`#r2t-table [data-dest="${t}"]`, (s) => s.value)) === 'off', `Rhythm track ${+t + 1} left out`);
      ok(/left out/i.test(await page.$eval('#r2t-warnings', (e) => e.textContent)), 'warning for the left-out track');
      await page.selectOption(`#r2t-table [data-dest="${t}"]`, dests[0]);
      await page.waitForTimeout(300);
      // hear a Rhythm track, a synth, the whole preview
      await page.click('#r2t-table [data-src]');
      await page.waitForTimeout(800);
      ok(await page.$eval('#r2t-table [data-src]', (b) => b.classList.contains('on')), 'a Rhythm track plays');
      await page.click('#r2t-table [data-src]');
      if (await page.$('#r2t-synths [data-synth]')) {
        await page.click('#r2t-synths [data-synth]');
        await page.waitForTimeout(800);
        ok(await page.$eval('#r2t-synths [data-synth]', (b) => b.classList.contains('on')), 'a synth plays with its patch');
        await page.click('#r2t-synths [data-synth]');
      }
      await page.click('#r2t-play');
      await page.waitForFunction(() => document.querySelector('#r2t-play').textContent === 'Stop', null, { timeout: 20000 });
      await page.waitForTimeout(1500);
      ok((await page.textContent('#r2t-time')) !== '0:00', `preview playing (${await page.textContent('#r2t-time')})`);
      await page.click('#r2t-play');
      await page.screenshot({ path: `${shots}/r2t-desktop.png`, fullPage: true });
      // Advanced shows the notes
      await page.click('label.modeswitch');
      ok(await page.isVisible('#r2t-warnings'), 'Advanced shows the notes');
      // build
      await page.waitForSelector('#r2t-build-btn:not([disabled])');
      const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#r2t-build-btn')]);
      const file = `${shots}/${dl.suggestedFilename()}`;
      await dl.saveAs(file);
      ok(/\.circuittrackspack$/.test(file) && fs.statSync(file).size > 10000, `downloaded ${dl.suggestedFilename()} (${fs.statSync(file).size} bytes)`);
      ok(/Saved/.test(await page.textContent('#r2t-build-status')), await page.textContent('#r2t-build-status'));
      const back = await page.evaluate(async (b64) => {
        const { loadPack } = await import('/novation/circuit/js/pack.js');
        const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
        const p = await loadPack(bin.buffer, 'x.circuittrackspack');
        const e = p.projects.find((x) => !x.empty);
        return { product: p.product, n: p.projects.filter((x) => !x.empty).length, patch: e.project.patchSlots[0], samples: p.samples.filter((s) => s.present).length };
      }, fs.readFileSync(file).toString('base64'));
      ok(back.product === 'circuit-tracks' && back.n === 1, `pack reads back: ${JSON.stringify(back)}`);
      // a Tracks pack switches back
      if (tracksPack) {
        await page.setInputFiles('#file', tracksPack);
        await page.waitForSelector('#step-parts:not([hidden])');
        ok(await page.isHidden('#r2t-parts') && await page.isChecked('input[name="direction"][value="tracks-rhythm"]'), 'a Tracks pack switches back to Tracks -> Rhythm');
      }
    } else {
      await page.screenshot({ path: `${shots}/r2t-phone.png`, fullPage: true });
    }
    ok(errors.length === 0, `${name}: page errors: ${errors.join(' | ') || 'none'}`);
    await ctx.close();
  }
  await browser.close();
  console.log(fails ? `${fails} check(s) failed` : 'all passed');
  process.exit(fails ? 1 : 0);
})();
