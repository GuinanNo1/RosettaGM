// RhythmDECK 0.9 in a real browser: the Samples list. Load audio files, move by drag, copy, cut and
// paste, delete with a replacement, rename, undo, reload the page, Download pack and read it back.
// Needs `python3 -m http.server 8765` running in the repo root.
// node tests/ui_rhythmdeck_samples.cjs <pack.circuitrhythmpack with a project> [out dir]
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const pack = process.argv[2], out = process.argv[3] || '/tmp/rhythmdeck-samples';
if (!pack) { console.log('usage: node tests/ui_rhythmdeck_samples.cjs <pack> [out dir]'); process.exit(2); }
fs.mkdirSync(out, { recursive: true });
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };

// A stereo 44.1 kHz test tone, `sec` long.
function tone(sec) {
  const n = Math.round(sec * 44100), b = Buffer.alloc(44 + n * 4);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 4, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22);
  b.writeUInt32LE(44100, 24); b.writeUInt32LE(176400, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) { const v = Math.round(12000 * Math.sin(i * 0.0627)); b.writeInt16LE(v, 44 + i * 4); b.writeInt16LE(v, 46 + i * 4); }
  return b;
}

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1440, height: 950 }, deviceScaleFactor: 2, acceptDownloads: true });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  const ready = () => p.waitForFunction(() => window.rhythmdeck?.proj.loaded, null, { timeout: 20000 });
  await p.goto('http://localhost:8765/novation/circuit/rhythmdeck/');
  await ready();
  await p.setInputFiles('#file-pack', pack);
  await p.waitForFunction((n) => rhythmdeck.S.pack.fileName === n && rhythmdeck.proj.loaded, path.basename(pack), { timeout: 20000 });
  check(await p.isHidden('#samplebar'), 'the sample buttons are hidden in the Projects list');
  await p.selectOption('#list-kind', 'samples');
  const row = (i) => p.locator(`li[data-sample="${i}"]`);
  const settle = () => p.waitForTimeout(250);
  // The open project's hits as the bytes they play (length and a checksum), so numbers don't matter.
  await p.evaluate(() => {
    const sums = new WeakMap();
    window.sumOf = (x) => { if (!x) return 'none'; if (!sums.has(x)) { let a = 1, c = 0; for (const v of x) { a = (a + v) % 65521; c = (c + a) % 65521; } sums.set(x, `${x.length}:${c}:${a}`); } return sums.get(x); };
    window.heard = () => { const { S, proj } = rhythmdeck; return proj.proj.patterns.map((pats, t) => pats.map((pt) => pt.steps.map((s) => (s.mask ? sumOf(S.pack.bank.get(s.sample === 255 ? proj.proj.defaultSamples[t] : s.sample).bytes) : '-')).join()).join('/')).join('//'); };
    window.slotSum = (i) => sumOf(rhythmdeck.S.pack.bank.get(i).bytes);
  });
  const heard = () => p.evaluate(() => heard());
  const sum = (i) => p.evaluate((n) => slotSum(n), i);
  const before = await heard();
  const { used, empties } = await p.evaluate(() => { const k = rhythmdeck.S.pack.bank; return { used: [...k.users().keys()].filter((i) => k.has(i)).sort((x, y) => x - y), empties: Array.from({ length: 128 }, (_, i) => i).filter((i) => !k.has(i)) }; });
  const [a, c] = used, [e1, e2, e3] = empties;

  // An unsaved step edit first, so the moves must follow it too.
  await p.evaluate(() => { const { proj } = rhythmdeck; proj.mark(); proj.toggleHit(0, 7, 31, proj.defaultSample(0), 100); });
  const edited = await heard();

  const sa = await sum(a), sc = await sum(c);
  await row(a).click();
  check(await p.evaluate((i) => rhythmdeck.S.playingSample === i || rhythmdeck.S.slot === i, a), 'a click chooses and plays a sample');
  await row(a).dragTo(row(c));
  await settle();
  check(await sum(c) === sa && await sum(a) === sc && await heard() === edited, `dragging ${a + 1} onto ${c + 1} swaps them; the open project, with its unsaved edit, plays the same`);
  check(await p.evaluate(() => rhythmdeck.proj.song.tracks.every((t) => t.defaultSample == null || !rhythmdeck.S.pack.bank.has(t.defaultSample) || rhythmdeck.proj.player.drumBuffers.has(`s${t.defaultSample}`))), 'the player has the moved samples');
  await p.evaluate(() => { rhythmdeck.proj.undo(); });
  check(await heard() === before, 'undoing the step edit after the swap keeps the right samples');

  // Cut and paste to an empty slot with the keys.
  await row(c).click();
  await p.keyboard.press('Control+x');
  await row(e1).click();
  await p.keyboard.press('Control+v');
  await settle();
  check(await sum(e1) === sa && await sum(c) === 'none' && await heard() === before, `cut and paste moves ${c + 1} to empty slot ${e1 + 1}, the project follows`);

  // Copy, paste: the projects stay on the first one.
  await p.keyboard.press('Control+c');
  await row(e2).click();
  await p.click('#smp-paste');
  await settle();
  check(await sum(e2) === sa && await sum(e1) === sa && await heard() === before, `copy and paste into ${e2 + 1}`);

  // Load two files: the first into the chosen slot, the second into the next empty one.
  await row(e3).click();
  await p.setInputFiles('#file-sample', [{ name: 'My_Long Test Tone.wav', mimeType: 'audio/wav', buffer: tone(1) }, { name: 'too long.wav', mimeType: 'audio/wav', buffer: tone(33) }, { name: 'not audio.wav', mimeType: 'audio/wav', buffer: Buffer.from('hello') }]);
  await p.waitForFunction((i) => rhythmdeck.S.pack.bank.has(i), e3, { timeout: 15000 });
  await settle();
  const loaded = await p.evaluate((i) => { const k = rhythmdeck.S.pack.bank, w = k.get(i).bytes, v = new DataView(w.buffer, w.byteOffset); return { name: k.get(i).name, sec: k.seconds(i), ch: v.getUint16(22, true), rate: v.getUint32(24, true), bits: v.getUint16(34, true), next: k.seconds(rhythmdeck.S.slot), toast: document.querySelector('#toast').textContent }; }, e3);
  check(Math.abs(loaded.sec - 1) < 0.001 && loaded.ch === 1 && loaded.rate === 48000 && loaded.bits === 16 && loaded.name.length <= 16, `a stereo 44.1 kHz file becomes 48 kHz mono 16-bit (${JSON.stringify(loaded)})`);
  check(loaded.next === 32 && /cut to 32 s/.test(loaded.toast) && /could not read not audio/.test(loaded.toast), 'a 33 s file is cut to 32 s and an unreadable one is named');

  // Rename.
  await row(e3).click();
  await p.keyboard.press('F2');
  await p.fill('#dlg input', 'Tone One');
  await p.click('#dlg-ok');
  await settle();
  check(await row(e3).locator('.nm').textContent() === 'Tone One', 'rename');

  // Delete one in use, with another in its place; undo.
  await row(e1).click();
  await p.keyboard.press('Delete');
  await p.waitForSelector('#dlg[open]');
  check(/played by project/.test(await p.textContent('#dlg-body')), 'deleting a sample in use names its projects');
  await p.screenshot({ path: path.join(out, 'delete.png') });
  await p.selectOption('#dlg select', String(e3));
  await p.click('#dlg-ok');
  await settle();
  const tone1 = await sum(e3);
  check(await sum(e1) === 'none' && await heard() === before.split(sa).join(tone1), 'its steps play the sample picked instead');
  await p.keyboard.press('Control+z');
  await settle();
  check(await sum(e1) === sa && await heard() === before, 'Ctrl+Z in the list brings it back');
  await p.screenshot({ path: path.join(out, 'samples.png') });

  // Playing while samples move.
  await p.evaluate(() => rhythmdeck.proj.play());
  await row(e1).dragTo(row(c));
  await settle();
  check(await p.evaluate(() => rhythmdeck.proj.playing) && await heard() === before, 'a move while playing keeps playing');
  await p.evaluate(() => rhythmdeck.proj.stop());
  await p.click('#smp-undo');
  await settle();

  // A reload carries it over.
  const kept = await p.evaluate(() => Array.from({ length: 128 }, (_, i) => rhythmdeck.S.pack.bank.get(i).name).join('|'));
  await p.reload();
  await ready();
  const again = await p.evaluate(() => {
    const { S, proj } = rhythmdeck;
    return { names: Array.from({ length: 128 }, (_, i) => S.pack.bank.get(i).name).join('|'), saved: S.pack.savedProjects.size, waiting: S.pack.samplesWaiting, slots: [...S.pack.bank.users().keys()].filter((i) => S.pack.bank.has(i)).length, slot: proj.entry.slot };
  });
  check(again.names === kept && again.waiting && again.saved === 0 && again.slots === used.length, `a reload keeps the samples and the renumbered projects (${again.slots} samples in use)`);

  // Download pack, read back with the site's modules.
  await p.click('#pack-save');
  check(/Send the whole pack/.test(await p.textContent('#dlg-body')), 'Download pack says to send the whole pack');
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#dlg-ok')]);
  const file = path.join(out, 'out.circuitrhythmpack');
  await dl.saveAs(file);
  await p.setInputFiles('#file-pack', file);
  await p.waitForFunction(() => rhythmdeck.S.pack.fileName === 'out.circuitrhythmpack' && rhythmdeck.proj.loaded, null, { timeout: 20000 });
  const back = await p.evaluate(() => { const { S, proj } = rhythmdeck; const k = S.pack.bank; return proj.proj.patterns.map((pats, t) => pats.map((pt) => pt.steps.map((s) => { if (!s.mask) return '-'; const x = k.get(s.sample === 255 ? proj.proj.defaultSamples[t] : s.sample).bytes; if (!x) return 'none'; let a = 1, c = 0; for (const v of x) { a = (a + v) % 65521; c = (c + a) % 65521; } return `${x.length}:${c}:${a}`; }).join()).join('/')).join('//'); });
  check(back === before, 'the downloaded pack plays the same samples as the original');
  check(!errors.length, `no page errors${errors.length ? `: ${errors.join(' | ')}` : ''}`);
  await b.close();
  console.log(failed ? `${failed} failed` : 'all passed');
  process.exit(failed ? 1 : 0);
})();
