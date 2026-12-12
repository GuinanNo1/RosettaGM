// Circuit2Circuit Tracks -> Rhythm, a RhythmInstGM sample instead of renders (v0.5): in Advanced,
// choose a family and instrument for Synth 1, check the renders, parts table and sample meter,
// hear it, build and read the pack back (Synth 1's steps play the GM sample's slot).
// NODE_PATH=/opt/npm-tools/node_modules node tests/ui_c2c_gm.cjs <shots dir> <Voodoo DL pack>
const { chromium } = require('playwright');
const fs = require('fs');
(async () => {
  const [shots, pack] = process.argv.slice(2);
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/fonts\.g|ERR_/.test(m.text())) errors.push(m.text()); });
  let fails = 0;
  const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fails++; };
  await page.goto('http://localhost:8765/novation/circuit/circuit2circuit/index.html');
  await page.waitForFunction(() => document.querySelector('#base-status').textContent.startsWith('Ready'), null, { timeout: 30000 });
  ok(/^Circuit2Circuit will convert Tracks patches to samples\. Each synth patch/.test((await page.textContent('#step-renders .hint')).trim()), 'step 3 text starts with the new sentence');
  await page.setInputFiles('#file', pack);
  await page.waitForFunction(() => /ready/.test(document.querySelector('#render-status').textContent), null, { timeout: 120000 });
  const before = await page.$$eval('#renders tbody tr', (r) => r.length);
  ok(await page.isHidden('#gm-choice'), 'the choice is hidden in simple mode');
  await page.click('label.modeswitch');
  ok(await page.isVisible('#gm-choice'), 'Advanced shows it');
  const fam = await page.$$eval('[data-gm-fam="0"] option', (o) => o.map((x) => x.textContent));
  ok(fam[0].startsWith('Rendered') && fam.length === 15, `families: ${fam.length - 1} + rendered`);
  await page.selectOption('[data-gm-fam="0"]', '10');   // Synth Lead
  await page.waitForSelector('[data-gm-inst="0"]');
  const inst = await page.$eval('[data-gm-inst="0"]', (s) => s.selectedOptions[0].textContent);
  ok(/^08[1-8] /.test(inst), `Synth Lead family, instrument ${inst}`);
  await page.selectOption('[data-gm-inst="0"]', '81');    // 082 Saw Lead
  await page.waitForFunction(() => /RhythmInstGM/.test(document.querySelector('#render-status').textContent), null, { timeout: 120000 });
  const after = await page.$$eval('#renders tbody tr', (r) => r.length);
  ok(after < before, `renders ${before} -> ${after} (Synth 1 not rendered)`);
  ok(/082 Saw Lead/.test(await page.textContent('#parts')), 'parts table names the sample');
  ok(/RhythmInstGM \d/.test(await page.textContent('#meter-text')), await page.textContent('#meter-text'));
  await page.click('[data-gm-play="0"]');
  await page.waitForTimeout(500);
  ok(await page.$eval('[data-gm-play="0"]', (b) => b.classList.contains('on')), 'the sample plays');
  await page.click('[data-gm-play="0"]');
  await page.screenshot({ path: `${shots}/c2c-gm.png`, fullPage: true });
  await page.waitForSelector('#build:not([disabled])');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#build')]);
  const file = `${shots}/${dl.suggestedFilename()}`;
  await dl.saveAs(file);
  const back = await page.evaluate(async (b64) => {
    const { loadPack } = await import('/novation/circuit/js/pack.js');
    const { songOf } = await import('/novation/circuit/js/song.js');
    const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const p = await loadPack(bin.buffer, 'x.circuitrhythmpack');
    const e = p.projects.find((x) => !x.empty);
    const s = songOf(p, e);
    const used = new Set(s.tracks.flatMap((t) => t.patterns.flatMap((q) => q.steps.flatMap((st) => st.hits.map((h) => p.samples[h.sample]?.name)))));
    return { names: [...used], present: p.samples[81]?.present, name81: p.samples[81]?.name };
  }, fs.readFileSync(file).toString('base64'));
  ok(back.present && back.name81 === '082 Saw Lead C4' && back.names.includes('082 Saw Lead C4'), `pack holds and plays 082 Saw Lead: ${back.names.join(', ')}`);
  // back to rendered
  await page.selectOption('[data-gm-fam="0"]', '');
  await page.waitForFunction(() => /render.* ready/.test(document.querySelector('#render-status').textContent), null, { timeout: 120000 });
  ok((await page.$$eval('#renders tbody tr', (r) => r.length)) === before, 'back to renders');
  ok(errors.length === 0, `page errors: ${errors.join(' | ') || 'none'}`);
  await browser.close();
  console.log(fails ? `${fails} check(s) failed` : 'all passed');
  process.exit(fails ? 1 : 0);
})();
