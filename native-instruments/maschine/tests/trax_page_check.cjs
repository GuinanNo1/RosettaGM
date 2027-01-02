// Circuit2Maschine in a browser: the TraxVST choice and its download, then back to the samples.
//   node native-instruments/maschine/tests/trax_page_check.cjs <pack> [folder from trax_check.mjs --out]      (repo root on port 8765)
// With a folder, its project.mxprj is replaced by the browser's download: run trax_project_check.py <folder> next.
const { chromium } = require('playwright');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const [file, out] = process.argv.slice(2);
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1180, height: 900 } });
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await p.goto('http://localhost:8765/native-instruments/maschine/circuit2maschine/');
  await p.setInputFiles('#file', file);
  await p.waitForSelector('#step-groups:not([hidden])');
  assert(await p.isChecked('#how input[value=samples]'), 'samples are the default');
  const samples = await p.locator('#map tbody tr').count();
  await p.check('#how input[value=trax]');
  const [d] = await Promise.all([p.waitForEvent('download'), p.click('#build')]);
  assert(d.suggestedFilename().endsWith('.mxprj'), d.suggestedFilename());
  if (out) {
    await d.saveAs(`${out}/project.mxprj`);
    const want = JSON.parse(fs.readFileSync(`${out}/project.json`));
    fs.writeFileSync(`${out}/project.json`, JSON.stringify({ ...want, name: d.suggestedFilename().slice(0, -6) }));   // the page names it after the project
  }
  console.log(d.suggestedFilename(), '|', await p.locator('#build-status').innerText());
  await p.check('#how input[value=samples]');
  assert.equal(await p.locator('#map tbody tr').count(), samples);
  const [z] = await Promise.all([p.waitForEvent('download', { timeout: 60000 }), p.click('#build')]);
  assert(z.suggestedFilename().endsWith('.zip'), z.suggestedFilename());
  console.log(z.suggestedFilename(), '|', await p.locator('#build-status').innerText());
  assert.deepEqual(errors.filter((e) => !/favicon|ERR_CERT|net::/.test(e)), []);
  await b.close();
  console.log('ok');
})().catch((e) => { console.error(e); process.exit(1); });
