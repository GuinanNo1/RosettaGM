// js/loadstep.js on every page that uses it: i buttons, a drop beside the load box, the wrong kind of file,
// the small box after a load. Repo root on port 8765.
// node tests/loadstep_check.cjs [folder with test files] [screenshot folder]
// The folder may hold song.mid, tracks.circuittrackspack, rhythm.circuitrhythmpack, ep.ppak, SH4d.svd,
// set.ablbundle, project.mxprj; a page whose file isn't there gets only the checks without a load.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const files = process.argv[2] || '';
const out = process.argv[3] || '';
const BASE = 'http://localhost:8765/';
const FIX = { mid: 'song.mid', circuittrackspack: 'tracks.circuittrackspack', circuitrhythmpack: 'rhythm.circuitrhythmpack', ppak: 'ep.ppak', svd: 'SH4d.svd', ablbundle: 'set.ablbundle', mxprj: 'project.mxprj' };
const ROOT = path.join(__dirname, '..');
const pages = fs.readdirSync(ROOT).flatMap((a) => (fs.existsSync(path.join(ROOT, a, 'index.html')) && !a.startsWith('.') ? fs.readdirSync(path.join(ROOT, a)).flatMap((b) => {
  const d = path.join(ROOT, a, b);
  return fs.statSync(d).isDirectory() ? fs.readdirSync(d).map((c) => `${a}/${b}/${c}/`).filter((p) => fs.existsSync(path.join(ROOT, p, 'index.html')) && /js\/loadstep\.js/.test(fs.readFileSync(path.join(ROOT, p, 'index.html'), 'utf8'))) : [];
}) : []));
let failed = 0;
const check = (ok, what) => { if (!ok) { failed++; console.log(`FAIL ${what}`); } };

// A drop on the page's title, as a real one: dragover, then drop, with the file's bytes.
const dropBeside = (p, name, bytes) => p.evaluate(({ name, b64 }) => {
  const raw = atob(b64), u8 = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) u8[i] = raw.charCodeAt(i);
  const dt = new DataTransfer(); dt.items.add(new File([u8], name));
  const at = document.querySelector('h1');
  for (const t of ['dragover', 'drop']) {
    const e = new DragEvent(t, { bubbles: true, cancelable: true, dataTransfer: dt });
    at.dispatchEvent(e);
    if (!e.defaultPrevented) return false;
  }
  return true;
}, { name, b64: Buffer.from(bytes).toString('base64') });

// A real drag of files or folders from the computer (DevTools), on the page's title.
async function dragIn(p, paths) {
  const cdp = await p.context().newCDPSession(p);
  await p.evaluate(() => scrollTo(0, 0));
  const r = await p.locator('h1').boundingBox();
  for (const type of ['dragEnter', 'dragOver', 'drop']) await cdp.send('Input.dispatchDragEvent', { type, x: r.x + 20, y: r.y + r.height / 2, data: { items: [], files: paths, dragOperationsMask: 1 } });
}
// Blank S-1 patterns, as a BACKUP folder.
async function s1Backup(p) {
  const texts = await p.evaluate(async () => { const m = await import('/roland/aira/js/s1-pattern.js'); return [0, 1, 2].map((i) => m.writePattern(m.blankPattern(i))); });
  const dir = path.join(fs.mkdtempSync(path.join(require('os').tmpdir(), 's1-')), 'BACKUP');
  fs.mkdirSync(dir);
  texts.forEach((t, i) => fs.writeFileSync(path.join(dir, `S1_PTN1-0${i + 1}.PRM`), t));
  return dir;
}

async function run(ctx, page) {
  const p = await ctx.newPage(), errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('response', (r) => { if (r.status() >= 400 && r.url().startsWith(BASE)) errors.push(`${r.status()} ${r.url()}`); });
  await p.goto(BASE + page);
  await p.waitForTimeout(700);
  const name = page.split('/')[2], shot = async (what) => { if (out) await p.screenshot({ path: path.join(out, `${name}-${what}.png`), fullPage: true }); };
  const boxes = await p.$$eval('label.drop', (l) => l.filter((b) => b.getClientRects().length).map((b) => ({ id: b.id, exts: b.querySelector('input').accept.toLowerCase().match(/\.[a-z0-9]+/g)?.map((e) => e.slice(1)) ?? [] })));
  let loaded = 0;
  if (boxes.length) {
    // the wrong kind
    const all = boxes.flatMap((b) => b.exts);
    // (a page whose box takes any file says itself what is wrong with one)
    const wrong = all.length && ['ppak', 'mid', 'svd'].find((e) => !all.includes(e));
    if (wrong) {
    check(await dropBeside(p, `my.${wrong}`, 'x'), `${name}: a drop beside the box is taken by the page`);
    await p.waitForTimeout(400);
    const msg = await p.locator('.droperr:visible').innerText().catch(() => '');
    check(/doesn't take\. It opens in /.test(msg), `${name}: wrong kind (${msg})`);
    if (name === 'midi2maschine') console.log(`     "${msg}"`);
    await dropBeside(p, 'a recording.wav', 'x');
    check(/sound recording/.test(await p.locator('.droperr:visible').innerText()), `${name}: a sound file`);
    }
    // the right kinds, each beside its box
    for (const b of boxes) {
      const ext = b.exts.find((e) => FIX[e] && files && fs.existsSync(path.join(files, FIX[e])));
      if (!ext) continue;
      check(await dropBeside(p, FIX[ext], fs.readFileSync(path.join(files, FIX[ext]))), `${name}: drop ${FIX[ext]}`);
      const ok = await p.waitForSelector(`#${b.id}.done`, { timeout: 40000 }).then(() => true, () => false);
      check(ok, `${name}: ${FIX[ext]} loaded (${await p.locator('.status:visible').allInnerTexts()})`);
      if (!ok) continue;
      loaded++;
      check((await p.locator(`#${b.id}`).innerText()).includes(FIX[ext]), `${name}: the box shows the file's name`);
      check((await p.locator(`#${b.id}`).boundingBox()).height < 70, `${name}: the box is small after a load`);
      check(await p.locator('.droperr:visible').count() === 0, `${name}: the message is gone`);
    }
    await p.waitForTimeout(500);
    await shot('loaded');
  }
  // the S-1 pages, which take a folder or many small files (Tracker2m8's folders: dirtywave/m8/tests/t2m8_page_check.cjs)
  if (/^roland\/aira\/s1/.test(page) && await p.locator('[data-drop]').count()) {
    const said = () => p.locator('[data-drop] .status').innerText(), dir = await s1Backup(p);
    await dragIn(p, [path.join(ROOT, 'favicon.svg')]); await p.waitForTimeout(400);
    check(/No S-1 pattern files/.test(await said()), `${name}: a file that isn't a pattern (${await said()})`);
    await dropBeside(p, 'my.mid', 'x'); await p.waitForTimeout(400);
    check(/is a MIDI file, which this step doesn't take\. It opens in /.test(await p.locator('.droperr:visible').innerText()), `${name}: wrong kind`);
    await dragIn(p, [dir]); await p.waitForTimeout(600);
    check(/^Loaded 3 pattern files/.test(await said()), `${name}: a dropped folder (${await said()})`);
    check(await p.locator('.droperr:visible').count() === 0, `${name}: the message is gone`);
    await dragIn(p, fs.readdirSync(dir).slice(0, 2).map((f) => path.join(dir, f))); await p.waitForTimeout(600);
    check(/^Loaded 2 pattern files/.test(await said()), `${name}: dropped files (${await said()})`);
  }
  // every i button shows its text, and nothing meant for one is left on the page
  for (const mode of ['simple', 'advanced']) {
    if (mode === 'advanced') { if (!await p.locator('#advanced').count()) break; await p.check('#advanced'); }
    const btns = p.locator('.infobtn:visible');
    for (let i = 0; i < await btns.count(); i++) {
      await btns.nth(i).scrollIntoViewIfNeeded();
      await btns.nth(i).click();
      const pop = p.locator('.infopop:visible');
      const text = await pop.count() === 1 ? (await pop.innerText()).trim() : '';
      check(text.length > 40, `${name}: ${mode} ${await btns.nth(i).getAttribute('aria-label')} shows its help`);
      const r = text && await pop.boundingBox();
      check(!r || (r.x >= 0 && r.x + r.width <= p.viewportSize().width), `${name}: the help fits the window`);
      if (text.length > 900) console.log(`     long help in ${name}, ${await btns.nth(i).getAttribute('aria-label')}: ${text.length}`);
      await p.keyboard.press('Escape');
      check(await pop.count() === 0, `${name}: Esc closes it`);
    }
    if (mode === 'simple') console.log(`ok   ${name}: ${boxes.length} box(es), ${loaded} loaded, ${await btns.count()} i buttons`);
  }
  check(await p.locator('.tip:visible').count() === 0, `${name}: no help left on the page`);
  check(errors.length === 0, `${name}: page errors ${errors.join(' | ')}`);
  await p.close();
}

(async () => {
  if (out) fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1100, height: 900 } });
  const only = process.env.PAGE;
  const list = pages.filter((x) => !only || x.includes(only));
  await Promise.all([0, 1, 2].map(async (k) => { for (let i = k; i < list.length; i += 3) await run(ctx, list[i]).catch((e) => { failed++; console.log(`FAIL ${list[i]}: ${e.message.split('\n')[0]}`); }); }));
  await b.close();
  console.log(failed ? `${failed} failed` : `all ${list.length} pages passed`);
  process.exit(failed ? 1 : 0);
})();
