// MIDI2MiniTrax's sampled set in a browser, with the repo root on port 8765:
//   node m-vave/fm-1/tests/m2mt_sampled_page_check.cjs <song.mid> [screenshot folder]
// (tests/sampled-song.mjs makes a song for it: piano, strings, bass, flute and drums.)
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const [mid, out] = process.argv.slice(2);
let bad = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok    ' : 'FAILED'} ${what}`); if (!ok) bad++; };
(async () => {
  const { Firmware } = await import('../circuit2minitrax/js/firmware.js'), S = await import('../circuit2minitrax/js/standard.js'), F = await import('../js/mtx-format.js');
  const wasm = fs.readFileSync(path.join(__dirname, '../circuit2minitrax/standard.wasm'));
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const p = await (await browser.newContext({ viewport: { width: 1180, height: 900 }, deviceScaleFactor: out ? 2 : 1 })).newPage(), errors = [];
  p.setDefaultTimeout(8000);
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('response', (r) => { if (r.status() >= 400 && r.url().includes('localhost')) errors.push(`${r.status()} ${r.url()}`); });
  const text = (s) => p.locator(s).innerText(), ready = () => p.waitForFunction(() => !document.querySelector('#build').disabled);
  const save = async () => { await ready(); const [d] = await Promise.all([p.waitForEvent('download'), p.click('#build')]); const b = new Uint8Array(fs.readFileSync(await d.path())), m = S.readMtx(b); return { size: b.length, bank: F.readBank(m.bank), fw: await Firmware.start(wasm, m), name: d.suggestedFilename() }; };
  await p.goto('http://localhost:8765/m-vave/fm-1/midi2minitrax/');
  await p.setInputFiles('#file', mid);
  await p.waitForSelector('#step-save:not([hidden])');
  const synth = await save();
  check(synth.bank.every((s) => !s.loopEnd) && await p.locator('#samples tr[class], #samples tbody tr').count() === synth.bank.length, `synthesised: the file has only the ${synth.bank.length} drum samples the song plays`);
  await p.check('[name=soundset][value=sampled]');
  await p.waitForFunction(() => document.querySelectorAll('#samples [data-keep^=t]').length && !document.querySelector('#samples .playbtn[disabled]'));
  const all = await save(), parts = await p.locator('#samples [data-keep^=t]').count();
  check(all.bank.length === synth.bank.length + parts, `sampled: ${parts} more, ${all.bank.map((s) => s.name).join(', ')}`);
  check(all.fw.project(1) !== null, 'the FM-1 opens the file');
  check(/of 230 KB used/.test(await text('#room')), `the room: ${await text('#room')}`);
  if (out) { await p.locator('#step-sounds').screenshot({ path: path.join(out, 'sampled.png') }); }
  for (const b of ['smp', 'orig']) { await p.click(`#samples [data-${b}=t0]`); check(await p.locator(`#samples [data-${b}=t0].on`).count() === 1, `${b === 'smp' ? 'the stored sample' : 'the original'} plays`); await p.click(`#samples [data-${b}=t0]`); check(await p.locator('.playbtn.on').count() === 0, 'and stops'); }
  await p.click('#sounds [data-sound="1"]');
  await p.waitForTimeout(1500);
  check(await p.locator('#sounds [data-sound="1"].on').count() === 1 && !/Couldn/.test(await text('#play-status')), 'a track alone plays on the firmware');
  await p.click('#sounds [data-sound="1"]');
  // the quality, and leaving out
  const size = () => p.locator('#samples tr:has([data-keep=t0]) td:last-child').innerText(), before = await size();
  await p.selectOption('[data-quality=t0]', '8000');
  check(parseFloat(await size()) < parseFloat(before) / 2, `8 kHz takes less room: ${before}, then ${await size()}`);
  await p.uncheck('[data-keep=t0]');
  check(/plays its synth/.test(await text('#room')), 'an instrument left out plays on the synth, and the page says so');
  const drum = await p.locator('#samples [data-keep^=d]').first().getAttribute('data-keep');
  await p.uncheck(`[data-keep=${drum}]`);
  check(/Silent in the song/.test(await text('#room')), 'a drum left out is silent, and the page says so');
  const less = await save();
  check(less.bank.length === all.bank.length - 2, 'both are out of the file');
  await p.check('[data-keep=t0]'); await p.check(`[data-keep=${drum}]`);
  // too much: everything at the top quality
  for (const s of await p.locator('#samples [data-quality^=t]').all()) await s.selectOption('32000');
  for (let pc = 0; pc < 4 && await p.locator('#fit').isHidden(); pc++) { const s = p.locator(`#sounds select[data-k="${pc}"]`); if (await s.count()) { await s.selectOption(['0', '24', '35', '88'][pc]); await p.waitForFunction(() => !document.querySelector('#samples .playbtn[disabled]')); await p.selectOption(`[data-quality=t${pc}]`, '32000'); } }
  for (const [from, to] of [[38, 52], [46, 51], [42, 55]]) if (await p.locator('#fit').isHidden()) await p.selectOption(`#drummap [data-note="${from}"]`, String(to));
  check(await p.locator('#fit').isVisible() && await p.locator('#build').isDisabled(), `too many: ${await text('#room')}`);
  if (out) await p.locator('#sample-box').screenshot({ path: path.join(out, 'too-many.png') });
  await p.click('#fit');
  check(await p.locator('#fit').isHidden() && await p.locator('#build').isEnabled(), `Make them all fit: ${await text('#room')}`);
  const fit = await save();
  check(fit.bank.length === all.bank.length, 'and all are in the file');
  // one sampled track beside three synths
  await p.check('[name=soundset][value=synth]');
  await p.selectOption('#sounds [data-engine="2"]', 'sampled');
  await p.waitForFunction(() => !document.querySelector('#samples .playbtn[disabled]'));
  check((await save()).bank.length === synth.bank.length + 1, 'one track sampled, the others synths');
  // another song beside it keeps the first one's samples
  await p.click('#another');
  await p.setInputFiles('#file', { name: 'second.mid', mimeType: 'audio/midi', buffer: fs.readFileSync(mid) });      // (the same name again is no change)
  await p.waitForFunction(() => !document.querySelector('#step-save').hidden);
  await p.selectOption('#sounds [data-engine="2"]', 'basic'); await p.selectOption('#sounds [data-engine="0"]', 'sampled');
  await p.waitForFunction(() => !document.querySelector('#samples .playbtn[disabled]'));
  const two = await save();
  check(two.fw.project(1) !== null && two.fw.project(2) !== null && two.bank.some((s) => /^fretless/.test(s.name)) && two.bank.some((s) => s.name === 'grand piano'), `a second song beside it, each with its own sample: ${two.bank.map((s) => s.name).join(', ')}`);
  check(!errors.length, `no errors${errors.length ? `: ${errors.join('; ')}` : ''}`);
  await browser.close();
  console.log(bad ? `${bad} failed` : 'all good');
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
