// TracksDECK 0.39: with a project loaded, the preview loop, the keyboards and the drum sample pads
// play through the chosen track's mixer strip (level, pan, sends, FX On/Off, mutes); without one
// they play straight to the output. Needs the repo root served on port 8765.
// node tests/ui_handfx.cjs <tracks pack with projects>
const { chromium } = require('playwright');
const packFile = process.argv[2];
if (!packFile) { console.error('usage: node tests/ui_handfx.cjs <tracks pack with projects>'); process.exit(2); }
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };

(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const p = await b.newPage({ viewport: { width: 1400, height: 1200 } });
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto('http://localhost:8765/novation/circuit/tracksdeck/');
  await p.waitForFunction(() => window.tracksdeck?.S.pack);
  await p.setInputFiles('#file-pack', packFile);
  await p.waitForFunction(() => window.tracksdeck.proj.loaded);
  await p.evaluate(() => {
    const { proj, audio } = window.tracksdeck;
    audio();
    const mx = proj.player.mixer, c = proj.player.ctx;
    const tap = (n) => { const a = c.createAnalyser(); a.fftSize = 32768; n.connect(a); return a; };
    window.taps = { s1: tap(mx.strips[0].input), s2: tap(mx.strips[1].input), d1: tap(mx.strips[4].input), dry1: tap(mx.strips[0].mute), reverb: tap(mx.reverbOut), delay: tap(mx.delayOut), out: tap(mx.out) };
    window.rms = (k) => { const x = new Float32Array(32768); window.taps[k].getFloatTimeDomainData(x); return Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length); };
    for (let t = 0; t < 8; t++) proj.setMute(t, false);
    for (const t of [0, 1, 4, 5, 6, 7]) for (const k of ['reverb', 'delay']) proj.setSend(t, k, 0);
    proj.setFxOn(true);
    proj.setReverbPreset(4); proj.setDelayPreset(4);
  });
  const rms = (...k) => p.evaluate((k) => Object.fromEntries(k.map((x) => [x, window.rms(x)])), k);
  const wait = (ms) => p.waitForTimeout(ms);
  const loud = 1e-4, quiet = 1e-6;
  const pr = (fn, a) => p.evaluate(fn, a);

  await p.click('#synth-seg [data-synth="0"]');
  await wait(1500);
  await p.selectOption('#loop-kind', 'arp');
  await p.click('#loop');
  await wait(1500);
  let r = await rms('s1', 's2', 'reverb', 'delay', 'out');
  check(r.s1 > loud && r.out > loud && r.s2 < quiet, `the loop plays through Synth 1's strip (${JSON.stringify(r)})`);
  check(r.reverb < quiet && r.delay < quiet, 'with both sends at 0 there is no reverb or delay');
  await pr(() => window.tracksdeck.proj.setSend(0, 'reverb', 110));
  await wait(1500);
  r = await rms('reverb', 'delay');
  check(r.reverb > loud && r.delay < quiet, `moving the reverb send while it plays is heard (${JSON.stringify(r)})`);
  await pr(() => window.tracksdeck.proj.setSend(0, 'delay', 110));
  await wait(1800);
  r = await rms('delay');
  check(r.delay > loud, `and the delay send (${r.delay})`);
  await pr(() => window.tracksdeck.proj.setFxOn(false));
  await wait(1500);
  r = await rms('s1', 'reverb', 'delay', 'out');
  check(r.reverb < quiet && r.delay < quiet && r.out > loud, `FX off: dry only (${JSON.stringify(r)})`);
  await pr(() => window.tracksdeck.proj.setFxOn(true));
  await pr(() => window.tracksdeck.proj.setMute(0, true));
  await wait(1500);
  r = await rms('s1', 'dry1');
  check(r.s1 > loud && r.dry1 < quiet, 'muting the track silences it');
  check(/Synth 1 is muted/.test(await p.evaluate(() => document.body.innerText)), 'and the page says so');
  await pr(() => window.tracksdeck.proj.setMute(0, false));
  await p.click('#loop');

  // Keyboards: the on-screen one, and a MIDI keyboard on channel 4 (Synth 2).
  await p.click('#synth-seg [data-synth="0"]');
  await wait(3000);
  const key = p.locator('#keys .key').nth(12);
  await key.hover(); await p.mouse.down(); await wait(900);
  r = await rms('s1');
  check(r.s1 > loud, 'the on-screen keyboard too');
  await p.mouse.up();
  await pr(() => window.tracksdeck.keys.onNote(true, 60, 100, 3));
  await wait(900);
  r = await rms('s2');
  check(r.s2 > loud, "a MIDI keyboard on channel 4 plays Synth 2's strip");
  await pr(() => window.tracksdeck.keys.onNote(false, 60, 0, 3));

  // A drum pad, with its send.
  await p.click('#face [data-face=tracks]');
  await pr(() => { const { proj, panel } = window.tracksdeck; proj.setSend(4, 'reverb', 110); panel().selectTrack(4); panel().selectView('note'); });
  await wait(3500);
  const pad = p.locator('.pad[data-dsample]').first();
  await pad.click({ timeout: 4000 });
  await wait(250);
  r = await rms('d1', 'reverb');
  check(r.d1 > loud && r.reverb > loud, `a drum sample pad plays through Drum 1 and its reverb send (${JSON.stringify(r)})`);

  // Playback still works beside it.
  await pr(() => window.tracksdeck.proj.play());
  await wait(1200);
  check(await pr(() => window.tracksdeck.proj.playing), 'the project plays');
  r = await rms('out');
  check(r.out > loud, 'and is heard');
  await pr(() => window.tracksdeck.proj.stop());

  // No project: straight to the output.
  await pr(() => { window.tracksdeck.proj.unload(); });
  await wait(4000);
  await pr(() => window.tracksdeck.keys.onNote(true, 60, 100, 0));
  await wait(900);
  r = await pr(() => { const s = window.tracksdeck.audio(); const x = new Float32Array(2048); s.analyser.getFloatTimeDomainData(x); return { synth: Math.max(...x.map(Math.abs)), s1: window.rms('s1'), s2: window.rms('s2') }; });
  check(r.synth > loud && r.s1 < quiet && r.s2 < quiet, `without a project the synth bypasses the mixer (${JSON.stringify(r)})`);
  await pr(() => window.tracksdeck.keys.onNote(false, 60, 0, 0));
  check(!errors.length, `no page errors ${errors.join(' | ')}`);
  await b.close();
  console.log(failed ? `${failed} failed` : 'all passed');
  process.exit(failed ? 1 : 0);
})();
