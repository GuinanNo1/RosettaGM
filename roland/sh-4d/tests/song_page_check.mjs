// SH4dDECK step 4 in headless Chromium against a pretend SH-4d (MIDI clock, Start/Stop, pattern changes at the
// end of the rhythm part). Repo root served on port 8765:  python3 -m http.server 8765
// Run: node roland/sh-4d/tests/song_page_check.mjs <SH4d.svd with a chain at 3-04> [--shots DIR]
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright');
const file = process.argv[2], shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (!file) { console.log('usage: node roland/sh-4d/tests/song_page_check.mjs <SH4d.svd> [--shots DIR]'); process.exit(1); }

// clocks(n) plays n MIDI clocks; __sh4d.heard = [slot, clocks] blocks. Pattern length: 64 steps of 1/16.
const mock = `(() => {
  const LEN = 384, f = { now: 99, next: null, pos: 0, on: false, sent: [], heard: [], t: 0 };
  window.__sh4d = f;
  const input = { id: 'i', name: 'SH-4d', state: 'connected', onmidimessage: null };
  const msg = (...d) => input.onmidimessage?.({ data: Uint8Array.from(d), timeStamp: f.t });
  const output = { id: 'o', name: 'SH-4d', state: 'connected', send(d) {
    f.sent.push([...d]);
    if (d[0] === 0xfc && f.on) { f.on = false; setTimeout(() => msg(0xfc), 1); }
    if ((d[0] & 0xf0) === 0xc0) { if (f.on) f.next = d[1]; else f.now = d[1]; }
  } };
  const other = { id: 'x', name: 'Some synth', state: 'connected', send() { throw new Error('wrote to the wrong port'); } };
  f.start = () => { f.on = true; f.pos = 0; f.next = null; f.heard = []; msg(0xfa); };
  f.stop = () => { f.on = false; msg(0xfc); };
  f.clocks = (n) => { for (let i = 0; i < n && f.on; i++) {
    if (f.pos >= LEN) { f.pos = 0; if (f.next != null) { f.now = f.next; f.next = null; } }
    if (f.heard.at(-1)?.[0] !== f.now) f.heard.push([f.now, 0]);
    f.heard.at(-1)[1]++; f.pos++; f.t += 60000 / 120 / 24; msg(0xf8);
  } };
  navigator.requestMIDIAccess = async () => ({ inputs: new Map([['i', input]]), outputs: new Map([['x', other], ['o', output]]) });
})();`;

const browser = await chromium.launch();
for (const scheme of shots ? ['light', 'dark'] : ['light']) {
  const ctx = await browser.newContext({ colorScheme: scheme, viewport: { width: 1280, height: 900 }, deviceScaleFactor: shots ? 2 : 1 });
  const page = await ctx.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript(mock);
  await page.goto('http://localhost:8765/roland/sh-4d/sh4ddeck/');
  await page.setInputFiles('#svd', file);
  await page.waitForSelector('#step-song:not([hidden])');
  await page.locator('#groups .proj', { hasText: '3-04 →' }).click();
  await page.click('#song-add-chain');
  const rows = () => page.$$eval('#song-list .song-go b', (l) => l.map((b) => b.textContent));
  assert.deepEqual(await rows(), ['3-04', '3-05', '3-06', '3-07', '3-08']);
  await page.click('#song-list li:last-child [data-act=del]');
  await page.click('#song-list li:nth-child(2) [data-act=copy]');
  await page.click('#song-list li:nth-child(5) [data-act=up]');
  assert.deepEqual(await rows(), ['3-04', '3-05', '3-05', '3-07', '3-06']);
  await page.fill('#song-list li:nth-child(1) input', '2'); await page.press('#song-list li:nth-child(1) input', 'Tab');
  await page.selectOption('#song-bank', { value: '3' }); await page.selectOption('#song-num', { value: '0' }); await page.click('#song-add');
  assert.equal(await page.$eval('#song-num', (e) => e.value), '1', 'picker moves on to the next pattern');
  assert.deepEqual(await rows(), ['3-04', '3-05', '3-05', '3-07', '3-06', '4-01']);
  assert.ok(await page.isVisible('#song-warn'), 'Pattern Chain warning');
  assert.equal(await page.evaluate(() => __sh4d.sent.length), 0, 'nothing sent before Connect');

  // Write it as a chain: six entries, 3-05 twice in a row = five patterns; then Undo.
  assert.match(await page.textContent('#song-write-status'), /Uses 5 patterns, .*They are empty now/);
  const before = await page.textContent('#groups');
  await page.click('#song-write');
  assert.match(await page.textContent('#song-write-status'), /^Written: 5 patterns/);
  assert.match(await page.textContent('#groups .proj[aria-pressed=true]'), /5 patterns, loops/);
  assert.match(await page.textContent('#save-status'), /^5 patterns changed/);
  if (shots) await page.locator('#step-song').screenshot({ path: `${shots}/sh4ddeck-0.4-written-${scheme}.png` });
  await page.click('#undo');
  assert.equal(await page.textContent('#groups'), before, 'Undo takes the chain out');
  assert.equal(await page.textContent('#save-status'), 'Nothing changed yet.');

  await page.click('#song-connect');
  await page.waitForFunction(() => __sh4d.now === 35);
  assert.deepEqual(await page.evaluate(() => __sh4d.sent), [[0xbf, 0, 85], [0xbf, 32, 0], [0xcf, 35]]);
  await page.evaluate(() => { __sh4d.start(); __sh4d.clocks(384 * 7 + 100); });
  assert.deepEqual(await page.evaluate(() => __sh4d.heard), [[35, 768], [36, 768], [38, 384], [37, 384], [48, 384], [35, 100]], 'song order, repeats and loop');
  await page.click('#song-list li:nth-child(4) .song-go');
  if (shots) {
    await page.locator('#step-song').screenshot({ path: `${shots}/sh4ddeck-0.4-song-${scheme}.png` });
    await page.click('#song-help button'); await page.screenshot({ path: `${shots}/sh4ddeck-0.4-help-${scheme}.png` }); await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 390, height: 844 }); await page.locator('#step-song').screenshot({ path: `${shots}/sh4ddeck-0.4-song-phone-${scheme}.png` }); await page.setViewportSize({ width: 1280, height: 900 });
    await page.locator('#mix').scrollIntoViewIfNeeded(); await page.screenshot({ path: `${shots}/sh4ddeck-0.4-mixer-${scheme}.png` });
  }
  await page.evaluate(() => __sh4d.clocks(300));
  assert.equal(await page.evaluate(() => __sh4d.now), 38, 'click while playing jumps at the end of the pattern');
  await page.evaluate(() => __sh4d.stop());
  await page.waitForFunction(() => __sh4d.now === 35);

  await page.selectOption('#song-end', 'stop');
  await page.evaluate(() => { __sh4d.start(); __sh4d.clocks(384 * 20); });
  assert.equal(await page.evaluate(() => __sh4d.heard.reduce((a, h) => a + h[1], 0)), 384 * 7, 'stops at the end of the song');
  await page.waitForFunction(() => __sh4d.now === 35);

  await page.fill('#song-name', '<b>My song'); await page.press('#song-name', 'Tab');
  await page.click('#song-new'); assert.deepEqual(await rows(), []);
  await page.reload(); await page.setInputFiles('#svd', file); await page.waitForSelector('#step-song:not([hidden])');
  await page.selectOption('#song-pick', { label: '<b>My song' });
  assert.equal((await rows()).length, 6, 'songs are remembered');
  assert.deepEqual(errors, []);
  await ctx.close();
}
await browser.close();
console.log('song_page_check passed');
