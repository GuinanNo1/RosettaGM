// Circuit2Circuit Rhythm -> Tracks (js/c2c/r2t.js): plan and pack, read back and checked.
//   - every Rhythm project with the default routing: layout, every routed hit (drums: micro-steps,
//     velocity, sample by name; notes: pitch = note at the sample's root + Tune), the mix;
//   - MACRO_TESTedit2 (Ian's save: macros on steps 1-8 of track 1, level/pan/sends on 2-5) routed
//     to drums: each macro lock becomes the matching Tracks drum lock (js/c2c/macros.js);
//   - sharing: two copies of one track merge onto one synth;
//   - scene lengths: every used scene lasts as long as on the Rhythm (default routing, and with
//     only the track with notes and the shortest chains kept);
//   - Grid FX: a warning naming the changed pads (--gridfx VoodooFX: pads 25 and 26), none for
//     projects with the Rhythm's own layout.
// Run from novation/circuit/: node tests/c2c_r2t.mjs <rhythm pack[@n]>... [--macro MACRO_TESTedit2] [--gridfx VoodooFX] [--out dir]
import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { loadPack, findUsage } from '../js/pack.js';
import { projectChoices } from '../js/packsong.js';
import { songOf, sceneTicks } from '../js/song.js';
import { loadBaseFromBuffers } from '../js/build.js';
import { planRhythmToTracks, buildRhythmToTracks, defaultRouting, DESTS, editedGridFx } from '../js/c2c/r2t.js';
import { rootFromName } from '../js/m2r/engine.js';
import { tuneToPitch, slopeToDecay, filtersToEq, rhythmTuneSemis } from '../js/c2c/macros.js';
import { validate } from './validate.mjs';

const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args.splice(i, 2)[1] : null; };
const outDir = opt('--out'), macroPack = opt('--macro'), gridPack = opt('--gridfx');
const ab = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
const base = await loadBaseFromBuffers(ab(readFileSync('tracksgm/TracksGM_v1.circuittrackspack')), ab(readFileSync('data/Empty.ncs')));
let fails = 0;
const ok = (c, m) => { if (!c) { fails++; if (fails < 40) console.log('FAIL', m); } };

async function build(src, entry, opts, label) {
  const out = await buildRhythmToTracks(src, entry, base, opts);
  const u8 = new Uint8Array(await out.blob.arrayBuffer());
  const back = await loadPack(ab(u8), 'x.circuittrackspack');
  const be = back.projects.find((e) => !e.empty);
  ok(back.projects.filter((e) => !e.empty).length === 1, `${label}: one project`);
  const v = validate(await back.zip.get(be.url)());
  ok(v.length === 0, `${label}: validator ${v.slice(0, 3)}`);
  if (outDir) writeFileSync(`${outDir}/${label.replace(/[@ ]/g, '_')}.circuittrackspack`, u8);
  return { out, back, be, song: songOf(back, be) };
}

// Every used scene as long as on the Rhythm.
function sameLengths(rs, song, label) {
  for (const sc of rs.scenes) {
    if (!sc.used) continue;
    const a = sceneTicks(rs, sc.index), b = sceneTicks(song, sc.index);
    ok(a === b, `${label}: scene ${sc.index + 1} lasts ${b} ticks, ${a} on the Rhythm`);
  }
}

// ---- 1. default routing, every hit
for (const arg of args) {
  const [f, at] = arg.split('@');
  const src = await loadPack(ab(readFileSync(f)), f);
  for (const entry of at ? [src.projects[Number(at) - 1]] : projectChoices(src)) {
    const label = `${basename(f).replace(/\.circuit\w+pack$/, '')}@${entry.slot + 1}`;
    const { out, back, be, song } = await build(src, entry, {}, label);
    const rs = songOf(src, entry);
    const plan = out.plan;
    ok(song.tempo === rs.tempo && song.sceneChain.start === rs.sceneChain.start && song.sceneChain.end === rs.sceneChain.end, `${label}: tempo / scene chain`);
    let notes = 0, drums = 0, bad = 0;
    plan.tracks.forEach((tr, k) => {
      if (!tr) return;
      const first = tr.src[0];
      rs.scenes.forEach((sc, s) => { if (sc.used && s) ok(song.scenes[s].chains[k].start === sc.chains[first].start && song.scenes[s].chains[k].end === sc.chains[first].end, `${label}: scene ${s + 1} ${DESTS[k]} chain`); });
      const tune = entry.project.mix.rows[first][10];
      for (let p = 0; p < 8; p++) {
        const a = rs.tracks[first].patterns[p], b = song.tracks[k].patterns[p];
        ok(a.start === b.start && a.end === b.end && a.rate === b.rate && a.dir === b.dir, `${label}: ${DESTS[k]} pattern ${p + 1} settings`);
        for (let i = 0; i < 32; i++) {
          for (const t of tr.src) {
            const want = rs.tracks[t].patterns[p].steps[i].hits;
            if (!want.length) continue;
            const got = b.steps[i].hits;
            if (k >= 4) {
              drums += want.length;
              const name = (slot) => back.samples[slot]?.name;
              for (const h of want) if (t === first && !got.some((g) => g.micro === h.micro && g.vel === h.vel && name(g.sample) === src.samples[h.sample].name)) bad++;
            } else {
              for (const h of want) {
                notes++;
                const lock = entry.project.patterns[t][p].paramLocks?.tune;
                const tn = lock?.[h.micro ? Math.round((i + h.micro / 6) * 1000) / 1000 : i] ?? lock?.[i] ?? tune;
                const pitch = h.note - 60 + rootFromName(src.samples[h.sample]?.name) + Math.round(rhythmTuneSemis(tn));
                if (!got.some((g) => g.note === pitch && g.micro === h.micro)) { if (++bad <= 3) console.log('  note diff', label, DESTS[k], p + 1, i, JSON.stringify(h), pitch, JSON.stringify(got)); }
              }
            }
          }
        }
      }
    });
    ok(bad === 0, `${label}: ${bad} hits differ`);
    sameLengths(rs, song, label);
    const routing = [...out.routing].map(([t, d]) => `${t + 1}→${d}`).join(' ');
    console.log(`${label}: ${routing}; ${notes} notes, ${drums} drum hits, ${back.samples.filter((s) => s.present).length} samples ${out.seconds.toFixed(1)} s; ${out.warnings.length} warnings${out.warnings.length ? ': ' + out.warnings.map((w) => w.slice(0, 70)).join(' | ') : ''}`);
  }
}

// ---- 2. MACRO_TESTedit2: macro and mixer automation on drum tracks
if (macroPack) {
  const src = await loadPack(ab(readFileSync(macroPack)), macroPack);
  const entry = projectChoices(src)[0];
  const routing = new Map([[0, 'D1'], [1, 'D2'], [2, 'D3'], [3, 'D4'], [4, 'S1']]);
  const { back, be } = await build(src, entry, { routing }, 'MACRO_TESTedit2');
  const L = (t, p = 0) => be.project.patterns[t][p].paramLocks ?? {};
  const d1 = L(4);
  const row = entry.project.mix.rows[0];
  ok(d1.pitch?.[0] === tuneToPitch(123).value, `tune lock 123 -> pitch ${d1.pitch?.[0]} (want ${tuneToPitch(123).value})`);
  ok(d1.decay?.[3] === slopeToDecay(74).value, `slope lock 74 -> decay ${d1.decay?.[3]} (want ${slopeToDecay(74).value})`);
  ok(d1.distortion?.[4] === 54, `distortion lock 54 -> ${d1.distortion?.[4]}`);
  ok(d1.eq?.[5] === filtersToEq(11, row[16]).value && d1.eq?.[6] === filtersToEq(row[15], 67).value, `HP 11 / LP 67 -> EQ ${d1.eq?.[5]} / ${d1.eq?.[6]} (want ${filtersToEq(11, row[16]).value} / ${filtersToEq(row[15], 67).value})`);
  const cfg = be.project.drumConfigs[0];
  ok(cfg.pitch === tuneToPitch(row[10]).value && cfg.decay === slopeToDecay(row[13]).value && cfg.distortion === row[14], `drum 1 knobs from the track settings ${cfg.pitch}/${cfg.decay}/${cfg.distortion}`);
  const pos = (o) => Object.keys(o ?? {}).length;
  ok(pos(L(5).level) === pos(entry.project.patterns[1][0].paramLocks.level), `level lane carried (${pos(L(5).level)} locks)`);
  ok(pos(L(6).pan) === pos(entry.project.patterns[2][0].paramLocks.pan), `pan lane carried`);
  ok(pos(L(7).reverb_send) === pos(entry.project.patterns[3][0].paramLocks.reverb_send), `reverb send lane carried`);
  ok(pos(L(0).delay_send) === pos(entry.project.patterns[4][0].paramLocks.delay_send), `delay send lane on Synth 1`);
  const lp = entry.project.patterns[1][0].paramLocks.level;
  const k0 = Object.keys(lp)[0];
  ok(L(5).level[k0] === lp[k0], `level value at ${k0}: ${L(5).level[k0]} vs ${lp[k0]}`);
  console.log('MACRO_TESTedit2: macro and mixer automation checked');

  // ---- 3. sharing: tracks 2 and 3 (same patterns) on one synth, chords; track 1 can't join drum
  const r = planRhythmToTracks(src, entry, { routing: new Map([[1, 'S1'], [2, 'S1'], [0, 'D1'], [3, 'D1']]) });
  ok(r.groups.get('S1')?.join() === '1,2', `tracks 2+3 share Synth 1 (${r.groups.get('S1')})`);
  ok(r.counts.drumClash === 16, `tracks 1+4 on Drum 1 clash on all 16 steps (${r.counts.drumClash})`);
  const st = r.plan.tracks[0].patterns[0].steps[0].hits;
  ok(st.length === 1, `same note from two tracks is one note (${st.length})`);
}

// ---- 4. scene lengths with one track kept: the one with notes and the shortest chains, so left-out
// tracks set every scene's length and the free Tracks tracks must keep it
for (const arg of args) {
  const [f, at] = arg.split('@');
  const src = await loadPack(ab(readFileSync(f)), f);
  for (const entry of at ? [src.projects[Number(at) - 1]] : projectChoices(src)) {
    const label = `${basename(f).replace(/\.circuit\w+pack$/, '')}@${entry.slot + 1} one track`;
    const rs = songOf(src, entry);
    const total = (t) => rs.scenes.filter((sc) => sc.used).reduce((n, sc) => { let m = 0; for (let p = sc.chains[t].start; p <= sc.chains[t].end; p++) m += rs.tracks[t].patterns[p].end - rs.tracks[t].patterns[p].start + 1; return n + m; }, 0);
    const hits = (t) => rs.tracks[t].patterns.some((p) => p.steps.some((x) => x.hits.length));
    const t = [...Array(8).keys()].filter(hits).sort((a, b) => total(a) - total(b))[0];
    if (t == null) continue;
    const { out, song } = await build(src, entry, { routing: new Map([[t, 'D1']]) }, label);
    sameLengths(rs, song, label);
    console.log(`${label}: kept track ${t + 1}; free tracks copy ${out.plan.free.map((x) => (x ? x.from + 1 : '-')).join(' ')}`);
  }
}

// ---- 5. Grid FX warning
const gfxWarn = (r) => r.warnings.find((w) => w.startsWith('Grid FX'));
for (const arg of args) {
  const [f] = arg.split('@');
  const src = await loadPack(ab(readFileSync(f)), f);
  for (const entry of projectChoices(src)) ok(!gfxWarn(planRhythmToTracks(src, entry)), `${basename(f)}@${entry.slot + 1}: no Grid FX warning (${editedGridFx(entry.project)})`);
}
if (gridPack) {
  const src = await loadPack(ab(readFileSync(gridPack)), gridPack);
  const entry = projectChoices(src)[0];
  ok(editedGridFx(entry.project).join() === '25,26', `VoodooFX: pads ${editedGridFx(entry.project)} changed (want 25, 26)`);
  const w = gfxWarn(planRhythmToTracks(src, entry));
  ok(w?.includes('pads 25 and 26'), `VoodooFX warning: ${w}`);
  console.log(`VoodooFX: ${w}`);
}

console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
