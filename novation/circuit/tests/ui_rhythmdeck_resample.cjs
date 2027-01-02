// RhythmDECK 0.14 in a real browser: record a track's pattern, chain or scene, edit it, save it to a slot.
// Checks the audio too: a recording played back at velocity 127 on a plain track is the recording again.
// Needs `python3 -m http.server 8765` running in the repo root.
// node tests/ui_rhythmdeck_resample.cjs <pack.circuitrhythmpack with a project> [out dir] [light|dark]
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const pack = process.argv[2], out = process.argv[3] || '/tmp/rhythmdeck-resample', scheme = process.argv[4] || 'dark';
if (!pack) { console.log('usage: node tests/ui_rhythmdeck_resample.cjs <pack> [out dir] [light|dark]'); process.exit(2); }
fs.mkdirSync(out, { recursive: true });
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2, colorScheme: scheme });
  const p = await ctx.newPage();
  p.setDefaultTimeout(6000);
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('dialog', (d) => d.accept());
  await p.goto('http://localhost:8765/novation/circuit/rhythmdeck/');
  await p.waitForFunction(() => window.rhythmdeck?.proj.loaded, null, { timeout: 20000 });
  await p.setInputFiles('#file-pack', pack);
  await p.waitForFunction((n) => rhythmdeck.S.pack.fileName === n && rhythmdeck.proj.loaded, path.basename(pack), { timeout: 20000 });
  const settle = () => p.waitForTimeout(300);
  const shot = (name) => p.screenshot({ path: path.join(out, `resample-${name}-${scheme}.png`) });
  const taken = () => p.waitForFunction(() => rhythmdeck.S.take && rhythmdeck.panel().wave.slot === 'take', null, { timeout: 20000 });

  // The sums, without the page: lengths, and the sound against what it is made of.
  const sums = await p.evaluate(async () => {
    const R = await import('/novation/circuit/js/rd/resample.js?v=20270103t');
    const W = await import('/novation/circuit/js/rd/wave.js?v=20261224w');
    const { proj, S } = rhythmdeck, res = [];
    const rms = (x) => Math.sqrt(x.reduce((a, v) => a + v * v, 0) / x.length);
    const diff = (x, y) => { let d = 0, e = 0; for (let i = 0; i < x.length; i++) { d += (x[i] - (y[i] ?? 0)) ** 2; e += x[i] ** 2; } return 10 * Math.log10(d / e); };
    for (let t = 0; t < 8; t++) {
      for (const c of R.takeChoices(proj, t, 0)) {
        const ev = R.takeEvents(proj, t, c);
        if (!R.takeHits(ev, t, (i) => S.pack.bank.has(i))) continue;
        const r = await R.renderTake(proj, t, c);
        res.push({ t, id: c.id, sec: ev.length, got: r ? r.x.length / 48000 : null, db: r?.db, rms: r ? rms(r.x) : 0 });
        if (res.filter((x) => x.t === t).length >= 3) break;
      }
    }
    // Round trip: put a recording in an empty slot, play it with one plain hit and record that.
    const t = res.find((x) => x.rms > 0.01 && x.sec < 30).t, c = R.takeChoices(proj, t, 0).find((x) => x.id === res.find((y) => y.t === t && y.rms > 0.01).id);
    const a = await R.renderTake(proj, t, c), keep = structuredClone(proj.proj), slot = S.pack.bank.nextEmpty(0) ?? 127, was = S.pack.bank.get(slot);
    S.pack.bank.put(slot, { name: 'x', bytes: W.bytesOf(a.x) });
    const row = proj.rows()[t], pat = proj.raw(t, 0);
    row.set ? row.set([64, 0, 127, 64, 0, 0, 127, 0], 10) : [64, 0, 127, 64, 0, 0, 127, 0].forEach((v, i) => { row[10 + i] = v; });
    row[1] = 0; row[2] = 0; row[3] = 0;
    pat.paramLocks = {};
    pat.steps.forEach((s, k) => Object.assign(s, { mask: k ? 0 : 1, note: 72, velocity: 127, gate: 6, sample: slot, probability: 7 }));
    Object.assign(pat.settings, { playbackStart: 0, playbackEnd: 31, syncRate: 7, direction: 0 });
    proj.song = proj.songOf();
    const again = await R.renderTake(proj, t, { from: 0, to: 0 });
    const trip = { db: diff(a.x, again.x), n: a.x.length };
    S.pack.bank.put(slot, was);
    // A recorded level movement is heard against the track's own level.
    row[26] = 100;
    pat.paramLocks = { level: { 0: 50 } };
    proj.song = proj.songOf();
    S.pack.bank.put(slot, { name: 'x', bytes: W.bytesOf(a.x) });
    const half = await R.renderTake(proj, t, { from: 0, to: 0 });
    const m = Math.min(a.x.length, half.x.length), lev = rms(half.x.slice(4800, m)) / rms(a.x.slice(4800, m));
    S.pack.bank.put(slot, was);
    // A slow scene stops at 32 s, and tracks that share Choke cut each other.
    proj.entry.project = structuredClone(keep);
    proj.song = proj.songOf();
    const tempo = proj.tempo;
    proj.tempo = 20;
    const c2 = R.takeChoices(proj, t, 0).find((x) => x.scene != null), long = await R.renderTake(proj, t, c2), longSec = R.takeEvents(proj, t, c2).length;
    proj.tempo = tempo;
    const plain = R.takeEvents(proj, t, c2).events.length;
    proj.rows().forEach((r) => { r[3] = 1; });
    const choked = R.takeEvents(proj, t, c2).events.length, cr = await R.renderTake(proj, t, c2);
    const extra = { longSec, long: long ? long.x.length / 48000 : 32, plain, choked, ok: !cr || cr.x.every(Number.isFinite) };
    proj.entry.project = keep;
    proj.song = proj.songOf();
    proj.resetHistory();
    S.pack.bank.touched.clear();
    return { res, trip, lev, extra };
  });
  console.log(sums.res.map((r) => `     track ${r.t + 1} ${r.id}: ${r.sec.toFixed(2)} s, rms ${r.rms.toFixed(3)}${r.db ? `, turned down ${(-r.db).toFixed(1)} dB` : ''}`).join('\n'));
  check(sums.res.length > 0 && sums.res.every((r) => r.got == null || Math.abs(r.got - Math.min(32, r.sec)) < 1e-4), 'every recording is as long as its pattern, chain or scene (32 s at most)');
  check(sums.trip.db < -40, `played back at velocity 127 it is the same sound (difference ${sums.trip.db.toFixed(1)} dB)`);
  check(Math.abs(sums.lev - 0.5) < 0.02, `a recorded level of 50 on a track at 100 halves it (${sums.lev.toFixed(3)})`);

  const ex = sums.extra;
  check(ex.long <= 32 && (ex.longSec < 32 || ex.long === 32), `a scene of ${ex.longSec.toFixed(1)} s is recorded for ${ex.long.toFixed(1)} s`);
  check(ex.choked > ex.plain && ex.ok, `Choke: the other tracks' hits cut it (${ex.plain} events, ${ex.choked} with Choke on)`);

  // The page. A track and pattern that sounds.
  const t = sums.res.find((r) => r.rms > 0.01 && r.sec < 30).t;
  await p.click(`.trk[data-track="${t}"]`);
  const before = await p.evaluate(() => ({ total: rhythmdeck.S.pack.bank.total(), edited: rhythmdeck.proj.edited }));
  await p.click('.rollbtn[data-mode=take]');
  await settle();
  check(/^Resample track/.test(await p.textContent('#dlg-title')) && /of 228\.1 s/.test(await p.textContent('#dlg-body .hint')), `the dialog shows the memory: ${await p.textContent('#dlg-body .hint')}`);
  const firstGood = sums.res.find((r) => r.t === t && r.rms > 0.01).id;
  const labels = await p.$$eval('#dlg-body select option', (o) => o.map((x) => x.textContent));
  await p.selectOption('#dlg-body select', { label: labels.find((l) => (firstGood[0] === 's' ? l === `Scene ${+firstGood.slice(1) + 1}` : firstGood === 'chain' ? /^Patterns/.test(l) : l === `Pattern ${+firstGood.slice(1) + 1}`)) });
  await shot('dialog');
  await p.click('#dlg-ok');
  await taken();
  await settle();
  check(await p.isVisible('.wv-take') && await p.isHidden('.wv-new') && /^Recording/.test(await p.textContent('.panel-lcd')), 'the recording opens in the waveform editor');
  check(await p.evaluate(() => rhythmdeck.S.pack.bank.total()) === before.total, 'nothing is in the pack yet');
  await shot('editor');

  // Edit it: its own undo, not the slots'.
  const n = () => p.evaluate(() => rhythmdeck.panel().wave.length);
  const len = await n();
  await p.evaluate(() => { const w = rhythmdeck.panel().wave; w.select(0, Math.floor(w.length / 2)); });
  await p.click('.wv-crop');
  await settle();
  check(Math.abs(await n() - len / 2) < 2, 'Crop');
  await p.keyboard.press('Control+z');
  await settle();
  check(await n() === len && await p.evaluate(() => !rhythmdeck.S.pack.bank.canUndo), 'Ctrl+Z takes the crop back');
  await p.click('.wv-redo');
  await p.click('.wv-orig');
  await settle();
  check(await n() === len, 'Back to original brings back the whole recording');
  await p.click('.wv-play');
  await settle();
  check(await p.evaluate(() => rhythmdeck.panel().wave.playing), '▶ Play plays it');

  // Leave it and come back.
  await p.click(`.trk[data-track="${(t + 1) % 8}"]`);
  await settle();
  check(await p.textContent('.rollbtn[data-mode=take]') === 'Unsaved recording' && await p.isHidden('.wv-take'), 'a track button leaves it; the button says one is waiting');
  await p.click('.rollbtn[data-mode=take]');
  await taken();
  await settle();
  check(await p.isVisible('.wv-take') && await n() === len, 'and goes back to it');

  // No room: Save stays off. Fill the pack with a pretend total.
  await p.evaluate(() => { const k = rhythmdeck.S.pack.bank; k.total0 = k.total; k.total = () => 400; rhythmdeck.panel().paint(); });
  check(await p.isDisabled('.wv-save') && /too long to fit/.test(await p.textContent('.wv-taketext')), `a full pack blocks Save: ${await p.textContent('.wv-taketext')}`);
  await shot('full');
  await p.evaluate(() => { const k = rhythmdeck.S.pack.bank; delete k.total; rhythmdeck.panel().paint(); });

  // Save.
  await p.click('.wv-save');
  await settle();
  const used = await p.evaluate(() => { const { S, proj } = rhythmdeck; return proj.proj.defaultSamples.find((i) => S.pack.bank.has(i)); });
  const empty = await p.inputValue('#dlg-body select');
  await p.selectOption('#dlg-body select', String(used));
  check(/^This replaces .*will play the recording instead/.test(await p.textContent('#dlg-body .warn')), 'a slot in use says what would change');
  await p.selectOption('#dlg-body select', empty);
  check(await p.isHidden('#dlg-body .hint.warn'), 'an empty slot has no warning');
  await shot('save');
  await p.click('#dlg-ok');
  await p.waitForFunction((i) => rhythmdeck.S.pack.bank.has(+i) && rhythmdeck.panel().wave.slot === +i, empty, { timeout: 5000 });
  await settle();
  const after = await p.evaluate((i) => ({ total: rhythmdeck.S.pack.bank.total(), sec: rhythmdeck.S.pack.bank.seconds(+i), name: rhythmdeck.S.pack.bank.get(+i).name, take: rhythmdeck.S.take, edited: rhythmdeck.proj.edited }), empty);
  check(!after.take && Math.abs(after.total - before.total - len / 48000) < 1e-3 && after.name.length <= 16, `saved as "${after.name}", and the meter counts it`);
  check(after.edited === before.edited, 'the project itself is not changed');
  check(await p.isHidden('.wv-take') && await p.isVisible('.wv-new'), 'the editor now shows the slot');
  await p.reload();
  await p.waitForFunction(() => window.rhythmdeck?.proj.loaded, null, { timeout: 20000 });
  check(Math.abs(await p.evaluate((i) => rhythmdeck.S.pack.bank.seconds(+i), empty) - after.sec) < 1e-6, 'it is there after a reload');

  // Discard.
  await p.click(`.trk[data-track="${t}"]`);
  await p.click('.rollbtn[data-mode=take]');
  await settle();
  await p.selectOption('#dlg-body select', { label: labels[labels.length - 1] });
  if (await p.isEnabled('#dlg-ok')) {
    await p.check('#dlg-body input[type=checkbox]');
    await p.click('#dlg-ok');
    await taken();
    await p.click('.wv-discard');
    await p.click('#dlg-ok');
    await settle();
    check(await p.evaluate(() => rhythmdeck.S.take === null && rhythmdeck.panel().wave.slot !== 'take'), 'Discard drops it');
  }
  // Put on track: an unused track (one is cleared first), heard as the original.
  const to = (t + 3) % 8;
  await p.evaluate((n) => { const { proj } = rhythmdeck; proj.mark(); for (const x of proj.raw(n, 0) && proj.proj.patterns[n]) for (const s of x.steps) s.mask = 0; proj.setMacro(n, 5, 90); proj.setLevel(rhythmdeck.panel().track(), 77); proj.edit(); proj.mark(); }, to);
  const snap = () => p.evaluate(() => JSON.stringify(rhythmdeck.proj.proj));
  const orig = await snap();
  await p.click(`.trk[data-track="${t}"]`);
  await p.click('.rollbtn[data-mode=take]');
  await settle();
  await p.selectOption('#dlg-body select', { label: labels.find((l) => (firstGood[0] === 's' ? l === `Scene ${+firstGood.slice(1) + 1}` : l === `Pattern ${+firstGood.slice(1) + 1}`)) });
  await p.click('#dlg-ok');
  await taken();
  await settle();
  await p.click('.wv-totrack');
  await settle();
  check(/\(no hits\)/.test(await p.$eval('#dlg-body select', (s) => s.selectedOptions[0].textContent)), 'Put on track offers a track with no hits');
  await p.selectOption('#dlg-body select[aria-label=Track]', String(t));
  check(/are replaced/.test(await p.textContent('#dlg-body .warn:not([hidden])')), 'the track recorded from: says the hits are replaced');
  await shot('totrack-warn');
  await p.selectOption('#dlg-body select[aria-label=Track]', String(to));
  const tp = +await p.inputValue('#dlg-body select[aria-label=Pattern]');
  await shot('totrack');
  await p.click('#dlg-ok');
  await p.waitForFunction(() => !rhythmdeck.S.take);
  await settle();
  await shot('ontrack');
  const put = await p.evaluate(async ({ t, to, tp, src }) => {
    const R = await import('/novation/circuit/js/rd/resample.js?v=20270103t');
    const { proj, S } = rhythmdeck, slot = proj.defaultSample(to), what = R.takeChoices(proj, t, 0).find((c) => c.id === src);
    const a = await R.renderTake(proj, t, what), b = await R.renderTake(proj, to, { from: tp, to: tp });
    let d = 0, e = 0;
    for (let i = 0; i < a.x.length; i++) { d += (a.x[i] - b.x[i]) ** 2; e += a.x[i] ** 2; }
    return { db: 10 * Math.log10(d / e), same: a.x.length === b.x.length, has: S.pack.bank.has(slot) && proj.player.drumBuffers.has(`s${slot}`), level: proj.levels[to] === proj.levels[t], hits: proj.raw(to, tp).steps.filter((s) => s.mask).length, track: rhythmdeck.panel().track(), view: rhythmdeck.panel().view() };
  }, { t, to, tp, src: firstGood });
  check(put.hits === 1 && put.has && put.track === to && put.view === 'sample', 'one hit, its sample ready, and the track on show');
  check(put.same && put.db < -40, `the track plays the same sound, as long (difference ${put.db.toFixed(1)} dB)`);
  check(put.level, 'at the level of the track it came from');
  await p.click('.undo-pair .rg-undo');
  await settle();
  check(await snap() === orig, 'one Undo takes it off the track');
  // Saving and reading the project back keeps it.
  await p.click('.undo-pair .rg-redo');
  await settle();
  const back = await p.evaluate(async ({ to, tp }) => {
    const { writeRhythm, parseRhythm } = await import('/novation/circuit/js/rhythm.js?v=20261224w');
    const { proj } = rhythmdeck;
    proj.save();
    const b = proj.sampleBytes && rhythmdeck.S.pack.files.get(rhythmdeck.S.pack.index.projects[proj.entry.slot].url), r = parseRhythm(b.slice().buffer), x = r.patterns[to][tp];
    return { hits: x.steps.filter((s) => s.mask).length, vel: x.steps[0].velocity, sample: r.defaultSamples[to] === proj.defaultSample(to), set: JSON.stringify(x.settings) === JSON.stringify(proj.raw(to, tp).settings) };
  }, { to, tp });
  check(back.hits === 1 && back.vel === 127 && back.sample && back.set, 'Save writes it into the project file');
  check(!errors.length, `no page errors${errors.length ? `: ${errors.join(' | ')}` : ''}`);
  await b.close();
  console.log(failed ? `${failed} failed` : 'all passed');
  process.exit(failed ? 1 : 0);
})();
