// Runs the MIDI2Seqtrak and Tracks2Seqtrak pages in headless Chromium against the pretend SEQTRAK
// (fake-seqtrak.js): load a song, change a sound, read the project list, write into slot 4, check the fake.
// Needs the repo root served on port 8765:  python3 -m http.server 8765   (from the repo root)
// Run: node yamaha/seqtrak/tests/stk_write_page_check.mjs [--shots DIR]
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { writeSMF } from '../../../novation/circuit/js/midiwrite.js';
import { demoSong } from './demo-song.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const fakeSrc = readFileSync(new URL('./fake-seqtrak.js', import.meta.url), 'utf8');
const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
const dir = mkdtempSync(join(tmpdir(), 'stkw-'));
const midiFile = join(dir, 'Demo song.mid');
writeFileSync(midiFile, writeSMF(demoSong()));
const packFile = new URL('../../../novation/circuit/undefined/ui.circuittrackspack', import.meta.url).pathname;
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
for (const [tool, file] of [['midi2seqtrak', midiFile], ['tracks2seqtrak', packFile]]) {
  for (const scheme of shots ? ['light', 'dark'] : ['light']) {
    const ctx = await browser.newContext({ colorScheme: scheme, viewport: { width: 1280, height: 900 }, deviceScaleFactor: shots ? 2 : 1, acceptDownloads: true });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
    await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());   // no font server in tests
    await page.addInitScript(mock);
    await page.goto(`http://localhost:8765/yamaha/seqtrak/${tool}/`);
    await page.setInputFiles('#file', file);
    await page.waitForSelector('#step-plan:not([hidden])');
    const rows = await page.$$eval('#tracks tbody tr', (trs) => trs.length);
    assert.ok(rows >= 4, `${tool}: ${rows} SEQTRAK tracks listed`);
    // Search the first track's sounds and pick the second match.
    await page.fill('#tracks input[data-q="0"]', 'kick');
    const opts = await page.$$eval('#tracks select[data-sound="0"] option', (os) => os.map((o) => o.value));
    assert.ok(opts.length > 5, `${tool}: search keeps kick sounds (${opts.length})`);
    await page.selectOption('#tracks select[data-sound="0"]', opts[1]);
    // Song grid: mute KICK in scene 2, then play the preview.
    await page.click('#grid button[data-cell="1:0"]');
    assert.ok(await page.$eval('#grid button[data-cell="1:0"]', (b) => b.classList.contains('off')), `${tool}: cell muted`);
    await page.click('#play');
    await page.waitForFunction(() => /^Scene \d+ of/.test(document.querySelector('#play-status').textContent), null, { timeout: 30000 });
    if (shots) await page.screenshot({ path: `${shots}/${tool}-0.1-grid-${scheme}.png`, fullPage: true, clip: await page.$eval('#grid', (e) => { const r = e.getBoundingClientRect(); return { x: 0, y: r.top + scrollY - 190, width: 1280, height: r.height + 210 }; }) });
    await page.click('#play');
    assert.equal(await page.textContent('#play'), '▶ Play preview', `${tool}: preview stops`);
    if (shots) await page.screenshot({ path: `${shots}/${tool}-0.1-plan-${scheme}.png`, fullPage: true, clip: await page.$eval('#step-plan', (e) => { const r = e.getBoundingClientRect(); return { x: 0, y: r.top + scrollY - 10, width: 1280, height: Math.min(r.height + 20, 1400) }; }) });
    await page.click('#enable');
    await page.click('#list');
    await page.waitForFunction(() => !document.querySelector('#slot').disabled);
    await page.selectOption('#slot', '3');
    assert.ok(await page.isDisabled('#write'), 'write waits for the tick');
    await page.check('#sure');
    await page.click('#write');
    await page.waitForFunction(() => /^(Done|Stopped)/.test(document.querySelector('#run-status').textContent), null, { timeout: 300000 });
    const statusText = await page.textContent('#run-status');
    assert.ok(statusText.startsWith('Done'), `${tool}: ${statusText}`);
    const st = await page.evaluate(() => ({ cur: window.__fake.current, writes: window.__fake.writes.length, saved: window.__fake.saved, sound0: window.__fake.sounds[0], mute: window.__fake.scenes[1].m[0], other: window.__fake.scenes[0].m[0] }));
    assert.ok(st.mute === 1 && st.other === 0, `${tool}: KICK muted in scene 2 only`);
    assert.equal(st.writes, 0, `${tool}: nothing outside the write whitelist`);
    assert.equal(st.cur, 3, `${tool}: on project 4`);
    assert.equal(st.saved, 1, `${tool}: saved`);
    assert.equal(st.sound0 + 1, +opts[1], `${tool}: KICK got the picked sound`);
    if (shots) await page.screenshot({ path: `${shots}/${tool}-0.1-write-${scheme}.png`, fullPage: true, clip: await page.$eval('#step-connect', (e) => { const r = e.getBoundingClientRect(); return { x: 0, y: r.top + scrollY - 10, width: 1280, height: 900 }; }) });
    assert.deepEqual(errors, [], `${tool}: no page errors`);
    console.log(`${tool} (${scheme}): ${rows} tracks, ${statusText}`);
    await ctx.close();
  }
}
await browser.close();
console.log('stk_write_page_check: passed');
