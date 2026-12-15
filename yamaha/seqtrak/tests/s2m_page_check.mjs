// Runs the Seqtrak2MIDI page in headless Chromium against the pretend SEQTRAK (fake-seqtrak.js): reads,
// shows the tracks, saves a MIDI file, and leaves every track on the pattern it started on.
// Needs the repo root served on port 8765:  python3 -m http.server 8765   (from the repo root)
// Run: node yamaha/seqtrak/tests/s2m_page_check.mjs [--shots DIR]
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const fakeSrc = readFileSync(new URL('./fake-seqtrak.js', import.meta.url), 'utf8');
const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
const mock = `${fakeSrc}
(() => {
  const fake = new FakeSeqtrak({ dropRate: 0.03 });
  window.__fake = fake;
  const input = { id: 'in1', name: 'SEQTRAK', onmidimessage: null };
  const output = { id: 'out1', name: 'SEQTRAK', send(data) {
    for (const r of fake.handle(data)) setTimeout(() => input.onmidimessage && input.onmidimessage({ data: Uint8Array.from(r) }), 1);
  } };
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
  await page.goto('http://localhost:8765/yamaha/seqtrak/seqtrak2midi/');
  await page.click('#enable');
  await page.waitForFunction(() => !document.querySelector('#run').disabled);
  const t0 = Date.now();
  await page.click('#run');
  await page.waitForSelector('#step-save:not([hidden])', { timeout: 180000 });
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  const text = await page.textContent('#step-results');
  for (const want of ['Wii-free Funk', '124', 'Full Concert Grand', '1 Acoustic Grand Piano', '5 Electric Piano 1', 'Drums: 36 Bass Drum 1', 'Drum kit keys', 'Scene 2']) assert.ok(text.includes(want), `${scheme}: shows "${want}"`);
  const st = await page.evaluate(() => ({ sel: window.__fake.sel, start: window.__fake.start, writes: window.__fake.writes.length }));
  assert.deepEqual(st.sel, st.start, 'every track back on its pattern');
  assert.equal(st.writes, 0, 'no write but Pattern Select');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#save')]);
  const bytes = readFileSync(await dl.path());
  assert.equal(bytes.slice(0, 4).toString(), 'MThd');
  assert.ok(/Seqtrak2MIDI 0\.1\.mid$/.test(dl.suggestedFilename()), dl.suggestedFilename());
  assert.deepEqual(errors, [], `${scheme}: no page errors`);
  if (shots) await page.screenshot({ path: `${shots}/seqtrak2midi-0.1-${scheme}.png`, fullPage: true });
  console.log(`${scheme}: read in ${secs} s, ${bytes.length}-byte MIDI file`);
  await ctx.close();
}
await browser.close();
console.log('s2m_page_check passed');
