// SH4dDECK drum grid: core edits, then the page in headless Chromium. Repo root served on port 8765.
// Run: node roland/sh-4d/tests/drum_grid_check.mjs <SH4d.svd with a chain at 3-04> [--shots DIR]
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { readSvd, readPattern, setHit, REC } from '../js/sh4d-core.js';
const file = process.argv[2], shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (!file) { console.log('usage: node roland/sh-4d/tests/drum_grid_check.mjs <SH4d.svd> [--shots DIR]'); process.exit(1); }

const svd = readSvd(readFileSync(file)), orig = svd.u8.slice(), S = 35;
const at = (step) => readPattern(svd, S).parts[4].steps[step].map((h) => h.note);
const step = readPattern(svd, S).parts[4].steps.findIndex((s) => s.length && !s.some((h) => h.note === 50));
const had = at(step), diff = () => [...svd.u8.keys()].filter((i) => svd.u8[i] !== orig[i]);
assert.ok(setHit(svd, S, step, 50, 90));
assert.deepEqual(at(step).sort(), [...had, 50].sort());
assert.ok(diff().every((i) => i >= svd.base + S * REC && i < svd.base + (S + 1) * REC) && diff().length <= 4, 'only that hit changes');
assert.ok(setHit(svd, S, step, 50, 40)); assert.equal(readPattern(svd, S).parts[4].steps[step].find((h) => h.note === 50).vel, 40);
assert.ok(setHit(svd, S, step, had[0], null)); assert.deepEqual(at(step).sort(), [...had.slice(1), 50].sort(), 'removing leaves the others');
for (let n = 36; at(step).length < 8; n++) setHit(svd, S, step, n, 80);
assert.equal(setHit(svd, S, step, 62, 80), false, 'a full step takes no more');

const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch();
for (const scheme of shots ? ['light', 'dark'] : ['light']) {
  const page = await (await browser.newContext({ colorScheme: scheme, viewport: { width: 1280, height: 900 }, deviceScaleFactor: shots ? 2 : 1 })).newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('http://localhost:8765/roland/sh-4d/sh4ddeck/');
  await page.setInputFiles('#svd', file);
  await page.waitForSelector('#dg-grid .dg-cell');
  await page.locator('#groups .proj', { hasText: '3-04 →' }).click();
  await page.check('#dg-all');
  assert.equal(await page.locator('#dg-grid .dg-pad').count(), 27);
  const c = (s, n = 50) => page.locator(`#dg-grid [data-n="${n}"][data-s="${s}"]`);
  const on = async (s, n) => (await c(s, n).getAttribute('class')).split(' ').includes('on');
  const saved = () => page.textContent('#save-status');
  assert.equal(await on(2), false);
  await c(2).dblclick(); assert.equal(await on(2), true, 'a double-click on an empty step only adds');
  await page.waitForTimeout(450);
  await c(2).click(); assert.equal(await on(2), true, 'click on a hit selects it');
  assert.match(await page.textContent('#dg-sel'), /step 3$/);
  await page.fill('#dg-velout', '55'); await page.press('#dg-velout', 'Tab');
  assert.match(await c(2).getAttribute('aria-label'), /velocity 55/);
  await page.waitForTimeout(450);
  await c(2).dblclick(); assert.equal(await on(2), false, 'double-click removes');
  await page.click('#dg-undo'); assert.equal(await on(2), true, 'undo');
  await page.click('#dg-undo'); await page.click('#dg-undo'); assert.equal(await on(2), false, 'back to the start');
  await c(5).focus(); await page.keyboard.press('ArrowRight'); await page.keyboard.press('Enter'); assert.equal(await on(6), true);
  await page.keyboard.press('Delete'); assert.equal(await on(6), false, 'keys');
  await page.click('#dg-next'); assert.match(await page.textContent('#dg-name'), /^3-05/);
  await c(1).click();
  assert.match(await saved(), /3-05/);
  await page.locator('#rolls .sh-pat').nth(2).click(); assert.match(await page.textContent('#dg-name'), /^3-06/, 'follows the pattern picked above');
  await page.click('#dg-loop'); await page.waitForSelector('#dg-grid .now'); 
  assert.equal(await page.textContent('#dg-loop'), 'Stop');
  await page.uncheck('#dg-all');
  if (shots) { await page.locator('#dg-grid .dg-cell.on').nth(3).click(); await page.waitForTimeout(200);
    for (const [w, tag] of [[1280, ''], [390, 'phone-']]) { await page.setViewportSize({ width: w, height: 900 }); await page.locator('h3', { hasText: 'Drum grid' }).evaluate((e) => window.scrollTo(0, e.getBoundingClientRect().top + scrollY - 60)); await page.screenshot({ path: `${shots}/sh4ddeck-0.5-grid-${tag}${scheme}.png` }); } }
  await page.click('#dg-loop'); assert.equal(await page.locator('#dg-grid .now').count(), 0);
  assert.deepEqual(errors, []);
}
await browser.close();
console.log('drum_grid_check passed');
