// js/filepick.js on every page with a file input: an iPad's picker isn't limited to endings iOS doesn't know,
// a computer keeps the filter, and both DECKs open a pack renamed to .zip. Repo root on port 8765.
// node tests/filepick_check.cjs   (WHO=Mac runs only that one; iPads are imitated in Chromium; the picker itself needs a real one)
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..'), BASE = 'http://localhost:8765/';
const pages = execSync("git grep -lE '<input[^>]*type=\"file\"' -- '*.html'", { cwd: ROOT, encoding: 'utf8' }).trim().split('\n');
const UA = {
  computer: {},
  'iPad Chrome': { userAgent: 'Mozilla/5.0 (iPad; CPU OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/140.0.0.0 Mobile/15E148 Safari/604.1', hasTouch: true },
  'iPad as a Mac': { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15', hasTouch: true },
};
const OK = ['zip', 'mid', 'wav', 'aif', 'aiff', 'flac', 'mp3', 'ogg', 'm4a'];
const exts = (a) => (a ?? '').toLowerCase().match(/\.[a-z0-9]+/g)?.map((e) => e.slice(1)) ?? [];
let failed = 0;
const check = (ok, what) => { if (!ok) { failed++; console.log(`FAIL ${what}`); } };
(async () => {
  const b = await chromium.launch();
  for (const [who, opt] of Object.entries(UA).filter(([k]) => k.includes(process.env.WHO ?? ''))) {
    const ctx = await b.newContext(opt);
    if (opt.hasTouch) await ctx.addInitScript(() => Object.defineProperty(navigator, 'maxTouchPoints', { get: () => 5 }));   // as an iPad; Chromium says 1
    let off = 0;
    const one = async (page) => {
      const p = await ctx.newPage(), errors = [];
      p.on('pageerror', (e) => errors.push(e.message));
      await p.goto(BASE + page);
      await p.waitForTimeout(400);
      const now = await p.$$eval('input[type=file]', (l) => l.map((i) => ({ id: i.id, accept: i.getAttribute('accept'), kept: i.dataset.accept })));
      const html = fs.readFileSync(path.join(ROOT, page), 'utf8');
      for (const i of now) {
        const was = new RegExp(`<input[^>]*id="${i.id}"[^>]*>`).exec(html)?.[0].match(/accept="([^"]*)"/)?.[1] ?? null;
        if (who === 'computer' || exts(was).every((e) => OK.includes(e))) check(i.accept === was, `${who}, ${page} #${i.id}: accept is ${i.accept}, was ${was}`);
        else { check(i.accept === null && i.kept === was, `${who}, ${page} #${i.id}: still limited to ${i.accept}`); off++; }
      }
      check(!errors.length, `${who}, ${page}: ${errors.join(' | ')}`);
      await p.close();
    };
    await Promise.all([0, 1, 2, 3].map(async (k) => { for (let i = k; i < pages.length; i += 4) await one(pages[i]); }));
    for (const [deck, file] of [['tracksdeck', 'tracksgm/TracksGM_v1.circuittrackspack'], ['rhythmdeck', 'rhythmgm/RhythmLatinGM.circuitrhythmpack']]) {
      const buffer = fs.readFileSync(path.join(ROOT, 'novation/circuit', file));
      await Promise.all([path.basename(file), 'renamed.zip'].map(async (name) => {
        const p = await ctx.newPage();   // one each: the "Opened" message stays in the page
        await p.goto(`${BASE}novation/circuit/${deck}/`);
        await p.waitForTimeout(1500);
        check(!/Opened "/.test(await p.evaluate(() => document.body.textContent)), `${who}, ${deck}: nothing opened yet`);
        const [pick] = await Promise.all([p.waitForEvent('filechooser'), p.click('#pack-open')]);
        await pick.setFiles({ name, mimeType: '', buffer });
        check(await p.waitForFunction(() => /Opened "/.test(document.body.textContent), null, { timeout: 20000 }).then(() => true, () => false), `${who}, ${deck}: opens ${name}`);
        await p.close();
      }));
    }
    // a wrong file, now that the picker offers it, still gets its message
    const w = await ctx.newPage();
    await w.goto(`${BASE}novation/circuit/circuit2midi/`);
    await w.waitForTimeout(500);
    await w.setInputFiles('#file', { name: 'my.ppak', mimeType: '', buffer: Buffer.from('x') });
    check(await w.waitForSelector('.droperr:visible', { timeout: 5000 }).then(() => true, () => false), `${who}: message for a wrong file`);
    await w.close();
    console.log(`${who}: ${pages.length} pages, ${off} inputs opened up`);
    await ctx.close();
  }
  await b.close();
  console.log(failed ? `${failed} failed` : 'all passed');
  process.exit(failed ? 1 : 0);
})();
