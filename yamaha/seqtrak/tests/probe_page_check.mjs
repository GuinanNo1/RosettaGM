// Runs the Probe page in headless Chromium against the pretend SEQTRAK (fake-seqtrak.js) and checks
// that it reads everything, shows it, saves a log, and never sends a write.
// Needs the repo root served on port 8765:  python3 -m http.server 8765   (from the repo root)
// Run: node yamaha/seqtrak/tests/probe_page_check.mjs [--shots DIR]
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');   // the globally installed Playwright
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const fakeSrc = readFileSync(new URL('./fake-seqtrak.js', import.meta.url), 'utf8');
const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;

const mock = `${fakeSrc}
(() => {
  const fake = new FakeSeqtrak({ dropRate: 0.1 });
  window.__fake = fake;
  const input = { id: 'in1', name: 'SEQTRAK', onmidimessage: null };
  const output = { id: 'out1', name: 'SEQTRAK', send(data) {
    for (const r of fake.handle(data)) setTimeout(() => input.onmidimessage && input.onmidimessage({ data: Uint8Array.from(r) }), 1);
  } };
  window.__input = input;
  navigator.requestMIDIAccess = async (o) => {
    if (!o || !o.sysex) throw new Error('sysex not asked');
    return { inputs: new Map([['in1', input]]), outputs: new Map([['out1', output]]), onstatechange: null };
  };
})();`;

const browser = await chromium.launch();
for (const scheme of shots ? ['light', 'dark'] : ['light']) {
  const ctx = await browser.newContext({ colorScheme: scheme, viewport: { width: 1280, height: 900 }, deviceScaleFactor: shots ? 2 : 1, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(mock);
  await page.goto('http://localhost:8765/yamaha/seqtrak/probe/');
  await page.click('#enable');
  await page.waitForFunction(() => !document.querySelector('#run').disabled);
  const t0 = Date.now();
  await page.click('#run');
  await page.waitForSelector('#step-results:not([hidden])', { timeout: 120000 });
  const secs = ((Date.now() - t0) / 1000).toFixed(1);

  const text = await page.textContent('#step-results');
  for (const want of ['OS 2.00', 'slot 2', 'Wii-free Funk', 'Ambient Ünïcode', '124', 'Full Concert Grand', 'E.Piano 1', 'House Organ Bass', 'DrumKit', 'C3·100']) {
    assert.ok(text.includes(want), `${scheme}: results show "${want}"`);
  }
  const rows = await page.$$eval('#tracks tbody tr:not(.stk-sub)', (trs) => trs.map((t) => t.children[7].textContent.trim()));
  assert.equal(rows.length, 11);
  assert.deepEqual(rows.map((r) => parseInt(r, 10)), [4, 2, 0, 8, 0, 2, 3, 3, 4, 0, 0], `${scheme}: notes per track`);
  const scenes = await page.$$eval('#scenes tbody tr', (trs) => trs.length);
  assert.equal(scenes, 2, 'two scenes');
  const writes = await page.evaluate(() => window.__fake.writes.length);
  assert.equal(writes, 0, 'no write reached the SEQTRAK');

  // Listen: a sound change on SYNTH 1 shows its preset name.
  await page.click('#listen');
  await page.evaluate(() => { const i = window.__input; [[0xB7, 0, 63], [0xB7, 32, 8], [0xC7, 78]].forEach((d) => i.onmidimessage({ data: Uint8Array.from(d) })); });
  await page.waitForFunction(() => document.querySelector('#heard').textContent.includes('Full Concert Grand'));

  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#save')]);
  const log = JSON.parse(readFileSync(await dl.path(), 'utf8'));
  assert.equal(log.tracks.length, 11); assert.ok(log.raw.length > 200); assert.equal(log.projects.length, 8);
  assert.ok(log.raw.filter((r) => r.dir === 'out').every((r) => /^F0 43 [23]0 |^F0 7E 7F 06 01/.test(r.hex)), 'log: only reads went out');

  if (shots) {
    await page.click('#listen');
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: `${shots}/seqtrak-probe-${scheme}.png`, fullPage: true });
    const ov = await ctx.newPage();
    await ov.goto('http://localhost:8765/yamaha/seqtrak/');
    await ov.screenshot({ path: `${shots}/seqtrakgm-overview-${scheme}.png`, fullPage: true });
    await ov.goto('http://localhost:8765/');
    await ov.locator('.navgroup').first().hover();
    await ov.screenshot({ path: `${shots}/home-menu-${scheme}.png` });
  }
  assert.deepEqual(errors, [], `${scheme}: no page errors`);
  console.log(`${scheme}: read in ${secs} s, ${log.counts.sent} requests, ${log.counts.noReply} unanswered after retries, ${log.raw.length} log lines; no writes`);
  await ctx.close();
}
await browser.close();
console.log('probe_page_check: passed');
