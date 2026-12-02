// Render Tracks patches from a pack to raw float arrays with TracksDECK's engine (OfflineAudioContext).
// jobs JSON: [{ id, slot, notes:[..], vel, hold, tail }]
const { chromium } = require('playwright');
const fs = require('fs');
(async () => {
  const [packPath, jobsPath, outDir] = process.argv.slice(2);
  const jobs = JSON.parse(fs.readFileSync(jobsPath, 'utf8'));
  const pack = fs.readFileSync(packPath).toString('base64');
  const browser = await chromium.launch();
  const page = await browser.newPage();
  page.on('console', (m) => console.log('page:', m.text()));
  await page.goto('http://localhost:8765/circuitgm/');
  const res = await page.evaluate(async ({ pack, jobs }) => {
    const { PatchSynth } = await import('/circuitgm/js/pw/engine.js');
    const { openPack } = await import('/circuitgm/js/pw/packio.js');
    const bin = Uint8Array.from(atob(pack), (c) => c.charCodeAt(0));
    const p = await openPack(bin.buffer, 'x.circuittrackspack');
    const out = {};
    for (const j of jobs) {
      const sr = 48000, len = Math.ceil((j.hold + j.tail) * sr);
      const ctx = new OfflineAudioContext(2, len, sr);
      const synth = new PatchSynth(ctx, ctx.destination);
      synth.bpm = j.bpm ?? 150;
      { const b = j.patch ? Uint8Array.from(j.patch) : p.patches[j.slot].slice(); for (const [a, v] of Object.entries(j.set ?? {})) b[+a] = v; synth.setPatch(b); }
      for (const n of j.notes) synth.noteOn(n, j.vel, 0.01, j.hold);
      const buf = await ctx.startRendering();
      const l = buf.getChannelData(0), r = buf.getChannelData(1);
      const m = new Float32Array(len * 2);
      for (let i = 0; i < len; i++) { m[2 * i] = l[i]; m[2 * i + 1] = r[i]; }
      let s = ''; const u8 = new Uint8Array(m.buffer);
      for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
      out[j.id] = btoa(s);
    }
    return out;
  }, { pack, jobs });
  for (const [id, b64] of Object.entries(res)) fs.writeFileSync(`${outDir}/${id}.f32`, Buffer.from(b64, 'base64'));
  await browser.close();
})();
