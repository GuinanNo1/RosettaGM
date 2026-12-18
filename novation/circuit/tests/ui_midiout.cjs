// MIDI out in TracksDECK and RhythmDECK with a fake Web MIDI output: the toggle (off by default),
// the MIDI settings dialog (port, channels, keyboard on/off), notes on the hardware's default
// channels while a project plays, a changed channel, and notes off on Stop.
// Needs `python3 -m http.server 8765` running in the repo root.
// node tests/ui_midiout.cjs [out dir] [a .circuitrhythmpack with songs]
const { chromium } = require('playwright');
const fs = require('fs');

const out = process.argv[2] || '/tmp/midiout-test';
fs.mkdirSync(out, { recursive: true });
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };

const fakeMidi = () => {
  window.__sent = [];
  const outPort = { id: 'o1', name: 'Fake Synth', state: 'connected', send: (d, t) => window.__sent.push({ d: [...d], t: t ?? performance.now(), at: performance.now() }), clear() {} };
  const access = { inputs: new Map(), outputs: new Map([['o1', outPort]]), addEventListener() {}, onstatechange: null };
  navigator.requestMIDIAccess = async () => access;
};

async function deck(b, url, ready, name, playFn, packFile) {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 950 } });
  await ctx.addInitScript(fakeMidi);
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(url);
  await p.waitForFunction(ready, null, { timeout: 20000 });
  if (packFile) { await p.setInputFiles('#file-pack', packFile); await p.waitForTimeout(3000); }
  check(await p.textContent('#mo-label') === 'MIDI out: Off', `${name}: MIDI out is off by default`);
  await p.click('#mo-toggle');
  await p.waitForFunction(() => document.querySelector('#mo-label').textContent === 'MIDI out: On');
  const port = await p.evaluate((n) => window[n].midiOut.port?.name, name.toLowerCase());
  check(port === 'Fake Synth', `${name}: the only output is picked by itself (${port})`);
  await p.screenshot({ path: `${out}/${name}-nav.png`, clip: { x: 700, y: 0, width: 740, height: 60 } });
  await p.click('#midi-set');
  await p.waitForSelector('#midi-dlg[open]');
  await p.screenshot({ path: `${out}/${name}-settings.png` });
  for (const scheme of ['light', 'dark']) {
    await p.emulateMedia({ colorScheme: scheme });
    await p.locator('#midi-dlg').screenshot({ path: `${out}/${name.toLowerCase()}-midi-settings-${scheme}.png` });
  }
  await p.click('#midi-dlg button[type=submit]');
  await p.evaluate(() => { window.__sent.length = 0; });
  await p.evaluate(playFn);
  await p.waitForTimeout(6000);
  const notes = await p.evaluate(() => window.__sent.filter((m) => (m.d[0] & 0xf0) === 0x90));
  const chans = [...new Set(notes.map((m) => (m.d[0] & 15) + 1))].sort((a, b) => a - b);
  const ahead = notes.every((m) => m.t >= m.at - 1);
  await p.evaluate((n) => { const pr = window[n].proj; if (window.__play) pr.player.stop(); else if (pr.playing) pr.toggle(); }, name.toLowerCase());
  await p.waitForTimeout(400);
  const offs = await p.evaluate(() => window.__sent.filter((m) => (m.d[0] & 0xf0) === 0xb0 && m.d[1] === 123).length);
  check(errors.length === 0, `${name}: no page errors ${errors.join(' | ')}`);
  return { p, ctx, notes, chans, ahead, offs };
}

(async () => {
  const b = await chromium.launch();
  // ---- TracksDECK
  {
    // TracksGM has no songs: play eight tracks of events straight through the project's player.
    const r = await deck(b, 'http://localhost:8765/novation/circuit/tracksdeck/', () => window.tracksdeck?.S?.pack && document.querySelector('#mo-toggle'), 'TracksDECK',
      () => {
        const ev = [];
        for (let k = 0; k < 16; k++) for (let t = 0; t < 8; t++) ev.push({ t: k * 0.125, d: 0.1, track: t, note: 48 + t, vel: 100, ...(t >= 4 ? { part: 'x' } : {}) });
        window.__play = () => tracksdeck.proj.player.play(ev.slice());
        tracksdeck.audio?.(); window.__play();
      });
    console.log(`     TracksDECK: ${r.notes.length} notes on channels ${r.chans.join(', ')}`);
    check(r.notes.length > 0 && r.chans.every((c) => [1, 2, 3, 4, 10].includes(c)), 'TracksDECK: notes go out on channels 1, 2, 3, 4, 10 only');
    const drum = r.notes.filter((m) => (m.d[0] & 15) === 9).map((m) => m.d[1]);
    check(drum.every((n) => [60, 62, 64, 65].includes(n)), `TracksDECK: drum notes 60/62/64/65 (${[...new Set(drum)]})`);
    check(r.ahead, 'TracksDECK: notes are sent ahead with timestamps');
    check(r.offs > 0, `TracksDECK: All Notes Off on Stop (${r.offs})`);
    // Synth 1 to channel 7, then MIDI out off: nothing more goes out.
    await r.p.evaluate(() => { tracksdeck.midiOut.setChannel(0, 7); window.__sent.length = 0; window.__play(); });
    await r.p.waitForTimeout(1500);
    const c7 = await r.p.evaluate(() => window.__sent.filter((m) => (m.d[0] & 0xf0) === 0x90).map((m) => (m.d[0] & 15) + 1));
    check(!c7.includes(1), `TracksDECK: Synth 1 moved off channel 1 (${[...new Set(c7)]})`);
    await r.p.click('#mo-toggle');
    await r.p.evaluate(() => { window.__sent.length = 0; window.__play(); });
    await r.p.waitForTimeout(800);
    const after = await r.p.evaluate(() => window.__sent.filter((m) => (m.d[0] & 0xf0) === 0x90).length);
    check(after === 0, `TracksDECK: MIDI out off sends no notes (${after})`);
    // Keyboard on, then off, from the dialog.
    await r.p.click('#midi-set');
    await r.p.click('#midi-kb-btn');
    const kbOn = await r.p.evaluate(() => tracksdeck.keys.enabled);
    await r.p.click('#midi-kb-btn');
    const kbOff = await r.p.evaluate(() => !tracksdeck.keys.enabled);
    check(kbOn && kbOff, 'TracksDECK: MIDI keyboard turns on and off in MIDI settings');
    await r.ctx.close();
  }
  // ---- RhythmDECK: a pack with songs (argv[3], e.g. VoodooFX.circuitrhythmpack); finds a project with hits.
  {
    const r = await deck(b, 'http://localhost:8765/novation/circuit/rhythmdeck/', () => window.rhythmdeck?.proj?.loaded, 'RhythmDECK',
      async () => {
        const n = rhythmdeck.S.pack.projects?.length ?? 64;
        for (let i = 0; i < n; i++) { await rhythmdeck.loadProject(i); if (!rhythmdeck.proj.entry.fresh) break; }
        rhythmdeck.proj.toggle();
      }, process.argv[3]);
    console.log(`     RhythmDECK: ${r.notes.length} notes on channels ${r.chans.join(', ')}`);
    check(r.notes.length > 0 && r.chans.every((c) => c >= 1 && c <= 8), 'RhythmDECK: tracks go out on channels 1-8');
    check(r.offs > 0, `RhythmDECK: All Notes Off on Stop (${r.offs})`);
    await r.ctx.close();
  }
  await b.close();
  console.log(failed ? `${failed} failed` : 'all passed');
  process.exit(failed ? 1 : 0);
})();
