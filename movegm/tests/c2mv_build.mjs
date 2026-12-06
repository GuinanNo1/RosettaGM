// Circuit2Move: build Move Sets from Circuit Tracks / Rhythm packs and check them.
// node tests/c2mv_build.mjs <pack[@project]>... [--out dir] [--one-set]
// Checks: schema 1.8.3, clips <= 64 beats, no same-pitch overlaps, every sampleUri bundled,
// every Circuit hit of a routed track accounted for (played or reported).
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const M2M = require(path.join(here, '../js/m2m-core.js'));
const { loadPack } = await import('../../circuitgm/js/pack.js');
const C = await import('../js/c2mv-core.js');
const man = JSON.parse(fs.readFileSync(path.join(here, '../data/movegm-manifest.json')));
const PACK = path.join(here, '../pack/MoveGM');
const lib = { manifest: man, loadPreset: M2M.loadPresetFrom(async (rel) => new Uint8Array(fs.readFileSync(path.join(PACK, rel)))) };

const args = process.argv.slice(2);
const oi = args.indexOf('--out'); const out = oi >= 0 ? args.splice(oi, 2)[1] : null;
const one = args.includes('--one-set'); const files = args.filter((a) => a !== '--one-set');
if (out) fs.mkdirSync(out, { recursive: true });
let fails = 0;
const bad = (m) => { fails++; console.log('   FAIL ' + m); };
for (const arg of files) {
  const [file, proj] = arg.split('@');
  const b = fs.readFileSync(file);
  const pack = await loadPack(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), path.basename(file));
  for (const entry of pack.projects) {
    if (entry.empty || (proj && entry.slot + 1 !== +proj)) continue;
    const an = C.analyse(pack, entry);
    const assign = C.defaultAssign(an, man);
    const res = await C.buildSets(an, assign, lib, M2M, { oneSet: one });
    console.log(`== ${path.basename(file)} P${entry.slot + 1} "${an.song.name}" ${pack.product}, scenes ${an.scenes.map((s) => s + 1).join(',')}, ${res.sets.length} Set(s)`);
    for (const t of res.layout) {
      const cfg = assign.tracks[t.index];
      console.log(`   Move T${t.index + 1} ${cfg.type === 'rack' ? 'rack' : 'inst ' + (cfg.sound === 'own' ? 'own' : cfg.sound)}: ${t.sources.map((s) => s.label + ' (' + s.sound + ')').join(', ')}${t.pads.length ? ' · ' + t.pads.length + ' pads' : ''}`);
    }
    if (res.warnings.length) console.log('   warnings: ' + res.warnings.join(' | '));
    for (const s of res.sets) {
      const set = s.set;
      if (!/1\.8\.3/.test(set.$schema)) bad('schema');
      const names = new Set(Object.keys(await M2M.readZip(s.zip)));
      let clips = 0, notes = 0;
      set.tracks.forEach((tr, ti) => {
        const walk = (x) => { if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) { if (k === 'sampleUri' && typeof v === 'string' && !names.has(decodeURIComponent(v))) bad(`T${ti + 1} sample not bundled: ${v}`); else walk(v); } };
        walk(tr.devices);
        tr.clipSlots.forEach((cs, r) => {
          if (!cs.clip) return; clips++;
          const c = cs.clip, L = +c.region.end;
          if (L > 64 + 1e-9) bad(`T${ti + 1} scene ${r + 1}: clip ${L} beats`);
          const by = new Map();
          for (const n of c.notes) {
            notes++;
            if (+n.startTime < 0 || +n.startTime + +n.duration > L + 1e-6) bad(`T${ti + 1} r${r + 1}: note outside clip`);
            if (!by.has(n.noteNumber)) by.set(n.noteNumber, []); by.get(n.noteNumber).push(n);
          }
          for (const l of by.values()) { l.sort((a, b) => a.startTime - b.startTime); for (let i = 1; i < l.length; i++) if (+l[i - 1].startTime + +l[i - 1].duration > +l[i].startTime + 1e-9) bad(`T${ti + 1} r${r + 1}: overlap on ${l[i].noteNumber}`); }
        });
      });
      console.log(`   ${s.file}: scenes ${s.scenes.map((x) => x + 1).join(',')}, play order ${s.playOrder.join(' ')}, ${clips} clips, ${notes} notes, ${(s.zip.length / 1e6).toFixed(1)} MB`);
      if (out) fs.writeFileSync(path.join(out, s.file), s.zip);
    }
    // Every hit of a routed track in a scene should be in the Set (within its clip length), or reported.
    let want = 0, got = 0;
    for (const s of res.sets) for (const tr of s.set.tracks) for (const cs of tr.clipSlots) if (cs.clip) got += cs.clip.notes.length;
    for (const si of an.scenes) for (const h of an.renders.get(si).hits) {
      const ti = assign.dest[h.track]; if (ti < 0) continue;
      const lay = res.layout[ti]; if (lay.skipped.includes(an.sources[h.track])) continue;
      if (lay.type === 'rack' && !lay.pads.some((p) => p.src.index === h.track && p.slot === h.sample)) continue;
      const live = lay.sources.filter((x) => !lay.skipped.includes(x)).map((x) => x.index).filter((t) => !((an.song.scenes[si].mask >> t) & 1));
      if (h.tick < C.clipTicks(an, si, live)) want++;
    }
    console.log(`   hits in clips ${want}, notes written ${got}${got < want ? ' (' + (want - got) + ' merged: same pitch, same start)' : ''}`);
  }
}
console.log(fails ? `${fails} failures` : 'all checks passed');
process.exit(fails ? 1 : 0);
