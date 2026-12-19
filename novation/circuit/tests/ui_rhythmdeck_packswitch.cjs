// RhythmDECK 0.7.4: opening a second pack plays that pack's samples, not ones decoded for the pack
// before it (decoded samples are kept by slot number).
// Needs `python3 -m http.server 8765` running in the repo root.
// node tests/ui_rhythmdeck_packswitch.cjs <first.circuitrhythmpack> <second.circuitrhythmpack>
const { chromium } = require('playwright');
const fs = require('fs');

const [a, b] = process.argv.slice(2);
if (!a || !b) { console.log('usage: node tests/ui_rhythmdeck_packswitch.cjs <first pack> <second pack>'); process.exit(2); }
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };

(async () => {
  const br = await chromium.launch();
  const p = await br.newPage();
  await p.goto('http://localhost:8765/novation/circuit/rhythmdeck/');
  await p.waitForFunction(() => window.rhythmdeck?.proj.loaded, null, { timeout: 20000 });
  const open = (file) => p.evaluate(async ([bytes, name]) => { await rhythmdeck.loadPackBuffer(new Uint8Array(bytes).buffer, name, { remember: false }); }, [[...fs.readFileSync(file)], file.split('/').pop()]);
  await open(a);
  await open(b);
  // Each track's sample as decoded by the player, against the second pack's own bytes decoded afresh.
  const res = await p.evaluate(async () => {
    const pr = rhythmdeck.proj, ctx = new OfflineAudioContext(1, 1, 44100), out = [];
    for (let t = 0; t < 8; t++) {
      const slot = pr.song.tracks[t].defaultSample;
      if (slot == null) continue;
      const have = pr.player.drumBuffers.get(`s${slot}`), bytes = pr.sampleBytes(slot);
      if (!have || !bytes) continue;
      const fresh = await ctx.decodeAudioData(bytes.slice(0));
      out.push([t + 1, slot + 1, have.duration.toFixed(4), fresh.duration.toFixed(4)]);
    }
    return out;
  });
  for (const [t, slot, have, fresh] of res) check(have === fresh, `track ${t} plays the second pack's sample ${slot} (${have} s, pack ${fresh} s)`);
  check(res.length > 0, 'compared some tracks');
  await br.close();
  console.log(failed ? `${failed} failed` : 'all passed');
  process.exit(failed ? 1 : 0);
})();
