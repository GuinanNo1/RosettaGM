// RhythmDECK in a real browser: load the default pack (RhythmDrumGM), start a project in an empty
// slot, add hits with the panel, set a step's velocity and micro steps, turn a macro, play, Save,
// download the pack and read the saved project back with js/rhythm.js.
// Needs `python3 -m http.server 8765` running in the repo root.
// node tests/ui_rhythmdeck.cjs [out dir]
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const out = process.argv[2] || '/tmp/rhythmdeck-test';
fs.mkdirSync(out, { recursive: true });
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1440, height: 950 }, acceptDownloads: true });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto('http://localhost:8765/novation/circuit/rhythmdeck/');
  await p.waitForFunction(() => window.rhythmdeck?.proj.loaded, null, { timeout: 20000 });
  const st = () => p.evaluate(() => ({ pack: rhythmdeck.S.pack.name, slot: rhythmdeck.proj.entry.slot, fresh: !!rhythmdeck.proj.entry.fresh, edited: rhythmdeck.proj.edited }));
  let s = await st();
  check(s.pack === 'RhythmDrumGM' && s.slot === 0 && s.fresh, `default pack opens on a new project (${JSON.stringify(s)})`);

  // Sample view, track 1: tap steps 1, 5, 9, 13.
  await p.click('.cbtn.trk[data-track="0"]');
  for (const k of [0, 4, 8, 12]) await p.click(`.pad[data-step="${k}"]`);
  const hits = await p.evaluate(() => [0, 4, 8, 12, 1].map((k) => rhythmdeck.proj.stepHas(0, 0, k)));
  check(hits.join() === 'true,true,true,true,false', `four hits added on track 1 (${hits})`);

  // Velocity view: step 5, pad 4 (velocity 32).
  await p.click('.cbtn.view[data-view=velocity]');
  await p.click('.pad[data-step="4"]');
  await p.click('.pad[data-val="3"]');
  const vel = await p.evaluate(() => rhythmdeck.proj.raw(0, 0).steps[4].velocity);
  check(vel === 32, `step 5 velocity 32 (${vel})`);

  // Micro Step view (Gate pressed twice): step 9 also on micro step 4.
  await p.click('.cbtn.view[data-view=gate]');
  await p.click('.cbtn.view[data-view=gate]');
  await p.click('.pad[data-step="8"]');
  await p.click('.pad[data-val="3"]');
  const mask = await p.evaluate(() => rhythmdeck.proj.raw(0, 0).steps[8].mask);
  check(mask === 0b1001, `step 9 plays on micro steps 1 and 4 (mask ${mask})`);

  // Macro 1 (Tune) up 5 with the arrow keys.
  const knob = p.locator('#macro-row .knob').first();
  await knob.focus();
  for (let i = 0; i < 5; i++) await knob.press('ArrowUp');
  const tune = await p.evaluate(() => rhythmdeck.proj.macro(0, 0));
  check(tune === 69, `track 1 Tune 64 -> 69 (${tune})`);

  // Play a moment.
  await p.click('#song-play');
  await p.waitForTimeout(800);
  const playing = await p.evaluate(() => rhythmdeck.proj.playing && rhythmdeck.proj.render.events.filter((e) => e.track === 0).length > 0);
  check(playing, 'project plays with track 1 hits');
  await p.screenshot({ path: path.join(out, 'rhythmdeck-micro.png') });
  await p.click('#song-play');

  // Save (twice), then Download pack.
  await p.click('.cbtn.save');
  await p.click('.cbtn.save');
  s = await st();
  check(!s.edited && !s.fresh, `saved into the pack (${JSON.stringify(s)})`);
  await p.click('#pack-save');
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#dlg-ok')]);
  const file = path.join(out, dl.suggestedFilename());
  await dl.saveAs(file);
  check(/\.circuitrhythmpack$/.test(file), `downloaded ${path.basename(file)}`);

  // Read it back in the page with the site's own modules.
  const back = await p.evaluate(async (bytes) => {
    const { readZip } = await import('/novation/circuit/js/vendor/zip.js');
    const { parseRhythm } = await import('/novation/circuit/js/rhythm.js');
    const zip = readZip(new Uint8Array(bytes).buffer);
    const index = JSON.parse(new TextDecoder().decode(await zip.get('index.json')()));
    const pr = parseRhythm(await zip.get(index.projects[0].url)());
    const steps = pr.patterns[0][0].steps;
    return { name: index.name, size: (await zip.get(index.projects[0].url)()).byteLength, hits: [0, 4, 8, 12].map((k) => steps[k].mask), vel: steps[4].velocity, tune: pr.mix.rows[0][10], samples: index.samples.filter((x) => x?.name).length };
  }, [...fs.readFileSync(file)]);
  check(back.size === 169092 && back.hits.join() === '1,1,9,1' && back.vel === 32 && back.tune === 69, `saved project reads back (${JSON.stringify(back)})`);

  // A reload carries the saved project over.
  await p.reload();
  await p.waitForFunction(() => window.rhythmdeck?.proj.loaded, null, { timeout: 20000 });
  const kept = await p.evaluate(() => [rhythmdeck.proj.stepHas(0, 0, 8), rhythmdeck.proj.macro(0, 0), rhythmdeck.S.pack.savedProjects.has(0)]);
  check(kept.join() === 'true,69,true', `session carried over a reload (${kept})`);

  // Every view paints without errors.
  for (const v of ['samplemode', 'note', 'expand', 'probability', 'pattern', 'drumpads', 'projects', 'patterns', 'mixer', 'gridfx', 'fx', 'sidechain', 'tempo']) await p.evaluate((id) => rhythmdeck.panel().selectView(id), v);
  check(!errors.length, `no page errors${errors.length ? `: ${errors.join(' | ')}` : ''}`);
  await b.close();
  console.log(failed ? `${failed} failed` : 'all passed');
  process.exit(failed ? 1 : 0);
})();
